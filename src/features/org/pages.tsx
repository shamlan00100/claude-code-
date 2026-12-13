import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader, Placeholder } from '@/components/layout/Placeholder'

export function OrgEventsPage() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t('org.events.title')} />
      <EmptyState
        title={t('org.events.emptyTitle')}
        body={t('org.events.emptyBody')}
        action={
          <Button disabled>
            <Plus aria-hidden />
            {t('org.events.create')}
          </Button>
        }
      />
    </div>
  )
}

export function OrgFloorPlansPage() {
  const { t } = useTranslation()
  return <Placeholder area="org" title={t('org.nav.floorPlans')} milemuted="M3" />
}
export function OrgAwardDeskPage() {
  const { t } = useTranslation()
  return <Placeholder area="org" title={t('org.nav.awardDesk')} milemuted="M7" />
}
export function OrgInvoicesPage() {
  const { t } = useTranslation()
  return <Placeholder area="org" title={t('org.nav.invoices')} milemuted="M8" />
}
export function OrgSettingsPage() {
  const { t } = useTranslation()
  return <Placeholder area="org" title={t('org.nav.settings')} milemuted="M4" />
}
