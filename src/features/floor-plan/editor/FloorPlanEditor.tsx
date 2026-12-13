import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, BoxSelect, Columns2, Footprints, Grid3x3, Hand, ImageUp, Lock, MousePointer2, Redo2, Rows3, Ruler, Save, Sparkles, Square, Trash2, Undo2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { usePlanSource } from '../data/hooks'
import type { Brief } from '../layout/engine'
import type { PlanBackground, PlanData } from '../types'
import { BriefDialog } from './BriefDialog'
import { EditorCanvas, type Tool } from './EditorCanvas'
import { Inspector } from './Inspector'
import { readDrawing } from './drawing'
import {
  deleteSelection, derive, duplicateBooths, fromBrief, fromPlan, LANDMARK_KINDS, moveSelection, problems, turnFront,
} from './model'
import { useEditor } from './useEditor'

const TOOLS: { tool: Tool; key: string; icon: ReactNode }[] = [
  { tool: 'select', key: 'V', icon: <MousePointer2 aria-hidden /> },
  { tool: 'row', key: 'R', icon: <Rows3 aria-hidden /> },
  { tool: 'island', key: 'I', icon: <Columns2 aria-hidden className="rotate-90" /> },
  { tool: 'single', key: 'B', icon: <Square aria-hidden /> },
  { tool: 'zone', key: 'Z', icon: <BoxSelect aria-hidden /> },
  { tool: 'hand', key: 'H', icon: <Hand aria-hidden /> },
]

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLElement && el.isContentEditable)

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'error'; message: string }

/** The organizer's floor plan editor (M3). A full-screen workspace over the organizer shell. */
export function FloorPlanEditor({ plan: initialPlan }: { plan: PlanData }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const backTo = params.get('from') === 'setup' ? `/org/events/${initialPlan.event.id}/setup/plan` : `/org/events/${initialPlan.event.id}/plan`
  const source = usePlanSource()
  const [plan, setPlan] = useState(initialPlan)
  const locked = plan.floor.numbersLocked
  const editor = useEditor(fromPlan(initialPlan), locked)
  const { layout, selection } = editor
  const [tool, setTool] = useState<Tool>(layout.booths.length ? 'select' : 'row')
  const [landmarkKind, setLandmarkKind] = useState('entrance')
  const [boothSize, setBoothSize] = useState(() => {
    const first = initialPlan.booths[0]
    if (!first) return { width: 3, depth: 3 }
    const sideways = first.front === 'e' || first.front === 'w'
    return { width: sideways ? first.depth : first.width, depth: sideways ? first.width : first.depth }
  })
  const [showHeat, setShowHeat] = useState(false)
  const [showGrid, setShowGrid] = useState(true)
  const [briefOpen, setBriefOpen] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [calibration, setCalibration] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } } | null>(null)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [notice, setNotice] = useState<string | null>(null)
  const [fitSignal, setFitSignal] = useState(0)
  const [intro, setIntro] = useState(initialPlan.booths.length === 0 && initialPlan.landmarks.length === 0)
  const [bgUrl, setBgUrl] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const deferred = useDeferredValue(layout)
  const attrs = useMemo(() => derive(deferred), [deferred])
  const issues = useMemo(() => problems(layout), [layout])

  useEffect(() => {
    let live = true
    const path = layout.background?.path
    if (!path) return
    source.backgroundUrl(path).then((u) => live && setBgUrl(u))
    return () => {
      live = false
    }
  }, [layout.background?.path, source])

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!editor.dirty) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [editor.dirty])

  const save = useCallback(async () => {
    if (status.kind === 'saving') return
    setStatus({ kind: 'saving' })
    try {
      const { version } = await source.savePlan(plan, layout)
      setPlan((p) => ({ ...p, floor: { ...p.floor, version, width: layout.width, depth: layout.depth, approximate: layout.approximate, background: layout.background } }))
      editor.markSaved({ ...layout, booths: layout.booths.map((b) => ({ ...b, persisted: true })) })
      setStatus({ kind: 'saved' })
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  }, [status.kind, source, plan, layout, editor])

  const publish = async () => {
    setPublishOpen(false)
    try {
      let current = plan
      if (editor.dirty) {
        const saved = await source.savePlan(current, layout)
        current = { ...current, floor: { ...current.floor, version: saved.version } }
        editor.markSaved({ ...layout, booths: layout.booths.map((b) => ({ ...b, persisted: true })) })
      }
      const { version } = await source.lockNumbers(current)
      setPlan((p) => ({ ...p, floor: { ...p.floor, numbersLocked: true, version } }))
      setStatus({ kind: 'saved' })
      setNotice(t('editor.publishedNotice'))
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  }

  const remove = useCallback(() => {
    const out = deleteSelection(layout, selection)
    editor.commit(out.layout, null)
    if (out.kept.length) setNotice(t('editor.keptBooked', { labels: out.kept.join(', ') }))
  }, [layout, selection, editor, t])

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('dialog[open]')) return
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      if (mod && k === 'z') {
        e.preventDefault()
        if (e.shiftKey) editor.redo()
        else editor.undo()
      } else if (mod && k === 'y') {
        e.preventDefault()
        editor.redo()
      } else if (mod && k === 's') {
        e.preventDefault()
        void save()
      } else if (mod && k === 'd') {
        e.preventDefault()
        if (selection?.kind === 'booth') {
          const out = duplicateBooths(layout, selection.ids)
          editor.commit(out.layout, { kind: 'booth', ids: out.ids })
        }
      } else if (mod && k === 'a') {
        e.preventDefault()
        editor.select({ kind: 'booth', ids: layout.booths.map((b) => b.id) })
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection) {
          e.preventDefault()
          remove()
        }
      } else if (e.key.startsWith('Arrow') && selection) {
        e.preventDefault()
        const step = e.shiftKey ? 2.5 : 0.5
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        editor.commit(moveSelection(layout, selection, dx, dy))
      } else if (k === 'f' && !mod && selection?.kind === 'booth') {
        const ids = new Set(selection.ids)
        editor.commit({ ...layout, booths: layout.booths.map((b) => (ids.has(b.id) ? { ...b, front: turnFront(b.front) } : b)) })
      } else if (e.key === 'Escape') {
        editor.select(null)
        setTool('select')
      } else if (!mod && !e.altKey) {
        const hit = TOOLS.find((x) => x.key.toLowerCase() === k)
        if (hit) setTool(hit.tool)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editor, layout, selection, save, remove])

  const onBrief = (brief: Brief) => {
    setBriefOpen(false)
    const next = fromBrief(brief, { background: layout.background })
    // Keep booked booths where they are; a brief only replaces open ones.
    const booked = layout.booths.filter((b) => b.status === 'awarded' || b.status === 'held')
    if (booked.length) {
      setNotice(t('editor.keptBooked', { labels: booked.map((b) => b.label).join(', ') }))
      return
    }
    editor.commit(next, null)
    setTool('select')
    setFitSignal((n) => n + 1)
  }

  const onUpload = async (file: File) => {
    setUploading(true)
    try {
      const d = await readDrawing(file)
      const path = await source.uploadBackground(plan, d.blob)
      const bg: PlanBackground = { path, pxPerMetre: d.width / layout.width, x: 0, y: 0, opacity: 0.55, naturalWidth: d.width, naturalHeight: d.height }
      editor.commit({ ...layout, background: bg })
      setNotice(t('editor.bg.uploaded'))
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof Error && e.message === 'unsupported' ? t('editor.bg.unsupported') : t('editor.bg.failed') })
    } finally {
      setUploading(false)
    }
  }

  const applyCalibration = (metres: number) => {
    const bg = layout.background
    if (!bg || !calibration || !(metres > 0)) return setCalibration(null)
    const { a, b } = calibration
    const pixels = Math.hypot(b.x - a.x, b.y - a.y) * bg.pxPerMetre
    const ppm = pixels / metres
    // Keep point A where it is on screen.
    const u = (a.x - bg.x) * bg.pxPerMetre, w = (a.y - bg.y) * bg.pxPerMetre
    editor.commit({ ...layout, background: { ...bg, pxPerMetre: ppm, x: a.x - u / ppm, y: a.y - w / ppm } })
    setCalibration(null)
    setTool('select')
    setNotice(t('editor.bg.calibrated', { ppm: ppm.toFixed(1) }))
  }

  const statusText =
    status.kind === 'saving' ? t('editor.saving')
      : status.kind === 'error' ? null
        : editor.dirty ? t('editor.unsaved')
          : t('editor.allSaved')

  const bg = layout.background
  const leave = () => {
    if (!editor.dirty || window.confirm(t('editor.leaveConfirm'))) navigate(backTo)
  }

  return (
    <div className="fixed inset-0 z-40 grid grid-rows-[auto_minmax(0,1fr)] bg-surface text-fg">
      {/* Top bar */}
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2">
        <Button variant="ghost" onClick={leave} className="px-3">
          <ArrowLeft aria-hidden className="rtl:rotate-180" />
          {t('editor.backToPlan')}
        </Button>
        <div className="min-w-0">
          <h1 className="truncate font-display text-xl leading-tight">{t('editor.title', { name: plan.event.name })}</h1>
          <p className="flex items-center gap-2 text-xs text-fg-muted" role="status" aria-live="polite">
            {locked && (
              <span className="inline-flex items-center gap-1"><Lock aria-hidden className="size-3" />{t('editor.numbersLocked')} ·</span>
            )}
            <span className="tabular-nums">{t('editor.boothCount', { count: layout.booths.length })}</span>
            {statusText && <span>· {statusText}</span>}
          </p>
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="icon" onClick={editor.undo} disabled={!editor.canUndo} aria-label={t('editor.undo')} title={`${t('editor.undo')} (Ctrl+Z)`}>
            <Undo2 aria-hidden />
          </Button>
          <Button variant="ghost" size="icon" onClick={editor.redo} disabled={!editor.canRedo} aria-label={t('editor.redo')} title={`${t('editor.redo')} (Ctrl+Shift+Z)`}>
            <Redo2 aria-hidden />
          </Button>
          <Button variant="secondary" onClick={() => setBriefOpen(true)}>
            <Sparkles aria-hidden />
            {t('editor.fromBrief')}
          </Button>
          <Button variant="secondary" onClick={() => void save()} disabled={!editor.dirty || status.kind === 'saving'}>
            <Save aria-hidden />
            {t('editor.save')}
          </Button>
          {!locked && (
            <Button onClick={() => setPublishOpen(true)} disabled={!layout.booths.length || status.kind === 'saving'}>
              <Lock aria-hidden />
              {t('editor.publish')}
            </Button>
          )}
        </div>
      </header>

      <div className="grid min-h-0 grid-cols-[13.5rem_minmax(0,1fr)_20rem]">
        {/* Tools */}
        <aside className="flex min-h-0 flex-col gap-5 overflow-y-auto border-e border-line p-3" aria-label={t('editor.toolsLabel')}>
          <div role="radiogroup" aria-label={t('editor.toolsLabel')} className="flex flex-col gap-1">
            {TOOLS.map((x) => (
              <button
                key={x.tool}
                type="button"
                role="radio"
                aria-checked={tool === x.tool}
                onClick={() => setTool(x.tool)}
                className={cn(
                  'flex min-h-11 items-center gap-3 rounded-control px-3 text-sm [&_svg]:size-4',
                  tool === x.tool ? 'bg-primary text-on-primary' : 'text-fg hover:bg-muted',
                )}
              >
                {x.icon}
                <span className="flex-1 text-start">{t(`editor.tools.${x.tool}`)}</span>
                <kbd className={cn('text-xs', tool === x.tool ? 'text-on-primary/70' : 'text-fg-muted')}>{x.key}</kbd>
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2">
            <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-fg-muted">{t('editor.landmarks')}</h2>
            <p className="px-1 text-xs text-fg-muted">{t('editor.landmarksHint')}</p>
            <ul className="grid grid-cols-2 gap-1.5">
              {LANDMARK_KINDS.map((k) => {
                const active = tool === 'landmark' && landmarkKind === k.kind
                return (
                  <li key={k.kind}>
                    <button
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/x-landmark', k.kind)
                        e.dataTransfer.effectAllowed = 'copy'
                      }}
                      onClick={() => {
                        setLandmarkKind(k.kind)
                        setTool('landmark')
                      }}
                      aria-pressed={active}
                      className={cn(
                        'min-h-11 w-full cursor-grab rounded-control border px-2 text-xs font-medium',
                        active ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface text-fg hover:bg-muted',
                      )}
                    >
                      {t(`plan.landmarks.${k.kind}`) || t('editor.otherLandmark')}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>

          <div className="flex flex-col gap-1">
            <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-fg-muted">{t('editor.layers')}</h2>
            <Toggle on={showGrid} onClick={() => setShowGrid((v) => !v)} icon={<Grid3x3 aria-hidden />} label={t('editor.grid')} />
            <Toggle on={showHeat} onClick={() => setShowHeat((v) => !v)} icon={<Footprints aria-hidden />} label={t('plan.footfall')} />
          </div>

          {issues.messages.length > 0 && (
            <div className="flex flex-col gap-2 rounded-control border border-danger/40 bg-danger/5 p-3" role="status">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-danger">{t('editor.problems.title')}</h2>
              <ul className="flex flex-col gap-1.5 text-xs text-fg">
                {issues.messages.map((m) => (
                  <li key={m.key}>
                    <button type="button" className="text-start underline decoration-line underline-offset-2" onClick={() => editor.select({ kind: 'booth', ids: layout.booths.filter((b) => m.labels.includes(b.label)).map((b) => b.id) })}>
                      {t(`editor.problems.${m.key}`, { labels: m.labels.slice(0, 6).join(', ') + (m.labels.length > 6 ? '…' : '') })}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>

        {/* Canvas */}
        <main id="main" className="relative min-h-0 min-w-0" onPointerDownCapture={(e) => intro && !(e.target as Element).closest('[data-intro]') && setIntro(false)}>
          <EditorCanvas
            editor={editor} tool={tool} landmarkKind={landmarkKind} boothSize={boothSize} locked={locked}
            problemIds={issues.boothIds} attrs={attrs} showHeat={showHeat} showGrid={showGrid} backgroundUrl={bgUrl}
            fitSignal={fitSignal} onToolDone={() => setTool('select')} onCalibrate={(a, b) => setCalibration({ a, b })}
          />
          {intro && layout.booths.length === 0 && (
            <div className="pointer-events-none absolute inset-x-0 bottom-20 flex justify-center px-4">
              <div data-intro className="pointer-events-auto max-w-md rounded-card border border-line bg-surface p-5 text-center shadow-raised">
                <h2 className="font-display text-2xl">{t('editor.empty.title')}</h2>
                <p className="mt-2 text-sm text-fg-muted">{t('editor.empty.body')}</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Button onClick={() => setBriefOpen(true)}><Sparkles aria-hidden />{t('editor.fromBrief')}</Button>
                  <Button variant="secondary" onClick={() => { setTool('row'); setIntro(false) }}><Rows3 aria-hidden />{t('editor.empty.draw')}</Button>
                </div>
              </div>
            </div>
          )}
          {(notice || status.kind === 'error') && (
            <div className="absolute inset-x-0 top-3 flex justify-center px-3">
              <p
                role={status.kind === 'error' ? 'alert' : 'status'}
                className={cn('flex max-w-xl items-center gap-3 rounded-control border px-4 py-2 text-sm shadow-raised', status.kind === 'error' ? 'border-danger/50 bg-surface text-danger' : 'border-line bg-surface text-fg')}
              >
                {status.kind === 'error' ? status.message : notice}
                <button type="button" className="min-h-11 px-2 text-fg-muted underline" onClick={() => { setNotice(null); if (status.kind === 'error') setStatus({ kind: 'idle' }) }}>
                  {t('editor.dismiss')}
                </button>
              </p>
            </div>
          )}
        </main>

        {/* Inspector */}
        <aside className="min-h-0 overflow-y-auto border-s border-line" aria-label={t('editor.inspectorLabel')}>
          <Inspector
            editor={editor} plan={plan} locked={locked} attrs={attrs} boothSize={boothSize} onBoothSize={setBoothSize}
            backgroundPanel={
              <section className="flex flex-col gap-3 px-4 py-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{t('editor.bg.title')}</h3>
                <input
                  ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="sr-only" tabIndex={-1} aria-hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void onUpload(f)
                    e.target.value = ''
                  }}
                />
                {!bg ? (
                  <>
                    <p className="text-sm text-fg-muted">{t('editor.bg.hint')}</p>
                    <Button variant="secondary" onClick={() => fileInput.current?.click()} disabled={uploading}>
                      <ImageUp aria-hidden />
                      {uploading ? t('editor.bg.uploading') : t('editor.bg.upload')}
                    </Button>
                  </>
                ) : (
                  <>
                    {!bgUrl && <p className="text-sm text-fg-muted">{t('editor.bg.missing')}</p>}
                    <Button variant={tool === 'calibrate' ? 'primary' : 'secondary'} onClick={() => setTool(tool === 'calibrate' ? 'select' : 'calibrate')}>
                      <Ruler aria-hidden />
                      {t('editor.bg.setScale')}
                    </Button>
                    <p className="text-xs text-fg-muted tabular-nums">{t('editor.bg.scale', { ppm: bg.pxPerMetre.toFixed(1) })}</p>
                    <label className="flex flex-col gap-1.5 text-xs font-medium text-fg-muted">
                      {t('editor.bg.opacity')}
                      <input type="range" min={0.1} max={1} step={0.05} value={bg.opacity} className="min-h-11 accent-primary"
                        onChange={(e) => editor.commit({ ...layout, background: { ...bg, opacity: Number(e.target.value) } })} />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['x', 'y'] as const).map((axis) => (
                        <label key={axis} className="flex flex-col gap-1.5 text-xs font-medium text-fg-muted">
                          {t(`editor.bg.offset.${axis}`)}
                          <input type="number" step={0.5} value={Math.round(bg[axis] * 100) / 100} className="min-h-11 rounded-control border border-line bg-surface px-3 text-sm text-fg tabular-nums"
                            onChange={(e) => editor.commit({ ...layout, background: { ...bg, [axis]: Number(e.target.value) || 0 } })} />
                        </label>
                      ))}
                    </div>
                    <Button variant="ghost" onClick={() => editor.commit({ ...layout, width: round1(bg.naturalWidth / bg.pxPerMetre), depth: round1(bg.naturalHeight / bg.pxPerMetre), background: { ...bg, x: 0, y: 0 } })}>
                      {t('editor.bg.matchHall')}
                    </Button>
                    <div className="flex gap-2">
                      <Button variant="ghost" onClick={() => fileInput.current?.click()} disabled={uploading}>{t('editor.bg.replace')}</Button>
                      <Button variant="ghost" onClick={() => editor.commit({ ...layout, background: null })}>
                        <Trash2 aria-hidden />
                        {t('editor.bg.remove')}
                      </Button>
                    </div>
                  </>
                )}
              </section>
            }
          />
        </aside>
      </div>

      {briefOpen && <BriefDialog initial={plan.floor.brief} hasContent={layout.booths.length > 0} onClose={() => setBriefOpen(false)} onGenerate={onBrief} />}
      {publishOpen && <PublishDialog count={layout.booths.length} onCancel={() => setPublishOpen(false)} onConfirm={() => void publish()} />}
      {calibration && <CalibrateDialog onCancel={() => setCalibration(null)} onApply={applyCalibration} />}
      <Link to={backTo} className="sr-only">{t('editor.backToPlan')}</Link>
    </div>
  )
}

const round1 = (v: number) => Math.round(v * 2) / 2

function Toggle({ on, onClick, icon, label }: { on: boolean; onClick: () => void; icon: ReactNode; label: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn('flex min-h-11 items-center gap-3 rounded-control px-3 text-sm [&_svg]:size-4', on ? 'bg-muted text-fg' : 'text-fg-muted hover:bg-muted')}>
      {icon}
      <span className="flex-1 text-start">{label}</span>
      <span className={cn('h-5 w-9 rounded-chip border p-0.5 transition-colors', on ? 'border-primary bg-primary' : 'border-line bg-surface')} aria-hidden>
        <span className={cn('block size-3.5 rounded-chip transition-transform', on ? 'translate-x-4 bg-on-primary rtl:-translate-x-4' : 'bg-fg-muted')} />
      </span>
    </button>
  )
}

function useModal() {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    d?.showModal()
    return () => d?.close()
  }, [])
  return ref
}

function PublishDialog({ count, onCancel, onConfirm }: { count: number; onCancel: () => void; onConfirm: () => void }) {
  const { t } = useTranslation()
  const ref = useModal()
  const id = useId()
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={onCancel} className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-card border border-line bg-surface p-6 text-fg shadow-raised backdrop:bg-fg/30">
      <h2 id={id} className="font-display text-2xl">{t('editor.publishTitle')}</h2>
      <p className="mt-3 text-sm text-fg-muted">{t('editor.publishBody', { count })}</p>
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="secondary" onClick={onCancel}>{t('editor.cancel')}</Button>
        <Button onClick={onConfirm}><Lock aria-hidden />{t('editor.publishConfirm')}</Button>
      </div>
    </dialog>
  )
}

function CalibrateDialog({ onCancel, onApply }: { onCancel: () => void; onApply: (metres: number) => void }) {
  const { t } = useTranslation()
  const ref = useModal()
  const id = useId()
  const [value, setValue] = useState('10')
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={onCancel} className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-card border border-line bg-surface p-6 text-fg shadow-raised backdrop:bg-fg/30">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          onApply(Number(value))
        }}
      >
        <h2 id={id} className="font-display text-2xl">{t('editor.bg.calibrateTitle')}</h2>
        <label className="mt-4 flex flex-col gap-1.5 text-sm font-medium text-fg">
          {t('editor.bg.realDistance')}
          <input autoFocus type="number" min={0.1} step={0.1} value={value} onChange={(e) => setValue(e.target.value)} className="min-h-11 rounded-control border border-line bg-surface px-3 text-base tabular-nums" />
        </label>
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" onClick={onCancel}>{t('editor.cancel')}</Button>
          <Button type="submit" disabled={!(Number(value) > 0)}>{t('editor.bg.apply')}</Button>
        </div>
      </form>
    </dialog>
  )
}

