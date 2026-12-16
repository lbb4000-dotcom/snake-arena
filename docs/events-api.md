# Events API — события арены и режимы (этап 3А)

Файлы: `src/game/events.ts` (планировщик и механики), `src/game/world.ts` (интеграция,
режимы, `result`), `src/game/actor.ts` (бесплатный буст лихорадки).
Слой `src/game/**` не использует DOM, `window`, таймеры и `Math.random()`; вся
случайность идёт через `World.rng` (`Rng`), поэтому события воспроизводимы по сиду.

## Порядок шага `World.step(dt)`

1. `time += min(dt, 0.05)`.
2. Таймер режима: в `treasure` уменьшается `timeLeft`; по нулю `finished = true`,
   мир больше не двигается, доступен `result`.
3. События: `EventDirector.step` — планировщик, баннеры, метеорит, охота,
   лихорадка, сжатие. Если начинается событие, его эффекты действуют уже на этом шаге.
4. Ввод: `setPlayerSteer`/`setPlayerBoost` применяются к игроку.
5. Мозги ботов (`BotBrain.think`).
6. Акторы: `Actor.update`; во время лихорадки `freeBoost = true` (скорость ×1.75
   без расхода энергии и без перегрузки).
7. Тела: `BodyGrid.begin/addSnake`.
8. Поедание лута и магнит.
9. Сундуки: `EventDirector.updateChest` (после магнита, чтобы притянутые предметы
   не влияли на удержание).
10. Коллизии, смерти, дроп и респавн.
11. Лидерборд (не чаще 4 раз в секунду).
12. Пополнение лута.

`World.step` не выполняет аллокаций: объекты-конфиги для `Snake.reset`,
временные точки и буферы созданы в конструкторах; в горячем пути нет `new`,
литералов `{x, y}`, `map/filter/slice` и замыканий.

В режиме `campaign` шаг начинается с обновления фазы кампании (3Б-2). События
вызываются только в фазе `collect`; в `siren`/`boss`/`victory`/`defeat`/`complete`
`EventDirector.step` и `updateChest` не выполняются. Неоткрытый сундук
автоматически закрывается через `CHEST_TIMEOUT = 20` с.

## Расписание и веса

| Константа | Значение | Смысл |
| --- | --- | --- |
| `EVENT_FIRST_DELAY` | 45 с | Первое событие |
| `EVENT_INTERVAL_MIN/MAX` | 45 / 60 с | Интервал между стартами событий |
| `BANNER_DURATION` | 3.5 с | Баннер (тип, заголовок, подзаголовок) |
| `EVENT_WEIGHT_METEOR` | 25 | Вес метеорита |
| `EVENT_WEIGHT_CHEST` | 25 | Вес сундука в `classic` |
| `EVENT_WEIGHT_BOUNTY` | 15 | Вес охоты |
| `EVENT_WEIGHT_FRENZY` | 20 | Вес лихорадки |
| `EVENT_WEIGHT_COMPRESSION` | 15 | Вес сжатия (только `treasure`, последние 30 с) |
| `EVENT_WEIGHT_CHEST_TREASURE` | 50 | Повышенный вес сундука в `treasure` |

- Первое событие стартует при `time >= 45`; следующее — не раньше
  `время_старта + rng.range(45, 60)`. Пока активное событие не завершено
  (например, сундук не открыт), новое не начинается.
- Тип не повторяется подряд: предыдущий `lastKind` исключается из жребия;
  выбор — один взвешенный бросок `rng.range(0, total)`.
- `compression` запрещён вне `treasure` и до `180 − 30 = 150` с; проверка —
  `EventDirector.canStartCompression(time)`.
- Баннер живёт 2 с, метка на радаре — всё время события (у охоты координаты
  обновляются каждый шаг), после завершения события метка снимается.
- `EventDirector.startEvent(kind, time)` и `World.startEvent(kind)` немедленно
  запускают конкретное событие (тесты, отладка, будущие триггеры кампании);
  штатное расписание продолжает работать независимо.

## События и константы

### Метеоритный дождь (`meteor`)

| Константа | Значение |
| --- | --- |
| `METEOR_COUNT` | 60 кристаллов |
| `METEOR_DURATION` | 6 с (по 10 кристаллов/с) |
| `METEOR_ANGLE_HALF` | 35° в каждую сторону от оси сектора |
| `METEOR_R_MIN/MAX` | 900 / 2200 px |
| `METEOR_MASS_MIN/MAX` | 2 / 4 |
| `METEOR_SCORE_PER_MASS` | 12 (score = mass · 12) |

Маркер — центр сектора на среднем радиусе. Расстояние дополнительно ограничено
радиусом арены, поэтому кристаллы всегда внутри. При заполнении пула
`LootPool.capacity` недоспавненные кристаллы пропускаются.

### Сундук (`chest`)

| Константа | Значение |
| --- | --- |
| `CHEST_SPAWN_FRACTION` | 0.6 (точка `r ≤ 0.6·R`) |
| `CHEST_RADIUS` | 60 px — радиус удержания |
| `CHEST_HOLD_TIME` | 2.5 с |
| `CHEST_DECAY_RATE` | 0.15/с вне радиуса |
| `CHEST_WRAP_RADIUS` | 90 px — радиус точек тела для обвивания |
| `CHEST_WRAP_ANGLE` | 270° (`1.5π`) |
| `CHEST_REWARD_SCORE` | 300 очков игроку |
| `CHEST_COINS` | 30 монет |
| `CHEST_POTION_KINDS` | 6 (случайное зелье) |
| `CHEST_TIMEOUT` | 20 с — авто-закрытие неоткрытого сундука |

- Прогресс заполняет только живой игрок в радиусе 60 px: `progress += dt / 2.5`
  (0.4/с). Вне радиуса (или если игрок мёртв) `progress -= 0.15·dt`, не ниже 0.
- Обвивание: берутся точки тела игрока с шагом `thickness·0.5` в радиусе 90 px,
  считается угловой охват вокруг сундука (`2π − максимальный разрыв`). При
  охвате ≥ 270° прогресс идёт вдвое быстрее (`dt / 1.25`, 0.8/с).
- Награда выдаётся ровно один раз при `progress ≥ 1`: `+300` очков игроку,
  до 30 монет вокруг сундука, одно случайное зелье, баннер «Сундук открыт!»;
  `rewardChest` ставит прогресс 1, затем `finishEvent` сразу сбрасывает его в 0,
  поэтому после награды `chestState.active = false`, а `chestProgress = 0`.
- Если сундук не открыт, он исчезает через `CHEST_TIMEOUT = 20` с без награды:
  прогресс обнуляется, маркер и событие снимаются, освобождая расписание для
  следующего события.
- `chestState = { x, y, progress, active, wrapped }` — объект переиспользуется,
  читайте поля сразу после `step()`/`updateChest()`.

### Охота за головой (`bounty`)

| Константа | Значение |
| --- | --- |
| `BOUNTY_DURATION` | 20 с |
| `BOUNTY_MULTIPLIER` | ×3 |

Цель — самый жирный живой бот (при равенстве массы выбор среди них через `rng`).
Маркер следует за целью. Игрок за убийство цели получает
`(50 + floor(mass/10)) · 3` очков; убийство другого актора — обычную награду.
Событие завершается по таймеру или сразу после смерти цели; при отсутствии
ботов не начинается.

### Безумная лихорадка (`frenzy`)

| Константа | Значение |
| --- | --- |
| `FRENZY_DURATION` | 10 с |
| множитель скорости | `BOOST_SPEED_MULTIPLIER` = 1.75 |
| пополнение лута | ×2 (складывается с ×2 в `treasure`) |

Все живые акторы получают бесплатный буст: `Actor.freeBoost = true`, скорость
`baseSpeed · 1.75 · (turbo ? 1.6 : 1) · slow`, энергия не тратится, перегрузка
не копится, `boostActive = true` для UI. Зелье Turbo продолжает действовать.
После завершения флаги снимаются и обычная энергия/перегрузка работают штатно.

### Королевское сжатие (`compression`)

| Константа | Значение |
| --- | --- |
| `COMPRESSION_DURATION` | 20 с |
| `COMPRESSION_TARGET_FRACTION` | 0.62 |
| `COMPRESSION_MIN_RADIUS` | 1700 px |
| `COMPRESSION_LAST_SECONDS` | 30 с (только в `treasure`) |

Целевой радиус — `max(1700, 0.62 · R_старт)`; радиус меняется линейно и
монотонно, каждый шаг акторы и лут удерживаются внутри (голова змеи
пересоздаётся на границе через `Snake.reset`, лут клампится и обновляется
в сетке). По завершении радиус фиксируется на целевом значении, событие
заканчивается. В `classic` событие не выбирается.

## Режимы

`WorldOptions.mode: 'classic' | 'treasure' | 'campaign'`.

| Режим | Поведение |
| --- | --- |
| `classic` | Бесконечная арена; `timeLeft = 0`, `finished` всегда `false`, `result` — нули. |
| `treasure` | `TREASURE_DURATION = 180` с; `lootTarget × 2` с потолком 900; пополнение ×2; вес сундука 50; сжатие в последние 30 с. |
| `campaign` | Шесть уровней (3Б-2): события работают только в фазе `collect`; в `siren`/`boss`/`victory`/`defeat`/`complete` планировщик стоит. Перед боссом `EventDirector.reset(time)` сбрасывает активное событие и начинает расписание заново (+45 с). Подробности — `docs/campaign-api.md`. |

В кампании `lootTarget` равен данным уровня (350…550), а не глобальной цели 520.

`treasure`: по нулю таймера `finished = true`, `step()` сразу возвращает
управление (мир не двигается), `result = { score, mass, rank, kills }` —
очки игрока, длина, место в общем зачёте (`Leaderboard.playerRank`, 0 если мёртв)
и число убийств. `World.timeLeft` — остаток таймера (0 после финиша).
`World.startEvent` после финиша игнорируется.

Пополнение лута: базово 40 предметов/с, в `treasure` ×2, во время лихорадки ×2
(множители складываются), цель — `World.lootTarget`, жёсткий потолок — 900.

## Публичные геттеры

`World`:

- `time`, `timeLeft`, `finished`, `result`, `mode`, `lootTarget`, `aliveCount`;
- `eventState`, `chestState`;
- `bountyTargetId`, `isBountyActive`, `isFrenzyActive`, `isCompressionActive`;
- `startEvent(kind)`.

`EventDirector`:

- `eventState` → `{ activeKind, bannerKind, bannerTitle, bannerSubtitle,
  bannerTimer, markerX, markerY, markerKind, timeLeft }`;
- `chestState` → `{ x, y, progress, active, wrapped }`;
- `activeKind`, `lastKind`, `eventTimerValue`, `nextEventAt`;
- `bannerKind`, `bannerTitle`, `bannerSubtitle`, `bannerTimer`;
- `markerX`, `markerY`, `markerKind`;
- `timeLeft` (остаток метеорита/охоты/лихорадки/сжатия; 0 для сундука и без события);
- `chestX`, `chestY`, `chestProgress`, `chestTimer`, `isChestActive()`,
  `isChestWrapped()`;
- `isFrenzyActive()`, `frenzyTimer`;
- `isCompressionActive()`, `compressionTimer`, `compressionStartRadiusValue`,
  `compressionTargetRadiusValue`;
- `getBountyTargetId()`, `isBountyActive()`, `cancelBounty()`;
- `canStartCompression(time)`, `startEvent(kind, time)`.

Объекты `eventState`/`chestState` переиспользуются (zero-GC): не сохраняйте
ссылку и не ждите от неё иммутабельности — читайте поля после очередного шага.

## `stateHash`

В хэш входят: акторы (позиция, угол, длина, скорость, поворот, очки, убийства,
энергия, респавн, щит, неуязвимость, замедление, буст, бесплатный буст,
перегрузка, таймеры шести зелий), все активные предметы лута, состояние `Rng`,
время, таймер и `finished` режима, `mode`, `result` (score/mass/rank/kills),
ранг игрока, а также состояние событий: активный/последний/баннерный тип,
таймеры баннера и события, время следующего события, маркер, сундук
(active/x/y/progress/timer/wrapped), охота (active/target), лихорадка (active/timer),
сжатие (active/timer/start/target). Два мира с одинаковым сидом и сценарием
дают одинаковый хэш на каждом шаге.

## Тесты этапа 3А

- `tests/game/events.test.ts` — расписание/баннер/без повтора, метеорит,
  сундук (радиус, 2.5 с, убывание, обвивание, награда один раз, авто-закрытие
  через 20 с и старт следующего события), охота
  (жирный бот, ×3, 20 с, смерть цели), лихорадка (10 с, буст, ×2 лута),
  сжатие (монотонность, цель, удержание, фиксация, запрет в classic),
  `treasure`/`classic`/`campaign`, детерминизм 900 шагов, стабильность 1800 шагов.
- `tests/core/body-grid.test.ts` — BodyGrid по расстоянию: 10 000 px,
  8000 px, ширина 21/30 px, середина между точками, хвост, `maxPoints`.
- `tests/game/boost.test.ts` — граничный m2: голова у стены, fallback-кристалл
  после клампа вне радиуса подбора.
- `tests/game/world-perf.test.ts` и `tests/game/game.bench.ts` — стабильность и
  замер `world.step` (замеры только в bench, без wall-clock порогов в тестах).

## Отложено на этап 4 и далее

- Кампания реализована на 3Б-2 (`docs/campaign-api.md`); боссы — 3Б-1.
- Рендер/UI событий, радар, звук, Capacitor — этапы 4–6; для них готовы
  `eventState`, `chestState`, `markerX/Y/Kind`, `banner*`, `timeLeft` и
  `World.campaignState`.

## Этап 7А — нижние баннеры, живые фразы и длительность 3.5 с

- `BANNER_DURATION = 3.5` (было 2): баннер события показывается ~3.5 с;
  `EventState.bannerTimer` отсчитывает это время. Раскладку и отрисовку
  ведёт чистая функция `layoutBanner` (`src/render/banner-layout.ts`) и
  `Renderer.drawBanner`: баннер всегда в нижней половине экрана, не выходит
  за экран и `safe-area` (CSS env читается в `app.ts`), не пересекает
  мини-карту (портрет 390×844 — над ней, ландшафт 844×390 — справа от неё) и
  BOOST. Текст переносится по словам (заголовок 22→16 px в одну строку,
  подзаголовок 14→11 px до двух строк, всего 1–3 строки) без обрезки;
  длинная подсказка сундука «Удерживайтесь в круге 2.5 с или обвейте сундук
  телом» целиком видна на обоих размерах. Раскладка кэшируется в рендерере и
  пересчитывается только при смене текста/размера; в кадре — чтение готовых
  строк и координат, без аллокаций и `shadowBlur`, полоса остатка времени.
  Unit-тесты — `tests/render/banner-layout.test.ts`; скриншоты
  `reports/stage7a/banner-portrait.png` (390×844, 18 904 цвета Pillow) и
  `banner-landscape.png` (844×390, 21 498 цветов).
- `EVENT_PHRASES` — по 4 живые фразы `{ title, subtitle }` на каждое событие
  (`meteor`, `chest`, `bounty`, `frenzy`, `compression`); `eventPhraseAt(kind,
  index)` выбирает фразу детерминированно (`index % 4`, отрицательные/NaN → 0).
  `EventDirector` хранит `phraseSerialValue` (сброс в `reset()`), инкрементирует
  его на каждом `beginEvent` и на награде сундука; `CHEST_REWARD_SUBTITLES` —
  3 варианта подписи (заголовок остаётся «Сундук открыт!»),
  `chestRewardSubtitleAt(index)`.
