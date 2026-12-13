import { describe, expect, it } from 'vitest'
import { displayStatus, line, outstandingFils, parseBhd, report, totals } from './logic'
import type { Invoice } from './types'

const inv = (p: Partial<Invoice>): Invoice => ({
  id: 'i', organizationId: 'o', eventId: 'e', number: 'LAM-00001', kind: 'deposit', status: 'open', issuedAt: '2026-12-01T00:00:00Z',
  dueAt: '2026-12-20T00:00:00Z', subtotalFils: 100000, vatFils: 10000, totalFils: 110000, paidAt: null, note: null, vendorId: 'v',
  awardId: null, boothId: null, creditsInvoiceId: null, lines: [], payments: [], parties: { seller: {}, buyer: {} }, paymentsMode: 'off', ...p,
})
const pay = (amountFils: number) => ({ id: String(amountFils), method: 'cash' as const, gateway: 'manual', reference: null, amountFils, paidAt: '2026-12-02T00:00:00Z' })
const NOW = Date.parse('2026-12-13T12:00:00Z')

describe('invoice logic', () => {
  it('rounds VAT per line, half away from zero, credit lines included', () => {
    expect(line('Booth', 1, 33335, 1000)).toMatchObject({ subtotalFils: 33335, vatFils: 3334, totalFils: 36669 })
    expect(line('Credit', -1, 33335, 1000)).toMatchObject({ subtotalFils: -33335, vatFils: -3334, totalFils: -36669 })
    expect(totals([line('a', 2, 1005, 1000), line('b', 1, 5, 1000)])).toEqual({ subtotalFils: 2015, vatFils: 202, totalFils: 2217 })
  })

  it('reads amounts in BHD as integer fils', () => {
    expect(parseBhd('52.8')).toBe(52800)
    expect(parseBhd('52.800')).toBe(52800)
    expect(parseBhd('120')).toBe(120000)
    expect(parseBhd('0.005')).toBe(5)
    expect(parseBhd('1.0001')).toBeNull()
    expect(parseBhd('-3')).toBeNull()
    expect(parseBhd('abc')).toBeNull()
  })

  it('shows part paid, overdue and credit notes', () => {
    expect(displayStatus(inv({}), NOW)).toBe('open')
    expect(displayStatus(inv({ payments: [pay(10000)] }), NOW)).toBe('part_paid')
    expect(displayStatus(inv({ dueAt: '2026-12-10T00:00:00Z' }), NOW)).toBe('overdue')
    expect(displayStatus(inv({ status: 'paid' }), NOW)).toBe('paid')
    expect(displayStatus(inv({ kind: 'credit_note', totalFils: -110000 }), NOW)).toBe('credit_note')
    expect(outstandingFils(inv({ payments: [pay(10000)] }))).toBe(100000)
    expect(outstandingFils(inv({ status: 'credited' }))).toBe(0)
  })

  it('reports invoiced net of credit notes, collected, outstanding and overdue', () => {
    const r = report(
      [
        inv({ status: 'paid', payments: [pay(110000)] }),
        inv({ dueAt: '2026-12-10T00:00:00Z', payments: [pay(10000)] }),
        inv({ status: 'credited', payments: [pay(110000)] }),
        inv({ kind: 'credit_note', subtotalFils: -100000, vatFils: -10000, totalFils: -110000 }),
        inv({ status: 'expired' }),
      ],
      NOW,
    )
    expect(r).toEqual({
      invoicedFils: 330000, creditedFils: 110000, collectedFils: 230000, outstandingFils: 100000, overdueFils: 100000, overdueCount: 1, vatFils: 20000,
    })
  })
})
