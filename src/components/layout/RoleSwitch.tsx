import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeftRight } from 'lucide-react'
import { useAuth } from '@/features/auth/auth-context'
import type { Area } from '@/features/auth/types'
import { cn } from '@/lib/utils'

/** Shown only to users who are both an org member and a vendor. */
export function RoleSwitch({ current, className, onBar }: { current: Area; className?: string; onBar?: boolean }) {
  const { t } = useTranslation()
  const { roles } = useAuth()
  if (!(roles.includes('organizer') && roles.includes('vendor'))) return null
  const target = current === 'org' ? { to: '/v', label: t('roles.vendor') } : { to: '/org', label: t('roles.organizer') }
  return (
    <Link
      to={target.to}
      aria-label={`${t('roles.switchLabel')}: ${target.label}`}
      className={cn(
        'inline-flex min-h-11 items-center gap-2 rounded-chip border px-4 text-sm transition-colors',
        onBar ? 'border-bar-track bg-bar-track text-on-bar hover:border-on-bar-muted' : 'border-line bg-surface text-fg hover:bg-muted/60',
        className,
      )}
    >
      <ArrowLeftRight className="size-4" aria-hidden />
      {target.label}
    </Link>
  )
}
