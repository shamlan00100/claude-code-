import type { CreditResult, Invoice, ManualPayment, OrgSettings, SettingsPatch, SettleResult } from './types'

/** Where invoices are read and settled: Supabase in production, this browser in the preview. Refusals throw InvoiceError. */
export interface InvoiceSource {
  /** Every invoice of the organizations the user can bill for (owners, managers, finance). */
  orgInvoices(): Promise<Invoice[]>
  /** The signed-in vendor's own invoices. */
  myInvoices(): Promise<Invoice[]>
  invoice(id: string): Promise<Invoice | null>
  /** Owners and finance: a bank transfer, cash or card payment taken outside the app. */
  recordPayment(invoiceId: string, p: ManualPayment): Promise<SettleResult>
  /** The vendor, when the organization has test payments on. */
  payTest(invoiceId: string): Promise<SettleResult>
  /** Owners and finance: credit an invoice in full. */
  creditNote(invoiceId: string, reason: string): Promise<CreditResult>
  /** The user's organization (the first one they belong to), or null. */
  orgSettings(): Promise<OrgSettings | null>
  saveOrgSettings(orgId: string, patch: SettingsPatch): Promise<void>
}
