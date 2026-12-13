import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { Wordmark } from '@/components/layout/Wordmark'
import { SkipLink } from '@/components/layout/SkipLink'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { BusinessForm, ColoursEditor, DocumentsEditor, LogoEditor } from './components'
import { useVendorDocuments, useVendorProfile, useVendorSource } from './hooks'
import { ONBOARDING_STEPS, resumeStep, safeNext, type OnboardingStep } from './logic'
import type { VendorProfile } from './types'

/** /v/welcome — three short steps; only the first is required. */
export function OnboardingPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const navigate = useNavigate()
  const { state, setProfile } = useVendorProfile()
  const profile = state.status === 'ready' ? state.profile : null
  const [step, setStep] = useState<OnboardingStep | null>(null)
  const current: OnboardingStep = step ?? resumeStep(profile)
  const index = ONBOARDING_STEPS.indexOf(current)
  const heading = useRef<HTMLHeadingElement>(null)
  const [finishing, setFinishing] = useState(false)
  const [finishError, setFinishError] = useState(false)
  const source = useVendorSource()

  useEffect(() => {
    if (step) heading.current?.focus()
  }, [step])

  if (state.status === 'loading') {
    return (
      <div role="status" className="grid min-h-dvh place-items-center text-sm text-fg-muted">
        {t('common.loading')}
      </div>
    )
  }
  if (profile?.onboardedAt && !finishing) return <Navigate to={next} replace />

  const finish = async () => {
    setFinishing(true)
    setFinishError(false)
    try {
      const p = await source.finishOnboarding()
      setProfile(p)
      navigate(next, { replace: true })
    } catch {
      setFinishError(true)
      setFinishing(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="bg-bar pt-[env(safe-area-inset-top)] text-on-bar">
        <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-3 px-4">
          <Wordmark to="/v/welcome" tone="onInk" />
          <p className="text-sm text-on-bar-muted tabular-nums">{t('onboarding.stepOf', { n: index + 1, total: ONBOARDING_STEPS.length })}</p>
        </div>
      </header>
      <main id="main" className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 pt-6 pb-16">
        <ol className="grid grid-cols-3 gap-2" aria-label={t('onboarding.progress')}>
          {ONBOARDING_STEPS.map((s, i) => (
            <li key={s} className="flex flex-col gap-2">
              <span aria-hidden className={cn('h-1 rounded-chip', i <= index ? 'bg-accent' : 'bg-line')} />
              <span className={cn('text-xs', i === index ? 'font-medium text-fg' : 'text-fg-muted')}>
                {t(`onboarding.steps.${s}`)}
                {i < index && <span className="sr-only"> ({t('onboarding.done')})</span>}
                {i === index && <span className="sr-only"> ({t('onboarding.current')})</span>}
              </span>
            </li>
          ))}
        </ol>

        <div className="flex flex-col gap-2">
          <h1 ref={heading} tabIndex={-1} className="font-display text-3xl text-fg outline-none">
            {t(`onboarding.${current}.title`)}
          </h1>
          <p className="text-fg-muted">{t(`onboarding.${current}.body`)}</p>
        </div>

        {current === 'business' && (
          <BusinessForm
            profile={profile}
            submitLabel={t('common.continue')}
            onSaved={(p) => {
              setProfile(p)
              setStep('brand')
            }}
          />
        )}

        {current === 'brand' && profile && <BrandStep profile={profile} onChange={setProfile} />}
        {current === 'documents' && profile && <DocumentsStep />}

        {current !== 'business' && (
          <div className="flex flex-col gap-3 border-t border-line pt-6">
            {finishError && (
              <p role="alert" className="text-sm text-danger">
                {t('onboarding.errors.save')}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button variant="ghost" onClick={() => setStep(ONBOARDING_STEPS[index - 1]!)}>
                <ArrowLeft aria-hidden className="rtl:rotate-180" />
                {t('common.back')}
              </Button>
              {current === 'brand' ? (
                <Button onClick={() => setStep('documents')}>
                  {profile?.logo || profile?.brandColours.length ? t('common.continue') : t('onboarding.skip')}
                </Button>
              ) : (
                <Button disabled={finishing} onClick={() => void finish()}>
                  {finishing ? `${t('onboarding.saving')}…` : t('onboarding.finish')}
                </Button>
              )}
            </div>
            <p className="text-sm text-fg-muted">{t('onboarding.later')}</p>
          </div>
        )}
      </main>
    </div>
  )
}

function BrandStep({ profile, onChange }: { profile: VendorProfile; onChange: (p: VendorProfile) => void }) {
  const { t } = useTranslation()
  const [suggestions, setSuggestions] = useState<string[]>([])
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3" aria-labelledby="ob-logo">
        <h2 id="ob-logo" className="font-display text-xl text-fg">
          {t('onboarding.logo.title')}
        </h2>
        <LogoEditor profile={profile} onChange={onChange} onColours={setSuggestions} />
      </section>
      <section className="flex flex-col gap-3" aria-labelledby="ob-colours">
        <h2 id="ob-colours" className="font-display text-xl text-fg">
          {t('onboarding.colours.title')}
        </h2>
        <ColoursEditor profile={profile} suggestions={suggestions} onChange={onChange} />
      </section>
    </div>
  )
}

function DocumentsStep() {
  const { t } = useTranslation()
  const [docs, setDocs] = useVendorDocuments()
  if (docs.status === 'loading') return <p className="text-sm text-fg-muted">{t('common.loading')}</p>
  if (docs.status === 'error') return <p role="alert" className="text-sm text-danger">{t('onboarding.errors.load')}</p>
  return <DocumentsEditor docs={docs.data} onChange={setDocs} />
}
