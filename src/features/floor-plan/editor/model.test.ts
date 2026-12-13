import { describe, expect, it } from 'vitest'
import {
  addRows, addSingle, deleteSelection, duplicateBooths, islandRects, moveSelection, problems, renumber, rowRects, turnFront,
  type EdLayout,
} from './model'
import { formatLabel, nextLetter, numberingOrder } from './numbering'

const SIZE = { width: 3, depth: 3 }
const empty = (): EdLayout => ({ width: 40, depth: 30, approximate: false, background: null, sections: [], zones: [], landmarks: [], booths: [] })
const labels = (l: EdLayout) => [...l.booths].sort((a, b) => a.x - b.x || a.y - b.y).map((b) => b.label)

describe('drawing tools', () => {
  it('lays a horizontal row edge to edge, facing the entrance', () => {
    const r = rowRects({ x: 4.2, y: 5 }, { x: 16, y: 6 }, SIZE, 40)
    expect(r).toHaveLength(4)
    expect(r.map((b) => b.x)).toEqual([4, 7, 10, 13])
    expect(r.every((b) => b.front === 's' && b.width === 3)).toBe(true)
  })

  it('draws leftwards from the start point', () => {
    const r = rowRects({ x: 20, y: 5 }, { x: 11, y: 5 }, SIZE, 40)
    expect(r.map((b) => b.x)).toEqual([11, 14, 17])
  })

  it('vertical rows face into the hall', () => {
    expect(rowRects({ x: 2, y: 2 }, { x: 2, y: 14 }, SIZE, 40)[0]!.front).toBe('e')
    expect(rowRects({ x: 35, y: 2 }, { x: 35, y: 14 }, SIZE, 40)[0]!.front).toBe('w')
  })

  it('an island is two rows back to back', () => {
    const [top, bottom] = islandRects({ x: 4, y: 10 }, { x: 13, y: 10 }, SIZE, 40)
    expect(top!.every((b) => b.front === 'n' && b.y === 10)).toBe(true)
    expect(bottom!.every((b) => b.front === 's' && b.y === 13)).toBe(true)
  })

  it('each row becomes a new lettered section; a single booth joins the row it touches', () => {
    let { layout } = addRows(empty(), [rowRects({ x: 4, y: 5 }, { x: 13, y: 5 }, SIZE, 40), rowRects({ x: 4, y: 12 }, { x: 10, y: 12 }, SIZE, 40)])
    expect(layout.sections.map((s) => s.letter)).toEqual(['A', 'B'])
    layout = addSingle(layout, { x: 13, y: 5, width: 3, depth: 3, front: 's' }).layout
    expect(layout.sections).toHaveLength(2)
    layout = renumber(layout, false)
    expect(labels(layout)).toEqual(['A1', 'B1', 'A2', 'B2', 'A3', 'A4'])
  })

  it('a free-standing booth starts its own section', () => {
    const { layout } = addSingle(empty(), { x: 20, y: 20, width: 3, depth: 3, front: 's' })
    expect(layout.sections.map((s) => s.letter)).toEqual(['A'])
  })

  it('turns the front clockwise', () => {
    expect(['n', 'e', 's', 'w'].map((s) => turnFront(s as 'n'))).toEqual(['e', 's', 'w', 'n'])
  })
})

describe('numbering', () => {
  const grid = [
    { id: 'a', x: 0, y: 0, front: 's' as const }, { id: 'b', x: 3, y: 0, front: 's' as const },
    { id: 'c', x: 0, y: 3, front: 's' as const }, { id: 'd', x: 3, y: 3, front: 's' as const },
  ]
  it('ltr, rtl and snake', () => {
    expect(numberingOrder(grid, 'ltr')).toEqual(['a', 'b', 'c', 'd'])
    expect(numberingOrder(grid, 'rtl')).toEqual(['b', 'a', 'd', 'c'])
    expect(numberingOrder(grid, 'snake')).toEqual(['a', 'b', 'd', 'c'])
  })
  it('columns when most booths face east or west', () => {
    const col = grid.map((b) => ({ ...b, front: 'e' as const }))
    expect(numberingOrder(col, 'ltr')).toEqual(['a', 'c', 'b', 'd'])
  })
  it('labels and letters', () => {
    expect(formatLabel('C', 4, 'letter_dash_number')).toBe('C-4')
    expect(formatLabel('C', 4, 'letter_number')).toBe('C4')
    expect(nextLetter(['A', 'B', 'D'])).toBe('C')
    expect(nextLetter(Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)))).toBe('AA')
  })

  it('after publish, saved booths keep their numbers and new ones take the next free number', () => {
    let { layout } = addRows(empty(), [rowRects({ x: 4, y: 5 }, { x: 16, y: 5 }, SIZE, 40)])
    layout = renumber(layout, false)
    layout = { ...layout, booths: layout.booths.map((b) => ({ ...b, persisted: true })) }
    // Delete A2, move A3 into its place, then add a booth at the start of the row.
    const a2 = layout.booths.find((b) => b.label === 'A2')!
    const a3 = layout.booths.find((b) => b.label === 'A3')!
    layout = deleteSelection(layout, { kind: 'booth', ids: [a2.id] }).layout
    layout = moveSelection(layout, { kind: 'booth', ids: [a3.id] }, -3, 0)
    layout = addSingle(layout, { x: 1, y: 5, width: 3, depth: 3, front: 's' }).layout
    layout = renumber(layout, true)
    expect(layout.booths.map((b) => b.label).sort()).toEqual(['A1', 'A3', 'A4', 'A5'])
    expect(layout.booths.find((b) => b.id === a3.id)!.label).toBe('A3')
  })

  it('manual labels survive renumbering', () => {
    let { layout } = addRows(empty(), [rowRects({ x: 4, y: 5 }, { x: 10, y: 5 }, SIZE, 40)])
    layout = { ...layout, booths: layout.booths.map((b, i) => (i === 0 ? { ...b, label: 'Kiosk', labelManual: true } : b)) }
    expect(labels(renumber(layout, false))).toEqual(['Kiosk', 'A2'])
  })
})

describe('editing', () => {
  const base = () => renumber(addRows(empty(), [rowRects({ x: 4, y: 5 }, { x: 13, y: 5 }, SIZE, 40)]).layout, false)

  it('booked booths are never deleted', () => {
    const l = base()
    const held = { ...l, booths: l.booths.map((b, i) => (i === 1 ? { ...b, status: 'awarded' as const } : b)) }
    const { layout, kept } = deleteSelection(held, { kind: 'booth', ids: held.booths.map((b) => b.id) })
    expect(kept).toEqual(['A2'])
    expect(layout.booths.map((b) => b.label)).toEqual(['A2'])
    expect(layout.sections).toHaveLength(1)
  })

  it('deleting a whole row drops its section', () => {
    const l = base()
    expect(deleteSelection(l, { kind: 'booth', ids: l.booths.map((b) => b.id) }).layout.sections).toHaveLength(0)
  })

  it('duplicates beside the selection as new, open booths', () => {
    const l = { ...base(), booths: base().booths.map((b) => ({ ...b, status: 'awarded' as const, persisted: true })) }
    const { layout, ids } = duplicateBooths(l, [l.booths[0]!.id, l.booths[1]!.id])
    const copies = layout.booths.filter((b) => ids.includes(b.id))
    expect(copies.map((b) => b.x)).toEqual([10, 13])
    expect(copies.every((b) => b.status === 'open' && !b.persisted)).toBe(true)
  })

  it('flags overlaps, booths outside the hall and booths on a landmark', () => {
    let l = base()
    l = addSingle(l, { x: 5, y: 5, width: 3, depth: 3, front: 's' }).layout
    l = addSingle(l, { x: 38.5, y: 20, width: 3, depth: 3, front: 's' }).layout
    l = { ...l, landmarks: [{ id: 'st', kind: 'stage', label: null, x: 20, y: 20, width: 6, depth: 4 }] }
    l = addSingle(l, { x: 21, y: 21, width: 3, depth: 3, front: 's' }).layout
    l = renumber(l, false)
    const keys = problems(l).messages.map((m) => m.key)
    expect(keys).toEqual(['overlap', 'outside', 'onLandmark'])
    // The food court is seating: booths may sit in it.
    const fc = { ...l, landmarks: [{ id: 'fc', kind: 'food_court', label: null, x: 20, y: 20, width: 6, depth: 4 }] }
    expect(problems(fc).messages.map((m) => m.key)).not.toContain('onLandmark')
  })

  it('moving a booth into a zone assigns it', () => {
    const l = { ...base(), zones: [{ id: 'z', name: 'Food', purpose: 'food' as const, categories: [], x: 0, y: 15, width: 40, depth: 15 }] }
    const id = l.booths[0]!.id
    expect(moveSelection(l, { kind: 'booth', ids: [id] }, 0, 15).booths.find((b) => b.id === id)!.zoneId).toBe('z')
  })
})
