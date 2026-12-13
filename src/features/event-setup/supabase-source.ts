import type { DB } from '@/lib/supabase'
import type { Json } from '@/lib/database.types'
import type { ClashRule, EventStatus } from '@/features/floor-plan/types'
import { StaleSetupError, type SetupSource } from './source'
import type { BookingMode, EventSetup, PlanStats, Problem, Question } from './types'

type Res = { data: unknown; error: { message: string; code?: string } | null }
type DataOf<R> = R extends { data: infer X } ? X : never
const must = <R extends Res>(r: R): NonNullable<DataOf<R>> => {
  if (r.error) {
    if (r.error.code === '40001') throw new StaleSetupError()
    throw new Error(r.error.message)
  }
  return r.data as NonNullable<DataOf<R>>
}

/** Setup reads go through RLS; writes through create_event / save_event_setup / publish_event. */
export function supabaseSetupSource(db: DB): SetupSource {
  return {
    async myOrganizations() {
      const uid = (await db.auth.getUser()).data.user?.id
      if (!uid) return []
      const rows = must(await db.from('org_members').select('organization_id').eq('user_id', uid).in('role', ['owner', 'manager']))
      if (!rows.length) return []
      return must(await db.from('organizations').select('id, name, slug').in('id', rows.map((r) => r.organization_id)))
    },
    async pastEvents(orgId) {
      const events = must(await db.from('events').select('id, name, starts_on').eq('organization_id', orgId).order('starts_on', { ascending: false }))
      const booths = events.length ? must(await db.from('booths').select('event_id').in('event_id', events.map((e) => e.id))) : []
      return events
        .map((e) => ({ id: e.id, name: e.name, startsOn: e.starts_on, boothCount: booths.filter((b) => b.event_id === e.id).length }))
        .filter((e) => e.boothCount > 0)
    },
    async getSetup(id) {
      const ev = await db.from('events').select('*').eq('id', id).maybeSingle()
      if (ev.error) throw new Error(ev.error.message)
      const e = ev.data
      if (!e) return null
      const [org, venue] = await Promise.all([
        db.from('organizations').select('slug').eq('id', e.organization_id).maybeSingle(),
        e.venue_id ? db.from('venues').select('name').eq('id', e.venue_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      ])
      const [tiers, types, addons, cats, fp, booths] = await Promise.all([
        db.from('tiers').select('*').eq('event_id', id).order('sort'),
        db.from('booth_types').select('*').eq('event_id', id),
        db.from('addons').select('*').eq('event_id', id),
        db.from('event_categories').select('*').eq('event_id', id).order('category'),
        db.from('floor_plans').select('id, width_m, depth_m, is_approximate, numbers_locked').eq('event_id', id).maybeSingle(),
        db.from('booths').select('tier_id, price_override_fils, status, section_id, zone_id').eq('event_id', id),
      ])
      const plan = fp.data
      const bs = must(booths)
      const perTier: Record<string, number> = {}
      for (const b of bs) if (b.tier_id) perTier[b.tier_id] = (perTier[b.tier_id] ?? 0) + 1
      const stats: PlanStats | null = plan
        ? {
            boothCount: bs.length,
            unpricedCount: bs.filter((b) => !b.tier_id && b.price_override_fils === null && b.status !== 'blocked').length,
            sectionCount: new Set(bs.map((b) => b.section_id).filter(Boolean)).size,
            zoneCount: new Set(bs.map((b) => b.zone_id).filter(Boolean)).size,
            numbersLocked: plan.numbers_locked, approximate: plan.is_approximate,
            width: Number(plan.width_m), depth: Number(plan.depth_m), perTier,
          }
        : null
      const setup: EventSetup = {
        id: e.id, organizationId: e.organization_id, orgSlug: org.data?.slug ?? '', status: e.status as EventStatus,
        publishedAt: e.published_at, version: e.updated_at, inviteToken: e.invite_token,
        basics: {
          name: e.name, slug: e.slug, description: e.description ?? '', venueName: venue.data?.name ?? '', startsOn: e.starts_on, endsOn: e.ends_on,
          dailyHours: (e.daily_hours as { open: string; close: string } | null) ?? null, expectedVisitorsPerDay: e.expected_visitors_per_day,
          bookingMode: e.booking_mode as BookingMode,
        },
        rules: { maxChoices: e.max_choices, maxBoothsPerVendor: e.max_booths_per_vendor, showVendorNames: e.show_vendor_names },
        payments: {
          depositPct: e.deposit_pct, depositWindowHours: e.deposit_window_hours, vatEnabled: e.vat_enabled, vatRateBp: e.vat_rate_bp,
          refundPolicy: e.refund_policy ?? '', applicationDeadline: e.application_deadline, awardDate: e.award_date, balanceDueAt: e.balance_due_at,
        },
        form: { questions: (e.form as unknown as Question[]) ?? [], requiredDocuments: e.required_documents ?? [] },
        tiers: must(tiers).map((t) => ({
          id: t.id, name: t.name, priceFils: Number(t.price_fils), earlyBirdPriceFils: t.early_bird_price_fils === null ? null : Number(t.early_bird_price_fils),
          earlyBirdEndsAt: t.early_bird_ends_at, sort: t.sort,
        })),
        boothTypes: must(types).map((t) => ({ id: t.id, name: t.name, width: Number(t.width_m), depth: Number(t.depth_m), inclusions: t.inclusions, foodReady: t.food_ready })),
        addons: must(addons).map((a) => ({ id: a.id, name: a.name, priceFils: Number(a.price_fils), stock: a.stock })),
        categories: must(cats).map((c) => ({ id: c.id, category: c.category, cap: c.cap, clashRule: c.clash_rule as ClashRule })),
      }
      return { setup, plan: stats }
    },
    async createEvent({ organizationId, basics, copyFrom }) {
      return must(await db.rpc('create_event', { p_org: organizationId, p_basics: basics as unknown as Json, p_copy_from: copyFrom ?? undefined })) as string
    },
    async saveSetup(s) {
      const payload = {
        basics: s.basics, rules: s.rules, payments: s.payments, form: s.form,
        tiers: s.tiers, boothTypes: s.boothTypes, addons: s.addons, categories: s.categories,
      }
      return must(await db.rpc('save_event_setup', { p_event: s.id, p_setup: payload as unknown as Json, p_expected_version: s.version ?? undefined })) as string
    },
    async applySuggestedTiers(id) {
      return must(await db.rpc('apply_suggested_tiers', { p_event: id })) as number
    },
    async problems(id) {
      return must(await db.rpc('event_publish_problems', { p_event: id })) as Problem[]
    },
    async publish(id) {
      const r = must(await db.rpc('publish_event', { p_event: id })) as { slug: string; inviteToken: string | null }
      const ev = must(await db.from('events').select('organization_id').eq('id', id).single())
      const org = must(await db.from('organizations').select('slug').eq('id', ev.organization_id).single())
      return { slug: r.slug, inviteToken: r.inviteToken, orgSlug: org.slug }
    },
  }
}
