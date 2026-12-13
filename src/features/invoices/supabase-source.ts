import type { DB } from '@/lib/supabase'
import type { InvoiceSource } from './source'
import {
  INVOICE_ERROR_CODES, InvoiceError, type CreditResult, type Invoice, type InvoiceErrorCode, type OrgRole, type Parties,
  type PaymentsMode, type SettleResult,
} from './types'

type PgError = { message: string; code?: string; details?: string | null }

export function toInvoiceError(e: PgError): InvoiceError {
  const code = (INVOICE_ERROR_CODES as readonly string[]).includes(e.details ?? '') ? (e.details as InvoiceErrorCode) : 'unknown'
  return new InvoiceError(code, e.message)
}
const must = <T,>(r: { data: T; error: PgError | null }): NonNullable<T> => {
  if (r.error) throw toInvoiceError(r.error)
  return r.data as NonNullable<T>
}
const n = (v: number | string) => Number(v)

const SELECT =
  'id, organization_id, event_id, vendor_id, award_id, credits_invoice_id, kind, number, issued_at, due_at, subtotal_fils, vat_fils, total_fils, status, paid_at, parties, note, ' +
  'invoice_lines(position, description, quantity, unit_price_fils, vat_rate_bp, subtotal_fils, vat_fils, total_fils), ' +
  'payments(id, method, gateway, gateway_ref, amount_fils, paid_at), awards(booth_id)'

interface Row {
  id: string; organization_id: string; event_id: string | null; vendor_id: string; award_id: string | null; credits_invoice_id: string | null
  kind: Invoice['kind']; number: string; issued_at: string; due_at: string | null; subtotal_fils: number; vat_fils: number; total_fils: number
  status: Invoice['status']; paid_at: string | null; parties: unknown; note: string | null
  invoice_lines: { position: number; description: string; quantity: number; unit_price_fils: number; vat_rate_bp: number; subtotal_fils: number; vat_fils: number; total_fils: number }[]
  payments: { id: string; method: Invoice['payments'][number]['method']; gateway: string | null; gateway_ref: string | null; amount_fils: number; paid_at: string }[]
  awards: { booth_id: string } | null
}

function toInvoice(r: Row, modes: Map<string, PaymentsMode>): Invoice {
  return {
    id: r.id, organizationId: r.organization_id, eventId: r.event_id, number: r.number, kind: r.kind, status: r.status,
    issuedAt: r.issued_at, dueAt: r.due_at, subtotalFils: n(r.subtotal_fils), vatFils: n(r.vat_fils), totalFils: n(r.total_fils),
    paidAt: r.paid_at, note: r.note, vendorId: r.vendor_id, awardId: r.award_id, boothId: r.awards?.booth_id ?? null,
    creditsInvoiceId: r.credits_invoice_id,
    lines: [...r.invoice_lines].sort((a, b) => a.position - b.position).map((l) => ({
      description: l.description, quantity: l.quantity, unitPriceFils: n(l.unit_price_fils), vatRateBp: l.vat_rate_bp,
      subtotalFils: n(l.subtotal_fils), vatFils: n(l.vat_fils), totalFils: n(l.total_fils),
    })),
    payments: [...r.payments].sort((a, b) => a.paid_at.localeCompare(b.paid_at)).map((p) => ({
      id: p.id, method: p.method, gateway: p.gateway, reference: p.gateway_ref, amountFils: n(p.amount_fils), paidAt: p.paid_at,
    })),
    parties: (r.parties ?? { seller: {}, buyer: {} }) as Parties,
    paymentsMode: modes.get(r.organization_id) ?? 'off',
  }
}

/** Reads through RLS (vendors their own, owners/managers/finance their organization's); changes through the M8 functions. */
export function supabaseInvoiceSource(db: DB): InvoiceSource {
  async function uid() {
    return (await db.auth.getUser()).data.user?.id ?? null
  }
  async function memberships(): Promise<{ organization_id: string; role: OrgRole }[]> {
    const id = await uid()
    if (!id) return []
    return must(await db.from('org_members').select('organization_id, role').eq('user_id', id))
  }
  async function modes(orgIds: string[]) {
    if (!orgIds.length) return new Map<string, PaymentsMode>()
    const rows = must(await db.from('organizations').select('id, payments_mode').in('id', orgIds))
    return new Map(rows.map((o) => [o.id, o.payments_mode as PaymentsMode]))
  }
  async function list(filter: (q: ReturnType<typeof base>) => ReturnType<typeof base>) {
    const rows = must(await filter(base()).order('issued_at', { ascending: false })) as unknown as Row[]
    const m = await modes([...new Set(rows.map((r) => r.organization_id))])
    return rows.map((r) => toInvoice(r, m))
  }
  const base = () => db.from('invoices').select(SELECT)

  return {
    async orgInvoices() {
      const orgs = (await memberships()).filter((m) => m.role !== 'door_staff').map((m) => m.organization_id)
      return orgs.length ? list((q) => q.in('organization_id', orgs)) : []
    },
    async myInvoices() {
      const id = await uid()
      if (!id) return []
      const vendors = must(await db.from('vendors').select('id').eq('owner_user_id', id)).map((v) => v.id)
      return vendors.length ? list((q) => q.in('vendor_id', vendors)) : []
    },
    async invoice(id) {
      const rows = await list((q) => q.eq('id', id))
      return rows[0] ?? null
    },
    async recordPayment(invoiceId, p) {
      return must(
        await db.rpc('record_payment', {
          p_invoice: invoiceId, p_method: p.method, p_amount_fils: p.amountFils,
          ...(p.reference ? { p_reference: p.reference } : {}), ...(p.paidAt ? { p_paid_at: p.paidAt } : {}),
        }),
      ) as unknown as SettleResult
    },
    async payTest(invoiceId) {
      return must(await db.rpc('pay_invoice_test', { p_invoice: invoiceId })) as unknown as SettleResult
    },
    async creditNote(invoiceId, reason) {
      return must(await db.rpc('issue_credit_note', { p_invoice: invoiceId, p_reason: reason })) as unknown as CreditResult
    },
    async orgSettings() {
      const m = (await memberships())[0]
      if (!m) return null
      const o = must(
        await db.from('organizations')
          .select('id, name, cr_number, vat_trn, address, email, phone, bank_details, invoice_footer, invoice_prefix, payments_mode')
          .eq('id', m.organization_id).maybeSingle(),
      )
      const used = await db.from('invoices').select('id', { count: 'exact', head: true }).eq('organization_id', o.id)
      return {
        id: o.id, name: o.name, crNumber: o.cr_number, vatTrn: o.vat_trn, address: o.address, email: o.email, phone: o.phone,
        bankDetails: o.bank_details, footer: o.invoice_footer, invoicePrefix: o.invoice_prefix, paymentsMode: o.payments_mode as PaymentsMode,
        // Roles that cannot read invoices see no count; the database still refuses a locked prefix change.
        prefixLocked: (used.count ?? 0) > 0, role: m.role,
      }
    },
    async saveOrgSettings(orgId, patch) {
      must(await db.rpc('save_org_settings', { p_org: orgId, p: patch as never }))
    },
  }
}
