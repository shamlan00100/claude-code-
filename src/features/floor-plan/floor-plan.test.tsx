import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { routes } from '@/app/router'
import { WithVendor } from '@/test/vendor'
import { AuthProvider } from '@/features/auth/AuthProvider'
import type { AuthAdapter, Role } from '@/features/auth/types'
import { demoSource } from './data/demo'
import { boothViews, filterCounts, flowPaths, neighboursOf, passersBy, vatFils } from './plan-logic'
import type { PlanData } from './types'

const plan = async (slug: string, viewer: 'vendor' | 'org' = 'vendor') =>
  (await demoSource.getPlan({ by: 'slug', orgSlug: 'lamah', slug }, viewer)) as PlanData

describe('plan logic on the seeded Winter Market', () => {
  it('derives prime and best-price booths from the tiers, and counts filters', async () => {
    const p = await plan('winter-market-2027')
    const views = boothViews(p)
    expect(views.find((b) => b.label === 'F1')).toMatchObject({ prime: true, budget: false, taken: false, requests: 6 })
    expect(views.find((b) => b.label === 'A3')).toMatchObject({ prime: false, budget: true })
    const counts = filterCounts(views, null)
    expect(counts.all).toBe(48)
    expect(counts.open).toBe(26)
    expect(counts.prime + counts.budget).toBeLessThanOrEqual(counts.open)
  })

  it('warns when a neighbour sells the same category', async () => {
    const p = await plan('winter-market-2027')
    const views = boothViews(p)
    const c1 = views.find((b) => b.label === 'C1')!
    const ns = neighboursOf(c1, views, 'Coffee')
    expect(ns.map((n) => n.booth.label)).toEqual(['B1', 'C2'])
    expect(ns.find((n) => n.booth.label === 'C2')?.clash).toBe(true) // Karak Corner, Coffee
  })

  it('routes visitor flow from the entrance to each destination along aisles', async () => {
    const p = await plan('winter-market-2027')
    const paths = flowPaths(p.landmarks, p.booths, p.floor.width, p.floor.depth)
    expect(paths.length).toBe(4) // stage, food court, info desk, lounge
    for (const path of paths) {
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!, b = path[i]!
        expect(a.x === b.x || a.y === b.y).toBe(true) // orthogonal segments only
      }
    }
  })

  it('estimates passers-by and VAT in fils', () => {
    expect(passersBy('high', 4000)).toBe(3600)
    expect(passersBy(null, 4000)).toBeNull()
    expect(vatFils(220000, 1000)).toBe(22000)
    expect(vatFils(12345, 1000)).toBe(1235)
  })
})

describe('demo source', () => {
  it('hides vendor names from vendors when the organizer hides them, not from members', async () => {
    const v = await plan('spring-bazaar-2027', 'vendor')
    const o = await plan('spring-bazaar-2027', 'org')
    expect(v.occupants.length).toBe(4)
    expect(v.occupants.every((x) => x.businessName === null && x.category)).toBe(true)
    expect(o.occupants.every((x) => x.businessName)).toBe(true)
  })
})

function signedIn(roles: Role[]): AuthAdapter {
  const session = { userId: 'u1', phone: '+97336123456', email: null }
  return {
    name: 'supabase', getSession: async () => session, onChange: () => () => {},
    sendCode: async () => {}, verifyCode: async () => {}, signOut: async () => {}, getRoles: async () => roles,
  }
}
function renderAt(path: string, roles: Role[] = ['vendor']) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <AuthProvider adapter={signedIn(roles)}>
      <WithVendor>
        <RouterProvider router={router} />
      </WithVendor>
    </AuthProvider>,
  )
  return router
}

describe('floor plan viewer', () => {
  it('lists open events and opens the plan', async () => {
    const user = userEvent.setup()
    renderAt('/v')
    await user.click(await screen.findByRole('link', { name: /Lamah Winter Market/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Lamah Winter Market' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /Floor plan of Lamah Winter Market/ })).toBeInTheDocument()
  })

  it('shows booth details: price with VAT, demand, neighbours and the clash warning', async () => {
    const user = userEvent.setup()
    renderAt('/v/events/lamah/winter-market-2027')
    await user.click(await screen.findByRole('button', { name: /Booth F1, open/ }))
    const heading = await screen.findByRole('heading', { level: 2, name: 'F1' })
    const panel = heading.closest('div.flex.flex-col') as HTMLElement
    expect(within(panel.parentElement!).getByText('220.000 BHD')).toBeInTheDocument()
    expect(within(panel.parentElement!).getByText('242.000 BHD')).toBeInTheDocument()
    expect(screen.getByText('6 other vendors asked for it')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Booth C1, open/ }))
    expect(await screen.findByRole('note')).toHaveTextContent('A neighbour sells Coffee')
  })

  it('filters booths and toggles layers', async () => {
    const user = userEvent.setup()
    renderAt('/v/events/lamah/winter-market-2027')
    const prime = await screen.findByRole('button', { name: /^Prime/ })
    await user.click(prime)
    expect(prime).toHaveAttribute('aria-pressed', 'true')
    const flow = screen.getByRole('button', { name: 'Flow' })
    await user.click(flow)
    expect(flow).toHaveAttribute('aria-pressed', 'true')
  })

  it('marks a plan drawn from a rough brief as approximate and hides names', async () => {
    const user = userEvent.setup()
    renderAt('/v/events/lamah/spring-bazaar-2027')
    expect(await screen.findByText(/Drawn from a rough brief of about 1000 sqm/)).toBeInTheDocument()
    const taken = screen.getAllByRole('button', { name: /, taken$/ })
    expect(taken).toHaveLength(4)
    await user.click(taken[0]!)
    expect(await screen.findByText(/^Taken · /)).toBeInTheDocument()
  })

  it('organizers open their event plans from the events list', async () => {
    const user = userEvent.setup()
    renderAt('/org', ['organizer'])
    await user.click(await screen.findByRole('link', { name: /Lamah Spring Bazaar/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Lamah Spring Bazaar' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /taken by / }).length).toBe(4)
  })
})
