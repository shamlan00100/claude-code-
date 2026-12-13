import { cn } from '@/lib/utils'

/*
 * SOUQOS logo set (docs/SOUQOS-DESIGN.md §6). The mark is a U drawn as a small
 * floor plan: an aisle across the top, two booths below, one booth lit green.
 * Geometry is traced from the brand file on a 100×100 grid; never redraw it.
 * Below 48px the "simple" mark thickens the aisle and divider so they survive.
 */

type Tone = 'auto' | 'onInk' | 'muted'

const U_PATH =
  'M6 6H22V71Q22 79 30 79H70Q78 79 78 71V6H94V72A22 22 0 0 1 72 94H28A22 22 0 0 1 6 72Z'

function MarkShapes({ simple, tone, pulse }: { simple: boolean; tone: Tone; pulse?: boolean }) {
  const line = simple ? 6 : 3.5
  const ink = tone === 'onInk' ? 'fill-brand-paper' : tone === 'muted' ? 'fill-line' : 'fill-fg'
  const lit = tone === 'onInk' ? 'fill-brand-lit' : 'fill-brand-green'
  return (
    <>
      <path d={U_PATH} className={ink} />
      <rect x={22} y={45.5} width={56} height={line} className={ink} />
      <rect x={50.5 - line / 2} y={45.5} width={line} height={34} className={ink} />
      <rect
        x={57 + (simple ? 1 : 0)}
        y={54 + (simple ? 2 : 0)}
        width={simple ? 16 : 17}
        height={simple ? 17 : 20}
        rx={3}
        className={cn(lit, pulse && 'souqos-pulse')}
      />
    </>
  )
}

/** The bare mark. On loading screens pass `pulse` (off under reduced motion). */
export function SouqosMark({ size = 48, tone = 'auto', pulse, className, title }: { size?: number; tone?: Tone; pulse?: boolean; className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <MarkShapes simple={size < 48} tone={tone} pulse={pulse} />
    </svg>
  )
}

/** App icon: paper mark with the lit booth on an ink tile. */
export function SouqosIcon({ size = 40, className, title }: { size?: number; className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect width={100} height={100} rx={22} className="fill-brand-ink" />
      <g transform="translate(25 25) scale(0.5)">
        <MarkShapes simple={size < 48} tone="onInk" />
      </g>
    </svg>
  )
}

/**
 * The wordmark "SOUQOS": "SOUQ" in the foreground colour, "OS" always green.
 * `withMarkU` replaces the U with the mark (only at 48px and up).
 */
export function SouqosWordmark({ size = 32, withMarkU = false, tone = 'auto', tagline, className }: { size?: number; withMarkU?: boolean; tone?: 'auto' | 'onInk'; tagline?: string; className?: string }) {
  const markU = withMarkU && size >= 48
  const ink = tone === 'onInk' ? 'text-brand-paper' : 'text-fg'
  return (
    <span className={cn('inline-flex flex-col', className)}>
      <span
        className={cn('inline-flex items-baseline font-brand font-extrabold leading-none tracking-[-0.01em]', ink)}
        style={{ fontSize: size }}
        aria-label="SOUQOS"
        role="img"
      >
        <span aria-hidden>SO</span>
        {markU ? (
          <span aria-hidden className="inline-block self-center px-[0.02em]" style={{ height: '0.74em', width: '0.74em' }}>
            <SouqosMark size={size * 0.74} tone={tone} className="h-full w-full" />
          </span>
        ) : (
          <span aria-hidden>U</span>
        )}
        <span aria-hidden>Q</span>
        <span aria-hidden className="text-brand-green-text">
          OS
        </span>
      </span>
      {tagline && (
        <span className={cn('mt-[0.5em] text-[0.24em] font-semibold uppercase tracking-[0.14em]', tone === 'onInk' ? 'text-on-bar-muted' : 'text-fg-muted')} style={{ fontSize: Math.max(10, size * 0.24) }}>
          {tagline}
        </span>
      )}
    </span>
  )
}

/** Icon plus plain wordmark, for headers and the sign-in screen. */
export function SouqosLockup({ size = 22, tone = 'auto', tagline, className }: { size?: number; tone?: 'auto' | 'onInk'; tagline?: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-[0.45em]', className)} style={{ fontSize: size }}>
      <SouqosIcon size={Math.round(size * 1.45)} />
      <SouqosWordmark size={size} tone={tone} tagline={tagline} />
    </span>
  )
}
