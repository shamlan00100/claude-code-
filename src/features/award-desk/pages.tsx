import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Map as MapIcon } from 'lucide-react'
import { EmptyState } from '@/components/layout/EmptyState'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { formatDate } from '@/lib/dates'
import { formatFils } from '@/lib/money'
import { cn } from '@/lib/utils'
import { ErrorNote, Loading } from '@/features/floor-plan/pages'
import { Stat, VendorCard, type CardAction } from './components'
import { useAwardDeskSource, useAwardErrorText, useDesk, useDeskEvents } from './hooks'
import { boothQueues, byLabel, categoryUsage, depositFor, deskStats, outOfChoices, uncontestedPlan, vendorOf } from './logic'
import type { BulkResult, DeskData, DeskRequest } from './types'

const range = (a: string, b: string) =>
  a === b ? formatDate(a, 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : `${formatDate(a, 'en-GB', { day: 'numeric', month: 'short' })} – ${formatDate(b, 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`

/** /org/award-desk: the published events with requests to decide. */
export function AwardDeskEventsPage() {
  const { t } = useTranslation()
  const [events] = useDeskEvents()
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2 border-b border-line pb-5">
        <h1 className="text-3xl leading-tight text-fg sm:text-4xl">{t('desk.title')}</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-fg-muted">{t('desk.intro')}</p>
      </header>
      {events.status === 'loading' && <Loading />}
      {events.status === 'error' && <ErrorNote />}
      {events.status === 'ready' &&
        (events.data.length === 0 ? (
          <EmptyState title={t('desk.noEventsTitle')} body={t('desk.noEventsBody')} action={<Link to="/org" className={buttonVariants({ variant: 'secondary' })}>{t('desk.toEvents')}</Link>} />
        ) : (
          <ul className="grid gap-4 xl:grid-cols-2">
            {events.data.map((e) => (
              <li key={e.id}>
                <Link to={`/org/events/${e.id}/awards`} className="group block rounded-card focus-visible:outline-none">
                  <Card className="flex flex-col gap-4 p-6 transition-shadow group-hover:shadow-raised group-focus-visible:ring-2 group-focus-visible:ring-accent">
                    <div>
                      <h2 className="font-display text-2xl leading-tight text-fg">{e.name}</h2>
                      <p className="mt-1 text-sm text-fg-muted">{range(e.startsOn, e.endsOn)}</p>
                    </div>
                    <dl className="grid grid-cols-3 gap-4 text-sm">
                      <div>
                        <dt className="text-fg-muted">{t('desk.stats.waiting')}</dt>
                        <dd className="font-display text-2xl text-fg tabular-nums">{e.waiting}</dd>
                      </div>
                      <div>
                        <dt className="text-fg-muted">{t('desk.stats.contested')}</dt>
                        <dd className="font-display text-2xl text-fg tabular-nums">{e.contested}</dd>
                      </div>
                      <div>
                        <dt className="text-fg-muted">{t('desk.stats.awarded')}</dt>
                        <dd className="font-display text-2xl text-fg tabular-nums">
                          {e.awarded}
                          <span className="text-base text-fg-muted"> / {e.boothCount}</span>
                        </dd>
                      </div>
                    </dl>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        ))}
    </div>
  )
}

/** /org/events/:id/awards */
export function AwardDeskPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const [desk, reload] = useDesk(id)
  if (desk.status === 'loading') return <Loading />
  if (desk.status === 'error') return <ErrorNote />
  if (!desk.data) return <EmptyState title={t('desk.notFound')} body="" action={<Link to="/org/award-desk" className={buttonVariants({ variant: 'secondary' })}>{t('desk.back')}</Link>} />
  return <Desk d={desk.data} reload={reload} />
}

type Selection = { kind: 'booth'; id: string } | { kind: 'request'; id: string } | null
type Notice = { tone: 'success' | 'danger'; text: string } | null

function Desk({ d, reload }: { d: DeskData; reload: () => void }) {
  const { t } = useTranslation()
  const source = useAwardDeskSource()
  const errorText = useAwardErrorText()
  const queues = useMemo(() => boothQueues(d), [d])
  const stats = useMemo(() => deskStats(d), [d])
  const usage = useMemo(() => categoryUsage(d).filter((c) => c.cap !== null), [d])
  const stuck = useMemo(() => outOfChoices(d), [d])
  const waitlist = useMemo(() => d.requests.filter((r) => r.status === 'waitlisted'), [d])
  const decided = useMemo(() => d.requests.filter((r) => r.status === 'declined'), [d])
  const plan = useMemo(() => uncontestedPlan(d), [d])
  const [selected, setSelected] = useState<Selection>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const [bulk, setBulk] = useState<'idle' | 'confirm'>('idle')
  const [bulkResult, setBulkResult] = useState<BulkResult | null>(null)

  // Keep a sensible selection: the busiest contested booth first.
  const current: Selection = useMemo(() => {
    if (selected?.kind === 'booth' && queues.some((q) => q.booth.id === selected.id)) return selected
    if (selected?.kind === 'request' && d.requests.some((r) => r.id === selected.id)) return selected
    return queues[0] ? { kind: 'booth', id: queues[0].booth.id } : stuck[0] ? { kind: 'request', id: stuck[0].id } : null
  }, [selected, queues, stuck, d.requests])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 8000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const nameOf = (requestId: string) => {
    const r = d.requests.find((x) => x.id === requestId)
    return r ? vendorOf(d, r).name : ''
  }

  async function act(a: CardAction) {
    setBusy(true)
    setNotice(null)
    try {
      if (a.kind === 'award') {
        const r = await source.award(a.requestId, a.boothId)
        setNotice({
          tone: 'success',
          text: r.invoiceNumber
            ? t('desk.done.awarded', { label: r.label, vendor: nameOf(a.requestId), invoice: r.invoiceNumber, total: formatFils(r.invoiceTotalFils ?? 0) })
            : t('desk.done.awardedNoInvoice', { label: r.label, vendor: nameOf(a.requestId) }),
        })
      } else {
        await source.decide(a.requestId, a.decision, a.reason)
        setNotice({ tone: 'success', text: t(`desk.done.${a.decision}`, { vendor: nameOf(a.requestId) }) })
      }
      reload()
    } catch (e) {
      setNotice({ tone: 'danger', text: errorText(e) })
      reload()
    } finally {
      setBusy(false)
    }
  }

  async function awardAll() {
    setBusy(true)
    setNotice(null)
    try {
      const r = await source.awardUncontested(d.event.id)
      setBulkResult(r)
      setBulk('idle')
      reload()
    } catch (e) {
      setNotice({ tone: 'danger', text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }

  const selBooth = current?.kind === 'booth' ? queues.find((q) => q.booth.id === current.id) : undefined
  const selRequest = current?.kind === 'request' ? d.requests.find((r) => r.id === current.id) : undefined

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link to="/org/award-desk" className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-medium text-fg-muted hover:text-fg">
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t('desk.back')}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">{t('desk.title')}</p>
            <h1 className="mt-1 text-3xl leading-tight text-fg sm:text-4xl">{d.event.name}</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to={`/org/events/${d.event.id}/plan`} className={buttonVariants({ variant: 'secondary' })}>
              <MapIcon aria-hidden />
              {t('desk.viewPlan')}
            </Link>
            <Button disabled={busy || plan.length === 0} onClick={() => { setBulkResult(null); setBulk('confirm') }}>
              {t('desk.bulk.button', { count: plan.length })}
            </Button>
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t('desk.stats.waiting')} value={stats.waiting} hint={t('desk.stats.waitingHint')} />
        <Stat label={t('desk.stats.contested')} value={stats.contested} hint={t('desk.stats.contestedHint')} />
        <Stat label={t('desk.stats.uncontested')} value={stats.uncontested} hint={t('desk.stats.uncontestedHint')} />
        <Stat label={t('desk.stats.awarded')} value={<>{stats.awarded}<span className="text-lg text-fg-muted"> / {stats.boothCount}</span></>} hint={t('desk.stats.openHint', { count: stats.open })} />
      </dl>

      {usage.length > 0 && (
        <section aria-labelledby="caps-h" className="flex flex-col gap-2">
          <h2 id="caps-h" className="font-sans text-xs font-medium uppercase tracking-wide text-fg-muted">{t('desk.caps')}</h2>
          <ul className="flex flex-wrap gap-2">
            {usage.map((c) => (
              <li key={c.category}>
                <Chip tone={c.used >= (c.cap ?? Infinity) ? 'warning' : 'neutral'} className="tabular-nums">
                  {c.category} {c.used} / {c.cap}
                </Chip>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div aria-live="polite" role="status">
        {notice && (
          <p className={cn('rounded-control border p-3 text-sm text-fg', notice.tone === 'success' ? 'border-success/50 bg-success/5' : 'border-danger/50 bg-danger/5')}>
            {notice.text}
          </p>
        )}
      </div>

      {bulk === 'confirm' && (
        <Card role="alertdialog" aria-labelledby="bulk-h" className="flex flex-col gap-4 p-5">
          <div>
            <h2 id="bulk-h" className="font-display text-2xl text-fg">{t('desk.bulk.title', { count: plan.length })}</h2>
            <p className="mt-1 text-sm text-fg-muted">{t('desk.bulk.body')}</p>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {plan.map(({ request, booth }) => {
              const dep = depositFor(d, booth)
              return (
                <li key={request.id} className="flex items-center justify-between gap-3 rounded-control border border-line px-3 py-2 text-sm">
                  <span className="min-w-0 truncate">
                    <span className="font-medium tabular-nums">{booth.label}</span> · {vendorOf(d, request).name}
                  </span>
                  {dep && <span className="shrink-0 text-fg-muted tabular-nums">{formatFils(dep.totalFils)}</span>}
                </li>
              )
            })}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void awardAll()}>
              {busy ? `${t('desk.actions.awarding')}…` : t('desk.bulk.confirm', { count: plan.length })}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setBulk('idle')}>
              {t('common.cancel')}
            </Button>
          </div>
        </Card>
      )}

      {bulkResult && (
        <Card className="flex flex-col gap-3 p-5" role="status">
          <h2 className="font-display text-2xl text-fg">{t('desk.bulk.doneTitle', { count: bulkResult.awarded.length })}</h2>
          {bulkResult.awarded.length > 0 && (
            <ul className="flex flex-wrap gap-2 text-sm">
              {bulkResult.awarded.map((a) => (
                <li key={a.awardId}>
                  <Chip tone="success" className="tabular-nums">
                    {a.label} · {nameOf(a.applicationId)}
                    {a.invoiceNumber ? ` · ${a.invoiceNumber}` : ''}
                  </Chip>
                </li>
              ))}
            </ul>
          )}
          {bulkResult.skipped.length > 0 && (
            <div className="flex flex-col gap-1 text-sm">
              <p className="font-medium text-fg">{t('desk.bulk.skipped', { count: bulkResult.skipped.length })}</p>
              <ul className="flex flex-col gap-1 text-fg-muted">
                {bulkResult.skipped.map((s) => (
                  <li key={s.applicationId}>
                    {d.booths.find((b) => b.id === s.boothId)?.label} · {nameOf(s.applicationId)}: {t(`desk.errors.${s.code}`)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Button variant="secondary" className="w-fit" onClick={() => setBulkResult(null)}>
            {t('desk.bulk.dismiss')}
          </Button>
        </Card>
      )}

      {queues.length === 0 && stuck.length === 0 && waitlist.length === 0 ? (
        <EmptyState title={t('desk.emptyTitle')} body={t('desk.emptyBody')} />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <nav aria-label={t('desk.listLabel')} className="flex flex-col gap-6 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto lg:pe-1">
            <BoothGroup
              title={t('desk.groups.contested')}
              items={queues.filter((q) => q.contested)}
              current={current}
              onPick={(id) => setSelected({ kind: 'booth', id })}
            />
            <BoothGroup
              title={t('desk.groups.single')}
              items={queues.filter((q) => !q.contested)}
              current={current}
              onPick={(id) => setSelected({ kind: 'booth', id })}
            />
            <RequestGroup title={t('desk.groups.stuck')} hint={t('desk.groups.stuckHint')} d={d} items={stuck} current={current} onPick={(id) => setSelected({ kind: 'request', id })} />
            <RequestGroup
              title={t('desk.groups.waitlist')}
              d={d}
              items={waitlist.filter((r) => !stuck.includes(r))}
              current={current}
              onPick={(id) => setSelected({ kind: 'request', id })}
            />
            <RequestGroup title={t('desk.groups.declined')} d={d} items={decided} current={current} onPick={(id) => setSelected({ kind: 'request', id })} />
          </nav>

          <section aria-labelledby="detail-h" className="flex min-w-0 flex-col gap-4">
            {selBooth && (
              <>
                <BoothHeader d={d} boothId={selBooth.booth.id} count={selBooth.queue.length} />
                {selBooth.queue.map((q) => (
                  <VendorCard key={q.request.id} d={d} r={q.request} booth={selBooth.booth} rank={q.rank} busy={busy} onAct={(a) => void act(a)} />
                ))}
              </>
            )}
            {selRequest && (
              <>
                <h2 id="detail-h" className="font-display text-2xl text-fg">{t('desk.requestTitle', { vendor: vendorOf(d, selRequest).name })}</h2>
                <VendorCard d={d} r={selRequest} busy={busy} onAct={(a) => void act(a)} />
              </>
            )}
            {!selBooth && !selRequest && <h2 id="detail-h" className="sr-only">{t('desk.title')}</h2>}
          </section>
        </div>
      )}
    </div>
  )
}

function BoothHeader({ d, boothId, count }: { d: DeskData; boothId: string; count: number }) {
  const { t } = useTranslation()
  const b = d.booths.find((x) => x.id === boothId)!
  const neighbours = b.neighbourIds
    .map((id) => d.booths.find((x) => x.id === id))
    .filter((x): x is NonNullable<typeof x> => !!x)
    .sort(byLabel)
    .map((n) => {
      const a = d.awards.find((w) => w.boothId === n.id && (w.status === 'pending_payment' || w.status === 'confirmed'))
      const r = a && d.requests.find((x) => x.id === a.applicationId)
      const v = r && vendorOf(d, r)
      return v ? t('desk.booth.neighbourTaken', { label: n.label, vendor: v.name, category: v.category }) : t('desk.booth.neighbourOpen', { label: n.label })
    })
  return (
    <div className="flex flex-col gap-1 border-b border-line pb-4">
      <h2 id="detail-h" className="font-display text-3xl leading-tight text-fg">
        {t('desk.booth.title', { label: b.label })}
      </h2>
      <p className="text-sm text-fg-muted tabular-nums">
        {[b.tierName, b.priceFils !== null ? formatFils(b.priceFils) : t('desk.booth.unpriced'), t('desk.booth.requests', { count })].filter(Boolean).join(' · ')}
      </p>
      {neighbours.length > 0 && <p className="text-sm text-fg-muted">{t('desk.booth.nextTo', { list: neighbours.join('; ') })}</p>}
    </div>
  )
}

function GroupTitle({ title, count, hint }: { title: string; count: number; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 px-1">
      <h2 className="flex items-baseline justify-between gap-2 font-sans text-xs font-medium uppercase tracking-wide text-fg-muted">
        <span>{title}</span>
        <span className="tabular-nums">{count}</span>
      </h2>
      {hint && <p className="text-xs text-fg-muted">{hint}</p>}
    </div>
  )
}

function rowClass(active: boolean) {
  return cn(
    'flex min-h-11 w-full items-center justify-between gap-3 rounded-control border px-3 py-2 text-start text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
    active ? 'border-fg/30 bg-muted text-fg' : 'border-transparent text-fg hover:bg-muted/50',
  )
}

function BoothGroup({ title, items, current, onPick }: {
  title: string
  items: ReturnType<typeof boothQueues>
  current: Selection
  onPick: (id: string) => void
}) {
  const { t } = useTranslation()
  if (!items.length) return null
  return (
    <div className="flex flex-col gap-2">
      <GroupTitle title={title} count={items.length} />
      <ul className="flex flex-col gap-1">
        {items.map((q) => {
          const active = current?.kind === 'booth' && current.id === q.booth.id
          return (
            <li key={q.booth.id}>
              <button type="button" aria-current={active ? 'true' : undefined} className={rowClass(active)} onClick={() => onPick(q.booth.id)}>
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="font-medium tabular-nums">{q.booth.label}</span>
                  <span className="truncate text-fg-muted">
                    {q.contested ? q.queue.map((x) => x.vendor.name).join(', ') : q.queue[0]!.vendor.name}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-fg-muted tabular-nums">{t('desk.booth.requests', { count: q.queue.length })}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function RequestGroup({ title, hint, d, items, current, onPick }: {
  title: string
  hint?: string
  d: DeskData
  items: DeskRequest[]
  current: Selection
  onPick: (id: string) => void
}) {
  if (!items.length) return null
  return (
    <div className="flex flex-col gap-2">
      <GroupTitle title={title} count={items.length} hint={hint} />
      <ul className="flex flex-col gap-1">
        {items.map((r) => {
          const v = vendorOf(d, r)
          const active = current?.kind === 'request' && current.id === r.id
          return (
            <li key={r.id}>
              <button type="button" aria-current={active ? 'true' : undefined} className={rowClass(active)} onClick={() => onPick(r.id)}>
                <span className="truncate font-medium">{v.name}</span>
                <span className="shrink-0 text-xs text-fg-muted">{v.category}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
