/** Rules the wizard shares with the database (event_publish_problems) and the demo source. */
import type { EventSetup, PlanStats, Problem, Question, SetupTier } from './types'

export const STEPS = ['basics', 'plan', 'booths', 'categories', 'form', 'payments', 'review'] as const
export type Step = (typeof STEPS)[number]

export const DOC_TYPES = ['cr', 'food_licence', 'municipality_permit', 'insurance'] as const

/** Bahrain is UTC+3 all year (no daylight saving). */
const BAHRAIN_OFFSET_MIN = 180

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))

/** "Lamah Winter Market 2027!" → "lamah-winter-market-2027" (the database applies the same rule). */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** "120", "120.5", "1,200.250" → fils. Null for anything else (negative, more than 3 decimals). */
export function parseBhd(text: string): number | null {
  const t = text.replace(/,/g, '').replace(/\s*BHD\s*$/i, '').trim()
  const m = /^(\d{1,7})(?:\.(\d{0,3}))?$/.exec(t)
  if (!m) return null
  return Number(m[1]) * 1000 + Number((m[2] ?? '').padEnd(3, '0'))
}

/** 120000 → "120.000" (for inputs; formatFils adds the currency). */
export const filsToInput = (fils: number | null) =>
  fils === null ? '' : `${Math.floor(fils / 1000)}.${String(fils % 1000).padStart(3, '0')}`

/** A Bahrain date and time ("2027-01-08", "23:59") → UTC ISO. */
export function bahrainToIso(date: string, time = '23:59'): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number]
  const [h, mi] = time.split(':').map(Number) as [number, number]
  return new Date(Date.UTC(y, mo - 1, d, h, mi) - BAHRAIN_OFFSET_MIN * 60_000).toISOString()
}

/** UTC ISO → the Bahrain date and time, for date/time inputs. */
export function isoToBahrain(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: '', time: '' }
  const local = new Date(new Date(iso).getTime() + BAHRAIN_OFFSET_MIN * 60_000).toISOString()
  return { date: local.slice(0, 10), time: local.slice(11, 16) }
}

/** Today in Bahrain, yyyy-mm-dd. */
export const bahrainToday = (now = new Date()) => isoToBahrain(now.toISOString()).date

/** Midnight at the start of the event, Bahrain time. */
const eventStart = (startsOn: string) => bahrainToIso(startsOn, '00:00')!

/** Mirrors public.event_publish_problems: what stops the event from taking bookings. */
export function publishProblems(s: EventSetup, plan: PlanStats | null, today = bahrainToday()): Problem[] {
  const out: Problem[] = []
  const p = s.payments
  if (!plan) out.push({ code: 'no_floor_plan', n: 0 })
  if (plan && plan.boothCount === 0) out.push({ code: 'no_booths', n: 0 })
  if (!s.tiers.length) out.push({ code: 'no_tiers', n: 0 })
  if (plan && plan.unpricedCount > 0) out.push({ code: 'unpriced_booths', n: plan.unpricedCount })
  if (s.basics.startsOn && s.basics.startsOn < today) out.push({ code: 'starts_in_past', n: 0 })
  if (!p.applicationDeadline && s.basics.bookingMode !== 'instant') out.push({ code: 'no_deadline', n: 0 })
  if (p.applicationDeadline && s.basics.startsOn && p.applicationDeadline >= eventStart(s.basics.startsOn))
    out.push({ code: 'deadline_after_start', n: 0 })
  if (p.awardDate && p.applicationDeadline && p.awardDate < p.applicationDeadline) out.push({ code: 'award_before_deadline', n: 0 })
  if (p.balanceDueAt && s.basics.startsOn && p.balanceDueAt > eventStart(s.basics.startsOn)) out.push({ code: 'balance_after_start', n: 0 })
  if (!p.refundPolicy.trim()) out.push({ code: 'no_refund_policy', n: 0 })
  return out
}

/** The step where each problem is fixed. */
export const PROBLEM_STEP: Record<Problem['code'], Step> = {
  no_floor_plan: 'plan',
  no_booths: 'plan',
  no_tiers: 'booths',
  unpriced_booths: 'booths',
  starts_in_past: 'basics',
  no_deadline: 'payments',
  deadline_after_start: 'payments',
  award_before_deadline: 'payments',
  balance_after_start: 'payments',
  no_refund_policy: 'payments',
}

/** Steps with something left to do, for the step list. */
export function stepsNeedingWork(s: EventSetup, plan: PlanStats | null, today = bahrainToday()): Set<Step> {
  const steps = new Set<Step>(publishProblems(s, plan, today).map((p) => PROBLEM_STEP[p.code]))
  if (!s.basics.name.trim() || !s.basics.venueName.trim() || !s.basics.startsOn || !s.basics.endsOn) steps.add('basics')
  if (formErrors(s.form.questions).size) steps.add('form')
  return steps
}

/** Questions the database would refuse, by id. */
export function formErrors(questions: Question[]): Map<string, 'label' | 'options'> {
  const out = new Map<string, 'label' | 'options'>()
  for (const q of questions) {
    if (!q.label.trim()) out.set(q.id, 'label')
    else if (q.kind === 'choice' && (q.options ?? []).filter((o) => o.trim()).length < 2) out.set(q.id, 'options')
  }
  return out
}

/** Mirrors derive_booth_attributes' suggested tier: busy corners get the dearest tier, corners the middle, the rest the cheapest. */
export function suggestTier(tiers: SetupTier[], booth: { isCorner: boolean; footfall: string | null }): string | null {
  const byPrice = [...tiers].sort((a, b) => b.priceFils - a.priceFils || a.sort - b.sort)
  if (!byPrice.length) return null
  if (booth.footfall === 'high' && booth.isCorner) return byPrice[0]!.id
  if (booth.isCorner) return byPrice[Math.max(0, Math.ceil(byPrice.length / 2) - 1)]!.id
  return byPrice[byPrice.length - 1]!.id
}

/** The link vendors use. Invite-only events carry their token. */
export function publicPath(orgSlug: string, slug: string, inviteToken: string | null) {
  return `/e/${orgSlug}/${slug}${inviteToken ? `?invite=${inviteToken}` : ''}`
}
