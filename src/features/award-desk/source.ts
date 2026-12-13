import type { AwardResult, BulkResult, Decision, DeskData, DeskEventSummary } from './types'

/** Where the award desk reads and decides: Supabase in production, this browser in the preview. Refusals throw AwardError. */
export interface AwardDeskSource {
  /** Published events of the organizations the user manages. */
  events(): Promise<DeskEventSummary[]>
  desk(eventId: string): Promise<DeskData | null>
  award(requestId: string, boothId: string): Promise<AwardResult>
  decide(requestId: string, decision: Decision, reason: string | null): Promise<void>
  awardUncontested(eventId: string): Promise<BulkResult>
}
