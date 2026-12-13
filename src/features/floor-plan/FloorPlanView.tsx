import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Footprints, Minus, Plus, Route, Scan } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Card } from '@/components/ui/card'
import { BoothPanel } from './BoothPanel'
import { PlanCanvas } from './PlanCanvas'
import { boothViews, filterCounts, FILTERS, matchesFilter, type BoothView, type FilterKey } from './plan-logic'
import type { PlanData, Viewer } from './types'

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4]
/** Metres drawn around the hall by PlanCanvas (padding, entrance label and scale bar). */
const EXTRA_W = 3
const EXTRA_D = 4.5

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

function useIsDesktop() {
  const query = '(min-width: 1024px)'
  const [desktop, setDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches)
  useEffect(() => {
    const mq = window.matchMedia?.(query)
    if (!mq) return
    const on = () => setDesktop(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return desktop
}

const toggle = (on: boolean) =>
  cn(
    'inline-flex min-h-11 items-center gap-1.5 rounded-chip border px-3.5 text-sm font-medium transition-colors',
    on ? 'border-fg bg-fg text-canvas' : 'border-line bg-surface text-fg hover:bg-muted',
  )

/** Read-only floor plan: filters, layers, zoom, and the booth detail panel. */
interface FloorPlanViewProps {
  plan: PlanData
  viewer: Viewer
  myCategory: string | null
  /** Vendor booking: what to offer for the selected booth (replaces the read-only note). */
  renderAction?: (booth: BoothView) => ReactNode
  /** Vendor booking: booth id → choice rank, shown on the map. */
  ranks?: Record<string, number>
}

export function FloorPlanView({ plan, viewer, myCategory, renderAction, ranks }: FloorPlanViewProps) {
  const { t } = useTranslation()
  const booths = useMemo(() => boothViews(plan), [plan])
  const [filter, setFilter] = useState<FilterKey>('all')
  const [zoneId, setZoneId] = useState<string | null>(null)
  const [showFlow, setShowFlow] = useState(false)
  const [showFootfall, setShowFootfall] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [zoomPick, setZoomPick] = useState<number | null>(null)
  const [scrollRef, boxWidth] = useWidth<HTMLDivElement>()
  const desktop = useIsDesktop()

  // Fit the whole hall on screen by default; zoom in from there.
  const maxHeight = typeof window !== 'undefined' ? window.innerHeight * 0.72 : 700
  const fit = boxWidth > 0 ? Math.min(boxWidth / (plan.floor.width + EXTRA_W), maxHeight / (plan.floor.depth + EXTRA_D)) : 12
  const zoom = zoomPick ?? 1
  const scale = fit * zoom
  const counts = useMemo(() => filterCounts(booths, zoneId), [booths, zoneId])
  const isMatch = useCallback((b: BoothView) => matchesFilter(b, filter, zoneId), [filter, zoneId])
  const selected = booths.find((b) => b.id === selectedId) ?? null
  const zoomStep = (dir: 1 | -1) => {
    const i = ZOOMS.findIndex((z) => z >= zoom - 0.001)
    setZoomPick(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? ZOOMS.length - 1 : i) + dir))]!)
  }

  useEffect(() => {
    if (!selectedId) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSelectedId(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedId])

  const panel = selected && (
    <BoothPanel
      plan={plan} booth={selected} all={booths} viewer={viewer} myCategory={myCategory}
      onClose={() => setSelectedId(null)} onSelect={setSelectedId} action={renderAction?.(selected)}
    />
  )

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Card className="min-w-0 overflow-hidden shadow-raised">
        <div className="flex flex-col gap-3 border-b border-line p-4">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('plan.filtersLabel')}>
            {FILTERS.map((f) => (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={toggle(filter === f)}>
                {t(`plan.filters.${f}`)}
                <span className={cn('tabular-nums text-xs', filter === f ? 'text-on-primary/80' : 'text-fg-muted')}>{counts[f]}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {plan.zones.some((z) => z.purpose !== 'reserved') && (
              <label className="flex items-center gap-2 text-sm text-fg-muted">
                {t('plan.zonesLabel')}
                <select
                  value={zoneId ?? ''}
                  onChange={(e) => setZoneId(e.target.value || null)}
                  className="min-h-11 rounded-control border border-line bg-surface px-3 text-sm text-fg"
                >
                  <option value="">{t('plan.allZones')}</option>
                  {plan.zones.filter((z) => booths.some((b) => b.zoneId === z.id)).map((z) => (
                    <option key={z.id} value={z.id}>{z.name}</option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('plan.layersLabel')}>
              <button type="button" aria-pressed={showFlow} onClick={() => setShowFlow((v) => !v)} className={toggle(showFlow)}>
                <Route aria-hidden className="size-4" />
                {t('plan.flow')}
              </button>
              <button type="button" aria-pressed={showFootfall} onClick={() => setShowFootfall((v) => !v)} className={toggle(showFootfall)}>
                <Footprints aria-hidden className="size-4" />
                {t('plan.footfall')}
              </button>
            </div>
            <div className="ms-auto flex items-center rounded-chip border border-line">
              <button type="button" onClick={() => zoomStep(-1)} aria-label={t('plan.zoomOut')} className="grid size-11 place-items-center rounded-s-chip text-fg hover:bg-muted">
                <Minus aria-hidden className="size-4" />
              </button>
              <button type="button" onClick={() => setZoomPick(1)} aria-label={t('plan.zoomFit')} className="grid h-11 min-w-14 place-items-center px-1 text-sm tabular-nums text-fg hover:bg-muted">
                {zoom === 1 ? <Scan aria-hidden className="size-4" /> : `${Math.round(zoom * 100)}%`}
              </button>
              <button type="button" onClick={() => zoomStep(1)} aria-label={t('plan.zoomIn')} className="grid size-11 place-items-center rounded-e-chip text-fg hover:bg-muted">
                <Plus aria-hidden className="size-4" />
              </button>
            </div>
          </div>
        </div>

        <div ref={scrollRef} className="max-h-[72dvh] overflow-auto overscroll-contain bg-canvas/60">
          <PlanCanvas
            plan={plan} booths={booths} scale={scale} selectedId={selectedId} isMatch={isMatch}
            showFlow={showFlow} showFootfall={showFootfall} onSelect={setSelectedId} ranks={ranks}
          />
        </div>

        <Legend showFootfall={showFootfall} hasZones={plan.zones.length > 0} />
      </Card>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-6">
        {desktop && selected ? (
          <Card className="shadow-raised">{panel}</Card>
        ) : (
          <Card className="p-5">
            <h2 className="font-display text-2xl text-fg">{t('plan.intro.title')}</h2>
            <ol className="mt-4 flex flex-col gap-3 text-sm leading-relaxed text-fg-muted">
              {(['flow', 'pick', 'award'] as const).map((k, i) => (
                <li key={k} className="flex gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-chip bg-muted text-xs font-semibold tabular-nums text-fg">{i + 1}</span>
                  <span>{t(`plan.intro.${k}`)}</span>
                </li>
              ))}
            </ol>
          </Card>
        )}
      </aside>

      {!desktop && selected && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label={selected.label}
          className="fixed inset-x-0 bottom-0 z-50 max-h-[78dvh] overflow-y-auto rounded-t-card border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-raised"
        >
          <div className="mx-auto mt-2 h-1 w-10 rounded-chip bg-line" aria-hidden />
          {panel}
        </div>
      )}
    </div>
  )
}

function Legend({ showFootfall, hasZones }: { showFootfall: boolean; hasZones: boolean }) {
  const { t } = useTranslation()
  const swatch = 'inline-block size-3.5 rounded-[3px] border-[1.5px]'
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3 text-xs text-fg-muted">
      <span className="sr-only">{t('plan.legend.title')}</span>
      <span className="flex items-center gap-1.5"><span className={cn(swatch, 'border-booth-open-line bg-booth-open')} />{t('plan.legend.standard')}</span>
      <span className="flex items-center gap-1.5"><span className={cn(swatch, 'border-booth-prime-line bg-booth-prime')} />{t('plan.legend.prime')}</span>
      <span className="flex items-center gap-1.5"><span className={cn(swatch, 'border-booth-selected bg-booth-selected')} />{t('plan.legend.selected')}</span>
      <span className="flex items-center gap-1.5"><span className={cn(swatch, 'border-booth-taken bg-booth-taken')} />{t('plan.legend.taken')}</span>
      <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 rounded-chip bg-booth-front" />{t('plan.legend.front')}</span>
      {hasZones && (
        <span className="flex items-center gap-1.5"><span className={cn(swatch, 'border-dashed border-accent-2/60 bg-accent-2/5')} />{t('plan.legend.zone')}</span>
      )}
      {showFootfall && (
        <span className="flex items-center gap-1.5">
          {t('plan.legend.footfallLow')}
          <span className="flex h-3 w-24 overflow-hidden rounded-chip" aria-hidden>
            {[0.05, 0.15, 0.28, 0.44, 0.62, 0.85].map((o) => (
              <span key={o} className="h-full flex-1 bg-accent" style={{ opacity: o }} />
            ))}
          </span>
          {t('plan.legend.footfallHigh')}
        </span>
      )}
    </div>
  )
}
