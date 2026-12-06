// R29 (ТЗ 03.12): блок «Стикеры в паке» 3D-стикерпака. Только отображение:
// состояние (режим, число, размер, список, файл макета) живёт в странице
// калькулятора и не сбрасывается, когда блок скрыт.
//
// Режимы: «Одного размера» (N одинаковых), «Список размеров» (по строке на
// стикер), «Из макета» (замер по картинке/PDF → тот же список, его можно править).

import { useId, useState } from 'react'
import Button from '@/shared/components/Button'
import Input from '@/shared/components/Input'
import {
  clampStickersCount, formatStickerList, summarizeStickers, isValidStickerSide,
  STICKER_MIN_MM, STICKER_MAX_MM, STICKERS_COUNT_MIN, STICKERS_COUNT_MAX,
} from '../lib/pack-stickers'
import { formatArea } from '../lib/copy-text'
import { LayoutMeasure } from './LayoutMeasure'

const STICKERS_MODES = [
  { key: 'same', label: 'Одного размера' },
  { key: 'list', label: 'Список размеров' },
  { key: 'layout', label: 'Из макета' },
]

const LIST_PLACEHOLDER = '1. 41 × 21\n2. 26 × 19\n3. 34 × 24'

function pluralStickers(n) {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return 'стикер'
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'стикера'
  return 'стикеров'
}

const cleanCount = (v) => String(v ?? '').replace(/\D/g, '').slice(0, 3)
const cleanMm = (v) => String(v ?? '').replace(/[^\d.,]/g, '').slice(0, 5)

/**
 * @param {Object} props
 * @param {'same'|'list'|'layout'} props.mode
 * @param {(mode) => void} props.onModeChange
 * @param {string} props.countText — число стикеров (сырой ввод)
 * @param {(text) => void} props.onCountTextChange
 * @param {string} props.widthText / props.heightText — размер стикера, мм
 * @param {(text) => void} props.onWidthChange / props.onHeightChange
 * @param {string} props.sizesText — список «1. 41 × 21» (режимы «Список» и «Из макета»)
 * @param {(text) => void} props.onSizesTextChange
 * @param {number} props.invalidCount — строки списка вне 3–500 мм
 * @param {Array<[number, number]>} props.stickers — итоговые стикеры (для сводки)
 * @param {number} props.packWidthMm / props.packHeightMm — размер листа пака
 * @param {File|null} props.layoutFile
 * @param {(file) => void} props.onLayoutFileChange
 * @param {(w, h) => void} props.onSetPackSize — «Поставить размер пака»
 * @param {boolean} [props.legacy] — расчёт восстановлен из снимка по прежней формуле
 */
export function PackStickersBlock({
  mode, onModeChange,
  countText, onCountTextChange,
  widthText, heightText, onWidthChange, onHeightChange,
  sizesText, onSizesTextChange, invalidCount = 0,
  stickers, packWidthMm, packHeightMm,
  layoutFile, onLayoutFileChange, onSetPackSize,
  legacy = false,
}) {
  const uid = useId()
  const listId = `${uid}-list`
  const listHintId = `${uid}-list-hint`
  // Пустое поле = стикеры ещё не указаны (цена не показывается, ТЗ 03.12).
  const countEmpty = String(countText ?? '').trim() === ''
  const count = countEmpty ? 0 : clampStickersCount(countText)
  const summary = summarizeStickers(stickers, packWidthMm, packHeightMm)
  const hasStickers = summary.count > 0

  // Замер не затирает список, поправленный вручную: новый результат ждёт кнопки.
  const [listEdited, setListEdited] = useState(false)
  const [pendingMeasured, setPendingMeasured] = useState(null)

  function step(delta) {
    onCountTextChange(String(clampStickersCount(count + delta)))
  }

  const mmNum = (v) => Number(String(v ?? '').replace(',', '.'))
  const sizeOutOfRange = mode === 'same'
    && String(widthText).trim() !== '' && String(heightText).trim() !== ''
    && !(isValidStickerSide(mmNum(widthText)) && isValidStickerSide(mmNum(heightText)))

  function handleMeasured(list) {
    if (listEdited && String(sizesText ?? '').trim() !== '') {
      setPendingMeasured(list)
      return
    }
    setPendingMeasured(null)
    onSizesTextChange(formatStickerList(list))
  }

  function applyPending() {
    if (!pendingMeasured) return
    onSizesTextChange(formatStickerList(pendingMeasured))
    setPendingMeasured(null)
    setListEdited(false)
  }

  function handleLayoutFileChange(f) {
    // Новый макет — список снова берётся из замера.
    setListEdited(false)
    setPendingMeasured(null)
    onLayoutFileChange?.(f)
  }

  return (
    <div className="bg-surface rounded-2xl border border-border p-4 space-y-4" aria-labelledby={`${uid}-title`} role="group">
      <div>
        <h2 id={`${uid}-title`} className="text-sm font-semibold">Стикеры в паке</h2>
        <p className="text-xs text-text-muted mt-0.5">Смола и заливка считаются по каждому стикеру, а не по всему листу</p>
      </div>

      {legacy && !hasStickers && (
        <p className="text-sm rounded-xl border border-warning/50 bg-warning/15 px-3 py-2" role="status">
          Расчёт сделан по прежней формуле. Укажите стикеры, чтобы пересчитать
        </p>
      )}

      <div role="radiogroup" aria-label="Как указать стикеры" className="grid grid-cols-3 gap-1 bg-surface-2 rounded-xl p-1">
        {STICKERS_MODES.map((m) => {
          const active = mode === m.key
          return (
            <button
              key={m.key}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onModeChange(m.key)}
              className={`min-h-[44px] px-2 py-1.5 rounded-lg text-xs sm:text-sm font-medium leading-tight transition-[background-color,color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                active ? 'bg-accent text-on-accent' : 'text-text-muted hover:text-text hover:bg-surface'
              }`}
            >
              {m.label}
            </button>
          )
        })}
      </div>

      {mode === 'same' && (
        <div className="space-y-3">
          <div>
            <p className="text-sm font-medium mb-1.5" id={`${uid}-count-label`}>Стикеров в паке</p>
            <div className="inline-flex items-center gap-2">
              <Button type="button" variant="secondary" size="sm" aria-label="Меньше стикеров"
                onClick={() => step(-1)} disabled={count <= STICKERS_COUNT_MIN}>−</Button>
              <input
                aria-labelledby={`${uid}-count-label`}
                inputMode="numeric"
                value={countText}
                onChange={(e) => onCountTextChange(cleanCount(e.target.value))}
                onBlur={() => onCountTextChange(countEmpty ? '' : String(count))}
                placeholder="—"
                className="w-16 rounded-xl border border-border bg-surface px-2 py-2 text-center text-sm font-semibold tabular-nums text-text min-h-[44px] focus:outline-none focus:ring-2 focus:ring-accent/60"
              />
              <Button type="button" variant="secondary" size="sm" aria-label="Больше стикеров"
                onClick={() => step(1)} disabled={count >= STICKERS_COUNT_MAX}>+</Button>
            </div>
            <p className="text-xs text-text-muted mt-1">От {STICKERS_COUNT_MIN} до {STICKERS_COUNT_MAX}</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Ширина стикера, мм" inputMode="decimal" value={widthText}
              onChange={(e) => onWidthChange(cleanMm(e.target.value))} />
            <Input label="Высота стикера, мм" inputMode="decimal" value={heightText}
              onChange={(e) => onHeightChange(cleanMm(e.target.value))} />
          </div>
          {sizeOutOfRange && (
            <p className="text-xs text-danger" role="alert">Размер стикера — от {STICKER_MIN_MM} до {STICKER_MAX_MM} мм</p>
          )}
        </div>
      )}

      {mode === 'layout' && (
        <LayoutMeasure
          packWidthMm={packWidthMm}
          packHeightMm={packHeightMm}
          file={layoutFile}
          onFileChange={handleLayoutFileChange}
          onStickersMeasured={handleMeasured}
          onSetPackSize={onSetPackSize}
        />
      )}

      {(mode === 'list' || mode === 'layout') && (
        <div>
          <label htmlFor={listId} className="block text-sm font-medium mb-1.5">
            {mode === 'layout' ? 'Размеры по макету, мм' : 'Размеры стикеров, мм'}
          </label>
          <textarea
            id={listId}
            rows={6}
            value={sizesText}
            onChange={(e) => {
              if (mode === 'layout') setListEdited(true)
              onSizesTextChange(e.target.value)
            }}
            placeholder={LIST_PLACEHOLDER}
            aria-describedby={listHintId}
            spellCheck={false}
            className="w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-text tabular-nums placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/60 focus:border-accent"
          />
          <p id={listHintId} className="text-xs text-text-muted mt-1">
            {mode === 'layout'
              ? 'Список можно поправить вручную: один стикер в строке, ширина × высота'
              : 'Один стикер в строке: ширина × высота'}
          </p>
          {mode === 'layout' && pendingMeasured && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-warning/50 bg-warning/15 px-3 py-2 text-sm" role="status">
              <span className="flex-1 min-w-0">Список поправлен вручную — новый замер не подставлен</span>
              <Button type="button" variant="secondary" size="sm" onClick={applyPending}>
                Подставить замер ({pendingMeasured.length})
              </Button>
            </div>
          )}
          {invalidCount > 0 && (
            <p className="text-xs text-warning font-medium mt-1" role="status">
              Не учтено строк: {invalidCount} (размер от {STICKER_MIN_MM} до {STICKER_MAX_MM} мм)
            </p>
          )}
        </div>
      )}

      {hasStickers && (
        <p className="text-sm tabular-nums" aria-live="polite">
          {summary.count} {pluralStickers(summary.count)} · {formatArea(summary.areaCm2)} см² · занято {Math.round(summary.coverage * 100)} % листа
        </p>
      )}
      {summary.overflow && (
        <p className="text-sm font-medium text-text rounded-xl border border-warning/50 bg-warning/15 px-3 py-2" role="alert">
          Стикеры не помещаются на лист. Проверьте размер пака или число стикеров
        </p>
      )}
    </div>
  )
}
