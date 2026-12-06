// R25.6: попап «Создать заказ» — реальная форма CreateOrderForm, внешние
// зависимости (Supabase, склад, селекты позиций) замоканы.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { calculate, DEFAULT_CALC_SETTINGS } from '../lib/calc'

let canFinance = false
const createOrder = vi.fn()
const replaceOrderItems = vi.fn()
const findOrCreateClientByName = vi.fn()
const uploadAttachment = vi.fn()
const captureError = vi.fn()

vi.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: () => ({ profile: { id: 'u1', role: 'manager', display_name: 'Анна' } }) }))
vi.mock('@/features/auth/hooks/useCanDo', () => ({ useCanDo: (p) => (p === 'view:finance' ? canFinance : true) }))
vi.mock('@/features/orders/hooks/useOrders', () => ({ createOrder: (...a) => createOrder(...a) }))
vi.mock('@/features/orders/hooks/useOrderItems', () => ({ replaceOrderItems: (...a) => replaceOrderItems(...a) }))
vi.mock('@/features/clients/hooks/useClients', () => ({ findOrCreateClientByName: (...a) => findOrCreateClientByName(...a) }))
vi.mock('@/features/production/hooks/usePackDesigns', () => ({ applyPackShapes: vi.fn() }))
vi.mock('@/features/warehouse/hooks/useMaterials', () => ({ useMaterials: () => ({ materials: [] }) }))
vi.mock('@/features/orders/lib/material-forecast', () => ({ forecastMaterials: () => [] }))
vi.mock('@/features/orders/lib/order-attachments', () => ({
  uploadAttachment: (...a) => uploadAttachment(...a), validatePreviewFile: () => null,
}))
vi.mock('@/shared/lib/sentry', async (importOriginal) => ({
  ...(await importOriginal()), captureError: (...a) => captureError(...a),
}))
vi.mock('@/features/orders/components/MaterialForecast', () => ({ MaterialForecast: () => null }))
vi.mock('@/features/orders/components/FilmSelect', () => ({
  FilmSelect: ({ label, value }) => <div data-testid="film-select">{label}:{value}</div>,
}))
vi.mock('@/features/orders/components/LaminationSelect', () => ({
  LaminationSelect: ({ label, value }) => <div data-testid="lam-select">{label}:{value || ''}</div>,
}))
vi.mock('@/features/orders/components/MontageFilmSelect', () => ({ MontageFilmSelect: () => null }))
vi.mock('@/features/contractors/components/ContractorSelect', () => ({ ContractorSelect: () => null }))
vi.mock('@/shared/lib/supabase', () => {
  const chain = {
    select: () => chain, lte: () => chain, order: () => chain, limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: { id: 7 }, error: null }),
  }
  return { supabase: { from: () => chain } }
})

const { CreateOrderModal } = await import('./CreateOrderModal')
const { toast } = await import('@/shared/stores/toast-store')

// jsdom не реализует scrollIntoView (форма прокручивает к первой ошибке).
Element.prototype.scrollIntoView = vi.fn()

const FILM = { id: 'f1', material_code: 'G', name: 'Orajet G' }

function renderModal(input, onClose = vi.fn(), props = {}) {
  const result = calculate({
    product: 'sticker', widthMm: 100, heightMm: 100, filmGroup: 'white', views: [500], options: {}, ...input,
  }, DEFAULT_CALC_SETTINGS)
  const utils = render(
    <MemoryRouter>
      <CreateOrderModal
        result={result} film={FILM} lam={null} labels={{ material: 'Белая плёнка' }}
        settings={DEFAULT_CALC_SETTINGS} onClose={onClose} {...props}
      />
    </MemoryRouter>,
  )
  return { ...utils, result, onClose }
}

/** Заказчик + срок (обязательные поля) → «Создать заказ». */
function fillRequiredAndSubmit(container) {
  fireEvent.change(screen.getByPlaceholderText('Имя или название компании'), { target: { value: 'ООО Ромашка' } })
  fireEvent.change(container.querySelector('input[name="deadline"]'), { target: { value: '2026-12-01' } })
  fireEvent.click(screen.getByRole('button', { name: 'Создать заказ' }))
}

const PACK3D = {
  product: 'pack', widthMm: 105, heightMm: 148, views: [100],
  options: { resin3d: true }, stickers: [[41, 21], [30, 30], [30, 30]],
}

describe('CreateOrderModal', () => {
  beforeEach(() => {
    canFinance = false
    createOrder.mockReset().mockResolvedValue({ id: 'o1', number: 42, custom_number: null })
    replaceOrderItems.mockReset().mockResolvedValue()
    findOrCreateClientByName.mockReset().mockResolvedValue({ id: 'c1' })
    uploadAttachment.mockReset().mockResolvedValue({ id: 'a1' })
    captureError.mockReset()
    vi.restoreAllMocks()
  })

  it('форма заполнена из расчёта и помечена «из расчёта»; цена скрыта без права на финансы', () => {
    const { container } = renderModal({ options: { resin3d: true, urgent: true } })
    expect(screen.getByText('Новый заказ из расчёта')).toBeInTheDocument()
    expect(screen.getAllByText('из расчёта').length).toBeGreaterThan(3)
    expect(container.querySelector('input[name="width_mm"]').value).toBe('100')
    expect(container.querySelector('input[name="qty"]').value).toBe('500')
    expect(container.querySelector('input[name="is_urgent"]').checked).toBe(true)
    expect(screen.getByTestId('film-select').textContent).toContain('f1')
    expect(container.querySelector('input[name="price_final"]')).toBeNull()
  })

  it('3 вида 100/200/200 → заказ с тремя видами и тиражом 500; цена и снимок пишутся без права на финансы', async () => {
    const { container, result, onClose } = renderModal({ views: [100, 200, 200], options: { resin3d: true, designEdit: true } })
    expect(container.querySelector('#items_count').value).toBe('3')
    fireEvent.change(screen.getByPlaceholderText('Имя или название компании'), { target: { value: 'ООО Ромашка' } })
    fireEvent.change(container.querySelector('input[name="deadline"]'), { target: { value: '2026-12-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Создать заказ' }))

    await waitFor(() => expect(createOrder).toHaveBeenCalledTimes(1))
    const payload = createOrder.mock.calls[0][0]
    expect(payload).toMatchObject({
      order_type: 'sticker3D',
      qty: 500,
      width_mm: 100,
      height_mm: 100,
      film_material_id: 'f1',
      film_type: 'G',
      design_status: 'needs_edit',
      price_final: result.totalRounded,
      client_id: 'c1',
    })
    expect(payload.price_per_unit).toBeCloseTo(result.pricePerUnit, 2)
    expect(payload.calc_snapshot).toMatchObject({
      settings_history_id: 7,
      total_rounded: result.totalRounded,
      calculated_by: { id: 'u1', name: 'Анна' },
      input: { views: [100, 200, 200], film_material_id: 'f1' },
    })
    expect(payload.calc_snapshot.detailed_text).toContain('Итого:')
    await waitFor(() => expect(replaceOrderItems).toHaveBeenCalledWith('o1', [
      { width_mm: 100, height_mm: 100, qty: 100 },
      { width_mm: 100, height_mm: 100, qty: 200 },
      { width_mm: 100, height_mm: 100, qty: 200 },
    ]))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('R27.3: ручные операции → примечание заказа; часы и ставка — в снимке', () => {
    const { container } = renderModal({ manualHours: 2, options: { manual: true } })
    expect(container.querySelector('textarea[name="notes"]').value).toBe('Ручные операции по расчёту: 2 ч')
  })

  it('те же проверки, что на странице: без заказчика и срока заказ не создаётся', async () => {
    renderModal({})
    fireEvent.click(screen.getByRole('button', { name: 'Создать заказ' }))
    expect((await screen.findAllByText('Укажите заказчика')).length).toBeGreaterThan(0)
    expect(createOrder).not.toHaveBeenCalled()
  })

  it('закрытие без изменений — сразу; с изменениями — подтверждение «Закрыть без сохранения?»', () => {
    const first = renderModal({})
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(first.onClose).toHaveBeenCalledTimes(1)
    first.unmount()

    const second = renderModal({})
    fireEvent.change(screen.getByPlaceholderText('Имя или название компании'), { target: { value: 'Клиент' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Закрыть' })[0])
    expect(second.onClose).not.toHaveBeenCalled()
    expect(screen.getByText('Закрыть без сохранения?')).toBeInTheDocument()
  })

  describe('R29: стикеры 3D-стикерпака и макет', () => {
    const LAYOUT = new File([new Uint8Array(1024)], 'maket.pdf', { type: 'application/pdf' })

    it('«Стикеров в паке» из расчёта; другое число — подсказка «В расчёте N», сохранение не блокируется', async () => {
      const { container, onClose } = renderModal(PACK3D, vi.fn(), { stickersSource: 'list' })
      const field = container.querySelector('input[name="stickers_per_pack"]')
      expect(field.value).toBe('3')
      expect(screen.queryByText(/В расчёте 3/)).toBeNull()

      fireEvent.change(field, { target: { value: '5' } })
      expect(screen.getByText('В расчёте 3 стикера')).toBeInTheDocument()

      fillRequiredAndSubmit(container)
      await waitFor(() => expect(createOrder).toHaveBeenCalledTimes(1))
      const payload = createOrder.mock.calls[0][0]
      expect(payload).toMatchObject({ order_type: 'stickerpack3D', stickers_per_pack: 5 })
      expect(payload.calc_snapshot).toMatchObject({
        version: 3,
        stickers_count: 3,
        input: {
          stickers: [[41, 21], [30, 30], [30, 30]],
          stickers_source: 'list',
          pack_sticker_rates: DEFAULT_CALC_SETTINGS.pack_stickers,
        },
      })
      await waitFor(() => expect(onClose).toHaveBeenCalled())
    })

    it('макет из замера прикрепляется к созданному заказу', async () => {
      const success = vi.spyOn(toast, 'success')
      const { container, onClose } = renderModal(PACK3D, vi.fn(), { layoutFile: LAYOUT, stickersSource: 'layout' })
      fillRequiredAndSubmit(container)
      await waitFor(() => expect(onClose).toHaveBeenCalled())
      expect(uploadAttachment).toHaveBeenCalledTimes(1)
      expect(uploadAttachment).toHaveBeenCalledWith('o1', LAYOUT, null, { kind: 'attachment', pathPrefix: 'calc-layout' })
      expect(success).toHaveBeenCalledTimes(1)
      expect(createOrder.mock.calls[0][0].calc_snapshot.input.stickers_source).toBe('layout')
    })

    it('без макета загрузки нет', async () => {
      const { container, onClose } = renderModal(PACK3D)
      fillRequiredAndSubmit(container)
      await waitFor(() => expect(onClose).toHaveBeenCalled())
      expect(uploadAttachment).not.toHaveBeenCalled()
    })

    it('макет не загрузился → тост об ошибке и Sentry; заказ создан, окно закрывается', async () => {
      const boom = new Error('storage down')
      uploadAttachment.mockRejectedValue(boom)
      const success = vi.spyOn(toast, 'success')
      const error = vi.spyOn(toast, 'error')
      const { container, onClose } = renderModal(PACK3D, vi.fn(), { layoutFile: LAYOUT })
      fillRequiredAndSubmit(container)
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
      expect(createOrder).toHaveBeenCalledTimes(1)
      expect(success).toHaveBeenCalledTimes(1)
      expect(error).toHaveBeenCalledWith('Заказ создан, макет не прикрепился. Прикрепите его вручную')
      expect(captureError).toHaveBeenCalledWith(boom, expect.objectContaining({
        tags: { source: 'CreateOrderModal.uploadLayout' },
      }))
      // Ошибка прикрепления — не ошибка создания: баннера «не удалось» нет.
      expect(error).toHaveBeenCalledTimes(1)
    })

    it('пока макет загружается, кнопка «Создать заказ» занята — второй заказ не уходит', async () => {
      let finish
      uploadAttachment.mockImplementation(() => new Promise((res) => { finish = res }))
      const { container, onClose } = renderModal(PACK3D, vi.fn(), { layoutFile: LAYOUT })
      fillRequiredAndSubmit(container)
      await waitFor(() => expect(uploadAttachment).toHaveBeenCalledTimes(1))
      fireEvent.click(screen.getByRole('button', { name: /Создать заказ/ }))
      expect(createOrder).toHaveBeenCalledTimes(1)
      expect(onClose).not.toHaveBeenCalled()
      finish({ id: 'a1' })
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
      expect(createOrder).toHaveBeenCalledTimes(1)
    })
  })
})
