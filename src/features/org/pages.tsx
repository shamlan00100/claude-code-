import { useTranslation } from 'react-i18next'
import { Placeholder } from '@/components/layout/Placeholder'

export function OrgFloorPlansPage() {
  const { t } = useTranslation()
  return <Placeholder area="org" title={t('org.nav.floorPlans')} milestone="M3" />
}
export function OrgAwardDeskPage() {
  const { t } = useTranslation()
  return <Placeholder area="org" title={t('org.nav.awardDesk')} milestone="M7" />
}
export function OrgInvoicesPage() {
  const { t } = useTranslation()
  return <Placeholder area="org" title={t('org.nav.invoices')} milestone="M8" />
}
export function OrgSettingsPage() {
  const { t } = useTranslation()
  return <Placeholder area="org" title={t('org.nav.settings')} milestone="M4" />
}
