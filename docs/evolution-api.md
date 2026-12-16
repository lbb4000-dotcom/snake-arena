# Evolution API — уровни 1..10, толщина, пищевая цепочка и потеря уровня (этап 7А)

Файлы:

| Файл | Назначение |
| --- | --- |
| `src/game/evolution.ts` | Чистые пороги уровней, множители толщины, пищевая цепочка, потеря уровня |
| `src/game/actor.ts` | `Actor.level`, `Actor.reachScale`, `Actor.syncEvolution()` |
| `src/game/magnet.ts` | Радиус магнита умножается на `actor.reachScale` (Ур. 1 = 1.0) |
| `src/game/world.ts` | Синхронизация толщины, коллизии по уровням, потеря уровня в Кампании, `stateHash` |
| `src/game/bot.ts` | Хищник преследует добычу, добыча избегает хищника (`lastPreyId`, `lastPredatorId`) |
| `src/game/impact.ts` | Пул всплывающих текстов, длительности вспышки/тряски |
| `src/render/level-badge.ts` | Кэш canvases бейджей «Ур. N» (10 уровней × 4 цвета) |
| `src/render/renderer.ts` | Бейджи, ореол эволюции, вспышка «-1 УРОВЕНЬ!», попапы, тряска |

Модуль `evolution.ts` без DOM, таймеров и случайности; все функции не
выполняют аллокаций и детерминированы.

## 1. Шкала уровней (`src/game/evolution.ts`)

```ts
const LEVEL_THRESHOLDS = [0, 320, 430, 580, 780, 1040, 1380, 1820, 2400, 3150];
levelForLength(length: number): number;      // 1..10, нижний порог включительно
levelThreshold(level: number): number;       // нижний порог уровня 1..10
clampEvolutionLevel(level: number): number;  // кламп в 1..10
thicknessMultiplier(level: number): number;  // 0.85 + 0.15 * (level - 1)
thicknessForLevel(level: number): number;    // 22 * thicknessMultiplier(level)
reachScaleForLevel(level: number): number;   // thicknessMultiplier(level) / 0.85
lengthAfterLevelLoss(length: number): number;
```

| Уровень | Нижний порог длины, px | `thicknessMultiplier` | Толщина от 22 px |
| --- | --- | --- | --- |
| 1 | 0 | 0.85 | 18.7 |
| 2 | 320 | 1.00 | 22.0 |
| 3 | 430 | 1.15 | 25.3 |
| 4 | 580 | 1.30 | 28.6 |
| 5 | 780 | 1.45 | 31.9 |
| 6 | 1040 | 1.60 | 35.2 |
| 7 | 1380 | 1.75 | 38.5 |
| 8 | 1820 | 1.90 | 41.8 |
| 9 | 2400 | 2.05 | 45.1 |
| 10 | 3150 | 2.20 | 48.4 |

Ранние пороги сжаты: стартовая длина 240 px — это Ур. 1; 4 кристалла
массы 4 (+20 px каждый) дают Ур. 2 (320 px), ещё 6 — Ур. 3 (440 px), то есть
заметный рост происходит за первые 30–60 секунд активной игры.

### Actor

- `actor.level` — геттер, живой пересчёт `levelForLength(snake.length)`.
- `actor.reachScale` — `reachScaleForLevel(level)` (Ур. 1 = 1.0, Ур. 10 ≈ 2.588).
- `actor.syncEvolution(): boolean` — выставляет `snake.thickness =
  thicknessForLevel(level)`, не трогая `baseSpeed`, `baseTurnRate` и апгрейды;
  возвращает `true`, если толщина изменилась.
- Синхронизация вызывается в конструкторе, каждом `Actor.update`, при
  респавне, `consumeLoot` (после роста), подрезке хвоста, перегрузке буста,
  потере уровня и респавне Кампании.
- Вместе с `snake.thickness` автоматически растут `snake.headRadius`,
  радиус подбора еды/лута (`headRadius + item.radius`), шаг сегментов
  (`thickness * 0.6`), точки/радиусы `BodyGrid` и радиус магнита
  (`MagnetSystem.radius * actor.reachScale`). Цвета скинов не меняются.

## 2. Пищевая цепочка

```ts
foodChainRelation(ownLevel, otherLevel): 'prey' | 'predator' | 'neutral';
canEat(ownLevel, otherLevel): boolean; // ownLevel >= otherLevel + 2
badgeRelationFor(playerLevel, otherLevel, isPlayer): 'player' | 'prey' | 'predator' | 'neutral';
```

Правило в `World.checkCollisions` / `handleHeadOn`:

- Разница уровней **≥ 2** перекрывает старые правила длины:
  - лоб в лоб (голова-голова) — меньший съедается большим без урона;
  - голова большого в теле меньшего — меньший съедается;
  - голова меньшего в теле большого — меньший съедается (хищник);
  - смерть оформляется через `killActor(victim, killer)`: взрыв лута
    (`DropSystem` — кристаллы, монеты, шанс зелья), очки и `kills` хищнику.
- Разница **< 2** — прежние правила `f893bf1`: лоб в лоб решает длина
  (равные — обе), подрезка телом режет хвост слабейшей, щит/неуязвимость
  работают через `handleLethal`.
- Жертва с щитом или неуязвимостью не погибает: `handleLethal` расходует щит
  и отбрасывает (1.5 с неуязвимости) либо игнорирует контакт.
- Боты (`BotBrain`): `foodChainRelation(selfLevel, otherLevel)`; хищник
  (`other` на ≥2 уровня ниже) выбирается целью `hunter`/`ambusher`, остальные
  архетипы получают бонус наведения на ближайшую добычу; добыча (хищник рядом)
  считается угрозой с усиленным отбеганием. `lastPreyId` / `lastPredatorId`
  доступны тестам.

### Бейдж «Ур. N» и визуал

- `LevelBadgeCache` (`src/render/level-badge.ts`) один раз рисует 10×4
  offscreen-canvas (62×26 CSS px, ×2 для резкости): игрок — золотой,
  добыча — зелёный, хищник — красный, нейтральный — голубой. В кадре только
  `drawImage`, без строк и объектов; бейдж скрывается за пределами экрана.
- Ореол эволюции у головы (`renderer.drawSnake`, Ур. ≥ 2) — `drawImage`
  спрайта свечения с размером от толщины/уровня; без `shadowBlur`.

## 3. Потеря уровня в Кампании

При смерти игрока в фазе `boss` с оставшимися жизнями (`lives > 0`):

1. `lengthAfterLevelLoss(length)` — длина становится `порог_текущего_уровня − 1`
   (ровно на один уровень ниже; для Ур. 1 длина не меняется).
2. `respawnCampaignPlayer` возрождает игрока в центре с этой длиной,
   `syncEvolution()` выставляет толщину нового уровня.
3. `dropLevelLossCrystals()` роняет 8–10 кристаллов массы 2 (score 20) по
   кольцу 70–150 px вокруг центра; число сохраняется в
   `ImpactVisualState.levelLossDropCount`.
4. `ImpactVisualState.levelLossFlashTimer = LEVEL_LOSS_FLASH_DURATION = 1.8 с`
   и `levelLossFlashSerial++`; рендерер показывает крупную вспышку
   «-1 УРОВЕНЬ!» (константа `IMPACT_TEXT_LEVEL_LOSS`).
5. Смерть в `collect` и поражение (жизней не осталось) уровень не отнимают.

## 4. Боевой импакт (`src/game/impact.ts`)

```ts
const IMPACT_POPUP_CAPACITY = 8;
const IMPACT_POPUP_LIFE = 1.3;          // с
const LEVEL_LOSS_FLASH_DURATION = 1.8;  // с
const CAMERA_SHAKE_DURATION = 0.25;     // с
const CAMERA_SHAKE_AMPLITUDE = 12;      // px
const IMPACT_TEXT_MINE = 'МИНА! -1 БРОНЯ!';
const IMPACT_TEXT_CONTACT = 'ХВОСТ! -1 БРОНЯ!';
const IMPACT_TEXT_LEVEL_LOSS = '-1 УРОВЕНЬ!';
class ImpactPopupPool { push(kind, x, y, life?); update(dt); ... }
```

- `World.impactVisualState` (переиспользуемый объект): `popupCount`,
  `popups[{code, x, y, age, life}]`, `bossImpactSerial`, `bossImpactTime`,
  `levelLossFlashTimer`, `levelLossFlashSerial`, `levelLossDropCount`.
- Каждое снятие брони (мина/контакт) увеличивает `bossImpactSerial`, пишет
  попап в пул; рендерер по смене серийного номера запускает `CameraShake`
  (0.25 с, затухание квадратом) и рисует всплывающий текст над точкой удара.
- `stateHash` включает уровни и толщину акторов, `stun`, `defeatTimer`,
  `defeatElapsed`, `defeatBursts`, серийники и таймеры импакта, активные попапы.

## 5. Тесты 7А

- `tests/game/evolution.test.ts` — пороги/границы, множители 0.85→2.20,
  потеря уровня, пищевые отношения, Actor/толщина/магнит/апгрейды.
- `tests/game/food-chain.test.ts` — поедание в лоб/телом в обе стороны,
  награда/лут/убийство, хищник и щит/неуязвимость, diff < 2 (подрезка),
  поведение ботов-хищников и добычи.
- `tests/game/level-loss.test.ts` — −1 уровень (Ур. 2→1, 4→3), минимум Ур. 1,
  дроп 8–10, вспышка, collect без потерь, детерминизм.
- `tests/game/boss-v2.test.ts` — stun, мины у пары/fallback, попапы
  «МИНА!/ХВОСТ!», пул попапов, серия 8 взрывов и победа через 1.2 с.
- `tests/game/phrases.test.ts` — 3–4 фразы на событие/баннер Кампании,
  детерминированная ротация, длительность 3.5 с.
- `tests/render/radar-zones.test.ts` — отсечение прямоугольных/круглых зон
  (BOOST, пауза, панели, мини-карта), `fillHudExclusions`, `computeRadarArrow`.
- `tests/render/camera-shake.test.ts` — затухание тряски 0.25 с.
- `tests/audio/victory-theme.test.ts` — `victory` для 1..5, `fanfare` для 6-го.
- `tests/save/fps-toggle.test.ts`, `tests/ui/fps-toggle.test.ts` — `showFps`
  default false, персистентность/миграция, тумблер в Паузе.
- `tests/ui/campaign-defeat.test.ts` — экран поражения и кнопка «В Гараж».


## Этап 7В — порог пожирания с Квантовым Клинком

- `World.eatGapFor(actor)` возвращает `FOOD_CHAIN_LEVEL_GAP = 2` для ботов и
  `equipment.eatGap` для игрока. У Легендарной версии «Квантового Клинка
  Всевластия» (`quantum-blade:legendary:*`) `eatGap = 1`: игрок съедает врага
  при `player.level >= bot.level + 1` (голова/тело/лоб в лоб); без Клинка или
  с его Обычной/Редкой/Эпической версией порог остаётся `+2`. Бейджи
  (зелёный/красный) и отношения ботов по-прежнему используют разницу ≥ 2.
