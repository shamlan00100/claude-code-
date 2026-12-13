import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { supabase } from '@/lib/supabase'
import { IS_PREVIEW } from '@/features/auth/adapters'
import { useAuth } from '@/features/auth/auth-context'
import { demoVendorSource } from './demo-source'
import type { VendorSource } from './source'
import { supabaseVendorSource } from './supabase-source'
import type { VendorDocument, VendorProfile } from './types'

export const defaultVendorSource: VendorSource = supabase && !IS_PREVIEW ? supabaseVendorSource(supabase) : demoVendorSource
export const VendorSourceContext = createContext<VendorSource>(defaultVendorSource)
export const useVendorSource = () => useContext(VendorSourceContext)

type ProfileState = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; profile: VendorProfile | null }
type Ctx = { state: ProfileState; setProfile: (p: VendorProfile) => void; reload: () => void }
const VendorProfileContext = createContext<Ctx | null>(null)

/** Loads the signed-in vendor's profile once for the whole vendor area. */
export function VendorProfileProvider({ children }: { children: ReactNode }) {
  const source = useVendorSource()
  const { session } = useAuth()
  const userId = session?.userId ?? null
  const [n, setN] = useState(0)
  const [state, setState] = useState<{ key: string; value: ProfileState } | null>(null)
  const key = `${userId}#${n}`
  useEffect(() => {
    let live = true
    source.myProfile().then(
      (profile) => live && setState({ key, value: { status: 'ready', profile } }),
      (e: unknown) => live && setState({ key, value: { status: 'error', error: e instanceof Error ? e : new Error(String(e)) } }),
    )
    return () => {
      live = false
    }
  }, [source, key])
  const setProfile = useCallback((profile: VendorProfile) => setState({ key, value: { status: 'ready', profile } }), [key])
  const reload = useCallback(() => setN((x) => x + 1), [])
  const value = useMemo<Ctx>(
    () => ({ state: state && state.key === key ? state.value : { status: 'loading' }, setProfile, reload }),
    [state, key, setProfile, reload],
  )
  return <VendorProfileContext.Provider value={value}>{children}</VendorProfileContext.Provider>
}

export function useVendorProfile(): Ctx {
  const ctx = useContext(VendorProfileContext)
  if (!ctx) throw new Error('useVendorProfile needs VendorProfileProvider')
  return ctx
}

/** Sends vendors who have not finished sign-up to /v/welcome, and brings them back afterwards. */
export function RequireVendorProfile({ children }: { children: ReactNode }) {
  const { state, reload } = useVendorProfile()
  const location = useLocation()
  const { t } = useTranslation()
  if (state.status === 'loading') {
    return (
      <div role="status" className="grid min-h-dvh place-items-center text-sm text-fg-muted">
        {t('common.loading')}
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div role="alert" className="grid min-h-dvh place-items-center gap-3 p-6 text-center text-sm text-fg-muted">
        <p>{t('onboarding.errors.load')}</p>
        <button type="button" className="min-h-11 underline underline-offset-4" onClick={reload}>
          {t('onboarding.retry')}
        </button>
      </div>
    )
  }
  if (!state.profile?.onboardedAt) {
    const next = location.pathname + location.search
    return <Navigate to={`/v/welcome?next=${encodeURIComponent(next)}`} replace />
  }
  return <>{children}</>
}

type Async<T> = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T }

export function useVendorDocuments(): [Async<VendorDocument[]>, (docs: VendorDocument[]) => void, () => void] {
  const source = useVendorSource()
  const [n, setN] = useState(0)
  const [state, setState] = useState<{ n: number; value: Async<VendorDocument[]> } | null>(null)
  useEffect(() => {
    let live = true
    source.documents().then(
      (data) => live && setState({ n, value: { status: 'ready', data } }),
      (e: unknown) => live && setState({ n, value: { status: 'error', error: e instanceof Error ? e : new Error(String(e)) } }),
    )
    return () => {
      live = false
    }
  }, [source, n])
  const set = useCallback((data: VendorDocument[]) => setState({ n, value: { status: 'ready', data } }), [n])
  const reload = useCallback(() => setN((x) => x + 1), [])
  return [state && state.n === n ? state.value : { status: 'loading' }, set, reload]
}
