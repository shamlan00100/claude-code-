/**
 * Venue drawings: turn an uploaded image or PDF into a PNG/JPEG blob plus its pixel size.
 * PDFs are rendered (first page) in the browser with pdf.js, loaded only when needed.
 */
export interface Drawing {
  blob: Blob
  width: number
  height: number
}

const MAX_SIDE = 4000

export async function readDrawing(file: File): Promise<Drawing> {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) return renderPdf(file)
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('unsupported')
  const size = await imageSize(file)
  return { blob: file, ...size }
}

function imageSize(blob: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight })
      URL.revokeObjectURL(url)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('unreadable'))
    }
    img.src = url
  })
}

async function renderPdf(file: File): Promise<Drawing> {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
  const page = await doc.getPage(1)
  const base = page.getViewport({ scale: 1 })
  const scale = Math.min(4, MAX_SIDE / Math.max(base.width, base.height))
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await page.render({ canvas, viewport }).promise
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('render'))), 'image/png'))
  await doc.destroy()
  return { blob, width: canvas.width, height: canvas.height }
}
