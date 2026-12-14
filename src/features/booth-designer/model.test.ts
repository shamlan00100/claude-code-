import { describe, expect, it } from 'vitest'
import {
  addModule, clashes, nearbyBooths, designSchema, fitToShell, footprint, moveModule, parseConfig, place, presetConfig, presetFor,
  PRESETS, removeModule, rotateModule, shellFromPlan, specRows, type Shell,
} from './model'

const shell: Shell = { width: 3, depth: 2, walls: { back: true, left: true, right: false } }
const inside = (s: Shell) => (m: { kind: Parameters<typeof footprint>[0]['kind']; rot: 0 | 90 | 180 | 270; x: number; z: number }) => {
  const f = footprint(m)
  return Math.abs(m.x) + f.w / 2 <= s.width / 2 + 1e-9 && Math.abs(m.z) + f.d / 2 <= s.depth / 2 + 1e-9
}

describe('presets', () => {
  it('every preset is valid and stays inside small and large booths', () => {
    for (const s of [shell, { ...shell, width: 2, depth: 2 }, { ...shell, width: 6, depth: 3 }])
      for (const p of PRESETS) {
        const cfg = presetConfig(p, s)
        expect(designSchema.parse(cfg)).toEqual(cfg)
        expect(cfg.modules.every(inside(s))).toBe(true)
        expect(clashes(cfg.modules).size).toBe(0)
      }
  })

  it('maps vendor categories to presets', () => {
    expect(presetFor('Coffee')).toBe('coffee')
    expect(presetFor('Perfume')).toBe('beauty')
    expect(presetFor('Jewelry')).toBe('jewellery')
    expect(presetFor('Electronics')).toBe('blank')
    expect(presetFor(null)).toBe('blank')
  })
})

describe('editing', () => {
  const base = presetConfig('blank', shell)

  it('snaps edges to the 25 cm grid and clamps inside the booth', () => {
    const m = place({ id: 'a', kind: 'counter', x: 0.33, z: 0.1, rot: 0 }, shell)
    expect([m.x, m.z]).toEqual([0.25, 0.05]) // left edge 1.0 m from the left wall, back edge 0.75 m from the back
    const far = place({ id: 'a', kind: 'counter', x: 9, z: -9, rot: 0 }, shell)
    expect(inside(shell)(far)).toBe(true)
    expect(far.x).toBeCloseTo(0.75)
  })

  it('rotates by 90 and keeps the module inside', () => {
    let cfg = moveModule(addModule(base, 'shelving', shell, 's'), 's', 1.5, 0, shell)
    cfg = rotateModule(cfg, 's', shell)
    const m = cfg.modules[0]!
    expect(m.rot).toBe(90)
    expect(inside(shell)(m)).toBe(true)
  })

  it('adds where there is room, and removes', () => {
    let cfg = base
    for (let i = 0; i < 4; i++) cfg = addModule(cfg, 'display-case', shell, `d${i}`)
    expect(clashes(cfg.modules).size).toBe(0)
    cfg = removeModule(cfg, 'd1')
    expect(cfg.modules.map((m) => m.id)).toEqual(['d0', 'd2', 'd3'])
  })

  it('pulls a design into a smaller booth', () => {
    const big = presetConfig('fashion', { ...shell, width: 6, depth: 3 })
    const small = { ...shell, width: 3, depth: 2 }
    expect(fitToShell(big, small).modules.every(inside(small))).toBe(true)
  })

  it('lists pieces for the contractor', () => {
    const rows = specRows(presetConfig('fashion', { ...shell, width: 4, depth: 3 }))
    expect(rows.find((r) => r.kind === 'rack')?.count).toBe(2)
    expect(rows.find((r) => r.kind === 'mannequin')?.size).toEqual({ w: 0.5, d: 0.5, h: 1.8 })
  })

  it('rejects stored configs that do not match the schema', () => {
    expect(parseConfig({ schemaVersion: 2 })).toBeNull()
    expect(parseConfig({ ...base, modules: [{ id: 'x', kind: 'sofa', x: 0, z: 0, rot: 0 }] })).toBeNull()
    expect(parseConfig(base)).toEqual(base)
  })
})

describe('booths around this one', () => {
  it('turns neighbours into this booth\'s axes', () => {
    const b = { x: 0, y: 0, width: 3, depth: 2, front: 'e' as const }
    // East-facing: standing in the aisle (plan east) looking west, plan north is on the right (+x).
    const n = nearbyBooths(b, [{ id: 'n', x: 0, y: -3, width: 3, depth: 3, front: 'n' }, { id: 'far', x: 40, y: 0, width: 3, depth: 3, front: 's' }])
    expect(n).toEqual([{ id: 'n', x: 2.5, z: 0, w: 3, d: 3, open: '+x' }])
  })

  it('a wall shelf above a back counter is not an overlap; two counters are', () => {
    const a = { id: 'a', kind: 'back-counter' as const, x: 0, z: 0, rot: 0 as const }
    expect(clashes([a, { ...a, id: 'b', kind: 'wall-shelf' }]).size).toBe(0)
    expect(clashes([a, { ...a, id: 'b', kind: 'counter' }]).size).toBe(2)
  })
})

describe('shell from the floor plan', () => {
  it('walls the sides that touch a neighbour or the hall edge, never the front', () => {
    const b = { x: 3, y: 0, width: 3, depth: 2, front: 's' as const }
    const east = { x: 6, y: 0, width: 3, depth: 2 } // seen from the aisle to the south, east is on the right
    const s = shellFromPlan(b, [east], { width: 30, depth: 20 })
    expect(s).toEqual({ width: 3, depth: 2, walls: { back: true, left: false, right: true } })
  })

  it('swaps width and depth when the front faces east or west', () => {
    const s = shellFromPlan({ x: 5, y: 5, width: 2, depth: 4, front: 'e' }, [])
    expect([s.width, s.depth]).toEqual([4, 2])
    expect(s.walls).toEqual({ back: false, left: false, right: false })
  })
})
