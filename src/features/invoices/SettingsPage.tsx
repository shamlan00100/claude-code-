import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Textarea } from '@/components/ui/textarea'
import { ErrorNote, Loading } from '@/features/floor-plan/pages'
import { useInvoiceErrorText, useInvoiceSource, useOrgSettings } from './hooks'
import { formatNumber, PREFIX_RE } from './logic'
import { InvoiceError, type OrgSettings, type SettingsPatch } from './types'

type Form = Required<Pick<SettingsPatch, 'name' | 'invoicePrefix'>> & Record<'crNumber' | 'vatTrn' | 'address' | 'email' | 'phone' | 'bankDetails' | 'footer', string> & { paymentsMode: 'off' | 'test' }

const toForm = (s: OrgSettings): Form => ({
  name: s.name, invoicePrefix: s.invoicePrefix, crNumber: s.crNumber ?? '', vatTrn: s.vatTrn ?? '', address: s.address ?? '',
  email: s.email ?? '', phone: s.phone ?? '', bankDetails: s.bankDetails ?? '', footer: s.footer ?? '',
  paymentsMode: s.paymentsMode === 'test' ? 'test' : 'off',
})

/** /org/settings: the organization's details as they appear on invoices, numbering and payments. */
export function OrgSettingsPage() {
  const { t } = useTranslation()
  const [settings, reload] = useOrgSettings()
  if (settings.status === 'loading') return <Loading />
  if (settings.status === 'error') return <ErrorNote />
  if (!settings.data) return <ErrorNote />
  return <SettingsForm key={settings.data.id + settings.data.invoicePrefix} settings={settings.data} onSaved={reload} title={t('settings.title')} />
}

function SettingsForm({ settings, onSaved, title }: { settings: OrgSettings; onSaved: () => void; title: string }) {
  const { t } = useTranslation()
  const source = useInvoiceSource()
  const errorText = useInvoiceErrorText()
  const [form, setForm] = useState<Form>(() => toForm(settings))
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({})
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const readOnly = settings.role !== 'owner'

  const check = (k: keyof Form, f: Form = form): string | undefined => {
    if (k === 'name' && !f.name.trim()) return t('invoices.errors.name_required')
    if (k === 'invoicePrefix' && !PREFIX_RE.test(f.invoicePrefix)) return t('invoices.errors.bad_prefix')
    if (k === 'email' && f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) return t('invoices.errors.bad_email')
    return undefined
  }
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }))
    setErrors((e) => ({ ...e, [k]: undefined }))
    setSaved(false)
  }
  const blur = (k: keyof Form) => setErrors((e) => ({ ...e, [k]: check(k) }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    const found = Object.fromEntries((['name', 'invoicePrefix', 'email'] as const).map((k) => [k, check(k)]).filter(([, v]) => v))
    if (Object.keys(found).length) return setErrors(found)
    setBusy(true)
    setError(null)
    try {
      const patch: SettingsPatch = {
        name: form.name.trim(), crNumber: form.crNumber.trim() || null, vatTrn: form.vatTrn.trim() || null, address: form.address.trim() || null,
        email: form.email.trim() || null, phone: form.phone.trim() || null, bankDetails: form.bankDetails.trim() || null,
        footer: form.footer.trim() || null, paymentsMode: form.paymentsMode,
        ...(settings.prefixLocked ? {} : { invoicePrefix: form.invoicePrefix }),
      }
      await source.saveOrgSettings(settings.id, patch)
      setSaved(true)
      onSaved()
    } catch (err) {
      if (err instanceof InvoiceError && (err.code === 'bad_prefix' || err.code === 'prefix_locked')) setErrors({ invoicePrefix: errorText(err) })
      else setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const text = (k: keyof Form, opts: { hint?: string; type?: string; max?: number; autoComplete?: string } = {}) => (
    <Field id={`set-${k}`} label={t(`settings.fields.${k}`)} hint={opts.hint} error={errors[k]}>
      {(aria) => (
        <Input {...aria} type={opts.type ?? 'text'} value={form[k]} maxLength={opts.max ?? 200} autoComplete={opts.autoComplete ?? 'off'}
          readOnly={readOnly} onChange={(e) => set(k, e.target.value as never)} onBlur={() => blur(k)} />
      )}
    </Field>
  )

  return (
    <form onSubmit={submit} noValidate className="flex max-w-3xl flex-col gap-8">
      <header className="flex flex-col gap-2 border-b border-line pb-5">
        <h1 className="text-3xl leading-tight text-fg sm:text-4xl">{title}</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-fg-muted">{t('settings.intro')}</p>
        {readOnly && <p className="text-sm text-fg-muted">{t('settings.ownerOnly')}</p>}
      </header>

      <Card className="flex flex-col gap-5 p-6">
        <h2 className="text-xl text-fg">{t('settings.sections.business')}</h2>
        {text('name', { autoComplete: 'organization' })}
        <div className="grid gap-5 sm:grid-cols-2">
          {text('crNumber', { max: 40 })}
          {text('vatTrn', { hint: t('settings.hints.vatTrn'), max: 40 })}
        </div>
        <Field id="set-address" label={t('settings.fields.address')}>
          {(aria) => <Textarea {...aria} rows={2} maxLength={300} readOnly={readOnly} value={form.address} onChange={(e) => set('address', e.target.value)} />}
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          {text('email', { type: 'email', autoComplete: 'email' })}
          {text('phone', { type: 'tel', max: 40, autoComplete: 'tel' })}
        </div>
      </Card>

      <Card className="flex flex-col gap-5 p-6">
        <h2 className="text-xl text-fg">{t('settings.sections.invoices')}</h2>
        <Field
          id="set-invoicePrefix"
          label={t('settings.fields.invoicePrefix')}
          hint={settings.prefixLocked ? t('settings.hints.prefixLocked', { example: formatNumber(form.invoicePrefix, 1) }) : t('settings.hints.prefix', { example: formatNumber(form.invoicePrefix || 'INV', 1) })}
          error={errors.invoicePrefix}
        >
          {(aria) => (
            <Input {...aria} value={form.invoicePrefix} maxLength={8} readOnly={readOnly || settings.prefixLocked} className="max-w-40 uppercase tabular-nums"
              onChange={(e) => set('invoicePrefix', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} onBlur={() => blur('invoicePrefix')} />
          )}
        </Field>
        <Field id="set-bankDetails" label={t('settings.fields.bankDetails')} hint={t('settings.hints.bankDetails')}>
          {(aria) => <Textarea {...aria} rows={2} maxLength={500} readOnly={readOnly} value={form.bankDetails} onChange={(e) => set('bankDetails', e.target.value)} />}
        </Field>
        <Field id="set-footer" label={t('settings.fields.footer')} hint={t('settings.hints.footer')}>
          {(aria) => <Textarea {...aria} rows={2} maxLength={500} readOnly={readOnly} value={form.footer} onChange={(e) => set('footer', e.target.value)} />}
        </Field>
        <p className="text-sm text-fg-muted">{t('settings.hints.snapshot')}</p>
      </Card>

      <Card className="flex flex-col gap-4 p-6">
        <h2 className="text-xl text-fg">{t('settings.sections.payments')}</h2>
        <div className="max-w-sm">
          <Segmented<'off' | 'test'>
            label={t('settings.fields.paymentsMode')}
            value={form.paymentsMode}
            onChange={(v) => !readOnly && set('paymentsMode', v)}
            options={[{ value: 'off', label: t('settings.payments.off') }, { value: 'test', label: t('settings.payments.test') }]}
          />
        </div>
        <p className="text-sm text-fg-muted">{t(form.paymentsMode === 'test' ? 'settings.payments.testBody' : 'settings.payments.offBody')}</p>
        <p className="text-sm text-fg-muted">{t('settings.payments.live')}</p>
      </Card>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {saved && <p role="status" className="text-sm text-success">{t('settings.saved')}</p>}
      {!readOnly && (
        <div>
          <Button type="submit" disabled={busy}>{busy ? `${t('settings.saving')}…` : t('settings.save')}</Button>
        </div>
      )}
    </form>
  )
}
