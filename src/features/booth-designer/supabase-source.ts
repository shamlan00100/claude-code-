import type { SupabaseClient } from '@supabase/supabase-js'
import { parseConfig } from './model'
import { DesignError, type DesignSource, type SavedDesign } from './source'

type Row = { id: string; booth_id: string | null; name: string; config: unknown; version: number; updated_at: string }

function toDesign(r: Row): SavedDesign {
  const config = parseConfig(r.config)
  if (!config) throw new DesignError('invalid')
  return { id: r.id, boothId: r.booth_id ?? '', name: r.name, config, version: r.version, updatedAt: r.updated_at }
}

const COLS = 'id, booth_id, name, config, version, updated_at'

export function supabaseDesignSource(db: SupabaseClient): DesignSource {
  /** The signed-in user's own vendor: organizers can also read applicants' designs, so filter by owner. */
  const myVendor = async () => {
    const { data: auth } = await db.auth.getUser()
    const { data, error } = await db.from('vendors').select('id').eq('owner_user_id', auth.user?.id ?? '').maybeSingle()
    if (error) throw error
    if (!data) throw new DesignError('unknown', 'No vendor profile')
    return data.id as string
  }
  const fail = (e: { message: string; details?: string | null }): never => {
    if (e.details === 'event_not_open') throw new DesignError('event_not_open')
    if (/booth_designs_config_shape/.test(e.message)) throw new DesignError('invalid')
    throw new DesignError('unknown', e.message)
  }
  return {
    async get(boothId) {
      const vendor = await myVendor()
      const { data, error } = await db.from('booth_designs').select(COLS).eq('vendor_id', vendor).eq('booth_id', boothId).maybeSingle()
      if (error) fail(error)
      return data ? toDesign(data as Row) : null
    },
    async save(input) {
      if (input.id && input.version !== null) {
        const { data, error } = await db
          .from('booth_designs')
          .update({ name: input.name, config: input.config })
          .eq('id', input.id)
          .eq('version', input.version)
          .select(COLS)
          .maybeSingle()
        if (error) fail(error)
        if (!data) throw new DesignError('stale')
        return toDesign(data as Row)
      }
      const vendor = await myVendor()
      const { data, error } = await db
        .from('booth_designs')
        .insert({ vendor_id: vendor, booth_id: input.boothId, event_id: input.eventId, name: input.name, config: input.config })
        .select(COLS)
        .single()
      // Saved from another tab first: the one-per-booth index refuses the second insert.
      if (error && /booth_designs_one_per_booth/.test(error.message)) throw new DesignError('stale')
      if (error) fail(error)
      return toDesign(data as Row)
    },
  }
}
