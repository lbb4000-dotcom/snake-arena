# SNAKE ARENA: HYPER EVOLUTION

Мобильная змейка-арена в духе Worms Zone.io / Snake Clash. Цель — стабильные 15 ботов
+ игрок (до 16 змей) и 500+ объектов лута на не самом новом Android, финальная сборка — Capacitor APK.

**Текущий статус: этап 6Б — OTA-обновления (`src/updater/`: SemVer, строгий `manifest.json` с обязательным https-`url`, проверка с таймаутом 3.5 с, скачивание `dist.zip` с прогрессом, `set`/`reload`, `list`/откат/`reset`, безопасный адаптер `@capgo/capacitor-updater`), версия приложения приведена к **1.0.0**, `notifyAppReady()` и тихая проверка запускаются после инициализации/первого кадра, в меню — плашка «Доступна версия X.Y.Z — changelog» с «Обновить»/«Позже» и прогрессом, в настройках — раздел «Обновления / Версия» со списком пакетов, откатом на предыдущую версию и сбросом к базовой версии APK; в браузере/оффлайн — тихое «Доступно в приложении». Chrome CDP E2E: 9 сценариев, 164 проверки (новый `09-updates`, скриншот `reports/stage6b/update-banner.png`), стресс 20/20; unit-тесты: 65 файлов, 562 теста. Предыдущий этап 6А: Capacitor 7 Android-проект (`android/`, `com.kuzmin.snakearena`, `versionName 1.0.0`/`versionCode 1`), adaptive-иконки с safe-padding, `INTERNET`, кнопка «Назад» и нативный Haptics; локальный APK не собран (JDK 11/нет Android SDK), облачная сборка APK и GitHub Actions — этап 6В.**
Готовы детерминированное ядро, AI-боты четырёх архетипов, лут и дроп, шесть зелий,
щит, крио-волна, буст, лидерборд Топ-5, пять событий (метеорит, сундук, охота,
лихорадка, сжатие), режимы `classic`/`treasure`/`campaign`, каркас `Boss` с
бронёй и фазами, шесть боссов с уникальными атаками (таран, гидра с лужами,
королева со змеёнышами, фантом со скачками, император со снарядами, титан с
циклом фаз), энерго-мины и кампания: шесть уровней, фазы
`collect → siren → boss → victory`, три жизни, награды и `complete`.
Этап 4А добавил эмблему 512 WebP (< 120 КБ) и иконки, Offscreen Sprite Atlas,
фон-`CanvasPattern`, Auto-FPS governor, камеру с zoom-out и «Орлиным глазом»,
LOD тела, 11 скинов в 5 рангах (включая «Огненный Всадник (Artem Edition)»),
базовый ввод WASD/мышь/Пробел и играбельный каркас `classic` (15 ботов, 520 лута).
Этап 4Б добавил read-only визуальные геттеры `World`, уникальные атласные
визуалы шести боссов и их атак, лужи/снаряды/змеёнышей/мины, прогресс-кольцо
сундука, Bounty, сжатие, радар лута, мини-карту, сезонные снег/лепестки/шапки,
Санту с подарками, весенние коробки, расширенный HUD и детерминированные демо-сцены (`?demo=`, `?season=`, `?skin=`,
`?food=`).
Этап 4C1 добавил слой сохранений (`src/save/`, версия 1, миграция v0 → v1,
localStorage-адаптер), гараж с четырьмя апгрейдами за монеты, покупку и выбор
11 скинов, смену набора еды, DOM-оверлей гаража с паузой игрового цикла и
усиленный голубой Artem-узор.
Этап 4C2 завершил этап 4: кольцевой буфер сигналов `World` (zero-GC), процедурный
Web Audio синтезатор без ассетов, вибро-паттерны, оверлей «Настройки» с
сохранением mute/громкости/вибрации/качества/еды и splash-экран с круглой
эмблемой, реальными шагами инициализации, прогресс-баром и CSS-marquee.
Этап 5А закрыл долг этапа 4: монеты из лута начисляются в `save.coins` по
одному разу за монету (сигнал `coin`, троттлинг записи ≤ 2 раз/с, flush на
`visibilitychange`/`pagehide`/конце забега), покупки гаража идут за реальные
монеты, схема сохранений обновлена до v2 (`stats`, `lastRunId`, миграция
v1 → v2), `recordRun` идемпотентно обновляет рекорды/кампанию/статистику,
змеёныши проверяют коллизию по актуальной `BodyGrid` шага, а
`?season=spring&boxes=now` сразу показывает весенние коробки.
Этап 5Б добавил PointerRouter/TouchInput (строгий учёт pointerId, джойстик,
«тык и полёт», BOOST кнопкой/вторым пальцем/двойным тапом), `controlMode` в
настройках, отрисовку джойстика/индикатора тапа, фиксацию камеры в follow,
меню паузы (Esc/P, автопауза, «Заново» без двойного начисления), главное меню
с вкладками «Игра» (по умолчанию), «Гараж», «Настройки», «Создатель проекта»
(эмблема, подпись, Creator Edition, живая статистика `creatorStats`), слот
«Обновления» без сети, мобильную вёрстку с safe-area и тач-целями ≥ 44 px.
Этап 5В-1 добавил Chrome CDP E2E без внешних зависимостей (Node 22:
`fetch`/`WebSocket`): отладочный API `window.__snakeArenaDebug` только при
`?e2e=1` (`state`, `advance`, `spawnCoinsAhead`, `spawnCrystalsAhead`,
`freeze`, `unfreeze`, `setPlayerInvulnerable`, `setTouchMode`, `openTab`,
`openPause`, `openGarage`), харнесс
`scripts/e2e-cdp.mjs` (`npm run e2e`: сборка при необходимости → `vite preview`
→ headless Chrome → CDP), мобильную эмуляцию 390×844/844×390 DPR 2 и
`Input.dispatchTouchEvent`, 8 сценариев (119 проверок), отчёты
`reports/stage5c/e2e.json` и `E2E-REPORT.md`, скриншоты
`menu-portrait.png`, `creator-portrait.png`, `game-landscape-touch.png`.
Этап 5В-2 добавил стресс слабого смартфона: режим `?e2e=1&stress=1`
(`World` Classic, 15 ботов + игрок, `lootTarget` 700, босс `neon-titan`,
лихорадка/буст, магнит/щит, автопилот по кругу), харнесс
`scripts/stress-cdp.mjs` (`npm run e2e:stress`: сборка → `vite preview :4176`
→ headless Chrome → CDP → CPU 4x → in-page rAF-сборщик и телеметрия →
CDP-метрики памяти до/после → скриншот), отчёты
`reports/stage5c2/stress.json`, `STRESS-REPORT.md`, `stress.png`. Фактические
числа: 3.497 FPS (avg 286.0 мс, p50 283.3 мс, p95 366.7 мс, p99 466.6 мс,
max 633.4 мс), Auto-FPS 1.0→0.85 за 1176 мс →0.72 за 2809 мс,
CDP heap 2.405→2.512 МБ, Nodes 554→554, Documents 1→1, page-side heap после
GC +1.37% за финальные 20 с, лут 699–733, 16 акторов, босс активен на всех
8 сэмплах.
Тяжёлые unit-тесты получили явные таймауты 20000 мс. Capacitor 7 Android-проект и иконки — этап 6А; OTA-логика/UI и E2E `09-updates` — этап 6Б; GitHub Actions, публикация на Pages и облачная сборка APK — этап 6В.

## Стек

- TypeScript 5.9 (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)
- Vite 6.4 — dev-сервер и production-сборка
- Vitest 3.2 — unit-тесты и бенчмарки
- Capacitor 7 (этапы 6А/6Б): runtime-зависимости `@capacitor/core`, `@capacitor/app`, `@capacitor/haptics`, `@capgo/capacitor-updater` (динамический импорт только на нативной платформе; OTA-модуль `src/updater/**`); `src/core/**` и `src/game/**` по-прежнему не импортируют DOM

## Быстрый старт

```bash
npm install
npm run dev        # http://localhost:5173 — меню и играбельная арена (этап 5Б)
npm run build       # dist/ — production-бандл
npm run verify:dist # проверка артефактов dist/ (после сборки)
npm run e2e         # Chrome CDP E2E: сборка (если нужно) → preview → Chrome → отчёты
npm run e2e:stress  # стресс CPU 4x + утечки: сборка → preview :4176 → Chrome → reports/stage5c2/
npm run assets:icons # Android-иконки с safe-padding (Pillow) в android/app/src/main/res
npx cap sync android # копирование dist/ и плагинов в Android-проект
cd android && ./gradlew assembleDebug  # APK: нужны JDK 17 + Android SDK (локально только JDK 11)
```

## Скрипты

| Скрипт | Действие |
| --- | --- |
| `npm run dev` | Vite dev-сервер |
| `npm run build` | production-сборка в `dist/` |
| `npm run verify:dist` | проверка артефактов `dist/`: index.html, JS, CSS, WebP < 120 КБ, иконки, отсутствие `emblem-source`, `art-source`, `release` и файлов > 1.5 МБ |
| `npm run e2e` | Chrome CDP E2E (5В-1): сборка при необходимости, `vite preview`, headless Chrome, 8 сценариев; отчёты `reports/stage5c/e2e.json` и `E2E-REPORT.md`, exit 0/1 |
| `npm run e2e:stress` | Стресс слабого смартфона (5В-2): `npm run build`, `vite preview :4176`, headless Chrome, CPU 4x, 16 акторов + 700 лута + босс/эффекты; rAF-кадры, Auto-FPS, память, пулы; отчёты `reports/stage5c2/stress.json`, `STRESS-REPORT.md`, `stress.png`, exit 0/1 |
| `npm run preview` | предпросмотр собранного бандла |
| `npm run typecheck` | `tsc --noEmit` по `src`, `tests` и конфигам |
| `npm test` | Vitest в watch-режиме |
| `npm run test:run` | однократный прогон тестов |
| `npm run bench` | бенчмарки шага ядра и `world.step` (`vitest bench --run`) |
| `npm run assets:prepare` | `python3 scripts/prepare-assets.py`: WebP 512, favicon 64, icon-192 (Pillow) |
| `npm run assets:icons` | `python3 scripts/prepare-android-icons.py`: mipmap-* `ic_launcher`/`ic_launcher_round`/`ic_launcher_foreground` (Pillow), adaptive XML и фон `#050816`; assert отступа ≥ 16% и диаметра ≤ 66% |

## Структура

```
snake-arena/
├── art-source/
│   └── emblem-source.png    # исходник 1254×1254, 2.4 МБ (не импортируется и не в dist)
├── docs/
│   ├── SPEC.md              # утверждённая спецификация продукта
│   ├── core-api.md          # API ядра, инварианты, zero-GC
│   ├── events-api.md        # события, сундуки, режимы, геттеры (этап 3А)
│   ├── bosses-api.md        # боссы, фазы, урон, мины, API (этап 3Б-1)
│   ├── campaign-api.md      # кампания, уровни, фазы, жизни, награды (этап 3Б-2)
│   ├── render-api.md        # рендер 4А/4Б: пресеты, Auto-FPS, камера, LOD, атлас, скины
│   ├── save-api.md          # сохранения 4C1/5А: схема v2, миграции, recordRun, сессия монет
│   ├── garage-api.md        # гараж 4C1/5А: апгрейды, скины, еда, UI, реальные монеты
│   ├── audio-api.md         # 4C2/5Б: сигналы, Web Audio синтез, вибро, настройки, пауза
│   ├── splash-api.md        # 4C2: машина состояний splash, тайминги, скриншоты
│   ├── input-api.md         # 5Б: PointerRouter, pointerId, режимы, буст, тесты
│   ├── e2e-api.md           # 5В-1/5В-2: CDP-харнесс, отладочный API ?e2e=1, сценарии, стресс, ограничения
│   ├── android-api.md       # 6А: Capacitor 7, Android-иконки, INTERNET, Back, Haptics, статус сборки
│   └── updater-api.md       # 6Б: OTA SemVer/manifest/сервис/адаптер/UI/откат/оффлайн, E2E 09
├── android/                 # Capacitor 7 Android-проект (6А): com.kuzmin.snakearena
├── capacitor.config.ts      # appId/appName/webDir + CapacitorUpdater.autoUpdate=false, autoDeletePrevious=false
├── scripts/
│   ├── prepare-assets.py    # идемпотентная подготовка emblem-512.webp и иконок
│   ├── prepare-android-icons.py # 6А: Android-иконки с safe-padding и assert отступа
│   ├── e2e-cdp.mjs          # 5В-1/6Б: CDP-харнесс без внешних зависимостей (Node 22), сценарии 01–09, блокировка github.io
│   └── stress-cdp.mjs       # 5В-2: стресс CPU 4x, rAF/память/пулы, отчёты stage5c2
├── public/
│   ├── favicon.png          # 64×64
│   └── icon-192.png         # 192×192
├── src/
│   ├── assets/
│   │   └── emblem-512.webp  # 512×512, q=84, 66.5 КБ (< 120 КБ)
│   ├── core/                # чистое детерминированное ядро без DOM (10 модулей)
│   │   ├── math.ts, rng.ts, pool.ts, spatial-hash-grid.ts, arena.ts
│   │   ├── path-history.ts, snake.ts, body-grid.ts, collision.ts, index.ts
│   ├── game/                # игровой слой, тоже без DOM
│   │   ├── actor.ts, loot.ts, potions.ts, boost.ts, drop.ts, magnet.ts
│   │   ├── leaderboard.ts, bot.ts, events.ts, boss.ts, bosses.ts, mines.ts
│   │   ├── campaign.ts, world.ts, index.ts
│   │   ├── skins.ts         # 11 скинов в 5 рангах + Artem Edition (чистый)
│   │   ├── upgrades.ts      # 4 апгрейда гаража: цены, buy/canBuy, эффекты (чистый)
│   │   ├── signals.ts       # 4C2: кольцевой буфер сигналов на 64 (zero-GC)
│   │   └── visual.ts        # переиспользуемые визуальные снимки World (4Б)
│   ├── save/                # сохранения 4C1/4C2/5А (без DOM, кроме local-store)
│   │   ├── schema.ts, defaults.ts, storage.ts, local-store.ts
│   │   ├── skins.ts         # цены/разблокировка/выбор скинов
│   │   ├── food.ts          # выбор набора еды
│   │   ├── settings.ts      # 4C2: mute/volume/vibration/quality (чистые)
│   │   ├── progress.ts      # 5А: recordRun (рекорды/кампания/статистика), creatorStats
│   │   ├── session.ts       # 5А: SaveSession — монеты, троттлинг, flush, finishRun
│   │   └── index.ts
│   ├── audio/               # 4C2: процедурный звук и вибро
│   │   ├── synth.ts         # AudioEngine, SIGNAL_SOUND, 15 звуков, ≤12 голосов
│   │   ├── haptics.ts       # Haptics и паттерны вибрации
│   │   └── index.ts
│   ├── input/               # 5Б: сенсорный ввод
│   │   ├── pointer-router.ts # чистая машина pointerId: joystick/follow/boost/ui
│   │   ├── touch.ts         # DOM-адаптер Pointer Events (canvas + BOOST)
│   │   └── index.ts
│   ├── ui/                  # DOM-слой 4C1/4C2/5Б/6Б
│   │   ├── garage.ts        # оверлей гаража и кнопка HUD
│   │   ├── settings.ts      # 4C2/5Б/6Б: настройки, controlMode, «Обновления / Версия»
│   │   ├── splash-state.ts  # 4C2: чистая машина состояний splash
│   │   ├── splash.ts        # 4C2: DOM-оверлей splash с эмблемой и marquee
│   │   ├── menu-state.ts    # 5Б: чистое состояние вкладок меню
│   │   ├── menu.ts          # 5Б: меню, карточки режимов, вкладка Создателя
│   │   ├── pause-state.ts   # 5Б: чистая машина menu/playing/paused
│   │   ├── pause.ts         # 5Б: оверлей паузы и кнопка HUD
│   │   ├── controls.ts      # 5Б: кнопка BOOST
│   │   └── updates.ts       # 6Б: UpdatesController, слоты меню/настроек, debug-хуки OTA
│   ├── updater/             # 6Б: OTA-модуль без DOM
│   │   ├── config.ts        # GitHub Pages base, manifest.json, dist.zip, таймаут 3500 мс
│   │   ├── semver.ts        # строгий SemVer 2.0.0: parse/compare/isNewer
│   │   ├── manifest.ts      # UpdateManifest, parseUpdateManifest (https-url обязателен)
│   │   ├── native.ts        # безопасный адаптер @capgo/capacitor-updater, addListener('download')
│   │   ├── service.ts       # UpdateService: check/downloadAndApply/list/rollback/reset/notifyAppReady
│   │   └── state.ts         # чистая машина состояний UI обновлений
│   ├── render/
│   │   ├── quality.ts       # пресеты Auto/Эконом/Ультра, DPR clamp, AutoFpsGovernor
│   │   ├── camera.ts        # следование, zoom-out по длине, Орлиный глаз
│   │   ├── lod.ts           # шаг сегментов, число точек, frustum culling
│   │   ├── brand.ts         # Vite-импорт emblem-512.webp
│   │   ├── atlas.ts         # Offscreen Sprite Atlas: 139 спрайтов (12×12)
│   │   ├── background.ts    # один CanvasPattern: сетка, звёзды, круг
│   │   ├── visual-descriptors.ts # палитры 6 боссов, 3 набора еды, иконки событий
│   │   ├── radar.ts         # кучи лута и стрелки радара (чистый)
│   │   ├── hud-format.ts    # форматирование таймера/брони/жизней/массы (чистый)
│   │   ├── arena-fx.ts      # кольцо сундука, кромка сжатия (единичные дуги)
│   │   ├── minimap.ts       # мини-карта: арена, игрок, боты, босс, лут, метки
│   │   ├── seasonal.ts      # снег/лепестки (экранные частицы, не-GC)
│   │   ├── renderer.ts      # кадр Canvas 2D: боссы, эффекты, события, HUD
│   │   ├── loop.ts          # фиксированный шаг 60 Гц, rAF, visibility, resize
│   │   ├── input-basic.ts   # WASD/стрелки, мышь, Пробел (ПК)
│   │   ├── input-visual.ts  # 5Б: джойстик и индикатор тапа на canvas
│   │   └── app.ts           # сборка приложения, меню/пауза, демо-параметры
│   ├── seasons/
│   │   ├── config.ts        # activeSeason='none', seasonalAmbientEnabled
│   │   └── ambient.ts       # адаптивное число частиц/шапок (чистый)
│   ├── style.css            # полноэкранный canvas, #050816, запрет скролла/зума
│   └── main.ts              # запуск startApp
├── tests/
│   ├── core/                # 10 наборов ядра + bench.perf.test.ts
│   ├── game/                # 16 наборов игрового слоя (включая young-collision) + bench
│   ├── render/              # quality, camera, lod, radar, descriptors, hud-format, purity, seasonal-scene (8)
│   ├── save/                # storage, local-store, skins, layers, settings, progress, session (7)
│   ├── audio/               # 4C2: synth.test.ts, haptics.test.ts (2)
│   ├── input/               # 5Б: pointer-router.test.ts (15), touch.test.ts (5)
│   ├── ui/                  # splash-state, menu-state, pause-state, updates
│   ├── updater/             # 6Б: semver (8), manifest (6), state (7), service (22), native (6), ui (20)
│   ├── seasons/             # config.test.ts, ambient.test.ts
│   └── assets/              # emblem.test.ts, dist.test.ts (артефактный тест skip без dist/ и его ассетов)
├── index.html
├── vite.config.ts
├── vitest.config.ts
└── tsconfig.json
```

## Что готово на этапе 1

- 360°-поворот с ограничением `turnRate`, тело строго по истории пути.
- Детерминированный `Rng` (mulberry32), ноль `Math.random()` в ядре.
- `SpatialHashGrid` на типизированных массивах: без аллокаций в горячих операциях,
  поддержка отрицательных координат и границ ячеек.
- `Pool` с предсозданием объектов и идемпотентным `release`.
- `PathHistory` — кольцевой `Float32Array` с кумулятивными длинами и O(log n) выборкой.
- `BodyGrid` хранит все точки тела без LOD: шаг точек `0.5 · thickness`, радиус
  точки — `0.5 · thickness`; отдельная точка хвоста закрывает зазор, при
  переполнении `maxPoints` вставка прекращается. Эффективный порог попадания
  между соседними точками — `sqrt((2r)² − (r/2)²)`; при толщине 22 (`r = 11`)
  это `sqrt(22² − 5.5²) ≈ 21.3 px` при точном радиусе 22 px, то есть допуск
  меньше 1 px. Для точной капсулы вместо дискретных кругов нужно считать
  расстояние до сегментов тела. В `World` запас — `BODY_GRID_MAX_POINTS =
  49 152` точек и `BODY_GRID_MAX_OWNERS = 80` владельцев (под 16 змей, босса
  и змеёнышей).
- `Snake.reset` валидирует `x`, `y`, `angle` и `startLength`: NaN/Infinity или
  отрицательная стартовая длина дают `RangeError`.

## Что готово на этапе 2

- `Actor` поверх `Snake`: масса, очки, убийства, энергия, щит, неуязвимость,
  эффекты зелий, `skinId = 0` как задел этапа 4.
- Лут: кристаллы (mass 1/2/4, 50/35/15%), монеты, зелья, щит и крио;
  цель 520 живых предметов, жёсткий максимум 900, пополнение ≤ 40 шт/с.
- Экономика: кристалл `mass m` → `+m*5 px` и `+m*10` очков; зелье массы ×5
  ко всем очкам: монета +25, под зельем массы +125; убийство `50 + floor(mass/10)`.
- Шесть зелий: магнит, ×5 масса, турбо, манёвр, орлиный глаз, радар;
  таймеры в `Float32Array(6)`, одинаковый тип продлевает, разные складываются.
- Буст: 40/с расход, 15/с восстановление, ×1.75 скорость, гистерезис 5,
  перегрузка каждые 0.6 с сбрасывает кристалл и 4 px длины (не ниже 120).
  При активном зелье Turbo удержание буста даёт ×1.6 и не тратит энергию;
  без удержания буста энергия восстанавливается штатно 15/с до 100.
- Щит: одно смертельное столкновение, 1.5 с неуязвимости и отскок внутрь арены.
- Крио: замедляет ботов в радиусе 450 от игрока на 5 с, игрока не замедляет.
- Дроп: бюджет `clamp(floor(length/8), 10, 250)`, кристаллы `score = mass*12`,
  монеты `floor(budget*0.35)`, редкое зелье с шансом 12%.
- AI: hunter / collector / ambusher / survivor, решение каждые 120–200 мс,
  9 кандидатов, 3 пробы через `hitTestAll`, уклонение от стены и тел.
- `World`: детерминированный шаг, `stateHash()`, респавн через 2.5 с и 1.5 с
  неуязвимости после него, лидерборд Топ-5 четыре раза в секунду.

## Что готово на этапе 3А

- **Пять событий** с первым стартом через 45 с и интервалом 45–60 с, без повтора
  подряд; баннер 2 с (тип, заголовок, подзаголовок) и метка для радара
  (`markerX/Y/Kind`). Подробности и константы — `docs/events-api.md`.
  - **Метеорит**: сектор ±35°, радиус 900–2200 px, 60 кристаллов за 6 с
    (по 10/с), масса 2–4, `score = mass·12`, всё внутри арены.
  - **Сундук**: точка `r ≤ 0.6R`, удержание игроком в 60 px заполняет прогресс
    за 2.5 с; вне радиуса −0.15/с; обвивание телом (охват ≥ 270° в радиусе 90 px)
    ускоряет ×2; награда один раз — +300 очков, 30 монет, случайное зелье.
  - **Охота за головой**: самый жирный бот, метка 20 с, ×3 награда игроку
    за убийство, завершение по таймеру или смерти цели.
  - **Безумная лихорадка**: 10 с бесплатного буста всем без траты энергии и
    перегрузки; пополнение лута ×2.
  - **Королевское сжатие**: только в `treasure` в последние 30 с; радиус
    `→ max(1700, 0.62R)` за 20 с, акторы и лут удерживаются внутри, по окончании
    радиус фиксируется.
- **Режимы** `WorldOptions.mode`: `classic` (бесконечно), `treasure` (180 с,
  `lootTarget ×2` с потолком 900, пополнение ×2, частые сундуки) и `campaign`
  (шесть уровней, фазы сирены/босса/победы; реализован на 3Б-2). В `treasure`
  по нулю таймера `finished = true`, `step()` не двигает мир, доступен
  `result = { score, mass, rank, kills }`.
- **Геттеры для будущего UI**: `World.eventState`, `World.chestState`,
  `World.timeLeft`, `World.isFrenzyActive`, `World.isBountyActive`,
  `World.isCompressionActive`, `World.bountyTargetId`; у `EventDirector` —
  `activeKind`, `lastKind`, `bannerKind/Title/Subtitle/Timer`,
  `markerX/Y/Kind`, `timeLeft`, `chestState`, `isChestWrapped()` и др.
- **`stateHash`** включает события, сундук, охоту, лихорадку, сжатие, режим,
  таймер блица и итоговый результат.
- **Порядок шага этапа 3А**: время → таймер режима → события → ввод → мозги →
  акторы (лихорадка) → тела → поедание → магнит → сундуки → коллизии → смерти →
  респавн → лидерборд → пополнение лута (на 3Б-1 расширен боссом и минами).
- **BodyGrid** переведён на перебор по расстоянию: длинные змеи (10 000 px)
  коллизятся по всей длине, финальная точка хвоста сохранена.

## Что готово на этапе 3Б-1

- **Каркас `Boss`** поверх `Snake`: толщина 46–64, скорость 120–190, `turnRate`
  1.6–2.8; броня 3–5, фазы 1..3 на порогах 2/3 и 1/3 брони со своими множителями
  скорости и интервалов атак; id змеи босса `100 + index` (не пересекается с
  акторами). Снимок для UI — `World.bossState` и `Boss.state`.
- **Шесть боссов** с детерминированными автоматами атак:
  - Железный Таран — телеграф 1.2 с с фиксацией направления, рывок ×3 1.6 с,
    кулдаун 3 с;
  - Токсичная Гидра — лужа (радиус 70, жизнь 8 с, лимит 6, без перекрытий)
    каждые 1.2 с, замедление игрока на 30%, пока он в луже;
  - Королева Роя — каждые 4 с до 4 змеёнышей (толщина 12, скорость 200,
    длина 120, жизнь 12 с), преследование и мелкий дроп за смерть;
  - Мираж-Фантом — скачок на 400 px каждые 5 с, 0.4 с неуязвимости и `afterimage`;
  - Ледяной Император — снаряд 600 px/с каждые 2.5 с, замедление 50% на 3 с,
    пул 12; попадание проверяется swept-отрезком «старая → новая позиция», поэтому
    снаряд, появившийся в радиусе головы, замедляет на первом же шаге;
  - Неоновый Титан — цикл стадий по 6 с (рывок → лужи → змеёныши → скачок),
    броня 5, толщина 64, скорость 190, флаг `salute` при поражении.
- **Урон**: голова босса по телу игрока или энерго-мина снимает 1 броню;
  контактный кулдаун 2 с, минный — 1 с (отдельно). Отскок 60 px назад по истории,
  дроп 12 кристаллов массы 2 и 8 монет в точке удара; при `armor == 0` —
  `defeated`, `victoryBurst` и взрыв-дроп суммарной массы 120 плюс 40 монет.
- **Энерго-мины**: пул 8, спавн каждые 8 с в радиусе 500–1500 px от босса,
  радиус 40, жизнь 20 с; игрока не убивают, только пульс для UI.
- **Публичный API**: `World.spawnBoss(index)`, `World.boss`, `World.bossState`,
  `World.minesState`, `World.bossDefeated`; пулы `World.bossEffects` и
  `World.mines` для UI/тестов. Подробности и константы — `docs/bosses-api.md`.
- **Порядок шага**: время → таймер режима → события → ввод → мозги → акторы →
  босс-атаки → тела (акторы + босс) → поедание → магнит → сундуки → коллизии
  игроков → голова босса против тела игрока → мины → смерти/респавн →
  лидерборд → пополнение лута. Тело босса смертельно для игрока (обычная
  смерть/респавн), голова босса по телу игрока снимает броню.
- **`BodyGrid` в `World`**: `maxPoints = 49152`, `maxOwners = 80` (запас под
  босса и змеёнышей); змеёныши/снаряды/лужи — отдельные пулы фиксированной
  длины, без аллокаций в шаге.
- **`stateHash`** включает босса, мины, лужи, снаряды и змеёнышей, а также
  `arena.radius`, `MineSystem.spawnTimer` и внутренние таймеры/стадии поведений
  (`Boss.behaviorTimer`, `behaviorStage`, `behaviorSubTimer`, `behaviorSubStage`,
  `behaviorAimAngle`); 600 шагов с Титаном при одинаковом сиде дают одинаковый хэш.

## Что готово на этапе 3Б-2

- **Кампания из шести уровней** (`src/game/campaign.ts`): детерминированные
  данные `CAMPAIGN_LEVELS` — целевая масса 400/600/850/1100/1400/1800 px,
  6/7/8/9/10/12 ботов, радиус арены 2800…2300, лут 350…550; босс уровня —
  `BOSS_DEFINITIONS[level - 1]` (Железный Таран → Неоновый Титан).
- **Фазы** `collect → siren → boss → victory → следующий уровень | complete`:
  - `siren` 2 с, баннер «ВНИМАНИЕ: БОСС!», игрок неуязвим, боты убираются,
    активное событие сбрасывается;
  - `boss`: предсозданный босс появляется ровно в 1800 px от игрока
    (направление к центру); шаг появления замирает, чтобы дистанция была точной;
  - `victory` 2 с с фанфарой и баннером, затем автоматический переход на
    следующий уровень с новыми ареной/лутом/ботами/событиями, после шестого —
    `complete` и `campaignComplete`.
- **Жизни 3 на уровень**: смерть в `boss` → `lives--`, немедленный респавн в
  центре с 2.5 с неуязвимости (очки и броня босса сохраняются), игрок смотрит
  на босса (`atan2(boss.y, boss.x)` от центра); три смерти →
  `defeat` и `restartLevel()`. Смерть в `collect` — обычный респавн без потери
  жизни; очки кампании сохраняются.
- **Награды**: +500 очков игроку и +100 `campaignCoins` за уровень,
  `levelCoins` 0→100, `levelComplete`/`fanfare`; `campaignCoins` до 600.
- **API для UI**: `World.campaignState` и геттеры `campaignLevel`,
  `campaignPhase`, `massProgress`, `lives`, `sirenTimer`, `victoryTimer`,
  `levelCoins`, `campaignCoins`, `campaignComplete`, `campaignLevelComplete`,
  `campaignFanfare`, `bossIndex`, `campaignBossTitle`; публичные
  `startCampaign(level)` и `restartLevel()`. Подробности — `docs/campaign-api.md`.
- **Zero-GC переходы**: 13 акторов и шесть боссов предсозданы; сирена сокращает
  видимый срез `actors` до игрока, уровень переиспользует `Actor`/`Snake`/`Boss`
  через `Boss.resetForSpawn` и `EventDirector.reset`, без `new` в шаге.
- **Таймаут сундука**: неоткрытый сундук исчезает через 20 с без награды,
  освобождая расписание следующему событию (`CHEST_TIMEOUT`).
- **`stateHash`** включает уровень, фазу, жизни, таймеры, награды, фанфару,
  `bossIndex`, `botCount` и баннер; 300 шагов с одинаковым сценарием совпадают,
  разные уровни дают разный хэш. 1800 шагов кампании проходят без NaN и
  переполнений вплоть до `complete`.

## Что готово на этапе 4А

- **Ассеты** (`npm run assets:prepare`, Pillow): `src/assets/emblem-512.webp`
  512×512 WebP q=84 method=6, **68 112 байт (66.5 КБ)** при лимите 120 КБ;
  `public/favicon.png` 64×64 (11 736 байт); `public/icon-192.png` 192×192
  (89 071 байт). Скрипт идемпотентен и падает с понятной ошибкой при
  превышении лимита. Эмблема импортируется в `src/render/brand.ts`, Vite кладёт
  её в `dist/assets/`; `art-source/emblem-source.png` не импортируется.
- **Чистые модули рендера** (без DOM, тестируются в node):
  - `quality.ts` — пресеты `auto`/`econom`/`ultra`, DPR clamp 1.5/1.5/2,
    `AutoFpsGovernor`: окно 1.5 с, > 19 мс → `renderScale` 1.0 → 0.85 → 0.72
    и урезание частиц (150/100/64) и шлейфа (1/0.68/0.45), восстановление
    только при < 16 мс и не чаще раза в 5 с;
  - `camera.ts` — сглаженное следование, zoom-out по длине (1.0 → 0.55),
    «Орлиный глаз» (×0.6), `worldToScreen`/`screenToWorld`, видимый AABB;
  - `lod.ts` — шаг сегментов от толщины и `renderScale`, не более 256 сегментов,
    frustum culling точки и круга без аллокаций;
  - `src/game/skins.ts` — 11 скинов в 5 рангах с уникальными палитрами,
    `common-emerald` по умолчанию и обязательный «Огненный Всадник (Artem Edition)»
    (оранжево-золотое тело, голубые неоновые треугольники `#35d8ff`);
  - `src/seasons/config.ts` — `activeSeason = 'none'` и
    `seasonalAmbientEnabled()`, отключающий эффекты при `econom` или
    `renderScale < 0.85`.
- **Браузерный слой** (`src/render/**`):
  - `atlas.ts` — один offscreen-атлас 768×1056 (8×11 ячеек по 96 px, 87 спрайтов:
    4 кристалла, 3 неоновые сферы, 3 фрукта, монета, 6 колб, щит, крио,
    частица, вспышка, по 6 спрайтов на каждый скин); `shadowBlur` и
    `createRadialGradient` только при построении, в бою — `drawImage`;
  - `background.ts` — один закешированный `CanvasPattern` (тайл 192×192),
    сетка/звёзды не рисуются линиями в кадре;
  - `renderer.ts` — фон, пульсирующая граница, лут, LOD-змейки с палитрой,
    глазами, свечением головы и шлейфом буста, частицы, камера/zoom и HUD
    (масса, очки, место, энергия, Топ-5); в кадре нет `shadowBlur`,
    `createRadialGradient`, `.map/.filter/.slice`;
  - `loop.ts` — фиксированный шаг 60 Гц, accumulator, `requestAnimationFrame`,
    пауза по `visibilitychange`, resize + DPR clamp, замер среднего кадра;
  - `input-basic.ts` — WASD/стрелки (абсолютное направление), мышь (угол от
    головы), Пробел — буст; касания отложены на этап 5 (хук `setTouchSteer`);
  - `app.ts` — canvas, `World({ mode: 'classic', botCount: 15, lootTarget: 520 })`,
    скин игрока `common-emerald` (Common), пресет `auto` (query `?quality=`).
- **Оболочка**: `index.html` и `src/style.css` — полноэкранный canvas, тёмный
  фон `#050816`, `touch-action: none`, `overscroll-behavior: none`,
  `user-select: none`, `viewport-fit=cover`, favicon/icon-192.
- **Проверки**: `typecheck`, 269 unit-тестов на момент 4А (актуальные числа — ниже), `build` (JS 133 КБ, CSS 1.66 КБ,
  WebP 68.11 КБ); смоук-скриншот `reports/stage4a/render.png` (1280×800) и
  замер среднего кадра в headless Chrome. Подробности — `docs/render-api.md`.

## Что готово на этапе 4Б

- **Визуальные геттеры `World`** (`src/game/visual.ts`, аддитивно, zero-GC):
  `bossVisualState` (активность, `kind`, координаты/угол/длина, броня/фаза,
  атака, телеграф, `aimAngle`, `afterimage`, `invulnUntil`),
  `bossEffectsVisualState` (лужи Гидры/Титана, ледяные снаряды, змеёныши,
  энерго-мины; счётчики + переиспользуемые массивы),
  `eventVisualState` (активное событие, баннер, метка, сундук, цель Bounty,
  сжатие, флаг `lootRadar`) и `hudState` (режим, блиц, кампания, жизни,
  броня босса). Поведение и баланс не менялись.
- **Атлас 139 спрайтов** (12 колонок, 1152×1152): уникальные тела/свечение/глаза/
  детали шести боссов, луч телеграфа, лужа, ледяной снаряд, мина, искра,
  сундук, свечение сундука, корона, сегмент брони, стрелка радара, а также
  снежинка, шапка Деда Мороза, подарок, Санта-сани, весенний лепесток и
  весенняя коробка `springBox`.
- **Боссы и атаки**: тело с LOD, голова с глазами, послеобраз Фантома,
  броня-сегменты над головой и полоса 3–5 делений в HUD; телеграф Тарана
  (и Титана) — атласный луч ~700–900 px по `aimAngle` с пульсом по
  `telegraph`; зелёные пульсирующие лужи; вращающиеся ледяные снаряды
  со шлейфом; энерго-мины с пульсирующим кольцом и искрами.
- **События и индикаторы**: сундук + кольцо взлома (arc толщиной 6, цвет
  жёлтый→зелёный, свечение при обвивании), корона Bounty над целью и на
  мини-карте, опасная кромка «Королевского сжатия» (паттерн построен один раз)
  + индикатор в HUD и пунктир цели на мини-карте, баннер 2 с с иконкой,
  сектор метеорита на мини-карте.
- **Радар лута** (`src/render/radar.ts`): `LootHeapScanner` с фиксированными
  буферами находит до 3 самых жирных куч; `computeRadarArrow` клампит стрелку
  к краям экрана (поля 46 px), считает угол и дистанцию; стрелки рисуются
  только при активном зелье `radar`.
- **Мини-карта** 150×150: арена, игрок, боты, босс с короной, кучи лута,
  метки событий, сектор метеорита, зона сжатия, прямоугольник камеры.
- **HUD**: масса/очки/место, полосы энергии и массы, Топ-5, режим, таймер
  блица `M:SS`, кампания (уровень, фаза, масса, жизни, сирена), броня босса,
  баннеры, «ЗОНА СЖАТИЯ»; системный шрифт без тяжёлых теней.
- **Сезоны** (`src/seasons/ambient.ts`, `src/render/seasonal.ts`,
  `src/render/seasonal-scene.ts`): `newyear` — до 96 снежинок, шапочки на
  головах змеек/боссов и раз в ~18–25 с Санта на санях, который сбрасывает
  3–5 подарков; `spring` — до 72 лепестков и волны из 2–3 коробок
  `springBox`. Количество/частота зависят от `renderScale` и `particleLimit`;
  при `econom` или `renderScale < 0.85` — 0 частиц и никаких саней/коробок.
  `?santa=now` запускает первый пролёт сразу, `?season=spring` показывает
  весенние коробки.
- **Скины и еда**: все 11 скинов рисуются телом/свечением/глазами/акцентом;
  у Artem Edition — оранжево-золотое тело и голубые треугольники `#35d8ff`
  на спине; наборы `crystals`/`neon`/`fruits` выбираются через `?food=` и
  `WorldOptions.foodSet`.
- **Демо-сцены** (`app.ts`, детерминированный сид): `?demo=boss`,
  `?demo=hydra`, `?demo=campaign`, `?demo=event` (мир замораживается после
  подготовки, камера/анимации продолжают работать), `?season=`,
  `?santa=now`, `?skin=legend-artem`, `?food=fruits`.
- **Скриншоты 1280×800** (`google-chrome --headless=new --disable-gpu`,
  `reports/stage4b/`): `boss-ram.png`, `hydra-puddles.png`,
  `campaign-hud.png`, `event-chest.png`, `newyear-artem.png`; проверка Pillow
  (> 20 цветов, непустая центральная область) и замер среднего кадра:
  **31.48 мс (31.8 FPS), renderScale 0.72** в headless Chrome с `--disable-gpu`
  на `?demo=boss`. Подробности — `docs/render-api.md`.

## Исправления ревью 4fix (S-1, H-1, A-1, D)

- **S-1**: `newyear` — Санта на санях раз в ~18–25 с (детерминированный сид
  сцены), 3–5 подарков падают и плавно исчезают; `spring` — волны из 2–3
  коробок `springBox` с лепестками. Вся сцена — `drawImage` из атласа,
  предсозданные массивы, zero-GC; при `seasonalAmbientEnabled() === false`,
  `econom` или `renderScale < 0.85` эффекты отключаются. Демо
  `?season=newyear&santa=now` и `?season=spring&ui=none`.
- **H-1**: `World.stateHash` включает `baseSpeed`, `startLength`,
  `invulnScale`, `effects.durationScale`, поля `upgradeState`, радиус и
  скорость магнита, а также флаги Титана `behaviorAimSet` и
  `behaviorStageBurstDone` (аддитивные геттеры).
- **A-1**: `AudioEngine.play` считает локальный peak от `options.volume`,
  master gain применяется один раз; mute/0 — тишина. Тест линейности 2:1.
- **D**: числа тестов сверены с `npm run test:run`; в `docs/render-api.md`
  уточнено, что `createRadialGradient` в `arena-fx.ts` строится один раз в
  конструкторе паттерна; актуальные скриншоты Artem — `reports/stage4fix/`.

## Скриншоты 4fix

| Файл | Сцена | Цветов (Pillow) | Проверка |
| --- | --- | --- | --- |
| `reports/stage4fix/newyear-santa.png` | `?season=newyear&santa=now` (+`skipSplash=1`) | 32 123 | 1280×800; Санта, подарки, снег; центральная область 0.9987 |
| `reports/stage4fix/artem.png` | `?skin=legend-artem&season=none` (+`skipSplash=1`) | 19 746 | 1280×800; **363** голубых пикселя по методике `garage-api.md`; масса 340 (startLength 5) |

`newyear-santa.png` снят через CDP в реальном времени (~2.1 с), пока
Auto-FPS не опустил `renderScale` ниже 0.85: при 0.85 сезонные эффекты ещё
включены, при 0.72 — уже нет. Старый `reports/stage4b/verify/artem.png`
снят до усиления узора и не используется; актуальный Artem —
`reports/stage4fix/artem.png` (363 голубых пикселя, порог > 300).

## Скриншот 5А: весенние коробки

| Файл | Сцена | Цветов (Pillow) | Проверка |
| --- | --- | --- | --- |
| `reports/stage5/spring-boxes.png` | `?season=spring&boxes=now&skipSplash=1` | 27 323 | 1280×800; центральная область (x 0.15–0.85, y 0.45–0.82) non-dark 0.811; палитра коробок/лепестков (tol 18: green 547, darkgreen 1646, pink 921, yellow 171); отличия от `?season=none` кластеризуются у коробок и лепестков |

Скриншот снят headless Chrome (`--headless=new --disable-gpu --hide-scrollbars
--window-size=1280,800 --virtual-time-budget=2500`) с `vite preview`; параметр
`?boxes=now` вызывает `SeasonalScene.requestBoxesNow()` и спавнит первую волну
из 2–3 коробок в первом же кадре (как `?santa=now` для зимы). Сцена и
параметр покрыты тестами `tests/render/seasonal-scene.test.ts` (13).

## Что готово на этапе 4C1

- **Сохранения** (`src/save/`, версия 1): `SaveData` с монетами, открытыми
  скинами, выбранным скином и едой, четырьмя апгрейдами 0..5, рекордами
  (`classicMass`, `blitzScore`, `campaignLevel`), настройками
  (`quality`, `mute`, `volume`, `vibration`), прогрессом кампании и
  `updatedAt`. `parseSave`/`serializeSave` — чистые: битый JSON, `null`,
  не-объект, неверные типы и будущая версия дают безопасные дефолты;
  числа клампятся, неизвестные скины отбрасываются, `version: 0` (или её
  отсутствие) мигрирует в 1. `local-store.ts` — единственный модуль с
  `window.localStorage` (ключ `snake-arena-save-v1`), в node/приватном
  режиме чтение возвращает дефолт, запись — `false`.
- **Гараж и 4 апгрейда** (`src/game/upgrades.ts`): `startLength` (+20 px),
  `speed` (+4% к базовой скорости/бусту), `magnet` (+8% радиуса и скорости
  магнита), `effects` (+8% зелий/щита); цены 100/200/350/550/800,
  `canBuy`/`buy` (чистая, без мутации входа), `upgradeEffects`/`effectsFromSave`.
  `WorldOptions` аддитивно принимает `startLength`, `speedScale`,
  `magnetScale`, `effectScale`; `World.applyUpgradeEffects` применяет покупку
  в рантайме. Нулевые апгрейды не меняют базовое поведение (`stateHash`
  совпадает с миром без опций).
- **Скины и еда**: 11 скинов, `common-emerald` и `legend-artem` открыты со
  старта, остальные 9 — за монеты по рангу (Common 300, Rare 600, Epic 1200,
  Legend 2000, VIP 3500). `unlockSkin` списывает монеты, повторная покупка
  отклоняется, `selectSkin` принимает только открытый скин. Набор еды
  (`crystals`/`neon`/`fruits`) меняется в гараже и применяется к новым
  предметам (`World.setFoodSet`, `SpriteAtlas.rebuild`).
- **Artem Edition**: в атласе треугольник увеличен до ~70% ячейки,
  непрозрачная заливка `#35d8ff`, белый контур и светлая внутренняя вставка;
  в кадре акцент рисуется каждые 3 сегмента размером `0.9·thickness`.
- **UI гаража** (`src/ui/garage.ts`, `src/style.css`): кнопка «ГАРАЖ» с
  монетами в HUD, оверлей с 4 строками апгрейдов (уровень/цена/купить/макс),
  сеткой 11 скинов, выбором еды и кнопкой «Закрыть». Открытие по кнопке,
  `G`/`П` и закрытие по `Esc`/фону; при открытом оверлее `World.step` не
  вызывается (пауза), рендер продолжается. `?ui=garage` — демо-скриншот с
  витриной, без записи в `localStorage`.
- **Скриншоты** (`reports/stage4c1/`): `garage.png` (1280×800, 26 180 цветов)
  и `artem.png` (1280×800, 20 008 цветов; 394 голубых пикселя в зоне тела).
  После усиления узора актуальный снимок — `reports/stage4fix/artem.png`
  (см. раздел «Скриншоты 4fix»); старый `reports/stage4b/verify/artem.png`
  снят до усиления узора и для проверки не используется.
- **Документация**: `docs/save-api.md` (схема, миграции, localStorage) и
  `docs/garage-api.md` (цены, применение, скины, UI, скриншоты).

## Что готово на этапе 4C2 (этап 4 завершён)

- **Сигналы** (`src/game/signals.ts`): кольцевой буфер `SignalBuffer` на 64
  сигнала (`crystal`, `coin`, `potion`, `shield`, `cryo`, `kill`, `death`,
  `boss-hit`, `boss-defeated`, `chest`, `siren`, `victory`, `defeat`) с
  полями `x`, `y`, `value`; `push`/`read`/`drain`/`clear` без аллокаций,
  переполнение вытесняет старый сигнал (`dropped`), нечисловые значения
  обнуляются. `World.signals` пушит сигналы при поедании игроком, убийстве
  игроком, смерти игрока, уроне по броне и поражении босса, открытии сундука,
  сирене, победе/поражении; `EventDirector` принимает буфер необязательным
  аргументом. Логика, баланс и `stateHash` не изменены.
- **Звук** (`src/audio/synth.ts`): `AudioEngine` с ленивым `AudioContext`
  (создаётся только в `unlock()` после первого жеста), `setVolume(0..1)`,
  `setMuted`, `play(kind, opts)` и `dispose`; в node/headless — безопасный
  no-op. 13 сигналов отображаются таблицей `SIGNAL_SOUND` в 13 звуков
  (хруст кристалла с высотой от массы, двойной звон монеты, shimmer зелья,
  whoosh щита, icy-крио, noise-burst взрыва, metallic по броне, saw-sweep
  сирены, арпеджио сундука, фанфары победы, низкий тон поражения/смерти) плюс
  `ui-click` и хук `combo` для этапа 5. Не более 12 одновременных голосов,
  плавный master gain (`setTargetAtTime`), один кэшированный буфер шума,
  никаких ассетов и сетевых загрузок.
- **Вибро** (`src/audio/haptics.ts`): `Haptics` с `enabled`,
  `setEnabled`, `vibrate(kind)` и инъекцией функции; паттерны `kill`
  `[20,30,40]`, `potion` `[15]`, `bossHit` `[30]`, `shield` `[25]`,
  `victory` `[40,40,80]`; `navigator.vibrate` вызывается только при
  включённой вибрации и доступном API, исключения перехватываются.
- **Настройки** (`src/ui/settings.ts`, `src/save/settings.ts`, CSS): оверлей
  с переключателями «Звук» и «Вибрация», слайдером громкости 0–100 %,
  пресетами качества `Авто`/`Эконом`/`Ультра` и наборами еды; кнопка
  «НАСТРОЙКИ» в HUD, открытие/закрытие `S`/`Ы`, закрытие `Esc`/фоном/«×»/
  «Закрыть». При открытом оверлее цикл на паузе, клики играют `ui-click`.
  Чистые `setMute`/`setVolume`/`setVibration`/`setQuality` сохраняются в
  `localStorage` (`snake-arena-save-v1`) и применяются к аудио, вибро,
  Auto-FPS governor, сезонным частицам, DPR, миру и атласу. `?ui=settings` —
  витрина для скриншота без записи в хранилище.
- **Splash** (`src/ui/splash-state.ts`, `src/ui/splash.ts`, CSS): чистая
  машина шагов «Подготовка арены… → Генерация атласа… → Загрузка мира… →
  Готово!» с монотонным прогрессом 0..1, `ready`, `canSkip`, `finished` и
  жёстким таймаутом 2.2 с; минимум 1.2 с, плавное исчезновение, пропуск тапом
  только после готовности. Круглая эмблема `emblem-512.webp` с появлением и
  неоновым свечением, название, прогресс-бар реальных шагов и CSS-marquee
  (`translateX`, GPU) с точным текстом ТЗ. `prefers-reduced-motion` отключает
  анимации, ошибка загрузки изображения даёт fallback-круг и не мешает
  закрытию; `?skipSplash=1` (E2E, `__snakeArenaSplashDone`) и `?splash=hold`
  (скриншот). `startApp` стал асинхронным: splash → подготовка арены →
  атлас → мир/рендерер/аудио/UI → цикл.
- **Интеграция**: `World.signals.drain` после шага раздаёт звуки и вибро;
  первый `pointerdown`/`keydown` вызывает `audio.unlock()`.
- **Скриншоты** (`reports/stage4c2/`): `splash.png` (1280×800, 33 151
  цветов) и `settings.png` (1280×800, 8 473 цветов); центральная область
  непустая. CDP-смоук подтвердил открытие настроек по `S`, запись изменений
  в `localStorage`, закрытие по `Esc` и автозакрытие splash без исключений.
- **Документация**: `docs/audio-api.md` и `docs/splash-api.md`.

## Исправления ревью этапа 3 (M-1…M-4)

- **M-1**: респавн игрока в фазе `boss` направлен на босса
  (`atan2(boss.y - y, boss.x - x)` от точки респавна), а не от него.
- **M-2**: попадание ледяного снаряда проверяется swept-отрезком до движения,
  поэтому старт внутри радиуса и пролёт сквозь голову ловятся; таймер
  замедления продлевается только по максимуму.
- **M-3**: `stateHash` включает `arena.radius`, `MineSystem.spawnTimer` и
  внутренние таймеры/стадии поведений всех шести боссов через аддитивные
  геттеры `Boss.behaviorTimer/behaviorStage/behaviorSubTimer/behaviorSubStage/
  behaviorAimAngle`.
- **M-4**: в README и `docs/core-api.md` зафиксирована дискретизация `BodyGrid`:
  шаг `0.5·thickness`, эффективный порог `sqrt((2r)² − (r/2)²) ≈ 21.3 px`
  при толщине 22 (допуск < 1 px), для точной капсулы — расстояние до сегментов.

## Что готово на этапе 5А

- **Реальные монеты забегов** (`src/save/session.ts`, `src/render/app.ts`):
  сигнал `coin` из `World.signals` дренируется один раз и даёт ровно `+1` к
  `save.coins` (по одному разу за монету; значение сигнала 25 очков на
  кошелёк не влияет). Запись в `localStorage` троттлится: первая монета
  пишется сразу, далее не чаще раза в 500 мс (≤ 2 записей/с); `tick()`
  дописывает отложенное из игрового цикла, `flush()` принудительно пишет на
  `visibilitychange` (hidden), `pagehide`, `destroy()` и в конце забега.
  Покупки/апгрейды/скины/еда в гараже работают с реальным `save.coins` через
  `SaveSession.commit` (немедленная запись); демо-кошелёк 2600 монет остался
  только у showcase `?ui=garage`/`?ui=settings` (без записи в хранилище).
- **Схема сохранений v2** (`src/save/schema.ts`, `storage.ts`): добавлены
  `stats` (`kills`, `bosses`, `maxLength`, `crystals`, `runs`) и `lastRunId`;
  миграция v0/v1 → v2 с безопасными дефолтами, битый JSON/неизвестная версия
  → дефолт, ключ `snake-arena-save-v1` сохранён для чтения старых сохранений.
- **`recordRun(data, summary)`** (`src/save/progress.ts`): чистая функция
  завершения забега с `runId, mode, score, mass, kills, bosses, crystals,
  campaignLevel, campaignComplete, coinsEarned`. Повторный вызов с тем же
  `runId` (включая serialize→parse/reload) не меняет монеты, статистику,
  рекорды и кампанию; новый `runId` увеличивает их один раз. Обновляются
  `best.classicMass` (classic), `best.blitzScore` (treasure),
  `best.campaignLevel`, `campaign.level/complete`, `stats.*`.
  `creatorStats(data)` отдаёт сводку для вкладки Создателя (монеты, рекорды,
  кампания, статистика, вычисляемый `skinsUnlocked`).
- **Интеграция в `app.ts`**: `SaveSession` + `updateRunLifecycle()` завершают
  забег один раз: Blitz (`treasure`, `world.finished`), победа/поражение
  кампании (`victory`/`defeat`, награда +100 монет через `coinsEarned`),
  смерть classic (новый забег после респавна), `pagehide`/`destroy()`
  (flush текущего забега). Добавлен query `?mode=classic|treasure|campaign`
  (и алиас `blitz`) для проверки Blitz; `?mode=campaign` стартует с
  `save.campaign.level`.
- **Young-коллизии** (`src/game/world.ts`, `bosses.ts`): `BossEffects`
  разделён на `updateBeforeBodies` (лужи/снаряды) и `updateYoung`; змеёныши
  двигаются и проверяют касание тела игрока после `bodies.begin()/addSnake()`
  текущего шага, по актуальной `BodyGrid`, а не по прошлой. Баланс и
  константы не изменены; прежние тесты боссов/детерминизма зелёные.
- **Демо весны**: `SeasonalScene.requestBoxesNow()` + `?season=spring&boxes=now`
  (третий параметр `SeasonalAmbient`/`RendererOptions.boxesNow`) спавнит
  первую волну коробок в первом же кадре; скриншот
  `reports/stage5/spring-boxes.png` (1280×800, 27 323 цвета) проверен Pillow.
- **Документация**: `docs/save-api.md` (v2, миграции, `recordRun`,
  `creatorStats`, `SaveSession`, троттлинг), `docs/garage-api.md` (реальные
  монеты 5А).

## Что готово на этапе 5Б

- **Ввод (`src/input/**`, `docs/input-api.md`)**: чистая машина `PointerRouter`
  без DOM — строгий учёт по `pointerId`, роли `steer`/`boost`/`ui`; плавающий
  джойстик (origin в точке касания, dead zone 6 px, радиус стика 56 px,
  нормализация, отпускание прекращает управление); режим follow «тык и полёт»
  (тап задаёт `atan2(y - centerY, x - centerX)` от центра экрана, ведение
  обновляет курс, после отпускания курс сохраняется, индикатор 0.35 с);
  BOOST кнопкой, вторым пальцем на поле при активном управлении и кратким
  двойным тапом (0.2 с, окно 0.3 с / 48 px); `cancel`/`lostpointercapture`/`blur`
  очищают только свои `pointerId`, повтор `pointerId` безопасен. DOM-адаптер
  `TouchInput` — Pointer Events + `setPointerCapture`, фильтрация `pointerType`
  (мышь на поле остаётся `BasicInput`), `touch-action: none`, отключены
  `contextmenu`/выделение/drag. WASD/стрелки/Пробел и мышь ПК сохранены.
- **Настройка `controlMode`**: `'joystick' | 'follow'` в `save.settings`
  (схема v2, дефолт `joystick`, миграция старых сохранений и клампы),
  `setControlMode`; переключается в настройках и в меню паузы, применяется на
  лету (`PointerRouter.setMode`, `Renderer.setFollowCamera` — в follow камера
  жёстко держит голову в центре).
- **Рендер ввода**: `src/render/input-visual.ts` рисует базу/стик активного
  джойстика и кольцо с arrow-индикатором тапа через простые примитивы без
  аллокаций; HUD адаптирован под узкий экран (Топ-5 сдвинут от кнопки паузы,
  на `<600 px` переносится/скрывается, баннер и полоса босса по ширине).
- **Пауза и жизненный цикл**: кнопка паузы в HUD (safe-area), `Esc`/`P`,
  меню паузы (Продолжить, Заново, В меню, Настройки, Гараж, переключатель
  управления); тап по фону оверлея паузы возобновляет игру (та же семантика,
  что у «Продолжить», а не только скрытие разметки); при паузе `World.step`
  не вызывается, сигналы очищаются,
  `AudioEngine.setPaused` приглушает master gain ×0.35. `visibilitychange`
  переводит игру в паузу (возврат — только «Продолжить»). «Заново» завершает
  активный забег один раз (`SaveSession.finishRun`), создаёт свежий `World`
  текущего режима и новый `runId` — без двойного начисления монет/статистики.
- **Главное меню и вкладки (`src/ui/menu.ts`, `menu-state.ts`)**: вкладки
  «Игра» (по умолчанию), «Гараж», «Настройки», «Создатель проекта»; splash
  не требует действий и закрывается сам (≤2.2 с), меню уже готово под ним.
  «Игра» — карточки Classic / Blitz / Campaign с описанием и «Играть»,
  монеты в шапке, компактный выбор скина/еды через save. «Создатель проекта» —
  `emblem-512.webp`, подпись «Руководитель и создатель проекта — Артём
  Кузьмин», бейдж **Creator Edition**, живая статистика из `creatorStats`
  (монеты, забеги, убийства, боссы, макс. длина, открыто скинов/11, рекорды
  classicMass/blitzScore/campaignLevel, кристаллы, прогресс кампании).
  Вкладки «Гараж»/«Настройки» открывают существующие оверлеи поверх меню;
  `?ui=garage|settings` не сломаны. Меню паузы также открывает настройки и
  гараж поверх паузы. Чистые состояния `MenuState` и `ScreenState` покрыты
  тестами.
- **Слот OTA (`src/ui/updates.ts`, `src/version.ts`)**: блок «Обновления» в
  настройках и вкладке настроек меню — текущая версия 0.5.0, кнопка
  «Проверить обновления», хук `onCheckUpdates`, статус-заглушка «Обновлений
  нет · проверка появится позже»; сетевых запросов и OTA-логики нет.
- **Мобильная вёрстка (`src/style.css`)**: `touch-action: none`,
  `overscroll-behavior: none`, `user-select: none`, `viewport-fit=cover`,
  `env(safe-area-inset-*)` для HUD/оверлеев/BOOST/паузы, тач-цели ≥ 44 px,
  крупная кнопка BOOST справа внизу, кнопка паузы вверху справа, портрет
  390×844 и ландшафт 844×390 без горизонтального скролла.
- **Демо-параметры**: `?ui=menu`, `?ui=creator`, `?ui=pause` (и прежние
  `?ui=garage|settings|none`), `?touch=joystick|follow`, `?demo=touch` —
  замороженная сцена с активным джойстиком для скриншота.
- **Скриншоты 5Б** (`reports/stage5b/`, headless Chrome, Pillow: >20 цветов,
  непустая центральная область):

  | Файл | Сцена | Размер | Цветов Pillow | Центр (не-фон) |
  | --- | --- | --- | --- | --- |
  | `menu-portrait.png` | `?ui=menu&skipSplash=1` | 390×844 | 9 115 | 0.3818 |
  | `creator-portrait.png` | `?ui=creator&skipSplash=1` | 390×844 | 14 298 | 0.3639 |
  | `pause-landscape.png` | `?ui=pause&skipSplash=1` | 844×390 | 7 722 | 0.4766 |
  | `game-landscape-touch.png` | `?demo=touch&touch=joystick&skipSplash=1` | 844×390 | 20 422 | 0.7952 |

- **Документация**: новый `docs/input-api.md`; обновлены `docs/render-api.md`,
  `docs/save-api.md`, `docs/audio-api.md`, `docs/splash-api.md`, README.

## Что готово на этапе 5В-1

- **Отладочный API (`src/render/app.ts`, только `?e2e=1`)**:
  `window.__snakeArenaDebug` (`state()`, `advance(seconds)`, `freeze()`,
  `unfreeze()`, `setPlayerInvulnerable(enabled)`, `spawnCoinsAhead(count,
  distanceStep?)`, `spawnCrystalsAhead(count, distanceStep?)`, `setTouchMode`,
  `openTab`, `openPause`, `openGarage`) и типы `DebugState`/`SnakeArenaDebug`.
  `freeze()`/`unfreeze()` временно останавливают/возобновляют rAF-цикл для
  детерминированного синхронного ввода-драйвера; `setPlayerInvulnerable` —
  e2e-флаг только для сценария Blitz (смерть сбрасывает его счёт). `state()` отдаёт снимок режима,
  экрана/вкладки, ввода, игрока, монет, копии `save`, `runId`, `autoFps`/
  `frameStats`, оверлеев, OTA-слота, `worldTime`, кампании и Blitz-результата.
  `advance` крутит тот же `updateSimulation`, что и `GameLoop.update`, без
  рендера. Без `?e2e=1` объект не выставляется (проверено E2E).
- **CDP-харнесс (`scripts/e2e-cdp.mjs`, `npm run e2e`, `docs/e2e-api.md`)**:
  Node 22 без внешних зависимостей. Сборка при необходимости → `vite preview`
  (`--port 4173 --strictPort`; при занятом порте — следующий свободный, чужой
  процесс не трогается) → headless Google Chrome
  (`--headless=new --disable-gpu --remote-debugging-port=9222
  --user-data-dir=<tmp> --hide-scrollbars`) → CDP по `/json/list` (`Page`,
  `Runtime`, `Log`), перехват `Runtime.exceptionThrown`/`Log.entryAdded`/
  `console.error`. Мобильная эмуляция `Emulation.setDeviceMetricsOverride`
  (390×844 и 844×390, DPR 2, mobile) + `setTouchEmulationEnabled`
  (maxTouchPoints 5), касания `Input.dispatchTouchEvent` с проверкой разных
  `pointerId` в Pointer Events. Отдельные PID Chrome/preview (группа
  процессов) завершаются штатно, tmp-профиль удаляется; при падении —
  `reports/stage5c/fail-<id>.png` и exit 1.
- **Сценарии 5В-1**: 8 сценариев, **119 проверок**, прогон ~90 с:
  01 загрузка/splash (меню, вкладка «Игра», API, без `?e2e=1` объекта нет;
  splash 1705 мс ≤ 3000); 02 вкладка «Создатель проекта» (`emblem-512.webp`
  `naturalWidth=512`, подпись, Creator Edition, 10 живых статистик, OTA-слот
  и кнопка-заглушка, возврат на «Игру», `creator-portrait.png`);
  03 мультитач-джойстик (угол −0.6747 = вектору, BOOST вторым пальцем не
  меняет курс, release BOOST оставляет джойстик, HUD/пауза не меняют курс,
  release touch1 — heading drift 0, pointerId 3/4); 04 «Тык и полёт»
  (тап (310,250) → −0.9815 = `atan2(250−422, 310−195)`, BOOST не меняет
  курс, индикатор 0.35 → 0.1 через 250 мс → погас через 360 мс, `pointercancel`
  BOOST снимает только свой pointerId: activePointers 2→1); 05 пауза/рестарт
  (`worldTime` delta 0 на паузе и автопаузе `visibilitychange`, resume delta
  0.3; тап по фону паузы (10,10) → `phase=game`, `pauseOpen=false`, HUD
  вернулись, `worldTime` +0.32 с (замер в странице); «Заново» → новый `runId`,
  `stats.runs` 0→1, лишних монет 0); 06 экономика (`spawnCoinsAhead(700)` →
  700 сигналов и +700 монет; покупки «Стартовая длина» 100 + `common-ember`
  300 → баланс 700→300, уровень 1, скин в `unlockedSkins`, reload сохранил
  300/уровень/скин; два «Заново» после reload: `runs` 1→2→3, лишних монет 0);
  07 режимы (Blitz с замороженным rAF: таймер 180→179.5, `advance` 10770
  шагов → финиш, `result.score` 613, `best.blitzScore` 613, собрано 10 монет,
  `runs` 1, повторный `advance` не меняет; Campaign: 10 кристаллов → масса
  440, `siren` → `boss` `iron-ram` armor 3, рестарт в бою и поражение
  `defeat` (3 жизни, 111 чанков) без двойных наград, рестарт после поражения
  без прироста `runs`; Classic: старт/рестарт); 08 ландшафт 844×390
  (`scrollWidth` 844 на html/body/#app, BOOST 104×104 в (724,268), пауза
  48×48 в (784,10), джойстик −0.4636, `menu-portrait.png`,
  `game-landscape-touch.png`).
- **Отчёты и скриншоты**: `reports/stage5c/e2e.json` и
  `reports/stage5c/E2E-REPORT.md` (таблица сценариев, фактические значения,
  время, все проверки, ошибки). Скриншоты: `creator-portrait.png` 390×844
  (186 914 Б), `menu-portrait.png` 390×844 (171 516 Б),
  `game-landscape-touch.png` 844×390 (164 545 Б).
- **Баги**: внешнее ревью этапа 5 выявило P-1 (тап по фону оверлея паузы
  закрывал разметку, оставляя экран в `paused`) — исправлено: фон вызывает
  `onResume`; добавлены unit- и E2E-проверки. Игровая логика и баланс не
  менялись — добавлены только хуки `?e2e=1`.
- **Документация**: новый `docs/e2e-api.md` (харнесс, запуск, очистка,
  отладочный API, сценарии, ограничения); обновлены README.

## Что готово на этапе 5В-2

- **Флейк unit-тестов**: `tests/game/signals.test.ts` («финиш блиц-режима даёт
  victory со счётом») получил явный таймаут 20000 мс — цикл 3600 шагов мира под
  нагрузкой занимал ~5–6 с при лимите Vitest 5 с; также 20000 мс выставлены
  близким к лимиту тяжёлым циклам `events.test.ts` (900 шагов с хешированием
  каждый шаг) и `world-determinism.test.ts` (2×600 шагов, 15 ботов + 520 лута).
  Проверяемое поведение и ассерты не менялись; остальные тяжёлые циклы уже имели
  явные таймауты 30000/60000 мс.
- **Режим `?e2e=1&stress=1`** (`src/render/app.ts`, только отладка):
  `World` Classic с 15 ботами + игрок, `lootTarget = 700`; через публичный API
  запускаются босс `neon-titan` (`spawnBoss(5)`), лихорадка
  (`startEvent('frenzy')`), магнит/щит игрока и бесплатный буст; автопилот ведёт
  игрока по кругу. При поражении босс спавнится заново не чаще раза в 5 с.
  Вне `stress=1` игровой баланс и логика не менялись. Отладочный API дополнен
  `stress()` (счётчики акторов/лута, босс, эффекты, `worldTime`, `renderScale`,
  `averageFrameMs`, длина/координаты игрока), `resetQuality()` и `stopLoop()`
  (остановка rAF-цикла после замера для финальных CDP-команд).
- **Стресс-харнесс** (`scripts/stress-cdp.mjs`, `npm run e2e:stress`,
  `docs/e2e-api.md`): `npm run build` → `vite preview --port 4176 --strictPort` →
  headless Chrome (`--headless=new --disable-gpu --remote-debugging-port=9223…`
  с fallback на свободный порт, если 9223 занят чужим процессом) → CDP →
  `Emulation.setDeviceMetricsOverride` 390×844 DPR 2 + touch → очистка
  сохранения → `/?skipSplash=1&e2e=1&stress=1` → Classic touch-тапом → прогрев
  2 с → сброс governor → `Emulation.setCPUThrottlingRate(4)`.
  Из-за «залипаний» CDP под CPU 4x кадры, renderScale-траектория, счётчики
  сущностей и page-side память собираются rAF-сборщиком в странице и
  передаются `navigator.sendBeacon` на локальный HTTP-сервер харнесса; CDP
  используется для базовых/финальных метрик памяти
  (`HeapProfiler.collectGarbage` + `Runtime.getHeapUsage` +
  `Performance.getMetrics`), финального состояния, скриншота и ошибок. В конце
  замера сборщик останавливает игровой rAF-цикл. Очистка — по сохранённым PID
  Chrome/preview и удаление tmp-профиля; при провале проверок exit 1.
- **Фактический прогон** (Chrome 156, `--headless=new --disable-gpu`,
  программный рендеринг, CPU 4x, 390×844 DPR 2, порт preview 4176, CDP-порт
  9224 из-за занятого 9223; прогон 58.1 с, окно кадров 30.32 с, 20/20 проверок):

  | Показатель | Значение |
  | --- | ---: |
  | Кадров rAF | 106 |
  | FPS (по среднему) | 3.497 |
  | Среднее / p50 / p95 / p99 / max, мс | 285.994 / 283.3 / 366.7 / 466.6 / 633.4 |
  | min, мс | 150 |
  | Кадров > 50 мс / > 100 мс | 106 / 106 |
  | renderScale | 1.0 → 0.85 (1176 мс) → 0.72 (2809 мс), итог 0.72 |
  | CDP heap до/после (GC), МБ | 2.405 → 2.512 |
  | CDP Nodes / Documents до→после | 554→554 / 1→1 |
  | Page-side heap после GC, финальные 20 с (10.1→30.6 с) | 9.546 → 9.676 МБ (+0.131 МБ, +1.37%) |
  | DOM-элементы (page-side) | 332 → 332 |
  | Акторы / живые | 16 на всех 8 сэмплах / 15–16 |
  | Лут | 699–733 (цель 700, ёмкость 900), финал 703 |
  | Босс `neon-titan` | активен 8/8 сэмплов, броня 5→3 |
  | Магнит / щит / лихорадка / буст | активны на финале |
  | Путь игрока по кругу | 3889.5 px; игровое время 2.10→12.18 с |
  | Скриншот `stress.png` | 390×844, 255 350 Б, 24 613 цвета (Pillow) |
  | Ошибки страницы/консоли | 0 |
- **Методика памяти**: до и после замера — CDP `HeapProfiler.collectGarbage` +
  `Runtime.getHeapUsage` + `Performance.getMetrics`; каждые ~5 с внутри окна —
  `gc()` в странице (флаг `--js-flags=--expose-gc`) + `performance.memory` +
  число DOM-элементов. Причина разделения: под CPU 4x CDP-задачи рендерера
  могли блокироваться на десятки секунд (в headless/soft-render на загруженной
  машине). Значения page-side `performance.memory` выше CDP `usedSize`
  (9.5–9.68 МБ против 2.40–2.52 МБ), но тренд стабилен; это явно отражено в
  отчёте.
- **Ограничения headless**: `--disable-gpu` = программный Canvas 2D;
  CPU-троттлинг не эмулирует слабый GPU/память Android; абсолютные 3.5 FPS не
  являются эталоном устройства. Штатный `__snakeArenaStats` (180 измеренных
  кадров) за 30-секундное окно не сформировался из-за низкого FPS — траектория
  renderScale снята напрямую из governor. Подробности и ограничения —
  `docs/e2e-api.md`.

## Что готово на этапе 6А

- **Capacitor 7 и Android-проект**: `@capacitor/core@7.6.11`,
  `@capacitor/cli@7.6.11` (dev), `@capacitor/android@7.6.11` (dev),
  `@capacitor/app@7.1.2`, `@capacitor/haptics@7.0.5`,
  `@capgo/capacitor-updater@7.53.0` — все peer-совместимы с `@capacitor/core`
  7.x. `capacitor.config.ts` (`appId: 'com.kuzmin.snakearena'`,
  `appName: 'Snake Arena'`, `webDir: 'dist'`,
  `plugins.CapacitorUpdater.autoUpdate: false`) добавлен в `tsconfig.json`.
  `npx cap add android` создал `android/`; `android/app/build.gradle` —
  `namespace`/`applicationId com.kuzmin.snakearena`, `versionName "1.0.0"`,
  `versionCode 1`; `AndroidManifest.xml` — `INTERNET`, `MainActivity`,
  `@string/app_name` = `Snake Arena`; `.gitignore` исключает артефакты
  Gradle/сборки/`local.properties`/`release/`, но отслеживает `android/`.
  `npm run build && npx cap sync android` копирует `dist/` в
  `android/app/src/main/assets/public/` (без `art-source/` и `release/`) и
  находит 3 Android-плагина (`@capacitor/app`, `@capacitor/haptics`,
  `@capgo/capacitor-updater`).
- **Иконки с safe-padding** (`scripts/prepare-android-icons.py`,
  `npm run assets:icons`, Pillow, идемпотентно): `ic_launcher.png` и
  `ic_launcher_round.png` 48/72/96/144/192 px; `ic_launcher_foreground.png`
  108/162/216/324/432 px на фоне `#050816` с эмблемой 63.4–64.2% ширины и
  внешним отступом 17.6–18.8% с каждой стороны (≥ 16%); adaptive XML
  `ic_launcher.xml`/`ic_launcher_round.xml` ссылаются на
  `@color/ic_launcher_background` (#050816) и `@mipmap/ic_launcher_foreground`.
  Скрипт проверяет отступ и диаметр по пикселям и падает при нарушении.
  Тест `tests/android/icons.test.ts` (6), `verify:dist` и `dist.test.ts`
  дополнительно проверяют отсутствие `art-source/`/`release/` в `dist/`.
- **Системная кнопка «Назад»** (`src/native/back-button.ts` +
  `src/render/app.ts`): чистый `resolveBackAction` (оверлей → закрыть;
  игра → пауза; пауза/результаты → меню; меню на не-«Игра» вкладке →
  «Игра»; корневая вкладка «Игра» без оверлеев → сворачивание/выход),
  `BackButtonController` вешает `App.addListener('backButton', ...)` только
  при `Capacitor.isNativePlatform()` через динамический импорт и `try/catch`,
  снимает listener в `destroy()`, в браузере — no-op. Тесты
  `tests/native/back-button.test.ts` (6).
- **Haptics-native** (`src/audio/haptics.ts`, `src/native/haptics.ts`):
  `Haptics` получил опциональный `nativeVibrate` (приоритет нативного
  `@capacitor/haptics` `impact` + `vibrate`, fallback на `navigator.vibrate`
  при false/ошибке/недоступности); `attachNativeHaptics` подключается
  динамическим импортом только на нативной платформе, в браузере/тестах
  поведение не меняется. Тесты: +4 в `tests/audio/haptics.test.ts`,
  `tests/native/haptics.test.ts` (2).
- **Локальная сборка APK**: в окружении только OpenJDK 11 и нет Android SDK
  (AGP 8.7.2 требует JDK 17); Gradle wrapper 8.11.1 скачался, но
  `./gradlew assembleDebug --no-daemon` дошёл до `Evaluating root project
  'android'` и завершался по таймауту (75/120/180 с), APK не создан.
  Подробности и команды — `docs/android-api.md`. OTA-логика/UI (`src/updater/`)
  и GitHub Actions — этапы 6Б/6В.
- **Проверки 6А**: `typecheck` exit 0; `test:run` — 59 файлов, 493 теста,
  все зелёные; `build` успешно; `verify:dist` успех; `cap sync android`
  успех.

## Что готово на этапе 6Б

- **Версия 1.0.0**: `package.json`, `package-lock.json` и `src/version.ts`
  (`APP_VERSION = '1.0.0'`); UI меню/настроек/футер показывают «Версия 1.0.0».
- **`src/updater/`**:
  - `config.ts` — `GITHUB_PAGES_BASE_URL = 'https://lbb4000-dotcom.github.io/snake-arena/'`,
    `MANIFEST_URL`, `DIST_ZIP_URL`, `MANIFEST_TIMEOUT_MS = 3500`.
  - `semver.ts` — строгий разбор SemVer 2.0.0 (major.minor.patch + prerelease +
    build), `compareSemver`, `isNewer`; некорректные строки → `null`/`false`.
  - `manifest.ts` — `UpdateManifest` (`version`, `currentVersion`,
    `minNativeVersion`, `date`, `changelog`, обязательный абсолютный
    https-`url`, `ios`, `android`, `assets`), `parseUpdateManifest` проверяет
    типы/обязательность, принимает объект или JSON, не падает на мусоре.
  - `native.ts` — `NativeUpdaterAdapter` + `CapacitorUpdaterAdapter`:
    динамический импорт `@capacitor/core` и `@capgo/capacitor-updater`,
    `Capacitor.isNativePlatform()`, `try/catch`; `notifyAppReady()`,
    `download(url, version, onProgress)` с `addListener('download', ...)` и
    снятием слушателя, `set(id)`, `reload()`, `list()`, `reset()`,
    `current()`. В браузере/тестах — no-op/`unsupported` без исключений.
  - `service.ts` — `UpdateService.check(currentVersion, nativeVersion, opts?)`:
    `fetch(manifestUrl, { signal: AbortSignal.timeout(3500) })` + гонка с
    таймером; сеть/таймаут/оффлайн/не-2xx → тихий `offline`, битый манифест →
    `invalid`, `version <= current` → `none`, `minNativeVersion > native` →
    `blocked`, иначе `available`. `downloadAndApply` на native:
    `download → set → reload` с прогрессом (ошибки → `error` с причиной),
    в браузере `unsupported`. `listBundles()`, `rollbackPrevious()`
    (предыдущий сохранённый пакет из `list()` без `builtin`/текущего/ошибочных,
    `set`+`reload`), `resetToBuiltin()` (`reset()`), `notifyAppReady()` —
    ровно один раз на native, в браузере не вызывает плагин.
  - `state.ts` — чистая машина `idle/checking/none/offline/available/
    downloading(percent)/applying/error/blocked/unsupported` с переходами и
    «Позже» (скрытие до следующей проверки/сессии).
- **`notifyAppReady` и стартовая проверка** (`src/render/app.ts`): после
  успешной инициализации, `loop.start()`, открытия стартового экрана и
  `splash.markReady()` через `requestAnimationFrame` (после первого кадра,
  внутри `try/catch`) вызывается `updateService.notifyAppReady()` (в браузере
  no-op) и тихая `updatesController.check()`; запуск не блокируется,
  unhandled rejection не возникает.
- **UI обновлений** (`src/ui/updates.ts`, меню, настройки):
  `UpdatesController` + `UpdatesSlot`; в меню (`.menu-updates` над вкладками)
  — тихая проверка, плашка «Доступна версия X.Y.Z — changelog» с «Обновить» и
  «Позже», прогресс скачивания (`%`), «Позже» скрывает плашку до следующей
  проверки/сессии; в настройках раздел «Обновления / Версия» — версия `1.0.0`,
  «Проверить обновления», тихие статусы, список сохранённых пакетов с
  версиями/статусами, «Откатиться на предыдущую версию» (`list`+`set`+`reload`),
  «Сбросить к базовой версии из APK» (`reset`); в браузере — пометка «Доступно
  в приложении», кнопки `disabled`, действия ничего не ломают. Debug-хук
  `?e2e=1`: `window.__snakeArenaDebug.updates` — `simulate(manifest?)`,
  `setStatus(kind, payload?)`, `status()`, `check()`.
- **Capacitor**: `capacitor.config.ts` — `autoUpdate: false`,
  `autoDeletePrevious: false` (прошлый пакет сохраняется для ручного отката).
- **Оффлайн/ошибки**: единственный сетевой запрос — `fetch(manifest.json)` с
  таймаутом 3.5 с; оффлайн/таймаут/битый манифест дают тихие состояния без
  `console.error` и unhandled rejection; `download` в браузере не вызывается.
- **Проверки 6Б**: `typecheck` exit 0; `test:run` — 65 файлов, 562 теста
  (69 новых в `tests/updater/*`), exit 0; `build` успешно; `verify:dist`
  успех; `npm run e2e` — 9/9 сценариев, 164 проверки (новый `09-updates` —
  45 проверок, скриншот `reports/stage6b/update-banner.png`), exit 0;
  `npm run e2e:stress` — 20/20, exit 0. Подробности — `docs/updater-api.md`.
- **Отложено на 6В**: `.github/workflows/release.yml` (тег `v*` и
  `workflow_dispatch`: `npm ci`, `typecheck`, `test:run`, `build`,
  формирование `manifest.json` с `url` и `dist.zip`, деплой GitHub Pages,
  облачная сборка `app-debug.apk` на `ubuntu-latest` с JDK 17 и Android SDK,
  артефакты/Release), пуш и Release Gate.

## Тесты и производительность

- **562 unit-теста** (65 файлов; `npm run test:run` — 562 passed, exit 0;
  прежние 493 теста этапа 6А зелёные без изменения ассертов, включая
  dist-тесты при наличии полного `dist/`), включая детерминизм, экономику, дроп, зелья, щит/крио, ботов, лидерборд,
  события, сундук и его таймаут, режимы, шесть боссов и их атаки, урон/фазы/дроп,
  мины, swept-попадание ледяного снаряда, смерть от тела босса, кампанию
  (сирена, 1800 px, жизни, награды, цепочка 1→6, `restartLevel`, респавн лицом
  к боссу, детерминизм), полноту `stateHash` (арена, таймер мин, поведения
  боссов), BodyGrid по расстоянию и граничную перегрузку у стены арены.
  Тесты 4А (39): ассеты эмблемы (сигнатура WebP, 512×512, < 120 КБ, PNG
  64/192, отсутствие ссылок на `art-source`), dist-артефакт (файлы ≤ 1.5 МБ,
  нет `emblem-source`, есть WebP и иконки; skip без `dist/` или его ассетов;
  полная проверка артефактов — `npm run build && npm run verify:dist`), пресеты/DPR и
  AutoFpsGovernor (деградация, гистерезис, восстановление раз в 5 с, `minIndex`),
  камера (zoom-out, Орлиный глаз, world↔screen, AABB), LOD (шаг, линия 256,
  culling), скины (11, 5 рангов, уникальность, Artem Edition), сезоны
  (`none` по умолчанию, отключение при `econom`/низком `renderScale`) и
  изоляция рендер-слоя (чистые модули в node, запрещённые операции кадра).
  Новые 35 тестов 4Б: `radar.test.ts` (стрелки, clamp, угол, дистанция,
  кучи/вес/центроид/top-N), `visual-descriptors.test.ts` (6 уникальных
  палитр/паттернов боссов, 3 набора еды, 5 иконок событий),
  `seasons/ambient.test.ts` (частицы vs сезон/пресет/scale/лимит, 0 при
  `econom`, шапочки), `render/hud-format.test.ts` (таймер, броня, жизни,
  масса, режимы) и `game/world-visual.test.ts` (геттеры `World`: босс,
  телеграф, afterimage, пулы луж/снарядов/змеёнышей/мин, события, сундук,
  охота, сжатие, радар, HUD и переиспользование буферов).
  Новые 40 тестов 4C1: `tests/save/storage.test.ts` (дефолт, roundtrip,
  `null`/битый JSON/не-объект, неверные типы, клампы, неизвестные скины,
  миграция v0 → v1, будущая версия), `local-store.test.ts` (работа без
  `localStorage`, ключ, битые данные, `SecurityError`/`QuotaExceeded`,
  `clearSave`), `skins.test.ts` (11 скинов, цены рангов, покупка, повторная
  покупка, нехватка монет, выбор только открытого, еда), `layers.test.ts`
  (`localStorage` только в адаптере, `src/game` не импортирует UI) и
  `game/upgrades.test.ts` (цены, чистота `buy`, эффекты, применение длины/
  скорости/магнита/длительности/щита, респавн, `stateHash` нулевых
  апгрейдов, смена еды).
  Новые 59 тестов 4C2: `tests/game/signals.test.ts` (18: буфер, порядок,
  ёмкость/переполнение, все точки эмиссии `World`, неизменность `stateHash`),
  `tests/audio/synth.test.ts` (15: таблица `SIGNAL_SOUND`, ленивый контекст,
  no-op без контекста, клампы, mute/master gain, лимит 12 голосов, составы
  звуков, `dispose`), `tests/audio/haptics.test.ts` (8: паттерны, включение,
  инъекция, исключения, no-op), `tests/save/settings.test.ts` (5: чистота и
  клампы), `tests/ui/splash-state.test.ts` (12: шаги, прогресс, ready,
  canSkip, finish, hard timeout, клампы опций) и тест `setPreset` в
  `tests/render/quality.test.ts` (+1).
  Исправления 4fix добавили 15 тестов: `render/seasonal-scene.test.ts` (10:
  Санта в интервале 18–25 с, 3–5 подарков и исчезновение, весенние коробки,
  Econom/scale<0.85, zero-GC, спрайты атласа), `game/world-determinism.test.ts`
  (+4: `startLength`/`speedScale`/`magnetScale`/`effectScale`, рантайм
  `applyUpgradeEffects`, флаги Титана) и `audio/synth.test.ts` (+1: линейная
  локальная громкость и mute).
  Новые 21 тест 5А: `tests/save/progress.test.ts` (7: `recordRun` для
  classic/treasure/campaign, рекорды/статистика/монеты, идемпотентность того
  же `runId` и после reload, новый `runId`, клампы, `creatorStats`),
  `tests/save/session.test.ts` (7: сигнал `coin` → +1, троттлинг ≤2 записей/с,
  `tick`/`flush`, накопление сигналов забега, finishRun один раз, reload без
  повтора, `commit` покупки), `tests/game/young-collision.test.ts` (2:
  змеёныш ловится по новой `BodyGrid` шага, вне тела — жив),
  `tests/render/seasonal-scene.test.ts` (+3: `boxes=now` в первом кадре,
  отключение при econom/scale<0.85, `SeasonalAmbient` boxesNow),
  `tests/save/storage.test.ts` (+1: миграция v1 → v2) и
  `tests/save/local-store.test.ts` (+1: чтение v1 из localStorage → v2).
  Новые 32 теста 5Б: `tests/input/pointer-router.test.ts` (15: джойстик,
  dead zone, второй палец/кнопка BOOST, UI-указатели, follow-тап/ведение/
  отпускание/сохранение курса/индикатор, cancel/blur/повтор pointerId, смена
  режима, mouse-ввод ПК, двойной тап), `tests/input/touch.test.ts` (5:
  DOM-адаптер — фильтрация pointerType, capture, BOOST, cancel, UI-роль, blur, reset),
  `tests/save/settings.test.ts` (+3: controlMode default/миграция/кламп),
  `tests/ui/menu-state.test.ts` (3: вкладки меню), `tests/ui/pause-state.test.ts`
  (4: экраны и автопауза), `tests/ui/updates.test.ts` (2: статус-заглушка OTA),
  `tests/ui/pause-overlay.test.ts` (3: тап по фону паузы вызывает `onResume`,
  клик по панели — нет).
- **Unit-тесты 6Б (69 в 6 файлах `tests/updater/*`)**: `semver` (8:
  разбор/prerelease/build/сравнение/ошибки), `manifest` (6: валидный,
  нет `url`, `http://`/относительный url, не-объект, неверные типы),
  `state` (7: переходы машины состояний, «Позже», запрещённые переходы),
  `service` (22: `check` available/none/blocked/offline/invalid/timeout с
  коротким таймаутом, `downloadAndApply` с прогрессом/ошибками,
  `listBundles`/`rollbackPrevious`/`resetToBuiltin`, `notifyAppReady` ровно
  один раз на native и no-op в браузере), `native` (6: инъекция загрузчика,
  `addListener('download')` и снятие слушателя, ошибки, модульные обёртки),
  `ui` (20: `UpdatesController`, debug-хуки, состояния слотов меню/настроек,
  браузерная пометка/disabled, откат/reset, destroy).
- **E2E 5В-1/6Б**: `npm run e2e` — 9 сценариев, 164 проверки, exit 0, отчёты
  `reports/stage5c/e2e.json` и `reports/stage5c/E2E-REPORT.md`; сценарий
  `09-updates` (45 проверок) блокирует `*lbb4000-dotcom.github.io*` через
  `Network.setBlockedURLs`, журнал `__e2eFetches` подтверждает ровно 3 запроса
  `manifest.json`, плашка снимается в `reports/stage6b/update-banner.png`
  (390×844); запускается после `npm run build` (или собирает `dist/` сам).
  Сценарии с синхронным драйвером стартуют с замороженным rAF
  (`freeze()`/`unfreeze()`), Blitz использует e2e-флаг `setPlayerInvulnerable`.
- **Стресс 5В-2**: `npm run e2e:stress` — 20/20 проверок, exit 0 (внешний
  `github.io` блокируется для изоляции от CORS/сети), отчёты
  `reports/stage5c2/stress.json`, `STRESS-REPORT.md`, `stress.png`; фактические
  числа — в разделе «Что готово на этапе 5В-2» и в отчёте.
- `world.step` в unit-тестах проверяется на отсутствие NaN/Infinity, живость
  акторов и переполнение пулов; замер времени вынесен в `tests/game/game.bench.ts`
  (включая сценарий с Титаном) и `tests/core/bench.perf.test.ts` и не влияет на
  `npm run test:run`.
- `npm run bench` отдельно печатает мс/шаг ядра, `world.step` и `world.step`
  с боссом.

## Ограничения после этапа 5В-2 (остаётся этап 6)

- **5В-1 сделано**: Chrome CDP E2E (мультитач, «тык и полёт», меню/вкладка
  Создателя, пауза/рестарт/автопауза, экономика/гараж, Classic/Blitz/Campaign,
  ландшафт, splash), отладочный API только при `?e2e=1` — см.
  `docs/e2e-api.md` и `reports/stage5c/E2E-REPORT.md`.
- **5В-2 сделано**: стресс `Emulation.setCPUThrottlingRate: 4`, 16 ботов +
  500+ лута (700) + босс/эффекты, среднее/p95/p99/max время кадра, подтверждение
  Auto-FPS (`renderScale 1.0→0.85→0.72`), проверка heap/объектов и пулов —
  см. `reports/stage5c2/STRESS-REPORT.md` и `docs/e2e-api.md`.
- Отдельно остаётся счётчик комбо для готового звука `combo` (хук
  `AudioEngine.play('combo', { value })` уже есть).
- **6А сделано**: Capacitor 7 Android-проект, Android-иконки с safe-padding,
  `INTERNET`, кнопка «Назад» (`@capacitor/app`), нативный Haptics
  (`@capacitor/haptics`), конфиг `CapacitorUpdater.autoUpdate=false` — см.
  `docs/android-api.md`. Локальный APK на JDK 11/без Android SDK не собран.
- **6Б сделано**: OTA-модуль `src/updater/**` (SemVer, манифест с `url`,
  сервис с таймаутом 3.5 с, адаптер `@capgo/capacitor-updater`, откат/сброс),
  UI в меню и настройках, `notifyAppReady()` и тихая проверка, E2E
  `09-updates` — см. `docs/updater-api.md`.
- **6В остаётся**: GitHub Actions (`.github/workflows/release.yml`), публикация
  `manifest.json` + `dist.zip` на GitHub Pages, облачная сборка APK,
  Release Gate и пуш в `lbb4000-dotcom/snake-arena`.
- Вкладка «Создатель проекта» использует `emblem-512.webp` (отдельного фото
  `artem-kuzmin.*` в ассетах нет); статистика живая из `creatorStats`.
- `?ui=menu|creator` показывают демонстрационное сохранение
  `createMenuShowcaseSave()` без записи в `localStorage`; `?touch=...`
  переопределяет `controlMode` только в памяти. Обычный запуск пишет
  сохранение как раньше (монеты/покупки/настройки).
- В режиме follow камера жёстко центрируется на голове (без сглаженного
  лага); в joystick камера следует плавно. Чувствительность джойстика не
  настраивается (dead zone 6 px, радиус 56 px).
- Настройки качества применяются в рантайме через `renderer.setPreset` и
  `loop.setPreset`; `?quality=` по-прежнему перекрывает сохранённый пресет
  только при старте.
- Звук не панорамируется по `x, y` сигналов; громкость/вибро — глобальные.
- `?ui=settings` — демо-витрина: мир заморожен, изменения не пишутся в
  `localStorage`.
- Auto-FPS управляет `renderScale`, лимитами частиц/шлейфа и числом сезонных
  частиц (0 при `econom` или `renderScale < 0.85`); тряски камеры нет.
  `eagleEye` отдаляет камеру, `lootRadar` включает стрелки радара и учёт куч.
- Санта/подарки и весенние коробки — визуальный хук без игровой логики и
  наград: подарки и коробки не спавнят лут и не меняют баланс; выбор сезона
  по-прежнему только конфиг/query/OTA.
- Единственные дуги в кадре — граница арены (2 в `renderer.ts`), кольцо
  сундука и кромка сжатия (`arena-fx.ts`), круг/сектор/маркеры мини-карты
  (`minimap.ts`). Для сотен объектов по-прежнему только `drawImage`.
- Демо-сцены замораживают `world.step` после подготовки; это режим
  скриншотов/отладки, а не игровой режим.
- `Actor.skinId` по-прежнему 0; рендерер берёт скин игрока из query/сохранения
  и детерминированные скины ботов по id.
- В обычном запуске монеты из лута начисляются в `save.coins` по сигналу
  `coin` (+1 за монету) и тратятся в гараже; `runId`/`lastRunId` защищают
  рекорды/статистику/кампанию/награды от повтора. В `?ui=garage`/`?ui=settings`
  остаётся демо-кошелёк showcase без записи в `localStorage`.
- Меню/пауза/рестарт реализованы в 5Б: «Заново» завершает активный забег один
  раз и начинает новый `runId` на свежем `World`; classic-забег по-прежнему
  завершается по смерти игрока (респавн начинает новый `runId`), а
  `pagehide`/`destroy()` фиксируют активный забег и делают flush.
- Смена набора еды сразу перерисовывает все кристаллы новым набором; `LootPool.foodSet`
  влияет на варианты новых предметов.
- `?ui=garage` — демо-витрина для скриншота: мир заморожен, покупки не
  пишутся в `localStorage`.
- `segmentCount` ядра ограничен 512; рендерер использует собственный LOD
  не более 256 сегментов с учётом толщины и `renderScale`.
- `maxPathPoints` фиксируется в конструкторе `Snake`; `reset()` переиспользует буфер.
- `BodyGrid` вставляет все точки тела по расстоянию (сегменты + хвост), при
  достижении `maxPoints` вставка молча прекращается.
- `levelCoins` — награда за текущий уровень (0/100); при победе над боссом
  кампании она начисляется в `save.coins` через `recordRun(coinsEarned)`,
  лут-монеты зачисляются отдельно по сигналам `coin` и в `campaignCoins`
  по-прежнему не входят.
- Смена уровня в кампании переиспользует предсозданных акторов и боссов,
  поэтому `world.actors` (геттер) меняет длину на сирене и при переходе уровня;
  внешние ссылки на массивы акторов сохранять не следует.
