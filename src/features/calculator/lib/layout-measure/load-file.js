// R29: чтение макета стикерпака в браузере (без запросов наружу).
// PNG / JPG / WebP — через createImageBitmap (запасной путь — <img>),
// PDF — первая страница через pdfjs-dist, загружаемый по требованию отдельным чанком.
// Большая сторона уменьшается до 1400 px: этого хватает для замера и укладывается в 1 с.

export const MAX_LAYOUT_BYTES = 20 * 1024 * 1024
export const MAX_LAYOUT_PX = 1400
export const LAYOUT_READ_ERROR = 'Не удалось прочитать файл. Подойдут PNG, JPG, WebP и PDF'
export const LAYOUT_TOO_LARGE = 'Файл больше 20 МБ. Уменьшите макет или сохраните его в PNG или JPG'
/** Для <input type="file" accept>. */
export const LAYOUT_ACCEPT = '.png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf'

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/pjpeg', 'image/webp'])
const IMAGE_EXT = /\.(png|jpe?g|webp)$/i
const PDF_EXT = /\.pdf$/i

/** Вид файла макета: 'image' | 'pdf' | null (не подходит). */
export function layoutFileKind(file) {
  if (!file) return null
  const type = String(file.type || '').toLowerCase()
  const name = String(file.name || '')
  if (type === 'application/pdf' || (!type && PDF_EXT.test(name)) || (type === 'application/octet-stream' && PDF_EXT.test(name))) return 'pdf'
  if (IMAGE_TYPES.has(type) || (!type && IMAGE_EXT.test(name)) || (type === 'application/octet-stream' && IMAGE_EXT.test(name))) return 'image'
  return null
}

/** Проверка файла до чтения. → null или текст ошибки для пользователя. */
export function validateLayoutFile(file) {
  if (!file) return LAYOUT_READ_ERROR
  if (file.size > MAX_LAYOUT_BYTES) return LAYOUT_TOO_LARGE
  if (!layoutFileKind(file)) return LAYOUT_READ_ERROR
  return null
}

function readError(cause, code = 'unreadable') {
  const err = new Error(LAYOUT_READ_ERROR)
  err.cause = cause
  err.code = code
  // Неподходящий файл — ожидаемая ситуация, в Sentry не отправляем.
  err.expected = code !== 'unreadable'
  return err
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

function get2d(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('canvas 2d context unavailable')
  return ctx
}

function decodeWithImg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const el = new Image()
    el.onload = () => resolve({ img: el, release: () => URL.revokeObjectURL(url) })
    el.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image decode failed')) }
    el.src = url
  })
}

async function imageToCanvas(file) {
  let img = null
  let release = () => {}
  if (typeof createImageBitmap === 'function') {
    try {
      img = await createImageBitmap(file)
      release = () => { if (typeof img.close === 'function') img.close() }
    } catch {
      img = null
    }
  }
  if (!img) ({ img, release } = await decodeWithImg(file))
  try {
    const iw = img.width || img.naturalWidth
    const ih = img.height || img.naturalHeight
    if (!(iw > 0 && ih > 0)) throw new Error('empty image')
    const scale = Math.min(1, MAX_LAYOUT_PX / Math.max(iw, ih))
    const canvas = makeCanvas(iw * scale, ih * scale)
    get2d(canvas).drawImage(img, 0, 0, canvas.width, canvas.height)
    return { canvas, mmPerPx: null, pageMm: null, pages: 1 }
  } finally {
    release()
  }
}

let pdfjsPromise = null
function loadPdfjs() {
  if (!pdfjsPromise) {
    // Legacy-сборка: современная требует свежих Math.sumPrecise / Promise.try,
    // которых нет в части телефонов и старых браузеров.
    pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs').then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString()
      return pdfjs
    }).catch((err) => {
      pdfjsPromise = null
      throw err
    })
  }
  return pdfjsPromise
}

async function pdfToCanvas(file) {
  const pdfjs = await loadPdfjs()
  const data = new Uint8Array(await file.arrayBuffer())
  const task = pdfjs.getDocument({
    data,
    isEvalSupported: false, // без eval (CSP script-src 'self')
    useWasm: false, // CSP без 'wasm-unsafe-eval'
    enableXfa: false,
    disableWorkerRendering: true, // рисуем в свой canvas в основном потоке
    stopAtErrors: false,
  })
  try {
    const doc = await task.promise
    const page = await doc.getPage(1)
    const v1 = page.getViewport({ scale: 1 })
    const scale = MAX_LAYOUT_PX / Math.max(v1.width, v1.height)
    const vp = page.getViewport({ scale })
    const canvas = makeCanvas(vp.width, vp.height)
    const ctx = get2d(canvas)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport: vp, background: '#ffffff' }).promise
    const k = 25.4 / 72 // мм в пункте PDF
    return { canvas, mmPerPx: k / scale, pageMm: [v1.width * k, v1.height * k], pages: doc.numPages }
  } finally {
    task.destroy().catch(() => {})
  }
}

/**
 * Прочитать макет. → { canvas, imageData, width, height, mmPerPx|null, pageMm|null, pages }
 * mmPerPx есть только у PDF (натуральная величина страницы).
 * Любая ошибка — Error(LAYOUT_READ_ERROR) с cause и code: 'too_large' | 'unsupported' | 'unreadable'
 * (expected=true у неподходящего файла).
 */
export async function loadLayoutFile(file) {
  const invalid = validateLayoutFile(file)
  if (invalid) throw readError(new Error(invalid), invalid === LAYOUT_TOO_LARGE ? 'too_large' : 'unsupported')
  try {
    const out = layoutFileKind(file) === 'pdf' ? await pdfToCanvas(file) : await imageToCanvas(file)
    const { canvas } = out
    const imageData = get2d(canvas).getImageData(0, 0, canvas.width, canvas.height)
    return { ...out, imageData, width: canvas.width, height: canvas.height }
  } catch (err) {
    throw readError(err)
  }
}
