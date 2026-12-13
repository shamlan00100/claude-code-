import * as React from 'react'
import { cn } from '@/lib/utils'

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'flex min-h-11 w-full rounded-control border border-sand bg-white px-3.5 text-base text-ink transition-colors placeholder:text-ink-soft/70 hover:border-ink-soft/50 focus-visible:border-champagne disabled:cursor-not-allowed disabled:bg-stone aria-[invalid=true]:border-clay',
        className,
      )}
      {...props}
    />
  ),
)
Input.displayName = 'Input'
