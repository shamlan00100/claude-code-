/**
 * RLS visibility matrix: for every table and every kind of user, the rows the user can
 * read must be exactly the rows the access rule (written independently below) allows.
 * Adding a table without adding it here fails the "every table is covered" test.
 */
import { actors, pool, queryAs, tx, type Actor } from './db'

interface Ctx {
  uid: string | null
  /** organization ids by role */
  orgs: Record<'owner' | 'manager' | 'finance' | 'door_staff', string[]>
  vendors: string[]
}

const arr = (xs: string[]) => `array[${xs.map((x) => `'${x}'`).join(',')}]::uuid[]`
const member = (c: Ctx, col: string, roles?: (keyof Ctx['orgs'])[]) => {
  const ids = (roles ?? (Object.keys(c.orgs) as (keyof Ctx['orgs'])[])).flatMap((r) => c.orgs[r])
  return `${col} = any(${arr(ids)})`
}
const mine = (c: Ctx, col: string) => `${col} = any(${arr(c.vendors)})`
const eventVisible = (c: Ctx, col: string) =>
  `${col} in (select id from public.events where (status in ('open','closed','live','done') and booking_mode <> 'invite_only')
     or id in (select event_id from public.applications where vendor_id = any(${arr(c.vendors)})))`
const planVisible = (c: Ctx, col: string) =>
  `${col} in (select id from public.floor_plans where event_id is not null and ${eventVisible(c, 'event_id')})`
const appVisible = (c: Ctx, col: string) =>
  `${col} in (select id from public.applications where ${mine(c, 'vendor_id')} or ${member(c, 'organization_id', ['owner', 'manager', 'finance'])})`
const invoiceVisible = (c: Ctx, col: string) =>
  `${col} in (select id from public.invoices where ${mine(c, 'vendor_id')} or ${member(c, 'organization_id', ['owner', 'manager', 'finance'])})`
const designVisible = (c: Ctx) =>
  `${mine(c, 'vendor_id')} or (event_id is not null and exists (select 1 from public.applications a
     where a.event_id = t.event_id and a.vendor_id = t.vendor_id and ${member(c, 'a.organization_id')}))`

/** Who may read each row. `null` = nobody (table not granted to API roles). */
const RULES: Record<string, ((c: Ctx) => string) | null> = {
  'public.organizations': (c) =>
    `${member(c, 'id')} or id in (select organization_id from public.events where ${eventVisible(c, 'id')})`,
  'public.org_members': (c) => member(c, 'organization_id'),
  'public.venues': (c) => member(c, 'organization_id'),
  'public.events': (c) => `${member(c, 'organization_id')} or ${eventVisible(c, 'id')}`,
  'public.floor_plans': (c) => `${member(c, 'organization_id')} or (event_id is not null and ${eventVisible(c, 'event_id')})`,
  'public.landmarks': (c) => `${member(c, 'organization_id')} or ${planVisible(c, 'floor_plan_id')}`,
  'public.sections': (c) => `${member(c, 'organization_id')} or ${planVisible(c, 'floor_plan_id')}`,
  'public.zones': (c) => `${member(c, 'organization_id')} or ${planVisible(c, 'floor_plan_id')}`,
  'public.booth_types': (c) => `${member(c, 'organization_id')} or ${eventVisible(c, 'event_id')}`,
  'public.tiers': (c) => `${member(c, 'organization_id')} or ${eventVisible(c, 'event_id')}`,
  'public.booths': (c) => `${member(c, 'organization_id')} or (event_id is not null and ${eventVisible(c, 'event_id')})`,
  'public.addons': (c) => `${member(c, 'organization_id')} or ${eventVisible(c, 'event_id')}`,
  'public.event_categories': (c) => `${member(c, 'organization_id')} or ${eventVisible(c, 'event_id')}`,
  'public.vendors': (c) =>
    `owner_user_id = ${c.uid ? `'${c.uid}'` : 'null'} or id in (select vendor_id from public.applications where ${member(c, 'organization_id')})`,
  'public.vendor_documents': (c) =>
    `${mine(c, 'vendor_id')} or vendor_id in (select vendor_id from public.applications where ${member(c, 'organization_id', ['owner', 'manager'])})`,
  'public.applications': (c) => `${mine(c, 'vendor_id')} or ${member(c, 'organization_id', ['owner', 'manager', 'finance'])}`,
  'public.application_choices': (c) => appVisible(c, 'application_id'),
  'public.application_addons': (c) => appVisible(c, 'application_id'),
  'public.awards': (c) =>
    `${member(c, 'organization_id')} or application_id in (select id from public.applications where ${mine(c, 'vendor_id')})`,
  'public.invoices': (c) => invoiceVisible(c, 'id'),
  'public.invoice_lines': (c) => invoiceVisible(c, 'invoice_id'),
  'public.payments': (c) => invoiceVisible(c, 'invoice_id'),
  'public.notifications': (c) =>
    `user_id = ${c.uid ? `'${c.uid}'` : 'null'} or ${mine(c, 'vendor_id')} or ${member(c, 'organization_id', ['owner', 'manager'])}`,
  'public.audit_log': (c) => member(c, 'organization_id', ['owner', 'manager']),
  'public.booth_designs': (c) => designVisible(c),
  'public.booth_renders': (c) => designVisible(c),
  'public.render_allowances': (c) => mine(c, 'vendor_id'),
  'private.invoice_sequences': null,
}

const ACTORS: Actor[] = Object.values(actors)

async function contextFor(a: Actor): Promise<Ctx> {
  const orgs: Ctx['orgs'] = { owner: [], manager: [], finance: [], door_staff: [] }
  if (!a.userId) return { uid: null, orgs, vendors: [] }
  const m = await pool.query('select organization_id, role from public.org_members where user_id = $1', [a.userId])
  for (const r of m.rows) orgs[r.role as keyof Ctx['orgs']].push(r.organization_id)
  const v = await pool.query('select id from public.vendors where owner_user_id = $1', [a.userId])
  return { uid: a.userId, orgs, vendors: v.rows.map((r) => r.id) }
}

const rowKeys = (rows: { k: string }[]) => rows.map((r) => r.k).sort()

describe('every table has RLS and a rule in this matrix', () => {
  it('covers exactly the tables in public and private', async () => {
    const { rows } = await pool.query(
      `select schemaname || '.' || tablename as t, rowsecurity from pg_tables where schemaname in ('public','private') order by 1`,
    )
    expect(rows.map((r) => r.t).sort()).toEqual(Object.keys(RULES).sort())
    expect(rows.filter((r) => !r.rowsecurity).map((r) => r.t)).toEqual([])
  })
})

describe.each(Object.entries(RULES))('%s', (table, rule) => {
  it.each(ACTORS.map((a) => [a.name, a] as const))('%s sees exactly the allowed rows', async (_n, actor) => {
    if (rule === null) {
      await expect(queryAs(actor, `select 1 from ${table} limit 1`)).rejects.toThrow(/permission denied/)
      return
    }
    const ctx = await contextFor(actor)
    const expected = await pool.query(`select md5(t::text) as k from ${table} t where ${rule(ctx)}`)
    const actual = (await queryAs(actor, `select md5(t::text) as k from ${table} t`)) as { k: string }[]
    expect(rowKeys(actual)).toEqual(rowKeys(expected.rows))
  })
})

describe('the matrix is not vacuous', () => {
  it('the seed gives each rule something to show and something to hide', async () => {
    // Every API-readable table has rows, and for every table at least one actor is denied some rows.
    for (const [table, rule] of Object.entries(RULES)) {
      if (!rule) continue
      const total = Number((await pool.query(`select count(*) from ${table}`)).rows[0].count)
      expect(total, `${table} has seed rows`).toBeGreaterThan(0)
      const visible = await Promise.all(ACTORS.map(async (a) => (await queryAs(a, `select count(*)::int as n from ${table}`))[0].n as number))
      expect(Math.min(...visible), `${table} hides rows from someone`).toBeLessThan(total)
    }
  })

  it('spot checks: organizer B and vendors cannot see organizer A money', () =>
    tx(async ({ q, as }) => {
      await as(actors.hamad)
      expect((await q(`select count(*)::int n from invoices where organization_id = $1`, [ids().lamah])).rows[0].n).toBe(0)
      await as(actors.qahwa)
      expect((await q('select count(*)::int n from invoices')).rows[0].n).toBe(0)
      await as(actors.clay)
      expect((await q('select count(*)::int n from invoices')).rows[0].n).toBe(3) // Lamah deposit + balance, Khamis deposit
      await as(actors.ali)
      expect((await q('select count(*)::int n from invoices')).rows[0].n).toBe(0) // door staff: no money
      await as(actors.anon)
      expect((await q('select count(*)::int n from vendors')).rows[0].n).toBe(0)
      expect((await q('select count(*)::int n from booths')).rows[0].n).toBe(86) // three published events: 48 + 32 + 6
    }))
})

function ids() {
  return { lamah: '20000000-0000-4000-8000-000000000001' }
}
