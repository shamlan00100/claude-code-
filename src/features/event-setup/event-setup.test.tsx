import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { routes } from '@/app/router'
import { AuthProvider } from '@/features/auth/AuthProvider'
import type { AuthAdapter, Role } from '@/features/auth/types'
import { demoSource, resetDemoStore } from '@/features/floor-plan/data/demo'
import { demoSetupSource } from './demo-source'
import { bahrainToIso, isoToBahrain, parseBhd, filsToInput, publishProblems, slugify, suggestTier } from './logic'
import { StaleSetupError } from './source'

const WINTER = '22000000-0000-4000-8000-000000000001'
const SUMMER = '22000000-0000-4000-8000-000000000005'
const LAMAH = '20000000-0000-4000-8000-000000000001'

beforeEach(() => resetDemoStore())

describe('setup rules', () => {
  it('makes links, parses BHD amounts and converts Bahrain time', () => {
    expect(slugify('  Lamah Winter Market 2027! ')).toBe('lamah-winter-market-2027')
    expect(parseBhd('120')).toBe(120000)
    expect(parseBhd('1,200.5')).toBe(1200500)
    expect(parseBhd('0.125 BHD')).toBe(125)
    for (const bad of ['-1', '1.2345', 'abc', '']) expect(parseBhd(bad)).toBeNull()
    expect(filsToInput(120500)).toBe('120.500')
    expect(bahrainToIso('2027-01-08', '23:59')).toBe('2027-01-08T20:59:00.000Z')
    expect(isoToBahrain('2026-12-20T20:59:59Z')).toEqual({ date: '2026-12-20', time: '23:59' })
  })

  it('suggests tiers like the database: busy corners dearest, corners middle, the rest cheapest', () => {
    const tiers = [
      { id: 'std', name: 'Standard', priceFils: 160000, earlyBirdPriceFils: null, earlyBirdEndsAt: null, sort: 1 },
      { id: 'prime', name: 'Prime', priceFils: 220000, earlyBirdPriceFils: null, earlyBirdEndsAt: null, sort: 0 },
      { id: 'budget', name: 'Best price', priceFils: 120000, earlyBirdPriceFils: null, earlyBirdEndsAt: null, sort: 2 },
    ]
    expect(suggestTier(tiers, { isCorner: true, footfall: 'high' })).toBe('prime')
    expect(suggestTier(tiers, { isCorner: true, footfall: 'low' })).toBe('std')
    expect(suggestTier(tiers, { isCorner: false, footfall: 'high' })).toBe('budget')
    expect(suggestTier([], { isCorner: true, footfall: 'high' })).toBeNull()
  })

  it('lists what stops the draft Summer Nights from publishing', async () => {
    const { setup, plan } = (await demoSetupSource.getSetup(SUMMER))!
    expect(publishProblems(setup, plan, '2026-12-13').map((p) => p.code)).toEqual(['no_booths', 'no_deadline', 'no_refund_policy'])
  })
})

describe('demo setup source', () => {
  it('copies a past event, saves the missing terms and publishes it with locked numbers', async () => {
    const id = await demoSetupSource.createEvent({
      organizationId: LAMAH, copyFrom: WINTER,
      basics: { name: 'Lamah Autumn Fair', slug: 'winter-market-2027', venueName: 'Hall B, Saar Pavilion', startsOn: '2027-10-07', endsOn: '2027-10-09', bookingMode: 'curated' },
    })
    let { setup, plan } = (await demoSetupSource.getSetup(id))!
    expect(setup.basics.slug).toBe('winter-market-2027-2')
    expect(setup.status).toBe('draft')
    expect(setup.payments.applicationDeadline).toBeNull()
    expect(setup.form.questions).toHaveLength(4)
    expect(plan).toMatchObject({ boothCount: 48, numbersLocked: false, unpricedCount: 0 })
    const winter = (await demoSetupSource.getSetup(WINTER))!.setup
    expect(setup.tiers.map((t) => t.name)).toEqual(winter.tiers.map((t) => t.name))
    expect(setup.tiers.some((t) => winter.tiers.some((w) => w.id === t.id))).toBe(false)
    expect((await demoSetupSource.problems(id)).map((p) => p.code)).toEqual(['no_deadline'])

    await expect(demoSetupSource.publish(id)).rejects.toThrow(/no_deadline/)
    await demoSetupSource.saveSetup({ ...setup, payments: { ...setup.payments, applicationDeadline: bahrainToIso('2027-09-30')! } })
    await expect(demoSetupSource.saveSetup(setup)).rejects.toBeInstanceOf(StaleSetupError)

    const r = await demoSetupSource.publish(id)
    expect(r).toEqual({ slug: 'winter-market-2027-2', orgSlug: 'lamah', inviteToken: null })
    ;({ setup, plan } = (await demoSetupSource.getSetup(id))!)
    expect(setup.status).toBe('open')
    expect(plan!.numbersLocked).toBe(true)
    // Vendors now see it, with every booth open.
    const vendorPlan = await demoSource.getPlan({ by: 'slug', orgSlug: 'lamah', slug: 'winter-market-2027-2' }, 'vendor')
    expect(vendorPlan?.booths.filter((b) => b.status === 'open')).toHaveLength(48)
  })

  it('keeps tiers that booths still use', async () => {
    const { setup } = (await demoSetupSource.getSetup(WINTER))!
    await expect(demoSetupSource.saveSetup({ ...setup, tiers: [] })).rejects.toThrow(/Booths still use the tier/)
  })
})

function signedIn(roles: Role[]): AuthAdapter {
  const session = { userId: 'u1', phone: null, email: 'fatima@example.com' }
  return {
    name: 'supabase', getSession: async () => session, onChange: () => () => {},
    sendCode: async () => {}, verifyCode: async () => {}, signOut: async () => {}, getRoles: async () => roles,
  }
}
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <AuthProvider adapter={signedIn(['organizer'])}>
      <RouterProvider router={router} />
    </AuthProvider>,
  )
  return router
}

describe('event setup wizard', () => {
  it('creates an event from a past one, fixes what is missing and publishes it', async () => {
    const user = userEvent.setup()
    const router = renderAt('/org/events/new')
    await user.type(await screen.findByLabelText('Event name'), 'Lamah Autumn Fair')
    await user.type(screen.getByLabelText('Venue'), 'Hall B, Saar Pavilion')
    fireEvent.change(screen.getByLabelText('First day'), { target: { value: '2027-10-07' } })
    fireEvent.change(screen.getByLabelText('Last day'), { target: { value: '2027-10-09' } })
    await user.click(screen.getByRole('radio', { name: 'Copy a past event' }))
    expect(await screen.findByRole('option', { name: /Lamah Winter Market · 48 booths/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create draft' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Lamah Autumn Fair' })).toBeInTheDocument()
    expect(router.state.location.pathname).toMatch(/\/org\/events\/.+\/setup\/basics$/)
    const steps = screen.getByRole('navigation', { name: 'Setup steps' })
    await user.click(within(steps).getByRole('button', { name: /Review and publish/ }))
    expect(await screen.findByText('Set when applications close.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publish event' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Fix' }))
    fireEvent.change(await screen.findByLabelText('Applications close: Date'), { target: { value: '2027-09-30' } })
    await user.click(within(steps).getByRole('button', { name: /Review and publish/ }))
    const publish = await screen.findByRole('button', { name: 'Publish event' })
    expect(publish).toBeEnabled()
    await user.click(publish)
    expect(await screen.findByRole('heading', { name: 'Your event is open' })).toBeInTheDocument()
    expect(screen.getByText(/\/e\/lamah\/lamah-autumn-fair$/)).toBeInTheDocument()
    expect(screen.getByText('Open for applications')).toBeInTheDocument()
  })

  it('edits prices and the form, and saves them', async () => {
    const user = userEvent.setup()
    renderAt(`/org/events/${SUMMER}/setup/booths`)
    const price = await screen.findByLabelText('Price (BHD)', { selector: '#tier-price-0' })
    await user.clear(price)
    await user.type(price, '250.5')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Categories and rules' })).toBeInTheDocument()
    const { setup } = (await demoSetupSource.getSetup(SUMMER))!
    expect(setup.tiers[0]!.priceFils).toBe(250500)

    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(await screen.findByRole('button', { name: 'Add question' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Write the question.')).toBeInTheDocument()
    expect(screen.getByText(/Couldn't save: Some questions are incomplete/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Application form' })).toBeInTheDocument()
  })

  it('shows the public event page with its floor plan and an apply link', async () => {
    renderAt('/e/lamah/winter-market-2027')
    expect(await screen.findByRole('heading', { level: 1, name: 'Lamah Winter Market' })).toBeInTheDocument()
    const apply = screen.getAllByRole('link', { name: 'Apply for a booth' })
    expect(apply[0]).toHaveAttribute('href', '/v/events/lamah/winter-market-2027')
  })

  it('says so when the event is not published', async () => {
    renderAt('/e/lamah/summer-nights-2027')
    expect(await screen.findByText("This event isn't open")).toBeInTheDocument()
  })
})
