/**
 * The editor's working copy of a floor plan, and the pure operations on it.
 * Everything here is in metres, snapped to SNAP. React state holds an EdLayout;
 * history (undo/redo) is a stack of them.
 */
import { deriveAttributes, generateLayout, type Brief, type DerivedAttributes, type Side, type ZonePurpose } from '../layout/engine.ts'
import type { BoothStatus, NumberingDirection, PlanBackground, PlanData, PrefixStyle } from '../types.ts'
import { formatLabel, nextLetter, numberingOrder } from './numbering.ts'

export const SNAP = 0.5
export const snapTo = (v: number, step = SNAP) => Math.round(v / step) * step

export interface EdSection {
  id: string
  letter: string
  name: string | null
  direction: NumberingDirection
  startNumber: number
  prefixStyle: PrefixStyle
}

export interface EdZone {
  id: string
  name: string
  purpose: ZonePurpose
  categories: string[]
  x: number
  y: number
  width: number
  depth: number
}

export interface EdLandmark {
  id: string
  kind: string
  label: string | null
  x: number
  y: number
  width: number
  depth: number
}

export interface EdBooth {
  id: string
  sectionId: string | null
  zoneId: string | null
  x: number
  y: number
  width: number
  depth: number
  front: Side
  label: string
  number: number | null
  labelManual: boolean
  /** open/blocked are the organizer's to set; held/awarded come from bookings. */
  status: BoothStatus
  tierId: string | null
  boothTypeId: string | null
  /** Saved before, so its number survives a lock. */
  persisted: boolean
}

export interface EdLayout {
  width: number
  depth: number
  approximate: boolean
  background: PlanBackground | null
  sections: EdSection[]
  zones: EdZone[]
  landmarks: EdLandmark[]
  booths: EdBooth[]
}

export type Selection = { kind: 'booth' | 'landmark' | 'zone'; ids: string[] } | null

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))

export function fromPlan(plan: PlanData): EdLayout {
  return {
    width: plan.floor.width,
    depth: plan.floor.depth,
    approximate: plan.floor.approximate,
    background: plan.floor.background,
    sections: plan.sections.map((s) => ({ ...s })),
    zones: plan.zones.map((z) => ({ id: z.id, name: z.name, purpose: z.purpose, categories: z.categories, x: z.x, y: z.y, width: z.width, depth: z.depth })),
    landmarks: plan.landmarks.map((l) => ({ ...l })),
    booths: plan.booths.map((b) => ({
      id: b.id, sectionId: b.sectionId, zoneId: b.zoneId, x: b.x, y: b.y, width: b.width, depth: b.depth, front: b.front,
      label: b.label, number: b.number, labelManual: b.labelManual, status: b.status, tierId: b.tierId, boothTypeId: b.boothTypeId,
      persisted: true,
    })),
  }
}

/** Landmark kinds the palette offers, with a sensible default size (metres). 0 × 0 = a text label. */
export const LANDMARK_KINDS: { kind: string; width: number; depth: number }[] = [
  { kind: 'entrance', width: 4, depth: 1 },
  { kind: 'exit', width: 2, depth: 1 },
  { kind: 'stage', width: 8, depth: 4 },
  { kind: 'food_court', width: 8, depth: 6 },
  { kind: 'info_desk', width: 3, depth: 1.5 },
  { kind: 'lounge', width: 6, depth: 4 },
  { kind: 'restroom', width: 4, depth: 3 },
  { kind: 'prayer_room', width: 4, depth: 3 },
  { kind: 'first_aid', width: 2, depth: 1.5 },
  { kind: 'atm', width: 1, depth: 1 },
  { kind: 'power_point', width: 1, depth: 1 },
  { kind: 'other', width: 3, depth: 2 },
]

/**
 * Number booths: until numbers are locked every section is renumbered from its settings;
 * after, saved booths keep their numbers and new ones take the section's next free number.
 */
export function renumber(layout: EdLayout, locked: boolean): EdLayout {
  const booths = layout.booths.map((b) => ({ ...b }))
  for (const s of layout.sections) {
    const mine = booths.filter((b) => b.sectionId === s.id)
    if (!locked) {
      numberingOrder(mine, s.direction).forEach((id, i) => {
        const b = mine.find((x) => x.id === id)!
        b.number = s.startNumber + i
        if (!b.labelManual) b.label = formatLabel(s.letter, b.number, s.prefixStyle)
      })
    } else {
      let next = Math.max(s.startNumber, ...mine.filter((b) => b.persisted && b.number !== null).map((b) => b.number! + 1))
      for (const id of numberingOrder(mine.filter((b) => !b.persisted), s.direction)) {
        const b = mine.find((x) => x.id === id)!
        b.number = next++
        if (!b.labelManual) b.label = formatLabel(s.letter, b.number, s.prefixStyle)
      }
    }
  }
  return { ...layout, booths }
}

/** Derived attributes for every booth, keyed by id (same rules the database applies on save). */
export function derive(layout: EdLayout): Map<string, DerivedAttributes> {
  const attrs = deriveAttributes(layout.booths, layout.landmarks, { width: layout.width, depth: layout.depth })
  return new Map(layout.booths.map((b, i) => [b.id, attrs[i]!]))
}

type Pt = { x: number; y: number }

/**
 * Booth rectangles along a drag from a to b, laid edge to edge from a. The longer axis
 * wins. A booth's frontage (`width`) runs along the row. Horizontal rows face the entrance
 * (south); vertical rows face into the hall (east on the left half, west on the right).
 */
export function rowRects(a: Pt, b: Pt, size: { width: number; depth: number }, hallWidth: number) {
  const dx = b.x - a.x, dy = b.y - a.y
  const horizontal = Math.abs(dx) >= Math.abs(dy)
  const count = Math.max(1, Math.round((horizontal ? Math.abs(dx) : Math.abs(dy)) / size.width))
  const ax = snapTo(a.x), ay = snapTo(a.y)
  if (horizontal) {
    const x0 = dx >= 0 ? ax : ax - count * size.width
    return Array.from({ length: count }, (_, i) => ({ x: x0 + i * size.width, y: ay, width: size.width, depth: size.depth, front: 's' as Side }))
  }
  const y0 = dy >= 0 ? ay : ay - count * size.width
  const front: Side = ax < hallWidth / 2 ? 'e' : 'w'
  return Array.from({ length: count }, (_, i) => ({ x: ax, y: y0 + i * size.width, width: size.depth, depth: size.width, front }))
}

/** Two rows back to back: the first faces away from the second. */
export function islandRects(a: Pt, b: Pt, size: { width: number; depth: number }, hallWidth: number) {
  const first = rowRects(a, b, size, hallWidth)
  const horizontal = first[0]!.front === 's' || first[0]!.front === 'n'
  const top = first.map((r) => ({ ...r, front: (horizontal ? 'n' : 'w') as Side }))
  const bottom = first.map((r) =>
    horizontal ? { ...r, y: r.y + size.depth, front: 's' as Side } : { ...r, x: r.x + size.depth, front: 'e' as Side },
  )
  return [top, bottom]
}

/** Add rows of booths, each row a new section with the next free letter. */
export function addRows(layout: EdLayout, rows: { x: number; y: number; width: number; depth: number; front: Side }[][], extras: Partial<EdBooth> = {}): { layout: EdLayout; ids: string[] } {
  const sections = [...layout.sections]
  const booths = [...layout.booths]
  const ids: string[] = []
  for (const row of rows) {
    const s: EdSection = { id: newId(), letter: nextLetter(sections.map((x) => x.letter)), name: null, direction: 'ltr', startNumber: 1, prefixStyle: 'letter_number' }
    sections.push(s)
    for (const r of row) {
      const id = newId()
      ids.push(id)
      booths.push({
        id, sectionId: s.id, zoneId: zoneAt(layout, r)?.id ?? null, ...r, label: '', number: null, labelManual: false,
        status: 'open', tierId: null, boothTypeId: null, persisted: false, ...extras,
      })
    }
  }
  return { layout: { ...layout, sections, booths }, ids }
}

/** One booth: joins the section of a booth it touches, else starts a new one. */
export function addSingle(layout: EdLayout, r: { x: number; y: number; width: number; depth: number; front: Side }, extras: Partial<EdBooth> = {}) {
  const touching = layout.booths.find((o) => touches(o, r))
  if (!touching?.sectionId) return addRows(layout, [[r]], extras)
  const id = newId()
  const booth: EdBooth = {
    id, sectionId: touching.sectionId, zoneId: zoneAt(layout, r)?.id ?? null, ...r, label: '', number: null, labelManual: false,
    status: 'open', tierId: touching.tierId, boothTypeId: touching.boothTypeId, persisted: false, ...extras,
  }
  return { layout: { ...layout, booths: [...layout.booths, booth] }, ids: [id] }
}

export function zoneAt(layout: EdLayout, r: { x: number; y: number; width: number; depth: number }) {
  const cx = r.x + r.width / 2, cy = r.y + r.depth / 2
  return layout.zones.find((z) => cx >= z.x && cx <= z.x + z.width && cy >= z.y && cy <= z.y + z.depth) ?? null
}

const EPS = 0.01
export function touches(a: { x: number; y: number; width: number; depth: number }, b: { x: number; y: number; width: number; depth: number }) {
  const xTouch = Math.abs(a.x + a.width - b.x) < EPS || Math.abs(b.x + b.width - a.x) < EPS
  const yTouch = Math.abs(a.y + a.depth - b.y) < EPS || Math.abs(b.y + b.depth - a.y) < EPS
  const yOverlap = Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y) > 0.1
  const xOverlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.1
  return (xTouch && yOverlap) || (yTouch && xOverlap)
}

export function overlaps(a: { x: number; y: number; width: number; depth: number }, b: { x: number; y: number; width: number; depth: number }) {
  return a.x < b.x + b.width - EPS && b.x < a.x + a.width - EPS && a.y < b.y + b.depth - EPS && b.y < a.y + a.depth - EPS
}

/** Problems worth flagging before saving: overlapping booths, booths outside the hall or on a landmark. */
export function problems(layout: EdLayout): { boothIds: Set<string>; messages: { key: string; labels: string[] }[] } {
  const bad = new Set<string>()
  const overlapping: string[] = [], outside: string[] = [], onLandmark: string[] = []
  layout.booths.forEach((b, i) => {
    if (layout.booths.some((o, j) => j !== i && overlaps(b, o))) overlapping.push(b.label)
    if (b.x < -EPS || b.y < -EPS || b.x + b.width > layout.width + EPS || b.y + b.depth > layout.depth + EPS) outside.push(b.label)
    if (layout.landmarks.some((l) => l.width > 0 && l.depth > 0 && l.kind !== 'food_court' && overlaps(b, l))) onLandmark.push(b.label)
  })
  for (const b of layout.booths) if ([...overlapping, ...outside, ...onLandmark].includes(b.label)) bad.add(b.id)
  const messages = [
    { key: 'overlap', labels: overlapping },
    { key: 'outside', labels: outside },
    { key: 'onLandmark', labels: onLandmark },
  ].filter((m) => m.labels.length)
  return { boothIds: bad, messages }
}

/** Move booths, landmarks or zones by (dx, dy) metres. */
export function moveSelection(layout: EdLayout, sel: Selection, dx: number, dy: number): EdLayout {
  if (!sel || (!dx && !dy)) return layout
  const ids = new Set(sel.ids)
  const mv = <T extends { id: string; x: number; y: number }>(arr: T[]) => arr.map((o) => (ids.has(o.id) ? { ...o, x: o.x + dx, y: o.y + dy } : o))
  if (sel.kind === 'booth') {
    const moved = mv(layout.booths)
    return { ...layout, booths: moved.map((b) => (ids.has(b.id) ? { ...b, zoneId: zoneAt(layout, b)?.id ?? null } : b)) }
  }
  if (sel.kind === 'landmark') return { ...layout, landmarks: mv(layout.landmarks) }
  return { ...layout, zones: mv(layout.zones) }
}

/** Delete selected items. Booked booths (held/awarded) stay; their ids are returned. */
export function deleteSelection(layout: EdLayout, sel: Selection): { layout: EdLayout; kept: string[] } {
  if (!sel) return { layout, kept: [] }
  const ids = new Set(sel.ids)
  if (sel.kind === 'booth') {
    const kept = layout.booths.filter((b) => ids.has(b.id) && (b.status === 'held' || b.status === 'awarded')).map((b) => b.label)
    const booths = layout.booths.filter((b) => !ids.has(b.id) || b.status === 'held' || b.status === 'awarded')
    const used = new Set(booths.map((b) => b.sectionId))
    return { layout: { ...layout, booths, sections: layout.sections.filter((s) => used.has(s.id)) }, kept }
  }
  if (sel.kind === 'landmark') return { layout: { ...layout, landmarks: layout.landmarks.filter((l) => !ids.has(l.id)) }, kept: [] }
  return {
    layout: { ...layout, zones: layout.zones.filter((z) => !ids.has(z.id)), booths: layout.booths.map((b) => (b.zoneId && ids.has(b.zoneId) ? { ...b, zoneId: null } : b)) },
    kept: [],
  }
}

/** Copies of the selected booths, one booth-width to the right, in the same sections. */
export function duplicateBooths(layout: EdLayout, ids: string[]): { layout: EdLayout; ids: string[] } {
  const src = layout.booths.filter((b) => ids.includes(b.id))
  if (!src.length) return { layout, ids: [] }
  const minX = Math.min(...src.map((b) => b.x)), maxX = Math.max(...src.map((b) => b.x + b.width))
  const dx = maxX - minX
  const copies = src.map((b) => ({ ...b, id: newId(), x: b.x + dx, label: '', number: null, labelManual: false, status: 'open' as BoothStatus, persisted: false }))
  return { layout: { ...layout, booths: [...layout.booths, ...copies] }, ids: copies.map((c) => c.id) }
}

const CLOCKWISE: Side[] = ['n', 'e', 's', 'w']
export const turnFront = (s: Side): Side => CLOCKWISE[(CLOCKWISE.indexOf(s) + 1) % 4]!

/** Replace the layout with one generated from a rough brief (M2 engine). */
export function fromBrief(brief: Brief, keep: { background: PlanBackground | null }): EdLayout {
  const g = generateLayout(brief)
  const zoneIds = new Map(g.zones.map((z) => [z.key, newId()]))
  const sectionIds = new Map(g.zones.filter((z) => z.letter).map((z) => [z.letter!, newId()]))
  return {
    width: g.width,
    depth: g.depth,
    approximate: g.approximate,
    background: keep.background,
    zones: g.zones.map((z) => ({
      id: zoneIds.get(z.key)!, name: z.name, purpose: z.purpose, categories: z.categories, x: z.x, y: z.y, width: z.width, depth: z.depth,
    })),
    sections: g.zones.filter((z) => z.letter).map((z) => ({
      id: sectionIds.get(z.letter!)!, letter: z.letter!, name: z.name, direction: 'ltr', startNumber: 1, prefixStyle: 'letter_number',
    })),
    landmarks: g.landmarks.map((l) => ({ id: newId(), kind: l.kind, label: l.label, x: l.x, y: l.y, width: l.width, depth: l.depth })),
    booths: g.booths.map((b) => ({
      id: newId(), sectionId: sectionIds.get(b.letter) ?? null, zoneId: zoneIds.get(b.zoneKey) ?? null,
      x: b.x, y: b.y, width: b.width, depth: b.depth, front: b.front, label: b.label, number: b.number, labelManual: false,
      status: 'open', tierId: null, boothTypeId: null, persisted: false,
    })),
  }
}

/** The body of save_floor_plan(). Footfall scores come from the walking field. */
export function toPayload(layout: EdLayout, attrs: Map<string, DerivedAttributes>) {
  return {
    width: layout.width,
    depth: layout.depth,
    approximate: layout.approximate,
    background: layout.background,
    sections: layout.sections.map((s) => ({
      id: s.id, letter: s.letter, name: s.name, numbering_direction: s.direction, start_number: s.startNumber, prefix_style: s.prefixStyle,
    })),
    zones: layout.zones.map((z, i) => ({ id: z.id, name: z.name, purpose: z.purpose, categories: z.categories, x: z.x, y: z.y, width: z.width, depth: z.depth, sort: i })),
    landmarks: layout.landmarks.map((l) => ({ kind: l.kind, label: l.label, x: l.x, y: l.y, width: l.width, depth: l.depth })),
    booths: layout.booths.map((b) => ({
      id: b.id, section_id: b.sectionId, zone_id: b.zoneId, x: b.x, y: b.y, width: b.width, depth: b.depth, front: b.front,
      blocked: b.status === 'blocked', label: b.label, label_is_manual: b.labelManual, booth_type_id: b.boothTypeId, tier_id: b.tierId,
      footfall_score: attrs.get(b.id)?.footfallScore ?? null,
    })),
  }
}
export type LayoutPayload = ReturnType<typeof toPayload>
