import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { IS_PREVIEW } from '@/features/auth/adapters'
import { demoDesignSource, type DesignSource, type SavedDesign } from './source'
import { supabaseDesignSource } from './supabase-source'

export const defaultDesignSource: DesignSource = supabase && !IS_PREVIEW ? supabaseDesignSource(supabase) : demoDesignSource
export const DesignSourceContext = createContext<DesignSource>(defaultDesignSource)
export const useDesignSource = () => useContext(DesignSourceContext)

export type LoadedDesign = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: SavedDesign | null }

/** The vendor's saved design for a booth (null when there is none yet). */
export function useSavedDesign(boothId: string | null): LoadedDesign {
  const source = useDesignSource()
  const [state, setState] = useState<{ key: string; value: LoadedDesign } | null>(null)
  const key = boothId ?? ''
  useEffect(() => {
    if (!boothId) return
    let live = true
    source.get(boothId).then(
      (data) => live && setState({ key: boothId, value: { status: 'ready', data } }),
      (e: unknown) => live && setState({ key: boothId, value: { status: 'error', error: e instanceof Error ? e : new Error(String(e)) } }),
    )
    return () => {
      live = false
    }
  }, [source, boothId])
  return state && state.key === key ? state.value : { status: 'loading' }
}
