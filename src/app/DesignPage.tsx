import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { EmptyState } from '@/components/layout/EmptyState'
import { Wordmark } from '@/components/layout/Wordmark'
import { SouqosIcon, SouqosLockup, SouqosMark, SouqosWordmark } from '@/components/brand/Logo'
import { formatFils } from '@/lib/money'
import { applyTheme, getThemePref, THEME_PREFS, type ThemePref } from '@/lib/theme'
import { cn } from '@/lib/utils'

const ROLES = [
  ['canvas', 'bg-canvas'],
  ['surface', 'bg-surface'],
  ['muted', 'bg-muted'],
  ['line', 'bg-line'],
  ['fg', 'bg-fg'],
  ['fg-muted', 'bg-fg-muted'],
  ['primary', 'bg-primary'],
  ['on-primary', 'bg-on-primary'],
  ['accent', 'bg-accent'],
  ['accent-2', 'bg-accent-2'],
  ['success', 'bg-success'],
  ['warning', 'bg-warning'],
  ['danger', 'bg-danger'],
] as const

const BOOTHS = [
  ['open', 'border-booth-open-line bg-booth-open text-fg'],
  ['prime', 'border-booth-prime-line bg-booth-prime text-fg'],
  ['taken', 'border-booth-open-line bg-booth-taken text-booth-taken-fg'],
  ['selected', 'border-booth-selected bg-booth-selected text-booth-selected-fg ring-[3px] ring-booth-selected/40'],
] as const

const SCALE = [
  ['h1', 'font-display text-[28px] leading-[34px] sm:text-4xl sm:leading-10'],
  ['h2', 'font-display text-2xl leading-[30px]'],
  ['h3', 'font-display text-lg leading-6'],
  ['body', 'text-base leading-6 sm:text-[15px] sm:leading-[22px]'],
  ['small', 'text-[13px] font-medium leading-[18px]'],
  ['overline', 'text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-fg-muted'],
  ['kpi', 'font-display text-3xl leading-[34px] tabular-nums'],
] as const

/** Living style guide: logo, tokens, type and components, in light and dark. */
export function DesignPage() {
  const { t } = useTranslation()
  const [pref, setPref] = useState<ThemePref>(getThemePref)
  const [mode, setMode] = useState<'curated' | 'instant' | 'invite'>('curated')
  const [filter, setFilter] = useState('open')

  return (
    <div className="min-h-dvh">
      <header className="bg-bar text-on-bar">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-3">
          <Wordmark tone="onInk" />
          <div className="w-full sm:w-80">
            <Segmented
              onBar
              label={t('design.themeLabel')}
              value={pref}
              onChange={(v) => {
                setPref(v)
                applyTheme(v)
              }}
              options={THEME_PREFS.map((name) => ({ value: name, label: t(`design.themes.${name}`) }))}
            />
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto flex max-w-5xl flex-col gap-12 px-5 py-10">
        <div>
          <h1 className="text-[28px] leading-[34px] text-fg sm:text-4xl sm:leading-10">{t('design.title')}</h1>
          <p className="mt-3 max-w-2xl text-fg-muted">{t('design.intro')}</p>
        </div>

        <section aria-labelledby="ds-logo" className="flex flex-col gap-4">
          <h2 id="ds-logo" className="text-2xl text-fg">
            {t('design.logo')}
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-card border border-line bg-surface p-8">
              <SouqosWordmark size={56} withMarkU tagline={t('brand.descriptor')} />
            </div>
            <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-card bg-bar p-8">
              <SouqosWordmark size={56} withMarkU tone="onInk" tagline={t('brand.descriptor')} />
            </div>
          </div>
          <Card>
            <CardContent className="flex flex-wrap items-end gap-8">
              <figure className="flex flex-col items-center gap-2">
                <SouqosLockup size={22} />
                <figcaption className="text-xs text-fg-muted">{t('design.logoParts.lockup')}</figcaption>
              </figure>
              <figure className="flex flex-col items-center gap-2">
                <div className="flex items-end gap-3">
                  <SouqosIcon size={16} />
                  <SouqosIcon size={24} />
                  <SouqosIcon size={40} />
                  <SouqosIcon size={64} />
                </div>
                <figcaption className="text-xs text-fg-muted">{t('design.logoParts.icon')}</figcaption>
              </figure>
              <figure className="flex flex-col items-center gap-2">
                <SouqosMark size={64} />
                <figcaption className="text-xs text-fg-muted">{t('design.logoParts.mark')}</figcaption>
              </figure>
              <figure className="flex flex-col items-center gap-2">
                <SouqosMark size={48} pulse title={t('common.loading')} />
                <figcaption className="text-xs text-fg-muted">{t('design.logoParts.loading')}</figcaption>
              </figure>
            </CardContent>
          </Card>
        </section>

        <section aria-labelledby="ds-colours" className="flex flex-col gap-4">
          <h2 id="ds-colours" className="text-2xl text-fg">
            {t('design.colours')}
          </h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {ROLES.map(([role, cls]) => (
              <li key={role} className="overflow-hidden rounded-card border border-line bg-surface">
                <div className={`h-16 border-b border-line ${cls}`} />
                <div className="p-3">
                  <p className="font-mono text-xs text-fg">{role}</p>
                  <p className="text-xs text-fg-muted">{t(`design.roles.${role}`)}</p>
                </div>
              </li>
            ))}
          </ul>
          <h3 className="mt-4 text-lg text-fg">{t('design.booths')}</h3>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {BOOTHS.map(([state, cls]) => (
              <li key={state} className="flex flex-col items-center gap-2">
                <div className={cn('relative grid h-20 w-full place-items-center overflow-hidden rounded-booth border-[1.5px] text-sm font-semibold tabular-nums', cls)}>
                  B4
                  <span aria-hidden className={cn('absolute inset-x-0 bottom-0 h-[5px]', state === 'selected' ? 'bg-booth-selected-fg' : 'bg-booth-front')} />
                </div>
                <p className="text-xs text-fg-muted">{t(`design.boothStates.${state}`)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="ds-type" className="flex flex-col gap-4">
          <h2 id="ds-type" className="text-2xl text-fg">
            {t('design.type')}
          </h2>
          <Card>
            <CardContent className="flex flex-col divide-y divide-line">
              {SCALE.map(([key, cls]) => (
                <div key={key} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 py-3 first:pt-0 last:pb-0">
                  <span className="w-20 shrink-0 font-mono text-xs text-fg-muted">{key}</span>
                  <span className={cn('min-w-0 text-fg', cls)}>{key === 'kpi' ? formatFils(1111000) : t(key === 'body' || key === 'small' ? 'design.bodySample' : 'design.displaySample')}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>

        <section aria-labelledby="ds-components" className="flex flex-col gap-4">
          <h2 id="ds-components" className="text-2xl text-fg">
            {t('design.components')}
          </h2>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{t('design.buttons')}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-3">
                <Button>{t('design.primary')}</Button>
                <Button variant="secondary">{t('design.secondary')}</Button>
                <Button variant="ghost">{t('design.ghost')}</Button>
                <Button variant="accent">{t('design.accentCta')}</Button>
                <Button variant="danger">{t('design.destructive')}</Button>
                <Button variant="link">{t('design.link')}</Button>
                <Button disabled>{t('design.primary')}</Button>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{t('design.statusChips')}</CardTitle>
                <CardDescription>{t('design.money')}: <span className="tabular-nums">{formatFils(154000)}</span></CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="flex flex-wrap gap-2">
                  <Chip>{t('design.status.open')}</Chip>
                  <Chip tone="success">{t('design.status.paid')}</Chip>
                  <Chip tone="warning">{t('design.status.due')}</Chip>
                  <Chip tone="danger">{t('design.status.overdue')}</Chip>
                  <Chip tone="accent">{t('design.status.yours')}</Chip>
                </div>
                <div role="radiogroup" aria-label={t('design.filters')} className="flex flex-wrap gap-2">
                  {(['open', 'prime', 'corner'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      role="radio"
                      aria-checked={filter === f}
                      onClick={() => setFilter(f)}
                      className={cn(
                        'min-h-11 rounded-chip border px-4 text-sm transition-colors',
                        filter === f ? 'border-fg bg-fg text-canvas' : 'border-line text-fg-muted hover:text-fg',
                      )}
                    >
                      {t(`design.filter.${f}`)}
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex flex-col gap-5">
                <Field id="ds-name" label={t('design.fieldLabel')} hint={t('design.fieldHint')}>
                  {(aria) => <Input {...aria} defaultValue="Qahwa House" />}
                </Field>
                <Field id="ds-name-err" label={t('design.fieldLabel')} error={t('design.fieldError')}>
                  {(aria) => <Input {...aria} />}
                </Field>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex flex-col gap-3">
                <p className="text-sm font-medium text-fg">{t('design.segmentLabel')}</p>
                <Segmented
                  label={t('design.segmentLabel')}
                  value={mode}
                  onChange={setMode}
                  options={(['curated', 'instant', 'invite'] as const).map((v) => ({ value: v, label: t(`design.segment.${v}`) }))}
                />
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div className="rounded-card border border-line p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-fg-muted">{t('design.kpi.collected')}</p>
                    <p className="mt-1 font-display text-3xl tabular-nums text-fg">{formatFils(5280000)}</p>
                    <p className="text-[13px] text-success">+12%</p>
                  </div>
                  <div className="rounded-card border border-line p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-fg-muted">{t('design.kpi.overdue')}</p>
                    <p className="mt-1 font-display text-3xl tabular-nums text-fg">3</p>
                    <p className="text-[13px] text-danger">+1</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
          <EmptyState title={t('design.emptyTitle')} body={t('design.emptyBody')} action={<Button>{t('design.primary')}</Button>} />
          <p className="text-xs text-fg-muted">{t('disclaimer.short')}</p>
        </section>
      </main>
    </div>
  )
}
