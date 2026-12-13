import type { DB } from '@/lib/supabase'
import type { Question } from '@/features/event-setup/types'
import type { BoothStatus, ClashRule, EventStatus } from '@/features/floor-plan/types'
import { deskStats } from './logic'
import type { AwardDeskSource } from './source'
import {
  AWARD_ERROR_CODES, AwardError, type AwardErrorCode, type AwardResult, type AwardStatus, type BulkResult, type ChoiceState, type DeskData,
  type DeskEventSummary, type RequestStatus,
} from './types'

type PgError = { message: string; code?: string; details?: string | null }

/** A database refusal (detail = code) as an AwardError. */
export function toAwardError(e: PgError): AwardError {
  const code = (AWARD_ERROR_CODES as readonly string[]).includes(e.details ?? '') ? (e.details as AwardErrorCode) : 'unknown'
  return new AwardError(code, e.message)
}

const must = <T,>(r: { data: T; error: PgError | null }): NonNullable<T> => {
  if (r.error) throw toAwardError(r.error)
  return r.data as NonNullable<T>
}
const num = (v: number | string | null) => (v === null ? null : Number(v))
const PUBLISHED = ['open', 'closed', 'live'] as const

/** Reads go through RLS (owners, managers and finance see their organization's requests); decisions through the M7 functions. */
export function supabaseAwardDeskSource(db: DB): AwardDeskSource {
  async function myOrgIds(): Promise<string[]> {
    const uid = (await db.auth.getUser()).data.user?.id
    if (!uid) return []
    return must(await db.from('org_members').select('organization_id').eq('user_id', uid).in('role', ['owner', 'manager', 'finance']))
      .map((r) => r.organization_id)
  }

  async function desk(eventId: string): Promise<DeskData | null> {
    const ev = must(
      await db.from('events')
        .select('id, name, slug, organization_id, status, starts_on, max_booths_per_vendor, deposit_pct, deposit_window_hours, vat_enabled, vat_rate_bp, required_documents, form')
        .eq('id', eventId).maybeSingle(),
    )
    if (!ev || !(await myOrgIds()).includes(ev.organization_id)) return null
    const [org, booths, tiers, cats, apps, awards, invoices] = await Promise.all([
      db.from('organizations').select('slug').eq('id', ev.organization_id).single(),
      db.from('booths').select('id, label, status, price_override_fils, tier_id, neighbour_ids, held_by_vendor_id, held_until').eq('event_id', eventId),
      db.from('tiers').select('id, name, price_fils').eq('event_id', eventId),
      db.from('event_categories').select('category, cap, clash_rule').eq('event_id', eventId),
      db.from('applications').select('id, vendor_id, status, submitted_at, decline_reason, answers').eq('event_id', eventId).neq('status', 'draft'),
      db.from('awards').select('id, booth_id, application_id, status, awarded_at, deposit_due_at').eq('event_id', eventId),
      db.from('invoices').select('award_id, number, total_fils').eq('event_id', eventId).eq('kind', 'deposit'),
    ])
    const appRows = must(apps)
    const vendorIds = [...new Set(appRows.map((a) => a.vendor_id))]
    const appIds = appRows.map((a) => a.id)
    const [choices, vendors, docs, history, deposits] = await Promise.all([
      appIds.length ? db.from('application_choices').select('application_id, booth_id, rank, state').in('application_id', appIds) : { data: [], error: null },
      vendorIds.length ? db.from('vendors').select('id, business_name, category, description, instagram, rating').in('id', vendorIds) : { data: [], error: null },
      vendorIds.length ? db.from('vendor_documents').select('vendor_id, doc_type, expires_on, verified_at').in('vendor_id', vendorIds) : { data: [], error: null },
      vendorIds.length
        ? db.from('applications').select('id, vendor_id, status').eq('organization_id', ev.organization_id).neq('event_id', eventId).in('vendor_id', vendorIds).neq('status', 'draft')
        : { data: [], error: null },
      vendorIds.length
        ? db.from('invoices').select('vendor_id, due_at, paid_at, status').eq('organization_id', ev.organization_id).eq('kind', 'deposit').in('vendor_id', vendorIds)
        : { data: [], error: null },
    ])
    const histApps = must(history)
    const histAwards = histApps.length
      ? must(await db.from('awards').select('application_id, status').in('application_id', histApps.map((a) => a.id)).neq('status', 'cancelled'))
      : []
    const tierRows = must(tiers)
    const invRows = must(invoices)
    const now = Date.now()
    return {
      event: {
        id: ev.id, name: ev.name, orgSlug: must(org).slug, slug: ev.slug, status: ev.status as EventStatus, startsOn: ev.starts_on,
        maxBoothsPerVendor: ev.max_booths_per_vendor, depositPct: ev.deposit_pct, depositWindowHours: ev.deposit_window_hours,
        vatEnabled: ev.vat_enabled, vatRateBp: ev.vat_rate_bp, requiredDocuments: ev.required_documents ?? [],
        questions: (ev.form ?? []) as unknown as Question[],
      },
      booths: must(booths).map((b) => {
        const tier = tierRows.find((t) => t.id === b.tier_id)
        return {
          id: b.id, label: b.label, status: b.status as BoothStatus, priceFils: num(b.price_override_fils ?? tier?.price_fils ?? null),
          tierName: tier?.name ?? null, neighbourIds: b.neighbour_ids ?? [], heldByVendorId: b.held_by_vendor_id, heldUntil: b.held_until,
        }
      }),
      categories: must(cats).map((c) => ({ category: c.category, cap: c.cap, clashRule: c.clash_rule as ClashRule })),
      requests: appRows.map((a) => ({
        id: a.id, vendorId: a.vendor_id, status: a.status as RequestStatus, submittedAt: a.submitted_at, declineReason: a.decline_reason,
        answers: (a.answers ?? {}) as Record<string, unknown>,
        choices: must(choices).filter((c) => c.application_id === a.id).map((c) => ({ boothId: c.booth_id, rank: c.rank, state: c.state as ChoiceState })),
      })),
      vendors: must(vendors).map((v) => {
        const mine = histApps.filter((a) => a.vendor_id === v.id)
        const due = must(deposits).filter((i) => i.vendor_id === v.id && (i.paid_at || (i.due_at && new Date(i.due_at).getTime() < now)))
        return {
          id: v.id, name: v.business_name, category: v.category, description: v.description, instagram: v.instagram, rating: num(v.rating),
          documents: must(docs).filter((d) => d.vendor_id === v.id).map((d) => ({ type: d.doc_type, expiresOn: d.expires_on, verified: !!d.verified_at })),
          history: {
            events: mine.length,
            booths: histAwards.filter((w) => mine.some((a) => a.id === w.application_id)).length,
            declined: mine.filter((a) => a.status === 'declined').length,
            depositsDue: due.length,
            depositsOnTime: due.filter((i) => i.paid_at && (!i.due_at || i.paid_at <= i.due_at)).length,
          },
        }
      }),
      awards: must(awards).map((w) => {
        const inv = invRows.find((i) => i.award_id === w.id)
        return {
          id: w.id, boothId: w.booth_id, applicationId: w.application_id, status: w.status as AwardStatus, awardedAt: w.awarded_at,
          depositDueAt: w.deposit_due_at, invoiceNumber: inv?.number ?? null, invoiceTotalFils: num(inv?.total_fils ?? null),
        }
      }),
    }
  }

  return {
    async events() {
      const orgs = await myOrgIds()
      if (!orgs.length) return []
      const events = must(
        await db.from('events').select('id, name, status, starts_on, ends_on').in('organization_id', orgs).in('status', PUBLISHED).order('starts_on'),
      )
      const out: DeskEventSummary[] = []
      for (const e of events) {
        const d = await desk(e.id)
        if (!d) continue
        const s = deskStats(d)
        out.push({ id: e.id, name: e.name, status: e.status as EventStatus, startsOn: e.starts_on, endsOn: e.ends_on, waiting: s.waiting, contested: s.contested, awarded: s.awarded, boothCount: s.boothCount })
      }
      return out
    },
    desk,
    async award(requestId, boothId) {
      return must(await db.rpc('award_booth', { p_application: requestId, p_booth: boothId })) as unknown as AwardResult
    },
    async decide(requestId, decision, reason) {
      must(await db.rpc('decide_application', { p_application: requestId, p_decision: decision, p_reason: reason ?? undefined }))
    },
    async awardUncontested(eventId) {
      return must(await db.rpc('award_uncontested', { p_event: eventId })) as unknown as BulkResult
    },
  }
}
