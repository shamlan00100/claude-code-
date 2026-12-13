import { NavLink, Outlet } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CalendarDays, LayoutGrid, Gavel, Receipt, Settings, LogOut } from 'lucide-react'
import { Wordmark } from '@/components/layout/Wordmark'
import { RoleSwitch } from '@/components/layout/RoleSwitch'
import { SkipLink } from '@/components/layout/SkipLink'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/auth-context'
import { cn } from '@/lib/utils'

const NAV = [
  { to: '/org', end: true, key: 'events', icon: CalendarDays },
  { to: '/org/floor-plans', key: 'floorPlans', icon: LayoutGrid },
  { to: '/org/award-desk', key: 'awardDesk', icon: Gavel },
  { to: '/org/invoices', key: 'invoices', icon: Receipt },
  { to: '/org/settings', key: 'settings', icon: Settings },
] as const

export function OrgShell() {
  const { t } = useTranslation()
  const { session, signOut } = useAuth()
  return (
    <div className="min-h-dvh">
      <SkipLink />
      {/* Brand bar: ink in both themes. */}
      <header className="sticky top-0 z-30 bg-bar print:hidden pt-[env(safe-area-inset-top)] text-on-bar">
        <div className="flex h-16 items-center justify-between gap-3 px-5 lg:px-6">
          <Wordmark to="/org" tone="onInk" />
          <div className="flex items-center gap-2">
            <RoleSwitch current="org" onBar />
            <p className="hidden max-w-56 truncate text-xs text-on-bar-muted lg:block" dir="ltr">
              {session?.email ?? session?.phone}
            </p>
            <Button variant="ghost" size="icon" onClick={() => void signOut()} aria-label={t('common.signOut')} className="text-on-bar hover:bg-bar-track">
              <LogOut aria-hidden />
            </Button>
          </div>
        </div>
      </header>
      <div className="lg:grid lg:grid-cols-[248px_minmax(0,1fr)] print:block">
        <aside className="border-b border-line bg-surface print:hidden lg:sticky lg:top-16 lg:h-[calc(100dvh-4rem)] lg:border-e lg:border-b-0">
          <nav aria-label={t('roles.organizer')} className="overflow-x-auto px-3 py-2 lg:px-3 lg:py-5">
            <ul className="flex gap-1 lg:flex-col">
              {NAV.map(({ to, key, icon: Icon, ...rest }) => (
                <li key={key}>
                  <NavLink
                    to={to}
                    end={'end' in rest}
                    className={({ isActive }) =>
                      cn(
                        'relative flex min-h-11 items-center gap-3 whitespace-nowrap rounded-control px-3 text-sm transition-colors',
                        isActive
                          ? 'bg-muted font-medium text-fg after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-chip after:bg-accent lg:after:inset-x-auto lg:after:inset-y-2.5 lg:after:start-0 lg:after:h-auto lg:after:w-0.5'
                          : 'text-fg-muted hover:bg-muted/60 hover:text-fg',
                      )
                    }
                  >
                    <Icon className="size-4" aria-hidden />
                    {t(`org.nav.${key}`)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
        <main id="main" className="mx-auto w-full max-w-6xl px-5 py-8 lg:px-12 lg:py-12 print:max-w-none print:p-0">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
