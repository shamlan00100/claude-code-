import { formatFils } from './money'

describe('formatFils', () => {
  it('formats with three decimals', () => {
    expect(formatFils(120000)).toBe('120.000 BHD')
    expect(formatFils(5)).toBe('0.005 BHD')
    expect(formatFils(1234567)).toBe('1,234.567 BHD')
    expect(formatFils(-2500)).toBe('-2.500 BHD')
  })
  it('rejects non-integer amounts', () => {
    expect(() => formatFils(1.5)).toThrow()
  })
})
