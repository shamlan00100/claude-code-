/** Pure helpers for the floor plan viewer: tiers, filters, neighbours, clashes, flow paths. */
import type { Footfall, Side } from './layout/engine'
import type { PlanBooth, PlanData, PlanLandmark, PlanOccupant } from './types'

export type FilterKey = 'all' | 'open' | 'prime' | 'corner' | 'budget'
export const FILTERS: FilterKey[] = ['all', 'open', 'prime', 'corner', 'budget']

export interface BoothView extends PlanBooth {
  tierName: string | null
  /** In the most expensive tier (when there is more than one). */
  prime: boolean
  /** In the cheapest tier. */
  budget: boolean
  taken: boolean
  occupant: PlanOccupant | null
  zoneName: string | null
  sectionName: string | null
  requests: number
}

export function boothViews(plan: PlanData): BoothView[] {
  const prices = plan.tiers.map((t) => t.priceFils)
  const top = Math.max(...prices), low = Math.min(...prices)
  const multi = plan.tiers.length > 1 && top > low
  const occ = new Map(plan.occupants.map((o) => [o.boothId, o]))
  return plan.booths.map((b) => {
    const tier = plan.tiers.find((t) => t.id === b.tierId) ?? null
    const section = plan.sections.find((s) => s.id === b.sectionId) ?? null
    return {
      ...b,
      tierName: tier?.name ?? null,
      prime: multi && tier?.priceFils === top,
      budget: multi && tier?.priceFils === low,
      taken: b.status === 'awarded' || b.status === 'blocked',
      occupant: occ.get(b.id) ?? null,
      zoneName: plan.zones.find((z) => z.id === b.zoneId)?.name ?? null,
      sectionName: section?.name ?? null,
      requests: plan.demand[b.id] ?? 0,
    }
  })
}

export function matchesFilter(b: BoothView, f: FilterKey, zoneId: string | null): boolean {
  if (zoneId && b.zoneId !== zoneId) return false
  if (f === 'all') return true
  if (b.taken || b.status === 'held') return false
  if (f === 'open') return true
  if (f === 'prime') return b.prime
  if (f === 'corner') return b.isCorner
  return b.budget
}

export function filterCounts(booths: BoothView[], zoneId: string | null): Record<FilterKey, number> {
  return Object.fromEntries(FILTERS.map((f) => [f, booths.filter((b) => matchesFilter(b, f, zoneId)).length])) as Record<FilterKey, number>
}

export interface Neighbour {
  booth: BoothView
  /** Same category as the viewer's own business. */
  clash: boolean
}

export function neighboursOf(b: BoothView, all: BoothView[], myCategory: string | null): Neighbour[] {
  return b.neighbourIds
    .map((id) => all.find((x) => x.id === id))
    .filter((x): x is BoothView => !!x)
    .sort((x, y) => x.label.localeCompare(y.label, undefined, { numeric: true }))
    .map((booth) => ({ booth, clash: !!myCategory && booth.occupant?.category === myCategory }))
}

/** i18n key for where a booth's front faces. 's' faces the entrance (front of the hall). */
export function facingKey(front: Side): 'entrance' | 'back' | 'east' | 'west' {
  return front === 's' ? 'entrance' : front === 'n' ? 'back' : front === 'e' ? 'east' : 'west'
}

/** Rough passers-by per day: a share of expected visitors by footfall band. Shown as an estimate. */
export function passersBy(footfall: Footfall | null, visitorsPerDay: number | null): number | null {
  if (!footfall || !visitorsPerDay) return null
  const share = footfall === 'high' ? 0.9 : footfall === 'medium' ? 0.6 : 0.35
  return Math.round((visitorsPerDay * share) / 50) * 50
}

/** VAT on a price in fils, rounded half away from zero (same rule as the database). */
export function vatFils(fils: number, rateBp: number): number {
  const raw = (fils * rateBp) / 10000
  return Math.sign(raw) * Math.round(Math.abs(raw))
}

type Pt = { x: number; y: number }

/**
 * Visitor flow: the walking route from the entrance to each key destination (stage, food
 * court, info desk, lounge), found on a 0.5 m grid that avoids booths and landmarks.
 * Turns cost extra, so routes follow the aisles in long straight runs, like people do.
 */
export function flowPaths(landmarks: PlanLandmark[], booths: PlanBooth[], width: number, depth: number): Pt[][] {
  const entrance = landmarks.find((l) => l.kind === 'entrance')
  if (!entrance) return []
  const R = 0.5
  const W = Math.ceil(width / R), D = Math.ceil(depth / R)
  const obstacles = [
    ...booths,
    ...landmarks.filter((l) => l.width > 0 && l.depth > 0 && l.kind !== 'entrance' && l.kind !== 'exit'),
  ]
  const cellBlocked = (cx: number, cy: number, except?: PlanLandmark) => {
    const x = (cx + 0.5) * R, y = (cy + 0.5) * R
    if (x < 0.5 || y < 0.5 || x > width - 0.5 || y > depth - 0.5) return true
    return obstacles.some((o) => o !== except && x > o.x - 0.3 && x < o.x + o.width + 0.3 && y > o.y - 0.3 && y < o.y + o.depth + 0.3)
  }
  const sx = Math.min(W - 1, Math.max(0, Math.floor((entrance.x + entrance.width / 2) / R)))
  const sy = Math.min(D - 1, Math.max(0, Math.floor((entrance.y - 0.6) / R)))
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
  const TURN = 8

  const route = (target: PlanLandmark): Pt[] | null => {
    const blocked = new Uint8Array(W * D)
    for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) blocked[y * W + x] = cellBlocked(x, y, target) ? 1 : 0
    const inTarget = (cx: number, cy: number) => {
      const x = (cx + 0.5) * R, y = (cy + 0.5) * R
      return x > target.x - 0.6 && x < target.x + target.width + 0.6 && y > target.y - 0.6 && y < target.y + target.depth + 0.6
    }
    const N = W * D * 4
    const dist = new Float64Array(N).fill(Infinity)
    const prev = new Int32Array(N).fill(-1)
    const heap: [number, number][] = []
    const push = (d: number, s: number) => {
      heap.push([d, s])
      let i = heap.length - 1
      while (i > 0) {
        const p = (i - 1) >> 1
        if (heap[p]![0] <= heap[i]![0]) break
        ;[heap[p], heap[i]] = [heap[i]!, heap[p]!]
        i = p
      }
    }
    const pop = (): [number, number] => {
      const top = heap[0]!
      const last = heap.pop()!
      if (heap.length) {
        heap[0] = last
        let i = 0
        for (;;) {
          const l = 2 * i + 1, r = l + 1
          let m = i
          if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l
          if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r
          if (m === i) break
          ;[heap[m], heap[i]] = [heap[i]!, heap[m]!]
          i = m
        }
      }
      return top
    }
    const start = (sy * W + sx) * 4 + 3 // heading "up", into the hall
    dist[start] = 0
    push(0, start)
    let goal = -1
    while (heap.length) {
      const [d, s] = pop()
      if (d > dist[s]!) continue
      const cell = s >> 2, dir = s & 3
      const cx = cell % W, cy = (cell / W) | 0
      if (inTarget(cx, cy)) {
        goal = s
        break
      }
      for (let k = 0; k < 4; k++) {
        const nx = cx + dirs[k]![0], ny = cy + dirs[k]![1]
        if (nx < 0 || ny < 0 || nx >= W || ny >= D || blocked[ny * W + nx]) continue
        const ns = (ny * W + nx) * 4 + k
        const nd = d + 1 + (k === dir ? 0 : TURN)
        if (nd < dist[ns]!) {
          dist[ns] = nd
          prev[ns] = s
          push(nd, ns)
        }
      }
    }
    if (goal < 0) return null
    const cells: Pt[] = []
    for (let s = goal; s >= 0; s = prev[s]!) {
      const cell = s >> 2
      cells.push({ x: ((cell % W) + 0.5) * R, y: (((cell / W) | 0) + 0.5) * R })
    }
    cells.reverse()
    // Keep only the corners.
    return cells.filter((p, i) => {
      const a = cells[i - 1], b = cells[i + 1]
      return !a || !b || !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y))
    })
  }

  return landmarks
    .filter((l) => ['stage', 'food_court', 'info_desk', 'lounge'].includes(l.kind))
    .map(route)
    .filter((r): r is Pt[] => !!r && r.length > 1)
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => /[A-Za-z0-9]/.test(w[0] ?? ''))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
}
