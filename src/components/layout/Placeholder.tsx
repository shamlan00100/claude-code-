import { useTranslation } from 'react-i18next'

export function PageHeader({ title, actions }: { title: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
      <h1 className="text-3xl leading-tight text-fg sm:text-4xl">{title}</h1>
      {actions}
    </div>
  )
}

export function Placeholder({ title, milestone, area }: { title: string; milestone: string; area: 'org' | 'vendor' }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={title} />
      <div className="rounded-card border border-dashed border-line px-6 py-12 text-center">
        <p className="text-sm text-fg-muted">{t(`${area}.placeholder`)}</p>
        <p className="mt-1 text-sm font-medium text-fg">{t('common.comingSoon', { milestone })}</p>
      </div>
    </div>
  )
}
