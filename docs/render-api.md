# Render API этапов 4Б/5Б — визуал, сезоны, HUD, ввод и демо-сцены

Этап 4А добавил ассеты эмблемы, чистые модули качества/камеры/LOD,
браузерный слой Canvas 2D и базовый ввод. Этап 4Б добавляет read-only
визуальные геттеры `World`, атласные визуалы всех шести боссов и их атак,
лужи/снаряды/змеёнышей/мины, кольцо сундука, Bounty, сжатие, радар лута,
мини-карту, сезонные частицы и шапочки, Санту с подарками и весенние коробки,
расширенный HUD и детерминированные демо-сцены для скриншотов. Гараж и `localStorage` добавлены в 4C1, звук,
вибро, настройки и splash — в 4C2 (`docs/audio-api.md`, `docs/splash-api.md`).
Этап 5Б добавил мультитач-ввод (`PointerRouter` + `TouchInput`, см.
`docs/input-api.md`), отрисовку джойстика/индикатора тапа, фиксацию камеры в
режиме follow, адаптивный HUD для смартфона, главное меню с вкладками,
меню паузы, кнопку BOOST и слот OTA. Capacitor/APK и OTA-логика — этап 6.

## Границы слоёв

- `src/core/**` и `src/game/**` не импортируют DOM и браузерные API.
- `src/game/visual.ts` — чистые типы и фабрики переиспользуемых визуальных
  снимков `World` (без DOM, таймеров и случайности).
- `src/seasons/config.ts` — `activeSeason: 'none' | 'newyear' | 'spring'`
  (по умолчанию `'none'`), `setActiveSeason`, `seasonalAmbientEnabled`.
- `src/seasons/ambient.ts` — чистый расчёт числа сезонных частиц и шапочек.
- Чистые модули рендера (тестируются в node, без `window`/`document`):
  `quality.ts`, `camera.ts`, `lod.ts`, `radar.ts`, `hud-format.ts`,
  `visual-descriptors.ts`, `seasonal-scene.ts`, `../seasons/ambient.ts`.
- Браузерные модули: `atlas.ts`, `background.ts`, `arena-fx.ts`,
  `minimap.ts`, `seasonal.ts`, `renderer.ts`, `loop.ts`, `input-basic.ts`,
  `input-visual.ts`, `app.ts`, `brand.ts`.
- Ввод 5Б: `src/input/pointer-router.ts` (чистый, без DOM, тестируется в node),
  `src/input/touch.ts` (DOM-адаптер Pointer Events), `src/input/index.ts`.
- UI 5Б: `src/ui/menu-state.ts`, `src/ui/pause-state.ts` (чистые состояния),
  `src/ui/menu.ts`, `src/ui/pause.ts`, `src/ui/controls.ts`, `src/ui/updates.ts`.

## Визуальные геттеры World (аддитивно, zero-GC)

Все объекты и массивы создаются один раз в конструкторе `World`; геттеры
перезаполняют их без `new` и без аллокаций. В `World.step()` изменений
поведения нет (только визуальное поле `Boss.aimAngle` у Титана).

| Геттер | Поля |
| --- | --- |
| `bossVisualState` | `active, kind, x, y, angle, length, armor, maxArmor, phase, attackKind, telegraph, aimAngle, afterimage, invulnUntil, defeated` |
| `bossEffectsVisualState` | `puddleCount, puddles[{x,y,radius,age}], projectileCount, projectiles[{x,y,angle}], youngCount, young[{x,y,angle,thickness,alive}], mineCount, mines[{x,y,radius,pulse}]` |
| `eventVisualState` | `activeKind, bannerKind, bannerTimer, bannerTitle, bannerSubtitle, markerX/Y/Kind, compressionActive, compressionRadius, compressionTargetRadius, compressionProgress, chestActive/X/Y/Progress/Wrapped, bountyActive/Id/X/Y, lootRadar` |
| `hudState` | `mode, timeLeft, campaignLevel, campaignPhase, massProgress, lives, sirenTimer, bossActive, bossArmor, bossMaxArmor, bossPhase, bossDefeated, bossTitle` |

- `bossVisualState` заполняется из `Boss` (`afterimage` вычисляется по
  `afterimageTimer > 0`), `kind = ''` и `active = false` без босса.
- `bossEffectsVisualState` синхронизирован с пулами `BossEffects` и `MineSystem`:
  число элементов совпадает с `count`, `age = max(0, time − bornAt)`,
  `angle` снаряда — `atan2(vy, vx)`.
- `eventVisualState` синхронизирован с `EventDirector` и `EventState`/`ChestState`:
  метка, баннер, сундук, цель Bounty (`markerX/Y`) и флаг `player.effects.lootRadar`.
- `World.eventState`, `World.chestState`, `World.bossState`, `World.minesState`,
  `World.campaignState` и прежние геттеры сохранены.
- `World.bossEffects` и `World.mines` остаются публичными для тестов/диагностики.

## Атлас (atlas.ts)

- Один offscreen canvas: сетка `12` колонок, `139` спрайтов (12 строк),
  итоговый размер `1152 × 1152` (ячейка 96 px), строится один раз;
  `rebuild(foodSet)` — при смене набора еды.
- Спрайты:
  - 21 статический: 4 кристалла, 3 неоновые сферы, 3 фрукта, монета,
    6 колб зелий, щит, крио, частица, вспышка;
  - 6 × 6: для каждого босса 3 спрайта тела, свечение, глаз и уникальная
    деталь (пластины Тарана, капли Гидры, корона Королевы, шлейф Фантома,
    кристаллы Императора, неоновое кольцо Титана);
  - 10 эффектов: `beam` (телеграф), `puddle`, `projectile`, `mine`, `spark`,
    `chest`, `chestGlow`, `crown`, `armor`, `arrow`;
  - 6 сезонных: `snowflake`, `santaHat`, `gift`, `santaSleigh`, `petal`,
    `springBox` (зелёно-розовая весенняя коробка с цветком);
  - 66 скиновых: 11 скинов × (3 тела, свечение, акцент, глаз);
    у Artem Edition акцент `triangles` — крупный (≈70% ячейки) непрозрачный
    треугольник `#35d8ff` с белым контуром и светлой внутренней вставкой.
- `shadowBlur`/`createRadialGradient` допустимы только внутри построения
  атласа и фона. В кадре — только `drawImage(atlas.canvas, sx, sy, sw, sh, …)`.
- `SpriteAtlas` экспортирует `bosses: BossSprites[]`, `effects: EffectSprites`,
  `seasonal: SeasonalSprites`, `skins: SkinSprites[]`, `spriteCount`.

## Дескрипторы (visual-descriptors.ts)

- `BOSS_VISUALS` — 6 уникальных палитр/паттернов/масштабов:
  Железный Таран (сталь/красный, `plates`, scale 1), Токсичная Гидра
  (зелёный, `drops`, 1.05), Королева Роя (фиолетовый, `crown`, 0.95),
  Мираж-Фантом (сине-фиолетовый, `ghost`, alpha 0.72), Ледяной Император
  (циан, `crystal`, 1.08), Неоновый Титан (радужный/неон, `neon`, 1.18).
- `bossVisual(kind)`, `bossVisualIndex(kind)`.
- `FOOD_SET_VISUALS` — `crystals` (4 варианта), `neon` (3), `fruits` (3);
  `foodSetVisual(id)`.
- `EVENT_VISUALS` — иконки баннера/мини-карты: `meteor` → crystal,
  `chest` → chest, `bounty` → crown, `frenzy` → flash, `compression` → beam.

## Боссы и эффекты в кадре (renderer.ts)

Порядок кадра `render(world, dt, totalTime)`:

1. камера (слежение, zoom по длине, `eagleEye`), видимый AABB, частицы буста,
   обновление сезонного ambient, скан куч лута для мини-карты/радара;
2. заливка `#050816`, фон-паттерн, граница арены (2 дуги);
3. `ArenaFx.drawCompression` — красноватая кромка сжатия по паттерну
   (паттерн и его `createRadialGradient` созданы один раз в конструкторе
   `ArenaFx` при сборке `Renderer`, вне кадра; в кадре только `stroke`);
4. лужи Гидры/Титана (атласный спрайт, пульс, полупрозрачность, вращение);
5. телеграф Тарана/Титана: спрайт `beam` длиной ~700–900 px по `aimAngle`,
   ширина/яркость/пульс зависят от `telegraph`;
6. лут по `world.foodSet` (`crystals`/`neon`/`fruits`);
7. сундук: спрайт + свечение, кольцо взлома `ArenaFx.drawChestRing`
   (arc толщиной 6, радиус 60, цвет 16 ступеней жёлтый→зелёный, при
   обвивании — зелёное свечение);
8. мины: пульсирующий спрайт + орбитальные искры (усиление при `pulse`);
9. ледяные снаряды: вращающийся кристалл + шлейф;
10. змеёныши Королевы/Титана: голова, 3 сегмента тела, свечение, глаза;
11. акторы: LOD-тело, палитра скина, акцент каждые 3 сегмента размером
    `0.9·thickness` (у Artem Edition — крупные голубые `#35d8ff`), свечение, глаза, щит,
    мигание неуязвимости, шлейф буста, сезонная шапка (newyear);
12. корона Bounty над целью (`bountyActive`, покачивание);
13. босс: тело с LOD-шагом, 3 цвета палитры, уникальная деталь каждые
    7 сегментов, голова с глазами; для Фантома — afterimage-след; над
    головой — `armor/maxArmor` спрайтов `armor` (заполненные/пустые);
14. частицы буста;
15. сезонные частицы (экранные координаты, `drawImage`);
16. стрелки радара лута (только при активном зелье);
17. мини-карта (`minimap.ts`);
18. HUD и баннеры.

Сезонная сцена (`seasonal-scene.ts`) рисуется в экранных координатах после
частиц: весенние коробки с лепестками, падающие подарки, Санта поверх них.
В кадре только `drawImage`; объекты сцены предсозданы.

В `renderer.ts` нет `shadowBlur`, `createRadialGradient`, `.map/.filter/.slice`;
дуг ровно 2 (граница арены). Единичные индикаторы с дугами вынесены в
`arena-fx.ts` (кольцо сундука, кромка сжатия) и `minimap.ts` (круг арены,
сектор метеорита, маркеры), чтобы не нарушать правило «без arc+fill для
сотен объектов».

### Броня босса и HUD

- `formatArmor`, `armorSegmentCount`, `formatLives`, `formatMassProgress`,
  `formatScore`, `formatTimer`, `formatMode`, `formatCampaignPhase`,
  `formatBossPhase` в `hud-format.ts` (чистые функции, unit-тесты).
- HUD: панель массы/очков/места, полоса энергии (существующая) и полоса
  массы, Топ-5 (обновление 4 Гц), режим сверху, таймер блица `M:SS`,
  панель кампании (уровень, фаза, полоса массы, жизни, сирена), броня
  босса (3–5 делений + подпись), баннер события/кампании на 3.5 с
  (иконка/заголовок/подзаголовок/остаток), индикатор «ЗОНА СЖАТИЯ».
- Текст системным шрифтом, без тяжёлых теней.

### Мини-карта (minimap.ts)

- 150×150 в левом нижнем углу: круг арены, игрок (белый/циан), боты,
  босс (красная точка + корона), 2–3 кучи лута (жёлтые пульсирующие точки),
  метки событий (сундук/охота/искра), сектор метеорита ±35° от центра по
  направлению метки, пунктирный круг цели сжатия, прямоугольник камеры.
- Размеры точек/иконок пересчитываются через `1/scale`, чтобы оставаться
  видимыми в мировом масштабе.

### Радар лута (radar.ts)

- `LootHeapScanner(max 3, ячейка 420 px)` — фиксированные хеш-буферы,
  вес `lootWeight`: кристалл = масса, монета = 1, зелье = 2, щит/крио = 3;
  возвращает до 3 куч (центроид, вес, число предметов) без аллокаций.
- `computeRadarArrow(playerX, playerY, targetX, targetY, width, height, margin, out)`:
  если цель вне safe-area (`margin = 46`), луч от игрока клампится к
  прямоугольнику экрана; `out = {x, y, angle, distance, onScreen}`.
- В кадре стрелки `arrow` рисуются только при `eventVisualState.lootRadar`.
- Мини-карта использует те же кучи (скан один раз за кадр).

## Сезонные хуки

- `activeSeason` по умолчанию `'none'`; переключается `setActiveSeason` или
  query-параметром `?season=newyear|spring`.
- `seasonalParticleCount(season, { preset, renderScale, particleLimit? })`:
  `0` для `none`, `econom` или `renderScale < 0.85` (включая NaN);
  `newyear` — до 96, `spring` — до 72, масштабируется `renderScale`
  (на 0.85: 82 и 61) и ограничивается `particleLimit` Auto-FPS.
- Скалярные варианты `seasonalEffectsEnabled(season, preset, renderScale,
  particleLimit?)`, `seasonalParticleCountFor(...)` и
  `seasonalHatEnabledFor(...)` не создают объект качества в кадре.
- `seasonalHatEnabled` — шапочки Деда Мороза только в `newyear` при живом
  ambient. `SeasonalAmbient` (render/seasonal.ts) — до 96 предсозданных
  частиц, детерминированный сид, экранные координаты; снег в newyear, лепестки
  в spring; 0 частиц при деградации/Econom. `hatsEnabled` кэшируется в
  `update()`, поэтому геттер не аллоцирует на каждой змейке.
- **Сцена S-1** (`seasonal-scene.ts`, чистая модель без DOM):
  `newyear` — Санта на `santaSleigh` раз в 18–25 с (сид сцены), пролёт
  4.4–5.2 с, 3–5 подарков `gift`, падение с ускорением и плавное затухание;
  `spring` — волны из 2–3 коробок `springBox` каждые 8–12 с, жизнь 6.4–7.3 с,
  вокруг рисуются 3 лепестка `petal`. В `update()` нет аллокаций: массивы
  `gifts` (8) и `boxes` (3), объекты Санты/подарков/коробок созданы один раз.
  При `seasonalEffectsEnabled() === false` (none/econom/scale < 0.85) сцена
  очищается и не рисуется.
- Шапки рисуются на головах змеек и боссов с поворотом по курсу.
- Демо: `?season=newyear&santa=now` — Санта стартует с прогрессом 0.18 уже в
  первом кадре (видны сани и подарки); `?season=spring&ui=none` — весенние
  коробки. Игровая логика/баланс не меняются: подарки и коробки не спавнят
  лут и не дают наград.
- `seasonalAmbientEnabled` из `config.ts` сохранён для OTA-переключателя.

## Ввод и мобильный HUD (этап 5Б)

- `Renderer.setInputSource(source)` принимает `PointerRouter` (структурный
  `InputVisualSource`); после `drawHud` вызывается `drawInputVisuals` из
  `src/render/input-visual.ts`: база/стик активного джойстика (радиус 56 px,
  стик клампится радиусом) и кольцо с arrow-индикатором тапа (~0.35 с).
  Только простые примитивы и статические цвета, без аллокаций и динамических
  строк в кадре; `renderer.ts` по-прежнему не содержит `arc(` сверх лимита
  теста чистоты (дуги индикатора вынесены в `input-visual.ts`).
- `Renderer.setFollowCamera(true)` (режим `controlMode === 'follow'`) после
  `camera.update(...)` вызывает `camera.snapTo(head)`: голова всегда точно в
  центре экрана, сглаженное отставание камеры отсутствует, а угол
  `atan2(y - centerY, x - centerX)` совпадает с направлением от головы. В
  режиме `joystick` камера работает как раньше (плавное следование).
- Адаптивный HUD (`drawHud`): панель массы/очков остаётся слева сверху;
  блок Топ-5 сдвинут левее на 64 px, чтобы не пересекаться с DOM-кнопкой
  паузы в правом верхнем углу. При `cssWidth < 600` Топ-5 переносится под
  левую панель (при `cssWidth < 480` скрывается, место и ранг остаются в
  левой панели), время/сирена рисуются под панелью, ширина полосы босса и
  баннера ограничена шириной экрана. DOM-слой (меню, пауза, настройки,
  гараж, BOOST, кнопка паузы) использует `env(safe-area-inset-*)`,
  `touch-action: none`, `overscroll-behavior: none`, `user-select: none`,
  тач-цели ≥ 44 px и не создаёт горизонтального скролла в портрете
  390×844 и ландшафте 844×390.
- В игре при `demo=touch` (замороженная сцена) синтетические
  `pointerDown`/`pointerMove` с `pointerId 9001` показывают активный
  джойстик и кнопку BOOST для скриншота.

## Демо-режимы и query-параметры

`app.ts` читает `window.location.search`:

| Параметр | Значения | Действие |
| --- | --- | --- |
| `quality` | `auto` (по умолч.), `econom`, `ultra` | пресет качества и Auto-FPS |
| `season` | `none` (по умолч.), `newyear`, `spring` | `setActiveSeason` |
| `santa` | `now` | первый пролёт Санты сразу (`newyear`) |
| `skin` | id из `SKINS` (напр. `legend-artem`) | скин игрока; неизвестный → `common-emerald` |
| `food` | `crystals` (по умолч.), `neon`, `fruits` | `WorldOptions.foodSet` и атлас |
| `demo` | `boss`, `hydra`, `campaign`, `event`, `touch` | детерминированная сцена (`touch` — джойстик + BOOST) |
| `ui` | `menu`, `creator`, `pause`, `garage`, `settings`, `none` | экран/оверлей при старте; без `ui` по умолчанию открывается меню с вкладкой «Игра» |
| `touch` | `joystick`, `follow` | демо-переопределение `controlMode` (не пишется в сохранение) |
| `skipSplash` | `1` | без splash; меню/экран доступен сразу |

- Сид фиксирован: `DEFAULT_SEED = 20261214`.
- Обычный запуск (без `ui`/`demo`/`mode`/`season`/`skin`/`food`/`touch` и
  без `santa=now`/`boxes=now`) открывает главное меню на вкладке «Игра»;
  мир не шагает, рендер рисует фон. `?ui=menu` и `?ui=creator` используют
  демонстрационное сохранение `createMenuShowcaseSave()` без записи в
  `localStorage`; `?ui=pause` открывает меню паузы; `?ui=garage`/`?ui=settings`
  сохраняют прежнее поведение showcase-оверлеев. Старые demo/screenshot
  параметры (`demo`, `mode`, `season`, `skin`, `food`, `ui=none`, `santa`,
  `boxes`, `touch`) запускают игру напрямую, чтобы не ломать прежние сцены.
- `?demo=boss` — `classic`, игрок в центре, `spawnBoss(0, 430, -40, π)`,
  декоративные лужи/мины через публичный API, 0.3 с шага → телеграф
  Тарана и броня 3/3; мир замораживается после подготовки.
- `?demo=hydra` — `classic`, `spawnBoss(1, 1000, -300, …)`, 6 с шага →
  лужи Гидры, змеёныши; заморозка.
- `?demo=campaign` — `mode: 'campaign'`, уровень 2, игрок + масса 200 px
  (≈73% цели), 0.5 с шага → HUD кампании (уровень, фаза, масса, жизни).
- `?demo=event` — `classic`, `startEvent('chest')`, игрок у сундука, 1.1 с
  шага с удержанием позиции → баннер, сундук, прогресс-кольцо.
- В замороженных демо `loop.update` не вызывает `world.step`, камера и
  анимации рендера продолжают работать; `window.__snakeArenaStats`
  заполняется штатно.
- `?demo=event` использует публичные `world.startEvent`, `world.chestState`;
  `?demo=boss` — `world.spawnBoss`, `world.bossEffects.spawnPuddle`,
  `world.mines.spawnAt`. Игровая логика/баланс не меняются.

## Проверки и скриншоты

```bash
npm run typecheck
npm run test:run       # не требует dist/: dist-тесты пропускаются без него
npm run build
npm run verify:dist    # артефакты dist/ проверяются после сборки
```

`npm run test:run` не требует наличия `dist/` и не зависит от порядка
«test → build»: тесты размеров и утечки `emblem-source` пропускаются без
собранного `dist/`, а тест наличия WebP и иконок — без полного набора
артефактов. Полнота `dist/` (index.html, JS, CSS, WebP < 120 КБ, `favicon.png`,
`icon-192.png`, отсутствие `emblem-source` и файлов > 1.5 МБ) проверяется
после сборки командой `npm run build && npm run verify:dist`.

```bash
npx vite preview --port 4173 &
google-chrome --headless=new --disable-gpu --hide-scrollbars \
  --window-size=1280,800 --virtual-time-budget=6000 \
  --screenshot=reports/stage4b/boss-ram.png \
  "http://127.0.0.1:4173/?demo=boss"
```

Скриншоты этапа 4Б (1280×800, PNG, `reports/stage4b/`):

| Файл | Сцена | Цветов (Pillow) |
| --- | --- | --- |
| `boss-ram.png` | Таран: телеграф, броня 3/3, лужи, мины, мини-карта | 50 811 |
| `hydra-puddles.png` | Гидра: лужи, броня 3/4 | 48 806 |
| `campaign-hud.png` | Кампания: уровень 2, фаза сбора, 73%, жизни 3/3 | 23 070 |
| `event-chest.png` | Сундук: баннер (текущая длительность 3.5 с), кольцо взлома | 35 715 |
| `newyear-artem.png` | Newyear + Artem Edition + fruits: снег, шапка, треугольники | 14 630 |

Все пять снимков — 1280×800; Pillow подтверждает > 20 цветов и непустую
центральную область (доля пикселей, отличных от фона, 0.04–0.20).
`newyear-artem.png` снят через Chrome DevTools Protocol в реальном времени
(~1.2 с после загрузки), пока Auto-FPS не снизил `renderScale`: при
`renderScale < 0.85` сезонные частицы по правилу отключаются (0 частиц),
поэтому снимок с `--virtual-time-budget` после деградации остаётся без снега.

Скриншоты исправлений 4fix (`reports/stage4fix/`, 1280×800):

| Файл | Сцена | Цветов (Pillow) |
| --- | --- | --- |
| `newyear-santa.png` | `?season=newyear&santa=now` (+`skipSplash=1`): сани, 3–5 подарков, снег | 32 123 |
| `artem.png` | `?skin=legend-artem&season=none` (+`skipSplash=1`): голубые треугольники, 363 px по методике `garage-api.md` | 19 746 |

`newyear-santa.png` снят через CDP в реальном времени (~2.1 с), пока
`renderScale` = 0.85 (порог включения сезонных эффектов); при 0.72 сцена
отключается. Старый `reports/stage4b/verify/artem.png` снят до усиления
узора и не является актуальным.

Замер среднего кадра в headless Chrome (`--disable-gpu`, программный
рендер, 1280×800) по `window.__snakeArenaStats`: **31.48 мс (31.8 FPS),
renderScale 0.72** на `?demo=boss` после 180 измеренных кадров. Это ориентир
для headless-программного рендера, а не эталон устройства.

## Скриншоты 5Б (мобильные)

Headless Chrome (`--headless=new --disable-gpu --hide-scrollbars
--force-device-scale-factor=1`), `vite preview`, путь `reports/stage5b/`:

| Файл | Сцена | Размер | Цветов (Pillow) | Центр (доля не-фона) |
| --- | --- | --- | --- | --- |
| `menu-portrait.png` | `?ui=menu&skipSplash=1`: вкладка «Игра», карточки Classic/Blitz/Campaign, скин/еда | 390×844 | 9 115 | 0.3818 |
| `creator-portrait.png` | `?ui=creator&skipSplash=1`: эмблема, подпись, Creator Edition, статистика | 390×844 | 14 298 | 0.3639 |
| `pause-landscape.png` | `?ui=pause&skipSplash=1`: Продолжить/Заново/В меню/Настройки/Гараж + управление | 844×390 | 7 722 | 0.4766 |
| `game-landscape-touch.png` | `?demo=touch&touch=joystick&skipSplash=1`: поле, джойстик, BOOST, пауза | 844×390 | 20 422 | 0.7952 |

Проверка Pillow: размеры совпадают, цветов > 20, центральная область
`x ∈ [0.15w, 0.85w], y ∈ [0.15h, 0.85h]` непустая (доля пикселей с
`r+g+b > 60` — 0.36–0.80). DOM-смоук `--dump-dom` подтвердил: по умолчанию
открыт `.menu-overlay` (вкладка «Игра»), `?ui=creator` показывает панель
`creator`, `?ui=pause` — `.pause-overlay`, `?ui=garage` — `.garage-overlay`;
в меню видны подпись «Руководитель и создатель проекта — Артём Кузьмин»,
бейдж Creator Edition, статус OTA и версия 0.5.0.

## Тесты 4Б

- `tests/render/radar.test.ts` — стрелки, clamp к краям, угол, дистанция,
  цель на экране, нулевая дистанция; кучи (вес, центроид, top-N, пустой пул).
- `tests/render/visual-descriptors.test.ts` — 6 уникальных палитр/паттернов
  боссов, совпадение `kind`/`title` с `BOSS_DEFINITIONS`, 3 набора еды,
  5 иконок событий.
- `tests/seasons/ambient.test.ts` — число частиц от сезона/пресета/
  `renderScale`/лимита, 0 при `econom` и `< 0.85`, шапочки только в newyear.
- `tests/render/hud-format.test.ts` — таймер `M:SS`, броня, сегменты, жизни,
  масса, очки, режимы и фазы.
- `tests/game/world-visual.test.ts` — аддитивные геттеры `World`: снимок
  босса/телеграф/afterimage, счётчики луж/снарядов/змеёнышей/мин и их
  совпадение с пулами, события (сундук, охота, сжатие, радар), HUD
  (classic/treasure/campaign, броня босса), переиспользование объектов.
- `tests/render/purity.test.ts` расширен проверкой чистых модулей 4Б
  (включая `seasonal-scene.ts`).
- `tests/render/seasonal-scene.test.ts` (10) — Санта в интервале 18–25 с,
  3–5 подарков и исчезновение, весенние коробки и повторные волны,
  Econom/scale < 0.85, zero-GC (переиспользование объектов), спрайты атласа.
- `tests/game/world-determinism.test.ts` (+4) — `stateHash` учитывает
  `startLength`/`speedScale`/`magnetScale`/`effectScale`, рантайм
  `applyUpgradeEffects` и флаги Титана `behaviorAimSet` /
  `behaviorStageBurstDone`; `tests/audio/synth.test.ts` (+1) — линейность
  локальной громкости. Всего после 4fix — 418 тестов (47 файлов).

## Тесты 5Б

- `tests/input/pointer-router.test.ts` (15) — джойстик, dead zone, второй
  палец BOOST, кнопка BOOST, UI-указатели, follow (тап/ведение/отпускание/
  сохранение курса/индикатор 0.35 с), cancel/lostpointercapture по одному
  pointerId, blur, повтор pointerId, смена режима, mouse-ввод ПК, двойной тап.
- `tests/input/touch.test.ts` (5) — DOM-адаптер на фейковых элементах:
  фильтрация pointerType, setPointerCapture, кнопка BOOST, cancel, UI-роль
  через window, blur, reset.
- `tests/save/settings.test.ts` (+3, всего 8) — `controlMode` default/
  setControlMode/миграция/клампы/roundtrip.
- `tests/ui/menu-state.test.ts` (3), `tests/ui/pause-state.test.ts` (4),
  `tests/ui/updates.test.ts` (2) — вкладки, пауза/автопауза, статус OTA.

Итого после 5Б — **471 тест** в 55 файлах: без `dist/` 468 passed +
3 skipped, после `npm run build` — 471 passed.


## Отложено

- **5В**: E2E (CDP, мультитач, пауза/рестарт/вкладки), стресс CPU 4x,
  счётчик комбо для готового звука `combo`.
- **6**: OTA-обновления (`src/updater/`, `@capgo/capacitor-updater`), Capacitor
  APK, иконки Android, Release Gate. В 5Б есть только слот «Обновления» и
  хук `onCheckUpdates` без сетевых запросов.
- Тряска камеры, игровые награды Санты/подарков и весенних коробок (сейчас
  это визуальный хук), выбор сезона из меню (пока только конфиг/query/OTA-хук).

## Этап 7А — бейджи уровней, импакт, нижние баннеры, стрелки и FPS

- **Бейдж «Ур. N»**: `LevelBadgeCache` (`src/render/level-badge.ts`) кэширует
  10 уровней × 4 состояния (игрок/нейтральный/добыча/хищник) в offscreen
  canvas 62×26 (×2); `Renderer.drawLevelBadges` в экранных координатах рисует
  только `drawImage`, скрывает за пределами экрана (замена числовых меток
  силы). Цвета: золотой — игрок, зелёный — `player.level ≥ bot.level + 2`,
  красный — `bot.level ≥ player.level + 2`, голубой — нейтральный.
- **Ореол эволюции**: у головы змеи Ур. ≥ 2 дополнительный `drawImage` свечения
  с размером от толщины/уровня (без `shadowBlur`).
- **Импакт**: `Renderer` следит за `World.impactVisualState.bossImpactSerial` →
  `CameraShake` (0.25 с, амплитуда 12 px, затухание квадратом, смещение
  world-трансформа); `drawImpactPopups` рисует тексты «МИНА! -1 БРОНЯ!» /
  «ХВОСТ! -1 БРОНЯ!» (1.3 с, подъём вверх); `drawLevelLossFlash` — крупная
  вспышка «-1 УРОВЕНЬ!» (1.8 с) по `levelLossFlashTimer`.
- **Финал босса**: при `defeatTimer > 0` тело босса дорисовывается с затуханием,
  `drawBossDefeatExplosions` по 8 точкам `Boss.defeatX/Y` рисует вспышки,
  частицы и искры из атласа; при `stun > 0` вокруг головы искры оглушения.
- **Баннеры**: `drawBanner` перенесён в нижнюю безопасную зону через чистый
  модуль `src/render/banner-layout.ts` (`layoutBanner`, `wrapBannerText`,
  `estimateBannerTextWidth`): учитывает размеры канвы, `safe-area` (из CSS
  `env(safe-area-inset-*)` через зонд в `app.ts`), прямоугольники мини-карты
  (`MINIMAP_MARGIN/SIZE`) и BOOST; выбирает самую широкую валидную зону —
  портрет 390×844: над мини-картой (`above-minimap`), ландшафт 844×390:
  справа от мини-карты (`right-of-minimap`), не перекрывая центр/игрока.
  Заголовок 22→16 px (1 строка) и подзаголовок 14→11 px (до 2 строк)
  переносятся по словам, суммарно 1–3 строки, весь текст виден без обрезки
  (проверено на «Удерживайтесь в круге 2.5 с или обвейте сундук телом»).
  `Renderer` кэширует `BannerLayout` и пересчитывает его только при смене
  текста/размера/иконки: в кадре нет аллокаций, `shadowBlur` и динамических
  шрифтов; полоса остатка времени 3.5 с. Unit-тесты —
  `tests/render/banner-layout.test.ts` (пересечения с мини-картой/BOOST,
  safe-area, перенос, все фразы событий и Кампании на 390×844 и 844×390).
  Скриншоты 7А (`?demo=event`, headless Chrome, Pillow > 20 цветов):
  `reports/stage7a/banner-portrait.png` — 390×844, 18 904 цвета, баннер
  (12, 576)–(378, 672) над мини-картой (14, 680)–(164, 830);
  `reports/stage7a/banner-landscape.png` — 844×390, 21 498 цветов, баннер
  (172, 300)–(716, 378) справа от мини-карты (14, 226)–(164, 376) и левее
  BOOST (724, 268)–(828, 372).
- **Стрелки**: `radar.ts` дополнен `RadarRectZone`, `RadarCircleZone`,
  `RadarExclusions`, `applyRadarExclusions` (zero-GC выталкивание из зон с
  приоритетом точки вне всех зон), `createHudExclusions`, `fillHudExclusions`
  (панель HUD, верхняя полоса, пауза, гараж/настройки при ширине > 700 и
  высоте > 500, мини-карта, круглая BOOST-зона), `isInExclusionZone`.
  `computeRadarArrow(..., exclusions?)` и `Renderer.drawRadarArrow` используют
  зоны для стрелок к кучам лута, боссу и метке события.
- **FPS-счётчик**: `Renderer.setShowFps(enabled)`; по умолчанию скрыт; при
  включении `updateFps` раз в 0.25 с обновляет строку и `drawHud` рисует
  компактный бокс под панелью HUD. Тумблеры — в Паузе и Настройках (см.
  `docs/save-api.md`).
- **Чистые модули**: `radar.ts` и `camera.ts` (`CameraShake`) по-прежнему без
  DOM и тестируются в node; `level-badge.ts` — браузерный модуль инициализации.


## Этап 7Б — визуал перков, спутников и safe-area BOOST (MINOR 7А)

- `SpriteAtlas` дополнен спрайтом `effects.orb` (орбитальный щит) и массивом
  `companions` из 8 спрайтов (`COMPANION_DEFINITIONS`, цвет/форма по роли);
  `TOTAL_SPRITES` учитывает `EFFECT_SPRITES = 11` и `COMPANION_SPRITES = 8`.
  Как и раньше, `shadowBlur`/`createRadialGradient` используются только при
  построении атласа, в кадре — `drawImage`.
- `Renderer` рисует по `world.perkVisualState` искры огненного следа
  (`effects.spark`, пул ≤12), вспышку молнии шоковой ауры (`effects.beam` +
  `effects.spark`), орбитальный шар (`effects.orb`) и активного спутника
  (`atlas.companions[companionVisualState.index]`). Всё — без аллокаций,
  `shadowBlur` и `arc()` в кадре.
- **MINOR 7А (safe-area BOOST):** `computeBoostRect(width, height, safeArea)`
  в `src/render/banner-layout.ts` вычисляет прямоугольник кнопки BOOST с
  учётом `env(safe-area-inset-*)` (в ландшафте с вырезом кнопка сдвигается
  внутрь). `Renderer.setSafeArea(insets)` обновляет отступы и сбрасывает кэш
  раскладки баннера; `app.ts` в `resize` перечитывает safe-area
  (`readSafeAreaInsets()`) и вызывает `renderer.setSafeArea(...)`, поэтому
  `layoutBanner` пересчитывается при resize/повороте. Раскладка баннера
  по-прежнему кэшируется: при смене текста/размера/safe-area происходит
  разовый cache miss — вызов `layoutBanner` вне горячего пути отрисовки
  текста (один раз на баннер, затем только чтение готовых строк/координат).
- `docs/SPEC.md:49` исправлено: баннер живых событий показывается 3.5 с.
