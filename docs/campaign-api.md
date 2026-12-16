# Campaign API — кампания из шести этапов (этап 3Б-2)

Файлы: `src/game/campaign.ts` (данные шести уровней и состояние фаз),
`src/game/world.ts` (интеграция, `startCampaign`, `restartLevel`, шаг и хэш),
`src/game/boss.ts` (`Boss.resetForSpawn`), `src/game/events.ts`
(`EventDirector.reset`).

Слой `src/game/**` не использует DOM, `window`, таймеры и `Math.random()`;
случайность кампании идёт через `World.rng` (`Rng`), поэтому прохождение
детерминировано по сиду. Кампания не трогает `activeSeason`, скины, гараж и
рендер — это этапы 4–6.

## Быстрый старт

```ts
const world = new World({ seed: 20261213, mode: 'campaign' });
world.campaignLevel;   // 1
world.campaignPhase;   // 'collect'
world.actors.length;   // 7 — игрок + 6 ботов
world.arena.radius;    // 2800
world.lootTarget;      // 350

// Игрок набирает массу до targetMass = 400, затем 2 с сирены и бой.
world.campaignState;   // снимок: level, phase, lives, massProgress, ...
world.startCampaign(3); // старт кампании с третьего уровня
world.restartLevel();   // полный сброс текущего уровня
```

`WorldOptions.campaignLevel` (1..6, по умолчанию 1) выбирает стартовый уровень;
`botCount`, `lootTarget` и `arenaRadius` в режиме `campaign` игнорируются —
они берутся из данных уровня.

## Шесть уровней

| Уровень | `bossIndex` / `kind` | Целевая масса | Ботов | Радиус арены | Лут |
| --- | --- | --- | --- | --- | --- |
| 1 | 0 `iron-ram` (Железный Таран) | 400 px | 6 | 2800 | 350 |
| 2 | 1 `toxic-hydra` (Токсичная Гидра) | 600 px | 7 | 2700 | 380 |
| 3 | 2 `swarm-queen` (Королева Роя) | 850 px | 8 | 2600 | 420 |
| 4 | 3 `mirage-phantom` (Мираж-Фантом) | 1100 px | 9 | 2500 | 460 |
| 5 | 4 `ice-emperor` (Ледяной Император) | 1400 px | 10 | 2400 | 500 |
| 6 | 5 `neon-titan` (Неоновый Титан) | 1800 px | 12 | 2300 | 550 |

`CAMPAIGN_LEVELS` — `readonly CampaignLevelData[]`; поля уровня:
`index`, `bossIndex`, `kind`, `bossTitle`, `targetMass`, `botCount`,
`arenaRadius`, `lootTarget`. Вид и название босса выводятся из
`BOSS_DEFINITIONS`, поэтому данные не расходятся с этапом 3Б-1.

## Фазы

| Фаза | Длительность | Поведение |
| --- | --- | --- |
| `collect` | до набора массы | Боты, лут и события работают как в `classic`; `massProgress = length / targetMass`. |
| `siren` | 2.0 с | Баннер «ВНИМАНИЕ: БОСС!», игрок неуязвим, боты убираются из симуляции, активное событие сбрасывается. |
| `boss` | до победы/поражения | Босс уровня появляется ровно в 1800 px от игрока; работают только босс-механики и мины, события не запускаются. |
| `victory` | 2.0 с | Фанфара (`fanfare = true`), награда уже начислена, бой заморожен. |
| `defeat` | до `restartLevel()` | Жизни кончились, бой заморожен; доступен `restartLevel()`. |
| `complete` | бесконечно | Победа над шестым боссом; бой заморожен, `campaignComplete = true`. |

Переходы:

1. `collect → siren`: `player.alive && snake.length >= targetMass` в начале шага.
2. `siren → boss`: по истечении 2.0 с; в шаге появления босс не двигается,
   поэтому расстояние до игрока остаётся ровно 1800 px.
3. `boss → victory`: в шаге, где `bossDefeated == true`; награда и фанфара
   выдаются сразу.
4. `victory → collect` следующего уровня: через 2.0 с, с полным сбросом
   акторов, лута, босса и событий и новым радиусом арены из данных уровня.
5. `victory → complete`: после победы на шестом уровне.

В фазах `victory`, `defeat` и `complete` `World.step()` двигает только время,
таймеры и баннеры; ввод, боты, босс, лут, коллизии и лидерборд не обновляются.

## Жизни и смерти

- `CAMPAIGN_LIVES = 3` на уровень; счётчик сбрасывается при старте/перезапуске.
- Смерть игрока в фазе `boss`: `lives--`, немедленный респавн в центре арены
  `(0, 0)` с `CAMPAIGN_RESPAWN_INVULN = 2.5` с неуязвимости; очки и убийства
  кампании сохраняются, броня босса и его фаза — тоже. Игрок смотрит в сторону
  босса: `angle = atan2(boss.y - y_respawn, boss.x - x_respawn)` от точки
  респавна (центр), а не от босса.
- `lives == 0`: фаза `defeat`; игрок остаётся мёртвым, шаг заморожен.
  `restartLevel()` возвращает `collect`, 3 жизни, счёт уровня как в его начале,
  заново создаёт ботов/лут/события и убирает босса. Монеты кампании сохраняются.
- Смерть в `collect` (и `siren`): обычный респавн через `RESPAWN_DELAY = 2.5` с
  и 1.5 с неуязвимости, жизни не теряются; очки кампании сохраняются.
- Неуязвимость: на время сирены 2.0 с и ещё `CAMPAIGN_BOSS_ENTRY_INVULN = 2.5` с
  после выхода босса; при старте уровня — `CAMPAIGN_LEVEL_START_INVULN = 1.5` с.

## Награды и монеты

- Победа над боссом: `+CAMPAIGN_SCORE_REWARD = 500` очков игроку,
  `+CAMPAIGN_COIN_REWARD = 100` к `campaignCoins`, `levelComplete = true`,
  `fanfare = true`.
- `levelCoins` — монеты, начисленные за текущий уровень (0 до победы, 100 после
  победы); при переходе на следующий уровень сбрасывается в 0.
- `campaignCoins` — суммарные монеты кампании (по 100 за уровень, до 600).
  Монеты, подобранные из лута, в `campaignCoins` не входят — это отдельная
  экономика будущего гаража (этап 4).
- После шестого уровня `campaignComplete = true` уже в фазе `victory` (фанфара),
  затем через 2 с фиксируется фаза `complete`; `activeSeason` не меняется.

## Публичный API `World`

| Член | Тип | Назначение |
| --- | --- | --- |
| `mode` | `'campaign'` | Кампания больше не бросает `RangeError`. |
| `campaignState` | `CampaignState` | Снимок для UI; объект переиспользуется. |
| `campaignLevel` | `number` | Уровень 1..6; 0 вне кампании. |
| `campaignPhase` | `CampaignPhase` | Текущая фаза; вне кампании `'collect'`. |
| `massProgress` | `number` | Прогресс массы 0..1. Вне кампании (`classic`/`treasure`) — 0; в кампании в `collect` — `length / targetMass`, после `collect` зафиксирован на 1. |
| `lives` | `number` | Остаток жизней уровня. |
| `sirenTimer` | `number` | Остаток сирены, секунды (0 вне `siren`). |
| `victoryTimer` | `number` | Остаток фанфары, секунды (0 вне `victory`). |
| `levelCoins` | `number` | Монеты текущего уровня (0/100). |
| `campaignCoins` | `number` | Суммарные монеты кампании. |
| `campaignComplete` | `boolean` | Кампания пройдена полностью. |
| `campaignLevelComplete` | `boolean` | Текущий уровень пройден. |
| `campaignFanfare` | `boolean` | Флаг фанфары (victory/complete). |
| `bossIndex` | `number` | Индекс босса уровня 0..5; -1 вне кампании. |
| `campaignBossTitle` | `string` | Название босса уровня. |
| `startCampaign(level?)` | `void` | Новый заход с уровня 1..6: сброс очков игрока, монет и завершения. |
| `restartLevel()` | `void` | Полный сброс текущего уровня (жизни, акторы, лут, события, босс). |
| `arena.radius` | `number` | Радиус арены текущего уровня (2800…2300). |
| `lootTarget` | `number` | Цель лута текущего уровня (350…550). |
| `actors.length` | `number` | `1 + botCount` текущего уровня; на сирене/в бою — только игрок. |

`CampaignState`:

```ts
{
  active, level, phase, lives, massProgress, sirenTimer, victoryTimer,
  levelCoins, campaignCoins, campaignComplete, levelComplete, fanfare,
  bossIndex, botCount, targetMass,
  bannerTitle, bannerSubtitle, bannerTimer
}
```

`Campaign` (`src/game/campaign.ts`): `level`, `phase`, `lives`, `massProgress`,
`sirenTimer`, `victoryTimer`, `levelCoins`, `campaignCoins`, `campaignComplete`,
`levelComplete`, `fanfare`, `bossIndex`, `botCount`, `targetMass`,
`bannerTitle`, `bannerSubtitle`, `bannerTimer`, `levelData`, `state`;
методы `startCampaign(level)`, `startLevel(level)`, `restartLevel()`,
`updateMass(mass)`, `tick(dt, mass, playerAlive)`, `beginSiren()`, `beginBoss()`,
`beginVictory()`, `loseLife()`, `beginComplete()`. `tick` возвращает код
перехода (`CAMPAIGN_TRANSITION_*`), побочные эффекты выполняет `World`.

## Константы

| Константа | Значение | Смысл |
| --- | --- | --- |
| `CAMPAIGN_LEVEL_COUNT` | 6 | Число уровней |
| `CAMPAIGN_LIVES` | 3 | Жизни на уровень |
| `CAMPAIGN_MAX_BOTS` | 12 | Максимум ботов (уровень 6) |
| `CAMPAIGN_SIREN_DURATION` | 2 с | Сирена |
| `CAMPAIGN_VICTORY_DURATION` | 2 с | Фанфара |
| `CAMPAIGN_BOSS_SPAWN_DISTANCE` | 1800 px | Дистанция спавна босса |
| `CAMPAIGN_SCORE_REWARD` | 500 | Очки за уровень |
| `CAMPAIGN_COIN_REWARD` | 100 | Монеты кампании за уровень |
| `CAMPAIGN_RESPAWN_INVULN` | 2.5 с | Неуязвимость после смерти в бою |
| `CAMPAIGN_BOSS_ENTRY_INVULN` | 2.5 с | Неуязвимость при выходе босса |
| `CAMPAIGN_LEVEL_START_INVULN` | 1.5 с | Неуязвимость на старте уровня |
| `CAMPAIGN_BANNER_DURATION` | 3.5 с | Баннеры сирены/победы |
| `CAMPAIGN_TIMER_EPSILON` | 1e-9 | Допуск таймеров, чтобы 2.0 с не длились 2.0167 с |

Баннеры: «ВНИМАНИЕ: БОСС!», «УРОВЕНЬ ПРОЙДЕН!» (+500 очков и +100 монет),
«ПОРАЖЕНИЕ», «КАМПАНИЯ ПРОЙДЕНА!».

## Порядок шага и zero-GC

1. `time += min(dt, 0.05)`.
2. **Кампания**: `Campaign.tick` (баннер, масса, сирена, фанфара), затем
   `siren → boss` (спавн босса и заморозка шага), `collect → siren`
   (снятие ботов и сброс событий) или `victory → следующий уровень`.
   В `victory`/`defeat`/`complete` шаг сразу завершается.
3. `treasure`-таймер (в кампании не действует).
4. События: только в `collect`; в `siren`/`boss` планировщик и механики стоят.
5. Ввод, мозги ботов, акторы, босс, тела, поедание, магнит, сундуки
   (последние — только в `collect`), коллизии, босс-контакт, мины, смерти,
   респавн, лидерборд, пополнение лута.
6. В конце боевого шага `bossDefeated → victory` с наградой.

Акторы и шесть боссов предсозданы: сирена лишь сокращает видимый срез
`actors` до игрока, переход уровня переиспользует `Actor`/`Snake`/`Boss`
(`Boss.resetForSpawn`, `Actor.snake.reset`), `EventDirector.reset` сбрасывает
события без `new`. Переходы уровня не создают объектов в горячем пути;
единственные аллокации — конструкторы `World`, `Campaign` и предсозданных
боссов.

## `stateHash`

Хэш дополнительно включает: уровень, код фазы, жизни, `massProgress`,
`sirenTimer`, `victoryTimer`, `levelCoins`, `campaignCoins`, `levelComplete`,
`campaignComplete`, `fanfare`, `bossIndex`, `botCount`, `bannerTimer`,
`arena.radius` уровня, `mines.spawnTimer` и внутренние таймеры боссов
(см. `docs/bosses-api.md`) и стартовый счёт уровня (для `restartLevel`).
Два мира с одинаковым сидом и одинаковым сценарием дают одинаковый хэш на
каждом шаге (проверено 300 шагов); разные уровни дают разный хэш.

## Тесты

- `tests/game/campaign.test.ts` — инициализация уровня 1 (collect, 7 акторов,
  2800, 350), данные шести уровней и соответствие `BOSS_DEFINITIONS`, сирена
  (баннер 3.5 с, исчезновение ботов, неуязвимость), появление правильного босса
  в 1800 px, победа и награды (+500/+100), цепочка 1→6 и `complete`, три смерти
  → `defeat` → `restartLevel()`, респавн в бою лицом к боссу (босс в
  `(-1480, 0)` → `cos(angle) < 0`), смерть в `collect` без потери жизни,
  детерминизм 300 шагов и стабильность 1800 шагов с прохождением кампании.
- `tests/game/events.test.ts` — авто-закрытие сундука через 20 с и запуск
  следующего события; `campaign` больше не бросает `RangeError`.
- `tests/game/bosses.test.ts`, `boss-combat.test.ts` — боссы, урон, мины,
  детерминизм с Титаном (не изменялись).

## Отложено на этап 4

- Рендер и UI кампании: экран выбора уровня, полоса массы, сердца жизней,
  баннеры, фанфары, полосы брони, лучи телеграфа, миникарта.
- Звук сирены/фанфар, вибрация, пауза, скины, гараж, апгрейды, `activeSeason`.
- Capacitor и сборка APK.

## Этап 7А — потеря уровня, фразы Кампании, задержка победы и экран поражения

- `CAMPAIGN_BANNER_DURATION = 3.5` (было 2). Заголовки прежние
  (`CAMPAIGN_SIREN_TITLE`, `CAMPAIGN_VICTORY_TITLE`, `CAMPAIGN_DEFEAT_TITLE`,
  `CAMPAIGN_COMPLETE_TITLE`), подписи ротируются массивами по 4 фразы:
  `CAMPAIGN_SIREN_SUBTITLES`, `CAMPAIGN_VICTORY_SUBTITLES`,
  `CAMPAIGN_DEFEAT_SUBTITLES`, `CAMPAIGN_COMPLETE_SUBTITLES`;
  `campaignPhraseAt(list, index)` и внутренний `phraseSerialValue`
  (сброс в `startCampaign`) дают детерминированную ротацию.
- **Потеря уровня**: смерть игрока в фазе `boss` при `lives > 0` вызывает
  `lengthAfterLevelLoss` (длина = порог текущего уровня − 1 → ровно на один
  уровень ниже, Ур. 1 не меняется), `syncEvolution()` возвращает толщину,
  роняет 8–10 кристаллов массы 2 у центра, ставит
  `levelLossFlashTimer = 1.8 с`/`levelLossFlashSerial++`; число кристаллов в
  `ImpactVisualState.levelLossDropCount`. `respawnCampaignPlayer(invuln, startLength)`
  возрождает с новой длиной. В `collect` и при `lives = 0` уровень не теряется.
- **Победа после серии взрывов**: `updateCampaignVictory()` ждёт
  `boss.defeatTimer === 0` — переход `boss → victory` происходит через
  `BOSS_DEFEAT_DURATION = 1.2 с` после снятия последней брони (8 взрывов вдоль
  тела, см. `docs/bosses-api.md`); награда +500/+100 и сигнал `victory` — в
  момент перехода.
- **Звук победы**: `campaignVictorySound(level)` возвращает `'victory'` для
  уровней 1..5 и `'fanfare'` для 6-го; `app.ts` в кампании проигрывает
  `campaignVictorySound(value)` для сигнала `victory` фазы `victory` и не
  дублирует звук при переходе в `complete`.
- **Экран поражения**: `CampaignDefeatOverlay` (`src/ui/campaign-defeat.ts`,
  стили `.campaign-defeat-*`) показывает «ПОРАЖЕНИЕ», сводку (уровень, очки,
  убийства) и кнопки «Ещё раз», «В Гараж», «В меню». На ширине > 420 px —
  три колонки; на ≤ 420 px — первый ряд из двух равных колонок «Ещё раз» и
  «В Гараж» (высота ≥ 44 px, без переполнения на 390 px), «В меню» второй
  строкой на всю ширину (`grid-column: 1 / -1`). `app.ts` открывает оверлей
  при `phase === 'defeat'`; «В Гараж» закрывает поражение, выходит в меню и
  открывает гараж; «Ещё раз» — `restartLevel` (через `restartCurrentMode`),
  «В меню» — `goToMenu`. Экран поражения — такой же модальный экран, как
  результаты Blitz: `isModalOpen` (`src/ui/pause-state.ts`) учитывает
  `resultsOpen || defeatOpen`, поэтому `pauseGame`, `onVisibilityChange` и
  `onAppKeyDown` (Esc/P) не открывают паузу поверх поражения, кнопка паузы в
  HUD скрыта; `resolvePauseKeyAction`/`shouldAutoPauseOnHidden` покрыты
  unit-тестами `tests/ui/pause-state.test.ts`. Системная кнопка «Назад» с
  поражения ведёт в меню (как с результатов: `hasRunResults` для
  `campaignPhase === 'defeat'` → `results` → `showMenu`,
  `tests/native/back-button.test.ts`).

## Этап 7Б — 3 звезды, время уровня и открытие уровней

- `World.campaignLevelTime` — время текущего уровня от `applyCampaignLevel`/
  `restartLevel` до победы (растёт только в `collect`/`siren`/`boss`,
  сбрасывается на новом уровне). Входит в `stateHash`.
- На победе (`updateCampaignVictory`) `World.campaignStars =
  starsForCampaignResult(true, campaign.lives, campaignLevelTime)`:
  3★ — 3 жизни или время уровня ≤ `FAST_WIN_SECONDS = 90` с; 2★ — осталось
  ≥2 жизней; 1★ — пройден. Поражение звёзд не даёт.
- В `app.ts` победа уровня завершает забег (`finishRun`) с
  `campaignLevelIndex = world.campaignLevel`, `livesLeft = world.lives`,
  `levelTime = world.campaignLevelTime`, `stageStars = world.campaignStars`,
  `campaignLevel = reached` (L+1 или 6) — см. `docs/save-api.md` и
  `docs/progression-api.md`. `recordRun` хранит максимум звёзд по уровню
  (`stageStars[6]`), открывает следующий уровень (`campaign.level`,
  на чистом сохранении открыт только Ур. 1) и спутника за босса уровня.
- `isCampaignLevelUnlocked(campaign.level, level)` — проверка доступности
  уровня для окна «Звёзды и награды» (`ProgressionOverlay`, вкладка
  «Звёзды и награды», кнопка «Играть» для открытых уровней; закрытые —
  disabled «Закрыто»). `startMode('campaign', level)` в `app.ts` позволяет
  запустить любой открытый уровень; `campaign.level` при этом не
  уменьшается.
- Старые сохранения v0/v1/v2 мигрируют в v3 с сохранением `campaign.level`
  и `best.campaignLevel` (открытые уровни не теряются).
- Тесты звёзд/уровней: `tests/game/progression.test.ts`,
  `tests/save/progression-save.test.ts`, `tests/save/storage.test.ts`,
  `tests/save/save-v3-migration.test.ts`.
