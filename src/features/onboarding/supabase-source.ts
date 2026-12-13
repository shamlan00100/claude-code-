import type { DB } from '@/lib/supabase'
import type { Database } from '@/lib/database.types'
import { filePath, type VendorSource } from './source'
import { normaliseInstagram } from './logic'
import type { FileKind, StoredFile, VendorDocument, VendorProfile } from './types'

type Row = Database['public']['Tables']['vendors']['Row']
type DocRow = Database['public']['Tables']['vendor_documents']['Row']
const BUCKET = 'vendor-files'

export function supabaseVendorSource(db: DB): VendorSource {
  const uid = async () => {
    const { data } = await db.auth.getSession()
    const id = data.session?.user.id
    if (!id) throw new Error('Not signed in')
    return id
  }

  const signed = async (paths: string[]): Promise<Map<string, string>> => {
    const unique = [...new Set(paths.filter(Boolean))]
    if (!unique.length) return new Map()
    const { data } = await db.storage.from(BUCKET).createSignedUrls(unique, 3600)
    return new Map((data ?? []).flatMap((d) => (d.signedUrl && d.path ? [[d.path, d.signedUrl] as [string, string]] : [])))
  }

  const toProfile = async (r: Row): Promise<VendorProfile> => {
    const urls = await signed([r.logo_path ?? '', r.logo_cutout_path ?? '', ...r.photos])
    const file = (p: string | null): StoredFile | null => (p ? { path: p, url: urls.get(p) ?? null } : null)
    return {
      id: r.id, businessName: r.business_name, category: r.category, contactName: r.contact_name, description: r.description,
      instagram: r.instagram, crNumber: r.cr_number, logo: file(r.logo_path), logoCutout: file(r.logo_cutout_path),
      logoCutoutAuto: r.logo_cutout_auto, brandColours: r.brand_colours, photos: r.photos.map((p) => file(p)!),
      onboardedAt: r.onboarded_at,
    }
  }

  const row = async (): Promise<Row | null> => {
    const { data, error } = await db.from('vendors').select('*').eq('owner_user_id', await uid()).maybeSingle()
    if (error) throw error
    return data
  }
  const mine = async (): Promise<Row> => {
    const r = await row()
    if (!r) throw new Error('No vendor profile yet')
    return r
  }
  const update = async (patch: Database['public']['Tables']['vendors']['Update']) => {
    const r = await mine()
    const { data, error } = await db.from('vendors').update(patch).eq('id', r.id).select('*').single()
    if (error) throw error
    return toProfile(data)
  }
  const upload = async (vendorId: string, kind: FileKind, blob: Blob, name: string) => {
    const path = filePath(vendorId, kind, name)
    const { error } = await db.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || undefined, upsert: false })
    if (error) throw error
    return path
  }
  const remove = async (paths: (string | null)[]) => {
    const list = paths.filter((p): p is string => !!p)
    if (list.length) await db.storage.from(BUCKET).remove(list)
  }

  const toDoc = (d: DocRow, urls: Map<string, string>): VendorDocument => ({
    id: d.id, docType: d.doc_type, fileName: d.file_name, file: { path: d.file_path, url: urls.get(d.file_path) ?? null, name: d.file_name },
    expiresOn: d.expires_on, verifiedAt: d.verified_at,
  })

  return {
    async myProfile() {
      const r = await row()
      return r ? toProfile(r) : null
    },
    async saveProfile(input) {
      const fields = {
        business_name: input.businessName.trim(), category: input.category, contact_name: input.contactName?.trim() || null,
        description: input.description?.trim() || null, instagram: normaliseInstagram(input.instagram ?? '') || null,
        cr_number: input.crNumber?.trim() || null,
      }
      const r = await row()
      if (r) return update(fields)
      const { data, error } = await db.from('vendors').insert({ ...fields, owner_user_id: await uid() }).select('*').single()
      if (error) throw error
      return toProfile(data)
    },
    async saveLogo(original, cutout, auto) {
      const r = await mine()
      const logo = await upload(r.id, 'logo', original, original.name || 'logo')
      const cut = cutout === original ? logo : await upload(r.id, 'logo', cutout, 'logo-cutout.png')
      const p = await update({ logo_path: logo, logo_cutout_path: cut, logo_cutout_auto: auto })
      await remove([r.logo_path, r.logo_cutout_path !== r.logo_path ? r.logo_cutout_path : null])
      return p
    },
    async removeLogo() {
      const r = await mine()
      const p = await update({ logo_path: null, logo_cutout_path: null, logo_cutout_auto: false })
      await remove([r.logo_path, r.logo_cutout_path])
      return p
    },
    saveColours: (colours) => update({ brand_colours: colours }),
    async addPhoto(photo, name) {
      const r = await mine()
      const path = await upload(r.id, 'photos', photo, name)
      return update({ photos: [...r.photos, path] })
    },
    async removePhoto(path) {
      const r = await mine()
      const p = await update({ photos: r.photos.filter((x) => x !== path) })
      await remove([path])
      return p
    },
    finishOnboarding: () => update({ onboarded_at: new Date().toISOString() }),
    async documents() {
      const r = await row()
      if (!r) return []
      const { data, error } = await db.from('vendor_documents').select('*').eq('vendor_id', r.id).order('created_at')
      if (error) throw error
      const urls = await signed(data.map((d) => d.file_path))
      return data.map((d) => toDoc(d, urls))
    },
    async saveDocument(input) {
      const r = await mine()
      const path = input.file ? await upload(r.id, 'docs', input.file, input.fileName ?? 'document') : null
      const fields = {
        doc_type: input.docType, expires_on: input.expiresOn,
        ...(path ? { file_path: path, file_name: input.fileName ?? null } : {}),
      }
      let saved: DocRow
      if (input.id) {
        const { data: before } = await db.from('vendor_documents').select('file_path').eq('id', input.id).single()
        const { data, error } = await db.from('vendor_documents').update(fields).eq('id', input.id).select('*').single()
        if (error) throw error
        saved = data
        if (path && before) await remove([before.file_path])
      } else {
        if (!path) throw new Error('A document needs a file')
        const { data, error } = await db.from('vendor_documents').insert({ ...fields, file_path: path, vendor_id: r.id }).select('*').single()
        if (error) throw error
        saved = data
      }
      return toDoc(saved, await signed([saved.file_path]))
    },
    async removeDocument(id) {
      const { data, error } = await db.from('vendor_documents').delete().eq('id', id).select('file_path').single()
      if (error) throw error
      await remove([data.file_path])
    },
  }
}
