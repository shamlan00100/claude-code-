import { cn } from '@/lib/utils'

interface SegmentedProps<T extends string> {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  /** On the ink brand bar: a dark track with a light active segment. */
  onBar?: boolean
}

/** Two-to-four way toggle rendered as a radiogroup. */
export function Segmented<T extends string>({ label, value, options, onChange, onBar }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('grid auto-cols-fr grid-flow-col gap-1 rounded-control border p-1', onBar ? 'border-bar-track bg-bar-track' : 'border-line bg-muted/50')}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'min-h-11 rounded-[8px] text-sm font-medium transition-colors',
            value === o.value
              ? onBar
                ? 'bg-bar-active text-on-bar-active'
                : 'bg-surface text-fg shadow-raised'
              : onBar
                ? 'text-on-bar-muted hover:text-on-bar'
                : 'text-fg-muted hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
