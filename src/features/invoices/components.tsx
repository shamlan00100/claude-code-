import { useTranslation } from 'react-i18next'
import { Chip } from '@/components/ui/chip'
import { formatDateTime } from '@/lib/dates'
import { formatFils } from '@/lib/money'
import { cn } from '@/lib/utils'
import { day, displayStatus, outstandingFils, paidFils, STATUS_TONE } from './logic'
import type { Invoice } from './types'

export function StatusChip({ invoice }: { invoice: Invoice }) {
  const { t } = useTranslation()
  const s = displayStatus(invoice)
  return <Chip tone={STATUS_TONE[s]}>{t(`invoices.status.${s}`)}</Chip>
}

/** Phone numbers stored without the plus (auth.users) shown in international form. */
const phone = (p?: string) => (p && /^\d{8,15}$/.test(p) ? `+${p}` : p)

const pct = (bp: number) => `${(bp / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`

/**
 * The invoice as issued, branded with the organizer's details (frozen in invoice.parties).
 * It is also the printed page: the app chrome hides when printing, and this stays.
 */
export function InvoiceDocument({ invoice: i, credits }: { invoice: Invoice; credits?: Invoice | null }) {
  const { t } = useTranslation()
  const { seller, buyer, event } = i.parties
  const credit = i.kind === 'credit_note'
  return (
    <article
      aria-label={t('invoices.doc.label', { number: i.number })}
      className="invoice-doc flex flex-col gap-8 rounded-card border border-line bg-surface p-6 text-fg sm:p-10 print:rounded-none print:border-0 print:p-0"
    >
      <header className="flex flex-col gap-6 border-b border-line pb-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <p className="font-display text-2xl leading-tight">{seller.name ?? '—'}</p>
          {seller.address && <p className="max-w-xs text-sm text-fg-muted">{seller.address}</p>}
          <p className="text-sm text-fg-muted">{[seller.email, seller.phone].filter(Boolean).join(' · ')}</p>
          <dl className="mt-1 flex flex-wrap gap-x-4 text-xs text-fg-muted">
            {seller.crNumber && (
              <div className="flex gap-1">
                <dt>{t('invoices.doc.cr')}</dt>
                <dd className="tabular-nums">{seller.crNumber}</dd>
              </div>
            )}
            {seller.vatTrn && (
              <div className="flex gap-1">
                <dt>{t('invoices.doc.trn')}</dt>
                <dd className="tabular-nums">{seller.vatTrn}</dd>
              </div>
            )}
          </dl>
        </div>
        <div className="flex flex-col gap-2 sm:items-end sm:text-end">
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-fg-muted">
            {t(credit ? 'invoices.doc.creditNote' : seller.vatTrn ? 'invoices.doc.taxInvoice' : 'invoices.doc.invoice')}
          </h2>
          <p className="font-display text-3xl leading-none tabular-nums">{i.number}</p>
          <div className="print:hidden">
            <StatusChip invoice={i} />
          </div>
        </div>
      </header>

      <section className="grid gap-6 text-sm sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{t('invoices.doc.billTo')}</h3>
          <p className="font-medium">{buyer.name ?? '—'}</p>
          {buyer.contact && <p className="text-fg-muted">{buyer.contact}</p>}
          {(buyer.email || buyer.phone) && <p className="text-fg-muted">{[buyer.email, phone(buyer.phone)].filter(Boolean).join(' · ')}</p>}
          {buyer.crNumber && <p className="text-fg-muted">{t('invoices.doc.cr')} {buyer.crNumber}</p>}
        </div>
        <div className="flex flex-col gap-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{t('invoices.doc.event')}</h3>
          <p className="font-medium">{event?.name ?? '—'}</p>
          {event?.venue && <p className="text-fg-muted">{event.venue}</p>}
          {event?.startsOn && <p className="text-fg-muted">{event.endsOn && event.endsOn !== event.startsOn ? `${day(event.startsOn)} – ${day(event.endsOn)}` : day(event.startsOn)}</p>}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 self-start sm:justify-self-end">
          <dt className="text-fg-muted">{t('invoices.doc.issued')}</dt>
          <dd className="tabular-nums">{day(i.issuedAt)}</dd>
          {!credit && (
            <>
              <dt className="text-fg-muted">{t('invoices.doc.due')}</dt>
              <dd className="tabular-nums">{day(i.dueAt)}</dd>
            </>
          )}
          {credits && (
            <>
              <dt className="text-fg-muted">{t('invoices.doc.credits')}</dt>
              <dd className="tabular-nums">{credits.number}</dd>
            </>
          )}
        </dl>
      </section>

      <div>
        <table className="w-full text-sm">
          <caption className="sr-only">{t('invoices.doc.lines')}</caption>
          <thead>
            <tr className="border-b border-line text-start text-xs uppercase tracking-wide text-fg-muted">
              <th scope="col" className="py-2 pe-4 text-start font-medium">{t('invoices.doc.description')}</th>
              <th scope="col" className="py-2 pe-4 text-end font-medium">{t('invoices.doc.qty')}</th>
              <th scope="col" className="hidden py-2 pe-4 sm:table-cell print:table-cell text-end font-medium">{t('invoices.doc.unit')}</th>
              <th scope="col" className="hidden py-2 pe-4 sm:table-cell print:table-cell text-end font-medium">{t('invoices.doc.vat')}</th>
              <th scope="col" className="py-2 text-end font-medium">{t('invoices.doc.amount')}</th>
            </tr>
          </thead>
          <tbody>
            {i.lines.map((l, n) => (
              <tr key={n} className="border-b border-line align-top">
                <td className="py-3 pe-4">{l.description}</td>
                <td className="py-3 pe-4 text-end tabular-nums">{l.quantity}</td>
                <td className="hidden py-3 pe-4 text-end tabular-nums sm:table-cell print:table-cell">{formatFils(l.unitPriceFils)}</td>
                <td className="hidden py-3 pe-4 text-end tabular-nums sm:table-cell print:table-cell">
                  {formatFils(l.vatFils)}
                  <span className="block text-xs text-fg-muted">{pct(l.vatRateBp)}</span>
                </td>
                <td className="py-3 text-end tabular-nums">{formatFils(l.subtotalFils)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dl className="ms-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-sm">
        <dt className="text-fg-muted">{t('invoices.doc.subtotal')}</dt>
        <dd className="text-end tabular-nums">{formatFils(i.subtotalFils)}</dd>
        <dt className="text-fg-muted">{t('invoices.doc.vatTotal')}</dt>
        <dd className="text-end tabular-nums">{formatFils(i.vatFils)}</dd>
        <dt className="border-t border-line pt-2 font-semibold">{t('invoices.doc.total')}</dt>
        <dd className="border-t border-line pt-2 text-end font-display text-xl tabular-nums">{formatFils(i.totalFils)}</dd>
        {!credit && i.payments.length > 0 && (
          <>
            <dt className="text-fg-muted">{t('invoices.doc.paid')}</dt>
            <dd className="text-end tabular-nums">{formatFils(-paidFils(i))}</dd>
            <dt className="font-semibold">{t('invoices.doc.balanceDue')}</dt>
            <dd className="text-end font-semibold tabular-nums">{formatFils(outstandingFils(i))}</dd>
          </>
        )}
      </dl>

      {i.note && (
        <p className="text-sm">
          <span className="text-fg-muted">{t('invoices.doc.reason')}: </span>
          {i.note}
        </p>
      )}

      {i.payments.length > 0 && (
        <section className="flex flex-col gap-2 text-sm">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{t('invoices.doc.payments')}</h3>
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {i.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                <span>
                  {t(`invoices.method.${p.method}`)}
                  {p.gateway === 'test' && <span className="text-fg-muted"> · {t('invoices.doc.testPayment')}</span>}
                  {p.reference && p.gateway !== 'test' && <span className="text-fg-muted"> · {p.reference}</span>}
                </span>
                <span className="text-fg-muted tabular-nums">{formatDateTime(p.paidAt)}</span>
                <span className="tabular-nums">{formatFils(p.amountFils)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(seller.bankDetails || seller.footer) && (
        <footer className={cn('flex flex-col gap-2 border-t border-line pt-6 text-sm text-fg-muted')}>
          {seller.bankDetails && !credit && (
            <p>
              <span className="font-medium text-fg">{t('invoices.doc.bank')}: </span>
              {seller.bankDetails}
            </p>
          )}
          {seller.footer && <p>{seller.footer}</p>}
        </footer>
      )}
      <p className="text-xs text-fg-muted">{t('invoices.doc.currency')}</p>
    </article>
  )
}
