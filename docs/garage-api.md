# Garage API этапов 4C1/5А — апгрейды, скины, еда, оверлей и реальные монеты

Гараж состоит из четырёх слоёв: чистая логика апгрейдов
(`src/game/upgrades.ts`), чистые функции каталога сохранений
(`src/save/skins.ts`, `src/save/food.ts`), применение к миру
(`WorldOptions` / `World.applyUpgradeEffects`) и DOM-оверлей
(`src/ui/garage.ts`). `src/game/**` не импортирует UI.

## 1. Апгрейды (`src/game/upgrades.ts`)

| id | Название | Эффект за уровень | Уровни | Диапазон |
| --- | --- | --- | --- | --- |
| `startLength` | Стартовая длина | `+20 px` к длине на старте и респавне | 0..5 | 240 → 340 px |
| `speed` | Скорость и буст | `+4%` к базовой скорости и бусту | 0..5 | ×1.00 → ×1.20 |
| `magnet` | Радиус магнита | `+8%` к радиусу и скорости притяжения | 0..5 | ×1.00 → ×1.40 |
| `effects` | Длительность эффектов | `+8%` к зельям и щиту | 0..5 | ×1.00 → ×1.40 |

Цены переходов `UPGRADE_COSTS = [100, 200, 350, 550, 800]` (всего 5 уровней;
суммарно 2000 монет на апгрейд). `MAX_UPGRADE_LEVEL = 5`.

```ts
UPGRADE_IDS: readonly UpgradeId[]     // ['startLength', 'speed', 'magnet', 'effects']
UPGRADES: Record<UpgradeId, { id, title, description, unit }>
UPGRADE_GAINS: Record<UpgradeId, number> // 20, 0.04, 0.08, 0.08
upgradeCost(id, level): number        // цена следующего уровня; Infinity на максимуме
upgradeLevel(data, id): number        // кламп 0..5
canBuy(data, id): boolean             // не максимум и coins >= цена
buy(data, id): SaveData | null        // чистая: вход не мутируется, новый объект
upgradeEffects(levels): UpgradeEffects
effectsFromSave(data): UpgradeEffects
formatUpgradeGain(id, level): string  // «+60 px», «+12%», «—»
```

`buy` при отказе (не хватает монет или уровень 5) возвращает `null`; при
успехе — новый `SaveData` с уменьшенными `coins`, скопированными вложенными
объектами и `upgrades[id] + 1`. Исходный объект и его вложенные структуры не
изменяются.

`UpgradeEffects`:

```ts
{
  startLength: 240 + 20 * startLength, // абсолютная длина, px
  speedScale: 1 + 0.04 * speed,
  magnetScale: 1 + 0.08 * magnet,
  effectScale: 1 + 0.08 * effects,
}
```

Нулевые уровни дают `{ startLength: 240, speedScale: 1, magnetScale: 1,
effectScale: 1 }` — базовое поведение мира не меняется.

## 2. Применение к миру

`WorldOptions` дополнен аддитивными полями с нейтральными дефолтами:

```ts
new World({
  seed,
  // ...
  startLength?,   // px игрока, по умолчанию 240
  speedScale?,    // множитель baseSpeed игрока, по умолчанию 1
  magnetScale?,   // множитель радиуса/скорости магнита, по умолчанию 1
  effectScale?,   // множитель зелий/щита игрока, по умолчанию 1
});
```

Что применяется:

- **Длина**: `Actor` получил `startLength`; игрок создаётся с `startLength`,
  респавн (`Actor.respawnAt`), старт уровня кампании (`resetCampaignPlayer`)
  и респавн в кампании (`respawnCampaignPlayer`) восстанавливают эту длину.
  Боты по-прежнему используют `ACTOR_START_LENGTH = 240`.
- **Скорость**: `player.baseSpeed = 160 * speedScale`; буст ×1.75 и Turbo
  ×1.6 умножаются на неё в `Actor.update`, поэтому растут и базовая скорость,
  и буст.
- **Магнит**: `MagnetSystem.configure(radiusScale, speedScale = radiusScale)`
  масштабирует `MAGNET_RADIUS = 600` и `MAGNET_MAX_SPEED = 900`; геттеры
  `radius`/`maxSpeed`. Буфер запроса фиксированный, аллокаций в `apply` нет.
- **Зелья и щит**: `player.effects.durationScale = effectScale` (все шесть
  зелий), `player.invulnScale = effectScale` (неуязвимость щита
  `1.5 * effectScale` секунд). После `effects.clear()` масштаб сохраняется.

`World.applyUpgradeEffects(effects)` применяет снимок в рантайме (покупка в
гараже): обновляет `baseSpeed`, `startLength`, `invulnScale`,
`effects.durationScale` и масштаб магнита. Текущая длина змеи не меняется —
апгрейд `startLength` действует на старт и последующие респавны. Геттер
`World.upgradeEffects` возвращает текущий снимок.

При нулевых апгрейдах и одинаковом сиде два мира (без опций и с явными
`240/1/1/1`) через 120 шагов дают одинаковый `stateHash` — регрессия
базового поведения покрыта тестом.

## 3. Скины

Каталог — 11 скинов `src/game/skins.ts` в пяти рангах. Два скина открыты со
старта и не продаются: `common-emerald` (базовый) и `legend-artem`
(«Огненный Всадник (Artem Edition)»). Остальные 9 покупаются за монеты:

| Ранг | Цена | Скины |
| --- | --- | --- |
| Common | 300 | `common-ember`, `common-ocean` |
| Rare | 600 | `rare-violet`, `rare-toxic` |
| Epic | 1200 | `epic-frost`, `epic-sakura` |
| Legend | 2000 | `legend-gold` |
| VIP | 3500 | `vip-nebula`, `vip-midnight` |

API (`src/save/skins.ts`):

```ts
SKIN_PRICE_BY_RANK: Record<SkinRank, number> // 300/600/1200/2000/3500
FREE_SKINS: readonly string[]                // ['common-emerald', 'legend-artem']
skinPrice(id): number                        // 0 для бесплатных/неизвестных
isSkinUnlocked(data, id): boolean
canUnlockSkin(data, id): boolean             // известен, не открыт, хватает монет
unlockSkin(data, id): SaveData | null        // списывает монеты, добавляет в unlockedSkins
selectSkin(data, id): SaveData | null        // только открытый; иначе null
```

Повторная покупка отклоняется (`canUnlockSkin` = false → `null`), вход не
мутируется. `selectedSkin` всегда остаётся открытым.

## 4. Еда

`src/save/food.ts`: `selectFood(data, 'crystals' | 'neon' | 'fruits')`
возвращает новый `SaveData` или `null` для неизвестного набора. В
приложении выбор сразу применяется к миру: `World.setFoodSet(food)` меняет
набор (`LootPool.setFoodSet` влияет на варианты новых предметов),
`SpriteAtlas.rebuild(food)` пересобирает атлас. Рендерер выбирает спрайт
кристалла по текущему `world.foodSet`, поэтому все кристаллы сразу
перерисовываются в новом стиле (вариант берётся по модулю числа спрайтов).

## 5. Узор Artem Edition

- `src/render/atlas.ts`, `paintSkinAccent` case `triangles`: треугольник
  размером ~70% ячейки (`reach = 0.35 * 96`), непрозрачная заливка цветом
  акцента `#35d8ff` (`alpha = 1`), белый контур `lineWidth = 2.2`, внутренний
  светлый треугольник `rgba(234, 255, 255, 0.92)` размером 0.34 от `reach`,
  свечение `shadowBlur = 16` только при построении атласа.
- `src/render/renderer.ts`: акцент рисуется каждые **3** сегмента (было 5) с
  размером `thickness * 0.9` (было 0.76) и `alpha = 1`. Поворот — по курсу
  змеи. Треугольник читается на оранжево-золотом теле.

## 6. UI гаража (`src/ui/garage.ts`, `src/style.css`)

- `GarageHudButton` — кнопка «ГАРАЖ» с числом монет в правом верхнем углу
  (под Топ-5), `aria-expanded` отражает состояние.
- `GarageOverlay` — модальный оверлей (`role="dialog"`, `aria-modal`):
  - шапка: заголовок, монеты, кнопка «×»;
  - 4 строки апгрейдов: название, накопленный эффект, 5 делений уровня,
    `Ур. N/5`, кнопка цены / «МАКС» (disabled без денег или на максимуме);
  - сетка 11 скинов: свотч палитры (у Artem — голубой треугольник), имя,
    статус «Выбран»/ранг/«цена монет · ранг», классы `is-selected`,
    `is-unlocked`, `is-locked`; клик по открытому выбирает, по закрытому
    пытается купить;
  - выбор набора еды: «Кристаллы», «Неоновые сферы», «Фрукты»;
  - футер: строка рекордов и кнопка «Закрыть».
- Управление: кнопка HUD, клавиша `G` (и русская `П`), `Esc`; клик по фону
  закрывает. Колбэки: `onBuyUpgrade`, `onUnlockSkin`, `onSelectSkin`,
  `onSelectFood`, `onOpen`, `onClose`.
- Пауза: в `app.ts` `update` цикла немедленно выходит, если `garage.isOpen`
  (и гасит буст); `world.step` не вызывается, рендер продолжает работать.
- `?ui=garage` — демо-режим скриншота: `createGarageShowcaseSave()` (2600
  монет, открыты 5 скинов, выбран `legend-artem`, апгрейды 2/1/0/0), мир
  заморожен, оверлей открыт, запись в `localStorage` отключена.
- Обычный запуск: сохранение читается через `loadSave()`, эффекты
  применяются к `World`, выбранные скин и еда — к рендереру и миру. Покупки,
  выбор и еда выполняются над `session.data` и пишутся через
  `session.commit(next)` (немедленный `persistSave()`). В обычном запуске
  кошелёк — реальный `save.coins`; демо-сумма 2600 монет остаётся только у
  `?ui=garage`/`?ui=settings` (showcase, запись в `localStorage` отключена).

## 6.1 Реальные монеты забегов (этап 5А)

- Монеты, которые игрок собирает в мире, приходят сигналом `coin` из
  `World.signals` (по одному сигналу на монету). В `app.ts` сигнал
  дренируется один раз и передаётся в `SaveSession.handleSignal('coin')` →
  `save.coins += 1` за монету. Значение сигнала (25 очков) на кошелёк не
  влияет; игровой баланс очков не изменён.
- Запись в `localStorage` троттлится: первая монета пишется сразу, далее не
  чаще одного раза в 500 мс (≤ 2 записей/с); `SaveSession.tick()` из цикла
  дописывает отложенное. Принудительный `flush()` выполняется на
  `visibilitychange` (hidden), `pagehide`, `destroy()` и в конце забега.
- Завершение забега (`recordRun` через `SaveSession.finishRun`) начисляет
  только награды, ещё не зачисленные по сигналам (например, +100 монет за
  победу над боссом кампании), поэтому двойного начисления лут-монет нет.
  Повторный вызов с тем же `runId` (в том числе после reload) ничего не
  меняет.
- Покупки в гараже (`buy`, `unlockSkin`) списывают реальные монеты из
  `save.coins`; после перезагрузки баланс, апгрейды и скины сохраняются.
  Демо-кошелёк `createGarageShowcaseSave()` используется только для
  скриншота `?ui=garage`.

## 7. Скриншоты и проверки

Команды:

```bash
npm run build
npx vite preview --port 4174 &
google-chrome --headless=new --disable-gpu --hide-scrollbars \
  --window-size=1280,800 --virtual-time-budget=6000 \
  --screenshot=reports/stage4c1/garage.png \
  "http://127.0.0.1:4174/?ui=garage"
google-chrome --headless=new --disable-gpu --hide-scrollbars \
  --window-size=1280,800 --virtual-time-budget=2500 \
  --screenshot=reports/stage4c1/artem.png \
  "http://127.0.0.1:4174/?skin=legend-artem&season=none"
```

| Файл | Сцена | Размер | Цветов (Pillow) |
| --- | --- | --- | --- |
| `reports/stage4c1/garage.png` | `?ui=garage`: 4 апгрейда, 11 скинов, еда | 1280×800 | 26 180 |
| `reports/stage4c1/artem.png` | `?skin=legend-artem&season=none` | 1280×800 | 20 008 |
| `reports/stage4fix/artem.png` | `?skin=legend-artem&season=none` (+`skipSplash=1`, startLength 5) | 1280×800 | 19 746; 363 голубых |

Подсчёт голубых пикселей Artem: в центральной зоне экрана
`x ∈ [240, 1040], y ∈ [200, 640]` (без HUD, мини-карты и эмблемы)
собираются оранжевые пиксели тела (`r > 200, 70 < g < 230, b < 130`) с
шагом сетки 4 px; затем считаются голубые пиксели (`b > 180, g > 140,
r < 130`), у которых в окне ±8 px есть оранжевый пиксель тела — это
исключает голубой фон и лут. Фактический результат для `reports/stage4c1/artem.png`: **394** голубых
пикселя. После усиления узора актуальный снимок —
`reports/stage4fix/artem.png`: **363** голубых пикселя при массе 340
(startLength 5), порог > 300. Старый `reports/stage4b/verify/artem.png`
снят до усиления узора и не используется.

## 8. Тесты

- `tests/game/upgrades.test.ts` (13): цены, `upgradeCost`, чистота `buy`,
  отказы, эффекты, `effectsFromSave`, применение длины/скорости/магнита/
  длительности/щита, респавн с `startLength`, `MagnetSystem.configure`,
  `applyUpgradeEffects` без изменения текущей длины, эквивалентность
  нулевых апгрейдов базовому миру (`stateHash`), смена набора еды.
- `tests/save/skins.test.ts` (7): 11 скинов, бесплатные, цены по рангам,
  покупка, повторная покупка, нехватка монет, неизвестный скин, выбор
  только открытого, выбор еды.
- `tests/save/progress.test.ts` (7) и `tests/save/session.test.ts` (7):
  реальные монеты из сигналов, троттлинг ≤ 2 записей/с, flush, идемпотентность
  `recordRun`/`finishRun` (тот же `runId` и reload), рекорды/кампания/статистика,
  `creatorStats`. Подробности — в `docs/save-api.md`.

## 9. Отложено

- Звук, вибрация, splash и экран настроек реализованы в 4C2 —
  см. `docs/audio-api.md` и `docs/splash-api.md`; настройки применяются к
  аудио/вибро/рендеру и сохраняются через `src/save/settings.ts`.
- Начисление монет из лута/кампании и обновление `best.*`/`campaign.*`/
  `stats.*` по итогам забегов реализованы в 5А (`docs/save-api.md`,
  `SaveSession` + `recordRun`); вкладка «Создатель проекта» использует
  `creatorStats`.
- Сенсорный UI смартфона, меню/пауза/рестарт, вкладка «Создатель проекта»,
  E2E и стресс — этап 5Б/5В.

## Этап 7Б — спутники в гараже

- В `GarageOverlay` добавлена секция «Спутники · открыто X/8»
  (`.garage-companions`, кнопки `.garage-companion[data-action="select-companion"]
  [data-id]`, «Без спутника» — `data-id=""`). Закрытые спутники disabled и
  показывают условие открытия («Победа над боссом Ур. N» / «Звёзды
  Кампании: N★»); открытые показывают роль и «выбран».
- Колбэк `GarageCallbacks.onSelectCompanion(id)` → `selectCompanion(session.data,
  id)` → `session.commit(next)` → `world.setCompanion(next.activeCompanion)`;
  выбор сохраняется в `save.activeCompanion` и применяется к новым мирам
  (`WorldOptions.companion`). Подробности — `docs/progression-api.md`,
  `docs/save-api.md`.

## Этап 7В — экипировка, Квантовые сундуки, Витрина Мечты и экран открытия

Гараж (`src/ui/garage.ts`) дополнен тремя секциями и экраном открытия
(`src/ui/chest-reveal.ts`); стили — в конце `src/style.css` (`.garage-body`
переведён на вертикальный поток секций с прокруткой). Чистая логика —
`src/game/equipment.ts` и `src/save/equipment.ts` (`docs/equipment-api.md`).

- **Экипировка** (`.garage-section-equipment`):
  - 4 слота `.garage-equip-slot[data-slot=weapon|armor|tail|core]` с
    названием, значением «Предмет · Редкость · Ур. N/5» (`.garage-equip-slot-value`)
    и кнопкой `button[data-action="unequip-slot"][data-slot]` «Снять» для
    надетого предмета;
  - инвентарь `.garage-inventory`: карточки `.garage-item[data-key][data-item]
    [data-slot][data-rarity][data-level]` с иконкой-символом, названием и
    редкостью, строкой «Слот · Ур. N/5 · ×count · надето», ТТХ
    (`equipmentStatSummary`) и кнопками `equip-item` («Надеть»/«Надето»,
    disabled если надет), `upgrade-item` («Ур. +1 · цена», «МАКС», disabled
    без монет), `merge-items` («Слить 3→1 · Обычный → Редкий», счётчик `(N/3)`,
    «Легенда не сливается»). Пустой инвентарь — подсказка
    `.garage-inventory-empty`.
- **Квантовые сундуки** (`.garage-section-chests`): две карточки
  `.garage-chest[data-kind=common|golden]` (цена 120/320, веса редкостей,
  «Токенов: N», кнопки `buy-chest` «Купить и открыть · цена» и `open-chest`
  «Открыть токен (N)»), под ними `.garage-chest-pity[data-pity]` с текстом
  «Гарантия Золотого сундука: X/4 · осталось N золотых до Эпик/Легенды».
- **Витрина Мечты** (`.garage-section-showcase`): 4 карточки
  `.relic-card[data-item]` для `quantum-blade`, `titan-aegis`,
  `supernova-reactor`, `metatron-heart` с символом, названием, «Легенда ·
  Реликвия», описанием суперэффекта, строкой «Путь получения: …» (Золотой
  сундук для Клинка/Сердца, «Звёздный сундук 16★» для Эгиды, «Дорога Кубков:
  1500 кубков» для Реактора) и статусом «Получено»/«Не получено»
  (`.is-owned` при наличии **любой Легендарной версии** реликвии в инвентаре:
  `itemId` + редкость `legendary`, любой уровень 1..5, проверка
  `hasLegendaryRelicInInventory`; после прокачки/слияния Легенды статус
  «Получено» сохраняется).
- **Экран открытия** (`ChestRevealOverlay`): показывается через
  `garage.showChestReveal(result)` после `buyChest`/`openChestToken`
  (`.chest-reveal-overlay` → `.chest-reveal-panel[data-rarity][data-item]
  [data-guaranteed]`): заголовок «ОБЫЧНЫЙ/ЗОЛОТОЙ СУНДУК ОТКРЫТ!», редкость и
  слот, крупная иконка-символ, название, «Слот: … · Ур. 1/5», ТТХ, плашка
  «ГАРАНТИРОВАННЫЙ ДРОП» (только при гарантии pity), строка «Открыт спутник: …»
  (если выпал), строка счётчика гарантии, кнопка `.chest-reveal-close`
  «Забрать». `slotTitle` — название слота (`Оружие носа` / `Броня корпуса` /
  `Хвостовой реактор` / `Квантовое ядро`), название предмета выводится
  отдельно. Экран закрывается кнопкой «Забрать», кликом по фону, Escape и
  системной кнопкой Back (через `app.ts`): он входит в модальный стек
  (`ModalState.chestRevealOpen`), Escape/Back/`closeOverlay` закрывают сначала
  ChestReveal, гараж остаётся открытым; `garage.closeChestReveal()` и
  `garage.chestRevealOpen` доступны для отладки.
- **Колбэки `GarageCallbacks`**: `onEquipItem(key)`, `onUnequipSlot(slot)`,
  `onUpgradeItem(key)`, `onMergeItems(key)`, `onBuyChest(kind)`,
  `onOpenChestToken(kind)`. В `app.ts` они вызывают чистые операции
  `src/save/equipment.ts`, `session.commit(next)`, затем
  `world.setEquipment(equipmentLoadoutFromSave(next))` (экипировка сразу
  влияет на бой и визуал змейки); при открытии сундука — `garage.showChestReveal`
  и звук `chest`/`fanfare` (Эпик/Легенда). Случайность сундуков — отдельный
  `Rng` приложения (не `world.rng`, детерминизм мира не затрагивается).
- **Демо-режим** `?ui=garage` и `createGarageShowcaseSave()` не менялись
  (пустой инвентарь, 0 токенов; секции 7В отрисуются).
- **Тесты**: `tests/ui/equipment-ui.test.ts` (GarageOverlay: слоты, карточки,
  кнопки и вызовы колбэков, сундуки/pity, 4 реликвии, экран сундука),
  `tests/save/equipment-save.test.ts` (операции сохранения),
  `tests/game/equipment-effects.test.ts` (влияние на `World`).
- **E2E** (`scripts/e2e-cdp.mjs`, сценарий 06): при `?e2e=1` RNG сундуков
  зафиксирован seed `E2E_CHEST_SEED = 20261216` (`debug.setChestSeed`), дроп
  и точная строка ТТХ вычисляются через `debug.chestOutcome`/`debug.statSummary`;
  проверяются дельты инвентаря от фактического состояния до покупки/гранта,
  а не абсолютные счётчики. Покупка Золотого (320, pity 0→1) и Обычного
  (120, pity без изменений) сундуков с экраном открытия, Escape закрывает
  ChestReveal при открытом гараже, «Надеть», прокачка Ур. 1→2 за 60 монет и
  слияние 3→1 «Обычный Ур. 2 → Редкий Ур. 2» с обновлением надетого слота.
