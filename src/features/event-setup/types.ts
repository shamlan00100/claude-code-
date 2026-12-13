/** What the event setup wizard edits. Both sources (Supabase, demo) read and write this shape. */
import type { ClashRule, EventStatus } from '@/features/floor-plan/types'

export type BookingMode = 'curated' | 'instant' | 'invite_only'
export type QuestionKind = 'short' | 'long' | 'yes_no' | 'choice'

export interface Question {
  id: string
  label: string
  kind: QuestionKind
  options?: string[]
  required: boolean
}

export interface SetupBasics {
  name: string
  slug: string
  description: string
  venueName: string
  startsOn: string // yyyy-mm-dd
  endsOn: string
  dailyHours: { open: string; close: string } | null
  expectedVisitorsPerDay: number | null
  bookingMode: BookingMode
}

export interface SetupRules {
  maxChoices: number
  maxBoothsPerVendor: number
  showVendorNames: boolean
}

export interface SetupPayments {
  depositPct: number
  depositWindowHours: number
  vatEnabled: boolean
  vatRateBp: number
  refundPolicy: string
  /** ISO timestamps (UTC). */
  applicationDeadline: string | null
  awardDate: string | null
  balanceDueAt: string | null
}

export interface SetupTier {
  id: string
  name: string
  priceFils: number
  earlyBirdPriceFils: number | null
  earlyBirdEndsAt: string | null
  sort: number
}

export interface SetupBoothType {
  id: string
  name: string
  width: number
  depth: number
  inclusions: string[]
  foodReady: boolean
}

export interface SetupAddon {
  id: string
  name: string
  priceFils: number
  stock: number | null
}

export interface SetupCategory {
  id: string
  category: string
  cap: number | null
  clashRule: ClashRule
}

export interface EventSetup {
  id: string
  organizationId: string
  orgSlug: string
  status: EventStatus
  publishedAt: string | null
  /** updated_at, for optimistic saves; null in the demo. */
  version: string | null
  inviteToken: string | null
  basics: SetupBasics
  rules: SetupRules
  payments: SetupPayments
  form: { questions: Question[]; requiredDocuments: string[] }
  tiers: SetupTier[]
  boothTypes: SetupBoothType[]
  addons: SetupAddon[]
  categories: SetupCategory[]
}

/** The parts of the floor plan the wizard needs to know about. */
export interface PlanStats {
  boothCount: number
  /** Booths with no tier and no price of their own (blocked booths excluded). */
  unpricedCount: number
  sectionCount: number
  zoneCount: number
  numbersLocked: boolean
  approximate: boolean
  width: number
  depth: number
  /** Booths per tier id. */
  perTier: Record<string, number>
}

export type ProblemCode =
  | 'no_booths'
  | 'no_tiers'
  | 'unpriced_booths'
  | 'starts_in_past'
  | 'no_deadline'
  | 'deadline_after_start'
  | 'award_before_deadline'
  | 'balance_after_start'
  | 'no_refund_policy'
  | 'no_floor_plan'

export interface Problem {
  code: ProblemCode
  n: number
}

export interface PastEvent {
  id: string
  name: string
  startsOn: string
  boothCount: number
}

export interface NewEventInput {
  organizationId: string
  basics: Pick<SetupBasics, 'name' | 'slug' | 'venueName' | 'startsOn' | 'endsOn' | 'bookingMode'> & {
    hallWidth?: number
    hallDepth?: number
  }
  copyFrom: string | null
}

export interface PublishResult {
  slug: string
  orgSlug: string
  inviteToken: string | null
}
