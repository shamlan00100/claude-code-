import { deriveAttributes, generateLayout, parsePlacement, roomFromArea, type Brief, type DerivedAttributes, type Rect } from './engine'

const BRIEF: Brief = {
  room: { areaSqm: 1000 },
  zones: [
    { name: 'Food', placement: 'back', purpose: 'food', categories: ['Food'] },
    { name: 'Fashion', placement: 'left', categories: ['Fashion'] },
    { name: 'Accessories', placement: 'right', categories: ['Jewelry'] },
  ],
  landmarks: [{ kind: 'info_desk', placement: 'front-centre' }],
}

const inside = (inner: Rect, outer: Rect) =>
  inner.x >= outer.x - 0.01 && inner.y >= outer.y - 0.01 &&
  inner.x + inner.width <= outer.x + outer.width + 0.01 && inner.y + inner.depth <= outer.y + outer.depth + 0.01
const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01 && a.y < b.y + b.depth - 0.01 && b.y < a.y + a.depth - 0.01

describe('roomFromArea', () => {
  it('makes a square room snapped to 0.5 m', () => {
    expect(roomFromArea(1000)).toEqual({ width: 31.5, depth: 31.5 })
  })
  it('makes wide and deep rooms close to the area', () => {
    const wide = roomFromArea(1000, 'wide')
    expect(wide.width).toBeGreaterThan(wide.depth)
    expect(Math.abs(wide.width * wide.depth - 1000)).toBeLessThan(20)
    const deep = roomFromArea(600, 'deep')
    expect(deep.depth).toBeGreaterThan(deep.width)
  })
  it('rejects a missing area', () => {
    expect(() => roomFromArea(0)).toThrow()
  })
})

describe('parsePlacement', () => {
  it('reads rows, columns and cells', () => {
    expect(parsePlacement('back')).toEqual({ rows: ['back'], cols: ['left', 'centre', 'right'] })
    expect(parsePlacement('left')).toEqual({ rows: ['back', 'middle', 'front'], cols: ['left'] })
    expect(parsePlacement('front-centre')).toEqual({ rows: ['front'], cols: ['centre'] })
    expect(parsePlacement('anywhere')).toBeNull()
  })
})

describe('generateLayout from a rough brief', () => {
  const L = generateLayout(BRIEF)

  it('sizes the room from the area and marks it approximate', () => {
    expect([L.width, L.depth, L.approximate]).toEqual([31.5, 31.5, true])
    expect(L.warnings).toEqual([])
  })

  it('puts food at the back, fashion left, accessories right, the rest general', () => {
    const z = Object.fromEntries(L.zones.map((x) => [x.name, x])) as Record<'Food' | 'Fashion' | 'Accessories' | 'General', (typeof L.zones)[number]>
    expect(z.Food.y).toBe(1)
    expect(z.Food.width).toBeCloseTo(29.5)
    expect(z.Fashion.x).toBe(1)
    expect(z.Accessories.x + z.Accessories.width).toBeCloseTo(30.5)
    expect(z.General.generated).toBe(true)
    expect(z.General.x).toBeGreaterThan(z.Fashion.x)
  })

  it('puts the entrance on the front wall and the info desk front and centre', () => {
    const entrance = L.landmarks.find((l) => l.kind === 'entrance')!
    const info = L.landmarks.find((l) => l.kind === 'info_desk')!
    expect(entrance.y + entrance.depth).toBe(31.5)
    expect(info.x + info.width / 2).toBeCloseTo(L.width / 2)
    expect(info.y).toBeGreaterThan(L.depth * 0.75)
  })

  it('gives food a kitchen row against the back wall and seating in front', () => {
    const food = L.zones.find((z) => z.name === 'Food')!
    const kitchens = L.booths.filter((b) => b.zoneKey === food.key)
    expect(kitchens.length).toBeGreaterThan(5)
    expect(kitchens.every((b) => b.y === 1 && b.front === 's')).toBe(true)
    expect(L.landmarks.some((l) => l.kind === 'food_court' && inside(l, food))).toBe(true)
  })

  it('keeps every booth inside its zone, off landmarks and off other booths', () => {
    for (const b of L.booths) {
      const zone = L.zones.find((z) => z.key === b.zoneKey)!
      expect(inside(b, zone)).toBe(true)
      expect(L.landmarks.filter((l) => overlap(b, l))).toEqual([])
    }
    for (let i = 0; i < L.booths.length; i++)
      for (let j = i + 1; j < L.booths.length; j++) expect(overlap(L.booths[i]!, L.booths[j]!)).toBe(false)
  })

  it('letters zones back to front, left to right, with unique labels', () => {
    const letters = L.zones.filter((z) => z.letter).sort((a, b) => a.letter!.localeCompare(b.letter!))
    expect(letters.map((z) => z.name)).toEqual(['Food', 'Fashion', 'General', 'Accessories'])
    expect(new Set(L.booths.map((b) => b.label)).size).toBe(L.booths.length)
    expect(L.booths.filter((b) => b.letter === 'B').map((b) => b.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('is deterministic', () => {
    expect(generateLayout(BRIEF)).toEqual(L)
  })

  it('respects measured dimensions and reports zones that no longer fit', () => {
    const M = generateLayout({
      room: { width: 40, depth: 25 },
      zones: [{ name: 'Stage', placement: 'back', purpose: 'reserved', landmark: 'stage' }, { name: 'Late', placement: 'back-left' }],
    })
    expect([M.width, M.depth, M.approximate]).toEqual([40, 25, false])
    expect(M.landmarks.some((l) => l.kind === 'stage' && l.label === 'Stage')).toBe(true)
    expect(M.warnings).toEqual(['"Late" has no space left and was left out.'])
    expect(M.booths.length).toBeGreaterThan(0)
  })

  it('adds cross aisles in long rows', () => {
    const M = generateLayout({ room: { width: 60, depth: 20 }, zones: [{ name: 'Hall', placement: 'middle' }] })
    const row = M.booths.filter((b) => b.y === M.booths[0]!.y).sort((a, b) => a.x - b.x)
    const gaps = row.slice(1).filter((b, i) => b.x - (row[i]!.x + row[i]!.width) > 0.01)
    expect(row.length).toBeGreaterThan(8)
    expect(gaps.length).toBeGreaterThan(0)
  })
})

describe('deriveAttributes', () => {
  const booth = (label: string, x: number, y: number, front: 'n' | 's') => ({ label, x, y, width: 3, depth: 3, front })
  const booths = [booth('A1', 0, 0, 'n'), booth('A2', 3, 0, 'n'), booth('A3', 6, 0, 'n'), booth('B1', 0, 3, 's')]
  const entrance = { kind: 'entrance', x: 0, y: 20, width: 4, depth: 1 }
  const d = deriveAttributes(booths, [entrance]) as [DerivedAttributes, DerivedAttributes, DerivedAttributes, DerivedAttributes]

  it('finds neighbours on shared sides', () => {
    expect(d[0].neighbours).toEqual(['A2', 'B1'])
    expect(d[1].neighbours).toEqual(['A1', 'A3'])
  })
  it('marks run ends as corners, not middles', () => {
    expect(d.map((x) => x.isCorner)).toEqual([true, false, true, true])
    expect(d[1].openSides).toBe(2)
  })
  it('measures walking distance and ranks footfall by distance to the entrance', () => {
    expect(d[3].distances.entrance).toBe(Math.round(Math.abs(1.5 - 2) + Math.abs(4.5 - 20.5)))
    expect(d[3].footfall).toBe('high')
    expect(d[2].footfall).toBe('low')
    expect(d[3].tier).toBe('prime')
  })
})
