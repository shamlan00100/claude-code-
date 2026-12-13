import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { routes } from '@/app/router'
import { AuthProvider } from '@/features/auth/AuthProvider'
import type { AuthAdapter } from '@/features/auth/types'
import { demoSource, demoStore, resetDemoStore } from '@/features/floor-plan/data/demo'
import { demoBookingSource } from '@/features/booking/demo-source'
import type { MyRequest } from '@/features/booking/types'

const WINTER = '22000000-0000-4000-8000-000000000001'

const organizer: AuthAdapter = {
  name: 'supabase', getSession: async () => ({ userId: 'u1', phone: null, email: 'owner@example.com' }), onChange: () => () => {},
  sendCode: async () => {}, verifyCode: async () => {}, signOut: async () => {}, getRoles: async () => ['organizer'],
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <AuthProvider adapter={organizer}>
      <RouterProvider router={router} />
    </AuthProvider>,
  )
  return router
}

/** The card of one vendor in the detail column. */
const card = async (name: string) => {
  const h = await screen.findByRole('heading', { name, level: 3 })
  return h.closest<HTMLElement>('[aria-labelledby]')!
}

beforeEach(() => {
  localStorage.clear()
  resetDemoStore()
})

describe('award desk', () => {
  it('starts on the busiest contested booth, awards one and moves the others on', async () => {
    const user = userEvent.setup()
    renderAt(`/org/events/${WINTER}/awards`)
    expect(await screen.findByRole('heading', { name: 'Lamah Winter Market', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Booth F1', level: 2 })).toBeInTheDocument()

    const list = screen.getByRole('navigation', { name: 'Booths and requests' })
    await user.click(within(list).getByRole('button', { name: /^C1/ }))
    expect(screen.getByRole('heading', { name: 'Booth C1' })).toBeInTheDocument()
    const qahwa = await card('Qahwa House')
    expect(within(qahwa).getByText('1st choice')).toBeInTheDocument()
    expect(within(qahwa).getByText(/Next to another Coffee vendor at C2/)).toBeInTheDocument()

    await user.click(within(qahwa).getByRole('button', { name: 'Award C1' }))
    const dialog = within(qahwa).getByRole('alertdialog', { name: 'Award booth C1 to Qahwa House?' })
    expect(within(dialog).getByText(/Deposit invoice 30%: .* = .* BHD, due within 48 hours/)).toBeInTheDocument()
    expect(within(dialog).getByText('4 other requests move on to their next choice.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Award booth C1' }))

    expect(await screen.findByText(/Booth C1 awarded to Qahwa House\. Deposit invoice LAM-00027/)).toBeInTheDocument()
    expect(within(list).queryByRole('button', { name: /^C1/ })).not.toBeInTheDocument()
    expect(screen.getByText('Coffee 3 / 3')).toBeInTheDocument()
    // The floor plan shows the booth as taken.
    const plan = await demoSource.getPlan({ by: 'id', id: WINTER }, 'org')
    expect(plan!.booths.find((b) => b.label === 'C1')!.status).toBe('awarded')
  })

  it('explains why a booth cannot be awarded, and declines with a reason', async () => {
    const user = userEvent.setup()
    renderAt(`/org/events/${WINTER}/awards`)
    const list = await screen.findByRole('navigation', { name: 'Booths and requests' })
    await user.click(within(list).getByRole('button', { name: /^F8/ }))
    const seef = await card('Seef Florals')
    expect(within(seef).getByText('Missing documents: food_licence')).toBeInTheDocument()

    await user.click(within(seef).getByRole('button', { name: 'Decline' }))
    await user.click(within(seef).getByRole('button', { name: 'Decline request' }))
    expect(within(seef).getByRole('alert')).toHaveTextContent('Write a reason for the vendor.')
    await user.type(within(seef).getByRole('textbox', { name: 'Reason' }), 'We need your food licence before we can offer a booth.')
    await user.click(within(seef).getByRole('button', { name: 'Decline request' }))
    expect(await screen.findByText("Seef Florals's request was declined. They'll see your reason.")).toBeInTheDocument()
    await user.click(within(list).getByRole('button', { name: /Seef Florals/ }))
    expect(within(await card('Seef Florals')).getByText(/We need your food licence/)).toBeInTheDocument()
  })

  it('awards uncontested top choices in one go', async () => {
    const user = userEvent.setup()
    const spring = demoStore.all().find((e) => e.plan.event.name === 'Lamah Spring Bazaar')!.plan.event.id
    renderAt(`/org/events/${spring}/awards`)
    await user.click(await screen.findByRole('button', { name: 'Award uncontested (1)' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Award 1 uncontested booth?' })
    expect(within(dialog).getByText('Pearl Thread', { exact: false })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Award 1 booth' }))
    expect(await screen.findByRole('heading', { name: '1 booth awarded' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Award uncontested' })).toBeDisabled()
  })

  it("decides on this browser's own vendor request, which the vendor then sees", async () => {
    const user = userEvent.setup()
    const e = demoStore.all().find((x) => x.plan.event.name === 'Lamah Spring Bazaar')!
    const b = e.plan.booths.find((x) => x.status === 'open' && x.priceFils !== null && !['B2', 'D1', 'A1', 'C1', 'D3', 'B3', 'A3'].includes(x.label))!
    const mine: MyRequest = {
      id: 'mine-1', eventId: e.plan.event.id, eventName: e.plan.event.name, orgSlug: 'lamah', slug: e.plan.event.slug,
      startsOn: e.plan.event.startsOn, endsOn: e.plan.event.endsOn, deadline: null, mode: 'curated', status: 'submitted',
      choices: [{ boothId: b.id, label: b.label, rank: 1, state: 'pending', priceFils: b.priceFils }], addons: [], answers: {},
      submittedAt: '2026-12-13T09:00:00Z', version: 'v1',
    }
    localStorage.setItem('booths.demo.requests.v1', JSON.stringify({ [e.plan.event.id]: mine }))
    renderAt('/org/award-desk')
    await user.click(await screen.findByRole('link', { name: /Lamah Spring Bazaar/ }))
    const list = await screen.findByRole('navigation', { name: 'Booths and requests' })
    await user.click(within(list).getByRole('button', { name: new RegExp(`^${b.label}`) }))
    const you = await card('Your business')
    await user.click(within(you).getByRole('button', { name: `Award ${b.label}` }))
    await user.click(within(you).getByRole('button', { name: `Award booth ${b.label}` }))
    expect(await screen.findByText(new RegExp(`Booth ${b.label} awarded to Your business`))).toBeInTheDocument()
    const after = await demoBookingSource.myRequest(e.plan.event.id)
    expect(after).toMatchObject({ status: 'awarded', choices: [{ boothId: b.id, state: 'awarded', label: b.label }] })
  })
})
