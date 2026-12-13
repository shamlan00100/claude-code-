import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/field'
import { toE164 } from '@/lib/phone'
import { useAuth } from './auth-context'
import { AuthNotConfiguredError, type Destination } from './types'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

interface OtpFormProps {
  channel: 'phone' | 'email'
  onSignedIn: () => void
}

/** Two steps: enter phone/email → enter the 6-digit code. */
export function OtpForm({ channel, onSignedIn }: OtpFormProps) {
  const { t } = useTranslation()
  const { adapter } = useAuth()
  const uid = useId()
  const [value, setValue] = useState('')
  const [code, setCode] = useState('')
  const [dest, setDest] = useState<Destination | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const describeError = (e: unknown, fallback: string) =>
    e instanceof AuthNotConfiguredError ? t('auth.errors.notConfigured') : fallback

  async function send(e?: FormEvent) {
    e?.preventDefault()
    setError(null)
    let next: Destination
    if (channel === 'phone') {
      const phone = toE164(value)
      if (!phone) return setError(t('auth.errors.invalidPhone'))
      next = { kind: 'phone', phone }
    } else {
      const email = value.trim().toLowerCase()
      if (!EMAIL_RE.test(email)) return setError(t('auth.errors.invalidEmail'))
      next = { kind: 'email', email }
    }
    setBusy(true)
    try {
      await adapter.sendCode(next)
      setDest(next)
      setCode('')
    } catch (err) {
      setError(describeError(err, t('auth.errors.sendFailed')))
    } finally {
      setBusy(false)
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault()
    if (!dest) return
    setError(null)
    if (!/^\d{6}$/.test(code)) return setError(t('auth.errors.invalidCode'))
    setBusy(true)
    try {
      await adapter.verifyCode(dest, code)
      onSignedIn()
    } catch (err) {
      setError(describeError(err, t('auth.errors.verifyFailed')))
    } finally {
      setBusy(false)
    }
  }

  if (!dest) {
    return (
      <form onSubmit={send} noValidate className="flex flex-col gap-5">
        <Field
          id={`${uid}-dest`}
          label={channel === 'phone' ? t('auth.phoneLabel') : t('auth.emailLabel')}
          hint={channel === 'phone' ? t('auth.phoneHint') : undefined}
          error={error}
        >
          {(aria) => (
            <Input
              {...aria}
              type={channel === 'phone' ? 'tel' : 'email'}
              inputMode={channel === 'phone' ? 'tel' : 'email'}
              autoComplete={channel === 'phone' ? 'tel' : 'email'}
              dir="ltr"
              value={value}
              onChange={(e) => {
                setValue(e.target.value)
                if (error) setError(null)
              }}
              className="tabular-nums"
            />
          )}
        </Field>
        <Button type="submit" disabled={busy} className="w-full">
          {t('auth.sendCode')}
        </Button>
      </form>
    )
  }

  const shown = dest.kind === 'phone' ? dest.phone : dest.email
  return (
    <form onSubmit={verify} noValidate className="flex flex-col gap-5">
      <p className="text-sm text-fg-muted" aria-live="polite">
        {t('auth.codeSentTo', { destination: shown })}
      </p>
      <Field id={`${uid}-code`} label={t('auth.codeLabel')} error={error}>
        {(aria) => (
          <Input
            {...aria}
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            dir="ltr"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, ''))
              if (error) setError(null)
            }}
            className="text-center text-lg tracking-[0.4em] tabular-nums"
          />
        )}
      </Field>
      <Button type="submit" disabled={busy} className="w-full">
        {t('auth.verify')}
      </Button>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="link" onClick={() => setDest(null)} className="min-h-11">
          {t('auth.changeDestination')}
        </Button>
        <Button variant="link" onClick={() => void send()} disabled={busy} className="min-h-11">
          {t('auth.resend')}
        </Button>
      </div>
    </form>
  )
}
