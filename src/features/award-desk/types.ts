import type { BoothStatus, ClashRule, EventStatus } from '@/features/floor-plan/types'
import type { Question } from '@/features/event-setup/types'

export type RequestStatus = 'draft' | 'submitted' | 'awarded' | 'waitlisted' | 'declined' | 'withdrawn'
export type ChoiceState = 'pending' | 'awarded' | 'passed'
export type AwardStatus = 'pending_payment' | 'confirmed' | 'expired' | 'cancelled'
export type Decision = 'waitlist' | 'decline' | 'reopen'

export interface DeskEvent {
  id: string
  name: string
  orgSlug: string
  slug: string
  status: EventStatus
  startsOn: string
  maxBoothsPerVendor: number
  depositPct: number
  depositWindowHours: number
  vatEnabled: boolean
  vatRateBp: number
  requiredDocuments: string[]
  questions: Question[]
}

export interface DeskBooth {
  id: string
  label: string
  status: BoothStatus
  priceFils: number | null
  tierName: string | null
  neighbourIds: string[]
  heldByVendorId: string | null
  heldUntil: string | null
}

export interface DeskCategory {
  category: string
  cap: number | null
  clashRule: ClashRule
}

export interface DeskChoice {
  boothId: string
  rank: number
  state: ChoiceState
}

export interface DeskRequest {
  id: string
  vendorId: string
  status: RequestStatus
  submittedAt: string | null
  declineReason: string | null
  answers: Record<string, unknown>
  choices: DeskChoice[]
}

export interface DeskDocument {
  type: string
  expiresOn: string | null
  verified: boolean
}

/** What this organizer knows of the vendor from their own past events. */
export interface VendorHistory {
  /** Other events of this organizer the vendor asked to join. */
  events: number
  /** Booths awarded at those events. */
  booths: number
  declined: number
  /** Deposit invoices that are paid or past due, and how many were paid on time. */
  depositsDue: number
  depositsOnTime: number
}

export interface DeskVendor {
  id: string
  name: string
  category: string
  description: string | null
  instagram: string | null
  rating: number | null
  documents: DeskDocument[]
  history: VendorHistory
}

export interface DeskAward {
  id: string
  boothId: string
  applicationId: string
  status: AwardStatus
  awardedAt: string
  depositDueAt: string | null
  invoiceNumber: string | null
  invoiceTotalFils: number | null
}

export interface DeskData {
  event: DeskEvent
  booths: DeskBooth[]
  categories: DeskCategory[]
  requests: DeskRequest[]
  vendors: DeskVendor[]
  awards: DeskAward[]
}

/** Events in the picker. */
export interface DeskEventSummary {
  id: string
  name: string
  status: EventStatus
  startsOn: string
  endsOn: string
  waiting: number
  contested: number
  awarded: number
  boothCount: number
}

export interface AwardResult {
  awardId: string
  applicationId: string
  boothId: string
  label: string
  status: AwardStatus
  depositDueAt: string | null
  invoiceNumber: string | null
  invoiceTotalFils: number | null
  passed: string[]
}

export interface BulkResult {
  awarded: AwardResult[]
  skipped: { applicationId: string; boothId: string; code: AwardErrorCode }[]
}

export const AWARD_ERROR_CODES = [
  'not_found', 'forbidden', 'event_not_open', 'not_awardable', 'booth_not_in_event', 'booth_taken', 'booth_blocked',
  'booth_held', 'booth_unpriced', 'vendor_limit', 'cap_reached', 'clash_blocked', 'too_many', 'not_waiting',
  'reason_required', 'reason_too_long', 'bad_decision', 'unknown',
] as const
export type AwardErrorCode = (typeof AWARD_ERROR_CODES)[number]

export class AwardError extends Error {
  code: AwardErrorCode
  constructor(code: AwardErrorCode, message: string = code) {
    super(message)
    this.code = code
  }
}
