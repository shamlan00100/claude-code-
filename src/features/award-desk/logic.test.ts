import { resetDemoStore } from '@/features/floor-plan/data/demo'
import { demoAwardDeskSource } from './demo-source'
import { applyAward, applyDecision, applyUncontested, boothQueues, checkAward, flagsFor, outOfChoices, uncontestedPlan } from './logic'
import type { DeskData } from './types'

const WINTER = '22000000-0000-4000-8000-000000000001'
const SPRING_NAME = 'Lamah Spring Bazaar'

beforeEach(() => {
  localStorage.clear()
  resetDemoStore()
})

const winter = async () => (await demoAwardDeskSource.desk(WINTER))!
const spring = async () => {
  const id = (await demoAwardDeskSource.events()).find((e) => e.name === SPRING_NAME)!.id
  return (await demoAwardDeskSource.desk(id))!
}
const booth = (d: DeskData, label: string) => d.booths.find((b) => b.label === label)!
const req = (d: DeskData, name: string) => d.requests.find((r) => d.vendors.find((v) => v.id === r.vendorId)!.name === name)!

describe('award desk logic (mirrors award_booth)', () => {
  it('lists contested booths first, busiest first', async () => {
    const d = await winter()
    const q = boothQueues(d)
    expect(q.slice(0, 3).map((x) => [x.booth.label, x.queue.length])).toEqual([['F1', 6], ['C1', 5], ['F8', 4]])
    expect(q.filter((x) => !x.contested).map((x) => x.booth.label)).toEqual(['B1', 'E8'])
    // First choices before second choices in a queue.
    expect(q.find((x) => x.booth.label === 'C1')!.queue.every((e) => e.rank === 1)).toBe(true)
  })

  it('awards: deposit invoice, rivals passed on, vendor at their limit', async () => {
    const d = await winter()
    const qahwa = req(d, 'Qahwa House')
    expect(checkAward(d, qahwa.id, booth(d, 'C1').id)).toBeNull()
    const { data, result } = applyAward(d, qahwa.id, booth(d, 'C1').id, { invoiceNumber: 'LAM-00027', now: new Date('2026-12-13T10:00:00Z') })
    expect(result).toMatchObject({ label: 'C1', status: 'pending_payment', invoiceNumber: 'LAM-00027', depositDueAt: '2026-12-15T10:00:00.000Z' })
    const price = booth(d, 'C1').priceFils!
    const sub = Math.round(price * 0.3)
    expect(result.invoiceTotalFils).toBe(sub + Math.round(sub / 10))
    expect(result.passed).toHaveLength(4)
    expect(req(data, 'Qahwa House').choices.map((c) => c.state)).toEqual(['awarded', 'passed', 'passed'])
    expect(booth(data, 'C1').status).toBe('awarded')

    const gahwa = req(data, 'Gahwa Lab')
    expect(checkAward(data, gahwa.id, booth(data, 'C1').id)).toBe('booth_taken')
    expect(checkAward(data, qahwa.id, booth(data, 'F1').id)).toBe('vendor_limit')
    expect(checkAward(data, gahwa.id, booth(data, 'F7').id)).toBe('cap_reached') // Coffee 3 of 3
    expect(checkAward(data, req(data, 'Neon Gadgets').id, booth(data, 'A3').id)).toBe('not_awardable')
  })

  it('a blocking clash refuses; a warning does not', async () => {
    const d = await winter()
    const qahwa = req(d, 'Qahwa House')
    expect(checkAward(d, qahwa.id, booth(d, 'C1').id)).toBeNull() // next to Karak Corner (Coffee), rule warn
    const blocked = { ...d, categories: d.categories.map((c) => (c.category === 'Coffee' ? { ...c, clashRule: 'block' as const } : c)) }
    expect(checkAward(blocked, qahwa.id, booth(d, 'C1').id)).toBe('clash_blocked')
  })

  it('decides: waitlist, decline needs a reason, reopen brings free choices back', async () => {
    const d = await winter()
    const id = req(d, 'Qahwa House').id
    const w = applyDecision(d, id, 'waitlist', null)
    expect(req(w, 'Qahwa House').status).toBe('waitlisted')
    expect(() => applyDecision(w, id, 'decline', '  ')).toThrow('reason_required')
    const x = applyDecision(w, id, 'decline', 'Enough coffee this year.')
    expect(req(x, 'Qahwa House')).toMatchObject({ status: 'declined', declineReason: 'Enough coffee this year.' })
    expect(req(x, 'Qahwa House').choices.every((c) => c.state === 'passed')).toBe(true)
    expect(() => applyDecision(x, id, 'waitlist', null)).toThrow('not_waiting')
    const back = applyDecision(x, id, 'reopen', null)
    expect(req(back, 'Qahwa House').choices.every((c) => c.state === 'pending')).toBe(true)
  })

  it('uncontested: only top choices nobody else asked for; skips what fails a check', async () => {
    expect(uncontestedPlan(await winter())).toEqual([])
    const d = await spring()
    expect(uncontestedPlan(d).map((p) => [p.booth.label, d.vendors.find((v) => v.id === p.request.vendorId)!.name])).toEqual([['B2', 'Pearl Thread']])
    let n = 30
    const ok = applyUncontested(d, () => `LAM-000${n++}`)
    expect(ok.result.awarded.map((a) => a.label)).toEqual(['B2'])
    const full = { ...d, categories: d.categories.map((c) => (c.category === 'Fashion' ? { ...c, cap: 1 } : c)) }
    const skipped = applyUncontested(full, () => 'X')
    expect(skipped.result).toMatchObject({ awarded: [], skipped: [{ code: 'cap_reached' }] })
  })

  it('flags what to check and who has no booth left', async () => {
    const d = await winter()
    expect(flagsFor(d, req(d, 'Seef Florals')).map((f) => f.code)).toContain('documents_missing')
    expect(flagsFor(d, req(d, 'Mint Tea Cart')).find((f) => f.code === 'documents_missing')?.detail).toBe('food_licence')
    expect(flagsFor(d, req(d, 'Qahwa House')).map((f) => f.code)).not.toContain('documents_missing')
    // After C1 and F7 go, Gahwa Lab (C1, F7) has nothing left.
    const a = applyAward(d, req(d, 'Qahwa House').id, booth(d, 'C1').id, { invoiceNumber: 'A' }).data
    const b = applyAward(a, req(a, 'Sadu Weaves').id, booth(a, 'F7').id, { invoiceNumber: 'B' }).data
    expect(outOfChoices(b).map((r) => b.vendors.find((v) => v.id === r.vendorId)!.name).sort()).toEqual(['Gahwa Lab', 'Mint Tea Cart'])
    expect(flagsFor(b, req(b, 'Gahwa Lab')).map((f) => f.code)).toContain('out_of_choices')
  })
})
