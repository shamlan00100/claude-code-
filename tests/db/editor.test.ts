/** M3: the floor plan editor's write path (save_floor_plan, renumbering, derived attributes, lock, drawings bucket). */
import { addRows, derive, islandRects, renumber, rowRects, toPayload, type EdLayout } from '../../src/features/floor-plan/editor/model'
import { actors, failsAs, ids, queryAs, tx, type Actor } from './db'

const plans = ids.floorPlans as unknown as Record<'winter' | 'spring' | 'summerDraft' | 'khamisDraft', string>
const DRAFT = plans.summerDraft
const SPRING = plans.spring
const LAMAH = ids.orgs.lamah
const RLS = /row-level security|permission denied|cannot edit/

/** A plan exactly as save_floor_plan takes it, read back from the tables. */
const DUMP = `
select jsonb_build_object(
  'width', p.width_m, 'depth', p.depth_m, 'approximate', p.is_approximate, 'background', p.background,
  'sections', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'letter', s.letter, 'name', s.name,
      'numbering_direction', s.numbering_direction, 'start_number', s.start_number, 'prefix_style', s.prefix_style))
    from sections s where s.floor_plan_id = p.id), '[]'),
  'zones', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'name', z.name, 'purpose', z.purpose, 'categories', z.categories,
      'x', z.x, 'y', z.y, 'width', z.width, 'depth', z.depth, 'sort', z.sort)) from zones z where z.floor_plan_id = p.id), '[]'),
  'landmarks', coalesce((select jsonb_agg(jsonb_build_object('kind', l.kind, 'label', l.label, 'x', l.x, 'y', l.y, 'width', l.width, 'depth', l.depth))
    from landmarks l where l.floor_plan_id = p.id), '[]'),
  'booths', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'section_id', b.section_id, 'zone_id', b.zone_id,
      'x', b.x, 'y', b.y, 'width', b.width, 'depth', b.depth, 'front', b.front_side, 'blocked', b.status = 'blocked',
      'label', b.label, 'label_is_manual', b.label_is_manual, 'booth_type_id', b.booth_type_id, 'tier_id', b.tier_id,
      'footfall_score', b.footfall_score)) from booths b where b.floor_plan_id = p.id), '[]')
) layout, p.updated_at::text version from floor_plans p where p.id = $1`

type Payload = ReturnType<typeof toPayload>

/** The draft hall with an A row, a B/C island and an entrance, drawn with the editor's own tools. */
function drawnLayout(): EdLayout {
  const size = { width: 3, depth: 3 }
  const empty: EdLayout = { width: 48, depth: 34, approximate: false, background: null, sections: [], zones: [], booths: [], landmarks: [] }
  let { layout } = addRows(empty, [rowRects({ x: 6, y: 3 }, { x: 30, y: 3 }, size, 48), ...islandRects({ x: 8, y: 14 }, { x: 26, y: 14 }, size, 48)])
  layout = { ...layout, landmarks: [{ id: 'e', kind: 'entrance', label: null, x: 22, y: 33, width: 4, depth: 1 }] }
  layout.sections = layout.sections.map((s) => (s.letter === 'C' ? { ...s, direction: 'snake' as const } : s.letter === 'B' ? { ...s, direction: 'rtl' as const } : s))
  return renumber(layout, false)
}

async function save(actor: Actor, plan: string, payload: unknown, version?: string) {
  return tx(async ({ q, as }) => {
    await as(actor)
    const r = await q('select save_floor_plan($1, $2, $3) r', [plan, JSON.stringify(payload), version ?? null])
    return r.rows[0].r as { version: string; labels: Record<string, string> }
  })
}

describe('save_floor_plan', () => {
  it('a manager saves a drawn layout; the database numbers and derives exactly as the editor does', async () => {
    const layout = drawnLayout()
    const attrs = derive(layout)
    const payload = toPayload(layout, attrs)
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      const { r } = (await q('select save_floor_plan($1, $2) r', [DRAFT, JSON.stringify(payload)])).rows[0]
      for (const b of layout.booths) expect(r.labels[b.id], b.label).toBe(b.label)
      const rows = (await q(
        `select b.id, b.is_corner, b.open_sides, b.distances_m, b.footfall_score, b.footfall,
           (select coalesce(array_agg(n.label order by n.label), '{}') from booths n where n.id = any(b.neighbour_ids)) neighbours
         from booths b where b.floor_plan_id = $1`, [DRAFT])).rows
      expect(rows).toHaveLength(layout.booths.length)
      for (const row of rows) {
        const a = attrs.get(row.id)!
        expect({ id: row.id, corner: row.is_corner, open: row.open_sides, dist: row.distances_m, level: row.footfall, n: row.neighbours })
          .toEqual({ id: row.id, corner: a.isCorner, open: a.openSides, dist: a.distances, level: a.footfall, n: [...a.neighbours].sort() })
        expect(row.footfall_score).toBeCloseTo(a.footfallScore!, 3)
      }
    })
  })

  it('a second save with the returned version works; a stale version is refused', async () => {
    const payload = toPayload(drawnLayout(), new Map())
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      const first = (await q('select save_floor_plan($1, $2) r', [DRAFT, JSON.stringify(payload)])).rows[0].r
      await q('select save_floor_plan($1, $2, $3)', [DRAFT, JSON.stringify(payload), first.version])
      await expect(q('select save_floor_plan($1, $2, $3)', [DRAFT, JSON.stringify(payload), first.version])).rejects.toThrow(/changed by someone else/)
    })
  })

  it('only owners and managers of the organizer can save', async () => {
    const payload = toPayload(drawnLayout(), new Map())
    await save(actors.fatima, DRAFT, payload)
    for (const a of [actors.noora, actors.ali, actors.hamad, actors.qahwa, actors.stranger, actors.anon]) {
      expect(await failsAs(a, 'select save_floor_plan($1, $2)', [DRAFT, JSON.stringify(payload)]), a.name).toMatch(RLS)
    }
  })

  it('rejects layouts without the four lists or without ids', async () => {
    expect(await failsAs(actors.yousif, 'select save_floor_plan($1, $2)', [DRAFT, '{"booths": []}'])).toMatch(/needs booths, sections/)
    const bad = { booths: [{ x: 1 }], sections: [], zones: [], landmarks: [] }
    expect(await failsAs(actors.yousif, 'select save_floor_plan($1, $2)', [DRAFT, JSON.stringify(bad)])).toMatch(/needs an id/)
  })
})

describe('a published plan', () => {
  it('keeps every number; moved booths stay put by label, new booths take the next free number', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      const { layout, version } = (await q(DUMP, [SPRING])).rows[0] as { layout: Payload; version: string }
      const before = Object.fromEntries(layout.booths.map((b) => [b.id, b.label]))
      // Shuffle the layout's positions, then add a booth to the first section.
      const xs = layout.booths.map((b) => b.x).reverse()
      layout.booths.forEach((b, i) => (b.x = xs[i]!))
      const section = layout.sections[0]!
      const max = Math.max(...layout.booths.filter((b) => b.section_id === section.id).map((b) => Number(b.label.replace(/\D/g, ''))))
      const fresh = { ...layout.booths[0]!, id: crypto.randomUUID(), section_id: section.id, x: 0, y: 0, label: '', label_is_manual: false }
      layout.booths.push(fresh)
      const r = (await q('select save_floor_plan($1, $2, $3) r', [SPRING, JSON.stringify(layout), version])).rows[0].r
      for (const [id, label] of Object.entries(before)) expect(r.labels[id]).toBe(label)
      expect(r.labels[fresh.id]).toBe(`${section.letter}${max + 1}`)
    })
  })

  it('refuses to remove booths with requests or an award', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      const { layout } = (await q(DUMP, [plans.winter])).rows[0] as { layout: Payload }
      layout.booths = layout.booths.filter((b) => b.label !== 'F1')
      await expect(q('select save_floor_plan($1, $2)', [plans.winter, JSON.stringify(layout)])).rejects.toThrow(/F1 have requests or an award/)
    })
  })

  it('keeps held and awarded booths booked even if the layout says blocked', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      const { layout } = (await q(DUMP, [plans.winter])).rows[0] as { layout: Payload }
      layout.booths.forEach((b) => (b.blocked = true))
      await q('select save_floor_plan($1, $2)', [plans.winter, JSON.stringify(layout)])
      const counts = (await q(`select status, count(*)::int n from booths where floor_plan_id = $1 group by status`, [plans.winter])).rows
      expect(counts.find((c) => c.status === 'open')).toBeUndefined()
      expect(counts.find((c) => c.status === 'awarded')?.n).toBe(22)
    })
  })

  it('new booths need a section once numbers are locked', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      const { layout } = (await q(DUMP, [SPRING])).rows[0] as { layout: Payload }
      layout.booths.push({ ...layout.booths[0]!, id: crypto.randomUUID(), section_id: null, x: 1, y: 1 })
      await expect(q('select save_floor_plan($1, $2)', [SPRING, JSON.stringify(layout)])).rejects.toThrow(/need a section/)
    })
  })
})

describe('lock_booth_numbers', () => {
  it('locks a draft after saving, and only for owners and managers', async () => {
    expect(await failsAs(actors.noora, 'select lock_booth_numbers($1)', [DRAFT])).toMatch(RLS)
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      await q('select save_floor_plan($1, $2)', [DRAFT, JSON.stringify(toPayload(drawnLayout(), new Map()))])
      await q('select lock_booth_numbers($1)', [DRAFT])
      expect((await q('select numbers_locked from floor_plans where id = $1', [DRAFT])).rows[0].numbers_locked).toBe(true)
      await expect(q('update floor_plans set numbers_locked = false where id = $1', [DRAFT])).rejects.toThrow(/locked/)
    })
  })
})

describe('venue-plans bucket', () => {
  const put = (actor: Actor, org: string) =>
    tx(async ({ q, as }) => {
      await as(actor)
      await q(`insert into storage.objects (bucket_id, name) values ('venue-plans', $1)`, [`${org}/${DRAFT}/hall.png`])
    })

  it('org members upload drawings into their organization folder only', async () => {
    await put(actors.yousif, LAMAH)
    await expect(put(actors.hamad, LAMAH)).rejects.toThrow(RLS)
    await expect(put(actors.qahwa, LAMAH)).rejects.toThrow(RLS)
    await expect(put(actors.yousif, 'not-a-uuid')).rejects.toThrow(RLS)
  })

  it('drawings are visible to the organization only', async () => {
    await tx(async ({ q, as, admin }) => {
      await admin()
      await q(`insert into storage.objects (bucket_id, name) values ('venue-plans', $1)`, [`${LAMAH}/${DRAFT}/hall.png`])
      for (const [a, n] of [[actors.ali, 1], [actors.hamad, 0], [actors.qahwa, 0], [actors.anon, 0]] as const) {
        await as(a)
        expect((await q(`select name from storage.objects where bucket_id = 'venue-plans'`)).rows, a.name).toHaveLength(n)
      }
    })
  })
})

describe('reads are unchanged by M3', () => {
  it('vendors still cannot see draft plans', async () => {
    expect(await queryAs(actors.qahwa, 'select id from floor_plans where id = $1', [DRAFT])).toEqual([])
  })
})
