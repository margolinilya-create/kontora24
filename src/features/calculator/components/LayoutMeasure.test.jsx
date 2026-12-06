import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { detect } from '../lib/layout-measure/detect'
import { makeImage, drawBoundaryCase, COLORS } from '../lib/layout-measure/synthetic-image'

const loadLayoutFile = vi.fn()
vi.mock('../lib/layout-measure/load-file', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, loadLayoutFile: (...args) => loadLayoutFile(...args) }
})
const runDetect = vi.fn()
vi.mock('../lib/layout-measure/run-detect', () => ({ runDetect: (...args) => runDetect(...args) }))
vi.mock('@/shared/lib/sentry', () => ({ captureError: vi.fn() }))

const { LayoutMeasure } = await import('./LayoutMeasure')
const { LAYOUT_READ_ERROR } = await import('../lib/layout-measure/load-file')

// Пак 150×100 мм = 600×400 px (0,25 мм/px): три стикера 40×30, 30×30, 40×20 мм.
function sheet() {
  const img = makeImage(600, 400, COLORS.blue)
  drawBoundaryCase(img, 'outline-only', 40, 40, 160, 120)
  drawBoundaryCase(img, 'outline-cut-inside', 240, 32, 136, 136) // по линии реза: 120×120 px
  drawBoundaryCase(img, 'outline-only', 400, 60, 160, 80)
  return img
}

function sourceOf(img, extra = {}) {
  return { canvas: {}, imageData: { data: img.data }, width: img.w, height: img.h, mmPerPx: null, pageMm: null, pages: 1, ...extra }
}

const pngFile = () => new File([new Uint8Array(8)], 'макет.png', { type: 'image/png' })

function setup(props = {}) {
  const handlers = {
    onFileChange: vi.fn(),
    onStickersMeasured: vi.fn(),
    onSetPackSize: vi.fn(),
  }
  const all = { packWidthMm: 150, packHeightMm: 100, file: null, ...handlers, ...props }
  const view = render(<LayoutMeasure {...all} />)
  const rerender = (next) => view.rerender(<LayoutMeasure {...all} {...next} />)
  return { ...handlers, ...view, rerender }
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  loadLayoutFile.mockReset()
  runDetect.mockReset()
  runDetect.mockImplementation((imageData, w, h, opts) => Promise.resolve(detect(imageData.data, w, h, opts)))
})
afterEach(() => vi.restoreAllMocks())

describe('LayoutMeasure', () => {
  it('новый макет → стикеры в мм в порядке чтения уходят родителю', async () => {
    const img = sheet()
    loadLayoutFile.mockResolvedValue(sourceOf(img))
    const { onStickersMeasured, rerender } = setup()
    const file = pngFile()
    rerender({ file })
    await waitFor(() => expect(onStickersMeasured).toHaveBeenCalled())
    expect(loadLayoutFile).toHaveBeenCalledWith(file)
    expect(onStickersMeasured).toHaveBeenLastCalledWith([[40, 30], [30, 30], [40, 20]])
    expect(screen.getByText(/3 стикера найдено, размеры подставлены в список/)).toBeInTheDocument()
  })

  it('макет, бывший при монтировании (блок показали снова), не перезаписывает список', async () => {
    loadLayoutFile.mockResolvedValue(sourceOf(sheet()))
    const { onStickersMeasured } = setup({ file: pngFile() })
    await screen.findByText(/3 стикера найдено/)
    expect(onStickersMeasured).not.toHaveBeenCalled()
  })

  it('смена размера пака пересчитывает замер', async () => {
    loadLayoutFile.mockResolvedValue(sourceOf(sheet()))
    const { onStickersMeasured, rerender } = setup()
    const file = pngFile()
    rerender({ file })
    await waitFor(() => expect(onStickersMeasured).toHaveBeenCalledTimes(1))
    rerender({ file, packWidthMm: 300, packHeightMm: 200 })
    await waitFor(() => expect(onStickersMeasured).toHaveBeenLastCalledWith([[80, 60], [60, 60], [80, 40]]))
  })

  it('без размера пака — подсказка из ТЗ, замера нет', async () => {
    loadLayoutFile.mockResolvedValue(sourceOf(sheet()))
    const { rerender, onStickersMeasured } = setup({ packWidthMm: 0, packHeightMm: 0 })
    rerender({ file: pngFile() })
    expect(await screen.findByText('Укажите размер пака: по нему считается масштаб макета')).toBeInTheDocument()
    expect(runDetect).not.toHaveBeenCalled()
    expect(onStickersMeasured).not.toHaveBeenCalled()
  })

  it('стикеров нет — сообщение из ТЗ, список не трогаем', async () => {
    loadLayoutFile.mockResolvedValue(sourceOf(makeImage(300, 200, COLORS.blue)))
    const { rerender, onStickersMeasured } = setup()
    rerender({ file: pngFile() })
    expect(await screen.findByText(/Стикеры на макете не найдены/)).toBeInTheDocument()
    expect(onStickersMeasured).not.toHaveBeenCalled()
  })

  it('пропорции не сходятся — кнопка «Поставить размер пака»', async () => {
    loadLayoutFile.mockResolvedValue(sourceOf(sheet()))
    const { rerender, onSetPackSize } = setup({ packWidthMm: 150, packHeightMm: 120 })
    rerender({ file: pngFile(), packWidthMm: 150, packHeightMm: 120 })
    const btn = await screen.findByRole('button', { name: 'Поставить размер пака 150 × 100 мм' })
    fireEvent.click(btn)
    expect(onSetPackSize).toHaveBeenCalledWith(150, 100)
  })

  it('нечитаемый файл — текст ошибки, файл у родителя сбрасывается', async () => {
    const err = new Error(LAYOUT_READ_ERROR)
    err.code = 'unreadable'
    loadLayoutFile.mockRejectedValue(err)
    const { rerender, onFileChange } = setup()
    rerender({ file: pngFile() })
    expect(await screen.findByRole('alert')).toHaveTextContent(LAYOUT_READ_ERROR)
    expect(onFileChange).toHaveBeenCalledWith(null)
  })

  it('выбор неподходящего файла — ошибка, родителю не передаётся', () => {
    const { container, onFileChange } = setup()
    const input = container.querySelector('input[type="file"]')
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] } })
    expect(screen.getByRole('alert')).toHaveTextContent(LAYOUT_READ_ERROR)
    expect(onFileChange).not.toHaveBeenCalled()
  })

  it('выбор картинки через поле файла → onFileChange', () => {
    const { container, onFileChange } = setup()
    const f = pngFile()
    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [f] } })
    expect(onFileChange).toHaveBeenCalledWith(f)
  })

  it('Ctrl+V с картинкой → onFileChange; в поле ввода — игнор', () => {
    const { onFileChange } = setup()
    const f = pngFile()
    const paste = (target) => {
      const ev = new Event('paste', { bubbles: true, cancelable: true })
      ev.clipboardData = { items: [{ kind: 'file', getAsFile: () => f }], files: [f] }
      target.dispatchEvent(ev)
    }
    const textarea = document.createElement('textarea')
    document.body.appendChild(textarea)
    textarea.focus()
    paste(textarea)
    expect(onFileChange).not.toHaveBeenCalled()
    textarea.blur()
    textarea.remove()
    paste(document.body)
    expect(onFileChange).toHaveBeenCalledWith(f)
  })

  it('«Убрать макет» → onFileChange(null)', async () => {
    loadLayoutFile.mockResolvedValue(sourceOf(sheet()))
    const { rerender, onFileChange } = setup()
    rerender({ file: pngFile() })
    fireEvent.click(await screen.findByRole('button', { name: 'Убрать макет' }))
    expect(onFileChange).toHaveBeenCalledWith(null)
  })

  it('нажатие на рамку исключает стикер, повторное — возвращает', async () => {
    loadLayoutFile.mockResolvedValue(sourceOf(sheet()))
    const { rerender, onStickersMeasured } = setup()
    rerender({ file: pngFile() })
    await waitFor(() => expect(onStickersMeasured).toHaveBeenCalledTimes(1))
    const canvas = screen.getByRole('img')
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0 })
    const tap = (x, y) => act(() => {
      fireEvent.pointerDown(canvas, { clientX: x, clientY: y, pointerType: 'touch', button: 0 })
      fireEvent.pointerUp(canvas, { clientX: x, clientY: y, pointerType: 'touch', button: 0 })
    })
    tap(300, 100) // второй стикер
    await waitFor(() => expect(onStickersMeasured).toHaveBeenLastCalledWith([[40, 30], [40, 20]]))
    expect(screen.getByText(/исключено: 1/)).toBeInTheDocument()
    tap(300, 100)
    await waitFor(() => expect(onStickersMeasured).toHaveBeenLastCalledWith([[40, 30], [30, 30], [40, 20]]))
  })

  it('обводка мышью добавляет свою рамку, нажатие на неё — удаляет', async () => {
    loadLayoutFile.mockResolvedValue(sourceOf(sheet()))
    const { rerender, onStickersMeasured } = setup()
    rerender({ file: pngFile() })
    await waitFor(() => expect(onStickersMeasured).toHaveBeenCalledTimes(1))
    const canvas = screen.getByRole('img')
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0 })
    act(() => {
      fireEvent.pointerDown(canvas, { clientX: 40, clientY: 240, pointerType: 'mouse', button: 0 })
      fireEvent.pointerMove(canvas, { clientX: 100, clientY: 280, pointerType: 'mouse', button: 0 })
      fireEvent.pointerMove(canvas, { clientX: 120, clientY: 300, pointerType: 'mouse', button: 0 })
      fireEvent.pointerUp(canvas, { clientX: 120, clientY: 300, pointerType: 'mouse', button: 0 })
    })
    await waitFor(() => expect(onStickersMeasured).toHaveBeenLastCalledWith([[40, 30], [30, 30], [40, 20], [20, 15]]))
    act(() => {
      fireEvent.pointerDown(canvas, { clientX: 60, clientY: 260, pointerType: 'mouse', button: 0 })
      fireEvent.pointerUp(canvas, { clientX: 60, clientY: 260, pointerType: 'mouse', button: 0 })
    })
    await waitFor(() => expect(onStickersMeasured).toHaveBeenLastCalledWith([[40, 30], [30, 30], [40, 20]]))
  })
})
