import { useTranslation } from 'react-i18next'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { buttonVariants } from '@/components/ui/button'
import { EmptyState } from '@/components/layout/EmptyState'
import { Wordmark } from '@/components/layout/Wordmark'
import { formatDate, formatDateTime } from '@/lib/dates'
import { usePlan } from '@/features/floor-plan/data/hooks'
import { FloorPlanView } from '@/features/floor-plan/FloorPlanView'

/** The link organizers share: the event and its floor plan, readable without signing in. */
export function PublicEventPage() {
  const { t } = useTranslation()
  const { org = '', event = '' } = useParams()
  const plan = usePlan({ by: 'slug', orgSlug: org, slug: event }, 'vendor')
  const [params] = useSearchParams()
  const invite = params.get('invite')
  // Invite-only events are hidden until the vendor opens the invite while signed in.
  const apply = invite ? `/v/invite/${encodeURIComponent(invite)}` : `/v/events/${org}/${event}`
  return (
    <div className="min-h-dvh">
      <header className="bg-bar text-on-bar">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-5">
          <Wordmark tone="onInk" />
          <Link to={apply} className={buttonVariants({ variant: 'accent' })}>
            {t('publicEvent.apply')}
          </Link>
        </div>
      </header>
      <main id="main" className="mx-auto flex max-w-5xl flex-col gap-6 px-5 py-8">
        {plan.status === 'loading' && <p role="status" className="py-16 text-center text-sm text-fg-muted">{t('common.loading')}…</p>}
        {(plan.status === 'error' || (plan.status === 'ready' && !plan.data)) && (
          invite ? (
            <EmptyState
              title={t('publicEvent.inviteTitle')}
              body={t('publicEvent.inviteBody')}
              action={<Link to={apply} className={buttonVariants()}>{t('publicEvent.inviteOpen')}</Link>}
            />
          ) : (
            <EmptyState title={t('publicEvent.notFound')} body={t('publicEvent.notFoundBody')} />
          )
        )}
        {plan.status === 'ready' && plan.data && (
          <>
            <div className="flex flex-col gap-2 border-b border-line pb-6">
              <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">{t('publicEvent.by', { org: plan.data.event.organizationName })}</p>
              <h1 className="text-3xl leading-tight text-fg sm:text-5xl">{plan.data.event.name}</h1>
              <p className="text-sm text-fg-muted">
                {plan.data.event.venueName} · {formatDate(plan.data.event.startsOn, 'en-GB', { year: undefined })} – {formatDate(plan.data.event.endsOn)}
              </p>
              {plan.data.event.applicationDeadline && (
                <p className="text-sm text-fg">{t('publicEvent.deadline', { date: formatDateTime(plan.data.event.applicationDeadline) })}</p>
              )}
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <Link to={apply} className={buttonVariants()}>
                  {t('publicEvent.apply')}
                </Link>
                <p className="text-sm text-fg-muted">{t('publicEvent.signInToApply')}</p>
              </div>
            </div>
            <FloorPlanView plan={plan.data} viewer="vendor" myCategory={null} />
          </>
        )}
      </main>
    </div>
  )
}
