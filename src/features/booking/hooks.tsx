import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { supabase } from '@/lib/supabase'
import { IS_PREVIEW } from '@/features/auth/adapters'
import { demoBookingSource } from './demo-source'
import { draftFrom, emptyDraft } from './logic'
import type { BookingSource } from './source'
import { supabaseBookingSource } from './supabase-source'
import { BookingError, type BookingTerms, type Hold, type MyRequest, type RequestDraft } from './types'

export const defaultBookingSource: BookingSource = supabase && !IS_PREVIEW ? supabaseBookingSource(supabase) : demoBookingSource
export const BookingSourceContext = createContext<BookingSource>(defaultBookingSource)
export const useBookingSource = () => useContext(BookingSourceContext)

export type Loaded<T> = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T }

/** Load `run` for `key`; `reload()` fetches again. Stale results are ignored. */
function useLoad<T>(run: (s: BookingSource) => Promise<T>, key: string): [Loaded<T>, () => void] {
  const source = useBookingSource()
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
  // Keep showing the last value while reloading the same key, so the screen does not flash.
  const value: Loaded<T> = state && (state.id === id || state.id.startsWith(`${key}#`)) ? state.value : { status: 'loading' }
  return [value, reload]
}

export const useBookingTerms = (eventId: string | null) =>
  useLoad<BookingTerms | null>((s) => (eventId ? s.terms(eventId) : Promise.resolve(null)), `terms:${eventId}`)

export const useMyRequest = (eventId: string | null) =>
  useLoad<MyRequest | null>((s) => (eventId ? s.myRequest(eventId) : Promise.resolve(null)), `request:${eventId}`)

export const useMyRequests = () => useLoad<MyRequest[]>((s) => s.myRequests(), 'requests')

/** Live holds at an instant event, refreshed every 20 seconds. */
export function useHolds(eventId: string | null, enabled: boolean): [Hold[], () => void] {
  const [state, reload] = useLoad<Hold[]>((s) => (eventId && enabled ? s.holds(eventId) : Promise.resolve([])), `holds:${eventId}:${enabled}`)
  useEffect(() => {
    if (!enabled) return
    const t = window.setInterval(reload, 20_000)
    return () => window.clearInterval(t)
  }, [enabled, reload])
  return [state.status === 'ready' ? state.data : [], reload]
}

const draftKey = (eventId: string) => `booths.draft.${eventId}`

function readDraft(eventId: string): RequestDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(eventId))
    return raw ? ({ ...emptyDraft(), ...(JSON.parse(raw) as RequestDraft) }) : null
  } catch {
    return null
  }
}

/**
 * The request being put together, kept in this browser between visits until it is sent.
 * Starts from the saved draft, else from the vendor's current request.
 */
export function useDraft(eventId: string, request: MyRequest | null | undefined): [RequestDraft, (d: RequestDraft) => void, () => void] {
  const [state, setState] = useState<{ eventId: string; draft: RequestDraft } | null>(null)
  const draft = state?.eventId === eventId ? state.draft : (readDraft(eventId) ?? draftFrom(request ?? null))
  const set = useCallback(
    (d: RequestDraft) => {
      setState({ eventId, draft: d })
      try {
        localStorage.setItem(draftKey(eventId), JSON.stringify(d))
      } catch {
        /* storage unavailable: the draft lasts for this page */
      }
    },
    [eventId],
  )
  const clear = useCallback(() => {
    setState(null)
    try {
      localStorage.removeItem(draftKey(eventId))
    } catch {
      /* ignore */
    }
  }, [eventId])
  return [draft, set, clear]
}

/** A person-readable sentence for a booking refusal. */
export function useErrorText() {
  const { t } = useTranslation()
  return (e: unknown) => {
    if (e instanceof BookingError) return t(`booking.errors.${e.code}`, { defaultValue: e.message })
    return t('booking.errors.unknown')
  }
}
