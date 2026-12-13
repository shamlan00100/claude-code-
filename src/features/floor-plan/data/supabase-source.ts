import type { DB } from '@/lib/supabase'
import type { Footfall, Side, ZonePurpose } from '../layout/engine'
import { derive, toPayload } from '../editor/model'
import type { Brief } from '../layout/engine'
import type {
  BoothStatus, ClashRule, EventStatus, EventSummary, NumberingDirection, PlanBackground, PlanData, PrefixStyle, Viewer,
} from '../types'
import { forViewer, type PlanKey, type PlanSource } from './source'

type Res = { data: unknown; error: { message: string } | null }
type DataOf<R> = R extends { data: infer X } ? X : never
/** The rows of a list query, or the row of .single(); throws on error. */
const must = <R extends Res>(r: R): NonNullable<DataOf<R>> => {
  if (r.error) throw new Error(r.error.message)
  return r.data as NonNullable<DataOf<R>>
}
/** The row of .maybeSingle(), or null; throws on error. */
const maybe = <R extends Res>(r: R): DataOf<R> | null => {
  if (r.error) throw new Error(r.error.message)
  return r.data as DataOf<R> | null
}
const n = (v: number | string | null) => (v === null ? null : Number(v))

/** Reads through RLS: vendors get published events, members get their organization's. */
export function supabaseSource(db: DB): PlanSource {
  async function myOrgIds(): Promise<string[]> {
    const uid = (await db.auth.getUser()).data.user?.id
    if (!uid) return []
    return must(await db.from('org_members').select('organization_id').eq('user_id', uid)).map((r) => r.organization_id)
  }

  return {
    async listEvents(viewer: Viewer) {
      let q = db.from('events').select('id, slug, name, starts_on, ends_on, organization_id, venue_id, status').order('starts_on')
      if (viewer === 'org') q = q.in('organization_id', await myOrgIds())
      else q = q.in('status', ['open', 'closed', 'live'])
      const events = must(await q)
      if (!events.length) return []
      const ids = events.map((e) => e.id)
      const [orgs, venues, plans] = await Promise.all([
        db.from('organizations').select('id, slug').in('id', [...new Set(events.map((e) => e.organization_id))]),
        db.from('venues').select('id, name').in('id', [...new Set(events.map((e) => e.venue_id).filter((v): v is string => !!v))]),
        db.from('floor_plans').select('id, event_id, area_sqm, is_approximate').in('event_id', ids),
      ])
      const planRows = must(plans)
      const booths = planRows.length
        ? must(await db.from('booths').select('event_id, status').in('event_id', ids))
        : []
      return events.map((e): EventSummary => {
        const plan = planRows.find((p) => p.event_id === e.id)
        const mine = booths.filter((b) => b.event_id === e.id)
        return {
          id: e.id, slug: e.slug, name: e.name, startsOn: e.starts_on, endsOn: e.ends_on,
          orgSlug: must(orgs).find((o) => o.id === e.organization_id)?.slug ?? '',
          venueName: must(venues).find((v) => v.id === e.venue_id)?.name ?? '',
          boothCount: mine.length, openCount: mine.filter((b) => b.status === 'open').length,
          approximate: plan?.is_approximate ?? false, areaSqm: n(plan?.area_sqm ?? null), status: e.status as EventStatus,
        }
      })
    },

    async getPlan(key: PlanKey, viewer: Viewer) {
      let eq = db.from('events').select('*')
      if (key.by === 'id') eq = eq.eq('id', key.id)
      else {
        const org = maybe(await db.from('organizations').select('id').eq('slug', key.orgSlug).maybeSingle())
        if (!org) return null
        eq = eq.eq('organization_id', org.id).eq('slug', key.slug)
      }
      const ev = maybe(await eq.maybeSingle())
      if (!ev) return null
      const fp = maybe(await db.from('floor_plans').select('*').eq('event_id', ev.id).maybeSingle())
      if (!fp) return null
      const [org, venue, zones, sections, landmarks, tiers, types, cats, booths, demand, occupants] = await Promise.all([
        db.from('organizations').select('name, slug').eq('id', ev.organization_id).single(),
        db.from('venues').select('name').eq('id', ev.venue_id ?? '').maybeSingle(),
        db.from('zones').select('*').eq('floor_plan_id', fp.id).order('sort'),
        db.from('sections').select('id, letter, name, numbering_direction, start_number, prefix_style').eq('floor_plan_id', fp.id),
        db.from('landmarks').select('*').eq('floor_plan_id', fp.id),
        db.from('tiers').select('*').eq('event_id', ev.id).order('sort'),
        db.from('booth_types').select('id, name, inclusions, food_ready').eq('event_id', ev.id),
        db.from('event_categories').select('category, cap, clash_rule').eq('event_id', ev.id),
        db.from('booths').select('*').eq('floor_plan_id', fp.id),
        db.rpc('booth_demand', { p_event: ev.id }),
        db.rpc('booth_occupants', { p_event: ev.id }),
      ])
      const tierRows = must(tiers)
      const plan: PlanData = {
        event: {
          id: ev.id, slug: ev.slug, orgSlug: must(org).slug, name: ev.name, organizationName: must(org).name,
          venueName: maybe(venue)?.name ?? '', startsOn: ev.starts_on, endsOn: ev.ends_on,
          expectedVisitorsPerDay: ev.expected_visitors_per_day, showVendorNames: ev.show_vendor_names,
          vatEnabled: ev.vat_enabled, vatRateBp: ev.vat_rate_bp, applicationDeadline: ev.application_deadline,
        },
        floor: {
          id: fp.id, width: Number(fp.width_m), depth: Number(fp.depth_m), areaSqm: n(fp.area_sqm),
          approximate: fp.is_approximate, numbersLocked: fp.numbers_locked, organizationId: fp.organization_id,
          version: fp.updated_at, background: (fp.background ?? null) as PlanBackground | null, brief: (fp.brief ?? null) as Brief | null,
        },
        zones: must(zones).map((z) => ({
          id: z.id, name: z.name, purpose: z.purpose as ZonePurpose, categories: z.categories,
          x: Number(z.x), y: Number(z.y), width: Number(z.width), depth: Number(z.depth),
        })),
        sections: must(sections).map((x) => ({
          id: x.id, letter: x.letter, name: x.name, direction: x.numbering_direction as NumberingDirection,
          startNumber: x.start_number, prefixStyle: x.prefix_style as PrefixStyle,
        })),
        landmarks: must(landmarks).map((l) => ({
          id: l.id, kind: l.kind, label: l.label, x: Number(l.x), y: Number(l.y), width: Number(l.width), depth: Number(l.depth),
        })),
        tiers: tierRows.map((t) => ({ id: t.id, name: t.name, priceFils: Number(t.price_fils), sort: t.sort })),
        boothTypes: must(types).map((t) => ({ id: t.id, name: t.name, inclusions: t.inclusions, foodReady: t.food_ready })),
        categories: must(cats).map((c) => ({ category: c.category, cap: c.cap, clashRule: c.clash_rule as ClashRule })),
        booths: must(booths).map((b) => ({
          id: b.id, label: b.label, number: b.number, x: Number(b.x), y: Number(b.y), width: Number(b.width), depth: Number(b.depth),
          front: b.front_side as Side, status: b.status as BoothStatus, sectionId: b.section_id, zoneId: b.zone_id,
          tierId: b.tier_id, boothTypeId: b.booth_type_id,
          priceFils: b.price_override_fils !== null ? Number(b.price_override_fils) : (tierRows.find((t) => t.id === b.tier_id)?.price_fils ?? null),
          isCorner: b.is_corner, openSides: b.open_sides, neighbourIds: b.neighbour_ids,
          distances: (b.distances_m ?? {}) as Record<string, number>, footfall: b.footfall as Footfall | null,
          footfallScore: b.footfall_score, labelManual: b.label_is_manual,
        })),
        demand: Object.fromEntries(must(demand).map((d) => [d.booth_id, d.requests])),
        occupants: must(occupants).map((o) => ({ boothId: o.booth_id as string, category: o.category ?? '', businessName: o.business_name })),
      }
      return forViewer(plan, viewer)
    },

    async savePlan(plan, layout) {
      const r = await db.rpc('save_floor_plan', {
        p_plan: plan.floor.id,
        p_layout: JSON.parse(JSON.stringify(toPayload(layout, derive(layout)))),
        ...(plan.floor.version ? { p_expected_version: plan.floor.version } : {}),
      })
      const out = must(r) as { version: string }
      return { version: out.version }
    },

    async lockNumbers(plan) {
      return { version: must(await db.rpc('lock_booth_numbers', { p_plan: plan.floor.id })) as string }
    },

    async uploadBackground(plan, file) {
      const ext = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/webp' ? 'webp' : 'png'
      const path = `${plan.floor.organizationId}/${plan.floor.id}/${crypto.randomUUID()}.${ext}`
      const { error } = await db.storage.from('venue-plans').upload(path, file, { contentType: file.type || 'image/png' })
      if (error) throw new Error(error.message)
      return path
    },

    async backgroundUrl(path) {
      const { data, error } = await db.storage.from('venue-plans').createSignedUrl(path, 60 * 60)
      return error ? null : data.signedUrl
    },

    async myCategory() {
      const uid = (await db.auth.getUser()).data.user?.id
      if (!uid) return null
      const rows = must(await db.from('vendors').select('category').eq('owner_user_id', uid).limit(1))
      return rows[0]?.category ?? null
    },
  }
}
