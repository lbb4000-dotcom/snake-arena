# E2E API этапов 5В-1/5В-2/6Б — CDP-харнесс, отладочный API, сценарии и стресс

Этап 6Б добавляет сценарий `09-updates` (OTA-UI: тихая проверка manifest.json
при заблокированном `lbb4000-dotcom.github.io`, плашка «Доступна версия
1.1.0», прогресс, настройки с версией/списком пакетов/откатом, debug-хуки
`__snakeArenaDebug.updates`, скриншот `reports/stage6b/update-banner.png`).

Этап 5В-1 добавляет сквозной E2E-прогон в headless Google Chrome через
Chrome DevTools Protocol (CDP) без внешних зависимостей: только встроенные
модули Node 22 (`fetch`, глобальный `WebSocket`, `node:child_process`,
`node:fs`, `node:net`). В прогон входят функциональные сценарии 1–8 из ТЗ
5В-1: загрузка/splash, вкладка Создателя, мультитач джойстик+BOOST,
«тык и полёт», пауза/рестарт/автопауза, экономика и покупки, режимы
Classic/Blitz/Campaign, ландшафт и скриншоты. Этап 5В-2 добавляет отдельный
стресс-харнесс `scripts/stress-cdp.mjs` (`npm run e2e:stress`): CPU 4x,
16 акторов + 700 лута + босс/эффекты, замер rAF-кадров и renderScale,
проверка кучи/объектов и стабильности пулов.

## Файлы

| Файл | Назначение |
| --- | --- |
| `src/render/app.ts` | отладочный API `window.__snakeArenaDebug` (только при `?e2e=1`), типы `SnakeArenaDebug`/`DebugState`/`DebugStressState`/`DebugUpdatesApi`, хук `updateSimulation` для `advance`, режим `?stress=1`, вызов `notifyAppReady()` и тихая проверка OTA после первого кадра |
| `src/ui/updates.ts` | `UpdatesController`/`UpdatesSlot` (меню и настройки), `UpdatesDebugSnapshot` для `__snakeArenaDebug.updates` |
| `scripts/e2e-cdp.mjs` | харнесс 5В-1/6Б: сборка при необходимости, `vite preview`, Chrome, CDP-клиент на `WebSocket`, `Network.setBlockedURLs` для `*lbb4000-dotcom.github.io*`, журнал `window.__e2eFetches`, сценарии 01–09, отчёты, очистка |
| `scripts/stress-cdp.mjs` | харнесс 5В-2: сборка (`npm run build`), `vite preview :4176 --strictPort`, Chrome, блокировка `*lbb4000-dotcom.github.io*` для изоляции от внешней сети, CPU 4x, in-page rAF-сборщик и sendBeacon-телеметрия, CDP-метрики памяти до/после, скриншот, отчёты, очистка |
| `package.json` | скрипты `npm run e2e` → `node scripts/e2e-cdp.mjs`, `npm run e2e:stress` → `node scripts/stress-cdp.mjs` |
| `reports/stage5c/e2e.json` | машиночитаемые результаты: окружение, сценарии, проверки, метрики, скриншоты, ошибки |
| `reports/stage5c/E2E-REPORT.md` | человекочитаемый отчёт: таблица сценариев, фактические значения, время, проверки, скриншоты |
| `reports/stage5c/*.png` | `menu-portrait.png`, `creator-portrait.png`, `game-landscape-touch.png`; при падении — `fail-<id>.png` |
| `reports/stage6b/update-banner.png` | скриншот сценария 09: плашка «Доступна версия 1.1.0 — changelog» с «Обновить»/«Позже» (390×844) |
| `reports/stage5c2/stress.json` | машиночитаемые результаты стресса: окружение, сцена, кадры, Auto-FPS, память, сущности, проверки, ошибки |
| `reports/stage5c2/STRESS-REPORT.md` | человекочитаемый стресс-отчёт: фактические числа, таблицы, ограничения |
| `reports/stage5c2/stress.png` | скриншот стресс-сцены 390×844 (Pillow > 20 цветов) |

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
   `Runtime.enable`, `Log.enable`, `Network.enable`; перехватываются
   `Runtime.exceptionThrown`, `Log.entryAdded` (уровень `error`) и
   `Runtime.consoleAPICalled` (`error`). Внешняя сеть изолирована:
   `Network.setBlockedURLs({ urls: ['*lbb4000-dotcom.github.io*'] })` (также и в
   `stress-cdp.mjs`). Через `Page.addScriptToEvaluateOnNewDocument` ставятся
   слушатель `window.__e2eErrors` (`error`, `unhandledrejection`), журнал
   `window.__e2eFetches` (тонкая обёртка над `fetch`: записывает URL до вызова
   оригинала; приложение использует её только для единственного запроса
   manifest.json) и очистка `localStorage` для служебного параметра
   `e2eClear=1` (используется харнессом для чистого старта сценария до загрузки
   модуля приложения).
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
| `stress()` | снимок стресс-сцены: `enabled`, `worldTime`, `renderScale`, `averageFrameMs`, `sampleElapsedMs`, `actors`, `aliveActors`, `loot`, `lootCapacity`, `lootTarget`, `bossKind`, `bossActive`, `bossArmor`, `bossLength`, `playerLength`, `playerX`, `playerY`, `playerAlive`, `playerShield`, `magnetActive`, `frenzyActive`, `boostActive` (только при `?e2e=1`) |
| `resetQuality()` | сбрасывает ступень `AutoFpsGovernor` в стартовую (1.0 для Auto); используется стресс-харнессом перед окном замера |
| `stopLoop()` | останавливает rAF-цикл `GameLoop` (диагностика/стресс: освобождает CDP после замера); игровой цикл после этого не возобновляется. Для временной остановки в E2E-сценариях используется `freeze()`/`unfreeze()` |
| `freeze()` | E2E: останавливает rAF-цикл `GameLoop` без разрушения приложения; синхронный `advance()` продолжает работать. Вызывается до touch-тапа по карточке режима, чтобы мир не шагал между меню и синхронным драйвером |
| `unfreeze()` | E2E: возобновляет rAF-цикл после `freeze()` (если приложение ещё не уничтожено). `GameLoop.start()` обнуляет accumulator/lastTime, поэтому догоняющих шагов после разморозки нет |
| `setPlayerInvulnerable(enabled)` | E2E-флаг: пока `enabled`, `updateSimulation` перед `world.step` держит `player.invulnUntil = world.time + 1`, поэтому игрок не погибает (в Blitz смерть сбрасывает счёт). При включении сохраняется прежний `invulnUntil`, при выключении он восстанавливается (NIT этапа 5; `src/render/debug-invuln.ts`, unit-тест `tests/render/debug-invuln.test.ts`). Доступно только при `?e2e=1`; обычная игра, баланс и `src/game/**` не меняются |
| `advance(seconds)` | синхронно прокручивает `world.step(1/60)` `round(seconds*60)` раз через тот же `updateSimulation`, что и `GameLoop.update`: `touchInput.update`, `session.tick`, проверка frozen/экрана/оверлеев, `updateRunLifecycle`, `setPlayerSteer/Boost`, `world.step`, `signals.drain(onSignal)`, `updateRunLifecycle`, `session.tick`; без рендера. Возвращает число выполненных шагов. Если экран не `playing` или открыт гараж/настройки, ведёт себя как цикл (мир не шагает, сигналы очищаются) |
| `spawnCoinsAhead(count, distanceStep = 0.5)` | тестовый хук экономики: очищает пул лута (чтобы ёмкость 900 вместила `count`), затем раскладывает монеты по прямой впереди игрока от 24 px с шагом `distanceStep` (по умолчанию 0.5 px, пока точка внутри арены с отступом 16 px). Возвращает фактически созданное число монет. Сбор идёт обычным движением и реальными сигналами `coin` (по +1 монете) |
| `spawnCrystalsAhead(count, distanceStep = 0.5)` | дополнительный тестовый хук для сценария кампании: то же самое для кристаллов массы 4 (рост массы +20 px за кристалл, реальные сигналы `crystal`); возвращает число созданных кристаллов |
| `killPlayer()` | E2E: завершает текущий забег смертью игрока (`world.killActor(player)`), возвращает `true`, если игрок был жив; только `?e2e=1` |
| `setTouchMode('joystick' \| 'follow')` | переключает режим управления через `setControlMode` + `SaveSession.commit` (как настройка в UI; сохраняется в `localStorage`) |
| `openTab('game' \| 'garage' \| 'settings' \| 'creator')` | переключает вкладку меню (вне меню — только если экран `menu`); `garage`/`settings` дополнительно открывают соответствующий оверлей |
| `openPause()` | вызывает `pauseGame()` (если экран `playing`); возвращает `pause.isOpen` |
| `openGarage()` | открывает `GarageOverlay`; возвращает `garage.isOpen` |
| `grantItem(key, count?)` | E2E/отладка 7В (`?e2e=1`): добавляет `count` (по умолчанию 1) копий предмета с каноническим ключом `item:rarity:level` в инвентарь и коммитит сохранение; возвращает `boolean` |
| `setChestSeed(seed?)` | E2E/отладка 7В (`?e2e=1`): сбрасывает RNG сундуков на `seed` (по умолчанию `E2E_CHEST_SEED = 20261216`); в обычной игре (`?e2e` не задан) сундуки по-прежнему используют время/случайность |
| `chestOutcome(kind, pity?, seed?)` | E2E/отладка 7В (`?e2e=1`): чистое предсказание дропа сундука (`common`/`golden`) при `pity` и `seed` без изменения сохранения: `{ kind, rarityIndex, rarity, rarityTitle, itemId, itemTitle, slotTitle, itemSymbol, itemKey, level, guaranteed, pityBefore, pityAfter, statSummary }`; `null` для неверного вида |
| `statSummary(itemId, rarityIndex, level)` | E2E/отладка 7В (`?e2e=1`): возвращает точную строку ТТХ `equipmentStatSummary(itemId, rarityIndex, level)` |
| `updates.simulate(manifest?)` | OTA debug-хук (6Б): показать состояние `available` без сети; принимает полный или частичный манифест (по умолчанию `version: '1.1.0'`, `url: DIST_ZIP_URL`), возвращает `boolean` |
| `updates.setStatus(kind, payload?)` | OTA debug-хук (6Б): принудительно выставить `idle/checking/none/offline/invalid/blocked/available/unsupported/error/downloading/applying` (для `downloading`/`applying` — объект с `version`/`percent`), возвращает `boolean` |
| `updates.status()` | снимок OTA-состояния: `{ kind, percent, version, changelog, reason, support, listStatus, bundles, actionMessage }` |
| `updates.check()` | запустить тихую проверку манифеста (тот же путь, что кнопка «Проверить обновления», без ожидания результата) |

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
| `timeLeft`, `finished`, `result` | таймер/финиш/итог Blitz (`TreasureResult`; 7В добавил `maxLevel, contracts, coins, xp, trophies`) |
| `campaign` | `{ active, level, phase, mass, targetMass, lives, boss: { kind, armor, maxArmor, defeated, x, y } \| null, complete, levelCoins }` |
| `coinsCollected`, `crystalsCollected` | счётчики реальных сигналов `coin`/`crystal` с момента загрузки страницы (доп. поля для сверки экономики) |
| `resultsOpen`, `defeatOpen` | открыт ли модальный экран итогов Blitz или поражения Кампании (`resultsOpen` — любой из двух, `defeatOpen` — именно поражение; доп. поля 7А) |
| `howToPlayOpen`, `headerInfoOpen`, `headerInfoSection`, `chestRevealOpen` | 7В: открыта ли памятка «Как играть», окно шапки (и его раздел `rank\|pilot\|stars\|coins`) и экран открытия сундука |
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
| 02 | Вкладка «Создатель проекта» | вкладка «Игра» выбрана и доступна сразу; переключение на «Создателя»; `emblem-512.webp` загружен (`naturalWidth = 512`); подпись «Руководитель и создатель проекта — Артём Кузьмин», бейдж Creator Edition; 10 живых статистик совпадают с `save`; прогресс кампании; OTA-слот и кнопка-заглушка «Проверить обновления» в меню и в настройках (статус без сети); возврат на «Игру»; скриншот `creator-portrait.png`; 7В: 4 кнопки кликабельной шапки (Звание/Пилот/Звёзды/Монеты) открывают подробные окна (7 званий и 6 наград Дороги, Пилот, звёзды/сундуки, баланс/цены) и закрываются ×/Esc; «? Как играть» из меню (8 блоков, прокрутка, закрытие) |
| 03 | Мультитач джойстик+BOOST | Classic; touch1 в поле → джойстик под пальцем, move → курс по вектору, кламп стика радиусом 56; touch2 на BOOST → `boostActive=true`, курс/origin не меняются, разные `pointerId`; движение и отпускание BOOST → `boostActive=false`, touch1 активен и курс сохранён; второй палец в HUD-зоне поля даёт буст и не меняет курс; нажатие/отмена UI-указателя кнопки паузы не меняет курс и не ставит паузу; `touchCancel` очищает касания; обычный тап паузы открывает «ПАУЗА» и сбрасывает ввод; после resume новый джойстик, release touch1 → управление снято, нет поворота в угол экрана (heading drift < 0.03 рад) |
| 04 | «Тык и полёт» | переключение режима из паузы (сохраняется в `save.settings.controlMode`); тап в точке → `steerAngle ≈ atan2(y-cy, x-cx)` от центра экрана; второй палец BOOST не меняет курс, разные `pointerId`; отпускание BOOST и пальца сохраняет курс; индикатор: старт `0.35`, через `0.25 с` остаток `0.1` и активен, через `0.36 с` погас, курс сохранён; повторный тап меняет курс; `pointercancel` BOOST-указателя снимает только его роль (`activePointers 2→1`, `boostActive=false`, steer и курс живы); после отпусканий курс сохраняется |
| 05 | Пауза, рестарт, автопауза | кнопка паузы → оверлей «ПАУЗА», `worldTime` и позиция за 0.3 с не меняются; точка (10,10) вне `.pause-panel` — фон оверлея; реальный touch-тап по фону → `phase=game`, `paused=false`, `pauseOpen=false`, оверлей скрыт, HUD-кнопки паузы/BOOST снова видимы, `worldTime` растёт (~0.3 с за 300 мс, замер `performance.now()`/`setTimeout` в странице); повторная пауза → «Продолжить» → мир движется; сбор 30 монет через сигналы синхронным `advance` при замороженном rAF (`freeze()`, затем `unfreeze()`); «Заново» → новый `runId`, `lastRunId` = старый, `stats.runs` +1, монеты не удваиваются (нет монет без сигнала); `visibilitychange(hidden)` → автопауза, `worldTime` не меняется; после visible игра остаётся на паузе; «Продолжить» → цикл снова идёт; 7В: «? Как играть» из паузы открывается поверх, не снимает паузу и закрывается обратно в паузу |
| 06 | Экономика и гараж | `spawnCoinsAhead(700)` → все 700 собраны движением, `save.coins` вырос ровно на 700 (сверка с сигналами); гараж из паузы: кнопка «Стартовая длина» 100 и скин `common-ember` 300; покупки: списано 400, уровень `startLength = 1`, скин в `unlockedSkins`, DOM обновился, баланс 300; запись в `localStorage`; reload → баланс/апгрейд/скин и шапка меню сохранились; после reload новый забег, два последовательных «Заново» → новые `runId`, `stats.runs` +1 за рестарт, монеты/награды не удваиваются; 7В: 500 монет реальными сигналами, детерминированный seed сундуков `20261216` (`setChestSeed`), ожидаемый дроп и точная строка `equipmentStatSummary` через `chestOutcome`/`statSummary`, Золотой сундук 320 (pity 0→1, экран открытия) и Обычный 120 (pity без изменений), Escape при открытом сундуке закрывает только ChestReveal (гараж открыт), `grantItem` +3 к фактическому счётчику, «Надеть», прокачка Ур. 1→2 за 60 с переносом equipped, слияние 3→1 «Обычный Ур. 2 → Редкий Ур. 2» с обновлением слота и карточек гаража (все проверки инвентаря — по дельте) |
| 07 | Режимы Classic/Blitz/Campaign | Режимы стартуют с замороженным rAF (`freeze()` до тапа по карточке). Blitz: проверка, что до драйвера `worldTime`/`timeLeft` не меняются; таймер `~180` и убывает на `advance(0.5)`; синхронный драйвер включает `setPlayerInvulnerable(true)`, подкладывает монеты по курсу и дожидается сигналов `coin` (счёт не зависит от случайной гибели/сбора), затем `advance` до ~181 с → `finished`, `timeLeft=0`, `result.score > 0`, собранные монеты > 0, `best.blitzScore = result.score`, `stats.runs` +1, `lastRunId` записан, runId сброшен; `setPlayerInvulnerable(false)`; дополнительный `advance(2)` не меняет запись; оверлей «ВРЕМЯ ВЫШЛО!» с итогами и таблицей лидеров по очкам, кнопка «Играть снова» → новый забег, таймер снова ~180, статистика не растёт. Campaign: старт уровня 1 (collect, цель 400, 3 жизни); 10 кристаллов через `spawnCrystalsAhead` → масса ≥ 400, фаза `siren`; через 2 с — `boss` (`iron-ram`, armor 3); рестарт в бою → collect уровня 1, `stats.runs` +1, наград без сигналов нет; повторный выход на босса; три смерти игрока в бою (debug-хук `killPlayer()`) → `defeat`, `lives=0`, `runId=null`, `lastRunId` записан, `stats.runs` +1, наград без сигналов нет. После поражения открывается `CampaignDefeatOverlay`: проверяются заголовок «ПОРАЖЕНИЕ», сводка, скрытие HUD-кнопок паузы/BOOST и `data-results=1`, три кнопки с data-action, раскладка на 390×844 (bounding boxes: «Ещё раз» и «В Гараж» в одной строке с равной шириной, без пересечения, высота ≥ 44 px; «В меню» ниже во всю ширину; `grid-template-columns` = 2 колонки), защита модалок (синтетические Esc/P и `visibilitychange(hidden)` не открывают паузу поверх поражения). Затем «Ещё раз» → collect уровня 1, `stats.runs` не меняется, новых наград нет, оверлей скрыт, пауза снова видима; повторное поражение и «В меню» → меню на вкладке «Игра», оверлей закрыт; третье поражение и «В Гараж» → меню + открытый Гараж, после `.garage-close` меню остаётся. Classic: старт, сбор монет, «Заново» → новый `runId`, `stats.runs` +1, монеты не удваиваются. 7В: сводка итогов Арены (макс. уровень, контракты, монеты, +XP, Δ Кубков), кнопка «В Гараж» (меню + гараж, закрытие), повторный Blitz из меню и «Играть снова» (29 проверок сценария в 7В) |
| 08 | Ландшафт и скриншоты | портрет `390×844`: меню на вкладке «Игра», нет горизонтального скролла (`scrollWidth <= innerWidth` у html/body/#app), скриншот `menu-portrait.png`; ландшафт `844×390`: меню и игра без горизонтального скролла; Classic; BOOST (104×104, справа внизу) и пауза (48×48) видны в пределах экрана; джойстик активен в поле; скриншот `game-landscape-touch.png` с активным джойстиком; после отпускания управление снято |
| 09 | OTA-UI (6Б) | `Network.setBlockedURLs` для `*lbb4000-dotcom.github.io*`; `__snakeArenaDebug.updates` (`simulate`/`setStatus`/`status`/`check`) доступен; тихая стартовая проверка и ручной клик «Проверить обновления» в меню и настройках дают тихий `offline` за ≤ 4 с, без uncaught-ошибок/`unhandledrejection`; журнал `__e2eFetches` — ровно 3 запроса `manifest.json`, других внешних запросов нет; состояния `none`/`blocked`/`error`/`offline` через debug-хук; `simulate({version:'1.1.0', changelog})` показывает плашку «Доступна версия 1.1.0 — Новые бонусы и оптимизация» с «Обновить»/«Позже» в пределах экрана, скриншот `reports/stage6b/update-banner.png`; «Позже» скрывает плашку в обоих слотах и сохраняет скрытие при смене вкладок; в настройках раздел «Обновления / Версия», версия `1.1.0`, пометка «Доступно в приложении», список «Сохранённые пакеты» с заглушкой, disabled-кнопки «Откатиться на предыдущую версию»/«Сбросить к базовой версии из APK» (клики ничего не ломают); прогресс `downloading` 42% (статус, плашка, полоса, метка, disabled-кнопки) и `applying` 100%; в браузере «Обновить» → тихий `unsupported` («Доступно в приложении») без сетевых запросов |

Скриншоты снимаются `Page.captureScreenshot` с `clip: { x: 0, y: 0, width,
height, scale: 0.5 }` при `deviceScaleFactor: 2`, поэтому PNG получаются в
CSS-пикселях: портрет `390×844`, ландшафт `844×390`.

## Стресс-харнесс 5В-2 (`npm run e2e:stress`)

```bash
npm run e2e:stress
```

Последовательность:

1. `npm run build` — всегда собирает свежий `dist/`.
2. `vite preview --port 4176 --strictPort --host 127.0.0.1`. Порт занят чужим
   процессом — харнесс падает с понятной ошибкой, не трогая чужой процесс.
3. Headless Chrome: `--headless=new --disable-gpu --remote-debugging-port=9223
   --user-data-dir=<tmp> --hide-scrollbars --window-size=390,844
   --js-flags=--expose-gc` и флаги стабильности замера (без фоновых таймеров,
   `--mute-audio`, `--disable-dev-shm-usage`). Если 9223 занят, используется
   следующий свободный CDP-порт (в отчёте фиксируется фактический порт и
   fallback).
4. CDP подключается к page-цели из `/json/list`; включаются `Page`, `Runtime`,
   `Log`, `Performance`, `HeapProfiler`; ставятся слушатели ошибок
   `window.__stressRejectionErrors`; эмуляция 390×844, DPR 2, mobile, touch.
5. `Storage.clearDataForOrigin` очищает сохранение, затем открывается точный
   URL `/?skipSplash=1&e2e=1&stress=1`. Проверяется готовность приложения,
   Classic запускается реальным touch-тапом по карточке (user gesture для
   audio/vibrate).
6. Прогрев 2 с, сброс `AutoFpsGovernor` в 1.0, чтение стартового сценария и
   базовый замер памяти CDP (`HeapProfiler.collectGarbage` +
   `Runtime.getHeapUsage` + `Performance.getMetrics`).
7. `Emulation.setCPUThrottlingRate(4)`, затем в странице запускается
   rAF-сборщик `runStressCollector` (окно 30000 мс, сэмплы каждые 5000 мс).
   Сборщик фиксирует времена кадров, траекторию `renderScale` из governor,
   счётчики акторов/лута/босса/эффектов, путь игрока и page-side память
   (`gc()` + `performance.memory` + число DOM-элементов). Сэмплы и итог
   отправляются `navigator.sendBeacon` на локальный HTTP-сервер харнесса.
8. В конце окна сборщик вычисляет avg/p50/p95/p99/max/FPS, останавливает
   игровой rAF-цикл через `stopLoop()` и отправляет финальный JSON. Харнесс
   ждёт его через HTTP, не занимая CDP.
9. После остановки цикла CDP снова доступен: снимается CPU-троттлинг,
   выполняется финальный `HeapProfiler.collectGarbage` + `Runtime.getHeapUsage`
   + `Performance.getMetrics`, снимается `stress.png` (390×844, clip scale 0.5)
   и проверяются ошибки страницы/консоли.
10. Отчёты пишутся всегда (включая фатальные ошибки); Chrome/preview
    завершаются по сохранённым PID, tmp-профиль удаляется. Exit 0 — все
    проверки пройдены и fatalError нет, иначе 1.

Сцена `?stress=1` (только при `?e2e=1`): `World` Classic с 15 ботами +
игроком, `lootTarget = 700`; босс `neon-titan` (`spawnBoss(5)`), лихорадка
(`startEvent('frenzy')`), магнит и щит игрока, бесплатный буст; автопилот
кругового движения. Все сущности реальные, рендер штатный; при поражении босс
спавнится заново не чаще раза в 5 с. Вне `stress=1` логика и баланс не
меняются. `resetQuality()`/`stopLoop()`/`stress()` — отладочные методы
`window.__snakeArenaDebug`.

Методика памяти: до и после окна — CDP `HeapProfiler.collectGarbage` +
`Runtime.getHeapUsage` + `Performance.getMetrics` (`JSHeapUsedSize`, `Nodes`,
`Documents`); внутри окна каждые ~5 с — `gc()` в странице
(`--js-flags=--expose-gc`) + `performance.memory` + DOM-элементы. Причина:
под CPU 4x CDP-задачи рендерера могут «залипать» на десятки секунд. Тренд
финальных 20 с оценивается по page-side heap после `gc()`; критерий — рост
≤ 10% или < 5 МБ, объекты (DOM-элементы, CDP Nodes/Documents) стабильны.
Page-side `performance.memory` систематически выше CDP `usedSize`
(≈9.5–9.68 МБ против ≈2.40–2.52 МБ в факт. прогоне), что отражено в отчёте.

Переменная окружения `STRESS_DURATION_MS` (30000–60000, по умолчанию 30000)
задаёт целевое окно замера.

Проверки харнесса (20): Classic/stress активны; 16 акторов; `lootTarget=700`;
стартовый лут ≥ 500; босс `neon-titan` активен; лихорадка/буст/магнит/щит;
пресет Auto и renderScale 1.0; rAF-кадры собраны; Auto-FPS снижает
renderScale при avg > 19 мс; рост heap за финальные 20 с; стабильность
DOM-элементов и CDP Nodes/Documents; финальные CDP-метрики; доступность
`gc()`; стабильность 16 акторов и живых 1..16; стабильность лута (500..900,
финал ≥ 500, разброс ≤ 20% цели); движение игрока; босс активен на старте;
остановка rAF-цикла; скриншот и Pillow > 20 цветов; отсутствие ошибок.

Фактический прогон 5В-2 (headless Chrome 156, `--disable-gpu`, CPU 4x,
390×844 DPR 2, preview 4176, CDP-порт 9224 из-за занятого 9223; 58.1 с):
106 кадров за 30315 мс, FPS 3.497, avg/p50/p95/p99/max =
285.994/283.3/366.7/466.6/633.4 мс, min 150 мс; renderScale
1→0.85 за 1176 мс→0.72 за 2809 мс (итог 0.72); CDP heap 2.405→2.512 МБ,
Nodes 554→554, Documents 1→1; page-side heap после GC за финальные 20 с
(10.1→30.6 с) 9.546→9.676 МБ (+0.131 МБ, +1.37%), DOM-элементы 332→332;
акторы 16 на всех 8 сэмплах, живые 15–16; лут 699–733 (финал 703); босс
`neon-titan` активен 8/8 сэмплов, броня 5→3; магнит/щит/лихорадка/буст
активны; путь игрока 3889.5 px, игровое время 2.10→12.18 с; `stress.png`
390×844, 255350 Б, 24613 цвета (Pillow); ошибок страницы/консоли 0.

Ограничения: headless `--disable-gpu` = программный Canvas 2D; CPU-троттлинг
не эмулирует слабый GPU/память Android; абсолютные 3.5 FPS не эталон
устройства; на загруженной машине под 4x возможны длительные паузы главного
потока (отражаются в max/p99 и могут растянуть окно); штатный
`__snakeArenaStats` за 30-секундное окно не сформировался (нужно 180
измеренных кадров) — траектория renderScale снята напрямую из governor.

## Ограничения и отложенное

- **5В-2 — отдельный стресс-харнесс** `npm run e2e:stress` (`scripts/stress-cdp.mjs`):
  CPU 4x, 16 акторов + 700 лута + `neon-titan` + лихорадка/буст/магнит/щит,
  rAF-кадры (avg/p50/p95/p99/max/FPS), траектория renderScale, память и пулы.
  Результаты — `reports/stage5c2/stress.json`, `STRESS-REPORT.md`, `stress.png`.
  Headless `--disable-gpu` даёт программный рендеринг; CPU-троттлинг не
  эмулирует слабый GPU/память Android. Под 4x CDP-задачи рендерера на
  загруженной машине могут блокироваться на десятки секунд, поэтому кадры,
  renderScale и сэмплы сущностей собирает in-page сборщик, а CDP-метрики
  памяти снимаются до и после замера. Подробности — раздел «Стресс-харнесс
  5В-2» ниже.
- `Input.dispatchTouchEvent` с `touchCancel` всегда отменяет все касания;
  отмена одного `pointerId` проверяется синтетическим `PointerEvent`.
- `Emulation.setDeviceMetricsOverride`/`touch` не эмулируют реальные
  safe-area вырезы (`env(safe-area-inset-*)` равны 0); вёрстка проверяется на
  размерах 390×844 и 844×390 без вырезов.
- `spawnCoinsAhead`/`spawnCrystalsAhead` — тестовые хуки только под
  `?e2e=1`: они очищают пул лута перед раскладкой, чтобы вместить `count`
  предметов; начисление монет и рост массы идут штатными сигналами и
  реальным движением змейки, баланс игры не изменён.
- Детерминированность синхронного драйвера. `advance`,
  `spawnCoinsAhead`/`spawnCrystalsAhead` и синтетические `PointerEvent`
  выполняются внутри одного `Runtime.evaluate`, но сам по себе синхронный
  вызов не защищает от штатного rAF между touch-тапом и драйвером. Поэтому
  сценарии 03, 04, 06, 07 запускают режим с замороженным циклом (`freeze()`
  до тапа по карточке режима) и выполняют `startMode`/`advance` без шагов rAF;
  сценарий 05 замораживает цикл только на время синхронного сбора 30 монет и
  затем возобновляет его через `unfreeze()` для проверок реального времени; в
  сценарии 08 синхронного драйвера нет — игра идёт в штатном rAF. В сценариях
  03/04/05/08 касания идут реальными `Input.dispatchTouchEvent`, в кампании и
  Classic сценария 07 — синтетическими `PointerEvent` внутри страницы. В Blitz
  на время синхронного драйвера включён e2e-флаг
  `setPlayerInvulnerable(true)` (обычная игра не меняется), чтобы
  `result.score > 0` не зависел от случайной смерти, которая сбрасывает счёт;
  после драйвера флаг снят.
- В кампании сценарий проверяет поражение (`defeat`) и рестарты без двойных
  наград; победа над боссом и начисление +100 за уровень покрыты unit-тестами
  `recordRun`/`Session` (идемпотентность по `runId`), в E2E-сценарий 07 не
  входит.
- OTA-логика этапа 6Б реализована (`src/updater/`, `src/ui/updates.ts`, `docs/updater-api.md`): в браузере/без нативного плагина нативные действия дают `unsupported`, поэтому кнопки отката/сброса в сценарии 09 проверяются disabled; реальные download/set/reset проверяются unit-тестами с фейковым адаптером (set/reset терминальные: сервис не ждёт их Promise и не вызывает reload). GitHub Actions, публикация `manifest.json` + `dist.zip` на Pages и облачная сборка APK реализованы в этапе 6В (`.github/workflows/release.yml`, `docs/ci-cd.md`, `docs/release.md`).

## Тесты

- Unit-тесты 6Б и исправлений Release Gate: **77 тестов в 6 файлах**
  `tests/updater/*`: `semver.test.ts` (8: разбор, prerelease/build, сравнение,
  ошибки), `manifest.test.ts` (6: валидный объект/JSON, нет `url`, `http://` и
  относительный url, не-объекты, неверные типы), `state.test.ts` (7: переходы
  машины состояний, «Позже», недопустимые переходы), `service.test.ts` (26:
  `check` available/none/blocked/offline/invalid/timeout, N-1 `minNativeVersion`
  по native APK, `downloadAndApply` с прогрессом и ошибками, статус `applying`,
  `listBundles`/`rollbackPrevious`/`resetToBuiltin`, терминальные set/reset с
  неразрешающимися фейками, `notifyAppReady` ровно один раз на native и no-op в
  браузере), `native.test.ts` (10: динамический загрузчик,
  `addListener('download')` и снятие слушателя, ошибки, `nativeVersion` из
  `current().native`, fallback APP_VERSION, терминальные set/reset, модульные
  обёртки), `ui.test.ts` (20: контроллер, debug-хуки, состояния слотов меню и
  настроек, браузерная пометка/disabled, откат/reset, destroy).
- Всего unit-тестов на этапе 7А: 85 файлов, 690 тестов; на этапе 7Б —
  92 файла, 793 теста; на этапе 7В — 97 файлов, 848 тестов; в финальном
  релизе **1.1.0 (7Г)** — **97 файлов, 849 тестов** (`npm run test:run` —
  849 passed, exit 0; после `npm run build` выполняются и dist-тесты; +1 тест
  согласования версий в `tests/release/manifest.test.ts`).
  База 7А — 84 файла, 678 тестов; закрытие ревью добавило 12 тестов: 6 —
  раскладка баннера (`tests/render/banner-layout.test.ts`), 4 — защита
  модалок (`tests/ui/pause-state.test.ts`), 1 — CSS кнопок поражения
  (`tests/ui/campaign-defeat.test.ts`), 1 — Back с поражения
  (`tests/native/back-button.test.ts`). Из более ранних исправлений Release
  Gate — 26 тестов: B-1 `back-button.test.ts` и `back-integration.test.ts`,
  H-1 `audio/haptics.test.ts` и `haptics-bridge.test.ts`, O-1/N-1
  `updater/*`, workflow `tests/release/workflow.test.ts`. Тяжёлым тестам 5В-2
  выставлены явные таймауты 20000 мс; ассерты не ослаблялись.
- E2E: на этапе 7А — 9 сценариев, 171 проверка; на этапе 7Б — **9 сценариев,
  173 проверки** (`npm run e2e`, 173/173, exit 0), из них
  сценарий 07 — 25 проверок (экран поражения Кампании), `09-updates` — 45
  проверок (OTA-UI): фактические значения и время — в
  `reports/stage5c/E2E-REPORT.md` и `reports/stage5c/e2e.json`, скриншот
  `reports/stage6b/update-banner.png` (390×844). Внешний `github.io`
  блокируется `Network.setBlockedURLs`; `__e2eFetches` фиксирует ровно 3
  запроса manifest.json за сценарий. Сценарии 03/04/06/07 стартуют с
  замороженным rAF, сценарий 05 замораживает его на время синхронного сбора
  30 монет. Скриншоты баннеров 7А — `reports/stage7a/banner-portrait.png`
  (390×844) и `banner-landscape.png` (844×390), сняты через headless Chrome
  с `?demo=event`.
- Стресс 5В-2: **20/20 проверок** (`npm run e2e:stress`, exit 0; внешний
  `github.io` также блокируется для изоляции), фактические числа — в
  `reports/stage5c2/STRESS-REPORT.md` и `reports/stage5c2/stress.json`.



## Этап 7Б — перк-оверлей, окно прогресса и бонус Пилота в E2E

- Сценарий 02 (`02-creator`) дополнительно проверяет окно прогресса 7Б через
  `__snakeArenaDebug.openProgress('stars')` / `closeProgress()`: 3 вкладки,
  6 уровней Кампании, 3 звёздных сундука (6★/12★/16★), 6 наград Дороги
  Кубков, заголовок «Звёзды Кампании: 0/18», закрытие.
- Сценарий 07 (`07-modes`) при первом достижении Ур. 3 в Кампании получает
  мягкую паузу с перк-оверлеем: проверяются видимость `.perk-overlay`,
  3 карточки `.perk-card`, 3 разных предложенных перка (`state().perkOffer`)
  и выбор одним тапом по карточке (забег продолжается, фаза `siren`).
  В циклах `advance()` Блица/Кампании/экономики при `state().perkOpen`
  вызывается `choosePerk(0)` (детерминированный выбор слота 0).
- Изменение баланса 7Б в сценарии Blitz: XP за дистанцию/кристаллы поднимает
  уровень Пилота, и `finishRun` начисляет +25 монет за уровень. Проверка
  «забег учтён один раз» сверяет лишние монеты с ожидаемым бонусом
  `25 × (pilotLevelAfter − pilotLevelBefore)` и требует `contractCompleted = 0`
  (первый контракт — 20 кристаллов — в блице не выполняется).
- Новые методы `window.__snakeArenaDebug` (только `?e2e=1`): `choosePerk(slot?)`
  (выбор перка в слоте 0..2, скрывает оверлей, возвращает `boolean`),
  `openProgress(tab?)` (`rank|pilot|stars`, возвращает `boolean`),
  `closeProgress()`. В `state()` добавлены `perkOpen`, `perkOffer` (id
  предложенных перков), `contract: { title, progress, target, completed }`,
  `companionId`. В `stress=1` перк-оверлей не открывается: слот 0 выбирается
  автоматически, чтобы стресс-сцена не замирала.
- Фактический прогон 7Б: **9 сценариев, 173 проверки** (02 — 18, 07 — 25,
  остальные без изменений), exit 0; отчёты обновлены в `reports/stage5c/`.


## Этап 7В — кликабельная шапка, «Как играть», гараж/сундуки/слияние и итоги Арены

- **Сценарий 02 (`02-creator`)** дополнительно проверяет:
  - кликабельную шапку меню: 4 настоящие `<button>` `.menu-header-stat`
    (`rank,pilot,stars,coins`) с `aria-haspopup="dialog"`, `aria-expanded="false"`
    и значениями из `menuHeaderSummary` (Юный Пилот · 0, Ур. 1/50, 0/18 ★,
    монеты); поочерёдные тапы открывают `.header-info-overlay` с заголовками
    «Звание и Кубки» (7 званий, 6 наград Дороги), «Уровень Пилота» (Ур. 1/50,
    +0%), «Звёзды и награды» (0/18, 6 уровней, 3 сундука), «Монеты и баланс»
    (0 монет, цены 120/320); окна закрываются `.header-info-close`; Esc
    закрывает окно, сбрасывает `aria-expanded` и оставляет меню открытым;
  - «? Как играть» из меню: `.menu-help-button` → `.howto-overlay` с 8 блоками
    (`controls,loot,evolution,bosses,perks,contracts,garage,updates`),
    прокруткой, в пределах экрана 390×844, текстами про Клинок/гарантию/OTA;
    закрытие `.howto-close` возвращает в меню. Итого сценарий 02 — 23 проверки.
- **Сценарий 05 (`05-pause-restart`)**: «? Как играть» из паузы
  (`.pause-overlay button[data-action="help"]`) открывается поверх паузы
  (`howToPlayOpen=true`, `pauseOpen=true`, `worldTime` не меняется, 8 блоков);
  после `.howto-close` пауза и её оверлей сохранены, `worldTime` не изменился.
  Итого сценарий 05 — 16 проверок.
- **Сценарий 06 (`06-economy`)**: после reload и рестартов собираются 500
  монет реальными сигналами; в гараже проверяются 2 сундука (120/320),
  счётчик `0/4`, 4 слота и 4 карточки Витрины Мечты с путями (16★, 1500,
  Золотой сундук ×2). Сундуки детерминированы: перед покупкой вызывается
  `setChestSeed(20261216)`, `chestOutcome(kind, pity, seed)` возвращает
  ожидаемый предмет/редкость/слот/`statSummary`, а `statSummary(...)` —
  точную строку ТТХ; проверяются точное совпадение строки
  «редкость · слот», названия предмета, `stats === equipmentStatSummary(...)`
  и дельта инвентаря (`before+1` по ключу, общий счётчик +1). Покупка
  Золотого списывает 320, `chestPity` `0→1`, открывается
  `.chest-reveal-overlay`; Escape закрывает экран сундука первым, гараж
  остаётся открытым. Покупка Обычного списывает 120, `pity` остаётся 1,
  экран закрывается кнопкой «Забрать». `grantItem('plasma-fangs:common:1', 3)`
  проверяется как `+3` к фактическому счётчику; «Надеть» → `equipped.weapon`;
  прокачка за 60 монет → `plasma-fangs:common:2` (Ур. 1 на 1 меньше);
  `grantItem(..., 2)` проверяется как `+2`, кнопка слияния активна
  («Обычный → Редкий»); слияние 3→1 → 1×`plasma-fangs:rare:2`,
  `equipped.weapon` и слот/карточки гаража обновлены. Итого сценарий 06 —
  24 проверки.
- **Сценарий 07 (`07-modes`)**: экран итогов Арены дополнен сводкой
  `.blitz-summary-row[data-summary=maxLevel|contracts|coins|xp|trophies]`
  (значения сверяются с `result.maxLevel/contracts` и фактическими дельтами
  сохранения `blitz.end − blitz.start` по монетам, XP и Кубкам) и кнопкой
  `button[data-action="garage"]` «В Гараж». Тап «В Гараж» закрывает итоги,
  открывает меню + гараж (`resultsOpen=false`, `data-results=0`, гараж видим);
  после `.garage-close` запускается повторный Blitz из меню (rAF заморожен),
  завершается синхронным драйвером (`advance(0.5)` с `choosePerk(0)` при
  перк-оверлее и `setPlayerInvulnerable(true)`), открывает второй экран итогов
  (HUD скрыт), после чего «Играть снова» создаёт новый забег без двойного
  начисления. Итого сценарий 07 — 29 проверок.
- **Отладочный API 7В**: `state()` получил `howToPlayOpen`, `headerInfoOpen`,
  `headerInfoSection`, `chestRevealOpen` и поля `result.maxLevel/contracts/
  coins/xp/trophies`; `grantItem(key, count?)` (только `?e2e=1`) добавляет
  предметы в инвентарь для проверки слияния; `setChestSeed(seed?)` фиксирует
  RNG сундуков (по умолчанию `E2E_CHEST_SEED = 20261216`, только `?e2e=1`),
  `chestOutcome(kind, pity?, seed?)` предсказывает дроп без изменения
  сохранения, `statSummary(itemId, rarityIndex, level)` экспортирует
  `equipmentStatSummary` для точной сверки ТТХ.
- **Фактический прогон 7В (после ревью, 3 прогона подряд)**: `npm run e2e` —
  **9/9 сценариев, 196 проверок** (01 — 14, 02 — 23, 03 — 20, 04 — 14,
  05 — 16, 06 — 24, 07 — 29, 08 — 11, 09 — 45), exit 0 каждый; блицы
  `typecheck`/`build`/`verify:dist` — успешно, `test:run` — 97 файлов,
  848 тестов; `npm run e2e:stress` — 20/20, exit 0. Исторический 7Б:
  9 сценариев, 173 проверки (сценарий 07 — 25, исправлена опечатка 24→25).

## Этап 7Г — финальный прогон 1.1.0

- **Единая версия:** UI-слоты меню/настроек и футер меню показывают
  `Версия 1.1.0` (`APP_VERSION = '1.1.0'`); ожидания E2E обновлены с 1.0.1.
- **Покрытие сценариев:** сценарий 02 — кликабельная шапка меню (4 кнопки и
  окна `rank/pilot/stars/coins`), «? Как играть» из меню и окно прогресса;
  05 — «Как играть» из паузы; 06 — сундуки 120/320, `chest_pity`, экран
  открытия, `grantItem`, прокачка и слияние 3→1; 07 — перки 1 из 3 (3
  карточки, выбор тапом), сводка итогов Арены (`maxLevel/contracts/coins/
  xp/trophies`), кнопка «В Гараж» и повторный Blitz; 09 — OTA-UI с версией
  1.1.0, тихим offline и ровно 3 запросами `manifest.json`.
- **Фактический прогон 1.1.0:** `npm run e2e` — **9/9 сценариев, 196
  проверок** (01 — 14, 02 — 23, 03 — 20, 04 — 14, 05 — 16, 06 — 24, 07 — 29,
  08 — 11, 09 — 45), exit 0 (107.5 с); `npm run e2e:stress` — **20/20**,
  exit 0; `npm run test:run` — 97 файлов, 849 тестов, exit 0.
