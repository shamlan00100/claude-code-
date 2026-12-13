import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { supabase } from '@/lib/supabase'
import { IS_PREVIEW } from '@/features/auth/adapters'
import { demoAwardDeskSource } from './demo-source'
import type { AwardDeskSource } from './source'
import { supabaseAwardDeskSource } from './supabase-source'
import { AwardError, type DeskData, type DeskEventSummary } from './types'

export const defaultAwardDeskSource: AwardDeskSource = supabase && !IS_PREVIEW ? supabaseAwardDeskSource(supabase) : demoAwardDeskSource
export const AwardDeskSourceContext = createContext<AwardDeskSource>(defaultAwardDeskSource)
export const useAwardDeskSource = () => useContext(AwardDeskSourceContext)

export type Loaded<T> = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T }

function useLoad<T>(run: (s: AwardDeskSource) => Promise<T>, key: string): [Loaded<T>, () => void] {
  const source = useAwardDeskSource()
  const [tick, setTick] = useState(0)
  const [state, setState] = useState<{ id: string; value: Loaded<T> } | null>(null)
  const id = `${key}#${tick}`
  useEffect(() => {
    let live = true
    run(source).then(
      (data) => live && setState({ id, value: { status: 'ready', data } }),
      (e: unknown) => live && setState({ id, value: { status: 'error', error: e instanceof Error ? e : new Error(String(e)) } }),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, id])
  const reload = useCallback(() => setTick((n) => n + 1), [])
  // Keep the last value while reloading the same key, so the desk does not flash.
  const value: Loaded<T> = state && (state.id === id || state.id.startsWith(`${key}#`)) ? state.value : { status: 'loading' }
  return [value, reload]
}

export const useDeskEvents = () => useLoad<DeskEventSummary[]>((s) => s.events(), 'desk-events')
export const useDesk = (eventId: string) => useLoad<DeskData | null>((s) => s.desk(eventId), `desk:${eventId}`)

/** A refusal in words: the translated code, else the message from the database. */
export function useAwardErrorText() {
  const { t } = useTranslation()
  return (e: unknown) => {
    if (e instanceof AwardError && e.code !== 'unknown') return t(`desk.errors.${e.code}`)
    return e instanceof Error && e.message ? e.message : t('desk.errors.unknown')
  }
}
