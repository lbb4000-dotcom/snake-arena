# Equipment API — арсенал 7В: 4 слота × 12 предметов × 4 редкости, сундуки и слияние

Файлы:

| Файл | Назначение |
| --- | --- |
| `src/game/equipment.ts` | Чистый каталог 12 предметов и 4 редкостей, формулы ТТХ, ключи `item:rarity:level`, `resolveEquipment`, сундуки/pity, `EquipmentState` и визуальный снимок |
| `src/save/equipment.ts` | Чистые операции сохранения: экипировка, прокачка 1–5, слияние 3→1, покупка/открытие сундуков, выдача предметов |
| `src/game/world.ts` | Применение экипировки в шаге `World.step()`, ударные волны, мини-мины, порог пожирания, `stateHash` |
| `src/game/actor.ts`, `src/game/boost.ts`, `src/game/magnet.ts`, `src/game/campaign.ts` | Множители буста/регена, точечное притяжение лута, дополнительные жизни Кампании |
| `src/game/progression.ts` | Награды 16★ (Эгида Титана) и 1500 Кубков (Реактор «Сверхновая») — поле `RewardBundle.items` |
| `src/render/atlas.ts`, `src/render/renderer.ts` | 48 спрайтов предметов + `effects.blade/wave/miniMine`; отрисовка экипировки через `drawImage` |
| `src/ui/garage.ts`, `src/ui/chest-reveal.ts`, `src/ui/how-to-play.ts`, `src/ui/header-info.ts` | Гараж (инвентарь/слоты/сундуки/Витрина Мечты), экран открытия сундука, памятка, окна кликабельной шапки |
| `src/style.css` | Стили новых секций и оверлеев |

Модуль `src/game/equipment.ts` чистый: без DOM, таймеров и `Math.random`.
Случайность сундуков идёт только через `Rng`; `World.step()` не выполняет аллокаций
(пул мини-мин — фиксированные `Float32Array`/`Uint8Array` на 8 слотов).

## 1. Каталог: 4 слота × 12 предметов × 4 редкости = 48 вариантов

Слоты (`EQUIPMENT_SLOTS`): `weapon` (Оружие носа), `armor` (Броня корпуса),
`tail` (Хвостовой реактор), `core` (Квантовое ядро). Редкости (`EQUIPMENT_RARITIES`):
`common` Обычный, `rare` Редкий, `epic` Эпик, `legendary` Легенда.

| Слот | Предмет (id) | Уникальная механика |
| --- | --- | --- |
| `weapon` | Плазменные Клыки (`plasma-fangs`) | Периодический удар головой по площади: урон длине и замедление ботов (`bot.level ≤ player.level + 1`), сбивание снарядов и змеёнышей |
| `weapon` | Крио-Жало (`cryo-sting`) | Аура вокруг головы замедляет попавших ботов (`slowUntil = time + cryoSlowDuration`) |
| `weapon` | **Квантовый Клинок Всевластия** (`quantum-blade`) | При бусте энергомеч перед головой рубит ледяные снаряды и миньонов; **на Легенде** порог пожирания `+2 → +1` уровня |
| `armor` | Карбон-Чешуя (`carbon-scales`) | Снижает потерю хвоста при подрезке и продлевает неуязвимость щита/подрезки |
| `armor` | Анкило-Панцирь (`ankylo-shell`) | Раз в `autoShieldInterval` секунд автоматически ставит щит (`shieldCharges = 1`), если щита нет |
| `armor` | **Эгида Титана** (`titan-aegis`) | +1 жизнь в Кампании (`lives = 3 + 1`) **на Легенде**; при потере жизни/щита — волна отброса ботов, босса и миньонов в пределах арены |
| `tail` | Форсаж Раптора (`raptor-overdrive`) | Повышает базовую скорость и скорость буста, снижает расход энергии буста |
| `tail` | Вихрь-Турбина (`vortex-turbine`) | Притягивает лут к хвосту и периодически ранит/замедляет ботов, убивает миньонов у хвоста |
| `tail` | **Реактор «Сверхновая»** (`supernova-reactor`) | При бусте каждые ~0.6 с роняет мини-мину за хвостом (пул ≤8, жизнь 4 с, клэмп в арену); мина бьёт ботов, миньонов и броню босса с кулдауном 0.8 с |
| `core` | Ядро Алчности (`greed-core`) | +% монет: накопитель дублирует монеты при сборе и увеличивает дроп монет с убийств |
| `core` | Ядро Магнита (`magnet-core`) | Усиливает активный магнит и даёт постоянный пассивный магнит вокруг головы |
| `core` | **Сердце Метатрона** (`metatron-heart`) | Ускоряет зарядку (регенерация энергии, шоковая аура, таймеры экипировки) и периодически выпускает ударную волну по ботам, миньонам, снарядам и броне босса |

4 легендарных предмета (`relic: true`) — Витрина Мечты; их Легендарные версии
(`isLegendaryRelic`, `relicKey`) и есть 4 Легендарные Реликвии.

### Ключи вариантов

`equipmentKey(itemId, rarityIndex, level)` → `"<itemId>:<rarity>:<level>"`,
например `plasma-fangs:rare:2`, `titan-aegis:legendary:1`.
`parseEquipmentKey(key)` принимает только канонический ключ (редкость из
`common|rare|epic|legendary`, уровень `1..5`, `itemId` из каталога); старые
v3-заготовки (`nose-plasma-fangs`, `core-greed`) возвращают `null`.
`resolveEquipment(inventory.items, equipped.slots)` надевает предмет только
если ключ канонический, предмет относится к этому слоту и количество в
инвентаре `> 0`.

### Формулы ТТХ

`scale = RARITY_SCALES[rarity] × (1 + 0.15 × (level − 1))`,
где `RARITY_SCALES = [1, 1.3, 1.7, 2.2]` (Обычный ×1.0 → Легенда ×2.2),
уровень 1..5 даёт ×1.0 → ×1.60 (`ITEM_LEVEL_STEP = 0.15`).
`variantScale(rarityIndex, level)` и `equipmentStats(itemId, rarityIndex, level)`
возвращают те же значения (для UI/тестов).

| Предмет | Формулы (при `scale`) |
| --- | --- |
| Плазменные Клыки | `fangsDamage = 18×scale` px длины бота; `fangsRadius = 26×scale`; интервал `0.5/√scale` с; замедление `0.8` с |
| Крио-Жало | `cryoRadius = 34×scale`; `cryoSlowDuration = 1.5×scale` с (скорость бота ×0.5) |
| Квантовый Клинок | `bladeLength = 52×scale`; `bladeRadius = 20×scale`; `eatGap = 1` только при `rarity = legendary`, иначе `2` |
| Карбон-Чешуя | `damageReduction = min(0.6, 0.12×scale)`; `protection = min(0.5, 0.15×scale)` |
| Анкило-Панцирь | `autoShieldInterval = 18/scale` с |
| Эгида Титана | `extraLives = 1` только на Легенде; `shockwaveRadius = 260×scale`; `shockwavePush = 180×scale` |
| Форсаж Раптора | `speedBonus = min(0.15, 0.02×scale)`; `boostSpeedBonus = min(0.4, 0.08×scale)`; `boostDrainReduction = min(0.5, 0.06×scale)` |
| Вихрь-Турбина | `vortexRadius = 110×scale`; `vortexPull = 320×scale` px/с; `vortexDamage = 10×scale`; интервал `0.8/√scale` с |
| Реактор «Сверхновая» | `supernovaInterval = 0.6` с; `supernovaRadius = 44×scale`; `supernovaDamage = 22×scale`; `supernovaMineLife = 4` с; кулдаун мины `0.8` с |
| Ядро Алчности | `coinBonus = 0.10×scale` (доля: Обычный Ур.1 +10%, Легенда Ур.5 +35.2%) |
| Ядро Магнита | `magnetBonus = 120×scale`; `passiveRadius = 70×scale`; `passiveSpeed = 260×scale` |
| Сердце Метатрона | `energyRegenBonus = 0.15×scale`; `chargeRateBonus = 0.15×scale` (`chargeRate = 1 + бонус`); `heartWaveRadius = 150×scale`; `heartWaveCooldown = 4/√scale` с; `heartWaveDamage = 16×scale` |

`equipmentStatSummary(itemId, rarityIndex, level)` даёт короткую строку ТТХ
для карточек гаража и экрана сундука.

## 2. Применение в `World`

`WorldOptions.equipment?: EquipmentLoadout | null`; `World.setEquipment(loadout)`
меняет экипировку в рантайме (гараж). `EquipmentState` (`world.equipment`)
хранит `has/itemIndex/rarityIndex/level` по 4 слотам, агрегированные ТТХ и
таймеры; `world.equipmentVisualState` — переиспользуемый снимок для рендера.

- **Статы игрока (`applyPlayerStats`)**: `player.baseSpeed = 160 × speedScale ×
  (1 + speedBonus)`; `player.boostSpeedScale = 1 + boostSpeedBonus`;
  `player.boostDrainScale = max(0.25, 1 − boostDrainReduction)`;
  `player.energyRegenScale = 1 + energyRegenBonus`;
  `player.invulnScale = effectScale × (1 + protection)`.
  `Actor.update`/`updateBoostState` используют эти множители (аргументы по
  умолчанию `1` сохраняют поведение без экипировки).
- **Плазменные Клыки**: таймер копится `dt × chargeRate`; при срабатывании боты
  в радиусе `headRadius + fangsRadius + bot.headRadius` (уровень не выше
  `player.level + 1`) теряют `fangsDamage` длины (не ниже 120 px) и получают
  `slowUntil = time + 0.8`; `projectilesOnContact`/`youngOnContact` в том же
  радиусе.
- **Крио-Жало**: каждый шаг ботам в радиусе `headRadius + cryoRadius +
  bot.headRadius` продлевается `slowUntil = time + cryoSlowDuration`.
- **Квантовый Клинок**: при `boostActive || freeBoost` `bladeActive = true`;
  вдоль отрезка от `headRadius×0.5` до `+bladeLength` (5 точек) вызываются
  `projectilesOnContact` и `youngOnContact` с радиусом `bladeRadius`.
  Порог пищевой цепочки: `World.eatGapFor(actor)` возвращает `equipment.eatGap`
  для игрока (1 с Легендарным Клинком, иначе `FOOD_CHAIN_LEVEL_GAP = 2`) и `2`
  для ботов; используется в `checkCollisions` (голова/тело) и `handleHeadOn`.
- **Карбон-Чешуя**: в `handleTailCut` подрезка = `max(TAIL_CUT_MIN_CUT ×
  (1 − damageReduction), length × 0.25 × (1 − damageReduction))`; защита входит
  в `player.invulnScale` (щит 1.5 с и подрезка 1 с умножаются на `1 + protection`).
- **Анкило-Панцирь**: пока `shieldCharges === 0`, таймер копится `dt × chargeRate`;
  при достижении интервала выдаётся `shieldCharges = 1`, таймер сбрасывается,
  `autoShieldFlash = 0.6` с. При активном щите таймер не растёт.
- **Эгида Титана**: `Campaign.setExtraLives(1)` → `startLevel` ставит
  `lives = 3 + 1`; при смене экипировки разница применяется к текущим жизням.
  Снятие бонуса (`delta < 0`) не опускает текущие жизни ниже 1 (в фазе `boss`
  игрок не застревает с `lives = 0` без поражения); повторное надевание снова
  добавляет бонус, старт уровня даёт `3 + extraLives`.
  При потере щита (`handleTailCut`/`handleLethal`, ветка `shieldCharges > 0`) и
  при смерти в Кампании (`handleCampaignPlayerDeath`, до `loseLife()`) вызывается
  `triggerShockwave(x, y, shockwaveRadius, shockwavePush)`: боты и миньоны в
  радиусе отбрасываются `push` px с `snake.reset` и клэмпом в арену; босс
  телепортируется (`boss.teleportTo`) на `push` px с клэмпом; радиус арены не
  меняется. Визуал — кольцо `effects.wave`, `shockwaveTimer = 0.45` с.
- **Форсаж Раптора**: базовые и бустовые множители из `applyPlayerStats`;
  расход энергии буста снижается (`BOOST_DRAIN_PER_SEC × boostDrainScale`).
- **Вихрь-Турбина**: каждый шаг `MagnetSystem.applyPull(tailX, tailY, loot, dt,
  vortexRadius, vortexPull)` тянет лут к хвосту; каждые `vortexInterval` с
  боты в радиусе хвоста теряют `vortexDamage` и замедляются на 0.8 с,
  `youngOnContact` убивает миньонов у хвоста.
- **Реактор «Сверхновая»**: при бусте таймер копится `dt × chargeRate`; при
  достижении 0.6 с `spawnSupernovaMine()` ставит мину в точку хвоста (или позади
  головы), клэмп `arena.clampInto` с отступом `supernovaRadius + 4`; пул ≤8.
  `updateSupernovaMines(dt)`: жизнь уменьшается, по истечении 4 с мина
  освобождается; при `mineCooldown <= 0` мина один раз проверяет ботов
  (`shrinkBot(supernovaDamage)` + замедление), миньонов (`youngOnContact`) и
  голову босса (`boss.hitArmor(time, 'mine')` → `applyBossArmorHit`), после
  срабатывания ставит `mineCooldown = 0.8` с. Один проход на мину за шаг —
  двойного срабатывания за тик нет; кулдаун босса 1 с дополнительно защищает
  броню.
- **Ядро Алчности**: при сборе монеты игроком `coinAccumulator += coinBonus`;
  при достижении `1 − 1e-9` выдаётся дополнительный сигнал `coin` (+1 монета,
  `runStats.coins++`, контракт `onCoin`) и аккумулятор уменьшается на 1.
  Дроп монет с убийств умножается на `1 + coinBonus` (вместе с перком
  «Бронебойный хвост»: `1.4 × (1 + coinBonus)`).
- **Ядро Магнита**: в шаге 9 при `effects.magnet` вызывается
  `applyPassive(player, loot, h, magnetBonus, maxSpeed)` (расширяет активный
  магнит); без зелья — `applyPull(head.x, head.y, loot, h, passiveRadius ×
  reachScale, passiveSpeed)`.
- **Сердце Метатрона**: `chargeRate` ускоряет регенерацию энергии
  (`energyRegenScale`), накопление `perks.shockTimer` (шоковая аура) и таймеры
  экипировки; `heartTimer` копится `dt × chargeRate`; при достижении
  `heartWaveCooldown` и наличии цели (`heartWaveHasTargets`: бот/босс/миньон/
  снаряд в радиусе `heartWaveRadius`) вызывается `applyHeartWave`: урон и
  замедление ботам, `projectilesOnContact`, `youngOnContact`, `boss.hitArmor`
  (если босс в радиусе), визуальное кольцо; таймер сбрасывается в 0 (кулдаун).
- **Сброс транзиента**: `resetRunState()` (новый забег classic) и
  `applyCampaignLevel()` очищают мины/таймеры экипировки, ТТХ сохраняются.
- **`stateHash`** включает слоты (`has/itemIndex/rarityIndex/level`), таймеры,
  аккумулятор монет, `bladeActive`, серийник/таймер волны, `mineCursor` и
  активные мины; также `Campaign.extraLives`.

## 3. Легендарные Реликвии и пути получения (Витрина Мечты)

| Реликвия | Ключ | Путь получения |
| --- | --- | --- |
| Квантовый Клинок Всевластия | `quantum-blade:legendary:1` | Золотой сундук: легендарный пул (50% Клинок / 50% Сердце), в т.ч. гарантия на 5-м золотом |
| Эгида Титана | `titan-aegis:legendary:1` | Звёздный сундук **16★** (награда `STAR_CHEST_REWARDS[16]` содержит `items`) |
| Реактор «Сверхновая» | `supernova-reactor:legendary:1` | Дорога Кубков **1500 Кубков** (награда `TROPHY_ROAD_MILESTONES[1500]` содержит `items`) |
| Сердце Метатрона | `metatron-heart:legendary:1` | Золотой сундук: легендарный пул (50% Клинок / 50% Сердце) |

`RewardBundle.items?: readonly { key: string; count: number }[]`;
`grantRewardInPlace` добавляет предметы через `addItemInPlace` (валидный
канонический ключ). `claimStarChest(data, 16)` и `claimTrophyReward(data, 1500)`
выдают соответствующие реликвии один раз (идемпотентность по
`claimedStarChests`/`claimedTrophyRewards`). Оба окна прогресса
(`ProgressionOverlay` и `HeaderInfoOverlay`) показывают эти награды через
общий `formatRewardBundle`. Витрина Мечты (`hasLegendaryRelicInInventory`)
считает реликвию полученной при наличии любой Легендарной версии любого
уровня (после прокачки `:legendary:2..5` статус «Получено» сохраняется).

## 4. Прокачка 1–5 и слияние 3→1

- Уровни предмета 1..5 (`ITEM_LEVEL_MIN/MAX`), цены перехода
  `ITEM_LEVEL_UP_COSTS = [60, 120, 220, 360]` (1→2 … 4→5), `itemUpgradeCost(level)`
  → `null` на максимуме. ТТХ растут ×1.15 за уровень.
- `upgradeItem(data, key)` (чистая): проверяет ключ, наличие, не максимум и
  `coins >= price`; списывает монеты, переносит 1 копию из `...:level` в
  `...:level+1` (если копия была последней — удаляет старый ключ), обновляет
  `equipped.slots[slot]`, если прокачан надетый вариант. Вход не мутируется;
  при отказе `null`.
- `canMergeItems(data, key)` / `mergeItems(data, key)`: 3 копии одного предмета
  одной редкости → 1 копия следующей редкости **с тем же уровнем**; Легенда не
  сливается (`rarityIndex >= 3` → отказ); при `< 3` копий — `null`; операция
  атомарна (валидация до клонирования). Если сливается надетый вариант,
  `equipped.slots[slot]` указывает на новый ключ; остальные слоты не меняются.
- `equipItem(data, key)` — надеть предмет в его слот (нужен канонический ключ и
  количество > 0); `unequipSlot(data, slot)` — снять (пустой слот → `null`).
  `equipmentLoadoutFromSave(data)` строит `EquipmentLoadout` для `World`.
- `equippedSlotCount(data)`, `itemLevelUpPrice(key)` — помощники UI/тестов.

## 5. Квантовые сундуки и `chest_pity`

- Цены (`CHEST_PRICES`): Обычный **120** монет, Золотой **320** монет.
- Веса редкостей (`ChestRarityWeights`, сумма 100):
  - Обычный (`COMMON_CHEST_WEIGHTS`): Обычный 70, Редкий 23, Эпик 6, Легенда 1;
  - Золотой (`GOLDEN_CHEST_WEIGHTS`): Обычный 35, Редкий 40, Эпик 20, Легенда 5;
  - Гарантия (`GOLDEN_PITY_WEIGHTS`): Эпик 80, Легенда 20 (Обычный/Редкий 0).
- `rollChestRarity(kind, pity, rng)`:
  - `golden`: если `chestPity >= 4` (5-й золотой) — гарантированный
    Эпик/Легенда, `nextPity = 0`, `guaranteed = true`; иначе веса Золотого и
    `nextPity = min(4, pity + 1)`;
  - `common`: веса Обычного, `chestPity` не меняется.
  `CHEST_PITY_LIMIT = 4`, `CHEST_PITY_GUARANTEE_EVERY = 5`.
- `rollChestItem(rarityIndex, rng)`: для Легенды пул `GOLDEN_LEGENDARY_POOL =
  ['quantum-blade','metatron-heart']`; остальные редкости — равновероятно среди
  12 предметов.
- `buyChest(data, kind, rng)`: проверяет цену, списывает монеты, добавляет
  `item:rarity:1` в инвентарь, обновляет `chestPity`; возвращает
  `{ save, result }` или `null` (мало монет/неизвестный вид). `result`
  (`ChestOpenResult`) содержит `kind, rarity, rarityIndex, itemId, itemTitle,
  itemColor, itemSymbol, slotTitle, itemKey, level, guaranteed, companionId,
  companionTitle, pityBefore, pityAfter, source, spentCoins, statSummary`.
  `slotTitle` — название слота (`SLOT_TITLES[item.slot]`: Оружие носа / Броня
  корпуса / Хвостовой реактор / Квантовое ядро), а не название предмета.
- `openChestToken(data, kind, rng)`: открывает токен из `save.chests.common/
  golden` (награды 7Б: уровни Пилота, звёздные сундуки, Дорога Кубков) без
  списания монет; пустой токен → `null`. При покупке токены не тратятся.
- Шанс открыть спутника (`CHEST_COMPANION_CHANCE`): Обычный 8%, Золотой 20%
  (только если есть закрытые спутники; выбор детерминирован `rng`).
- Счётчик `chestPity` (0..4) хранится в Save v3 и виден игроку в гараже
  (`.garage-chest-pity`: «Гарантия Золотого сундука: X/4 · осталось N золотых
  до Эпик/Легенды»), в окне «Монеты» шапки и на экране открытия.

## 6. Сохранение (Save v3, обратная совместимость)

Структура v3 не менялась: `inventory: { items: Record<string, number> }`,
`equipped: { slots: Record<string, string> }`, `chestPity: 0..4`. Активное
использование:

- ключ инвентаря — `item:rarity:level` (значение — количество копий, целое
  0..1e9); лимит ключей в `normalizeInventory` поднят до **512**
  (`MAX_INVENTORY_KEYS`), длина ключа ≤ 48 — новые ключи помещаются;
- `equipped.slots` — `weapon|armor|tail|core` → канонический ключ;
- `chestPity` — счётчик pity Золотого сундука, 0..4;
- `chests.common/golden` — токены сундуков 7Б, открываются `openChestToken`;
- `unlockedCompanions` — может пополняться из сундуков.

Миграция `v0/v1/v2 → v3` не изменилась и сохраняет монеты/скины/рекорды/
прогресс; старые v3-заготовки с произвольными ключами (`nose-plasma-fangs`,
`core-greed`) нормализуются и сохраняются как есть, но `resolveEquipment`
игнорирует их (слот остаётся пустым). Битый JSON → `createDefaultSave()`.
`cloneSave` глубоко копирует `inventory.items` и `equipped.slots`.

## 7. Визуал: Sprite Atlas и рендерер

- `SpriteAtlas.equipment`: **48** спрайтов (`itemIndex × 4 + rarityIndex`),
  `paintEquipmentIcon(ctx, itemIndex, rarityIndex)` рисует форму по слоту
  (клинок/щит/сопло/гексагон), внутренний рисунок по варианту предмета и
  цвет редкости (`RARITY_COLORS`), у Легенды — золотые лучи и усиленное
  свечение (только при построении атласа). Дополнительно в `effects`:
  `blade` (энергомеч), `wave` (кольцо волны), `miniMine` (мини-мина);
  `EFFECT_SPRITES = 14`.
- `Renderer.drawSnake` для игрока вызывает `drawPlayerEquipment`: ядро-аура
  (`equipmentVisualState.coreIcon`, `lighter` + орбита), энергомеч при бусте
  (`effects.blade`), оружие у головы (`weaponIcon`), броня на корпусе
  (`armorIcon`, точка тела на 38% длины), реактор у хвоста (`tailIcon`),
  вспышка авто-щита (`autoShieldFlash`). `drawEquipmentEffects` рисует
  мини-мины (`effects.miniMine`, пул из `mineX/mineY/mineLife/mineMaxLife`) и
  кольцо ударной волны (`effects.wave`).
- Только `drawSprite` → `ctx.drawImage` из атласа; в `renderer.ts`
  нет `shadowBlur`, `createRadialGradient`, `.map/.filter/.slice` и новых
  `arc()`; в кадре 0 аллокаций (снимок `equipmentVisualState` переиспользуется,
  мини-мины копируются в фиксированные массивы). Цвета скинов (включая Artem
  Edition) не изменяются.

## 8. UI гаража, шапки и памятки

- **Гараж** (`GarageOverlay`): секции «Экипировка · 4 слота × 12 предметов ×
  4 редкости» (4 строки слотов `.garage-equip-slot[data-slot]` с кнопкой
  «Снять`; карточки инвентаря `.garage-item[data-key][data-item][data-slot]
  [data-rarity][data-level]` с ТТХ, `×count`, кнопками `equip-item`
  («Надеть»/«Надето»), `upgrade-item` («Ур. +1 · цена»/«МАКС»),
  `merge-items` («Слить 3→1 · Обычный → Редкий» / счётчик `(N/3)` / «Легенда
  не сливается»)), «Квантовые сундуки» (2 карточки `.garage-chest[data-kind]`
  с ценами, весами, токенами, кнопками `buy-chest` и `open-chest` и счётчиком
  `.garage-chest-pity`) и «Витрина Мечты · Легендарные Реликвии» (4 карточки
  `.relic-card[data-item]` с эффектом, путём получения и статусом
  «Получено»/«Не получено»).
- **Экран открытия** (`ChestRevealOverlay`): `.chest-reveal-overlay` →
  `.chest-reveal-panel[data-rarity][data-item][data-guaranteed]` с лучами,
  заголовком «ОБЫЧНЫЙ/ЗОЛОТОЙ СУНДУК ОТКРЫТ!», редкостью, иконкой-символом,
  названием, слотом/уровнем, ТТХ, плашкой «ГАРАНТИРОВАННЫЙ ДРОП», строкой
  спутника и счётчиком гарантии; кнопка `.chest-reveal-close` «Забрать»,
  закрытие также по фону/Escape/Back (модальный слой `chestRevealOpen`
  поверх гаража, гараж остаётся открытым).
- **Кликабельная шапка меню** (`MenuOverlay` + `HeaderInfoOverlay`): 4 кнопки
  `.menu-header-stat[data-header-stat=rank|pilot|stars|coins]` (реальные
  `<button>`, `aria-haspopup="dialog"`, `aria-expanded`) с данными
  `menuHeaderSummary`; клик открывает `.header-info-overlay` с разделом:
  «Звание и Кубки» (текущее звание, 7 званий `.header-rank-row`, 6 наград
  Дороги Кубков `.header-road-row`), «Уровень Пилота» (уровень, XP, бонус,
  сундуки), «Звёзды и награды» (`X/18`, 6 уровней, 3 звёздных сундука),
  «Монеты и баланс» (баланс, цены сундуков 120/320, гарантия, способы
  заработка). Закрытие: `.header-info-close`, клик по фону, Esc; фокус на
  кнопке закрытия; `aria-expanded` синхронизируется.
- **«? Как играть»** (`HowToPlayOverlay`, `HOW_TO_PLAY_BLOCKS` — 8 блоков):
  кнопка `.menu-help-button` в Меню и `.pause-overlay button[data-action="help"]`
  в Паузе открывают `.howto-overlay` с блоками `controls, loot, evolution,
  bosses, perks, contracts, garage, updates`; прокрутка на телефоне, закрытие
  `.howto-close`, фоном или Esc; пауза/мультитач/Back не ломаются (оверлей
  входит в `ModalState.helpOpen`, Back закрывает его первым, Esc закрывает его
  вместо resume/pause).
- **Итоги Арены** (`BlitzResultsOverlay`): добавлены `.blitz-results-summary`
  (`.blitz-summary-row[data-summary=maxLevel|contracts|coins|xp|trophies]`):
  «Ур. N», контракты, `+монеты`/`−монеты`/`0` (фактическая net-дельта),
  `+XP XP`, `±Δ Кубков`, а также кнопка
  `button[data-action="garage"]` «В Гараж» рядом с «Играть снова» и «В меню»;
  колбэк `onGoGarage` уводит в меню и открывает Гараж. `World.result`
  (`TreasureResult`) дополнен полями `maxLevel, contracts, coins, xp, trophies`
  (базовый XP и дельта Кубков для Blitz); `app.ts` поверх показывает фактические
  net-дельты сохранения (`lastBlitzGains` + флаг `recorded` успешного
  `SaveSession.finishRun`, `blitzSummaryDelta`), без fallback на gross
  `world.result.coins`: траты в гараже во время Blitz дают отрицательную или
  нулевую дельту монет.
- `PauseCallbacks.onOpenHelp?`, `MenuCallbacks.onOpenHeaderInfo?`,
  `MenuCallbacks.onOpenHelp?` — опциональные колбэки для совместимости.

## 9. Тесты

- `tests/game/equipment.test.ts` (14): каталог 4×12×4 = 48, названия, слоты
  (`SLOT_TITLES`) и 4 реликвии, ключи/ТТХ всех вариантов, точные значения и
  единицы всех 48 вариантов (12×4, Ур. 1, литеральные строки Обычный/Легенда),
  монотонность по редкости/уровню и кэпы, `hasLegendaryRelicInInventory`,
  порог Клинка `+1` только на Легенде, Эгида `+1` жизнь только на Легенде,
  отклонение неверных ключей и v3-заготовок, `resolveEquipment`,
  `EquipmentState`, цены/веса сундуков, pity 5-го золотого на разных сидах,
  легендарный пул.
- `tests/game/equipment-effects.test.ts` (17): Клыки (урон/замедление/снаряд/
  миньон), Крио-Жало, Клинок (меч при бусте, рубка снарядов/миньонов, порог
  `+1` на Легенде против `+2` без/с Эпиком), Карбон-Чешуя (подрезка/защита),
  Анкило-Панцирь (авто-щит через 18 с), Эгида (+1 жизнь в Кампании, волна при
  щите и при потере жизни, арена цела, снятие на 1 жизни в boss не даёт 0 и
  повторное надевание/рестарт дают корректные жизни), Форсаж Раптора
  (скорость/буст/расход), Вихрь-Турбина (притяжение/урон), Сверхновая (мины
  при бусте, клэмп, пул ≤8, жизнь 4 с, урон боту и боссу без двойного
  срабатывания), Ядро Алчности (10 монет → 11), Ядро Магнита
  (активный/пассивный), Сердце Метатрона (реген/зарядка/волна/кулдаун).
- `tests/save/equipment-save.test.ts` (10): `equipItem`/`unequipSlot`,
  прокачка 1→5 (списание, перенос копии, equipped, максимум/нехватка монет),
  слияние 3→1 (4 копии, ровно 3, equipped, Легенда, цепочка), сундук
  `buyChest` (цены/списание/предмет/pity), `slotTitle` — точные названия всех
  4 слотов, pity 5-го золотого и сброс, `openChestToken` (токены без монет),
  реликвии за 16★ и 1500, совместимость v3-заготовок и миграция v2→v3, битый
  JSON.
- `tests/ui/equipment-ui.test.ts` (8): `HeaderInfoOverlay` (4 раздела,
  закрытие, награды-реликвии 16★/1500), `HowToPlayOverlay` (8 блоков,
  открытие/закрытие), `ChestRevealOverlay` (редкость · слот без дублирования
  названия, предмет, ТТХ, pity, гарантия, спутник, фон), `MenuOverlay` (4
  кнопки шапки, значения, `aria-expanded`, help), `GarageOverlay` (слоты,
  инвентарь, кнопки, сундуки, pity, 4 реликвии, экран сундука, Escape/фон
  ChestReveal, Витрина после прокачки Легенды).
- `tests/render/equipment-visual.test.ts` (2): атлас (48 спрайтов, blade/wave/
  miniMine), рендерер (`drawPlayerEquipment`/`drawEquipmentEffects`, все 4 слота
  + меч/мины/волна, только `drawImage`, без `shadowBlur`/градиентов/`.map`).
- `tests/ui/blitz-results.test.ts` (2): сводка итогов Арены, кнопка «В Гараж»,
  отрицательная/нулевая net-дельта монет и `blitzSummaryDelta`;
  `tests/game/blitz-results.test.ts` проверяет новые поля `TreasureResult`;
  `tests/game/events.test.ts` — нулевые значения новых полей в classic;
  `tests/save/progression-save.test.ts` — прежние награды без ослабления
  (16★/1500 дополнительно выдают реликвии); `tests/game/world-determinism.test.ts`
  — `mineCursor` и `Campaign.extraLives` в `stateHash`; `tests/ui/progression-ui.test.ts`
  — награды-реликвии 16★/1500 в окне прогресса; `tests/ui/pause-state.test.ts`
  — `chestRevealOpen` блокирует паузу/автопаузу.
