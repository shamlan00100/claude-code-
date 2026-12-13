/** Dates are stored in UTC and shown in Asia/Bahrain. */
export const DISPLAY_TIME_ZONE = 'Asia/Bahrain'

export function formatDate(iso: string | Date, locale = 'en-GB', opts: Intl.DateTimeFormatOptions = {}) {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return new Intl.DateTimeFormat(locale, {
    timeZone: DISPLAY_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...opts,
  }).format(d)
}

export function formatDateTime(iso: string | Date, locale = 'en-GB') {
  return formatDate(iso, locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
}
