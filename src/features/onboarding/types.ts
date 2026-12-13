/** A file in the vendor's private folder, with a short-lived link to show it. */
export type StoredFile = { path: string; url: string | null; name?: string | null }

export type VendorProfile = {
  id: string
  businessName: string
  category: string
  contactName: string | null
  description: string | null
  instagram: string | null
  crNumber: string | null
  /** The vendor's upload, kept as it came. */
  logo: StoredFile | null
  /** Transparent PNG used on the fascia; the same file as `logo` for SVGs and transparent PNGs. */
  logoCutout: StoredFile | null
  /** The cut-out was made automatically and may need a better file. */
  logoCutoutAuto: boolean
  /** Lowercase #rrggbb, up to 3. */
  brandColours: string[]
  photos: StoredFile[]
  onboardedAt: string | null
}

export type ProfileInput = Pick<VendorProfile, 'businessName' | 'category' | 'contactName' | 'description' | 'instagram' | 'crNumber'>

export type VendorDocument = {
  id: string
  docType: string
  fileName: string | null
  file: StoredFile
  /** yyyy-mm-dd, or null when the document does not expire. */
  expiresOn: string | null
  verifiedAt: string | null
}

export type DocumentInput = { id?: string; docType: string; expiresOn: string | null; file?: Blob; fileName?: string }

export type FileKind = 'logo' | 'photos' | 'docs'
