/**
 * The booth design: a JSON config (booth_designs.config) and the pure rules for editing it.
 * Units are metres. Booth-local axes: x across the width (left −, right +), z through the depth
 * (back −, front +). The front is the open side facing the aisle; y is up.
 */
import { z } from 'zod'

export const GRID = 0.25
export const WALL_HEIGHT = 2.5
/** The fascia band sits on top of the 2.5 m walls, as on a standard shell-scheme stand. */
export const FASCIA_HEIGHT = 0.3
export const MAX_MODULES = 40

export const PRESETS = ['coffee', 'food', 'fashion', 'jewellery', 'beauty', 'kids', 'crafts', 'blank'] as const
export const WALL_FINISHES = ['shell-white', 'white-plaster', 'fluted-plaster', 'linen', 'oak', 'walnut', 'travertine', 'matte-black'] as const
export const FLOORS = ['carpet', 'oak', 'travertine', 'concrete', 'walnut', 'linen'] as const
export const ACCENTS = ['brass', 'matte-black', 'oak', 'walnut', 'brand'] as const
export const MOODS = ['warm-gallery', 'bright-retail', 'evening'] as const
export const MODULE_KINDS = [
  'counter', 'counter-l', 'island', 'back-counter', 'shelving', 'wall-shelf', 'menu-board', 'rack', 'mannequin', 'display-case',
  'table', 'stool', 'pendants', 'plant',
] as const

export type Preset = (typeof PRESETS)[number]
export type WallFinish = (typeof WALL_FINISHES)[number]
export type Floor = (typeof FLOORS)[number]
export type Accent = (typeof ACCENTS)[number]
export type Mood = (typeof MOODS)[number]
export type ModuleKind = (typeof MODULE_KINDS)[number]
export type Rot = 0 | 90 | 180 | 270

/** Width × depth × height in metres, as a contractor would quote them. */
export const MODULE_SIZE: Record<ModuleKind, { w: number; d: number; h: number }> = {
  counter: { w: 1.5, d: 0.6, h: 1.0 },
  'counter-l': { w: 1.5, d: 1.25, h: 1.0 },
  island: { w: 1.25, d: 1.25, h: 1.0 },
  shelving: { w: 1.25, d: 0.4, h: 2.2 },
  rack: { w: 1.25, d: 0.5, h: 1.6 },
  mannequin: { w: 0.5, d: 0.5, h: 1.8 },
  'display-case': { w: 1.0, d: 0.5, h: 1.0 },
  table: { w: 1.25, d: 0.75, h: 0.75 },
  stool: { w: 0.5, d: 0.5, h: 1.0 },
  plant: { w: 0.5, d: 0.5, h: 1.4 },
  'back-counter': { w: 1.5, d: 0.6, h: 0.9 },
  'wall-shelf': { w: 1.5, d: 0.25, h: 0.05 },
  'menu-board': { w: 1.0, d: 0.06, h: 0.7 },
  pendants: { w: 1.0, d: 0.3, h: 0.6 },
}

/** Height of the underside above the floor: wall and ceiling pieces hang above floor pieces. */
export const MODULE_ELEVATION: Partial<Record<ModuleKind, number>> = {
  'wall-shelf': 1.35,
  'menu-board': 1.55,
  pendants: 1.8,
}
const span = (k: ModuleKind): [number, number] => {
  const y = MODULE_ELEVATION[k] ?? 0
  return [y, y + MODULE_SIZE[k].h]
}

const moduleSchema = z.object({
  id: z.string().min(1).max(40),
  kind: z.enum(MODULE_KINDS),
  x: z.number().finite(),
  z: z.number().finite(),
  rot: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
})

export const designSchema = z.object({
  schemaVersion: z.literal(1),
  preset: z.enum(PRESETS),
  walls: z.enum(WALL_FINISHES),
  floor: z.enum(FLOORS),
  accent: z.enum(ACCENTS),
  mood: z.enum(MOODS),
  logo: z.object({ fascia: z.boolean(), backWall: z.boolean() }),
  modules: z.array(moduleSchema).max(MAX_MODULES),
})

export type DesignModule = z.infer<typeof moduleSchema>
export type DesignConfig = z.infer<typeof designSchema>

/** The shell, from booth data: the front is open; walls stand on the sides that touch a neighbour or the hall. */
export interface Shell {
  width: number
  depth: number
  walls: { back: boolean; left: boolean; right: boolean }
}

/** Parse a stored config; anything that doesn't match the schema is rejected rather than guessed. */
export function parseConfig(raw: unknown): DesignConfig | null {
  const r = designSchema.safeParse(raw)
  return r.success ? r.data : null
}

const snap = (v: number) => Math.round(v / GRID) * GRID
const round = (v: number) => Math.round(v * 1000) / 1000

/** Footprint on the floor once rotated. */
export function footprint(m: Pick<DesignModule, 'kind' | 'rot'>) {
  const s = MODULE_SIZE[m.kind]
  return m.rot === 90 || m.rot === 270 ? { w: s.d, d: s.w } : { w: s.w, d: s.d }
}

/** Snap to the grid and keep the whole module inside the booth. */
export function place(m: DesignModule, shell: Shell): DesignModule {
  const f = footprint(m)
  const fit = (v: number, size: number, span: number) => {
    const lim = Math.max(0, (span - size) / 2)
    // Snap the edge to the grid, so modules line up with the walls.
    const edge = snap(v - size / 2 + span / 2)
    return round(Math.min(lim, Math.max(-lim, edge - span / 2 + size / 2)))
  }
  return { ...m, x: fit(m.x, f.w, shell.width), z: fit(m.z, f.d, shell.depth) }
}

export function rotate(m: DesignModule, shell: Shell): DesignModule {
  return place({ ...m, rot: (((m.rot + 90) % 360) as Rot) }, shell)
}

const rect = (m: DesignModule) => {
  const f = footprint(m)
  return { x0: m.x - f.w / 2, x1: m.x + f.w / 2, z0: m.z - f.d / 2, z1: m.z + f.d / 2 }
}

export function overlaps(a: DesignModule, b: DesignModule) {
  const p = rect(a), q = rect(b)
  const e = 1e-6
  const [a0, a1] = span(a.kind), [b0, b1] = span(b.kind)
  if (a0 >= b1 - e || b0 >= a1 - e) return false
  return p.x0 < q.x1 - e && q.x0 < p.x1 - e && p.z0 < q.z1 - e && q.z0 < p.z1 - e
}

/** Modules that overlap another one (shown as a warning; the vendor may still mean it). */
export function clashes(modules: DesignModule[]): Set<string> {
  const out = new Set<string>()
  for (let i = 0; i < modules.length; i++)
    for (let j = i + 1; j < modules.length; j++)
      if (overlaps(modules[i]!, modules[j]!)) out.add(modules[i]!.id).add(modules[j]!.id)
  return out
}

let seq = 0
export const newId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`

/** Add a module where it fits: the free spot nearest the back wall, centre first. */
export function addModule(cfg: DesignConfig, kind: ModuleKind, shell: Shell, id = newId()): DesignConfig {
  if (cfg.modules.length >= MAX_MODULES) return cfg
  const base: DesignModule = { id, kind, x: 0, z: -shell.depth / 2, rot: 0 }
  const f = footprint(base)
  const spots: DesignModule[] = []
  for (let z = -shell.depth / 2 + f.d / 2; z <= shell.depth / 2 - f.d / 2 + 1e-6; z += GRID)
    for (let x = 0; x <= shell.width / 2; x += GRID)
      for (const sx of x === 0 ? [0] : [x, -x]) spots.push(place({ ...base, x: sx, z }, shell))
  const free = spots.find((s) => !cfg.modules.some((m) => overlaps(m, s)))
  return { ...cfg, modules: [...cfg.modules, free ?? place(base, shell)] }
}

export function moveModule(cfg: DesignConfig, id: string, x: number, z: number, shell: Shell): DesignConfig {
  return { ...cfg, modules: cfg.modules.map((m) => (m.id === id ? place({ ...m, x, z }, shell) : m)) }
}

export function rotateModule(cfg: DesignConfig, id: string, shell: Shell): DesignConfig {
  return { ...cfg, modules: cfg.modules.map((m) => (m.id === id ? rotate(m, shell) : m)) }
}

export function removeModule(cfg: DesignConfig, id: string): DesignConfig {
  return { ...cfg, modules: cfg.modules.filter((m) => m.id !== id) }
}

/** Keep a design valid for a booth of another size: every module is pulled back inside. */
export function fitToShell(cfg: DesignConfig, shell: Shell): DesignConfig {
  return { ...cfg, modules: cfg.modules.map((m) => place(m, shell)) }
}

// ───────────────────────── Presets ─────────────────────────

/** The preset for a vendor category (onboarding CATEGORIES). */
export function presetFor(category: string | null | undefined): Preset {
  switch (category) {
    case 'Coffee': return 'coffee'
    case 'Food': case 'Sweets': case 'Spices': return 'food'
    case 'Fashion': case 'Accessories': return 'fashion'
    case 'Jewelry': return 'jewellery'
    case 'Beauty': case 'Perfume': case 'Wellness': return 'beauty'
    case 'Kids': case 'Books': return 'kids'
    case 'Crafts': case 'Home': case 'Art': return 'crafts'
    default: return 'blank'
  }
}

type Spot = [ModuleKind, number, number, Rot?]
/** Where each preset puts things, as fractions of the booth: x from −0.5 (left) to 0.5, z from −0.5 (back) to 0.5 (front). */
const LAYOUTS: Record<Preset, Spot[]> = {
  coffee: [
    ['counter-l', 0.5, 0.5], ['back-counter', -0.15, -0.5], ['wall-shelf', -0.15, -0.5], ['menu-board', -0.15, -0.5],
    ['pendants', 0.25, 0.35], ['stool', -0.12, 0.08, 270], ['stool', -0.12, 0.28, 270],
  ],
  food: [['counter', 0, 0.5], ['back-counter', 0, -0.5], ['menu-board', 0, -0.5], ['pendants', 0, 0.5], ['display-case', -0.3, 0.1]],
  fashion: [['rack', -0.5, 0, 90], ['rack', 0.5, 0, 270], ['mannequin', 0.2, 0.45], ['mannequin', -0.2, 0.45], ['shelving', 0, -0.5]],
  jewellery: [['display-case', -0.25, 0.45], ['display-case', 0.25, 0.45], ['island', 0, -0.05], ['shelving', 0, -0.5]],
  beauty: [['shelving', -0.25, -0.5], ['shelving', 0.25, -0.5], ['island', 0, 0.2], ['plant', 0.5, 0.5]],
  kids: [['table', 0, 0.3], ['shelving', 0, -0.5], ['stool', -0.4, 0.5], ['stool', 0.4, 0.5]],
  crafts: [['table', -0.2, 0.35], ['shelving', 0, -0.5], ['display-case', 0.4, 0.1, 90]],
  blank: [],
}

const LOOKS: Record<Preset, Pick<DesignConfig, 'walls' | 'floor' | 'accent' | 'mood'>> = {
  coffee: { walls: 'oak', floor: 'carpet', accent: 'brass', mood: 'warm-gallery' },
  food: { walls: 'shell-white', floor: 'carpet', accent: 'matte-black', mood: 'bright-retail' },
  fashion: { walls: 'linen', floor: 'oak', accent: 'brass', mood: 'warm-gallery' },
  jewellery: { walls: 'walnut', floor: 'travertine', accent: 'brass', mood: 'evening' },
  beauty: { walls: 'white-plaster', floor: 'travertine', accent: 'brass', mood: 'bright-retail' },
  kids: { walls: 'oak', floor: 'linen', accent: 'brand', mood: 'bright-retail' },
  crafts: { walls: 'linen', floor: 'oak', accent: 'walnut', mood: 'warm-gallery' },
  blank: { walls: 'shell-white', floor: 'carpet', accent: 'matte-black', mood: 'bright-retail' },
}

/** A whole design from a preset, laid out for this booth. Small booths drop what doesn't fit. */
export function presetConfig(preset: Preset, shell: Shell, keep?: Pick<DesignConfig, 'logo'>): DesignConfig {
  const modules: DesignModule[] = []
  LAYOUTS[preset].forEach(([kind, fx, fz, rot = 0], i) => {
    const m = place({ id: `${preset}-${i}`, kind, x: fx * shell.width, z: fz * shell.depth, rot }, shell)
    const f = footprint(m)
    if (f.w > shell.width || f.d > shell.depth || modules.some((o) => overlaps(o, m))) return
    modules.push(m)
  })
  return {
    schemaVersion: 1, preset, ...LOOKS[preset], logo: keep?.logo ?? { fascia: true, backWall: false }, modules,
  }
}

// ───────────────────────── Shell from the floor plan ─────────────────────────

type Rect = { x: number; y: number; width: number; depth: number }
type Side = 'n' | 'e' | 's' | 'w'

/**
 * Which sides of a booth have a wall, in booth-local terms. A side is walled where another
 * booth or the hall edge touches it; the front never is. Plan y grows southwards.
 */
export function shellFromPlan(b: Rect & { front: Side }, others: Rect[], hall?: { width: number; depth: number }): Shell {
  const e = 0.01
  const touches = (s: Side) => {
    if (hall) {
      if (s === 'n' && b.y <= e) return true
      if (s === 'w' && b.x <= e) return true
      if (s === 's' && b.y + b.depth >= hall.depth - e) return true
      if (s === 'e' && b.x + b.width >= hall.width - e) return true
    }
    return others.some((o) => {
      const overlapX = Math.min(b.x + b.width, o.x + o.width) - Math.max(b.x, o.x) > e
      const overlapY = Math.min(b.y + b.depth, o.y + o.depth) - Math.max(b.y, o.y) > e
      if (s === 'n') return overlapX && Math.abs(o.y + o.depth - b.y) < e
      if (s === 's') return overlapX && Math.abs(o.y - (b.y + b.depth)) < e
      if (s === 'w') return overlapY && Math.abs(o.x + o.width - b.x) < e
      return overlapY && Math.abs(o.x - (b.x + b.width)) < e
    })
  }
  // Standing in the aisle looking into the booth: its back, left and right sides in plan terms.
  const turn: Record<Side, { back: Side; left: Side; right: Side }> = {
    s: { back: 'n', left: 'w', right: 'e' },
    n: { back: 's', left: 'e', right: 'w' },
    e: { back: 'w', left: 's', right: 'n' },
    w: { back: 'e', left: 'n', right: 's' },
  }
  const t = turn[b.front]
  // Width runs along the front edge, depth away from it.
  const across = b.front === 'n' || b.front === 's'
  return {
    width: across ? b.width : b.depth,
    depth: across ? b.depth : b.width,
    walls: { back: touches(t.back), left: touches(t.left), right: touches(t.right) },
  }
}

/** A booth around this one, in this booth's axes (metres; open side as a direction). */
export interface NearbyBooth {
  id: string
  x: number
  z: number
  w: number
  d: number
  open: '+x' | '-x' | '+z' | '-z'
}

/**
 * The booths near this one, turned into this booth's axes so the 3D view can draw the hall
 * around it. Plan x runs east and y south; this booth's front faces +z.
 */
export function nearbyBooths(
  b: Rect & { front: Side },
  others: (Rect & { id: string; front: Side })[],
  radius = 9,
): NearbyBooth[] {
  const cx = b.x + b.width / 2, cy = b.y + b.depth / 2
  const turn = (px: number, py: number): [number, number] => {
    switch (b.front) {
      case 's': return [px, py]
      case 'n': return [-px, -py]
      case 'e': return [-py, px]
      case 'w': return [py, -px]
    }
  }
  const dir: Record<Side, [number, number]> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }
  const swap = b.front === 'e' || b.front === 'w'
  return others
    .map((o) => {
      const [x, z] = turn(o.x + o.width / 2 - cx, o.y + o.depth / 2 - cy)
      const [ox, oz] = turn(...dir[o.front])
      const open: NearbyBooth['open'] = ox > 0.5 ? '+x' : ox < -0.5 ? '-x' : oz > 0.5 ? '+z' : '-z'
      return { id: o.id, x: round(x), z: round(z), w: swap ? o.depth : o.width, d: swap ? o.width : o.depth, open }
    })
    .filter((n) => Math.hypot(n.x, n.z) <= radius)
}

// ───────────────────────── Spec sheet ─────────────────────────

export interface SpecRow {
  kind: ModuleKind
  count: number
  size: { w: number; d: number; h: number }
}

/** What a contractor needs to quote: each kind of piece, how many and its size. */
export function specRows(cfg: DesignConfig): SpecRow[] {
  const counts = new Map<ModuleKind, number>()
  for (const m of cfg.modules) counts.set(m.kind, (counts.get(m.kind) ?? 0) + 1)
  return MODULE_KINDS.filter((k) => counts.has(k)).map((k) => ({ kind: k, count: counts.get(k)!, size: MODULE_SIZE[k] }))
}
