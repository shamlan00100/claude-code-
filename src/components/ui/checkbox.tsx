import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface CheckboxProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: ReactNode
  hint?: ReactNode
  className?: string
  disabled?: boolean
}

/** A checkbox with its label as one 44px+ touch target. */
export function Checkbox({ checked, onChange, label, hint, className, disabled }: CheckboxProps) {
  return (
    <label className={cn('flex min-h-11 cursor-pointer items-start gap-3 py-2.5 text-sm text-fg', disabled && 'cursor-not-allowed opacity-60', className)}>
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="flex flex-col gap-0.5">
        <span>{label}</span>
        {hint && <span className="text-fg-muted">{hint}</span>}
      </span>
    </label>
  )
}
