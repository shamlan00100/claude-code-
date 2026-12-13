import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, Box, CheckCircle2, Minus, Plus, X } from 'lucide-react'
import { formatFils } from '@/lib/money'
import { formatDate, formatDateTime } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select } from '@/components/ui/select'
import { Segmented } from '@/components/ui/segmented'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader } from '@/components/layout/Placeholder'
import { useMyCategory, usePlan } from '@/features/floor-plan/data/hooks'
import { FloorPlanView } from '@/features/floor-plan/FloorPlanView'
import { ErrorNote, Loading, PlanFrame } from '@/features/floor-plan/pages'
import type { PlanData } from '@/features/floor-plan/types'
import type { Question } from '@/features/event-setup/types'
import { useVendorDocuments } from '@/features/onboarding/hooks'
import { DocumentsEditor, docLabel } from '@/features/onboarding/components'
import { HoldTimer, RequestAction, RequestBar, StatusChip, Tracker } from './components'
import { useBookingSource, useBookingTerms, useDraft, useErrorText, useHolds, useMyRequest, useMyRequests } from './hooks'
import { answerProblems, cleanAnswers, closedReason, draftProblems, estimate, isEditable, MAX_ADDON_QTY, missingDocuments, moveChoice, designPath, planPath, requestPath, toggleChoice } from './logic'
import { BookingError, type BookingTerms, type MyRequest, type RequestDraft } from './types'

/* ───────────────────────── Floor plan with booking ───────────────────────── */

export function VendorEventPlanPage() {
  const { t } = useTranslation()
  const { org = '', event = '' } = useParams()
  const plan = usePlan({ by: 'slug', orgSlug: org, slug: event }, 'vendor')
  const myCategory = useMyCategory('vendor')
  if (plan.status === 'loading') return <Loading />
  if (plan.status === 'error') return <ErrorNote />
  if (!plan.data) return <EmptyState title={t('plan.notFound')} body="" action={<Link to="/v" className="text-sm font-medium text-fg underline">{t('plan.back')}</Link>} />
  return <BookingPlan key={plan.data.event.id} plan={plan.data} myCategory={myCategory} />
}

function BookingPlan({ plan, myCategory }: { plan: PlanData; myCategory: string | null }) {
  const { t } = useTranslation()
  const source = useBookingSource()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const eventId = plan.event.id
  const [terms] = useBookingTerms(eventId)
  const [request] = useMyRequest(eventId)
  const instant = terms.status === 'ready' && terms.data?.mode === 'instant'
  const [holds, reloadHolds] = useHolds(eventId, instant)
  const [draft, setDraft] = useDraft(eventId, request.status === 'ready' ? request.data : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Someone else's live hold shows the booth as held.
  const shown = useMemo<PlanData>(() => {
    const others = new Set(holds.filter((h) => !h.mine).map((h) => h.boothId))
    if (!others.size) return plan
    return { ...plan, booths: plan.booths.map((b) => (others.has(b.id) && b.status === 'open' ? { ...b, status: 'held' as const } : b)) }
  }, [plan, holds])
  const choices = draft.choices.filter((id) => plan.booths.some((b) => b.id === id))
  const ranks = Object.fromEntries(choices.map((id, i) => [id, i + 1]))
  const t0 = terms.status === 'ready' ? terms.data : null
  const req = request.status === 'ready' ? request.data : null

  const hold = async (boothId: string) => {
    if (!t0) return
    setBusy(true)
    setError(null)
    try {
      await source.hold(boothId)
      setDraft({ ...draft, choices: [boothId] })
      navigate(requestPath(t0.orgSlug, t0.slug))
    } catch (e) {
      setError(errorText(e))
      reloadHolds()
    } finally {
      setBusy(false)
    }
  }

  return (
    <PlanFrame
      plan={plan}
      viewer="vendor"
      back="/v"
      notice={req && req.status !== 'draft' && (
        <Link to="/v/requests" className="flex min-h-11 items-center justify-between gap-3 rounded-control border border-line bg-surface p-3 text-sm text-fg hover:bg-muted/60">
          <span>{t('booking.youRequested', { labels: req.choices.map((c) => c.label).join(', ') })}</span>
          <StatusChip status={req.status} />
        </Link>
      )}
    >
      <FloorPlanView
        plan={shown}
        viewer="vendor"
        myCategory={myCategory}
        ranks={t0?.mode === 'instant' ? undefined : ranks}
        renderAction={
          t0
            ? (b) => (
                <>
                  <RequestAction
                    booth={b} terms={t0} request={req} choices={choices} busy={busy} error={error}
                    heldByMe={holds.some((h) => h.mine && h.boothId === b.id)}
                    onToggle={(id) => setDraft({ ...draft, choices: toggleChoice(choices, id, t0.maxChoices) })}
                    onHold={hold}
                  />
                  <Link to={designPath(t0.orgSlug, t0.slug, b.label)} className={buttonVariants({ variant: 'secondary', className: 'w-full' })}>
                    <Box aria-hidden />
                    {req?.choices.some((c) => c.boothId === b.id && c.state === 'awarded') ? t('designer.designMine') : t('designer.preview3d')}
                  </Link>
                </>
              )
            : undefined
        }
      />
      {t0 && t0.mode !== 'instant' && isEditable(req?.status) && !closedReason(t0) && (
        <RequestBar terms={t0} labels={choices.map((id) => plan.booths.find((b) => b.id === id)!.label)} />
      )}
    </PlanFrame>
  )
}

/* ───────────────────────── Review and send ───────────────────────── */

export function RequestPage() {
  const { t } = useTranslation()
  const { org = '', event = '' } = useParams()
  const plan = usePlan({ by: 'slug', orgSlug: org, slug: event }, 'vendor')
  const eventId = plan.status === 'ready' ? (plan.data?.event.id ?? null) : null
  const [terms] = useBookingTerms(eventId)
  const [request, reloadRequest] = useMyRequest(eventId)
  const [docs, setDocs] = useVendorDocuments()
  if (plan.status === 'error' || terms.status === 'error' || request.status === 'error') return <ErrorNote />
  if (plan.status === 'ready' && !plan.data) return <EmptyState title={t('plan.notFound')} body="" />
  if (plan.status !== 'ready' || terms.status !== 'ready' || request.status !== 'ready' || docs.status === 'loading') return <Loading />
  if (!terms.data) return <EmptyState title={t('plan.notFound')} body="" />
  return (
    <RequestForm
      key={eventId}
      plan={plan.data!}
      terms={terms.data}
      request={request.data}
      docs={docs.status === 'ready' ? docs.data : []}
      onDocs={setDocs}
      onSent={reloadRequest}
    />
  )
}

type Docs = Parameters<typeof DocumentsEditor>[0]['docs']

function RequestForm({ plan, terms, request, docs, onDocs, onSent }: { plan: PlanData; terms: BookingTerms; request: MyRequest | null; docs: Docs; onDocs: (d: Docs) => void; onSent: () => void }) {
  const { t } = useTranslation()
  const source = useBookingSource()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [draft, setDraft, clearDraft] = useDraft(terms.eventId, request)
  const [holds, reloadHolds] = useHolds(terms.eventId, terms.mode === 'instant')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [serverFields, setServerFields] = useState<string[]>([])
  const closed = closedReason(terms)
  const editable = isEditable(request?.status)
  const booths = draft.choices.map((id) => plan.booths.find((b) => b.id === id)).filter((b): b is PlanData['booths'][number] => !!b)
  const myHold = terms.mode === 'instant' ? holds.find((h) => h.mine && h.boothId === booths[0]?.id) : undefined
  const problems = draftProblems(terms, { ...draft, choices: booths.map((b) => b.id) }, docs)
  const badAnswers = new Set([...answerProblems(terms.questions, draft.answers), ...serverFields])
  const missingDocs = missingDocuments(terms.requiredDocuments, docs, terms.startsOn)
  const est = estimate(terms, booths[0]?.priceFils ?? null, draft.addons)
  const back = planPath(terms.orgSlug, terms.slug)
  const update = (d: Partial<RequestDraft>) => setDraft({ ...draft, ...d })
  const onExpire = useCallback(() => reloadHolds(), [reloadHolds])

  const send = async () => {
    setTried(true)
    setError(null)
    if (problems.length) {
      setError(t(`booking.errors.${problems[0]!.code}`))
      document.getElementById(`section-${problems[0]!.code === 'answers_missing' ? 'questions' : problems[0]!.code === 'documents_missing' ? 'documents' : 'booths'}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
      return
    }
    setBusy(true)
    try {
      await source.submit({
        eventId: terms.eventId,
        choices: booths.map((b) => b.id),
        addons: Object.entries(draft.addons).filter(([, q]) => q > 0).map(([addonId, quantity]) => ({ addonId, quantity })),
        answers: cleanAnswers(terms.questions, draft.answers),
        version: request?.version ?? null,
      })
      clearDraft()
      onSent()
      navigate(`/v/requests?sent=${terms.eventId}`)
    } catch (e) {
      setError(errorText(e))
      if (e instanceof BookingError && e.code === 'answers_missing') setServerFields(e.fields)
      if (e instanceof BookingError && ['booth_held', 'hold_expired', 'booth_taken'].includes(e.code)) reloadHolds()
    } finally {
      setBusy(false)
    }
  }

  const section = 'flex flex-col gap-4 p-5'
  const heading = 'font-display text-2xl text-fg'

  return (
    <div className="flex flex-col gap-6">
      <Link to={back} className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-medium text-fg-muted hover:text-fg">
        <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
        {t('booking.form.backToPlan')}
      </Link>
      <div className="border-b border-line pb-5">
        <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">{plan.event.organizationName}</p>
        <h1 className="mt-1 text-3xl leading-tight text-fg sm:text-4xl">
          {request?.status === 'submitted' ? t('booking.form.editTitle') : t('booking.form.title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">
          {terms.name} · {formatDate(terms.startsOn)}
          {terms.deadline && <> · {t('booking.closes', { date: formatDateTime(terms.deadline) })}</>}
        </p>
      </div>

      {(closed || !editable) && (
        <p role="note" className="rounded-control border border-line bg-muted/60 p-3 text-sm text-fg">
          {!editable ? t('booking.decided') : closed === 'deadline_passed' ? t('booking.errors.deadline_passed') : t('booking.notOpen')}
        </p>
      )}

      <Card id="section-booths" className={section}>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className={heading}>{terms.mode === 'instant' ? t('booking.form.yourBooth') : t('booking.form.booths')}</h2>
          {terms.mode !== 'instant' && <span className="text-sm text-fg-muted tabular-nums">{t('booking.form.ofMax', { count: booths.length, max: terms.maxChoices })}</span>}
        </div>
        {terms.mode !== 'instant' && booths.length > 1 && <p className="text-sm text-fg-muted">{t('booking.form.rankHint')}</p>}
        {booths.length === 0 ? (
          <p className={cn('text-sm', tried ? 'text-danger' : 'text-fg-muted')}>{t('booking.form.noBooths')}</p>
        ) : (
          <ol className="flex flex-col divide-y divide-line rounded-control border border-line">
            {booths.map((b, i) => (
              <li key={b.id} className="flex items-center gap-3 p-3">
                {terms.mode !== 'instant' && (
                  <span className="grid size-8 shrink-0 place-items-center rounded-chip bg-accent/30 text-sm font-semibold tabular-nums text-fg" aria-label={t('booking.choiceN', { n: i + 1 })}>
                    {i + 1}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold tabular-nums text-fg">{b.label}</p>
                  <p className="text-sm tabular-nums text-fg-muted">{b.priceFils !== null ? formatFils(b.priceFils) : t('booking.unpriced')}</p>
                </div>
                {terms.mode !== 'instant' && editable && (
                  <div className="flex shrink-0">
                    <Button variant="ghost" size="icon" disabled={i === 0} aria-label={t('booking.form.moveUp', { label: b.label })} onClick={() => update({ choices: moveChoice(draft.choices, b.id, -1) })}>
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button variant="ghost" size="icon" disabled={i === booths.length - 1} aria-label={t('booking.form.moveDown', { label: b.label })} onClick={() => update({ choices: moveChoice(draft.choices, b.id, 1) })}>
                      <ArrowDown aria-hidden />
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={t('booking.form.removeBooth', { label: b.label })} onClick={() => update({ choices: draft.choices.filter((c) => c !== b.id) })}>
                      <X aria-hidden />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
        {myHold && <HoldTimer heldUntil={myHold.heldUntil} onExpire={onExpire} />}
        {terms.mode === 'instant' && booths.length > 0 && !myHold && (
          <p className="text-sm text-fg-muted">{t('booking.hold.none')}</p>
        )}
        {editable && !closed && (terms.mode !== 'instant' || booths.length === 0) && booths.length < terms.maxChoices && (
          <Link to={back} className={buttonVariants({ variant: 'secondary', className: 'w-full sm:w-fit' })}>
            {booths.length ? t('booking.form.addMore') : t('booking.form.pickOnMap')}
          </Link>
        )}
      </Card>

      {terms.addons.length > 0 && (
        <Card className={section}>
          <div>
            <h2 className={heading}>{t('booking.form.addons')}</h2>
            <p className="mt-1 text-sm text-fg-muted">{t('booking.form.addonsHint')}</p>
          </div>
          <ul className="flex flex-col divide-y divide-line rounded-control border border-line">
            {terms.addons.map((a) => {
              const qty = draft.addons[a.id] ?? 0
              const max = Math.min(MAX_ADDON_QTY, a.left ?? MAX_ADDON_QTY)
              const set = (n: number) => update({ addons: { ...draft.addons, [a.id]: Math.max(0, Math.min(max, n)) } })
              return (
                <li key={a.id} className="flex items-center gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-fg">{a.name}</p>
                    <p className="text-sm tabular-nums text-fg-muted">
                      {formatFils(a.priceFils)}
                      {a.left !== null && <> · {a.left === 0 ? t('booking.form.soldOut') : t('booking.form.left', { count: a.left })}</>}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center" role="group" aria-label={a.name}>
                    <Button variant="ghost" size="icon" disabled={!editable || qty === 0} aria-label={t('booking.form.less', { name: a.name })} onClick={() => set(qty - 1)}>
                      <Minus aria-hidden />
                    </Button>
                    <span className="w-8 text-center font-semibold tabular-nums text-fg" aria-live="polite">{qty}</span>
                    <Button variant="ghost" size="icon" disabled={!editable || qty >= max} aria-label={t('booking.form.more', { name: a.name })} onClick={() => set(qty + 1)}>
                      <Plus aria-hidden />
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      )}

      {terms.questions.length > 0 && (
        <Card id="section-questions" className={section}>
          <h2 className={heading}>{t('booking.form.questions')}</h2>
          {terms.questions.map((q) => (
            <QuestionField
              key={q.id} q={q} value={draft.answers[q.id]} disabled={!editable}
              error={tried && badAnswers.has(q.id) ? t(q.required && (draft.answers[q.id] === undefined || draft.answers[q.id] === '') ? 'booking.form.required' : 'booking.form.invalid') : null}
              onChange={(v) => update({ answers: { ...draft.answers, [q.id]: v } })}
            />
          ))}
        </Card>
      )}

      {terms.requiredDocuments.length > 0 && (
        <Card id="section-documents" className={section}>
          <div>
            <h2 className={heading}>{t('booking.form.documents')}</h2>
            <p className="mt-1 text-sm text-fg-muted">
              {t('booking.form.documentsHint', { list: terms.requiredDocuments.map((d) => docLabel(t, d)).join(', '), date: formatDate(terms.startsOn) })}
            </p>
          </div>
          {missingDocs.length === 0 ? (
            <p className="flex items-center gap-2 text-sm font-medium text-fg">
              <CheckCircle2 aria-hidden className="size-4 text-success" />
              {t('booking.form.documentsReady')}
            </p>
          ) : (
            <p className={cn('text-sm', tried ? 'text-danger' : 'text-fg')} role={tried ? 'alert' : undefined}>
              {t('booking.form.documentsMissing', { list: missingDocs.map((d) => docLabel(t, d)).join(', ') })}
            </p>
          )}
          {editable && <DocumentsEditor docs={docs} onChange={onDocs} required={terms.requiredDocuments} />}
        </Card>
      )}

      <Card className={section}>
        <h2 className={heading}>{t('booking.form.summary')}</h2>
        {est ? (
          <>
            <p className="text-sm text-fg-muted">{t('booking.form.estimateHint', { label: booths[0]!.label })}</p>
            <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
              <dt className="text-fg-muted">{t('booking.form.booth', { label: booths[0]!.label })}</dt>
              <dd className="text-end tabular-nums text-fg">{formatFils(est.boothFils)}</dd>
              {est.addonsFils > 0 && (
                <>
                  <dt className="text-fg-muted">{t('booking.form.addons')}</dt>
                  <dd className="text-end tabular-nums text-fg">{formatFils(est.addonsFils)}</dd>
                </>
              )}
              {terms.vatEnabled && (
                <>
                  <dt className="text-fg-muted">{t('plan.panel.vat', { rate: terms.vatRateBp / 100 })}</dt>
                  <dd className="text-end tabular-nums text-fg">{formatFils(est.vatFils)}</dd>
                </>
              )}
              <dt className="border-t border-line pt-1.5 font-medium text-fg">{t('plan.panel.total')}</dt>
              <dd className="border-t border-line pt-1.5 text-end font-semibold tabular-nums text-fg">{formatFils(est.totalFils)}</dd>
              {terms.depositPct > 0 && terms.depositPct < 100 && (
                <>
                  <dt className="text-fg-muted">{t('booking.form.deposit', { pct: terms.depositPct })}</dt>
                  <dd className="text-end tabular-nums text-fg">{formatFils(est.depositFils)}</dd>
                </>
              )}
            </dl>
          </>
        ) : (
          <p className="text-sm text-fg-muted">{t('booking.form.noEstimate')}</p>
        )}
        <p className="text-sm leading-relaxed text-fg-muted">{terms.mode === 'instant' ? t('booking.form.nextInstant') : t('booking.form.nextCurated')}</p>
        {terms.refundPolicy && (
          <details className="text-sm text-fg-muted">
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium text-fg">{t('booking.form.refund')}</summary>
            <p className="whitespace-pre-line leading-relaxed">{terms.refundPolicy}</p>
          </details>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        {editable && !closed && (
          <Button variant="accent" className="w-full sm:w-fit" disabled={busy} onClick={send}>
            {busy ? `${t('booking.form.sending')}…` : request?.status === 'submitted' ? t('booking.form.update') : terms.mode === 'instant' ? t('booking.form.book') : t('booking.form.send')}
          </Button>
        )}
      </Card>
    </div>
  )
}

function QuestionField({ q, value, error, disabled, onChange }: { q: Question; value: string | boolean | undefined; error: string | null; disabled: boolean; onChange: (v: string | boolean) => void }) {
  const { t } = useTranslation()
  const label = q.required ? q.label : `${q.label} ${t('booking.form.optional')}`
  const id = `q-${q.id}`
  if (q.kind === 'yes_no') {
    return (
      <div className="flex flex-col gap-2">
        <Segmented
          label={label}
          value={value === true ? 'yes' : value === false ? 'no' : ('' as 'yes')}
          options={[{ value: 'yes', label: t('booking.form.yes') }, { value: 'no', label: t('booking.form.no') }]}
          onChange={(v) => !disabled && onChange(v === 'yes')}
        />
        <span className="order-first text-sm font-medium text-fg">{label}</span>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    )
  }
  return (
    <Field id={id} label={label} error={error}>
      {(aria) =>
        q.kind === 'choice' ? (
          <Select {...aria} value={typeof value === 'string' ? value : ''} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
            <option value="">{t('booking.form.choose')}</option>
            {(q.options ?? []).map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </Select>
        ) : q.kind === 'long' ? (
          <Textarea {...aria} value={typeof value === 'string' ? value : ''} disabled={disabled} maxLength={2000} rows={4} onChange={(e) => onChange(e.target.value)} />
        ) : (
          <Input {...aria} value={typeof value === 'string' ? value : ''} disabled={disabled} maxLength={200} onChange={(e) => onChange(e.target.value)} />
        )
      }
    </Field>
  )
}

/* ───────────────────────── My requests ───────────────────────── */

export function MyRequestsPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const sent = params.get('sent')
  const [list, reload] = useMyRequests()
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('vendor.nav.requests')} />
      {sent && list.status === 'ready' && list.data.some((r) => r.eventId === sent) && (
        <p role="status" className="flex items-center gap-2 rounded-control border border-success/50 bg-success/10 p-3 text-sm text-fg">
          <CheckCircle2 aria-hidden className="size-4 shrink-0 text-success" />
          {t('booking.sent')}
        </p>
      )}
      {list.status === 'loading' ? (
        <Loading />
      ) : list.status === 'error' ? (
        <ErrorNote />
      ) : list.data.filter((r) => r.status !== 'draft').length === 0 ? (
        <EmptyState
          title={t('booking.list.emptyTitle')}
          body={t('booking.list.emptyBody')}
          action={<Link to="/v" className={buttonVariants()}>{t('booking.list.browse')}</Link>}
        />
      ) : (
        <ul className="flex flex-col gap-4">
          {list.data.filter((r) => r.status !== 'draft').map((r) => (
            <li key={r.id}>
              <RequestCard r={r} onChanged={reload} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function RequestCard({ r, onChanged }: { r: MyRequest; onChanged: () => void }) {
  const { t } = useTranslation()
  const source = useBookingSource()
  const errorText = useErrorText()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const open = !closedReason({ status: 'open', deadline: r.deadline })
  const canEdit = open && (r.status === 'submitted' || r.status === 'withdrawn')
  const canWithdraw = r.status === 'submitted'

  const withdraw = async () => {
    setBusy(true)
    setError(null)
    try {
      await source.withdraw(r.id)
      setConfirming(false)
      onChanged()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-2xl leading-tight text-fg">{r.eventName}</h2>
          <p className="mt-1 text-sm text-fg-muted">
            {formatDate(r.startsOn)}
            {r.submittedAt && <> · {t('booking.list.sentOn', { date: formatDate(r.submittedAt) })}</>}
          </p>
        </div>
        <StatusChip status={r.status} />
      </div>
      <Tracker status={r.status} />
      <p className="text-sm text-fg-muted">{t(`booking.list.explain.${r.status}`)}</p>
      {r.status === 'declined' && r.declineReason && (
        <p className="rounded-control border border-line bg-muted/40 p-3 text-sm text-fg">
          <span className="font-medium">{t('booking.list.reason')}</span> {r.declineReason}
        </p>
      )}
      <ol className="flex flex-wrap gap-2">
        {r.choices.map((c) => (
          <li
            key={c.boothId}
            className={cn(
              'flex min-h-11 items-center gap-2 rounded-control border px-3 text-sm',
              c.state === 'awarded' ? 'border-success/50 bg-success/10' : c.state === 'passed' ? 'border-line text-fg-muted line-through' : 'border-line',
            )}
          >
            {r.choices.length > 1 && <span className="text-xs text-fg-muted tabular-nums">{c.rank}.</span>}
            <span className="font-semibold tabular-nums text-fg">{c.label}</span>
            {c.priceFils !== null && <span className="tabular-nums text-fg-muted">{formatFils(c.priceFils)}</span>}
          </li>
        ))}
      </ol>
      {r.choices
        .filter((c) => c.state === 'awarded')
        .map((c) => (
          <Link key={c.boothId} to={designPath(r.orgSlug, r.slug, c.label)} className={buttonVariants({ variant: 'primary', className: 'w-full sm:w-fit' })}>
            <Box aria-hidden />
            {t('designer.designBooth', { label: c.label })}
          </Link>
        ))}
      {r.deadline && canEdit && <p className="text-xs text-fg-muted">{t('booking.list.editUntil', { date: formatDateTime(r.deadline) })}</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {confirming ? (
        <div role="alertdialog" aria-labelledby={`wd-${r.id}`} className="flex flex-col gap-3 rounded-control border border-danger/40 bg-danger/5 p-4">
          <p id={`wd-${r.id}`} className="text-sm font-medium text-fg">{t('booking.list.withdrawConfirm', { event: r.eventName })}</p>
          <p className="text-sm text-fg-muted">{t('booking.list.withdrawHint')}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={busy} onClick={withdraw}>{t('booking.list.withdrawYes')}</Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>{t('booking.list.keep')}</Button>
          </div>
        </div>
      ) : (
        (canEdit || canWithdraw) && (
          <div className="flex flex-wrap gap-2">
            {canEdit && (
              <Link to={requestPath(r.orgSlug, r.slug)} className={buttonVariants({ variant: r.status === 'withdrawn' ? 'primary' : 'secondary' })}>
                {r.status === 'withdrawn' ? t('booking.list.resend') : t('booking.list.edit')}
              </Link>
            )}
            <Link to={planPath(r.orgSlug, r.slug)} className={buttonVariants({ variant: 'ghost' })}>{t('booking.list.viewPlan')}</Link>
            {canWithdraw && <Button variant="ghost" onClick={() => setConfirming(true)}>{t('booking.list.withdraw')}</Button>}
          </div>
        )
      )}
    </Card>
  )
}

/* ───────────────────────── Invite link ───────────────────────── */

export function InvitePage() {
  const { t } = useTranslation()
  const { token = '' } = useParams()
  const source = useBookingSource()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    source.acceptInvite(token).then(
      (r) => live && navigate(planPath(r.orgSlug, r.slug), { replace: true }),
      (e: unknown) => live && setError(errorText(e)),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, token])
  return error ? (
    <EmptyState title={t('booking.invite.failed')} body={error} action={<Link to="/v" className={buttonVariants()}>{t('booking.list.browse')}</Link>} />
  ) : (
    <Loading />
  )
}
