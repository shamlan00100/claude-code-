/**
 * Muted PBR materials for the booth designer, built in the browser: no texture downloads.
 * Base colours come from the theme (--ds-mat-*), so the palette lives in one file.
 */
import * as THREE from 'three'
import type { Accent, Floor, WallFinish } from './model'

export type Finish = WallFinish | Floor | Accent | 'plaster' | 'glass' | 'leaf' | 'hall'

const VAR: Record<Exclude<Finish, 'brand'>, string> = {
  oak: 'oak', walnut: 'walnut', travertine: 'travertine', 'white-plaster': 'plaster', plaster: 'plaster',
  'fluted-plaster': 'fluted', linen: 'linen', concrete: 'concrete', brass: 'brass', 'matte-black': 'black',
  glass: 'glass', leaf: 'leaf', hall: 'hall',
}

/** A theme colour by its --ds-mat-* name. */
export function themeColour(name: string, fallback = 'rgb(190, 190, 190)'): THREE.Color {
  const v = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(`--ds-${name}`).trim()
  const c = new THREE.Color()
  try {
    c.setStyle(v || fallback)
  } catch {
    c.setStyle(fallback)
  }
  return c
}

/** A vendor colour, quietened so it sits with the muted materials. */
export function brandTone(hex: string | undefined): THREE.Color {
  const grey = new THREE.Color(0.55, 0.53, 0.5)
  const c = new THREE.Color()
  try {
    c.setStyle(hex || 'rgb(140, 120, 100)')
  } catch {
    c.setStyle('rgb(140, 120, 100)')
  }
  return c.lerp(grey, 0.3)
}

type Pattern = 'grain' | 'flutes' | 'stone' | 'weave' | 'speckle' | 'none'
const PATTERN: Partial<Record<Finish, Pattern>> = {
  oak: 'grain', walnut: 'grain', 'fluted-plaster': 'flutes', travertine: 'stone', linen: 'weave', concrete: 'speckle',
}

const cache = new Map<string, THREE.Texture>()

/** A small greyscale pattern used as a colour map (multiplied by the base colour). */
function patternTexture(p: Pattern): THREE.Texture | null {
  if (p === 'none') return null
  const hit = cache.get(p)
  if (hit) return hit
  const size = 256
  const cv = document.createElement('canvas')
  cv.width = cv.height = size
  const g = cv.getContext('2d')
  if (!g) return null
  g.fillStyle = 'rgb(255,255,255)'
  g.fillRect(0, 0, size, size)
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  if (p === 'grain') {
    for (let i = 0; i < 70; i++) {
      const y = rnd() * size
      g.strokeStyle = `rgba(0,0,0,${0.03 + rnd() * 0.07})`
      g.lineWidth = 0.5 + rnd() * 2
      g.beginPath()
      g.moveTo(0, y)
      for (let x = 0; x <= size; x += 16) g.lineTo(x, y + Math.sin(x / 40 + i) * 3)
      g.stroke()
    }
  } else if (p === 'flutes') {
    const n = 16
    for (let i = 0; i < n; i++) {
      const grad = g.createLinearGradient((i * size) / n, 0, ((i + 1) * size) / n, 0)
      grad.addColorStop(0, 'rgba(0,0,0,0.16)')
      grad.addColorStop(0.35, 'rgba(0,0,0,0)')
      grad.addColorStop(0.8, 'rgba(0,0,0,0.04)')
      grad.addColorStop(1, 'rgba(0,0,0,0.2)')
      g.fillStyle = grad
      g.fillRect((i * size) / n, 0, size / n, size)
    }
  } else if (p === 'stone') {
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(90,70,40,${0.03 + rnd() * 0.05})`
      g.fillRect(0, rnd() * size, size, 1 + rnd() * 5)
    }
    for (let i = 0; i < 400; i++) {
      g.fillStyle = `rgba(60,50,30,${rnd() * 0.12})`
      g.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 3, 1)
    }
  } else if (p === 'weave') {
    for (let i = 0; i < size; i += 3) {
      g.fillStyle = `rgba(0,0,0,${0.02 + rnd() * 0.04})`
      g.fillRect(i, 0, 1, size)
      g.fillRect(0, i, size, 1)
    }
  } else if (p === 'speckle') {
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = `rgba(0,0,0,${rnd() * 0.12})`
      g.fillRect(rnd() * size, rnd() * size, 1.5, 1.5)
    }
  }
  const t = new THREE.CanvasTexture(cv)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  cache.set(p, t)
  return t
}

const FEEL: Partial<Record<Finish, { roughness: number; metalness?: number }>> = {
  oak: { roughness: 0.7 }, walnut: { roughness: 0.6 }, travertine: { roughness: 0.55 }, 'white-plaster': { roughness: 0.92 },
  plaster: { roughness: 0.92 }, 'fluted-plaster': { roughness: 0.88 }, linen: { roughness: 0.96 }, concrete: { roughness: 0.85 },
  brass: { roughness: 0.35, metalness: 0.85 }, 'matte-black': { roughness: 0.75 }, leaf: { roughness: 0.8 }, hall: { roughness: 0.9 },
  brand: { roughness: 0.6 },
}

/**
 * A material for a finish. `repeat` is how many pattern tiles fit (≈ metres), so wood grain and
 * flutes keep their scale on big and small surfaces.
 */
export function makeMaterial(finish: Finish, opts: { repeat?: [number, number]; brand?: string } = {}): THREE.Material {
  if (finish === 'glass') {
    return new THREE.MeshStandardMaterial({ color: themeColour('mat-glass'), roughness: 0.05, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false })
  }
  const color = finish === 'brand' ? brandTone(opts.brand) : themeColour(`mat-${VAR[finish]}`)
  const base = patternTexture(PATTERN[finish] ?? 'none')
  let map: THREE.Texture | null = null
  if (base) {
    map = base.clone()
    map.needsUpdate = true
    const [u, v] = opts.repeat ?? [1, 1]
    map.repeat.set(Math.max(0.25, u), Math.max(0.25, v))
  }
  const feel = FEEL[finish] ?? { roughness: 0.8 }
  return new THREE.MeshStandardMaterial({ color, map, roughness: feel.roughness, metalness: feel.metalness ?? 0 })
}

/** A texture with the business name, for a fascia without a logo. Drawn in the UI font. */
export function nameTexture(name: string, ink: THREE.Color): { texture: THREE.Texture; aspect: number } {
  const cv = document.createElement('canvas')
  const h = 128
  const g = cv.getContext('2d')!
  const font = `700 ${h * 0.55}px 'Plus Jakarta Sans', 'Inter Variable', sans-serif`
  g.font = font
  const w = Math.min(2048, Math.ceil(g.measureText(name).width + h * 0.4))
  cv.width = w
  cv.height = h
  g.font = font
  g.fillStyle = `#${ink.getHexString()}`
  g.textBaseline = 'middle'
  g.textAlign = 'center'
  g.fillText(name, w / 2, h / 2)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return { texture: t, aspect: w / h }
}
