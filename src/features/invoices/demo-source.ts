/**
 * The preview has no backend: invoices live with the demo events in this browser. The seeded
 * invoices come from the seed snapshot; deposit invoices for awards made on the preview's award
 * desk are added here, and paying or crediting follows the steps of the M8 functions
 * (private.settle, issue_credit_note). The scheduled job (reminders, expiry) does not run here.
 */
import { demoStore, type DemoEvent } from '@/features/floor-plan/data/demo'
import { mutateDemoDesk } from '@/features/award-desk/demo-source'
import { demoVendorSource } from '@/features/onboarding/demo-source'
import type { DeskData } from '@/features/award-desk/types'
import { demoOrgId, demoSettings, nextDemoNumber, saveDemoSettings } from './demo-org'
import { line, outstandingFils, paidFils, PREFIX_RE, totals } from './logic'
import type { InvoiceSource } from './source'
import { InvoiceError, type Invoice, type InvoiceLine, type Parties, type SettleResult } from './types'

const ME = 'preview-vendor'
type Stored = NonNullable<DemoEvent['billing']>['invoices'][number]

const sellerOf = (orgId: string): Parties['seller'] => {
  const s = demoSettings(orgId)
  const out: Parties['seller'] = {}
  for (const [k, v] of Object.entries({
    name: s.name, crNumber: s.crNumber, vatTrn: s.vatTrn, address: s.address, email: s.email, phone: s.phone,
    bankDetails: s.bankDetails, footer: s.footer,
  })) if (v) out[k as keyof Parties['seller']] = v
  return out
}

function eventParty(e: DemoEvent): Parties['event'] {
  return { name: e.plan.event.name, venue: e.plan.event.venueName ?? undefined, startsOn: e.plan.event.startsOn, endsOn: e.plan.event.endsOn }
}

function rateOf(e: DemoEvent) {
  return e.setup.payments.vatEnabled ? e.setup.payments.vatRateBp : 0
}

function boothText(e: DemoEvent, boothId: string) {
  const b = e.plan.booths.find((x) => x.id === boothId)
  const tier = e.plan.tiers.find((t) => t.id === b?.tierId)?.name
  return [tier, 'booth', b?.label].filter(Boolean).join(' ')
}

/** Deposit invoices for awards made on the preview's desk (award_booth issues them in the database). */
function withDeskDeposits(e: DemoEvent, myName: string | null = null): Stored[] {
  const list = [...(e.billing?.invoices ?? [])]
  for (const a of e.desk?.awards ?? []) {
    if (!a.invoiceNumber || list.some((i) => i.number === a.invoiceNumber)) continue
    const b = e.plan.booths.find((x) => x.id === a.boothId)
    const r = e.desk?.requests.find((x) => x.id === a.applicationId)
    const vendorId = r?.vendorId ?? ME
    const vendor = e.desk?.vendors.find((v) => v.id === vendorId)
    const pct = e.setup.payments.depositPct
    const lines = [line(`Deposit ${pct}% · ${boothText(e, a.boothId)}`, 1, Math.round(((b?.priceFils ?? 0) * pct) / 100), rateOf(e))]
    list.push({
      id: `inv-${a.id}`, number: a.invoiceNumber, kind: 'deposit',
      status: a.status === 'expired' ? 'expired' : a.status === 'confirmed' ? 'paid' : 'open',
      issuedAt: a.awardedAt, dueAt: a.depositDueAt, ...totals(lines), paidAt: null, note: null, vendorId, awardId: a.id, boothId: a.boothId,
      creditsInvoiceId: null, lines, payments: [],
      parties: { seller: sellerOf(e.organizationId), buyer: { name: vendor?.name ?? myName ?? 'Your business' }, event: eventParty(e) },
    })
  }
  return list
}

async function all(): Promise<Invoice[]> {
  const myName = (await demoVendorSource.myProfile())?.businessName ?? null
  const out: Invoice[] = []
  for (const e of demoStore.all()) {
    const mode = demoSettings(e.organizationId).paymentsMode
    for (const i of withDeskDeposits(e, myName)) out.push({ ...i, organizationId: e.organizationId, eventId: e.plan.event.id, paymentsMode: mode })
  }
  return out.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt) || b.number.localeCompare(a.number))
}

async function locate(id: string): Promise<{ e: DemoEvent; list: Stored[]; inv: Stored }> {
  const myName = (await demoVendorSource.myProfile())?.businessName ?? null
  for (const e of demoStore.all()) {
    const list = withDeskDeposits(e, myName)
    const inv = list.find((i) => i.id === id)
    if (inv) return { e, list, inv }
  }
  throw new InvoiceError('not_found')
}

function put(e: DemoEvent, list: Stored[]) {
  const cur = demoStore.get(e.plan.event.id) ?? e
  const org = cur.billing?.org ?? { ...demoSettings(e.organizationId) }
  demoStore.put({ ...cur, billing: { org, invoices: list } })
}

function issue(e: DemoEvent, base: Stored, kind: Stored['kind'], lines: InvoiceLine[], due: string | null, extra: Partial<Stored> = {}): Stored {
  return {
    id: crypto.randomUUID(), number: nextDemoNumber(e), kind, status: 'open', issuedAt: new Date().toISOString(), dueAt: due,
    ...totals(lines), paidAt: null, note: null, vendorId: base.vendorId, awardId: base.awardId, boothId: base.boothId,
    creditsInvoiceId: null, lines, payments: [],
    parties: { seller: sellerOf(e.organizationId), buyer: base.parties.buyer, event: eventParty(e) }, ...extra,
  }
}

/** private.settle: mark paid when covered; a paid deposit confirms the booth and issues the balance. */
async function settle(id: string, payment: Invoice['payments'][number]): Promise<SettleResult> {
  const { e, list, inv } = await locate(id)
  const updated: Stored = { ...inv, payments: [...inv.payments, payment] }
  const covered = paidFils(updated as Invoice) >= inv.totalFils
  if (covered) Object.assign(updated, { status: 'paid', paidAt: payment.paidAt })
  let next = list.map((i) => (i.id === id ? updated : i))
  const followUps: string[] = []
  let awardConfirmed = false
  if (covered && inv.kind === 'deposit' && inv.awardId) {
    awardConfirmed = true
    const b = e.plan.booths.find((x) => x.id === inv.boothId)
    if (!next.some((i) => i.awardId === inv.awardId && i.kind === 'balance') && b?.priceFils) {
      const rest = b.priceFils - inv.subtotalFils
      if (rest > 0) {
        const start = new Date(`${e.plan.event.startsOn}T00:00:00+03:00`).toISOString()
        const due = e.setup.payments.balanceDueAt ?? start
        const bal = issue(e, inv, 'balance', [line(`Balance · ${boothText(e, inv.boothId!)}`, 1, rest, rateOf(e))],
          new Date(Math.max(Date.now(), Date.parse(due))).toISOString())
        next = [...next, bal]
        followUps.push(bal.number)
      }
    }
  }
  put(e, next)
  if (awardConfirmed) {
    await mutateDemoDesk(e.plan.event.id, (d) => ({
      ...d, awards: d.awards.map((a) => (a.id === inv.awardId && a.status === 'pending_payment' ? { ...a, status: 'confirmed' } : a)),
    }))
  }
  return {
    invoiceId: id, invoiceNumber: inv.number, status: updated.status, paidFils: paidFils(updated as Invoice),
    outstandingFils: outstandingFils(updated as Invoice), awardConfirmed, followUps,
  }
}

async function payable(id: string) {
  const { inv } = await locate(id)
  if (inv.kind === 'credit_note') throw new InvoiceError('credit_note')
  if (inv.status !== 'open') throw new InvoiceError('not_open')
  return inv
}

export const demoInvoiceSource: InvoiceSource = {
  async orgInvoices() {
    return await all()
  },
  async myInvoices() {
    // The preview's own vendor: invoices for booths awarded to their requests.
    return (await all()).filter((i) => i.vendorId === ME)
  },
  async invoice(id) {
    return (await all()).find((i) => i.id === id) ?? null
  },
  async recordPayment(id, p) {
    const inv = await payable(id)
    const due = inv.totalFils - paidFils(inv as Invoice)
    if (!Number.isSafeInteger(p.amountFils) || p.amountFils <= 0) throw new InvoiceError('bad_amount')
    if (p.amountFils > due) throw new InvoiceError('overpaid')
    if (p.reference && p.reference.length > 120) throw new InvoiceError('bad_reference')
    if (p.paidAt && Date.parse(p.paidAt) > Date.now() + 60_000) throw new InvoiceError('future_date')
    return settle(id, {
      id: crypto.randomUUID(), method: p.method, gateway: 'manual', reference: p.reference, amountFils: p.amountFils,
      paidAt: p.paidAt ?? new Date().toISOString(),
    })
  },
  async payTest(id) {
    const inv = await payable(id)
    const { e } = await locate(id)
    if (demoSettings(e.organizationId).paymentsMode !== 'test') throw new InvoiceError('payments_off')
    const ref = `test_${crypto.randomUUID()}`
    return settle(id, {
      id: crypto.randomUUID(), method: 'card', gateway: 'test', reference: ref, amountFils: inv.totalFils - paidFils(inv as Invoice),
      paidAt: new Date().toISOString(),
    })
  },
  async creditNote(id, reason) {
    const text = reason.trim()
    if (!text) throw new InvoiceError('reason_required')
    if (text.length > 500) throw new InvoiceError('reason_too_long')
    const { e, list, inv } = await locate(id)
    if (inv.kind === 'credit_note') throw new InvoiceError('credit_note')
    if (inv.status !== 'open' && inv.status !== 'paid') throw new InvoiceError('not_creditable')
    // Crediting a booth's deposit or balance cancels the booth: every open or paid invoice of it is credited.
    const award = e.desk?.awards.find((a) => a.id === inv.awardId)
    const cancels = !!award && (inv.kind === 'deposit' || inv.kind === 'balance') && (award.status === 'pending_payment' || award.status === 'confirmed')
    const targets = cancels ? list.filter((i) => i.awardId === inv.awardId && i.kind !== 'credit_note' && (i.status === 'open' || i.status === 'paid')) : [inv]
    let next = [...list]
    const notes: string[] = []
    let refund = 0
    for (const t of targets) {
      const lines = t.lines.map((l) => line(`Credit · ${l.description}`, -l.quantity, l.unitPriceFils, l.vatRateBp))
      const cn = issue(e, t, 'credit_note', lines, null, { creditsInvoiceId: t.id, note: text })
      refund += paidFils(t as Invoice)
      next = next.map((i) => (i.id === t.id ? { ...i, status: 'credited' as const } : i))
      next.push(cn)
      notes.push(cn.number)
    }
    put(e, next)
    if (cancels) {
      await mutateDemoDesk(e.plan.event.id, (d): DeskData => {
        const a = d.awards.find((x) => x.id === inv.awardId)
        if (!a || (a.status !== 'pending_payment' && a.status !== 'confirmed')) return d
        const still = d.awards.some((x) => x.id !== a.id && x.applicationId === a.applicationId && (x.status === 'pending_payment' || x.status === 'confirmed'))
        return {
          ...d,
          awards: d.awards.map((x) => (x.id === a.id ? { ...x, status: 'cancelled' } : x)),
          booths: d.booths.map((b) => (b.id === a.boothId ? { ...b, status: 'open' } : b)),
          requests: d.requests.map((r) =>
            r.id !== a.applicationId ? r : {
              ...r, status: still ? r.status : 'submitted',
              choices: r.choices.map((c) => (c.boothId === a.boothId ? { ...c, state: 'passed' } : c)),
            },
          ),
        }
      })
    }
    return { creditNotes: notes, refundDueFils: refund, awardCancelled: cancels }
  },
  async orgSettings() {
    return demoSettings(demoOrgId())
  },
  async saveOrgSettings(orgId, patch) {
    const cur = demoSettings(orgId)
    if (patch.name !== undefined && !patch.name.trim()) throw new InvoiceError('name_required')
    if (patch.invoicePrefix !== undefined && patch.invoicePrefix !== cur.invoicePrefix) {
      if (!PREFIX_RE.test(patch.invoicePrefix)) throw new InvoiceError('bad_prefix')
      if (cur.prefixLocked) throw new InvoiceError('prefix_locked')
    }
    if (patch.paymentsMode !== undefined && patch.paymentsMode !== 'off' && patch.paymentsMode !== 'test') throw new InvoiceError('bad_payments_mode')
    if (patch.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(patch.email)) throw new InvoiceError('bad_email')
    saveDemoSettings(orgId, patch)
  },
}
