/** Read model for the floor plan viewer. Both data sources (Supabase, demo snapshot) produce it. */
import type { Brief, Footfall, Side, ZonePurpose } from './layout/engine'

export type BoothStatus = 'open' | 'held' | 'awarded' | 'blocked'
export type ClashRule = 'allow' | 'warn' | 'block'

export interface EventSummary {
  id: string
  slug: string
  orgSlug: string
  name: string
  venueName: string
  startsOn: string
  endsOn: string
  boothCount: number
  openCount: number
  approximate: boolean
  areaSqm: number | null
  status: EventStatus
}

export type EventStatus = 'draft' | 'open' | 'closed' | 'live' | 'archived'
export type NumberingDirection = 'ltr' | 'rtl' | 'snake'
export type PrefixStyle = 'letter_number' | 'letter_dash_number' | 'hall_letter_number'

/** A venue drawing traced under the plan. x/y in metres; the file lives in Storage. */
export interface PlanBackground {
  path: string
  pxPerMetre: number
  x: number
  y: number
  opacity: number
  naturalWidth: number
  naturalHeight: number
}

export interface PlanEvent {
  id: string
  slug: string
  orgSlug: string
  name: string
  organizationName: string
  venueName: string
  startsOn: string
  endsOn: string
  expectedVisitorsPerDay: number | null
  showVendorNames: boolean
  vatEnabled: boolean
  vatRateBp: number
  applicationDeadline: string | null
}

export interface PlanFloor {
  id: string
  width: number
  depth: number
  areaSqm: number | null
  approximate: boolean
  numbersLocked: boolean
  organizationId: string
  /** updated_at of the plan, for optimistic saves; null in the demo. */
  version: string | null
  background: PlanBackground | null
  brief: Brief | null
}

export interface PlanZone {
  id: string
  name: string
  purpose: ZonePurpose
  categories: string[]
  x: number
  y: number
  width: number
  depth: number
}

export interface PlanSection {
  id: string
  letter: string
  name: string | null
  direction: NumberingDirection
  startNumber: number
  prefixStyle: PrefixStyle
}

export interface PlanLandmark {
  id: string
  kind: string
  label: string | null
  x: number
  y: number
  width: number
  depth: number
}

export interface PlanTier {
  id: string
  name: string
  priceFils: number
  sort: number
}

export interface PlanBoothType {
  id: string
  name: string
  inclusions: string[]
  foodReady: boolean
}

export interface PlanCategory {
  category: string
  cap: number | null
  clashRule: ClashRule
}

export interface PlanBooth {
  id: string
  label: string
  number: number | null
  x: number
  y: number
  width: number
  depth: number
  front: Side
  status: BoothStatus
  sectionId: string | null
  zoneId: string | null
  tierId: string | null
  boothTypeId: string | null
  /** Override if set, else the tier price. Integer fils. */
  priceFils: number | null
  isCorner: boolean
  openSides: number
  neighbourIds: string[]
  distances: Record<string, number>
  footfall: Footfall | null
  footfallScore: number | null
  labelManual: boolean
}

export interface PlanOccupant {
  boothId: string
  category: string
  /** Null when the organizer hides vendor names from the public map. */
  businessName: string | null
}

export interface PlanData {
  event: PlanEvent
  floor: PlanFloor
  zones: PlanZone[]
  sections: PlanSection[]
  landmarks: PlanLandmark[]
  tiers: PlanTier[]
  boothTypes: PlanBoothType[]
  categories: PlanCategory[]
  booths: PlanBooth[]
  /** Open requests per booth id. */
  demand: Record<string, number>
  occupants: PlanOccupant[]
}

/** Who is looking: vendors see the public map; organizer members see everything of their own. */
export type Viewer = 'vendor' | 'org'
