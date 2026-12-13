/** Rules the database enforces regardless of who is asking (even the service role). */
import { actors, ids, pool, tx } from './db'

const LAMAH = ids.orgs.lamah
const KHAMIS_INVOICE = ids.khamisInvoice as string

async function expectError(fn: () => Promise<unknown>, pattern: RegExp) {
  await expect(fn()).rejects.toThrow(pattern)
}

describe('money', () => {
  it('stores every *_fils column as bigint', async () => {
    const { rows } = await pool.query(
      `select table_name, column_name, data_type from information_schema.columns
       where table_schema = 'public' and column_name like '%fils%' and data_type <> 'bigint'`,
    )
    expect(rows).toEqual([])
  })

  it('rounds VAT half away from zero to the fils', async () => {
    const { rows } = await pool.query(
      `select private.vat_fils(36000, 1000) a, private.vat_fils(1005, 1000) b, private.vat_fils(1004, 1000) c, private.vat_fils(-1005, 1000) d`,
    )
    expect(rows[0]).toEqual({ a: '3600', b: '101', c: '100', d: '-101' })
  })
})

describe('invoice numbers', () => {
  it('are sequential per organization and give numbers back on rollback', () =>
    tx(async ({ q }) => {
      const first = (await q(`select * from private.next_invoice_number($1)`, [LAMAH])).rows[0]
      await q('savepoint s')
      await q(`select * from private.next_invoice_number($1)`, [LAMAH])
      await q('rollback to savepoint s')
      const second = (await q(`select * from private.next_invoice_number($1)`, [LAMAH])).rows[0]
      expect(Number(second.seq)).toBe(Number(first.seq) + 1)
      expect(first.number).toBe(`LAM-${String(first.seq).padStart(5, '0')}`)
    }))

  it('cannot be drawn by API users', () =>
    tx(async ({ q, as }) => {
      await as(actors.fatima)
      await expectError(() => q(`select * from private.next_invoice_number($1)`, [LAMAH]), /permission denied/)
    }))

  it('seeded invoices are numbered 1..n with no gaps', async () => {
    const { rows } = await pool.query(
      `select organization_id, count(*)::int n, min(seq)::int lo, max(seq)::int hi from invoices group by 1`,
    )
    for (const r of rows) expect([r.lo, r.hi]).toEqual([1, r.n])
  })
})

describe('invoices are immutable', () => {
  it('rejects edits to amounts, numbers or dates — even from the superuser', () =>
    tx(async ({ q }) => {
      await expectError(() => q(`update invoices set total_fils = total_fils + 1 where id = $1`, [KHAMIS_INVOICE]), /immutable/)
      await q('rollback; begin')
      await expectError(() => q(`update invoices set number = 'X' where id = $1`, [KHAMIS_INVOICE]), /immutable/)
    }))

  it('allows only forward status changes', () =>
    tx(async ({ q }) => {
      await q(`update invoices set status = 'paid', paid_at = now() where id = $1`, [KHAMIS_INVOICE])
      await expectError(() => q(`update invoices set status = 'open' where id = $1`, [KHAMIS_INVOICE]), /cannot go from paid to open/)
    }))

  it('never deletes invoices, lines or payments', () =>
    tx(async ({ q }) => {
      await expectError(() => q(`delete from invoices where id = $1`, [KHAMIS_INVOICE]), /credit note/)
      await q('rollback; begin')
      await expectError(() => q(`update invoice_lines set description = 'x'`), /cannot be changed/)
      await q('rollback; begin')
      await expectError(() => q(`delete from payments`), /cannot be changed/)
    }))

  it('rejects a line added to an existing invoice (totals checked at commit)', () =>
    tx(async ({ q }) => {
      await q(
        `insert into invoice_lines (invoice_id, position, description, quantity, unit_price_fils, subtotal_fils, vat_fils, total_fils)
         values ($1, 9, 'Extra', 1, 5000, 5000, 0, 5000)`,
        [KHAMIS_INVOICE],
      )
      await expectError(() => q('set constraints all immediate'), /do not match its lines/)
    }))

  it('credit notes reference the invoice they correct and carry negative totals', () =>
    tx(async ({ q }) => {
      await expectError(
        () =>
          q(`insert into invoices (organization_id, vendor_id, kind, seq, number, subtotal_fils, vat_fils, total_fils)
             select organization_id, vendor_id, 'credit_note', 999, 'CN', 100, 10, 110 from invoices where id = $1`, [KHAMIS_INVOICE]),
        /check constraint/,
      )
    }))
})

describe('booth numbers lock on publish', () => {
  it('a published booth keeps its number and label', () =>
    tx(async ({ q }) => {
      await expectError(() => q(`update booths set label = 'Z1' where id = $1`, [ids.booths.C1]), /keeps its number/)
      await q('rollback; begin')
      await expectError(() => q(`update booths set number = 99 where id = $1`, [ids.booths.C1]), /keeps its number/)
    }))

  it('a booth added after publish takes the next free number', () =>
    tx(async ({ q }) => {
      const sec = (await q(`select section_id, floor_plan_id, organization_id, event_id from booths where id = $1`, [ids.booths.F1])).rows[0]
      const ins = (s: string) =>
        q(
          `insert into booths (organization_id, floor_plan_id, event_id, section_id, label, x, y, width, depth)
           values ($1, $2, $3, $4, $5, 40, 29, 3, 3) returning number, label`,
          [sec.organization_id, sec.floor_plan_id, sec.event_id, sec.section_id, s],
        )
      expect((await ins('ignored')).rows[0]).toEqual({ number: 9, label: 'F9' })
      expect((await ins('ignored-2')).rows[0]).toEqual({ number: 10, label: 'F10' })
    }))

  it('numbers cannot be unlocked', () =>
    tx(async ({ q }) => {
      await expectError(
        () => q(`update floor_plans set numbers_locked = false where event_id = $1`, [ids.events.winter]),
        /locked once published/,
      )
    }))

  it('a booth with requests or an award cannot be removed', () =>
    tx(async ({ q }) => {
      await expectError(() => q(`delete from booths where id = $1`, [ids.booths.C1]), /cannot be removed/)
    }))

  it('unpublished plans renumber freely', () =>
    tx(async ({ q }) => {
      const r = await q(`update booths set label = 'Z9', number = 9 where id = $1 returning label`, [ids.booths.khamisDraftA1])
      expect(r.rows[0].label).toBe('Z9')
    }))
})

describe('awards', () => {
  it('a booth can only have one live award', () =>
    tx(async ({ q }) => {
      const a = (await q(`select * from awards where booth_id = $1`, [ids.booths.D2])).rows[0]
      await expectError(
        () =>
          q(`insert into awards (organization_id, event_id, booth_id, application_id) values ($1, $2, $3, $4)`, [
            a.organization_id,
            a.event_id,
            a.booth_id,
            ids.demoApplication,
          ]),
        /awards_one_live_per_booth/,
      )
    }))
})

describe('seed: Lamah Winter Market', () => {
  it('matches the prototype', async () => {
    const { rows } = await pool.query(
      `select count(*)::int booths, count(*) filter (where status = 'awarded')::int taken,
              count(distinct section_id)::int sections from booths where event_id = $1`,
      [ids.events.winter],
    )
    expect(rows[0]).toEqual({ booths: 48, taken: 22, sections: 6 })
    const prices = await pool.query(`select name, price_fils::int from tiers where event_id = $1 order by sort`, [ids.events.winter])
    expect(prices.rows).toEqual([
      { name: 'Standard', price_fils: 120000 },
      { name: 'Corner', price_fils: 160000 },
      { name: 'Prime', price_fils: 220000 },
    ])
  })

  it('every invoice adds up', async () => {
    const { rows } = await pool.query(
      `select i.number from invoices i join lateral (select sum(total_fils) t from invoice_lines where invoice_id = i.id) l on true
       where l.t <> i.total_fils`,
    )
    expect(rows).toEqual([])
  })
})

describe('function permissions', () => {
  // RLS helpers must be callable by API roles; anything else in private is server-only.
  const CALLABLE = [
    'can_edit_application', 'can_read_application', 'can_read_invoice', 'design_visible_to_org', 'event_is_public',
    'event_org', 'event_visible', 'floor_plan_visible', 'format_booth_label', 'free_event_slug', 'is_my_vendor', 'is_org_member',
    'org_is_public', 'uuid_or_null', 'vat_fils', 'vendor_visible_to_org', 'venue_for',
  ]
  it('API roles can execute only the RLS helpers in the private schema', async () => {
    const { rows } = await pool.query(`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and p.prorettype <> 'trigger'::regtype
        and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
      order by 1`)
    expect(rows.map((r) => r.proname)).toEqual(CALLABLE)
  })
})
