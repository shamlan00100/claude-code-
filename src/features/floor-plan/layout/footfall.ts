/**
 * Footfall field: an estimate of how busy every walkable spot of the hall is.
 *
 * The hall is cut into a grid; booths and solid landmarks block it. Walking distances
 * (8-way, so diagonals cost √2) are computed from the entrance and from each attraction.
 * A spot is busy when it is
 *  - close to the entrance (everyone passes it),
 *  - on or near a short route between the entrance and an attraction (the main channels),
 *  - close to an attraction (people gather there).
 * The result is normalised to 0..1. Pure and dependency-free: the seed script imports it.
 */
import type { Rect, Side } from './engine'

export interface FieldLandmark extends Rect {
  kind: string
}

export interface FootfallField {
  /** Cell size in metres. */
  res: number
  cols: number
  rows: number
  /** Heat per cell, 0..1, or -1 where nobody can walk. Row-major. */
  values: Float32Array
}

/** Landmarks people walk into rather than around. */
const WALKABLE_KINDS = new Set(['entrance', 'exit', 'food_court', 'lounge'])
/** Destinations and how strongly they pull visitors. */
const ATTRACTIONS: Record<string, number> = { stage: 1, food_court: 1, info_desk: 0.55, lounge: 0.5, toilets: 0.45, exit: 0.35 }
const SQRT2 = Math.SQRT2

export function footfallField(
  hall: { width: number; depth: number },
  booths: Rect[],
  landmarks: FieldLandmark[],
  res = 0.5,
): FootfallField {
  const cols = Math.max(1, Math.ceil(hall.width / res))
  const rows = Math.max(1, Math.ceil(hall.depth / res))
  const n = cols * rows
  const solid = [...booths, ...landmarks.filter((l) => l.width > 0 && l.depth > 0 && !WALKABLE_KINDS.has(l.kind))]
  const walk = new Uint8Array(n)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = (c + 0.5) * res, y = (r + 0.5) * res
      if (x > hall.width || y > hall.depth) continue
      walk[r * cols + c] = solid.some((o) => x > o.x && x < o.x + o.width && y > o.y && y < o.y + o.depth) ? 0 : 1
    }
  }

  /** Walkable cells touching (or inside) a rectangle: where a walk to it starts or ends. */
  const cellsAt = (o: Rect): number[] => {
    const out: number[] = []
    const reach = res * 1.01
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!walk[r * cols + c]) continue
        const x = (c + 0.5) * res, y = (r + 0.5) * res
        if (x > o.x - reach && x < o.x + o.width + reach && y > o.y - reach && y < o.y + o.depth + reach) out.push(r * cols + c)
      }
    }
    return out
  }

  /** Multi-source walking distance in metres (Dijkstra on the grid, small binary heap). */
  const distanceFrom = (sources: number[]): Float32Array => {
    const dist = new Float32Array(n).fill(Infinity)
    const heap: number[] = [] // packed as index; distance looked up
    const less = (a: number, b: number) => dist[heap[a]!]! < dist[heap[b]!]!
    const swap = (a: number, b: number) => ([heap[a], heap[b]] = [heap[b]!, heap[a]!])
    const push = (i: number) => {
      heap.push(i)
      for (let k = heap.length - 1; k > 0; ) {
        const p = (k - 1) >> 1
        if (!less(k, p)) break
        swap(k, p)
        k = p
      }
    }
    const pop = () => {
      const top = heap[0]!
      const last = heap.pop()!
      if (heap.length) {
        heap[0] = last
        for (let k = 0; ; ) {
          const l = 2 * k + 1, rr = l + 1
          let m = k
          if (l < heap.length && less(l, m)) m = l
          if (rr < heap.length && less(rr, m)) m = rr
          if (m === k) break
          swap(m, k)
          k = m
        }
      }
      return top
    }
    for (const s of sources) {
      dist[s] = 0
      push(s)
    }
    const done = new Uint8Array(n)
    while (heap.length) {
      const i = pop()
      if (done[i]) continue
      done[i] = 1
      const r = Math.floor(i / cols), c = i % cols
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue
          const rr = r + dr, cc = c + dc
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue
          const j = rr * cols + cc
          if (!walk[j] || done[j]) continue
          // No cutting corners past a booth.
          if (dr && dc && (!walk[r * cols + cc] || !walk[rr * cols + c])) continue
          const d = dist[i]! + (dr && dc ? SQRT2 : 1) * res
          if (d < dist[j]!) {
            dist[j] = d
            push(j)
          }
        }
      }
    }
    return dist
  }

  const values = new Float32Array(n).fill(-1)
  const entrances = landmarks.filter((l) => l.kind === 'entrance')
  const fromEntrance = distanceFrom(entrances.flatMap(cellsAt))
  const span = Math.hypot(hall.width, hall.depth)
  const heat = new Float32Array(n)

  // Everyone passes the entrance; interest fades with walking distance.
  for (let i = 0; i < n; i++) {
    if (!walk[i]) continue
    const d = fromEntrance[i]!
    heat[i] = Number.isFinite(d) ? Math.exp(-d / (0.35 * span)) : 0
  }

  // Routes to attractions: the closer a spot is to a shortest entrance→attraction walk, the busier.
  for (const l of landmarks) {
    const pull = ATTRACTIONS[l.kind]
    if (!pull || !entrances.length) continue
    const goal = cellsAt(l)
    if (!goal.length) continue
    const toGoal = distanceFrom(goal)
    const best = Math.min(...goal.map((g) => fromEntrance[g]!))
    if (!Number.isFinite(best)) continue
    for (let i = 0; i < n; i++) {
      if (!walk[i]) continue
      const detour = fromEntrance[i]! + toGoal[i]! - best
      if (Number.isFinite(detour)) heat[i] = heat[i]! + pull * 0.7 * Math.exp(-detour / 2.5)
      const near = toGoal[i]!
      if (Number.isFinite(near)) heat[i] = heat[i]! + pull * 0.45 * Math.exp(-near / 4)
    }
  }

  // Light smoothing so the map reads as a field rather than a grid of steps.
  const smooth = new Float32Array(n)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c
      if (!walk[i]) continue
      let sum = 0, w = 0
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr, cc = c + dc
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue
          const j = rr * cols + cc
          if (!walk[j]) continue
          const k = dr || dc ? 1 : 2
          sum += heat[j]! * k
          w += k
        }
      }
      smooth[i] = sum / w
    }
  }
  let max = 0
  for (let i = 0; i < n; i++) if (walk[i] && smooth[i]! > max) max = smooth[i]!
  for (let i = 0; i < n; i++) if (walk[i]) values[i] = max > 0 ? smooth[i]! / max : 0
  return { res, cols, rows, values }
}

/**
 * How busy the spots right in front of (and beside) a booth are, 0..1.
 * The front counts double: that is where people stop.
 */
export function boothHeat(field: FootfallField, b: Rect & { front: Side }, openSides: Side[] = [b.front]): number {
  const { res, cols, rows, values } = field
  let sum = 0, w = 0
  const sample = (x: number, y: number, weight: number) => {
    const c = Math.floor(x / res), r = Math.floor(y / res)
    if (c < 0 || r < 0 || c >= cols || r >= rows) return
    const v = values[r * cols + c]!
    if (v < 0) return
    sum += v * weight
    w += weight
  }
  const off = 0.75
  for (const side of new Set<Side>([b.front, ...openSides])) {
    const weight = side === b.front ? 2 : 1
    const steps = Math.max(2, Math.round((side === 'n' || side === 's' ? b.width : b.depth) / res))
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      if (side === 'n') sample(b.x + t * b.width, b.y - off, weight)
      if (side === 's') sample(b.x + t * b.width, b.y + b.depth + off, weight)
      if (side === 'w') sample(b.x - off, b.y + t * b.depth, weight)
      if (side === 'e') sample(b.x + b.width + off, b.y + t * b.depth, weight)
    }
  }
  return w ? sum / w : 0
}
