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
import { formatFils } from '@/lib/money'
import { applyTheme, getTheme, THEMES, type ThemeName } from '@/lib/theme'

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
  ['danger', 'bg-danger'],
] as const

/** Living style guide: every token and base component, with a theme switcher. */
export function DesignPage() {
  const { t } = useTranslation()
  const [theme, setTheme] = useState<ThemeName>(getTheme)
  const [mode, setMode] = useState<'curated' | 'instant' | 'invite'>('curated')

  return (
    <div className="min-h-dvh">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-3">
          <Wordmark />
          <div className="w-full sm:w-80">
            <Segmented
              label={t('design.themeLabel')}
              value={theme}
              onChange={(v) => {
                setTheme(v)
                applyTheme(v)
              }}
              options={THEMES.map((name) => ({ value: name, label: t(`design.themes.${name}`) }))}
            />
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto flex max-w-5xl flex-col gap-12 px-5 py-10">
        <div>
          <h1 className="text-4xl text-fg sm:text-5xl">{t('design.title')}</h1>
          <p className="mt-3 max-w-2xl text-fg-muted">{t('design.intro')}</p>
        </div>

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
        </section>

        <section aria-labelledby="ds-type" className="flex flex-col gap-4">
          <h2 id="ds-type" className="text-2xl text-fg">
            {t('design.type')}
          </h2>
          <Card>
            <CardContent className="flex flex-col gap-4">
              <p className="font-display text-5xl leading-tight text-fg">{t('design.displaySample')}</p>
              <p className="font-display text-3xl text-fg">{t('design.displaySample')}</p>
              <p className="text-base text-fg">{t('design.bodySample')}</p>
              <p className="text-sm text-fg-muted">{t('design.bodySample')}</p>
              <p className="text-sm text-fg-muted">
                {t('design.numbersSample')}:{' '}
                <span className="tabular-nums text-fg">
                  {formatFils(120000)} · {formatFils(46200)} · {formatFils(1111000)}
                </span>
              </p>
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
                <Button variant="link">{t('design.link')}</Button>
                <Button disabled>{t('design.primary')}</Button>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{t('design.statusChips')}</CardTitle>
                <CardDescription>{t('design.money')}: <span className="tabular-nums">{formatFils(154000)}</span></CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Chip>{t('design.status.open')}</Chip>
                <Chip tone="success">{t('design.status.paid')}</Chip>
                <Chip tone="danger">{t('design.status.overdue')}</Chip>
                <Chip tone="accent">{t('design.status.held')}</Chip>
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
