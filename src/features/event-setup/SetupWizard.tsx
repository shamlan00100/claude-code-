import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, CircleAlert, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { EmptyState } from '@/components/layout/EmptyState'
import { cn } from '@/lib/utils'
import { useSetup, useSetupSource } from './hooks'
import { formErrors, publicPath, publishProblems, slugify, STEPS, stepsNeedingWork, type Step } from './logic'
import { StaleSetupError } from './source'
import { BasicsStep, BoothsStep, CategoriesStep, FormStep, PaymentsStep, PlanStep, ReviewStep } from './steps'
import type { EventSetup, PlanStats } from './types'

export function SetupWizardPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const [loaded, reload] = useSetup(id)
  if (loaded.status === 'loading')
    return (
      <p role="status" className="py-16 text-center text-sm text-fg-muted">
        {t('common.loading')}…
      </p>
    )
  if (loaded.status === 'error' || !loaded.data) return <EmptyState title={t('plan.notFound')} body="" />
  return <Wizard key={loaded.data.setup.version ?? 'v'} initial={loaded.data.setup} plan={loaded.data.plan} reload={reload} />
}

function Wizard({ initial, plan, reload }: { initial: EventSetup; plan: PlanStats | null; reload: () => void }) {
  const { t } = useTranslation()
  const source = useSetupSource()
  const navigate = useNavigate()
  const { step: stepParam } = useParams()
  const step: Step = (STEPS as readonly string[]).includes(stepParam ?? '') ? (stepParam as Step) : 'basics'
  const [s, setS] = useState(initial)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stale, setStale] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const published = initial.status !== 'draft'
  const needs = useMemo(() => stepsNeedingWork(s, plan), [s, plan])
  const problems = useMemo(() => publishProblems(s, plan), [s, plan])
  const link = published ? `${location.origin}${publicPath(s.orgSlug, s.basics.slug, s.inviteToken)}` : null

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const set = (fn: (x: EventSetup) => EventSetup) => {
    setS(fn)
    setDirty(true)
  }

  async function save(): Promise<boolean> {
    if (!dirty) return true
    if (formErrors(s.form.questions).size) {
      setError(t('setup.form.fixFirst'))
      return false
    }
    setSaving(true)
    setError(null)
    try {
      const clean = { ...s, basics: { ...s.basics, slug: slugify(s.basics.slug || s.basics.name) } }
      const version = await source.saveSetup(clean)
      setS({ ...clean, version })
      setDirty(false)
      return true
    } catch (e) {
      if (e instanceof StaleSetupError) setStale(true)
      else setError(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setSaving(false)
    }
  }

  async function go(next: Step) {
    if (await save()) navigate(`/org/events/${s.id}/setup/${next}`)
  }

  const i = STEPS.indexOf(step)
  const props = { s, set, plan, published }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link to="/org" className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-medium text-fg-muted hover:text-fg">
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t('setup.backToEvents')}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">{t('setup.title')}</p>
            <h1 className="mt-1 text-3xl leading-tight text-fg sm:text-4xl">{s.basics.name || t('setup.new.title')}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Chip tone={published ? 'success' : 'neutral'}>{t(`setup.status.${s.status}`)}</Chip>
              <span role="status" className="text-sm text-fg-muted">
                {saving ? `${t('setup.saving')}…` : dirty ? t('setup.unsaved') : t('setup.saved')}
              </span>
            </div>
          </div>
          <Button variant="secondary" disabled={!dirty || saving} onClick={save}>
            <Save aria-hidden />
            {t('setup.save')}
          </Button>
        </div>
        {error && (
          <p role="alert" className="rounded-control border border-danger/50 p-3 text-sm text-fg">
            {t('setup.saveFailed', { message: error })}
          </p>
        )}
        {stale && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-danger/50 p-3 text-sm text-fg">
            {t('setup.stale')}
            <Button variant="secondary" onClick={reload}>
              {t('setup.reload')}
            </Button>
          </div>
        )}
      </div>

      <div className="grid gap-8 lg:grid-cols-[16rem_1fr]">
        <nav aria-label={t('setup.stepsLabel')} className="min-w-0">
          <ol className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
            {STEPS.map((st, n) => {
              const current = st === step
              const attention = needs.has(st)
              return (
                <li key={st} className="shrink-0">
                  <button
                    type="button"
                    aria-current={current ? 'step' : undefined}
                    onClick={() => go(st)}
                    className={cn(
                      'flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-start text-sm transition-colors',
                      current ? 'bg-primary text-on-primary' : 'text-fg hover:bg-muted/60',
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-6 shrink-0 items-center justify-center rounded-chip border text-xs tabular-nums',
                        current ? 'border-on-primary/40' : 'border-line',
                      )}
                    >
                      {n + 1}
                    </span>
                    <span className="flex-1 whitespace-nowrap">{t(`setup.steps.${st}.title`)}</span>
                    {st !== 'review' &&
                      (attention ? (
                        <CircleAlert aria-label={t('setup.needsWork')} className={cn('size-4', current ? '' : 'text-danger')} />
                      ) : (
                        <Check aria-label={t('setup.done')} className={cn('size-4', current ? '' : 'text-success')} />
                      ))}
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>

        <section aria-labelledby="step-title" className="flex min-w-0 flex-col gap-6 rounded-card border border-line bg-surface p-5 sm:p-8">
          <header>
            <p className="text-xs font-medium uppercase tracking-wide text-fg-muted tabular-nums">{t('setup.stepOf', { n: i + 1, count: STEPS.length })}</p>
            <h2 id="step-title" className="mt-1 text-2xl text-fg">
              {t(`setup.steps.${step}.title`)}
            </h2>
            <p className="mt-1 text-sm text-fg-muted">{t(`setup.steps.${step}.intro`)}</p>
          </header>

          {step === 'basics' && <BasicsStep {...props} />}
          {step === 'plan' && <PlanStep {...props} />}
          {step === 'booths' && (
            <BoothsStep
              {...props}
              onApplySuggested={async () => {
                if (!(await save())) return 0
                const n = await source.applySuggestedTiers(s.id)
                reload()
                return n
              }}
            />
          )}
          {step === 'categories' && <CategoriesStep {...props} />}
          {step === 'form' && <FormStep {...props} />}
          {step === 'payments' && <PaymentsStep {...props} />}
          {step === 'review' && (
            <ReviewStep
              {...props}
              problems={problems}
              onGo={go}
              link={link}
              publishing={publishing}
              onPublish={async () => {
                if (!(await save())) return
                setPublishing(true)
                setError(null)
                try {
                  await source.publish(s.id)
                  reload()
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e))
                } finally {
                  setPublishing(false)
                }
              }}
            />
          )}

          <footer className="flex flex-wrap justify-between gap-3 border-t border-line pt-5">
            {i > 0 ? (
              <Button variant="ghost" onClick={() => go(STEPS[i - 1]!)}>
                <ArrowLeft aria-hidden className="rtl:rotate-180" />
                {t('setup.previous')}
              </Button>
            ) : (
              <span />
            )}
            {i < STEPS.length - 1 && (
              <Button onClick={() => go(STEPS[i + 1]!)} disabled={saving}>
                {t('setup.next')}
                <ArrowRight aria-hidden className="rtl:rotate-180" />
              </Button>
            )}
          </footer>
        </section>
      </div>
    </div>
  )
}
