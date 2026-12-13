import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { AuthContext } from './auth-context'
import { createAuthAdapter } from './adapters'
import type { AppSession, AuthAdapter, Role } from './types'

export function AuthProvider({ children, adapter: injected }: { children: ReactNode; adapter?: AuthAdapter }) {
  const adapter = useMemo(() => injected ?? createAuthAdapter(), [injected])
  const [session, setSession] = useState<AppSession | null>(null)
  const [roles, setRoles] = useState<Role[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    const apply = async (s: AppSession | null) => {
      const r = s ? await adapter.getRoles(s.userId).catch(() => []) : []
      if (!active) return
      setSession(s)
      setRoles(r)
      setLoading(false)
    }
    void adapter.getSession().then(apply)
    const unsubscribe = adapter.onChange((s) => void apply(s))
    return () => {
      active = false
      unsubscribe()
    }
  }, [adapter])

  const value = useMemo(
    () => ({ adapter, session, roles, loading, signOut: () => adapter.signOut() }),
    [adapter, session, roles, loading],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
