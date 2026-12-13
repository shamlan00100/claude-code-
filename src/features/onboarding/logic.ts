import type { ProfileInput, VendorProfile } from './types'

/** Categories offered at sign-up. Organizers' event categories use the same words. */
export const CATEGORIES = [
  'Food', 'Coffee', 'Sweets', 'Fashion', 'Jewelry', 'Accessories', 'Beauty', 'Perfume', 'Home', 'Crafts', 'Kids', 'Books',
  'Spices', 'Art', 'Wellness', 'Electronics', 'Other',
] as const

export const MAX_COLOURS = 3
export const MAX_PHOTOS = 6
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const LOGO_TYPES = ['image/png', 'image/svg+xml', 'image/jpeg', 'image/webp'] as const
export const DOC_FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'] as const

/** A neutral charcoal for "add your own colour" (the vendor changes it straight away). */
export const NEW_COLOUR = `#${'44'.repeat(3)}`

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i

/** "#ABC", "abc123" → "#aabbcc", "#abc123"; anything else → null. */
export function normaliseHex(input: string): string | null {
  const m = HEX.exec(input.trim())
  if (!m) return null
  const h = m[1]!.toLowerCase()
  return `#${h.length === 3 ? [...h].map((c) => c + c).join('') : h}`
}

/** "@Fig.And.Oud", "instagram.com/fig.and.oud/" → "fig.and.oud"; invalid → null. Empty → "". */
export function normaliseInstagram(input: string): string | null {
  let s = input.trim()
  if (!s) return ''
  s = s.replace(/^https?:\/\//i, '').replace(/^(www\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '').replace(/^@+/, '')
  s = s.toLowerCase()
  return /^[a-z0-9._]{1,30}$/.test(s) ? s : null
}

export type ProfileErrors = Partial<Record<'businessName' | 'category' | 'instagram' | 'description', 'required' | 'invalid' | 'tooLong'>>

export function profileErrors(p: ProfileInput): ProfileErrors {
  const e: ProfileErrors = {}
  if (!p.businessName.trim()) e.businessName = 'required'
  else if (p.businessName.trim().length > 80) e.businessName = 'tooLong'
  if (!p.category.trim()) e.category = 'required'
  if (p.instagram && normaliseInstagram(p.instagram) === null) e.instagram = 'invalid'
  if (p.description && p.description.length > 600) e.description = 'tooLong'
  return e
}

export type DocStatus = 'valid' | 'expiring' | 'expired' | 'noExpiry'

/** Expiring = within 30 days of `today` (both yyyy-mm-dd, Bahrain dates). */
export function docStatus(expiresOn: string | null, today: string): DocStatus {
  if (!expiresOn) return 'noExpiry'
  if (expiresOn < today) return 'expired'
  const days = (Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000
  return days <= 30 ? 'expiring' : 'valid'
}

export type OnboardingStep = 'business' | 'brand' | 'documents'
export const ONBOARDING_STEPS: OnboardingStep[] = ['business', 'brand', 'documents']

/** Where a vendor resumes onboarding. */
export function resumeStep(p: VendorProfile | null): OnboardingStep {
  if (!p) return 'business'
  if (!p.logo && p.brandColours.length === 0) return 'brand'
  return 'documents'
}

/** Only same-site paths are followed after onboarding. */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/v'
}

/** Profile completeness shown on the profile page: name+category, logo, colours, description, a document. */
export function completeness(p: VendorProfile, documents: number): number {
  const parts = [!!p.businessName && !!p.category, !!p.logo, p.brandColours.length > 0, !!p.description, documents > 0]
  return Math.round((parts.filter(Boolean).length / parts.length) * 100)
}
