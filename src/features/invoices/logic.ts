import type { Invoice, InvoiceLine } from './types'
import { vatFils } from '@/features/floor-plan/plan-logic'
import { formatDate } from '@/lib/dates'

export const paidFils = (i: Invoice) => i.payments.reduce((s, p) => s + p.amountFils, 0)
export const outstandingFils = (i: Invoice) => (i.status === 'open' ? Math.max(0, i.totalFils - paidFils(i)) : 0)

export type DisplayStatus = 'open' | 'part_paid' | 'overdue' | 'paid' | 'expired' | 'credited' | 'credit_note'

export function displayStatus(i: Invoice, now = Date.now()): DisplayStatus {
  if (i.kind === 'credit_note') return 'credit_note'
  if (i.status !== 'open') return i.status
  if (i.dueAt && Date.parse(i.dueAt) < now) return 'overdue'
  return paidFils(i) > 0 ? 'part_paid' : 'open'
}

export const STATUS_TONE: Record<DisplayStatus, 'neutral' | 'success' | 'danger' | 'warning' | 'accent'> = {
  open: 'neutral', part_paid: 'warning', overdue: 'danger', paid: 'success', expired: 'neutral', credited: 'neutral', credit_note: 'neutral',
}

export interface Report {
  invoicedFils: number
  creditedFils: number
  collectedFils: number
  outstandingFils: number
  overdueFils: number
  overdueCount: number
  vatFils: number
}

/** Totals for the organizer's report. Credit notes reduce what was invoiced; collected counts payments received. */
export function report(list: Invoice[], now = Date.now()): Report {
  const r: Report = { invoicedFils: 0, creditedFils: 0, collectedFils: 0, outstandingFils: 0, overdueFils: 0, overdueCount: 0, vatFils: 0 }
  for (const i of list) {
    if (i.kind === 'credit_note') r.creditedFils += -i.totalFils
    else if (i.status !== 'expired') r.invoicedFils += i.totalFils
    if (i.status !== 'expired') r.vatFils += i.vatFils
    r.collectedFils += paidFils(i)
    const due = outstandingFils(i)
    r.outstandingFils += due
    if (due > 0 && displayStatus(i, now) === 'overdue') {
      r.overdueFils += due
      r.overdueCount += 1
    }
  }
  return r
}

/** One invoice line with VAT rounded per line, half away from zero (private.vat_fils). */
export function line(description: string, quantity: number, unitPriceFils: number, vatRateBp: number): InvoiceLine {
  const subtotalFils = quantity * unitPriceFils
  const vat = vatFils(subtotalFils, vatRateBp)
  return { description, quantity, unitPriceFils, vatRateBp, subtotalFils, vatFils: vat, totalFils: subtotalFils + vat }
}

export function totals(lines: InvoiceLine[]) {
  const subtotalFils = lines.reduce((s, l) => s + l.subtotalFils, 0)
  const vat = lines.reduce((s, l) => s + l.vatFils, 0)
  return { subtotalFils, vatFils: vat, totalFils: subtotalFils + vat }
}

export const PREFIX_RE = /^[A-Z0-9]{2,8}$/

export function formatNumber(prefix: string, seq: number) {
  return `${prefix}-${String(seq).padStart(5, '0')}`
}

export const day = (iso: string | null | undefined) => (iso ? formatDate(iso, 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')

/** Whole BHD with up to 3 decimals ("52.8", "52.800") to fils, or null. */
export function parseBhd(text: string): number | null {
  const m = /^\s*(\d{1,7})(?:\.(\d{0,3}))?\s*$/.exec(text)
  if (!m) return null
  return Number(m[1]) * 1000 + Number((m[2] ?? '').padEnd(3, '0'))
}
