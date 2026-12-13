import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { FileText, ImagePlus, Plus, Trash2, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { bahrainToday, DOC_TYPES } from '@/features/event-setup/logic'
import { prepareLogo, shrinkPhoto } from './image'
import {
  CATEGORIES, DOC_FILE_TYPES, docStatus, LOGO_TYPES, MAX_COLOURS, MAX_FILE_BYTES, MAX_PHOTOS, NEW_COLOUR, normaliseHex, profileErrors,
  type ProfileErrors,
} from './logic'
import { useVendorSource } from './hooks'
import type { ProfileInput, VendorDocument, VendorProfile } from './types'

/** Error text for a failed save, without blaming the vendor. */
function useSaveError() {
  const { t } = useTranslation()
  const [error, setError] = useState<string | null>(null)
  const run = async <T,>(fn: () => Promise<T>, message = t('onboarding.errors.save')): Promise<T | undefined> => {
    setError(null)
    try {
      return await fn()
    } catch {
      setError(message)
      return undefined
    }
  }
  return { error, setError, run }
}

function ErrorLine({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="text-sm text-danger">
      {text}
    </p>
  ) : null
}

// ───────────────────────── Business details ─────────────────────────

export const emptyInput = (p: VendorProfile | null): ProfileInput => ({
  businessName: p?.businessName ?? '', category: p?.category ?? '', contactName: p?.contactName ?? '',
  description: p?.description ?? '', instagram: p?.instagram ? `@${p.instagram}` : '', crNumber: p?.crNumber ?? '',
})

/** Name, category, contact, Instagram, description (and CR number when `withCr`). Validates on submit and on blur. */
export function BusinessForm({
  profile, onSaved, submitLabel, withCr = false, footer,
}: { profile: VendorProfile | null; onSaved: (p: VendorProfile) => void; submitLabel: string; withCr?: boolean; footer?: ReactNode }) {
  const { t } = useTranslation()
  const source = useVendorSource()
  const [v, setV] = useState<ProfileInput>(() => emptyInput(profile))
  const [touched, setTouched] = useState<Set<string>>(new Set())
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const save = useSaveError()
  const errors = profileErrors(v)
  const shown = (k: keyof ProfileErrors) => (submitted || touched.has(k) ? errors[k] : undefined)
  const msg = (k: keyof ProfileErrors) => {
    const e = shown(k)
    return e ? t(`onboarding.business.errors.${k}.${e}`) : null
  }
  const set = (k: keyof ProfileInput, value: string) => setV((x) => ({ ...x, [k]: value }))
  const blur = (k: string) => () => setTouched((s) => new Set(s).add(k))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (Object.keys(errors).length) {
      const first = (['businessName', 'category', 'instagram', 'description'] as const).find((k) => errors[k])
      document.getElementById(`biz-${first}`)?.focus()
      return
    }
    setBusy(true)
    const p = await save.run(() => source.saveProfile(v))
    setBusy(false)
    if (p) onSaved(p)
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <Field id="biz-businessName" label={t('onboarding.business.name')} error={msg('businessName')}>
        {(a) => <Input {...a} autoComplete="organization" value={v.businessName} onChange={(e) => set('businessName', e.target.value)} onBlur={blur('businessName')} />}
      </Field>
      <Field id="biz-category" label={t('onboarding.business.category')} hint={t('onboarding.business.categoryHint')} error={msg('category')}>
        {(a) => (
          <Select {...a} value={v.category} onChange={(e) => set('category', e.target.value)} onBlur={blur('category')}>
            <option value="">{t('onboarding.business.categoryPick')}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
            {v.category && !(CATEGORIES as readonly string[]).includes(v.category) && <option value={v.category}>{v.category}</option>}
          </Select>
        )}
      </Field>
      <Field id="biz-contactName" label={t('onboarding.business.contact')} hint={t('onboarding.business.contactHint')}>
        {(a) => <Input {...a} autoComplete="name" value={v.contactName ?? ''} onChange={(e) => set('contactName', e.target.value)} />}
      </Field>
      <Field id="biz-instagram" label={t('onboarding.business.instagram')} hint={t('onboarding.business.instagramHint')} error={msg('instagram')}>
        {(a) => (
          <Input
            {...a}
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="@yourbrand"
            value={v.instagram ?? ''}
            onChange={(e) => set('instagram', e.target.value)}
            onBlur={blur('instagram')}
          />
        )}
      </Field>
      <Field
        id="biz-description"
        label={t('onboarding.business.description')}
        hint={t('onboarding.business.descriptionHint', { n: 600 - (v.description?.length ?? 0) })}
        error={msg('description')}
      >
        {(a) => <Textarea {...a} rows={3} value={v.description ?? ''} onChange={(e) => set('description', e.target.value)} onBlur={blur('description')} />}
      </Field>
      {withCr && (
        <Field id="biz-cr" label={t('onboarding.business.cr')} hint={t('onboarding.business.crHint')}>
          {(a) => <Input {...a} inputMode="numeric" value={v.crNumber ?? ''} onChange={(e) => set('crNumber', e.target.value)} />}
        </Field>
      )}
      <ErrorLine text={save.error} />
      <div className="flex flex-wrap items-center justify-end gap-3">
        {footer}
        <Button type="submit" disabled={busy}>
          {busy ? `${t('onboarding.saving')}…` : submitLabel}
        </Button>
      </div>
    </form>
  )
}

// ───────────────────────── Logo ─────────────────────────

/** The logo on a light and a dark fascia, so the vendor sees whether the background came off. */
export function LogoPreview({ profile }: { profile: VendorProfile }) {
  const { t } = useTranslation()
  const src = profile.logoCutout?.url ?? profile.logo?.url
  if (!src) return null
  const accent = profile.brandColours[0]
  return (
    <figure className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="grid h-24 place-items-center rounded-card border border-line bg-surface p-3">
          <img src={src} alt={t('onboarding.logo.onLight', { name: profile.businessName })} className="max-h-18 w-auto max-w-full object-contain" />
        </div>
        <div
          className={cn('grid h-24 place-items-center rounded-card border border-line p-3', !accent && 'bg-fg')}
          style={accent ? { backgroundColor: accent } : undefined}
        >
          <img src={src} alt={t('onboarding.logo.onColour', { name: profile.businessName })} className="max-h-18 w-auto max-w-full object-contain" />
        </div>
      </div>
      <figcaption className="text-sm text-fg-muted">{t('onboarding.logo.previewCaption')}</figcaption>
    </figure>
  )
}

export function LogoEditor({ profile, onChange, onColours }: { profile: VendorProfile; onChange: (p: VendorProfile) => void; onColours?: (c: string[]) => void }) {
  const { t } = useTranslation()
  const source = useVendorSource()
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const [busy, setBusy] = useState(false)
  const save = useSaveError()

  const pick = async (file: File | undefined) => {
    if (!file) return
    if (!(LOGO_TYPES as readonly string[]).includes(file.type)) return save.setError(t('onboarding.logo.wrongType'))
    if (file.size > MAX_FILE_BYTES) return save.setError(t('onboarding.errors.tooBig', { mb: 10 }))
    setBusy(true)
    const p = await save.run(async () => {
      const prepared = await prepareLogo(file)
      const saved = await source.saveLogo(file, prepared.cutout, prepared.auto)
      onColours?.(prepared.colours)
      return saved
    }, t('onboarding.logo.failed'))
    setBusy(false)
    if (p) onChange(p)
    if (input.current) input.current.value = ''
  }
  const remove = async () => {
    const p = await save.run(() => source.removeLogo())
    if (p) onChange(p)
  }

  return (
    <div className="flex flex-col gap-4">
      <LogoPreview profile={profile} />
      {profile.logoCutoutAuto && (
        <p className="rounded-card border border-line bg-muted/40 p-3 text-sm text-fg" role="note">
          {t('onboarding.logo.autoNote')}
        </p>
      )}
      {!profile.logo && <p className="text-sm text-fg-muted">{t('onboarding.logo.hint')}</p>}
      <input
        ref={input}
        id={id}
        type="file"
        accept={LOGO_TYPES.join(',')}
        className="sr-only"
        onChange={(e) => void pick(e.target.files?.[0])}
        aria-describedby={`${id}-types`}
      />
      <p id={`${id}-types`} className="text-xs text-fg-muted">
        {t('onboarding.logo.types')}
      </p>
      <ErrorLine text={save.error} />
      <div className="flex flex-wrap gap-3">
        <Button variant={profile.logo ? 'secondary' : 'primary'} disabled={busy} onClick={() => input.current?.click()}>
          <Upload aria-hidden />
          {busy ? `${t('onboarding.logo.working')}…` : profile.logo ? t('onboarding.logo.replace') : t('onboarding.logo.upload')}
        </Button>
        {profile.logo && !busy && (
          <Button variant="ghost" onClick={() => void remove()}>
            <Trash2 aria-hidden />
            {t('onboarding.logo.remove')}
          </Button>
        )}
      </div>
    </div>
  )
}

// ───────────────────────── Colours ─────────────────────────

export function ColoursEditor({ profile, suggestions, onChange }: { profile: VendorProfile; suggestions: string[]; onChange: (p: VendorProfile) => void }) {
  const { t } = useTranslation()
  const source = useVendorSource()
  const save = useSaveError()
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const colours = profile.brandColours
  const commit = async (next: string[]) => {
    const p = await save.run(() => source.saveColours(next))
    if (p) onChange(p)
  }
  const offer = suggestions.filter((s) => !colours.includes(s))

  return (
    <div className="flex flex-col gap-4">
      {colours.length === 0 && <p className="text-sm text-fg-muted">{t('onboarding.colours.empty')}</p>}
      <ul className="flex flex-col gap-3">
        {colours.map((c, i) => {
          const text = drafts[i] ?? c
          const bad = normaliseHex(text) === null
          return (
            <li key={`${i}-${c}`} className="flex items-end gap-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor={`colour-pick-${i}`} className="sr-only">
                  {t('onboarding.colours.pick', { n: i + 1 })}
                </Label>
                <input
                  id={`colour-pick-${i}`}
                  type="color"
                  value={c}
                  onChange={(e) => void commit(colours.map((x, j) => (j === i ? e.target.value.toLowerCase() : x)))}
                  className="size-11 cursor-pointer rounded-control border border-line bg-surface p-1"
                />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Label htmlFor={`colour-hex-${i}`}>{t('onboarding.colours.label', { n: i + 1 })}</Label>
                <Input
                  id={`colour-hex-${i}`}
                  className="font-mono tabular-nums"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={text}
                  aria-invalid={bad || undefined}
                  aria-describedby={bad ? `colour-hex-${i}-err` : undefined}
                  onChange={(e) => setDrafts((d) => ({ ...d, [i]: e.target.value }))}
                  onBlur={() => {
                    const hex = normaliseHex(text)
                    if (hex && hex !== c) void commit(colours.map((x, j) => (j === i ? hex : x)))
                    if (hex) setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => Number(k) !== i)))
                  }}
                />
              </div>
              <Button variant="ghost" size="icon" aria-label={t('onboarding.colours.remove', { n: i + 1 })} onClick={() => void commit(colours.filter((_, j) => j !== i))}>
                <X aria-hidden />
              </Button>
              {bad && (
                <p id={`colour-hex-${i}-err`} role="alert" className="sr-only">
                  {t('onboarding.colours.invalid')}
                </p>
              )}
            </li>
          )
        })}
      </ul>
      {Object.values(drafts).some((v) => normaliseHex(v) === null) && (
        <p className="text-sm text-danger">{t('onboarding.colours.invalid')}</p>
      )}
      {colours.length < MAX_COLOURS && offer.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-fg-muted">{t('onboarding.colours.fromLogo')}</p>
          <div className="flex flex-wrap gap-2">
            {offer.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void commit([...colours, s].slice(0, MAX_COLOURS))}
                className="inline-flex min-h-11 items-center gap-2 rounded-control border border-line bg-surface px-3 text-sm text-fg hover:bg-muted/60"
              >
                <span aria-hidden className="size-5 rounded-chip border border-line" style={{ backgroundColor: s }} />
                <span className="font-mono">{s}</span>
                <span className="sr-only">{t('onboarding.colours.add')}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <ErrorLine text={save.error} />
      {colours.length < MAX_COLOURS && (
        <div>
          <Button variant="secondary" onClick={() => void commit([...colours, offer[0] ?? NEW_COLOUR])}>
            <Plus aria-hidden />
            {t('onboarding.colours.addOwn')}
          </Button>
        </div>
      )}
      <p className="text-xs text-fg-muted">{t('onboarding.colours.hint', { n: MAX_COLOURS })}</p>
    </div>
  )
}

// ───────────────────────── Photos ─────────────────────────

export function PhotosEditor({ profile, onChange }: { profile: VendorProfile; onChange: (p: VendorProfile) => void }) {
  const { t } = useTranslation()
  const source = useVendorSource()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const save = useSaveError()
  const room = MAX_PHOTOS - profile.photos.length

  const add = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    let latest: VendorProfile | undefined
    for (const f of [...files].slice(0, room)) {
      if (!f.type.startsWith('image/')) continue
      latest = (await save.run(async () => source.addPhoto(await shrinkPhoto(f), f.name.replace(/\.[^.]+$/, '') + '.jpg'))) ?? latest
    }
    setBusy(false)
    if (latest) onChange(latest)
    if (input.current) input.current.value = ''
  }

  return (
    <div className="flex flex-col gap-4">
      {profile.photos.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {profile.photos.map((p, i) => (
            <li key={p.path} className="relative overflow-hidden rounded-card border border-line bg-muted/40">
              {p.url ? (
                <img src={p.url} alt={t('onboarding.photos.alt', { n: i + 1 })} className="aspect-square w-full object-cover" />
              ) : (
                <div className="grid aspect-square place-items-center text-xs text-fg-muted">{t('onboarding.photos.notLoaded')}</div>
              )}
              <Button
                variant="secondary"
                size="icon"
                className="absolute end-2 top-2"
                aria-label={t('onboarding.photos.remove', { n: i + 1 })}
                onClick={() => void save.run(() => source.removePhoto(p.path)).then((x) => x && onChange(x))}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-fg-muted">{t('onboarding.photos.empty')}</p>
      )}
      <input ref={input} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void add(e.target.files)} />
      <ErrorLine text={save.error} />
      {room > 0 && (
        <div>
          <Button variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
            <ImagePlus aria-hidden />
            {busy ? `${t('onboarding.saving')}…` : t('onboarding.photos.add', { n: room })}
          </Button>
        </div>
      )}
    </div>
  )
}

// ───────────────────────── Documents ─────────────────────────

const STATUS_TONE = { valid: 'success', expiring: 'warning', expired: 'danger', noExpiry: 'neutral' } as const

export function docLabel(t: (k: string) => string, type: string) {
  return (DOC_TYPES as readonly string[]).includes(type) ? t(`setup.form.docs.${type}`) : type
}

export function DocumentsEditor({ docs, onChange, required = [] }: { docs: VendorDocument[]; onChange: (d: VendorDocument[]) => void; required?: string[] }) {
  const { t, i18n } = useTranslation()
  const source = useVendorSource()
  const today = bahrainToday()
  const [editing, setEditing] = useState<VendorDocument | 'new' | null>(null)
  const save = useSaveError()
  const missing = required.filter((r) => !docs.some((d) => d.docType === r))

  return (
    <div className="flex flex-col gap-4">
      {missing.length > 0 && (
        <p className="text-sm text-fg" role="note">
          {t('onboarding.docs.missing', { list: missing.map((m) => docLabel(t, m)).join(', ') })}
        </p>
      )}
      {docs.length === 0 && editing !== 'new' && <p className="text-sm text-fg-muted">{t('onboarding.docs.empty')}</p>}
      <ul className="flex flex-col gap-3">
        {docs.map((d) =>
          editing !== 'new' && editing?.id === d.id ? (
            <li key={d.id}>
              <DocumentForm doc={d} onCancel={() => setEditing(null)} onSaved={(x) => { onChange(docs.map((y) => (y.id === x.id ? x : y))); setEditing(null) }} />
            </li>
          ) : (
            <li key={d.id} className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:flex-row sm:items-center">
              <FileText aria-hidden className="hidden size-5 shrink-0 text-fg-muted sm:block" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="font-medium text-fg">{docLabel(t, d.docType)}</p>
                <p className="min-w-0 truncate text-sm text-fg-muted">
                  {d.file.url ? (
                    <a href={d.file.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline underline-offset-4">
                      {d.fileName ?? t('onboarding.docs.file')}
                    </a>
                  ) : (
                    (d.fileName ?? t('onboarding.docs.file'))
                  )}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Chip tone={STATUS_TONE[docStatus(d.expiresOn, today)]}>
                    {t(`onboarding.docs.status.${docStatus(d.expiresOn, today)}`, {
                      date: d.expiresOn ? formatDate(`${d.expiresOn}T12:00:00Z`, i18n.language) : '',
                    })}
                  </Chip>
                  {d.verifiedAt && <Chip tone="success">{t('onboarding.docs.verified')}</Chip>}
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setEditing(d)}>
                  {t('onboarding.docs.update')}
                  <span className="sr-only"> {docLabel(t, d.docType)}</span>
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('onboarding.docs.remove', { name: docLabel(t, d.docType) })}
                  onClick={() => void save.run(() => source.removeDocument(d.id)).then((r) => r !== undefined && onChange(docs.filter((x) => x.id !== d.id)))}
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            </li>
          ),
        )}
      </ul>
      <ErrorLine text={save.error} />
      {editing === 'new' ? (
        <DocumentForm doc={null} preset={missing[0]} onCancel={() => setEditing(null)} onSaved={(x) => { onChange([...docs, x]); setEditing(null) }} />
      ) : (
        <div>
          <Button variant="secondary" onClick={() => setEditing('new')}>
            <Plus aria-hidden />
            {t('onboarding.docs.add')}
          </Button>
        </div>
      )}
    </div>
  )
}

function DocumentForm({ doc, preset, onSaved, onCancel }: { doc: VendorDocument | null; preset?: string; onSaved: (d: VendorDocument) => void; onCancel: () => void }) {
  const { t } = useTranslation()
  const source = useVendorSource()
  const known = (DOC_TYPES as readonly string[]).includes(doc?.docType ?? preset ?? 'cr')
  const [type, setType] = useState<string>(known ? (doc?.docType ?? preset ?? 'cr') : 'other')
  const [custom, setCustom] = useState(known ? '' : (doc?.docType ?? ''))
  const [expires, setExpires] = useState(doc?.expiresOn ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const save = useSaveError()
  const uid = useId()
  const docType = type === 'other' ? custom.trim() : type
  const fileError = !doc && !file ? 'required' : file && !(DOC_FILE_TYPES as readonly string[]).includes(file.type) ? 'type' : file && file.size > MAX_FILE_BYTES ? 'size' : null
  const typeError = !docType

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (fileError || typeError) return
    setBusy(true)
    const saved = await save.run(() =>
      source.saveDocument({ id: doc?.id, docType, expiresOn: expires || null, ...(file ? { file, fileName: file.name } : {}) }),
    )
    setBusy(false)
    if (saved) onSaved(saved)
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4">
      <Field id={`${uid}-type`} label={t('onboarding.docs.type')}>
        {(a) => (
          <Select {...a} value={type} onChange={(e) => setType(e.target.value)}>
            {DOC_TYPES.map((d) => (
              <option key={d} value={d}>
                {t(`setup.form.docs.${d}`)}
              </option>
            ))}
            <option value="other">{t('onboarding.docs.other')}</option>
          </Select>
        )}
      </Field>
      {type === 'other' && (
        <Field id={`${uid}-custom`} label={t('onboarding.docs.otherName')} error={submitted && typeError ? t('onboarding.docs.otherMissing') : null}>
          {(a) => <Input {...a} value={custom} onChange={(e) => setCustom(e.target.value)} />}
        </Field>
      )}
      <Field
        id={`${uid}-file`}
        label={doc ? t('onboarding.docs.newFile') : t('onboarding.docs.fileLabel')}
        hint={t('onboarding.docs.fileHint')}
        error={submitted && fileError ? t(`onboarding.docs.fileError.${fileError}`, { mb: 10 }) : null}
      >
        {(a) => (
          <Input
            {...a}
            type="file"
            accept={DOC_FILE_TYPES.join(',')}
            className="py-2.5 file:me-3 file:rounded-control file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm file:text-fg"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        )}
      </Field>
      <Field id={`${uid}-expires`} label={t('onboarding.docs.expires')} hint={t('onboarding.docs.expiresHint')}>
        {(a) => <Input {...a} type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />}
      </Field>
      {doc?.verifiedAt && <p className="text-sm text-fg-muted">{t('onboarding.docs.recheck')}</p>}
      <ErrorLine text={save.error} />
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="ghost" onClick={onCancel}>
          {t('onboarding.docs.cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? `${t('onboarding.saving')}…` : doc ? t('onboarding.docs.saveChanges') : t('onboarding.docs.save')}
        </Button>
      </div>
    </form>
  )
}
