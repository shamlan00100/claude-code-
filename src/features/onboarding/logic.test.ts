import { completeness, docStatus, normaliseHex, normaliseInstagram, profileErrors, resumeStep, safeNext } from './logic'
import { borderColour, dominantColours, hasTransparency, removeBackground, visibleBounds, type Pixels } from './image'
import type { VendorProfile } from './types'

describe('profile rules', () => {
  it('normalises hex colours', () => {
    expect(normaliseHex('#ABC')).toBe('#aabbcc')
    expect(normaliseHex(' 1f3a2e ')).toBe('#1f3a2e')
    expect(normaliseHex('red')).toBeNull()
    expect(normaliseHex('#12345')).toBeNull()
  })

  it('normalises Instagram handles and links', () => {
    expect(normaliseInstagram('@Fig.And_Oud')).toBe('fig.and_oud')
    expect(normaliseInstagram('https://www.instagram.com/fig.oud/?hl=en')).toBe('fig.oud')
    expect(normaliseInstagram('  ')).toBe('')
    expect(normaliseInstagram('fig and oud')).toBeNull()
  })

  it('needs a name and a category', () => {
    const base = { businessName: '', category: '', contactName: null, description: null, instagram: 'bad handle', crNumber: null }
    expect(profileErrors(base)).toEqual({ businessName: 'required', category: 'required', instagram: 'invalid' })
    expect(profileErrors({ ...base, businessName: 'Fig', category: 'Perfume', instagram: '@fig' })).toEqual({})
  })

  it('tells valid, expiring, expired and open-ended documents apart', () => {
    expect(docStatus('2027-06-30', '2026-12-13')).toBe('valid')
    expect(docStatus('2027-01-10', '2026-12-13')).toBe('expiring')
    expect(docStatus('2026-12-12', '2026-12-13')).toBe('expired')
    expect(docStatus('2026-12-13', '2026-12-13')).toBe('expiring')
    expect(docStatus(null, '2026-12-13')).toBe('noExpiry')
  })

  it('resumes onboarding where the vendor left off, and only follows same-site links', () => {
    const p = { logo: null, brandColours: [] } as unknown as VendorProfile
    expect(resumeStep(null)).toBe('business')
    expect(resumeStep(p)).toBe('brand')
    expect(resumeStep({ ...p, brandColours: ['#000000'] })).toBe('documents')
    expect(safeNext('/v/events/lamah/winter')).toBe('/v/events/lamah/winter')
    expect(safeNext('//evil.example')).toBe('/v')
    expect(safeNext('https://evil.example')).toBe('/v')
    expect(safeNext(null)).toBe('/v')
  })

  it('scores completeness', () => {
    const p = { businessName: 'Fig', category: 'Perfume', logo: null, brandColours: [], description: null } as unknown as VendorProfile
    expect(completeness(p, 0)).toBe(20)
    expect(completeness({ ...p, logo: { path: 'x', url: null }, brandColours: ['#000000'], description: 'd' }, 1)).toBe(100)
  })
})

/** A w×h image filled with `bg`, with a `fg` square in the middle (inset by `m`). */
function logo(w: number, h: number, bg: number[], fg: number[], m = 3): Pixels {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = x >= m && x < w - m && y >= m && y < h - m ? fg : bg
      data.set([c[0]!, c[1]!, c[2]!, c[3] ?? 255], (y * w + x) * 4)
    }
  }
  return { data, width: w, height: h }
}
const alpha = (p: Pixels, x: number, y: number) => p.data[(y * p.width + x) * 4 + 3]

describe('logo auto-cut', () => {
  it('reads the background from the border', () => {
    expect(borderColour(logo(10, 10, [250, 250, 248], [20, 60, 40]))).toEqual([250, 250, 248])
  })

  it('removes a plain white background and keeps the mark', () => {
    const src = logo(12, 12, [255, 255, 255], [31, 58, 46])
    const { pixels, uniform } = removeBackground(src)
    expect(uniform).toBe(1)
    expect(alpha(pixels, 0, 0)).toBe(0)
    expect(alpha(pixels, 2, 6)).toBe(0)
    expect(alpha(pixels, 6, 6)).toBe(255)
    expect(alpha(src, 0, 0)).toBe(255) // the original is untouched
    expect(visibleBounds(pixels, 0)).toEqual({ x: 3, y: 3, w: 6, h: 6 })
  })

  it('keeps white shapes that are enclosed by the mark', () => {
    const src = logo(12, 12, [255, 255, 255], [31, 58, 46])
    src.data.set([255, 255, 255, 255], (6 * 12 + 6) * 4)
    expect(alpha(removeBackground(src).pixels, 6, 6)).toBe(255)
  })

  it('reports a busy background', () => {
    // A photo-like edge: stripes of three very different colours.
    const src = logo(9, 9, [0, 0, 0], [0, 0, 0], 0)
    const stripes = [[255, 255, 255], [200, 30, 30], [30, 30, 200]]
    for (let p = 0; p < 81; p++) src.data.set([...stripes[p % 3]!, 255], p * 4)
    expect(removeBackground(src).uniform).toBeLessThan(0.5)
  })

  it('spots files that are already transparent', () => {
    expect(hasTransparency(logo(10, 10, [0, 0, 0, 0], [10, 10, 10]))).toBe(true)
    expect(hasTransparency(logo(10, 10, [255, 255, 255], [10, 10, 10]))).toBe(false)
  })

  it('suggests the main colours, skipping paper white and near-duplicates', () => {
    const src = logo(20, 20, [255, 255, 255], [31, 58, 46], 2)
    for (let x = 2; x < 8; x++) src.data.set([201, 166, 107, 255], (10 * 20 + x) * 4)
    for (let x = 8; x < 12; x++) src.data.set([33, 60, 47, 255], (11 * 20 + x) * 4)
    expect(dominantColours(src)).toEqual(['#1f3a2e', '#c9a66b'])
  })
})
