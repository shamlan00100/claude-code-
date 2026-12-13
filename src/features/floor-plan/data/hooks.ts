import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { IS_PREVIEW } from '@/features/auth/adapters'
import type { EventSummary, PlanData, Viewer } from '../types'
import { demoSource } from './demo'
import type { PlanKey, PlanSource } from './source'
import { supabaseSource } from './supabase-source'

/** Supabase when configured; otherwise (preview, backend-less dev) the seed snapshot. */
export const defaultSource: PlanSource = supabase && !IS_PREVIEW ? supabaseSource(supabase) : demoSource

export const PlanSourceContext = createContext<PlanSource>(defaultSource)
export const usePlanSource = () => useContext(PlanSourceContext)

type Async<T> = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T }

/** Runs `run` whenever `key` (or the source) changes; stale results are ignored. */
function useAsync<T>(run: () => Promise<T>, source: PlanSource, key: string): Async<T> {
  const [state, setState] = useState<{ source: PlanSource; key: string; value: Async<T> } | null>(null)
  useEffect(() => {
    let live = true
    run().then(
      (data) => live && setState({ source, key, value: { status: 'ready', data } }),
      (error: unknown) =>
        live && setState({ source, key, value: { status: 'error', error: error instanceof Error ? error : new Error(String(error)) } }),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, key])
  return state && state.key === key && state.source === source ? state.value : { status: 'loading' }
}

export function useEvents(viewer: Viewer) {
  const source = usePlanSource()
  return useAsync<EventSummary[]>(() => source.listEvents(viewer), source, viewer)
}

export function usePlan(key: PlanKey, viewer: Viewer) {
  const source = usePlanSource()
  const k = key.by === 'id' ? key.id : `${key.orgSlug}/${key.slug}`
  return useAsync<PlanData | null>(() => source.getPlan(key, viewer), source, `${viewer}:${k}`)
}

export function useMyCategory(viewer: Viewer) {
  const source = usePlanSource()
  const s = useAsync<string | null>(() => (viewer === 'vendor' ? source.myCategory() : Promise.resolve(null)), source, viewer)
  return s.status === 'ready' ? s.data : null
}
