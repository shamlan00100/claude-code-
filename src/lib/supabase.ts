import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export type DB = SupabaseClient<Database>

/** Null when the app runs without a backend configured. */
export const supabase: DB | null =
  url && anonKey ? createClient<Database>(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } }) : null
