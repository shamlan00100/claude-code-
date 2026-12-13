import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader, Placeholder } from '@/components/layout/Placeholder'

export function VendorEventsPage() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('vendor.events.title')} />
      <EmptyState title={t('vendor.events.emptyTitle')} body={t('vendor.events.emptyBody')} />
    </div>
  )
}
export function VendorRequestsPage() {
  const { t } = useTranslation()
  return <Placeholder area="vendor" title={t('vendor.nav.requests')} milemuted="M6" />
}
export function VendorInvoicesPage() {
  const { t } = useTranslation()
  return <Placeholder area="vendor" title={t('vendor.nav.invoices')} milemuted="M8" />
}
export function VendorProfilePage() {
  const { t } = useTranslation()
  return <Placeholder area="vendor" title={t('vendor.nav.profile')} milemuted="M5" />
}
