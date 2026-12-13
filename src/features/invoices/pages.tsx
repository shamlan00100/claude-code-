import { useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Printer } from 'lucide-react'
import { EmptyState } from '@/components/layout/EmptyState'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Segmented } from '@/components/ui/segmented'
import { Textarea } from '@/components/ui/textarea'
import { formatFils } from '@/lib/money'
import { cn } from '@/lib/utils'
import { ErrorNote, Loading } from '@/features/floor-plan/pages'
import { Stat } from '@/features/award-desk/components'
import { InvoiceDocument, StatusChip } from './components'
import { useInvoice, useInvoiceErrorText, useInvoiceSource, useMyInvoices, useOrgInvoices, useOrgSettings } from './hooks'
import { day, displayStatus, outstandingFils, parseBhd, report } from './logic'
import { PAYMENT_METHODS, type Invoice, type PaymentMethod } from './types'

type Filter = 'all' | 'unpaid' | 'overdue' | 'paid' | 'credited'

const matches = (i: Invoice, f: Filter) => {
  const s = displayStatus(i)
  if (f === 'all') return true
  if (f === 'unpaid') return s === 'open' || s === 'part_paid' || s === 'overdue'
  if (f === 'credited') return s === 'credited' || s === 'credit_note'
  return s === f
}

const toBhd = (fils: number) => (fils / 1000).toFixed(3)

function PageHeader({ title, intro, children }: { title: string; intro?: string; children?: React.ReactNode }) {
  return (
    <header className="flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between print:hidden">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl leading-tight text-fg sm:text-4xl">{title}</h1>
        {intro && <p className="max-w-2xl text-sm leading-relaxed text-fg-muted">{intro}</p>}
      </div>
      {children}
    </header>
  )
}

// ───────────────────────── Organizer: list and report ─────────────────────────

/** /org/invoices: the report (invoiced, collected, outstanding, overdue) and every invoice. */
export function OrgInvoicesPage() {
  const { t } = useTranslation()
  const [list] = useOrgInvoices()
  const [eventId, setEventId] = useState('all')
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const events = useMemo(() => {
    if (list.status !== 'ready') return []
    const seen = new Map<string, string>()
    for (const i of list.data) if (i.eventId && !seen.has(i.eventId)) seen.set(i.eventId, i.parties.event?.name ?? i.eventId)
    return [...seen].map(([id, name]) => ({ id, name }))
  }, [list])
  const inEvent = list.status === 'ready' ? list.data.filter((i) => eventId === 'all' || i.eventId === eventId) : []
  const q = query.trim().toLowerCase()
  const shown = inEvent.filter((i) => matches(i, filter) && (!q || i.number.toLowerCase().includes(q) || (i.parties.buyer.name ?? '').toLowerCase().includes(q)))
  const r = report(inEvent)

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t('invoices.title')} intro={t('invoices.intro')} />
      {list.status === 'loading' && <Loading />}
      {list.status === 'error' && <ErrorNote />}
      {list.status === 'ready' &&
        (list.data.length === 0 ? (
          <EmptyState title={t('invoices.emptyTitle')} body={t('invoices.emptyBody')} action={<Link to="/org/award-desk" className={buttonVariants({ variant: 'secondary' })}>{t('invoices.toDesk')}</Link>} />
        ) : (
          <>
            <section aria-labelledby="report-h" className="flex flex-col gap-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <h2 id="report-h" className="text-xl text-fg">{t('invoices.report.title')}</h2>
                <div className="w-full sm:w-72">
                  <Field id="inv-event" label={t('invoices.filters.event')}>
                    {(aria) => (
                      <Select {...aria} value={eventId} onChange={(e) => setEventId(e.target.value)}>
                        <option value="all">{t('invoices.filters.allEvents')}</option>
                        {events.map((e) => (
                          <option key={e.id} value={e.id}>{e.name}</option>
                        ))}
                      </Select>
                    )}
                  </Field>
                </div>
              </div>
              <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Stat label={t('invoices.report.invoiced')} value={formatFils(r.invoicedFils - r.creditedFils)} hint={r.creditedFils ? t('invoices.report.afterCredits', { amount: formatFils(r.creditedFils) }) : t('invoices.report.inclVat', { amount: formatFils(r.vatFils) })} />
                <Stat label={t('invoices.report.collected')} value={formatFils(r.collectedFils)} />
                <Stat label={t('invoices.report.outstanding')} value={formatFils(r.outstandingFils)} />
                <Stat label={t('invoices.report.overdue')} value={formatFils(r.overdueFils)} hint={t('invoices.report.overdueCount', { count: r.overdueCount })} />
              </dl>
            </section>

            <section aria-labelledby="list-h" className="flex flex-col gap-4">
              <h2 id="list-h" className="sr-only">{t('invoices.listTitle')}</h2>
              <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                <div className="lg:w-[34rem]">
                  <Segmented<Filter>
                    label={t('invoices.filters.status')}
                    value={filter}
                    onChange={setFilter}
                    options={(['all', 'unpaid', 'overdue', 'paid', 'credited'] as Filter[]).map((v) => ({ value: v, label: t(`invoices.filters.${v}`) }))}
                  />
                </div>
                <div className="w-full lg:w-72">
                  <Field id="inv-q" label={t('invoices.filters.search')}>
                    {(aria) => <Input {...aria} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('invoices.filters.searchHint')} />}
                  </Field>
                </div>
              </div>
              {shown.length === 0 ? (
                <p className="rounded-card border border-dashed border-line py-10 text-center text-sm text-fg-muted">{t('invoices.noMatch')}</p>
              ) : (
                <Card className="overflow-x-auto">
                  <table className="w-full min-w-[56rem] text-sm">
                    <thead>
                      <tr className="border-b border-line text-xs uppercase tracking-wide text-fg-muted">
                        <th scope="col" className="px-5 py-3 text-start font-medium">{t('invoices.cols.number')}</th>
                        <th scope="col" className="px-3 py-3 text-start font-medium">{t('invoices.cols.vendor')}</th>
                        <th scope="col" className="px-3 py-3 text-start font-medium">{t('invoices.cols.kind')}</th>
                        <th scope="col" className="px-3 py-3 text-start font-medium">{t('invoices.cols.issued')}</th>
                        <th scope="col" className="px-3 py-3 text-start font-medium">{t('invoices.cols.due')}</th>
                        <th scope="col" className="px-3 py-3 text-end font-medium">{t('invoices.cols.total')}</th>
                        <th scope="col" className="px-3 py-3 text-end font-medium">{t('invoices.cols.outstanding')}</th>
                        <th scope="col" className="px-5 py-3 text-start font-medium">{t('invoices.cols.status')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((i) => (
                        <tr key={i.id} className="border-b border-line last:border-0 hover:bg-muted/40">
                          <td className="px-5 py-2">
                            <Link to={`/org/invoices/${i.id}`} className="inline-flex min-h-11 items-center font-medium text-fg underline-offset-4 hover:underline tabular-nums">
                              {i.number}
                            </Link>
                          </td>
                          <td className="px-3 py-2">
                            {i.parties.buyer.name ?? '—'}
                            {eventId === 'all' && <span className="block text-xs text-fg-muted">{i.parties.event?.name}</span>}
                          </td>
                          <td className="px-3 py-2 text-fg-muted">{t(`invoices.kind.${i.kind}`)}</td>
                          <td className="px-3 py-2 tabular-nums text-fg-muted">{day(i.issuedAt)}</td>
                          <td className="px-3 py-2 tabular-nums text-fg-muted">{i.kind === 'credit_note' ? '—' : day(i.dueAt)}</td>
                          <td className="px-3 py-2 text-end tabular-nums">{formatFils(i.totalFils)}</td>
                          <td className="px-3 py-2 text-end tabular-nums">{outstandingFils(i) ? formatFils(outstandingFils(i)) : '—'}</td>
                          <td className="px-5 py-2"><StatusChip invoice={i} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              )}
            </section>
          </>
        ))}
    </div>
  )
}

// ───────────────────────── Organizer: one invoice ─────────────────────────

function RecordPayment({ invoice, onDone }: { invoice: Invoice; onDone: (msg: string) => void }) {
  const { t } = useTranslation()
  const source = useInvoiceSource()
  const errorText = useInvoiceErrorText()
  const due = outstandingFils(invoice)
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer')
  const [amount, setAmount] = useState(toBhd(due))
  const [reference, setReference] = useState('')
  const [paidOn, setPaidOn] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [amountError, setAmountError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const fils = parseBhd(amount)
    if (fils === null || fils <= 0) return setAmountError(t('invoices.errors.bad_amount'))
    if (fils > due) return setAmountError(t('invoices.errors.overpaid'))
    setBusy(true)
    setError(null)
    try {
      const r = await source.recordPayment(invoice.id, {
        method, amountFils: fils, reference: reference.trim() || null,
        paidAt: paidOn ? new Date(`${paidOn}T12:00:00+03:00`).toISOString() : null,
      })
      onDone(
        r.status === 'paid'
          ? r.followUps.length ? t('invoices.pay.paidWithFollowUps', { numbers: r.followUps.join(', ') }) : t('invoices.pay.paid')
          : t('invoices.pay.partial', { amount: formatFils(r.outstandingFils) }),
      )
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4" aria-labelledby="rp-h">
      <h2 id="rp-h" className="text-lg text-fg">{t('invoices.pay.title')}</h2>
      <Field id="rp-method" label={t('invoices.pay.method')}>
        {(aria) => (
          <Select {...aria} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{t(`invoices.method.${m}`)}</option>)}
          </Select>
        )}
      </Field>
      <Field id="rp-amount" label={t('invoices.pay.amount')} hint={t('invoices.pay.amountHint', { amount: formatFils(due) })} error={amountError}>
        {(aria) => (
          <Input {...aria} inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setAmountError(null) }}
            onBlur={() => { const f = parseBhd(amount); setAmountError(f === null || f <= 0 ? t('invoices.errors.bad_amount') : f > due ? t('invoices.errors.overpaid') : null) }}
            className="tabular-nums" />
        )}
      </Field>
      <Field id="rp-ref" label={t('invoices.pay.reference')} hint={t('invoices.pay.referenceHint')}>
        {(aria) => <Input {...aria} value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} />}
      </Field>
      <Field id="rp-date" label={t('invoices.pay.date')} hint={t('invoices.pay.dateHint')}>
        {(aria) => <Input {...aria} type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />}
      </Field>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? `${t('invoices.pay.saving')}…` : t('invoices.pay.submit')}</Button>
    </form>
  )
}

function CreditNoteForm({ invoice, linked, onDone }: { invoice: Invoice; linked: Invoice[]; onDone: (msg: string) => void }) {
  const { t } = useTranslation()
  const source = useInvoiceSource()
  const errorText = useInvoiceErrorText()
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const cancels = !!invoice.awardId && (invoice.kind === 'deposit' || invoice.kind === 'balance')
  const alsoCredited = cancels ? linked.filter((i) => i.id !== invoice.id && i.kind !== 'credit_note' && (i.status === 'open' || i.status === 'paid')) : []

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!reason.trim()) return setReasonError(t('invoices.errors.reason_required'))
    setBusy(true)
    setError(null)
    try {
      const r = await source.creditNote(invoice.id, reason)
      onDone(t('invoices.credit.done', { numbers: r.creditNotes.join(', '), refund: formatFils(r.refundDueFils) }))
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4" aria-labelledby="cn-h">
      <h2 id="cn-h" className="text-lg text-fg">{t('invoices.credit.title', { number: invoice.number })}</h2>
      <p className="text-sm text-fg-muted">{t(cancels ? 'invoices.credit.cancelsBooth' : 'invoices.credit.body')}</p>
      {alsoCredited.length > 0 && (
        <p className="text-sm text-fg-muted">{t('invoices.credit.alsoCredits', { numbers: alsoCredited.map((i) => i.number).join(', ') })}</p>
      )}
      <Field id="cn-reason" label={t('invoices.credit.reason')} error={reasonError}>
        {(aria) => <Textarea {...aria} rows={3} maxLength={500} value={reason} onChange={(e) => { setReason(e.target.value); setReasonError(null) }} />}
      </Field>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button type="submit" variant="danger" disabled={busy}>
        {busy ? `${t('invoices.credit.saving')}…` : t('invoices.credit.submit', { number: invoice.number })}
      </Button>
    </form>
  )
}

/** /org/invoices/:id: the invoice, its payments and what can be done with it. */
export function OrgInvoicePage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const [inv, reload] = useInvoice(id)
  const [all, reloadAll] = useOrgInvoices()
  const [settings] = useOrgSettings()
  const [panel, setPanel] = useState<'none' | 'pay' | 'credit'>('none')
  const [notice, setNotice] = useState<string | null>(null)
  const role = settings.status === 'ready' ? settings.data?.role : undefined
  const canSettle = role === 'owner' || role === 'finance'

  if (inv.status === 'loading') return <Loading />
  if (inv.status === 'error') return <ErrorNote />
  if (!inv.data) return <EmptyState title={t('invoices.notFound')} body="" action={<Link to="/org/invoices" className={buttonVariants({ variant: 'secondary' })}>{t('invoices.back')}</Link>} />
  const i = inv.data
  const others = all.status === 'ready' ? all.data : []
  const linked = i.awardId ? others.filter((x) => x.awardId === i.awardId && x.id !== i.id) : others.filter((x) => x.creditsInvoiceId === i.id)
  const credits = i.creditsInvoiceId ? others.find((x) => x.id === i.creditsInvoiceId) ?? null : null
  const done = (msg: string) => {
    setNotice(msg)
    setPanel('none')
    reload()
    reloadAll()
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link to="/org/invoices" className={buttonVariants({ variant: 'ghost' })}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t('invoices.back')}
        </Link>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => window.print()}>
            <Printer aria-hidden className="size-4" />
            {t('invoices.print')}
          </Button>
          {canSettle && i.kind !== 'credit_note' && i.status === 'open' && (
            <Button variant={panel === 'pay' ? 'primary' : 'secondary'} aria-expanded={panel === 'pay'} onClick={() => setPanel(panel === 'pay' ? 'none' : 'pay')}>
              {t('invoices.pay.open')}
            </Button>
          )}
          {canSettle && i.kind !== 'credit_note' && (i.status === 'open' || i.status === 'paid') && (
            <Button variant="secondary" aria-expanded={panel === 'credit'} onClick={() => setPanel(panel === 'credit' ? 'none' : 'credit')}>
              {t('invoices.credit.open')}
            </Button>
          )}
        </div>
      </div>
      {notice && <p role="status" className="rounded-card border border-success/30 bg-success/10 px-4 py-3 text-sm text-fg print:hidden">{notice}</p>}
      {role === 'manager' && <p className="text-sm text-fg-muted print:hidden">{t('invoices.managerNote')}</p>}
      <div className={cn('grid gap-6', panel !== 'none' && 'xl:grid-cols-[minmax(0,1fr)_22rem]')}>
        <InvoiceDocument invoice={i} credits={credits} />
        {panel !== 'none' && (
          <Card className="h-fit p-6 print:hidden">
            {panel === 'pay' ? <RecordPayment invoice={i} onDone={done} /> : <CreditNoteForm invoice={i} linked={linked} onDone={done} />}
          </Card>
        )}
      </div>
      {linked.length > 0 && (
        <section aria-labelledby="linked-h" className="flex flex-col gap-3 print:hidden">
          <h2 id="linked-h" className="text-lg text-fg">{t(i.awardId ? 'invoices.linkedBooth' : 'invoices.linkedCredits')}</h2>
          <ul className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
            {linked.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2">
                <Link to={`/org/invoices/${x.id}`} className="inline-flex min-h-11 items-center gap-2 font-medium underline-offset-4 hover:underline">
                  <span className="tabular-nums">{x.number}</span>
                  <span className="font-normal text-fg-muted">{t(`invoices.kind.${x.kind}`)}</span>
                </Link>
                <span className="flex items-center gap-3">
                  <span className="tabular-nums">{formatFils(x.totalFils)}</span>
                  <StatusChip invoice={x} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

// ───────────────────────── Vendor ─────────────────────────

/** /v/invoices: what the vendor owes and has paid. */
export function VendorInvoicesPage() {
  const { t } = useTranslation()
  const [list] = useMyInvoices()
  const due = list.status === 'ready' ? list.data.reduce((s, i) => s + outstandingFils(i), 0) : 0
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl leading-tight text-fg">{t('invoices.vendor.title')}</h1>
        {list.status === 'ready' && list.data.length > 0 && (
          <p className="text-sm text-fg-muted">{due > 0 ? t('invoices.vendor.toPay', { amount: formatFils(due) }) : t('invoices.vendor.allPaid')}</p>
        )}
      </header>
      {list.status === 'loading' && <Loading />}
      {list.status === 'error' && <ErrorNote />}
      {list.status === 'ready' &&
        (list.data.length === 0 ? (
          <EmptyState title={t('invoices.vendor.emptyTitle')} body={t('invoices.vendor.emptyBody')} action={<Link to="/v/requests" className={buttonVariants({ variant: 'secondary' })}>{t('invoices.vendor.toRequests')}</Link>} />
        ) : (
          <ul className="flex flex-col gap-3">
            {list.data.map((i) => (
              <li key={i.id}>
                <Link to={`/v/invoices/${i.id}`} className="group block rounded-card focus-visible:outline-none">
                  <Card className="flex flex-col gap-3 p-5 transition-shadow group-hover:shadow-raised group-focus-visible:ring-2 group-focus-visible:ring-accent">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-fg">{t(`invoices.kind.${i.kind}`)} <span className="text-fg-muted tabular-nums">· {i.number}</span></p>
                        <p className="truncate text-sm text-fg-muted">{i.parties.event?.name}</p>
                      </div>
                      <StatusChip invoice={i} />
                    </div>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="text-fg-muted">
                        {i.kind === 'credit_note' ? day(i.issuedAt) : outstandingFils(i) > 0 ? t('invoices.vendor.dueOn', { date: day(i.dueAt) }) : i.paidAt ? t('invoices.vendor.paidOn', { date: day(i.paidAt) }) : day(i.issuedAt)}
                      </span>
                      <span className="font-display text-xl text-fg tabular-nums">{formatFils(outstandingFils(i) || i.totalFils)}</span>
                    </div>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        ))}
    </div>
  )
}

/** /v/invoices/:id: the invoice, with Pay when the organizer takes payments here. */
export function VendorInvoicePage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const source = useInvoiceSource()
  const errorText = useInvoiceErrorText()
  const [inv, reload] = useInvoice(id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<string | null>(null)

  if (inv.status === 'loading') return <Loading />
  if (inv.status === 'error') return <ErrorNote />
  if (!inv.data) return <EmptyState title={t('invoices.notFound')} body="" action={<Link to="/v/invoices" className={buttonVariants({ variant: 'secondary' })}>{t('invoices.back')}</Link>} />
  const i = inv.data
  const due = outstandingFils(i)

  async function pay() {
    setBusy(true)
    setError(null)
    try {
      const r = await source.payTest(i.id)
      setReceipt(r.awardConfirmed ? t('invoices.vendor.receiptConfirmed', { number: r.invoiceNumber }) : t('invoices.vendor.receipt', { number: r.invoiceNumber }))
      reload()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Link to="/v/invoices" className={buttonVariants({ variant: 'ghost' })}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t('invoices.back')}
        </Link>
        <Button variant="secondary" onClick={() => window.print()}>
          <Printer aria-hidden className="size-4" />
          {t('invoices.save')}
        </Button>
      </div>
      {receipt && <p role="status" className="rounded-card border border-success/30 bg-success/10 px-4 py-3 text-sm text-fg print:hidden">{receipt}</p>}
      {due > 0 && i.kind !== 'credit_note' && (
        <Card className="flex flex-col gap-3 p-5 print:hidden">
          <p className="flex items-baseline justify-between gap-3">
            <span className="text-sm text-fg-muted">{t('invoices.vendor.amountDue')}</span>
            <span className="font-display text-2xl text-fg tabular-nums">{formatFils(due)}</span>
          </p>
          {i.dueAt && <p className="text-sm text-fg-muted">{t('invoices.vendor.payBy', { date: day(i.dueAt) })}</p>}
          {i.paymentsMode === 'test' ? (
            <>
              <Button variant="accent" disabled={busy} onClick={pay}>
                {busy ? `${t('invoices.vendor.paying')}…` : t('invoices.vendor.payTest', { amount: formatFils(due) })}
              </Button>
              <p className="text-xs text-fg-muted">{t('invoices.vendor.testNote')}</p>
            </>
          ) : (
            <p className="text-sm text-fg-muted">{i.parties.seller.bankDetails ? t('invoices.vendor.payByTransfer') : t('invoices.vendor.payOrganizer')}</p>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </Card>
      )}
      <InvoiceDocument invoice={i} />
    </div>
  )
}
