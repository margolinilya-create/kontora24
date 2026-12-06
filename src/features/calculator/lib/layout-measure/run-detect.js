// R29: запуск detect() в worker с синхронным запасным путём (jsdom, старые браузеры,
// worker не загрузился). Один worker на всё приложение, запросы различаются по id.

import { detect } from './detect'

let worker = null
let workerBroken = false
let seq = 0
const pending = new Map()

function runSync(data, width, height, opts) {
  return detect(data, width, height, opts)
}

function failWorker() {
  workerBroken = true
  if (worker) {
    try { worker.terminate() } catch { /* уже остановлен */ }
  }
  worker = null
  // Незавершённые запросы досчитываем в основном потоке — пользователь не теряет замер.
  const waiting = [...pending.values()]
  pending.clear()
  for (const p of waiting) {
    try { p.resolve(runSync(...p.args)) } catch (err) { p.reject(err) }
  }
}

function getWorker() {
  if (workerBroken || typeof Worker === 'undefined') return null
  if (worker) return worker
  try {
    worker = new Worker(new URL('./measure.worker.js', import.meta.url), { type: 'module' })
  } catch {
    workerBroken = true
    worker = null
    return null
  }
  worker.onmessage = (event) => {
    const { id, result, error } = event.data || {}
    const p = pending.get(id)
    if (!p) return
    pending.delete(id)
    if (error) p.reject(new Error(error))
    else p.resolve(result)
  }
  worker.onerror = (event) => {
    if (event && typeof event.preventDefault === 'function') event.preventDefault()
    failWorker()
  }
  worker.onmessageerror = () => failWorker()
  return worker
}

/**
 * Найти стикеры на изображении. imageData — ImageData или RGBA-массив.
 * → Promise<{ regime, boxes, pack }> (см. detect.js). Исходные пиксели не меняются:
 * в worker уходит копия буфера (transfer).
 */
export function runDetect(imageData, width, height, opts) {
  const data = imageData && imageData.data ? imageData.data : imageData
  const w = getWorker()
  if (!w) {
    return new Promise((resolve, reject) => {
      try { resolve(runSync(data, width, height, opts)) } catch (err) { reject(err) }
    })
  }
  return new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject, args: [data, width, height, opts] })
    try {
      const copy = data.slice()
      w.postMessage({ id, buffer: copy.buffer, width, height, opts }, [copy.buffer])
    } catch {
      pending.delete(id)
      try { resolve(runSync(data, width, height, opts)) } catch (err) { reject(err) }
    }
  })
}
