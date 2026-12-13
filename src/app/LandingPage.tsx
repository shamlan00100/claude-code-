import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { SouqosWordmark } from '@/components/brand/Logo'

export function LandingPage() {
  const { t } = useTranslation()
  const doors = [
    { to: '/org', title: t('landing.organizerTitle'), body: t('landing.organizerBody'), cta: t('landing.organizerCta') },
    { to: '/v', title: t('landing.vendorTitle'), body: t('landing.vendorBody'), cta: t('landing.vendorCta') },
  ]
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col justify-center px-5 py-12">
      <SouqosWordmark size={56} withMarkU tagline={t('brand.descriptor')} />
      <h1 className="mt-10 max-w-2xl text-[28px] leading-[34px] text-fg sm:text-5xl sm:leading-[1.08]">{t('brand.tagline')}</h1>
      <div className="mt-12 grid gap-4 sm:grid-cols-2">
        {doors.map((d) => (
          <section key={d.to} className="flex flex-col gap-3 rounded-card border border-line bg-surface p-6 sm:p-8">
            <h2 className="text-2xl text-fg">{d.title}</h2>
            <p className="text-sm leading-relaxed text-fg-muted">{d.body}</p>
            <Link to={d.to} className={cn(buttonVariants(), 'mt-4 w-full sm:w-fit')}>
              {d.cta}
              <ArrowRight aria-hidden className="rtl:rotate-180" />
            </Link>
          </section>
        ))}
      </div>
      <Link to="/design" className="mt-8 inline-flex min-h-11 w-fit items-center rounded-control text-sm text-fg-muted underline decoration-line underline-offset-4 hover:text-fg">
        {t('design.openGuide')}
      </Link>
    </main>
  )
}
