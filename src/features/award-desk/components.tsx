import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AtSign, Star } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { Field } from '@/components/ui/field'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { formatDate } from '@/lib/dates'
import { formatFils } from '@/lib/money'
import { cn } from '@/lib/utils'
import { boothFree, byLabel, checkAward, clashAt, depositFor, flagsFor, onTimeRate, queueFor, vendorOf } from './logic'
import type { Decision, DeskBooth, DeskData, DeskRequest } from './types'

const STATUS_TONE = { submitted: 'warning', waitlisted: 'neutral', awarded: 'success', declined: 'danger', withdrawn: 'neutral', draft: 'neutral' } as const

export function RequestStatusChip({ status }: { status: DeskRequest['status'] }) {
  const { t } = useTranslation()
  return (
    <Chip tone={STATUS_TONE[status]} className="shrink-0 whitespace-nowrap">
      {t(`desk.status.${status}`)}
    </Chip>
  )
}

/** "4.6" with a star, "3 earlier events · 2 booths · deposits on time 100%", or "New to you". */
function VendorFacts({ d, r }: { d: DeskData; r: DeskRequest }) {
  const { t } = useTranslation()
  const v = vendorOf(d, r)
  const rate = onTimeRate(v.history)
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-fg-muted">
      <span>{v.category}</span>
      {v.rating !== null && (
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Star aria-hidden className="size-3.5" />
          <span className="sr-only">{t('desk.card.rating')}</span>
          {v.rating.toFixed(1)}
        </span>
      )}
      {v.instagram && (
        <span className="inline-flex items-center gap-1" dir="ltr">
          <AtSign aria-hidden className="size-3.5" />
          {v.instagram.replace(/^@/, '')}
        </span>
      )}
      <span className="tabular-nums">
        {v.history.events === 0
          ? t('desk.card.newToYou')
          : t('desk.card.history', { count: v.history.events, booths: v.history.booths })}
        {rate !== null && ` · ${t('desk.card.onTime', { pct: Math.round(rate * 100) })}`}
      </span>
    </div>
  )
}

function Flags({ d, r }: { d: DeskData; r: DeskRequest }) {
  const { t } = useTranslation()
  const flags = flagsFor(d, r).filter((f) => f.code !== 'first_time')
  if (!flags.length) return null
  return (
    <ul className="flex flex-wrap gap-2" aria-label={t('desk.card.flags')}>
      {flags.map((f) => (
        <li key={f.code}>
          <Chip tone={f.tone === 'warn' ? 'warning' : 'neutral'}>{t(`desk.flags.${f.code}`, { detail: f.detail ?? '' })}</Chip>
        </li>
      ))}
    </ul>
  )
}

/** The vendor's ranked choices, with the booth in view marked. */
function Choices({ d, r, here }: { d: DeskData; r: DeskRequest; here?: string }) {
  const { t } = useTranslation()
  const sorted = [...r.choices].sort((a, b) => a.rank - b.rank)
  return (
    <ol className="flex flex-wrap gap-2 text-sm" aria-label={t('desk.card.choices')}>
      {sorted.map((c) => {
        const b = d.booths.find((x) => x.id === c.boothId)
        const gone = c.state === 'passed' || (c.state === 'pending' && b && !boothFree(b))
        return (
          <li
            key={c.boothId}
            className={cn(
              'inline-flex min-h-7 items-center gap-1.5 rounded-chip border px-2.5 tabular-nums',
              c.boothId === here ? 'border-accent bg-accent/10 text-fg' : 'border-line text-fg-muted',
              gone && 'line-through decoration-fg-muted/70',
            )}
          >
            <span className="text-xs">{c.rank}.</span>
            <span className="font-medium">{b?.label ?? '?'}</span>
            {c.state === 'awarded' && <span className="text-xs no-underline">{t('desk.card.choiceAwarded')}</span>}
            {gone && <span className="sr-only">{t('desk.card.choiceGone')}</span>}
          </li>
        )
      })}
    </ol>
  )
}

function Answers({ d, r }: { d: DeskData; r: DeskRequest }) {
  const { t } = useTranslation()
  const shown = d.event.questions.filter((q) => r.answers[q.id] !== undefined && r.answers[q.id] !== '')
  if (!shown.length) return null
  const fmt = (v: unknown) => (typeof v === 'boolean' ? (v ? t('common.yes') : t('common.no')) : String(v))
  return (
    <details className="group text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-fg">
        {t('desk.card.answers', { count: shown.length })}
      </summary>
      <dl className="mt-1 grid gap-x-6 gap-y-2 sm:grid-cols-[minmax(0,14rem)_1fr]">
        {shown.map((q) => (
          <div key={q.id} className="contents">
            <dt className="text-fg-muted">{q.label}</dt>
            <dd className="whitespace-pre-line text-fg">{fmt(r.answers[q.id])}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}

export type CardAction =
  | { kind: 'award'; requestId: string; boothId: string }
  | { kind: 'decide'; requestId: string; decision: Decision; reason: string | null }

interface VendorCardProps {
  d: DeskData
  r: DeskRequest
  /** The booth being decided on, when the card sits in a booth's queue. */
  booth?: DeskBooth
  rank?: number
  busy: boolean
  onAct: (a: CardAction) => void
  headingLevel?: 'h3' | 'h2'
}

/** One request: who the vendor is, what to watch for, and the decisions. */
export function VendorCard({ d, r, booth, rank, busy, onAct, headingLevel: H = 'h3' }: VendorCardProps) {
  const { t } = useTranslation()
  const v = vendorOf(d, r)
  const uid = useId()
  const [mode, setMode] = useState<'idle' | 'confirm' | 'decline'>('idle')
  const [offer, setOffer] = useState('')
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const target = booth ?? d.booths.find((b) => b.id === offer)
  const refusal = target ? checkAward(d, r.id, target.id) : null
  const clash = target ? clashAt(d, v, target) : null
  const deposit = target ? depositFor(d, target) : null
  const rivals = target ? queueFor(d, target.id).filter((q) => q.request.id !== r.id).length : 0
  const waiting = r.status === 'submitted' || r.status === 'waitlisted'
  const canAward = r.status === 'submitted' || r.status === 'waitlisted' || r.status === 'awarded'
  const freeBooths = d.booths.filter(boothFree).sort(byLabel)

  const confirmId = `${uid}-confirm`
  const sendDecline = () => {
    const why = reason.trim()
    if (!why) return setReasonError(t('desk.errors.reason_required'))
    if (why.length > 500) return setReasonError(t('desk.errors.reason_too_long'))
    onAct({ kind: 'decide', requestId: r.id, decision: 'decline', reason: why })
  }

  return (
    <Card className="flex flex-col gap-4 p-5" aria-labelledby={`${uid}-name`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            {rank !== undefined && (
              <span className="rounded-chip border border-line px-2.5 py-0.5 text-xs font-medium text-fg tabular-nums">
                {t('desk.card.rank', { ordinal: t(`desk.ordinal.${Math.min(rank, 4)}`, { n: rank }) })}
              </span>
            )}
            <H id={`${uid}-name`} className="font-display text-2xl leading-tight text-fg">
              {v.name}
            </H>
          </div>
          <div className="mt-1">
            <VendorFacts d={d} r={r} />
          </div>
        </div>
        <div className="flex items-center gap-3">
          {r.submittedAt && <span className="text-xs text-fg-muted">{t('desk.card.sent', { date: formatDate(r.submittedAt, 'en-GB', { day: 'numeric', month: 'short' }) })}</span>}
          <RequestStatusChip status={r.status} />
        </div>
      </div>

      {v.description && <p className="text-sm leading-relaxed text-fg">{v.description}</p>}
      <Flags d={d} r={r} />
      {clash && (
        <p className={cn('rounded-control border p-3 text-sm text-fg', clash.rule === 'block' ? 'border-danger/50 bg-danger/5' : 'border-warning/50 bg-warning/10')}>
          {t(clash.rule === 'block' ? 'desk.card.clashBlock' : 'desk.card.clashWarn', { label: clash.label, category: v.category })}
        </p>
      )}
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">{t('desk.card.choices')}</p>
        <Choices d={d} r={r} here={booth?.id} />
      </div>
      {r.status === 'declined' && r.declineReason && (
        <p className="text-sm text-fg">
          <span className="font-medium">{t('desk.card.declinedBecause')}</span> {r.declineReason}
        </p>
      )}
      <Answers d={d} r={r} />

      {/* Offer another booth: for requests that are not in a booth's queue. */}
      {!booth && canAward && mode === 'idle' && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-56">
            <Field id={`${uid}-offer`} label={t('desk.card.offer')}>
              {(aria) => (
                <Select {...aria} value={offer} onChange={(e) => setOffer(e.target.value)}>
                  <option value="">{t('desk.card.offerPick')}</option>
                  {freeBooths.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                      {b.tierName ? ` · ${b.tierName}` : ''}
                      {b.priceFils !== null ? ` · ${formatFils(b.priceFils)}` : ''}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        </div>
      )}

      {mode === 'confirm' && target && (
        <div role="alertdialog" aria-labelledby={confirmId} className="flex flex-col gap-3 rounded-control border border-line bg-muted/40 p-4">
          <p id={confirmId} className="text-sm font-medium text-fg">
            {t('desk.confirm.title', { label: target.label, vendor: v.name })}
          </p>
          <ul className="flex flex-col gap-1 text-sm text-fg-muted">
            {deposit ? (
              <li className="tabular-nums">
                {t('desk.confirm.deposit', {
                  pct: d.event.depositPct, sub: formatFils(deposit.subtotalFils), vat: formatFils(deposit.vatFils), total: formatFils(deposit.totalFils),
                  hours: d.event.depositWindowHours,
                })}
              </li>
            ) : (
              <li>{t('desk.confirm.noDeposit')}</li>
            )}
            {rivals > 0 && <li>{t('desk.confirm.rivals', { count: rivals })}</li>}
            {clash?.rule === 'warn' && <li>{t('desk.card.clashWarn', { label: clash.label, category: v.category })}</li>}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => onAct({ kind: 'award', requestId: r.id, boothId: target.id })}>
              {busy ? `${t('desk.actions.awarding')}…` : t('desk.actions.awardConfirm', { label: target.label })}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setMode('idle')}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}

      {mode === 'decline' && (
        <div className="flex flex-col gap-3 rounded-control border border-line bg-muted/40 p-4">
          <Field id={`${uid}-reason`} label={t('desk.decline.label')} hint={t('desk.decline.hint')} error={reasonError}>
            {(aria) => (
              <Textarea
                {...aria}
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value)
                  if (reasonError && e.target.value.trim()) setReasonError(null)
                }}
                onBlur={() => !reason.trim() && reason !== '' && setReasonError(t('desk.errors.reason_required'))}
              />
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={sendDecline}>
              {t('desk.actions.declineConfirm')}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setMode('idle')}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}

      {mode === 'idle' && (
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <div className="flex flex-wrap gap-2">
            {canAward && (
              <Button disabled={busy || !target || !!refusal} onClick={() => setMode('confirm')} aria-describedby={refusal ? `${uid}-why` : undefined}>
                {target ? t('desk.actions.award', { label: target.label }) : t('desk.actions.awardPick')}
              </Button>
            )}
            {r.status === 'submitted' && (
              <Button variant="secondary" disabled={busy} onClick={() => onAct({ kind: 'decide', requestId: r.id, decision: 'waitlist', reason: null })}>
                {t('desk.actions.waitlist')}
              </Button>
            )}
            {waiting && (
              <Button variant="ghost" disabled={busy} onClick={() => setMode('decline')}>
                {t('desk.actions.decline')}
              </Button>
            )}
            {(r.status === 'waitlisted' || r.status === 'declined') && (
              <Button variant="ghost" disabled={busy} onClick={() => onAct({ kind: 'decide', requestId: r.id, decision: 'reopen', reason: null })}>
                {t('desk.actions.reopen')}
              </Button>
            )}
          </div>
          {refusal && target && (
            <p id={`${uid}-why`} className="text-sm text-fg-muted">
              {t(`desk.errors.${refusal}`)}
            </p>
          )}
        </div>
      )}
    </Card>
  )
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-card border border-line bg-surface px-5 py-4">
      <dt className="text-xs font-medium uppercase tracking-wide text-fg-muted">{label}</dt>
      <dd className="font-display text-3xl leading-none text-fg tabular-nums">{value}</dd>
      {hint && <dd className="text-xs text-fg-muted">{hint}</dd>}
    </div>
  )
}
