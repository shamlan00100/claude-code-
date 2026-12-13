import type { HTMLAttributes } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

// Text stays in the foreground colour for contrast; the tone shows in the dot and border.
const chipVariants = cva(
  'inline-flex min-h-7 items-center gap-1.5 rounded-chip border bg-surface px-3 text-xs font-medium text-fg before:size-1.5 before:rounded-chip before:content-[""]',
  {
    variants: {
      tone: {
        neutral: 'border-line before:bg-fg-muted',
        success: 'border-success/50 before:bg-success',
        danger: 'border-danger/50 before:bg-danger',
        accent: 'border-accent/60 before:bg-accent',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
)

export function Chip({ className, tone, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof chipVariants>) {
  return <span className={cn(chipVariants({ tone }), className)} {...props} />
}
