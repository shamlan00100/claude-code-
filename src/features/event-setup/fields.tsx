import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { filsToInput, parseBhd } from './logic'

/** A BHD amount typed as text, stored as integer fils. Commits on every valid keystroke. */
export function MoneyInput({ id, value, onChange, label, className }: { id: string; value: number | null; onChange: (fils: number | null) => void; label?: string; className?: string }) {
  const { t } = useTranslation()
  const [text, setText] = useState(filsToInput(value))
  const [bad, setBad] = useState(false)
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <Input
        id={id}
        inputMode="decimal"
        aria-label={label}
        className="tabular-nums"
        value={text}
        aria-invalid={bad || undefined}
        aria-describedby={bad ? `${id}-err` : undefined}
        onChange={(e) => {
          setText(e.target.value)
          const fils = e.target.value.trim() === '' ? null : parseBhd(e.target.value)
          if (fils !== null || e.target.value.trim() === '') onChange(fils)
        }}
        onBlur={() => {
          const fils = text.trim() === '' ? null : parseBhd(text)
          setBad(text.trim() !== '' && fils === null)
          if (fils !== null) setText(filsToInput(fils))
        }}
      />
      {bad && (
        <p id={`${id}-err`} role="alert" className="text-sm text-danger">
          {t('setup.booths.priceInvalid')}
        </p>
      )}
    </div>
  )
}

/** A whole or decimal number; empty means null. */
export function NumberInput({
  id, value, onChange, min, max, step = 1, label, className, allowEmpty = false, describedBy,
}: {
  id: string; value: number | null; onChange: (n: number | null) => void; min?: number; max?: number; step?: number
  label?: string; className?: string; allowEmpty?: boolean; describedBy?: string
}) {
  const [text, setText] = useState(value === null ? '' : String(value))
  return (
    <Input
      id={id}
      type="number"
      inputMode={step < 1 ? 'decimal' : 'numeric'}
      min={min}
      max={max}
      step={step}
      aria-label={label}
      aria-describedby={describedBy}
      className={cn('tabular-nums', className)}
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        if (e.target.value === '') return allowEmpty ? onChange(null) : undefined
        const n = Number(e.target.value)
        if (Number.isFinite(n)) onChange(Math.min(max ?? n, Math.max(min ?? n, n)))
      }}
      onBlur={() => setText(value === null ? '' : String(value))}
    />
  )
}

/** A titled group inside a step. */
export function Section({ title, hint, children, action }: { title: string; hint?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-line pt-6 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="font-display text-xl text-fg">{title}</h3>
          {hint && <p className="mt-1 text-sm text-fg-muted">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}
