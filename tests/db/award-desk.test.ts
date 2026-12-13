/** M7: awarding goes through award_booth / award_uncontested; decisions through decide_application. */
import { actors, ids, pool, tx } from './db'

const LAMAH = ids.orgs.lamah
const WINTER = ids.events.winter
const SPRING = ids.events.spring
const B = ids.booths as Record<string, string>
const DEMO_APP = ids.demoApplication as string // Qahwa House (Coffee): C1, F1, D1

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows from pg are untyped
type Q = (text: string, params?: unknown[]) => Promise<{ rows: Record<string, any>[] }>

const AWARD = `select award_booth($1::uuid, $2::uuid) as r`
const DECIDE = `select decide_application($1::uuid, $2, $3) as r`

async function refused(q: Q, text: string, params: unknown[], code: string) {
  await q('savepoint refused')
  let detail: string | undefined
  try {
    await q(text, params)
  } catch (e) {
    detail = (e as { detail?: string; message: string }).detail ?? (e as Error).message
  }
  await q('rollback to savepoint refused')
  expect(detail).toBe(code)
}

const appOf = async (q: Q, event: string, business: string) =>
  (await q(`select a.id from applications a join vendors v on v.id = a.vendor_id where a.event_id = $1 and v.business_name = $2`, [event, business])).rows[0]!.id as string
const boothOf = async (q: Q, event: string, label: string) =>
  (await q(`select id from booths where event_id = $1 and label = $2`, [event, label])).rows[0]!.id as string

describe('award_booth', () => {
  it('writes the award, passes the other requesters on and issues the deposit invoice in one call', async () => {
    await tx(async ({ q, as, admin }) => {
      const before = (await q(`select next_number from private.invoice_sequences where organization_id = $1`, [LAMAH])).rows[0]!.next_number
      const price = (await q(`select private.booth_price($1) as p`, [B.C1])).rows[0]!.p
      const rivals = (await q(
        `select distinct application_id from application_choices where booth_id = $1 and state = 'pending' and application_id <> $2`,
        [B.C1, DEMO_APP],
      )).rows.map((r) => r.application_id)
      expect(rivals).toHaveLength(4)

      await as(actors.yousif)
      const r = (await q(AWARD, [DEMO_APP, B.C1])).rows[0]!.r
      expect(r).toMatchObject({ applicationId: DEMO_APP, boothId: B.C1, label: 'C1', status: 'pending_payment' })
      expect(r.invoiceNumber).toBe(`LAM-${String(before).padStart(5, '0')}`)
      expect(r.passed.sort()).toEqual(rivals.sort())

      await admin()
      expect((await q(`select status from booths where id = $1`, [B.C1])).rows[0]!.status).toBe('awarded')
      expect((await q(`select status from applications where id = $1`, [DEMO_APP])).rows[0]!.status).toBe('awarded')
      // Qahwa may hold one booth, so its other choices are done.
      expect((await q(`select b.label, c.state from application_choices c join booths b on b.id = c.booth_id where application_id = $1 order by rank`, [DEMO_APP])).rows)
        .toEqual([{ label: 'C1', state: 'awarded' }, { label: 'F1', state: 'passed' }, { label: 'D1', state: 'passed' }])
      // Rivals lose C1 but keep their other choices and stay waiting.
      for (const app of rivals) {
        const rows = (await q(`select c.state, b.label, a.status from application_choices c join booths b on b.id = c.booth_id join applications a on a.id = c.application_id where c.application_id = $1`, [app])).rows
        expect(rows.find((x) => x.label === 'C1')!.state).toBe('passed')
        expect(rows.filter((x) => x.label !== 'C1').every((x) => x.state === 'pending')).toBe(true)
        expect(rows[0]!.status).toBe('submitted')
      }

      const inv = (await q(`select * from invoices where id = $1`, [r.invoiceId])).rows[0]!
      const sub = Math.round((Number(price) * 30) / 100)
      expect(inv).toMatchObject({ kind: 'deposit', status: 'open', application_id: DEMO_APP, award_id: r.awardId })
      expect(Number(inv.subtotal_fils)).toBe(sub)
      expect(Number(inv.vat_fils)).toBe(Math.round(sub / 10))
      expect(Number(inv.total_fils)).toBe(Number(r.invoiceTotalFils))
      const line = (await q(`select description, vat_rate_bp from invoice_lines where invoice_id = $1`, [r.invoiceId])).rows[0]!
      expect(line.description).toMatch(/^Deposit 30% · .*booth C1$/)
      expect(line.vat_rate_bp).toBe(1000)

      const award = (await q(`select extract(epoch from deposit_due_at - awarded_at)::int / 3600 as w, awarded_by from awards where id = $1`, [r.awardId])).rows[0]!
      expect(award.w).toBe(48)
      expect(award.awarded_by).toBe(ids.users.yousif)
      expect((await q(`select count(*)::int as n from audit_log where action = 'award' and entity_id = $1`, [B.C1])).rows[0]!.n).toBe(1)
      expect((await q(`select template from notifications where vendor_id = (select vendor_id from applications where id = $1) and template = 'awarded'`, [DEMO_APP])).rows).toHaveLength(1)
    })
  })

  it('checks the booth, the vendor limit, category caps and blocking clashes', async () => {
    await tx(async ({ q, as, admin }) => {
      const gahwa = await appOf(q, WINTER, 'Gahwa Lab')
      const neon = await appOf(q, WINTER, 'Neon Gadgets')
      const spring = await boothOf(q, SPRING, 'B2')
      await as(actors.yousif)
      await refused(q, AWARD, [DEMO_APP, B.A1], 'booth_taken') // already awarded in the seed
      await refused(q, AWARD, [DEMO_APP, spring], 'booth_not_in_event')
      await refused(q, AWARD, [neon, B.A3], 'not_awardable') // declined

      // Coffee: blocking clash next to Karak Corner at C2.
      await admin()
      await q(`update event_categories set clash_rule = 'block' where event_id = $1 and category = 'Coffee'`, [WINTER])
      await as(actors.yousif)
      await refused(q, AWARD, [DEMO_APP, B.C1], 'clash_blocked')
      await admin()
      await q(`update event_categories set clash_rule = 'warn' where event_id = $1 and category = 'Coffee'`, [WINTER])

      await as(actors.yousif)
      await q(AWARD, [DEMO_APP, B.C1])
      await refused(q, AWARD, [DEMO_APP, B.F1], 'vendor_limit')
      await refused(q, AWARD, [gahwa, B.C1], 'booth_taken')
      // Coffee cap is 3: Karak Corner, Brew 973 and now Qahwa House.
      await refused(q, AWARD, [gahwa, B.F7], 'cap_reached')

      await admin()
      await q(`update booths set status = 'blocked' where id = $1`, [B.F7])
      await q(`update booths set price_override_fils = null, tier_id = null where id = $1`, [B.F8])
      await q(`update event_categories set cap = null where event_id = $1 and category = 'Coffee'`, [WINTER])
      await as(actors.yousif)
      await refused(q, AWARD, [gahwa, B.F7], 'booth_blocked')
      await refused(q, AWARD, [gahwa, B.F8], 'booth_unpriced')

      await admin()
      await q(`update events set status = 'draft' where id = $1`, [WINTER])
      await as(actors.yousif)
      await refused(q, AWARD, [gahwa, B.A3], 'event_not_open')
    })
  })

  it('an organizer can offer a booth the vendor did not pick; it is added to their choices', async () => {
    await tx(async ({ q, as, admin }) => {
      await as(actors.fatima)
      const r = (await q(AWARD, [DEMO_APP, B.A3])).rows[0]!.r
      expect(r.label).toBe('A3')
      await admin()
      expect((await q(`select rank, state from application_choices where application_id = $1 and booth_id = $2`, [DEMO_APP, B.A3])).rows)
        .toEqual([{ rank: 4, state: 'awarded' }])
    })
  })

  it('only owners and managers of the organizer can award', async () => {
    for (const actor of [actors.noora, actors.ali, actors.hamad, actors.qahwa, actors.stranger]) {
      await tx(async ({ q, as }) => {
        await as(actor)
        await refused(q, AWARD, [DEMO_APP, B.C1], 'forbidden')
      })
    }
    await tx(async ({ q, as }) => {
      await as(actors.anon)
      await q('savepoint s')
      await expect(q(AWARD, [DEMO_APP, B.C1])).rejects.toThrow(/permission denied/)
    })
  })

  it('a vendor sees their award and invoice; another vendor sees neither', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      const r = (await q(AWARD, [DEMO_APP, B.C1])).rows[0]!.r
      await as(actors.qahwa)
      expect((await q(`select id from awards where id = $1`, [r.awardId])).rows).toHaveLength(1)
      expect((await q(`select number from invoices where id = $1`, [r.invoiceId])).rows).toHaveLength(1)
      await as(actors.brew)
      expect((await q(`select id from awards where id = $1`, [r.awardId])).rows).toHaveLength(0)
      expect((await q(`select number from invoices where id = $1`, [r.invoiceId])).rows).toHaveLength(0)
    })
  })
})

describe('two organizers awarding the same booth at the same moment', () => {
  it('exactly one wins; the other is told the booth is taken', async () => {
    const setup = await pool.connect()
    const snapshot = async () => ({
      seq: (await setup.query(`select next_number from private.invoice_sequences where organization_id = $1`, [LAMAH])).rows[0]!.next_number,
      apps: (await setup.query(`select id, status, decline_reason, updated_at from applications where event_id = $1 order by id`, [WINTER])).rows,
      choices: (await setup.query(`select c.id, c.state from application_choices c join applications a on a.id = c.application_id where a.event_id = $1 order by c.id`, [WINTER])).rows,
    })
    const before = await snapshot()
    const started = (await setup.query(`select now() as t`)).rows[0]!.t
    const gahwa = (await setup.query(`select a.id from applications a join vendors v on v.id = a.vendor_id where a.event_id = $1 and v.business_name = 'Gahwa Lab'`, [WINTER])).rows[0]!.id

    const a = await pool.connect()
    const b = await pool.connect()
    const signIn = async (c: typeof a, user: string) => {
      await c.query('begin')
      await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: user, role: 'authenticated' })])
      await c.query('set local role authenticated')
    }
    try {
      await signIn(a, ids.users.yousif)
      await signIn(b, ids.users.fatima)
      const first = await a.query(AWARD, [DEMO_APP, B.C1]) // holds the event lock until commit
      const second = b.query(AWARD, [gahwa, B.C1]).then(
        (r) => ({ ok: true as const, r }),
        (e: { detail?: string }) => ({ ok: false as const, detail: e.detail }),
      )
      // The second call is waiting on the first, not racing it.
      let waiting = false
      for (let i = 0; i < 50 && !waiting; i++) {
        const w = await setup.query(`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and query like '%award_booth%'`)
        waiting = w.rows[0]!.n > 0
        if (!waiting) await new Promise((res) => setTimeout(res, 20))
      }
      expect(waiting).toBe(true)
      await a.query('commit')
      const outcome = await second
      await b.query('rollback')
      expect(first.rows[0]!.r.label).toBe('C1')
      expect(outcome).toEqual({ ok: false, detail: 'booth_taken' })
      const live = await setup.query(`select application_id from awards where booth_id = $1 and status in ('pending_payment', 'confirmed')`, [B.C1])
      expect(live.rows).toEqual([{ application_id: DEMO_APP }])
    } finally {
      await a.query('rollback').catch(() => {})
      await b.query('rollback').catch(() => {})
      a.release()
      b.release()
      // Put the seed back: invoices are immutable, so the cleanup runs with triggers off.
      await setup.query('begin')
      await setup.query(`set local session_replication_role = replica`)
      await setup.query(`delete from invoice_lines where invoice_id in (select id from invoices where issued_at >= $1)`, [started])
      await setup.query(`delete from invoices where issued_at >= $1`, [started])
      await setup.query(`delete from awards where awarded_at >= $1`, [started])
      await setup.query(`delete from audit_log where at >= $1`, [started])
      await setup.query(`delete from notifications where created_at >= $1`, [started])
      await setup.query(`update booths set status = 'open' where id = $1`, [B.C1])
      await setup.query(`update private.invoice_sequences set next_number = $2 where organization_id = $1`, [LAMAH, before.seq])
      for (const x of before.apps) {
        await setup.query(`update applications set status = $2, decline_reason = $3, updated_at = $4 where id = $1`, [x.id, x.status, x.decline_reason, x.updated_at])
      }
      for (const x of before.choices) await setup.query(`update application_choices set state = $2 where id = $1`, [x.id, x.state])
      await setup.query('commit')
      expect(await snapshot()).toEqual(before)
      setup.release()
    }
  })
})

describe('decide_application', () => {
  it('waitlists, declines with a reason the vendor can read, and reopens', async () => {
    await tx(async ({ q, as, admin }) => {
      await as(actors.yousif)
      expect((await q(DECIDE, [DEMO_APP, 'waitlist', null])).rows[0]!.r.status).toBe('waitlisted')
      await refused(q, DECIDE, [DEMO_APP, 'waitlist', null], 'not_waiting')
      await refused(q, DECIDE, [DEMO_APP, 'decline', '  '], 'reason_required')
      await refused(q, DECIDE, [DEMO_APP, 'decline', 'x'.repeat(501)], 'reason_too_long')
      await refused(q, DECIDE, [DEMO_APP, 'shrug', null], 'bad_decision')
      const r = (await q(DECIDE, [DEMO_APP, 'decline', ' We already have enough coffee. '])).rows[0]!.r
      expect(r).toMatchObject({ status: 'declined', declineReason: 'We already have enough coffee.' })

      await as(actors.qahwa)
      expect((await q(`select status, decline_reason from applications where id = $1`, [DEMO_APP])).rows[0])
        .toEqual({ status: 'declined', decline_reason: 'We already have enough coffee.' })
      expect((await q(`select distinct state from application_choices where application_id = $1`, [DEMO_APP])).rows).toEqual([{ state: 'passed' }])

      // Reopen: choices come back where the booth is still free.
      await admin()
      await q(`update booths set status = 'awarded' where id = $1`, [B.D1])
      await as(actors.yousif)
      expect((await q(DECIDE, [DEMO_APP, 'reopen', null])).rows[0]!.r).toMatchObject({ status: 'submitted', declineReason: null })
      await admin()
      expect((await q(`select b.label, c.state from application_choices c join booths b on b.id = c.booth_id where application_id = $1 order by rank`, [DEMO_APP])).rows)
        .toEqual([{ label: 'C1', state: 'pending' }, { label: 'F1', state: 'pending' }, { label: 'D1', state: 'passed' }])
      expect((await q(`select action from audit_log where entity_id = $1 order by id`, [DEMO_APP])).rows.map((x) => x.action))
        .toEqual(['application.waitlist', 'application.decline', 'application.reopen'])
    })
  })

  it('an awarded request cannot be declined, and only owners and managers decide', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.noora)
      await refused(q, DECIDE, [DEMO_APP, 'waitlist', null], 'forbidden')
      await as(actors.hamad)
      await refused(q, DECIDE, [DEMO_APP, 'decline', 'no'], 'forbidden')
      await as(actors.qahwa)
      await refused(q, DECIDE, [DEMO_APP, 'reopen', null], 'forbidden')
      await as(actors.yousif)
      await q(AWARD, [DEMO_APP, B.C1])
      await refused(q, DECIDE, [DEMO_APP, 'decline', 'Changed our mind'], 'not_waiting')
    })
  })
})

describe('award_uncontested', () => {
  const BULK = `select award_uncontested($1::uuid) as r`

  it('awards each top choice nobody else asked for, and nothing contested', async () => {
    await tx(async ({ q, as }) => {
      const pearl = await appOf(q, SPRING, 'Pearl Thread')
      await as(actors.yousif)
      const r = (await q(BULK, [SPRING])).rows[0]!.r
      expect(r.awarded.map((x: { applicationId: string; label: string }) => [x.applicationId, x.label])).toEqual([[pearl, 'B2']])
      expect(r.skipped).toEqual([])
      // D1 (Nour Skincare and Oud & Amber) and A1 (Saj Street and Zaatar & Co.) are contested.
      expect((await q(BULK, [SPRING])).rows[0]!.r).toEqual({ awarded: [], skipped: [] })
    })
  })

  it('skips a request that fails a check instead of stopping', async () => {
    await tx(async ({ q, as, admin }) => {
      const pearl = await appOf(q, SPRING, 'Pearl Thread')
      const b2 = await boothOf(q, SPRING, 'B2')
      await admin()
      await q(`update event_categories set cap = 1 where event_id = $1 and category = 'Fashion'`, [SPRING]) // Abaya Lane holds it
      await as(actors.yousif)
      const r = (await q(BULK, [SPRING])).rows[0]!.r
      expect(r).toEqual({ awarded: [], skipped: [{ applicationId: pearl, boothId: b2, code: 'cap_reached' }] })
      await admin()
      expect((await q(`select status from booths where id = $1`, [b2])).rows[0]!.status).toBe('open')
    })
  })

  it('is for owners and managers of the organizer only', async () => {
    for (const actor of [actors.noora, actors.hamad, actors.qahwa]) {
      await tx(async ({ q, as }) => {
        await as(actor)
        await refused(q, BULK, [SPRING], 'forbidden')
      })
    }
  })
})
