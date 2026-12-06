// R29: замер стикеров по макету стикерпака — режим «Из макета» блока «Стикеры в паке».
// Макет читается только в браузере (load-file.js), стикеры ищутся в worker
// (run-detect.js → detect.js), масштаб — по размеру пака из калькулятора (scale.js).
// Результат — список [ширина, высота] в мм включённых рамок в порядке чтения;
// его пишет в текстовое поле родитель (PackStickersBlock).

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import Button from '@/shared/components/Button'
import { captureError } from '@/shared/lib/sentry'
import {
  loadLayoutFile, validateLayoutFile, layoutFileKind,
  LAYOUT_ACCEPT, LAYOUT_READ_ERROR, LAYOUT_TOO_LARGE,
} from '../lib/layout-measure/load-file'
import { runDetect, isSuperseded } from '../lib/layout-measure/run-detect'
import {
  computeScale, paramsFromSensitivity, buildMeasuredBoxes, sameBox, NO_PACK_SIZE_NOTE,
} from '../lib/layout-measure/scale'

const METHODS = [
  { value: 'auto', label: 'Авто' },
  { value: 'white', label: 'По белой обводке (цветной фон)' },
  { value: 'contour', label: 'По контуру реза или рисунку (светлый фон)' },
]
const REGIME_LABELS = {
  white: 'по белой обводке',
  contour: 'по контуру реза или рисунку',
}
export const NOT_FOUND_NOTE = 'Стикеры на макете не найдены. Обведите их мышью на макете, смените способ замера или впишите размеры вручную'
const DEFAULT_SETTINGS = { method: 'auto', sens: 50, adjMm: 0, mergeMm: 0 }
const DETECT_DEBOUNCE_MS = 150

const SELECT_CLASS = 'w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-text min-h-[44px] focus:outline-none focus:ring-2 focus:ring-accent/60'
const RANGE_CLASS = 'w-full accent-[var(--color-accent)]'

// Цвета рамок на превью — как в прототипе.
const INK = '#141414'
const AUTO_COLOR = '#FFD24E'
const MANUAL_COLOR = '#34C759'
const OFF_COLOR = '#8E8E93'

function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

const fmtNum = (v) => String(v).replace('.', ',')
const fmtSigned = (v) => (v > 0 ? `+${fmtNum(v)}` : v < 0 ? `−${fmtNum(-v)}` : '0')
const rectArea = (r) => r.w * r.h

function isTypingTarget(el) {
  if (!el || el.nodeType !== 1) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!el.isContentEditable
}

function fileFromClipboard(cd) {
  if (!cd) return null
  for (const item of Array.from(cd.items || [])) {
    if (item.kind !== 'file') continue
    const f = item.getAsFile()
    if (f && layoutFileKind(f)) return f
  }
  const f = cd.files && cd.files[0]
  return f && layoutFileKind(f) ? f : null
}

function rectFrom(x0, y0, x1, y1, W, H) {
  const x = Math.max(0, Math.round(Math.min(x0, x1)))
  const y = Math.max(0, Math.round(Math.min(y0, y1)))
  const xe = Math.min(W, Math.round(Math.max(x0, x1)))
  const ye = Math.min(H, Math.round(Math.max(y0, y1)))
  return { x, y, w: Math.max(0, xe - x), h: Math.max(0, ye - y) }
}

/** Превью: макет, область пака пунктиром, пронумерованные рамки, рамка в процессе обводки. */
function drawPreview(canvas, source, items, pack, drag) {
  const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null
  if (!ctx) return
  const W = source.width, H = source.height
  if (canvas.width !== W) canvas.width = W
  if (canvas.height !== H) canvas.height = H
  ctx.setLineDash([])
  ctx.clearRect(0, 0, W, H)
  ctx.drawImage(source.canvas, 0, 0)
  const u = Math.max(W, H) / 440
  if (pack && (pack.w < W * 0.97 || pack.h < H * 0.97)) {
    ctx.setLineDash([4 * u, 3 * u])
    ctx.lineWidth = u
    ctx.strokeStyle = INK
    ctx.strokeRect(pack.x, pack.y, pack.w, pack.h)
    ctx.setLineDash([])
  }
  let num = 0
  const fontPx = Math.max(10, Math.round(7 * u))
  ctx.font = `bold ${fontPx}px system-ui, -apple-system, sans-serif`
  ctx.textBaseline = 'top'
  for (const b of items) {
    if (!b.on) {
      ctx.setLineDash([3 * u, 2 * u])
      ctx.lineWidth = u
      ctx.strokeStyle = OFF_COLOR
      ctx.strokeRect(b.x, b.y, b.w, b.h)
      ctx.setLineDash([])
      continue
    }
    num++
    const color = b.manual ? MANUAL_COLOR : AUTO_COLOR
    ctx.lineWidth = 2 * u
    ctx.strokeStyle = INK
    ctx.strokeRect(b.x, b.y, b.w, b.h)
    ctx.lineWidth = u
    ctx.strokeStyle = color
    ctx.strokeRect(b.x + u, b.y + u, Math.max(0, b.w - 2 * u), Math.max(0, b.h - 2 * u))
    const text = String(num)
    const pad = 2 * u
    const tw = ctx.measureText(text).width
    ctx.fillStyle = color
    ctx.fillRect(b.x, b.y, tw + 2 * pad, fontPx + 2 * pad)
    ctx.fillStyle = INK
    ctx.fillText(text, b.x + pad, b.y + pad)
  }
  if (drag && drag.w > 0 && drag.h > 0) {
    ctx.setLineDash([3 * u, 2 * u])
    ctx.lineWidth = 1.5 * u
    ctx.strokeStyle = MANUAL_COLOR
    ctx.strokeRect(drag.x, drag.y, drag.w, drag.h)
    ctx.setLineDash([])
  }
}

function RangeField({ id, label, value, min, max, step, onChange, display, hint }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-xs font-medium">{label}</label>
        <span className="text-xs tabular-nums text-text-muted" aria-hidden="true">{display}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={display}
        onChange={(e) => onChange(Number(e.target.value))}
        className={RANGE_CLASS}
      />
      {hint && <p className="text-xs text-text-muted">{hint}</p>}
    </div>
  )
}

/**
 * Замер стикеров по макету.
 * @param {object} props
 * @param {number} props.packWidthMm / props.packHeightMm — размер пака из калькулятора
 * @param {File|null} props.file — макет (хранится у родителя, переживает скрытие блока)
 * @param {(file: File|null) => void} props.onFileChange
 * @param {(stickers: Array<[number, number]>) => void} props.onStickersMeasured — включённые стикеры, мм
 * @param {(w: number, h: number) => void} props.onSetPackSize — «Поставить размер пака»
 */
export function LayoutMeasure({ packWidthMm, packHeightMm, file, onFileChange, onStickersMeasured, onSetPackSize }) {
  const uid = useId()
  const inputRef = useRef(null)
  const canvasRef = useRef(null)
  const pointerRef = useRef(null)
  const seqRef = useRef(0)
  const callbacksRef = useRef({ onFileChange, onStickersMeasured })
  // Макет, бывший при монтировании (блок скрыли и показали снова): первый замер
  // не перезаписывает список — его могли поправить руками.
  const mountFileRef = useRef(file)
  const suppressFirstEmitRef = useRef(!!file)
  const lastEmitRef = useRef(null)

  const [source, setSource] = useState(null)
  const [loading, setLoading] = useState(false)
  const [measuring, setMeasuring] = useState(false)
  const [error, setError] = useState(null)
  const [detected, setDetected] = useState(null)
  const [manual, setManual] = useState([])
  const [excluded, setExcluded] = useState([])
  const [drag, setDrag] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const [method, setMethod] = useState(DEFAULT_SETTINGS.method)
  const [sens, setSens] = useState(DEFAULT_SETTINGS.sens)
  const [adjMm, setAdjMm] = useState(DEFAULT_SETTINGS.adjMm)
  const [mergeMm, setMergeMm] = useState(DEFAULT_SETTINGS.mergeMm)

  useEffect(() => {
    callbacksRef.current = { onFileChange, onStickersMeasured }
  })

  const packW = Number(packWidthMm) || 0
  const packH = Number(packHeightMm) || 0
  const hasPackSize = packW > 0 && packH > 0
  // Предварительный масштаб (мм/px) — для порогов в мм: у PDF натуральный, у картинки — по паку.
  const pre = source
    ? source.mmPerPx || (hasPackSize ? Math.max(packW, packH) / Math.max(source.width, source.height) : 0)
    : 0

  const acceptFile = useCallback((f) => {
    const problem = validateLayoutFile(f)
    if (problem) { setError(problem); return }
    setError(null)
    callbacksRef.current.onFileChange?.(f)
  }, [])

  // Чтение макета при смене файла.
  useEffect(() => {
    if (file !== mountFileRef.current) suppressFirstEmitRef.current = false
    lastEmitRef.current = null
    setSource(null)
    setDetected(null)
    setManual([])
    setExcluded([])
    if (!file) { setLoading(false); return undefined }
    let cancelled = false
    setLoading(true)
    loadLayoutFile(file)
      .then((src) => { if (!cancelled) setSource(src) })
      .catch((err) => {
        if (cancelled) return
        if (!err?.expected) captureError(err?.cause || err, { tags: { source: 'LayoutMeasure.load' } })
        setError(err?.code === 'too_large' ? LAYOUT_TOO_LARGE : LAYOUT_READ_ERROR)
        // Нечитаемый файл не оставляем у родителя — иначе он уйдёт вложением в заказ.
        callbacksRef.current.onFileChange?.(null)
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [file])

  // Поиск стикеров (в worker); пересчёт при смене настроек и размера пака.
  useEffect(() => {
    if (!source || !(pre > 0)) {
      seqRef.current++
      setDetected(null)
      setMeasuring(false)
      return undefined
    }
    const id = ++seqRef.current
    setMeasuring(true)
    const timer = setTimeout(() => {
      runDetect(source.imageData, source.width, source.height, { mode: method, ...paramsFromSensitivity(sens, pre, mergeMm) })
        .then((res) => {
          if (id !== seqRef.current) return
          setDetected(res)
          setError((prev) => (prev === LAYOUT_READ_ERROR ? null : prev))
        })
        .catch((err) => {
          if (id !== seqRef.current || isSuperseded(err)) return
          captureError(err, { tags: { source: 'LayoutMeasure.detect' } })
          setDetected(null)
          setError(LAYOUT_READ_ERROR)
        })
        .finally(() => { if (id === seqRef.current) setMeasuring(false) })
    }, DETECT_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [source, pre, method, sens, mergeMm])

  const measured = useMemo(() => {
    if (!source || !detected) return null
    const scale = computeScale({
      pack: detected.pack, imageW: source.width, imageH: source.height,
      packWmm: packW, packHmm: packH, mmPerPx: source.mmPerPx, pages: source.pages,
    })
    if (!scale.ok) return { scale, items: [] }
    const items = buildMeasuredBoxes({ boxes: detected.boxes, sx: scale.sx, sy: scale.sy, adjMm, manual, excluded })
    return { scale, items }
  }, [source, detected, packW, packH, adjMm, manual, excluded])

  // Результат замера → родителю (только при изменении списка).
  useEffect(() => {
    if (!measured || !measured.scale.ok) return
    const suppress = suppressFirstEmitRef.current
    suppressFirstEmitRef.current = false
    if (measured.items.length === 0) return // ничего не нашли — список, вписанный руками, не трогаем
    const sizes = measured.items.filter((b) => b.on).map((b) => [b.wMm, b.hMm])
    const key = JSON.stringify(sizes)
    if (key === lastEmitRef.current) return
    lastEmitRef.current = key
    if (!suppress) callbacksRef.current.onStickersMeasured?.(sizes)
  }, [measured])

  // Превью.
  useEffect(() => {
    if (!source) return
    drawPreview(canvasRef.current, source, measured?.items || [], detected?.pack, drag)
  }, [source, measured, detected, drag])

  // Вставка картинки из буфера (Ctrl+V) — пока блок на экране и фокус не в поле ввода.
  useEffect(() => {
    const onPaste = (e) => {
      if (isTypingTarget(e.target) || isTypingTarget(document.activeElement)) return
      const f = fileFromClipboard(e.clipboardData)
      if (!f) return
      e.preventDefault()
      acceptFile(f)
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [acceptFile])

  // Файл, брошенный мимо области загрузки, браузер открыл бы вместо калькулятора
  // (расчёт потерян) — пока блок на экране, такие перетаскивания гасим.
  useEffect(() => {
    const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files')
    const block = (e) => { if (hasFiles(e)) e.preventDefault() }
    window.addEventListener('dragover', block)
    window.addEventListener('drop', block)
    return () => {
      window.removeEventListener('dragover', block)
      window.removeEventListener('drop', block)
    }
  }, [])

  const openPicker = () => inputRef.current?.click()

  const removeLayout = () => {
    setError(null)
    callbacksRef.current.onFileChange?.(null)
  }

  const onInputChange = (e) => {
    const f = e.target.files && e.target.files[0]
    e.target.value = '' // повторный выбор того же файла снова сработает
    if (f) acceptFile(f)
  }

  const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files')
  const onDragOver = (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    setDragOver(true)
  }
  const onDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false)
  }
  const onDrop = (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    setDragOver(false)
    const f = e.dataTransfer.files && e.dataTransfer.files[0]
    if (f) acceptFile(f)
  }

  // --- Мышь / палец на превью: клик — исключить/вернуть, обводка мышью — своя рамка.
  const toImagePoint = (e) => {
    const cv = canvasRef.current
    if (!cv || !source) return null
    const r = cv.getBoundingClientRect()
    if (!(r.width > 0 && r.height > 0)) return null
    return {
      x: ((e.clientX - r.left) * source.width) / r.width,
      y: ((e.clientY - r.top) * source.height) / r.height,
      k: source.width / r.width, // px изображения на CSS-пиксель
    }
  }

  const clickAt = (x, y) => {
    const items = measured?.items || []
    const hits = items.filter((b) => {
      const o = b.outer || b
      return x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h
    })
    if (hits.length === 0) return
    const b = hits.reduce((m, c) => (rectArea(c.outer || c) < rectArea(m.outer || m) ? c : m))
    if (b.manual) {
      setManual((list) => list.filter((r) => !(r.x === b.x && r.y === b.y && r.w === b.w && r.h === b.h)))
    } else if (b.on) {
      setExcluded((list) => [...list, { x: b.x, y: b.y, w: b.w, h: b.h }])
    } else {
      setExcluded((list) => list.filter((p) => !sameBox(p, b)))
    }
  }

  const onPointerDown = (e) => {
    if (!measured?.scale.ok) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const p = toImagePoint(e)
    if (!p) return
    pointerRef.current = { x0: p.x, y0: p.y, k: p.k, type: e.pointerType, drawing: false }
    if (e.pointerType !== 'touch') e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onPointerMove = (e) => {
    const s = pointerRef.current
    if (!s || s.type === 'touch') return // на телефоне только нажатие, без обводки (страница прокручивается)
    const p = toImagePoint(e)
    if (!p) return
    if (!s.drawing && Math.hypot(p.x - s.x0, p.y - s.y0) > 6 * s.k) s.drawing = true
    if (s.drawing) setDrag(rectFrom(s.x0, s.y0, p.x, p.y, source.width, source.height))
  }
  const onPointerUp = (e) => {
    const s = pointerRef.current
    pointerRef.current = null
    if (!s) return
    setDrag(null)
    if (s.drawing) {
      const p = toImagePoint(e) || { x: s.x0, y: s.y0 }
      const r = rectFrom(s.x0, s.y0, p.x, p.y, source.width, source.height)
      if (r.w > 10 * s.k && r.h > 10 * s.k) setManual((list) => [...list, r])
      return
    }
    clickAt(s.x0, s.y0)
  }
  const onPointerCancel = () => {
    pointerRef.current = null
    setDrag(null)
  }

  // --- Тексты состояния.
  const scale = measured?.scale
  const items = measured?.items || []
  const included = items.filter((b) => b.on).length
  const excludedCount = items.length - included
  const manualCount = items.filter((b) => b.manual).length
  const needsPackSize = !!source && !(pre > 0)
  const notFound = !!scale?.ok && items.length === 0 && !measuring

  let summary = ''
  if (scale?.ok && items.length > 0) {
    if (included === 0) summary = 'Все стикеры исключены — в списке их нет'
    else {
      summary = `${included} ${plural(included, 'стикер', 'стикера', 'стикеров')} ${plural(included, 'найден', 'найдено', 'найдено')}, размеры подставлены в список`
    }
    const extra = []
    if (manualCount > 0) extra.push(`обведено вручную: ${manualCount}`)
    if (excludedCount > 0) extra.push(`исключено: ${excludedCount}`)
    if (extra.length) summary += ` (${extra.join(', ')})`
  }

  const hintId = `${uid}-hint`
  const statusId = `${uid}-status`
  const fileInput = (
    <input
      ref={inputRef}
      id={`${uid}-file`}
      type="file"
      accept={LAYOUT_ACCEPT}
      onChange={onInputChange}
      className="sr-only"
      tabIndex={-1}
      aria-hidden="true"
    />
  )

  return (
    <div
      className={`space-y-3 min-w-0 rounded-xl transition-shadow ${dragOver ? 'ring-2 ring-accent/70' : ''}`}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {fileInput}

      {!source && !loading && (
        <button
          type="button"
          onClick={openPicker}
          className={`w-full flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
            dragOver ? 'border-accent bg-accent/10' : 'border-border hover:bg-surface-2'
          }`}
        >
          <span className="text-sm font-medium text-text">Загрузите макет стикерпака</span>
          <span className="text-xs text-text-muted">
            PNG, JPG, WebP или PDF (первая страница) до 20 МБ. Нажмите, чтобы выбрать файл, перетащите его сюда или вставьте картинку из буфера (Ctrl+V)
          </span>
        </button>
      )}

      {loading && <p className="text-sm text-text-muted" role="status">Читаем макет…</p>}

      {error && <p className="text-sm text-danger" role="alert">{error}</p>}

      {source && (
        <>
          <canvas
            ref={canvasRef}
            width={source.width}
            height={source.height}
            role="img"
            style={{ touchAction: 'pan-y' }}
            aria-label={`Макет стикерпака${included ? `, отмечено стикеров: ${included}` : ''}`}
            aria-describedby={hintId}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            className="block mx-auto max-w-full max-h-[70vh] w-auto h-auto rounded-xl border border-border bg-white cursor-crosshair select-none"
          />
          <p id={hintId} className="text-xs text-text-muted">
            Нажмите на рамку, чтобы исключить стикер или вернуть его. Пропущенный стикер обведите мышью, лишнюю свою рамку уберите нажатием.
          </p>

          <div id={statusId} aria-live="polite" className="space-y-2">
            {measuring && <p className="text-sm text-text-muted">Ищем стикеры…</p>}
            {needsPackSize && <p className="text-sm text-danger">{NO_PACK_SIZE_NOTE}</p>}
            {summary && (
              <p className="text-sm tabular-nums">
                {summary}
                {detected?.regime && REGIME_LABELS[detected.regime] && (
                  <span className="text-text-muted"> · замер {REGIME_LABELS[detected.regime]}</span>
                )}
              </p>
            )}
            {notFound && <p className="text-sm text-danger">{NOT_FOUND_NOTE}</p>}
            {scale?.ok && scale.note && (
              <p className={scale.info
                ? 'text-xs text-text-muted'
                : 'text-xs text-text rounded-xl border border-warning/50 bg-warning/15 px-3 py-2'}
              >
                {scale.note}
              </p>
            )}
          </div>

          {scale?.ok && scale.fit && (
            <Button type="button" variant="secondary" size="sm" className="w-full sm:w-auto"
              onClick={() => onSetPackSize?.(scale.fit.w, scale.fit.h)}>
              Поставить размер пака {scale.fit.w} × {scale.fit.h} мм
            </Button>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={openPicker}>Заменить макет</Button>
            <Button type="button" variant="ghost" size="sm" onClick={removeLayout}>Убрать макет</Button>
          </div>

          <details className="rounded-xl border border-border px-3 py-1">
            <summary className="cursor-pointer text-sm font-medium min-h-[40px] flex items-center">Настройка распознавания</summary>
            <div className="space-y-3 pb-3 pt-1">
              <div>
                <label htmlFor={`${uid}-method`} className="block text-xs font-medium mb-1">Способ замера</label>
                <select id={`${uid}-method`} className={SELECT_CLASS} value={method} onChange={(e) => setMethod(e.target.value)}>
                  {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>
              <RangeField
                id={`${uid}-sens`} label="Чувствительность" min={0} max={100} step={1}
                value={sens} onChange={setSens} display={String(sens)}
              />
              <RangeField
                id={`${uid}-adj`} label="Поправка размера, мм на сторону" min={-3} max={5} step={0.5}
                value={adjMm} onChange={setAdjMm} display={`${fmtSigned(adjMm)} мм`}
              />
              <RangeField
                id={`${uid}-merge`} label="Склеивать части ближе, мм" min={0} max={5} step={0.25}
                value={mergeMm} onChange={setMergeMm} display={`${fmtNum(mergeMm)} мм`}
                hint="Действует при замере по контуру или рисунку"
              />
              <Button
                type="button" variant="ghost" size="sm"
                onClick={() => {
                  setMethod(DEFAULT_SETTINGS.method); setSens(DEFAULT_SETTINGS.sens)
                  setAdjMm(DEFAULT_SETTINGS.adjMm); setMergeMm(DEFAULT_SETTINGS.mergeMm)
                }}
              >
                Сбросить настройки
              </Button>
            </div>
          </details>
        </>
      )}
    </div>
  )
}

export default LayoutMeasure
