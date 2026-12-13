import type { EventSetup, NewEventInput, PastEvent, PlanStats, Problem, PublishResult } from './types'

/** Where event setup is read and written. Supabase in production; the demo store in the preview. */
export interface SetupSource {
  /** The organizations the signed-in user may create events for. */
  myOrganizations(): Promise<{ id: string; name: string; slug: string }[]>
  /** Events of an organization that can be copied. */
  pastEvents(organizationId: string): Promise<PastEvent[]>
  getSetup(eventId: string): Promise<{ setup: EventSetup; plan: PlanStats | null } | null>
  /** Creates a draft (blank, or copied from a past event) and returns its id. */
  createEvent(input: NewEventInput): Promise<string>
  /** Saves every step in one go. Rejects when someone else saved since `setup.version`. Returns the new version. */
  saveSetup(setup: EventSetup): Promise<string | null>
  /** Gives booths without a tier their suggested tier; returns how many changed. */
  applySuggestedTiers(eventId: string): Promise<number>
  /** The server's own list (the wizard also computes it locally). */
  problems(eventId: string): Promise<Problem[]>
  publish(eventId: string): Promise<PublishResult>
}

export class StaleSetupError extends Error {
  constructor() {
    super('stale')
  }
}
