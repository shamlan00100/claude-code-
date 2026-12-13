import type { Question } from '@/features/event-setup/types'
import { answerProblems, cleanAnswers, closedReason, draftFrom, draftProblems, estimate, formatCountdown, missingDocuments, moveChoice, secondsLeft, toggleChoice, tracker } from './logic'
import type { BookingTerms, MyRequest } from './types'

const questions: Question[] = [
  { id: 'what', label: 'What will you sell?', kind: 'long', required: true },
  { id: 'ig', label: 'Instagram', kind: 'short', required: false },
  { id: 'power', label: 'Power', kind: 'choice', options: ['None', '1 socket'], required: true },
  { id: 'cook', label: 'Cooking?', kind: 'yes_no', required: true },
]

const terms: BookingTerms = {
  eventId: 'e1', orgSlug: 'lamah', slug: 'winter', name: 'Winter', status: 'open', mode: 'curated', maxChoices: 3,
  deadline: '2099-01-01T00:00:00Z', startsOn: '2027-01-15', endsOn: '2027-01-17', questions, requiredDocuments: ['cr', 'food_licence'],
  addons: [{ id: 'a1', name: 'Extra power', priceFils: 15000, left: 2 }, { id: 'a2', name: 'Table', priceFils: 10000, left: null }],
  vatEnabled: true, vatRateBp: 1000, depositPct: 30, refundPolicy: '',
}

describe('choices', () => {
  it('adds up to the limit, removes, and re-ranks', () => {
    let c = toggleChoice([], 'A3', 3)
    c = toggleChoice(c, 'C1', 3)
    c = toggleChoice(c, 'F1', 3)
    expect(toggleChoice(c, 'D1', 3)).toEqual(['A3', 'C1', 'F1']) // full
    expect(moveChoice(c, 'F1', -1)).toEqual(['A3', 'F1', 'C1'])
    expect(moveChoice(c, 'A3', -1)).toEqual(c)
    expect(toggleChoice(c, 'C1', 3)).toEqual(['A3', 'F1'])
  })

  it('starts a draft from the current request, by rank', () => {
    const r = { choices: [{ boothId: 'b', rank: 2 }, { boothId: 'a', rank: 1 }], addons: [{ addonId: 'a1', quantity: 2 }], answers: { what: 'x' } } as unknown as MyRequest
    expect(draftFrom(r)).toEqual({ choices: ['a', 'b'], addons: { a1: 2 }, answers: { what: 'x' } })
    expect(draftFrom(null)).toEqual({ choices: [], addons: {}, answers: {} })
  })
})

describe('rules', () => {
  it('checks answers the way submit_application does', () => {
    expect(answerProblems(questions, {})).toEqual(['what', 'power', 'cook'])
    expect(answerProblems(questions, { what: 'Coffee', power: '1 socket', cook: false })).toEqual([])
    expect(answerProblems(questions, { what: 'Coffee', power: 'Ten', cook: 'no' })).toEqual(['power', 'cook'])
    expect(answerProblems(questions, { what: 'x'.repeat(2001), power: 'None', cook: true })).toEqual(['what'])
    expect(cleanAnswers(questions, { what: 'Coffee', ig: '', stray: 'x', cook: false })).toEqual({ what: 'Coffee', cook: false })
  })

  it('needs each document valid on the first day of the event', () => {
    const docs = [{ docType: 'cr', expiresOn: '2027-06-30' }, { docType: 'food_licence', expiresOn: '2027-01-10' }]
    expect(missingDocuments(['cr', 'food_licence'], docs, '2027-01-15')).toEqual(['food_licence'])
    expect(missingDocuments(['cr'], [{ docType: 'cr', expiresOn: null }], '2027-01-15')).toEqual([])
  })

  it('lists what is still missing before sending', () => {
    const codes = draftProblems(terms, { choices: [], addons: { a1: 3 }, answers: {} }, []).map((p) => p.code)
    expect(codes).toEqual(['no_choices', 'addon_sold_out', 'answers_missing', 'documents_missing'])
    const ok = draftProblems(terms, { choices: ['A3'], addons: { a1: 1 }, answers: { what: 'x', power: 'None', cook: true } }, [
      { docType: 'cr', expiresOn: null },
      { docType: 'food_licence', expiresOn: null },
    ])
    expect(ok).toEqual([])
    expect(draftProblems({ ...terms, mode: 'instant', requiredDocuments: [], questions: [] }, { choices: ['a', 'b'], addons: {}, answers: {} }, []).map((p) => p.code)).toEqual(['instant_one'])
  })

  it('closes requests after the deadline or when the event is not open', () => {
    const now = new Date('2027-01-01T00:00:00Z')
    expect(closedReason({ status: 'open', deadline: '2027-01-02T00:00:00Z' }, now)).toBeNull()
    expect(closedReason({ status: 'open', deadline: '2026-12-31T00:00:00Z' }, now)).toBe('deadline_passed')
    expect(closedReason({ status: 'closed', deadline: null }, now)).toBe('not_open')
  })
})

describe('money', () => {
  it('estimates the first choice with add-ons, VAT per line and the deposit, in fils', () => {
    expect(estimate(terms, 120000, { a1: 2, a2: 1 })).toEqual({
      boothFils: 120000, addonsFils: 40000, vatFils: 16000, totalFils: 176000, depositFils: 52800,
    })
    expect(estimate({ ...terms, vatEnabled: false }, 120000, {})?.totalFils).toBe(120000)
    expect(estimate(terms, null, {})).toBeNull()
  })
})

describe('tracker and holds', () => {
  it('shows where a request is', () => {
    const states = (s: Parameters<typeof tracker>[0]) => tracker(s).map((x) => x.state)
    expect(states('submitted')).toEqual(['done', 'current', 'upcoming', 'upcoming'])
    expect(states('awarded')).toEqual(['done', 'done', 'done', 'current'])
    expect(states('declined')).toEqual(['done', 'done', 'stopped', 'upcoming'])
    expect(states('withdrawn')).toEqual(['stopped', 'upcoming', 'upcoming', 'upcoming'])
  })

  it('counts a hold down to zero', () => {
    const now = Date.parse('2027-01-01T10:00:00Z')
    expect(secondsLeft('2027-01-01T10:10:00Z', now)).toBe(600)
    expect(secondsLeft('2027-01-01T09:59:00Z', now)).toBe(0)
    expect(formatCountdown(65)).toBe('1:05')
  })
})
