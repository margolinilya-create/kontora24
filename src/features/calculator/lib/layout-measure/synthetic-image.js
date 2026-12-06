// R29: синтетические RGBA-картинки для тестов замера (настоящие макеты клиентов
// в публичный репозиторий не кладём). Только для тестов — в приложение не импортируется.

export const COLORS = Object.freeze({
  white: [255, 255, 255],
  blue: [40, 90, 200],
  red: [220, 40, 40],
  yellow: [250, 200, 30],
  green: [40, 160, 80],
  magenta: [230, 0, 140],
  dark: [30, 30, 30],
  light: [246, 246, 246],
})

export function makeImage(w, h, bg = COLORS.white) {
  const data = new Uint8ClampedArray(w * h * 4)
  const img = {
    w, h, data,
    px(x, y, c) {
      if (x < 0 || y < 0 || x >= w || y >= h) return
      const p = (y * w + x) * 4
      data[p] = c[0]; data[p + 1] = c[1]; data[p + 2] = c[2]; data[p + 3] = c.length > 3 ? c[3] : 255
    },
    fillRect(x, y, rw, rh, c) {
      for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) img.px(xx, yy, c)
      return img
    },
    /** Контур прямоугольника толщиной t внутрь от рамки (x, y, rw, rh). */
    strokeRect(x, y, rw, rh, c, t = 2) {
      img.fillRect(x, y, rw, t, c)
      img.fillRect(x, y + rh - t, rw, t, c)
      img.fillRect(x, y, t, rh, c)
      img.fillRect(x + rw - t, y, t, rh, c)
      return img
    },
    fillEllipse(cx, cy, rx, ry, c) {
      for (let yy = Math.floor(cy - ry); yy <= Math.ceil(cy + ry); yy++) {
        for (let xx = Math.floor(cx - rx); xx <= Math.ceil(cx + rx); xx++) {
          const dx = (xx - cx) / rx, dy = (yy - cy) / ry
          if (dx * dx + dy * dy <= 1) img.px(xx, yy, c)
        }
      }
      return img
    },
  }
  img.fillRect(0, 0, w, h, bg)
  return img
}

/**
 * Стикер в рамке (x, y, sw, sh) по одному из 5 случаев границы из ТЗ R29.
 * inset — отступ между слоями, px. Возвращает ожидаемую размерную рамку.
 *  'outline-cut-inside'  — белая обводка, линия реза внутри обводки → по линии реза
 *  'two-cuts'            — две линии реза → по внутренней
 *  'outline-cut-outside' — белая обводка, линия реза снаружи → по краю обводки
 *  'outline-only'        — только белая обводка → по краю обводки
 *  'cut-only'            — только линия реза → по линии
 */
export function drawBoundaryCase(img, kind, x, y, sw, sh, { inset = 8, line = 2, art = COLORS.red, cut = COLORS.magenta } = {}) {
  const box = (k) => ({ x: x + k * inset, y: y + k * inset, w: sw - 2 * k * inset, h: sh - 2 * k * inset })
  const fillArt = (k) => { const b = box(k); img.fillRect(b.x, b.y, b.w, b.h, art); img.fillEllipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 5, b.h / 5, COLORS.yellow) }
  const strokeAt = (k) => { const b = box(k); img.strokeRect(b.x, b.y, b.w, b.h, cut, line) }
  const whiteAt = (k) => { const b = box(k); img.fillRect(b.x, b.y, b.w, b.h, COLORS.white) }
  switch (kind) {
    case 'outline-cut-inside': whiteAt(0); strokeAt(1); fillArt(2); return box(1)
    case 'two-cuts': strokeAt(0); strokeAt(1); fillArt(2); return box(1)
    case 'outline-cut-outside': strokeAt(0); whiteAt(1); fillArt(2); return box(1)
    case 'outline-only': whiteAt(0); fillArt(1); return box(0)
    case 'cut-only': strokeAt(0); fillArt(1); return box(0)
    default: throw new Error(`unknown case ${kind}`)
  }
}
