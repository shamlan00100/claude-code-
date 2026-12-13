import { derive, renumber, type EdLayout } from '../editor/model'
import type { EventSummary, PlanBooth, PlanData } from '../types'
import { forViewer, type PlanSource } from './source'
import snapshot from './demo-plans.json'

interface DemoEvent {
  organizationId: string
  summary: EventSummary
  plan: PlanData
}

/**
 * The preview has no backend: it reads the sample events generated with the seed
 * (scripts/gen-seed.mjs) and keeps organizer edits in this browser (localStorage).
 * Uploaded drawings live only for the session (object URLs).
 */
const STORE_KEY = 'booths.demo-plans.v1'
const base = (snapshot as unknown as { events: DemoEvent[] }).events

function load(): DemoEvent[] {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : null
    if (saved) {
      const edits = JSON.parse(saved) as Record<string, PlanData>
      return base.map((e) => (edits[e.plan.event.id] ? { ...e, plan: edits[e.plan.event.id]!, summary: summarize(e.summary, edits[e.plan.event.id]!) } : e))
    }
  } catch {
    /* a corrupt store falls back to the snapshot */
  }
  return base
}

function persist(plan: PlanData) {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Record<string, PlanData>
    saved[plan.event.id] = plan
    localStorage.setItem(STORE_KEY, JSON.stringify(saved))
  } catch {
    /* storage full or unavailable: edits last for this page only */
  }
}

const summarize = (s: EventSummary, plan: PlanData): EventSummary => ({
  ...s,
  boothCount: plan.booths.length,
  openCount: plan.booths.filter((b) => b.status === 'open').length,
  approximate: plan.floor.approximate,
})

let events = load()
const blobs = new Map<string, string>()
const find = (id: string) => events.find((e) => e.plan.event.id === id)

/** Apply a layout the way save_floor_plan does: renumber, derive, keep bookings. */
export function applyLayout(plan: PlanData, layout: EdLayout): PlanData {
  const numbered = renumber(layout, plan.floor.numbersLocked)
  const attrs = derive(numbered)
  const byLabel = new Map(numbered.booths.map((b) => [b.label, b.id]))
  const old = new Map(plan.booths.map((b) => [b.id, b]))
  const booths: PlanBooth[] = numbered.booths.map((b) => {
    const a = attrs.get(b.id)!
    const tier = plan.tiers.find((t) => t.id === b.tierId)
    return {
      id: b.id, label: b.label, number: b.number, x: b.x, y: b.y, width: b.width, depth: b.depth, front: b.front,
      status: old.get(b.id)?.status === 'held' || old.get(b.id)?.status === 'awarded' ? old.get(b.id)!.status : b.status,
      sectionId: b.sectionId, zoneId: b.zoneId, tierId: b.tierId, boothTypeId: b.boothTypeId,
      priceFils: old.get(b.id)?.priceFils ?? tier?.priceFils ?? null,
      isCorner: a.isCorner, openSides: a.openSides, neighbourIds: a.neighbours.map((l) => byLabel.get(l)!).filter(Boolean),
      distances: a.distances, footfall: a.footfall, footfallScore: a.footfallScore, labelManual: b.labelManual,
    }
  })
  return {
    ...plan,
    floor: { ...plan.floor, width: layout.width, depth: layout.depth, approximate: layout.approximate, background: layout.background, version: new Date().toISOString() },
    sections: numbered.sections.map((s) => ({ ...s })),
    zones: numbered.zones.map((z) => ({ ...z })),
    landmarks: numbered.landmarks.map((l) => ({ ...l })),
    booths,
  }
}

export const demoSource: PlanSource = {
  async listEvents(viewer) {
    return events.filter((e) => viewer === 'org' || e.summary.status !== 'draft').map((e) => e.summary)
  },
  async getPlan(key, viewer) {
    const hit = events.find((e) =>
      key.by === 'id' ? e.plan.event.id === key.id : e.plan.event.slug === key.slug && e.plan.event.orgSlug === key.orgSlug,
    )
    if (!hit || (viewer === 'vendor' && hit.summary.status === 'draft')) return null
    return forViewer(hit.plan, viewer)
  },
  async myCategory() {
    return 'Coffee' // the demo vendor, Qahwa House
  },
  async savePlan(plan, layout) {
    const hit = find(plan.event.id)
    if (!hit) throw new Error('Event not found')
    if (plan.floor.version !== hit.plan.floor.version) throw new Error('This plan was changed in another tab. Reload to see the changes.')
    const next = applyLayout(hit.plan, layout)
    events = events.map((e) => (e === hit ? { ...e, plan: next, summary: summarize(e.summary, next) } : e))
    persist(next)
    return { version: next.floor.version }
  },
  async lockNumbers(plan) {
    const hit = find(plan.event.id)
    if (!hit) throw new Error('Event not found')
    const next = { ...hit.plan, floor: { ...hit.plan.floor, numbersLocked: true, version: new Date().toISOString() } }
    events = events.map((e) => (e === hit ? { ...e, plan: next } : e))
    persist(next)
    return { version: next.floor.version }
  },
  async uploadBackground(plan, file) {
    const path = `${plan.floor.organizationId}/${plan.floor.id}/${Date.now()}.png`
    blobs.set(path, URL.createObjectURL(file))
    return path
  },
  async backgroundUrl(path) {
    return blobs.get(path) ?? null
  },
}

/** Tests: forget local edits. */
export function resetDemoStore() {
  try {
    localStorage.removeItem(STORE_KEY)
  } catch {
    /* ignore */
  }
  events = base
}
