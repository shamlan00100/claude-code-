import type { DocumentInput, FileKind, ProfileInput, VendorDocument, VendorProfile } from './types'

/** Where the signed-in vendor's profile, files and documents live. Supabase in production; the demo store in the preview. */
export interface VendorSource {
  /** The signed-in user's vendor profile, or null before sign-up. */
  myProfile(): Promise<VendorProfile | null>
  /** Creates the profile on first save, then updates it. */
  saveProfile(input: ProfileInput): Promise<VendorProfile>
  /** Stores the logo: the original file and the fascia cut-out. */
  saveLogo(original: File, cutout: Blob, auto: boolean): Promise<VendorProfile>
  removeLogo(): Promise<VendorProfile>
  saveColours(colours: string[]): Promise<VendorProfile>
  addPhoto(photo: Blob, name: string): Promise<VendorProfile>
  removePhoto(path: string): Promise<VendorProfile>
  finishOnboarding(): Promise<VendorProfile>
  documents(): Promise<VendorDocument[]>
  /** Adds a document, or changes one (a new file or expiry date clears the organizer's check). */
  saveDocument(input: DocumentInput): Promise<VendorDocument>
  removeDocument(id: string): Promise<void>
}

/** "<vendor>/<kind>/<time>-<safe name>" — unique, so links never show a cached older file. */
export function filePath(vendorId: string, kind: FileKind, name: string, now = Date.now()): string {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : ''
  const base = (dot > 0 ? name.slice(0, dot) : name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'file'
  return `${vendorId}/${kind}/${now.toString(36)}-${base}${ext ? `.${ext}` : ''}`
}
