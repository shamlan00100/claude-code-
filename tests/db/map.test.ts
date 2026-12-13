/** M2: zones and the public map read model (booth_demand, booth_occupants). */
import { actors, failsAs, ids, queryAs, tx } from './db'

const WINTER = ids.events.winter
const SPRING = (ids.events as Record<string, string>).spring
const KHAMIS_DRAFT = ids.events.khamisDraft
const F1 = ids.booths.F1
const RLS = /row-level security|permission denied/

const demand = (rows: { booth_id: string; requests: number }[]) => Object.fromEntries(rows.map((r) => [r.booth_id, r.requests]))

describe('booth_demand', () => {
  it('gives anyone who can see the event the open request count per booth, never who asked', async () => {
    for (const a of [actors.anon, actors.qahwa, actors.yousif]) {
      const rows = await queryAs(a, 'select * from booth_demand($1)', [WINTER])
      expect(Object.keys(rows[0]).sort()).toEqual(['booth_id', 'requests'])
      expect(demand(rows)[F1]).toBe(6)
    }
  })

  it('counts only submitted applications and pending choices', async () => {
    const total = await queryAs(actors.yousif, 'select sum(requests)::int n from booth_demand($1)', [WINTER])
    const direct = await queryAs(
      actors.yousif,
      `select count(*)::int n from application_choices c join applications a on a.id = c.application_id
       where a.event_id = $1 and a.status = 'submitted' and c.state = 'pending'`,
      [WINTER],
    )
    expect(total[0].n).toBe(direct[0].n)
  })

  it('reveals nothing about events the caller cannot see', async () => {
    expect(await queryAs(actors.qahwa, 'select * from booth_demand($1)', [KHAMIS_DRAFT])).toEqual([])
    expect(await queryAs(actors.anon, 'select * from booth_demand($1)', [KHAMIS_DRAFT])).toEqual([])
  })
})

describe('booth_occupants', () => {
  it('shows names on maps that show vendor names', async () => {
    const rows = await queryAs(actors.anon, 'select * from booth_occupants($1)', [WINTER])
    expect(rows).toHaveLength(22)
    expect(rows.every((r) => r.business_name && r.category)).toBe(true)
  })

  it('hides names but keeps categories when the organizer hides names; members still see them', async () => {
    const vendorView = await queryAs(actors.qahwa, 'select * from booth_occupants($1)', [SPRING])
    expect(vendorView).toHaveLength(4)
    expect(vendorView.every((r) => r.business_name === null && r.category)).toBe(true)
    const memberView = await queryAs(actors.ali, 'select * from booth_occupants($1)', [SPRING])
    expect(memberView.every((r) => r.business_name)).toBe(true)
  })

  it('reveals nothing about events the caller cannot see', async () => {
    expect(await queryAs(actors.qahwa, 'select * from booth_occupants($1)', [KHAMIS_DRAFT])).toEqual([])
  })
})

describe('zones', () => {
  it('the generated plan has zones with booths, and a rough-brief flag', async () => {
    const rows = await queryAs(
      actors.anon,
      `select z.name, count(b.id)::int booths from zones z join floor_plans p on p.id = z.floor_plan_id
       left join booths b on b.zone_id = z.id where p.event_id = $1 group by z.name order by z.name`,
      [SPRING],
    )
    expect(rows.map((r) => r.name)).toEqual(['Accessories', 'Fashion', 'Food', 'General'])
    expect(rows.every((r) => r.booths > 0)).toBe(true)
    const plan = await queryAs(actors.anon, 'select area_sqm, is_approximate, brief from floor_plans where event_id = $1', [SPRING])
    expect(plan[0]).toMatchObject({ area_sqm: '1000.00', is_approximate: true })
    expect(plan[0].brief.zones).toHaveLength(3)
  })

  it('managers edit zones; door staff, vendors and other organizers cannot', async () => {
    const sql = `update zones set name = 'Renamed' where floor_plan_id = (select id from floor_plans where event_id = $1) returning id`
    expect((await queryAs(actors.yousif, sql, [SPRING])).length).toBeGreaterThan(0)
    for (const a of [actors.ali, actors.qahwa, actors.hamad]) expect(await queryAs(a, sql, [SPRING])).toHaveLength(0)
  })

  it('a zone cannot be created under another organization', async () => {
    const msg = await failsAs(
      actors.hamad,
      `insert into zones (organization_id, floor_plan_id, name, x, y, width, depth)
       values ($1, (select id from floor_plans where event_id = $2), 'x', 0, 0, 1, 1)`,
      [ids.orgs.khamis, SPRING],
    )
    expect(msg).toMatch(/does not match its parent|row-level security/)
    expect(
      await failsAs(
        actors.hamad,
        `insert into zones (organization_id, floor_plan_id, name, x, y, width, depth)
         values ($1, (select id from floor_plans where event_id = $2), 'x', 0, 0, 1, 1)`,
        [ids.orgs.lamah, SPRING],
      ),
    ).toMatch(RLS)
  })

  it("a booth's zone must be on the booth's own floor plan", () =>
    tx(async ({ q }) => {
      const other = (await q(`select z.id from zones z join floor_plans p on p.id = z.floor_plan_id where p.event_id = $1 limit 1`, [SPRING])).rows[0].id
      await expect(q(`update booths set zone_id = $1 where id = $2`, [other, F1])).rejects.toThrow(/another floor plan/)
    }))
})
