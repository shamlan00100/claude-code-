import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { SouqosLockup } from '@/components/brand/Logo'
import { cn } from '@/lib/utils'

/** The SOUQOS lockup as a home link. `onInk` for the brand bar. */
export function Wordmark({ to = '/', size = 22, tone = 'auto', className }: { to?: string; size?: number; tone?: 'auto' | 'onInk'; className?: string }) {
  const { t } = useTranslation()
  return (
    <Link to={to} aria-label={t('brand.home')} className={cn('inline-flex min-h-11 items-center rounded-control', className)}>
      <SouqosLockup size={size} tone={tone} />
    </Link>
  )
}
