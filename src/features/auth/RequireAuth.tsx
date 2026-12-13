import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from './auth-context'
import type { Area } from './types'

export function RequireAuth({ area, children }: { area: Area; children: ReactNode }) {
  const { session, loading } = useAuth()
  const location = useLocation()
  const { t } = useTranslation()
  if (loading) {
    return (
      <div role="status" className="grid min-h-dvh place-items-center text-sm text-ink-soft">
        {t('common.loading')}
      </div>
    )
  }
  if (!session) {
    return <Navigate to={`/${area}/sign-in`} replace state={{ from: location.pathname }} />
  }
  return <>{children}</>
}
