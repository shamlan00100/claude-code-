import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { routes } from '@/app/router'
import { AuthProvider } from '@/features/auth/AuthProvider'
import type { AuthAdapter } from '@/features/auth/types'
import { demoVendorSource, resetDemoVendor } from './demo-source'
import { VendorSourceContext } from './hooks'

function signedIn(): AuthAdapter {
  const session = { userId: 'u-new', phone: '+97336999999', email: null }
  return {
    name: 'supabase', getSession: async () => session, onChange: () => () => {},
    sendCode: async () => {}, verifyCode: async () => {}, signOut: async () => {}, getRoles: async () => ['vendor'],
  }
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <AuthProvider adapter={signedIn()}>
      <VendorSourceContext.Provider value={demoVendorSource}>
        <RouterProvider router={router} />
      </VendorSourceContext.Provider>
    </AuthProvider>,
  )
  return router
}

beforeEach(() => resetDemoVendor())

describe('vendor sign-up', () => {
  it('a new vendor from an event link signs up in three short steps and lands back on the event', async () => {
    const user = userEvent.setup()
    const router = renderAt('/v/events/lamah/winter-market-2027')
    expect(await screen.findByRole('heading', { name: 'Tell organizers who you are' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/v/welcome')
    expect(screen.getByText('Step 1 of 3')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Business name'), 'Fig & Oud')
    await user.selectOptions(screen.getByLabelText('What do you sell?'), 'Perfume')
    await user.type(screen.getByLabelText('Instagram (optional)'), 'https://instagram.com/Fig.Oud')
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByRole('heading', { name: 'Your logo and colours' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add a colour' }))
    const hex = await screen.findByLabelText('Colour 1')
    await user.clear(hex)
    await user.type(hex, '#1F3A2E')
    await user.tab()
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByRole('heading', { name: 'Your documents' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Finish' }))

    expect(await screen.findByRole('heading', { name: 'Lamah Winter Market' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/v/events/lamah/winter-market-2027')
    const saved = await demoVendorSource.myProfile()
    expect(saved).toMatchObject({ businessName: 'Fig & Oud', category: 'Perfume', instagram: 'fig.oud', brandColours: ['#1f3a2e'] })
    expect(saved?.onboardedAt).toBeTruthy()
  })

  it('asks for the two required fields before moving on', async () => {
    const user = userEvent.setup()
    renderAt('/v')
    await user.click(await screen.findByRole('button', { name: 'Continue' }))
    expect(screen.getByText('Add your business name.')).toBeInTheDocument()
    expect(screen.getByText('Choose the closest category.')).toBeInTheDocument()
    expect(screen.getByLabelText('Business name')).toHaveFocus()
    await user.type(screen.getByLabelText('Business name'), 'Fig')
    await user.type(screen.getByLabelText('Instagram (optional)'), 'fig and oud')
    await user.tab()
    expect(screen.getByText('Use letters, numbers, dots or underscores, like @yourbrand.')).toBeInTheDocument()
  })

  it('a finished vendor goes straight in, and keeps documents with expiry dates on their profile', async () => {
    await demoVendorSource.saveProfile({ businessName: 'Fig & Oud', category: 'Perfume', contactName: null, description: null, instagram: null, crNumber: null })
    await demoVendorSource.finishOnboarding()
    const user = userEvent.setup()
    renderAt('/v/profile')
    expect(await screen.findByRole('heading', { name: 'Your profile' })).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Profile complete' })).toHaveAttribute('aria-valuenow', '20')

    await user.click(await screen.findByRole('button', { name: 'Add a document' }))
    await user.click(screen.getByRole('button', { name: 'Save document' }))
    expect(screen.getByText('Choose a file to upload.')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Document'), 'food_licence')
    await user.upload(screen.getByLabelText('File'), new File(['%PDF'], 'licence.pdf', { type: 'application/pdf' }))
    await user.type(screen.getByLabelText('Expiry date (optional)'), '2020-01-31')
    await user.click(screen.getByRole('button', { name: 'Save document' }))

    const row = (await screen.findByText('Food licence', { selector: 'p' })).closest('li')!
    expect(within(row).getByText('licence.pdf')).toBeInTheDocument()
    expect(within(row).getByText(/^Expired/)).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Profile complete' })).toHaveAttribute('aria-valuenow', '40')
    expect(await demoVendorSource.documents()).toHaveLength(1)
  })
})
