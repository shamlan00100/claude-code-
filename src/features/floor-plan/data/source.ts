import type { EventSummary, PlanData, Viewer } from '../types'

export type PlanKey = { by: 'slug'; orgSlug: string; slug: string } | { by: 'id'; id: string }

/** Where floor plans come from. Supabase in production; the seed snapshot in the preview. */
export interface PlanSource {
  listEvents(viewer: Viewer): Promise<EventSummary[]>
  getPlan(key: PlanKey, viewer: Viewer): Promise<PlanData | null>
  /** The signed-in vendor's own category, for clash warnings. */
  myCategory(): Promise<string | null>
}

/** Vendors never see names the organizer hides. */
export function forViewer(plan: PlanData, viewer: Viewer): PlanData {
  if (viewer === 'org' || plan.event.showVendorNames) return plan
  return { ...plan, occupants: plan.occupants.map((o) => ({ ...o, businessName: null })) }
}
