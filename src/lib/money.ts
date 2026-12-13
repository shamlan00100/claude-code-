/** Money is integer fils (1 BHD = 1000 fils). Never floats. */
export type Fils = number

export function assertFils(value: number): asserts value is Fils {
  if (!Number.isSafeInteger(value)) throw new Error(`Money must be integer fils, got ${value}`)
}

/** 120000 → "120.000 BHD" */
export function formatFils(fils: Fils, currency = 'BHD'): string {
  assertFils(fils)
  const sign = fils < 0 ? '-' : ''
  const abs = Math.abs(fils)
  const whole = Math.floor(abs / 1000)
  const frac = String(abs % 1000).padStart(3, '0')
  return `${sign}${whole.toLocaleString('en-US')}.${frac} ${currency}`
}
