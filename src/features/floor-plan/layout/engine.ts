/**
 * Layout generator: turns a rough brief ("a 1000 sqm room, food at the back, fashion on the
 * left, info desk front and centre") into zones, landmarks and numbered booths.
 *
 * Pure and dependency-free, written in erasable TypeScript only (no enums, no namespaces,
 * no parameter properties), so Node can run it directly: scripts/gen-seed.mjs imports it.
 *
 * Coordinates are metres. x grows to the right, y grows towards the front: y = 0 is the
 * back wall, y = depth is the front wall with the entrance. A booth's front side 's'
 * faces the entrance.
 */

import { boothHeat, footfallField } from './footfall.ts'

export type Side = 'n' | 'e' | 's' | 'w'
export type BandRow = 'back' | 'middle' | 'front'
export type BandCol = 'left' | 'centre' | 'right'
export type Placement = BandRow | BandCol | `${BandRow}-${BandCol}` | 'anywhere'
export type ZonePurpose = 'vendors' | 'food' | 'reserved'
export type Footfall = 'low' | 'medium' | 'high'
export type TierKey = 'standard' | 'corner' | 'prime'
export type RoomShape = 'square' | 'wide' | 'deep'

export interface BriefZone {
  name: string
  placement: Placement
  purpose?: ZonePurpose
  categories?: string[]
  /** For a reserved zone: the landmark that fills it (stage, lounge …). */
  landmark?: string
}

export interface BriefLandmark {
  kind: string
  label?: string
  placement: Placement
}

export interface Brief {
  room: { areaSqm?: number; width?: number; depth?: number; shape?: RoomShape }
  booth?: { width: number; depth: number }
  aisle?: number
  zones: BriefZone[]
  landmarks?: BriefLandmark[]
}

export interface Rect {
  x: number
  y: number
  width: number
  depth: number
}

export interface LayoutZone extends Rect {
  key: string
  name: string
  purpose: ZonePurpose
  categories: string[]
  placement: Placement | null
  /** Section letter; null when the zone holds no booths. */
  letter: string | null
  generated: boolean
}

export interface LayoutLandmark extends Rect {
  kind: string
  label: string
}

export interface LayoutBooth extends Rect {
  zoneKey: string
  letter: string
  number: number
  label: string
  front: Side
}

export interface DerivedAttributes {
  isCorner: boolean
  openSides: number
  /** Labels of booths sharing a side. */
  neighbours: string[]
  /** Walking distance (Manhattan, metres) to each landmark kind present. */
  distances: Record<string, number>
  footfall: Footfall
  /** 0..1 from the walking field; null when the hall size was not given. */
  footfallScore: number | null
  tier: TierKey
}

export interface Layout {
  width: number
  depth: number
  areaSqm: number
  approximate: boolean
  zones: LayoutZone[]
  landmarks: LayoutLandmark[]
  booths: (LayoutBooth & DerivedAttributes)[]
  warnings: string[]
}

const WALL_MARGIN = 1
const EPS = 0.01
const MAX_RUN = 8 // booths in a row before a cross aisle
const DISTANCE_KINDS = ['entrance', 'stage', 'food_court', 'info_desk', 'lounge'] as const

export const snap = (v: number, step = 0.5) => Math.round(v / step) * step
const round2 = (v: number) => Math.round(v * 100) / 100

/** Room dimensions from an area alone. 1000 sqm square → 31.5 × 31.5 m (snapped to 0.5 m). */
export function roomFromArea(areaSqm: number, shape: RoomShape = 'square'): { width: number; depth: number } {
  if (!(areaSqm > 0)) throw new Error('area must be positive')
  const ratio = shape === 'wide' ? 1.5 : shape === 'deep' ? 2 / 3 : 1
  const width = Math.max(snap(Math.sqrt(areaSqm * ratio)), 0.5)
  const depth = Math.max(snap(areaSqm / width), 0.5)
  return { width, depth }
}

const ROWS: BandRow[] = ['back', 'middle', 'front']
const COLS: BandCol[] = ['left', 'centre', 'right']

/** Which grid cells a placement hint covers: rows × cols. */
export function parsePlacement(p: Placement): { rows: BandRow[]; cols: BandCol[] } | null {
  if (p === 'anywhere') return null
  const [a, b] = p.split('-') as [string, string | undefined]
  if (b) return { rows: [a as BandRow], cols: [b as BandCol] }
  if ((ROWS as string[]).includes(a)) return { rows: [a as BandRow], cols: [...COLS] }
  return { rows: [...ROWS], cols: [a as BandCol] }
}

const letterOf = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(65 + Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)))
const overlaps = (a: Rect, b: Rect, pad = 0) =>
  a.x < b.x + b.width + pad - EPS && b.x < a.x + a.width + pad - EPS && a.y < b.y + b.depth + pad - EPS && b.y < a.y + a.depth + pad - EPS

interface Cell {
  r: number
  c: number
}

/** Merge free cells into rectangles: horizontal runs per row, then stack equal runs vertically. */
function freeRectangles(free: boolean[][]): Cell[][] {
  const runs: { r: number; c0: number; c1: number }[] = []
  for (let r = 0; r < 3; r++) {
    let c = 0
    while (c < 3) {
      if (!free[r]![c]) {
        c++
        continue
      }
      const c0 = c
      while (c < 3 && free[r]![c]) c++
      runs.push({ r, c0, c1: c - 1 })
    }
  }
  const groups: { r0: number; r1: number; c0: number; c1: number }[] = []
  for (const run of runs) {
    const g = groups.find((x) => x.r1 === run.r - 1 && x.c0 === run.c0 && x.c1 === run.c1)
    if (g) g.r1 = run.r
    else groups.push({ r0: run.r, r1: run.r, c0: run.c0, c1: run.c1 })
  }
  return groups.map((g) => {
    const cells: Cell[] = []
    for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) cells.push({ r, c })
    return cells
  })
}

/** Keep a zone's cells only if they form a rectangle; otherwise keep the first row's run. */
function asRectangle(cells: Cell[]): Cell[] {
  if (!cells.length) return cells
  const rs = [...new Set(cells.map((x) => x.r))].sort()
  const cs = [...new Set(cells.map((x) => x.c))].sort()
  const contiguous = (xs: number[]) => xs.every((v, i) => i === 0 || v === xs[i - 1]! + 1)
  if (contiguous(rs) && contiguous(cs) && rs.length * cs.length === cells.length) return cells
  const first = cells.filter((x) => x.r === rs[0]).map((x) => x.c).sort()
  const run: number[] = [first[0]!]
  for (const c of first.slice(1)) if (c === run[run.length - 1]! + 1) run.push(c)
  return run.map((c) => ({ r: rs[0]!, c }))
}

interface Fill {
  booths: Omit<LayoutBooth, 'zoneKey' | 'letter' | 'number' | 'label'>[]
}

/** Spread n booths over a width with cross aisles every MAX_RUN booths; returns x positions. */
function rowPositions(x0: number, w: number, bw: number, aisle: number): number[] {
  let runs = 1
  let n = Math.floor((w + EPS) / bw)
  for (let i = 0; i < 4; i++) {
    const nextRuns = Math.max(1, Math.ceil(n / MAX_RUN))
    if (nextRuns === runs) break
    runs = nextRuns
    n = Math.floor((w - (runs - 1) * aisle + EPS) / bw)
  }
  if (n <= 0) return []
  const used = n * bw + (runs - 1) * aisle
  let x = x0 + (w - used) / 2
  const out: number[] = []
  const base = Math.floor(n / runs)
  const extra = n % runs
  for (let r = 0; r < runs; r++) {
    const count = base + (r < extra ? 1 : 0)
    for (let i = 0; i < count; i++) {
      out.push(x)
      x += bw
    }
    x += aisle
  }
  return out
}

/** Fill a rectangle with rows and back-to-back islands, each with an aisle in front. */
function fillVendors(r: Rect, bw: number, bd: number, aisle: number, topIsWall: boolean): Fill {
  const rows: { y: number; front: Side }[] = []
  let y = r.y
  const bottom = r.y + r.depth
  if (topIsWall && y + bd <= bottom + EPS) {
    rows.push({ y, front: 's' })
    y += bd + aisle
  }
  while (y + 2 * bd <= bottom + EPS) {
    rows.push({ y, front: 'n' }, { y: y + bd, front: 's' })
    y += 2 * bd + aisle
  }
  if (y + bd <= bottom + EPS) {
    rows.push({ y, front: 'n' })
    y += bd + aisle
  }
  // Centre vertically unless the first row stands against the wall.
  const slack = Math.max(0, bottom - (y - aisle))
  const shift = topIsWall ? 0 : slack / 2
  const xs = rowPositions(r.x, r.width, bw, aisle)
  const booths: Fill['booths'] = []
  for (const row of rows) for (const x of xs) booths.push({ x: round2(x), y: round2(row.y + shift), width: bw, depth: bd, front: row.front })
  return { booths }
}

export function generateLayout(brief: Brief): Layout {
  const warnings: string[] = []
  const bw = brief.booth?.width ?? 3
  const bd = brief.booth?.depth ?? 3
  const aisle = brief.aisle ?? 3
  const approximate = !(brief.room.width && brief.room.depth)
  const dims =
    brief.room.width && brief.room.depth
      ? { width: brief.room.width, depth: brief.room.depth }
      : roomFromArea(brief.room.areaSqm ?? 0, brief.room.shape)
  const { width: W, depth: D } = dims

  const plazaDepth = Math.min(8, Math.max(5, snap(D * 0.15)))
  const grid: Rect = { x: WALL_MARGIN, y: WALL_MARGIN, width: W - 2 * WALL_MARGIN, depth: D - WALL_MARGIN - plazaDepth }
  const cellW = grid.width / 3
  // A band holding food is deeper: kitchens, a queue aisle and seating need room.
  const hasFood = (row: BandRow) =>
    brief.zones.some((z) => z.purpose === 'food' && (parsePlacement(z.placement)?.rows ?? []).includes(row))
  const weights = ROWS.map((r) => (hasFood(r) ? 1.6 : 1))
  const total = weights.reduce((a, b) => a + b, 0)
  const rowDepth = weights.map((w) => (grid.depth * w) / total)
  const rowTop = (r: number) => grid.y + rowDepth.slice(0, r).reduce((a, b) => a + b, 0)
  const cellRect = (cells: Cell[]): Rect => {
    const r0 = Math.min(...cells.map((x) => x.r)), r1 = Math.max(...cells.map((x) => x.r))
    const c0 = Math.min(...cells.map((x) => x.c)), c1 = Math.max(...cells.map((x) => x.c))
    return {
      x: round2(grid.x + c0 * cellW),
      y: round2(rowTop(r0)),
      width: round2((c1 - c0 + 1) * cellW),
      depth: round2(rowTop(r1 + 1) - rowTop(r0)),
    }
  }

  // 1. Claim grid cells for each placed zone, in brief order.
  const free = ROWS.map(() => COLS.map(() => true))
  const zones: LayoutZone[] = []
  const anywhere: BriefZone[] = []
  brief.zones.forEach((z, i) => {
    const p = parsePlacement(z.placement)
    if (!p) {
      anywhere.push(z)
      return
    }
    const wanted: Cell[] = []
    for (const row of p.rows) for (const col of p.cols) wanted.push({ r: ROWS.indexOf(row), c: COLS.indexOf(col) })
    // "Fashion on the left" after "food at the back" simply takes the free part of the left side.
    const available = wanted.filter((x) => free[x.r]![x.c])
    const got = asRectangle(available)
    if (got.length < available.length) warnings.push(`"${z.name}" overlaps an earlier zone; it was made smaller.`)
    if (!got.length) {
      warnings.push(`"${z.name}" has no space left and was left out.`)
      return
    }
    for (const x of got) free[x.r]![x.c] = false
    zones.push({
      key: `z${i + 1}`, name: z.name, purpose: z.purpose ?? 'vendors', categories: z.categories ?? [],
      placement: z.placement, letter: null, generated: false, ...cellRect(got),
    })
  })

  // 2. Space nobody asked for becomes general zones (or goes to "anywhere" zones).
  freeRectangles(free).forEach((cells, i) => {
    const z = anywhere[i]
    zones.push({
      key: z ? `z${brief.zones.indexOf(z) + 1}` : `g${i + 1}`, name: z?.name ?? 'General', purpose: z?.purpose ?? 'vendors',
      categories: z?.categories ?? [], placement: z ? 'anywhere' : null, letter: null, generated: !z, ...cellRect(cells),
    })
  })
  for (const z of anywhere.slice(freeRectangles(free).length)) warnings.push(`"${z.name}" has no space left and was left out.`)

  // 3. Landmarks: entrance on the front wall, brief landmarks, reserved-zone landmarks.
  const landmarks: LayoutLandmark[] = [
    { kind: 'entrance', label: 'Entrance', x: round2(W / 2 - 2.5), y: round2(D - 1), width: 5, depth: 1 },
  ]
  const plaza: Rect = { x: WALL_MARGIN, y: D - plazaDepth, width: W - 2 * WALL_MARGIN, depth: plazaDepth - 1 }
  for (const l of brief.landmarks ?? []) {
    const p = parsePlacement(l.placement) ?? { rows: ['front'] as BandRow[], cols: ['centre'] as BandCol[] }
    const col = COLS.indexOf(p.cols.length === 3 ? 'centre' : p.cols[0]!)
    const row = p.rows.length === 3 ? 1 : ROWS.indexOf(p.rows[0]!)
    const w = 4, d = 2
    const cx = grid.x + (col + 0.5) * cellW
    // Front landmarks stand in the entrance plaza; others at the centre of their cell.
    const cy = row === 2 ? plaza.y + plaza.depth / 2 : rowTop(row) + rowDepth[row]! / 2
    landmarks.push({ kind: l.kind, label: l.label ?? labelFor(l.kind), x: round2(cx - w / 2), y: round2(cy - d / 2), width: w, depth: d })
  }

  // 4. Fill zones.
  const booths: (LayoutBooth & DerivedAttributes)[] = []
  const placed: { zone: LayoutZone; fill: Fill }[] = []
  for (const z of zones) {
    const half = aisle / 2
    const touchesTop = z.y <= grid.y + EPS
    const touchesLeft = z.x <= grid.x + EPS
    const touchesRight = z.x + z.width >= grid.x + grid.width - EPS
    const touchesFront = z.y + z.depth >= grid.y + grid.depth - EPS
    // Half an aisle on every side (a perimeter walkway along walls), except a side where a
    // row stands with its back to the wall, and the front, which opens onto the plaza.
    const inset = (wallTop: boolean, wallLeft: boolean, wallRight: boolean): Rect => ({
      x: z.x + (wallLeft ? 0 : half),
      y: z.y + (wallTop ? 0 : half),
      width: z.width - (wallLeft ? 0 : half) - (wallRight ? 0 : half),
      depth: z.depth - (wallTop ? 0 : half) - (touchesFront ? 0 : half),
    })
    if (z.purpose === 'reserved') {
      const inner = inset(false, false, false)
      const kind = brief.zones.find((b) => `z${brief.zones.indexOf(b) + 1}` === z.key)?.landmark ?? 'other'
      landmarks.push({ kind, label: z.name, x: round2(inner.x), y: round2(inner.y), width: round2(inner.width), depth: round2(inner.depth) })
      continue
    }
    if (z.purpose === 'food') {
      // Food: one row of kitchens with their backs to the far wall, seating in front.
      const inner = inset(touchesTop, false, false)
      const row = fillVendors({ ...inner, depth: Math.min(inner.depth, bd) }, bw, bd, aisle, true)
      const seatTop = inner.y + bd + aisle
      if (inner.y + inner.depth - seatTop >= 3) {
        landmarks.push({
          kind: 'food_court', label: `${z.name} seating`, x: round2(inner.x + 1), y: round2(seatTop),
          width: round2(inner.width - 2), depth: round2(inner.y + inner.depth - seatTop),
        })
      }
      placed.push({ zone: z, fill: row })
      continue
    }
    // Try rows across and columns down, with and without a row against each wall; keep
    // whichever fits the most booths.
    const turn = (r: Rect, wall: boolean, mirror: boolean): Fill => {
      const f = fillVendors({ x: r.y, y: r.x, width: r.depth, depth: r.width }, bw, bd, aisle, wall)
      return {
        booths: f.booths.map((b) => {
          const x = mirror ? round2(r.x + r.width - (b.y - r.x) - b.depth) : b.y
          const front: Side = (b.front === 'n') !== mirror ? 'w' : 'e'
          return { x, y: b.x, width: b.depth, depth: b.width, front }
        }),
      }
    }
    const candidates: Fill[] = [
      fillVendors(inset(false, false, false), bw, bd, aisle, false),
      turn(inset(false, false, false), false, false),
    ]
    if (touchesTop) candidates.push(fillVendors(inset(true, false, false), bw, bd, aisle, true))
    if (touchesLeft) candidates.push(turn(inset(false, true, false), true, false))
    if (touchesRight) candidates.push(turn(inset(false, false, true), true, true))
    placed.push({ zone: z, fill: candidates.reduce((best, c) => (c.booths.length > best.booths.length ? c : best)) })
  }

  // Booths never sit on a landmark.
  for (const p of placed) {
    if (!p.fill.booths.length) warnings.push(`"${p.zone.name}" is too small for a ${bw} × ${bd} m booth.`)
    p.fill.booths = p.fill.booths.filter((b) => !landmarks.some((l) => l.kind !== 'food_court' && overlaps(b, l, 0.5)))
  }

  // 5. Letters by position (back to front, left to right); numbers row by row.
  const lettered = placed.filter((p) => p.fill.booths.length).sort((a, b) => a.zone.y - b.zone.y || a.zone.x - b.zone.x)
  lettered.forEach((p, i) => {
    p.zone.letter = letterOf(i)
    const ordered = [...p.fill.booths].sort((a, b) => (a.front === 'e' || a.front === 'w' ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x))
    ordered.forEach((b, n) => {
      booths.push({
        ...b, zoneKey: p.zone.key, letter: p.zone.letter as string, number: n + 1, label: `${p.zone.letter}${n + 1}`,
        isCorner: false, openSides: 1, neighbours: [], distances: {}, footfall: 'low', footfallScore: null, tier: 'standard',
      })
    })
  })

  const derived = deriveAttributes(booths, landmarks, dims)
  booths.forEach((b, i) => Object.assign(b, derived[i]))

  return {
    width: W, depth: D, areaSqm: round2(W * D), approximate, zones, landmarks, booths, warnings,
  }
}

function labelFor(kind: string): string {
  const names: Record<string, string> = {
    info_desk: 'Info', stage: 'Stage', food_court: 'Food court', restroom: 'Restrooms', prayer_room: 'Prayer room',
    lounge: 'Lounge', atm: 'ATM', first_aid: 'First aid', entrance: 'Entrance', exit: 'Exit',
  }
  return names[kind] ?? kind
}

function coveredSides(b: Rect, neighbours: Rect[]): Set<Side> {
  const covered = new Set<Side>()
  for (const o of neighbours) {
    if (Math.abs(o.x + o.width - b.x) < EPS) covered.add('w')
    else if (Math.abs(b.x + b.width - o.x) < EPS) covered.add('e')
    else if (Math.abs(o.y + o.depth - b.y) < EPS) covered.add('n')
    else covered.add('s')
  }
  return covered
}

const centre = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.depth / 2 })

/**
 * Corner, neighbours, open sides, distances, footfall and a suggested tier for each booth.
 * Works for any set of axis-aligned booths, generated or drawn.
 */
export function deriveAttributes(
  booths: (Rect & { label: string; front: Side })[],
  landmarks: (Rect & { kind: string })[],
  hall?: { width: number; depth: number },
): DerivedAttributes[] {
  const entrance = landmarks.find((l) => l.kind === 'entrance')
  const touching = (a: Rect, b: Rect) => {
    const xTouch = Math.abs(a.x + a.width - b.x) < EPS || Math.abs(b.x + b.width - a.x) < EPS
    const yTouch = Math.abs(a.y + a.depth - b.y) < EPS || Math.abs(b.y + b.depth - a.y) < EPS
    const yOverlap = Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y) > 0.1
    const xOverlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.1
    return (xTouch && yOverlap) || (yTouch && xOverlap)
  }
  const distances = booths.map((b) => {
    const c = centre(b)
    const out: Record<string, number> = {}
    for (const kind of DISTANCE_KINDS) {
      const hits = landmarks.filter((l) => l.kind === kind)
      if (!hits.length) continue
      out[kind] = Math.round(Math.min(...hits.map((l) => {
        const lc = centre(l)
        return Math.abs(c.x - lc.x) + Math.abs(c.y - lc.y)
      })))
    }
    return out
  })
  const toEntrance = distances.map((d) => d.entrance ?? 0)
  const minD = Math.min(...toEntrance), maxD = Math.max(...toEntrance)
  // With the hall size known, footfall comes from the walking field; ranked into thirds.
  const field = hall && entrance ? footfallField(hall, booths, landmarks) : null
  const covers = booths.map((b, i) => coveredSides(b, booths.filter((o, j) => j !== i && touching(b, o))))
  const heats = field
    ? booths.map((b, i) => Math.round(boothHeat(field, b, (['n', 'e', 's', 'w'] as Side[]).filter((s) => !covers[i]!.has(s))) * 1e4) / 1e4)
    : null
  const ranked = heats ? [...heats].sort((a, b) => b - a) : []
  const cut = (q: number) => ranked[Math.min(ranked.length - 1, Math.floor(ranked.length * q))] ?? 0
  const hiCut = cut(1 / 3 - 1e-9), midCut = cut(2 / 3 - 1e-9)
  return booths.map((b, i) => {
    const neighbours = booths.filter((o, j) => j !== i && touching(b, o))
    const covered = covers[i]!
    const openSides = 4 - covered.size
    const back: Side = b.front === 'n' ? 's' : b.front === 's' ? 'n' : b.front === 'e' ? 'w' : 'e'
    // A corner is open on its front and at least one side; the back does not count.
    const sidesOpen = (['n', 'e', 's', 'w'] as Side[]).filter((s) => s !== b.front && s !== back && !covered.has(s)).length
    const isCorner = sidesOpen >= 1
    let footfall: Footfall
    if (heats) {
      const h = heats[i]!
      footfall = h >= hiCut ? 'high' : h >= midCut ? 'medium' : 'low'
    } else {
      const t = entrance && maxD > minD ? (toEntrance[i]! - minD) / (maxD - minD) : 0.5
      footfall = t < 0.34 ? 'high' : t < 0.67 ? 'medium' : 'low'
    }
    const tier: TierKey = footfall === 'high' && isCorner ? 'prime' : isCorner ? 'corner' : 'standard'
    return {
      isCorner, openSides, neighbours: neighbours.map((o) => o.label), distances: distances[i]!, footfall,
      footfallScore: heats ? heats[i]! : null, tier,
    }
  })
}
