export type InvoiceKind = 'deposit' | 'balance' | 'addon' | 'credit_note'
export type InvoiceStatus = 'open' | 'paid' | 'expired' | 'credited'
export type PaymentMethod = 'benefitpay' | 'card' | 'bank_transfer' | 'cash'
export type PaymentsMode = 'off' | 'test' | 'live'
export type OrgRole = 'owner' | 'manager' | 'finance' | 'door_staff'
export const PAYMENT_METHODS: PaymentMethod[] = ['bank_transfer', 'benefitpay', 'card', 'cash']

export interface InvoiceLine {
  description: string
  quantity: number
  unitPriceFils: number
  vatRateBp: number
  subtotalFils: number
  vatFils: number
  totalFils: number
}

export interface Payment {
  id: string
  method: PaymentMethod
  gateway: string | null
  reference: string | null
  amountFils: number
  paidAt: string
}

/** Who and what the invoice was issued to and for, frozen at issue (invoices.parties). */
export interface Parties {
  seller: {
    name?: string; crNumber?: string; vatTrn?: string; address?: string; email?: string; phone?: string
    bankDetails?: string; footer?: string; logoPath?: string
  }
  buyer: { name?: string; crNumber?: string; contact?: string; email?: string; phone?: string }
  event?: { name?: string; venue?: string; startsOn?: string; endsOn?: string }
}

export interface Invoice {
  id: string
  organizationId: string
  eventId: string | null
  number: string
  kind: InvoiceKind
  status: InvoiceStatus
  issuedAt: string
  dueAt: string | null
  subtotalFils: number
  vatFils: number
  totalFils: number
  paidAt: string | null
  note: string | null
  vendorId: string
  awardId: string | null
  boothId: string | null
  creditsInvoiceId: string | null
  lines: InvoiceLine[]
  payments: Payment[]
  parties: Parties
  /** Whether the vendor can pay it online here (the organization's payments mode). */
  paymentsMode: PaymentsMode
}

export interface OrgSettings {
  id: string
  name: string
  crNumber: string | null
  vatTrn: string | null
  address: string | null
  email: string | null
  phone: string | null
  bankDetails: string | null
  footer: string | null
  invoicePrefix: string
  paymentsMode: PaymentsMode
  /** The prefix is fixed once an invoice has been issued. */
  prefixLocked: boolean
  /** The user's role: only owners change settings; owners and finance settle invoices. */
  role: OrgRole
}

export type SettingsPatch = Partial<Omit<OrgSettings, 'id' | 'prefixLocked' | 'role'>>

export interface SettleResult {
  invoiceId: string
  invoiceNumber: string
  status: InvoiceStatus
  paidFils: number
  outstandingFils: number
  awardConfirmed: boolean
  followUps: string[]
}

export interface CreditResult {
  creditNotes: string[]
  refundDueFils: number
  awardCancelled: boolean
}

export interface ManualPayment {
  method: PaymentMethod
  amountFils: number
  reference: string | null
  paidAt: string | null
}

export const INVOICE_ERROR_CODES = [
  'not_found', 'forbidden', 'credit_note', 'not_open', 'bad_amount', 'overpaid', 'bad_reference', 'future_date', 'payments_off',
  'not_creditable', 'reason_required', 'reason_too_long', 'name_required', 'bad_prefix', 'prefix_locked', 'bad_payments_mode',
  'bad_email', 'too_long', 'unknown',
] as const
export type InvoiceErrorCode = (typeof INVOICE_ERROR_CODES)[number]

export class InvoiceError extends Error {
  code: InvoiceErrorCode
  constructor(code: InvoiceErrorCode, message: string = code) {
    super(message)
    this.code = code
  }
}
