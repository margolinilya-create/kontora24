// R29: поиск стикеров на макете стикерпака. Порт `Sizer.detect` из прототипа
// пользователя + одно намеренное отличие по ТЗ — размер берётся по ВНУТРЕННЕЙ
// границе стикера (см. innerBoundaryBox). Чистая функция без DOM: вызывается
// в worker (measure.worker.js) или синхронно (run-detect.js, тесты).

import { label, dilate, erode, invert, regionsOf, clean, edgeBits, thinPart } from './morph'

/** Внутренняя граница берётся, если охватывает не меньше этой доли внешней. */
export const INNER_AREA_SHARE = 0.6

/** Радиус размыкания для поиска тонких линий (линий реза), px — как в прототипе. */
const THIN_PX = 2
/** Предел числа вложенных границ (защита от шума). */
const MAX_LEVEL = 12

export const DEFAULT_DETECT_OPTIONS = Object.freeze({
  mode: 'auto', whiteT: 232, thr: 18, openPx: 3, mergePx: 0, closePx: 0,
})

// Классы пикселей для поиска вложенных границ.
const CLS_OTHER = 0 // рисунок, фон, толстые цветные области
const CLS_WHITE = 1 // белое (белая обводка)
const CLS_LINE = 2 // тонкая небелая линия (линия реза)

/**
 * data — RGBA (Uint8ClampedArray / Uint8Array), w×h.
 * opts: { mode: 'auto'|'white'|'contour', whiteT, thr, openPx, mergePx, closePx }
 * → { regime: 'white'|'contour'|'', boxes, pack: {x,y,w,h} — область пака на изображении }
 * boxes: [{ x, y, w, h — размерная (внутренняя) граница, count, edge,
 *           outer: {x,y,w,h} — внешняя граница области, boundary — номер выбранной границы }]
 */
export function detect(data, w, h, opts = {}) {
  const o = { ...DEFAULT_DETECT_OPTIONS, ...opts }
  const n = w * h
  if (!(w > 0 && h > 0) || !data || data.length < n * 4) {
    return { regime: '', boxes: [], pack: { x: 0, y: 0, w: Math.max(0, w | 0), h: Math.max(0, h | 0) } }
  }
  let transp = 0
  const white = new Uint8Array(n)
  const nonwhite = new Uint8Array(n)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (data[p + 3] < 40) { transp++; nonwhite[i] = 1; continue }
    if (Math.min(data[p], data[p + 1], data[p + 2]) >= o.whiteT) white[i] = 1
    else nonwhite[i] = 1
  }
  if (o.closePx > 0) {
    const closed = erode(dilate(white, w, h, o.closePx), w, h, o.closePx)
    for (let i = 0; i < n; i++) {
      if (closed[i] && !white[i] && data[i * 4 + 3] >= 40) { white[i] = 1; nonwhite[i] = 0 }
    }
  }
  const NW = label(nonwhite, w, h, 4)
  let big = 0
  for (let k = 1; k <= NW.n; k++) if (NW.size[k] > (NW.size[big] || 0)) big = k
  const bigShare = big ? NW.size[big] / n : 0
  let regime = o.mode
  if (regime !== 'white' && regime !== 'contour') regime = transp < n * 0.05 && bigShare >= 0.3 ? 'white' : 'contour'

  if (regime === 'white' && big) {
    // (а) Белая обводка. Фон пака — самая большая небелая область и всё небелое,
    //     что выходит на край изображения; белое у края — поля вокруг пака.
    const WL = label(white, w, h, 8)
    const filled = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
      if (white[i]) { if (!WL.edge[WL.lab[i]]) filled[i] = 1 }
      else {
        const k = NW.lab[i]
        if (k !== big && !NW.edge[k]) filled[i] = 1
      }
    }
    // (б) Контур реза. Основные цвета фона — самые частые цвета большой области.
    // Отличие от прототипа: считаем только «ровные» пиксели (тот же цвет в 2 px по
    // обе стороны), иначе при множестве стикеров с линиями реза на фоне цвет самих
    // линий набирает 3 % и принимается за фон — линии пропадают.
    const pal = backgroundPalette(data, w, h, NW.lab, big, true) || backgroundPalette(data, w, h, NW.lab, big, false) || []
    const lut = new Uint8Array(32768)
    for (let c = 0; c < 32768; c++) {
      const r5 = ((c >> 10) << 3) + 4, g5 = (((c >> 5) & 31) << 3) + 4, b5 = ((c & 31) << 3) + 4
      for (const p of pal) {
        const dr = r5 - p[0], dg = g5 - p[1], db = b5 - p[2]
        if (dr * dr + dg * dg + db * db < 1600) { lut[c] = 1; break }
      }
    }
    // M — «ни белое, ни фон»; тонкая часть M — линии. Замкнутая тонкая линия на фоне — контур реза.
    const M = new Uint8Array(n)
    const bgLike = new Uint8Array(n)
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      if (!nonwhite[i] || data[p + 3] < 40) continue
      if (lut[((data[p] >> 3) << 10) | ((data[p + 1] >> 3) << 5) | (data[p + 2] >> 3)]) bgLike[i] = 1
      else M[i] = 1
    }
    const barrier = thinPart(M, w, h, THIN_PX) // линия в 1 px по диагонали непроходима для обхода по 4 соседям
    const seedMask = new Uint8Array(n)
    const free = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
      if (!barrier[i]) { free[i] = 1; if (bgLike[i]) seedMask[i] = 1 }
    }
    const SL = label(seedMask, w, h, 4)
    let seed = 0
    for (let k = 1; k <= SL.n; k++) if (SL.size[k] > (SL.size[seed] || 0)) seed = k
    if (seed) {
      const FR = label(free, w, h, 4)
      let outside = 0
      for (let i = 0; i < n; i++) if (SL.lab[i] === seed) { outside = FR.lab[i]; break }
      // Всё, до чего нельзя дойти от фона пака, не пересекая тонкую линию, — внутри контура.
      // Сами линии добавляем только вплотную к внутренней области, иначе близкие стикеры срастаются через зазор.
      const inner = new Uint8Array(n)
      for (let i = 0; i < n; i++) if (free[i] && FR.lab[i] !== outside) inner[i] = 1
      const near = dilate(inner, w, h, 1)
      for (let i = 0; i < n; i++) if (inner[i] || (near[i] && barrier[i])) filled[i] = 1
    }
    let pack = { x: NW.minx[big], y: NW.miny[big], w: NW.maxx[big] - NW.minx[big] + 1, h: NW.maxy[big] - NW.miny[big] + 1 }
    if (pack.w >= w * 0.97 && pack.h >= h * 0.97) pack = { x: 0, y: 0, w, h }
    const cleaned = clean(filled, w, h, o.openPx)
    const R = regionsOf(cleaned, w, h, 0)
    // Поля и рамка вокруг пака — не стикеры: отбрасываем всё, что охватывает пак целиком.
    const boxes = R.boxes
      .filter((b) => !(b.x <= pack.x + 2 && b.y <= pack.y + 2 && b.x + b.w >= pack.x + pack.w - 2 && b.y + b.h >= pack.y + pack.h - 2))
      .filter((b) => !(b.w >= w * 0.9 && b.h >= h * 0.9))
      .filter((b) => b.count / (b.w * b.h) >= 0.3) // блики-звёздочки и прочее «дырявое» — не стикеры
    if (boxes.length > 0 || o.mode === 'white') {
      const cls = pixelClasses(white, barrier, n)
      return { regime: 'white', boxes: boxes.map((b) => withInnerBox(b, cleaned, R.lab, cls, w, h)), pack }
    }
  }

  // --- «contour»: фон — цвет у края изображения (или прозрачность)
  const bt = Math.max(1, Math.round(Math.min(w, h) * 0.015))
  const rs = [], gs = [], bs = []
  let tr = 0, cnt = 0
  const sample = (x, y) => {
    const i = (y * w + x) * 4
    cnt++
    if (data[i + 3] < 40) { tr++; return }
    rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2])
  }
  for (let x = 0; x < w; x += 2) for (let k = 0; k < bt; k++) { sample(x, k); sample(x, h - 1 - k) }
  for (let y = 0; y < h; y += 2) for (let k = 0; k < bt; k++) { sample(k, y); sample(w - 1 - k, y) }
  const med = (a) => { a.sort((p, q) => p - q); return a[a.length >> 1] }
  const bgTransparent = tr > cnt * 0.5 || rs.length === 0
  const bg = bgTransparent ? null : [med(rs), med(gs), med(bs)]
  const fg = new Uint8Array(n)
  const thr2 = o.thr * o.thr
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (data[p + 3] < 40) continue
    if (bgTransparent) { fg[i] = 1; continue }
    const dr = data[p] - bg[0], dg = data[p + 1] - bg[1], db = data[p + 2] - bg[2]
    if (dr * dr + dg * dg + db * db > thr2) fg[i] = 1
  }
  // Рамка по контуру всего макета (и метки реза) — не стикер.
  const FL = label(fg, w, h, 8)
  const frame = new Uint8Array(FL.n + 1)
  for (let k = 1; k <= FL.n; k++) {
    const bw = FL.maxx[k] - FL.minx[k] + 1, bh = FL.maxy[k] - FL.miny[k] + 1
    if (bw >= w * 0.85 && bh >= h * 0.85 && FL.size[k] / (bw * bh) < 0.3) frame[k] = 1
  }
  for (let i = 0; i < n; i++) if (frame[FL.lab[i]]) fg[i] = 0
  // Замкнутое контуром заливаем: снаружи остаётся только фон, достижимый от края изображения.
  const barrier = dilate(fg, w, h, 1)
  const BL = label(invert(barrier), w, h, 4)
  const filled = new Uint8Array(n)
  for (let i = 0; i < n; i++) filled[i] = barrier[i] || !BL.edge[BL.lab[i]] ? 1 : 0
  const cleaned = clean(filled, w, h, o.openPx / 2)
  const R = regionsOf(cleaned, w, h, o.mergePx)
  // Плашки, упирающиеся в края макета (подвал с логотипом и т. п.), — не стикеры.
  const boxes = R.boxes.filter((b) => !(edgeBits(b.edge) >= 2 || (b.edge && (b.w >= w * 0.6 || b.h >= h * 0.6))))
  const cls = pixelClasses(white, thinPart(fg, w, h, THIN_PX), n)
  return { regime: 'contour', boxes: boxes.map((b) => withInnerBox(b, cleaned, R.lab, cls, w, h)), pack: { x: 0, y: 0, w, h } }
}

const qColor = (data, p) => ((data[p] >> 4) << 8) | ((data[p + 1] >> 4) << 4) | (data[p + 2] >> 4)

/**
 * Основные цвета фона: цвета (по 4 бита на канал) с долей ≥ 3 % в большой области.
 * uniformOnly — учитывать только пиксели, у которых тот же цвет в 2 px слева/справа
 * и сверху/снизу (линии тоньше 5 px не учитываются). → [[r,g,b], …] или null.
 */
function backgroundPalette(data, w, h, lab, big, uniformOnly) {
  const cnt = new Int32Array(4096)
  const sr = new Float64Array(4096), sg = new Float64Array(4096), sb = new Float64Array(4096)
  let total = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (lab[i] !== big) continue
      const p = i * 4
      const q = qColor(data, p)
      if (uniformOnly) {
        if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue
        if (qColor(data, p - 8) !== q || qColor(data, p + 8) !== q ||
          qColor(data, p - 8 * w) !== q || qColor(data, p + 8 * w) !== q) continue
      }
      cnt[q]++; sr[q] += data[p]; sg[q] += data[p + 1]; sb[q] += data[p + 2]
      total++
    }
  }
  if (total === 0) return null
  const pal = []
  for (let q = 0; q < 4096; q++) if (cnt[q] > 0 && cnt[q] >= total * 0.03) pal.push([sr[q] / cnt[q], sg[q] / cnt[q], sb[q] / cnt[q]])
  return pal.length ? pal : null
}

function pixelClasses(white, thin, n) {
  const cls = new Uint8Array(n)
  for (let i = 0; i < n; i++) cls[i] = thin[i] ? CLS_LINE : white[i] ? CLS_WHITE : CLS_OTHER
  return cls
}

const sameRect = (a, b) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

function unionRect(a, b) {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

function withInnerBox(b, filled, lab, cls, w, h) {
  let outer = { x: b.x, y: b.y, w: b.w, h: b.h }
  const inner = innerBoundaryBox(b, filled, lab, cls, w, h)
  const isOuter = !inner || sameRect(inner, outer)
  // Линия реза на краю области попала в неё только внутренней половиной — достраиваем.
  const line = outerLineBox(b, filled, lab, cls, w, h)
  if (line) outer = unionRect(outer, line)
  const box = isOuter ? outer : inner
  return { x: box.x, y: box.y, w: box.w, h: box.h, count: b.count, edge: b.edge, outer, boundary: inner ? inner.level : 0 }
}

/** Глубина достройки линии реза за краем области, px (линии тоньше 5 px — «тонкие»). */
const LINE_REACH_PX = 3

/**
 * Прототип добавляет к области только пиксели линии реза вплотную к внутренности
 * (чтобы близкие стикеры не срастались), и у линии в 2+ px внешняя часть теряется.
 * Для размера (не для подсчёта областей) находим эти пиксели: тонкая линия вне
 * любой области, связанная с линией на краю области, не дальше LINE_REACH_PX.
 * → рамка {x,y,w,h} достроенной части или null.
 */
function outerLineBox(b, filled, lab, cls, w, h) {
  const x0 = Math.max(0, b.x - LINE_REACH_PX), y0 = Math.max(0, b.y - LINE_REACH_PX)
  const x1 = Math.min(w - 1, b.x + b.w - 1 + LINE_REACH_PX), y1 = Math.min(h - 1, b.y + b.h - 1 + LINE_REACH_PX)
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1
  const dist = new Uint8Array(bw * bh)
  const queue = []
  const inRegion = (g) => filled[g] && lab[g] === b.id
  for (let yy = 0; yy < bh; yy++) {
    for (let xx = 0; xx < bw; xx++) {
      const g = (y0 + yy) * w + x0 + xx
      if (inRegion(g) && cls[g] === CLS_LINE) { dist[yy * bw + xx] = 1; queue.push(yy * bw + xx) }
    }
  }
  if (queue.length === 0) return null
  let mx0 = Infinity, my0 = Infinity, mx1 = -1, my1 = -1
  for (let qh = 0; qh < queue.length; qh++) {
    const j = queue[qh]
    const d = dist[j]
    if (d > LINE_REACH_PX) continue
    const xx = j % bw, yy = (j - xx) / bw
    for (let dy = -1; dy <= 1; dy++) {
      const ny = yy + dy
      if (ny < 0 || ny >= bh) continue
      for (let dx = -1; dx <= 1; dx++) {
        const nx = xx + dx
        if (nx < 0 || nx >= bw) continue
        const k = ny * bw + nx
        if (dist[k]) continue
        const g = (y0 + ny) * w + x0 + nx
        if (filled[g] || cls[g] !== CLS_LINE) continue
        dist[k] = d + 1
        queue.push(k)
        if (nx < mx0) mx0 = nx
        if (nx > mx1) mx1 = nx
        if (ny < my0) my0 = ny
        if (ny > my1) my1 = ny
      }
    }
  }
  if (mx1 < 0) return null
  return { x: x0 + mx0, y: y0 + my0, w: mx1 - mx0 + 1, h: my1 - my0 + 1 }
}

/**
 * Внутренняя граница стикера (ТЗ R29). Область R — пиксели filled с меткой b.id.
 * Границы, охватывающие рисунок: внешний край R, замкнутые тонкие линии (линии реза)
 * и внешний край белой обводки. Каждому пикселю R считаем «уровень» — сколько
 * границ нужно пересечь, чтобы дойти до него снаружи (0-1 обход по 4 соседям):
 *   • вход в тонкую линию из нелинии — +1 (линия реза);
 *   • вход в белое из «прочего» или снаружи — +1 (внешний край белой обводки);
 *   • остальные шаги — 0 (из линии в белое — та же граница, не новая).
 * Область k-й границы Aₖ = наибольшая связная часть {уровень ≥ k} (сама линия входит).
 * Берём самую внутреннюю k с Aₖ ≥ 0,6·A₀ (A₀ — вся R с дырами).
 * → { x, y, w, h, level } в координатах изображения или null (берётся внешняя рамка).
 */
export function innerBoundaryBox(b, filled, lab, cls, w, h) {
  const x0 = Math.max(0, b.x - 1), y0 = Math.max(0, b.y - 1)
  const x1 = Math.min(w - 1, b.x + b.w), y1 = Math.min(h - 1, b.y + b.h)
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, N = bw * bh
  if (N <= 0) return null
  const reg = new Uint8Array(N)
  for (let yy = 0; yy < bh; yy++) {
    const g = (y0 + yy) * w + x0, l = yy * bw
    for (let xx = 0; xx < bw; xx++) if (filled[g + xx] && lab[g + xx] === b.id) reg[l + xx] = 1
  }
  // Склеенные части (поправка «Склеивать части») — одна рамка на всё, без внутренней границы.
  const P = label(reg, bw, bh, 8)
  if (P.n === 0) return null
  let main = 1, total = 0, significant = 0
  for (let k = 1; k <= P.n; k++) { total += P.size[k]; if (P.size[k] > P.size[main]) main = k }
  for (let k = 1; k <= P.n; k++) if (P.size[k] >= Math.max(16, total * 0.02)) significant++
  if (significant > 1) return null

  // Внешняя граница: всё, что не достижимо от края рамки в обход основной части, — внутри.
  const ext = new Uint8Array(N)
  const stack = new Int32Array(N)
  let top = 0
  const pushExt = (j) => { if (!ext[j] && P.lab[j] !== main) { ext[j] = 1; stack[top++] = j } }
  for (let xx = 0; xx < bw; xx++) { pushExt(xx); pushExt((bh - 1) * bw + xx) }
  for (let yy = 0; yy < bh; yy++) { pushExt(yy * bw); pushExt(yy * bw + bw - 1) }
  while (top > 0) {
    const j = stack[--top]
    const xx = j % bw
    if (xx > 0) pushExt(j - 1)
    if (xx < bw - 1) pushExt(j + 1)
    if (j >= bw) pushExt(j - bw)
    if (j + bw < N) pushExt(j + bw)
  }
  const local = new Uint8Array(N)
  let area0 = 0
  for (let yy = 0; yy < bh; yy++) {
    const g = (y0 + yy) * w + x0, l = yy * bw
    for (let xx = 0; xx < bw; xx++) {
      if (ext[l + xx]) continue
      local[l + xx] = cls[g + xx]
      area0++
    }
  }
  if (area0 === 0) return null

  // Уровни: обход слоями (Dial), каждый пиксель получает уровень один раз.
  const UNSET = 255
  const lev = new Uint8Array(N).fill(UNSET)
  const queue = new Int32Array(N)
  let next = []
  let cur = []
  const stepCost = (from, to) => {
    if (to === CLS_LINE) return from === CLS_LINE ? 0 : 1
    if (to === CLS_WHITE) return from === CLS_OTHER ? 1 : 0
    return 0
  }
  for (let j = 0; j < N; j++) {
    if (ext[j]) continue
    const xx = j % bw
    const outside = xx === 0 || xx === bw - 1 || j < bw || j + bw >= N ||
      ext[j - 1] || ext[j + 1] || ext[j - bw] || ext[j + bw]
    if (!outside) continue
    // Снаружи — «прочее» (фон): вход в линию или в белое — первая граница.
    if (stepCost(CLS_OTHER, local[j])) next.push(j)
    else cur.push(j)
  }
  let maxLevel = 0
  for (let L = 0; L <= MAX_LEVEL; L++) {
    let qh = 0, qt = 0
    for (const j of cur) if (lev[j] === UNSET) { lev[j] = L; queue[qt++] = j }
    while (qh < qt) {
      const a = queue[qh++]
      const xa = a % bw
      const ca = local[a]
      for (let d = 0; d < 4; d++) {
        let bj
        if (d === 0) { if (xa === 0) continue; bj = a - 1 }
        else if (d === 1) { if (xa === bw - 1) continue; bj = a + 1 }
        else if (d === 2) { if (a < bw) continue; bj = a - bw }
        else { if (a + bw >= N) continue; bj = a + bw }
        if (ext[bj] || lev[bj] !== UNSET) continue
        if (stepCost(ca, local[bj])) next.push(bj)
        else { lev[bj] = L; queue[qt++] = bj }
      }
    }
    if (qt > 0) maxLevel = L
    if (next.length === 0) break
    cur = next
    next = []
  }
  // Недостижимое за MAX_LEVEL (шум) — на последний уровень.
  for (let j = 0; j < N; j++) if (!ext[j] && lev[j] === UNSET) lev[j] = maxLevel

  let best = null
  const S = new Uint8Array(N)
  for (let k = 1; k <= maxLevel; k++) {
    for (let j = 0; j < N; j++) S[j] = !ext[j] && lev[j] >= k ? 1 : 0
    const C = label(S, bw, bh, 8)
    let m = 0
    for (let c = 1; c <= C.n; c++) if (C.size[c] > (C.size[m] || 0)) m = c
    if (!m || C.size[m] < INNER_AREA_SHARE * area0) break
    best = { x: x0 + C.minx[m], y: y0 + C.miny[m], w: C.maxx[m] - C.minx[m] + 1, h: C.maxy[m] - C.miny[m] + 1, level: k }
  }
  return best
}
