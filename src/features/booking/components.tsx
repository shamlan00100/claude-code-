import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Check, Clock, Info, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDateTime } from '@/lib/dates'
import { Button, buttonVariants } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import type { BoothView } from '@/features/floor-plan/plan-logic'
import { closedReason, formatCountdown, isEditable, requestPath, secondsLeft, tracker } from './logic'
import type { BookingTerms, MyRequest, RequestStatus } from './types'

const STATUS_TONE: Record<RequestStatus, 'neutral' | 'success' | 'danger' | 'warning'> = {
  draft: 'neutral', submitted: 'warning', awarded: 'success', waitlisted: 'neutral', declined: 'danger', withdrawn: 'neutral',
}

export function StatusChip({ status }: { status: RequestStatus }) {
  const { t } = useTranslation()
  return <Chip tone={STATUS_TONE[status]} className="shrink-0 whitespace-nowrap">{t(`booking.status.${status}`)}</Chip>
}

/** Sent → under review → decision → payment. */
export function Tracker({ status }: { status: RequestStatus }) {
  const { t } = useTranslation()
  const steps = tracker(status)
  return (
    <ol className="grid grid-cols-4 gap-2" aria-label={t('booking.tracker.label')}>
      {steps.map(({ step, state }) => (
        <li key={step} className="flex flex-col gap-1.5" aria-current={state === 'current' ? 'step' : undefined}>
          <span
            aria-hidden
            className={cn(
              'h-1 rounded-chip',
              state === 'done' ? 'bg-success' : state === 'current' ? 'bg-accent' : state === 'stopped' ? 'bg-danger' : 'bg-line',
            )}
          />
          <span className={cn('text-xs leading-tight', state === 'upcoming' ? 'text-fg-muted' : 'font-medium text-fg')}>
            {t(`booking.tracker.${step}`)}
            <span className="sr-only">: {t(`booking.tracker.state.${state}`)}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

/** Counts down a hold; calls onExpire once when it runs out. */
export function HoldTimer({ heldUntil, onExpire }: { heldUntil: string; onExpire?: () => void }) {
  const { t } = useTranslation()
  const [now, setNow] = useState(() => Date.now())
  const left = secondsLeft(heldUntil, now)
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  useEffect(() => {
    if (left === 0) onExpire?.()
  }, [left, onExpire])
  return (
    <p className={cn('flex items-center gap-2 rounded-control border p-3 text-sm', left > 0 ? 'border-warning/50 bg-warning/10 text-fg' : 'border-danger/40 bg-danger/5 text-fg')}>
      <Clock aria-hidden className="size-4 shrink-0" />
      {left > 0 ? (
        <span>
          {t('booking.hold.left')} <span className="font-semibold tabular-nums" aria-live="off">{formatCountdown(left)}</span>
        </span>
      ) : (
        <span role="alert">{t('booking.hold.expired')}</span>
      )}
    </p>
  )
}

const note = 'flex gap-2 rounded-control border border-line bg-muted/60 p-3 text-sm text-fg'

interface RequestActionProps {
  booth: BoothView
  terms: BookingTerms
  request: MyRequest | null
  choices: string[]
  heldByMe: boolean
  busy: boolean
  error: string | null
  onToggle: (id: string) => void
  onHold: (id: string) => void
}

/** What a vendor can do with the booth they tapped: add it to the request, or hold it (instant events). */
export function RequestAction({ booth: b, terms, request, choices, heldByMe, busy, error, onToggle, onHold }: RequestActionProps) {
  const { t } = useTranslation()
  const closed = closedReason(terms)
  const reviewLink = choices.length > 0 && (
    <Link to={requestPath(terms.orgSlug, terms.slug)} className={buttonVariants({ variant: 'secondary', className: 'w-full' })}>
      {t('booking.review', { count: choices.length })}
    </Link>
  )

  if (closed) {
    return (
      <p className={note}>
        <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
        {closed === 'deadline_passed' && terms.deadline ? t('booking.closedOn', { date: formatDateTime(terms.deadline) }) : t('booking.notOpen')}
      </p>
    )
  }
  if (request && !isEditable(request.status)) {
    return (
      <p className={note}>
        <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>
          {t('booking.decided')}{' '}
          <Link to="/v/requests" className="font-medium underline underline-offset-4">{t('booking.seeRequests')}</Link>
        </span>
      </p>
    )
  }
  if (b.taken || (b.status === 'held' && !heldByMe)) return reviewLink || null
  if (b.priceFils === null) return <p className={note}>{t('booking.unpriced')}</p>

  const deadline = terms.deadline && <p className="text-xs text-fg-muted">{t('booking.closes', { date: formatDateTime(terms.deadline) })}</p>
  const err = error && <p role="alert" className="text-sm text-danger">{error}</p>

  if (terms.mode === 'instant') {
    return (
      <div className="flex flex-col gap-3">
        <Button className="w-full" disabled={busy} onClick={() => onHold(b.id)}>
          {heldByMe ? t('booking.instant.continue') : t('booking.instant.book')}
        </Button>
        <p className="text-xs leading-relaxed text-fg-muted">{t('booking.instant.hint')}</p>
        {err}
        {deadline}
      </div>
    )
  }

  const rank = choices.indexOf(b.id) + 1
  const full = rank === 0 && choices.length >= terms.maxChoices
  return (
    <div className="flex flex-col gap-3">
      {rank > 0 ? (
        <>
          <p className="flex items-center gap-2 text-sm font-medium text-fg">
            <Check aria-hidden className="size-4 text-success" />
            {t('booking.isChoice', { n: rank, max: terms.maxChoices })}
          </p>
          <Button variant="secondary" className="w-full" onClick={() => onToggle(b.id)}>
            <X aria-hidden />
            {t('booking.remove')}
          </Button>
        </>
      ) : full ? (
        <p className={note}>{t('booking.full', { max: terms.maxChoices })}</p>
      ) : (
        <Button className="w-full" onClick={() => onToggle(b.id)}>
          {choices.length === 0 ? t('booking.add') : t('booking.addAs', { n: choices.length + 1 })}
        </Button>
      )}
      {reviewLink}
      {rank === 0 && !full && <p className="text-xs leading-relaxed text-fg-muted">{t('booking.addHint', { max: terms.maxChoices })}</p>}
      {err}
      {deadline}
    </div>
  )
}

/** Fixed above the tab bar while the vendor has booths chosen on the map. */
export function RequestBar({ terms, labels }: { terms: BookingTerms; labels: string[] }) {
  const { t } = useTranslation()
  if (!labels.length) return null
  return (
    <>
      <div aria-hidden className="h-20" />
      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 border-t border-line bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-fg">{t('booking.bar.chosen', { count: labels.length, max: terms.maxChoices })}</p>
            <p className="truncate text-xs tabular-nums text-fg-muted">{labels.map((l, i) => `${i + 1}. ${l}`).join('  ·  ')}</p>
          </div>
          <Link to={requestPath(terms.orgSlug, terms.slug)} className={buttonVariants({ className: 'shrink-0' })}>
            {t('booking.bar.review')}
          </Link>
        </div>
      </div>
    </>
  )
}
