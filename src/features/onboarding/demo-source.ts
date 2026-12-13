import { filePath, type VendorSource } from './source'
import { normaliseInstagram } from './logic'
import type { StoredFile, VendorDocument, VendorProfile } from './types'

/**
 * The preview has no backend: the profile lives in localStorage and files as data URLs
 * (large files only until the page reloads).
 */
const KEY = 'booths.demo.vendor.v1'
const FILES = 'booths.demo.vendor-files.v1'
const MAX_STORED = 1_500_000

type Stored = { profile: VendorProfile | null; documents: VendorDocument[] }
const memoryFiles = new Map<string, string>()

const read = (): Stored => {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw) as Stored
  } catch {
    /* fall through */
  }
  return { profile: null, documents: [] }
}
const write = (s: Stored) => localStorage.setItem(KEY, JSON.stringify(s))

const fileMap = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(FILES) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}
const urlOf = (path: string) => memoryFiles.get(path) ?? fileMap()[path] ?? null
const withUrl = (f: StoredFile | null): StoredFile | null => (f ? { ...f, url: urlOf(f.path) } : null)

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error ?? new Error('read failed'))
    r.readAsDataURL(blob)
  })

async function keep(path: string, blob: Blob) {
  const url = await dataUrl(blob)
  memoryFiles.set(path, url)
  if (url.length > MAX_STORED) return
  const map = fileMap()
  map[path] = url
  try {
    localStorage.setItem(FILES, JSON.stringify(map))
  } catch {
    /* storage full: keep it in memory only */
  }
}
function drop(paths: (string | null | undefined)[]) {
  const map = fileMap()
  for (const p of paths) {
    if (!p) continue
    memoryFiles.delete(p)
    delete map[p]
  }
  localStorage.setItem(FILES, JSON.stringify(map))
}

const hydrate = (p: VendorProfile): VendorProfile => ({
  ...p, logo: withUrl(p.logo), logoCutout: withUrl(p.logoCutout), photos: p.photos.map((f) => withUrl(f)!),
})

function mutate(fn: (p: VendorProfile) => VendorProfile): VendorProfile {
  const s = read()
  if (!s.profile) throw new Error('No vendor profile yet')
  s.profile = fn(s.profile)
  write(s)
  return hydrate(s.profile)
}

export const demoVendorSource: VendorSource = {
  async myProfile() {
    const p = read().profile
    return p ? hydrate(p) : null
  },
  async saveProfile(input) {
    const s = read()
    const fields = {
      businessName: input.businessName.trim(), category: input.category, contactName: input.contactName?.trim() || null,
      description: input.description?.trim() || null, instagram: normaliseInstagram(input.instagram ?? '') || null,
      crNumber: input.crNumber?.trim() || null,
    }
    s.profile = s.profile
      ? { ...s.profile, ...fields }
      : { id: crypto.randomUUID(), ...fields, logo: null, logoCutout: null, logoCutoutAuto: false, brandColours: [], photos: [], onboardedAt: null }
    write(s)
    return hydrate(s.profile)
  },
  async saveLogo(original, cutout, auto) {
    const id = read().profile?.id ?? 'demo'
    const logo = filePath(id, 'logo', original.name || 'logo')
    const cut = cutout === original ? logo : filePath(id, 'logo', 'logo-cutout.png', Date.now() + 1)
    await keep(logo, original)
    if (cut !== logo) await keep(cut, cutout)
    return mutate((p) => {
      drop([p.logo?.path, p.logoCutout?.path])
      return { ...p, logo: { path: logo, url: null, name: original.name }, logoCutout: { path: cut, url: null }, logoCutoutAuto: auto }
    })
  },
  async removeLogo() {
    return mutate((p) => {
      drop([p.logo?.path, p.logoCutout?.path])
      return { ...p, logo: null, logoCutout: null, logoCutoutAuto: false }
    })
  },
  async saveColours(colours) {
    return mutate((p) => ({ ...p, brandColours: colours }))
  },
  async addPhoto(photo, name) {
    const path = filePath(read().profile?.id ?? 'demo', 'photos', name)
    await keep(path, photo)
    return mutate((p) => ({ ...p, photos: [...p.photos, { path, url: null, name }] }))
  },
  async removePhoto(path) {
    drop([path])
    return mutate((p) => ({ ...p, photos: p.photos.filter((f) => f.path !== path) }))
  },
  async finishOnboarding() {
    return mutate((p) => ({ ...p, onboardedAt: p.onboardedAt ?? new Date().toISOString() }))
  },
  async documents() {
    return read().documents.map((d) => ({ ...d, file: withUrl(d.file)! }))
  },
  async saveDocument(input) {
    const s = read()
    const vendorId = s.profile?.id ?? 'demo'
    const path = input.file ? filePath(vendorId, 'docs', input.fileName ?? 'document') : null
    if (input.file && path) await keep(path, input.file)
    let doc: VendorDocument
    if (input.id) {
      const before = s.documents.find((d) => d.id === input.id)
      if (!before) throw new Error('Document not found')
      const changed = !!path || before.expiresOn !== input.expiresOn || before.docType !== input.docType
      if (path) drop([before.file.path])
      doc = {
        ...before, docType: input.docType, expiresOn: input.expiresOn,
        ...(path ? { file: { path, url: null, name: input.fileName ?? null }, fileName: input.fileName ?? null } : {}),
        verifiedAt: changed ? null : before.verifiedAt,
      }
      s.documents = s.documents.map((d) => (d.id === doc.id ? doc : d))
    } else {
      if (!path) throw new Error('A document needs a file')
      doc = { id: crypto.randomUUID(), docType: input.docType, fileName: input.fileName ?? null, file: { path, url: null, name: input.fileName ?? null }, expiresOn: input.expiresOn, verifiedAt: null }
      s.documents = [...s.documents, doc]
    }
    write(s)
    return { ...doc, file: withUrl(doc.file)! }
  },
  async removeDocument(id) {
    const s = read()
    drop([s.documents.find((d) => d.id === id)?.file.path])
    s.documents = s.documents.filter((d) => d.id !== id)
    write(s)
  },
}

/** Clears the preview's vendor profile (used by tests). */
export function resetDemoVendor() {
  localStorage.removeItem(KEY)
  localStorage.removeItem(FILES)
  memoryFiles.clear()
}
