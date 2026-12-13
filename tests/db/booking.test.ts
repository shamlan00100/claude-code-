/** M6: vendor requests go through submit_application / withdraw_application / hold_booth / accept_invite. */
import { actors, ids, tx } from './db'

const WINTER = ids.events.winter
const KHAMIS_SPRING = ids.events.khamisSpring
const KHAMIS_DRAFT = ids.events.khamisDraft
const B = ids.booths as Record<string, string>
const DEMO_APP = ids.demoApplication as string
const ANSWERS = { what: 'Specialty coffee', power: '1 socket', cooking: false }

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows from pg are untyped
type Q = (text: string, params?: unknown[]) => Promise<{ rows: Record<string, any>[] }>

const SUBMIT = `select submit_application($1::uuid, $2::uuid[], $3::jsonb, $4::jsonb, $5::timestamptz) as r`
const submit = async (q: Q, event: string, choices: string[], answers: object = ANSWERS, addons: object[] = [], version: string | null = null) =>
  (await q(SUBMIT, [event, choices, JSON.stringify(addons), JSON.stringify(answers), version])).rows[0]!.r

/** Expect a call to be refused with this code (error detail), without aborting the transaction. */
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
const submitRefused = (q: Q, event: string, choices: string[], code: string, answers: object = ANSWERS, addons: object[] = []) =>
  refused(q, SUBMIT, [event, choices, JSON.stringify(addons), JSON.stringify(answers), null], code)

/** Keep the deadline in the future whatever today's date is. */
const openWinter = async (q: Q, admin: () => Promise<void>, extra = '') => {
  await admin()
  await q(`update events set application_deadline = now() + interval '7 days' ${extra} where id = $1`, [WINTER])
}

describe('submit_application', () => {
  it('a vendor updates their ranked request; choices, add-ons and answers are replaced', async () => {
    await tx(async ({ q, as, admin }) => {
      await openWinter(q, admin)
      const addon = (await q(`select id from addons where event_id = $1 and name = 'Extra power'`, [WINTER])).rows[0]!.id
      await as(actors.qahwa)
      const r = await submit(q, WINTER, [B.A3!, B.C1!], { ...ANSWERS, stray: 'x' }, [{ addonId: addon, quantity: 2 }])
      expect(r).toMatchObject({ applicationId: DEMO_APP, status: 'submitted' })
      const choices = (await q(`select booth_id, rank from application_choices where application_id = $1 order by rank`, [DEMO_APP])).rows
      expect(choices).toEqual([{ booth_id: B.A3, rank: 1 }, { booth_id: B.C1, rank: 2 }])
      expect((await q(`select quantity from application_addons where application_id = $1`, [DEMO_APP])).rows).toEqual([{ quantity: 2 }])
      expect((await q(`select answers from applications where id = $1`, [DEMO_APP])).rows[0]!.answers).toEqual(ANSWERS)
    })
  })

  it('refuses taken, duplicate, too many or no booths', async () => {
    await tx(async ({ q, as, admin }) => {
      await openWinter(q, admin)
      await as(actors.qahwa)
      await submitRefused(q, WINTER, [B.A1!], 'booth_taken')
      await submitRefused(q, WINTER, [B.A3!, B.A3!], 'duplicate')
      await submitRefused(q, WINTER, [B.A3!, B.A4!, B.A5!, B.A7!], 'too_many')
      await submitRefused(q, WINTER, [], 'no_choices')
      await submitRefused(q, WINTER, [B.A3!], 'answers_missing', { what: 'Coffee' })
      await submitRefused(q, WINTER, [B.A3!], 'answers_missing', { ...ANSWERS, power: 'Ten sockets' })
      await submitRefused(q, WINTER, [B.A3!], 'answers_missing', { ...ANSWERS, cooking: 'no' })
    })
  })

  it('refuses after the deadline, on a closed or draft event, and for a decided request', async () => {
    await tx(async ({ q, as, admin }) => {
      await admin()
      await q(`update events set application_deadline = now() - interval '1 minute' where id = $1`, [WINTER])
      await as(actors.qahwa)
      await submitRefused(q, WINTER, [B.A3!], 'deadline_passed')
      await submitRefused(q, KHAMIS_DRAFT, [B.A3!], 'not_open')
      await openWinter(q, admin, `, status = 'closed'`)
      await as(actors.qahwa)
      await submitRefused(q, WINTER, [B.A3!], 'not_open')
      await openWinter(q, admin, `, status = 'open'`)
      await as(actors.brew) // already awarded a booth at Winter
      await submitRefused(q, WINTER, [B.A3!], 'decided')
    })
  })

  it('refuses without a profile or the required documents', async () => {
    await tx(async ({ q, as, admin }) => {
      await openWinter(q, admin)
      await as(actors.stranger)
      await submitRefused(q, WINTER, [B.A3!], 'no_profile')
      await q(`insert into vendors (owner_user_id, business_name, category) values (auth.uid(), 'Fig & Oud', 'Perfume')`)
      await submitRefused(q, WINTER, [B.A3!], 'documents_missing')
      // Khamis Spring asks for no documents.
      const open = (await q(`select id from booths where event_id = $1 and status = 'open' limit 1`, [KHAMIS_SPRING])).rows[0]!.id
      expect(await submit(q, KHAMIS_SPRING, [open], {})).toMatchObject({ status: 'submitted' })
    })
  })

  it('a block clash rule refuses a booth next to the same category', async () => {
    await tx(async ({ q, as, admin }) => {
      await openWinter(q, admin)
      await q(`update event_categories set clash_rule = 'block' where event_id = $1 and category = 'Coffee'`, [WINTER])
      await as(actors.qahwa)
      await submitRefused(q, WINTER, [B.C1!], 'clash_blocked') // next to C2, Karak Corner (Coffee)
      await submit(q, WINTER, [B.A3!])
    })
  })

  it('refuses add-ons that are sold out or from another event', async () => {
    await tx(async ({ q, as, admin }) => {
      await openWinter(q, admin)
      const addon = (await q(`select id from addons where event_id = $1 and name = 'Storage locker'`, [WINTER])).rows[0]!.id
      await q(`update addons set stock_used = 9 where id = $1`, [addon])
      await as(actors.qahwa)
      await submitRefused(q, WINTER, [B.A3!], 'addon_sold_out', ANSWERS, [{ addonId: addon, quantity: 2 }])
      await submitRefused(q, WINTER, [B.A3!], 'addon_invalid', ANSWERS, [{ addonId: '00000000-0000-4000-8000-000000000000' }])
      await submit(q, WINTER, [B.A3!], ANSWERS, [{ addonId: addon, quantity: 1 }])
    })
  })

  it('refuses a stale version from another device', async () => {
    await tx(async ({ q, as, admin }) => {
      await openWinter(q, admin)
      await as(actors.qahwa)
      const first = await submit(q, WINTER, [B.A3!])
      await submit(q, WINTER, [B.A4!], ANSWERS, [], first.version)
      // (Within one transaction updated_at does not move, so stand in an older version.)
      await refused(q, SUBMIT, [WINTER, [B.A5!], '[]', JSON.stringify(ANSWERS), '2026-01-01T00:00:00Z'], 'stale')
    })
  })

  it('vendors can no longer write requests directly', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.qahwa)
      await q('savepoint s')
      await expect(q(`insert into application_choices (application_id, booth_id, rank) values ($1, $2, 4)`, [DEMO_APP, B.F8])).rejects.toThrow(/row-level security/)
      await q('rollback to savepoint s')
      expect((await q(`update applications set status = 'withdrawn' where id = $1 returning id`, [DEMO_APP])).rows).toHaveLength(0)
      expect((await q(`delete from application_addons where application_id = $1 returning addon_id`, [DEMO_APP])).rows).toHaveLength(0)
    })
  })

  it('anonymous visitors cannot call booking functions', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.anon)
      await expect(q(SUBMIT, [WINTER, [B.A3], '[]', '{}', null])).rejects.toThrow(/permission denied/)
    })
  })
})

describe('withdraw_application', () => {
  it('a vendor withdraws an open request and can submit again; not someone else’s or a decided one', async () => {
    await tx(async ({ q, as, admin }) => {
      await openWinter(q, admin)
      await as(actors.brew)
      await refused(q, `select withdraw_application($1)`, [DEMO_APP], 'not_found')
      const brewApp = (await q(`select id from applications where event_id = $1`, [WINTER])).rows[0]!.id
      await refused(q, `select withdraw_application($1)`, [brewApp], 'decided')
      await as(actors.qahwa)
      const r = (await q(`select withdraw_application($1) as r`, [DEMO_APP])).rows[0]!.r
      expect(r.status).toBe('withdrawn')
      expect((await submit(q, WINTER, [B.A3!])).status).toBe('submitted')
    })
  })
})

describe('instant booking holds', () => {
  it('holds one booth for ten minutes; others are refused until it runs out', async () => {
    await tx(async ({ q, as, admin }) => {
      await openWinter(q, admin, `, booking_mode = 'instant'`)
      await as(actors.qahwa)
      await submitRefused(q, WINTER, [B.A3!], 'hold_expired')
      await submitRefused(q, WINTER, [B.A3!, B.A4!], 'instant_one')
      const h = (await q(`select hold_booth($1) as r`, [B.A3])).rows[0]!.r
      const mins = (new Date(h.heldUntil).getTime() - Date.now()) / 60000
      expect(mins).toBeGreaterThan(9)
      expect(mins).toBeLessThanOrEqual(10.1)
      // Holding another booth releases the first.
      await q(`select hold_booth($1)`, [B.A4])
      expect((await q(`select status from booths where id = $1`, [B.A3])).rows[0]!.status).toBe('open')
      await q(`select hold_booth($1)`, [B.A3])

      await as(actors.stranger)
      await q(`insert into vendors (owner_user_id, business_name, category) values (auth.uid(), 'Fig & Oud', 'Perfume')`)
      await refused(q, `select hold_booth($1)`, [B.A3], 'booth_held')
      await submitRefused(q, WINTER, [B.A3!], 'booth_held')
      const holds = (await q(`select * from booth_holds($1)`, [WINTER])).rows
      expect(holds).toEqual([expect.objectContaining({ booth_id: B.A3, mine: false })])

      await as(actors.qahwa)
      expect((await submit(q, WINTER, [B.A3!])).status).toBe('submitted')

      await admin()
      await q(`update booths set held_until = now() - interval '1 second' where id = $1`, [B.A3])
      await as(actors.stranger)
      await q(`select hold_booth($1)`, [B.A3]) // an expired hold is open again
    })
  })

  it('only instant events hold booths, and only the holder releases', async () => {
    await tx(async ({ q, as, admin }) => {
      await openWinter(q, admin)
      await as(actors.qahwa)
      await refused(q, `select hold_booth($1)`, [B.A3], 'not_instant')
      await openWinter(q, admin, `, booking_mode = 'instant'`)
      await as(actors.qahwa)
      await q(`select hold_booth($1)`, [B.A3])
      await as(actors.brew)
      await q(`select release_hold($1)`, [B.A3])
      expect((await q(`select status from booths where id = $1`, [B.A3])).rows[0]!.status).toBe('held')
      await as(actors.qahwa)
      await q(`select release_hold($1)`, [B.A3])
      expect((await q(`select status from booths where id = $1`, [B.A3])).rows[0]!.status).toBe('open')
    })
  })
})

describe('invite-only events', () => {
  it('the invite link makes the event visible to that vendor only', async () => {
    await tx(async ({ q, as, admin }) => {
      await admin()
      await q(`update events set booking_mode = 'invite_only', invite_token = 'tok_0123456789abcdef', application_deadline = now() + interval '7 days' where id = $1`, [KHAMIS_SPRING])
      // Clay Room already applied there; Qahwa has not.
      await as(actors.qahwa)
      expect((await q(`select id from events where id = $1`, [KHAMIS_SPRING])).rows).toHaveLength(0)
      await refused(q, `select accept_invite($1)`, ['wrong-token-000000000'], 'invite_invalid')
      const r = (await q(`select accept_invite($1) as r`, ['tok_0123456789abcdef'])).rows[0]!.r
      expect(r).toMatchObject({ eventId: KHAMIS_SPRING, slug: 'spring-souq-2027' })
      expect((await q(`select id from events where id = $1`, [KHAMIS_SPRING])).rows).toHaveLength(1)
      expect((await q(`select status from applications where event_id = $1`, [KHAMIS_SPRING])).rows).toEqual([{ status: 'draft' }])
      await as(actors.brew)
      expect((await q(`select id from events where id = $1`, [KHAMIS_SPRING])).rows).toHaveLength(0)
    })
  })
})
