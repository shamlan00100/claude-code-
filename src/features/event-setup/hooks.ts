import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { IS_PREVIEW } from '@/features/auth/adapters'
import { demoSetupSource } from './demo-source'
import type { SetupSource } from './source'
import { supabaseSetupSource } from './supabase-source'
import type { EventSetup, PastEvent, PlanStats } from './types'

export const defaultSetupSource: SetupSource = supabase && !IS_PREVIEW ? supabaseSetupSource(supabase) : demoSetupSource
export const SetupSourceContext = createContext<SetupSource>(defaultSetupSource)
export const useSetupSource = () => useContext(SetupSourceContext)

type Async<T> = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T }

function useLoad<T>(run: () => Promise<T>, key: string): [Async<T>, () => void] {
  const [n, setN] = useState(0)
  const [state, setState] = useState<{ key: string; value: Async<T> } | null>(null)
  const k = `${key}#${n}`
  useEffect(() => {
    let live = true
    run().then(
      (data) => live && setState({ key: k, value: { status: 'ready', data } }),
      (e: unknown) => live && setState({ key: k, value: { status: 'error', error: e instanceof Error ? e : new Error(String(e)) } }),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k])
  const reload = useCallback(() => setN((x) => x + 1), [])
  return [state && state.key === k ? state.value : { status: 'loading' }, reload]
}

export function useSetup(eventId: string) {
  const source = useSetupSource()
  return useLoad<{ setup: EventSetup; plan: PlanStats | null } | null>(() => source.getSetup(eventId), `setup:${eventId}`)
}

export function useMyOrganizations() {
  const source = useSetupSource()
  return useLoad(() => source.myOrganizations(), 'orgs')[0]
}

export function usePastEvents(orgId: string | null) {
  const source = useSetupSource()
  return useLoad<PastEvent[]>(() => (orgId ? source.pastEvents(orgId) : Promise.resolve([])), `past:${orgId}`)[0]
}
