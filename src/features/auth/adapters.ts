import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { AuthNotConfiguredError, type AppSession, type AuthAdapter, type Destination, type Role } from './types'

function toAppSession(s: Session | null): AppSession | null {
  if (!s) return null
  return { userId: s.user.id, phone: s.user.phone ?? null, email: s.user.email ?? null }
}

function supabaseAdapter(client: NonNullable<typeof supabase>): AuthAdapter {
  return {
    name: 'supabase',
    async getSession() {
      const { data } = await client.auth.getSession()
      return toAppSession(data.session)
    },
    onChange(cb) {
      const { data } = client.auth.onAuthStateChange((_e, s) => cb(toAppSession(s)))
      return () => data.subscription.unsubscribe()
    },
    async sendCode(dest: Destination) {
      const { error } =
        dest.kind === 'phone'
          ? await client.auth.signInWithOtp({ phone: dest.phone })
          : await client.auth.signInWithOtp({ email: dest.email, options: { shouldCreateUser: true } })
      if (error) throw error
    },
    async verifyCode(dest: Destination, token: string) {
      const { error } =
        dest.kind === 'phone'
          ? await client.auth.verifyOtp({ phone: dest.phone, token, type: 'sms' })
          : await client.auth.verifyOtp({ email: dest.email, token, type: 'email' })
      if (error) throw error
    },
    async signOut() {
      await client.auth.signOut()
    },
    async getRoles(userId: string) {
      // Tables arrive in M1; until then a missing table simply means "no role".
      const [members, vendors] = await Promise.all([
        client.from('org_members').select('user_id', { count: 'exact', head: true }).eq('user_id', userId),
        client.from('vendors').select('owner_user_id', { count: 'exact', head: true }).eq('owner_user_id', userId),
      ])
      const roles: Role[] = []
      if (!members.error && (members.count ?? 0) > 0) roles.push('organizer')
      if (!vendors.error && (vendors.count ?? 0) > 0) roles.push('vendor')
      return roles
    },
  }
}

/**
 * Local-only stand-in used by `npm run dev` when no Supabase project is configured.
 * Any phone or email works; the code is always 123456. Never included in production builds.
 */
export const DEV_OTP = '123456'
const DEV_KEY = 'booths.dev-session'

/** localStorage when available; an in-memory fallback in sandboxed previews. */
const memory = new Map<string, string>()
const store = {
  get(key: string) {
    try {
      return localStorage.getItem(key)
    } catch {
      return memory.get(key) ?? null
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value)
    } catch {
      memory.set(key, value)
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key)
    } catch {
      memory.delete(key)
    }
  },
}

export const IS_PREVIEW = import.meta.env.VITE_PREVIEW === 'true'

function devAdapter(): AuthAdapter {
  const listeners = new Set<(s: AppSession | null) => void>()
  const read = (): AppSession | null => {
    const raw = store.get(DEV_KEY)
    return raw ? (JSON.parse(raw) as AppSession) : null
  }
  const emit = () => listeners.forEach((l) => l(read()))
  return {
    name: 'dev',
    async getSession() {
      return read()
    },
    onChange(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    async sendCode() {},
    async verifyCode(dest, token) {
      if (token !== DEV_OTP) throw new Error('Invalid code')
      const session: AppSession = {
        userId: `dev-${dest.kind === 'phone' ? dest.phone : dest.email}`,
        phone: dest.kind === 'phone' ? dest.phone : null,
        email: dest.kind === 'email' ? dest.email : null,
      }
      store.set(DEV_KEY, JSON.stringify(session))
      emit()
    },
    async signOut() {
      store.remove(DEV_KEY)
      emit()
    },
    async getRoles() {
      // Dev users hold both roles so the area switch can be exercised.
      return ['organizer', 'vendor']
    },
  }
}

function noneAdapter(): AuthAdapter {
  const fail = async () => {
    throw new AuthNotConfiguredError()
  }
  return {
    name: 'none',
    getSession: async () => null,
    onChange: () => () => {},
    sendCode: fail,
    verifyCode: fail,
    signOut: async () => {},
    getRoles: async () => [],
  }
}

export function createAuthAdapter(): AuthAdapter {
  if (IS_PREVIEW) return devAdapter()
  if (supabase) return supabaseAdapter(supabase)
  if (import.meta.env.DEV) return devAdapter()
  return noneAdapter()
}
