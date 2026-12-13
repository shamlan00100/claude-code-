import type { EdLayout } from '../editor/model'
import type { EventSummary, PlanData, Viewer } from '../types'

export type PlanKey = { by: 'slug'; orgSlug: string; slug: string } | { by: 'id'; id: string }

/** Where floor plans come from. Supabase in production; the seed snapshot in the preview. */
export interface PlanSource {
  listEvents(viewer: Viewer): Promise<EventSummary[]>
  getPlan(key: PlanKey, viewer: Viewer): Promise<PlanData | null>
  /** The signed-in vendor's own category, for clash warnings. */
  myCategory(): Promise<string | null>
  /**
   * Save a whole layout (organizer). The database renumbers (until numbers are locked) and
   * derives booth attributes. Rejects when someone else saved since `plan.floor.version`.
   */
  savePlan(plan: PlanData, layout: EdLayout): Promise<{ version: string | null }>
  /** Publish the layout: booth numbers never change after this. */
  lockNumbers(plan: PlanData): Promise<{ version: string | null }>
  /** Store a venue drawing (PNG/JPEG/WebP); returns its storage path. */
  uploadBackground(plan: PlanData, file: Blob): Promise<string>
  /** A URL the browser can load for a stored drawing. */
  backgroundUrl(path: string): Promise<string | null>
}

/** Vendors never see names the organizer hides. */
export function forViewer(plan: PlanData, viewer: Viewer): PlanData {
  if (viewer === 'org' || plan.event.showVendorNames) return plan
  return { ...plan, occupants: plan.occupants.map((o) => ({ ...o, businessName: null })) }
}
