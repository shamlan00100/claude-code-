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
    <div className="min-h-dvh lg:grid lg:grid-cols-[264px_1fr]">
      <SkipLink />
      <aside className="border-b border-line bg-canvas pt-[env(safe-area-inset-top)] lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-b-0 lg:border-e">
        <div className="flex items-center justify-between gap-3 px-5 py-3 lg:px-6 lg:py-6">
          <Wordmark to="/org" />
          <RoleSwitch current="org" className="lg:hidden" />
        </div>
        <nav aria-label={t('roles.organizer')} className="overflow-x-auto px-3 pb-3 lg:flex-1 lg:px-4">
          <ul className="flex gap-1 lg:flex-col">
            {NAV.map(({ to, key, icon: Icon, ...rest }) => (
              <li key={key}>
                <NavLink
                  to={to}
                  end={'end' in rest}
                  className={({ isActive }) =>
                    cn(
                      'flex min-h-11 items-center gap-3 whitespace-nowrap rounded-control px-3 text-sm transition-colors',
                      isActive ? 'bg-muted font-medium text-fg' : 'text-fg-muted hover:bg-muted/50 hover:text-fg',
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
        <div className="hidden flex-col gap-3 border-t border-line p-4 lg:flex">
          <RoleSwitch current="org" className="w-fit" />
          <p className="truncate text-xs text-fg-muted" dir="ltr">
            {session?.email ?? session?.phone}
          </p>
          <Button variant="ghost" onClick={() => void signOut()} className="justify-start px-3">
            <LogOut aria-hidden />
            {t('common.signOut')}
          </Button>
        </div>
      </aside>
      <main id="main" className="mx-auto w-full max-w-6xl px-5 py-8 lg:px-12 lg:py-12">
        <Outlet />
      </main>
    </div>
  )
}
