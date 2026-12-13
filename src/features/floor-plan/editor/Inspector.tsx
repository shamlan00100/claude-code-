import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Lock, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { cn } from '@/lib/utils'
import type { DerivedAttributes, Side, ZonePurpose } from '../layout/engine'
import type { NumberingDirection, PlanData, PrefixStyle } from '../types'
import { LANDMARK_KINDS, newId, snapTo, turnFront, type EdBooth, type EdLayout, type EdSection } from './model'
import { nextLetter } from './numbering'
import type { Editor } from './useEditor'

const inputCls =
  'min-h-11 w-full rounded-control border border-line bg-surface px-3 text-sm text-fg tabular-nums hover:border-fg-muted/50 focus-visible:border-accent disabled:bg-muted disabled:text-fg-muted'

function NumField({ label, value, onChange, step = 0.5, min = 0, disabled }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-fg-muted">{label}</label>
      <input
        id={id} type="number" inputMode="decimal" step={step} min={min} value={value} disabled={disabled}
        onChange={(e) => {
          const n = Number(e.target.value)
          if (Number.isFinite(n) && n >= min) onChange(n)
        }}
        className={inputCls}
      />
    </div>
  )
}

function TextField({ label, value, onChange, disabled, hint }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; hint?: string }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-fg-muted">{label}</label>
      <input id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={inputCls} aria-describedby={hint ? `${id}-h` : undefined} />
      {hint && <p id={`${id}-h`} className="text-xs text-fg-muted">{hint}</p>}
    </div>
  )
}

function SelectField<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-fg-muted">{label}</label>
      <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)} className={inputCls}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-b border-line px-4 py-4 last:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

interface Props {
  editor: Editor
  plan: PlanData
  locked: boolean
  attrs: Map<string, DerivedAttributes>
  boothSize: { width: number; depth: number }
  onBoothSize: (s: { width: number; depth: number }) => void
  backgroundPanel: ReactNode
}

/** Properties of the selection, or of the hall and its sections when nothing is selected. */
export function Inspector({ editor, plan, locked, attrs, boothSize, onBoothSize, backgroundPanel }: Props) {
  const { t } = useTranslation()
  const { layout, selection } = editor
  const commit = (l: EdLayout) => editor.commit(l)

  if (selection?.kind === 'booth') {
    const booths = layout.booths.filter((b) => selection.ids.includes(b.id))
    if (!booths.length) return null
    return <BoothInspector editor={editor} plan={plan} booths={booths} locked={locked} attrs={attrs} />
  }

  if (selection?.kind === 'landmark' && selection.ids.length === 1) {
    const l = layout.landmarks.find((x) => x.id === selection.ids[0])
    if (!l) return null
    const patch = (p: Partial<typeof l>) => commit({ ...layout, landmarks: layout.landmarks.map((x) => (x.id === l.id ? { ...x, ...p } : x)) })
    return (
      <Section title={t('editor.landmark')}>
        <SelectField
          label={t('editor.kind')} value={l.kind}
          options={LANDMARK_KINDS.map((k) => ({ value: k.kind, label: t(`plan.landmarks.${k.kind}`) || t('editor.otherLandmark') }))}
          onChange={(kind) => patch({ kind })}
        />
        <TextField label={t('editor.labelOptional')} value={l.label ?? ''} onChange={(v) => patch({ label: v || null })} />
        <div className="grid grid-cols-2 gap-3">
          <NumField label={t('editor.widthM')} value={l.width} onChange={(width) => patch({ width: snapTo(width) })} />
          <NumField label={t('editor.depthM')} value={l.depth} onChange={(depth) => patch({ depth: snapTo(depth) })} />
          <NumField label={t('editor.xM')} value={l.x} onChange={(x) => patch({ x: snapTo(x) })} min={-100} />
          <NumField label={t('editor.yM')} value={l.y} onChange={(y) => patch({ y: snapTo(y) })} min={-100} />
        </div>
      </Section>
    )
  }

  if (selection?.kind === 'zone' && selection.ids.length === 1) {
    const z = layout.zones.find((x) => x.id === selection.ids[0])
    if (!z) return null
    const patch = (p: Partial<typeof z>) => commit({ ...layout, zones: layout.zones.map((x) => (x.id === z.id ? { ...x, ...p } : x)) })
    return (
      <Section title={t('editor.zone')}>
        <TextField label={t('editor.zoneName')} value={z.name} onChange={(name) => patch({ name })} />
        <SelectField<ZonePurpose>
          label={t('editor.purpose')} value={z.purpose}
          options={(['vendors', 'food', 'reserved'] as const).map((v) => ({ value: v, label: t(`editor.purposes.${v}`) }))}
          onChange={(purpose) => patch({ purpose })}
        />
        <TextField
          label={t('editor.categories')} value={z.categories.join(', ')} hint={t('editor.categoriesHint')}
          onChange={(v) => patch({ categories: v.split(',').map((s) => s.trim()).filter(Boolean) })}
        />
        <p className="text-sm text-fg-muted tabular-nums">{t('editor.zoneCount', { count: layout.booths.filter((b) => b.zoneId === z.id).length })}</p>
      </Section>
    )
  }

  // Nothing (or several landmarks) selected: the hall.
  return (
    <>
      <Section title={t('editor.hall')}>
        <div className="grid grid-cols-2 gap-3">
          <NumField label={t('editor.widthM')} value={layout.width} min={1} onChange={(width) => commit({ ...layout, width: snapTo(width) })} />
          <NumField label={t('editor.depthM')} value={layout.depth} min={1} onChange={(depth) => commit({ ...layout, depth: snapTo(depth) })} />
        </div>
        <label className="flex min-h-11 items-center gap-3 text-sm text-fg">
          <input type="checkbox" className="size-5 accent-primary" checked={layout.approximate} onChange={(e) => commit({ ...layout, approximate: e.target.checked })} />
          {t('editor.approximate')}
        </label>
      </Section>
      <Section title={t('editor.boothSize')}>
        <div className="grid grid-cols-2 gap-3">
          <NumField label={t('editor.frontageM')} value={boothSize.width} min={1} onChange={(width) => onBoothSize({ ...boothSize, width: snapTo(width) || 0.5 })} />
          <NumField label={t('editor.depthM')} value={boothSize.depth} min={1} onChange={(depth) => onBoothSize({ ...boothSize, depth: snapTo(depth) || 0.5 })} />
        </div>
        <p className="text-xs text-fg-muted">{t('editor.boothSizeHint')}</p>
      </Section>
      <Section title={t('editor.sections')} aside={locked ? <LockedNote /> : null}>
        {layout.sections.length === 0 && <p className="text-sm text-fg-muted">{t('editor.noSections')}</p>}
        <ul className="flex flex-col gap-1">
          {layout.sections.map((s) => {
            const count = layout.booths.filter((b) => b.sectionId === s.id).length
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => editor.select({ kind: 'booth', ids: layout.booths.filter((b) => b.sectionId === s.id).map((b) => b.id) })}
                  className="flex min-h-11 w-full items-center gap-3 rounded-control px-2 text-start text-sm hover:bg-muted"
                >
                  <span className="grid size-7 place-items-center rounded-chip bg-muted text-xs font-semibold">{s.letter}</span>
                  <span className="flex-1 truncate text-fg">{s.name ?? t('editor.sectionUnnamed')}</span>
                  <span className="text-xs text-fg-muted tabular-nums">{t('editor.boothCount', { count })}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </Section>
      {backgroundPanel}
    </>
  )
}

function LockedNote() {
  const { t } = useTranslation()
  return (
    <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
      <Lock aria-hidden className="size-3.5" />
      {t('editor.numbersLocked')}
    </span>
  )
}

function BoothInspector({ editor, plan, booths, locked, attrs }: { editor: Editor; plan: PlanData; booths: EdBooth[]; locked: boolean; attrs: Map<string, DerivedAttributes> }) {
  const { t } = useTranslation()
  const { layout } = editor
  const ids = new Set(booths.map((b) => b.id))
  const one = booths.length === 1 ? booths[0]! : null
  const patchAll = (p: Partial<EdBooth> | ((b: EdBooth) => Partial<EdBooth>)) =>
    editor.commit({ ...layout, booths: layout.booths.map((b) => (ids.has(b.id) ? { ...b, ...(typeof p === 'function' ? p(b) : p) } : b)) })
  const sectionIds = [...new Set(booths.map((b) => b.sectionId))]
  const section = sectionIds.length === 1 ? layout.sections.find((s) => s.id === sectionIds[0]) ?? null : null
  const wholeSection = section && layout.booths.filter((b) => b.sectionId === section.id).length === booths.length
  const fronts = [...new Set(booths.map((b) => b.front))]
  const anyPersistedLocked = locked && booths.some((b) => b.persisted)
  const a = one ? attrs.get(one.id) : null
  const sides: { value: Side; label: string }[] = [
    { value: 'n', label: t('editor.sides.n') }, { value: 'e', label: t('editor.sides.e') },
    { value: 's', label: t('editor.sides.s') }, { value: 'w', label: t('editor.sides.w') },
  ]

  const patchSection = (p: Partial<EdSection>) => {
    if (!section) return
    editor.commit({ ...layout, sections: layout.sections.map((s) => (s.id === section.id ? { ...s, ...p } : s)) })
  }

  const moveToSection = (sid: string) => {
    if (sid === '__new') {
      const s: EdSection = { id: newId(), letter: nextLetter(layout.sections.map((x) => x.letter)), name: null, direction: 'ltr', startNumber: 1, prefixStyle: 'letter_number' }
      const booths2 = layout.booths.map((b) => (ids.has(b.id) ? { ...b, sectionId: s.id } : b))
      const used2 = new Set(booths2.map((b) => b.sectionId))
      editor.commit({ ...layout, sections: [...layout.sections, s].filter((x) => used2.has(x.id)), booths: booths2 })
      return
    }
    const booths2 = layout.booths.map((b) => (ids.has(b.id) ? { ...b, sectionId: sid } : b))
    const used = new Set(booths2.map((b) => b.sectionId))
    editor.commit({ ...layout, booths: booths2, sections: layout.sections.filter((s) => used.has(s.id)) })
  }

  return (
    <>
      <Section title={one ? t('editor.booth', { label: one.label }) : t('editor.boothsSelected', { count: booths.length })}>
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-fg-muted">{t('editor.faces')}</span>
          <Segmented<Side> label={t('editor.faces')} value={fronts.length === 1 ? fronts[0]! : ('' as Side)} options={sides} onChange={(front) => patchAll({ front })} />
          <Button variant="ghost" size="sm" className="w-fit" onClick={() => patchAll((b) => ({ front: turnFront(b.front) }))}>
            <RotateCw aria-hidden />
            {t('editor.turn')}
            <kbd className="ms-1 rounded border border-line px-1 text-xs text-fg-muted">F</kbd>
          </Button>
        </div>
        {one && (
          <div className="grid grid-cols-2 gap-3">
            <NumField label={t('editor.widthM')} value={one.width} min={0.5} onChange={(width) => patchAll({ width: snapTo(width) || 0.5 })} />
            <NumField label={t('editor.depthM')} value={one.depth} min={0.5} onChange={(depth) => patchAll({ depth: snapTo(depth) || 0.5 })} />
          </div>
        )}
        <SelectField
          label={t('editor.section')} value={sectionIds.length === 1 ? (sectionIds[0] ?? '') : ''} disabled={anyPersistedLocked}
          options={[
            ...(sectionIds.length !== 1 ? [{ value: '', label: t('editor.mixed') }] : []),
            ...layout.sections.map((s) => ({ value: s.id, label: `${s.letter}${s.name ? ` · ${s.name}` : ''}` })),
            { value: '__new', label: t('editor.newSection') },
          ]}
          onChange={moveToSection}
        />
        <SelectField
          label={t('editor.zone')} value={[...new Set(booths.map((b) => b.zoneId ?? ''))].length === 1 ? (booths[0]!.zoneId ?? '') : '__mixed'}
          options={[
            ...([...new Set(booths.map((b) => b.zoneId ?? ''))].length !== 1 ? [{ value: '__mixed', label: t('editor.mixed') }] : []),
            { value: '', label: t('editor.noZone') },
            ...layout.zones.map((z) => ({ value: z.id, label: z.name })),
          ]}
          onChange={(zid) => zid !== '__mixed' && patchAll({ zoneId: zid || null })}
        />
        {plan.tiers.length > 0 && (
          <SelectField
            label={t('editor.tier')} value={[...new Set(booths.map((b) => b.tierId ?? ''))].length === 1 ? (booths[0]!.tierId ?? '') : '__mixed'}
            options={[
              ...([...new Set(booths.map((b) => b.tierId ?? ''))].length !== 1 ? [{ value: '__mixed', label: t('editor.mixed') }] : []),
              { value: '', label: t('editor.tierSuggested') },
              ...plan.tiers.map((x) => ({ value: x.id, label: x.name })),
            ]}
            onChange={(tid) => tid !== '__mixed' && patchAll({ tierId: tid || null })}
          />
        )}
        <label className="flex min-h-11 items-center gap-3 text-sm text-fg">
          <input
            type="checkbox" className="size-5 accent-primary"
            checked={booths.every((b) => b.status === 'blocked')}
            disabled={booths.some((b) => b.status === 'awarded' || b.status === 'held')}
            onChange={(e) => patchAll((b) => (b.status === 'awarded' || b.status === 'held' ? {} : { status: e.target.checked ? 'blocked' : 'open' }))}
          />
          {t('editor.blocked')}
        </label>
        {one && !locked && (
          <TextField
            label={t('editor.customLabel')} value={one.labelManual ? one.label : ''} hint={t('editor.customLabelHint')}
            onChange={(v) => patchAll({ labelManual: v.trim().length > 0, label: v.trim() || one.label })}
          />
        )}
        {booths.some((b) => b.status === 'awarded' || b.status === 'held') && (
          <p className="text-sm text-fg-muted">{t('editor.bookedNote')}</p>
        )}
      </Section>

      {a && (
        <Section title={t('editor.derived')}>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
            <dt className="text-fg-muted">{t('editor.corner')}</dt>
            <dd className="text-fg">{a.isCorner ? t('editor.yes') : t('editor.no')}</dd>
            <dt className="text-fg-muted">{t('editor.openSides')}</dt>
            <dd className="text-fg tabular-nums">{a.openSides}</dd>
            <dt className="text-fg-muted">{t('plan.panel.footfall')}</dt>
            <dd className="text-fg">{t(`plan.panel.footfallLevel.${a.footfall}`)}</dd>
            <dt className="text-fg-muted">{t('editor.suggestedTier')}</dt>
            <dd className="text-fg">{t(`editor.tierKey.${a.tier}`)}</dd>
            {a.distances.entrance !== undefined && (
              <>
                <dt className="text-fg-muted">{t('plan.panel.distanceTo.entrance')}</dt>
                <dd className="text-fg tabular-nums">{t('editor.metres', { n: a.distances.entrance })}</dd>
              </>
            )}
          </dl>
        </Section>
      )}

      {section && wholeSection && (
        <Section title={t('editor.sectionSettings', { letter: section.letter })} aside={locked ? <LockedNote /> : null}>
          <div className="grid grid-cols-2 gap-3">
            <TextField label={t('editor.letter')} value={section.letter} disabled={locked} onChange={(v) => v.trim() && patchSection({ letter: v.trim().toUpperCase().slice(0, 3) })} />
            <NumField label={t('editor.startNumber')} value={section.startNumber} step={1} min={0} disabled={locked} onChange={(n) => patchSection({ startNumber: Math.round(n) })} />
          </div>
          <TextField label={t('editor.sectionName')} value={section.name ?? ''} onChange={(v) => patchSection({ name: v || null })} />
          <SelectField<NumberingDirection>
            label={t('editor.direction')} value={section.direction} disabled={locked}
            options={(['ltr', 'rtl', 'snake'] as const).map((d) => ({ value: d, label: t(`editor.directions.${d}`) }))}
            onChange={(direction) => patchSection({ direction })}
          />
          <SelectField<PrefixStyle>
            label={t('editor.prefix')} value={section.prefixStyle} disabled={locked}
            options={(['letter_number', 'letter_dash_number'] as const).map((d) => ({ value: d, label: t(`editor.prefixes.${d}`, { letter: section.letter }) }))}
            onChange={(prefixStyle) => patchSection({ prefixStyle })}
          />
          <p className={cn('text-xs text-fg-muted')}>{locked ? t('editor.lockedHint') : t('editor.renumberHint')}</p>
        </Section>
      )}
    </>
  )
}
