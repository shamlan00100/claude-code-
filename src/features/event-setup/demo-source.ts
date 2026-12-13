import { demoStore, summarize, type DemoEvent } from '@/features/floor-plan/data/demo'
import type { PlanData } from '@/features/floor-plan/types'
import { newId, publishProblems, slugify, suggestTier } from './logic'
import { StaleSetupError, type SetupSource } from './source'
import type { EventSetup, PlanStats } from './types'

/** The preview's event setup: the same rules as the database, kept in this browser. */
export function planStats(plan: PlanData, setup: EventSetup): PlanStats {
  const tierIds = new Set(setup.tiers.map((t) => t.id))
  const perTier: Record<string, number> = {}
  for (const b of plan.booths) if (b.tierId && tierIds.has(b.tierId)) perTier[b.tierId] = (perTier[b.tierId] ?? 0) + 1
  return {
    boothCount: plan.booths.length,
    unpricedCount: plan.booths.filter((b) => b.status !== 'blocked' && !(b.tierId && tierIds.has(b.tierId))).length,
    sectionCount: plan.sections.length,
    zoneCount: plan.zones.length,
    numbersLocked: plan.floor.numbersLocked,
    approximate: plan.floor.approximate,
    width: plan.floor.width,
    depth: plan.floor.depth,
    perTier,
  }
}

/** Keep the plan's copy of event facts (and booth prices) in step with the setup. */
function syncPlan(plan: PlanData, s: EventSetup): PlanData {
  const price = new Map(s.tiers.map((t) => [t.id, t.priceFils]))
  return {
    ...plan,
    event: {
      ...plan.event, name: s.basics.name, slug: s.basics.slug, venueName: s.basics.venueName, startsOn: s.basics.startsOn, endsOn: s.basics.endsOn,
      expectedVisitorsPerDay: s.basics.expectedVisitorsPerDay, showVendorNames: s.rules.showVendorNames, vatEnabled: s.payments.vatEnabled,
      vatRateBp: s.payments.vatRateBp, applicationDeadline: s.payments.applicationDeadline,
    },
    tiers: s.tiers.map((t) => ({ id: t.id, name: t.name, priceFils: t.priceFils, sort: t.sort })),
    boothTypes: s.boothTypes.map((t) => ({ id: t.id, name: t.name, inclusions: t.inclusions, foodReady: t.foodReady })),
    categories: s.categories.map((c) => ({ category: c.category, cap: c.cap, clashRule: c.clashRule })),
    booths: plan.booths.map((b) => {
      const tierId = b.tierId && price.has(b.tierId) ? b.tierId : null
      return { ...b, tierId, priceFils: tierId ? price.get(tierId)! : null }
    }),
  }
}

const withSetup = (e: DemoEvent, setup: EventSetup): DemoEvent => {
  const plan = syncPlan(e.plan, setup)
  return {
    ...e, setup, plan,
    summary: summarize({ ...e.summary, name: setup.basics.name, slug: setup.basics.slug, venueName: setup.basics.venueName, startsOn: setup.basics.startsOn, endsOn: setup.basics.endsOn, status: setup.status }, plan),
  }
}

function freeSlug(orgId: string, wanted: string, except?: string) {
  const base = slugify(wanted) || 'event'
  const taken = new Set(demoStore.all().filter((e) => e.organizationId === orgId && e.plan.event.id !== except).map((e) => e.setup.basics.slug))
  let slug = base
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`
  return slug
}

const stamp = () => new Date().toISOString()

export const demoSetupSource: SetupSource = {
  async myOrganizations() {
    const seen = new Map<string, { id: string; name: string; slug: string }>()
    for (const e of demoStore.all()) seen.set(e.organizationId, { id: e.organizationId, name: e.plan.event.organizationName, slug: e.plan.event.orgSlug })
    return [...seen.values()]
  },
  async pastEvents(orgId) {
    return demoStore.all()
      .filter((e) => e.organizationId === orgId && e.plan.booths.length > 0)
      .map((e) => ({ id: e.plan.event.id, name: e.setup.basics.name, startsOn: e.setup.basics.startsOn, boothCount: e.plan.booths.length }))
  },
  async getSetup(id) {
    const e = demoStore.get(id)
    return e ? { setup: { ...e.setup, version: e.setup.version ?? e.plan.floor.version }, plan: planStats(e.plan, e.setup) } : null
  },
  async createEvent({ organizationId, basics, copyFrom }) {
    const src = copyFrom ? demoStore.get(copyFrom) : null
    const template = src ?? demoStore.all().find((e) => e.organizationId === organizationId)
    if (!template) throw new Error('Organization not found')
    const id = newId()
    const slug = freeSlug(organizationId, basics.slug || basics.name)
    const map = new Map<string, string>()
    const re = (old: string | null) => (old ? (map.get(old) ?? (map.set(old, newId()), map.get(old)!)) : null)
    const setup: EventSetup = {
      id, organizationId, orgSlug: template.setup.orgSlug, status: 'draft', publishedAt: null, version: stamp(), inviteToken: null,
      basics: {
        name: basics.name.trim(), slug, description: src?.setup.basics.description ?? '', venueName: basics.venueName.trim(),
        startsOn: basics.startsOn, endsOn: basics.endsOn, dailyHours: src?.setup.basics.dailyHours ?? null,
        expectedVisitorsPerDay: src?.setup.basics.expectedVisitorsPerDay ?? null, bookingMode: basics.bookingMode,
      },
      rules: src ? { ...src.setup.rules } : { maxChoices: 3, maxBoothsPerVendor: 1, showVendorNames: false },
      payments: src
        ? { ...src.setup.payments, applicationDeadline: null, awardDate: null, balanceDueAt: null }
        : { depositPct: 30, depositWindowHours: 48, vatEnabled: true, vatRateBp: 1000, refundPolicy: '', applicationDeadline: null, awardDate: null, balanceDueAt: null },
      form: src ? structuredClone(src.setup.form) : { questions: [], requiredDocuments: [] },
      tiers: (src?.setup.tiers ?? []).map((t) => ({ ...t, id: re(t.id)! })),
      boothTypes: (src?.setup.boothTypes ?? []).map((t) => ({ ...t, id: re(t.id)! })),
      addons: (src?.setup.addons ?? []).map((a) => ({ ...a, id: newId() })),
      categories: (src?.setup.categories ?? []).map((c) => ({ ...c, id: newId() })),
    }
    const p = template.plan
    const plan: PlanData = {
      ...p,
      event: { ...p.event, id, slug },
      floor: src
        ? { ...p.floor, id: newId(), numbersLocked: false, version: stamp() }
        : { ...p.floor, id: newId(), width: basics.hallWidth ?? 40, depth: basics.hallDepth ?? 30, areaSqm: null, approximate: true, numbersLocked: false, version: stamp(), background: null, brief: null },
      zones: src ? p.zones.map((z) => ({ ...z, id: re(z.id)! })) : [],
      sections: src ? p.sections.map((x) => ({ ...x, id: re(x.id)! })) : [],
      landmarks: src ? p.landmarks.map((l) => ({ ...l, id: newId() })) : [],
      booths: src
        ? p.booths.map((b) => ({ ...b, id: re(b.id)!, status: b.status === 'blocked' ? ('blocked' as const) : ('open' as const), sectionId: re(b.sectionId), zoneId: re(b.zoneId), tierId: re(b.tierId), boothTypeId: re(b.boothTypeId) }))
            .map((b) => ({ ...b, neighbourIds: b.neighbourIds.map((n) => re(n)!) }))
        : [],
      demand: {},
      occupants: [],
    }
    const summary = { ...template.summary, id, slug, status: 'draft' as const }
    demoStore.put(withSetup({ organizationId, summary, plan, setup }, setup))
    return id
  },
  async saveSetup(setup) {
    const e = demoStore.get(setup.id)
    if (!e) throw new Error('Event not found')
    if (setup.version && e.setup.version && setup.version !== e.setup.version) throw new StaleSetupError()
    if (e.setup.status !== 'draft' && setup.basics.slug !== e.setup.basics.slug) throw new Error('The link of a published event cannot change')
    const tierIds = new Set(setup.tiers.map((t) => t.id))
    const used = e.setup.tiers.filter((t) => !tierIds.has(t.id) && e.plan.booths.some((b) => b.tierId === t.id))
    if (used.length) throw new Error(`Booths still use the tier ${used.map((t) => t.name).join(', ')}. Move them to another tier first.`)
    const slug = e.setup.status === 'draft' ? freeSlug(setup.organizationId, setup.basics.slug || setup.basics.name, setup.id) : e.setup.basics.slug
    const next: EventSetup = { ...setup, basics: { ...setup.basics, slug }, version: stamp() }
    demoStore.put(withSetup(e, next))
    return next.version
  },
  async applySuggestedTiers(id) {
    const e = demoStore.get(id)
    if (!e) throw new Error('Event not found')
    const tierIds = new Set(e.setup.tiers.map((t) => t.id))
    let n = 0
    const booths = e.plan.booths.map((b) => {
      if (b.tierId && tierIds.has(b.tierId)) return b
      const tierId = suggestTier(e.setup.tiers, b)
      if (!tierId) return b
      n++
      return { ...b, tierId }
    })
    demoStore.put(withSetup({ ...e, plan: { ...e.plan, booths } }, e.setup))
    return n
  },
  async problems(id) {
    const e = demoStore.get(id)
    return e ? publishProblems(e.setup, planStats(e.plan, e.setup)) : []
  },
  async publish(id) {
    const e = demoStore.get(id)
    if (!e) throw new Error('Event not found')
    if (e.setup.status === 'draft') {
      const problems = publishProblems(e.setup, planStats(e.plan, e.setup))
      if (problems.length) throw new Error(`This event is not ready to publish: ${problems.map((p) => p.code).join(', ')}`)
    }
    const inviteToken = e.setup.basics.bookingMode === 'invite_only' ? (e.setup.inviteToken ?? newId().replace(/-/g, '')) : e.setup.inviteToken
    const setup: EventSetup = {
      ...e.setup, status: e.setup.status === 'draft' ? 'open' : e.setup.status, publishedAt: e.setup.publishedAt ?? stamp(), inviteToken, version: stamp(),
    }
    const plan = { ...e.plan, floor: { ...e.plan.floor, numbersLocked: true } }
    demoStore.put(withSetup({ ...e, plan }, setup))
    return { slug: setup.basics.slug, orgSlug: setup.orgSlug, inviteToken }
  },
}
