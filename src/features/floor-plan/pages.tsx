import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight, Info, PencilRuler, Plus, Settings2 } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { formatDate } from '@/lib/dates'
import { Card } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader } from '@/components/layout/Placeholder'
import { useEvents, useMyCategory, usePlan } from './data/hooks'
import type { PlanKey } from './data/source'
import { FloorPlanView } from './FloorPlanView'
import { FloorPlanEditor } from './editor/FloorPlanEditor'
import type { EventSummary, PlanData, Viewer } from './types'

const dateRange = (a: string, b: string) => `${formatDate(a, 'en-GB', { year: undefined })} – ${formatDate(b)}`

export function Loading() {
  const { t } = useTranslation()
  return (
    <p role="status" className="py-16 text-center text-sm text-fg-muted">
      {t('common.loading')}…
    </p>
  )
}

export function ErrorNote() {
  const { t } = useTranslation()
  return <EmptyState title={t('plan.loadFailed')} body="" />
}

function EventCard({ e, to }: { e: EventSummary; to: string }) {
  const { t } = useTranslation()
  return (
    <li>
      <Link to={to} className="group block rounded-card focus-visible:outline-none">
        <Card className="flex items-center gap-4 p-5 transition-shadow group-hover:shadow-raised group-focus-visible:ring-2 group-focus-visible:ring-accent">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-2xl leading-tight text-fg">{e.name}</h2>
            <p className="mt-1 text-sm text-fg-muted">
              {e.venueName} · {dateRange(e.startsOn, e.endsOn)}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Chip tone={e.openCount ? 'success' : 'neutral'}>
                <span className="tabular-nums">{t('plan.boothsOpen', { open: e.openCount, count: e.boothCount })}</span>
              </Chip>
              {e.approximate && <Chip tone="warning">{t('plan.approximate')}</Chip>}
              {e.status === 'draft' && <Chip>{t('setup.status.draft')}</Chip>}
            </div>
          </div>
          <ChevronRight aria-hidden className="size-5 shrink-0 text-fg-muted rtl:rotate-180" />
        </Card>
      </Link>
    </li>
  )
}

function EventList({ viewer }: { viewer: Viewer }) {
  const { t } = useTranslation()
  const events = useEvents(viewer)
  const ns = viewer === 'vendor' ? 'vendor' : 'org'
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <PageHeader title={t(`${ns}.events.title`)} />
          <p className="mt-3 text-sm text-fg-muted">{t(`${ns}.events.subtitle`)}</p>
        </div>
        {viewer === 'org' && (
          <Link to="/org/events/new" className={buttonVariants()}>
            <Plus aria-hidden />
            {t('org.events.create')}
          </Link>
        )}
      </div>
      {events.status === 'loading' && <Loading />}
      {events.status === 'error' && <ErrorNote />}
      {events.status === 'ready' &&
        (events.data.length ? (
          <ul className="flex flex-col gap-3">
            {events.data.map((e) => (
              <EventCard key={e.id} e={e} to={viewer === 'vendor' ? `/v/events/${e.orgSlug}/${e.slug}` : e.status === 'draft' ? `/org/events/${e.id}/setup` : `/org/events/${e.id}/plan`} />
            ))}
          </ul>
        ) : (
          <EmptyState title={t(`${ns}.events.emptyTitle`)} body={t(`${ns}.events.emptyBody`)} />
        ))}
    </div>
  )
}

export const VendorEventsPage = () => <EventList viewer="vendor" />
export const OrgEventsPage = () => <EventList viewer="org" />

/** Every event's floor plan in one place, with a way to view it and a way to edit it. */
export function OrgFloorPlansPage() {
  const { t } = useTranslation()
  const events = useEvents('org')
  return (
    <div className="flex flex-col gap-6">
      <div>
        <PageHeader title={t('org.nav.floorPlans')} />
        <p className="mt-3 text-sm text-fg-muted">{t('org.plans.subtitle')}</p>
      </div>
      {events.status === 'loading' && <Loading />}
      {events.status === 'error' && <ErrorNote />}
      {events.status === 'ready' &&
        (events.data.length ? (
          <ul className="flex flex-col gap-3">
            {events.data.map((e) => (
              <li key={e.id}>
                <Card className="flex flex-wrap items-center gap-4 p-5">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-display text-xl leading-tight text-fg">{e.name}</h2>
                    <p className="mt-1 text-sm text-fg-muted">
                      {e.venueName} · {dateRange(e.startsOn, e.endsOn)}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Chip tone={e.boothCount ? 'neutral' : 'warning'}>
                        <span className="tabular-nums">{e.boothCount ? t('org.plans.booths', { count: e.boothCount }) : t('org.plans.empty')}</span>
                      </Chip>
                      {e.approximate && <Chip tone="warning">{t('plan.approximate')}</Chip>}
                      {e.status === 'draft' && <Chip>{t('setup.status.draft')}</Chip>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {e.boothCount > 0 && (
                      <Link to={`/org/events/${e.id}/plan`} className={buttonVariants({ variant: 'secondary' })}>
                        {t('org.plans.view')}
                      </Link>
                    )}
                    <Link to={`/org/events/${e.id}/plan/edit`} className={buttonVariants()}>
                      {e.boothCount ? t('org.plans.edit') : t('org.plans.draw')}
                    </Link>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title={t('org.events.emptyTitle')} body={t('org.events.emptyBody')} />
        ))}
    </div>
  )
}

function PlanPage({ planKey, viewer, back }: { planKey: PlanKey; viewer: Viewer; back: string }) {
  const { t } = useTranslation()
  const plan = usePlan(planKey, viewer)
  const myCategory = useMyCategory(viewer)
  if (plan.status === 'loading') return <Loading />
  if (plan.status === 'error') return <ErrorNote />
  if (!plan.data) return <EmptyState title={t('plan.notFound')} body="" action={<Link to={back} className="text-sm font-medium text-fg underline">{t('plan.back')}</Link>} />
  const p = plan.data
  return (
    <PlanFrame plan={p} viewer={viewer} back={back}>
      {p.booths.length || viewer === 'vendor' ? (
        <FloorPlanView plan={p} viewer={viewer} myCategory={myCategory} />
      ) : (
        <EmptyState title={t('editor.noLayoutTitle')} body={t('editor.noLayoutBody')} />
      )}
    </PlanFrame>
  )
}

/** Event heading, organizer links and the approximate-plan note, around a plan view. */
export function PlanFrame({ plan: p, viewer, back, notice, children }: { plan: PlanData; viewer: Viewer; back: string; notice?: ReactNode; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link to={back} className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-medium text-fg-muted hover:text-fg">
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t('plan.back')}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">{p.event.organizationName}</p>
            <h1 className="mt-1 text-3xl leading-tight text-fg sm:text-4xl">{p.event.name}</h1>
            <p className="mt-1 text-sm text-fg-muted">
              {p.event.venueName} · {dateRange(p.event.startsOn, p.event.endsOn)} ·{' '}
              <span className="tabular-nums">{t('plan.size', { width: p.floor.width, depth: p.floor.depth })}</span>
            </p>
          </div>
          {viewer === 'org' && (
            <div className="flex flex-wrap gap-2">
              <Link to={`/org/events/${p.event.id}/setup`} className={buttonVariants({ variant: 'secondary' })}>
                <Settings2 aria-hidden />
                {t('org.events.setupLink')}
              </Link>
              <Link to={`/org/events/${p.event.id}/plan/edit`} className={buttonVariants({ variant: p.booths.length ? 'secondary' : 'primary' })}>
                <PencilRuler aria-hidden />
                {p.booths.length ? t('editor.editLayout') : t('editor.drawLayout')}
              </Link>
            </div>
          )}
        </div>
        {p.floor.approximate && (
          <p className="flex gap-2 rounded-control border border-warning/50 bg-warning/10 p-3 text-sm text-fg">
            <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              <span className="font-medium">{t('plan.approximate')}.</span>{' '}
              {t('plan.approximateHint', { area: p.floor.areaSqm ?? Math.round(p.floor.width * p.floor.depth) })}
            </span>
          </p>
        )}
        {notice}
      </div>
      {children}
    </div>
  )
}

export function OrgPlanEditorPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const plan = usePlan({ by: 'id', id }, 'org')
  if (plan.status === 'loading') return <Loading />
  if (plan.status === 'error') return <ErrorNote />
  if (!plan.data) return <EmptyState title={t('plan.notFound')} body="" />
  return <FloorPlanEditor key={plan.data.floor.id} plan={plan.data} />
}

export function OrgEventPlanPage() {
  const { id = '' } = useParams()
  return <PlanPage planKey={{ by: 'id', id }} viewer="org" back="/org" />
}
