// R29: запуск detect() в worker с синхронным запасным путём (jsdom, старые браузеры,
// worker не загрузился). Один worker на всё приложение, запросы различаются по id.

import { detect } from './detect'
import { captureError } from '@/shared/lib/sentry'

let worker = null
let workerBroken = false
let seq = 0
const pending = new Map()
// R29 (ревью): в worker одновременно уходит не больше одной задачи. Пока она
// считается, копится только последний запрос — промежуточные (ползунок, ввод
// размера пака) отменяются ошибкой SUPERSEDED, иначе на телефоне очередь из
// десятка замеров по ~0,5 с держала бы «Ищем стикеры…» несколько секунд.
let inFlight = null
let queued = null

/** Ошибка отменённого (вытесненного более новым) запроса — показывать не нужно. */
export const SUPERSEDED = 'superseded'
const superseded = () => Object.assign(new Error('Замер заменён более новым'), { code: SUPERSEDED })
export const isSuperseded = (err) => err?.code === SUPERSEDED

function runSync(data, width, height, opts) {
  return detect(data, width, height, opts)
}

function failWorker(reason) {
  if (!workerBroken) {
    captureError(reason instanceof Error ? reason : new Error('Замер: worker недоступен, считаем в основном потоке'), {
      tags: { source: 'LayoutMeasure.worker' },
    })
  }
  workerBroken = true
  if (worker) {
    try { worker.terminate() } catch { /* уже остановлен */ }
  }
  worker = null
  // Незавершённые запросы досчитываем в основном потоке — пользователь не теряет замер.
  const waiting = [...pending.values()]
  if (queued) waiting.push(queued)
  pending.clear()
  inFlight = null
  queued = null
  for (const p of waiting) {
    try { p.resolve(runSync(...p.args)) } catch (err) { p.reject(err) }
  }
}

function getWorker() {
  if (workerBroken || typeof Worker === 'undefined') return null
  if (worker) return worker
  try {
    worker = new Worker(new URL('./measure.worker.js', import.meta.url), { type: 'module' })
  } catch (err) {
    failWorker(err)
    return null
  }
  worker.onmessage = (event) => {
    const { id, result, error } = event.data || {}
    const p = pending.get(id)
    if (!p) return
    pending.delete(id)
    if (inFlight === id) inFlight = null
    if (error) p.reject(new Error(error))
    else p.resolve(result)
    pump()
  }
  worker.onerror = (event) => {
    if (event && typeof event.preventDefault === 'function') event.preventDefault()
    failWorker(new Error(`Замер: ошибка worker${event?.message ? `: ${event.message}` : ''}`))
  }
  worker.onmessageerror = () => failWorker(new Error('Замер: worker не смог разобрать сообщение'))
  return worker
}

function post(job) {
  const w = getWorker()
  if (!w) {
    try { job.resolve(runSync(...job.args)) } catch (err) { job.reject(err) }
    return
  }
  pending.set(job.id, job)
  inFlight = job.id
  try {
    const [data, width, height, opts] = job.args
    const copy = data.slice()
    w.postMessage({ id: job.id, buffer: copy.buffer, width, height, opts }, [copy.buffer])
  } catch {
    pending.delete(job.id)
    inFlight = null
    try { job.resolve(runSync(...job.args)) } catch (err) { job.reject(err) }
  }
}

function pump() {
  if (inFlight != null || !queued) return
  const job = queued
  queued = null
  post(job)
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
    const job = { id: ++seq, resolve, reject, args: [data, width, height, opts] }
    if (queued) queued.reject(superseded())
    queued = job
    pump()
  })
}
