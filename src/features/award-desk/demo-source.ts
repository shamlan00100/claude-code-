/**
 * The preview has no backend: the sample requests come from the seed snapshot, decisions are
 * kept in this browser with the rest of the demo event, and the steps mirror award_booth().
 * A request the preview's own vendor sent (booking demo) shows up here too, and a decision on
 * it shows on their "My requests".
 */
import { demoStore, summarize, type DemoEvent } from '@/features/floor-plan/data/demo'
import { demoBookingSource, updateDemoRequest } from '@/features/booking/demo-source'
import { demoVendorSource } from '@/features/onboarding/demo-source'
import { applyAward, applyDecision, applyUncontested, checkAward, deskStats, isActive } from './logic'
import type { AwardDeskSource } from './source'
import { AwardError, type DeskData, type DeskRequest, type DeskVendor } from './types'

const SEQ = 'booths.demo.invoiceSeq.v1'
const PUBLISHED = new Set(['open', 'closed', 'live'])
const ME = 'preview-vendor'

const prefixOf = (orgSlug: string) => (orgSlug === 'lamah' ? 'LAM' : orgSlug.replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase() || 'INV')

function nextNumber(e: DemoEvent): string {
  let seqs: Record<string, number> = {}
  try {
    seqs = JSON.parse(localStorage.getItem(SEQ) ?? '{}') as Record<string, number>
  } catch {
    /* start again */
  }
  const fromSeed = Math.max(1, ...demoStore.all().filter((x) => x.organizationId === e.organizationId).map((x) => x.desk?.nextInvoiceNumber ?? 1))
  const n = Math.max(seqs[e.organizationId] ?? 0, fromSeed)
  seqs[e.organizationId] = n + 1
  try {
    localStorage.setItem(SEQ, JSON.stringify(seqs))
  } catch {
    /* this page only */
  }
  return `${prefixOf(e.plan.event.orgSlug)}-${String(n).padStart(5, '0')}`
}

const published = (id: string) => {
  const e = demoStore.get(id)
  return e && PUBLISHED.has(e.summary.status) ? e : null
}

/** This browser's own vendor request for the event, as a desk request. */
async function myRequest(eventId: string): Promise<{ request: DeskRequest; vendor: DeskVendor } | null> {
  const r = await demoBookingSource.myRequest(eventId)
  if (!r || r.status === 'draft') return null
  const p = await demoVendorSource.myProfile()
  const docs = await demoVendorSource.documents()
  return {
    request: {
      id: r.id, vendorId: ME, status: r.status, submittedAt: r.submittedAt, declineReason: r.declineReason ?? null, answers: r.answers,
      choices: r.choices.map((c) => ({ boothId: c.boothId, rank: c.rank, state: c.state })),
    },
    vendor: {
      id: ME, name: p?.businessName ?? 'Your business', category: p?.category ?? 'Other', description: p?.description ?? null,
      instagram: p?.instagram ?? null, rating: null,
      documents: docs.map((d) => ({ type: d.docType, expiresOn: d.expiresOn, verified: !!d.verifiedAt })),
      history: { events: 0, booths: 0, declined: 0, depositsDue: 0, depositsOnTime: 0 },
    },
  }
}

async function load(eventId: string): Promise<DeskData | null> {
  const e = published(eventId)
  if (!e) return null
  const s = e.setup
  const mine = await myRequest(eventId)
  const tierName = (id: string | null) => e.plan.tiers.find((t) => t.id === id)?.name ?? null
  return {
    event: {
      id: e.plan.event.id, name: e.plan.event.name, orgSlug: e.plan.event.orgSlug, slug: e.plan.event.slug, status: e.summary.status,
      startsOn: e.plan.event.startsOn, maxBoothsPerVendor: s.rules.maxBoothsPerVendor, depositPct: s.payments.depositPct,
      depositWindowHours: s.payments.depositWindowHours, vatEnabled: s.payments.vatEnabled, vatRateBp: s.payments.vatRateBp,
      requiredDocuments: s.form.requiredDocuments, questions: s.form.questions,
    },
    booths: e.plan.booths.map((b) => ({
      id: b.id, label: b.label, status: b.status, priceFils: b.priceFils, tierName: tierName(b.tierId), neighbourIds: b.neighbourIds,
      heldByVendorId: null, heldUntil: null,
    })),
    categories: s.categories.map((c) => ({ category: c.category, cap: c.cap, clashRule: c.clashRule })),
    requests: [...(e.desk?.requests ?? []), ...(mine ? [mine.request] : [])],
    vendors: [...(e.desk?.vendors ?? []), ...(mine ? [mine.vendor] : [])],
    awards: e.desk?.awards ?? [],
  }
}

/** Keep the decision: the desk, the plan (booth status, occupants, demand) and this browser's own request. */
async function save(eventId: string, d: DeskData) {
  const e = demoStore.get(eventId)!
  const showNames = e.plan.event.showVendorNames
  const occupants = d.awards
    .filter((a) => a.status === 'pending_payment' || a.status === 'confirmed')
    .map((a) => {
      const r = d.requests.find((x) => x.id === a.applicationId)
      const v = r && d.vendors.find((x) => x.id === r.vendorId)
      return { boothId: a.boothId, category: v?.category ?? '', businessName: showNames ? v?.name ?? null : null }
    })
  const known = e.plan.occupants.filter((o) => !occupants.some((x) => x.boothId === o.boothId))
  const demand: Record<string, number> = {}
  for (const r of d.requests) {
    if (!isActive(d, r)) continue
    for (const c of r.choices) if (c.state === 'pending') demand[c.boothId] = (demand[c.boothId] ?? 0) + 1
  }
  const plan = {
    ...e.plan,
    booths: e.plan.booths.map((b) => ({ ...b, status: d.booths.find((x) => x.id === b.id)?.status ?? b.status })),
    occupants: [...known, ...occupants],
    demand,
  }
  demoStore.put({
    ...e,
    plan,
    summary: summarize(e.summary, plan),
    desk: {
      requests: d.requests.filter((r) => r.vendorId !== ME),
      vendors: d.vendors.filter((v) => v.id !== ME),
      awards: d.awards,
      nextInvoiceNumber: e.desk?.nextInvoiceNumber,
    },
  })
  const mine = d.requests.find((r) => r.vendorId === ME)
  if (mine) {
    const before = await demoBookingSource.myRequest(eventId)
    updateDemoRequest(eventId, {
      status: mine.status,
      declineReason: mine.declineReason,
      choices: mine.choices.map((c) => {
        const b = e.plan.booths.find((x) => x.id === c.boothId)
        const prev = before?.choices.find((x) => x.boothId === c.boothId)
        return { boothId: c.boothId, rank: c.rank, state: c.state, label: b?.label ?? prev?.label ?? '', priceFils: b?.priceFils ?? prev?.priceFils ?? null }
      }),
    })
  }
}

export const demoAwardDeskSource: AwardDeskSource = {
  async events() {
    const out = []
    for (const e of demoStore.all()) {
      if (!PUBLISHED.has(e.summary.status)) continue
      const d = await load(e.plan.event.id)
      if (!d) continue
      const s = deskStats(d)
      out.push({
        id: e.plan.event.id, name: e.plan.event.name, status: e.summary.status, startsOn: e.plan.event.startsOn, endsOn: e.plan.event.endsOn,
        waiting: s.waiting, contested: s.contested, awarded: s.awarded, boothCount: s.boothCount,
      })
    }
    return out.sort((a, b) => a.startsOn.localeCompare(b.startsOn))
  },
  desk: load,
  async award(requestId, boothId) {
    const e = demoStore.all().find((x) => x.plan.booths.some((b) => b.id === boothId))
    const d = e && (await load(e.plan.event.id))
    if (!e || !d) throw new AwardError('booth_not_in_event')
    const refused = checkAward(d, requestId, boothId)
    if (refused) throw new AwardError(refused)
    const booth = d.booths.find((b) => b.id === boothId)!
    const number = booth.priceFils !== null && d.event.depositPct > 0 ? nextNumber(e) : null
    const { data, result } = applyAward(d, requestId, boothId, { invoiceNumber: number })
    await save(e.plan.event.id, data)
    return result
  },
  async decide(requestId, decision, reason) {
    for (const e of demoStore.all()) {
      const d = await load(e.plan.event.id)
      if (!d || !d.requests.some((r) => r.id === requestId)) continue
      await save(e.plan.event.id, applyDecision(d, requestId, decision, reason))
      return
    }
    throw new AwardError('not_found')
  },
  async awardUncontested(eventId) {
    const e = published(eventId)
    const d = e && (await load(eventId))
    if (!e || !d) throw new AwardError('not_found')
    const { data, result } = applyUncontested(d, () => nextNumber(e))
    await save(eventId, data)
    return result
  },
}
