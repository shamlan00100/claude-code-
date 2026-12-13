import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, Check, Copy, ExternalLink, Info, Map as MapIcon, PencilRuler, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Chip } from '@/components/ui/chip'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { formatDate } from '@/lib/dates'
import { formatFils } from '@/lib/money'
import { MoneyInput, NumberInput, Section } from './fields'
import { bahrainToIso, DOC_TYPES, formErrors, isoToBahrain, newId, PROBLEM_STEP, publicPath, slugify, type Step } from './logic'
import type { BookingMode, EventSetup, PlanStats, Problem, Question, QuestionKind } from './types'

export interface StepProps {
  s: EventSetup
  set: (fn: (s: EventSetup) => EventSetup) => void
  plan: PlanStats | null
  published: boolean
}

const iconBtn = 'inline-flex size-11 shrink-0 items-center justify-center rounded-control text-fg-muted hover:bg-muted/60 hover:text-fg disabled:opacity-40'

// ───────── 1. Basics ─────────
export function BasicsStep({ s, set, published }: StepProps) {
  const { t } = useTranslation()
  const b = s.basics
  const up = (patch: Partial<EventSetup['basics']>) => set((x) => ({ ...x, basics: { ...x.basics, ...patch } }))
  const url = `${location.origin}${publicPath(s.orgSlug, b.slug || slugify(b.name), null)}`
  return (
    <div className="flex flex-col gap-5">
      <Field id="ev-name" label={t('setup.basics.name')}>
        {(a) => <Input {...a} value={b.name} onChange={(e) => up({ name: e.target.value })} />}
      </Field>
      <Field id="ev-slug" label={t('setup.basics.slug')} hint={published ? t('setup.basics.slugLocked') : t('setup.basics.slugHint', { url })}>
        {(a) => <Input {...a} value={b.slug} disabled={published} onChange={(e) => up({ slug: e.target.value })} onBlur={() => up({ slug: slugify(b.slug || b.name) })} />}
      </Field>
      <Field id="ev-desc" label={t('setup.basics.description')} hint={t('setup.basics.descriptionHint')}>
        {(a) => <Textarea {...a} value={b.description} onChange={(e) => up({ description: e.target.value })} />}
      </Field>
      <Field id="ev-venue" label={t('setup.basics.venue')}>
        {(a) => <Input {...a} value={b.venueName} onChange={(e) => up({ venueName: e.target.value })} />}
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="ev-start" label={t('setup.basics.startsOn')}>
          {(a) => <Input {...a} type="date" value={b.startsOn} onChange={(e) => up({ startsOn: e.target.value })} />}
        </Field>
        <Field id="ev-end" label={t('setup.basics.endsOn')} error={b.endsOn && b.startsOn && b.endsOn < b.startsOn ? t('setup.basics.endsBeforeStart') : null}>
          {(a) => <Input {...a} type="date" value={b.endsOn} min={b.startsOn} onChange={(e) => up({ endsOn: e.target.value })} />}
        </Field>
        <Field id="ev-open" label={t('setup.basics.opens')}>
          {(a) => <Input {...a} type="time" value={b.dailyHours?.open ?? ''} onChange={(e) => up({ dailyHours: { open: e.target.value, close: b.dailyHours?.close ?? '' } })} />}
        </Field>
        <Field id="ev-close" label={t('setup.basics.closes')}>
          {(a) => <Input {...a} type="time" value={b.dailyHours?.close ?? ''} onChange={(e) => up({ dailyHours: { open: b.dailyHours?.open ?? '', close: e.target.value } })} />}
        </Field>
      </div>
      <Field id="ev-visitors" label={t('setup.basics.visitors')} hint={t('setup.basics.visitorsHint')}>
        {(a) => <NumberInput id={a.id} describedBy={a['aria-describedby']} value={b.expectedVisitorsPerDay} min={0} allowEmpty onChange={(n) => up({ expectedVisitorsPerDay: n })} />}
      </Field>
      <ModePicker value={b.bookingMode} onChange={(bookingMode) => up({ bookingMode })} />
    </div>
  )
}

export function ModePicker({ value, onChange }: { value: BookingMode; onChange: (m: BookingMode) => void }) {
  const { t } = useTranslation()
  const modes: BookingMode[] = ['curated', 'instant', 'invite_only']
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-fg">{t('setup.basics.mode')}</span>
      <Segmented label={t('setup.basics.mode')} value={value} options={modes.map((m) => ({ value: m, label: t(`setup.basics.modes.${m}`) }))} onChange={onChange} />
      <p className="text-sm text-fg-muted">{t(`setup.basics.modeHints.${value}`)}</p>
    </div>
  )
}

// ───────── 2. Floor plan ─────────
export function PlanStep({ s, plan }: StepProps) {
  const { t } = useTranslation()
  const edit = `/org/events/${s.id}/plan/edit?from=setup`
  if (!plan || plan.boothCount === 0) {
    return (
      <div className="flex flex-col items-start gap-4 rounded-card border border-dashed border-line p-6">
        <h3 className="font-display text-xl text-fg">{t('setup.plan.emptyTitle')}</h3>
        <p className="max-w-prose text-sm text-fg-muted">{t('setup.plan.emptyBody')}</p>
        <Link to={edit} className={buttonVariants()}>
          <PencilRuler aria-hidden />
          {t('setup.plan.draw')}
        </Link>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid gap-3 sm:grid-cols-3">
        {[
          [t('setup.plan.size', { width: plan.width, depth: plan.depth }), null],
          [t('setup.plan.booths', { count: plan.boothCount }), null],
          [t('setup.plan.sections', { count: plan.sectionCount }), null],
        ].map(([v], i) => (
          <div key={i} className="rounded-control border border-line p-4">
            <dd className="font-display text-2xl tabular-nums text-fg">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        {plan.approximate && <Chip tone="warning">{t('setup.plan.approximate')}</Chip>}
        {plan.numbersLocked && <Chip tone="success">{t('setup.plan.locked')}</Chip>}
      </div>
      {plan.approximate && (
        <p className="flex gap-2 text-sm text-fg-muted">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t('setup.plan.approximateNote')}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Link to={edit} className={buttonVariants()}>
          <PencilRuler aria-hidden />
          {t('setup.plan.edit')}
        </Link>
        <Link to={`/org/events/${s.id}/plan`} className={buttonVariants({ variant: 'secondary' })}>
          <MapIcon aria-hidden />
          {t('setup.plan.view')}
        </Link>
      </div>
    </div>
  )
}

// ───────── 3. Booths and prices ─────────
export function BoothsStep({ s, set, plan, onApplySuggested }: StepProps & { onApplySuggested: () => Promise<number> }) {
  const { t } = useTranslation()
  const [applied, setApplied] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <div className="flex flex-col gap-8">
      <Section
        title={t('setup.booths.tiers')}
        hint={t('setup.booths.tiersHint')}
        action={
          <Button variant="secondary" onClick={() => set((x) => ({ ...x, tiers: [...x.tiers, { id: newId(), name: t('setup.booths.newTier'), priceFils: 0, earlyBirdPriceFils: null, earlyBirdEndsAt: null, sort: x.tiers.length }] }))}>
            <Plus aria-hidden />
            {t('setup.booths.addTier')}
          </Button>
        }
      >
        <ul className="flex flex-col gap-3">
          {s.tiers.map((tier, i) => {
            const count = plan?.perTier[tier.id] ?? 0
            return (
              <li key={tier.id} className="grid grid-cols-[1fr_auto] items-end gap-3 sm:grid-cols-[1fr_10rem_7rem_auto]">
                <Field id={`tier-name-${i}`} label={t('setup.booths.tierName')}>
                  {(a) => <Input {...a} value={tier.name} onChange={(e) => set((x) => ({ ...x, tiers: x.tiers.map((y) => (y.id === tier.id ? { ...y, name: e.target.value } : y)) }))} />}
                </Field>
                <div className="col-span-2 sm:col-span-1 sm:order-none">
                  <Field id={`tier-price-${i}`} label={t('setup.booths.price')}>
                    {(a) => <MoneyInput id={a.id} value={tier.priceFils} onChange={(f) => set((x) => ({ ...x, tiers: x.tiers.map((y) => (y.id === tier.id ? { ...y, priceFils: f ?? 0 } : y)) }))} />}
                  </Field>
                </div>
                <p className="hidden min-h-11 items-center text-sm tabular-nums text-fg-muted sm:flex">{t('setup.booths.boothsInTier', { count })}</p>
                <button
                  type="button"
                  className={`${iconBtn} col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto sm:self-end`}
                  aria-label={t('setup.booths.removeTier', { name: tier.name })}
                  disabled={count > 0}
                  title={count > 0 ? t('setup.booths.boothsInTier', { count }) : undefined}
                  onClick={() => set((x) => ({ ...x, tiers: x.tiers.filter((y) => y.id !== tier.id) }))}
                >
                  <Trash2 aria-hidden className="size-4" />
                </button>
              </li>
            )
          })}
        </ul>
        {plan && plan.unpricedCount > 0 && s.tiers.length > 0 && (
          <div className="flex flex-col gap-3 rounded-control border border-warning/50 bg-warning/10 p-4">
            <p className="flex gap-2 text-sm text-fg">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t('setup.booths.unpriced', { count: plan.unpricedCount })}
            </p>
            <p className="text-sm text-fg-muted">{t('setup.booths.suggestHint')}</p>
            <Button
              variant="secondary"
              className="w-fit"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  setApplied(await onApplySuggested())
                } finally {
                  setBusy(false)
                }
              }}
            >
              {t('setup.booths.applySuggested')}
            </Button>
          </div>
        )}
        {applied !== null && (
          <p role="status" className="text-sm text-fg-muted">
            {t('setup.booths.applied', { count: applied })}
          </p>
        )}
      </Section>

      <Section
        title={t('setup.booths.types')}
        hint={t('setup.booths.typesHint')}
        action={
          <Button variant="secondary" onClick={() => set((x) => ({ ...x, boothTypes: [...x.boothTypes, { id: newId(), name: t('setup.booths.newType'), width: 3, depth: 3, inclusions: [], foodReady: false }] }))}>
            <Plus aria-hidden />
            {t('setup.booths.addType')}
          </Button>
        }
      >
        <ul className="flex flex-col gap-5">
          {s.boothTypes.map((bt, i) => {
            const up = (patch: Partial<typeof bt>) => set((x) => ({ ...x, boothTypes: x.boothTypes.map((y) => (y.id === bt.id ? { ...y, ...patch } : y)) }))
            return (
              <li key={bt.id} className="grid gap-3 rounded-control border border-line p-4 sm:grid-cols-[1fr_7rem_7rem_auto]">
                <Field id={`type-name-${i}`} label={t('setup.booths.typeName')}>
                  {(a) => <Input {...a} value={bt.name} onChange={(e) => up({ name: e.target.value })} />}
                </Field>
                <Field id={`type-w-${i}`} label={t('setup.booths.width')}>
                  {(a) => <NumberInput id={a.id} value={bt.width} min={0.5} step={0.5} onChange={(n) => up({ width: n ?? bt.width })} />}
                </Field>
                <Field id={`type-d-${i}`} label={t('setup.booths.depth')}>
                  {(a) => <NumberInput id={a.id} value={bt.depth} min={0.5} step={0.5} onChange={(n) => up({ depth: n ?? bt.depth })} />}
                </Field>
                <button type="button" className={`${iconBtn} self-end`} aria-label={t('setup.booths.removeType', { name: bt.name })} onClick={() => set((x) => ({ ...x, boothTypes: x.boothTypes.filter((y) => y.id !== bt.id) }))}>
                  <Trash2 aria-hidden className="size-4" />
                </button>
                <div className="sm:col-span-3">
                  <Field id={`type-inc-${i}`} label={t('setup.booths.inclusions')} hint={t('setup.booths.inclusionsHint')}>
                    {(a) => (
                      <Input {...a} defaultValue={bt.inclusions.join(', ')} onBlur={(e) => up({ inclusions: e.target.value.split(',').map((v) => v.trim()).filter(Boolean) })} />
                    )}
                  </Field>
                </div>
                <Checkbox className="sm:col-span-3" checked={bt.foodReady} onChange={(foodReady) => up({ foodReady })} label={t('setup.booths.foodReady')} />
              </li>
            )
          })}
        </ul>
      </Section>

      <Section
        title={t('setup.booths.addons')}
        hint={t('setup.booths.addonsHint')}
        action={
          <Button variant="secondary" onClick={() => set((x) => ({ ...x, addons: [...x.addons, { id: newId(), name: t('setup.booths.newAddon'), priceFils: 0, stock: null }] }))}>
            <Plus aria-hidden />
            {t('setup.booths.addAddon')}
          </Button>
        }
      >
        <ul className="flex flex-col gap-3">
          {s.addons.map((ad, i) => {
            const up = (patch: Partial<typeof ad>) => set((x) => ({ ...x, addons: x.addons.map((y) => (y.id === ad.id ? { ...y, ...patch } : y)) }))
            return (
              <li key={ad.id} className="grid grid-cols-[1fr_auto] items-end gap-3 sm:grid-cols-[1fr_10rem_7rem_auto]">
                <Field id={`addon-name-${i}`} label={t('setup.booths.addonName')}>
                  {(a) => <Input {...a} value={ad.name} onChange={(e) => up({ name: e.target.value })} />}
                </Field>
                <div className="col-span-2 sm:col-span-1">
                  <Field id={`addon-price-${i}`} label={t('setup.booths.price')}>
                    {(a) => <MoneyInput id={a.id} value={ad.priceFils} onChange={(f) => up({ priceFils: f ?? 0 })} />}
                  </Field>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Field id={`addon-stock-${i}`} label={t('setup.booths.stock')}>
                    {(a) => <NumberInput id={a.id} value={ad.stock} min={0} allowEmpty label={t('setup.booths.stockHint')} onChange={(stock) => up({ stock })} />}
                  </Field>
                </div>
                <button type="button" className={`${iconBtn} col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto sm:self-end`} aria-label={t('setup.booths.removeAddon', { name: ad.name })} onClick={() => set((x) => ({ ...x, addons: x.addons.filter((y) => y.id !== ad.id) }))}>
                  <Trash2 aria-hidden className="size-4" />
                </button>
              </li>
            )
          })}
        </ul>
      </Section>
    </div>
  )
}

// ───────── 4. Categories and rules ─────────
export function CategoriesStep({ s, set }: StepProps) {
  const { t } = useTranslation()
  const r = s.rules
  const upRules = (patch: Partial<EventSetup['rules']>) => set((x) => ({ ...x, rules: { ...x.rules, ...patch } }))
  return (
    <div className="flex flex-col gap-8">
      <Section
        title={t('setup.categories.list')}
        hint={t('setup.categories.listHint')}
        action={
          <Button variant="secondary" onClick={() => set((x) => ({ ...x, categories: [...x.categories, { id: newId(), category: t('setup.categories.newCategory'), cap: null, clashRule: 'warn' }] }))}>
            <Plus aria-hidden />
            {t('setup.categories.add')}
          </Button>
        }
      >
        <ul className="flex flex-col gap-3">
          {s.categories.map((c, i) => {
            const up = (patch: Partial<typeof c>) => set((x) => ({ ...x, categories: x.categories.map((y) => (y.id === c.id ? { ...y, ...patch } : y)) }))
            return (
              <li key={c.id} className="grid grid-cols-[1fr_auto] items-end gap-3 sm:grid-cols-[1fr_7rem_12rem_auto]">
                <Field id={`cat-${i}`} label={t('setup.categories.category')}>
                  {(a) => <Input {...a} value={c.category} onChange={(e) => up({ category: e.target.value })} />}
                </Field>
                <div className="col-span-2 sm:col-span-1">
                  <Field id={`cat-cap-${i}`} label={t('setup.categories.cap')}>
                    {(a) => <NumberInput id={a.id} value={c.cap} min={0} allowEmpty label={t('setup.categories.capHint')} onChange={(cap) => up({ cap })} />}
                  </Field>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Field id={`cat-clash-${i}`} label={t('setup.categories.clash')}>
                    {(a) => (
                      <Select {...a} value={c.clashRule} onChange={(e) => up({ clashRule: e.target.value as typeof c.clashRule })}>
                        {(['allow', 'warn', 'block'] as const).map((v) => (
                          <option key={v} value={v}>
                            {t(`setup.categories.clashRules.${v}`)}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                </div>
                <button type="button" className={`${iconBtn} col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto sm:self-end`} aria-label={t('setup.categories.remove', { name: c.category })} onClick={() => set((x) => ({ ...x, categories: x.categories.filter((y) => y.id !== c.id) }))}>
                  <Trash2 aria-hidden className="size-4" />
                </button>
              </li>
            )
          })}
        </ul>
        <p className="text-sm text-fg-muted">{t('setup.categories.capHint')}</p>
      </Section>
      <Section title={t('setup.categories.rules')}>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="rule-choices" label={t('setup.categories.maxChoices')}>
            {(a) => <NumberInput id={a.id} value={r.maxChoices} min={1} max={10} onChange={(n) => upRules({ maxChoices: n ?? 1 })} />}
          </Field>
          <Field id="rule-booths" label={t('setup.categories.maxBooths')}>
            {(a) => <NumberInput id={a.id} value={r.maxBoothsPerVendor} min={1} max={20} onChange={(n) => upRules({ maxBoothsPerVendor: n ?? 1 })} />}
          </Field>
        </div>
        <Checkbox checked={r.showVendorNames} onChange={(showVendorNames) => upRules({ showVendorNames })} label={t('setup.categories.showNames')} hint={t('setup.categories.showNamesHint')} />
      </Section>
    </div>
  )
}

// ───────── 5. Application form ─────────
export function FormStep({ s, set }: StepProps) {
  const { t } = useTranslation()
  const [custom, setCustom] = useState('')
  const qs = s.form.questions
  const errors = formErrors(qs)
  const setQs = (fn: (q: Question[]) => Question[]) => set((x) => ({ ...x, form: { ...x.form, questions: fn(x.form.questions) } }))
  const docs = s.form.requiredDocuments
  const setDocs = (next: string[]) => set((x) => ({ ...x, form: { ...x.form, requiredDocuments: next } }))
  const move = (i: number, d: number) =>
    setQs((q) => {
      const next = [...q]
      ;[next[i], next[i + d]] = [next[i + d]!, next[i]!]
      return next
    })
  const kinds: QuestionKind[] = ['short', 'long', 'yes_no', 'choice']
  return (
    <div className="flex flex-col gap-8">
      <Section
        title={t('setup.form.questions')}
        hint={t('setup.form.questionsHint')}
        action={
          <Button variant="secondary" onClick={() => setQs((q) => [...q, { id: newId(), label: '', kind: 'short', required: false }])}>
            <Plus aria-hidden />
            {t('setup.form.add')}
          </Button>
        }
      >
        {!qs.length && <p className="text-sm text-fg-muted">{t('setup.form.empty')}</p>}
        <ol className="flex flex-col gap-4">
          {qs.map((q, i) => {
            const up = (patch: Partial<Question>) => setQs((all) => all.map((y) => (y.id === q.id ? { ...y, ...patch } : y)))
            const err = errors.get(q.id)
            return (
              <li key={q.id} className="flex flex-col gap-3 rounded-control border border-line p-4">
                <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
                  <Field id={`q-${i}`} label={`${i + 1}. ${t('setup.form.label')}`} error={err === 'label' ? t('setup.form.labelMissing') : null}>
                    {(a) => <Input {...a} value={q.label} onChange={(e) => up({ label: e.target.value })} />}
                  </Field>
                  <Field id={`q-kind-${i}`} label={t('setup.form.kind')}>
                    {(a) => (
                      <Select {...a} value={q.kind} onChange={(e) => up({ kind: e.target.value as QuestionKind, options: e.target.value === 'choice' ? (q.options ?? []) : undefined })}>
                        {kinds.map((k) => (
                          <option key={k} value={k}>
                            {t(`setup.form.kinds.${k}`)}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                </div>
                {q.kind === 'choice' && (
                  <Field id={`q-opt-${i}`} label={t('setup.form.options')} hint={t('setup.form.optionsHint')} error={err === 'options' ? t('setup.form.optionsMissing') : null}>
                    {(a) => <Textarea {...a} rows={3} defaultValue={(q.options ?? []).join('\n')} onChange={(e) => up({ options: e.target.value.split('\n').map((v) => v.trim()).filter(Boolean) })} />}
                  </Field>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Checkbox checked={q.required} onChange={(required) => up({ required })} label={t('setup.form.required')} />
                  <div className="flex gap-1">
                    <button type="button" className={iconBtn} disabled={i === 0} aria-label={t('setup.form.moveUp', { n: i + 1 })} onClick={() => move(i, -1)}>
                      <ArrowUp aria-hidden className="size-4" />
                    </button>
                    <button type="button" className={iconBtn} disabled={i === qs.length - 1} aria-label={t('setup.form.moveDown', { n: i + 1 })} onClick={() => move(i, 1)}>
                      <ArrowDown aria-hidden className="size-4" />
                    </button>
                    <button type="button" className={iconBtn} aria-label={t('setup.form.remove', { n: i + 1 })} onClick={() => setQs((all) => all.filter((y) => y.id !== q.id))}>
                      <Trash2 aria-hidden className="size-4" />
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      </Section>
      <Section title={t('setup.form.documents')} hint={t('setup.form.documentsHint')}>
        <fieldset className="flex flex-col">
          <legend className="sr-only">{t('setup.form.documents')}</legend>
          {DOC_TYPES.map((d) => (
            <Checkbox key={d} checked={docs.includes(d)} onChange={(on) => setDocs(on ? [...docs, d] : docs.filter((x) => x !== d))} label={t(`setup.form.docs.${d}`)} />
          ))}
          {docs.filter((d) => !(DOC_TYPES as readonly string[]).includes(d)).map((d) => (
            <div key={d} className="flex min-h-11 items-center justify-between gap-2 text-sm text-fg">
              <span className="flex items-center gap-3">
                <Check aria-hidden className="size-5 text-fg-muted" />
                {d}
              </span>
              <button type="button" className={iconBtn} aria-label={t('setup.form.removeDoc', { name: d })} onClick={() => setDocs(docs.filter((x) => x !== d))}>
                <Trash2 aria-hidden className="size-4" />
              </button>
            </div>
          ))}
        </fieldset>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            const v = custom.trim()
            if (v && !docs.includes(v)) setDocs([...docs, v])
            setCustom('')
          }}
        >
          <div className="flex-1">
            <Field id="doc-custom" label={t('setup.form.customDoc')}>
              {(a) => <Input {...a} value={custom} onChange={(e) => setCustom(e.target.value)} />}
            </Field>
          </div>
          <Button type="submit" variant="secondary">
            {t('setup.form.addDoc')}
          </Button>
        </form>
      </Section>
    </div>
  )
}

// ───────── 6. Payments and deadlines ─────────
function DateTimeField({ id, label, iso, onChange, time = true, defaultTime = '23:59' }: { id: string; label: string; iso: string | null; onChange: (iso: string | null) => void; time?: boolean; defaultTime?: string }) {
  const { t } = useTranslation()
  const local = isoToBahrain(iso)
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium text-fg">{label}</legend>
      <div className={time ? 'grid grid-cols-[1fr_8rem] gap-2' : ''}>
        <Input id={id} type="date" aria-label={`${label}: ${t('setup.payments.date')}`} value={local.date} onChange={(e) => onChange(e.target.value ? bahrainToIso(e.target.value, local.time || defaultTime) : null)} />
        {time && (
          <Input type="time" aria-label={`${label}: ${t('setup.payments.time')}`} value={local.time} disabled={!local.date} onChange={(e) => local.date && e.target.value && onChange(bahrainToIso(local.date, e.target.value))} />
        )}
      </div>
    </fieldset>
  )
}

export function PaymentsStep({ s, set }: StepProps) {
  const { t } = useTranslation()
  const p = s.payments
  const up = (patch: Partial<EventSetup['payments']>) => set((x) => ({ ...x, payments: { ...x.payments, ...patch } }))
  return (
    <div className="flex flex-col gap-8">
      <Section title={t('setup.payments.deposit')} hint={t('setup.payments.depositHint')}>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="pay-pct" label={t('setup.payments.depositPct')}>
            {(a) => <NumberInput id={a.id} value={p.depositPct} min={0} max={100} onChange={(n) => up({ depositPct: n ?? 0 })} />}
          </Field>
          <Field id="pay-window" label={t('setup.payments.depositWindow')}>
            {(a) => <NumberInput id={a.id} value={p.depositWindowHours} min={1} max={720} onChange={(n) => up({ depositWindowHours: n ?? 48 })} />}
          </Field>
        </div>
        <Checkbox checked={p.vatEnabled} onChange={(vatEnabled) => up({ vatEnabled })} label={t('setup.payments.vat')} />
        {p.vatEnabled && (
          <Field id="pay-vat" label={t('setup.payments.vatRate')}>
            {(a) => <NumberInput id={a.id} value={p.vatRateBp / 100} min={0} max={100} step={0.5} onChange={(n) => up({ vatRateBp: Math.round((n ?? 0) * 100) })} />}
          </Field>
        )}
      </Section>
      <Section title={t('setup.payments.dates')} hint={t('setup.payments.datesHint')}>
        <div className="grid gap-5 lg:grid-cols-3">
          <DateTimeField id="pay-deadline" label={t('setup.payments.deadline')} iso={p.applicationDeadline} onChange={(applicationDeadline) => up({ applicationDeadline })} />
          <DateTimeField id="pay-award" label={t('setup.payments.award')} iso={p.awardDate} defaultTime="09:00" onChange={(awardDate) => up({ awardDate })} />
          <DateTimeField id="pay-balance" label={t('setup.payments.balance')} iso={p.balanceDueAt} onChange={(balanceDueAt) => up({ balanceDueAt })} />
        </div>
      </Section>
      <Section title={t('setup.payments.refund')} hint={t('setup.payments.refundHint')}>
        <Textarea aria-label={t('setup.payments.refund')} rows={4} value={p.refundPolicy} onChange={(e) => up({ refundPolicy: e.target.value })} />
      </Section>
    </div>
  )
}

// ───────── 7. Review and publish ─────────
export function ReviewStep({
  s, plan, problems, onGo, onPublish, publishing, link,
}: StepProps & { problems: Problem[]; onGo: (step: Step) => void; onPublish: () => void; publishing: boolean; link: string | null }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const b = s.basics
  const p = s.payments
  const rows: [string, string, Step][] = [
    [t('setup.review.rows.dates'), b.startsOn && b.endsOn ? `${formatDate(b.startsOn)} – ${formatDate(b.endsOn)}` : '—', 'basics'],
    [t('setup.review.rows.venue'), b.venueName || '—', 'basics'],
    [t('setup.review.rows.mode'), t(`setup.basics.modes.${b.bookingMode}`), 'basics'],
    [t('setup.review.rows.booths'), plan ? t('setup.plan.booths', { count: plan.boothCount }) : '—', 'plan'],
    [t('setup.review.rows.tiers'), s.tiers.length ? s.tiers.map((x) => `${x.name} ${formatFils(x.priceFils)}`).join(' · ') : t('setup.review.none'), 'booths'],
    [t('setup.review.rows.categories'), s.categories.length ? s.categories.map((c) => c.category).join(', ') : t('setup.review.none'), 'categories'],
    [t('setup.review.rows.questions'), String(s.form.questions.length), 'form'],
    [t('setup.review.rows.documents'), s.form.requiredDocuments.length ? s.form.requiredDocuments.map((d) => ((DOC_TYPES as readonly string[]).includes(d) ? t(`setup.form.docs.${d}`) : d)).join(', ') : t('setup.review.none'), 'form'],
    [t('setup.review.rows.deposit'), t('setup.review.depositValue', { pct: p.depositPct, hours: p.depositWindowHours }), 'payments'],
    [t('setup.review.rows.deadline'), p.applicationDeadline ? formatDate(p.applicationDeadline, 'en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '—', 'payments'],
    [t('setup.review.rows.refund'), p.refundPolicy || '—', 'payments'],
  ]
  return (
    <div className="flex flex-col gap-8">
      {link && (
        <div role="status" className="flex flex-col gap-3 rounded-card border border-success/50 bg-success/10 p-5">
          <h3 className="font-display text-2xl text-fg">{t('setup.review.published')}</h3>
          <p className="text-sm text-fg">{s.inviteToken ? t('setup.review.inviteBody') : t('setup.review.publishedBody')}</p>
          <p className="break-all rounded-control border border-line bg-surface p-3 text-sm text-fg">{link}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard?.writeText(link).catch(() => {})
                setCopied(true)
              }}
            >
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              {copied ? t('setup.review.copied') : t('setup.review.copy')}
            </Button>
            <a href={link} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'secondary' })}>
              <ExternalLink aria-hidden />
              {t('setup.review.open')}
            </a>
          </div>
        </div>
      )}

      {!link && (
        <Section title={problems.length ? t('setup.review.notReady') : t('setup.review.ready')}>
          {problems.length > 0 && (
            <ul className="flex flex-col gap-2">
              {problems.map((pr) => (
                <li key={pr.code} className="flex items-center justify-between gap-3 rounded-control border border-danger/40 p-3 text-sm text-fg">
                  <span className="flex gap-2">
                    <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
                    {t(`setup.problems.${pr.code}`, { n: pr.n })}
                  </span>
                  <Button variant="secondary" onClick={() => onGo(PROBLEM_STEP[pr.code])}>
                    {t('setup.review.fix')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-fg-muted">{t('setup.review.publishNote')}</p>
          <Button className="w-fit" disabled={problems.length > 0 || publishing} onClick={onPublish}>
            {publishing ? `${t('setup.review.publishing')}…` : t('setup.review.publish')}
          </Button>
        </Section>
      )}

      <dl className="divide-y divide-line rounded-card border border-line">
        {rows.map(([k, v, step]) => (
          <div key={k} className="grid grid-cols-[8rem_1fr_auto] items-center gap-3 px-4 py-1 sm:grid-cols-[12rem_1fr_auto]">
            <dt className="text-sm text-fg-muted">{k}</dt>
            <dd className="text-sm text-fg tabular-nums">{v}</dd>
            <Button variant="link" className="min-h-11" onClick={() => onGo(step)} aria-label={`${t('setup.review.edit')}: ${k}`}>
              {t('setup.review.edit')}
            </Button>
          </div>
        ))}
      </dl>
    </div>
  )
}
