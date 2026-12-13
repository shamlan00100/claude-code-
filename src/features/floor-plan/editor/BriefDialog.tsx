import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import type { Brief, BriefZone, Placement, RoomShape, ZonePurpose } from '../layout/engine'

const PLACEMENTS: Placement[] = [
  'back', 'middle', 'front', 'left', 'centre', 'right',
  'back-left', 'back-centre', 'back-right', 'middle-left', 'middle-centre', 'middle-right',
  'front-left', 'front-centre', 'front-right', 'anywhere',
]

const selectCls = 'min-h-11 w-full rounded-control border border-line bg-surface px-3 text-sm text-fg'
const inputCls = 'min-h-11 w-full rounded-control border border-line bg-surface px-3 text-sm text-fg tabular-nums'

const DEFAULT: Brief = {
  room: { areaSqm: 1000, shape: 'square' },
  booth: { width: 3, depth: 3 },
  zones: [
    { name: 'Food', placement: 'back', purpose: 'food', categories: [] },
    { name: 'Fashion', placement: 'left', purpose: 'vendors', categories: [] },
    { name: 'Accessories', placement: 'right', purpose: 'vendors', categories: [] },
  ],
  landmarks: [{ kind: 'info_desk', placement: 'front-centre' }],
}

/**
 * "Start from a brief": the organizer knows the rough size and where things should go
 * (food at the back, fashion on the left…). The M2 layout engine draws a first plan.
 */
export function BriefDialog({ initial, onClose, onGenerate, hasContent }: { initial: Brief | null; onClose: () => void; onGenerate: (b: Brief) => void; hasContent: boolean }) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [brief, setBrief] = useState<Brief>(initial ?? DEFAULT)
  const [sizeBy, setSizeBy] = useState<'area' | 'exact'>(initial?.room.width ? 'exact' : 'area')
  const info = brief.landmarks?.find((l) => l.kind === 'info_desk')
  const stage = brief.landmarks?.find((l) => l.kind === 'stage')

  useEffect(() => {
    const d = ref.current
    d?.showModal()
    return () => d?.close()
  }, [])

  const setZone = (i: number, p: Partial<BriefZone>) => setBrief({ ...brief, zones: brief.zones.map((z, j) => (j === i ? { ...z, ...p } : z)) })
  const setLandmark = (kind: string, placement: Placement | '') => {
    const others = (brief.landmarks ?? []).filter((l) => l.kind !== kind)
    setBrief({ ...brief, landmarks: placement ? [...others, { kind, placement }] : others })
  }
  const room = sizeBy === 'area'
    ? { areaSqm: brief.room.areaSqm ?? 1000, shape: brief.room.shape ?? 'square' }
    : { width: brief.room.width ?? 40, depth: brief.room.depth ?? 30 }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={onClose}
      className="m-auto w-[min(44rem,calc(100vw-2rem))] max-h-[90dvh] overflow-y-auto rounded-card border border-line bg-surface p-0 text-fg shadow-raised backdrop:bg-fg/30"
    >
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault()
          onGenerate({ ...brief, room })
        }}
        className="flex flex-col"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line p-5">
          <div>
            <h2 id={titleId} className="font-display text-2xl">{t('editor.brief.title')}</h2>
            <p className="mt-1 text-sm text-fg-muted">{t('editor.brief.subtitle')}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={t('editor.brief.close')}>
            <X aria-hidden />
          </Button>
        </div>

        <div className="flex flex-col gap-6 p-5">
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-sm font-semibold">{t('editor.brief.room')}</legend>
            <Segmented<'area' | 'exact'>
              label={t('editor.brief.room')} value={sizeBy} onChange={setSizeBy}
              options={[{ value: 'area', label: t('editor.brief.byArea') }, { value: 'exact', label: t('editor.brief.byMeasure') }]}
            />
            {sizeBy === 'area' ? (
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5 text-xs font-medium text-fg-muted">
                  {t('editor.brief.area')}
                  <input type="number" min={50} step={10} className={inputCls} value={room.areaSqm ?? 1000}
                    onChange={(e) => setBrief({ ...brief, room: { ...brief.room, width: undefined, depth: undefined, areaSqm: Number(e.target.value) || 0 } })} />
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-medium text-fg-muted">
                  {t('editor.brief.shape')}
                  <select className={selectCls} value={room.shape ?? 'square'} onChange={(e) => setBrief({ ...brief, room: { ...brief.room, shape: e.target.value as RoomShape } })}>
                    {(['square', 'wide', 'deep'] as const).map((s) => <option key={s} value={s}>{t(`editor.brief.shapes.${s}`)}</option>)}
                  </select>
                </label>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5 text-xs font-medium text-fg-muted">
                  {t('editor.widthM')}
                  <input type="number" min={5} step={0.5} className={inputCls} value={room.width ?? 40}
                    onChange={(e) => setBrief({ ...brief, room: { width: Number(e.target.value) || 0, depth: brief.room.depth ?? 30 } })} />
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-medium text-fg-muted">
                  {t('editor.depthM')}
                  <input type="number" min={5} step={0.5} className={inputCls} value={room.depth ?? 30}
                    onChange={(e) => setBrief({ ...brief, room: { width: brief.room.width ?? 40, depth: Number(e.target.value) || 0 } })} />
                </label>
              </div>
            )}
            <p className="text-xs text-fg-muted">{t('editor.brief.entranceNote')}</p>
          </fieldset>

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-sm font-semibold">{t('editor.brief.zones')}</legend>
            <ul className="flex flex-col gap-2">
              {brief.zones.map((z, i) => (
                <li key={i} className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-fg-muted">
                    {t('editor.zoneName')}
                    <input className={inputCls} value={z.name} required onChange={(e) => setZone(i, { name: e.target.value })} />
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-fg-muted">
                    {t('editor.brief.where')}
                    <select className={selectCls} value={z.placement} onChange={(e) => setZone(i, { placement: e.target.value as Placement })}>
                      {PLACEMENTS.map((p) => <option key={p} value={p}>{t(`editor.brief.placements.${p}`)}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-fg-muted">
                    {t('editor.purpose')}
                    <select className={selectCls} value={z.purpose ?? 'vendors'} onChange={(e) => setZone(i, { purpose: e.target.value as ZonePurpose })}>
                      {(['vendors', 'food', 'reserved'] as const).map((p) => <option key={p} value={p}>{t(`editor.purposes.${p}`)}</option>)}
                    </select>
                  </label>
                  <Button variant="ghost" size="icon" aria-label={t('editor.brief.removeZone', { name: z.name })} onClick={() => setBrief({ ...brief, zones: brief.zones.filter((_, j) => j !== i) })}>
                    <Trash2 aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
            <Button variant="secondary" className="w-fit" onClick={() => setBrief({ ...brief, zones: [...brief.zones, { name: '', placement: 'anywhere', purpose: 'vendors', categories: [] }] })}>
              <Plus aria-hidden />
              {t('editor.brief.addZone')}
            </Button>
          </fieldset>

          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="mb-2 text-sm font-semibold">{t('editor.brief.landmarks')}</legend>
            {([['info_desk', info], ['stage', stage]] as const).map(([kind, l]) => (
              <label key={kind} className="flex flex-col gap-1.5 text-xs font-medium text-fg-muted">
                {t(`plan.landmarks.${kind}`)}
                <select className={selectCls} value={l?.placement ?? ''} onChange={(e) => setLandmark(kind, e.target.value as Placement | '')}>
                  <option value="">{t('editor.brief.none')}</option>
                  {PLACEMENTS.filter((p) => p !== 'anywhere').map((p) => <option key={p} value={p}>{t(`editor.brief.placements.${p}`)}</option>)}
                </select>
              </label>
            ))}
          </fieldset>

          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="mb-2 text-sm font-semibold">{t('editor.boothSize')}</legend>
            <label className="flex flex-col gap-1.5 text-xs font-medium text-fg-muted">
              {t('editor.frontageM')}
              <input type="number" min={1} step={0.5} className={inputCls} value={brief.booth?.width ?? 3}
                onChange={(e) => setBrief({ ...brief, booth: { width: Number(e.target.value) || 3, depth: brief.booth?.depth ?? 3 } })} />
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium text-fg-muted">
              {t('editor.depthM')}
              <input type="number" min={1} step={0.5} className={inputCls} value={brief.booth?.depth ?? 3}
                onChange={(e) => setBrief({ ...brief, booth: { width: brief.booth?.width ?? 3, depth: Number(e.target.value) || 3 } })} />
            </label>
          </fieldset>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line p-5">
          {hasContent && <p className="me-auto text-sm text-fg-muted">{t('editor.brief.replaceWarning')}</p>}
          <Button variant="secondary" onClick={onClose}>{t('editor.cancel')}</Button>
          <Button type="submit" disabled={!brief.zones.length || brief.zones.some((z) => !z.name.trim())}>{t('editor.brief.generate')}</Button>
        </div>
      </form>
    </dialog>
  )
}
