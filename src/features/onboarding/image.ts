/**
 * Logo and photo helpers. The pixel work is pure (RGBA arrays) so it is tested without a canvas;
 * the browser glue at the bottom loads files into a canvas and back.
 */

export type Pixels = { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }

const dist = (d: Uint8ClampedArray, i: number, c: [number, number, number]) =>
  Math.hypot(d[i]! - c[0], d[i + 1]! - c[1], d[i + 2]! - c[2])

/** True when more than 1% of pixels are see-through: the file already has a transparent background. */
export function hasTransparency({ data }: Pixels): boolean {
  let n = 0
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) n++
  return n > data.length / 4 / 100
}

/** The colour around the edge: per-channel median of the border pixels. */
export function borderColour({ data, width, height }: Pixels): [number, number, number] {
  const rs: number[] = [], gs: number[] = [], bs: number[] = []
  const push = (x: number, y: number) => {
    const i = (y * width + x) * 4
    rs.push(data[i]!); gs.push(data[i + 1]!); bs.push(data[i + 2]!)
  }
  for (let x = 0; x < width; x++) { push(x, 0); push(x, height - 1) }
  for (let y = 1; y < height - 1; y++) { push(0, y); push(width - 1, y) }
  const med = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1]!
  return [med(rs), med(gs), med(bs)]
}

/**
 * Removes a plain background: flood-fills from the edges through pixels close to the border colour
 * and makes them transparent, with a soft edge. Shapes inside the logo keep their colour.
 * Returns a new array; `uniform` says how much of the border matched (low means a busy background).
 */
export function removeBackground(px: Pixels, tolerance = 42): { pixels: Pixels; uniform: number } {
  const { data, width, height } = px
  const out = new Uint8ClampedArray(data) as Uint8ClampedArray<ArrayBuffer>
  const bg = borderColour(px)
  const seen = new Uint8Array(width * height)
  const queue = new Int32Array(width * height)
  let head = 0, tail = 0, borderHits = 0, borderTotal = 0
  const tryPush = (p: number, fromBorder: boolean) => {
    if (seen[p]) return
    const close = dist(data, p * 4, bg) <= tolerance && data[p * 4 + 3]! > 0
    if (fromBorder) { borderTotal++; if (close) borderHits++ }
    if (!close) return
    seen[p] = 1
    queue[tail++] = p
  }
  for (let x = 0; x < width; x++) { tryPush(x, true); tryPush((height - 1) * width + x, true) }
  for (let y = 1; y < height - 1; y++) { tryPush(y * width, true); tryPush(y * width + width - 1, true) }
  while (head < tail) {
    const p = queue[head++]!
    const x = p % width, y = (p / width) | 0
    if (x > 0) tryPush(p - 1, false)
    if (x < width - 1) tryPush(p + 1, false)
    if (y > 0) tryPush(p - width, false)
    if (y < height - 1) tryPush(p + width, false)
  }
  for (let p = 0; p < width * height; p++) {
    if (seen[p]) { out[p * 4 + 3] = 0; continue }
    // Soften pixels that touch the removed background, by how close they are to its colour.
    const x = p % width, y = (p / width) | 0
    const edge = (x > 0 && seen[p - 1]) || (x < width - 1 && seen[p + 1]) || (y > 0 && seen[p - width]) || (y < height - 1 && seen[p + width])
    if (edge) {
      const d = dist(data, p * 4, bg)
      const a = Math.min(1, Math.max(0, (d - tolerance) / (tolerance * 0.8)))
      out[p * 4 + 3] = Math.round(Math.min(data[p * 4 + 3]!, 255 * Math.max(a, 0.35)))
    }
  }
  return { pixels: { data: out, width, height }, uniform: borderTotal ? borderHits / borderTotal : 0 }
}

/** The box around visible pixels, with a little padding; null when nothing is visible. */
export function visibleBounds({ data, width, height }: Pixels, pad = 2): { x: number; y: number; w: number; h: number } | null {
  let x0 = width, y0 = height, x1 = -1, y1 = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! > 8) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return null
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad)
  x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad)
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

const toHex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`

/**
 * Up to `n` main colours of the visible pixels, most common first. Near-white is skipped (it is
 * usually paper, not brand), and colours closer than `minDistance` to one already picked are merged.
 */
export function dominantColours({ data }: Pixels, n = 3, minDistance = 64): string[] {
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 200) continue
    const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!
    if (r > 235 && g > 235 && b > 235) continue
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const k = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 }
    k.count++; k.r += r; k.g += g; k.b += b
    buckets.set(key, k)
  }
  const picked: [number, number, number][] = []
  for (const k of [...buckets.values()].sort((a, b) => b.count - a.count)) {
    const c: [number, number, number] = [Math.round(k.r / k.count), Math.round(k.g / k.count), Math.round(k.b / k.count)]
    if (picked.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) >= minDistance)) picked.push(c)
    if (picked.length === n) break
  }
  return picked.map(([r, g, b]) => toHex(r, g, b))
}

// ───────────────────────── Browser glue ─────────────────────────

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable image')) }
    img.src = url
  })
}

function draw(img: HTMLImageElement, max: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const w0 = img.naturalWidth || 512, h0 = img.naturalHeight || 512
  const scale = Math.min(1, max / Math.max(w0, h0))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w0 * scale))
  canvas.height = Math.max(1, Math.round(h0 * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('no canvas')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return { canvas, ctx }
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), type, quality))

export type PreparedLogo = {
  /** Transparent PNG for the fascia, or the SVG itself. */
  cutout: Blob
  /** The cut-out was made by removing a background; show the "may not be perfect" note. */
  auto: boolean
  /** Suggested brand colours from the logo. */
  colours: string[]
}

/** Prepares the fascia version of a logo upload: SVGs and transparent PNGs are kept; others get their background removed. */
export async function prepareLogo(file: File): Promise<PreparedLogo> {
  const img = await loadImage(file)
  const { canvas, ctx } = draw(img, 1600)
  const px: Pixels = { ...ctx.getImageData(0, 0, canvas.width, canvas.height), width: canvas.width, height: canvas.height }
  if (file.type === 'image/svg+xml') return { cutout: file, auto: false, colours: dominantColours(px) }
  let result = px
  let auto = false
  if (!hasTransparency(px)) {
    result = removeBackground(px).pixels
    auto = true
  }
  const box = visibleBounds(result) ?? { x: 0, y: 0, w: result.width, h: result.height }
  const out = document.createElement('canvas')
  out.width = box.w
  out.height = box.h
  const octx = out.getContext('2d')
  if (!octx) throw new Error('no canvas')
  const full = new ImageData(result.data, result.width, result.height)
  octx.putImageData(full, -box.x, -box.y)
  return { cutout: await toBlob(out, 'image/png'), auto, colours: dominantColours(result) }
}

/** Shrinks a photo to at most `max` px on its long side as a JPEG, so phone uploads stay quick. */
export async function shrinkPhoto(file: File, max = 1600): Promise<Blob> {
  if (file.type === 'image/svg+xml') return file
  const img = await loadImage(file)
  const { canvas } = draw(img, max)
  return toBlob(canvas, 'image/jpeg', 0.85)
}
