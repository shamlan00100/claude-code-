export type Area = 'org' | 'v'
export type Role = 'organizer' | 'vendor'

export type Destination = { kind: 'phone'; phone: string } | { kind: 'email'; email: string }

export interface AppSession {
  userId: string
  phone: string | null
  email: string | null
}

export interface AuthAdapter {
  readonly name: 'supabase' | 'dev' | 'none'
  getSession(): Promise<AppSession | null>
  onChange(cb: (session: AppSession | null) => void): () => void
  sendCode(dest: Destination): Promise<void>
  verifyCode(dest: Destination, token: string): Promise<void>
  signOut(): Promise<void>
  getRoles(userId: string): Promise<Role[]>
}

export class AuthNotConfiguredError extends Error {
  constructor() {
    super('Auth backend not configured')
  }
}
