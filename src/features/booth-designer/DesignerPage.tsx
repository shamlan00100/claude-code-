/** The vendor's booth designer: pick a preset, adjust finishes and pieces, save, share with a contractor. */
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Download, Plus, RotateCw, Trash2, Undo2 } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { Checkbox } from '@/components/ui/checkbox'
import { Segmented } from '@/components/ui/segmented'
import { EmptyState } from '@/components/layout/EmptyState'
import { cn } from '@/lib/utils'
import { usePlan } from '@/features/floor-plan/data/hooks'
import { ErrorNote, Loading } from '@/features/floor-plan/pages'
import type { PlanData } from '@/features/floor-plan/types'
import { useVendorProfile } from '@/features/onboarding/hooks'
import type { VendorProfile } from '@/features/onboarding/types'
import { useMyRequest } from '@/features/booking/hooks'
import { planPath } from '@/features/booking/logic'
import {
  ACCENTS, addModule, clashes, FASCIA_HEIGHT, FLOORS, MODULE_KINDS, MODULE_SIZE, MOODS, moveModule, presetConfig, presetFor,
  PRESETS, nearbyBooths, removeModule, rotateModule, shellFromPlan, specRows, fitToShell, WALL_FINISHES, WALL_HEIGHT,
  type Accent, type DesignConfig, type Floor, type ModuleKind, type Shell, type WallFinish,
} from './model'
import { useDesignSource, useSavedDesign } from './hooks'
import { DesignError, type SavedDesign } from './source'

const Scene = lazy(() => import('./Scene'))

type Tab = 'style' | 'finishes' | 'pieces' | 'spec'
const metres = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })

export function DesignerPage() {
  const { t } = useTranslation()
  const { org = '', event = '', booth: label = '' } = useParams()
  const plan = usePlan({ by: 'slug', orgSlug: org, slug: event }, 'vendor')
  const { state: profileState } = useVendorProfile()
  const data = plan.status === 'ready' ? plan.data : null
  const booth = data?.booths.find((b) => b.label === label) ?? null
  const saved = useSavedDesign(booth?.id ?? null)
  const [request] = useMyRequest(data?.event.id ?? null)

  if (plan.status === 'error' || saved.status === 'error') return <ErrorNote />
  if (plan.status === 'loading' || profileState.status !== 'ready') return <Loading />
  if (!data || !booth) {
    return (
      <EmptyState
        title={t('designer.notFound')}
        body=""
        action={<Link to={data ? planPath(org, event) : '/v'} className={buttonVariants()}>{t('plan.back')}</Link>}
      />
    )
  }
  if (saved.status === 'loading') return <Loading />
  const mine = request.status === 'ready' && !!request.data?.choices.some((c) => c.boothId === booth.id && c.state === 'awarded')
  return <Designer key={booth.id} plan={data} boothId={booth.id} profile={profileState.profile} saved={saved.data} mine={mine} />
}

function Designer({ plan, boothId, profile, saved: initialSaved, mine }: { plan: PlanData; boothId: string; profile: VendorProfile | null; saved: SavedDesign | null; mine: boolean }) {
  const { t } = useTranslation()
  const source = useDesignSource()
  const booth = plan.booths.find((b) => b.id === boothId)!
  const shell = useMemo<Shell>(
    () => shellFromPlan(booth, plan.booths.filter((b) => b.id !== booth.id), { width: plan.floor.width, depth: plan.floor.depth }),
    [booth, plan],
  )
  const nearby = useMemo(() => nearbyBooths(booth, plan.booths.filter((b) => b.id !== booth.id)), [booth, plan])
  const start = useMemo<DesignConfig>(() => {
    if (initialSaved) return fitToShell(initialSaved.config, shell)
    const cfg = presetConfig(presetFor(profile?.category), shell)
    return { ...cfg, logo: { fascia: true, backWall: shell.walls.back } }
  }, [initialSaved, profile?.category, shell])

  const [saved, setSaved] = useState<SavedDesign | null>(initialSaved)
  const [config, setConfig] = useState<DesignConfig>(start)
  const [undo, setUndo] = useState<DesignConfig | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('style')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ code: DesignError['code'] } | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const capture = useRef<(() => string) | null>(null)

  const dirty = !saved || JSON.stringify(saved.config) !== JSON.stringify(config)
  const clash = useMemo(() => clashes(config.modules), [config.modules])
  const brand = profile?.brandColours[0]
  const logoUrl = profile?.logoCutout?.url ?? profile?.logo?.url ?? null
  const businessName = profile?.businessName ?? ''
  const sel = config.modules.find((m) => m.id === selected) ?? null

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const change = (next: DesignConfig) => {
    setConfig(next)
    setJustSaved(false)
  }
  const onMove = useCallback((id: string, x: number, z: number) => setConfig((c) => moveModule(c, id, x, z, shell)), [shell])
  const onCapture = useCallback((fn: () => string) => {
    capture.current = fn
  }, [])

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const name = `${businessName || t('designer.myDesign')} · ${booth.label}`.slice(0, 80)
      const next = await source.save({ id: saved?.id ?? null, boothId, eventId: plan.event.id, name, config, version: saved?.version ?? null })
      setSaved(next)
      setJustSaved(true)
    } catch (e) {
      setError({ code: e instanceof DesignError ? e.code : 'unknown' })
    } finally {
      setBusy(false)
    }
  }

  const reloadSaved = async () => {
    setError(null)
    const fresh = await source.get(boothId).catch(() => null)
    setSaved(fresh)
    if (fresh) setConfig(fitToShell(fresh.config, shell))
  }

  const download = () => {
    const img = capture.current?.()
    if (!img) return
    downloadWithDisclaimer(img, `${plan.event.name} · ${booth.label}`, t('designer.disclaimerShort'), `souqos-${booth.label}.png`)
  }

  const openSides = 1 + Number(!shell.walls.left) + Number(!shell.walls.right) + Number(!shell.walls.back)

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <Link to={planPath(plan.event.orgSlug, plan.event.slug)} className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-medium text-fg-muted hover:text-fg">
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t('designer.backToPlan')}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">{plan.event.name}</p>
            <h1 className="mt-1 flex flex-wrap items-center gap-2 text-2xl leading-tight text-fg sm:text-3xl">
              {t('designer.title', { label: booth.label })}
              <Chip tone={mine ? 'success' : 'neutral'}>{mine ? t('designer.yourBooth') : t('designer.preview')}</Chip>
            </h1>
            <p className="mt-1 text-sm text-fg-muted tabular-nums">
              {t('designer.size', { width: metres(shell.width), depth: metres(shell.depth) })} · {t('designer.openSides', { count: openSides })}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <p role="status" className="text-sm text-fg-muted">
              {busy ? t('designer.saving') : dirty ? (saved ? t('designer.unsaved') : t('designer.notSaved')) : justSaved ? t('designer.saved') : t('designer.upToDate')}
            </p>
            <Button onClick={save} disabled={busy || !dirty}>{t('designer.save')}</Button>
          </div>
        </div>
        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-danger/40 bg-danger/5 p-3 text-sm text-fg">
            <span>{t(`designer.errors.${error.code}`)}</span>
            {error.code === 'stale' && <Button variant="secondary" size="sm" onClick={reloadSaved}>{t('designer.reload')}</Button>}
          </div>
        )}
        {!mine && <p className="text-sm text-fg-muted">{t('designer.previewHint')}</p>}
      </div>

      <div className="flex flex-col gap-5">
        <section aria-label={t('designer.viewLabel')} className="flex flex-col gap-2">
          <div className="relative h-[min(56vh,480px)] min-h-[300px] overflow-hidden rounded-card border border-line bg-muted sm:h-[520px]">
            <SceneBoundary fallback={<p className="grid h-full place-items-center p-6 text-center text-sm text-fg-muted">{t('designer.no3d')}</p>}>
              <Suspense fallback={<p role="status" className="grid h-full place-items-center text-sm text-fg-muted">{t('designer.loading3d')}</p>}>
                <Scene
                  shell={shell}
                  nearby={nearby}
                  config={config}
                  selectedId={selected}
                  clashIds={clash}
                  logoUrl={logoUrl}
                  businessName={businessName}
                  brandColour={brand}
                  label={booth.label}
                  onSelect={setSelected}
                  onMove={onMove}
                  onCapture={onCapture}
                />
              </Suspense>
            </SceneBoundary>
            {sel && (
              <div className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-2 rounded-control border border-line bg-surface/95 p-1.5 ps-3 shadow-raised">
                <span className="truncate text-sm font-medium text-fg">{t(`designer.kinds.${sel.kind}`)}</span>
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon" aria-label={t('designer.rotate')} title={t('designer.rotate')} onClick={() => change(rotateModule(config, sel.id, shell))}>
                    <RotateCw aria-hidden />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={t('designer.remove')} title={t('designer.remove')} onClick={() => { change(removeModule(config, sel.id)); setSelected(null) }}>
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              </div>
            )}
          </div>
          <p className="text-xs leading-relaxed text-fg-muted">
            {t('designer.hint')} {t('designer.disclaimerShort')}
          </p>
          {clash.size > 0 && <p className="text-sm text-warning">{t('designer.clash')}</p>}
        </section>

        <aside className="flex flex-col gap-4">
          <div role="tablist" aria-label={t('designer.controls')} className="grid grid-cols-4 gap-1 rounded-control border border-line bg-muted/50 p-1">
            {(['style', 'finishes', 'pieces', 'spec'] as const).map((k) => (
              <button
                key={k}
                role="tab"
                id={`tab-${k}`}
                aria-selected={tab === k}
                aria-controls={`panel-${k}`}
                onClick={() => setTab(k)}
                className={cn('min-h-11 rounded-[8px] text-sm font-medium transition-colors', tab === k ? 'bg-surface text-fg shadow-raised' : 'text-fg-muted hover:text-fg')}
              >
                {t(`designer.tabs.${k}`)}
              </button>
            ))}
          </div>

          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="flex flex-col gap-5">
            {tab === 'style' && (
              <>
                <Group title={t('designer.presetTitle')} hint={t('designer.presetHint')}>
                  <div role="radiogroup" aria-label={t('designer.presetTitle')} className="grid grid-cols-2 gap-2">
                    {PRESETS.map((p) => (
                      <Option
                        key={p}
                        checked={config.preset === p}
                        onClick={() => {
                          setUndo(config)
                          change(presetConfig(p, shell, config))
                          setSelected(null)
                        }}
                        title={t(`designer.presets.${p}`)}
                        hint={t(`designer.presetHints.${p}`)}
                      />
                    ))}
                  </div>
                  {undo && (
                    <Button variant="ghost" size="sm" className="w-fit" onClick={() => { change(undo); setUndo(null) }}>
                      <Undo2 aria-hidden />
                      {t('designer.undoPreset')}
                    </Button>
                  )}
                </Group>
                <Group title={t('designer.lighting')}>
                  <Segmented label={t('designer.lighting')} value={config.mood} options={MOODS.map((m) => ({ value: m, label: t(`designer.moods.${m}`) }))} onChange={(mood) => change({ ...config, mood })} />
                </Group>
              </>
            )}

            {tab === 'finishes' && (
              <>
                <Swatches title={t('designer.walls')} value={config.walls} options={WALL_FINISHES} onChange={(walls) => change({ ...config, walls })} />
                <Swatches title={t('designer.floor')} value={config.floor} options={FLOORS} onChange={(floor) => change({ ...config, floor })} />
                <Swatches
                  title={t('designer.accent')}
                  value={config.accent}
                  options={brand ? ACCENTS : ACCENTS.filter((a) => a !== 'brand')}
                  brand={brand}
                  onChange={(accent) => change({ ...config, accent })}
                />
                <Group title={t('designer.logoTitle')} hint={logoUrl ? t('designer.logoHint') : undefined}>
                  <Checkbox label={t('designer.logoFascia')} checked={config.logo.fascia} onChange={(fascia) => change({ ...config, logo: { ...config.logo, fascia } })} />
                  <Checkbox
                    label={t('designer.logoBack')}
                    hint={shell.walls.back ? undefined : t('designer.noBackWall')}
                    disabled={!shell.walls.back}
                    checked={config.logo.backWall && shell.walls.back}
                    onChange={(backWall) => change({ ...config, logo: { ...config.logo, backWall } })}
                  />
                  {!logoUrl && (
                    <p className="text-sm text-fg-muted">
                      {t('designer.noLogo')}{' '}
                      <Link to="/v/profile" className="font-medium text-fg underline underline-offset-4">{t('designer.addLogo')}</Link>
                    </p>
                  )}
                </Group>
              </>
            )}

            {tab === 'pieces' && (
              <>
                <Group title={t('designer.addTitle')} hint={t('designer.addHint')}>
                  <ul className="grid grid-cols-2 gap-2">
                    {MODULE_KINDS.map((k) => (
                      <li key={k}>
                        <button
                          type="button"
                          onClick={() => {
                            const next = addModule(config, k, shell)
                            change(next)
                            setSelected(next.modules.at(-1)?.id ?? null)
                          }}
                          className="flex min-h-14 w-full items-center gap-2 rounded-control border border-line bg-surface px-3 py-2 text-start hover:bg-muted/60"
                        >
                          <Plus aria-hidden className="size-4 shrink-0 text-fg-muted" />
                          <span className="flex min-w-0 flex-col">
                            <span className="text-sm font-medium text-fg">{t(`designer.kinds.${k}`)}</span>
                            <span className="text-xs text-fg-muted tabular-nums">{sizeText(k)}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </Group>
                <Group title={t('designer.inBooth', { count: config.modules.length })}>
                  {config.modules.length === 0 ? (
                    <p className="text-sm text-fg-muted">{t('designer.empty')}</p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-line rounded-control border border-line">
                      {config.modules.map((m) => (
                        <li key={m.id} className={cn('flex items-center justify-between gap-2 p-1 ps-3', selected === m.id && 'bg-accent/10')}>
                          <button type="button" className="min-h-11 flex-1 text-start text-sm text-fg" aria-pressed={selected === m.id} onClick={() => setSelected(m.id)}>
                            {t(`designer.kinds.${m.kind}`)}
                            {clash.has(m.id) && <span className="ms-2 text-xs text-warning">{t('designer.overlaps')}</span>}
                          </button>
                          <Button variant="ghost" size="icon" aria-label={`${t('designer.rotate')}: ${t(`designer.kinds.${m.kind}`)}`} onClick={() => change(rotateModule(config, m.id, shell))}>
                            <RotateCw aria-hidden />
                          </Button>
                          <Button variant="ghost" size="icon" aria-label={`${t('designer.remove')}: ${t(`designer.kinds.${m.kind}`)}`} onClick={() => { change(removeModule(config, m.id)); if (selected === m.id) setSelected(null) }}>
                            <Trash2 aria-hidden />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Group>
              </>
            )}

            {tab === 'spec' && <Spec config={config} shell={shell} label={booth.label} onDownload={download} />}
          </div>
        </aside>
      </div>
    </div>
  )
}

function sizeText(k: ModuleKind) {
  const s = MODULE_SIZE[k]
  return `${metres(s.w)} × ${metres(s.d)} × ${metres(s.h)} m`
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-fg">{title}</h2>
      {hint && <p className="-mt-1 text-xs leading-relaxed text-fg-muted">{hint}</p>}
      {children}
    </section>
  )
}

function Option({ checked, onClick, title, hint }: { checked: boolean; onClick: () => void; title: string; hint?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      className={cn(
        'flex min-h-14 flex-col items-start justify-center rounded-control border px-3 py-2 text-start transition-colors',
        checked ? 'border-accent bg-accent/10 ring-1 ring-accent' : 'border-line bg-surface hover:bg-muted/60',
      )}
    >
      <span className="text-sm font-medium text-fg">{title}</span>
      {hint && <span className="text-xs leading-snug text-fg-muted">{hint}</span>}
    </button>
  )
}

const SWATCH_VAR: Record<string, string> = {
  oak: 'oak', walnut: 'walnut', travertine: 'travertine', 'white-plaster': 'plaster', 'fluted-plaster': 'fluted', linen: 'linen',
  concrete: 'concrete', brass: 'brass', 'matte-black': 'black',
}

function Swatches<T extends string>({ title, value, options, onChange, brand }: { title: string; value: T; options: readonly T[]; onChange: (v: T) => void; brand?: string }) {
  const { t } = useTranslation()
  return (
    <Group title={title}>
      <div role="radiogroup" aria-label={title} className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={value === o}
            onClick={() => onChange(o)}
            className={cn(
              'flex min-h-11 items-center gap-2 rounded-control border px-3 text-sm transition-colors',
              value === o ? 'border-accent bg-accent/10 text-fg ring-1 ring-accent' : 'border-line bg-surface text-fg-muted hover:text-fg',
            )}
          >
            <span
              aria-hidden
              className="size-5 rounded-full border border-line"
              style={{ background: o === 'brand' ? brand : `var(--ds-mat-${SWATCH_VAR[o] ?? 'plaster'})` }}
            />
            {t(`designer.finishes.${o as WallFinish | Floor | Accent}`)}
          </button>
        ))}
      </div>
    </Group>
  )
}

function Spec({ config, shell, label, onDownload }: { config: DesignConfig; shell: Shell; label: string; onDownload: () => void }) {
  const { t } = useTranslation()
  const rows = specRows(config)
  const walls = (['back', 'left', 'right'] as const).filter((k) => shell.walls[k])
  return (
    <>
      <Group title={t('designer.specTitle', { label })} hint={t('designer.specHint')}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-fg-muted">{t('designer.specSize')}</dt>
          <dd className="tabular-nums text-fg">{t('designer.size', { width: metres(shell.width), depth: metres(shell.depth) })}</dd>
          <dt className="text-fg-muted">{t('designer.specWalls')}</dt>
          <dd className="text-fg">
            {walls.length ? walls.map((w) => t(`designer.sides.${w}`)).join(', ') : t('designer.specNoWalls')} · <span className="tabular-nums">{metres(WALL_HEIGHT)} m</span>
          </dd>
          <dt className="text-fg-muted">{t('designer.specFascia')}</dt>
          <dd className="tabular-nums text-fg">{t('designer.size', { width: metres(shell.width), depth: metres(FASCIA_HEIGHT) })}</dd>
          <dt className="text-fg-muted">{t('designer.walls')}</dt>
          <dd className="text-fg">{t(`designer.finishes.${config.walls}`)}</dd>
          <dt className="text-fg-muted">{t('designer.floor')}</dt>
          <dd className="text-fg">{t(`designer.finishes.${config.floor}`)}</dd>
          <dt className="text-fg-muted">{t('designer.accent')}</dt>
          <dd className="text-fg">{t(`designer.finishes.${config.accent}`)}</dd>
          <dt className="text-fg-muted">{t('designer.lighting')}</dt>
          <dd className="text-fg">{t(`designer.moods.${config.mood}`)}</dd>
        </dl>
      </Group>
      <Group title={t('designer.piecesTitle')}>
        {rows.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('designer.empty')}</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-start text-xs text-fg-muted">
                <th className="py-1.5 text-start font-medium">{t('designer.piece')}</th>
                <th className="py-1.5 text-end font-medium">{t('designer.qty')}</th>
                <th className="py-1.5 text-end font-medium">{t('designer.dims')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.kind} className="border-b border-line last:border-0">
                  <td className="py-1.5 text-fg">{t(`designer.kinds.${r.kind}`)}</td>
                  <td className="py-1.5 text-end tabular-nums text-fg">{r.count}</td>
                  <td className="py-1.5 text-end tabular-nums text-fg-muted">{sizeText(r.kind)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Group>
      <Button variant="secondary" onClick={onDownload} className="w-full sm:w-fit">
        <Download aria-hidden />
        {t('designer.download')}
      </Button>
      <Card className="p-4">
        <h2 className="text-sm font-semibold text-fg">{t('designer.disclaimerTitle')}</h2>
        <p className="mt-1 text-xs leading-relaxed text-fg-muted">{t('designer.disclaimer')}</p>
      </Card>
    </>
  )
}

/** Saves the current view with a band carrying the reference-only note, so the note travels with the image. */
function downloadWithDisclaimer(dataUrl: string, title: string, note: string, filename: string) {
  const img = new Image()
  img.onload = () => {
    const band = Math.round(Math.max(56, img.height * 0.09))
    const cv = document.createElement('canvas')
    cv.width = img.width
    cv.height = img.height + band
    const g = cv.getContext('2d')
    if (!g) return
    g.drawImage(img, 0, 0)
    const css = getComputedStyle(document.documentElement)
    g.fillStyle = css.getPropertyValue('--ds-mat-black').trim() || 'black'
    g.fillRect(0, img.height, cv.width, band)
    g.fillStyle = css.getPropertyValue('--ds-mat-plaster').trim() || 'white'
    const size = Math.round(band * 0.26)
    g.font = `600 ${size}px 'Inter Variable', sans-serif`
    g.fillText(`SOUQOS · ${title}`, band * 0.3, img.height + band * 0.42)
    g.font = `400 ${size}px 'Inter Variable', sans-serif`
    g.fillText(note, band * 0.3, img.height + band * 0.78)
    const a = document.createElement('a')
    a.href = cv.toDataURL('image/png')
    a.download = filename
    a.click()
  }
  img.src = dataUrl
}

/** Shows a plain message when the 3D view cannot start (no WebGL). */
class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
