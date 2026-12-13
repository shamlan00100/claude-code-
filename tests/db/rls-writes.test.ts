/** Who may change what. Every statement runs in a rolled-back transaction. */
import { actors, failsAs, ids, queryAs, tx } from './db'

const LAMAH = ids.orgs.lamah
const KHAMIS = ids.orgs.khamis
const WINTER = ids.events.winter
const KHAMIS_DRAFT = ids.events.khamisDraft
const QAHWA = ids.vendors['qahwa-house' as keyof typeof ids.vendors]
const BREW = ids.vendors['brew-973' as keyof typeof ids.vendors]
const DEMO_APP = ids.demoApplication as string
const RLS = /row-level security|permission denied/

describe('organizations and events', () => {
  it('managers edit their own events; door staff and other organizers cannot', async () => {
    const sql = `update events set description = 'x' where id = $1 returning id`
    expect(await queryAs(actors.yousif, sql, [WINTER])).toHaveLength(1)
    expect(await queryAs(actors.ali, sql, [WINTER])).toHaveLength(0)
    expect(await queryAs(actors.noora, sql, [WINTER])).toHaveLength(0)
    expect(await queryAs(actors.hamad, sql, [WINTER])).toHaveLength(0)
    expect(await queryAs(actors.qahwa, sql, [WINTER])).toHaveLength(0)
  })

  it('an organizer cannot create an event under another organization', async () => {
    const msg = await failsAs(
      actors.hamad,
      `insert into events (organization_id, name, slug, starts_on, ends_on) values ($1, 'Fake', 'fake', '2027-01-01', '2027-01-02')`,
      [LAMAH],
    )
    expect(msg).toMatch(RLS)
  })

  it('only owners manage members', async () => {
    const sql = `insert into org_members (organization_id, user_id, role) values ($1, $2, 'manager')`
    expect(await failsAs(actors.yousif, sql, [LAMAH, ids.users.stranger])).toMatch(RLS)
    await tx(async ({ q, as }) => {
      await as(actors.fatima)
      await q(sql, [LAMAH, ids.users.stranger])
    })
  })

  it('child rows cannot point at another organization', async () => {
    const msg = await failsAs(
      actors.hamad,
      `insert into tiers (organization_id, event_id, name, price_fils) values ($1, $2, 'Sneaky', 1)`,
      [KHAMIS, WINTER],
    )
    expect(msg).toMatch(/does not match its parent|row-level security/)
  })
})

describe('vendor profiles', () => {
  it('a vendor creates and edits only their own profile', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.stranger)
      await q(`insert into vendors (owner_user_id, business_name, category) values ($1, 'New Co', 'Crafts')`, [ids.users.stranger])
    })
    expect(
      await failsAs(actors.stranger, `insert into vendors (owner_user_id, business_name, category) values ($1, 'Fake', 'Crafts')`, [
        ids.users.fatima,
      ]),
    ).toMatch(RLS)
    expect(await queryAs(actors.qahwa, `update vendors set description = 'x' where id = $1 returning id`, [BREW])).toHaveLength(0)
  })

  it('organizers cannot edit vendor profiles', async () => {
    expect(await queryAs(actors.fatima, `update vendors set business_name = 'x' where id = $1 returning id`, [BREW])).toHaveLength(0)
  })
})

describe('applications', () => {
  it('a vendor applies to a published event but not to a draft one', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.brew)
      await q(`insert into applications (organization_id, event_id, vendor_id, status) values ($1, $2, $3, 'submitted')`, [
        KHAMIS,
        ids.events.khamisSpring,
        BREW,
      ])
    })
    expect(
      await failsAs(actors.brew, `insert into applications (organization_id, event_id, vendor_id, status) values ($1, $2, $3, 'submitted')`, [
        KHAMIS,
        KHAMIS_DRAFT,
        BREW,
      ]),
    ).toMatch(RLS)
  })

  it('a vendor cannot apply as someone else or award themselves', async () => {
    expect(
      await failsAs(actors.qahwa, `insert into applications (organization_id, event_id, vendor_id, status) values ($1, $2, $3, 'submitted')`, [
        KHAMIS,
        ids.events.khamisSpring,
        BREW,
      ]),
    ).toMatch(RLS)
    expect(await failsAs(actors.qahwa, `update applications set status = 'awarded' where id = $1`, [DEMO_APP])).toMatch(RLS)
  })

  it('a vendor edits ranked choices while the request is open', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.qahwa)
      const r = await q(`delete from application_choices where application_id = $1 and rank = 3 returning id`, [DEMO_APP])
      expect(r.rowCount).toBe(1)
      await q(`insert into application_choices (application_id, booth_id, rank) values ($1, $2, 3)`, [DEMO_APP, ids.booths.F8])
    })
  })

  it('a vendor cannot change choices once awarded, or mark a choice awarded', async () => {
    const brewApp = (await queryAs(actors.brew, `select id from applications where event_id = $1`, [WINTER]))[0].id
    expect(await queryAs(actors.brew, `delete from application_choices where application_id = $1 returning id`, [brewApp])).toHaveLength(0)
    expect(
      await failsAs(actors.qahwa, `insert into application_choices (application_id, booth_id, rank, state) values ($1, $2, 4, 'awarded')`, [
        DEMO_APP,
        ids.booths.F8,
      ]),
    ).toMatch(RLS)
  })

  it('managers waitlist or decline, but never award outside award_booth()', async () => {
    expect(await queryAs(actors.yousif, `update applications set status = 'waitlisted' where id = $1 returning id`, [DEMO_APP])).toHaveLength(1)
    expect(await failsAs(actors.yousif, `update applications set status = 'awarded' where id = $1`, [DEMO_APP])).toMatch(RLS)
    expect(await queryAs(actors.noora, `update applications set status = 'declined' where id = $1 returning id`, [DEMO_APP])).toHaveLength(0)
    expect(await queryAs(actors.hamad, `update applications set status = 'declined' where id = $1 returning id`, [DEMO_APP])).toHaveLength(0)
  })
})

describe('server-only tables reject every client write', () => {
  const cases: [string, string, unknown[]][] = [
    ['awards', `insert into awards (organization_id, event_id, booth_id, application_id) values ($1, $2, $3, $4)`, [LAMAH, WINTER, ids.booths.C1, DEMO_APP]],
    [
      'invoices',
      `insert into invoices (organization_id, vendor_id, kind, seq, number, subtotal_fils, vat_fils, total_fils) values ($1, $2, 'deposit', 999, 'X', 0, 0, 0)`,
      [LAMAH, QAHWA],
    ],
    ['payments', `update payments set amount_fils = 1`, []],
    ['audit_log', `insert into audit_log (organization_id, action, entity) values ($1, 'x', 'y')`, [LAMAH]],
    ['booth_renders', `delete from booth_renders`, []],
    ['render_allowances', `update render_allowances set purchased = 100`, []],
    ['notifications', `insert into notifications (channel, template) values ('email', 'x')`, []],
  ]
  for (const actor of [actors.fatima, actors.brew, actors.anon]) {
    it.each(cases)(`${actor.name}: %s`, async (_t, sql, params) => {
      try {
        const rows = await queryAs(actor, sql + (sql.startsWith('insert') ? '' : ' returning 1'), params)
        expect(rows).toHaveLength(0) // update/delete silently match nothing
      } catch (e) {
        expect((e as Error).message).toMatch(RLS)
      }
    })
  }
})

describe('booth designs', () => {
  it('only the vendor edits their design; the organizer can read it', async () => {
    expect(await queryAs(actors.brew, `update booth_designs set name = 'v3' where id = $1 returning id`, [ids.design])).toHaveLength(1)
    expect(await queryAs(actors.fatima, `update booth_designs set name = 'x' where id = $1 returning id`, [ids.design])).toHaveLength(0)
    expect(await queryAs(actors.fatima, `select id from booth_designs where id = $1`, [ids.design])).toHaveLength(1)
    expect(await queryAs(actors.hamad, `select id from booth_designs where id = $1`, [ids.design])).toHaveLength(0)
  })
})
