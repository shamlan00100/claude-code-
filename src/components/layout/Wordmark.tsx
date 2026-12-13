import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

export function Wordmark({ to = '/' }: { to?: string }) {
  const { t } = useTranslation()
  return (
    <Link to={to} className="inline-flex min-h-11 items-center rounded-control font-display text-2xl font-semibold text-ink">
      {t('brand.name')}
    </Link>
  )
}
