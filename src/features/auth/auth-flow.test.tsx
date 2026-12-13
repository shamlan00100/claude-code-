import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { routes } from '@/app/router'
import { WithVendor } from '@/test/vendor'
import { AuthProvider } from './AuthProvider'
import type { AppSession, AuthAdapter, Destination, Role } from './types'

function fakeAdapter(roles: Role[] = ['vendor']) {
  let session: AppSession | null = null
  const listeners = new Set<(s: AppSession | null) => void>()
  const sent: Destination[] = []
  const adapter: AuthAdapter = {
    name: 'supabase',
    getSession: async () => session,
    onChange: (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    sendCode: async (d) => void sent.push(d),
    verifyCode: async (d, token) => {
      if (token !== '654321') throw new Error('bad')
      session = { userId: 'u1', phone: d.kind === 'phone' ? d.phone : null, email: d.kind === 'email' ? d.email : null }
      listeners.forEach((l) => l(session))
    },
    signOut: async () => {
      session = null
      listeners.forEach((l) => l(null))
    },
    getRoles: async () => roles,
  }
  return { adapter, sent }
}

function renderAt(path: string, adapter: AuthAdapter) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <AuthProvider adapter={adapter}>
      <WithVendor>
        <RouterProvider router={router} />
      </WithVendor>
    </AuthProvider>,
  )
  return router
}

describe('vendor phone sign-in', () => {
  it('redirects to sign-in, sends an E.164 code and lands in the vendor shell', async () => {
    const user = userEvent.setup()
    const { adapter, sent } = fakeAdapter()
    const router = renderAt('/v/requests', adapter)

    expect(await screen.findByRole('heading', { name: 'Sign in with your phone' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Mobile number'), '3612 3456')
    await user.click(screen.getByRole('button', { name: 'Send code' }))
    expect(sent).toEqual([{ kind: 'phone', phone: '+97336123456' }])

    await user.type(await screen.findByLabelText('6-digit code'), '111111')
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("That code didn't work")

    await user.clear(screen.getByLabelText('6-digit code'))
    await user.type(screen.getByLabelText('6-digit code'), '654321')
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }))

    expect(await screen.findByRole('heading', { name: 'Requests' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/v/requests')
  })

  it('rejects an invalid phone number without calling the backend', async () => {
    const user = userEvent.setup()
    const { adapter, sent } = fakeAdapter()
    renderAt('/v/sign-in', adapter)
    await user.type(await screen.findByLabelText('Mobile number'), '123')
    await user.click(screen.getByRole('button', { name: 'Send code' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a mobile number')
    expect(sent).toHaveLength(0)
  })
})

describe('organizer sign-in', () => {
  it('signs in by email and shows the organizer shell', async () => {
    const user = userEvent.setup()
    const { adapter, sent } = fakeAdapter(['organizer'])
    renderAt('/org', adapter)
    await user.type(await screen.findByLabelText('Work email'), 'Fatima@Example.com')
    await user.click(screen.getByRole('button', { name: 'Send code' }))
    expect(sent).toEqual([{ kind: 'email', email: 'fatima@example.com' }])
    await user.type(await screen.findByLabelText('6-digit code'), '654321')
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }))
    expect(await screen.findByRole('heading', { name: 'Events' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Organizer' })).toBeInTheDocument()
  })

  it('can switch to phone', async () => {
    const user = userEvent.setup()
    const { adapter } = fakeAdapter(['organizer'])
    renderAt('/org/sign-in', adapter)
    await user.click(await screen.findByRole('radio', { name: 'Phone' }))
    expect(screen.getByLabelText('Mobile number')).toBeInTheDocument()
  })
})

describe('role switch', () => {
  it('appears only for users who are both organizer and vendor', async () => {
    const user = userEvent.setup()
    const { adapter } = fakeAdapter(['organizer', 'vendor'])
    renderAt('/v/sign-in', adapter)
    await user.type(await screen.findByLabelText('Mobile number'), '36123456')
    await user.click(screen.getByRole('button', { name: 'Send code' }))
    await user.type(await screen.findByLabelText('6-digit code'), '654321')
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }))
    await user.click(await screen.findByRole('link', { name: 'Switch area: Organizer' }))
    expect(await screen.findByRole('navigation', { name: 'Organizer' })).toBeInTheDocument()
  })

  it('is hidden for vendor-only users', async () => {
    const user = userEvent.setup()
    const { adapter } = fakeAdapter(['vendor'])
    renderAt('/v/sign-in', adapter)
    await user.type(await screen.findByLabelText('Mobile number'), '36123456')
    await user.click(screen.getByRole('button', { name: 'Send code' }))
    await user.type(await screen.findByLabelText('6-digit code'), '654321')
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }))
    await screen.findByRole('navigation', { name: 'Vendor' })
    expect(screen.queryByRole('link', { name: /Switch area/ })).not.toBeInTheDocument()
  })
})
