import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export type DB = SupabaseClient<Database>

const preview = import.meta.env.VITE_PREVIEW === 'true'

/** Null when the app runs without a backend configured, and always in the static preview build. */
export const supabase: DB | null =
  url && anonKey && !preview ? createClient<Database>(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } }) : null
