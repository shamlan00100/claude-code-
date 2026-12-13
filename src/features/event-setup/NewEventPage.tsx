import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Select } from '@/components/ui/select'
import { EmptyState } from '@/components/layout/EmptyState'
import { NumberInput } from './fields'
import { useMyOrganizations, usePastEvents, useSetupSource } from './hooks'
import { slugify } from './logic'
import { ModePicker } from './steps'
import type { BookingMode } from './types'

export function NewEventPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const source = useSetupSource()
  const orgs = useMyOrganizations()
  const [orgId, setOrgId] = useState<string | null>(null)
  const org = orgId ?? (orgs.status === 'ready' ? (orgs.data[0]?.id ?? null) : null)
  const past = usePastEvents(org)
  const [name, setName] = useState('')
  const [venue, setVenue] = useState('')
  const [startsOn, setStartsOn] = useState('')
  const [endsOn, setEndsOn] = useState('')
  const [mode, setMode] = useState<BookingMode>('curated')
  const [start, setStart] = useState<'blank' | 'copy'>('blank')
  const [copyFrom, setCopyFrom] = useState('')
  const [width, setWidth] = useState<number | null>(40)
  const [depth, setDepth] = useState<number | null>(30)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tried, setTried] = useState(false)

  if (orgs.status === 'loading') return <p role="status" className="py-16 text-center text-sm text-fg-muted">{t('common.loading')}…</p>
  if (orgs.status === 'error' || !org) return <EmptyState title={t('setup.new.title')} body={t('setup.new.noOrg')} />

  const pastList = past.status === 'ready' ? past.data : []
  const copyId = start === 'copy' ? copyFrom || pastList[0]?.id || '' : ''
  const missing = {
    name: !name.trim(),
    venue: !venue.trim(),
    startsOn: !startsOn,
    endsOn: !endsOn || endsOn < startsOn,
  }
  const invalid = Object.values(missing).some(Boolean)

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setTried(true)
    if (invalid || !org) return
    setBusy(true)
    setError(null)
    try {
      const id = await source.createEvent({
        organizationId: org,
        basics: { name, slug: slugify(name), venueName: venue, startsOn, endsOn, bookingMode: mode, ...(start === 'blank' ? { hallWidth: width ?? 40, hallDepth: depth ?? 30 } : {}) },
        copyFrom: copyId || null,
      })
      navigate(`/org/events/${id}/setup/${start === 'copy' ? 'basics' : 'plan'}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  const err = (k: keyof typeof missing, msg: string) => (tried && missing[k] ? msg : null)

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Link to="/org" className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-medium text-fg-muted hover:text-fg">
        <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
        {t('setup.backToEvents')}
      </Link>
      <div>
        <h1 className="text-3xl leading-tight text-fg sm:text-4xl">{t('setup.new.title')}</h1>
        <p className="mt-2 text-sm text-fg-muted">{t('setup.new.intro')}</p>
      </div>
      <Card className="p-5 sm:p-8">
        <form className="flex flex-col gap-5" onSubmit={create} noValidate>
          {orgs.data.length > 1 && (
            <Field id="new-org" label={t('setup.new.organization')}>
              {(a) => (
                <Select {...a} value={org} onChange={(e) => setOrgId(e.target.value)}>
                  {orgs.data.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </Select>
              )}
            </Field>
          )}
          <Field id="new-name" label={t('setup.basics.name')} error={err('name', t('setup.new.required'))}>
            {(a) => <Input {...a} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />}
          </Field>
          <Field id="new-venue" label={t('setup.basics.venue')} error={err('venue', t('setup.new.required'))}>
            {(a) => <Input {...a} value={venue} onChange={(e) => setVenue(e.target.value)} />}
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="new-start" label={t('setup.basics.startsOn')} error={err('startsOn', t('setup.new.required'))}>
              {(a) => <Input {...a} type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />}
            </Field>
            <Field id="new-end" label={t('setup.basics.endsOn')} error={err('endsOn', endsOn && endsOn < startsOn ? t('setup.basics.endsBeforeStart') : t('setup.new.required'))}>
              {(a) => <Input {...a} type="date" value={endsOn} min={startsOn} onChange={(e) => setEndsOn(e.target.value)} />}
            </Field>
          </div>
          <ModePicker value={mode} onChange={setMode} />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-fg">{t('setup.new.start')}</span>
            <Segmented
              label={t('setup.new.start')}
              value={start}
              options={[{ value: 'blank', label: t('setup.new.blank') }, { value: 'copy', label: t('setup.new.copy') }]}
              onChange={setStart}
            />
          </div>
          {start === 'copy' ? (
            <Field id="new-copy" label={t('setup.new.copyFrom')} hint={t('setup.new.copyHint')}>
              {(a) => (
                <Select {...a} value={copyId} onChange={(e) => setCopyFrom(e.target.value)}>
                  {pastList.map((p) => <option key={p.id} value={p.id}>{t('setup.new.pastOption', { name: p.name, count: p.boothCount })}</option>)}
                </Select>
              )}
            </Field>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="new-w" label={t('setup.new.hallWidth')} hint={t('setup.new.hallHint')}>
                {(a) => <NumberInput id={a.id} describedBy={a['aria-describedby']} value={width} min={5} max={500} onChange={setWidth} />}
              </Field>
              <Field id="new-d" label={t('setup.new.hallDepth')}>
                {(a) => <NumberInput id={a.id} value={depth} min={5} max={500} onChange={setDepth} />}
              </Field>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <Button type="submit" className="w-fit" disabled={busy}>
            {busy ? `${t('setup.new.creating')}…` : t('setup.new.create')}
          </Button>
        </form>
      </Card>
    </div>
  )
}
