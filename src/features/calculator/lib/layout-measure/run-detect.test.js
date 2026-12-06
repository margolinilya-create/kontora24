import { describe, it, expect, vi, afterEach } from 'vitest'
import { detect } from './detect'
import { paramsFromSensitivity } from './scale'
import { makeImage, drawBoundaryCase, COLORS } from './synthetic-image'

function sample() {
  const img = makeImage(300, 200, COLORS.blue)
  drawBoundaryCase(img, 'outline-cut-inside', 40, 40, 120, 100)
  return img
}
const OPTS = { mode: 'auto', ...paramsFromSensitivity(50, 0.25, 0) }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('runDetect', () => {
  it('без Worker (jsdom) — синхронный запасной путь, результат как у detect', async () => {
    vi.stubGlobal('Worker', undefined)
    const { runDetect } = await import('./run-detect')
    const img = sample()
    const res = await runDetect({ data: img.data }, img.w, img.h, OPTS)
    expect(res).toEqual(detect(img.data, img.w, img.h, OPTS))
    expect(res.boxes).toHaveLength(1)
  })

  it('через worker: копия буфера уходит transfer-ом, исходные пиксели целы, worker один', async () => {
    const created = []
    class FakeWorker {
      constructor(url, options) {
        this.url = String(url)
        this.options = options
        created.push(this)
      }
      postMessage(msg, transfer) {
        this.lastTransfer = transfer
        const result = detect(new Uint8ClampedArray(msg.buffer), msg.width, msg.height, msg.opts)
        setTimeout(() => this.onmessage({ data: { id: msg.id, result } }), 0)
      }
      terminate() {}
    }
    vi.stubGlobal('Worker', FakeWorker)
    const { runDetect } = await import('./run-detect')
    const img = sample()
    const before = img.data.slice()
    const [a, b] = await Promise.all([
      runDetect({ data: img.data }, img.w, img.h, OPTS),
      runDetect({ data: img.data }, img.w, img.h, OPTS),
    ])
    expect(created).toHaveLength(1)
    expect(created[0].options).toEqual({ type: 'module' })
    expect(created[0].url).toContain('measure.worker')
    expect(created[0].lastTransfer[0]).not.toBe(img.data.buffer)
    expect(img.data).toEqual(before)
    expect(a.boxes).toHaveLength(1)
    expect(b).toEqual(a)
  })

  it('пока worker занят, копится только последний запрос; промежуточные отменяются', async () => {
    const posted = []
    class SlowWorker {
      postMessage(msg) {
        posted.push(msg.id)
        const result = detect(new Uint8ClampedArray(msg.buffer), msg.width, msg.height, msg.opts)
        setTimeout(() => this.onmessage({ data: { id: msg.id, result } }), 5)
      }
      terminate() {}
    }
    vi.stubGlobal('Worker', SlowWorker)
    const { runDetect, isSuperseded } = await import('./run-detect')
    const img = sample()
    const p1 = runDetect(img.data, img.w, img.h, OPTS)
    const p2 = runDetect(img.data, img.w, img.h, OPTS)
    const p3 = runDetect(img.data, img.w, img.h, OPTS)
    const [r1, r2, r3] = await Promise.allSettled([p1, p2, p3])
    expect(r1.status).toBe('fulfilled')
    expect(r2.status).toBe('rejected')
    expect(isSuperseded(r2.reason)).toBe(true)
    expect(r3.status).toBe('fulfilled')
    expect(posted).toHaveLength(2) // второй запрос в worker не ушёл
  })

  it('worker не загрузился — ожидающие запросы досчитываются синхронно', async () => {
    class BrokenWorker {
      postMessage() { setTimeout(() => this.onerror({ preventDefault() {} }), 0) }
      terminate() {}
    }
    vi.stubGlobal('Worker', BrokenWorker)
    const { runDetect } = await import('./run-detect')
    const img = sample()
    const res = await runDetect({ data: img.data }, img.w, img.h, OPTS)
    expect(res.boxes).toHaveLength(1)
    // следующий запрос уже без worker
    const again = await runDetect(img.data, img.w, img.h, OPTS)
    expect(again).toEqual(res)
  })

  it('ошибка внутри worker — промис отклоняется', async () => {
    class FailingWorker {
      postMessage(msg) { setTimeout(() => this.onmessage({ data: { id: msg.id, error: 'boom' } }), 0) }
      terminate() {}
    }
    vi.stubGlobal('Worker', FailingWorker)
    const { runDetect } = await import('./run-detect')
    const img = sample()
    await expect(runDetect(img.data, img.w, img.h, OPTS)).rejects.toThrow('boom')
  })
})
