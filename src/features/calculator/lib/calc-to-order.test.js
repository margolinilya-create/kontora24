import { describe, it, expect } from 'vitest'
import { calculate, DEFAULT_CALC_SETTINGS } from './calc'
import { getOrderRoute } from '@/shared/constants'
import {
  mapCalcToOrder, buildCalcSnapshot, orderPricePerUnit, calcPriceDiff,
  restoreCalcState, designStatusFor, CALC_SNAPSHOT_VERSION,
} from './calc-to-order'

const S = DEFAULT_CALC_SETTINGS
const FILM = { id: 'film-1', material_code: 'Holo', name: 'Holo 1.27' }
const LAM = { id: 'lam-1', material_code: 'matte', name: 'Матовая 1.27' }

function calc(input) {
  return calculate({ widthMm: 100, heightMm: 100, filmGroup: 'white', views: [500], options: {}, product: 'sticker', ...input }, S)
}

describe('mapCalcToOrder — таблица 6.2', () => {
  it('стикер без 3D + поштучная резка → sticker_cut, needs_individual_cut', () => {
    const { values } = mapCalcToOrder(calc({ options: { cut: true } }))
    expect(values.order_type).toBe('sticker_cut')
    expect(values.needs_individual_cut).toBe(true)
  })

  it('стикер без 3D без резки → sticker_kiss', () => {
    const { values } = mapCalcToOrder(calc({ options: {} }))
    expect(values.order_type).toBe('sticker_kiss')
    expect(values.needs_individual_cut).toBe(false)
  })

  it('стикер + 3D → sticker3D, резка как в расчёте', () => {
    expect(mapCalcToOrder(calc({ options: { resin3d: true, cut: true } })).values)
      .toMatchObject({ order_type: 'sticker3D', needs_individual_cut: true })
    expect(mapCalcToOrder(calc({ options: { resin3d: true } })).values)
      .toMatchObject({ order_type: 'sticker3D', needs_individual_cut: false })
  })

  it('стикерпак / 3D стикерпак', () => {
    expect(mapCalcToOrder(calc({ product: 'pack' })).values.order_type).toBe('stickerpack')
    const pack3d = mapCalcToOrder(calc({ product: 'pack', options: { resin3d: true } }))
    expect(pack3d.values.order_type).toBe('stickerpack3D')
    expect(pack3d.values.needs_individual_cut).toBe(false)
    expect(pack3d.prefilledKeys).not.toContain('needs_individual_cut')
  })

  it('размер и тираж одного вида', () => {
    const { values, variants } = mapCalcToOrder(calc({ widthMm: 50, heightMm: 70, views: [300] }))
    expect(values).toMatchObject({ width_mm: 50, height_mm: 70, qty: 300 })
    expect(variants).toEqual([])
  })

  it('3 вида 100/200/200 → три вида с общим размером, тираж 500', () => {
    const { values, variants, prefilledKeys } = mapCalcToOrder(calc({ views: [100, 200, 200] }))
    expect(values.qty).toBe(500)
    expect(variants).toEqual([
      { width_mm: '', height_mm: '', qty: '100' },
      { width_mm: '', height_mm: '', qty: '200' },
      { width_mm: '', height_mm: '', qty: '200' },
    ])
    expect(prefilledKeys).toContain('variants')
  })

  it('плёнка — та же позиция склада, film_type из кода', () => {
    const { values } = mapCalcToOrder(calc({}), { film: FILM })
    expect(values.film_material_id).toBe('film-1')
    expect(values.film_type).toBe('Holo')
    // R27.2 (ТЗ 4.3): позиция без кода (бумага) → film_type пусто, позиция заполнена.
    const paper = mapCalcToOrder(calc({}), { film: { id: 'f2' } }).values
    expect(paper.film_type).toBeNull()
    expect(paper.film_material_id).toBe('f2')
  })

  it('ламинация — та же позиция; без опции — пусто', () => {
    const on = mapCalcToOrder(calc({ options: { lamination: true } }), { lam: LAM }).values
    expect(on).toMatchObject({ lam_material_id: 'lam-1', lam_type: 'matte' })
    const off = mapCalcToOrder(calc({}), { lam: LAM }).values
    expect(off).toMatchObject({ lam_material_id: null, lam_type: '' })
  })

  it('ламинация без кода позиции → lam_type glossy (ревью R25: need_lam не теряется)', () => {
    const { values } = mapCalcToOrder(calc({ options: { lamination: true } }), { lam: { id: 'lam-2' } })
    expect(values).toMatchObject({ lam_material_id: 'lam-2', lam_type: 'glossy' })
  })

  it('монтажная плёнка → needs_montage_film, позиция по умолчанию', () => {
    const { values } = mapCalcToOrder(calc({ options: { montage: true } }))
    expect(values).toMatchObject({ needs_montage_film: true, montage_material_id: null })
  })

  it('срочность / пакетик / партнёр', () => {
    const { values } = mapCalcToOrder(calc({ options: { urgent: true, bag: true, partner: true } }))
    expect(values).toMatchObject({ is_urgent: true, bopp_bag: true, is_partner: true })
    expect(mapCalcToOrder(calc({})).values).toMatchObject({ is_urgent: false, bopp_bag: false, is_partner: false })
  })

  it('3D стикерпак всегда с БОПП-пакетом (как в форме)', () => {
    expect(mapCalcToOrder(calc({ product: 'pack', options: { resin3d: true } })).values.bopp_bag).toBe(true)
  })

  it('дизайн макета: разработка / правка / предоставлен', () => {
    expect(mapCalcToOrder(calc({ options: { design: true, designEdit: true } })).values.design_status).toBe('needs_development')
    expect(mapCalcToOrder(calc({ options: { design: true } })).values.design_status).toBe('needs_development')
    expect(mapCalcToOrder(calc({ options: { designEdit: true } })).values.design_status).toBe('needs_edit')
    expect(mapCalcToOrder(calc({})).values.design_status).toBe('provided')
    expect(designStatusFor()).toBe('provided')
  })

  it('стоимость = итого расчёта (округлено до рубля)', () => {
    const r = calc({})
    expect(mapCalcToOrder(r).values.price_final).toBe(10651)
    expect(r.totalRounded).toBe(10651)
  })
})

describe('buildCalcSnapshot', () => {
  it('содержит дату, автора, историю настроек, входные данные, цену, себестоимость, наценку и текст', () => {
    const r = calc({ product: 'pack', filmGroup: 'holo', widthMm: 105, heightMm: 148, views: [200], options: { resin3d: true, lamination: true } })
    const now = new Date('2026-11-17T10:00:00Z')
    const snap = buildCalcSnapshot(r, {
      film: FILM, lam: LAM, labels: { material: 'Голографическая плёнка', lamination: 'Матовая' },
      detailedText: 'Расчёт…', author: { id: 'u1', name: 'Менеджер' }, settingsHistoryId: 42, now,
    })
    expect(snap).toMatchObject({
      version: CALC_SNAPSHOT_VERSION,
      calculated_at: '2026-11-17T10:00:00.000Z',
      calculated_by: { id: 'u1', name: 'Менеджер' },
      settings_history_id: 42,
      order_type: 'stickerpack3D',
      qty: 200,
      total_rounded: r.totalRounded,
      price_per_unit: r.pricePerUnit,
      cost_total: r.costTotal,
      markup: r.markup,
      detailed_text: 'Расчёт…',
    })
    expect(snap.input).toMatchObject({
      product: 'pack', width_mm: 105, height_mm: 148, film_group: 'holo',
      film_material_id: 'film-1', film_name: 'Голографическая плёнка',
      lam_material_id: 'lam-1', lam_name: 'Матовая', views: [200],
    })
    expect(snap.input.options.resin3d).toBe(true)
    // JSON-сериализуемо (уходит в jsonb).
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap)
  })

  it('без ламинации позиция ламинации не сохраняется', () => {
    const snap = buildCalcSnapshot(calc({}), { lam: LAM })
    expect(snap.input.lam_material_id).toBeNull()
    expect(snap.settings_history_id).toBeNull()
    expect(snap.calculated_by).toBeNull()
  })
})

describe('orderPricePerUnit', () => {
  const snap = buildCalcSnapshot(calc({}))
  it('цена и тираж как в расчёте → цена за штуку из расчёта', () => {
    expect(orderPricePerUnit(snap, 10651, 500)).toBe(Math.round(snap.price_per_unit * 100) / 100)
  })
  it('цену изменили → пересчёт от стоимости', () => {
    expect(orderPricePerUnit(snap, 12000, 500)).toBe(24)
  })
  it('тираж изменили → пересчёт', () => {
    expect(orderPricePerUnit(snap, 10651, 1000)).toBe(10.65)
  })
  it('без цены → null', () => {
    expect(orderPricePerUnit(snap, '', 500)).toBeNull()
    expect(orderPricePerUnit(null, 1000, 0)).toBeNull()
  })
})

describe('calcPriceDiff', () => {
  const snap = { total_rounded: 36751 }
  it('цена совпадает → нет пометки', () => {
    expect(calcPriceDiff({ price_final: 36751, calc_snapshot: snap })).toBeNull()
    expect(calcPriceDiff({ price_final: '36751.00', calc_snapshot: snap })).toBeNull()
  })
  it('цена изменена → пометка с расчётной суммой', () => {
    expect(calcPriceDiff({ price_final: 35000, calc_snapshot: snap })).toEqual({ calcTotal: 36751, orderTotal: 35000, diff: -1751 })
  })
  it('нет снимка или цены (маска без view:finance) → null', () => {
    expect(calcPriceDiff({ price_final: 1 })).toBeNull()
    expect(calcPriceDiff({ price_final: null, calc_snapshot: snap })).toBeNull()
  })
})

describe('restoreCalcState', () => {
  it('снимок → состояние калькулятора, пересчёт даёт ту же цену', () => {
    const input = { product: 'sticker', filmGroup: 'white', widthMm: 100, heightMm: 100, views: [100, 200, 200], options: { urgent: true, designEdit: true } }
    const r = calc(input)
    const state = restoreCalcState(buildCalcSnapshot(r, { film: FILM }))
    expect(state).toMatchObject({ product: 'sticker', width: '100', height: '100', filmId: 'film-1', lamId: null, views: [100, 200, 200] })
    expect(state.options).toMatchObject({ urgent: true, designEdit: true, cut: false })
    const again = calculate({ product: state.product, widthMm: 100, heightMm: 100, filmGroup: 'white', views: state.views, options: state.options }, S)
    expect(again.totalRounded).toBe(r.totalRounded)
  })
  it('битый снимок → null', () => {
    expect(restoreCalcState(null)).toBeNull()
    expect(restoreCalcState({ input: { views: [] } })).toBeNull()
  })
})

describe('R27: NFC-метка, ручные операции, снимок v2', () => {
  const NFC = { id: 'nfc-1', category_id: 'cat-kit', name: 'NFC-метки (NTAG216)' }
  const pack = (opts, extra = {}) => calc({
    product: 'pack', widthMm: 105, heightMm: 148, views: [100, 50],
    nfcPrice: 75 / 11, manualHours: 2, options: { resin3d: true, ...opts }, ...extra,
  })

  it('NFC → доп. материал заказа { категория: позиция }, bopp_bag не ставится', () => {
    const { values, extraSelection } = mapCalcToOrder(calc({ nfcPrice: 6.82, options: { nfc: true } }), { nfc: NFC })
    expect(extraSelection).toEqual({ 'cat-kit': 'nfc-1' })
    expect(values.bopp_bag).toBe(false)
    expect(mapCalcToOrder(calc({ nfcPrice: 6.82 }), { nfc: NFC }).extraSelection).toEqual({})
  })

  it('ручные операции → примечание заказа', () => {
    const { values, prefilledKeys } = mapCalcToOrder(pack({ manual: true }))
    expect(values.notes).toBe('Ручные операции по расчёту: 2 ч')
    expect(prefilledKeys).toContain('notes')
    expect(mapCalcToOrder(pack({ manual: true }, { manualHours: 1.5 })).values.notes).toBe('Ручные операции по расчёту: 1,5 ч')
    expect(mapCalcToOrder(pack({})).values.notes).toBeUndefined()
  })

  it('снимок v2: цена материала, NFC, часы и ставка', () => {
    const r = pack({ urgent: true, nfc: true, manual: true })
    const snap = buildCalcSnapshot(r, { nfc: NFC })
    expect(snap.version).toBe(CALC_SNAPSHOT_VERSION)
    expect(snap.input).toMatchObject({
      material_price_cm2: null, material_price_source: 'group',
      nfc_material_id: 'nfc-1', nfc_price: 75 / 11, manual_hours: 2, manual_rate: 500,
    })
    expect(snap.total_rounded).toBe(40450)
    expect(Math.round(snap.nfc_per_unit_delta * 10) / 10).toBe(21.3)
    const paper = buildCalcSnapshot(calc({ materialPriceCm2: 185.35 / (1.27 * 10000) }), {})
    expect(paper.input.material_price_source).toBe('warehouse')
    expect(paper.input.material_price_cm2).toBeCloseTo(0.014594, 6)
  })

  it('restoreCalcState читает v2: опции nfc/manual и часы', () => {
    const r = pack({ urgent: true, nfc: true, manual: true }, { manualHours: 2.5 })
    const state = restoreCalcState(buildCalcSnapshot(r, { nfc: NFC }))
    expect(state.options).toMatchObject({ urgent: true, nfc: true, manual: true })
    expect(state.manualHours).toBe(2.5)
  })

  it('NFC списывается на упаковке без bopp_bag: packaging есть в v2-маршруте каждого типа калькулятора', () => {
    for (const product of ['sticker', 'pack']) {
      for (const resin3d of [false, true]) {
        for (const cut of [false, true]) {
          const r = calc({ product, nfcPrice: 6.82, options: { resin3d, cut, nfc: true } })
          const { values } = mapCalcToOrder(r, { nfc: NFC })
          const route = getOrderRoute({ ...values, route_version: 2, is_subcontract: false })
          expect(route, `${values.order_type}`).toContain('packaging')
        }
      }
    }
  })

  it('restoreCalcState читает v1 (заказы до релиза R27): без новых опций', () => {
    const v1 = {
      version: 1,
      input: {
        product: 'pack', width_mm: 105, height_mm: 148, film_group: 'white',
        film_material_id: 'film-1', film_name: 'Белая плёнка', lam_material_id: null, lam_name: null,
        views: [100, 100], options: { resin3d: true, lamination: false, urgent: true, cut: true },
      },
      qty: 200, total_rounded: 36751,
    }
    const state = restoreCalcState(v1)
    expect(state).toMatchObject({ product: 'pack', width: '105', height: '148', filmId: 'film-1', views: [100, 100], manualHours: null })
    expect(state.options).toMatchObject({ resin3d: true, urgent: true, cut: false, nfc: false, manual: false })
  })
})

describe('R29: стикеры 3D-стикерпака — снимок v3, форма, восстановление', () => {
  const STICKERS = [[41, 21], [30, 30], [55.5, 20]]
  const pack3d = (extra = {}) => calc({
    product: 'pack', widthMm: 105, heightMm: 148, views: [200],
    options: { resin3d: true }, stickers: STICKERS, ...extra,
  })
  const SNAP_ONLY_KEYS = ['stickers_count', 'stickers_area_cm2', 'stickers_cost', 'sheet_cost']
  const INPUT_ONLY_KEYS = ['stickers', 'stickers_source', 'pack_sticker_rates']

  it('версия снимка — 3', () => {
    expect(CALC_SNAPSHOT_VERSION).toBe(3)
  })

  it('снимок 3D-пака со стикерами: размеры, источник, ставки g(s), итоги по стикерам', () => {
    const r = pack3d()
    expect(r.perSticker).toBe(true)
    const settings = { pack_stickers: { small_fix: 3, small_rate: '0.6' } }
    const snap = buildCalcSnapshot(r, { stickersSource: 'layout', settings })
    expect(snap.version).toBe(3)
    expect(snap.input.stickers).toEqual(STICKERS)
    expect(snap.input.stickers_source).toBe('layout')
    // Нормализованные настройки: незаданные ставки — по умолчанию.
    expect(snap.input.pack_sticker_rates).toEqual({
      small_fix: 3, small_rate: 0.6,
      big_fix: DEFAULT_CALC_SETTINGS.pack_stickers.big_fix,
      big_rate: DEFAULT_CALC_SETTINGS.pack_stickers.big_rate,
    })
    expect(snap.stickers_count).toBe(3)
    expect(snap.stickers_area_cm2).toBeCloseTo(r.stickersArea, 10)
    expect(snap.stickers_cost).toBeCloseTo(r.stickersCost, 10)
    expect(snap.sheet_cost).toBeCloseTo(r.sheetCost, 10)
    // Снимок не держит ссылки на массивы результата и сериализуется в jsonb.
    expect(snap.input.stickers).not.toBe(r.input.stickers)
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap)
  })

  it('без настроек — ставки по умолчанию; неизвестный источник → null', () => {
    const snap = buildCalcSnapshot(pack3d(), { stickersSource: 'paste' })
    expect(snap.input.pack_sticker_rates).toEqual(DEFAULT_CALC_SETTINGS.pack_stickers)
    expect(snap.input.stickers_source).toBeNull()
    for (const src of ['same', 'list', 'layout']) {
      expect(buildCalcSnapshot(pack3d(), { stickersSource: src }).input.stickers_source).toBe(src)
    }
  })

  it('остальная продукция: полей стикеров в снимке нет (в т.ч. 3D-пак без стикеров и стикер со стикерами)', () => {
    const cases = [
      calc({}),
      calc({ options: { resin3d: true }, stickers: STICKERS }),
      calc({ product: 'pack', stickers: STICKERS }),
      calc({ product: 'pack', options: { resin3d: true } }),
    ]
    for (const r of cases) {
      expect(r.perSticker).toBe(false)
      const snap = buildCalcSnapshot(r, { stickersSource: 'list' })
      for (const k of SNAP_ONLY_KEYS) expect(snap, k).not.toHaveProperty(k)
      for (const k of INPUT_ONLY_KEYS) expect(snap.input, k).not.toHaveProperty(k)
    }
  })

  it('форма заказа: stickers_per_pack = число стикеров, метка «из расчёта»', () => {
    const { values, prefilledKeys } = mapCalcToOrder(pack3d())
    expect(values.order_type).toBe('stickerpack3D')
    expect(values.stickers_per_pack).toBe(3)
    expect(prefilledKeys).toContain('stickers_per_pack')
  })

  it('форма заказа: у остальной продукции stickers_per_pack не заполняется', () => {
    for (const r of [calc({}), calc({ product: 'pack' }), calc({ product: 'pack', options: { resin3d: true } })]) {
      const { values, prefilledKeys } = mapCalcToOrder(r)
      expect(values).not.toHaveProperty('stickers_per_pack')
      expect(prefilledKeys).not.toContain('stickers_per_pack')
    }
  })

  it('restoreCalcState v3: стикеры списком, пересчёт даёт ту же цену', () => {
    const r = pack3d({ views: [100, 50] })
    const state = restoreCalcState(buildCalcSnapshot(r, { stickersSource: 'same' }))
    expect(state).toMatchObject({ product: 'pack', stickers: STICKERS, stickersMode: 'list', views: [100, 50] })
    expect(state).not.toHaveProperty('legacyFormula')
    const again = calculate({
      product: state.product, widthMm: 105, heightMm: 148, filmGroup: 'white',
      views: state.views, options: state.options, stickers: state.stickers,
    }, S)
    expect(again.totalRounded).toBe(r.totalRounded)
  })

  it('restoreCalcState v3 без стикеров (обычный пак/стикер) — без новых полей', () => {
    for (const r of [calc({}), calc({ product: 'pack' })]) {
      const state = restoreCalcState(buildCalcSnapshot(r))
      expect(state).not.toHaveProperty('stickers')
      expect(state).not.toHaveProperty('stickersMode')
      expect(state).not.toHaveProperty('legacyFormula')
    }
  })

  it('restoreCalcState v1/v2 3D-стикерпака → legacyFormula, стикеров нет', () => {
    const base = {
      input: {
        product: 'pack', width_mm: 105, height_mm: 148, film_group: 'white',
        film_material_id: 'film-1', views: [200], options: { resin3d: true },
      },
      qty: 200, total_rounded: 36751,
    }
    for (const version of [1, 2, undefined]) {
      const state = restoreCalcState({ ...base, version })
      expect(state.legacyFormula, `v${version}`).toBe(true)
      expect(state).not.toHaveProperty('stickers')
      expect(state).not.toHaveProperty('stickersMode')
    }
  })

  it('restoreCalcState v1/v2 не 3D-пака — как раньше, без legacyFormula', () => {
    const plainPack = { version: 2, input: { product: 'pack', width_mm: 105, height_mm: 148, views: [200], options: {} } }
    const sticker3d = { version: 1, input: { product: 'sticker', width_mm: 50, height_mm: 50, views: [100], options: { resin3d: true } } }
    expect(restoreCalcState(plainPack)).not.toHaveProperty('legacyFormula')
    expect(restoreCalcState(sticker3d)).not.toHaveProperty('legacyFormula')
  })
})

describe('R29 (ревью) — повреждённый снимок v3 3D-стикерпака без стикеров', () => {
  it('восстанавливается как расчёт по прежней формуле, без выдуманных стикеров', () => {
    const snap = {
      version: 3,
      input: { product: 'pack', width_mm: 105, height_mm: 148, views: [500], options: { resin3d: true }, stickers: [] },
    }
    const st = restoreCalcState(snap)
    expect(st.legacyFormula).toBe(true)
    expect(st.stickers).toBeUndefined()
  })
})
