/** Vendor booking: what a vendor sees about an event's rules, and their own requests. */
import type { BookingMode, Question } from '@/features/event-setup/types'
import type { EventStatus } from '@/features/floor-plan/types'

export type RequestStatus = 'draft' | 'submitted' | 'awarded' | 'waitlisted' | 'declined' | 'withdrawn'
export type ChoiceState = 'pending' | 'awarded' | 'passed'
export type Answers = Record<string, string | boolean>

export interface BookingAddon {
  id: string
  name: string
  priceFils: number
  /** null = unlimited */
  left: number | null
}

/** The event's booking rules, as a vendor needs them. */
export interface BookingTerms {
  eventId: string
  orgSlug: string
  slug: string
  name: string
  status: EventStatus
  mode: BookingMode
  maxChoices: number
  /** ISO (UTC) */
  deadline: string | null
  startsOn: string
  endsOn: string
  questions: Question[]
  requiredDocuments: string[]
  addons: BookingAddon[]
  vatEnabled: boolean
  vatRateBp: number
  depositPct: number
  refundPolicy: string
}

export interface RequestChoice {
  boothId: string
  label: string
  rank: number
  state: ChoiceState
  priceFils: number | null
}

export interface MyRequest {
  id: string
  eventId: string
  eventName: string
  orgSlug: string
  slug: string
  startsOn: string
  endsOn: string
  deadline: string | null
  mode: BookingMode
  status: RequestStatus
  choices: RequestChoice[]
  addons: { addonId: string; quantity: number }[]
  answers: Answers
  submittedAt: string | null
  /** Why the organizer declined, shown to the vendor. */
  declineReason?: string | null
  /** updated_at, sent back so a change on another device is not overwritten. */
  version: string | null
}

/** What the vendor is putting together before sending. Saved in the browser between visits. */
export interface RequestDraft {
  choices: string[]
  addons: Record<string, number>
  answers: Answers
}

export interface Hold {
  boothId: string
  heldUntil: string
  mine: boolean
}

export interface SubmitInput {
  eventId: string
  choices: string[]
  addons: { addonId: string; quantity: number }[]
  answers: Answers
  version: string | null
}

export type BookingErrorCode =
  | 'no_profile' | 'not_open' | 'deadline_passed' | 'decided' | 'stale' | 'no_choices' | 'too_many' | 'duplicate'
  | 'booth_taken' | 'booth_held' | 'booth_unpriced' | 'instant_one' | 'hold_expired' | 'not_instant' | 'clash_blocked'
  | 'addon_invalid' | 'addon_sold_out' | 'answers_missing' | 'documents_missing' | 'not_found' | 'invite_invalid' | 'unknown'

export const BOOKING_ERROR_CODES: BookingErrorCode[] = [
  'no_profile', 'not_open', 'deadline_passed', 'decided', 'stale', 'no_choices', 'too_many', 'duplicate',
  'booth_taken', 'booth_held', 'booth_unpriced', 'instant_one', 'hold_expired', 'not_instant', 'clash_blocked',
  'addon_invalid', 'addon_sold_out', 'answers_missing', 'documents_missing', 'not_found', 'invite_invalid', 'unknown',
]

/** A refusal from the booking rules. `fields` lists question ids or document types when relevant. */
export class BookingError extends Error {
  constructor(
    public code: BookingErrorCode,
    message: string = code,
    public fields: string[] = [],
  ) {
    super(message)
    this.name = 'BookingError'
  }
}
