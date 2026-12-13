import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import type { DerivedAttributes } from '../layout/engine'
import { footfallField } from '../layout/footfall'
import {
  addRows, addSingle, islandRects, LANDMARK_KINDS, moveSelection, newId, rowRects, snapTo, zoneAt,
  type EdLayout, type Selection,
} from './model'
import type { Editor } from './useEditor'

export type Tool = 'select' | 'row' | 'island' | 'single' | 'landmark' | 'zone' | 'hand' | 'calibrate'
type Pt = { x: number; y: number }
type Rect = { x: number; y: number; width: number; depth: number }

interface Props {
  editor: Editor
  tool: Tool
  landmarkKind: string
  boothSize: { width: number; depth: number }
  locked: boolean
  problemIds: Set<string>
  attrs: Map<string, DerivedAttributes>
  showHeat: boolean
  showGrid: boolean
  backgroundUrl: string | null
  /** Bumped by the parent to ask for a fit-to-screen. */
  fitSignal: number
  onToolDone: () => void
  onCalibrate: (a: Pt, b: Pt) => void
}

type Drag =
  | { type: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { type: 'move'; start: Pt; base: EdLayout; sel: NonNullable<Selection> }
  | { type: 'marquee'; start: Pt; cur: Pt; add: boolean }
  | { type: 'draw'; start: Pt; cur: Pt }
  | { type: 'resize'; kind: 'landmark' | 'zone'; id: string; start: Pt; orig: Rect; base: EdLayout }

const PAD = 2 // metres of margin when fitting

export function EditorCanvas(p: Props) {
  const { t } = useTranslation()
  const { layout, selection } = p.editor
  const wrap = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<{ scale: number; ox: number; oy: number } | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [hover, setHover] = useState<Pt | null>(null)
  const [spaceDown, setSpaceDown] = useState(false)
  const [calib, setCalib] = useState<Pt | null>(null)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => e && setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fitView = useCallback(() => {
    if (!size.w || !size.h) return null
    const scale = Math.min(size.w / (layout.width + 2 * PAD), size.h / (layout.depth + 2 * PAD))
    return { scale, ox: (size.w - layout.width * scale) / 2, oy: (size.h - layout.depth * scale) / 2 }
  }, [size, layout.width, layout.depth])

  // Fit on first measure and whenever the parent asks.
  const [fittedFor, setFittedFor] = useState(-1)
  if (size.w && fittedFor !== p.fitSignal) {
    const v = fitView()
    if (v) {
      setView(v)
      setFittedFor(p.fitSignal)
    }
  }
  const v = view ?? { scale: 10, ox: 0, oy: 0 }

  const toM = useCallback(
    (clientX: number, clientY: number): Pt => {
      const r = svg.current!.getBoundingClientRect()
      return { x: (clientX - r.left - v.ox) / v.scale, y: (clientY - r.top - v.oy) / v.scale }
    },
    [v.ox, v.oy, v.scale],
  )

  // Wheel: pan; with Ctrl/⌘ (or a pinch), zoom around the pointer.
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      setView((cur) => {
        const c = cur ?? { scale: 10, ox: 0, oy: 0 }
        if (e.ctrlKey || e.metaKey) {
          const r = el.getBoundingClientRect()
          const mx = e.clientX - r.left, my = e.clientY - r.top
          const scale = Math.min(200, Math.max(2, c.scale * Math.exp(-e.deltaY * 0.0025)))
          const k = scale / c.scale
          return { scale, ox: mx - (mx - c.ox) * k, oy: my - (my - c.oy) * k }
        }
        return { ...c, ox: c.ox - e.deltaX, oy: c.oy - e.deltaY }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)) {
        setSpaceDown(true)
      }
    }
    const up = (e: KeyboardEvent) => e.code === 'Space' && setSpaceDown(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  const zoomBy = (k: number) =>
    setView((c) => {
      const cur = c ?? v
      const mx = size.w / 2, my = size.h / 2
      const scale = Math.min(200, Math.max(2, cur.scale * k))
      return { scale, ox: mx - (mx - cur.ox) * (scale / cur.scale), oy: my - (my - cur.oy) * (scale / cur.scale) }
    })

  const isSelected = (kind: 'booth' | 'landmark' | 'zone', id: string) => selection?.kind === kind && selection.ids.includes(id)

  const ghost: Rect[] = useMemo(() => {
    if (drag?.type !== 'draw') return []
    if (p.tool === 'row') return rowRects(drag.start, drag.cur, p.boothSize, layout.width)
    if (p.tool === 'island') return islandRects(drag.start, drag.cur, p.boothSize, layout.width).flat()
    if (p.tool === 'zone') return [normRect(drag.start, drag.cur)]
    return []
  }, [drag, p.tool, p.boothSize, layout.width])

  const placeBooth = (m: Pt) => {
    const r = { x: snapTo(m.x - p.boothSize.width / 2), y: snapTo(m.y - p.boothSize.depth / 2), width: p.boothSize.width, depth: p.boothSize.depth, front: 's' as const }
    const out = addSingle(layout, r)
    p.editor.commit(out.layout, { kind: 'booth', ids: out.ids })
  }

  const placeLandmark = (kind: string, m: Pt) => {
    const def = LANDMARK_KINDS.find((k) => k.kind === kind) ?? { width: 3, depth: 2 }
    const l = { id: newId(), kind, label: null, x: snapTo(m.x - def.width / 2), y: snapTo(m.y - def.depth / 2), width: def.width, depth: def.depth }
    p.editor.commit({ ...layout, landmarks: [...layout.landmarks, l] }, { kind: 'landmark', ids: [l.id] })
  }

  const onPointerDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (e.button === 2) return
    svg.current?.setPointerCapture(e.pointerId)
    const m = toM(e.clientX, e.clientY)
    if (e.button === 1 || spaceDown || p.tool === 'hand') {
      setDrag({ type: 'pan', sx: e.clientX, sy: e.clientY, ox: v.ox, oy: v.oy })
      return
    }
    const target = (e.target as Element).closest<SVGElement>('[data-kind]')
    const kind = target?.dataset.kind as 'booth' | 'landmark' | 'zone' | 'handle' | undefined
    const id = target?.dataset.id

    if (p.tool === 'calibrate') {
      if (!calib) setCalib(m)
      else {
        p.onCalibrate(calib, m)
        setCalib(null)
      }
      return
    }
    if (p.tool === 'single') return placeBooth(m)
    if (p.tool === 'landmark') {
      placeLandmark(p.landmarkKind, m)
      p.onToolDone()
      return
    }
    if (p.tool === 'row' || p.tool === 'island' || p.tool === 'zone') {
      const s = { x: snapTo(m.x), y: snapTo(m.y) }
      setDrag({ type: 'draw', start: s, cur: s })
      return
    }
    // select tool
    if (kind === 'handle' && id && selection && selection.kind !== 'booth') {
      const obj = (selection.kind === 'landmark' ? layout.landmarks : layout.zones).find((o) => o.id === id)
      if (obj) {
        p.editor.beginDrag()
        setDrag({ type: 'resize', kind: selection.kind, id, start: m, orig: { x: obj.x, y: obj.y, width: obj.width, depth: obj.depth }, base: layout })
      }
      return
    }
    if ((kind === 'booth' || kind === 'landmark' || kind === 'zone') && id) {
      let sel: NonNullable<Selection>
      if (e.shiftKey && selection?.kind === kind) {
        sel = { kind, ids: selection.ids.includes(id) ? selection.ids.filter((x) => x !== id) : [...selection.ids, id] }
      } else if (isSelected(kind, id)) {
        sel = selection!
      } else {
        sel = { kind, ids: [id] }
      }
      p.editor.select(sel.ids.length ? sel : null)
      if (sel.ids.length) {
        p.editor.beginDrag()
        setDrag({ type: 'move', start: m, base: layout, sel })
      }
      return
    }
    setDrag({ type: 'marquee', start: m, cur: m, add: e.shiftKey })
    if (!e.shiftKey) p.editor.select(null)
  }

  const onPointerMove = (e: RPointerEvent<SVGSVGElement>) => {
    const m = toM(e.clientX, e.clientY)
    setHover(m)
    if (!drag) return
    if (drag.type === 'pan') {
      setView({ scale: v.scale, ox: drag.ox + e.clientX - drag.sx, oy: drag.oy + e.clientY - drag.sy })
    } else if (drag.type === 'move') {
      const dx = snapTo(m.x - drag.start.x), dy = snapTo(m.y - drag.start.y)
      p.editor.preview(moveSelection(drag.base, drag.sel, dx, dy))
    } else if (drag.type === 'marquee') {
      setDrag({ ...drag, cur: m })
    } else if (drag.type === 'draw') {
      setDrag({ ...drag, cur: { x: snapTo(m.x), y: snapTo(m.y) } })
    } else if (drag.type === 'resize') {
      const w = Math.max(0.5, snapTo(drag.orig.width + m.x - drag.start.x))
      const d = Math.max(0.5, snapTo(drag.orig.depth + m.y - drag.start.y))
      const patch = <T extends { id: string }>(arr: T[]) => arr.map((o) => (o.id === drag.id ? { ...o, width: w, depth: d } : o))
      p.editor.preview(drag.kind === 'landmark' ? { ...drag.base, landmarks: patch(drag.base.landmarks) } : { ...drag.base, zones: patch(drag.base.zones) })
    }
  }

  const onPointerUp = () => {
    if (!drag) return
    if (drag.type === 'move' || drag.type === 'resize') {
      // Booths moved into another zone pick it up.
      if (drag.type === 'move' && drag.sel.kind === 'booth') {
        const ids = new Set(drag.sel.ids)
        p.editor.preview({ ...layout, booths: layout.booths.map((b) => (ids.has(b.id) ? { ...b, zoneId: zoneAt(layout, b)?.id ?? null } : b)) })
      }
      p.editor.endDrag()
    } else if (drag.type === 'marquee') {
      const r = normRect(drag.start, drag.cur)
      if (r.width > 0.3 || r.depth > 0.3) {
        const inside = (o: Rect) => o.x >= r.x && o.y >= r.y && o.x + o.width <= r.x + r.width && o.y + o.depth <= r.y + r.depth
        const booths = layout.booths.filter(inside).map((b) => b.id)
        const landmarks = layout.landmarks.filter(inside).map((l) => l.id)
        const prev = drag.add && selection?.kind === 'booth' ? selection.ids : []
        if (booths.length) p.editor.select({ kind: 'booth', ids: [...new Set([...prev, ...booths])] })
        else if (landmarks.length) p.editor.select({ kind: 'landmark', ids: landmarks })
      }
    } else if (drag.type === 'draw') {
      if (p.tool === 'row' || p.tool === 'island') {
        const rows = p.tool === 'row' ? [rowRects(drag.start, drag.cur, p.boothSize, layout.width)] : islandRects(drag.start, drag.cur, p.boothSize, layout.width)
        const out = addRows(layout, rows)
        p.editor.commit(out.layout, { kind: 'booth', ids: out.ids })
      } else if (p.tool === 'zone') {
        const r = normRect(drag.start, drag.cur)
        if (r.width >= 1 && r.depth >= 1) {
          const z = { id: newId(), name: t('editor.newZone', { n: layout.zones.length + 1 }), purpose: 'vendors' as const, categories: [], ...r }
          const booths = layout.booths.map((b) => {
            const cx = b.x + b.width / 2, cy = b.y + b.depth / 2
            return cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.depth ? { ...b, zoneId: z.id } : b
          })
          p.editor.commit({ ...layout, zones: [...layout.zones, z], booths }, { kind: 'zone', ids: [z.id] })
          p.onToolDone()
        }
      }
    }
    setDrag(null)
  }

  const onDrop = (e: React.DragEvent) => {
    const kind = e.dataTransfer.getData('application/x-landmark')
    if (!kind) return
    e.preventDefault()
    placeLandmark(kind, toM(e.clientX, e.clientY))
  }

  const heat = useMemo(() => {
    if (!p.showHeat) return null
    const f = footfallField(layout, layout.booths, layout.landmarks)
    const cells: { x: number; y: number; o: number }[] = []
    for (let r = 0; r < f.rows; r++)
      for (let c = 0; c < f.cols; c++) {
        const val = f.values[r * f.cols + c]!
        if (val >= 0) cells.push({ x: c * f.res, y: r * f.res, o: 0.05 + Math.pow(val, 1.3) * 0.75 })
      }
    return { cells, res: f.res }
  }, [p.showHeat, layout])

  const bg = layout.background
  const cursor = drag?.type === 'pan' || spaceDown || p.tool === 'hand' ? (drag ? 'grabbing' : 'grab') : p.tool === 'select' ? 'default' : 'crosshair'
  const stroke = (px: number) => px / v.scale // a stroke that stays `px` wide on screen
  const oneSel = selection && selection.kind !== 'booth' && selection.ids.length === 1
    ? (selection.kind === 'landmark' ? layout.landmarks : layout.zones).find((o) => o.id === selection.ids[0])
    : null

  return (
    <div ref={wrap} className="relative h-full min-h-0 w-full overflow-hidden bg-canvas" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <svg
        ref={svg}
        role="application"
        aria-label={t('editor.canvasLabel')}
        aria-describedby="editor-canvas-help"
        tabIndex={0}
        width={size.w}
        height={size.h}
        className="block touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        style={{ cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <pattern id="grid-1m" width={1} height={1} patternUnits="userSpaceOnUse">
            <path d="M1 0H0V1" fill="none" className="stroke-line" strokeWidth={stroke(0.5)} />
          </pattern>
          <pattern id="grid-5m" width={5} height={5} patternUnits="userSpaceOnUse">
            <rect width={5} height={5} fill="url(#grid-1m)" />
            <path d="M5 0H0V5" fill="none" className="stroke-fg-muted/40" strokeWidth={stroke(0.75)} />
          </pattern>
          <filter id="editor-heat-blur" x={-1} y={-1} width={layout.width + 2} height={layout.depth + 2} filterUnits="userSpaceOnUse">
            <feGaussianBlur stdDeviation={0.45} />
          </filter>
        </defs>
        <g transform={`translate(${v.ox} ${v.oy}) scale(${v.scale})`}>
          {bg && p.backgroundUrl && (
            <image
              href={p.backgroundUrl} x={bg.x} y={bg.y} width={bg.naturalWidth / bg.pxPerMetre} height={bg.naturalHeight / bg.pxPerMetre}
              opacity={bg.opacity} preserveAspectRatio="none" pointerEvents="none"
            />
          )}
          <rect x={0} y={0} width={layout.width} height={layout.depth} className={cn(bg && p.backgroundUrl ? 'fill-surface/40' : 'fill-surface')} />
          {p.showGrid && <rect x={0} y={0} width={layout.width} height={layout.depth} fill="url(#grid-5m)" pointerEvents="none" />}
          <rect x={0} y={0} width={layout.width} height={layout.depth} fill="none" className="stroke-fg" strokeWidth={stroke(2)} pointerEvents="none" />

          {layout.zones.map((z) => (
            <g key={z.id} data-kind="zone" data-id={z.id}>
              <rect
                x={z.x} y={z.y} width={z.width} height={z.depth}
                className={cn(isSelected('zone', z.id) ? 'fill-accent-2/15 stroke-primary' : 'fill-accent-2/5 stroke-accent-2/60')}
                strokeWidth={stroke(isSelected('zone', z.id) ? 2 : 1)} strokeDasharray={`${stroke(6)} ${stroke(4)}`}
              />
              <text x={z.x + 0.4} y={z.y + 0.9} fontSize={0.65} className="fill-fg-muted font-medium uppercase" letterSpacing={0.06} pointerEvents="none">
                {z.name}
              </text>
            </g>
          ))}

          {heat && (
            <g filter="url(#editor-heat-blur)" className="fill-accent" pointerEvents="none">
              {heat.cells.map((c, i) => <rect key={i} x={c.x} y={c.y} width={heat.res + 0.02} height={heat.res + 0.02} opacity={c.o} />)}
            </g>
          )}

          {layout.landmarks.map((l) => {
            const label = l.label ?? (t(`plan.landmarks.${l.kind}`) || t('editor.otherLandmark'))
            const sel = isSelected('landmark', l.id)
            return (
              <g key={l.id} data-kind="landmark" data-id={l.id}>
                <rect
                  x={l.x} y={l.y} width={Math.max(l.width, 0.5)} height={Math.max(l.depth, 0.5)} rx={0.25}
                  className={cn(l.kind === 'entrance' || l.kind === 'exit' ? 'fill-primary/20' : 'fill-muted', sel ? 'stroke-primary' : 'stroke-line')}
                  strokeWidth={stroke(sel ? 2 : 1)}
                />
                <text
                  x={l.x + Math.max(l.width, 0.5) / 2} y={l.y + Math.max(l.depth, 0.5) / 2 + 0.22} textAnchor="middle"
                  fontSize={Math.min(0.7, Math.max(0.35, l.width / Math.max(label.length, 1) / 0.55))}
                  className="fill-fg-muted font-medium" pointerEvents="none"
                >
                  {label}
                </text>
              </g>
            )
          })}

          {layout.booths.map((b) => {
            const sel = isSelected('booth', b.id)
            const bad = p.problemIds.has(b.id)
            const a = p.attrs.get(b.id)
            const booked = b.status === 'awarded' || b.status === 'held'
            const edge = frontEdge(b)
            return (
              <g key={b.id} data-kind="booth" data-id={b.id}>
                <rect
                  x={b.x + 0.05} y={b.y + 0.05} width={b.width - 0.1} height={b.depth - 0.1} rx={0.18}
                  className={cn(
                    sel ? 'fill-booth-selected/25 stroke-booth-selected' : bad ? 'fill-danger/10 stroke-danger' : booked || b.status === 'blocked' ? 'fill-booth-taken stroke-booth-open-line' : a?.tier === 'prime' ? 'fill-booth-prime stroke-booth-prime-line' : 'fill-booth-open stroke-booth-open-line',
                  )}
                  strokeWidth={stroke(sel ? 2.5 : 1)}
                  strokeDasharray={b.status === 'blocked' ? `${stroke(4)} ${stroke(3)}` : undefined}
                />
                <line {...edge} strokeWidth={0.22} strokeLinecap="round" className="stroke-booth-front" />
                <text x={b.x + b.width / 2} y={b.y + b.depth / 2 + 0.25} textAnchor="middle" fontSize={Math.min(0.8, b.width * 0.28)} className={cn('font-semibold tabular-nums', booked ? 'fill-booth-taken-fg' : 'fill-fg')} pointerEvents="none">
                  {b.label}
                </text>
              </g>
            )
          })}

          {oneSel && (
            <rect
              data-kind="handle" data-id={oneSel.id}
              x={oneSel.x + Math.max(oneSel.width, 0.5) - stroke(6)} y={oneSel.y + Math.max(oneSel.depth, 0.5) - stroke(6)}
              width={stroke(12)} height={stroke(12)} className="fill-surface stroke-primary" strokeWidth={stroke(2)} style={{ cursor: 'nwse-resize' }}
            />
          )}

          {ghost.map((g, i) => (
            <rect key={i} x={g.x + 0.05} y={g.y + 0.05} width={g.width - 0.1} height={g.depth - 0.1} rx={0.18} className="fill-primary/10 stroke-primary" strokeWidth={stroke(1.5)} strokeDasharray={`${stroke(5)} ${stroke(3)}`} pointerEvents="none" />
          ))}
          {drag?.type === 'draw' && (p.tool === 'row' || p.tool === 'island') && ghost.length > 0 && (
            <text x={ghost[ghost.length - 1]!.x + ghost[ghost.length - 1]!.width + 0.4} y={ghost[ghost.length - 1]!.y + 1} fontSize={stroke(13)} className="fill-primary font-medium tabular-nums" pointerEvents="none">
              {t('editor.ghostCount', { count: ghost.length })}
            </text>
          )}
          {drag?.type === 'marquee' && (() => {
            const r = normRect(drag.start, drag.cur)
            return <rect x={r.x} y={r.y} width={r.width} height={r.depth} className="fill-primary/5 stroke-primary" strokeWidth={stroke(1)} strokeDasharray={`${stroke(4)} ${stroke(3)}`} pointerEvents="none" />
          })()}
          {calib && (
            <g pointerEvents="none">
              <circle cx={calib.x} cy={calib.y} r={stroke(5)} className="fill-primary" />
              {hover && <line x1={calib.x} y1={calib.y} x2={hover.x} y2={hover.y} className="stroke-primary" strokeWidth={stroke(1.5)} />}
            </g>
          )}

          {/* Hall size */}
          <text x={layout.width / 2} y={-stroke(10)} textAnchor="middle" fontSize={stroke(12)} className="fill-fg-muted tabular-nums" pointerEvents="none">
            {t('editor.metres', { n: layout.width })}
          </text>
          <text x={-stroke(10)} y={layout.depth / 2} textAnchor="middle" fontSize={stroke(12)} transform={`rotate(-90 ${-stroke(10)} ${layout.depth / 2})`} className="fill-fg-muted tabular-nums" pointerEvents="none">
            {t('editor.metres', { n: layout.depth })}
          </text>
        </g>
      </svg>

      <p id="editor-canvas-help" className="sr-only">{t('editor.canvasHelp')}</p>

      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-end justify-between gap-3">
        <p className="pointer-events-auto rounded-chip border border-line bg-surface/95 px-3 py-1.5 text-xs text-fg-muted tabular-nums shadow-raised" aria-live="polite">
          {hover && hover.x >= 0 && hover.y >= 0 && hover.x <= layout.width && hover.y <= layout.depth
            ? t('editor.cursor', { x: snapTo(hover.x).toFixed(1), y: snapTo(hover.y).toFixed(1) })
            : t(`editor.toolHint.${p.tool}`)}
        </p>
        <div className="pointer-events-auto flex items-center rounded-chip border border-line bg-surface shadow-raised">
          <button type="button" onClick={() => zoomBy(1 / 1.25)} aria-label={t('plan.zoomOut')} className="grid size-11 place-items-center rounded-s-chip text-fg hover:bg-muted">−</button>
          <button type="button" onClick={() => setView(fitView())} className="h-11 min-w-16 px-2 text-sm tabular-nums text-fg hover:bg-muted" aria-label={t('plan.zoomFit')}>
            {Math.round((v.scale / (fitView()?.scale ?? v.scale)) * 100)}%
          </button>
          <button type="button" onClick={() => zoomBy(1.25)} aria-label={t('plan.zoomIn')} className="grid size-11 place-items-center rounded-e-chip text-fg hover:bg-muted">+</button>
        </div>
      </div>
    </div>
  )
}

function normRect(a: Pt, b: Pt): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), depth: Math.abs(b.y - a.y) }
}

function frontEdge(b: { x: number; y: number; width: number; depth: number; front: string }) {
  const i = 0.12
  if (b.front === 'n') return { x1: b.x + i, y1: b.y + i, x2: b.x + b.width - i, y2: b.y + i }
  if (b.front === 's') return { x1: b.x + i, y1: b.y + b.depth - i, x2: b.x + b.width - i, y2: b.y + b.depth - i }
  if (b.front === 'e') return { x1: b.x + b.width - i, y1: b.y + i, x2: b.x + b.width - i, y2: b.y + b.depth - i }
  return { x1: b.x + i, y1: b.y + i, x2: b.x + i, y2: b.y + b.depth - i }
}
