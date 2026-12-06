// R29: морфология бинарных масок для замера стикеров по макету.
// Порт `Sizer` из прототипа пользователя (label / dilate / erode / boxesOf / clean).
// Чистые функции без DOM: работают и в worker, и в node-тестах.
// Маска — Uint8Array длины w·h (1 — пиксель есть, 0 — нет), индекс i = y·w + x.

/**
 * Связные области маски. conn: 4 или 8.
 * → { lab: Int32Array (0 — нет), n, size, minx, miny, maxx, maxy, edge }
 * edge — биты касания краёв изображения: 1 левый, 2 правый, 4 верх, 8 низ.
 */
export function label(mask, w, h, conn = 4) {
  const n = w * h
  const lab = new Int32Array(n)
  const stack = new Int32Array(n)
  const size = [0], minx = [0], miny = [0], maxx = [0], maxy = [0], edge = [0]
  let cnt = 0
  for (let s = 0; s < n; s++) {
    if (!mask[s] || lab[s]) continue
    cnt++
    let top = 0, sz = 0, x0 = w, y0 = h, x1 = -1, y1 = -1, e = 0
    stack[top++] = s
    lab[s] = cnt
    while (top > 0) {
      const i = stack[--top]
      const x = i % w
      const y = (i - x) / w
      sz++
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      if (x === 0) e |= 1
      if (x === w - 1) e |= 2
      if (y === 0) e |= 4
      if (y === h - 1) e |= 8
      if (x > 0 && mask[i - 1] && !lab[i - 1]) { lab[i - 1] = cnt; stack[top++] = i - 1 }
      if (x < w - 1 && mask[i + 1] && !lab[i + 1]) { lab[i + 1] = cnt; stack[top++] = i + 1 }
      if (y > 0 && mask[i - w] && !lab[i - w]) { lab[i - w] = cnt; stack[top++] = i - w }
      if (y < h - 1 && mask[i + w] && !lab[i + w]) { lab[i + w] = cnt; stack[top++] = i + w }
      if (conn === 8) {
        if (x > 0 && y > 0 && mask[i - w - 1] && !lab[i - w - 1]) { lab[i - w - 1] = cnt; stack[top++] = i - w - 1 }
        if (x < w - 1 && y > 0 && mask[i - w + 1] && !lab[i - w + 1]) { lab[i - w + 1] = cnt; stack[top++] = i - w + 1 }
        if (x > 0 && y < h - 1 && mask[i + w - 1] && !lab[i + w - 1]) { lab[i + w - 1] = cnt; stack[top++] = i + w - 1 }
        if (x < w - 1 && y < h - 1 && mask[i + w + 1] && !lab[i + w + 1]) { lab[i + w + 1] = cnt; stack[top++] = i + w + 1 }
      }
    }
    size.push(sz); minx.push(x0); miny.push(y0); maxx.push(x1); maxy.push(y1); edge.push(e)
  }
  return { lab, n: cnt, size, minx, miny, maxx, maxy, edge }
}

/** Расширение маски квадратом радиуса r (два прохода скользящим окном). */
export function dilate(mask, w, h, r) {
  r = Math.round(r)
  if (!(r > 0)) return mask
  const n = w * h
  const tmp = new Uint8Array(n)
  const out = new Uint8Array(n)
  for (let y = 0; y < h; y++) {
    const row = y * w
    let c = 0
    for (let x = 0; x < Math.min(r, w); x++) c += mask[row + x]
    for (let x = 0; x < w; x++) {
      if (x + r < w) c += mask[row + x + r]
      if (x - r - 1 >= 0) c -= mask[row + x - r - 1]
      if (c > 0) tmp[row + x] = 1
    }
  }
  for (let x = 0; x < w; x++) {
    let c = 0
    for (let y = 0; y < Math.min(r, h); y++) c += tmp[y * w + x]
    for (let y = 0; y < h; y++) {
      if (y + r < h) c += tmp[(y + r) * w + x]
      if (y - r - 1 >= 0) c -= tmp[(y - r - 1) * w + x]
      if (c > 0) out[y * w + x] = 1
    }
  }
  return out
}

/** Инверсия маски (новый массив). */
export function invert(m) {
  const o = new Uint8Array(m.length)
  for (let i = 0; i < m.length; i++) o[i] = m[i] ? 0 : 1
  return o
}

/** Сужение маски квадратом радиуса r. */
export function erode(mask, w, h, r) {
  return Math.round(r) > 0 ? invert(dilate(invert(mask), w, h, r)) : mask
}

/** Число краёв изображения в битовой маске edge. */
export const edgeBits = (e) => (e & 1) + ((e >> 1) & 1) + ((e >> 2) & 1) + ((e >> 3) & 1)

/**
 * Области по маске filled: части склеиваются расширением на mergePx, рамка
 * считается по исходным пикселям. → { lab, boxes: [{ id, x, y, w, h, count, edge }] }
 * lab — метки склеенной маски: пиксели области id — те, где filled && lab === id.
 */
export function regionsOf(filled, w, h, mergePx = 0) {
  const L = label(dilate(filled, w, h, mergePx), w, h, 8)
  const b = Array.from({ length: L.n + 1 }, () => ({ x0: w, y0: h, x1: -1, y1: -1, count: 0, edge: 0 }))
  for (let i = 0; i < w * h; i++) {
    if (!filled[i]) continue
    const k = b[L.lab[i]]
    const x = i % w
    const y = (i - x) / w
    k.count++
    if (x < k.x0) k.x0 = x
    if (x > k.x1) k.x1 = x
    if (y < k.y0) k.y0 = y
    if (y > k.y1) k.y1 = y
    if (x === 0) k.edge |= 1
    if (x === w - 1) k.edge |= 2
    if (y === 0) k.edge |= 4
    if (y === h - 1) k.edge |= 8
  }
  const boxes = []
  for (let id = 1; id < b.length; id++) {
    const k = b[id]
    if (k.count > 0) boxes.push({ id, x: k.x0, y: k.y0, w: k.x1 - k.x0 + 1, h: k.y1 - k.y0 + 1, count: k.count, edge: k.edge })
  }
  return { lab: L.lab, boxes }
}

/** Рамки по маске filled (без меток) — как в прототипе. */
export function boxesOf(filled, w, h, mergePx = 0) {
  return regionsOf(filled, w, h, mergePx).boxes.map(({ id: _id, ...box }) => box)
}

/**
 * Убирает из маски всё уже 2·r (линии, надписи, блики) и возвращает срезанные
 * края не дальше 1,5·r. → новая маска.
 */
export function clean(filled, w, h, r) {
  r = Math.max(1, Math.round(r) || 1)
  const n = w * h
  const core = dilate(erode(filled, w, h, r), w, h, r)
  for (let i = 0; i < n; i++) if (!filled[i]) core[i] = 0
  const queue = new Int32Array(n)
  const dist = new Int32Array(n)
  let qh = 0, qt = 0
  for (let i = 0; i < n; i++) if (core[i]) queue[qt++] = i
  const D = Math.round(1.5 * r)
  while (qh < qt) {
    const i = queue[qh++]
    const dd = dist[i]
    if (dd >= D) continue
    const x = i % w
    const y = (i - x) / w
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy
      if (yy < 0 || yy >= h) continue
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx
        if (xx < 0 || xx >= w) continue
        const j = yy * w + xx
        if (filled[j] && !core[j]) { core[j] = 1; dist[j] = dd + 1; queue[qt++] = j }
      }
    }
  }
  return core
}

/** Тонкая часть маски: пиксели, которые убирает размыкание квадратом радиуса r. */
export function thinPart(mask, w, h, r) {
  const thick = dilate(erode(mask, w, h, r), w, h, r)
  const thin = new Uint8Array(w * h)
  for (let i = 0; i < thin.length; i++) if (mask[i] && !thick[i]) thin[i] = 1
  return thin
}
