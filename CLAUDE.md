# Kontora24 — MES/WMS для стикерного производства

Контора — типография, специализирующаяся на стикерах. Делаем всё что клеится: стикеры, этикетки, стикерпаки, широкоформатные наклейки, трафареты. Виниловые, со смолой (3D), выпуклые, объёмные — на голографической, металлизированной плёнках. Разработаем макет по брифу от заказчика и произведём тираж продукции. Специализируемся на 3D стикерах. Гарантируем результат, который понравится!

Kontora24 — максимально упрощённая система учёта заказов и отчётность по ним на каждом этапе производства.
CRM — Bitrix24 (интеграция через webhooks, пока не подключена к реальному Bitrix24).

**Production:** https://kontora24.vercel.app · **Старт продакшна:** 2026-05-11 (R-апдейт + очистка БД + L2 RBAC)

## Стек

| Слой | Технология |
|------|-----------|
| Сборка | Vite 8 |
| UI | React 19 + JSX |
| Роутинг | React Router v7 |
| Стейт | Zustand 5 |
| DnD | @dnd-kit/core |
| Формы | React Hook Form + Zod |
| Стили | Tailwind CSS 4 (light + dark) |
| Графики | Recharts 3 |
| PDF | jsPDF + html2canvas |
| QR | qrcode.react |
| Errors | Sentry (@sentry/react) |
| БД + Auth | Supabase (PostgreSQL + RLS + Realtime + Storage) |
| Деплой | Vercel (auto) |
| CI/CD | GitHub Actions |

**Supabase project:** `pulzirakjqehsulmjhdj` (eu-west-1) — dedicated с 2026-05-11 (PinheadOS отделён в `glhwbktsokphgksdvcxj`). Таблицы с префиксом `k24_` (исторически — был период shared, префикс сохраняем).

## Роли

| Роль | Доступ |
|------|--------|
| admin | Технический аккаунт владельца. Всё включая настройки и пользователей. В ежедневной работе НЕ используется |
| manager | Руководитель производства. Заказы, Клиенты, Аналитика, Производство, **ОТК и выдача**. Видит финансы |
| designer | Dashboard + Дизайн + Препресс |
| printer | Dashboard + Препресс + Печать + Ламинация + Резка (+ помощь на постпечати) |
| post_printer | Dashboard + Заливка + Выборка + Сборка 3D + Упаковка |

## Команды

```bash
npm run dev            # Dev server (Vite)
npm run build          # Production build
npm run preview        # Preview production build
npm test               # Run tests (Vitest, 507 тестов)
npm run lint           # ESLint
npm run check          # lint + test + build
npm run test:e2e       # Playwright e2e tests
npm run test:e2e:mobile # Playwright mobile tests
npx vercel deploy --yes --prod --scope margolinilya-creates-projects  # Deploy
```

## Производственный цикл (3 маршрута)

**Обычный стикер/стикерпак:**
`new → design → prepress → print → [lamination] → cutting → packaging → otk → done`

**3D стикер:**
`new → design → prepress → print → cutting → pouring → packaging → otk → done`

**3D стикерпак (два параллельных трека: фоны + стикеры):**
`new → design → prepress → print* → [lamination**] → cutting* → selection_pouring* → assembly_3d → packaging → otk → done`

`*` — двухтрековые стадии: на карточке два прогресс-бара (Фоны / Стикеры), заказ продвигается когда ОБА трека завершены.
`**` — ламинация пропускается при need_lam=false. Для 3D стикерпаков ламинация только на фонах.

**Статусы (19):** new, design, sample_layout, sample_print, color_approval, batch_layout, prepress, print, lamination, cutting, selection_pouring, pouring, drying, selection, assembly_3d, packaging, otk, done, cancelled

С R11.0 (31.05) добавлены 6 новых этапов под бриф «кардинальная перестройка маршрутов»: sample workflow (sample_layout/sample_print/color_approval/batch_layout) перед основным циклом, сушка 36ч (drying) для 3D-типов, выборка штучных стикеров (selection) для sticker3D. В R11.0 они только в БД и константах — `ORDER_ROUTES` пока не меняется, UI новых этапов появится в R11.1.

**Skip-stages:** `getOrderRoute(order)` фильтрует маршрут по флагам:
- `design_status === 'provided'` → пропускается стадия `design` (макет от клиента, сразу в `prepress`)
- `need_lam === false` → пропускается `lamination`
- `bopp_bag === false && order_type NOT IN ('stickerpack3D','sticker3D')` → пропускается `packaging` (R-апдейт 11.05 + фидбэк 28.05). Упаковка обязательна для всех 3D-заказов (`sticker3D` + `stickerpack3D`), для остальных типов — только при наличии БОПП-пакета
- 3D-стадии (`pouring`, `selection_pouring`, `assembly_3d`) уже разруливаются через `ORDER_ROUTES` per-type

`isStageAllowed(order, stage)` валидирует переход. `updateOrderStatus(...)` бросает ошибку при попытке перейти на стадию вне маршрута; `{ isRollback: true }` или `{ force: true }` — admin escape (используется в `StatusOverride` и кнопке возврата в `OrderStepper`). DnD-канбан блокирует колонки запрещённых этапов через `useDroppable({ disabled: !isStageAllowed(...) })`. Если статус уже вне маршрута (грязные данные), `OrderStepper` показывает предупреждение и кнопку «Вернуть на корректный этап».

**Типы заказов (в коде):** sticker_cut, sticker_kiss, stickerpack, sticker3D, stickerpack3D, rect, big

**Ламинация:** matte (матовая), glossy (глянцевая), transfer (монтажная плёнка 1.26 м — добавлено в R8.2 серии 25.05), null (без ламинации). Хелпер [needsLamination(lamType)](src/shared/constants.js) — единая проверка нужности стадии lamination. UI-лейбл «Ламинация» → «Ламинация / перенос на монтаж».

**Плёнка (film_type):** G (глянцевая), M (матовая), Transparent_G (прозрачная глянцевая), Transparent_M (прозрачная матовая), Holo (голографическая), Gold (золотая), Chrome (хром) — default 'G'.

## Структура заказа (входящие данные)

Данные приходят из Bitrix24 через webhook (read-only в Kontora24) или вводятся вручную при создании заказа.
Форма создания заказа (`CreateOrderPage`) разделена на 3 секции: Сделка / Заказ / Отгрузка.

**Обязательные поля при ручном создании** (R-апдейт 11.05): `order_type`, `qty`, `width_mm`, `height_mm`, `price_final`, `client_name`, `deadline`. Без них Zod-валидация блокирует submit. Webhook из Bitrix создаёт заказы даже с пустыми полями — менеджер дозаполнит через AdminOrderEditor (комментарий в `api/bitrix/incoming.js`).

**Drop-zone превью** в правом блоке формы создания заказа: менеджер может drag-and-drop'нуть JPG/PNG/WEBP до 2 МБ. Файл сохраняется в `k24_order_attachments` после `createOrder()` (нужен `order.id`). Та же картинка автоматически попадает в тех-карту (через `findPreviewAttachment` из `order-attachments.js`).

### По сделке

| Поле | Код | Тип | Детали |
|------|-----|-----|--------|
| Название сделки | `deal_name` | текст | НЕ название компании (иначе половина заказов «Пинхед») |
| Номер сделки | `bitrix_deal_id` | текст | ID сделки в Bitrix24, + внутренний `number` (автоинкремент) |
| Стоимость (бюджет) | `price_final` | число | Видна только admin + manager |
| Дедлайн | `deadline` | дата | «Не позднее чем» |
| Дата приёма заказа | `created_at` | дата | Автоматически = сегодня |
| Партнёрский | `is_partner` | bool | Партнёрский (-25%) / Клиентский |
| Источник | `source` | выбор | `referrer` / `avito` / `website` / `word_of_mouth` / `repeat` / `other` |
| Имя референта | `source_referrer` | текст | Показывается только при source=referrer |
| Оплата | `payment_status` | выбор | `not_paid` / `sbp_tochka` / `ip_chikrizov_vtb` / `pinhead_fabrika` / `aventa` / `pinhead_studio` / `cash` / `barter` |

### По заказу

| Поле | Код | Тип | Варианты / детали |
|------|-----|-----|----------|
| Тип продукции | `order_type` | выбор | `sticker_cut` / `sticker_kiss` / `stickerpack` / `sticker3D` / `stickerpack3D` / `rect` / `big` |
| Произвольный номер | `custom_number` | текст | Опциональный отображаемый номер. NULL → используется число `number` без префикса (R-апдейт 12.05 — префикс ORD- убран в UI; сохраняется только в slug имён файлов через `orderFileSlug`) |
| Материал (плёнка) | `film_type` | выбор | `G` / `M` / `Transparent_G` / `Transparent_M` / `Holo` / `Gold` / `Chrome`. Для `stickerpack3D` — это плёнка ФОНОВ |
| Плёнка стикеров | `film_type_stickers` | выбор | Только для `stickerpack3D` (отдельно от плёнки фонов). NULL для остальных типов |
| Ламинация / перенос | `lam_type` | выбор | `matte` (матовая) / `glossy` (глянцевая) / `transfer` (монтажная плёнка 1.26 м) / пусто (без) |
| Размер | `width_mm` / `height_mm` | мм | + быстрые пресеты: A7 (74x105), A6 (105x148), A5 (148x210) |
| Тираж | `qty` | число | Количество единиц, минимум 1 |
| Стикеров в паке | `stickers_per_pack` | число | Показывается только для stickerpack / stickerpack3D |
| Видов дизайна | `design_variants` | число | Минимум 1, по умолчанию 1 |
| Дизайн макета | `design_status` | выбор | `provided` (предоставлен заказчиком) / `needs_development` (требуется разработка) |
| Ссылка на макет | `mockup_path` | текст | Путь к файлу на внутреннем сервере |
| Заказчик | `client_name` → `client_id` | текст | Автопоиск/создание клиента в `k24_clients` |
| Приоритет | `priority` | выбор | `urgent` (срочный) / `normal` (обычный). В БД остаются `low`/`high` для совместимости со старыми заказами; новые формы используют только два варианта (R7 2026-05). |
| Комментарий | `notes` | текст | Особенности заказа, доп. услуги |

### Отгрузка

| Поле | Код | Тип | Варианты |
|------|-----|-----|----------|
| Получение | `delivery_type` | выбор | `pickup` (самовывоз) / `delivery` (доставка) |
| Город отгрузки | `delivery_city` | текст | Показывается при delivery_type=delivery |
| Адрес отгрузки | `delivery_address` | текст | Показывается при delivery_type=delivery |
| Комментарий к доставке | `delivery_notes` | текст | Показывается при delivery_type=delivery |

### Детали каждого этапа

| Этап | Статус | Кто | Что делает | Данные при завершении |
|------|--------|-----|-----------|----------------------|
| Дизайн | design | designer | Рисует макет, добавляет ссылку на внутренний диск (макет готовый к препрессу) | Ссылка на макет (хранится в заказе) |
| Препресс | prepress | designer, printer | Цветокоррекция, раскладка на лист, экспорт для плоттера | — |
| Печать | print | printer | Загружает файл в плоттер, печатает на плёнке | Стикеры (шт), фоны (шт) — для 3D-стикерпака через две группы полей без radio-выбора. Расход плёнки в м (тип плёнки берётся из заказа: `film_type` или `film_type_stickers`) |
| Ламинация | lamination | printer | Ламинирует напечатанные листы | Заламинировано (шт) + брак (шт) + ламинация (м). Валидация: не больше чем поступило с предыдущего этапа |
| Резка | cutting | printer | Плоттерная резка (die cut / kiss cut) | Нарезано (с учётом track для 3D-стикерпака) + брак. Валидация: не больше чем поступило |
| Заливка | pouring | post_printer | Заливает эпоксидной смолой, ручной контроль сушки | Залито, хороших, брак, граммы смолы |
| Выборка/Заливка | selection_pouring | post_printer | Выборка фонов + заливка стикеров (параллельно) | Выбрано фонов (track=backgrounds), хороших стикеров (track=stickers), смола — отдельным логом. **Без поля брак** (по ТЗ 11.05) |
| Сборка 3D | assembly_3d | post_printer | Наклеивает залитые стикеры на фоны | Кол-во собранных паков |
| Упаковка | packaging | post_printer | Упаковывает в пакеты/коробки | Упаковано + брак. **Можно ввести больше тиража** (по ТЗ 11.05). Этап пропускается если `!bopp_bag && order_type !== 'stickerpack3D'` |
| ОТК | otk | manager | Проверка качества, выдача клиенту | — |

### Материалы

| Тип | Единица | Когда расходуется |
|-----|---------|-------------------|
| Плёнка | м² | Печать |
| Краска | мл | Печать |
| Ламинация | м² | Ламинация |
| Смола | г | Заливка (только 3D) |
| Упаковочные пакеты | шт | Упаковка |
| Коробки | шт | Упаковка |

## Архитектура — Feature-based

```
src/
  main.jsx                # Entry point (React, Sentry, service worker)
  app/
    App.jsx               # Root component
    routes.jsx            # Route definitions
  assets/
    kontora-logo.png
    kontora-logo-white.png
    fonts/BebasNeue-Regular.ttf
  styles/
    globals.css           # Tailwind + light/dark theme
  features/
    auth/
      store.js            # Auth state (Zustand)
      components/         # LoginForm, AuthGuard
      hooks/useAuth.js
    orders/
      pages/              # OrdersPage (3 вида: список карточками / DnD-канбан / календарь),
                          #   OrderDetailPage (header + Stepper + Tabs), CreateOrderPage (1 экран)
      components/         # OrdersKanban (DnD по отделам), OrderStepper (тонкая лента),
                          #   OrderProgressTab, OrderReportsTab, OrderHistoryTab, FinanceTab,
                          #   OrderTimeline (legacy, переписан на Stepper), DepartmentTimeline,
                          #   OrderAttachments, OrderComments, OrderStageInput, OrderPdfExport,
                          #   AdminOrderEditor (7 секций инлайн: Сделка / Заказчик /
                          #     Продукт / Отгрузка / Производство / Финансы / Примечания),
                          #   StatusSwitcher (только → next), StatusOverride (← откат на пройденные),
                          #   StatusBadge, DateRangeFilter, DepartmentFilter, SavedFilters (БД),
                          #   EditableField, InfoField
      hooks/useOrders.js  # updateOrderStatus(orderId, from, to, { isRollback?, force? })
      lib/order-attachments.js  # uploadAttachment, deleteAttachment, validatePreviewFile
                                # — DRY-хелперы между OrderAttachments и TechCardPreviewSlot
    production/
      pages/              # QueuePage (unified) + 10 очередей по этапам
                          # (ProductionBoardPage удалён в R6 — DnD переехал в OrdersKanban)
      components/         # DraggableCard (без таймера/claim), QueueCard, BatchView,
                          #   OperationChecklist, CompleteTaskModal, MaterialConsumption,
                          #   ProductionCalendar (полный месяц + bottom-sheet),
                          #   PackDesignsForm (виды стикеров), PipelineSummary
      hooks/              # useProductionLogs (deleted_at, updateLog/softDeleteLog),
                          #   useShiftTracker (clockOut с optimistic+revert),
                          #   useProductionBoard ({ includeArchived }),
                          #   usePackDesigns
        logs/             # ProductionLogForm, ProductionLogHistory, StageProgressBar
      hooks/              # useProductionLogs, useShiftTracker, useTimer
      lib/production-logs.js  # STAGE_FIELDS, dual-track progress
    techcard/
      components/         # TechCard (A4, принимает editable + drop-zone в плашке превью),
                          #   TechCardPreviewSlot (drop-zone на странице заказа),
                          #   TechCardActions (PNG/PDF/Print),
                          #   ProductionSticker + DeliverySticker (120x75мм, Modulord для номера),
                          #   StickerActions, PrintPreviewModal
      utils.js
    warehouse/
      pages/WarehousePage.jsx   # tabs: Виджеты / Список / Инвентаризация / Журнал операций / Поступления / Расход (R25.8)
      components/         # MaterialCard, MaterialForm, StockModal, ConsumptionChart,
                          #   MaterialsTable, OperationsJournal, ReceiptsTab,
                          #   InventoryTab (массовый ввод фактических остатков с группировкой
                          #     по UI-категориям, save → bulk-транзакции)
      hooks/useMaterials.js  # + bulkInventory(items) — массовая инвентаризация
    clients/
      pages/              # ClientsPage, ClientDetailPage (LTV, order history)
      components/         # ClientForm (создание из ClientsPage),
                          #   ClientCombobox (поиск + создание на лету —
                          #     используется в AdminOrderEditor + CreateOrderPage)
      hooks/useClients.js
    analytics/
      pages/              # DashboardPage (worker cabinets + manager metrics),
                          #   AnalyticsPage (period filter, charts, comparison), MiniCharts
    reports/
      pages/ReportsPage.jsx     # бонусы, качество, себестоимость
      hooks/useReports.js
    settings/
      pages/SettingsPage.jsx    # tabs: profile, users, permissions (L2 RBAC), Bitrix24, logs, import
      components/         # ProfileCard, UserManagement (CRUD юзеров + удаление с ConfirmDialog),
                          #   CreateUser, EditUserModal, BitrixSettings, IntegrationLog,
                          #   SheetsImport, RolePermissionsTable (чекбоксы «Право × Роль»)
      hooks/useSettings.js  # + deleteUser(userId) → /api/users/delete
      lib/csv-parser.js
    cabinet/
      pages/CabinetPage.jsx    # личный кабинет работника
      hooks/useCabinetStats.js
    help/
      pages/HelpPage.jsx       # 5 tabs: Обзор/Этапы/Роли/Отчёты/Вопросы
  shared/
    constants.js          # ORDER_STATUSES, ORDER_ROUTES, ORDER_TYPES, ROLES,
                          #   getNextStatus(), getOrderRoute(), isDualTrack(),
                          #   NOTIFY_ROLES, NAV_ITEMS, PRIORITIES, LAMINATION_TYPES,
                          #   FILM_TYPES, ORDER_SOURCES, PAYMENT_STATUSES,
                          #   DELIVERY_TYPES, DESIGN_STATUSES, SIZE_PRESETS,
                          #   MATERIAL_TYPES, OPERATION_CHECKLISTS, ROLE_STAGE_PERMISSIONS
    components/           # Layout, Sidebar, Button, Input, Modal, Spinner, Tabs,
                          #   SearchInput, ConfirmDialog, ErrorBoundary (recovery + eventId),
                          #   ErrorState (reusable error UI), Toaster,
                          #   Skeleton, Pagination, NotFoundPage, OfflineIndicator,
                          #   InstallPrompt, OnboardingTip, RoleSwitcher, RoleEmulationBanner
    hooks/                # useDebounce, usePagination, useDeadlineAlerts, useStageNotifications
    lib/                  # supabase.js, utils.js (formatOrderNumber/Short, orderFileSlug),
                          #   export.js, html-export.js (ignoreElements .print-hide),
                          #   sentry.js (returns eventId), sound.js, department-mapping.js,
                          #   error-translator.js (Supabase err → russian UI text),
                          #   safeAsync.js (try/catch + Sentry + toast wrapper),
                          #   safeRpc.js (non-critical RPC wrapper, log-only)
    stores/               # toast-store, theme-store, sidebar-store, role-switcher-store
  test/
    setup.js              # Vitest configuration
    helpers.js            # Test helper functions
api/
  bitrix/
    incoming.js           # Webhook: Bitrix → создание заказа (создаёт с любыми
                          #   данными, обязательные поля можно дозаполнить вручную)
    status-update.js      # Webhook: смена статуса → update Bitrix deal
    server-calculator.js  # Server-side calculation logic
  users/
    create.js             # API: admin создаёт пользователя (service_role key)
    update.js             # API: admin обновляет пользователя
    delete.js             # API: admin удаляет пользователя (запрет самоудаления,
                          #   сброс assigned_to у связанных заказов, каскад на k24_profiles)
supabase/
  migrations/             # SQL миграции (001-040 + integration_log + security hardening).
                          # 019 — custom_number, film_type_stickers, lamination_qty
                          # 020 — k24_role_permissions (L2 RBAC через UI)
                          # 023-025 — material_code, идемпотент списания, lamination_qty в RPC
                          # 026-031 — pack_designs RLS, audit, capacity коробок, БОПП на упаковке
                          # 032-035 — k24_order_subtasks (3D-pack), rollback, capacity, advance_subtask authz
                          # ── Серия 25.05 ──
                          # 036 — unit_cost WAC + total_cost на транзакциях + категория «Ножи»
                          # 037 — сид «Монтажная плёнка 1.26 м» (lam_type='transfer')
                          # 038 — k24_order_items + триггер автосоздания + backfill
                          # 039 — advance_subtask открыт для designer
                          # 040 — k24_order_subtasks.item_idx + track='variant' + backfill multi-variant
  seed.sql                # Начальные материалы + настройки
```

## Supabase — DEDICATED (с 2026-05-11)

С 2026-05-11 проект `pulzirakjqehsulmjhdj` принадлежит **только Kontora24**. PinheadOS переехал в отдельный проект `glhwbktsokphgksdvcxj` (`pinhead-os-v2`), legacy-таблицы `pinhead_users`, `catalog_config`, `app_config` дропнуты. Префикс `k24_` исторический — оставлен чтобы не переименовывать 17 таблиц и не править весь код; можно одной миграцией снять, если понадобится.

Таблицы (20): `k24_profiles`, `k24_orders`, `k24_clients`, `k24_materials` (с `unit_cost` WAC — R8), `k24_material_transactions` (с `total_cost`/`unit_cost` — R8), `k24_settings`, `k24_order_status_history`, `k24_order_comments`, `k24_order_attachments`, `k24_time_entries` (legacy, не пишется), `k24_production_logs` (с `deleted_at`), `k24_shift_entries`, `k24_integration_log`, `k24_order_audit`, `k24_order_templates`, `k24_pack_designs`, `k24_user_filters`, `k24_role_permissions` (L2 RBAC), `k24_order_subtasks` (с `item_idx`+track='variant' — R8.4c), `k24_order_items` (multi-variant, R8.3).

**Auth:** `auth.users` теперь Kontora24-only (9 человек). Триггер `handle_new_user` создаёт `k24_profiles` для всех новых пользователей.

Storage bucket: `order-files`

RPC: `update_stock` · `auto_deduct_materials` (⚠️ отключена в frontend с 12.05 — функция в БД остаётся, но `updateOrderStatus` её больше не вызывает) · `reserve_materials` · `release_materials` · `consume_reservations` · `is_admin` · `check_stage_completion` (с поддержкой track + pack_designs для stickerpack3D)

### Ключевые поля k24_orders

**Основные:** `number` (INT, автоинкремент), `custom_number` (TEXT, опц. — произвольный отображаемый номер), `order_type` (TEXT), `status` (TEXT, default 'new'), `qty` (INT), `width_mm`/`height_mm` (NUMERIC), `need_lam` (BOOL), `lam_type` (TEXT: 'matte'/'glossy'/'transfer'/NULL — `transfer` = монтажная плёнка, R8.2), `film_type` (TEXT, default 'G': G/M/Transparent_G/Transparent_M/Holo/Gold/Chrome — единственная плёнка ИЛИ плёнка фонов для `stickerpack3D`), `film_type_stickers` (TEXT, опц. — плёнка стикеров, только для `stickerpack3D`), `design_variants` (INT), `stickers_per_pack` (INT), `design_status` (TEXT, default 'provided': provided/needs_development), `mockup_path` (TEXT)

**Multi-variant (R8.3):** один заказ может содержать N изделий разных размеров/тиражей. Детали хранятся в `k24_order_items(order_id, idx, width_mm, height_mm, qty)`. Триггер `fn_create_default_order_item` гарантирует автосоздание idx=1 из основных полей при INSERT k24_orders. Для multi-variant (items.length > 1) фронт через `replaceOrderItems` пишет все строки + создаёт `k24_order_subtasks(track='variant', item_idx=N)` для независимого продвижения каждого вида.

**Сделка:** `deal_name` (TEXT), `bitrix_deal_id` (TEXT), `bitrix_url` (TEXT), `is_partner` (BOOL), `source` (TEXT: referrer/avito/website/word_of_mouth/repeat/other), `source_referrer` (TEXT), `payment_status` (TEXT, default 'not_paid': not_paid/sbp_tochka/ip_chikrizov_vtb/pinhead_fabrika/aventa/pinhead_studio/cash/barter)

**Отгрузка:** `delivery_type` (TEXT, default 'pickup': pickup/delivery), `delivery_city` (TEXT), `delivery_address` (TEXT), `delivery_notes` (TEXT)

**Связи:** `client_id` (UUID FK), `assigned_to` (UUID FK), `deadline` (DATE), `priority` (TEXT), `notes` (TEXT)

**Флаги:** `is_3d` (BOOL), `is_urgent` (BOOL), `needs_montage_film` (BOOL), `needs_individual_cut` (BOOL), `bopp_bag` (BOOL)

**Финансы:** `cost_materials`/`cost_labor`/`cost_total`/`markup`/`discount_pct`/`price_final`/`price_per_unit` (NUMERIC)

**Производство:** `printed_meters`/`resin_used` (NUMERIC), `printed_qty`/`rejected_qty` (INT), `checklist` (JSONB)

### Ключевые поля k24_production_logs

`order_id` (UUID FK), `stage` (TEXT), `worker_id` (UUID FK), `track` (TEXT: NULL/'backgrounds'/'stickers'), `stickers_printed`, `backgrounds_printed`, `film_meters`, `film_type` (TEXT, опц. — больше не вводится в форму, берётся из заказа), `lamination_meters`, `lamination_qty` (INT, default 0 — заламинировано в шт, добавлено в R-апдейте 11.05), `defects`, `qty_cut`, `qty_selected`, `stickers_poured`, `stickers_good`, `resin_grams`, `packs_assembled`, `packs_packaged`

### Ключевые поля k24_materials (с R8)

`id`, `type` (TEXT: film/lam_film/ink/resin/packaging_bag/box/utensils/household/blade — `blade` добавлен R8 для ножей плоттера), `name` (UNIQUE по lower(name)), `unit`, `stock_qty`, `min_qty`, `unit_cost` (NUMERIC — WAC, обновляется триггером `recalc_material_wac` при приходах), `material_code` (TEXT, опц. — маппинг film_type/lam_type/'resin' для триггерного списания).

### Ключевые поля k24_material_transactions (с R8)

`material_id`, `delta`, `reason`, `order_id` (опц.), `created_by`, `created_at`, `reservation_status`, `total_cost` (NUMERIC — что ввёл пользователь при приходе), `unit_cost` (NUMERIC — снимок total_cost/delta на момент прихода для аудита).

### Ключевые поля k24_order_subtasks (с R7+R8.4c)

`order_id`, `track` (CHECK 'backgrounds'/'stickers'/'variant'), `item_idx` (INT, NULL для bg/stickers, >=1 для variants), `status` (TEXT — стадия маршрута), `started_at`, `completed_at`. Уникальность: partial indexes `uq_subtasks_track_3d (order_id, track) WHERE track IN ('backgrounds','stickers')` и `uq_subtasks_variant_item (order_id, item_idx) WHERE track='variant'`.

### L2 RBAC — Редактор прав ролей (12.05)

Админ через `/settings → Права ролей` управляет 22 правами для 5 ролей без передеплоя. Сами роли остаются фиксированными (admin/manager/designer/printer/post_printer) — кастомных ролей нет (это L3).

**Архитектура:**
- `k24_role_permissions(role, permission, allowed, updated_by)` — динамические права
- `PERMISSIONS` + `PERMISSION_LABELS` в [src/shared/constants.js](src/shared/constants.js)
- `useRolePermissionsStore` (zustand) — загружается при логине, экспортирует `load()`, `setPermission()`, `canRoleDo()`
- `useCanDo(perm)` / `useCanDoAny([perms])` — React hooks для проверок в компонентах
- `AuthGuard` принимает либо `roles` (legacy) либо `permission` (L2)

**Группы прав:**
- **Stages** (`stage:design` … `stage:otk`) — кто продвигает какой этап
- **Views** (`view:dashboard`, `view:analytics`, `view:finance`, `view:warehouse`, `view:clients`, `view:reports`, `view:settings`) — кто видит раздел
- **Actions** (`order:create`, `order:edit`, `order:cancel`, `material:manage`, `user:manage`) — что может делать

**Что динамически:** Sidebar (видимость пунктов меню), `routes.jsx` AuthGuard, видимость финансовой плитки и редактирования в `OrderDetailPage`/`CreateOrderPage`/`FinanceTab`.

**Что осталось хардкод (L3):** `canWorkOnStage`, `canAdvanceFrom`, `isStageAllowed` (DnD-канбан + `getNextStatus`) — работают по статичному `ROLE_STAGE_PERMISSIONS`. Полный контроль над этапами через UI потребует переписать ~20 RLS-политик. Также RLS-политики БД продолжают хардкодить `role IN ('admin','manager')`.

**Колонка admin в UI редактора disabled** — нельзя выпилить себя.

### Авторасчёт стоимости труда (R-апдейт 11.05 + правка сборки 12.05)

`FinanceTab` / `CabinetPage` автоматически считает заработок через `calculateWorkerPayout(logs, opts)` из `shared/constants.js` — **только пост-печатные операции**:

- заливка стикеров: 1.0 ₽/шт (поле `stickers_good`, stages `pouring` + `selection_pouring`). С фидбэка 28.05 ручной ввод «Хорошо залитых» убран; форма сохраняет «Залито» (`stickers_poured`) + «Брак» (`defects`), а `stickers_good = stickers_poured − defects` пишется автоматически. Старые логи остаются совместимы.
- выборка фонов: 0.5 ₽/шт (`qty_selected`, stage `selection_pouring`)
- сборка 3D-пака: 0.5 ₽/стикер в паке — формула `packs_assembled × order.stickers_per_pack × 0.5` (раньше была фиксированная 0.5/пак; обновлено 12.05 по фидбэку менеджера)
- упаковка пака: 1.5 ₽/шт (`packs_packaged`)

**Сигнатура:** `calculateWorkerPayout(logs, opts = {})`. Для сборки 3D функции нужен `order.stickers_per_pack` — берётся из:
1. `opts.ordersById[l.order_id]` (если передан явно)
2. embed `l.order` (если логи выбраны через `select('*, order:k24_orders!order_id(stickers_per_pack)')`)
3. fallback `1` если нет ни того ни другого

На этапы печать / ламинация / резка / дизайн / препресс сдельная оплата НЕ рассчитывается (используется ручной `cost_labor` из `AdminOrderEditor`). Если в логах есть хотя бы одна пост-печатная запись — авторасчёт перекрывает ручное поле. **Не расширять `calculateWorkerPayout` новыми этапами без явного запроса.**

Себестоимость / шт = (материалы + труд) / qty — отображается в `FinanceTab` под основной плиткой.

## Контекст производства

Kontora24 — внутренний инструмент для 6 сотрудников стикерного производства.
НЕ ecommerce, НЕ SaaS. Работники в цеху на своих телефонах.

### Команда

| Человек | Роль | Что делает |
|---------|------|-----------|
| Владелец (Илья) | admin | Технический аккаунт. Администрирование портала, не для рутины |
| Руководитель производства | manager + designer | Приём заказов, дизайн, препресс, ОТК и выдача (одно лицо, две роли) |
| Печатник | printer | Печать, ламинация, резка |
| Постпечатник 1 | post_printer | Заливка, выборка, сборка 3D, упаковка |
| Постпечатник 2 | post_printer | Заливка, выборка, сборка 3D, упаковка |
| Постпечатник 3 | post_printer | Заливка, выборка, сборка 3D, упаковка |

Менеджеры ОП (Bitrix24) не считаются — они не пользуются Kontora24.

### Типичный день

- 100-300 заказов в месяц, 5-15 новых в день
- 80% заказов — 3D стикеры (со смолой), 20% — обычные
- Брак при заливке частый (пузыри, неровности) — только учёт, без автовозврата
- Стикерпаки: от 1 до 20 видов, каждый заказ уникален
- Дизайн: ~50% клиент даёт макет, ~50% рисуем сами
- Битрикс интеграция ещё не подключена к реальному Bitrix24

### UX принципы

- **Mobile-first:** телефон — основное устройство в цеху, все интерфейсы для тач-экрана
- **Минимум действий:** работник берёт задачу → выполняет → отмечает готово, максимум 3 клика
- **Визуальные приоритеты:** красный = просрочено, оранжевый = срочно, без цвета = норма
- **Финансы скрыты от работников:** designer, printer, post_printer не видят цены и оплату
- **Цены видны:** только admin + manager
- **Данные из Bitrix — read-only:** редактирование полей сделки только в Bitrix24
- **Русский UI:** без англицизмов в интерфейсе
- **Звуковые уведомления** при новых заказах

### Чего НЕ делать

- Не усложнять интерфейс работника — он должен быть проще мессенджера
- Не показывать финансы работникам (только admin + manager)
- Не требовать ввод данных, которые система может рассчитать
- Не создавать отдельных страниц, когда можно модал
- Не использовать англоязычные термины в UI
- Не дублировать данные Bitrix — они приходят через webhook и не редактируются в Kontora24
- Не добавлять функции без реальной потребности от команды из 6 человек

## Правила

- **Архитектура:** feature-based, каждый модуль самодостаточен
- **Бизнес-логика:** чистые функции без React, в `lib/`
- **Import alias:** `@/` → `src/`
- **UI текст:** русский · **Код:** английский
- **Git:** feature-ветки → squash merge в main
- **Никогда не коммитить:** `.env.local`, ключи, пароли
- **Тесты:** Vitest для бизнес-логики, Playwright для e2e
- **Проверка перед деплоем:** `npm run check` (lint + test + build)
- **Деплой:** `npx vercel deploy --yes --prod --scope margolinilya-creates-projects`
- **PDF/Print экспорт:** размеры в px (не pt) — html2canvas даёт предсказуемый рендер. Элементы с классом `.print-hide` исключаются из снимка через `ignoreElements` в [html-export.js](src/shared/lib/html-export.js). `exportAsPDF/PNG` используют `imageTimeout: 15000` + явные `scrollWidth/scrollHeight` чтобы не обрезать текст и дождаться загрузки превью. PDF автоматически вписывает canvas в страницу с сохранением пропорций. Кнопка «Печать» в `TechCardActions` — `requestAnimationFrame × 2 → window.print()`, CSS `@media print` через `visibility: hidden` (не `display: none`, иначе layout сломан)
- **Номер заказа в UI:** везде использовать `formatOrderNumber(order)` / `formatOrderNumberShort(order)` из [shared/lib/utils.js](src/shared/lib/utils.js). С 12.05 префикс `ORD-` убран — функция возвращает просто число (или `custom_number`). `formatOrderNumberShort` теперь алиас. Для имён файлов экспорта — `orderFileSlug(order)` сохраняет формат `ORD-NNNN` (slug должен быть осмысленным)
- **Attachments:** заливка/удаление файлов через хелперы из [src/features/orders/lib/order-attachments.js](src/features/orders/lib/order-attachments.js) — DRY между `OrderAttachments`, `TechCardPreviewSlot`, drop-zone в `TechCard`, `CreateOrderPage`. Лёгкое превью (≤ 2 МБ image/jpeg|png|webp) валидируется через `validatePreviewFile`
- **Проверка прав:** новый код использует `useCanDo('permission:name')` вместо `hasRole(['admin','manager'])`. `hasRole` остаётся как fallback для legacy
- **Удаление пользователей:** через `api/users/delete.js` (DELETE) — серверная проверка `role === 'admin'`, запрет самоудаления, сброс `assigned_to` у связанных заказов перед удалением

## Production старт (2026-05-11)

После большого R-апдейта от 11.05 произведена очистка БД для боевого старта:
- Удалены: все демо-заказы (30), клиенты (10), production_logs (96), status_history (208), attachments, comments, audit, pack_designs, шаблоны
- `orders_number_seq` сброшен к 1 → первый прод-заказ номер `1` (в UI без префикса с 12.05)
- `k24_materials.stock_qty` обнулены у всех 58 позиций (номенклатура сохранена, остатки = 0)
- `k24_material_transactions` полностью очищены (включая seed-приходы)
- `k24_shift_entries` обнулены (история смен пустая)
- Сохранены: `k24_profiles` (9 юзеров), номенклатура `k24_materials`, `k24_settings`, `auth.users`

**Реальная инвентаризация** делается через `/warehouse → Инвентаризация` — массовый ввод фактических остатков с группировкой по UI-категориям. Save создаёт `material_transaction` с `reason='Инвентаризация'` и `delta = факт − текущий` для каждой изменённой позиции.

## Менеджерский фидбэк 2026-05-12 (15 правок)

Точечная UI-полировка после большого R-апдейта. Без миграций БД:

- **Номер заказа:** префикс `ORD-` убран везде в UI — `formatOrderNumber` возвращает чистое число. `orderFileSlug` сохраняет ORD-формат для имён файлов.
- **Партнёр:** −35% → −25% (label в `CreateOrderPage`, `AdminOrderEditor`, `FinanceTab`). Расчётной логики в frontend нет — скидка считается на бэкенде.
- **Отчёты:** вкладка «Премии» → «Сдельная оплата». Колонка «Печать» удалена (не сдельная). Фикс бага `packs_selected` → `qty_selected`. Печать теперь учитывает `order.stickers_per_pack` для сборки 3D.
- **PackDesignsForm — multi-mode:** новый prop `mode` (`pouring`/`print`/`cutting`). На печати показывает «Напечатано» без брака, на резке «Нарезано» + брак, на заливке — как было. Per-design ввод теперь доступен на 4 этапах (print, cutting, pouring, selection_pouring) для `stickerpack3D`. **Tech debt:** `pack_designs.qty_poured` переиспользуется между этапами — миграция с отдельными полями `qty_printed`/`qty_cut` отложена.
- **Ламинация:** label `lamination_meters` через `appendFilm` → «Ламинация (расход) · {плёнка заказа}». `computeIncoming` вычитает defects предыдущего этапа — нельзя продвинуть больше чем годных.
- **Тех-карта:** дата сдачи — шрифт Guidy + `word-break` (раньше Onder + nowrap). Кнопка «Печать» через `requestAnimationFrame × 2`, CSS `visibility` вместо `display: none`. PDF/PNG не обрезают текст (`scrollWidth/scrollHeight`) и подгружают превью (`imageTimeout: 15s`). PDF вписывает canvas с сохранением пропорций.
- **Кабинет:** убраны виджеты «Напечатано» и «Брак», добавлен «Собрано 3D-паков». Виджеты кликабельны → `Modal` со списком заказов и количеством по операции. График полностью переписан: 5 toggleable кривых (`<Legend onClick>`) + отдельный график «Заработано».
- **Сборка 3D — новая формула оплаты:** `packs_assembled × order.stickers_per_pack × 0.5 ₽` (раньше было 0.5/пак). `calculateWorkerPayout` сигнатура расширена: принимает `opts.ordersById` ИЛИ читает embed `l.order`. См. блок «Авторасчёт стоимости труда» выше.
- **Kanban:** `client.name` всегда виден на карточке (раньше только в expanded на mobile).
- **Склад:** авто-расход краски отключён (frontend не вызывает `auto_deduct_materials`). Лейбл «Смола / химия» → «Смола (с отвердителем)» — виджет суммирует обе позиции БД.
- **Отложено:** авто-списание БОПП-пакетов по размеру упакованного изделия — требует миграции `width_mm/height_mm` в `k24_materials` + парсинга 28 имён + триггера на packaging.

## Серия корректировок 25.05 (2026-05-25 / 2026-05-26)

Большой бриф от менеджера декомпозирован на 7 релизов. Все в проде.

| Релиз | Что | Миграция | Ключевые файлы |
|-------|-----|----------|----------------|
| R8    | Склад: unit_cost (WAC), search/filter, ножи плоттера, открытые приходы всем ролям | 036 | [WarehousePage.jsx](src/features/warehouse/pages/WarehousePage.jsx), [StockModal.jsx](src/features/warehouse/components/StockModal.jsx), [WarehouseFilterBar.jsx](src/features/warehouse/components/WarehouseFilterBar.jsx) |
| R8.1  | Виджет «Расход материалов» в форме заказа: формулы плёнки (1230/970/1220), смолы (0.1444 г/см²), БОПП. Live-расчёт + green/red индикация | — | [material-forecast.js](src/features/orders/lib/material-forecast.js), [MaterialForecast.jsx](src/features/orders/components/MaterialForecast.jsx) |
| R8.2  | Плёнка в форме — только из остатков склада. «Ламинация/перенос на монтаж» + новая опция `transfer` (монтажная плёнка 1.26 м) | 037 | [FilmSelect.jsx](src/features/orders/components/FilmSelect.jsx), `LAMINATION_TYPES`+`needsLamination()` в [constants.js](src/shared/constants.js) |
| R8.3  | Multi-variant заказы: `k24_order_items(idx, w, h, qty)` + триггер автосоздания + UI «Кол-во видов изделий» 1–6 | 038 | [useOrderItems.js](src/features/orders/hooks/useOrderItems.js), [CreateOrderPage.jsx](src/features/orders/pages/CreateOrderPage.jsx), [OrderDetailPage.jsx](src/features/orders/pages/OrderDetailPage.jsx) |
| R8.4  | Подзадачи 3D-стикерпака как основной контрол (карточки + мини-степпер + кнопка «Завершить → next»). Designer тоже двигает подзадачи | 039 | [OrderProgressTab.jsx](src/features/orders/components/OrderProgressTab.jsx) (`SubtaskTrackBlock`, `MiniStepper`) |
| R8.4c | Multi-variant подзадачи: `k24_order_subtasks.item_idx` + track='variant'. Каждый вид — независимый таймлайн по `order.route` | 040 | [useOrderSubtasks.js](src/features/orders/hooks/useOrderSubtasks.js) (`variants[]`, `advanceVariant`), `VariantSubtaskBlock` в OrderProgressTab |
| R8.5  | 5 новых вкладок отчётов: Unit Economics / Сотрудники (виджеты+Modal) / 3D отдел / Расходы по заказам / P&L. xlsx-экспорт | — | [ReportsPage.jsx](src/features/reports/pages/ReportsPage.jsx), [materials-cost.js](src/features/reports/lib/materials-cost.js) |

**Себестоимость материалов с R8** считается через `k24_materials.unit_cost` (weighted-average по приходам, обновляется триггером `recalc_material_wac` при `delta>0 AND total_cost IS NOT NULL`). Жёсткие `MATERIAL_COSTS` остаются только в legacy-местах (FinanceTab/OrderProgressTab) и в `calculateActualMaterialsCost` — отчёты R8.5 используют `buildCostMap`+`costForOrder` из [materials-cost.js](src/features/reports/lib/materials-cost.js).

**Multi-variant — не сделано осознанно:**
- Привязка `production_logs.item_idx`: лог пишется на заказ, не по виду. Менеджер двигает variant-subtasks вручную через кнопки на основании визуального осмотра.
- Queue-страницы (Печать / Резка / ...) показывают multi-variant заказы как одну карточку.
- Автообъединение «все variants → packaging»: нет — основной `order.status` остаётся через StatusSwitcher.

Если возникнет реальная потребность — отдельная серия.

## R12 — Планирование производства (бета, с 2026-06-03)

Новый раздел `/production/plan` (бриф менеджера 03.06, Google Doc 1bcAZt6G…). Доступ admin+manager. Запущен как «БЕТА» — пункт «Планирование (бета)» в Sidebar, шильдик в шапке страницы, без feature-flag. Существующие очереди продолжают работать как раньше.

**Архитектура:** `src/features/production-planner/`
- `lib/planner.js` — чистая функция `schedule(orders, items, overrides, norms, capacity, holidays, today)`. Алгоритм §7 ТЗ: жадная раскладка по бакетам, сортировка rush→deadline, drying-пассив, override-pinning, late/risk/outOfHorizon
- `lib/buckets.js` — `STAGE_TO_BUCKET` маппит 19 ORDER_STATUSES в 6 бакетов
- `lib/norms.js` — `DEFAULT_NORMS`, `DEFAULT_CAPACITY`, `bucketHoursPerDay`
- `lib/working-days.js` — пн-пт + госпраздники, `addWorkingDays`, `previousWorkingDay`
- `lib/plan-overrides.js` — `pinStage`/`unpinAll` с optimistic-update + revert
- `lib/dnd-ids.js` — `chip::orderId::stage` / `cell::bucket::date` для @dnd-kit
- `store/plan-store.js` — Zustand: orders/logs/items/overrides/settings + UI-state
- `hooks/usePlannerData.js` — первичная загрузка + 5 realtime каналов
- `hooks/useScheduleResult.js` — мемоизированный вызов schedule()
- `components/{OrderList,PlannerCalendar,OrderDetailsPanel,PlanningSettings}.jsx`
- `pages/PlannerPage.jsx`
- `lib/README.md` — карта переменных ТЗ → реальный код

**Бакеты ёмкости** (по решению пользователя — единый post_print для 3-чел бригады):

| Бакет | Стадии | Дефолт штата | Ч/день |
|---|---|---|---|
| `design` | `design` | 1 дизайнер | 8 |
| `prepress` | `prepress`+`sample_layout`+`batch_layout` | 1 препресс | 8 |
| `oprl_print` | `print`+`sample_print`+`lamination` | 1 печатник | 8 |
| `oprl_cut` | `cutting` | 2 плоттера | 16 |
| `post_print` | `pouring`+`selection_pouring`+`selection`+`assembly_3d`+`packaging`+`otk` | 3 чел. бригада | 24 |
| `passive` | `drying` | — | пассив 36ч → 2 раб. дня |
| `milestone` | `new`/`color_approval`/`done`/`cancelled` | — | не планируется |

**Хранение настроек** в `k24_settings` (jsonb):
- `planning:norms` — 16 нормативов (день/мин/м/шт за 8ч)
- `planning:capacity` — 6 ресурсов + hours_per_day
- `planning:holidays_2026` — массив 'YYYY-MM-DD'
Меняется через `/settings → Производство (бета)`. Realtime пересчёт у всех.

**Закрепления** — таблица `k24_plan_overrides(order_id, stage, pinned_date)` (миграция 048). UNIQUE(order_id, stage). RLS: SELECT всем authenticated, INSERT/UPDATE/DELETE — admin+manager.

**DnD** через @dnd-kit (тот же паттерн что OrdersKanban). Два режима из §9 ТЗ: «Каскад» (default — закрепляет только сдвинутый, хвост пересчитывается) и «Только этап» (закрепляет сдвинутый + все остальные на их текущих днях). Перенос в чужой бакет блокируется info-toast'ом.

**Realtime** — 5 каналов с UUID-суффиксом по [feedback_supabase_realtime_channel_unique.md](.claude/projects/-Users-margolinilya-kontora24/memory/feedback_supabase_realtime_channel_unique.md): `planner-orders`/`planner-logs`/`planner-items`/`planner-overrides`/`planner-settings`. ProcessedRef для дедупликации.

**Что упрощено в MVP** (см. план [scalable-conjuring-rain.md](/Users/margolinilya/.claude/plans/scalable-conjuring-rain.md)):
- dual-track stickerpack3D считаем одним общим объёмом, без отдельных чипов «Фон»/«Стикер»
- `production_logs.item_idx` (multi-variant прогресс) не используется
- `extra_stickers` подзадачи не планируются
- Виртуализация списка отложена до >150 активных заказов
- Edge Function для серверного расчёта не делаем (≤100 заказов — единицы мс)

**Что НЕ трогаем:** `k24_orders` / `k24_production_logs` / `k24_order_subtasks` — только чтение через подписки. Алгоритм опирается на `getOrderRoute(order)` из `shared/constants.js` (источник истины маршрутов).

**Тесты:** 78 unit-тестов в `lib/*.test.js` (planner 50 + working-days 9 + buckets 9 + dnd-ids 4 + store 10) + e2e `e2e/planner.spec.js`.

## R13 — Менеджерский фидбэк 02.06 (5 PR + 3 миграции)

Бриф 02.06 (Google Doc 1Jy0iBdj…) — 17 точечных правок после прода. Декомпозирован на 5 PR в проде.

| Релиз | Что | Миграция | Ключевые файлы |
|-------|-----|----------|----------------|
| R13.0 | `batch_layout` удалён из ORDER_ROUTES (дубль prepress). Поиск /orders по `custom_number` + `client.name` (lookup в k24_clients). OrdersKanban + PipelineSummary колонки строятся динамически из ORDER_STATUSES.order — все R11-этапы видны во всех view modes. DEPT_GROUPS включает новые этапы | 049 | [constants.js](src/shared/constants.js), [OrdersKanban.jsx](src/features/orders/components/OrdersKanban.jsx), [useOrders.js](src/features/orders/hooks/useOrders.js) |
| R13.1 | Склад: `archived_at` в k24_materials + права `material:archive` / `material:delete` (admin+manager). MaterialEditModal с full edit, ActionMenu (⋯) с архивом/разархивом/удалением. Hard delete блокируется при наличии транзакций (`HAS_TRANSACTIONS` → toast «можно только архивировать»). Виджет «План трат» (зелёным) — `usePlannedConsumption` суммирует прогноз forecastMaterials по активным заказам без логов, lookup по `material_code` или `type`. Unit dropdown в MaterialForm | 050 | [WarehousePage.jsx](src/features/warehouse/pages/WarehousePage.jsx), [MaterialActionsMenu.jsx](src/features/warehouse/components/MaterialActionsMenu.jsx), [MaterialEditModal.jsx](src/features/warehouse/components/MaterialEditModal.jsx), [PlanFactBadge.jsx](src/features/warehouse/components/PlanFactBadge.jsx), [usePlannedConsumption.js](src/features/warehouse/hooks/usePlannedConsumption.js) |
| R13.2 | Формы этапов: убран defects из pouring и selection_pouring (stickers track). Drying: live-расчёт «Поступило / Пригодных после сушки = incoming − defects» в ProductionLogForm. Prepress: новое поле `prepared_qty` (миграция 051), убран из NO_INPUT_STAGES. PackDesignsForm: одна кнопка «Сохранить» вместо «+» per row — batch insert по всем непустым видам с частичным фидбэком ошибок | 051 | [production-logs.js](src/features/production/lib/production-logs.js), [ProductionLogForm.jsx](src/features/production/components/logs/ProductionLogForm.jsx), [PackDesignsForm.jsx](src/features/production/components/PackDesignsForm.jsx), [OrderProgressTab.jsx](src/features/orders/components/OrderProgressTab.jsx) |
| R13.3 | /reports: ReportError расширен (translateError + кнопки «Обновить» / «Скопировать код» / details для саппорта). error-translator добавил коды 57014 (timeout), 42P01 (relation), 42703 (column). Period получил «Сегодня» и «Свой» (два date-инпута). getSince/getUntil поддерживают `today` и `custom:from:to`. Все 8 .gte() в useReports получили .lte() по верхней границе | — | [ReportsPage.jsx](src/features/reports/pages/ReportsPage.jsx), [useReports.js](src/features/reports/hooks/useReports.js), [error-translator.js](src/shared/lib/error-translator.js) |
| R13.4 | Формула плёнки стикеров для stickerpack3D: `computeStickerFilmMeters({W,H,qty}) = (W×H×0.65×qty×1.3) / 1M / 1.23` метров. Виджет MaterialForecast показывает отдельную строку «Плёнка (стикеры)» с lookup по `film_type_stickers`. usePlannedConsumption тоже подхватывает | — | [material-forecast.js](src/features/orders/lib/material-forecast.js), [MaterialForecast.jsx](src/features/orders/components/MaterialForecast.jsx) |

**Решения по open questions** (от пользователя 03.06):
- Edit/delete cascade (#11 брифа) = «материалы не возвращаются на склад» — но миграция 025 уже даёт корректный реверс через `deduct_materials_from_log` (NEW vs OLD дельта с учётом `deleted_at`). R13.2.1 отложен до конкретного репро от менеджера.
- selection_pouring defects = убрано на обеих стадиях (consistency со спекой 11.05).
- Удаление позиции склада = hard delete только если 0 связанных транзакций, иначе toast предлагает архивацию.

**Не сделано осознанно:**
- «Право учёта работы всем сотрудникам» (#9 брифа) — в коде `canWriteLogForStage(role) = !!role`, уже даёт права всем. Нужно репро от менеджера: какая роль, какой этап, что не видит/не может.
- Cascade reverse material_transactions через `log_id` — текущий триггер deduct_materials_from_log корректно реверсирует при soft-delete через дельту, без `log_id` колонки.

622 unit-теста + e2e. Прод-деплой через `npx vercel deploy --yes --prod --scope margolinilya-creates-projects` (DEBUG=* workaround).

## R14 — Менеджерский фидбэк 03.06 (9 PR + 4 миграции)

Бриф 03.06 после деплоя R13 — 25+ точечных правок включая критический баг падения /reports. Декомпозирован на 9 PR в проде (R14.0-R14.5 от менеджера + R14.6-R14.8 после внутреннего code-review 03-04.06).

| Релиз | Что | Миграция | Ключевые файлы |
|-------|-----|----------|----------------|
| R14.0 | Hotfix /reports: `lam_type` в `useReports.js` подтягивается через `order:k24_orders!order_id(lam_type)` join, заменили `l.lam_type` на `l.order?.lam_type`. Восстанавливает Unit Economics / Расходы / P&L | — | [useReports.js](src/features/reports/hooks/useReports.js#L97) |
| R14.1 | Склад tooltip план-факт через `createPortal(body)` с z-9999 — не обрезается. Номера заказов через `formatOrderNumber` (custom_number если задан). usePlannedConsumption тянет custom_number. Новый `LaminationSelect` — lookup k24_materials type='lam_film' по material_code, опции matte/glossy/transfer из остатков склада. Замена inline select в CreateOrderPage | — | [PlanFactBadge.jsx](src/features/warehouse/components/PlanFactBadge.jsx), [LaminationSelect.jsx](src/features/orders/components/LaminationSelect.jsx), [usePlannedConsumption.js](src/features/warehouse/hooks/usePlannedConsumption.js) |
| R14.2 | Миграция 052: `kind TEXT` в k24_order_attachments с CHECK ('attachment'/'preview'/'sample_print') + index. SamplePrintWidget на stage='sample_print' — drop-zone JPG/PNG ≤2МБ заменяет виджет учёта расхода. SamplePrintGallery на вкладке «Обзор». QueuePage.prepress тянет и status='sample_layout' через extraStatuses | 052 | [SamplePrintWidget.jsx](src/features/orders/components/SamplePrintWidget.jsx), [SamplePrintGallery.jsx](src/features/orders/components/SamplePrintGallery.jsx), [QueuePage.jsx](src/features/production/pages/QueuePage.jsx) |
| R14.3 | Миграция 053: `k24_pack_designs.qty_planned`. PackDesignsForm.mode='prepress' — план к печати per design. usePackDesigns.updateQtyPlanned. OrderProgressTab: prepress в PACK_STAGES_3D_PACK/STICKER3D, handlePackDesignSubmit на prepress обновляет qty_planned. SubtaskIndicator скрывает блок подзадач до prepress. useSubtaskQueue.pouring + QueuePage SUBTASK_ENABLED_STAGES += 'pouring' — sticker-трек stickerpack3D в pouring виден на /production/pouring | 053 | [PackDesignsForm.jsx](src/features/production/components/PackDesignsForm.jsx), [usePackDesigns.js](src/features/production/hooks/usePackDesigns.js), [OrderProgressTab.jsx](src/features/orders/components/OrderProgressTab.jsx), [useSubtaskQueue.js](src/features/production/hooks/useSubtaskQueue.js) |
| R14.4 | Миграция 054: `k24_pack_designs.defects_drying` (аналитический счётчик, реальный учёт через production_logs.defects на drying). PackDesignsForm.mode='drying' — поле «Брак после сушки» per variant. SUBTRACT_DEFECTS_STAGES += 'drying'. Кастомная aggregateLine для drying: total = (sum stickers_good/poured на pouring/sp) − (sum defects на drying), allowNegative=true. getProgressLines: линия `drying` для sticker3D. ProgressLinesWidget рендерит красный бар + текст «Брак превысил залитые на N шт — нужна допечатка» при total<0 | 054 | [OrderProgressTab.jsx](src/features/orders/components/OrderProgressTab.jsx), [PackDesignsForm.jsx](src/features/production/components/PackDesignsForm.jsx) |
| R14.5 | ColorApprovalControls: «Цвет утверждён» → `prepress` вместо `batch_layout` (R13.0 удалила batch_layout из маршрутов, но кнопка всё ещё его выставляла → причина ошибки «этап не входит в маршрут»). hasSubtaskLog снят ранний return для track='extra_stickers' — теперь и доп. стикеры требуют логов на каждом stage. ExtraStickerBlock canAdvance проверка + tooltip «Сначала внесите данные на этапе X» | — | [ColorApprovalControls.jsx](src/features/orders/components/ColorApprovalControls.jsx), [production-logs.js](src/features/production/lib/production-logs.js), [OrderProgressTab.jsx](src/features/orders/components/OrderProgressTab.jsx) |
| R14.6 | Hotfix-pack после внутреннего code-review: useReports теперь тянет `film_type` из заказа через join (после R8 поле в логах не пишется → себест. плёнки в /reports была 0 ₽). calculateWorkerPayout: добавлена ветка `stage='selection'` (R11 штучные стикеры sticker3D без × stickers_per_pack). useBonusReport / useEmployeeReport: множитель для qty_selected зависит от stage (selection_pouring=perPack, selection=1). SSRF в bitrix/status-update: `endsWith('bitrix24.ru')` пропускал evilbitrix24.ru → проверка через `=== \|\| endsWith('.bitrix24.ru')`. findPreviewAttachment: фильтр по kind='preview' (без него sample_print фото утекало в тех-карту). useOrders.js: добавлен uuid-суффикс канала (был единственный realtime-хук без uuid — нарушение memo) | — | [useReports.js](src/features/reports/hooks/useReports.js), [constants.js](src/shared/constants.js), [order-attachments.js](src/features/orders/lib/order-attachments.js), [useOrders.js](src/features/orders/hooks/useOrders.js), [bitrix/status-update.js](api/bitrix/status-update.js) |
| R14.7 | Производственная логика после code-review: **planner.js computeOrderVolumes** — убран `× design_variants` из piecesThis (раньше stickerpack3D с design_variants=10 показывал перегрузку 10× в планировщике; теперь pieces = qty × stickers_per_pack без множителя на дизайны; multiplier сохранён для design-стадии через `norms.design_multiply_kinds`). **hasSubtaskLog** — для track='extra_stickers' gate отключён до появления UI flow (после R14.5 гейт был вечно заблокирован, допечатка зависала). **useSubtaskQueue** — extras видны независимо от order_type (раньше резало sticker3D/sticker_cut допечатку). **CreateOrderPage preSubmit** — блок submit + toast при itemsCount > 1 и не заполненных доп. видах. **Миграция 055** — триггер deduct_materials_from_log при stickerpack3D + track='stickers' + film_type_stickers NULL пишет warning в k24_integration_log + legacy fallback на film_type (раньше тихо списывал со склада фонов, разрушая остатки) | 055 | [planner.js](src/features/production-planner/lib/planner.js), [production-logs.js](src/features/production/lib/production-logs.js), [useSubtaskQueue.js](src/features/production/hooks/useSubtaskQueue.js), [CreateOrderPage.jsx](src/features/orders/pages/CreateOrderPage.jsx) |
| R14.8 | RBAC tightening после code-review: **AdminOrderEditor** — финансовые поля (price_final/cost_*/markup/discount_pct/price_per_unit) рендерятся и пишутся в updateOrder только при `useCanDo('view:finance')`. Раньше любой с order:edit мог стереть финансы в null или переписать. Синхронизировано с CreateOrderPage. **ReportsPage** — 4 финансовые вкладки (Unit Economics / Сотрудники / Расходы по заказам / P&L) скрыты без view:finance, видна только «3D отдел». Раньше при выдаче view:reports без view:finance работнику утекали маржа, цена за штуку, P&L через xlsx-экспорт. Если view:finance отозвано на лету — активная вкладка переключается на доступную | — | [AdminOrderEditor.jsx](src/features/orders/components/AdminOrderEditor.jsx), [ReportsPage.jsx](src/features/reports/pages/ReportsPage.jsx) |

**Решения по open questions** (от пользователя 03.06):
- Формат R14: серия R14.0–R14.5 (как R13.0–R13.4) — выбран ради инкрементальной отгрузки и упрощённого ревью.
- Sample_print: только фото, без расхода материалов. Drop-zone заменяет виджет учёта полностью.
- Drying-брак: per variant, прогресс per трек, allowNegative=true.
- Prepress 3D-pack: plan per design (PackDesignsForm), подзадачи стартуют от prepress.

**Не сделано в R14, отложено до отдельной серии R14.9+** (после демо менеджеру):
- **Виджет учёта работы привязан к подзадаче, не к order.status (фидбэк #7)**: переработка CurrentStageWidget на N виджетов per active subtask. Сейчас CurrentStageWidget показывает форму для order.status. При расхождении подзадач менеджер должен идти в очереди /production/X для ввода данных за «отстающую» подзадачу.
- **OrderStepper визуальное раздвоение** (фидбэк #5): после prepress показывать две параллельные линии чипов (Фон/Стикер) до assembly_3d. Текущий степпер — одна линия, подзадачи отдельным блоком SubtaskTrackBlock.
- **Mobile UX переключатель подзадач** (Tabs/Dropdown): зависит от полной переработки виджетов учёта.
- **ExtraStickerLogForm для extras** (R14.7 отложено): inline-форма в ExtraStickerBlock для записи лога с track='extra_stickers' per design. Сейчас R14.7 временно снял gate — менеджер сам решает когда жать «Завершить». Когда форма появится, gate в hasSubtaskLog вернётся.
- ~~**k24_orders RLS SELECT USING (true)** (code-review #5)~~: **ЗАКРЫТО (security phase 3, шаг B применён 2026-07-05)**. Финансовые колонки (price_final/cost_*/markup/discount_pct/price_per_unit) читаются только через маскирующее view `k24_orders_full` (owner postgres, CASE по праву view:finance) — миграция 071. Миграция 072 (применена в прод 05.07) отозвала табличную SELECT-привилегию у authenticated и все гранты у anon, вернула колоночный GRANT на 53 нефинансовые колонки — прямой DevTools-запрос финансов закрыт (проверено по information_schema.column_privileges). Остаточная realtime-утечка (walrus авторизует по row-RLS, не по колоночным привилегиям) сохраняется — приложение финансы из realtime не читает; полное закрытие — отдельная задача. **Процесс для новых колонок k24_orders: (1) `GRANT SELECT (new_col) ON k24_orders TO authenticated` если нефинансовая — иначе воркерский запрос упадёт 42501; (2) добавить в конец списка `CREATE OR REPLACE VIEW k24_orders_full`.**
- ~~**k24_plan_overrides SELECT открыт всем authenticated** (code-review #6)~~: **ЗАКРЫТО (миграция 071)**. SELECT-политика следует за динамическим правом `view:planning` из k24_role_permissions.

636 unit-тестов + e2e. Прод-деплой через `npx vercel deploy --yes --prod --scope margolinilya-creates-projects` (DEBUG=* workaround).

## R15 — Менеджерский фидбэк 04.06 (6 PR + 1 миграция)

Бриф 04.06 после R14.7+R14.8 — 13 точечных правок по 7 экранам. Главные блокеры:
- `assembly_3d` и валидация прихода блокировали реальный flow (сборка идёт когда фоны ещё не все выбраны);
- printer не мог двинуть `sample_layout → sample_print` (право только у designer);
- `ShiftReminderModal` «Завершить смену» нажималось, но CabinetPage не синхронизировался до фокуса вкладки.

Декомпозиция R15.0–R15.5 в проде. План утверждён через ExitPlanMode ([mellow-pondering-swan.md](/Users/margolinilya/.claude/plans/mellow-pondering-swan.md)).

| Релиз | Что | Миграция | Ключевые файлы |
|-------|-----|----------|----------------|
| R15.0 | Quick wins: миграция 056 — printer получает `stage:sample_layout` + `stage:sample_print` по умолчанию через k24_role_permissions, `color_approval` явно false. `ROLE_STAGE_PERMISSIONS.printer` дополнен fallback'ом. CreateOrderPage + AdminOrderEditor: подписи «Ширина, мм» / «Длина, мм» над инпутами (раньше placeholder'ы). Новый Zustand store shift-tracker-store.js — shared state для смены: до R15.0 каждый useShiftTracker() имел свой React-инстанс, clockOut из ShiftReminderModal не обновлял кнопку в CabinetPage до фокуса вкладки. ShiftReminderModal toast показывает фактическую длительность смены (8ч 12мин сохранено) которую возвращает clockOut() | 056 | [shift-tracker-store.js](src/features/production/stores/shift-tracker-store.js), [useShiftTracker.js](src/features/production/hooks/useShiftTracker.js), [ShiftReminderModal.jsx](src/features/production/components/ShiftReminderModal.jsx), [CreateOrderPage.jsx](src/features/orders/pages/CreateOrderPage.jsx), [AdminOrderEditor.jsx](src/features/orders/components/AdminOrderEditor.jsx), [constants.js](src/shared/constants.js) |
| R15.1 | validateLogEntry: контракт сменился с `string \| null` на `{ severity: 'error' \| 'warning', message } \| null`. Лимит «На этап поступило N. Доступно ещё: M» теперь warning — submit разрешён. error блокирует submit (обязательные поля, отрицательные числа), warning — напоминание через toast.info. ProductionLogForm: хелпер `applyValidation()`. Менеджер может начать assembly_3d пока фоны ещё не все выбраны (бриф #3). Тесты переписаны (+2 → 638) | — | [production-logs.js](src/features/production/lib/production-logs.js), [ProductionLogForm.jsx](src/features/production/components/logs/ProductionLogForm.jsx), [production-logs.test.js](src/features/production/lib/production-logs.test.js) |
| R15.2 | Analytics period: PERIODS дополнен `today` + `custom`. Хелпер parsePeriod() парсит `custom:YYYY-MM-DD:YYYY-MM-DD`. Все supabase-запросы получили `.lte()` по верхней границе. AnalyticsPage: state periodKey + customFrom/customTo + два `<input type="date">` при custom. ProductionWidgets: добавлены 7 tiles под R11/R13 — samplePrint, prepared, printed, laminated, cut, drying (брак), selection. Tile с alwaysShow=false скрывается если value=0. productionTotals.bump() в useAnalyticsData получил ветки для всех новых stages. Запрос logs расширен полями prepared_qty + sample_film_meters | — | [useAnalyticsData.js](src/features/analytics/hooks/useAnalyticsData.js), [AnalyticsPage.jsx](src/features/analytics/pages/AnalyticsPage.jsx), [ProductionWidgets.jsx](src/features/analytics/components/ProductionWidgets.jsx) |
| R15.3 | Reports surplus: Unit Economics получил колонку «Излиш. шт» перед «Излиш. %». Expenses table получил обе колонки после «Тираж». Xlsx headers тоже. surplus уже считался в useOrdersCostReport (line 149: `stickers_printed - qty`) — просто выставляем абсолютное число. Для отрицательных surplus (недостача) префикс «+» не показывается | — | [ReportsPage.jsx](src/features/reports/pages/ReportsPage.jsx) |
| R15.4 | Dashboard widgets: новый ActiveShiftsWidget — запрос k24_shift_entries WHERE ended_at IS NULL + production_logs за сегодня. Live elapsed timer (setInterval 60c). Realtime подписка с uuid-суффиксом. Click на карточку → Modal с production-логами работника за сегодня. Метрики «Заказов в работе» / «К сдаче сегодня» обёрнуты в `<button>` → Modal со списком заказов (паттерн ContributionTile из CabinetPage). disabled когда метрика = 0 | — | [ActiveShiftsWidget.jsx](src/features/analytics/components/ActiveShiftsWidget.jsx), [DashboardPage.jsx](src/features/analytics/pages/DashboardPage.jsx) |
| R15.5 | Audit учёта работы и брака: прогнал Explore-агент по 3 параллельным имплементациям счёта (computeStageProgress / aggregateLine / useReports). Найдено 1 cleanup — SUBTRACT_DEFECTS_STAGES был в production-logs.js и OrderProgressTab.jsx с разным содержимым (вторая включала dead-code 'drying'). Экспортировал из lib, удалил локальную копию. Остальные расхождения (VariantSubtaskBlock без gate, production_logs.item_idx не пишется, hasSubtaskLog для drying/extra_stickers возвращает true) — известные design decisions из R8.4c / R14.4 / R14.7. См. [project_r15_audit_04_06.md](.claude/projects/-Users-margolinilya-kontora24/memory/project_r15_audit_04_06.md) | — | [production-logs.js](src/features/production/lib/production-logs.js), [OrderProgressTab.jsx](src/features/orders/components/OrderProgressTab.jsx) |

**Решения по open questions** (от пользователя 04.06):
- #11 surplus — в обе таблицы (Unit Economics + Expenses).
- #13 cabinet popup — ShiftReminderModal баг был в shared state (а не в UI). Fix через Zustand store.
- #12 audit — code-review всех формул сейчас, не отложен.
- #5 RBAC sample workflow — seed-миграция, чтобы не настраивать каждый раз через /settings.

**Не сделано в R15, отложено осознанно**:
- **#6 sample_layout advance без ввода** — после R15.0 printer получил право, NO_INPUT_STAGES уже включает sample_layout. Если менеджер видит конкретное блокирующее поведение — нужен репро.
- **production_logs.item_idx для multi-variant** — известно с R8.4c. Расход не разделяется по виду в reports. R8.6+ серия.
- **VariantSubtaskBlock gate** — связано с item_idx.
- **ExtraStickerLogForm** — R14.7 снял gate hasSubtaskLog для extra_stickers до появления UI.
- **k24_orders RLS SELECT / k24_plan_overrides RLS** — security phase 3, R14.9+.

638 unit-тестов. Прод-деплой через `npx vercel deploy --yes --prod --scope margolinilya-creates-projects` (DEBUG=* workaround).

## R16 — Менеджерский фидбэк 04-05.06 (3 PR + 2 миграции)

Бриф 04-05.06 (Google Doc 11GwAiE7vO9ltlPBNCyU41EhrzdAylHdyuTCovR93LQ8) — 3 пункта:
1. Выбор плёнки/ламинации со склада по конкретной позиции (бренд) — **закрыт R16.1 (миграция 057)** после скриншота менеджера.
2. Параллельные подзадачи в маршруте + per-track карточки учёта — **закрыт R16.0** (главный пункт со скриншот-макетом от менеджера).
3. Право printer на sample_print + без обязательных данных — drop-zone был виден, но (а) upload падал с «нет прав» при эмуляции printer'а через RoleSwitcher, (б) advance блокировался check_stage_completion. **Закрыто R16.2 (миграция 058)**.

R16.0 закрывает пункт #2 (commit 68c54e8):

**OrderStepper** теперь принимает `subtasks`/`extras` props и для stickerpack3D или extras-подзадач рендерит развилку:
- общий префикс (Новый/Вёрстка образца/Печать образца/Препресс)
- угловая скобка `<` (ForkBracket)
- N параллельных треков с TrackPill (`СТИКЕР`/`ФОН`/`ДОП СТИКЕР`) и chips по `getSubtaskRoute(track, order)` (без pending/ready)
- угловая скобка `>`
- общий хвост (Сборка 3D/Упаковка/ОТК/Готов)

Подсветка точек на треках — по `subtask.status` (а не order.status), что позволяет видеть когда один трек опередил другой.

**OrderProgressTab → CurrentStageWidget** при `isPack3D && DUAL_TRACK_STAGES.includes(order.status) && subtasks.backgrounds && subtasks.stickers && оба не 'ready'` уходит в режим dual-cards: grid из двух карточек ФОН + СТИКЕР side-by-side. Каждая карточка:
- использует `stage = SUBTASK_STATUS_TO_STAGE[subtask.status] || order.status`
- рендерит ProductionLogForm с omitFields для «чужого» трека (карточка ФОН скрывает поля stickers и наоборот)
- карточка СТИКЕР дополнительно показывает PackDesignsForm (для поэвидового ввода стикеров) когда `cardStage in PACK_STAGES_3D_PACK`

`handlePackDesignSubmit(designIndex, payload, stageOverride)` получил третий параметр — карточка СТИКЕР передаёт свой cardStage. `addProductionLogAndCheckAdvance(stage,...)` уже принимал произвольный stage. После assembly_3d или на одиночных стадиях (lamination/packaging/otk) — обычный single-card режим (как было до R16).

`SubtaskTrackBlock` снизу под Stepper'ом **оставлен** — он содержит мини-степпер и кнопку «Завершить «X» → Y» с ConfirmDialog, которые продолжают использоваться для подтверждения перехода подзадачи.

**Решения по open questions** (от пользователя 04-05.06):
- Визуальный макет = вариант 1 (раздвоить Stepper + per-track карточки; старый SubtaskTrackBlock оставить). Подтверждено через скриншот менеджера.

**Не сделано в R16.0 (ждёт репро от менеджера через AskUserQuestion)**:
- Бриф #1 «выбор плёнки/ламинации со склада» — нужен скриншот менеджера: где именно он видит «рандомность» (создание заказа vs ввод печати vs другой экран).
- Бриф #3 «printer + sample_print» — нужен репро от Лёхи: какой заказ, что блокирует «Завершить».

**Не сделано осознанно**:
- Multi-variant карточки учёта (Вид 1 / Вид 2) — менеджер показал макет только для stickerpack3D + extras. Multi-variant остаётся через SubtaskIndicator/VariantSubtaskBlock как до R16.
- extras (ДОП СТИКЕР) карточка учёта работы — в R16.0 рендерится только в Stepper'е как третий трек развилки. Ввод данных по extras остаётся через очереди / отдельный SubtaskIndicator с ExtraStickerBlock. Если менеджер захочет третью карточку рядом с ФОН/СТИКЕР — отдельная итерация.

R16.1 — миграция 057 + UI per-position. `k24_orders.{film_material_id, film_stickers_material_id, lam_material_id}` UUID FK на `k24_materials`. Триггер `deduct_materials_from_log` приоритетит явно выбранную позицию; при NULL делает legacy fallback на `material_code` lookup. `FilmSelect`/`LaminationSelect` рендерят per-position опции, `onChange` отдаёт `{ materialId, code }` — родитель сохраняет оба поля.

**Tech debt R16.1**:
- Позиции склада без `material_code` (Orajet 3640 белая Глянцевая, Мономерная плёнка чёрная и пр.) теперь видны в селекте, но при выборе их `film_type` не обновляется (остаётся прежний). На тех-карте/виджетах с FILM_TYPES может показаться обобщённое имя. Менеджеру стоит проставить material_code через `/warehouse` для всех позиций — отдельная задача.
- На проде есть рассинхрон stock_qty (Duckson G в минусе на тысячи метров) — следствие старого «рандомного» списания. Лечится через `/warehouse → Инвентаризация` менеджером.

**R16.2** — sample_print hotfix. uploadAttachment теперь сам получает `auth.getUser().id` и пишет туда вместо переданного `profile.id` (RLS-чек `uploaded_by = auth.uid()` падал при admin-emulation через RoleSwitcher). Миграция 058: `check_stage_completion('sample_print')` определяет completion по `EXISTS(attachment kind='sample_print')`, не по `SUM(sample_film_meters)` (SamplePrintWidget пишет только attachment).

638 unit-тестов. Прод-деплой через `npx vercel deploy --yes --prod --scope margolinilya-creates-projects` (DEBUG=* workaround).

## R17 — Менеджерский фидбэк 5.06 (6 PR + 3 миграции)

Бриф 5.06 ([Google Doc 15mPLXHS6-7GzUs1OT21YqBN3B_8OEUWZLcCOllrQ0CE](https://docs.google.com/document/d/15mPLXHS6-7GzUs1OT21YqBN3B_8OEUWZLcCOllrQ0CE)) — ~35 правок по 7 экранам. Критический баг падения /reports (`column k24_production_logs.bopp_bags_used does not exist`) + архитектурный разворот R12-решения «единый post_print бакет» → 3DO и ОСК раздельные отделы. План одобрен пользователем через ExitPlanMode ([1-glistening-floyd.md](/Users/margolinilya/.claude/plans/1-glistening-floyd.md)).

| Релиз | Что | Миграция | Ключевые файлы |
|-------|-----|----------|----------------|
| R17.0 | Hotfix-пак: убран реф `bopp_bags_used` из useReports.js + materials-cost.js + ReportsPage (xlsx и таблица — колонка БОПП показывала «0» по всем заказам). Sidebar label «Выборка / Заливка» → «Выборка» (бриф «выборка и заливка раздельные»). `.is('deleted_at', null)` для k24_orders в useAnalyticsData. StockModal preflight `useCanDo('material:add_transaction')`. Миграция 059: `update_stock` RPC проверяет L2 RBAC через k24_role_permissions вместо хардкода ролей (старый список включал устаревшие `assembler`/`resin_pourer` и не имел `designer`/`post_printer` — корневая причина «галка стоит, нет прав») | 059 | [useReports.js](src/features/reports/hooks/useReports.js), [materials-cost.js](src/features/reports/lib/materials-cost.js), [ReportsPage.jsx](src/features/reports/pages/ReportsPage.jsx), [StockModal.jsx](src/features/warehouse/components/StockModal.jsx), [useAnalyticsData.js](src/features/analytics/hooks/useAnalyticsData.js) |
| R17.1 | Страница заказа: OrderComments edit/delete всем (миграция 060 — RLS UPDATE/DELETE для автора + admin/manager + updated_at триггер + indicator «· изменено»). Realtime подписка `event: '*'`. ConfirmDialog перед удалением. CreateOrderPage Ctrl+V из буфера обмена с guard против input/textarea. OrderItemsList multi-variant раскрыт в desktop-таблицу + mobile-карточки с размером и тиражом на отдельных строках. Плёнка/ламинация в OverviewTab и OrderReportsTab показываются по названию k24_materials через `order.film_material?.name`/`lam_material?.name` (R16.1 film_material_id). useOrderDetail подтягивает joinы film_material/film_stickers_material/lam_material | 060 | [OrderComments.jsx](src/features/orders/components/OrderComments.jsx), [OrderReportsTab.jsx](src/features/orders/components/OrderReportsTab.jsx), [OrderDetailPage.jsx](src/features/orders/pages/OrderDetailPage.jsx), [CreateOrderPage.jsx](src/features/orders/pages/CreateOrderPage.jsx), [useOrders.js](src/features/orders/hooks/useOrders.js) |
| R17.2 | OrderProgressTab: процентовка >100% — бейдж показывает реальное значение 105/117/120% (ранее зажималось на 100%), полоса остаётся max 100%, overshoot styling = text-text-muted. Реальная шкала прогресса препресса через `prepared_qty` (миграция 051), target = max(1, design_variants). Бриф «на этапе препресса шкала просто для вида» закрыт | — | [OrderProgressTab.jsx](src/features/orders/components/OrderProgressTab.jsx) |
| R17.3 | **Разворот R12 решения**: bucket post_print разделён на bucket_3do (pouring + selection_pouring) и bucket_osk (selection + assembly_3d + packaging + otk). MVP: `selection_pouring` остаётся в 3DO без двойного расхода — ОСК-выборка фонов «догоняет». BUCKET_LABELS, VISIBLE_BUCKETS (7 видимых), CAPACITY_FIELDS (post_3do=1 заливщик, post_osk=2 постпечатника + legacy post_print fallback в bucketHoursPerDay). PlannerPage: убрана кнопка «↺ Автоплан» + ConfirmDialog, заменена селектом «Горизонт: 1/2/3 месяца» (HORIZON_PRESETS 22/44/66 раб. дн.) с записью в plan-store.horizonDays. font-display на заголовок. useScheduleResult читает horizonDays из стора. buckets.test.js обновлены (3 теста), все 638 проходят | — | [buckets.js](src/features/production-planner/lib/buckets.js), [norms.js](src/features/production-planner/lib/norms.js), [PlanningSettings.jsx](src/features/production-planner/components/PlanningSettings.jsx), [PlannerPage.jsx](src/features/production-planner/pages/PlannerPage.jsx), [plan-store.js](src/features/production-planner/store/plan-store.js), [useScheduleResult.js](src/features/production-planner/hooks/useScheduleResult.js) |
| R17.5 | ReportsPage Unit Economics: «Маржа ₽»/«Маржа %» → «Разница ₽»/«Разница %», формула `price_final − Себестоимость материалов` (без труда). xlsx-выгрузка: объединены «Себест. итого (мат+труд)» и «Себест. материалов» в одну колонку. Названия плёнки/ламинации подтянуты из k24_materials. useAnalyticsData + ProductionWidgets: добавлены 3 tile в погонных метрах — Печать/Ламинация/Резка из film_meters/lamination_meters/film_meters_cut (`alwaysShow=false`). Бриф закрыт по xlsx-выгрузке и виджетам погонных метров | — | [ReportsPage.jsx](src/features/reports/pages/ReportsPage.jsx), [useAnalyticsData.js](src/features/analytics/hooks/useAnalyticsData.js), [ProductionWidgets.jsx](src/features/analytics/components/ProductionWidgets.jsx) |
| R17.6 | БОПП-matching по габаритам. Миграция 061: `k24_materials.{width_mm, height_mm}` INTEGER (backfill вручную через UI для ~28 ПБ позиций). material-forecast.js: новая чистая функция `pickBoppMaterial(items, candidates)` с критерием `max(w,h) ≥ требуемого max + 4мм` и `min(w,h) ≥ требуемого min + 4мм` (ориентация изделия не важна), сортировка по минимальной площади (плотнее упаковка). forecastMaterials принимает `boppCandidates`, возвращает `lookup={by:'materialId', value}` для единственного подходящего пакета. MaterialForecast.jsx подгружает packaging_bag-позиции и передаёт. +7 unit-тестов для матчинга | 061 | [material-forecast.js](src/features/orders/lib/material-forecast.js), [MaterialForecast.jsx](src/features/orders/components/MaterialForecast.jsx) |

**R17.4 — Planner Capacity v2** (per-employee JSON schema): отложен в конец серии. Старая capacity v1 покрывает текущие задачи менеджера через R17.3 split на 3DO/ОСК. Полный v2 со сложной таблицей сотрудников требует ~8ч работы + риск переписки `schedule()`, без явной жалобы менеджера на точность расчёта. Активируем после демо R17.0–R17.6 если будет фидбэк.

**Не сделано в R17, отложено осознанно**:
- **R17.0 OrdersPage autoswitch фикс** — без репро от менеджера. План помечал как открытый вопрос: «когда конкретно случается? при reload? при возврате с /orders/[id]?». Подождём фидбэк.
- **R17.1 история разделители + edit/delete production_logs** — OrderHistoryTab пока без секций по этапам и без inline edit/delete. Менеджер видит общий feed status_history + production_logs. ConfirmDialog паттерн уже есть в OrderComments — переиспользуется при добавлении.
- **R17.2 autofill prefill + плавная анимация** — формулировка брифа неоднозначна («ранее число в строке ввода должно быть автоматически учтено»). transition-all duration-500 уже на ProgressBar — если менеджер видит «перезагрузку», нужен видеорепро. Откладываем до фидбэка.
- **R17.3 скролл к предыдущим дням** + усиленная подсветка ячеек — текущая `ring-2 ring-info` + затемнение работают, кнопка горизонта закрыла половину запроса. Скролл назад — отдельный UX.
- **R17.5 hover-прогресс на /orders** + drill-down сотрудников + dashboard forecast — требуют Tooltip-компонент (Radix/headless) или новые компоненты EmployeeDetailDrawer + 3DayForecastWidget. R17.7+.
- **R17.6 width_mm/height_mm в MaterialEditModal** + бейдж «нет размера» в WarehousePage + extra_backgrounds подзадачи + полный RBAC аудит — UI/UX работа без блокирующих жалоб. Менеджер сам пропишет размеры через текущий edit (если форма поддерживает поля) или через прямой SQL.
- **k24_orders RLS SELECT** — известная дыра R14.8+ open question, security phase 3.

645 unit-тестов. Прод-деплой через `npx vercel deploy --yes --prod --scope margolinilya-creates-projects` (DEBUG=* workaround).

## R21 — Аудит 05.07 (полная проверка + фиксы, 4 миграции)

Полный аудит по запросу «проверь все»: lint/tests/build зелёные, ревью R19/R20/security phase 3 двумя агентами, Supabase advisors, сверка репо↔прод. Главная находка: CLAUDE.md заявлял миграцию 072 применённой, а в проде её не было — финколонки читались воркером из DevTools. Все находки закрыты одной серией:

| Что | Где |
|-----|-----|
| **072** — REVOKE финколонок k24_orders (см. блок R14 выше — теперь реально применена) | [072_orders_finance_revoke.sql](supabase/migrations/072_orders_finance_revoke.sql) |
| **073** — check_stage_completion: target multi-variant = SUM(k24_order_items.qty) при items>1; все SUM по production_logs фильтруют `deleted_at IS NULL` | [073_completion_multivariant_and_deleted.sql](supabase/migrations/073_completion_multivariant_and_deleted.sql) |
| **074** — смена формы стикера (ставка заливки) только с правом `order:edit`: триггер на k24_pack_designs.shape_type + sticker_shape добавлен в k24_protect_order_columns. Работник больше не может поднять себе ставку из формы заливки. UI: селект формы в PackDesignsForm скрыт без order:edit | [074_protect_sticker_shape.sql](supabase/migrations/074_protect_sticker_shape.sql), [PackDesignsForm.jsx](src/features/production/components/PackDesignsForm.jsx) |
| **075** — гигиена: 5 дублей индексов дропнуты; UPDATE-политики k24_orders консолидированы в одну (ушла легаси-роль assembler, designer сохранён); `REVOKE EXECUTE ... FROM anon` на все функции public + default privileges; удалены public-политики PinheadOS `foto i1iz3l_*` на sku-photos (бакет с 4 файлами остался — удаление за владельцем) | [075_db_hygiene.sql](supabase/migrations/075_db_hygiene.sql) |
| Отчёты: `.is('deleted_at', null)` в useBonusReport/useEmployeeReport/useQualityReport (удалённый лог больше не оплачивается); фолбэк ставок дополнен pouring_shapes (синхрон с WORKER_RATES); targetStickers/излишки multi-variant = сумма qty видов | [useReports.js](src/features/reports/hooks/useReports.js) |
| costForOrder: метры плёнки стикеров 3D-пака больше не ценятся по позиции фонов — per-code разбор с фолбэком на material_code; ограничение film_type_stickers===film_type задокументировано | [materials-cost.js](src/features/reports/lib/materials-cost.js) |
| OrderProgressTab: order-level линии на VARIANT_STAGES при multi-variant исключают per-item логи (`excludeItemLogs`) — «Напечатано 300/100» ушло | [OrderProgressTab.jsx](src/features/orders/components/OrderProgressTab.jsx) |
| VariantLogForm/PackDesignsForm: общий `generateUuid()` (getRandomValues-фолбэк для старых WebView — идемпотентный ретрай работает и там); правка значений драфта сбрасывает `_logId` (повтор после потерянного ответа больше не выбрасывает новые цифры молча) + открепляет коробку-носителя | [uuid.js](src/shared/lib/uuid.js), [VariantLogForm.jsx](src/features/production/components/VariantLogForm.jsx) |
| CreateOrderPage: валидация номеров спец-стикеров (дубли/диапазон 1–N) до submit; applyPackShapes детектит update с 0 строк через `.select('id')` | [CreateOrderPage.jsx](src/features/orders/pages/CreateOrderPage.jsx), [usePackDesigns.js](src/features/production/hooks/usePackDesigns.js) |
| computeIncoming пропускает sample_print (метры образца ≠ штуки — класс бага prepress); бейдж item_idx в истории — «Размер #N» (не путается с дизайн-видом) | [production-logs.js](src/features/production/lib/production-logs.js), [ProductionLogHistory.jsx](src/features/production/components/logs/ProductionLogHistory.jsx) |
| security-тест: проверка «нет прямого чтения финансов из k24_orders» видит многострочные select-цепочки и embed'ы (старый построчный grep был вакуумным) | [rls-policies.test.js](security/rls-policies.test.js) |

**Осознанно отложено:** фиксация формы/ставки в логе на момент работы (ретроактивность легитимных смен формы менеджером); realtime-утечка финколонок (walrus); split себестоимости при одинаковом коде плёнок двух треков; удаление содержимого sku-photos (за владельцем); включение leaked password protection в Auth (дашборд, вручную).

## R22 — ТЗ v1.0 от 20.07.2026 (8 релизов, миграции 079–085)

Формализованное ТЗ менеджера (27 стр., 8 фаз). Главный разворот: **отказ от параллельных подзадач стикеры/фоны → подзадачи-допечатки**. Реализовано серией R22.0–R22.7.

| Релиз | Фаза ТЗ | Что | Миграция |
|-------|---------|-----|----------|
| R22.0 | 6 | Баг-фиксы: перезагрузка страницы при сохранении прогресса (useOrderDetail `loadedIdRef` — Skeleton только при 1-м заходе); имя плёнки на печати из `order.film_material.name` (ProductionLogForm.resolveFilmLabel); «нет прав» на расходе склада — RLS INSERT `k24_material_transactions` переписана на `material:add_transaction` через k24_role_permissions (был дрифт репо↔прод: `role IN (admin,manager)`) + preflight в MaterialConsumption | 079 |
| R22.1 | 1 | **Подзадачи-допечатки** (`track='reprint'`): ручная допечатка по браку, старт с 'print', полный маршрут заказа, страница `/production/subtask/:id` с формой учёта, гейт «заказ не завершён пока есть незавершённые допечатки». `k24_production_logs.subtask_id`+`qty_dried`. RPC `create_reprint_subtask`/`advance_reprint_subtask` (все роли, optimistic-lock, серверная сверка qty). Триггер `fn_block_done_with_open_reprints`. `getReprintRoute`. Хуки `useReprintSubtasks`/`useReprintSubtask`/`useReprintQueue`. Старая система (bg/stickers/extra) → `is_legacy` read-only | 080, 081 |
| R22.2 | 2 | Excel-отчёт сотрудника по дням: `useEmployeeReport.days` стал подневным объектом (минуты+штуки+заработок), `buildEmployeeReportAoa` ([employee-report.js](src/features/reports/lib/employee-report.js)), кнопка «Выгрузить отчёт» + выбор периода на карточке | — |
| R22.3 | 3 | «Образец» (цветопроба) A5 PNG/PDF: [SampleProof.jsx](src/features/techcard/components/SampleProof.jsx) на присланной подложке-шаблоне (`sample-proof-template.png`) + динамика (номер/дата/тип/материал/размер). Тип `sample` в PrintPreviewModal. Шрифт Akt — слот @font-face (файлов пока нет, системный фолбэк) | — |
| R22.4 | 4А+4Б | **Маршрут stickerpack3D** линейный: cutting→selection→pouring→drying→assembly_3d (selection_pouring упразднён). `.order`: selection 10 < pouring 11 < drying 12 (меню «Выборка выше Заливки»). Новый этап/очередь «Сушка» (`/production/drying`). Ключи selection_pouring/batch_layout сохранены с меткой «(устар.)». Демонтаж dual-track: `useOrderSubtasks` фильтрует `is_legacy` (старый UI инертен), StatusSwitcher показывается для stickerpack3D, useSubtaskQueue удалён. Payroll/аналитика/цвета — ветки selection_pouring СОХРАНЕНЫ для истории. Бейджи: prepress+sample_layout, selection/drying | 082, 083 |
| R22.5 | 5 | Брак сушки в «3D отделе»: `compute3DPouringReport` колонка «Брак» = заливка + сушка (stage='drying', track='stickers'); ThreeDPouringTab запрос + pouring/drying | — |
| R22.6 | 7 | Настройки склада: `k24_warehouse_categories`/`k24_warehouse_statuses` (сид В наличии/Заказано/Ожидает поставки), `k24_materials.category_id`/`wh_status_id` (FK ON DELETE SET NULL), вкладка [WarehouseSettings.jsx](src/features/settings/components/WarehouseSettings.jsx) с CRUD + предупреждение при удалении используемого | 084 |
| R22.7 | 8 | Формы учёта: препресс «Файлов подготовлено к печати» (`prepared_qty`, unit файлов); резка «Нарезано изделий» + брак (`disabledUntil`) — брак уменьшает прогресс (check_stage_completion v4); сборка 3D «Собрано изделий» без прогресс-бара (`noProgressBar`); **выборка stickerpack3D** оплата ×stickers_per_pack (calculateWorkerPayout/useReports/useCabinetStats — embed +order_type). Поля БД не переименованы | 085 |

**Решения пользователя (22.07):** всё ТЗ одной серией; ассеты образца (шаблон + шрифты Akt) — шаблон получен, шрифты позже; новый маршрут stickerpack3D после резки = selection→pouring→drying→assembly_3d; sticker3D без изменений.

**Осознанно отложено (R22):** печать/резка stickerpack3D остаются dual-track (две плёнки) ради корректного списания материалов — ТЗ-упрощение до одного поля сломало бы `deduct_materials_from_log`; шрифты Akt (ждём файлы от менеджера — сейчас системный фолбэк); backfill `category_id` материалов (пока NULL → фолбэк на `getMaterialCategory`).

732 unit-теста. Прод-деплой через `npx vercel deploy --yes --prod --scope margolinilya-creates-projects`.

## R23 — ТЗ v1.0 от 23.07.2026 (следующий круг, миграция 087)

Повторное ТЗ менеджера после R22. Фазы 2/4А/4Б/6 уже закрыты в R22 — к работе критический баг отчёта, категории склада, переработка образца на A4, упрощение плёнок stickerpack3D. Фаза 1 (подзадачи) оказалась полностью закрытой в R22.1.

| Релиз | Фаза ТЗ | Что | Миграция | Ключевые файлы |
|-------|---------|-----|----------|----------------|
| R23.0 | 5 | Баг «3D отдел» при своём периоде: `ThreeDPouringTab` использовал локальный `rangeFromPeriod`, не знавший `custom:YYYY-MM-DD:YYYY-MM-DD` → диапазон схлопывался в «сегодня» → таблица пустая. Заменён на общие `getSince`/`getUntil` из useReports (парсят `custom:`/`today`), `.gte/.lte` по обеим границам | — | [ThreeDPouringTab.jsx](src/features/reports/components/ThreeDPouringTab.jsx) |
| R23.1 | 7 | Категории склада (доработка R22.6): сид 9 категорий в `k24_warehouse_categories` + backfill `k24_materials.category_id` по type+БОПП-ширине (миграция 087, применена в прод — 82/82 материала категоризованы). «Тип» → «Категория» в формах: селект из БД-категорий, `deriveTypeFromCategory` выводит функциональный `type` (FilmFields/units/списание остаются на `type`). Фильтр/таблица/плитки читают `category_id` с фолбэком на `getMaterialCategory`. Добавление категории в настройках → сразу в фильтре и формах (общая таблица) | 087 | [category-type.js](src/features/warehouse/lib/category-type.js), [useWarehouseCategories.js](src/features/warehouse/hooks/useWarehouseCategories.js), [MaterialForm.jsx](src/features/warehouse/components/MaterialForm.jsx), [MaterialEditModal.jsx](src/features/warehouse/components/MaterialEditModal.jsx), [WarehouseFilterBar.jsx](src/features/warehouse/components/WarehouseFilterBar.jsx), [MaterialsTable.jsx](src/features/warehouse/components/MaterialsTable.jsx) |
| R23.2 | 3 | Образец-цветопроба переработана с A5-оверлея на PNG-шаблоне на полностью программную A4-вёрстку (826×1169 CSS → scale 3 → ~2478×3507, 300 DPI): капсула номера `#ECECEC`, тёмная капсула даты+лого `#5C5C5C` (дата из `created_at`, не today), центральное превью изделия (`findPreviewAttachment`), нижняя карточка с легендой (Надсечка `#5566D6` / Сквозной рез `#63B32F` — статичные иконки) и инфо-таблицей из 7 полей. `sample-proof-template.png` больше не нужен. PrintPreviewModal CONFIG.sample → A4, JPEG q0.92 | — | [SampleProof.jsx](src/features/techcard/components/SampleProof.jsx), [PrintPreviewModal.jsx](src/features/techcard/components/PrintPreviewModal.jsx) |
| R23.3 | 8 | **Одна плёнка stickerpack3D + учёт по видам.** `DUAL_TRACK_STAGES` опустошён → печать/резка стали одиночными формами («напечатано изделий» + плёнка / «нарезано» + брак, виды убраны). CreateOrderPage/AdminOrderEditor: убран второй селект «Плёнка стикеров» — на submit `film_type_stickers`/`film_stickers_material_id` = NULL (колонки БД не дропаются — история сохранена). Forecast: метры стикеров (0.65×1.3) слиты в единую строку «Плёнка». `PACK_STAGES_3D_PACK` = `['prepress','pouring','drying']` (print/cutting убраны, pouring/drying добавлены) → заливка/сушка ведут учёт по видам (PackDesignsForm). Single-render ветка получила guard `stage!=='drying'` против дубля поля «Брак» | — | [constants.js](src/shared/constants.js), [OrderProgressTab.jsx](src/features/orders/components/OrderProgressTab.jsx), [CreateOrderPage.jsx](src/features/orders/pages/CreateOrderPage.jsx), [AdminOrderEditor.jsx](src/features/orders/components/AdminOrderEditor.jsx), [material-forecast.js](src/features/orders/lib/material-forecast.js) |
| R23.4 | 1 | **Аудит: Фаза 1 (подзадачи-допечатки) уже полностью закрыта в R22.1.** Все 11 критериев приёмки выполнены; вкладка «Подзадачи» между Прогресс/Расход (3.3.1), форма создания (кол-во обяз. + причина/комментарий опц., 3.3.3), поля формы по этапам (3.4.3, вкл. Сушка = Высушено+Брак). Explore-аудит подтвердил корректность связки create/advance RPC ↔ `REPRINT_STAGE_QTY_FIELD`, маршрута `getReprintRoute`, очередей, гейта `fn_block_done_with_open_reprints` — блокирующих дефектов нет | — | — |

**Ключевые решения R23:**
- **Триггер `deduct_materials_from_log` не трогаем** (миграция 088 отменена): single-track печать пишет `track=null` → списывает с `film_material_id` (одна плёнка); warning-блок (`track='stickers'`+плёнка) стал недостижим для нового потока. Переписывать SECURITY DEFINER ради мёртвого кода — риск без пользы.
- **Двухтрековые ПОЛЯ** в `STAGE_FIELDS.print/cutting` оставлены как документация исторической структуры логов (`track='backgrounds'/'stickers'`); формой не используются (`isDualTrack`→false), историю читаем через агрегации без фильтра по треку.
- **Фаза 1 «доработки» изначально не входили в ТЗ 23.07** — но менеджер попросил три из них напрямую после демо → реализованы в **R23.5** (см. ниже). Три low-severity находки аудита (мёртвый SELECT, гонка item_idx с безопасным фейлом, недостижимая cron-ветка reprint-drying) не ломают поведение — оставлены как есть.
- **filmTypeStickers** в forecast/CreateOrderPage — legacy-параметр, игнорируется (сохранён в сигнатурах для обратной совместимости).

746 unit-тестов. Прод-деплой через `npx vercel deploy --yes --prod --scope margolinilya-creates-projects`.

### R23.5 — три доработки подзадач-допечаток (прямой запрос менеджера, миграции 089–090)

Не из ТЗ 23.07 — заказаны напрямую после демо R23.0–R23.4.

| # | Что | Миграция | Ключевые файлы |
|---|-----|----------|----------------|
| 1.1 | **Селектор вида при создании допечатки.** `k24_order_subtasks.view_ref INT` (nullable; `item_idx` занят под номер допечатки). `create_reprint_subtask` пересоздан с 6-м параметром `p_view_ref DEFAULT NULL` (DROP старой сигнатуры → без overload). `OrderSubtasksTab`: селектор «Вид» — источник `usePackDesigns` (stickerpack3D, «Вид #N») / `useOrderItems` (иначе, «Размер #N · WxH»), показ при >1 виде, обязателен. Метка «Вид #N»/«Размер #N» через `reprintViewLabel(orderType, viewRef)` на `SubtaskCard`/`SubtaskDetailPage`. view_ref — информационный, маршрут/оплата/логи не меняет | 089 | [089_...sql](supabase/migrations/089_r23_5_subtask_view_ref.sql), [useReprintSubtasks.js](src/features/orders/hooks/useReprintSubtasks.js), [OrderSubtasksTab.jsx](src/features/orders/components/OrderSubtasksTab.jsx), [SubtaskCard.jsx](src/features/production/components/SubtaskCard.jsx), [constants.js](src/shared/constants.js) |
| 1.3 | **Таймер 36ч + досрочный переход на сушке подзадачи.** `subtask.drying_started_at` уже есть (043) и ставится триггером 044 — миграция для таймера не нужна. `DryingTimer` на `SubtaskDetailPage` при `status==='drying'`. Кнопка «Перейти на следующий этап →» (admin/manager, ConfirmDialog) → **отдельная** RPC `force_advance_reprint_subtask` (минует qty-гейт; критичный `advance_reprint_subtask` НЕ трогали) | 090 | [090_...sql](supabase/migrations/090_r23_5_subtask_force_advance_and_delete.sql), [useReprintSubtask.js](src/features/production/hooks/useReprintSubtask.js), [SubtaskDetailPage.jsx](src/features/production/pages/SubtaskDetailPage.jsx) |
| 1.5 | **Удаление допечатки (admin/manager + аудит).** RPC `delete_reprint_subtask` — гейт роли, отказ при `status='done'` ИЛИ наличии не-удалённых логов («создана по ошибке» = пустая). Пишет `k24_order_audit(field_name='reprint_deleted')`, FK-safe детач soft-deleted логов, DELETE строки. UI: «✕» на `SubtaskCard` + «Удалить» на `SubtaskDetailPage` (скрыты для завершённой), ConfirmDialog | 090 | [090_...sql](supabase/migrations/090_r23_5_subtask_force_advance_and_delete.sql), [OrderSubtasksTab.jsx](src/features/orders/components/OrderSubtasksTab.jsx) |

**Решения R23.5:** view_ref — только метка (не новая ось учёта); досрочный переход — отдельная RPC (advance не трогаем); удаление — только пустых допечаток (без потери данных/реверса склада). Миграции 089/090 backward-compatible (nullable колонка, 6-й параметр с DEFAULT → текущий фронт с 5 арг. резолвится), применены в прод через Supabase MCP.

749 unit-тестов. Прод-деплой через `npx vercel deploy --yes --prod --scope margolinilya-creates-projects`.

### R23.6 — виджет «Прогресс по этапам» после R22.4/R23.3 (фидбэк 24.07, миграция 091)

Виджет `ProgressLinesWidget` (getProgressLines/aggregateLine в [OrderProgressTab.jsx](src/features/orders/components/OrderProgressTab.jsx)) не был обновлён под R23.3/R22.4 для stickerpack3D:

- **Печать/резка показывали 0**: строки фильтровали `track='stickers'`, а single-track формы R23.3 пишут `track=null`. `getProgressLines` теперь принимает `logs` и для печати/резки stickerpack3D считает через `pushPackPrintCutLines` — единицы лога определяются по эпохе/источнику: `track='backgrounds'` = фоны старой формы; `track='stickers'` = стикеры старой формы (до R23.3); `track=null + subtask_id` = допечатка R22.1 (тираж в стикерах — создаётся из брака сушки); `track=null` = одиночная форма R23.3 (изделия). Итог сводится в стикерах с приведением единиц (`× / ÷ stickers_per_pack`), поэтому переходные заказы (логи обеих эпох) и допечатки корректны. **Два режима отображения** (решение менеджера 24.07): заказ, у которого на этапе есть legacy-логи (`track='stickers'/'backgrounds'`), видит старый набор строк «стикеры + фоны»; без них — новый «изделия + стикеры». Готовые числа передаются строке через `line.precomputed` (aggregateLine возвращает их напрямую).
- **«Залито стикеров» и «Годных после сушки» показывали тираж после слеша**: после линейного маршрута R22.4 stickerpack3D попадает на строки `pouring`/`drying`, у которых не было `target` → fallback `order.qty`. Обеим строкам задан `target: packStickerTarget` (qty × stickers_per_pack; для sticker3D = qty — без изменений). Таргет формы заливки в `CurrentStageWidget` синхронизирован.
- **Миграция 091** — `check_stage_completion` v5: ветка `pouring` для stickerpack3D сравнивает залитые с qty × stickers_per_pack (раньше диалог «Завершить этап?» всплывал при тираже залитых). Применена в прод через Supabase MCP. Печать/резка серверно остаются по qty (изделия) — консистентно с первой строкой виджета.

### R23.7 — образец-цветопроба переведён на A5 по детальному спеку (24.07)

Менеджер прислал детальный спек образца в **формате A5** (1748×2480 px, 300 DPI) — R23.2 был сделан на A4 по более общему тексту ТЗ. `SampleProof.jsx` переверстан под A5: CSS-холст **874×1240**, экспорт `scale 2` → ровно **1748×2480** (≈4.3 Mpx, безопасно на телефонах). Размеры капсул/радиусов/полей — из спека ÷2 (капсула номера 450×60 r30, шрифт 40px; капсула даты 325×40 r20; карточка r17 pad20; превью 75%×55%; фирменная иконка 50px). Легенда реза рисуется кодом: **надсечка = пунктирный контур** (`#5566D6`), **сквозной рез = сплошной** (`#63B32F`) — файлов геометрии реза (`icn-*.SVG`, `Icon-glaza.SVG`) нет, аппроксимированы; лого — существующие `kontora-logo(-white).png`. Таблица 7 полей по спеку (Тип изделия/Материал/Размер/Количество/Заказчик/Дата создания/Исполнитель). `PrintPreviewModal` CONFIG.sample → A5 `[148,210]`, JPEG q0.95.

**Отложено/ограничения:** CMYK для PDF недостижим через html2canvas/jsPDF (браузерный canvas всегда RGB) — вывод RGB (для проверки/печати достаточно; настоящий CMYK = серверный рендер, отдельная задача). Фирменные SVG-ассеты (`Icon-logo.svg`, `icn-nadsechka.SVG`, `icn-skvoznoy.SVG`, `Icon-glaza.SVG`) не приложены — при получении подменяются точь-в-точь. Таблица «Дата создания» = `created_at` (спек упоминал «дату генерации», но поле с таким лейблом логичнее держать датой заказа — консистентно с капсулой).

## R24 — фидбэк менеджера 24.07 (5 правок, миграция 092)

Пять точечных правок после R23.6/R23.7. Ветка `claude/new-edits-group-bh24ug`. Две задачи — баги, три — доработки. Корни найдены 3 Explore-агентами + чтением живой БД.

| # | Что | Файлы |
|---|-----|-------|
| 1 | **БОПП на упаковке подзадачи-допечатки** + миграция 092. `SubtaskLogForm` на `stage='packaging'` рендерит блок «Расход упаковки» (выбор БОПП-пакета/коробки из `usePackagingMaterials`, подсказка коробок `ceil(packs/capacity)`), поля домержатся в `data` в обход числового цикла. **Миграция 092** восстановила списание БОПП/коробок в `deduct_materials_from_log` — блок был в 031, затёрт 043/055/057 (в проде списания упаковки не было вообще). Триггер висит на всех логах без фильтра subtask_id → списание включилось и для обычной упаковки заказа, и для подзадач. Дельта NEW−OLD с deleted_at; материал `COALESCE(new_mid, old_mid)` для DELETE-реверса. **⚠️ Поведение:** авто-списание БОПП снова активно на обычной упаковке — если менеджер вёл БОПП вручную через инвентаризацию, возможен двойной учёт. | [SubtaskLogForm.jsx](src/features/production/components/logs/SubtaskLogForm.jsx), [092_...sql](supabase/migrations/092_restore_packaging_deduction.sql) |
| 2 | **«3D отдел» — бесконечная перезагрузка на «7 дней»/«30 дней».** `ThreeDPouringTab` считал `since=getSince(period)` в теле рендера и клал в deps `useEffect`; для '7'/'30' `getSince` → `subDays(new Date(),N).toISOString()` (новые мс каждый рендер) → бесконечный рефетч. Теперь effect зависит от стабильного `period`, границы считаются внутри (как остальные вкладки). | [ThreeDPouringTab.jsx](src/features/reports/components/ThreeDPouringTab.jsx) |
| 3 | **Окно «Сушка ещё не запущена» при заказе на сушке.** `useOrderDetail` не выбирал `drying_started_at` → `DryingTimer` получал undefined → плейсхолдер. Добавлен в `DETAIL_FIELDS_BASE`. Колонка уже в GRANT authenticated + во view `k24_orders_full` (проверено) → миграция не нужна. Триггер 044 ставит колонку, авто-переход 36ч (cron 045), досрочный — StageJumper `force`. | [useOrders.js](src/features/orders/hooks/useOrders.js) |
| 4 | **Образец: дата генерации + центрирование капсул.** Верхняя капсула теперь = дата нажатия «Образец» (`useState(()=>new Date())`), а не `created_at`; таблица «Дата создания» осталась `created_at`. Центрирование обеих капсул переведено с flex (нестабилен в html2canvas) на блок `text-align:center` + `line-height=высота капсулы`. | [SampleProof.jsx](src/features/techcard/components/SampleProof.jsx) |
| 5 | **Прогресс-бар вида на «Сушке»** (строгий спек: менять только расчёт/значения/%/цвет/ограничение брака). Бар стартует полным от «поступило» (Σ pouring `stickers_good` по виду), убывает по мере брака (сохранённый + live-черновик). `годное = поступило − брак`; `pct = min(100, годное/тираж×100)`; зелёный `#63B32F` при `годное≥тираж`, иначе красный `#E53935`; инпут брака `max = поступило − сохранённый`. Чистый хелпер `computeDryingBar` + 6 тестов. Структуру карточек/инпут/кнопку не трогали. | [PackDesignsForm.jsx](src/features/production/components/PackDesignsForm.jsx), [production-logs.js](src/features/production/lib/production-logs.js) |

**Решения:** Задача 1 — списание восстановлено для всех логов упаковки (дефолт; изначально задуманное поведение). Задача 4 — капсула = дата генерации, таблица «Дата создания» = дата заказа (отдельное поле). Задача 5 — «поступило» считается напрямую из pouring-логов (в `DUAL_TRACK_FIELDS` нет ключа `pouring` после линейного маршрута R22.4; общий хелпер `computeIncomingPerDesign` не трогали).

755 unit-тестов. Прод-деплой через `npx vercel deploy --yes --prod --scope margolinilya-creates-projects`.

## R25.8 — Склад: журнал операций, поступления, Excel (ТЗ Фаза 8, миграции 096–098)

- **Операции склада** (`k24_material_transactions`) получили `kind` (purchase/opening/order_consumption/manual_consumption/inventory/correction), `op_date` (дата поступления / дата внесения по Москве), `supplier`, `doc_number`, `is_auto`, `needs_review`, `updated_by/at`. BEFORE INSERT-триггер `trg_material_tx_defaults` — страховка по классификатору `k24_classify_material_tx` (JS-зеркало `classifyMaterialOperation` в [warehouse-journal.js](src/features/warehouse/lib/warehouse-journal.js)).
- **Запись — только через RPC**: `warehouse_add_operation` (приход/расход/начальный остаток, операция + остаток атомарно), `warehouse_inventory` (массовая инвентаризация одной транзакцией). Фронт вызывает `addMaterialTransaction({ kind, … })` — `kind` обязателен (тест). `createMaterial` пишет операцию «Начальный остаток». `deduct_materials_from_log` / `delete_order_cascade` передают `kind/is_auto/op_date`.
- **Чтение** — view `k24_material_movements` (позиция/категория/заказ/автор + «остаток после» оконной функцией назад от `stock_qty`, деньги NULL без `view:finance`) через RPC `warehouse_movements(p_filters jsonb)` (одни фильтры для списка, итогов `warehouse_movements_totals` и Excel), сводка — `warehouse_turnover(from, to, category_ids)`. Позиции — view `k24_materials_full` (`unit_cost` маскирован). Оба view owner-run (как `k24_orders_full`), не security_invoker: после 098 invoker-view падал бы 42501.
- **«Уточнить»** — `update_material_operation` (право `warehouse:edit_operation`, admin+manager): дата/вид/поставщик/№ док./комментарий только у ручных операций, количество и сумма не меняются, аудит в `k24_material_transaction_audit`.
- **UI**: вкладки `/warehouse?tab=journal` («Журнал операций», фильтры в URL, догрузка по 100, итоги по всему фильтру) и `?tab=receipts` («Поступления»: журнал по категориям + оборотная ведомость). Карточка позиции — новая форма прихода/расхода и полная история. Excel — `downloadXlsxBook` + `fetchAllChunked` (порции по 1000, предел 50 000) в [export-xlsx.js](src/shared/lib/export-xlsx.js); без `view:finance` денежных колонок нет.
- **Деньги склада** (суммы, цены, средняя цена) видны только с `view:finance` — на экранах, в Excel и (после 098) на сервере.
- **Порядок применения**: 096 → 097 (перенос: классификация, «Начальный остаток» на разницу без суммы, NOT NULL; самопроверка остатков/WAC) → деплой фронта → **098 только после деплоя** (REVOKE `total_cost/unit_cost` и `k24_materials.unit_cost` у authenticated). Процесс для новых колонок этих таблиц: колоночный GRANT + для `k24_materials` — колонка в конец `k24_materials_full`. Никаких `select('*')` по `k24_materials` / `k24_material_transactions` (security-тест).

## R25 — ТЗ «Доработки в Контору 24 (16.11)» (8 фаз, миграции 093–105)

ТЗ от 17.11.2026 (Google Doc 1mmUreOg…), 8 фаз. Сделано за одну серию 17.11 агентами в worktree, каждая фаза: ревью миграции → применение через Supabase MCP → `npm run check` → сверка с эталоном отчётов → деплой → браузерный смоук (read-only, 375px + десктоп). Ветка `claude/document-review-and-plan-txwipp`.

**Сквозное:** `k24_orders.route_version` (1 — все заказы до 17.11, 2 — новые); v1-маршруты защищены снапшот-тестом `routes-v1.snapshot.test.js`. Эталон отчётов май–ноябрь — `scripts/baseline/` (`r25_reports_baseline.sql` + `compare.mjs`): оплата 278 164 ₽, брак 13 602, годных 122 715 — совпадают после всех миграций. Оплата — единый `computeLogPayout(log, order, rates)` в constants.js.

| Фаза | Что | Миграции |
|------|-----|----------|
| 0 | Эталон отчётов, единый `computeLogPayout` | — |
| 1 | Маршрут v2: этапы ОП `awaiting_payment`/`design_approval`/`subcontract`/`awaiting_pickup`/`delivery`, «ТК» вместо «ОТК», раздел `/sales`, история статусов с `kind`/`note`, гейт допечаток на выходе с ТК, упаковка оплачивается v1 / 3D / БОПП | 093 |
| 2 | ТК: брак по типам (`production_logs.defect_stage`), `applyOtkDefects`, `OtkDefectsForm`, «Создать допечатку» из недостачи, вкладка «Качество», «Брак ТК» в 3D-отделе; ТК не оплачивается | 094 |
| 3 | Допечатки в списке/канбане/календаре заказов, `rollback_reprint_subtask` (право `subtask:rollback`, запрещён после ТК), счётчик на вкладке «Подзадачи» | 095 |
| 4 | Форма заказа: «Прочее» + `product_name`, субподряд (`k24_contractors`, `contractor_cost` — финансовая), монтажная плёнка (`montage_material_id`, `montage_meters`, списание), `needs_edit`, до 9 видов, `formatOrderType(order)` в shared/lib/utils | 099 |
| 5 | Калькулятор `/calculator` (`src/features/calculator`), 6 контрольных расчётов А.4 до рубля, настройки + история `k24_calc_settings_history`, плёнки по `k24_materials.calc_price_group` | 100 |
| 6 | «Создать заказ» из калькулятора (`CreateOrderForm` вынесен из страницы), `k24_orders.calc_snapshot` (финансовая), блок «Расчёт из калькулятора» в Финансах | 101 |
| 7 | Типы заказов и свои этапы: `k24_order_types`/`k24_stage_defs`, `k24_orders.route_snapshot` (+FK order_type), `route-registry.js`, конструктор маршрута в настройках, свои этапы `custom_N` (очередь `/production/stage/:key`, `qty_done`, ставки типа), материалы по категориям склада (`show_in_order`/`order_field`/`consume_stage`, `k24_order_materials`, `extra_consumption`) | 102–105 |
| 8 | Склад: журнал операций, поступления, Excel, деньги склада только с `view:finance` | 096–098 |

**Порядок `getOrderRoute`:** v1 → константы как было; v2 субподряд → `ROUTE_SUBCONTRACT_V2`; v2 со снимком → `route_snapshot.stages`; v2 без снимка → тип из реестра; иначе константы. Фильтры v2 — `applyV2Rules`.

**Процесс для новых колонок:** `k24_orders` — колоночный GRANT (если не финансовая) + в конец `k24_orders_full` (последняя версия — 103) + при необходимости в `k24_protect_order_columns`; `k24_materials` — в конец `k24_materials_full` (последняя — 100). Подписи этапов — только через `getStatusMeta` (тест-сторож в `custom-stages.test.js`).

**Смоук-фиксы 17.11:** «Калькулятор» в меню; журнал изменений во вкладке «История» (embed `k24_profiles!changed_by` на `k24_order_audit` падал PGRST200 — FK ведёт в auth.users, с R14.3); полоса `Tabs` прокручивается внутри (горизонтальный скролл на 375px).

**Миграция 104** применена в прод частями (104a ядро, 104b check_stage_completion, 104c2 CHECK defect_stage, 104c1 RPC удаления): подтверждение Supabase для опасных команд не успевает за таймаут MCP, если слать всё одним запросом — делить на короткие части. **Открыто:** калькулятору нужны ценовые группы плёнок (Настройки → Калькулятор). Пачки ценовых уровней стикерпаков в ТЗ не заданы — взяты 2 000–4 999 / 5 000–9 999 / 10 000–20 000, сверить с порталом. Панель Agentation (App.jsx) показывается всем в проде и даёт +74px ширины на телефоне в калькуляторе.

## Обработка ошибок

- **toast.error в action handlers:** `toast.error(translateError(err).message)` — перевод Supabase ошибок на человеческий русский
- **error в data hooks:** хук возвращает `{ data, loading, error, refetch }`, страница рендерит `<ErrorState error={error} onRetry={refetch} />`
- **Non-critical RPC:** `safeRpc('rpc_name', params, { source: 'caller.method' })` — log-only в Sentry, не throw
- **Render crashes:** ловятся `<ErrorBoundary>` в routes.jsx — auto-reset на смену route, eventId в UI для support
- **Silent fails:** запрещены — каждый `await supabase.*` либо проверяет `error` поле, либо обёрнут в try/catch с `captureError`
- **`captureError(err, { tags: { source: 'модуль.метод' } })`** — единая конвенция тегов для фильтрации в Sentry

## R26 — большое код-ревью 17.11 (миграции 106–109)

Ревью всего проекта 5 агентами + исправления 4 агентами (заказы / производство+планировщик / склад+отчёты+аналитика / общие+настройки+api). Ключевое:
- **Безопасность БД:** 106 — SECURITY DEFINER-функции не исполняемы анонимно (`k24_get_orders_safe` отдавал заказы без входа). 107 — роль новой учётки не берётся из метаданных регистрации (всегда post_printer, api/users/create ставит нужную); k24_profiles — authenticated правит только display_name/name/avatar_url/role (роль — только admin по RLS); `k24_protect_order_columns` защищает и поля оплаты/маршрута (stickers_per_pack, bopp_bag, размеры, плёнка, ламинация, delivery_type…); гейт допечаток v2 — при любом входе в зону после ТК; `k24_settings['calculator']` читают только view:calculator/calc:settings; FK-индексы. 108 — допечатка для субподряда запрещена триггером. 109 — `delete_order_cascade` (проверял переданный p_caller, а не auth.uid()) и складские reserve/release/consume/auto_deduct доступны только service_role.
- **Деактивация пользователя** (`approved=false`) = бан в Supabase Auth (api/users/update ставит ban_duration).
- **Смена статуса:** UPDATE с `.eq('status', fromStatus)` + проверка числа строк; AdminOrderEditor больше не пишет status напрямую; откат — только с order:edit.
- **Отчёты/аналитика:** постраничная загрузка (`shared/lib/fetch-all.js`) вместо среза 1000 строк; аналитика оплаты с embed заказа; финансы аналитики только с view:finance; P&L/UE — заказы по дате приёма, логи без среза, cancelled исключены (цифры UE/Расходы/P&L изменились, «Сдельная»/«Качество»/«3D отдел» — нет).
- **Производство:** правка лога заливки пересчитывает stickers_good; клиентский id лога допечатки (без дублей); планировщик планирует все заказы, фильтр — только показ; «сегодня» по Москве.
- Agentation только в DEV. Bitrix webhook: timingSafeEqual + белый список полей (неизвестное поле → 400), status-update без редиректов.

**Открыто:** норма выборки stickerpack3D в планировщике (стикеры 2184/8ч vs фоны 600/8ч) — решение менеджера; атомарные RPC для смены статуса / replaceOrderItems / перевода маршрута; leaked password protection — включить в дашборде Auth.

## R27 — ТЗ «доработки 19.11» (6 правок, миграции 110–111)

Google Doc 1Lzcdn1Z…. План проверен ecc:architect + ecc:database-reviewer, сверен с ТЗ по критериям приёмки.

| № | Что | Где |
|---|-----|-----|
| 1 | «Скопировать подробно»: две линии по 20 «—», блок «Дополнительно:» (только при опциях, порядок тумблеров, доп. виды в конце), «Итого» сразу под линией; без «Опции:/Доплаты:/Монтажная плёнка: да». Короткий текст не менялся | [copy-text.js](src/features/calculator/lib/copy-text.js) (`buildOptionLines`) |
| 2 | Образец: номер и дата рисуются на `<canvas>` → `<img>` (html2canvas не сдвигает), `fitNumberFontSize` для длинных номеров; слои как были. Dev-стенд `/dev/sample-proof` (только DEV) + e2e `e2e/sample-proof.spec.js` | [SampleProof.jsx](src/features/techcard/components/SampleProof.jsx), [utils.js](src/features/techcard/utils.js) |
| 3 | Субподряд: материал/ламинация/монтаж сохраняются, «У подрядчика: …» в шапке/этапе/тех-карте. Маршрут субподряда не меняется (нет печати/ламинации → списаний нет), прогноз пустой | `formatSubcontractMaterials` в [utils.js](src/shared/lib/utils.js) |
| 4 | Калькулятор: «Материал» — все позиции категорий `order_field='print'`; без ценовой группы — автоцена `unit_cost/(roll_width_m·10000)·K` (K = `material_k`, 1,5) через RPC `calc_material_prices()` (111a, гейт view:calculator; выводит unit_cost — допустимо, калькулятор только у admin/manager). NFC-метка: цена склада в себестоимость штуки (без K), `nfcPerUnitDelta`, доп. материал заказа через `initialExtraSelection`, списание на упаковке. Блок «Разбивка себестоимости» (view:finance). Бумага Ситилайт + «Комплектующие» настроены 111b. Подписи «Плёнка» → «Материал». film_type у материала без кода = null | [calc.js](src/features/calculator/lib/calc.js), [materials.js](src/features/calculator/lib/materials.js), [calc-to-order.js](src/features/calculator/lib/calc-to-order.js) |
| 5 | Доп. виды: одна RPC `replace_order_items(order, items, expected_count)` (110; права order:edit или автор нового заказа; FOR UPDATE; оптимистичная проверка). Виды с учётом работы не убираются и не перенумеровываются. Подзадачи track='variant' упразднены. Блок «Виды» в редакторе ([OrderVariantsEditor.jsx](src/features/orders/components/OrderVariantsEditor.jsx)), пометка «Виды изменены после расчёта», PDF «Кол-во видов» как тех-карта | [useOrderItems.js](src/features/orders/hooks/useOrderItems.js), [110_replace_order_items.sql](supabase/migrations/110_replace_order_items.sql) |
| 6 | «Ручные операции»: часы × `options.manual_rate_rub` (500), фикс. доплата без наценки, в снимке и в notes заказа | calc.js |

**Решения/отступления:** NFC без `bopp_bag` (упаковка есть во всех v2-маршрутах); «Итого» без пустой строки; тираж 45 старых заказов (qty = 1-й вид) не пересчитывается до правки видов; цена NFC в тесте ТЗ — складская 75/11 (в ТЗ округлено до 6,82).

**Ограничения:** прогноз метров для бумаги в форме заказа не строится (`material-forecast` работает по коду плёнки); проверка образца в Safari/iPhone — вручную.

## R28 — CRM внутри Kontora24 (с 2026-11-25)

Ядро CRM в нашей ERP вместо Bitrix24 (план — `/root/.claude/plans/cozy-gathering-fog.md`, у пользователя в чате). Ветка `claude/kontora24-crm-unified-feed-6ue1yp`, база — ветка R25–R27 `claude/document-review-and-plan-txwipp` (она в проде; main отстаёт на 68 коммитов — **не деплоить от main**).

**Принципы для боевой ERP:** НЕ вешать триггеры на `k24_orders` (горячий путь цеха — сбой заблокирует смену статусов); миграции только аддитивные (новые таблицы, nullable-колонки, без DROP/ALTER POLICY по существующим), к каждой — down-скрипт в `supabase/migrations/rollback/`, пробный прогон в транзакции с `RAISE EXCEPTION` (откат) до применения, скрытый запуск через право `view:crm` (по умолчанию только admin, менеджеру — вручную в «Права ролей»). Тест-сторож — `security/rls-policies.test.js` (блок R28.0).

| Релиз | Что | Миграция |
|-------|-----|----------|
| R28.0 | Раздел «Клиенты» `/crm/clients`: компании/физлица (`k24_clients` + kind/inn/website/owner_id/source/custom/archived_at/merged_into), контакты `k24_contacts`, каналы связи `k24_contact_identities` (value_norm: E.164 / lower email / tg username — ключ будущей склейки каналов), карточка клиента с метриками (LTV/средний чек только с view:finance, «давно не заказывал» > 90 дн), заказы клиента через `k24_orders_full`, предупреждение о дублях (телефон/email/ИНН/название), архив. Хелпер `k24_has_permission(perm)` для новых RLS. Права `view:crm`, `crm:edit`, `crm:manage`, `crm:see_all`, `crm:import` (группа «CRM — клиенты») | 112 (в проде 25.11, применена двумя частями через execute_sql — `apply_migration` не дожидался подтверждения; запись в schema_migrations добавлена вручную) |
| R28.1 | Раздел «Сделки» `/crm/deals`: воронки/этапы (`k24_crm_pipelines`/`k24_crm_stages`: цвет, вероятность, тип open/won/lost, `rot_days` «залежалась»), причины проигрыша `k24_crm_lost_reasons` (обязательны при переносе на lost), сделки `k24_deals` (номер, сумма, ожидаемое закрытие, клиент/контакт/ответственный; триггер `k24_deals_before_write`: этап задаёт воронку, `stage_changed_at`, `closed_at`). Канбан DnD + список, прогноз Σ сумма×вероятность, карточка сделки с кнопками этапов, подсказка «все заказы готовы → выиграна». **Заказ из сделки:** `/orders/create?deal=<id>` предзаполняет форму (`orderPrefillFromDeal`) и пишет `k24_orders.deal_id` через `buildExtraOrderData`; без параметра — как раньше. Сделки в карточке клиента. «Настройки → CRM» (правка — `crm:manage`). Сид: воронка «Продажи» (Новая заявка → Расчёт и КП → Согласование макета → Ожидает оплаты → Выиграна/Проиграна) + 6 причин | 113 (в проде 25.11 двумя частями; `k24_orders.deal_id` + колоночный GRANT + `deal_id` последней колонкой `k24_orders_full` — **последняя версия view теперь 113**) |
| R28.2 | **Лента активности** в карточках клиента и сделки (`ActivityFeed`): заметки `k24_crm_notes` (закрепление, @упоминания коллег), задачи `k24_crm_tasks` (звонок/письмо/встреча/дело, срок, исполнитель, галочка «выполнено»), события сделок `k24_activities` (пишет только SECURITY DEFINER-триггер `k24_deals_log_activity` на `k24_deals`, тело в EXCEPTION — не блокирует сделку), история статусов заказов — **читается из существующей `k24_order_status_history`, на `k24_orders` ничего не вешали**. Заметка/задача со сделки пишется с `deal_id` + `client_id` → видна в обеих карточках. **Главная:** виджет `MyTasksWidget` (просрочено красным / сегодня оранжевым, сделки без следующего шага, «Вас упомянули»). **Напоминания:** `CrmTaskReminder` в Layout — раз в минуту звук + тост о наступивших задачах (id напомненных в sessionStorage). Всё — только при `view:crm`. Гигиена грантов: у authenticated на CRM-таблицах только SELECT/INSERT/UPDATE/DELETE (лента — только SELECT), TRUNCATE/REFERENCES/TRIGGER сняты | 114 (в проде 25.11 двумя частями + гигиена грантов) |
| R28.3 | **Слияние дублей:** RPC `crm_merge_clients`/`crm_merge_contacts` (SECURITY DEFINER, гейт `crm:manage`): перенос заказов (`k24_orders.client_id` — триггер protect пропускает admin/manager, смена пишется в `k24_order_audit`), контактов, сделок, заметок, задач, ленты; пустые поля основного заполняются из второго; поглощённый → `merged_into` + архив (без удаления; у контактов совпадающие телефоны/email остаются у поглощённого). UI «Объединить» в карточке клиента (`MergeClientModal`). **Защита формы заказа:** `findOrCreateClientByName` по цепочке `merged_into` отдаёт основного клиента (`resolveMergedClient`), `ClientCombobox` не предлагает поглощённых. **Ctrl+K** (`CommandPalette` в шапке Layout): клиенты, контакты (и по телефону/email), сделки, заказы. **Импорт/экспорт** (`crm:import`): Excel/CSV → предпросмотр (`mapHeaders`/`parseRows`/`planImport` — совпадения по ИНН/названию, повторы в файле) → загрузка (`applyImport`, ошибки строк не останавливают); экспорт клиентов с контактами в xlsx (`buildExportAoa`) | 115 (в проде 26.11; функции без `DELETE` — иначе Supabase требует подтверждение, которое не успевает) |
| R28.4 | **Аналитика продаж** `/crm/analytics` (пункт меню «Аналитика продаж», `view:crm`): сделки за период (30/90/365 дней/всё) — новых, выиграно (кол-во и сумма, доля выигранных от закрытых), средний чек и цикл сделки, в работе; воронка конверсий по этапам (достигнутый этап = текущий или пройденный по ленте `deal_stage`, выигранная проходит все); прогноз по месяцам ожидаемого закрытия (Σ сумма × вероятность, просрочка); причины проигрыша; источники; ответственные. Чистые функции в `deals.js` (`dealsInPeriod`, `summarizeSales`, `buildFunnel`, `groupDeals`, `forecastByMonth`), страница — именованный экспорт `SalesAnalyticsPage` в `CrmDealsPage.jsx` | — |

Код: `src/features/crm/` — `lib/` (identity, identity-diff, client-metrics, crm-api, deals, deals-api, feed, feed-api, import-clients, crm-ops), `hooks/useCrmData.js`, `components/` (CompanyFormModal, ContactFormModal, IdentityEditor, IdentityList, DuplicateWarning), `pages/` (CrmClientsPage, CrmClientDetailPage).

**Ядро CRM готово (R28.0–R28.4).** Включить менеджеру: «Настройки → Права ролей → CRM — клиенты» → `view:crm` для manager. **Дальше:** каналы (почта, Telegram, Mango, формы сайта, MAX) и импорт Bitrix — после переезда БД в РФ (152-ФЗ).

## R29 — калькулятор: стикеры в 3D-стикерпаке и замер по макету (ТЗ 03.12, без миграций)

Google Doc 1Raj_jJg…. 3D-стикерпак больше не считается только по площади листа: **C = c_лист·S + Σ g(sᵢ) + NFC**, c_лист — статьи листа без «Смолы» и «Труд, заливка» (0,16 ₽/см² по умолчанию), g(s) = max(small_fix + small_rate·s, big_fix + big_rate·s), s — площадь стикера, см². Наценка, срочность, скидка, пакетик, виды, макет, монтаж, ручные операции — как раньше. Остальная продукция, Битрикс, сдельная оплата, планировщик, отчёты, права — не менялись.

| Что | Где |
|-----|-----|
| Расчёт: ветка `perSticker` только при pack + resin3d + непустой `input.stickers` ([[w,h]] мм); иначе поле игнорируется и цена совпадает до копейки. Поля результата `stickers`/`stickersCost`/`stickersArea`/`sheetCost`/`coverage`/`stickersRequired`. Ставки `pack_stickers.{small_fix,small_rate,big_fix,big_rate}` (2,94 / 0,595 / 1,366 / 0,77) в `DEFAULT_CALC_SETTINGS`, валидация до 3 знаков (`RATE3_PATHS`). К1–К7 в `calc-r29.test.js` | [calc.js](src/features/calculator/lib/calc.js), [pack-stickers.js](src/features/calculator/lib/pack-stickers.js) |
| Блок «Стикеры в паке» (только pack + 3D): «Одного размера» (число пустое по умолчанию — цены нет, пока не введено; размер 30×30), «Список размеров», «Из макета». Без стикеров — «Укажите стикеры в паке», копирование и «Создать заказ» отключены. Таблица «Цена пака по числу стикеров», строки «Лист» / «Стикеры: смола и заливка» (view:finance). Настройки → Калькулятор → «Стикеры в 3D-стикерпаке» | [PackStickersBlock.jsx](src/features/calculator/components/PackStickersBlock.jsx), [CalculatorPage.jsx](src/features/calculator/pages/CalculatorPage.jsx), [CalculatorSettings.jsx](src/features/calculator/components/CalculatorSettings.jsx) |
| Замер по макету: PNG/JPG/WebP/PDF ≤ 20 МБ в браузере (без внешних запросов), порт алгоритма прототипа + размер по **внутренней** границе (самая внутренняя, охватывающая ≥ 60 % внешней). Web Worker (одна задача + последний запрос), `pdfjs-dist` 6.5 legacy build (`isEvalSupported:false`, `useWasm:false`) отдельным ленивым чанком. Новый замер не затирает список, поправленный вручную (кнопка «Подставить замер») | [layout-measure/](src/features/calculator/lib/layout-measure/), [LayoutMeasure.jsx](src/features/calculator/components/LayoutMeasure.jsx) |
| Заказ: `calc_snapshot` v3 (`input.stickers`/`stickers_source`/`pack_sticker_rates` + `stickers_count`/`stickers_area_cm2`/`stickers_cost`/`sheet_cost`), `stickers_per_pack` из расчёта («из расчёта», подсказка «В расчёте N стикеров»), макет — вложение `calc-layout` (ошибка не отменяет заказ). Карточка расчёта: «Стикеров в паке: N» + размеры. Снимки v1/v2 (и v3 без стикеров) 3D-пака открываются с пустым блоком и сообщением о прежней формуле | [calc-to-order.js](src/features/calculator/lib/calc-to-order.js), [CreateOrderModal.jsx](src/features/calculator/components/CreateOrderModal.jsx), [CreateOrderForm.jsx](src/features/orders/components/CreateOrderForm.jsx), [CalcSnapshotCard.jsx](src/features/orders/components/CalcSnapshotCard.jsx) |

**Открыто:** приёмка замера на 5 эталонных макетах заказчика (17/15/16/8/10 стикеров, белые поля, чёрный подвал) — макеты не переданы, алгоритм проверен только на синтетике. Макеты в репозиторий не класть (публичный). PDF со встроенными JPX/JBIG2-картинками рисуются без них (wasm запрещён CSP). Бакет `order-files` публичный — макеты клиентов в нём читаются по прямой ссылке (как и прочие вложения); закрыть подписанными ссылками — отдельная задача.
