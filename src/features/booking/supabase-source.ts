import type { DB } from '@/lib/supabase'
import type { BookingMode, Question } from '@/features/event-setup/types'
import type { EventStatus } from '@/features/floor-plan/types'
import type { BookingSource } from './source'
import { BOOKING_ERROR_CODES, BookingError, type Answers, type BookingErrorCode, type MyRequest, type RequestStatus } from './types'

type PgError = { message: string; code?: string; details?: string | null; hint?: string | null }

/** Turn a database refusal (detail = code, hint = fields) into a BookingError. */
export function toBookingError(e: PgError): BookingError {
  const code = (BOOKING_ERROR_CODES as string[]).includes(e.details ?? '') ? (e.details as BookingErrorCode) : e.code === '40001' ? 'stale' : 'unknown'
  return new BookingError(code, e.message, e.hint ? e.hint.split(',') : [])
}

const must = <T,>(r: { data: T; error: PgError | null }): NonNullable<T> => {
  if (r.error) throw toBookingError(r.error)
  return r.data as NonNullable<T>
}

/** Reads go through RLS; every write goes through the booking functions (M6 migration). */
export function supabaseBookingSource(db: DB): BookingSource {
  const myVendorId = async () => {
    const uid = (await db.auth.getUser()).data.user?.id
    if (!uid) return null
    const v = must(await db.from('vendors').select('id').eq('owner_user_id', uid).maybeSingle())
    return (v as { id: string } | null)?.id ?? null
  }

  const load = async (filter: { eventId?: string }): Promise<MyRequest[]> => {
    const vendorId = await myVendorId()
    if (!vendorId) return []
    let q = db.from('applications').select('id, event_id, status, answers, submitted_at, updated_at, decline_reason').eq('vendor_id', vendorId)
    if (filter.eventId) q = q.eq('event_id', filter.eventId)
    const apps = must(await q)
    if (!apps.length) return []
    const appIds = apps.map((a) => a.id)
    const eventIds = [...new Set(apps.map((a) => a.event_id))]
    const [events, choices, addons] = await Promise.all([
      db.from('events').select('id, name, slug, organization_id, starts_on, ends_on, application_deadline, booking_mode').in('id', eventIds),
      db.from('application_choices').select('application_id, booth_id, rank, state').in('application_id', appIds),
      db.from('application_addons').select('application_id, addon_id, quantity').in('application_id', appIds),
    ])
    const evs = must(events)
    const cs = must(choices)
    const boothIds = [...new Set(cs.map((c) => c.booth_id))]
    const [booths, orgs] = await Promise.all([
      boothIds.length ? db.from('booths').select('id, label, tier_id, price_override_fils').in('id', boothIds) : Promise.resolve({ data: [], error: null }),
      db.from('organizations').select('id, slug').in('id', [...new Set(evs.map((e) => e.organization_id))]),
    ])
    const bs = must(booths) as { id: string; label: string; tier_id: string | null; price_override_fils: number | null }[]
    const tierIds = [...new Set(bs.map((b) => b.tier_id).filter((x): x is string => !!x))]
    const tiers = tierIds.length ? must(await db.from('tiers').select('id, price_fils').in('id', tierIds)) : []
    const price = (b: (typeof bs)[number] | undefined) =>
      b ? (b.price_override_fils ?? tiers.find((t) => t.id === b.tier_id)?.price_fils ?? null) : null
    const orgSlug = new Map(must(orgs).map((o) => [o.id, o.slug]))
    const ads = must(addons)
    return apps
      .flatMap((a): MyRequest[] => {
        const e = evs.find((x) => x.id === a.event_id)
        if (!e) return []
        return [{
          id: a.id, eventId: e.id, eventName: e.name, orgSlug: orgSlug.get(e.organization_id) ?? '', slug: e.slug,
          startsOn: e.starts_on, endsOn: e.ends_on, deadline: e.application_deadline, mode: e.booking_mode as BookingMode,
          status: a.status as RequestStatus,
          choices: cs.filter((c) => c.application_id === a.id).sort((x, y) => x.rank - y.rank).map((c) => {
            const b = bs.find((x) => x.id === c.booth_id)
            return { boothId: c.booth_id, label: b?.label ?? '?', rank: c.rank, state: c.state, priceFils: price(b) }
          }),
          addons: ads.filter((x) => x.application_id === a.id).map((x) => ({ addonId: x.addon_id, quantity: x.quantity })),
          answers: (a.answers ?? {}) as Answers, submittedAt: a.submitted_at, declineReason: a.decline_reason, version: a.updated_at,
        }]
      })
      .sort((x, y) => y.startsOn.localeCompare(x.startsOn))
  }

  return {
    async terms(eventId) {
      const e = must(await db.from('events').select('*').eq('id', eventId).maybeSingle())
      if (!e) return null
      const [org, addons] = await Promise.all([
        db.from('organizations').select('slug').eq('id', e.organization_id).maybeSingle(),
        db.from('addons').select('id, name, price_fils, stock, stock_used').eq('event_id', eventId).order('name'),
      ])
      return {
        eventId: e.id, orgSlug: (must(org) as { slug: string } | null)?.slug ?? '', slug: e.slug, name: e.name,
        status: e.status as EventStatus, mode: e.booking_mode as BookingMode, maxChoices: e.max_choices,
        deadline: e.application_deadline, startsOn: e.starts_on, endsOn: e.ends_on,
        questions: (e.form ?? []) as unknown as Question[], requiredDocuments: e.required_documents ?? [],
        addons: must(addons).map((a) => ({ id: a.id, name: a.name, priceFils: a.price_fils, left: a.stock === null ? null : Math.max(0, a.stock - a.stock_used) })),
        vatEnabled: e.vat_enabled, vatRateBp: e.vat_rate_bp, depositPct: e.deposit_pct, refundPolicy: e.refund_policy ?? '',
      }
    },
    async myRequest(eventId) {
      return (await load({ eventId }))[0] ?? null
    },
    myRequests: () => load({}),
    async submit(input) {
      const r = await db.rpc('submit_application', {
        p_event: input.eventId, p_choices: input.choices, p_addons: input.addons, p_answers: input.answers,
        ...(input.version ? { p_expected_version: input.version } : {}),
      })
      if (r.error) throw toBookingError(r.error)
      const mine = (await load({ eventId: input.eventId }))[0]
      if (!mine) throw new BookingError('unknown', 'Request not found after sending')
      return mine
    },
    async withdraw(requestId) {
      must(await db.rpc('withdraw_application', { p_application: requestId }))
    },
    async holds(eventId) {
      const rows = must(await db.rpc('booth_holds', { p_event: eventId }))
      return rows.map((h) => ({ boothId: h.booth_id ?? '', heldUntil: h.held_until ?? '', mine: !!h.mine }))
    },
    async hold(boothId) {
      const r = must(await db.rpc('hold_booth', { p_booth: boothId })) as { heldUntil: string }
      return r.heldUntil
    },
    async release(boothId) {
      must(await db.rpc('release_hold', { p_booth: boothId }))
    },
    async acceptInvite(token) {
      const r = must(await db.rpc('accept_invite', { p_token: token })) as { orgSlug: string; slug: string }
      return { orgSlug: r.orgSlug, slug: r.slug }
    },
  }
}
