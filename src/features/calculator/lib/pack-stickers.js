// R29 (ТЗ 03.12): ввод стикеров 3D-стикерпака — чистые функции без React.
// Размеры всегда в миллиметрах; площадь — в см² (как areaCm2 в calc.js).
import { areaCm2 } from './calc'

export const STICKER_MIN_MM = 3
export const STICKER_MAX_MM = 500
export const STICKERS_COUNT_MIN = 1
export const STICKERS_COUNT_MAX = 200
export const STICKER_DEFAULT_MM = 30

// «41 × 21», «1. 41 × 21», «41x21», «41*21», «41,5 х 21» (кириллическая «х» тоже).
const PAIR_RE = /(\d+(?:[.,]\d+)?)\s*[×xXхХ*]\s*(\d+(?:[.,]\d+)?)/
const NUM = (s) => Number(String(s).replace(',', '.'))
const step01 = (v) => Math.round(v * 10) / 10

export const isValidStickerSide = (v) => Number.isFinite(v) && v >= STICKER_MIN_MM && v <= STICKER_MAX_MM

/**
 * Список размеров: один стикер в строке. Строки без пары «Ш × В» пропускаются
 * молча (заголовки, пустые), пары вне 3–500 мм считаются в invalidCount.
 * @returns {{ stickers: Array<[number, number]>, invalidCount: number }}
 */
export function parseStickerList(text) {
  const stickers = []
  let invalidCount = 0
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = PAIR_RE.exec(line)
    if (!m) continue
    const w = step01(NUM(m[1]))
    const h = step01(NUM(m[2]))
    if (isValidStickerSide(w) && isValidStickerSide(h)) stickers.push([w, h])
    else invalidCount++
  }
  return { stickers, invalidCount }
}

/** Пары → текст списка «1. 41 × 21». */
export function formatStickerList(stickers) {
  return (stickers || []).map(([w, h], i) => `${i + 1}. ${fmt(w)} × ${fmt(h)}`).join('\n')
}
const fmt = (v) => String(v).replace('.', ',')

export function clampStickersCount(v) {
  const n = Math.floor(Number(v))
  if (!Number.isFinite(n)) return STICKERS_COUNT_MIN
  return Math.min(Math.max(n, STICKERS_COUNT_MIN), STICKERS_COUNT_MAX)
}

/** «Одного размера»: count одинаковых стикеров. Некорректный размер → []. */
export function sameSizeStickers(count, wMm, hMm) {
  const w = step01(NUM(wMm)); const h = step01(NUM(hMm))
  const n = Math.floor(Number(count))
  if (!isValidStickerSide(w) || !isValidStickerSide(h) || !(n >= 1)) return []
  return Array.from({ length: Math.min(n, STICKERS_COUNT_MAX) }, () => [w, h])
}

/** Сколько стикеров wMm×hMm помещается на лист по площади (не меньше 1). */
export function maxStickersOnSheet(sheetWMm, sheetHMm, wMm, hMm) {
  const sheet = areaCm2(sheetWMm, sheetHMm)
  const one = areaCm2(wMm, hMm)
  if (!(sheet > 0) || !(one > 0)) return 1
  return Math.min(Math.max(1, Math.floor(sheet / one)), STICKERS_COUNT_MAX)
}

/** Сводка: число, суммарная площадь (см²), доля листа (0..∞). */
export function summarizeStickers(stickers, sheetWMm, sheetHMm) {
  const list = stickers || []
  const area = list.reduce((acc, [w, h]) => acc + areaCm2(w, h), 0)
  const sheet = areaCm2(sheetWMm, sheetHMm)
  return { count: list.length, areaCm2: area, coverage: sheet > 0 ? area / sheet : 0, overflow: sheet > 0 && area > sheet }
}
