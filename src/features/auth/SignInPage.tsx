import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Segmented } from '@/components/ui/segmented'
import { useAuth } from './auth-context'
import { OtpForm } from './OtpForm'
import { DEV_OTP } from './adapters'
import type { Area } from './types'
import { SouqosLockup } from '@/components/brand/Logo'

export function SignInPage({ area }: { area: Area }) {
  const { t } = useTranslation()
  const { session, adapter } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [channel, setChannel] = useState<'phone' | 'email'>(area === 'org' ? 'email' : 'phone')
  const from = (location.state as { from?: string } | null)?.from ?? `/${area}`

  if (session) return <Navigate to={from} replace />

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 py-8">
      <Link
        to="/"
        className="-ms-2 inline-flex min-h-11 w-fit items-center gap-2 rounded-control px-2 text-sm text-fg-muted hover:text-fg"
      >
        <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
        {t('auth.backHome')}
      </Link>
      <div className="mt-6 sm:mt-14">
        <SouqosLockup size={28} tagline={t('brand.descriptor')} />
      </div>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{area === 'org' ? t('auth.organizerTitle') : t('auth.vendorTitle')}</CardTitle>
          <CardDescription>{area === 'org' ? t('auth.organizerBody') : t('auth.vendorBody')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {area === 'org' && (
            <Segmented
              label={t('auth.methodLabel')}
              value={channel}
              onChange={setChannel}
              options={[
                { value: 'email', label: t('auth.methodEmail') },
                { value: 'phone', label: t('auth.methodPhone') },
              ]}
            />
          )}
          <OtpForm key={channel} channel={channel} onSignedIn={() => navigate(from, { replace: true })} />
        </CardContent>
      </Card>
      {adapter.name === 'dev' && (
        <p className="mt-4 text-center text-xs text-fg-muted">
          {t('auth.devMode', { code: DEV_OTP })}
        </p>
      )}
    </main>
  )
}
