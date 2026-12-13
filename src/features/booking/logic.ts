/** Booking rules shared by the request screens and the preview's data source. Mirrors submit_application(). */
import type { Question } from '@/features/event-setup/types'
import type { VendorDocument } from '@/features/onboarding/types'
import { vatFils } from '@/features/floor-plan/plan-logic'
import type { Answers, BookingErrorCode, BookingTerms, MyRequest, RequestDraft, RequestStatus } from './types'

export const HOLD_MINUTES = 10
export const MAX_ADDON_QTY = 20

export const emptyDraft = (): RequestDraft => ({ choices: [], addons: {}, answers: {} })

export function draftFrom(r: MyRequest | null): RequestDraft {
  if (!r) return emptyDraft()
  return {
    choices: [...r.choices].sort((a, b) => a.rank - b.rank).map((c) => c.boothId),
    addons: Object.fromEntries(r.addons.map((a) => [a.addonId, a.quantity])),
    answers: { ...r.answers },
  }
}

/** Why the event is not taking requests right now, or null when it is. */
export function closedReason(terms: Pick<BookingTerms, 'status' | 'deadline'>, now = new Date()): 'not_open' | 'deadline_passed' | null {
  if (terms.status !== 'open') return 'not_open'
  if (terms.deadline && now.getTime() > new Date(terms.deadline).getTime()) return 'deadline_passed'
  return null
}

/** A request the vendor may still change. */
export const isEditable = (status: RequestStatus | null | undefined) => !status || status === 'draft' || status === 'submitted' || status === 'withdrawn'

/** Add or remove a booth; the newest choice goes last. Returns the same list when full. */
export function toggleChoice(choices: string[], id: string, max: number): string[] {
  if (choices.includes(id)) return choices.filter((c) => c !== id)
  if (choices.length >= max) return choices
  return [...choices, id]
}

/** Move a choice one place up (-1) or down (+1) in the ranking. */
export function moveChoice(choices: string[], id: string, dir: -1 | 1): string[] {
  const i = choices.indexOf(id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= choices.length) return choices
  const next = [...choices]
  ;[next[i], next[j]] = [next[j]!, next[i]!]
  return next
}

const blank = (v: unknown) => v === undefined || v === null || v === ''

/** Question ids that are unanswered (when required) or answered with something invalid. */
export function answerProblems(questions: Question[], answers: Answers): string[] {
  return questions
    .filter((q) => {
      const v = answers[q.id]
      if (blank(v)) return q.required
      switch (q.kind) {
        case 'yes_no':
          return typeof v !== 'boolean'
        case 'choice':
          return typeof v !== 'string' || !(q.options ?? []).includes(v)
        case 'long':
          return typeof v !== 'string' || v.length > 2000
        default:
          return typeof v !== 'string' || v.length > 200
      }
    })
    .map((q) => q.id)
}

/** Required document types the vendor lacks, or holds only expiring before the event starts. */
export function missingDocuments(required: string[], docs: Pick<VendorDocument, 'docType' | 'expiresOn'>[], startsOn: string): string[] {
  return required.filter((type) => !docs.some((d) => d.docType === type && (!d.expiresOn || d.expiresOn >= startsOn)))
}

/** Answers for this event's questions only, without blanks. */
export function cleanAnswers(questions: Question[], answers: Answers): Answers {
  return Object.fromEntries(questions.filter((q) => !blank(answers[q.id])).map((q) => [q.id, answers[q.id]!]))
}

export type DraftProblem = { code: BookingErrorCode; fields?: string[] }

/** Everything the vendor still has to fix before sending, in the order the form shows it. */
export function draftProblems(terms: BookingTerms, draft: RequestDraft, docs: Pick<VendorDocument, 'docType' | 'expiresOn'>[]): DraftProblem[] {
  const out: DraftProblem[] = []
  if (draft.choices.length === 0) out.push({ code: 'no_choices' })
  if (draft.choices.length > terms.maxChoices) out.push({ code: 'too_many' })
  if (terms.mode === 'instant' && draft.choices.length > 1) out.push({ code: 'instant_one' })
  for (const a of terms.addons) {
    const qty = draft.addons[a.id] ?? 0
    if (qty > 0 && a.left !== null && qty > a.left) out.push({ code: 'addon_sold_out', fields: [a.id] })
  }
  const answers = answerProblems(terms.questions, draft.answers)
  if (answers.length) out.push({ code: 'answers_missing', fields: answers })
  const missing = missingDocuments(terms.requiredDocuments, docs, terms.startsOn)
  if (missing.length) out.push({ code: 'documents_missing', fields: missing })
  return out
}

export interface Estimate {
  boothFils: number
  addonsFils: number
  vatFils: number
  totalFils: number
  depositFils: number
}

/** What the vendor would pay if they get their first choice. Integer fils; VAT per line, half-up. */
export function estimate(terms: BookingTerms, boothPriceFils: number | null, addons: Record<string, number>): Estimate | null {
  if (boothPriceFils === null) return null
  const lines = [boothPriceFils, ...terms.addons.map((a) => a.priceFils * (addons[a.id] ?? 0))]
  const net = lines.reduce((s, x) => s + x, 0)
  const vat = terms.vatEnabled ? lines.reduce((s, x) => s + vatFils(x, terms.vatRateBp), 0) : 0
  const total = net + vat
  return {
    boothFils: boothPriceFils,
    addonsFils: net - boothPriceFils,
    vatFils: vat,
    totalFils: total,
    depositFils: Math.round((total * terms.depositPct) / 100),
  }
}

export type TrackerStep = 'sent' | 'review' | 'decision' | 'payment'
export type StepState = 'done' | 'current' | 'upcoming' | 'stopped'

/** Where a request is: sent → under review → decision → payment (M8). */
export function tracker(status: RequestStatus): { step: TrackerStep; state: StepState }[] {
  const steps: TrackerStep[] = ['sent', 'review', 'decision', 'payment']
  const reached: Record<RequestStatus, number> = { draft: -1, submitted: 1, waitlisted: 2, declined: 2, withdrawn: 0, awarded: 3 }
  const at = reached[status]
  return steps.map((step, i) => ({
    step,
    state:
      status === 'withdrawn' && i === 0
        ? 'stopped'
        : status === 'declined' && i === 2
          ? 'stopped'
          : i < at || (status === 'awarded' && i === 2)
            ? 'done'
            : i === at
              ? 'current'
              : 'upcoming',
  }))
}

/** Whole seconds until a hold runs out (0 when expired). */
export const secondsLeft = (heldUntil: string, now = Date.now()) => Math.max(0, Math.ceil((new Date(heldUntil).getTime() - now) / 1000))

export const formatCountdown = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export const requestPath = (orgSlug: string, slug: string) => `/v/events/${orgSlug}/${slug}/request`
export const planPath = (orgSlug: string, slug: string) => `/v/events/${orgSlug}/${slug}`
export const designPath = (orgSlug: string, slug: string, label: string) => `/v/design/${orgSlug}/${slug}/${encodeURIComponent(label)}`
