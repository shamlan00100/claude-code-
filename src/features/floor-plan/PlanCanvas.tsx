import { memo, useMemo, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { formatFils } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { Side } from './layout/engine'
import { footfallField } from './layout/footfall'
import { flowPaths, initials, type BoothView } from './plan-logic'
import type { PlanData } from './types'

interface PlanCanvasProps {
  plan: PlanData
  booths: BoothView[]
  /** Pixels per metre. */
  scale: number
  selectedId: string | null
  isMatch: (b: BoothView) => boolean
  showFlow: boolean
  showFootfall: boolean
  onSelect: (id: string) => void
  /** Booth id → the vendor's choice rank. */
  ranks?: Record<string, number>
}

const PAD = 1.5 // metres around the hall
const FOOT = 3 // metres below the hall for the entrance label and scale bar

function frontEdge(b: { x: number; y: number; width: number; depth: number }, side: Side) {
  const inset = 0.12
  if (side === 'n') return { x1: b.x + inset, y1: b.y + inset, x2: b.x + b.width - inset, y2: b.y + inset }
  if (side === 's') return { x1: b.x + inset, y1: b.y + b.depth - inset, x2: b.x + b.width - inset, y2: b.y + b.depth - inset }
  if (side === 'e') return { x1: b.x + b.width - inset, y1: b.y + inset, x2: b.x + b.width - inset, y2: b.y + b.depth - inset }
  return { x1: b.x + inset, y1: b.y + inset, x2: b.x + inset, y2: b.y + b.depth - inset }
}

const HEAT_LEVELS = 9

/** The footfall field as merged horizontal runs of equal heat band, ready to draw. */
function heatRuns(plan: PlanData) {
  const f = footfallField(plan.floor, plan.booths, plan.landmarks)
  const runs: { x: number; y: number; w: number; level: number }[] = []
  for (let r = 0; r < f.rows; r++) {
    let start = 0, level = -1
    for (let c = 0; c <= f.cols; c++) {
      const v = c < f.cols ? f.values[r * f.cols + c]! : -1
      const l = v < 0 ? -1 : Math.min(HEAT_LEVELS - 1, Math.floor(v * HEAT_LEVELS))
      if (l !== level) {
        if (level >= 0) runs.push({ x: start * f.res, y: r * f.res, w: (c - start) * f.res, level })
        start = c
        level = l
      }
    }
  }
  return { runs, res: f.res }
}

const shortPrice = (fils: number) => String(Math.round(fils / 1000))

/** The hall drawn in metres. Booths are real buttons for keyboard and screen-reader users. */
export const PlanCanvas = memo(function PlanCanvas({
  plan, booths, scale, selectedId, isMatch, showFlow, showFootfall, onSelect, ranks,
}: PlanCanvasProps) {
  const { t } = useTranslation()
  const { width: W, depth: D } = plan.floor
  const heat = useMemo(() => (showFootfall ? heatRuns(plan) : null), [showFootfall, plan])
  const paths = useMemo(() => (showFlow ? flowPaths(plan.landmarks, plan.booths, W, D) : []), [showFlow, plan, W, D])
  // Zone names go top-left, else bottom-left, else top-right: wherever no booth or landmark sits.
  const zoneLabels = useMemo(
    () =>
      plan.zones.map((z) => {
        const w = z.name.length * 0.55 + 0.4
        const spots = [
          { x: z.x + 0.6, y: z.y + 1.05 },
          { x: z.x + 0.6, y: z.y + z.depth - 0.45 },
          { x: z.x + z.width - 0.6 - w, y: z.y + 1.05 },
        ]
        const free = (s: { x: number; y: number }) =>
          ![...plan.booths, ...plan.landmarks.filter((l) => l.width > 0)].some(
            (o) => s.x < o.x + o.width && o.x < s.x + w && s.y - 0.75 < o.y + o.depth && o.y < s.y + 0.2,
          )
        return { z, label: spots.find(free) ?? null }
      }),
    [plan],
  )
  const ordered = useMemo(() => [...booths].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })), [booths])

  const key = (e: KeyboardEvent, id: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelect(id)
    }
  }
  const aria = (b: BoothView) => {
    const state =
      b.status === 'held'
        ? t('plan.stateHeld')
        : b.taken
          ? b.occupant?.businessName
            ? t('plan.stateTakenBy', { name: b.occupant.businessName })
            : t('plan.stateTaken')
          : t('plan.stateOpen', { price: b.priceFils !== null ? formatFils(b.priceFils) : '' })
    const label = t('plan.boothAria', { label: b.label, state })
    return ranks?.[b.id] !== undefined ? `${label}. ${t('booking.choiceN', { n: ranks[b.id] })}` : label
  }

  return (
    <svg
      role="group"
      aria-label={t('plan.mapLabel', { name: plan.event.name })}
      width={(W + 2 * PAD) * scale}
      height={(D + PAD + FOOT) * scale}
      viewBox={`${-PAD} ${-PAD} ${W + 2 * PAD} ${D + PAD + FOOT}`}
      className="block select-none font-sans"
    >
      <defs>
        <filter id="heat-blur" x={-PAD} y={-PAD} width={W + 2 * PAD} height={D + 2 * PAD} filterUnits="userSpaceOnUse">
          <feGaussianBlur stdDeviation={0.45} />
        </filter>
        <marker id="flow-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto">
          <path d="M0 0L10 5L0 10z" className="fill-primary" />
        </marker>
      </defs>

      {/* Hall walls */}
      <rect x={0} y={0} width={W} height={D} rx={0.3} className="fill-surface stroke-fg" strokeWidth={0.18} />

      {/* Zones */}
      {zoneLabels.map(({ z, label }) => (
        <g key={z.id} aria-hidden>
          <rect
            x={z.x + 0.15} y={z.y + 0.15} width={z.width - 0.3} height={z.depth - 0.3} rx={0.4}
            className="fill-accent-2/5 stroke-accent-2/50" strokeWidth={0.06} strokeDasharray="0.4 0.3"
          />
          {label && (
            <text x={label.x} y={label.y} fontSize={0.7} className="fill-fg-muted font-medium uppercase" letterSpacing={0.08}>
              {z.name}
            </text>
          )}
        </g>
      ))}

      {/* Footfall heat over the whole walkable floor, behind booths */}
      {heat && (
        <g aria-hidden filter="url(#heat-blur)" className="fill-accent">
          {heat.runs.map((r, i) => (
            <rect key={i} x={r.x} y={r.y} width={r.w} height={heat.res + 0.02} opacity={0.05 + Math.pow(r.level / (HEAT_LEVELS - 1), 1.3) * 0.8} />
          ))}
        </g>
      )}

      {/* Landmarks */}
      {plan.landmarks.map((l) => {
        const label = l.label ?? t(`plan.landmarks.${l.kind}`, { defaultValue: '' })
        if (l.width === 0 || l.depth === 0) {
          return (
            <text key={l.id} aria-hidden x={l.x} y={l.y} fontSize={0.6} className="fill-fg-muted uppercase" letterSpacing={0.1}>
              {label}
            </text>
          )
        }
        if (l.kind === 'entrance' || l.kind === 'exit') {
          const onFront = l.y + l.depth >= D - 0.05
          return (
            <g key={l.id} aria-hidden>
              <rect x={l.x} y={l.y} width={l.width} height={l.depth} className="fill-primary/15" />
              <line
                x1={l.x} y1={onFront ? D : l.y} x2={l.x + l.width} y2={onFront ? D : l.y}
                className="stroke-surface" strokeWidth={0.3}
              />
              {onFront && (
                <text x={l.x + l.width / 2} y={D + 1.3} textAnchor="middle" fontSize={0.75} className="fill-fg font-semibold uppercase" letterSpacing={0.12}>
                  {label}
                </text>
              )}
              {!onFront && (
                <text x={l.x + l.width + 0.4} y={l.y + l.depth / 2 + 0.25} fontSize={0.6} className="fill-fg-muted uppercase">
                  {label}
                </text>
              )}
            </g>
          )
        }
        const big = l.width >= 4 && l.depth >= 2.5
        return (
          <g key={l.id} aria-hidden>
            <rect x={l.x} y={l.y} width={l.width} height={l.depth} rx={0.35} className="fill-muted stroke-line" strokeWidth={0.06} />
            <text
              x={l.x + l.width / 2} y={l.y + l.depth / 2 + (big ? 0.3 : 0.22)} textAnchor="middle"
              fontSize={big ? 0.85 : Math.min(0.6, l.width / Math.max(label.length, 1) / 0.55)}
              className="fill-fg-muted font-medium"
            >
              {label}
            </text>
          </g>
        )
      })}

      {/* Visitor flow */}
      {paths.map((p, i) => (
        <polyline
          key={i} aria-hidden points={p.map((pt) => `${pt.x},${pt.y}`).join(' ')} fill="none"
          className="stroke-primary" strokeWidth={0.16} strokeDasharray="0.05 0.55" strokeLinecap="round" strokeLinejoin="round"
          markerEnd="url(#flow-arrow)" opacity={0.85}
        />
      ))}

      {/* Booths */}
      {ordered.map((b) => {
        const selected = b.id === selectedId
        const match = isMatch(b)
        const edge = frontEdge(b, b.front)
        const short = b.occupant?.businessName ? initials(b.occupant.businessName) : b.occupant?.category.slice(0, 3) ?? ''
        return (
          <g
            key={b.id}
            role="button"
            tabIndex={0}
            aria-label={aria(b)}
            aria-pressed={selected}
            onClick={() => onSelect(b.id)}
            onKeyDown={(e) => key(e, b.id)}
            className={cn('cursor-pointer outline-none [&:focus-visible>rect:first-child]:stroke-accent', !match && !selected && 'opacity-25')}
          >
            <rect
              x={b.x + 0.06} y={b.y + 0.06} width={b.width - 0.12} height={b.depth - 0.12} rx={0.24}
              strokeWidth={0.09}
              strokeDasharray={b.status === 'held' ? '0.3 0.2' : undefined}
              className={cn(
                selected
                  ? 'fill-booth-selected stroke-booth-selected'
                  : b.taken || b.status === 'held'
                    ? 'fill-booth-taken stroke-booth-open-line'
                    : b.prime
                      ? 'fill-booth-prime stroke-booth-prime-line'
                      : 'fill-booth-open stroke-booth-open-line',
              )}
            />
            {/* Selected halo, the same green as the logo's lit booth. */}
            {selected && (
              <rect
                aria-hidden x={b.x - 0.12} y={b.y - 0.12} width={b.width + 0.24} height={b.depth + 0.24} rx={0.4}
                fill="none" strokeWidth={0.2} className="stroke-booth-selected/40"
              />
            )}
            <line {...edge} strokeWidth={0.26} strokeLinecap="round" className={selected ? 'stroke-booth-selected-fg' : 'stroke-booth-front'} />
            <text
              x={b.x + b.width / 2} y={b.y + b.depth / 2 - (b.depth >= 2.5 ? 0.15 : -0.25)} textAnchor="middle" fontSize={0.78}
              className={cn('font-semibold tabular-nums', selected ? 'fill-booth-selected-fg' : b.taken ? 'fill-booth-taken-fg' : 'fill-fg')}
            >
              {b.label}
            </text>
            {b.depth >= 2.5 && (
              <text
                x={b.x + b.width / 2} y={b.y + b.depth / 2 + 0.75} textAnchor="middle" fontSize={0.58}
                className={cn('tabular-nums', selected ? 'fill-booth-selected-fg' : b.taken ? 'fill-booth-taken-fg' : 'fill-fg-muted')}
              >
                {b.taken ? short : b.priceFils !== null ? shortPrice(b.priceFils) : ''}
              </text>
            )}
            {ranks?.[b.id] !== undefined && (
              <g aria-hidden>
                <circle cx={b.x + 0.7} cy={b.y + 0.7} r={0.62} strokeWidth={0.1} className="fill-primary stroke-surface" />
                <text x={b.x + 0.7} y={b.y + 0.98} textAnchor="middle" fontSize={0.8} className="fill-on-primary font-semibold tabular-nums">
                  {ranks[b.id]}
                </text>
              </g>
            )}
          </g>
        )
      })}

      {/* Scale bar: 10 m */}
      <g aria-hidden transform={`translate(0 ${D + 1.6})`}>
        <line x1={0} y1={0} x2={10} y2={0} className="stroke-fg-muted" strokeWidth={0.08} />
        <line x1={0} y1={-0.25} x2={0} y2={0.25} className="stroke-fg-muted" strokeWidth={0.08} />
        <line x1={10} y1={-0.25} x2={10} y2={0.25} className="stroke-fg-muted" strokeWidth={0.08} />
        <text x={10.4} y={0.22} fontSize={0.6} className="fill-fg-muted tabular-nums">10 m</text>
      </g>
    </svg>
  )
})
