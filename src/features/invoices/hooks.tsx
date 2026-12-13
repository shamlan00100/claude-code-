import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { supabase } from '@/lib/supabase'
import { IS_PREVIEW } from '@/features/auth/adapters'
import { demoInvoiceSource } from './demo-source'
import type { InvoiceSource } from './source'
import { supabaseInvoiceSource } from './supabase-source'
import { InvoiceError, type Invoice, type OrgSettings } from './types'

export const defaultInvoiceSource: InvoiceSource = supabase && !IS_PREVIEW ? supabaseInvoiceSource(supabase) : demoInvoiceSource
export const InvoiceSourceContext = createContext<InvoiceSource>(defaultInvoiceSource)
export const useInvoiceSource = () => useContext(InvoiceSourceContext)

export type Loaded<T> = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T }

function useLoad<T>(run: (s: InvoiceSource) => Promise<T>, key: string): [Loaded<T>, () => void] {
  const source = useInvoiceSource()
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
  const value: Loaded<T> = state && (state.id === id || state.id.startsWith(`${key}#`)) ? state.value : { status: 'loading' }
  return [value, reload]
}

export const useOrgInvoices = () => useLoad<Invoice[]>((s) => s.orgInvoices(), 'org-invoices')
export const useMyInvoices = () => useLoad<Invoice[]>((s) => s.myInvoices(), 'my-invoices')
export const useInvoice = (id: string) => useLoad<Invoice | null>((s) => s.invoice(id), `invoice:${id}`)
export const useOrgSettings = () => useLoad<OrgSettings | null>((s) => s.orgSettings(), 'org-settings')

/** A refusal in words: the translated code, else the message from the database. */
export function useInvoiceErrorText() {
  const { t } = useTranslation()
  return (e: unknown) => {
    if (e instanceof InvoiceError && e.code !== 'unknown') return t(`invoices.errors.${e.code}`)
    return e instanceof Error && e.message ? e.message : t('invoices.errors.unknown')
  }
}
