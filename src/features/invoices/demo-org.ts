/**
 * The preview's organization: its invoice settings and invoice numbering, kept in this browser.
 * Shared by the award desk (deposit invoices) and the invoices pages (balances, credit notes).
 */
import { demoStore, type DemoEvent } from '@/features/floor-plan/data/demo'
import { formatNumber } from './logic'
import type { OrgSettings, SettingsPatch } from './types'

const SEQ = 'booths.demo.invoiceSeq.v1'
const SETTINGS = 'souqos.demo.org.v1'

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* this page only */
  }
}

/** The sample organization the preview organizer belongs to. */
export const demoOrgId = () => demoStore.all()[0]?.organizationId ?? 'preview-org'

const prefixFromSlug = (slug: string) => (slug === 'lamah' ? 'LAM' : slug.replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase() || 'INV')

export function demoSettings(orgId = demoOrgId()): OrgSettings {
  const e = demoStore.all().find((x) => x.organizationId === orgId && x.billing) ?? demoStore.all().find((x) => x.organizationId === orgId)
  const seeded = e?.billing?.org
  const saved = read<Record<string, SettingsPatch>>(SETTINGS, {})[orgId] ?? {}
  const base: OrgSettings = {
    id: orgId, name: seeded?.name ?? 'Your organization', crNumber: seeded?.crNumber ?? null, vatTrn: seeded?.vatTrn ?? null,
    address: seeded?.address ?? null, email: seeded?.email ?? null, phone: seeded?.phone ?? null, bankDetails: seeded?.bankDetails ?? null,
    footer: seeded?.footer ?? null, invoicePrefix: seeded?.invoicePrefix ?? prefixFromSlug(e?.plan.event.orgSlug ?? ''),
    paymentsMode: seeded?.paymentsMode ?? 'test', prefixLocked: false, role: 'owner',
  }
  const used = demoStore.all().some((x) => x.organizationId === orgId && ((x.billing?.invoices.length ?? 0) > 0 || x.desk?.awards.some((a) => a.invoiceNumber)))
  return { ...base, ...saved, prefixLocked: used }
}

export function saveDemoSettings(orgId: string, patch: SettingsPatch) {
  const all = read<Record<string, SettingsPatch>>(SETTINGS, {})
  all[orgId] = { ...all[orgId], ...patch }
  write(SETTINGS, all)
}

/** The next number in the organization's single, gapless sequence. */
export function nextDemoNumber(e: DemoEvent): string {
  const seqs = read<Record<string, number>>(SEQ, {})
  const fromSeed = Math.max(1, ...demoStore.all().filter((x) => x.organizationId === e.organizationId).map((x) => x.desk?.nextInvoiceNumber ?? 1))
  const n = Math.max(seqs[e.organizationId] ?? 0, fromSeed)
  seqs[e.organizationId] = n + 1
  write(SEQ, seqs)
  return formatNumber(demoSettings(e.organizationId).invoicePrefix, n)
}

export function resetDemoOrg() {
  try {
    localStorage.removeItem(SETTINGS)
    localStorage.removeItem(SEQ)
  } catch {
    /* ignore */
  }
}
