import { formatDateTime } from './dates'

describe('formatDateTime', () => {
  it('shows UTC instants in Asia/Bahrain (UTC+3)', () => {
    expect(formatDateTime('2027-01-15T21:30:00Z')).toBe('16 Jan 2027, 00:30')
  })
})
