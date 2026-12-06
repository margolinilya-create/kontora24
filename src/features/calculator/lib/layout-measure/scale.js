// R29: масштаб макета и перевод найденных рамок в размеры стикеров (мм).
// Порт `rescan` / `toStickers` / `readingOrder` из прототипа пользователя.
// Чистые функции без DOM.

export const NO_PACK_SIZE_NOTE = 'Укажите размер пака: по нему считается масштаб макета'
/** Расхождение пропорций макета и пака, после которого предлагаем поправить размер пака. */
export const ASPECT_TOLERANCE = 0.04
/** Допуск размера страницы PDF к размеру пака, мм. */
export const PDF_TOLERANCE_MM = 3
/** Стикер меньше этого по большей / меньшей стороне — не стикер (мм). */
export const MIN_STICKER_LONG_MM = 8
export const MIN_STICKER_SHORT_MM = 4

const fmtMm = (v) => String(Math.round(v * 10) / 10).replace('.', ',')

/**
 * Параметры распознавания по «Чувствительности» (0–100) и предварительному
 * масштабу preMmPerPx (мм на пиксель). Пороги — как в прототипе.
 * Всё тоньше 2,4 мм (openPx = 1,2 мм в px — радиус) отбрасывается.
 */
export function paramsFromSensitivity(sens, preMmPerPx, mergeMm = 0) {
  const s = Math.min(100, Math.max(0, Number(sens) || 0))
  const pre = preMmPerPx > 0 ? preMmPerPx : 1
  return {
    whiteT: Math.round(250 - s * 0.36),
    thr: Math.max(6, 46 - s * 0.56),
    openPx: 1.2 / pre,
    mergePx: Math.max(0, Number(mergeMm) || 0) / pre,
    closePx: 0,
  }
}

/**
 * Масштаб макета (мм на пиксель по осям).
 * pack — область пака на изображении (из detect), imageW/imageH — размер изображения в px,
 * packWmm/packHmm — размер пака из калькулятора, mmPerPx — натуральный масштаб PDF (или null),
 * pages — число страниц PDF.
 * → { ok, sx, sy, note, fit: {w,h}|null, info, rotated }
 *   note — сообщение для пользователя; info=true — справка (не предупреждение);
 *   fit — размер пака по макету для кнопки «Поставить размер пака Ш × В мм».
 */
export function computeScale({ pack, imageW, imageH, packWmm, packHmm, mmPerPx, pages = 1 }) {
  const pw0 = Number(packWmm), ph0 = Number(packHmm)
  const hasPack = pw0 > 0 && ph0 > 0
  const pk = pack && pack.w > 0 && pack.h > 0 ? pack : { x: 0, y: 0, w: imageW, h: imageH }
  if (!(pk.w > 0 && pk.h > 0) || (!(mmPerPx > 0) && !hasPack)) {
    return { ok: false, sx: null, sy: null, note: NO_PACK_SIZE_NOTE, fit: null, info: false, rotated: false }
  }

  if (mmPerPx > 0) {
    const sx = mmPerPx, sy = mmPerPx
    const pw = pk.w * sx, ph = pk.h * sy
    let note = `Размеры сняты в масштабе PDF: пак на странице ${fmtMm(pw)} × ${fmtMm(ph)} мм`
    if (pages > 1) note += `, взята первая из ${pages} страниц`
    note += '.'
    const fitPage = { w: Math.max(1, Math.round(pw)), h: Math.max(1, Math.round(ph)) }
    if (!hasPack) {
      return { ok: true, sx, sy, note: `${note} Размер пака в калькуляторе не указан.`, fit: fitPage, info: false, rotated: false }
    }
    const same = (a, b) => Math.abs(a - b) <= PDF_TOLERANCE_MM
    const matches = (same(pw, pw0) && same(ph, ph0)) || (same(pw, ph0) && same(ph, pw0))
    if (matches) return { ok: true, sx, sy, note, fit: null, info: true, rotated: false }
    return {
      ok: true, sx, sy,
      note: `${note} В калькуляторе размер пака — ${fmtMm(pw0)} × ${fmtMm(ph0)} мм.`,
      fit: fitPage, info: false, rotated: false,
    }
  }

  const ai = pk.w / pk.h
  const ap = pw0 / ph0
  // Макет повёрнут относительно размера пака, если так пропорции сходятся лучше.
  const rotated = Math.abs(ai * ap - 1) < Math.abs(ai / ap - 1)
  const pw = rotated ? ph0 : pw0, ph = rotated ? pw0 : ph0 // размер пака в ориентации макета
  let sx = pw / pk.w
  let sy = ph / pk.h
  const notes = []
  let fit = null
  if (rotated) {
    notes.push(`Макет повёрнут относительно пака ${fmtMm(pw0)} × ${fmtMm(ph0)} мм — стороны пака переставлены: ${fmtMm(pw)} × ${fmtMm(ph)} мм.`)
  }
  if (Math.abs(ai / (pw / ph) - 1) > ASPECT_TOLERANCE) {
    sy = sx // пропорции не сошлись — меряем в одном масштабе, по ширине
    notes.push(`Пропорции макета не совпадают с размером пака ${fmtMm(pw0)} × ${fmtMm(ph0)} мм — стикеры измерены в одном масштабе по ширине и могут быть неточными.`)
    fit = rotated
      ? { w: pw0, h: Math.max(1, Math.round(pw0 * ai)) }
      : { w: pw0, h: Math.max(1, Math.round(pw0 / ai)) }
  }
  return { ok: true, sx, sy, note: notes.join(' '), fit, info: false, rotated }
}

const outerOf = (b) => b.outer || b

/** Рамка a внутри рамки b (с допуском tol px). */
export function boxInside(a, b, tol = 0) {
  return a.x >= b.x - tol && a.y >= b.y - tol && a.x + a.w <= b.x + b.w + tol && a.y + a.h <= b.y + b.h + tol
}

/**
 * Рамки → стикеры в мм. sx, sy — мм на пиксель; adjMm — поправка размера с каждой стороны.
 * Отсев мелочи и вложенных рамок — по внешней рамке (как в прототипе), размер — по
 * размерной (внутренней) рамке. → [{ ...box, wMm, hMm, on: true }]
 */
export function toStickers(boxes, sx, sy, adjMm = 0) {
  const adj = Number(adjMm) || 0
  const list = boxes
    .filter((b) => {
      const o = outerOf(b)
      const a = o.w * sx, c = o.h * sy
      return Math.max(a, c) >= MIN_STICKER_LONG_MM && Math.min(a, c) >= MIN_STICKER_SHORT_MM
    })
    .sort((a, b) => outerOf(b).w * outerOf(b).h - outerOf(a).w * outerOf(a).h)
  const kept = []
  for (const b of list) {
    if (!kept.some((k) => boxInside(outerOf(b), outerOf(k), 1))) kept.push(b)
  }
  return kept.map((b) => ({
    ...b,
    wMm: Math.max(1, Math.round(b.w * sx + 2 * adj)),
    hMm: Math.max(1, Math.round(b.h * sy + 2 * adj)),
    on: true,
  }))
}

/** Порядок чтения: строками сверху вниз, в строке слева направо. Возвращает новый массив. */
export function readingOrder(list) {
  const hs = list.map((b) => b.h).sort((a, b) => a - b)
  const rowH = Math.max(1, (hs[hs.length >> 1] || 1) * 0.6)
  return [...list].sort((a, b) =>
    (Math.round((a.y + a.h / 2) / rowH) - Math.round((b.y + b.h / 2) / rowH)) || (a.x - b.x))
}

/** Та же рамка после пересчёта (сдвиг до 6 px, размер до 12 px) — для исключённых. */
export function sameBox(a, b) {
  return Math.abs(a.x - b.x) < 6 && Math.abs(a.y - b.y) < 6 && Math.abs(a.w - b.w) < 12 && Math.abs(a.h - b.h) < 12
}

/**
 * Итоговый список рамок замера: авто-рамки (без попавших в ручные), исключённые
 * помечены on=false, ручные рамки (в px изображения) — manual=true.
 * → рамки в порядке чтения.
 */
export function buildMeasuredBoxes({ boxes, sx, sy, adjMm = 0, manual = [], excluded = [] }) {
  const manualItems = manual.map((m) => ({
    x: m.x, y: m.y, w: m.w, h: m.h, manual: true, on: true,
    wMm: Math.max(1, Math.round(m.w * sx)), hMm: Math.max(1, Math.round(m.h * sy)),
  }))
  const auto = toStickers(boxes, sx, sy, adjMm)
    .filter((b) => !manual.some((m) => boxInside(b, m, 2)))
    .map((b) => (excluded.some((p) => sameBox(p, b)) ? { ...b, on: false } : b))
  return readingOrder(auto.concat(manualItems))
}
