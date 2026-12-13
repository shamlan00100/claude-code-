import { toE164 } from './phone'

describe('toE164', () => {
  it('assumes Bahrain for bare 8-digit numbers', () => {
    expect(toE164('3612 3456')).toBe('+97336123456')
  })
  it('keeps international numbers', () => {
    expect(toE164('+966 50 123 4567')).toBe('+966501234567')
    expect(toE164('0097336123456')).toBe('+97336123456')
  })
  it('rejects junk and wrong-length Bahrain numbers', () => {
    expect(toE164('abc')).toBeNull()
    expect(toE164('+973 123')).toBeNull()
    expect(toE164('')).toBeNull()
  })
})
