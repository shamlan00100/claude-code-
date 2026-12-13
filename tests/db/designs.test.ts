/** M9: booth designs — one per vendor and booth, versioned saves, shape checks. */
import { actors, ids, tx } from './db'

const DESIGN = ids.design as string
const D2 = (ids.booths as Record<string, string>).D2!
const A3 = (ids.booths as Record<string, string>).A3!
const BREW = ids.vendors['brew-973' as keyof typeof ids.vendors]
const QAHWA = ids.vendors['qahwa-house' as keyof typeof ids.vendors]
const CONFIG = JSON.stringify({ schemaVersion: 1, preset: 'blank', modules: [] })

async function refused(p: Promise<unknown>, code: string | RegExp) {
  try {
    await p
  } catch (e) {
    const err = e as { detail?: string; message: string }
    if (typeof code === 'string') expect(err.detail ?? err.message).toBe(code)
    else expect(err.message).toMatch(code)
    return
  }
  throw new Error(`expected ${code}`)
}

describe('booth designs', () => {
  it('the owner saves; each save bumps the version and a stale save touches nothing', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.brew)
      const before = (await q('select version from booth_designs where id = $1', [DESIGN])).rows[0]!.version as number
      const saved = await q(
        `update booth_designs set config = $2::jsonb, version = version + 99 where id = $1 and version = $3 returning version, event_id`,
        [DESIGN, CONFIG, before],
      )
      expect(saved.rows[0]!.version).toBe(before + 1)
      expect(saved.rows[0]!.event_id).toBe(ids.events.winter)
      const stale = await q(`update booth_designs set config = $2::jsonb where id = $1 and version = $3 returning id`, [DESIGN, CONFIG, before])
      expect(stale.rows).toHaveLength(0)
    })
  })

  it('a new design starts at version 1 and takes the event from its booth', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.brew)
      const r = await q(
        `insert into booth_designs (vendor_id, booth_id, event_id, name, config, version) values ($1, $2, $3, 'A3 idea', $4, 7) returning version, event_id`,
        [BREW, A3, ids.events.khamisSpring, CONFIG],
      )
      expect(r.rows[0]).toEqual({ version: 1, event_id: ids.events.winter })
    })
  })

  it('one design per vendor and booth', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.brew)
      await refused(
        q(`insert into booth_designs (vendor_id, booth_id, event_id, name, config) values ($1, $2, $3, 'again', $4)`, [BREW, D2, ids.events.winter, CONFIG]),
        /booth_designs_one_per_booth/,
      )
    })
  })

  it('a design stays with its booth', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.brew)
      await refused(q('update booth_designs set booth_id = $2 where id = $1', [DESIGN, A3]), 'booth_fixed')
    })
  })

  it('only booths of published events can be designed', async () => {
    await tx(async ({ q, as }) => {
      const booth = (await q('select id from booths where event_id = $1 limit 1', [ids.events.khamisDraft])).rows[0]?.id
      expect(booth).toBeTruthy()
      await as(actors.brew)
      await refused(
        q(`insert into booth_designs (vendor_id, booth_id, event_id, name, config) values ($1, $2, $3, 'x', $4)`, [BREW, booth, ids.events.khamisDraft, CONFIG]),
        'event_not_open',
      )
    })
  })

  it('refuses configs that are not designs, too many modules, too large, or a blank name', async () => {
    const bad = [
      '[]',
      JSON.stringify({ preset: 'coffee', modules: [] }),
      JSON.stringify({ schemaVersion: 1, modules: {} }),
      JSON.stringify({ schemaVersion: 1, modules: Array.from({ length: 61 }, () => ({})) }),
      JSON.stringify({ schemaVersion: 1, modules: [], pad: 'x'.repeat(33000) }),
    ]
    for (const c of bad)
      await tx(async ({ q, as }) => {
        await as(actors.brew)
        await refused(q('update booth_designs set config = $2::jsonb where id = $1', [DESIGN, c]), /booth_designs_config_shape/)
      })
    await tx(async ({ q, as }) => {
      await as(actors.brew)
      await refused(q(`update booth_designs set name = '  ' where id = $1`, [DESIGN]), /booth_designs_name_length/)
    })
  })

  it('other vendors and organizers cannot write a design; a vendor cannot hand it over', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.qahwa)
      expect((await q('update booth_designs set name = $2 where id = $1 returning id', [DESIGN, 'mine'])).rows).toHaveLength(0)
      await refused(
        q(`insert into booth_designs (vendor_id, booth_id, event_id, name, config) values ($1, $2, $3, 'x', $4)`, [BREW, A3, ids.events.winter, CONFIG]),
        /row-level security/,
      )
    })
    await tx(async ({ q, as }) => {
      await as(actors.yousif)
      expect((await q('update booth_designs set name = $2 where id = $1 returning id', [DESIGN, 'org'])).rows).toHaveLength(0)
    })
    await tx(async ({ q, as }) => {
      await as(actors.brew)
      await refused(q('update booth_designs set vendor_id = $2 where id = $1', [DESIGN, QAHWA]), 'forbidden')
    })
  })
})
