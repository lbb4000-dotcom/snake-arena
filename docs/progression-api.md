# Progression API — контракты, кубки, звания, Пилот, звёзды и спутники (этап 7Б)

Файлы:

| Файл | Назначение |
| --- | --- |
| `src/game/contracts.ts` | 12 контрактов, `ContractTracker`, `ContractState` |
| `src/game/progression.ts` | Кубки/звания, кривая Пилота 1–50, XP забега, 3 звезды, звёздные сундуки, Дорога Кубков, открытие уровней Кампании |
| `src/game/companions.ts` | 8 спутников, роли, правила открытия, константы поведения, `CompanionVisualState` |
| `src/save/progression.ts` | Чистые операции Save v3: `applyXpGain`, `claimStarChest`, `claimTrophyReward`, `selectCompanion`, `unlockCompanion`, `menuHeaderSummary`, помощники начисления |
| `src/save/progress.ts` | `recordRun` расширен полями 7Б (кубки, XP, звёзды, контракты, спутники, медали) |
| `src/game/world.ts` | События мира → контракты/счётчики забега, звёзды Кампании, спутник, `campaignLevelTime` |
| `src/ui/progression.ts` | `ProgressionOverlay` — вкладки «Звания и Кубки», «Уровень Пилота», «Звёзды и награды» |
| `src/ui/progress-hud.ts` | Компактный HUD контракта/кубков/Пилота + тост |
| `src/ui/garage.ts` | Секция «Спутники» (выбор активного) |

Все игровые модули (`src/game/*`) чистые: без DOM/`window`/таймеров/
`Math.random`. `src/game/contracts.ts` и `ContractTracker` не аллоцируют в
шаге; снимок `ContractState` переиспользуется.

## 1. Контракты (`src/game/contracts.ts`)

`CONTRACT_COUNT = 12`, `CONTRACTS: readonly ContractDefinition[]` — поля
`id, kind, title, target, unit, rewardCoins, rewardTrophies, rewardXp`.

| # | id | kind | Задание | Награда: монеты / кубки / XP |
| --- | --- | --- | --- | --- |
| 0 | `crystals-20` | `crystals` | Собери 20 кристаллов | 60 / 2 / 40 |
| 1 | `coins-40` | `coins` | Собери 40 монет | 80 / 3 / 50 |
| 2 | `kills-3` | `kills` | Победи 3 врагов | 100 / 5 / 60 |
| 3 | `chests-2` | `chests` | Открой 2 сундука | 120 / 5 / 80 |
| 4 | `boss-armor-3` | `boss-armor` | Сбей 3 брони босса | 150 / 8 / 100 |
| 5 | `survive-45` | `survive` | Проживи 45 секунд | 80 / 3 / 60 |
| 6 | `level-4` | `level` | Достигни Ур. 4 | 90 / 3 / 60 |
| 7 | `potions-2` | `potions` | Подбери 2 зелья | 90 / 4 / 70 |
| 8 | `boost-12` | `boost` | Бустись 12 секунд | 80 / 3 / 60 |
| 9 | `top5-1` | `top5` | Войди в Топ-5 | 120 / 6 / 100 |
| 10 | `bosses-1` | `bosses` | Победи босса | 200 / 10 / 150 |
| 11 | `distance-3000` | `distance` | Проплыви 3000 px | 70 / 3 / 50 |

Первый контракт — `crystals-20`: он не завершается случайно в коротких
сценариях старта/кампании.

`ContractTracker`:

- Один активный контракт (`index`, `definition`, `progress`); при
  выполнении `progress >= target`: `completedCount++`, `completedSerial++`,
  награды прибавляются к `awardedCoins/awardedTrophies/awardedXp`,
  запоминаются `lastCompletedId/lastReward*`, `index = (index + 1) % 12`,
  `progress = 0` — следующий контракт детерминирован (фиксированный цикл,
  без случайности).
- Методы без аллокаций: `onCrystal`, `onCoin`, `onKill`, `onChest`,
  `onBossArmor`, `onSurvive(dt)`, `onLevel(level)` (прогресс не ниже),
  `onPotion`, `onBoost(dt)`, `onTop5(reached)` (не ниже 1),
  `onBossDefeated`, `onDistance`, `addProgress(kind, amount)`,
  `setProgressAtLeast(kind, value)`, `reset()`.
- `state: ContractState` (объект переиспользуется): `index, id, kind,
  title, progress, target, unit, ratio, completedCount, completedSerial,
  lastCompletedId, lastRewardCoins/Trophies/Xp, awardedCoins/Trophies/Xp`.

События мира → прогресс:

- `World.consumeLoot` (только игрок): кристалл/монета/зелье → `onCrystal/
  onCoin/onPotion` + `runStats`.
- `World.killActor` (убийца-игрок) → `onKill`.
- Шаг мира после `updateChest`: рост `player.chests` → `onChest(delta)`.
- `checkBossContact` / `checkBossMines` → `onBossArmor` (в `onBossArmorHit`).
- `markBossDefeated` → `onBossDefeated`.
- `updateRunStats` (каждый боевой шаг): `aliveTime`, дистанция (защита от
  телепортов >300 px), `boostTime` (при `boostActive || freeBoost`),
  `maxLevel` → `onSurvive/onDistance/onBoost/onLevel`.
- `updateRankProgress` (после обновления лидерборда раз в 0.25 с): Топ-5 →
  `onTop5`.

Начисление наград идёт в `SaveSession.finishRun` → `recordRun` (см.
`docs/save-api.md`): `contractCoins/contractTrophies/contractXp` входят в
итог забега и идемпотентны по `runId`. В игре `app.ts` следит за
`world.contractState.completedSerial`: при росте играет `fanfare`, показывает
тост с наградой и обновляет HUD; после завершения забега (`finishRun`)
монеты/кубки/XP записываются в сохранение. При новом забеге (новый `World`
или респавн вне Кампании) трекер сбрасывается на первый контракт.

## 2. Кубки и 7 званий (`src/game/progression.ts`)

`TROPHY_RANKS` (id / звание / порог):

| id | Звание | Кубки |
| --- | --- | --- |
| `young-pilot` | Юный Пилот | 0 |
| `pathfinder` | Следопыт | 100 |
| `hunter` | Охотник | 250 |
| `captain` | Капитан | 450 |
| `arena-master` | Мастер Арены | 700 |
| `squad-commander` | Командир Отряда | 1000 |
| `arena-legend` | Легенда Арены | 1500 |

- `rankIndexForTrophies`, `rankForTrophies`, `nextTrophyRank`,
  `clampTrophies(0..1e9)`.
- `TROPHY_TOP5_REWARD = 5`, `TROPHY_KING_REWARD = 10`,
  `TROPHY_EARLY_DEATH_PENALTY = 10`, `TROPHY_MIN_TIME = 30`,
  `TROPHY_TOP5_MAX_RANK = 5`.
- `trophyDeltaForRun({mode, timePlayed, rank, top5Reached, kingReached})`:
  - `campaign` → 0 (прогресс Кампании — звёзды);
  - `classic`/`treasure`: `kingReached && time ≥ 30` → +10; иначе
    `top5Reached && time ≥ 30` → +5; иначе ранняя смерть
    (`time < 30` и `rank ≤ 0 || rank > 5`) → −10; иначе 0.
  - `World` выставляет `top5Reached`/`kingReached` в `runStats`, только
    когда игрок в Топ-5 (или #1) при `aliveTime ≥ 30` с.
- `applyTrophyDelta(current, delta)` — не ниже 0.
- В `recordRun`: `trophies = clamp(prev + contractTrophies + trophyDelta)`.

## 3. Уровень Пилота 1–50 и XP

- `PILOT_MAX_LEVEL = 50`, `PILOT_LEVEL_UP_COINS = 25`,
  `PILOT_COIN_BONUS_PER_LEVEL = 0.01`, `PILOT_CHEST_EVERY = 5`.
- Кривая: `pilotXpToNext(level) = 100 + 25 × (level − 1)` для 1..49
  (0 на 50); кумулятивный порог `pilotXpThreshold(level) = Σ_{i<level} (100 +
  25(i−1))`; `PILOT_XP_THRESHOLDS[level−1]` — предрассчитанная таблица
  (ур. 1 → 0, ур. 2 → 100, ур. 3 → 225, ур. 5 → 550, ур. 50 → 34 300).
- `pilotLevelForXp(xp)` → 1..50; `pilotCoinMultiplier(level) = 1 + 0.01 ×
  (level − 1)` (максимум ×1.49); `pilotLevelUpCoins(from, to) = 25 ×
  (to − from)`; `pilotChestsForLevels(from, to)` — число кратных 5 в
  `(from, to]`; `pilotXpProgress(xp)` → `{level, into, need}`.
- **XP за забег** (`runXpFor`): `XP_PER_CRYSTAL = 2`, `XP_PER_KILL = 8`,
  `XP_PER_BOSS = 40`, `XP_PER_DISTANCE_PX = 100` (1 XP за каждые 100 px
  дистанции игрока) + XP контрактов (`contractXp`). В `recordRun`
  `baseXp = summary.xp ?? runXpFor({crystals, kills, bosses, distance})`,
  затем `+ contractXp`.
- `applyXpGain(data, gain)` (чистая): добавляет XP, пересчитывает уровень;
  за каждый новый уровень +25 монет, за каждый пересечённый кратный 5
  уровень — +1 Обычный сундук (`save.chests.common++`); `pilotLevel`
  пересчитывается из XP (`pilotLevelForXp`), вход не мутируется.
- **Бонус к монетам:** множитель `pilotCoinMultiplier(уровень до забега)`
  применяется в `recordRun` к наградам (`floor(coinsEarned × mult) +
  floor(contractCoins × mult)`) и даёт бонус к собранным из лута монетам
  забега (`floor(lootCoins × (mult − 1))`), где `lootCoins` — монеты,
  собранные сигналами `coin` за забег (`SaveSession` передаёт `run.coins`).
  +25 монет за новый уровень начисляются сверх множителя.

## 4. Кампания: 3 звезды, уровни, звёздные сундуки и Дорога Кубков

- `STAGE_COUNT = 6`, `STAGE_MAX_STARS = 3`, `TOTAL_MAX_STARS = 18`,
  `FAST_WIN_SECONDS = 90`.
- `starsForCampaignResult(completed, livesLeft, levelTime)`:
  - не пройден → 0;
  - 3 жизни **или** быстрая победа (`levelTime ≤ 90` с, `levelTime > 0`) →
    3;
  - ≥2 жизней → 2;
  - иначе → 1.
  В `World` на победе (`updateCampaignVictory`) считается
  `campaignStars` по `campaign.lives` и `campaignLevelTime` (время уровня от
  `applyCampaignLevel`/`restartLevel` до победы). `campaignLevelTime`
  растёт только в активных фазах (`collect/siren/boss`) и входит в
  `stateHash`.
- `totalStars(stageStars)` — сумма 0..18.
- `stageStars: number[6]` в сохранении: `recordRun` при победе на уровне
  `campaignLevelIndex` (1..6) со `stageStars` 0..3 хранит максимум по
  уровню; поражение/повтор с меньшим результатом звёзды не снижает.
- **Открытие уровней:** `campaign.level` — максимальный открытый уровень
  1..6; на чистом сохранении — 1; победа на уровне L открывает L+1
  (`recordRun` обновляет `campaign.level = max(...)`, `best.campaignLevel`,
  `campaign.complete` на 6-м). Проверка UI/запуска:
  `isCampaignLevelUnlocked(campaign.level, level)`. Старые сохранения v1/v2
  с `campaign.level > 1` мигрируют без потери открытых уровней.
- **Звёздные сундуки** (`STAR_CHEST_THRESHOLDS = [6, 12, 16]`,
  `STAR_CHEST_REWARDS`):

  | Порог | Награда |
  | --- | --- |
  | 6★ | 150 монет, 100 XP, 1 Обычный сундук |
  | 12★ | 300 монет, 200 XP, 1 Обычный + 1 Золотой сундук |
  | 16★ | 500 монет, 300 XP, 1 Обычный + 1 Золотой сундук + **Эгида Титана (Легенда)** |

  `canClaimStarChest(data, threshold)` / `claimStarChest(data, threshold)` —
  награда выдаётся только если `totalStars(stageStars) ≥ threshold` и порог
  не в `claimedStarChests`; иначе `null`. Забранные пороги хранятся в
  `claimedStarChests`.
- **Дорога Кубков** (`TROPHY_ROAD_MILESTONES`, 6 порогов = пороги званий):

  | Порог | Звание | Награда |
  | --- | --- | --- |
  | 100 | Следопыт | 100 монет, 50 XP |
  | 250 | Охотник | 150 монет, 100 XP, 1 Обычный сундук |
  | 450 | Капитан | 200 монет, 100 XP |
  | 700 | Мастер Арены | 250 монет, 150 XP, 1 Обычный сундук |
  | 1000 | Командир Отряда | 350 монет, 200 XP, 1 Золотой сундук |
  | 1500 | Легенда Арены | 500 монет, 300 XP, 1 Золотой сундук + **Реактор «Сверхновая» (Легенда)** |

  `canClaimTrophyReward` / `claimTrophyReward` — один раз (массив
  `claimedTrophyRewards`), требуется `trophies ≥ threshold`.
- Награды сундуков/Дороги начисляются через `grantRewardInPlace`:
  монеты, XP (с уровнями Пилота и их +25 монетами/сундуками), токены
  `chests.common/golden` и предметы экипировки `RewardBundle.items`
  (этап 7В: 16★ → `titan-aegis:legendary:1`, 1500 → `supernova-reactor:legendary:1`).
  Открытие токенов — `openChestToken` в `docs/equipment-api.md`.
  Оба окна прогресса — `ProgressionOverlay` (вкладки «Звания и Кубки» /
  «Звёзды и награды») и `HeaderInfoOverlay` (разделы `rank` / `stars`) —
  показывают награды-реликвии 16★ («Эгида Титана») и 1500 Кубков («Реактор
  «Сверхновая»») через общий `formatRewardBundle`; выдача не изменилась.

## 5. Спутники (`src/game/companions.ts`)

`COMPANION_COUNT = 8`; поля определения: `index, id, title, role,
roleTitle, description, color, symbol, unlockKind ('boss'|'stars'),
unlockValue`; `COMPANION_ROLE_TITLES`: `collector → Сборщик`,
`defender → Защитник`, `hunter → Охотник`.

| id | Имя | Роль | Открытие |
| --- | --- | --- | --- |
| `spark-moth` | Искра | Сборщик | победа над боссом Ур. 1 (Железный Таран) |
| `shell-turtle` | Панцирь | Защитник | победа над боссом Ур. 2 (Токсичная Гидра) |
| `swarm-hawk` | Ястреб | Охотник | победа над боссом Ур. 3 (Королева Роя) |
| `mirage-fox` | Мираж | Сборщик | победа над боссом Ур. 4 (Мираж-Фантом) |
| `frost-owl` | Сова | Защитник | победа над боссом Ур. 5 (Ледяной Император) |
| `titan-wolf` | Волк | Охотник | победа над боссом Ур. 6 (Неоновый Титан) |
| `star-panda` | Панда | Сборщик | 6★ Кампании |
| `star-golem` | Голем | Защитник | 16★ Кампании |

- Справочники: `companionById`, `companionIndexById`, `companionForBossLevel
  (level 1..6)`, `companionsForStars(totalStars)`.
- Сохранение: `unlockedCompanions: string[]` (только известные id, без
  дублей), `activeCompanion: string` (`''` — без спутника; обязан быть
  открыт). `unlockCompanion(data, id)` (API для сундуков 7В), `selectCompanion
  (data, id)`. `recordRun` открывает спутника за победу над боссом
  (`completedLevel` со звёздами > 0) и спутников за сумму звёзд (после
  обновления `stageStars`). В сохранении `activeCompanion` может быть только
  из `unlockedCompanions`.
- Константы поведения: `COLLECTOR_INTERVAL = 0.5`, `COLLECTOR_RADIUS = 150`,
  `COLLECTOR_MAX_ITEMS = 3`; `DEFENDER_INTERVAL = 25`, `DEFENDER_RADIUS =
  220`, `DEFENDER_SHIELD_TIME = 1.5`; `HUNTER_INTERVAL = 1.8`,
  `HUNTER_RADIUS = 200`; следование — `COMPANION_FOLLOW_BACK = 46`,
  `COMPANION_FOLLOW_SIDE = 28`, `COMPANION_FOLLOW_LERP = 6`.
- Исполнение в `World` (без аллокаций):
  - `updateCompanion(dt)`: сглаженное `lerp`-следование к точке позади/сбоку
    от головы (`k = min(1, dt × 6)`), затем роль по таймеру.
  - **Сборщик** (`companionCollect`): раз в 0.5 с находит до 3 ближайших
    монет/кристаллов в радиусе 150 от спутника (перебор пула лута,
    детерминированно по id при равных расстояниях) и передаёт их игроку
    через `consumeLoot` (сигналы, рост массы, контракты).
  - **Защитник** (`companionDefend`): раз в 25 с ищет ближайший ледяной
    снаряд/змеёныша в радиусе 220 от спутника; при цели сбивает/убивает с
    дропом; без цели даёт мини-щит — `player.invulnUntil = max(invulnUntil,
    time + 1.5)` (не расходует `shieldCharges`).
  - **Охотник** (`companionHunt`): раз в 1.8 с убивает ближайшего змеёныша
    в радиусе 200; без цели заряд сохраняется (таймер на пороге).
- Визуал: `World.companionVisualState` (переиспользуется: `active, id,
  index, role, x, y, shieldFlash, pulse`), спрайт `atlas.companions[index]`,
  `Renderer.drawCompanion` (только `drawImage`, плюс вспышка `effects.orb`
  при `shieldFlash > 0`).
- `WorldOptions.companion` и `World.setCompanion(id)`; `World.companionId`.
  При выборе в гараже `app.ts` коммитит сохранение и вызывает
  `world.setCompanion(next.activeCompanion)`; новый мир создаётся с
  `companion: saveData.activeCompanion`.

## 6. HUD и окна прогресса

- `ProgressHud` (`src/ui/progress-hud.ts`): DOM-чип `.progress-hud` под
  левой канвас-панелью (не пересекается с нижними баннерами 7А):
  строка контракта с полосой прогресса, строка «Кубки N · Звание»,
  «Пилот Ур. N · into/need XP» с полосой; обновление раз в 0.25 с в
  `render` (текст меняется только при изменении значений). `showToast(text)`
  — временное сообщение (2.6 с) при выполнении контракта/получении награды.
  Скрыт в меню (`[data-screen="menu"]`) и при открытом перк-оверлее
  (`[data-perk="1"]`).
- `ProgressionOverlay` (`src/ui/progression.ts`), вкладки
  `data-progress-tab = rank | pilot | stars`:
  - **Звания и Кубки**: текущее звание, кубки, прогресс до следующего,
    список 7 званий, Дорога Кубков (`.trophy-reward[data-threshold]`) с
    кнопками `button[data-action="claim-trophy"]` («Забрать награду» /
    «Получено», disabled если порог не достигнут/забран);
  - **Уровень Пилота**: уровень 1–50, XP-бар, бонус к монетам, описание
    правил, счётчики Обычных/Золотых сундуков;
  - **Звёзды и награды**: `X/18`, 6 уровней (`.star-level[data-level]`,
    звёзды ★/☆, кнопка `button[data-action="play-campaign-level"]` для
    открытых, «Закрыто» для остальных), 3 звёздных сундука
    (`.star-chest[data-threshold]`, `button[data-action="claim-star"]`).
  - Открывается кнопкой меню `.menu-progress-button`
    (`data-menu-action="open-progress"`) или `__snakeArenaDebug.openProgress`.
- **Гараж**: секция «Спутники · открыто X/8» (`.garage-companion
  [data-action="select-companion"][data-id]`), кнопка «Без спутника»
  (`data-id=""`), закрытые спутники disabled с подсказкой условия открытия.
- **Данные для кликабельной шапки меню 7В (реализовано в 7В):**
  `menuHeaderSummary(data)` из
  `src/save/progression.ts` экспортируется через `src/save/index.ts` и
  возвращает `{ coins, trophies, rankId, rankTitle, nextRankTitle,
  nextRankAt, pilotLevel, xp, xpIntoLevel, xpToNext, coinBonusPercent, stars,
  maxStars, commonChests, goldenChests, activeCompanionId,
  activeCompanionTitle }`; `pilotBonusPercent(data)`, `runXpFromStats`,
  `stageStarsFor`, `trophiesAfterDelta`, `starChestDefinitions` также
  экспортированы.

## 7. События мира и идемпотентность

- Счётчики забега `World.runStats` (объект переиспользуется): `crystals,
  coins, potions, chests, kills, bosses, bossArmorHits, distance, boostTime,
  aliveTime, maxLevel, top5Reached, kingReached`. Сбрасываются в
  `resetRunState()` при респавне вне Кампании и в новом `World`.
- `app.ts` передаёт в `SaveSession.finishRun` (`RunFinishInput`):
  `rank`, `timePlayed` (`aliveTime`), `top5Reached`, `kingReached`, `xp`
  (`runXpFor` по `runStats`), `distance`, `contracts`, `contractCoins`,
  `contractTrophies`, `contractXp`, а для Кампании — `campaignLevelIndex`,
  `livesLeft`, `levelTime`, `stageStars`; `lootCoins` берётся из
  `SaveSession` (монеты сигналов `coin`).
- `recordRun` применяет всё одной чистой операцией и идемпотентен по
  `runId`: повторный `finishRun`/`recordRun` с тем же `runId` (включая
  reload через `serializeSave → parseSave`) не дублирует кубки, XP, звёзды,
  спутников, сундуки, медали и монеты.
- Минимальные медали (`medals: string[]`): `first-blood` (kills > 0),
  `boss-slayer` (bosses > 0), `top5`, `arena-king`, `campaign-hero`
  (кампания пройдена), `star-master` (≥16★), `pilot-10`, `pilot-50`,
  `arena-legend` (≥1500 кубков).

## 8. Тесты

- `tests/game/contracts.test.ts` (16): 12 типов, прогресс/награда/следующий,
  цикл и детерминизм, `reset`, события мира по всем видам (кристаллы, монеты,
  убийства, сундуки, броня, время, уровень, зелья, буст, Топ-5, босс,
  дистанция).
- `tests/game/progression.test.ts` (15): 7 званий и границы, дельта кубков
  (+5/+10/−10/0/кампания), клампы, кривая Пилота 1–50, границы уровней,
  +25/+1%, каждый 5-й сундук, XP забега, 3 звезды/быстрая победа, сумма
  звёзд, звёздные сундуки, Дорога Кубков, открытие уровней.
- `tests/game/companions.test.ts` (10): 8 определений/роли, открытие за
  боссов и звёзды, `setCompanion`, `stateHash`, роли Сборщика/Защитника
  (щит 1.5 с, снаряд, миньон)/Охотника (заряд сохраняется), сглаженное
  следование.
- `tests/save/progression-save.test.ts` (15): кубки, XP/уровни/множитель,
  `applyXpGain` до 50 уровня и сундуков, звёзды/уровни/спутники за боссов и
  звёзды, `unlockCompanion`/`selectCompanion`, звёздные сундуки и Дорога
  Кубков «один раз», `menuHeaderSummary`, идемпотентность `recordRun` и
  `SaveSession.finishRun` после reload.
- `tests/ui/progression-ui.test.ts` (6): `PerkChoiceOverlay`,
  `ProgressionOverlay` (3 вкладки, кнопки, disabled, запуск уровня),
  `ProgressHud`, модальность `perkOpen`.
- `tests/save/save-v3-migration.test.ts` (7), `tests/save/storage.test.ts`
  (12): схема v3 и миграции v0/v1/v2 → v3, `debugHud`, битый JSON, клампы,
  глубокая копия.
