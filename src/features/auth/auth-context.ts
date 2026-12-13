import { createContext, useContext } from 'react'
import type { AppSession, AuthAdapter, Role } from './types'

export interface AuthState {
  adapter: AuthAdapter
  session: AppSession | null
  roles: Role[]
  loading: boolean
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
