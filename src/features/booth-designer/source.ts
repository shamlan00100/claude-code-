/** Where a vendor's booth designs live: Supabase (booth_designs) or, in the preview, this browser. */
import { parseConfig, type DesignConfig } from './model'

export interface SavedDesign {
  id: string
  boothId: string
  name: string
  config: DesignConfig
  /** Counts saves; a save sends the version it started from. */
  version: number
  updatedAt: string
}

export interface DesignInput {
  id: string | null
  boothId: string
  eventId: string
  name: string
  config: DesignConfig
  version: number | null
}

export type DesignErrorCode = 'stale' | 'invalid' | 'event_not_open' | 'unknown'
export class DesignError extends Error {
  constructor(public code: DesignErrorCode, message: string = code) {
    super(message)
  }
}

export interface DesignSource {
  /** The vendor's design for this booth, or null. A stored config that fails the schema is reported as 'invalid'. */
  get(boothId: string): Promise<SavedDesign | null>
  save(input: DesignInput): Promise<SavedDesign>
}

// ───────────── Demo: one design per booth, in localStorage ─────────────

const KEY = 'souqos.demo.designs.v1'
type Store = Record<string, SavedDesign>
const read = (): Store => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Store
  } catch {
    return {}
  }
}

export const demoDesignSource: DesignSource = {
  async get(boothId) {
    const d = read()[boothId]
    if (!d) return null
    const config = parseConfig(d.config)
    if (!config) throw new DesignError('invalid')
    return { ...d, config }
  },
  async save(input) {
    const store = read()
    const cur = store[input.boothId]
    if ((cur?.version ?? null) !== input.version) throw new DesignError('stale')
    if (!parseConfig(input.config)) throw new DesignError('invalid')
    const saved: SavedDesign = {
      id: cur?.id ?? `demo-design-${input.boothId}`,
      boothId: input.boothId,
      name: input.name,
      config: input.config,
      version: (cur?.version ?? 0) + 1,
      updatedAt: new Date().toISOString(),
    }
    localStorage.setItem(KEY, JSON.stringify({ ...store, [input.boothId]: saved }))
    return saved
  },
}
