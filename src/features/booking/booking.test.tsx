import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { routes } from '@/app/router'
import { WithVendor } from '@/test/vendor'
import { AuthProvider } from '@/features/auth/AuthProvider'
import type { AuthAdapter } from '@/features/auth/types'
import { demoSource } from '@/features/floor-plan/data/demo'
import { demoBookingSource } from './demo-source'
import { BookingSourceContext } from './hooks'
import type { BookingSource } from './source'
import { BookingError, type BookingTerms, type Hold, type MyRequest, type SubmitInput } from './types'

const WINTER = { orgSlug: 'lamah', slug: 'winter-market-2027' }

/** An in-memory booking backend for one event, so each test starts clean. */
async function memorySource(over: Partial<BookingTerms> = {}) {
  const plan = (await demoSource.getPlan({ by: 'slug', ...WINTER }, 'vendor'))!
  const terms = { ...(await demoBookingSource.terms(plan.event.id))!, requiredDocuments: [], ...over }
  const state = { request: null as MyRequest | null, sent: [] as SubmitInput[], holds: [] as Hold[], withdrawn: 0 }
  const label = (id: string) => plan.booths.find((b) => b.id === id)!.label
  const source: BookingSource = {
    terms: async () => terms,
    myRequest: async () => state.request,
    myRequests: async () => (state.request ? [state.request] : []),
    async submit(input) {
      if (terms.mode === 'instant' && !state.holds.some((h) => h.boothId === input.choices[0])) throw new BookingError('hold_expired')
      state.sent.push(input)
      state.request = {
        id: 'r1', eventId: terms.eventId, eventName: terms.name, orgSlug: terms.orgSlug, slug: terms.slug, startsOn: terms.startsOn,
        endsOn: terms.endsOn, deadline: terms.deadline, mode: terms.mode, status: 'submitted',
        choices: input.choices.map((id, i) => ({ boothId: id, label: label(id), rank: i + 1, state: 'pending', priceFils: 120000 })),
        addons: input.addons, answers: input.answers, submittedAt: '2026-12-13T10:00:00Z', version: 'v1',
      }
      return state.request
    },
    async withdraw() {
      state.withdrawn++
      state.request = { ...state.request!, status: 'withdrawn' }
    },
    holds: async () => state.holds,
    async hold(boothId) {
      const heldUntil = new Date(Date.now() + 600_000).toISOString()
      state.holds = [{ boothId, heldUntil, mine: true }]
      return heldUntil
    },
    release: async () => {},
    acceptInvite: async () => WINTER,
  }
  return { source, state, plan, id: (l: string) => plan.booths.find((b) => b.label === l)!.id }
}

const signedIn: AuthAdapter = {
  name: 'supabase', getSession: async () => ({ userId: 'u1', phone: '+97336123456', email: null }), onChange: () => () => {},
  sendCode: async () => {}, verifyCode: async () => {}, signOut: async () => {}, getRoles: async () => ['vendor'],
}

function renderAt(path: string, source: BookingSource) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <AuthProvider adapter={signedIn}>
      <WithVendor>
        <BookingSourceContext.Provider value={source}>
          <RouterProvider router={router} />
        </BookingSourceContext.Provider>
      </WithVendor>
    </AuthProvider>,
  )
  return router
}

beforeEach(() => localStorage.clear())

describe('requesting booths', () => {
  it('picks two booths on the map, ranks them, answers the questions and sends', async () => {
    const user = userEvent.setup()
    const m = await memorySource()
    const router = renderAt('/v/events/lamah/winter-market-2027', m.source)

    await user.click(await screen.findByRole('button', { name: /Booth A3, open/ }))
    await user.click(await screen.findByRole('button', { name: 'Add to my request' }))
    expect(screen.getByText('Choice 1 of up to 3')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Booth C1, open/ }))
    await user.click(await screen.findByRole('button', { name: 'Add as choice 2' }))
    expect(screen.getByRole('button', { name: /Booth C1, open.*Your choice 2/ })).toBeInTheDocument()
    expect(screen.getByText('2 of 3 booths chosen')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Review request' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Your booth request' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Move C1 up' }))

    // Sending without answers points at the questions.
    await user.click(screen.getByRole('button', { name: 'Send request' }))
    expect(screen.getAllByRole('alert').some((a) => a.textContent === 'Answer the questions marked below.')).toBe(true)
    expect(m.state.sent).toHaveLength(0)

    await user.type(screen.getByLabelText('What will you sell?'), 'Specialty coffee')
    await user.selectOptions(screen.getByLabelText('How much power do you need?'), '1 socket')
    await user.click(within(screen.getByRole('radiogroup', { name: 'Will you cook on site?' })).getByRole('radio', { name: 'No' }))
    await user.click(screen.getByRole('button', { name: 'One more Extra power' }))
    await user.click(screen.getByRole('button', { name: 'Send request' }))

    expect(await screen.findByText(/Request sent/)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/v/requests')
    expect(m.state.sent[0]).toMatchObject({
      choices: [m.id('C1'), m.id('A3')],
      answers: { what: 'Specialty coffee', power: '1 socket', cooking: false },
    })
    expect(m.state.sent[0]!.addons).toHaveLength(1)
    expect(screen.getByText('Under review')).toBeInTheDocument()
  })

  it('withdraws a request after naming it, and can send it again', async () => {
    const user = userEvent.setup()
    const m = await memorySource()
    await m.source.submit({ eventId: m.plan.event.id, choices: [m.id('A3')], addons: [], answers: {}, version: null })
    renderAt('/v/requests', m.source)

    await user.click(await screen.findByRole('button', { name: 'Withdraw' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Withdraw your request for Lamah Winter Market?' })
    await user.click(within(dialog).getByRole('button', { name: 'Withdraw request' }))
    expect(await screen.findByRole('link', { name: 'Send again' })).toBeInTheDocument()
    expect(m.state.withdrawn).toBe(1)
  })

  it('holds a booth for ten minutes at an instant event', async () => {
    const user = userEvent.setup()
    const m = await memorySource({ mode: 'instant', questions: [] })
    renderAt('/v/events/lamah/winter-market-2027', m.source)

    await user.click(await screen.findByRole('button', { name: /Booth A3, open/ }))
    await user.click(await screen.findByRole('button', { name: 'Book this booth' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Your booth' })).toBeInTheDocument()
    expect(await screen.findByText(/Held for you for/)).toHaveTextContent(/(10:00|9:5\d)/)
    await user.click(screen.getByRole('button', { name: 'Book this booth' }))
    expect(await screen.findByText(/Request sent/)).toBeInTheDocument()
    expect(m.state.sent[0]!.choices).toEqual([m.id('A3')])
  })

  it('says when requests are closed instead of offering the booth', async () => {
    const user = userEvent.setup()
    const m = await memorySource({ deadline: '2020-01-01T00:00:00Z' })
    renderAt('/v/events/lamah/winter-market-2027', m.source)
    await user.click(await screen.findByRole('button', { name: /Booth A3, open/ }))
    expect(await screen.findByText(/Requests closed on/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add to my request' })).not.toBeInTheDocument()
  })
})

describe('preview: an event the organizer creates and publishes', () => {
  it('shows up for vendors and takes a request', async () => {
    const { demoSetupSource } = await import('@/features/event-setup/demo-source')
    const { demoVendorSource } = await import('@/features/onboarding/demo-source')
    const winter = (await demoSource.getPlan({ by: 'slug', ...WINTER }, 'org'))!
    const id = await demoSetupSource.createEvent({
      organizationId: winter.floor.organizationId,
      basics: { name: 'Test Bazaar', slug: 'test-bazaar', venueName: 'Hall C', startsOn: '2027-03-01', endsOn: '2027-03-03', bookingMode: 'curated' },
      copyFrom: winter.event.id,
    })
    const draft = (await demoSetupSource.getSetup(id))!.setup
    await demoSetupSource.saveSetup({
      ...draft,
      payments: { ...draft.payments, refundPolicy: 'Refundable until a week before.', applicationDeadline: '2027-02-20T20:59:59Z', awardDate: '2027-02-21T06:00:00Z', balanceDueAt: '2027-02-27T20:59:59Z' },
      form: { questions: [], requiredDocuments: [] },
    })
    expect(await demoSetupSource.problems(id)).toEqual([])
    await demoSetupSource.publish(id)

    expect((await demoSource.listEvents('vendor')).some((e) => e.name === 'Test Bazaar')).toBe(true)
    const plan = (await demoSource.getPlan({ by: 'id', id }, 'vendor'))!
    const booth = plan.booths.find((b) => b.status === 'open' && b.priceFils !== null)!
    await demoVendorSource.saveProfile({ businessName: 'Fig & Oud', category: 'Perfume', contactName: null, description: null, instagram: null, crNumber: null })
    const r = await demoBookingSource.submit({ eventId: id, choices: [booth.id], addons: [], answers: {}, version: null })
    expect(r).toMatchObject({ status: 'submitted', eventName: 'Test Bazaar', choices: [{ label: booth.label, rank: 1 }] })
    expect((await demoBookingSource.myRequests()).map((x) => x.eventName)).toContain('Test Bazaar')
  })
})
