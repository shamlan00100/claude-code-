import type { HTMLAttributes } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

// Status badge: a 10% tint with solid text in the status colour. Always carries a word, never colour alone.
const chipVariants = cva('inline-flex min-h-6 items-center gap-1.5 rounded-chip px-2.5 text-[11px] font-semibold uppercase leading-4 tracking-[0.06em]', {
  variants: {
    tone: {
      neutral: 'bg-muted text-fg-muted',
      success: 'bg-success/10 text-success',
      danger: 'bg-danger/10 text-danger',
      warning: 'bg-warning/10 text-warning',
      accent: 'bg-accent/10 text-accent-2',
    },
  },
  defaultVariants: { tone: 'neutral' },
})

export function Chip({ className, tone, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof chipVariants>) {
  return <span className={cn(chipVariants({ tone }), className)} {...props} />
}
