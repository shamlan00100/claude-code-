import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { routes } from '@/app/router'
import { WithVendor } from '@/test/vendor'
import { AuthProvider } from '@/features/auth/AuthProvider'
import type { AuthAdapter } from '@/features/auth/types'
import { BookingSourceContext } from '@/features/booking/hooks'
import { demoBookingSource } from '@/features/booking/demo-source'
import type { BookingSource } from '@/features/booking/source'
import { DesignSourceContext } from './hooks'
import { DesignError, type DesignInput, type DesignSource, type SavedDesign } from './source'

// jsdom has no WebGL: stand in for the 3D view with a list of what it would draw.
vi.mock('./Scene', () => ({
  default: (p: { config: { walls: string; modules: { id: string; kind: string }[] }; onSelect: (id: string) => void }) => (
    <div data-testid="scene" data-walls={p.config.walls}>
      {p.config.modules.map((m) => (
        <button key={m.id} onClick={() => p.onSelect(m.id)}>{`piece ${m.kind}`}</button>
      ))}
    </div>
  ),
}))

const signedIn: AuthAdapter = {
  name: 'supabase', getSession: async () => ({ userId: 'u1', phone: '+97336123456', email: null }), onChange: () => () => {},
  sendCode: async () => {}, verifyCode: async () => {}, signOut: async () => {}, getRoles: async () => ['vendor'],
}

function memoryDesigns(initial: SavedDesign | null = null) {
  const state = { saved: initial, saves: [] as DesignInput[], stale: false }
  const source: DesignSource = {
    get: async () => state.saved,
    async save(input) {
      if (state.stale || (state.saved?.version ?? null) !== input.version) throw new DesignError('stale')
      state.saves.push(input)
      state.saved = { id: 'd1', boothId: input.boothId, name: input.name, config: input.config, version: (state.saved?.version ?? 0) + 1, updatedAt: 'now' }
      return state.saved
    },
  }
  return { source, state }
}

const noRequests: BookingSource = { ...demoBookingSource, myRequest: async () => null, myRequests: async () => [] }

function renderAt(path: string, designs: DesignSource) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <AuthProvider adapter={signedIn}>
      <WithVendor>
        <BookingSourceContext.Provider value={noRequests}>
          <DesignSourceContext.Provider value={designs}>
            <RouterProvider router={router} />
          </DesignSourceContext.Provider>
        </BookingSourceContext.Provider>
      </WithVendor>
    </AuthProvider>,
  )
  return router
}

const A3 = '/v/design/lamah/winter-market-2027/A3'

describe('booth designer', () => {
  it('starts from the preset for the vendor category and saves', async () => {
    const { source, state } = memoryDesigns()
    renderAt(A3, source)
    expect(await screen.findByRole('heading', { name: /Booth A3/ })).toBeInTheDocument()
    expect(await screen.findByTestId('scene', {}, { timeout: 4000 })).toBeInTheDocument()
    // A coffee vendor gets the coffee style.
    expect(screen.getByRole('radio', { name: /Coffee/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('Not saved yet')).toBeInTheDocument()
    expect(screen.getByText(/Concept image for reference only/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Finishes' }))
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Walls' })).getByRole('radio', { name: 'Walnut' }))
    expect(screen.getByTestId('scene')).toHaveAttribute('data-walls', 'walnut')

    await userEvent.click(screen.getByRole('tab', { name: 'Pieces' }))
    await userEvent.click(screen.getByRole('button', { name: /^Table/ }))
    expect(screen.getByRole('button', { name: 'piece table' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save design' }))
    expect(await screen.findByText('Saved')).toBeInTheDocument()
    expect(state.saves).toHaveLength(1)
    expect(state.saves[0]!.config.walls).toBe('walnut')
    expect(state.saves[0]!.config.modules.some((m) => m.kind === 'table')).toBe(true)
    expect(screen.getByRole('button', { name: 'Save design' })).toBeDisabled()
  })

  it('selecting a piece offers rotate and remove', async () => {
    const { source } = memoryDesigns()
    renderAt(A3, source)
    await userEvent.click(await screen.findByRole('button', { name: 'piece menu-board' }, { timeout: 4000 }))
    const bar = screen.getAllByRole('button', { name: 'Remove' })[0]!
    await userEvent.click(bar)
    expect(screen.queryByRole('button', { name: 'piece menu-board' })).not.toBeInTheDocument()
  })

  it('a save from another device is not overwritten', async () => {
    const { source, state } = memoryDesigns()
    state.stale = true
    renderAt(A3, source)
    await screen.findByTestId('scene', {}, { timeout: 4000 })
    await userEvent.click(screen.getByRole('button', { name: 'Save design' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed on another device/)
    expect(screen.getByRole('button', { name: 'Load the latest' })).toBeInTheDocument()
  })

  it('shows the spec for a contractor with the full disclaimer', async () => {
    const { source } = memoryDesigns()
    renderAt(A3, source)
    await screen.findByTestId('scene', {}, { timeout: 4000 })
    await userEvent.click(screen.getByRole('tab', { name: 'Spec' }))
    expect(screen.getByRole('heading', { name: 'Booth A3 for your contractor' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'L counter' })).toBeInTheDocument()
    expect(screen.getByText(/not architectural or technical drawings/)).toBeInTheDocument()
  })

  it('says so when the booth is not on the plan', async () => {
    renderAt('/v/design/lamah/winter-market-2027/Z99', memoryDesigns().source)
    expect(await screen.findByText("This booth isn't on the plan any more")).toBeInTheDocument()
  })
})
