import { NavLink, Outlet } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CalendarDays, ListChecks, Receipt, UserRound, LogOut } from 'lucide-react'
import { Wordmark } from '@/components/layout/Wordmark'
import { RoleSwitch } from '@/components/layout/RoleSwitch'
import { SkipLink } from '@/components/layout/SkipLink'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/auth-context'
import { cn } from '@/lib/utils'

const NAV = [
  { to: '/v', end: true, key: 'events', icon: CalendarDays },
  { to: '/v/requests', key: 'requests', icon: ListChecks },
  { to: '/v/invoices', key: 'invoices', icon: Receipt },
  { to: '/v/profile', key: 'profile', icon: UserRound },
] as const

export function VendorShell() {
  const { t } = useTranslation()
  const { signOut } = useAuth()
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="sticky top-0 z-20 bg-bar print:hidden pt-[env(safe-area-inset-top)] text-on-bar">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-2 px-4">
          <Wordmark to="/v" tone="onInk" />
          <div className="flex items-center gap-1">
            <RoleSwitch current="v" onBar />
            <Button variant="ghost" size="icon" onClick={() => void signOut()} aria-label={t('common.signOut')} className="text-on-bar hover:bg-bar-track">
              <LogOut aria-hidden />
            </Button>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-4 pt-6 pb-28 print:max-w-none print:p-0">
        <Outlet />
      </main>
      <nav
        aria-label={t('roles.vendor')}
        className="print:hidden fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
      >
        <ul className="mx-auto grid max-w-3xl grid-cols-4">
          {NAV.map(({ to, key, icon: Icon, ...rest }) => (
            <li key={key}>
              <NavLink
                to={to}
                end={'end' in rest}
                className={({ isActive }) =>
                  cn(
                    'relative flex min-h-14 flex-col items-center justify-center gap-1 text-xs transition-colors',
                    isActive ? 'font-medium text-fg before:absolute before:inset-x-6 before:top-0 before:h-0.5 before:rounded-chip before:bg-accent' : 'text-fg-muted hover:text-fg',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className={cn('size-5', isActive && 'text-accent-2')} aria-hidden />
                    {t(`vendor.nav.${key}`)}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
