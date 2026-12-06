import { describe, it, expect } from 'vitest'
import { detect } from './detect'
import { paramsFromSensitivity, computeScale, toStickers, readingOrder } from './scale'
import { makeImage, drawBoundaryCase, COLORS } from './synthetic-image'

// Масштаб синтетики: 0,25 мм на пиксель (пак 150×100 мм = 600×400 px).
const MM_PER_PX = 0.25
const opts = (extra = {}) => ({ mode: 'auto', ...paramsFromSensitivity(50, MM_PER_PX, 0), ...extra })

/** Полный конвейер как в компоненте: detect → масштаб → стикеры в мм в порядке чтения. */
function measure(img, packWmm, packHmm, extra = {}) {
  const res = detect(img.data, img.w, img.h, opts(extra))
  const scale = computeScale({ pack: res.pack, imageW: img.w, imageH: img.h, packWmm, packHmm, mmPerPx: null })
  const stickers = readingOrder(toStickers(res.boxes, scale.sx, scale.sy, 0))
  return { res, scale, stickers, sizes: stickers.map((s) => [s.wMm, s.hMm]) }
}

const sorted = (boxes) => [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)

describe('detect — цветной фон, белая обводка', () => {
  it('находит стикеры в белой обводке, размер — по краю обводки', () => {
    const img = makeImage(600, 400, COLORS.blue)
    const spots = [[40, 40, 120, 100], [220, 40, 160, 100], [420, 40, 120, 140], [40, 240, 200, 120], [300, 240, 80, 80]]
    for (const [x, y, w, h] of spots) drawBoundaryCase(img, 'outline-only', x, y, w, h)
    const { res, sizes } = measure(img, 150, 100)
    expect(res.regime).toBe('white')
    expect(res.pack).toEqual({ x: 0, y: 0, w: 600, h: 400 })
    expect(sizes).toEqual([[30, 25], [40, 25], [30, 35], [50, 30], [20, 20]])
  })

  it('белые поля вокруг пака: область пака — цветной прямоугольник, не вся картинка', () => {
    const img = makeImage(700, 500, COLORS.white)
    img.fillRect(50, 50, 600, 400, COLORS.blue)
    drawBoundaryCase(img, 'outline-only', 100, 100, 160, 120)
    drawBoundaryCase(img, 'outline-only', 400, 250, 120, 120)
    const { res, scale, sizes } = measure(img, 150, 100)
    expect(res.regime).toBe('white')
    expect(res.pack).toEqual({ x: 50, y: 50, w: 600, h: 400 })
    expect(scale.sx).toBeCloseTo(0.25, 6)
    expect(sizes).toEqual([[40, 30], [30, 30]])
  })

  it('мелочь не считается стикером: тонкие блики, точки, надписи', () => {
    const img = makeImage(600, 400, COLORS.blue)
    drawBoundaryCase(img, 'outline-only', 200, 120, 160, 120)
    img.fillRect(30, 30, 220, 3, COLORS.white) // блик-линия
    img.fillRect(30, 360, 3, 30, COLORS.white)
    for (let i = 0; i < 10; i++) img.fillRect(420 + i * 12, 40, 5, 5, COLORS.white) // точки
    for (let i = 0; i < 6; i++) img.fillRect(420 + i * 10, 330, 6, 14, COLORS.white) // «буквы» 1,5×3,5 мм
    const { sizes } = measure(img, 150, 100)
    expect(sizes).toEqual([[40, 30]])
  })

  it('пустой фон — стикеров нет', () => {
    const img = makeImage(300, 200, COLORS.blue)
    const res = detect(img.data, img.w, img.h, opts())
    expect(res.boxes).toEqual([])
  })
})

describe('detect — светлый фон, контуры реза', () => {
  function contourSheet() {
    const img = makeImage(600, 400, COLORS.white)
    drawBoundaryCase(img, 'cut-only', 40, 40, 160, 120, { art: COLORS.green })
    drawBoundaryCase(img, 'cut-only', 240, 40, 120, 120, { art: COLORS.blue })
    drawBoundaryCase(img, 'cut-only', 400, 60, 160, 80, { art: COLORS.red })
    return img
  }

  it('замер по контуру: размер по линии реза', () => {
    const { res, sizes } = measure(contourSheet(), 150, 100)
    expect(res.regime).toBe('contour')
    expect(sizes).toEqual([[40, 30], [30, 30], [40, 20]])
  })

  it('тёмный подвал у нижнего края — не стикер', () => {
    const img = contourSheet()
    img.fillRect(0, 350, 600, 50, COLORS.dark)
    img.fillRect(250, 365, 100, 20, COLORS.yellow) // логотип в подвале
    const { res, sizes } = measure(img, 150, 100)
    expect(res.regime).toBe('contour')
    expect(sizes).toEqual([[40, 30], [30, 30], [40, 20]])
  })

  it('надписи и линии на светлом фоне отбрасываются', () => {
    const img = contourSheet()
    img.fillRect(40, 220, 300, 2, COLORS.dark) // линия
    for (let i = 0; i < 8; i++) img.fillRect(40 + i * 14, 260, 2, 16, COLORS.dark) // «текст»
    img.strokeRect(400, 250, 20, 12, COLORS.dark, 1) // крошечный замкнутый значок 5×3 мм
    const { sizes } = measure(img, 150, 100)
    expect(sizes).toEqual([[40, 30], [30, 30], [40, 20]])
  })
})

describe('detect — внутренняя граница (5 случаев ТЗ)', () => {
  const CASES = [
    ['outline-cut-inside', 'белая обводка, линия реза внутри обводки → по линии реза'],
    ['two-cuts', 'две линии реза → по внутренней'],
    ['outline-cut-outside', 'белая обводка, линия реза снаружи → по краю обводки'],
    ['outline-only', 'только белая обводка → по краю обводки'],
    ['cut-only', 'только одна линия реза → по ней'],
  ]

  for (const [kind, title] of CASES) {
    it(`цветной фон: ${title}`, () => {
      const img = makeImage(400, 300, COLORS.blue)
      const expected = drawBoundaryCase(img, kind, 100, 80, 160, 120)
      const res = detect(img.data, img.w, img.h, opts())
      expect(res.regime).toBe('white')
      expect(res.boxes).toHaveLength(1)
      const [b] = res.boxes
      expect({ x: b.x, y: b.y, w: b.w, h: b.h }).toEqual(expected)
      // внешняя рамка — весь стикер
      expect(b.outer).toEqual({ x: 100, y: 80, w: 160, h: 120 })
    })
  }

  it('светлый фон: две линии реза → по внутренней', () => {
    const img = makeImage(400, 300, COLORS.white)
    const expected = drawBoundaryCase(img, 'two-cuts', 100, 80, 160, 120)
    const res = detect(img.data, img.w, img.h, opts())
    expect(res.regime).toBe('contour')
    expect(res.boxes).toHaveLength(1)
    const [b] = res.boxes
    expect({ x: b.x, y: b.y, w: b.w, h: b.h }).toEqual(expected)
  })

  it('светлый фон: одна линия реза → по линии (без расширения на 1 px)', () => {
    const img = makeImage(400, 300, COLORS.white)
    const expected = drawBoundaryCase(img, 'cut-only', 100, 80, 160, 120)
    const res = detect(img.data, img.w, img.h, opts())
    const [b] = res.boxes
    expect({ x: b.x, y: b.y, w: b.w, h: b.h }).toEqual(expected)
  })

  it('внутренняя линия охватывает меньше 60 % — берётся внешняя граница', () => {
    const img = makeImage(400, 300, COLORS.blue)
    img.fillRect(100, 80, 160, 120, COLORS.white)
    img.strokeRect(150, 115, 60, 50, COLORS.magenta, 2) // маленький замкнутый контур внутри
    img.fillRect(160, 125, 40, 30, COLORS.red)
    const res = detect(img.data, img.w, img.h, opts())
    expect(res.boxes).toHaveLength(1)
    const [b] = res.boxes
    expect({ x: b.x, y: b.y, w: b.w, h: b.h }).toEqual({ x: 100, y: 80, w: 160, h: 120 })
  })

  it('несколько стикеров разных случаев на одном паке считаются все', () => {
    const img = makeImage(800, 400, COLORS.blue)
    const kinds = ['outline-cut-inside', 'two-cuts', 'outline-cut-outside', 'outline-only', 'cut-only']
    const expected = kinds.map((k, i) => drawBoundaryCase(img, k, 20 + i * 155, 60 + (i % 2) * 150, 140, 120))
    const res = detect(img.data, img.w, img.h, opts())
    expect(res.regime).toBe('white')
    const got = sorted(res.boxes).map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h }))
    expect(got).toEqual(sorted(expected))
  })
})

describe('detect — скорость', () => {
  function bigSheet(bg) {
    const img = makeImage(1400, 1000, bg)
    const kinds = ['outline-cut-inside', 'two-cuts', 'outline-cut-outside', 'outline-only', 'cut-only']
    let i = 0
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 6; col++) {
        drawBoundaryCase(img, kinds[i++ % kinds.length], 30 + col * 228, 30 + row * 240, 200, 210)
      }
    }
    return img
  }

  it('макет 1400×1000 замеряется быстрее 1 с (цветной фон и светлый фон)', () => {
    for (const bg of [COLORS.blue, COLORS.white]) {
      const img = bigSheet(bg)
      const o = { mode: 'auto', ...paramsFromSensitivity(50, 210 / 1400, 0) }
      detect(img.data, img.w, img.h, o) // прогрев JIT
      const t0 = performance.now()
      const res = detect(img.data, img.w, img.h, o)
      const ms = performance.now() - t0
      console.info(`[perf] detect 1400×1000 ${bg === COLORS.blue ? 'white' : 'contour'}: ${ms.toFixed(0)} мс`)
      expect(res.boxes).toHaveLength(24)
      // В CI бывает медленнее — порог с запасом; бюджет 1 с проверяется на прогретом запуске.
      expect(ms).toBeLessThan(process.env.CI ? 3000 : 1000)
    }
  })
})
