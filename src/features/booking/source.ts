import type { BookingTerms, Hold, MyRequest, SubmitInput } from './types'

/** Where booking data comes from: Supabase in production, this browser in the preview. Refusals throw BookingError. */
export interface BookingSource {
  terms(eventId: string): Promise<BookingTerms | null>
  /** The signed-in vendor's request for one event, or null. */
  myRequest(eventId: string): Promise<MyRequest | null>
  /** All of the signed-in vendor's requests, newest event first. */
  myRequests(): Promise<MyRequest[]>
  submit(input: SubmitInput): Promise<MyRequest>
  withdraw(requestId: string): Promise<void>
  /** Live holds at an event (instant booking). */
  holds(eventId: string): Promise<Hold[]>
  /** Hold a booth for ten minutes; returns when the hold runs out (ISO). */
  hold(boothId: string): Promise<string>
  release(boothId: string): Promise<void>
  /** Open an invite-only event from its link. */
  acceptInvite(token: string): Promise<{ orgSlug: string; slug: string }>
}
