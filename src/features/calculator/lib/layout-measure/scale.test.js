import { describe, it, expect } from 'vitest'
import {
  computeScale, toStickers, readingOrder, paramsFromSensitivity, buildMeasuredBoxes, sameBox,
  NO_PACK_SIZE_NOTE,
} from './scale'

describe('paramsFromSensitivity', () => {
  it('пороги как в прототипе', () => {
    const p = paramsFromSensitivity(50, 0.25, 0)
    expect(p).toMatchObject({ whiteT: 232, mergePx: 0, closePx: 0 })
    expect(p.thr).toBeCloseTo(18, 6)
    expect(p.openPx).toBeCloseTo(4.8, 6)
    expect(paramsFromSensitivity(0, 0.5, 1).whiteT).toBe(250)
    expect(paramsFromSensitivity(100, 0.5, 1)).toMatchObject({ whiteT: 214, thr: 6, mergePx: 2 })
    expect(paramsFromSensitivity(100, 0.5, 1).openPx).toBeCloseTo(2.4, 6)
  })
  it('чувствительность вне 0–100 зажимается', () => {
    expect(paramsFromSensitivity(500, 1).whiteT).toBe(214)
    expect(paramsFromSensitivity(-5, 1).whiteT).toBe(250)
  })
})

describe('computeScale — картинки', () => {
  const pack = { x: 0, y: 0, w: 600, h: 400 }

  it('без размера пака — сообщение и без масштаба', () => {
    const s = computeScale({ pack, imageW: 600, imageH: 400, packWmm: 0, packHmm: 0, mmPerPx: null })
    expect(s.ok).toBe(false)
    expect(s.note).toBe(NO_PACK_SIZE_NOTE)
  })

  it('пропорции совпадают — масштаб по обеим осям, без сообщений', () => {
    const s = computeScale({ pack, imageW: 600, imageH: 400, packWmm: 150, packHmm: 100, mmPerPx: null })
    expect(s).toMatchObject({ ok: true, sx: 0.25, sy: 0.25, note: '', fit: null, rotated: false })
  })

  it('макет повёрнут — стороны пака переставлены с сообщением', () => {
    const s = computeScale({ pack, imageW: 600, imageH: 400, packWmm: 100, packHmm: 150, mmPerPx: null })
    expect(s.rotated).toBe(true)
    expect(s.sx).toBeCloseTo(0.25, 6)
    expect(s.sy).toBeCloseTo(0.25, 6)
    expect(s.fit).toBeNull()
    expect(s.note).toContain('стороны пака переставлены: 150 × 100 мм')
  })

  it('расхождение пропорций > 4 % — предупреждение, единый масштаб по ширине и fit', () => {
    // макет 600×400 (3:2), пак 150×110 — расхождение ~9 %
    const s = computeScale({ pack, imageW: 600, imageH: 400, packWmm: 150, packHmm: 110, mmPerPx: null })
    expect(s.ok).toBe(true)
    expect(s.sx).toBeCloseTo(0.25, 6)
    expect(s.sy).toBe(s.sx)
    expect(s.fit).toEqual({ w: 150, h: 100 })
    expect(s.note).toContain('Пропорции макета не совпадают')
  })

  it('расхождение до 4 % — без предупреждения', () => {
    const s = computeScale({ pack, imageW: 600, imageH: 400, packWmm: 150, packHmm: 103, mmPerPx: null })
    expect(s.fit).toBeNull()
    expect(s.sy).toBeCloseTo(103 / 400, 6)
  })

  it('повёрнут и с расхождением — fit по текущей ширине пака', () => {
    // макет 600×400 альбомный, пак 100×160 книжный: повёрнут, 160/100=1,6 vs 1,5
    const s = computeScale({ pack, imageW: 600, imageH: 400, packWmm: 100, packHmm: 160, mmPerPx: null })
    expect(s.rotated).toBe(true)
    expect(s.fit).toEqual({ w: 100, h: 150 })
  })

  it('масштаб считается по области пака, а не по всей картинке', () => {
    const s = computeScale({ pack: { x: 50, y: 50, w: 600, h: 400 }, imageW: 700, imageH: 500, packWmm: 150, packHmm: 100, mmPerPx: null })
    expect(s.sx).toBeCloseTo(0.25, 6)
  })
})

describe('computeScale — PDF', () => {
  const k = 25.4 / 72
  // страница A5 148×210 мм отрисована так, что 1 px = 0,15 мм
  const mmPerPx = 0.15
  const pack = { x: 0, y: 0, w: Math.round(148 / mmPerPx), h: Math.round(210 / mmPerPx) }

  it('натуральная величина: совпадает с паком в пределах 3 мм — справка, без fit', () => {
    const s = computeScale({ pack, imageW: pack.w, imageH: pack.h, packWmm: 148, packHmm: 210, mmPerPx })
    expect(s).toMatchObject({ ok: true, sx: mmPerPx, sy: mmPerPx, info: true, fit: null })
    expect(s.note).toContain('масштабе PDF')
  })

  it('повёрнутый пак тоже считается совпадением', () => {
    const s = computeScale({ pack, imageW: pack.w, imageH: pack.h, packWmm: 210, packHmm: 148, mmPerPx })
    expect(s.fit).toBeNull()
  })

  it('страница отличается от пака больше чем на 3 мм — сообщение и fit', () => {
    const s = computeScale({ pack, imageW: pack.w, imageH: pack.h, packWmm: 105, packHmm: 148, mmPerPx, pages: 3 })
    expect(s.info).toBe(false)
    expect(s.fit).toEqual({ w: 148, h: 210 })
    expect(s.note).toContain('взята первая из 3 страниц')
    expect(s.note).toContain('В калькуляторе размер пака — 105 × 148 мм')
  })

  it('PDF без размера пака — масштаб есть, предлагаем размер страницы', () => {
    const s = computeScale({ pack, imageW: pack.w, imageH: pack.h, packWmm: 0, packHmm: 0, mmPerPx })
    expect(s.ok).toBe(true)
    expect(s.fit).toEqual({ w: 148, h: 210 })
  })

  it('коэффициент 72 pt/дюйм', () => {
    expect(k).toBeCloseTo(0.35278, 4)
  })
})

describe('toStickers', () => {
  it('мелкие рамки отбрасываются, вложенные — тоже; размер с поправкой и до 1 мм', () => {
    const boxes = [
      { x: 0, y: 0, w: 100, h: 60 }, // 25×15
      { x: 10, y: 10, w: 40, h: 20 }, // внутри первой
      { x: 200, y: 0, w: 30, h: 10 }, // 7,5×2,5 — мелочь
      { x: 300, y: 0, w: 40, h: 15 }, // 10×3,75 — меньшая сторона < 4
      { x: 400, y: 0, w: 33, h: 17 }, // 8,25×4,25 — подходит
    ]
    const list = toStickers(boxes, 0.25, 0.25, 0.5)
    expect(list.map((b) => [b.wMm, b.hMm])).toEqual([[26, 16], [9, 5]])
    expect(list.every((b) => b.on)).toBe(true)
  })

  it('отсев — по внешней рамке, размер — по внутренней', () => {
    const boxes = [{ x: 10, y: 10, w: 20, h: 12, outer: { x: 0, y: 0, w: 40, h: 32 } }]
    expect(toStickers(boxes, 0.25, 0.25, 0).map((b) => [b.wMm, b.hMm])).toEqual([[5, 3]])
  })
})

describe('readingOrder', () => {
  it('строками сверху вниз, в строке слева направо', () => {
    const list = [
      { id: 'b2', x: 300, y: 210, w: 100, h: 90 },
      { id: 'a3', x: 400, y: 8, w: 100, h: 100 },
      { id: 'a1', x: 10, y: 0, w: 100, h: 100 },
      { id: 'b1', x: 20, y: 200, w: 100, h: 100 },
      { id: 'a2', x: 200, y: 15, w: 100, h: 80 },
    ]
    expect(readingOrder(list).map((b) => b.id)).toEqual(['a1', 'a2', 'a3', 'b1', 'b2'])
    expect(list[0].id).toBe('b2') // исходный массив не меняется
  })
})

describe('buildMeasuredBoxes', () => {
  const boxes = [
    { x: 0, y: 0, w: 100, h: 100, outer: { x: 0, y: 0, w: 100, h: 100 } },
    { x: 200, y: 0, w: 100, h: 100, outer: { x: 200, y: 0, w: 100, h: 100 } },
  ]

  it('исключённые остаются в списке с on=false после пересчёта (сдвиг в пределах допуска)', () => {
    const list = buildMeasuredBoxes({ boxes, sx: 0.2, sy: 0.2, excluded: [{ x: 203, y: 2, w: 96, h: 104 }] })
    expect(list.map((b) => b.on)).toEqual([true, false])
  })

  it('ручные рамки добавляются, авто-рамки внутри ручной не дублируются', () => {
    const manual = [{ x: 190, y: -5, w: 120, h: 115 }, { x: 0, y: 300, w: 50, h: 40 }]
    const list = buildMeasuredBoxes({ boxes, sx: 0.2, sy: 0.2, manual })
    expect(list.map((b) => [b.wMm, b.hMm, !!b.manual])).toEqual([[20, 20, false], [24, 23, true], [10, 8, true]])
  })

  it('sameBox — допуск 6 px по положению и 12 px по размеру', () => {
    expect(sameBox({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 21, h: 21 })).toBe(true)
    expect(sameBox({ x: 0, y: 0, w: 10, h: 10 }, { x: 6, y: 0, w: 10, h: 10 })).toBe(false)
  })
})
