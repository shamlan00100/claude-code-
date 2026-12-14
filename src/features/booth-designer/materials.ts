/**
 * Muted PBR materials for the booth designer, built in the browser: no texture downloads.
 * Base colours come from the theme (--ds-mat-*), so the palette lives in one file.
 * Each patterned finish gets a colour map and the same pattern as a bump map, so grain,
 * flutes, weave and carpet pile catch the light.
 */
import * as THREE from 'three'
import type { Accent, Floor, WallFinish } from './model'

export type Finish =
  | WallFinish | Floor | Accent
  | 'plaster' | 'glass' | 'leaf' | 'hall' | 'shell' | 'aluminium' | 'leather' | 'fridge' | 'board' | 'chrome'

const VAR: Record<Exclude<Finish, 'brand'>, string> = {
  oak: 'oak', walnut: 'walnut', travertine: 'travertine', 'white-plaster': 'plaster', plaster: 'plaster',
  'fluted-plaster': 'fluted', linen: 'linen', concrete: 'concrete', brass: 'brass', 'matte-black': 'black',
  glass: 'glass', leaf: 'leaf', hall: 'hall', 'shell-white': 'shell', shell: 'shell', carpet: 'carpet', aluminium: 'aluminium',
  leather: 'leather', fridge: 'fridge', board: 'black', chrome: 'aluminium',
}

/** A theme colour by its --ds-* name. */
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

type Pattern = 'grain' | 'flutes' | 'stone' | 'weave' | 'speckle' | 'pile' | 'hallpile' | 'none'
const PATTERN: Partial<Record<Finish, Pattern>> = {
  oak: 'grain', walnut: 'grain', 'fluted-plaster': 'flutes', travertine: 'stone', linen: 'weave', concrete: 'speckle',
  carpet: 'pile', hall: 'hallpile', leather: 'weave',
}

const cache = new Map<Pattern, THREE.Texture>()

/** A small greyscale pattern used as both colour map (multiplied by the base colour) and bump map. */
function patternTexture(p: Pattern): THREE.Texture | null {
  if (p === 'none' || typeof document === 'undefined') return null
  const hit = cache.get(p)
  if (hit) return hit
  const size = 512
  const cv = document.createElement('canvas')
  cv.width = cv.height = size
  const g = cv.getContext('2d')
  if (!g) return null
  g.fillStyle = 'rgb(255,255,255)'
  g.fillRect(0, 0, size, size)
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  if (p === 'grain') {
    // Long, slightly wavy grain lines with a few darker figure bands, like crown-cut veneer.
    for (let i = 0; i < 160; i++) {
      const y = rnd() * size
      g.strokeStyle = `rgba(60,35,10,${0.03 + rnd() * 0.08})`
      g.lineWidth = 0.6 + rnd() * 2.4
      g.beginPath()
      g.moveTo(0, y)
      const k = 20 + rnd() * 50, a = 1 + rnd() * 4
      for (let x = 0; x <= size; x += 8) g.lineTo(x, y + Math.sin(x / k + i) * a)
      g.stroke()
    }
    for (let i = 0; i < 6; i++) {
      g.fillStyle = `rgba(80,45,15,${0.03 + rnd() * 0.04})`
      g.fillRect(0, rnd() * size, size, 6 + rnd() * 24)
    }
  } else if (p === 'flutes') {
    const n = 24
    for (let i = 0; i < n; i++) {
      const x0 = (i * size) / n, w = size / n
      const grad = g.createLinearGradient(x0, 0, x0 + w, 0)
      grad.addColorStop(0, 'rgba(0,0,0,0.22)')
      grad.addColorStop(0.3, 'rgba(0,0,0,0)')
      grad.addColorStop(0.75, 'rgba(0,0,0,0.04)')
      grad.addColorStop(1, 'rgba(0,0,0,0.26)')
      g.fillStyle = grad
      g.fillRect(x0, 0, w, size)
    }
  } else if (p === 'stone') {
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(110,85,50,${0.03 + rnd() * 0.06})`
      g.fillRect(0, rnd() * size, size, 1 + rnd() * 7)
    }
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(70,55,30,${rnd() * 0.14})`
      g.beginPath()
      g.ellipse(rnd() * size, rnd() * size, 1 + rnd() * 5, 0.6 + rnd() * 1.4, 0, 0, Math.PI * 2)
      g.fill()
    }
  } else if (p === 'weave') {
    for (let i = 0; i < size; i += 3) {
      g.fillStyle = `rgba(0,0,0,${0.03 + rnd() * 0.05})`
      g.fillRect(i, 0, 1, size)
      g.fillRect(0, i, size, 1)
    }
  } else if (p === 'speckle' || p === 'pile' || p === 'hallpile') {
    // Needle-punch carpet: dense fine noise with a faint mottle.
    const n = p === 'speckle' ? 2500 : 16000
    for (let i = 0; i < (p === 'hallpile' ? 0 : 30); i++) {
      g.fillStyle = `rgba(0,0,0,${rnd() * 0.05})`
      g.beginPath()
      g.arc(rnd() * size, rnd() * size, 20 + rnd() * 60, 0, Math.PI * 2)
      g.fill()
    }
    for (let i = 0; i < n; i++) {
      const light = rnd() > 0.55
      g.fillStyle = light ? `rgba(255,255,255,${rnd() * 0.35})` : `rgba(0,0,0,${rnd() * (p === 'hallpile' ? 0.12 : 0.25)})`
      g.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 1.5, 1 + rnd() * 1.5)
    }
  }
  const t = new THREE.CanvasTexture(cv)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  cache.set(p, t)
  return t
}

const FEEL: Partial<Record<Finish, { roughness: number; metalness?: number; bump?: number }>> = {
  oak: { roughness: 0.62, bump: 0.6 }, walnut: { roughness: 0.55, bump: 0.6 }, travertine: { roughness: 0.5, bump: 0.8 },
  'white-plaster': { roughness: 0.92 }, plaster: { roughness: 0.92 }, 'fluted-plaster': { roughness: 0.88, bump: 3 },
  linen: { roughness: 0.96, bump: 0.8 }, concrete: { roughness: 0.85, bump: 0.6 }, brass: { roughness: 0.3, metalness: 0.9 },
  'matte-black': { roughness: 0.7 }, leaf: { roughness: 0.75 }, hall: { roughness: 0.95, bump: 0.6 }, brand: { roughness: 0.55 },
  'shell-white': { roughness: 0.55 }, shell: { roughness: 0.55 }, carpet: { roughness: 1, bump: 1.4 },
  aluminium: { roughness: 0.32, metalness: 0.35 }, chrome: { roughness: 0.15, metalness: 1 }, leather: { roughness: 0.55, bump: 0.3 },
  fridge: { roughness: 0.4, metalness: 0.4 }, board: { roughness: 0.9 },
}

/**
 * A material for a finish. `repeat` is how many pattern tiles fit (≈ metres), so wood grain and
 * flutes keep their scale on big and small surfaces.
 */
export function makeMaterial(finish: Finish, opts: { repeat?: [number, number]; brand?: string } = {}): THREE.MeshStandardMaterial {
  if (finish === 'glass') {
    return new THREE.MeshPhysicalMaterial({
      color: themeColour('mat-glass'), roughness: 0.04, metalness: 0, transparent: true, opacity: 0.18, depthWrite: false,
      clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.6,
    })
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
  const m = new THREE.MeshStandardMaterial({ color, map, roughness: feel.roughness, metalness: feel.metalness ?? 0 })
  if (map && feel.bump) {
    m.bumpMap = map
    m.bumpScale = feel.bump
  }
  return m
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
