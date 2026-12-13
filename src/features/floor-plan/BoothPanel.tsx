import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, X } from 'lucide-react'
import { formatFils } from '@/lib/money'
import { cn } from '@/lib/utils'
import { Chip } from '@/components/ui/chip'
import { facingKey, neighboursOf, passersBy, vatFils, type BoothView } from './plan-logic'
import type { PlanData, Viewer } from './types'

interface BoothPanelProps {
  plan: PlanData
  booth: BoothView
  all: BoothView[]
  viewer: Viewer
  myCategory: string | null
  onClose: () => void
  onSelect: (id: string) => void
  /** Vendor booking actions for this booth. */
  action?: ReactNode
}

const DISTANCE_ORDER = ['entrance', 'stage', 'food_court', 'info_desk', 'lounge']

function Bars({ level }: { level: 'low' | 'medium' | 'high' }) {
  const n = level === 'high' ? 3 : level === 'medium' ? 2 : 1
  return (
    <span className="flex items-end gap-0.5" aria-hidden>
      {[1, 2, 3].map((i) => (
        <span key={i} className={cn('w-1.5 rounded-sm', i <= n ? 'bg-fg' : 'bg-line')} style={{ height: 4 + i * 3 }} />
      ))}
    </span>
  )
}

/** Everything a vendor wants to know about one booth before requesting it. */
export function BoothPanel({ plan, booth: b, all, viewer, myCategory, onClose, onSelect, action }: BoothPanelProps) {
  const { t } = useTranslation()
  const type = plan.boothTypes.find((x) => x.id === b.boothTypeId)
  const neighbours = neighboursOf(b, all, myCategory)
  const clash = neighbours.find((n) => n.clash)
  const vat = b.priceFils !== null && plan.event.vatEnabled ? vatFils(b.priceFils, plan.event.vatRateBp) : 0
  const passers = passersBy(b.footfall, plan.event.expectedVisitorsPerDay)
  const where = b.zoneName ?? b.sectionName
  const tags = [
    b.prime && t('plan.panel.tags.prime'),
    b.isCorner && t('plan.panel.tags.corner'),
    b.front === 's' && t('plan.panel.tags.entrance'),
    type?.foodReady && t('plan.panel.tags.food'),
  ].filter(Boolean) as string[]
  const distances = DISTANCE_ORDER.filter((k) => b.distances[k] !== undefined)

  return (
    <div className="flex flex-col">
      <div className="flex items-start justify-between gap-4 border-b border-line p-5">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">
            {b.tierName ? t('plan.panel.tierBooth', { tier: b.tierName }) : t('plan.panel.booth')}
            {where ? ` · ${where}` : ''}
          </p>
          <h2 className="mt-1 font-display text-4xl leading-none lining-nums tabular-nums text-fg">{b.label}</h2>
          {tags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {tags.map((x) => (
                <Chip key={x} tone="accent">{x}</Chip>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('plan.panel.close')}
          className="-me-2 -mt-2 grid size-11 shrink-0 place-items-center rounded-control text-fg-muted hover:bg-muted hover:text-fg"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>

      <div className="flex flex-col gap-5 p-5">
        {b.taken || b.status === 'held' ? (
          <p className="rounded-control border border-line bg-muted/60 px-4 py-3 text-sm text-fg">
            {b.status === 'held'
              ? t('plan.panel.status.held')
              : b.occupant?.businessName
                ? t('plan.panel.takenBy', { name: b.occupant.businessName })
                : b.occupant
                  ? t('plan.panel.takenCategory', { category: b.occupant.category })
                  : t(`plan.panel.status.${b.status}`)}
          </p>
        ) : (
          b.priceFils !== null && (
            <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
              <dt className="text-fg-muted">{t('plan.panel.price')}</dt>
              <dd className="text-end tabular-nums text-fg">{formatFils(b.priceFils)}</dd>
              {plan.event.vatEnabled && (
                <>
                  <dt className="text-fg-muted">{t('plan.panel.vat', { rate: plan.event.vatRateBp / 100 })}</dt>
                  <dd className="text-end tabular-nums text-fg">{formatFils(vat)}</dd>
                </>
              )}
              <dt className="border-t border-line pt-1.5 font-medium text-fg">{t('plan.panel.total')}</dt>
              <dd className="border-t border-line pt-1.5 text-end font-semibold tabular-nums text-fg">{formatFils(b.priceFils + vat)}</dd>
            </dl>
          )
        )}

        {action}

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-control border border-line p-3">
            <p className="text-xs text-fg-muted">{t('plan.panel.footfall')}</p>
            {b.footfall ? (
              <div className="mt-1.5 flex items-center gap-2">
                <Bars level={b.footfall} />
                <span className="text-sm font-medium text-fg">{t(`plan.panel.footfallLevel.${b.footfall}`)}</span>
              </div>
            ) : (
              <p className="mt-1.5 text-sm text-fg">–</p>
            )}
            {passers !== null && <p className="mt-1.5 text-xs leading-snug text-fg-muted tabular-nums">{t('plan.panel.passers', { people: passers.toLocaleString('en-US') })}</p>}
          </div>
          <div className="rounded-control border border-line p-3">
            <p className="text-xs text-fg-muted">{t('plan.panel.faces')}</p>
            <p className="mt-1.5 text-sm font-medium text-fg">{t(`plan.panel.facing.${facingKey(b.front)}`)}</p>
            <p className="mt-1.5 text-xs text-fg-muted tabular-nums">{t('plan.panel.sizeType', { width: b.width, depth: b.depth })}</p>
          </div>
        </div>

        {type && type.inclusions.length > 0 && (
          <div>
            <h3 className="text-sm font-medium text-fg">{t('plan.panel.includes')}</h3>
            <p className="mt-1 text-sm text-fg-muted">{type.inclusions.join(' · ')}</p>
          </div>
        )}

        {distances.length > 0 && (
          <div>
            <h3 className="text-sm font-medium text-fg">{t('plan.panel.distances')}</h3>
            <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-1 text-sm">
              {distances.map((k) => (
                <div key={k} className="contents">
                  <dt className="text-fg-muted">{t(`plan.panel.distanceTo.${k}`)}</dt>
                  <dd className="text-end tabular-nums text-fg">{t('plan.panel.distance', { metres: b.distances[k] })}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        <div>
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-sm font-medium text-fg">{t('plan.panel.neighbours')}</h3>
            <span className="text-xs text-fg-muted">
              {viewer === 'vendor' ? t('plan.panel.demand', { count: b.requests }) : t('plan.panel.requests', { count: b.requests })}
            </span>
          </div>
          {neighbours.length ? (
            <ul className="mt-2 flex flex-col divide-y divide-line rounded-control border border-line">
              {neighbours.map(({ booth: n, clash: c }) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(n.id)}
                    className="flex min-h-11 w-full items-center gap-3 px-3 text-start text-sm hover:bg-muted/60"
                  >
                    <span className="w-10 font-semibold tabular-nums text-fg">{n.label}</span>
                    <span className={cn('min-w-0 flex-1 truncate', c ? 'font-medium text-danger' : 'text-fg-muted')}>
                      {n.taken
                        ? [n.occupant?.businessName, n.occupant?.category].filter(Boolean).join(' · ') || t('plan.panel.neighbourTaken')
                        : t('plan.panel.neighbourOpen')}
                    </span>
                    {c && <span className="sr-only">{t('plan.panel.clash')}</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-fg-muted">{t('plan.panel.noNeighbours')}</p>
          )}
          {clash && (
            <p role="note" className="mt-3 flex gap-2 rounded-control border border-danger/40 bg-danger/5 p-3 text-sm text-fg">
              <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
              {t('plan.panel.clashWarning', { category: clash.booth.occupant?.category })}
            </p>
          )}
        </div>

        {!action && viewer === 'vendor' && <p className="text-xs leading-relaxed text-fg-muted">{t('plan.panel.readOnly')}</p>}
      </div>
    </div>
  )
}
