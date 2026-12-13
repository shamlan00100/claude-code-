/** Normalise a phone number to E.164. Bare 8-digit numbers are treated as Bahrain (+973). */
export function toE164(input: string, defaultCountryCode = '973'): string | null {
  const trimmed = input.replace(/[\s\-()]/g, '')
  if (!trimmed) return null
  let digits: string
  if (trimmed.startsWith('+')) digits = trimmed.slice(1)
  else if (trimmed.startsWith('00')) digits = trimmed.slice(2)
  else digits = defaultCountryCode + trimmed
  if (!/^\d{8,15}$/.test(digits)) return null
  if (digits.startsWith('973') && digits.length !== 11) return null
  return `+${digits}`
}
