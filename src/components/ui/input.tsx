import * as React from 'react'
import { cn } from '@/lib/utils'

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'flex min-h-11 w-full rounded-control border border-line bg-surface px-3.5 text-base text-fg transition-colors placeholder:text-fg-muted/70 hover:border-fg-muted/50 focus-visible:border-accent disabled:cursor-not-allowed disabled:bg-muted aria-[invalid=true]:border-danger',
        className,
      )}
      {...props}
    />
  ),
)
Input.displayName = 'Input'
