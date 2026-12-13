import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Section } from '@/features/event-setup/fields'
import { BusinessForm, ColoursEditor, DocumentsEditor, LogoEditor, PhotosEditor } from './components'
import { useVendorDocuments, useVendorProfile } from './hooks'
import { completeness } from './logic'

/** /v/profile — everything from sign-up, plus photos and the CR number, editable any time. */
export function VendorProfilePage() {
  const { t } = useTranslation()
  const { state, setProfile } = useVendorProfile()
  const [docs, setDocs] = useVendorDocuments()
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [suggestions, setSuggestions] = useState<string[]>([])
  if (state.status !== 'ready' || !state.profile) {
    return <p role="status" className="text-sm text-fg-muted">{t('common.loading')}</p>
  }
  const p = state.profile
  const score = completeness(p, docs.status === 'ready' ? docs.data.length : 0)

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <h1 className="font-display text-3xl text-fg">{t('profile.title')}</h1>
        <p className="text-fg-muted">{t('profile.subtitle')}</p>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-sm">
            <span id="profile-complete" className="text-fg-muted">
              {t('profile.complete')}
            </span>
            <span className="tabular-nums text-fg">{score}%</span>
          </div>
          <div
            role="progressbar"
            aria-labelledby="profile-complete"
            aria-valuenow={score}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1 overflow-hidden rounded-chip bg-line"
          >
            <div className="h-full bg-accent" style={{ width: `${score}%` }} />
          </div>
        </div>
      </header>

      <Section title={t('profile.sections.business')}>
        <BusinessForm
          key={p.id}
          profile={p}
          withCr
          submitLabel={t('profile.save')}
          onSaved={(x) => {
            setProfile(x)
            setSavedAt(Date.now())
          }}
          footer={
            savedAt ? (
              <p role="status" className="text-sm text-success">
                {t('profile.saved')}
              </p>
            ) : null
          }
        />
      </Section>
      <Section title={t('onboarding.logo.title')} hint={t('profile.logoHint')}>
        <LogoEditor profile={p} onChange={setProfile} onColours={setSuggestions} />
      </Section>
      <Section title={t('onboarding.colours.title')}>
        <ColoursEditor profile={p} suggestions={suggestions} onChange={setProfile} />
      </Section>
      <Section title={t('profile.sections.photos')} hint={t('profile.photosHint')}>
        <PhotosEditor profile={p} onChange={setProfile} />
      </Section>
      <Section title={t('profile.sections.documents')} hint={t('profile.documentsHint')}>
        {docs.status === 'ready' ? (
          <DocumentsEditor docs={docs.data} onChange={setDocs} />
        ) : docs.status === 'error' ? (
          <p role="alert" className="text-sm text-danger">{t('onboarding.errors.load')}</p>
        ) : (
          <p className="text-sm text-fg-muted">{t('common.loading')}</p>
        )}
      </Section>
    </div>
  )
}
