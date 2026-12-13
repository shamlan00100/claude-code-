/**
 * The preview has no backend: requests and holds live in this browser (localStorage), and the
 * event rules come from the demo store, so an event the organizer creates and publishes in the
 * preview can be requested here. The checks mirror submit_application().
 */
import { demoStore } from '@/features/floor-plan/data/demo'
import { demoVendorSource } from '@/features/onboarding/demo-source'
import type { DemoEvent } from '@/features/floor-plan/data/demo'
import type { BookingSource } from './source'
import { answerProblems, cleanAnswers, closedReason, HOLD_MINUTES, MAX_ADDON_QTY, missingDocuments } from './logic'
import { BookingError, type BookingTerms, type Hold, type MyRequest } from './types'

const REQUESTS = 'booths.demo.requests.v1'
const HOLDS = 'booths.demo.holds.v1'

type Store = { requests: Record<string, MyRequest>; holds: Hold[] }

function read(): Store {
  try {
    return {
      requests: JSON.parse(localStorage.getItem(REQUESTS) ?? '{}') as Record<string, MyRequest>,
      holds: (JSON.parse(localStorage.getItem(HOLDS) ?? '[]') as Hold[]).filter((h) => new Date(h.heldUntil).getTime() > Date.now()),
    }
  } catch {
    return { requests: {}, holds: [] }
  }
}

function write(s: Store) {
  try {
    localStorage.setItem(REQUESTS, JSON.stringify(s.requests))
    localStorage.setItem(HOLDS, JSON.stringify(s.holds))
  } catch {
    /* storage unavailable: changes last for this page only */
  }
}

const visible = (e: DemoEvent | null | undefined): e is DemoEvent => !!e && e.summary.status !== 'draft'

function termsOf(e: DemoEvent): BookingTerms {
  const s = e.setup
  return {
    eventId: e.plan.event.id, orgSlug: e.plan.event.orgSlug, slug: e.plan.event.slug, name: e.plan.event.name,
    status: e.summary.status, mode: s.basics.bookingMode, maxChoices: s.rules.maxChoices,
    deadline: s.payments.applicationDeadline, startsOn: e.plan.event.startsOn, endsOn: e.plan.event.endsOn,
    questions: s.form.questions, requiredDocuments: s.form.requiredDocuments,
    addons: s.addons.map((a) => ({ id: a.id, name: a.name, priceFils: a.priceFils, left: a.stock })),
    vatEnabled: s.payments.vatEnabled, vatRateBp: s.payments.vatRateBp, depositPct: s.payments.depositPct, refundPolicy: s.payments.refundPolicy,
  }
}

const eventById = (id: string) => {
  const e = demoStore.get(id)
  return visible(e) ? e : null
}

export const demoBookingSource: BookingSource = {
  async terms(eventId) {
    const e = eventById(eventId)
    return e ? termsOf(e) : null
  },
  async myRequest(eventId) {
    return read().requests[eventId] ?? null
  },
  async myRequests() {
    return Object.values(read().requests).sort((a, b) => b.startsOn.localeCompare(a.startsOn))
  },
  async submit(input) {
    const profile = await demoVendorSource.myProfile()
    if (!profile) throw new BookingError('no_profile', 'Create your vendor profile first')
    const e = eventById(input.eventId)
    if (!e) throw new BookingError('not_open', 'This event is not taking requests')
    const terms = termsOf(e)
    const closed = closedReason(terms)
    if (closed) throw new BookingError(closed)
    const store = read()
    const prev = store.requests[input.eventId] ?? null
    if (prev && !['draft', 'submitted', 'withdrawn'].includes(prev.status)) throw new BookingError('decided')
    if (prev && input.version && prev.status === 'submitted' && prev.version !== input.version) throw new BookingError('stale')

    const n = input.choices.length
    if (n === 0) throw new BookingError('no_choices')
    if (n > terms.maxChoices) throw new BookingError('too_many')
    if (new Set(input.choices).size !== n) throw new BookingError('duplicate')
    if (terms.mode === 'instant' && n !== 1) throw new BookingError('instant_one')
    const mine = profile.category
    const block = e.setup.categories.some((c) => c.category === mine && c.clashRule === 'block')
    const booths = input.choices.map((id) => {
      const b = e.plan.booths.find((x) => x.id === id)
      if (!b || b.status === 'awarded' || b.status === 'blocked') throw new BookingError('booth_taken', b ? b.label : 'Booth')
      if (b.priceFils === null) throw new BookingError('booth_unpriced', b.label)
      if (terms.mode === 'instant' && !store.holds.some((h) => h.boothId === id && h.mine)) throw new BookingError('hold_expired')
      if (block && e.plan.occupants.some((o) => b.neighbourIds.includes(o.boothId) && o.category === mine)) throw new BookingError('clash_blocked', b.label)
      return b
    })
    for (const a of input.addons) {
      const ad = terms.addons.find((x) => x.id === a.addonId)
      if (!ad || a.quantity < 1 || a.quantity > MAX_ADDON_QTY) throw new BookingError('addon_invalid')
      if (ad.left !== null && a.quantity > ad.left) throw new BookingError('addon_sold_out', ad.name, [ad.id])
    }
    const bad = answerProblems(terms.questions, input.answers)
    if (bad.length) throw new BookingError('answers_missing', 'answers_missing', bad)
    const missing = missingDocuments(terms.requiredDocuments, await demoVendorSource.documents(), terms.startsOn)
    if (missing.length) throw new BookingError('documents_missing', 'documents_missing', missing)

    const now = new Date().toISOString()
    const next: MyRequest = {
      id: prev?.id ?? crypto.randomUUID(), eventId: e.plan.event.id, eventName: e.plan.event.name, orgSlug: e.plan.event.orgSlug,
      slug: e.plan.event.slug, startsOn: e.plan.event.startsOn, endsOn: e.plan.event.endsOn, deadline: terms.deadline, mode: terms.mode,
      status: 'submitted',
      choices: booths.map((b, i) => ({ boothId: b.id, label: b.label, rank: i + 1, state: 'pending', priceFils: b.priceFils })),
      addons: input.addons.map((a) => ({ ...a })),
      answers: cleanAnswers(terms.questions, input.answers),
      submittedAt: prev?.submittedAt ?? now, version: now,
    }
    store.requests[input.eventId] = next
    write(store)
    return next
  },
  async withdraw(requestId) {
    const store = read()
    const r = Object.values(store.requests).find((x) => x.id === requestId)
    if (!r) throw new BookingError('not_found')
    if (r.status !== 'draft' && r.status !== 'submitted') throw new BookingError('decided')
    store.requests[r.eventId] = { ...r, status: 'withdrawn', version: new Date().toISOString() }
    const booths = new Set(demoStore.get(r.eventId)?.plan.booths.map((b) => b.id) ?? [])
    store.holds = store.holds.filter((h) => !booths.has(h.boothId))
    write(store)
  },
  async holds(eventId) {
    const booths = new Set(demoStore.get(eventId)?.plan.booths.map((b) => b.id) ?? [])
    return read().holds.filter((h) => booths.has(h.boothId))
  },
  async hold(boothId) {
    const e = demoStore.all().find((x) => x.plan.booths.some((b) => b.id === boothId))
    if (!visible(e)) throw new BookingError('booth_taken')
    const terms = termsOf(e)
    if (terms.mode !== 'instant') throw new BookingError('not_instant')
    const closed = closedReason(terms)
    if (closed) throw new BookingError(closed)
    const b = e.plan.booths.find((x) => x.id === boothId)!
    if (b.status === 'awarded' || b.status === 'blocked') throw new BookingError('booth_taken')
    const store = read()
    const booths = new Set(e.plan.booths.map((x) => x.id))
    const heldUntil = new Date(Date.now() + HOLD_MINUTES * 60_000).toISOString()
    store.holds = [...store.holds.filter((h) => !booths.has(h.boothId)), { boothId, heldUntil, mine: true }]
    write(store)
    return heldUntil
  },
  async release(boothId) {
    const store = read()
    store.holds = store.holds.filter((h) => h.boothId !== boothId)
    write(store)
  },
  async acceptInvite(token) {
    const e = demoStore.all().find((x) => x.setup.inviteToken === token && visible(x))
    if (!e) throw new BookingError('invite_invalid')
    return { orgSlug: e.plan.event.orgSlug, slug: e.plan.event.slug }
  },
}

/** The award desk (preview) records an organizer's decision on this browser's own request. */
export function updateDemoRequest(eventId: string, patch: Partial<Pick<MyRequest, 'status' | 'choices' | 'declineReason'>>) {
  const store = read()
  const r = store.requests[eventId]
  if (!r) return
  store.requests[eventId] = { ...r, ...patch, version: new Date().toISOString() }
  write(store)
}

/** Tests: forget requests and holds. */
export function resetDemoBooking() {
  try {
    localStorage.removeItem(REQUESTS)
    localStorage.removeItem(HOLDS)
  } catch {
    /* ignore */
  }
}
