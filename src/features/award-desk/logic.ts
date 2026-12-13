/**
 * The award desk's reading of the data. The rules mirror private.award() and
 * award_uncontested() in supabase/migrations/20261217100000_m7_award_desk.sql, so the desk can
 * explain a refusal before the organizer presses the button; the database still decides.
 */
import { vatFils } from '@/features/floor-plan/plan-logic'
import type {
  AwardErrorCode, AwardResult, BulkResult, Decision, DeskAward, DeskBooth, DeskData, DeskRequest, DeskVendor, VendorHistory,
} from './types'
import { AwardError } from './types'

const LIVE = new Set(['pending_payment', 'confirmed'])
export const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, 'en', { numeric: true })

export const liveAwards = (d: DeskData): DeskAward[] => d.awards.filter((a) => LIVE.has(a.status))
export const liveAwardsOf = (d: DeskData, requestId: string) => liveAwards(d).filter((a) => a.applicationId === requestId)
export const boothFree = (b: DeskBooth) => b.status === 'open' || b.status === 'held'
export const vendorOf = (d: DeskData, r: DeskRequest) => d.vendors.find((v) => v.id === r.vendorId)!
const boothOf = (d: DeskData, id: string) => d.booths.find((b) => b.id === id)

/** Still in the running for a booth: waiting, waitlisted, or awarded with room for another. */
export function isActive(d: DeskData, r: DeskRequest): boolean {
  if (r.status === 'submitted' || r.status === 'waitlisted') return true
  return r.status === 'awarded' && liveAwardsOf(d, r.id).length < d.event.maxBoothsPerVendor
}

/** The request's most wanted booth that is still free. */
export function topChoice(d: DeskData, r: DeskRequest): DeskBooth | null {
  const c = [...r.choices]
    .sort((a, b) => a.rank - b.rank)
    .find((x) => x.state === 'pending' && boothFree(boothOf(d, x.boothId) ?? ({ status: 'awarded' } as DeskBooth)))
  return c ? boothOf(d, c.boothId) ?? null : null
}

export interface QueueEntry {
  request: DeskRequest
  vendor: DeskVendor
  rank: number
  /** This booth is the vendor's most wanted booth still free. */
  isTop: boolean
}

/** Who is asking for a booth: first choices first, then whoever asked earliest. */
export function queueFor(d: DeskData, boothId: string): QueueEntry[] {
  return d.requests
    .filter((r) => isActive(d, r))
    .flatMap((r) => {
      const c = r.choices.find((x) => x.boothId === boothId && x.state === 'pending')
      return c ? [{ request: r, vendor: vendorOf(d, r), rank: c.rank, isTop: topChoice(d, r)?.id === boothId }] : []
    })
    .sort(
      (a, b) =>
        Number(a.request.status === 'waitlisted') - Number(b.request.status === 'waitlisted') ||
        a.rank - b.rank ||
        (a.request.submittedAt ?? '').localeCompare(b.request.submittedAt ?? ''),
    )
}

export interface BoothQueue {
  booth: DeskBooth
  queue: QueueEntry[]
  contested: boolean
}

/** Free booths somebody asked for. Contested booths first, busiest first. */
export function boothQueues(d: DeskData): BoothQueue[] {
  return d.booths
    .filter(boothFree)
    .map((booth) => {
      const queue = queueFor(d, booth.id)
      return { booth, queue, contested: queue.length > 1 }
    })
    .filter((q) => q.queue.length > 0)
    .sort((a, b) => Number(b.contested) - Number(a.contested) || b.queue.length - a.queue.length || byLabel(a.booth, b.booth))
}

/** Waiting requests with no free booth left among their choices. */
export function outOfChoices(d: DeskData): DeskRequest[] {
  return d.requests.filter((r) => (r.status === 'submitted' || r.status === 'waitlisted') && !topChoice(d, r))
}

/** What award_uncontested() would award, in the same order. Caps are checked one by one, as there. */
export function uncontestedPlan(d: DeskData): { request: DeskRequest; booth: DeskBooth }[] {
  return d.requests
    .filter((r) => r.status === 'submitted')
    .sort((a, b) => (a.submittedAt ?? '￿').localeCompare(b.submittedAt ?? '￿') || a.id.localeCompare(b.id))
    .flatMap((r) => {
      const booth = topChoice(d, r)
      if (!booth) return []
      const others = d.requests.some(
        (o) =>
          o.id !== r.id &&
          ['submitted', 'waitlisted', 'awarded'].includes(o.status) &&
          o.choices.some((c) => c.boothId === booth.id && c.state === 'pending'),
      )
      return others ? [] : [{ request: r, booth }]
    })
}

/** Category places used against their cap. */
export function categoryUsage(d: DeskData): { category: string; used: number; cap: number | null }[] {
  const used = new Map<string, number>()
  for (const a of liveAwards(d)) {
    const r = d.requests.find((x) => x.id === a.applicationId)
    const v = r && vendorOf(d, r)
    if (v) used.set(v.category, (used.get(v.category) ?? 0) + 1)
  }
  return d.categories.map((c) => ({ category: c.category, used: used.get(c.category) ?? 0, cap: c.cap }))
}

/** A neighbour of this booth already awarded to another vendor in the same category. */
export function clashAt(d: DeskData, vendor: DeskVendor, booth: DeskBooth): { rule: 'warn' | 'block'; label: string } | null {
  const rule = d.categories.find((c) => c.category === vendor.category)?.clashRule ?? 'warn'
  if (rule === 'allow') return null
  for (const a of liveAwards(d)) {
    if (!booth.neighbourIds.includes(a.boothId)) continue
    const r = d.requests.find((x) => x.id === a.applicationId)
    const v = r && vendorOf(d, r)
    if (v && v.id !== vendor.id && v.category === vendor.category) return { rule, label: boothOf(d, a.boothId)?.label ?? '' }
  }
  return null
}

/** Why award_booth() would refuse, or null. */
export function checkAward(d: DeskData, requestId: string, boothId: string, now = Date.now()): AwardErrorCode | null {
  const r = d.requests.find((x) => x.id === requestId)
  if (!r) return 'not_found'
  if (!['open', 'closed', 'live'].includes(d.event.status)) return 'event_not_open'
  if (!['submitted', 'waitlisted', 'awarded'].includes(r.status)) return 'not_awardable'
  const b = boothOf(d, boothId)
  if (!b) return 'booth_not_in_event'
  if (b.status === 'awarded' || liveAwards(d).some((a) => a.boothId === b.id)) return 'booth_taken'
  if (b.status === 'blocked') return 'booth_blocked'
  if (b.heldByVendorId && b.heldByVendorId !== r.vendorId && b.heldUntil && new Date(b.heldUntil).getTime() > now) return 'booth_held'
  if (b.priceFils === null) return 'booth_unpriced'
  if (liveAwardsOf(d, r.id).length >= d.event.maxBoothsPerVendor) return 'vendor_limit'
  const v = vendorOf(d, r)
  const usage = categoryUsage(d).find((c) => c.category === v.category)
  if (usage && usage.cap !== null && usage.used >= usage.cap) return 'cap_reached'
  if (clashAt(d, v, b)?.rule === 'block') return 'clash_blocked'
  if (!r.choices.some((c) => c.boothId === b.id) && Math.max(0, ...r.choices.map((c) => c.rank)) >= 10) return 'too_many'
  return null
}

/** The deposit invoice award_booth() would issue for this booth. */
export function depositFor(d: DeskData, booth: DeskBooth): { subtotalFils: number; vatFils: number; totalFils: number } | null {
  if (booth.priceFils === null || d.event.depositPct === 0) return null
  const sub = Math.round((booth.priceFils * d.event.depositPct) / 100)
  const vat = d.event.vatEnabled ? vatFils(sub, d.event.vatRateBp) : 0
  return { subtotalFils: sub, vatFils: vat, totalFils: sub + vat }
}

export function onTimeRate(h: VendorHistory): number | null {
  return h.depositsDue > 0 ? h.depositsOnTime / h.depositsDue : null
}

export type FlagCode = 'documents_missing' | 'documents_unverified' | 'cap_full' | 'late_payer' | 'declined_before' | 'out_of_choices' | 'first_time'
export interface Flag {
  code: FlagCode
  tone: 'warn' | 'info'
  detail?: string
}

/** What an organizer should know before deciding on this request. */
export function flagsFor(d: DeskData, r: DeskRequest): Flag[] {
  const v = vendorOf(d, r)
  const flags: Flag[] = []
  const missing = d.event.requiredDocuments.filter(
    (t) => !v.documents.some((x) => x.type === t && (!x.expiresOn || x.expiresOn >= d.event.startsOn)),
  )
  if (missing.length) flags.push({ code: 'documents_missing', tone: 'warn', detail: missing.join(', ') })
  else if (v.documents.some((x) => d.event.requiredDocuments.includes(x.type) && !x.verified)) {
    flags.push({ code: 'documents_unverified', tone: 'info' })
  }
  const usage = categoryUsage(d).find((c) => c.category === v.category)
  if (usage && usage.cap !== null && usage.used >= usage.cap && r.status !== 'awarded') {
    flags.push({ code: 'cap_full', tone: 'warn', detail: `${usage.used}/${usage.cap}` })
  }
  const rate = onTimeRate(v.history)
  if (rate !== null && v.history.depositsDue >= 2 && rate < 0.8) flags.push({ code: 'late_payer', tone: 'warn', detail: `${Math.round(rate * 100)}%` })
  if (v.history.declined > 0) flags.push({ code: 'declined_before', tone: 'info', detail: String(v.history.declined) })
  if ((r.status === 'submitted' || r.status === 'waitlisted') && !topChoice(d, r)) flags.push({ code: 'out_of_choices', tone: 'warn' })
  if (v.history.events === 0) flags.push({ code: 'first_time', tone: 'info' })
  return flags
}

export interface DeskStats {
  waiting: number
  contested: number
  uncontested: number
  awarded: number
  open: number
  boothCount: number
}

export function deskStats(d: DeskData): DeskStats {
  const queues = boothQueues(d)
  return {
    waiting: d.requests.filter((r) => r.status === 'submitted' || r.status === 'waitlisted').length,
    contested: queues.filter((q) => q.contested).length,
    uncontested: uncontestedPlan(d).length,
    awarded: liveAwards(d).length,
    open: d.booths.filter(boothFree).length,
    boothCount: d.booths.length,
  }
}

// ───────── In-browser awarding, for the preview (the same steps as private.award) ─────────

export function applyAward(
  d: DeskData,
  requestId: string,
  boothId: string,
  opts: { now?: Date; invoiceNumber: string | null },
): { data: DeskData; result: AwardResult } {
  const code = checkAward(d, requestId, boothId, opts.now?.getTime())
  if (code) throw new AwardError(code)
  const now = opts.now ?? new Date()
  const r = d.requests.find((x) => x.id === requestId)!
  const booth = boothOf(d, boothId)!
  const deposit = depositFor(d, booth)
  const dueAt = new Date(now.getTime() + d.event.depositWindowHours * 3_600_000).toISOString()
  const award: DeskAward = {
    id: crypto.randomUUID(), boothId, applicationId: r.id, status: deposit ? 'pending_payment' : 'confirmed',
    awardedAt: now.toISOString(), depositDueAt: dueAt, invoiceNumber: deposit ? opts.invoiceNumber : null,
    invoiceTotalFils: deposit?.totalFils ?? null,
  }
  const atLimit = liveAwardsOf(d, r.id).length + 1 >= d.event.maxBoothsPerVendor
  const passed = new Set<string>()
  const requests = d.requests.map((x) => {
    if (x.id === r.id) {
      const has = x.choices.some((c) => c.boothId === boothId)
      const choices = [
        ...x.choices.map((c) =>
          c.boothId === boothId ? { ...c, state: 'awarded' as const } : atLimit && c.state === 'pending' ? { ...c, state: 'passed' as const } : c,
        ),
        ...(has ? [] : [{ boothId, rank: Math.max(0, ...x.choices.map((c) => c.rank)) + 1, state: 'awarded' as const }]),
      ]
      return { ...x, status: 'awarded' as const, declineReason: null, choices }
    }
    if (x.choices.some((c) => c.boothId === boothId && c.state === 'pending')) {
      passed.add(x.id)
      return { ...x, choices: x.choices.map((c) => (c.boothId === boothId && c.state === 'pending' ? { ...c, state: 'passed' as const } : c)) }
    }
    return x
  })
  const data: DeskData = {
    ...d,
    booths: d.booths.map((b) => (b.id === boothId ? { ...b, status: 'awarded', heldByVendorId: null, heldUntil: null } : b)),
    requests,
    awards: [...d.awards, award],
  }
  return {
    data,
    result: {
      awardId: award.id, applicationId: r.id, boothId, label: booth.label, status: award.status, depositDueAt: dueAt,
      invoiceNumber: award.invoiceNumber, invoiceTotalFils: award.invoiceTotalFils, passed: [...passed],
    },
  }
}

export function applyDecision(d: DeskData, requestId: string, decision: Decision, reason: string | null): DeskData {
  const r = d.requests.find((x) => x.id === requestId)
  if (!r) throw new AwardError('not_found')
  const why = reason?.trim() || null
  let next: DeskRequest
  if (decision === 'waitlist') {
    if (r.status !== 'submitted') throw new AwardError('not_waiting')
    next = { ...r, status: 'waitlisted' }
  } else if (decision === 'decline') {
    if (r.status !== 'submitted' && r.status !== 'waitlisted') throw new AwardError('not_waiting')
    if (!why) throw new AwardError('reason_required')
    if (why.length > 500) throw new AwardError('reason_too_long')
    next = { ...r, status: 'declined', declineReason: why, choices: r.choices.map((c) => (c.state === 'pending' ? { ...c, state: 'passed' } : c)) }
  } else if (decision === 'reopen') {
    if (r.status !== 'waitlisted' && r.status !== 'declined') throw new AwardError('not_waiting')
    const choices =
      r.status === 'declined'
        ? r.choices.map((c) => (c.state === 'passed' && boothFree(boothOf(d, c.boothId)!) ? { ...c, state: 'pending' as const } : c))
        : r.choices
    next = { ...r, status: 'submitted', declineReason: null, choices }
  } else {
    throw new AwardError('bad_decision')
  }
  return { ...d, requests: d.requests.map((x) => (x.id === r.id ? next : x)) }
}

/** award_uncontested() in the browser: skip what fails a check, keep going. */
export function applyUncontested(d: DeskData, nextNumber: () => string | null): { data: DeskData; result: BulkResult } {
  const result: BulkResult = { awarded: [], skipped: [] }
  let data = d
  for (const { request, booth } of uncontestedPlan(d)) {
    const code = checkAward(data, request.id, booth.id)
    if (code) {
      result.skipped.push({ applicationId: request.id, boothId: booth.id, code })
      continue
    }
    const step = applyAward(data, request.id, booth.id, { invoiceNumber: depositFor(data, booth) ? nextNumber() : null })
    data = step.data
    result.awarded.push(step.result)
  }
  return { data, result }
}
