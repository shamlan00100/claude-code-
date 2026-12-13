import { useTranslation } from 'react-i18next'
import { Placeholder } from '@/components/layout/Placeholder'

export function VendorRequestsPage() {
  const { t } = useTranslation()
  return <Placeholder area="vendor" title={t('vendor.nav.requests')} milestone="M6" />
}
export function VendorInvoicesPage() {
  const { t } = useTranslation()
  return <Placeholder area="vendor" title={t('vendor.nav.invoices')} milestone="M8" />
}
