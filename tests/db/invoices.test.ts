/** M8: payments, credit notes, the billing job and organization settings. */
import { actors, ids, tx, type Actor } from './db'

const LAMAH = ids.orgs.lamah
const KHAMIS = ids.orgs.khamis
const WINTER = ids.events.winter
const SPRING = ids.events.spring
const users = ids.users as Record<string, string>
const vendorActor = (key: string): Actor => ({ name: key, userId: users[`v:${key}`]! })
const abaya = vendorActor('abaya-lane')

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows from pg are untyped
type Q = (text: string, params?: unknown[]) => Promise<{ rows: Record<string, any>[] }>

async function refused(q: Q, text: string, params: unknown[], code: string) {
  await q('savepoint refused')
  let detail: string | undefined
  try {
    await q(text, params)
  } catch (e) {
    detail = (e as { detail?: string; message: string }).detail ?? (e as Error).message
  }
  await q('rollback to savepoint refused')
  expect(detail).toBe(code)
}

const RECORD = `select record_payment($1::uuid, $2::payment_method, $3::bigint, $4, $5::timestamptz) as r`
const PAY_TEST = `select pay_invoice_test($1::uuid) as r`
const CREDIT = `select issue_credit_note($1::uuid, $2) as r`
const SETTINGS = `select (save_org_settings($1::uuid, $2::jsonb)).* `

/** Abaya Lane's Spring deposit: awarded, unpaid. */
const springDeposit = async (q: Q) =>
  (await q(
    `select i.* from invoices i join vendors v on v.id = i.vendor_id
     where i.event_id = $1 and v.business_name = 'Abaya Lane' and i.kind = 'deposit'`,
    [SPRING],
  )).rows[0]!
/** A Winter booth whose deposit is paid and whose balance is still open. */
const winterWithOpenBalance = async (q: Q) =>
  (await q(
    `select d.id deposit, d.total_fils deposit_total, bal.id balance, bal.total_fils balance_total, d.award_id
     from invoices d join vendors v on v.id = d.vendor_id
     join invoices bal on bal.award_id = d.award_id and bal.kind = 'balance'
     where d.event_id = $1 and d.kind = 'deposit' and d.status = 'paid' and bal.status = 'open'
     order by d.seq limit 1`,
    [WINTER],
  )).rows[0]!

describe('invoice snapshot', () => {
  it('freezes seller, buyer and event on every invoice, including the seeded ones', () =>
    tx(async ({ q }) => {
      const r = (await q(`select parties from invoices where id = $1`, [ids.khamisInvoice])).rows[0]!.parties
      expect(r.seller).toMatchObject({ name: 'Souq Al Khamis Events', vatTrn: '220098765400002' })
      expect(r.buyer).toMatchObject({ name: 'Clay Room' })
      expect(r.event.name).toBeTruthy()
      expect((await q(`select count(*)::int n from invoices where parties = '{}'`)).rows[0]!.n).toBe(0)
    }))

  it('keeps the snapshot when the organization changes its details later', () =>
    tx(async ({ q, as, admin }) => {
      await as(actors.fatima)
      await q(SETTINGS, [LAMAH, JSON.stringify({ address: 'New address, Manama' })])
      await admin()
      const seller = (await q(`select parties -> 'seller' s from invoices where organization_id = $1 order by seq limit 1`, [LAMAH])).rows[0]!.s
      expect(seller.address).toContain('Seef')
    }))
})

describe('record_payment', () => {
  it('takes part and full payments, confirms the booth and issues the balance invoice', () =>
    tx(async ({ q, as, admin }) => {
      const dep = await springDeposit(q)
      const part = Math.floor(Number(dep.total_fils) / 2)
      await as(actors.noora)
      const r1 = (await q(RECORD, [dep.id, 'bank_transfer', part, 'NBB-1001', null])).rows[0]!.r
      expect(r1).toMatchObject({ status: 'open', paidFils: part, outstandingFils: Number(dep.total_fils) - part, awardConfirmed: false })

      await refused(q, RECORD, [dep.id, 'cash', Number(dep.total_fils), null, null], 'overpaid')
      await refused(q, RECORD, [dep.id, 'cash', 0, null, null], 'bad_amount')
      await refused(q, RECORD, [dep.id, 'cash', 1, null, '2099-01-01T00:00:00Z'], 'future_date')

      const r2 = (await q(RECORD, [dep.id, 'cash', Number(dep.total_fils) - part, null, null])).rows[0]!.r
      expect(r2).toMatchObject({ status: 'paid', outstandingFils: 0, awardConfirmed: true })
      expect(r2.followUps).toHaveLength(1)

      await admin()
      expect((await q(`select status from awards where id = $1`, [dep.award_id])).rows[0]!.status).toBe('confirmed')
      const bal = (await q(`select * from invoices where award_id = $1 and kind = 'balance'`, [dep.award_id])).rows[0]!
      expect(bal.number).toBe(r2.followUps[0])
      const price = Number((await q(`select private.booth_price(booth_id) p from awards where id = $1`, [dep.award_id])).rows[0]!.p)
      expect(Number(bal.subtotal_fils) + Number(dep.subtotal_fils)).toBe(price)
      expect(Number(bal.vat_fils)).toBe(Math.round(Number(bal.subtotal_fils) / 10))
      expect(bal.due_at.toISOString()).toBe('2027-02-25T20:59:59.000Z') // Spring's balance date
      expect((await q(`select count(*)::int n from notifications where vendor_id = $1 and template = 'receipt'`, [dep.vendor_id])).rows[0]!.n).toBe(2)
      expect((await q(`select count(*)::int n from notifications where vendor_id = $1 and template = 'invoices_issued'`, [dep.vendor_id])).rows[0]!.n).toBe(1)
      expect((await q(`select count(*)::int n from audit_log where entity_id = $1 and action = 'payment'`, [dep.id])).rows[0]!.n).toBe(2)
      // Paying again is refused: the invoice is closed.
      await as(actors.noora)
      await refused(q, RECORD, [dep.id, 'cash', 1, null, null], 'not_open')
    }))

  it('adds an add-on invoice when the vendor asked for extras', () =>
    tx(async ({ q, as, admin }) => {
      // Give Abaya Lane's Spring request an add-on, then settle the deposit.
      const dep = await springDeposit(q)
      const addon = (await q(`select id, price_fils from addons where event_id = $1 and price_fils > 0 limit 1`, [SPRING])).rows[0]
      if (!addon) {
        await q(`insert into addons (organization_id, event_id, name, price_fils) values ($1, $2, 'Extra power', 15000)`, [LAMAH, SPRING])
      }
      const ad = (await q(`select id, price_fils from addons where event_id = $1 and price_fils > 0 limit 1`, [SPRING])).rows[0]!
      await q(`insert into application_addons (application_id, addon_id, quantity) values ($1, $2, 2)`, [dep.application_id, ad.id])
      await as(actors.fatima)
      const r = (await q(RECORD, [dep.id, 'benefitpay', dep.total_fils, 'BP-77', null])).rows[0]!.r
      expect(r.followUps).toHaveLength(2)
      await admin()
      const inv = (await q(`select * from invoices where award_id = $1 and kind = 'addon'`, [dep.award_id])).rows[0]!
      expect(Number(inv.subtotal_fils)).toBe(2 * Number(ad.price_fils))
    }))

  it('is for owners and finance only', () =>
    tx(async ({ q, as }) => {
      const dep = await springDeposit(q)
      for (const who of [actors.yousif, actors.ali, actors.hamad, abaya, actors.stranger]) {
        await as(who)
        await refused(q, RECORD, [dep.id, 'cash', 1000, null, null], 'forbidden')
      }
      await as(actors.anon)
      await refused(q, RECORD, [dep.id, 'cash', 1000, null, null], 'permission denied for function record_payment')
    }))
})

describe('pay_invoice_test', () => {
  it('lets a vendor pay their own invoice while the organizer has test payments on', () =>
    tx(async ({ q, as, admin }) => {
      const dep = await springDeposit(q)
      await as(abaya)
      const r = (await q(PAY_TEST, [dep.id])).rows[0]!.r
      expect(r).toMatchObject({ status: 'paid', outstandingFils: 0, awardConfirmed: true })
      const pay = (await q(`select * from payments where invoice_id = $1`, [dep.id])).rows
      expect(pay).toHaveLength(1)
      expect(pay[0]).toMatchObject({ gateway: 'test', method: 'card' })
      // The vendor sees the new balance invoice and its receipt.
      expect((await q(`select count(*)::int n from invoices where award_id = $1 and kind = 'balance'`, [dep.award_id])).rows[0]!.n).toBe(1)
      await admin()
      // And it shows up in the organizer's money.
      await as(actors.noora)
      expect((await q(`select count(*)::int n from payments where invoice_id = $1`, [dep.id])).rows[0]!.n).toBe(1)
    }))

  it("refuses someone else's invoice, and organizers with test payments off", () =>
    tx(async ({ q, as }) => {
      const dep = await springDeposit(q)
      await as(actors.qahwa)
      await refused(q, PAY_TEST, [dep.id], 'not_found')
      await as(actors.clay) // Clay Room owes Khamis, whose payments are off.
      await refused(q, PAY_TEST, [ids.khamisInvoice], 'payments_off')
    }))
})

describe('gateway webhook', () => {
  it('records a gateway payment once, however often it is delivered', () =>
    tx(async ({ q }) => {
      const dep = await springDeposit(q)
      const call = `select private.apply_gateway_payment('tap', 'chg_123', $1, $2) as r`
      const r1 = (await q(call, [dep.id, dep.total_fils])).rows[0]!.r
      expect(r1.status).toBe('paid')
      const r2 = (await q(call, [dep.id, dep.total_fils])).rows[0]!.r
      expect(r2.duplicate).toBe(true)
      expect((await q(`select count(*)::int n from payments where invoice_id = $1`, [dep.id])).rows[0]!.n).toBe(1)
    }))

  it('cannot be called by signed-in users', () =>
    tx(async ({ q, as }) => {
      const dep = await springDeposit(q)
      await as(abaya)
      await refused(q, `select private.apply_gateway_payment('tap', 'x', $1, 1)`, [dep.id], 'permission denied for function apply_gateway_payment')
    }))
})

describe('issue_credit_note', () => {
  it("credits a confirmed booth's invoices in full and reopens the booth", () =>
    tx(async ({ q, as, admin }) => {
      const w = await winterWithOpenBalance(q)
      const booth = (await q(`select booth_id, application_id from awards where id = $1`, [w.award_id])).rows[0]!
      await as(actors.noora)
      await refused(q, CREDIT, [w.deposit, '  '], 'reason_required')
      const r = (await q(CREDIT, [w.deposit, 'Vendor cancelled before the market'])).rows[0]!.r
      expect(r).toMatchObject({ awardCancelled: true, refundDueFils: Number(w.deposit_total) })
      expect(r.creditNotes).toHaveLength(2) // deposit and balance

      await admin()
      const notes = (await q(`select * from invoices where kind = 'credit_note' and credits_invoice_id = any($1::uuid[]) order by seq`, [[w.deposit, w.balance]])).rows
      expect(notes.map((n) => Number(n.total_fils))).toEqual([-Number(w.deposit_total), -Number(w.balance_total)])
      expect(notes.every((n) => n.note === 'Vendor cancelled before the market')).toBe(true)
      const lines = (await q(`select quantity, total_fils from invoice_lines where invoice_id = $1`, [notes[0]!.id])).rows
      expect(lines[0]!.quantity).toBe(-1)
      expect((await q(`select status from invoices where id = any($1::uuid[])`, [[w.deposit, w.balance]])).rows.every((x) => x.status === 'credited')).toBe(true)
      expect((await q(`select status from awards where id = $1`, [w.award_id])).rows[0]!.status).toBe('cancelled')
      expect((await q(`select status from booths where id = $1`, [booth.booth_id])).rows[0]!.status).toBe('open')
      expect((await q(`select status from applications where id = $1`, [booth.application_id])).rows[0]!.status).toBe('submitted')

      // A credit note itself can't be credited, nor can a credited invoice.
      await as(actors.noora)
      await refused(q, CREDIT, [notes[0]!.id, 'again'], 'credit_note')
      await refused(q, CREDIT, [w.deposit, 'again'], 'not_creditable')
    }))

  it('still never edits or deletes an invoice', () =>
    tx(async ({ q }) => {
      const dep = await springDeposit(q)
      await refused(q, `update invoices set note = 'edited' where id = $1`, [dep.id], 'Invoices are immutable; issue a credit note or a new invoice')
      await refused(q, `delete from invoices where id = $1`, [dep.id], 'Invoices are never deleted; issue a credit note')
    }))

  it('is for owners and finance only', () =>
    tx(async ({ q, as }) => {
      const dep = await springDeposit(q)
      for (const who of [actors.yousif, actors.hamad, abaya]) {
        await as(who)
        await refused(q, CREDIT, [dep.id, 'no'], 'forbidden')
      }
    }))
})

describe('run_billing_jobs', () => {
  it('reminds halfway through the deposit window, once', () =>
    tx(async ({ q }) => {
      // Spring deposits: awarded 12 Dec 10:00, due 14 Dec 10:00.
      const r1 = (await q(`select run_billing_jobs('2026-12-13T12:00:00Z') as r`)).rows[0]!.r
      expect(r1.reminded).toBe(4)
      expect(r1.expired).toBe(1) // Khamis: due 10 Dec
      const r2 = (await q(`select run_billing_jobs('2026-12-13T12:30:00Z') as r`)).rows[0]!.r
      expect(r2.reminded).toBe(0)
      const n = (await q(`select payload from notifications where template = 'deposit_reminder'`)).rows
      expect(n).toHaveLength(4)
      expect(n[0]!.payload.invoice).toMatch(/^LAM-/)
    }))

  it('expires unpaid awards, reopens the booth and puts the passed-over requests back in line', () =>
    tx(async ({ q }) => {
      const dep = await springDeposit(q)
      const aw = (await q(`select * from awards where id = $1`, [dep.award_id])).rows[0]!
      // Pearl Thread had asked for Fashion booths; make one of them have been passed over for Abaya's booth.
      const pearl = (await q(`select a.id from applications a join vendors v on v.id = a.vendor_id where a.event_id = $1 and v.business_name = 'Pearl Thread'`, [SPRING])).rows[0]!.id
      await q(`insert into application_choices (application_id, booth_id, rank, state) values ($1, $2, 9, 'passed')`, [pearl, aw.booth_id])

      const r = (await q(`select run_billing_jobs('2026-12-14T11:00:00Z') as r`)).rows[0]!.r
      expect(r.expired).toBe(5) // 4 Spring + 1 Khamis
      expect((await q(`select status from awards where id = $1`, [aw.id])).rows[0]!.status).toBe('expired')
      expect((await q(`select status from invoices where id = $1`, [dep.id])).rows[0]!.status).toBe('expired')
      expect((await q(`select status from booths where id = $1`, [aw.booth_id])).rows[0]!.status).toBe('open')
      expect((await q(`select status from applications where id = $1`, [aw.application_id])).rows[0]!.status).toBe('submitted')
      expect((await q(`select state from application_choices where application_id = $1 and booth_id = $2`, [pearl, aw.booth_id])).rows[0]!.state).toBe('pending')
      const released = (await q(`select payload from notifications where template = 'booth_released' and payload ->> 'award' = $1`, [aw.id])).rows
      expect(released.length).toBeGreaterThanOrEqual(2) // owner and manager
      expect(released[0]!.payload.waiting).toBe(1)
      expect((await q(`select count(*)::int n from notifications where template = 'award_expired' and payload ->> 'award' = $1`, [aw.id])).rows[0]!.n).toBe(1)
      // A second run finds nothing more to do.
      const again = (await q(`select run_billing_jobs('2026-12-14T11:10:00Z') as r`)).rows[0]!.r
      expect(again).toMatchObject({ expired: 0, reminded: 0 })
    }))

  it('issues the balance invoice for a booth confirmed with no deposit', () =>
    tx(async ({ q, as, admin }) => {
      // With no deposit, award_booth confirms the booth at once and the job sends the full price.
      await q(`update events set deposit_pct = 0 where id = $1`, [SPRING])
      const app = (await q(`select a.id from applications a join vendors v on v.id = a.vendor_id where a.event_id = $1 and v.business_name = 'Pearl Thread'`, [SPRING])).rows[0]!.id
      const booth = (await q(`select c.booth_id from application_choices c where c.application_id = $1 and c.state = 'pending' order by rank limit 1`, [app])).rows[0]!.booth_id
      await as(actors.yousif)
      const award = (await q(`select award_booth($1::uuid, $2::uuid) as r`, [app, booth])).rows[0]!.r
      expect(award.status).toBe('confirmed')
      expect(award.invoiceNumber).toBeNull()
      await admin()
      const r = (await q(`select run_billing_jobs('2026-12-13T12:00:00Z') as r`)).rows[0]!.r
      expect(r.issued).toHaveLength(1)
      const bal = (await q(`select * from invoices where award_id = $1`, [award.awardId])).rows
      expect(bal).toHaveLength(1)
      expect(bal[0]).toMatchObject({ kind: 'balance', number: r.issued[0] })
      expect(Number(bal[0]!.subtotal_fils)).toBe(Number((await q(`select private.booth_price($1) p`, [booth])).rows[0]!.p))
      // Nothing is issued twice.
      expect((await q(`select run_billing_jobs('2026-12-13T12:05:00Z') as r`)).rows[0]!.r.issued).toEqual([])
    }))

  it('runs only as the scheduler', () =>
    tx(async ({ q, as }) => {
      await as(actors.fatima)
      await refused(q, `select run_billing_jobs()`, [], 'permission denied for function run_billing_jobs')
    }))
})

describe('save_org_settings', () => {
  it('saves invoice details for owners', () =>
    tx(async ({ q, as }) => {
      await as(actors.fatima)
      const o = (await q(SETTINGS, [LAMAH, JSON.stringify({ phone: '+973 1700 1111', footer: 'Shukran', paymentsMode: 'off' })])).rows[0]!
      expect(o).toMatchObject({ phone: '+973 1700 1111', invoice_footer: 'Shukran', payments_mode: 'off' })
      await refused(q, SETTINGS, [LAMAH, JSON.stringify({ paymentsMode: 'live' })], 'bad_payments_mode')
      await refused(q, SETTINGS, [LAMAH, JSON.stringify({ invoicePrefix: 'lam' })], 'bad_prefix')
      await refused(q, SETTINGS, [LAMAH, JSON.stringify({ invoicePrefix: 'LME' })], 'prefix_locked')
      await refused(q, SETTINGS, [LAMAH, JSON.stringify({ email: 'nope' })], 'bad_email')
      await refused(q, SETTINGS, [LAMAH, JSON.stringify({ name: ' ' })], 'name_required')
    }))

  it('lets an owner change the prefix before the first invoice', () =>
    tx(async ({ q, as }) => {
      const mm = (await q(`select id from organizations where slug = 'muharraq-makers'`)).rows[0]!.id
      // Muharraq Makers has issued nothing yet; make the stranger its owner for this test.
      await q(`insert into org_members (organization_id, user_id, role) values ($1, $2, 'owner')`, [mm, actors.stranger.userId])
      await as(actors.stranger)
      const o = (await q(SETTINGS, [mm, JSON.stringify({ invoicePrefix: 'MUH' })])).rows[0]!
      expect(o.invoice_prefix).toBe('MUH')
    }))

  it('is for owners only, and organizations are no longer updated directly', () =>
    tx(async ({ q, as }) => {
      for (const who of [actors.yousif, actors.noora, actors.hamad]) {
        await as(who)
        await refused(q, SETTINGS, [LAMAH, JSON.stringify({ phone: '1' })], 'forbidden')
      }
      await as(actors.fatima)
      expect((await q(`update organizations set name = 'x' where id = $1 returning id`, [LAMAH])).rows).toHaveLength(0)
      await as(actors.hamad)
      expect((await q(`select payments_mode from organizations where id = $1`, [KHAMIS])).rows[0]!.payments_mode).toBe('off')
    }))
})
