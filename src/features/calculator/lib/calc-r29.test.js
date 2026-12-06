import { describe, it, expect } from 'vitest'
import {
  calculate, optionDeltas, priceTiers, stickerCost, validateCalcSettings, setPath,
  normalizeSettings, costPerCm2, DEFAULT_CALC_SETTINGS, OPTION_KEYS,
} from './calc'
import {
  parseStickerList, sameSizeStickers, maxStickersOnSheet, summarizeStickers, formatStickerList,
} from './pack-stickers'

const S = DEFAULT_CALC_SETTINGS
const n = (k, w, h) => Array.from({ length: k }, () => [w, h])
const pack3d = (over = {}) => ({
  product: 'pack', filmGroup: 'white', widthMm: 105, heightMm: 148, views: [500],
  ...over, options: { resin3d: true, ...(over.options || {}) },
})

// ТЗ 03.12, «Контрольные расчёты»: себестоимость пака до копейки, цена до 0,1 ₽, тираж до рубля.
const K = [
  { n: 'К1', input: pack3d({ stickers: n(8, 30, 30) }), c: 91.23, p: 191.5, t: 95758 },
  { n: 'К2', input: pack3d({ views: [150], stickers: n(8, 30, 30) }), c: 91.23, p: 218.9, t: 32832 },
  { n: 'К3', input: pack3d({ stickers: [[41, 21], [26, 19], [34, 24]] }), c: 46.60, p: 97.8, t: 48913 },
  { n: 'К4', input: pack3d({ widthMm: 148, heightMm: 210, views: [1000], filmGroup: 'holo', stickers: n(12, 40, 40) }), c: 217.07, p: 421.9, t: 421949 },
  { n: 'К5', input: pack3d({ views: [150, 150], stickers: n(6, 25, 25), options: { urgent: true, bag: true } }), c: 64.82, p: 190.2, t: 58058 },
  { n: 'К6', input: pack3d({ views: [100], stickers: n(1, 20, 20) }), c: 30.18, p: 75.7, t: 7575 },
  { n: 'К7', input: pack3d({ views: [2000], stickers: n(16, 30, 30), options: { partner: true, lamination: true } }), c: 162.26, p: 219.1, t: 438107 },
]

describe('R29 — контрольные расчёты 3D-стикерпака со стикерами', () => {
  for (const k of K) {
    it(`${k.n} → ${k.p} ₽/шт, ${k.t} ₽`, () => {
      const r = calculate(k.input, S)
      expect(r.perSticker).toBe(true)
      expect(Math.round(r.costPerUnit * 100) / 100).toBe(k.c)
      expect(r.pricePerUnitRounded).toBe(k.p)
      expect(r.totalRounded).toBe(k.t)
    })
  }
})

describe('R29 — расчёты, которые не должны измениться', () => {
  it('стикерпак без 3D, передано 8 стикеров → 30,0 / 15 022', () => {
    const r = calculate({ product: 'pack', filmGroup: 'white', widthMm: 105, heightMm: 148, views: [500], options: {}, stickers: n(8, 30, 30) }, S)
    expect(r.perSticker).toBe(false)
    expect(r.pricePerUnitRounded).toBe(30.0)
    expect(r.totalRounded).toBe(15022)
  })
  it('3D-стикер 50×50, 300 шт → 56,7 / 17 017 (stickers игнорируется)', () => {
    const r = calculate({ product: 'sticker', filmGroup: 'white', widthMm: 50, heightMm: 50, views: [300], options: { resin3d: true }, stickers: n(8, 30, 30) }, S)
    expect(r.perSticker).toBe(false)
    expect(r.pricePerUnitRounded).toBe(56.7)
    expect(r.totalRounded).toBe(17017)
  })
  it('стикер вырубной, поштучная резка 50×50, 300 шт → 6,8 / 2 030', () => {
    const r = calculate({ product: 'sticker', filmGroup: 'white', widthMm: 50, heightMm: 50, views: [300], options: { cut: true }, stickers: n(8, 30, 30) }, S)
    expect(r.pricePerUnitRounded).toBe(6.8)
    expect(r.totalRounded).toBe(2030)
  })
  it('3D-стикерпак без stickers — старая формула (180,8 / 27 123)', () => {
    for (const stickers of [undefined, null, []]) {
      const r = calculate({ ...pack3d({ views: [150] }), stickers }, S)
      expect(r.perSticker).toBe(false)
      expect(r.pricePerUnitRounded).toBe(180.8)
      expect(r.totalRounded).toBe(27123)
      expect(r.input.stickers).toBeNull()
    }
  })
  it('битые пары отбрасываются; пустой после фильтра список = старая формула', () => {
    const r = calculate({ ...pack3d({ views: [150] }), stickers: [[0, 10], ['x', 5], [10]] }, S)
    expect(r.perSticker).toBe(false)
    expect(r.totalRounded).toBe(27123)
  })
})

describe('R29 — g(s) и разбивка', () => {
  it('точки ТЗ: 20/25/30/40 мм → 5,32 / 6,66 / 8,30 / 13,69 ₽', () => {
    expect(stickerCost(4, S)).toBeCloseTo(5.32, 2)
    expect(stickerCost(6.25, S)).toBeCloseTo(6.66, 2)
    expect(stickerCost(9, S)).toBeCloseTo(8.296, 3)
    expect(stickerCost(16, S)).toBeCloseTo(13.686, 3)
    expect(stickerCost(0, S)).toBe(0)
  })
  it('лист без смолы и заливки: 0,16 ₽/см²; поля результата', () => {
    const r = calculate(pack3d({ stickers: n(8, 30, 30) }), S)
    expect(r.costPerCm2).toBeCloseTo(0.16, 9)
    expect(r.costBreakdown.map((i) => i.key)).not.toContain('resin')
    expect(r.costBreakdown.map((i) => i.key)).not.toContain('labor_pour')
    expect(r.sheetCost).toBeCloseTo(24.864, 6)
    expect(r.stickers).toHaveLength(8)
    expect(r.stickersArea).toBeCloseTo(72, 6)
    expect(r.stickersCost).toBeCloseTo(66.368, 6)
    expect(r.coverage).toBeCloseTo(72 / 155.4, 9)
    expect(r.input.stickers).toEqual(n(8, 30, 30))
  })
  it('costPerCm2 без perSticker не меняется (0,485 у 3D-пака)', () => {
    expect(costPerCm2({ product: 'pack', filmGroup: 'white', resin3d: true }, S).total).toBeCloseTo(0.485, 9)
  })
  it('NFC идёт в себестоимость поверх листа и стикеров', () => {
    const a = calculate(pack3d({ stickers: n(8, 30, 30) }), S)
    const b = calculate(pack3d({ stickers: n(8, 30, 30), nfcPrice: 7, options: { nfc: true } }), S)
    expect(b.costPerUnit - a.costPerUnit).toBeCloseTo(7, 9)
  })
  it('ставки из настроек меняют цену', () => {
    const s2 = setPath(normalizeSettings(S), 'pack_stickers.big_rate', 1)
    expect(calculate(pack3d({ stickers: n(8, 30, 30) }), s2).costPerUnit)
      .toBeGreaterThan(calculate(pack3d({ stickers: n(8, 30, 30) }), S).costPerUnit)
  })
  it('normalizeSettings подставляет pack_stickers по умолчанию', () => {
    expect(normalizeSettings({}).pack_stickers).toEqual({ small_fix: 2.94, small_rate: 0.595, big_fix: 1.366, big_rate: 0.77 })
    expect(normalizeSettings({ pack_stickers: { big_fix: 2 } }).pack_stickers.big_fix).toBe(2)
  })
})

describe('R29 — таблица тиражей и чипы опций учитывают стикеры', () => {
  const input = pack3d({ stickers: n(8, 30, 30) })
  it('priceTiers считает по стикерам', () => {
    const row = priceTiers(input, S).find((t) => t.from === 500)
    expect(Math.round(row.total)).toBe(95758)
    expect(row.current).toBe(true)
  })
  it('optionDeltas: дельты считаются со стикерами', () => {
    const d = optionDeltas(input, S)
    const urgentOn = calculate({ ...input, options: { ...input.options, urgent: true } }, S).total
    expect(d.urgent).toBeCloseTo(urgentOn - calculate(input, S).total, 6)
    expect(Object.keys(d)).toEqual(OPTION_KEYS)
  })
})

describe('R29 — валидация ставок стикера', () => {
  const base = normalizeSettings(S)
  it('три знака разрешены, четыре — нет, отрицательные — нет', () => {
    expect(validateCalcSettings(setPath(base, 'pack_stickers.big_fix', 1.366))['pack_stickers.big_fix']).toBeUndefined()
    expect(validateCalcSettings(setPath(base, 'pack_stickers.big_fix', 1.3665))['pack_stickers.big_fix']).toMatch(/трёх знаков/)
    expect(validateCalcSettings(setPath(base, 'pack_stickers.small_rate', -1))['pack_stickers.small_rate']).toBe('Не меньше 0')
    expect(validateCalcSettings(setPath(base, 'pack_stickers.small_rate', ''))['pack_stickers.small_rate']).toBe('Введите число')
  })
  it('значения по умолчанию валидны', () => {
    expect(validateCalcSettings(base)).toEqual({})
  })
})

describe('R29 — pack-stickers', () => {
  it('parseStickerList: форматы строк из ТЗ', () => {
    const { stickers, invalidCount } = parseStickerList('1. 41 × 21\n26x19\n34*24\n41,5 х 21.25\n\nзаголовок\n2 × 600\n')
    expect(stickers).toEqual([[41, 21], [26, 19], [34, 24], [41.5, 21.3]])
    expect(invalidCount).toBe(1)
  })
  it('parseStickerList: номер строки не принимается за размер', () => {
    expect(parseStickerList('12. 30 × 30').stickers).toEqual([[30, 30]])
  })
  it('formatStickerList ↔ parseStickerList', () => {
    const list = [[41, 21], [26.5, 19]]
    expect(parseStickerList(formatStickerList(list)).stickers).toEqual(list)
  })
  it('sameSizeStickers / maxStickersOnSheet / summarizeStickers', () => {
    expect(sameSizeStickers(3, 30, 30)).toEqual(n(3, 30, 30))
    expect(sameSizeStickers(3, 2, 30)).toEqual([])
    expect(sameSizeStickers(0, 30, 30)).toEqual([])
    expect(maxStickersOnSheet(105, 148, 30, 30)).toBe(17)
    const sm = summarizeStickers(n(20, 30, 30), 105, 148)
    expect(sm.count).toBe(20)
    expect(sm.overflow).toBe(true)
  })
})
