# Perks API — 6 внутриматчевых перков и выбор 1 из 3 (этап 7Б)

Файлы:

| Файл | Назначение |
| --- | --- |
| `src/game/perks.ts` | Определения 6 перков, константы, `PerkState` (маска выданных порогов, полученные перки, предложение 1 из 3, таймеры, пул искр, угол щита), `createPerkVisualState` |
| `src/game/world.ts` | Пороги Ур. 3/5/7, мягкая пауза, эффекты перков в шаге, `perks.awaitingChoice`/`choosePerk`, `perkVisualState`, интеграция в `stateHash` |
| `src/game/magnet.ts` | `MagnetSystem.applyPassive(actor, loot, dt, radiusBonus, maxSpeed)` для «Квантового пылесоса» |
| `src/game/bosses.ts` | Хелперы пулов для перков/спутников: `nearestYoungIndex`, `killYoungAt`, `youngOnContact`, `projectilesOnContact`, `destroyProjectileAt`, `nearestProjectileIndex` |
| `src/game/drop.ts` | `DropSystem.drop(..., coinMultiplier = 1)` — монеты ×1.4 для «Бронебойного хвоста» |
| `src/ui/perks.ts` | `PerkChoiceOverlay` — 3 крупные карточки, 1 тап |
| `src/render/atlas.ts`, `src/render/renderer.ts` | Спрайт `effects.orb` и отрисовка искр/молнии/шара (только `drawImage`) |
| `src/style.css` | Стили `.perk-overlay`, `.perk-panel`, `.perk-cards`, `.perk-card`, `.perk-card-icon` |

Модуль `src/game/perks.ts` чистый: без DOM, таймеров и `Math.random`.
Случайность выдачи идёт только через `Rng` (`World.rng`), поэтому выбор
детерминирован по сиду мира; `World.step()` не выполняет аллокаций.

## 1. Перки и константы

| # | id | Название | Эффект |
| --- | --- | --- | --- |
| 0 | `fire-trail` | Огненный след | Искры за хвостом каждые `FIRE_TRAIL_INTERVAL = 0.3` с, жизнь `FIRE_TRAIL_LIFE = 2` с, радиус `FIRE_TRAIL_RADIUS = 28`, пул `FIRE_TRAIL_POOL = 12`. Контакт с мелким ботом (`bot.level ≤ player.level`) продлевает `slowUntil` на `FIRE_TRAIL_SLOW_DURATION = 0.8` с (замедление ×0.5 в `Actor.update`); змеёныши гибнут с дропом. |
| 1 | `shock-aura` | Шоковая аура | Таймер копится до `SHOCK_AURA_INTERVAL = 3` с; при наличии ближайшего змеёныша в радиусе `SHOCK_AURA_RADIUS = 220` — убийство с дропом, таймер сбрасывается в 0, вспышка `SHOCK_AURA_FLASH = 0.28` с (`shockSerial++`, координаты цели). Без цели заряд сохраняется (таймер остаётся на пороге). |
| 2 | `quantum-vacuum` | Квантовый пылесос | Постоянный пассивный магнит: `applyPassive` с `QUANTUM_VACUUM_RADIUS_BONUS = 150` px к радиусу (`600 × reachScale + 150`) и скоростью `QUANTUM_VACUUM_SPEED = 450` px/с. Работает без зелья магнита. |
| 3 | `armor-tail` | Бронебойный хвост | Монеты за убийства игроком ×`ARMOR_TAIL_COIN_MULTIPLIER = 1.4` (`ceil(coins × 1.4)` в `DropSystem`); энергия буста +`ARMOR_TAIL_ENERGY_BONUS = 40` (40% шкалы) за убийство игроком и за снятие брони босса (контакт или энерго-мина), с клампом до 100. |
| 4 | `energy-vampire` | Энерго-вампир | Убийство врага игроком мгновенно ставит `player.energy = 100`. |
| 5 | `orbital-shield` | Орбитальный щит | Шар вращается вокруг головы по орбите `headRadius + ORBITAL_SHIELD_ORBIT_BONUS = headRadius + 30` со скоростью `ORBITAL_SHIELD_SPEED = 3.2` рад/с; на контакте (радиус `ORBITAL_SHIELD_HIT_RADIUS = 14`) сбивает ледяные снаряды и убивает змеёнышей с дропом. Без аллокаций; спрайт `atlas.effects.orb`. |

`PERK_COUNT = 6`, `PERK_CHOICES = 3`, `PERK_OFFER_LEVELS = [3, 5, 7]`,
`PERK_DEFINITIONS` (id, index, title, description, color, symbol),
`perkById(id)`, `perkIndexById(id)`, `offerThresholdBit(level)` (3→0, 5→1,
7→2, иначе −1), `thresholdForBit(bit)`.

## 2. Маска выдачи и выбор 1 из 3

`PerkState`:

- `levelMask` — биты выданных порогов (Ур. 3 → бит 0, Ур. 5 → бит 1,
  Ур. 7 → бит 2). **Не сбрасывается при потере уровня**: повторно на том же
  пороге выбор не предлагается.
- `ownedMask` — биты полученных перков (`has(index)`, `hasId(id)`,
  `ownedCount`).
- `offerA/offerB/offerC`, `offerThreshold` (0 — выбора нет),
  `awaitingChoice`.
- `rollOffer(rng, threshold)` — помечает порог в `levelMask` и через `Rng`
  детерминированно выбирает 3 разных ещё не полученных перка (частичная
  выборка Фишера–Йетса через фиксированный `Int8Array`, без аллокаций).
- `offerAt(slot)`, `choose(slot)` — выдаёт перк (`ownedMask |= 1 << index`),
  снимает предложение, возвращает индекс или −1.
- Таймеры/визуал: `fireTrailTimer`, `shockTimer`, `shieldAngle`,
  `shockSerial`, `shockFlash`, `shockX/Y`; пул искр `spawnSpark(x,y)`,
  `updateSparks(dt)`, `sparkCount`, `sparkXAt/sparkYAt/sparkAgeAt(i)`.

Порядок в `World.step()`:

1. Если `perks.awaitingChoice` — шаг не выполняется, время не растёт
   (мягкая пауза, мир стоит).
2. `maybeOfferPerk()` в начале шага (до `time += dt`): при `player.alive` и
   достижении первого непомеченного порога из `[3, 5, 7]` вызывается
   `rollOffer(rng, threshold)`, шаг завершается без движения мира.
3. `World.choosePerk(slot)` (или `choosePerk` в UI) выдаёт перк; следующий
   шаг продолжает игру. Если игрок одним прыжком перескочил через несколько
   порогов, предложения идут последовательно (3 → 5 → 7).
4. `World.pollPerkOffer()` — та же проверка порогов вне шага (тесты/отладка).

`PerkState.spawnSpark(x, y)` — кольцевой пул из 12 слотов (вытесняет самый
старый). `PERK_OFFER_LEVELS` и маска входят в `stateHash` вместе с
`ownedMask`, `offerA/B/C`, `offerThreshold`, таймерами, углом щита,
серийником/вспышкой молнии и активными искрами.

## 3. Эффекты в шаге `World.step()`

- **7.5 (`updatePlayerPerks`)** после `updateBoss` и до построения `BodyGrid`:
  - искры: автоспавн в хвосте (`getBodyPointAtDistance(length)` или позади
    головы), старение, замедление мелких ботов и `youngOnContact` (радиус
    28);
  - шоковая аура: накопление таймера, поиск ближайшего змеёныша в радиусе
    220, убийство с дропом;
  - орбитальный щит: поворот угла, позиция шара, `projectilesOnContact` и
    `youngOnContact`.
- **Магнит (шаг 9):** после обычного `magnetSystem.apply` для игрока с
  `quantum-vacuum` вызывается `applyPassive(player, loot, h, 150, 450)`.
- **Убийство (`killActor`):** для убийцы-игрока — монеты дропа ×1.4
  (`armor-tail`), `energy = 100` (`energy-vampire`), `+40` энергии
  (`armor-tail`).
- **Снятие брони (`checkBossContact` / `checkBossMines`):**
  `onBossArmorHit()` — счётчик, контракт, `+40` энергии при `armor-tail`.
- **Респавн вне кампании** вызывает `resetRunState()`: перки, контракты и
  счётчики забега сбрасываются (новый забег). В Кампании при смерти с
  потерей уровня маска сохраняется; при переходе на следующий уровень
  очищается только транзиент (`perks.clearTransient()`), полученные перки и
  маска остаются.

## 4. Визуал

`World.perkVisualState` (объект `PerkVisualState` переиспользуется):
`ownedMask`, `levelMask`, `sparkCount`, `sparks[{x,y,age}]`, `shieldActive`,
`shieldX/Y/Radius`, `shockFlash/X/Y/Serial`, `shockTimerRatio`,
`awaitingChoice`. `Renderer.drawPerkEffects` рисует искры (`effects.spark`),
молнию (`effects.beam` + `effects.spark`) и шар (`effects.orb`) через
`drawSprite`/`drawImage`; в кадре нет `shadowBlur`, `arc()` и аллокаций.

## 5. UI выбора и мягкая пауза

`PerkChoiceOverlay` (`src/ui/perks.ts`):

- `show(threshold, offerA, offerB, offerC)` — 3 карточки `.perk-card`
  (`data-perk-slot`, `data-perk`), заголовок «ВЫБЕРИ ПЕРК», подпись
  «Достигнут Ур. N — выбери 1 из 3 перков»; у карточки цвет
  (`--perk-color`), символ, название и описание из `PERK_DEFINITIONS`.
- 1 тап/клик по карточке → `onChoose(slot)`; повторные тапы игнорируются
  (`chosen`, кнопки `disabled`). `hide()`, `isOpen`, `destroy()`.
- `app.ts`: `syncPerkOverlay()` после шага мира открывает оверлей при
  `world.perks.awaitingChoice` (кроме `?e2e=1&stress=1` — там слот 0
  выбирается автоматически). Пока оверлей открыт, `currentModal().perkOpen`
  блокирует паузу/автопаузу/Esc/P/Back, `updateChrome()` скрывает кнопки
  паузы и BOOST (`data-perk="1"`), активный ввод сбрасывается
  (`resetActiveInput`), а `World.step()` не двигает мир. `PerkChoiceOverlay`
  перехватывает указатели (полноэкранный слой), поэтому мультитач и кнопка
  Back не ломают выбор.

## 6. Тесты

- `tests/game/perks.test.ts` (19): определения, остановка мира и 3 разных
  перка на Ур. 3, детерминизм от seed, цепочка Ур. 3→5→7, отсутствие
  повторной выдачи после потери уровня, `rollOffer` без повторов,
  `stateHash`, пул искр ≤12, все 6 эффектов (включая контракт ×1.4/+40,
  энерго-вампира, орбитальный щит и пассивный магнит).
- `tests/ui/progression-ui.test.ts`: `PerkChoiceOverlay` (карточки, 1 тап,
  повторный тап, повторный показ), модальность `perkOpen` в
  `pause-state`.
- `tests/game/world-determinism.test.ts` и др. обновлены: в тестах,
  поднимающих Ур. ≥3, предложения перков гасятся детерминированно (выбор
  слота 0), существующие проверки не ослаблены.


## Этап 7В — «Сердце Метатрона» и зарядка перков

- `World` умножает накопление `perks.shockTimer` (Шоковая аура) на
  `equipment.chargeRate` (`1 + 0.15×scale` при надетом Сердце Метатрона, иначе
  `1`), поэтому зарядка перка ускоряется без изменения базовых констант
  `SHOCK_AURA_INTERVAL = 3` с. Регенерация энергии буста и таймеры экипировки
  используют тот же множитель (`docs/equipment-api.md`).
