import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render as rtlRender, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DEFAULT_CALC_SETTINGS } from '../lib/calc'

let canFinance = true
let canCreate = true
vi.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: () => ({ profile: { id: 'u1', role: 'manager' } }) }))
vi.mock('@/features/auth/hooks/useCanDo', () => ({ useCanDo: (p) => (p === 'view:finance' ? canFinance : p === 'order:create' ? canCreate : true) }))
// Попап с формой заказа проверяется отдельно (CreateOrderModal.test.jsx).
vi.mock('../components/CreateOrderModal', () => ({
  CreateOrderModal: ({ result, film, lam, layoutFile, stickersSource }) => (
    <div role="dialog" data-testid="create-order-modal">
      {result.orderType}|{result.qty}|{result.totalRounded}|{film?.id}|{lam?.id || 'none'}
      {stickersSource ? `|${stickersSource}|${layoutFile ? layoutFile.name : 'nofile'}` : ''}
    </div>
  ),
}))
// R29: замер по макету (canvas, worker, pdf.js) проверяется отдельно — здесь заглушка.
vi.mock('../components/LayoutMeasure', () => ({
  LayoutMeasure: ({ onStickersMeasured, onFileChange }) => (
    <div data-testid="layout-measure">
      <button type="button" onClick={() => {
        onFileChange?.(new File(['x'], 'maket.png', { type: 'image/png' }))
        onStickersMeasured([[41, 21], [26, 19]])
      }}>
        Замерить (заглушка)
      </button>
    </div>
  ),
}))
let extra = {}
vi.mock('../hooks/useCalculatorSettings', () => ({
  useCalculatorSettings: () => ({
    settings: DEFAULT_CALC_SETTINGS,
    materials: [],
    prices: new Map(),
    nfcRow: null,
    films: [
      { id: 'f1', type: 'film', name: 'Orajet 3640 G 1.26', calc_price_group: 'white', calc_display_name: 'Белая глянцевая плёнка' },
      { id: 'f2', type: 'film', name: 'Holo 1.0', calc_price_group: 'holo', calc_display_name: null },
      { id: 'f3', type: 'film', name: 'Без группы', calc_price_group: null },
    ],
    laminations: [{ id: 'l1', type: 'lam_film', name: 'Lam M', material_code: 'matte' }],
    loading: false,
    error: null,
    refetch: vi.fn(),
    ...extra,
  }),
}))

const { default: CalculatorPage } = await import('./CalculatorPage')

function render(ui, { state } = {}) {
  return rtlRender(<MemoryRouter initialEntries={[{ pathname: '/calculator', state }]}>{ui}</MemoryRouter>)
}

describe('CalculatorPage', () => {
  beforeEach(() => { canFinance = true; canCreate = true; extra = {}; localStorage.clear() })

  it('по умолчанию считает контрольный расчёт 1 (100×100, 500 шт)', () => {
    render(<CalculatorPage />)
    expect(screen.getAllByText('10 651 ₽').length).toBeGreaterThan(0)
    expect(screen.getAllByText('21,3 ₽').length).toBeGreaterThan(0)
    // R27.2: позиция без группы и без цены склада — неактивна, с подсказкой
    expect(screen.getByRole('option', { name: 'Без группы — единица не м/м²' })).toBeDisabled()
    expect(screen.getByLabelText('Материал').tagName).toBe('SELECT')
  })

  it('без view:finance себестоимости и наценки нет', () => {
    canFinance = false
    render(<CalculatorPage />)
    expect(screen.queryByText(/Себест/)).toBeNull()
    expect(screen.queryByText('Наценка')).toBeNull()
  })

  it('с view:finance себестоимость видна и скрывается глазом', () => {
    render(<CalculatorPage />)
    expect(screen.getByText('Себест. 1 шт')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Скрыть себестоимость' }))
    expect(screen.queryByText('Себест. 1 шт')).toBeNull()
  })

  it('тираж «15» на выходе из поля становится 20; «150» набирается', () => {
    render(<CalculatorPage />)
    const qty = screen.getByLabelText('Тираж, шт')
    fireEvent.change(qty, { target: { value: '150' } })
    expect(qty.value).toBe('150')
    fireEvent.change(qty, { target: { value: '15' } })
    fireEvent.blur(qty)
    expect(qty.value).toBe('20')
  })

  it('+ вид делит тираж и добавляет 1 000 ₽', () => {
    render(<CalculatorPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Больше видов' }))
    expect(screen.getByLabelText('Вид 1, шт').value).toBe('250')
    expect(screen.getAllByText('11 651 ₽').length).toBeGreaterThan(0)
  })

  it('«Создать заказ» открывает попап с текущим расчётом (право order:create)', () => {
    render(<CalculatorPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Создать заказ' }))
    expect(screen.getByTestId('create-order-modal').textContent).toBe('sticker_kiss|500|10651|f1|none')
  })

  it('без order:create кнопки «Создать заказ» нет', () => {
    canCreate = false
    render(<CalculatorPage />)
    expect(screen.queryByRole('button', { name: 'Создать заказ' })).toBeNull()
  })

  it('«Открыть в калькуляторе»: расчёт восстанавливается из state роутера', () => {
    const calcRestore = {
      product: 'sticker', width: '100', height: '100', filmId: 'f1', lamId: null,
      views: [100, 200, 200], options: { designEdit: true, montage: true },
    }
    render(<CalculatorPage />, { state: { calcRestore } })
    expect(screen.getByLabelText('Вид 3, шт').value).toBe('200')
    expect(screen.getByLabelText('Тираж, шт').value).toBe('500')
    // Контрольный расчёт А.4 №5 (3 вида + правка + монтаж) — 17 151 ₽.
    expect(screen.getAllByText('17 151 ₽').length).toBeGreaterThan(0)
  })

  describe('R27: материал по цене склада, NFC, ручные операции', () => {
    const PAPER = { id: 'p1', type: 'paper', name: 'Бумага Ситилайт', unit: 'm', roll_width_m: 1.27, calc_price_group: null, group: 'Бумага в рулонах', groupRank: 1 }
    const NFC = { id: 'nfc', name: 'NFC-метки (NTAG216)', stock_qty: 303, category_id: 'kit' }
    const prices = new Map([['p1', { id: 'p1', unit: 'm', roll_width_m: 1.27, price_cm2_raw: 185.35 / 12700 }]])

    function withWarehouse(more = {}) {
      extra = {
        films: [PAPER, { id: 'f1', type: 'film', name: 'Orajet', calc_price_group: 'white' }],
        prices,
        materials: [NFC],
        ...more,
      }
    }

    it('бумага по цене склада: 50×50, 300 шт, резка → 1 866 ₽; серая ₽/см² с view:finance', () => {
      withWarehouse()
      render(<CalculatorPage />, {
        state: { calcRestore: { product: 'sticker', width: '50', height: '50', filmId: 'p1', views: [300], options: { cut: true } } },
      })
      expect(screen.getAllByText('1 866 ₽').length).toBeGreaterThan(0)
      expect(screen.getByText(/0,0219 ₽\/см² · по цене склада/)).toBeInTheDocument()
      expect(screen.getByText('Разбивка себестоимости 1 см²')).toBeInTheDocument()
    })

    it('без view:finance ₽/см² и разбивки нет', () => {
      canFinance = false
      withWarehouse()
      render(<CalculatorPage />)
      expect(screen.queryByText(/₽\/см²/)).toBeNull()
      expect(screen.queryByText('Разбивка себестоимости 1 см²')).toBeNull()
    })

    it('NFC без позиции в настройках — переключатель неактивен с подсказкой', () => {
      render(<CalculatorPage />)
      expect(screen.getByLabelText(/NFC-метка/)).toBeDisabled()
      expect(screen.getByText('Позиция NFC-метки не задана в настройках')).toBeInTheDocument()
    })

    it('NFC с ценой: надбавка в итоге, строка NFC в разбивке, «На складе N шт» при нехватке', () => {
      withWarehouse({
        settings: { ...DEFAULT_CALC_SETTINGS, nfc_material_id: 'nfc' },
        nfcRow: { id: 'nfc', is_nfc: true, nfc_unit_price: 6.82, archived: false },
      })
      render(<CalculatorPage />)
      const toggle = screen.getByLabelText(/NFC-метка/)
      expect(toggle).not.toBeDisabled()
      fireEvent.click(toggle)
      expect(screen.getByText('NFC-метка, ₽/шт')).toBeInTheDocument()
      expect(screen.getByText('На складе 303 шт — меньше тиража')).toBeInTheDocument()
      expect(screen.getByText('Дополнительно:')).toBeInTheDocument()
    })

    it('ручные операции: поле «Часов», сумма в итоге', () => {
      render(<CalculatorPage />)
      fireEvent.click(screen.getByLabelText(/Ручные операции/))
      const hours = screen.getByLabelText('Часов')
      expect(hours.value).toBe('1')
      fireEvent.change(hours, { target: { value: '2' } })
      fireEvent.blur(hours)
      // 10 651 + 2 × 500
      expect(screen.getAllByText('11 651 ₽').length).toBeGreaterThan(0)
      expect(screen.getByText('2 ч × 500 ₽')).toBeInTheDocument()
    })
  })

  describe('R29: стикеры в 3D-стикерпаке', () => {
    // К1: 3D-стикерпак 105×148, белая, 500 шт, 8 стикеров 30×30 («Одного размера»).
    const PACK3D = { product: 'pack', width: '105', height: '148', filmId: 'f1', views: [500], options: { resin3d: true } }
    const EIGHT = { stickers: Array.from({ length: 8 }, () => [30, 30]), stickersMode: 'same' }
    const renderPack = (more = {}) => render(<CalculatorPage />, { state: { calcRestore: { ...PACK3D, ...EIGHT, ...more } } })
    const renderPackEmpty = () => render(<CalculatorPage />, { state: { calcRestore: PACK3D } })
    const blockTitle = () => screen.queryByRole('heading', { name: 'Стикеры в паке' })

    it('блок виден только у стикерпака с 3D заливкой', () => {
      render(<CalculatorPage />)
      expect(blockTitle()).toBeNull()
      fireEvent.click(screen.getByRole('tab', { name: 'Стикерпак' }))
      expect(blockTitle()).toBeNull()
      fireEvent.click(screen.getByLabelText(/3D заливка/))
      expect(blockTitle()).toBeInTheDocument()
      fireEvent.click(screen.getByRole('tab', { name: 'Стикер' }))
      expect(blockTitle()).toBeNull()
    })

    it('новый 3D-стикерпак: число стикеров не задано — цены нет, «+» ставит 1', () => {
      renderPackEmpty()
      expect(screen.getByRole('radio', { name: 'Одного размера' })).toHaveAttribute('aria-checked', 'true')
      expect(screen.getByLabelText('Стикеров в паке').value).toBe('')
      expect(screen.getByLabelText('Ширина стикера, мм').value).toBe('30')
      expect(screen.getAllByText('Укажите стикеры в паке').length).toBeGreaterThan(0)
      expect(screen.getByRole('button', { name: 'Создать заказ' })).toBeDisabled()
      expect(screen.queryByText('Размер стикера — от 3 до 500 мм')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Больше стикеров' }))
      expect(screen.getByLabelText('Стикеров в паке').value).toBe('1')
      // К6-подобно: 1 стикер — цена появилась, заказ можно создать.
      expect(screen.getByRole('button', { name: 'Создать заказ' })).not.toBeDisabled()
    })

    it('8 стикеров 30×30: К1 — 191,5 ₽/шт, 95 758 ₽, таблица по числу стикеров', () => {
      renderPack()
      expect(screen.getByRole('radio', { name: 'Одного размера' })).toHaveAttribute('aria-checked', 'true')
      expect(screen.getByLabelText('Стикеров в паке').value).toBe('8')
      expect(screen.getAllByText('191,5 ₽').length).toBeGreaterThan(0)
      expect(screen.getAllByText('95 758 ₽').length).toBeGreaterThan(0)
      expect(screen.getByText('8 стикеров · 72 см² · занято 46 % листа')).toBeInTheDocument()
      expect(screen.getByText('Цена пака по числу стикеров')).toBeInTheDocument()
      // Строки 1…17 (155,4 см² / 9 см²), текущая — 8.
      const current = document.querySelector('tr[aria-current="true"] td')
      expect(current?.textContent).toBe('8')
      expect(screen.getByRole('columnheader', { name: 'Тираж 500 шт' })).toBeInTheDocument()
      expect(screen.getByRole('columnheader', { name: 'Себест. пака' })).toBeInTheDocument()
    })

    it('разбивка себестоимости: «Лист» и «Стикеры: смола и заливка» на 1 пак', () => {
      renderPack()
      expect(screen.getByText('Лист, ₽ на 1 пак')).toBeInTheDocument()
      expect(screen.getByText('24,9 ₽')).toBeInTheDocument()
      expect(screen.getByText('Стикеры: смола и заливка, ₽ на 1 пак')).toBeInTheDocument()
      expect(screen.getByText('66,4 ₽')).toBeInTheDocument()
    })

    it('без view:finance — ни разбивки, ни себестоимости в таблице по числу стикеров', () => {
      canFinance = false
      renderPack()
      expect(screen.getByText('Цена пака по числу стикеров')).toBeInTheDocument()
      expect(screen.queryByRole('columnheader', { name: 'Себест. пака' })).toBeNull()
      expect(screen.queryByText('Лист, ₽ на 1 пак')).toBeNull()
    })

    it('без стикеров: «Укажите стикеры в паке», кнопки копирования и заказа отключены, сумм нет', () => {
      renderPack()
      fireEvent.click(screen.getByRole('radio', { name: 'Список размеров' }))
      expect(screen.getAllByText('Укажите стикеры в паке').length).toBeGreaterThan(0)
      for (const b of screen.getAllByRole('button', { name: 'Скопировать' })) expect(b).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Скопировать подробно' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Создать заказ' })).toBeDisabled()
      // Ни таблицы тиражей, ни таблицы по числу стикеров; на чипах опций сумм нет.
      expect(screen.queryAllByRole('table')).toHaveLength(0)
      expect(screen.queryByText(/^[+−][\d\s]+ ₽$/)).toBeNull()
      expect(screen.queryByText('95 758 ₽')).toBeNull()
    })

    it('размер стикера вне 3–500 мм — подсказка и режим обязательности', () => {
      renderPack()
      fireEvent.change(screen.getByLabelText('Ширина стикера, мм'), { target: { value: '2' } })
      expect(screen.getByText('Размер стикера — от 3 до 500 мм')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Создать заказ' })).toBeDisabled()
    })

    it('список размеров: строки вне диапазона не учитываются', () => {
      renderPack()
      fireEvent.click(screen.getByRole('radio', { name: 'Список размеров' }))
      const list = screen.getByLabelText('Размеры стикеров, мм')
      expect(list).toHaveAttribute('placeholder', '1. 41 × 21\n2. 26 × 19\n3. 34 × 24')
      fireEvent.change(list, { target: { value: '1. 41 × 21\n2. 2 × 30\n3. 26 × 19\n4. 34 × 24' } })
      expect(screen.getByText('Не учтено строк: 1 (размер от 3 до 500 мм)')).toBeInTheDocument()
      // К3: 41×21, 26×19, 34×24 → 97,8 ₽/шт, 48 913 ₽.
      expect(screen.getAllByText('97,8 ₽').length).toBeGreaterThan(0)
      expect(screen.getAllByText('48 913 ₽').length).toBeGreaterThan(0)
      expect(screen.getByText(/^3 стикера · /)).toBeInTheDocument()
    })

    it('состояние блока сохраняется, когда 3D выключили и включили снова', () => {
      renderPack()
      fireEvent.click(screen.getByRole('button', { name: 'Больше стикеров' }))
      fireEvent.click(screen.getByRole('button', { name: 'Больше стикеров' }))
      expect(screen.getByLabelText('Стикеров в паке').value).toBe('10')
      fireEvent.click(screen.getByLabelText(/3D заливка/))
      expect(blockTitle()).toBeNull()
      fireEvent.click(screen.getByLabelText(/3D заливка/))
      expect(screen.getByLabelText('Стикеров в паке').value).toBe('10')
    })

    it('восстановление расчёта со стикерами заполняет список', () => {
      renderPack({ stickers: [[41, 21]], stickersMode: 'list' })
      expect(screen.getByRole('radio', { name: 'Список размеров' })).toHaveAttribute('aria-checked', 'true')
      expect(screen.getByLabelText('Размеры стикеров, мм').value).toBe('1. 41 × 21')
      expect(screen.getByText(/^1 стикер · 8,6 см²/)).toBeInTheDocument()
      expect(screen.queryAllByText('Укажите стикеры в паке')).toHaveLength(0)
    })

    it('расчёт по прежней формуле: сообщение, пока стикеры не указаны', () => {
      render(<CalculatorPage />, { state: { calcRestore: { ...PACK3D, legacyFormula: true } } })
      expect(screen.getByText('Расчёт сделан по прежней формуле. Укажите стикеры, чтобы пересчитать')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Создать заказ' })).toBeDisabled()
      fireEvent.change(screen.getByLabelText('Размеры стикеров, мм'), { target: { value: '30 × 30' } })
      expect(screen.queryByText('Расчёт сделан по прежней формуле. Укажите стикеры, чтобы пересчитать')).toBeNull()
      expect(screen.getByRole('button', { name: 'Создать заказ' })).not.toBeDisabled()
    })

    it('«Создать заказ» передаёт способ ввода; файл макета — только в режиме «Из макета»', () => {
      const { unmount } = renderPack()
      fireEvent.click(screen.getByRole('button', { name: 'Создать заказ' }))
      expect(screen.getByTestId('create-order-modal').textContent).toBe('stickerpack3D|500|95758|f1|none|same|nofile')
      unmount()

      renderPack()
      fireEvent.click(screen.getByRole('radio', { name: 'Из макета' }))
      fireEvent.click(screen.getByRole('button', { name: 'Замерить (заглушка)' }))
      expect(screen.getByLabelText('Размеры по макету, мм').value).toBe('1. 41 × 21\n2. 26 × 19')
      fireEvent.click(screen.getByRole('button', { name: 'Создать заказ' }))
      expect(screen.getByTestId('create-order-modal').textContent).toMatch(/\|layout\|maket\.png$/)
    })
  })
})
