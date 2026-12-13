import { useTranslation } from 'react-i18next'
import { Placeholder } from '@/components/layout/Placeholder'

export function VendorInvoicesPage() {
  const { t } = useTranslation()
  return <Placeholder area="vendor" title={t('vendor.nav.invoices')} milestone="M8" />
}
