/**
 * Booth numbering, the same rules as public.renumber_booths() in the M3 migration.
 * Booths of a section are numbered line by line: rows, or columns when most booths face
 * east or west. ltr runs left to right (top to bottom in columns), rtl the reverse, snake
 * alternates. Labels follow the section's prefix style.
 */
import type { Side } from '../layout/engine.ts'
import type { NumberingDirection, PrefixStyle } from '../types.ts'

export function formatLabel(letter: string, n: number, style: PrefixStyle): string {
  if (style === 'letter_dash_number') return `${letter}-${n}`
  return `${letter}${n}` // hall_letter_number needs a hall name; without one it reads as letter_number
}

const r1 = (v: number) => Math.round(v * 10) / 10

/** Ids of a section's booths in numbering order. */
export function numberingOrder(booths: { id: string; x: number; y: number; front: Side }[], dir: NumberingDirection): string[] {
  const columns = booths.filter((b) => b.front === 'e' || b.front === 'w').length > booths.filter((b) => b.front === 'n' || b.front === 's').length
  const keyed = booths.map((b) => ({ id: b.id, line: r1(columns ? b.x : b.y), along: r1(columns ? b.y : b.x) }))
  const lines = [...new Set(keyed.map((k) => k.line))].sort((a, b) => a - b)
  return keyed
    .map((k) => ({ ...k, lineNo: lines.indexOf(k.line) + 1 }))
    .sort((a, b) => {
      if (a.line !== b.line) return a.line - b.line
      const forward = dir === 'ltr' || (dir === 'snake' && a.lineNo % 2 === 1)
      return forward ? a.along - b.along : b.along - a.along
    })
    .map((k) => k.id)
}

/** Next letter after the ones in use: A … Z, then AA, AB … */
export function nextLetter(used: string[]): string {
  const taken = new Set(used)
  for (let i = 0; ; i++) {
    let n = i, s = ''
    do {
      s = String.fromCharCode(65 + (n % 26)) + s
      n = Math.floor(n / 26) - 1
    } while (n >= 0)
    if (!taken.has(s)) return s
  }
}
