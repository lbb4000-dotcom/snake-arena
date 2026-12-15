# E2E API этапа 5В-1 — CDP-харнесс, отладочный API и функциональные сценарии

Этап 5В-1 добавляет сквозной E2E-прогон в headless Google Chrome через
Chrome DevTools Protocol (CDP) без внешних зависимостей: только встроенные
модули Node 22 (`fetch`, глобальный `WebSocket`, `node:child_process`,
`node:fs`, `node:net`). В прогон входят функциональные сценарии 1–8 из ТЗ
5В-1: загрузка/splash, вкладка Создателя, мультитач джойстик+BOOST,
«тык и полёт», пауза/рестарт/автопауза, экономика и покупки, режимы
Classic/Blitz/Campaign, ландшафт и скриншоты. Стресс CPU 4x и проверка
утечек памяти в 5В-1 не входят и отложены на 5В-2.

## Файлы

| Файл | Назначение |
| --- | --- |
| `src/render/app.ts` | отладочный API `window.__snakeArenaDebug` (только при `?e2e=1`), типы `SnakeArenaDebug`/`DebugState`, хук `updateSimulation` для `advance` |
| `scripts/e2e-cdp.mjs` | харнесс: сборка при необходимости, `vite preview`, Chrome, CDP-клиент на `WebSocket`, сценарии, отчёты, очистка |
| `package.json` | скрипт `npm run e2e` → `node scripts/e2e-cdp.mjs` |
| `reports/stage5c/e2e.json` | машиночитаемые результаты: окружение, сценарии, проверки, метрики, скриншоты, ошибки |
| `reports/stage5c/E2E-REPORT.md` | человекочитаемый отчёт: таблица сценариев, фактические значения, время, проверки, скриншоты |
| `reports/stage5c/*.png` | `menu-portrait.png`, `creator-portrait.png`, `game-landscape-touch.png`; при падении — `fail-<id>.png` |

## Запуск

```bash
npm run e2e
```

Последовательность:

1. **Сборка при необходимости.** Если `dist/index.html` отсутствует или
   старше `src/`, `index.html`, `package.json`, `vite.config.ts`, харнесс
   запускает `npm run build`. Свежий `dist/` не пересобирается
   (`E2E_SKIP_BUILD=1` отключает проверку и сборку).
2. **Preview.** Запускается `vite preview --port 4173 --strictPort --host 127.0.0.1`.
   Если порт 4173 занят другим процессом (например, preview другого клона),
   харнесс не трогает чужой процесс и пробует следующие свободные порты
   (4174…4182). Готовность проверяется по содержимому: HTML должен содержать
   актуальный JS-ассет из `dist/index.html`. `E2E_PORT=<port>` фиксирует порт
   явно (без fallback).
3. **Chrome.** `google-chrome` (или `CHROME_PATH`) запускается с
   `--headless=new --disable-gpu --remote-debugging-port=9222
   --user-data-dir=<tmp> --hide-scrollbars --window-size=390,844
   --no-first-run --disable-extensions --mute-audio --remote-allow-origins=*`.
   При занятом 9222 выбирается следующий свободный CDP-порт. Временный
   профиль создаётся через `mkdtemp` в `os.tmpdir()`.
4. **CDP.** Страница берётся из `GET /json/list` (`type: "page"`),
   подключение — по её `webSocketDebuggerUrl`. Включаются `Page.enable`,
   `Runtime.enable`, `Log.enable`; перехватываются `Runtime.exceptionThrown`,
   `Log.entryAdded` (уровень `error`) и `Runtime.consoleAPICalled` (`error`).
   Дополнительно через `Page.addScriptToEvaluateOnNewDocument` ставится
   слушатель `window.__e2eErrors` (`error`, `unhandledrejection`) и очистка
   `localStorage` для служебного параметра `e2eClear=1` (используется
   харнессом для чистого старта сценария до загрузки модуля приложения).
5. **Эмуляция.** На каждый сценарий:
   `Emulation.setDeviceMetricsOverride` (`390×844` или `844×390`,
   `deviceScaleFactor: 2`, `mobile: true`, ориентация) и
   `Emulation.setTouchEmulationEnabled` (`enabled: true`, `maxTouchPoints: 5`).
6. **Сценарии** выполняются последовательно; после каждого проверяются
   ошибки страницы/консоли, накопленные за сценарий. При падении сценария
   снимается `reports/stage5c/fail-<id>.png`, ошибка попадает в отчёт,
   остальные сценарии продолжают выполняться, итоговый exit code — `1`.
7. **Отчёты** `reports/stage5c/e2e.json` и `reports/stage5c/E2E-REPORT.md`
   пишутся всегда (включая фатальные ошибки инфраструктуры).
8. **Очистка.** Chrome и preview запускаются в отдельных процессах
   (`detached: true`) и завершаются строго по сохранённым PID (сигнал всей
   группе процесса, затем `SIGKILL` при необходимости; никаких `pkill`/поиска
   по шаблону командной строки). Временный профиль удаляется
   (`rmSync` с повторами). При успешном и неуспешном завершении временных
   профилей и процессов не остаётся.

Переменные окружения харнесса:

| Переменная | Действие |
| --- | --- |
| `E2E_PORT` | фиксированный порт preview (без fallback) |
| `E2E_SKIP_BUILD=1` | не проверять свежесть `dist/` и не собирать |
| `E2E_ONLY=01-loading,04-follow` | запустить только перечисленные id сценариев (отладка; отчёт будет только по ним) |
| `CHROME_PATH` | путь к бинарю Chrome (по умолчанию `google-chrome`) |

Коды выхода: `0` — все сценарии пройдены и ошибок страницы нет; `1` —
есть проваленный сценарий, ошибки страницы/консоли или фатальная ошибка
инфраструктуры.

## Отладочный API `window.__snakeArenaDebug`

Выставляется **только** при `?e2e=1` (без параметра `window.__snakeArenaDebug`
не определён; это проверяется сценарием 01). Игровая логика и баланс не
меняются: API только читает состояние и вызывает те же функции приложения,
что и штатный цикл/UI. Типы объявлены в `src/render/app.ts`
(`DebugState`, `SnakeArenaDebug` и др.).

| Метод | Назначение |
| --- | --- |
| `state()` | снимок состояния приложения (см. ниже); `save` — глубокая копия (`cloneSave`) |
| `advance(seconds)` | синхронно прокручивает `world.step(1/60)` `round(seconds*60)` раз через тот же `updateSimulation`, что и `GameLoop.update`: `touchInput.update`, `session.tick`, проверка frozen/экрана/оверлеев, `updateRunLifecycle`, `setPlayerSteer/Boost`, `world.step`, `signals.drain(onSignal)`, `updateRunLifecycle`, `session.tick`; без рендера. Возвращает число выполненных шагов. Если экран не `playing` или открыт гараж/настройки, ведёт себя как цикл (мир не шагает, сигналы очищаются) |
| `spawnCoinsAhead(count, distanceStep = 0.5)` | тестовый хук экономики: очищает пул лута (чтобы ёмкость 900 вместила `count`), затем раскладывает монеты по прямой впереди игрока от 24 px с шагом `distanceStep` (по умолчанию 0.5 px, пока точка внутри арены с отступом 16 px). Возвращает фактически созданное число монет. Сбор идёт обычным движением и реальными сигналами `coin` (по +1 монете) |
| `spawnCrystalsAhead(count, distanceStep = 0.5)` | дополнительный тестовый хук для сценария кампании: то же самое для кристаллов массы 4 (рост массы +20 px за кристалл, реальные сигналы `crystal`); возвращает число созданных кристаллов |
| `setTouchMode('joystick' \| 'follow')` | переключает режим управления через `setControlMode` + `SaveSession.commit` (как настройка в UI; сохраняется в `localStorage`) |
| `openTab('game' \| 'garage' \| 'settings' \| 'creator')` | переключает вкладку меню (вне меню — только если экран `menu`); `garage`/`settings` дополнительно открывают соответствующий оверлей |
| `openPause()` | вызывает `pauseGame()` (если экран `playing`); возвращает `pause.isOpen` |
| `openGarage()` | открывает `GarageOverlay`; возвращает `garage.isOpen` |

Снимок `state()`:

| Поле | Содержимое |
| --- | --- |
| `mode` | `classic \| treasure \| campaign` |
| `paused` | `screen.paused` |
| `phase` | `menu \| game \| pause` (из `ScreenState`) |
| `tab` | активная вкладка меню (`MenuOverlay.activeTab`) |
| `touchMode` | текущий `ControlMode` (`joystick \| follow`) |
| `player` | `{ x, y, angle, length, score }` игрока |
| `boostActive` | активен ли ввод буста сейчас (`router.boost \|\| basicInput.boost` при разрешённом вводе) |
| `steer` | `router.steering` (в `follow` остаётся `true` после отпускания, пока задан курс) |
| `steerAngle` | текущий угол `router.resolveAngle(player.angle)` или `null`, если управление не задано (доп. поле) |
| `coins` | `session.data.coins` |
| `save` | глубокая копия `SaveData` |
| `runId` | id активного забега или `null` |
| `renderScale` | текущий `governor.renderScale` |
| `autoFps` | `{ qualityIndex, renderScale, averageFrameMs, sampleElapsedMs }` |
| `frameStats` | `window.__snakeArenaStats` (`{ averageFrameMs, fps, measuredFrames, renderScale }`) или `null` до завершения замера |
| `menuOpen`, `garageOpen`, `settingsOpen`, `creatorOpen` | состояние оверлеев/вкладки Создателя (`menuOpen && tab === 'creator'`) |
| `updateSlot` | `{ present, visible, buttonText, status, version }` по видимому (или первому) `.updates-slot` |
| `worldTime` | `world.time` |
| `timeLeft`, `finished`, `result` | таймер/финиш/итог Blitz (`TreasureResult`) |
| `campaign` | `{ active, level, phase, mass, targetMass, lives, boss: { kind, armor, maxArmor, defeated, x, y } \| null, complete, levelCoins }` |
| `coinsCollected`, `crystalsCollected` | счётчики реальных сигналов `coin`/`crystal` с момента загрузки страницы (доп. поля для сверки экономики) |
| `activePointers`, `joystick`, `followIndicator`, `boostInput`, `pauseOpen` | отладочные снимки ввода и паузы (доп. поля) |

## CDP-касания и Pointer Events

- Касания отправляются через `Input.dispatchTouchEvent`: `touchStart` — только
  новая точка (`id` увеличивается), `touchMove` — перемещаемая точка,
  `touchEnd` — отпускаемая точка, `touchCancel` — пустой `touchPoints`
  (CDP требует, чтобы у `touchCancel` не было точек, и отменяет все активные
  касания).
- Сценарий 03 проверяет по журналу `pointerdown` (capture-слушатель на
  `window`), что касание поля и касание кнопки BOOST получили разные
  `pointerId` и `pointerType: 'touch'`; аналогично сценарий 04.
- Отмена только одного `pointerId` проверяется в сценарии 04: при реальном
  удерживаемом указателе джойстика на кнопке BOOST диспатчится синтетический
  `PointerEvent('pointercancel', { pointerId })` — обработчик `TouchInput`
  снимает только boost-запись, курс и указатель управления остаются.
- В сценарии 03 нажатие кнопки паузы вторым пальцем во время удержания
  джойстика проверяет, что курс не меняется; отпускание/отмена UI-указателя
  (`pointercancel`) также не меняет курс. Обычный одиночный тап по кнопке
  паузы (уже без удержания джойстика) открывает оверлей «ПАУЗА» и штатно
  сбрасывает ввод.
- Автопауза по `visibilitychange` эмулируется подменой
  `document.visibilityState` на `hidden` и обратно с диспатчем события
  (отдельной стабильной CDP-команды видимости нет); `GameLoop` и приложение
  реагируют на событие штатно.

## Сценарии

Все сценарии выполняются в портрете `390×844` (DPR 2, mobile, touch), кроме
ландшафтной части сценария 08 (`844×390`). Базовый URL —
`/?skipSplash=1&e2e=1` (плюс служебный `e2eClear=1` для чистого сохранения).

| № | Сценарий | Что проверяется |
| --- | --- | --- |
| 01 | Загрузка и splash | `?skipSplash=1&e2e=1`: меню открыто, вкладка «Игра» по умолчанию, карточки Classic/Blitz/Campaign, оверлея splash нет; API `state()` содержит все поля, `save` — копия; `openTab`/`setTouchMode`/`openGarage` работают; обычный запуск `?e2e=1`: splash показан и закрывается ≤ 3000 мс, после него меню на вкладке «Игра»; запуск без `?e2e=1`: `window.__snakeArenaDebug === undefined` |
| 02 | Вкладка «Создатель проекта» | вкладка «Игра» выбрана и доступна сразу; переключение на «Создателя»; `emblem-512.webp` загружен (`naturalWidth = 512`); подпись «Руководитель и создатель проекта — Артём Кузьмин», бейдж Creator Edition; 10 живых статистик совпадают с `save`; прогресс кампании; OTA-слот и кнопка-заглушка «Проверить обновления» в меню и в настройках (статус без сети); возврат на «Игру»; скриншот `creator-portrait.png` |
| 03 | Мультитач джойстик+BOOST | Classic; touch1 в поле → джойстик под пальцем, move → курс по вектору, кламп стика радиусом 56; touch2 на BOOST → `boostActive=true`, курс/origin не меняются, разные `pointerId`; движение и отпускание BOOST → `boostActive=false`, touch1 активен и курс сохранён; второй палец в HUD-зоне поля даёт буст и не меняет курс; нажатие/отмена UI-указателя кнопки паузы не меняет курс и не ставит паузу; `touchCancel` очищает касания; обычный тап паузы открывает «ПАУЗА» и сбрасывает ввод; после resume новый джойстик, release touch1 → управление снято, нет поворота в угол экрана (heading drift < 0.03 рад) |
| 04 | «Тык и полёт» | переключение режима из паузы (сохраняется в `save.settings.controlMode`); тап в точке → `steerAngle ≈ atan2(y-cy, x-cx)` от центра экрана; второй палец BOOST не меняет курс, разные `pointerId`; отпускание BOOST и пальца сохраняет курс; индикатор: старт `0.35`, через `0.25 с` остаток `0.1` и активен, через `0.36 с` погас, курс сохранён; повторный тап меняет курс; `pointercancel` BOOST-указателя снимает только его роль (`activePointers 2→1`, `boostActive=false`, steer и курс живы); после отпусканий курс сохраняется |
| 05 | Пауза, рестарт, автопауза | кнопка паузы → оверлей «ПАУЗА», `worldTime` и позиция за 0.3 с не меняются; «Продолжить» → мир движется; сбор 30 монет через сигналы; «Заново» → новый `runId`, `lastRunId` = старый, `stats.runs` +1, монеты не удваиваются (нет монет без сигнала); `visibilitychange(hidden)` → автопауза, `worldTime` не меняется; после visible игра остаётся на паузе; «Продолжить» → цикл снова идёт |
| 06 | Экономика и гараж | `spawnCoinsAhead(700)` → все 700 собраны движением, `save.coins` вырос ровно на 700 (сверка с сигналами); гараж из паузы: кнопка «Стартовая длина» 100 и скин `common-ember` 300; покупки: списано 400, уровень `startLength = 1`, скин в `unlockedSkins`, DOM обновился, баланс 300; запись в `localStorage`; reload → баланс/апгрейд/скин и шапка меню сохранились; после reload новый забег, два последовательных «Заново» → новые `runId`, `stats.runs` +1 за рестарт, монеты/награды не удваиваются |
| 07 | Режимы Classic/Blitz/Campaign | Blitz: таймер `~179.9` и убывает, `advance` на ~181 с (с удержанием змейки в центре и подбором монет при нуле очков) → `finished`, `timeLeft=0`, `result.score > 0`, `best.blitzScore = result.score`, `stats.runs` +1, `lastRunId` записан, runId сброшен; дополнительный `advance(2)` не меняет запись; «Заново» в Blitz → новый забег, таймер снова ~180, статистика не растёт. Campaign: старт уровня 1 (collect, цель 400, 3 жизни); 10 кристаллов через `spawnCrystalsAhead` → масса 440, фаза `siren`; через 2 с — `boss` (`iron-ram`, armor 3); рестарт в бою → collect уровня 1, `stats.runs` +1, наград без сигналов нет; повторный выход на босса; увод змейки от босса к стене → 3 смерти → `defeat`, `lives=0`, `runId=null`, `lastRunId` записан, `stats.runs` +1, наград без сигналов нет; рестарт после поражения → collect уровня 1, `stats.runs` не меняется, новых наград нет. Classic: старт, сбор монет, «Заново» → новый `runId`, `stats.runs` +1, монеты не удваиваются |
| 08 | Ландшафт и скриншоты | портрет `390×844`: меню на вкладке «Игра», нет горизонтального скролла (`scrollWidth <= innerWidth` у html/body/#app), скриншот `menu-portrait.png`; ландшафт `844×390`: меню и игра без горизонтального скролла; Classic; BOOST (104×104, справа внизу) и пауза (48×48) видны в пределах экрана; джойстик активен в поле; скриншот `game-landscape-touch.png` с активным джойстиком; после отпускания управление снято |

Скриншоты снимаются `Page.captureScreenshot` с `clip: { x: 0, y: 0, width,
height, scale: 0.5 }` при `deviceScaleFactor: 2`, поэтому PNG получаются в
CSS-пикселях: портрет `390×844`, ландшафт `844×390`.

## Ограничения и отложенное

- **5В-2 (не входит в этот прогон):** стресс `Emulation.setCPUThrottlingRate: 4`,
  16 ботов + 500+ лута + эффекты, замеры среднего/p95 кадра, подтверждение
  срабатывания Auto-FPS (`renderScale 1.0→0.85/0.72`), проверка отсутствия
  утечек памяти (heap/объекты). В 5В-1 проверяются только функциональные
  сценарии; `state().autoFps`/`frameStats` уже доступны для будущих замеров.
- `Input.dispatchTouchEvent` с `touchCancel` всегда отменяет все касания;
  отмена одного `pointerId` проверяется синтетическим `PointerEvent`.
- `Emulation.setDeviceMetricsOverride`/`touch` не эмулируют реальные
  safe-area вырезы (`env(safe-area-inset-*)` равны 0); вёрстка проверяется на
  размерах 390×844 и 844×390 без вырезов.
- `spawnCoinsAhead`/`spawnCrystalsAhead` — тестовые хуки только под
  `?e2e=1`: они очищают пул лута перед раскладкой, чтобы вместить `count`
  предметов; начисление монет и рост массы идут штатными сигналами и
  реальным движением змейки, баланс игры не изменён.
- Для Blitz и смерти в кампании используется синхронный драйвер внутри
  страницы (синтетические `PointerEvent` + `advance` чанками в одном
  `Runtime.evaluate`, без перемешивания с `requestAnimationFrame`) — это
  делает исход детерминированным по сиду; в сценариях 03/04/08 касания идут
  реальными `Input.dispatchTouchEvent`.
- В кампании сценарий проверяет поражение (`defeat`) и рестарты без двойных
  наград; победа над боссом и начисление +100 за уровень покрыты unit-тестами
  `recordRun`/`Session` (идемпотентность по `runId`), в E2E-сценарий 07 не
  входит.
- OTA-логики нет: слот «Обновления» — заглушка без сети (этап 6).

## Тесты

- Unit-тесты не менялись: **471 тест в 55 файлах** (`npm run test:run` после
  `npm run build` — 471 passed; без `dist/` 3 dist-теста пропускаются).
- E2E: **8 сценариев, 115 проверок** (`npm run e2e`), фактические значения и
  время — в `reports/stage5c/E2E-REPORT.md` и `reports/stage5c/e2e.json`.
