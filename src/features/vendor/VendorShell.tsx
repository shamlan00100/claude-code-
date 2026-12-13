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
      <header className="sticky top-0 z-20 border-b border-line bg-canvas/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-1">
          <Wordmark to="/v" />
          <div className="flex items-center gap-1">
            <RoleSwitch current="v" />
            <Button variant="ghost" size="icon" onClick={() => void signOut()} aria-label={t('common.signOut')}>
              <LogOut aria-hidden />
            </Button>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-4 pt-6 pb-28">
        <Outlet />
      </main>
      <nav
        aria-label={t('roles.vendor')}
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-canvas/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm"
      >
        <ul className="mx-auto grid max-w-3xl grid-cols-4">
          {NAV.map(({ to, key, icon: Icon, ...rest }) => (
            <li key={key}>
              <NavLink
                to={to}
                end={'end' in rest}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-14 flex-col items-center justify-center gap-1 text-xs transition-colors',
                    isActive ? 'font-medium text-fg' : 'text-fg-muted hover:text-fg',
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
