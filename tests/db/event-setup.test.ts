/** M4: the event setup wizard's write path (create_event, save_event_setup, publish). */
import { actors, failsAs, ids, tx, type Actor } from './db'

const events = ids.events as unknown as Record<'winter' | 'spring' | 'summerDraft' | 'khamisSpring' | 'khamisDraft', string>
const LAMAH = ids.orgs.lamah
const WINTER = events.winter
const DRAFT = events.summerDraft
const DENIED = /cannot|permission denied|row-level security/

const basics = (over: Record<string, unknown> = {}) => ({
  name: 'Lamah Autumn Fair', slug: 'autumn-fair-2027', venueName: 'Hall B, Saar Pavilion',
  startsOn: '2027-10-07', endsOn: '2027-10-09', dailyHours: { open: '16:00', close: '23:00' },
  expectedVisitorsPerDay: 2500, bookingMode: 'curated', ...over,
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows from pg are untyped
type Q = (text: string, params?: unknown[]) => Promise<{ rows: Record<string, any>[] }>
const one = async (q: Q, text: string, params?: unknown[]) => (await q(text, params)).rows[0]!

async function create(q: Q, over: Record<string, unknown> = {}, copyFrom: string | null = null) {
  return (await one(q, 'select create_event($1, $2, $3) id', [LAMAH, JSON.stringify(basics(over)), copyFrom])).id as string
}

describe('create_event', () => {
  it('a manager creates a blank draft with its own approximate floor plan, reusing the venue by name', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      const id = await create(q, { venueName: 'hall b, SAAR pavilion' })
      const ev = await one(q, 'select e.*, v.name venue from events e join venues v on v.id = e.venue_id where e.id = $1', [id])
      expect(ev).toMatchObject({ status: 'draft', slug: 'autumn-fair-2027', venue: 'Hall B, Saar Pavilion', deposit_pct: 30, refund_policy: null })
      const fp = await one(q, 'select width_m::float w, depth_m::float d, is_approximate, numbers_locked from floor_plans where event_id = $1', [id])
      expect(fp).toEqual({ w: 40, d: 30, is_approximate: true, numbers_locked: false })
      expect(ev.venue_id).toBe((await one(q, 'select venue_id from events where id = $1', [WINTER])).venue_id)
    })
  })

  it('a taken link gets a free one; a new venue is created', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.fatima)
      const venues = (await one(q, 'select count(*)::int n from venues where organization_id = $1', [LAMAH])).n
      const id = await create(q, { slug: 'Winter Market 2027', venueName: 'Seef Mall atrium' })
      const ev = await one(q, 'select slug from events where id = $1', [id])
      expect(ev.slug).toBe('winter-market-2027-2')
      expect((await one(q, 'select count(*)::int n from venues where organization_id = $1', [LAMAH])).n).toBe(venues + 1)
    })
  })

  it.each([['noora'], ['ali'], ['qahwa'], ['stranger'], ['anon'], ['hamad']] as const)('%s cannot create a Lamah event', async (who) => {
    const msg = await failsAs((actors as Record<string, Actor>)[who]!, 'select create_event($1, $2)', [LAMAH, JSON.stringify(basics())])
    expect(msg).toMatch(DENIED)
  })

  it('copies a past event: layout, tiers, types, add-ons, categories and terms, but no bookings or dates', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      const id = await create(q, {}, WINTER)
      const ev = await one(q, 'select * from events where id = $1', [id])
      const src = await one(q, 'select * from events where id = $1', [WINTER])
      expect(ev).toMatchObject({
        copied_from_id: WINTER, status: 'draft', refund_policy: src.refund_policy, deposit_pct: src.deposit_pct,
        max_choices: src.max_choices, application_deadline: null, award_date: null, balance_due_at: null, published_at: null,
      })
      const labels = async (e: string) => (await q('select label from booths where event_id = $1 order by label', [e])).rows.map((r) => r.label)
      expect(await labels(id)).toEqual(await labels(WINTER))
      const booths = await one(q, `select count(*)::int n, count(*) filter (where status = 'open')::int open,
          count(*) filter (where t.event_id = $1)::int own_tier, count(*) filter (where b.tier_id is not null and t.event_id is distinct from $1)::int foreign_tier
        from booths b left join tiers t on t.id = b.tier_id where b.event_id = $1`, [id])
      expect(booths.n).toBe(48)
      expect(booths.open).toBe(48)
      expect(booths.foreign_tier).toBe(0)
      expect(booths.own_tier).toBe((await one(q, 'select count(*)::int n from booths where event_id = $1 and tier_id is not null', [WINTER])).n)
      for (const t of ['tiers', 'booth_types', 'addons', 'event_categories']) {
        const [a, b] = [await one(q, `select count(*)::int n from ${t} where event_id = $1`, [id]), await one(q, `select count(*)::int n from ${t} where event_id = $1`, [WINTER])]
        expect(a.n, t).toBe(b.n)
      }
      const fp = await one(q, `select p.numbers_locked, (select count(*)::int from sections where floor_plan_id = p.id) s,
          (select count(*)::int from landmarks where floor_plan_id = p.id) l from floor_plans p where p.event_id = $1`, [id])
      expect(fp.numbers_locked).toBe(false)
      expect(fp.s).toBe(6)
      expect(fp.l).toBeGreaterThan(5)
      expect((await one(q, 'select count(*)::int n from applications where event_id = $1', [id])).n).toBe(0)
      // Neighbours point at the copy's own booths.
      expect((await one(q, `select count(*)::int n from booths b, unnest(b.neighbour_ids) nb
        where b.event_id = $1 and nb not in (select id from booths where event_id = $1)`, [id])).n).toBe(0)
    })
  })

  it("cannot copy another organizer's event", async () => {
    const msg = await failsAs(actors.yousif, 'select create_event($1, $2, $3)', [LAMAH, JSON.stringify(basics()), events.khamisSpring])
    expect(msg).toMatch(/not found/)
  })
})

const setup = (tierIds: string[], extra: Record<string, unknown> = {}) => ({
  basics: { name: 'Lamah Summer Nights', description: 'Evening market.', expectedVisitorsPerDay: 3200 },
  rules: { maxChoices: 2, maxBoothsPerVendor: 2, showVendorNames: false },
  payments: {
    depositPct: 40, depositWindowHours: 72, vatEnabled: true, vatRateBp: 1000, refundPolicy: 'Deposits refundable until 1 June.',
    applicationDeadline: '2027-05-31T20:59:59Z', awardDate: '2027-06-02T06:00:00Z', balanceDueAt: '2027-06-20T20:59:59Z',
  },
  form: {
    questions: [
      { id: 'q1', label: 'What will you sell?', kind: 'long', required: true },
      { id: 'q2', label: 'Do you need water?', kind: 'yes_no', required: false },
      { id: 'q3', label: 'Power', kind: 'choice', options: ['None', '1 socket', '2 sockets'], required: true },
    ],
    requiredDocuments: ['cr', 'food_licence', ' cr '],
  },
  tiers: tierIds.map((id, i) => ({ id, name: ['Prime', 'Standard', 'Best price'][i], priceFils: [240000, 170000, 125000][i], sort: i })),
  boothTypes: [{ id: '3a1e2c9e-0000-4000-8000-000000000001', name: '3 × 3 m', width: 3, depth: 3, inclusions: ['Power'], foodReady: false }],
  addons: [{ id: '3a1e2c9e-0000-4000-8000-000000000002', name: 'Extra table', priceFils: 5000, stock: 20 }],
  categories: [
    { id: '3a1e2c9e-0000-4000-8000-000000000003', category: 'Coffee', cap: 3, clashRule: 'block' },
    { id: '3a1e2c9e-0000-4000-8000-000000000004', category: 'Fashion', cap: null, clashRule: 'warn' },
  ],
  ...extra,
})

describe('save_event_setup', () => {
  it('saves every step in one call and returns a new version', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      const tierIds = (await q('select id from tiers where event_id = $1 order by sort', [DRAFT])).rows.map((r) => r.id)
      const before = (await one(q, 'select updated_at::text v from events where id = $1', [DRAFT])).v
      const r = await one(q, 'select save_event_setup($1, $2, $3)::text v', [DRAFT, JSON.stringify(setup(tierIds)), before])
      expect(r.v).not.toBe(before)
      const ev = await one(q, 'select * from events where id = $1', [DRAFT])
      expect(ev).toMatchObject({ max_choices: 2, max_booths_per_vendor: 2, show_vendor_names: false, deposit_pct: 40, deposit_window_hours: 72, expected_visitors_per_day: 3200 })
      expect(ev.required_documents.sort()).toEqual(['cr', 'food_licence'])
      expect(ev.form).toHaveLength(3)
      expect((await q('select name, price_fils::int p from tiers where event_id = $1 order by sort', [DRAFT])).rows).toEqual([
        { name: 'Prime', p: 240000 }, { name: 'Standard', p: 170000 }, { name: 'Best price', p: 125000 },
      ])
      expect((await one(q, 'select count(*)::int n from booth_types where event_id = $1', [DRAFT])).n).toBe(1)
      expect((await q('select category, cap, clash_rule from event_categories where event_id = $1 order by category', [DRAFT])).rows).toEqual([
        { category: 'Coffee', cap: 3, clash_rule: 'block' }, { category: 'Fashion', cap: null, clash_rule: 'warn' },
      ])
    })
  })

  it('refuses a stale version', async () => {
    const msg = await failsAs(actors.yousif, 'select save_event_setup($1, $2, $3)', [DRAFT, JSON.stringify({ rules: { maxChoices: 2 } }), '2020-01-01T00:00:00Z'])
    expect(msg).toMatch(/changed by someone else/)
  })

  it.each([['noora'], ['ali'], ['qahwa'], ['stranger'], ['hamad']] as const)('%s cannot save', async (who) => {
    const msg = await failsAs((actors as Record<string, Actor>)[who]!, 'select save_event_setup($1, $2)', [DRAFT, JSON.stringify({ rules: { maxChoices: 2 } })])
    expect(msg).toMatch(DENIED)
  })

  it('rejects a question without a label or a choice with one option', async () => {
    for (const questions of [[{ id: 'a', label: ' ', kind: 'short' }], [{ id: 'a', label: 'Size', kind: 'choice', options: ['S'] }], [{ id: 'a', label: 'x', kind: 'essay' }]]) {
      const msg = await failsAs(actors.yousif, 'select save_event_setup($1, $2)', [DRAFT, JSON.stringify({ form: { questions } })])
      expect(msg).toMatch(/question/)
    }
  })

  it('keeps tiers, booth types and add-ons that are still in use', async () => {
    expect(await failsAs(actors.yousif, 'select save_event_setup($1, $2)', [WINTER, JSON.stringify({ tiers: [] })])).toMatch(/Booths still use the tier/)
    expect(await failsAs(actors.yousif, 'select save_event_setup($1, $2)', [WINTER, JSON.stringify({ addons: [] })])).toMatch(/add-on/)
  })

  it('the link of a published event cannot change', async () => {
    const msg = await failsAs(actors.yousif, 'select save_event_setup($1, $2)', [WINTER, JSON.stringify({ basics: { slug: 'new-link' } })])
    expect(msg).toMatch(/link of a published event/)
  })
})

describe('publishing', () => {
  it('lists what stops a draft from publishing', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      const codes = (await q('select code from event_publish_problems($1) order by code', [DRAFT])).rows.map((r) => r.code)
      expect(codes).toEqual(['no_booths', 'no_deadline', 'no_refund_policy'])
      expect(await q('select publish_event($1)', [DRAFT]).catch((e: Error) => e.message)).toMatch(/not ready to publish: .*no_booths/)
    })
  })

  it('a copied, completed event publishes: open, numbers locked, readable by anyone', async () => {
    let id = ''
    await tx(async ({ q, as, admin }) => {
      await as(actors.yousif)
      id = await create(q, { startsOn: '2027-09-16', endsOn: '2027-09-18' }, WINTER)
      await q('update booths set tier_id = null where event_id = $1 and label in ($2, $3)', [id, 'A1', 'A2'])
      let codes = (await q('select code, n from event_publish_problems($1)', [id])).rows
      expect(codes).toEqual(expect.arrayContaining([{ code: 'unpriced_booths', n: 2 }, { code: 'no_deadline', n: 0 }]))
      expect((await one(q, 'select apply_suggested_tiers($1) n', [id])).n).toBe(2)
      await q('select save_event_setup($1, $2)', [id, JSON.stringify({ payments: { applicationDeadline: '2027-09-01T20:59:59Z', awardDate: '2027-09-03T06:00:00Z' } })])
      codes = (await q('select code from event_publish_problems($1)', [id])).rows
      expect(codes).toEqual([])
      const r = (await one(q, 'select publish_event($1) r', [id])).r
      expect(r).toMatchObject({ status: 'open', slug: 'autumn-fair-2027', inviteToken: null })
      const fp = await one(q, 'select numbers_locked from floor_plans where event_id = $1', [id])
      expect(fp.numbers_locked).toBe(true)
      // Publishing again changes nothing.
      expect((await one(q, 'select publish_event($1) r', [id])).r.publishedAt).toBe(r.publishedAt)
      await as(actors.anon)
      expect((await q('select name from events where id = $1', [id])).rows).toEqual([{ name: 'Lamah Autumn Fair' }])
      expect((await one(q, 'select count(*)::int n from booths where event_id = $1', [id])).n).toBe(48)
      await admin()
    })
  })

  it('an invite-only event gets an invite token and stays hidden from the public', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      const id = await create(q, { startsOn: '2027-09-16', endsOn: '2027-09-18', bookingMode: 'invite_only' }, WINTER)
      await q('select save_event_setup($1, $2)', [id, JSON.stringify({ payments: { applicationDeadline: '2027-09-01T20:59:59Z' } })])
      const r = (await one(q, 'select publish_event($1) r', [id])).r
      expect(r.inviteToken).toMatch(/^[0-9a-f]{32}$/)
      await as(actors.anon)
      expect((await q('select id from events where id = $1', [id])).rows).toEqual([])
    })
  })

  it.each([['noora'], ['ali'], ['qahwa'], ['anon']] as const)('%s cannot publish', async (who) => {
    expect(await failsAs((actors as Record<string, Actor>)[who]!, 'select publish_event($1)', [DRAFT])).toMatch(DENIED)
  })
})
