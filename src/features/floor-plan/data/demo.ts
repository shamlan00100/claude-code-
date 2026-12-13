import type { EventSummary, PlanData } from '../types'
import { forViewer, type PlanSource } from './source'
import snapshot from './demo-plans.json'

interface DemoEvent {
  organizationId: string
  summary: EventSummary
  plan: PlanData
}

const events = (snapshot as unknown as { events: DemoEvent[] }).events

/** Reads the published sample events generated with the seed (scripts/gen-seed.mjs). */
export const demoSource: PlanSource = {
  async listEvents() {
    return events.map((e) => e.summary)
  },
  async getPlan(key, viewer) {
    const hit = events.find((e) =>
      key.by === 'id' ? e.plan.event.id === key.id : e.plan.event.slug === key.slug && e.plan.event.orgSlug === key.orgSlug,
    )
    return hit ? forViewer(hit.plan, viewer) : null
  },
  async myCategory() {
    return 'Coffee' // the demo vendor, Qahwa House
  },
}
