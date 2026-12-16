# SNAKE ARENA: HYPER EVOLUTION

Мобильная неоновая змейка-арена в духе Worms Zone.io / Snake Clash: 16 змей
(15 ботов + игрок), 500+ объектов лута, шесть боссов, кампания, гараж, OTA и
сборка в Capacitor APK.

**Версия 1.1.0 (финальный релиз этапа 7 — 7А/7Б/7В/7Г).** Реализованы
игровое ядро и все режимы, рендер с Auto-FPS, сохранения, звук и вибро,
сенсорное управление, OTA-модуль (`src/updater/**`), Capacitor 7
Android-проект, GitHub Actions workflow (`.github/workflows/release.yml`:
тесты/сборка/OTA/E2E/Pages + облачная сборка APK и GitHub Release),
генератор `manifest.json`, валидатор workflow и Release Gate. В 1.1.0 вошли
этапы 7А (эволюция 1–10 и толщина, пищевая цепочка, Боссы 2.0, боевой UX),
7Б (перки 1 из 3, контракты, кубки/звания, Пилот 1–50, 3 звезды, спутники,
Save v3), 7В (48 вариантов экипировки, Квантовый Клинок Всевластия,
слияние 3→1, сундуки/`chest_pity`, Витрина Мечты, кликабельная шапка,
«Как играть», итоги Арены) и 7Г (версия 1.1.0, Android `versionName 1.1.0` /
`versionCode 3`, документация и финальные гейты). Версия **1.0.1** — прошлый
патч-релиз этапа 6В: в нём исправлен шаг Android SDK облачной сборки (вместо
`android-actions/setup-android@v3` используется предустановленный SDK раннера
`ANDROID_HOME`); первый облачный запуск `v1.0.0` (run 49672062678): `web` —
успех, `deploy` — блокировка Pages environment (исправлено настройками
репозитория: добавлена tag-политика `v*`), `android` — падение на
`sdkmanager tools` (`Failed to find package 'tools'`). Финальные локальные
ворота 1.1.0 (фактический прогон): `typecheck` — exit 0, `build` — exit 0,
`verify:dist` — exit 0, `test:run` — **97 файлов, 849 тестов**,
`verify:workflow` — **78 проверок**, `e2e` — **9 сценариев, 196 проверок**,
`e2e:stress` — **20/20**; `npm run build && npx cap sync android` — exit 0
(веб-ассеты в `android/app/src/main/assets/public`, без `art-source`/
`release`/`emblem-source`). Локально APK не собран — в окружении JDK 11 и
нет Android SDK; облачная сборка APK и GitHub Release выполняются на теге
`v1.1.0` (аннотированный тег и пуш ставит руководитель после ревью).

## Этап 7А — эволюция, пищевая цепочка, Боссы 2.0 и боевой UX (в составе 1.1.0)

Этап **7А** реализован в составе релиза **1.1.0** (исторически на этапе 7А
версия оставалась **1.0.1**). Подробный API — `docs/evolution-api.md`.

- **Уровни эволюции 1..10** по длине (`src/game/evolution.ts`): пороги
  `0, 320, 430, 580, 780, 1040, 1380, 1820, 2400, 3150` px (ранние сжаты:
  Ур. 2–3 за первые 30–60 с активной игры). `Actor.level` пересчитывается
  детерминированно, `Actor.syncEvolution()` выставляет толщину
  `0.85x (Ур. 1) → 2.20x (Ур. 10)` от базовых 22 px (18.7 → 48.4 px);
  пропорционально растут `headRadius`, радиус подбора еды/лута, шаг сегментов,
  `BodyGrid` и радиус магнита (`Actor.reachScale`); `baseSpeed/baseTurnRate` и
  апгрейды не меняются; палитра скинов (включая Artem Edition) не искажается.
- **Пищевая цепочка**: при разнице уровней ≥ 2 меньший съедается большим при
  контакте (голова-голова и голова/тело в обе стороны) без урона для хищника —
  взрыв лута, монеты, `kills`/очки; при разнице < 2 сохранены прежние правила
  `f893bf1` (длина в лоб, подрезка хвоста). Щит и неуязвимость работают.
  Боты учитывают уровни: хищник преследует добычу, добыча избегает хищника.
- **Бейджи «Ур. N»** над видимыми головами — кэш canvases 10×4 (`LevelBadgeCache`,
  только `drawImage`), цвета: золотой игрок, зелёная добыча, красный хищник,
  голубой нейтральный; ореол эволюции у головы.
- **Потеря уровня в Кампании**: смерть в `boss`-фазе при жизни > 0 отнимает
  ровно один уровень (длина = порог текущего уровня − 1, минимум Ур. 1),
  толщина пересчитывается, падают 8–10 кристаллов, вспышка «-1 УРОВЕНЬ!» 1.8 с.
- **Боссы 2.0**: `Boss.stun = 1.8 с` при снятии брони (контактный урон головой
  и телом отключён, мины/снаряды/лужи по своим правилам); мины спавнятся к
  паре игрок–босс в кольце 300–900 px вокруг игрока/босса/середины (fallback
  500–1500 вокруг босса без пары); при снятии брони — тряска камеры 0.25 с и
  попапы «МИНА! -1 БРОНЯ!» / «ХВОСТ! -1 БРОНЯ!»; после последней брони —
  8 взрывов вдоль тела за 1.2 с до перехода в `victory`.
- **Стрелки радара** (кучи, босс, метка события) отсекаются от запретных зон
  HUD: BOOST, пауза, верхние панели/таймеры, гараж/настройки, мини-карта.
- **Уведомления**: баннеры событий и Кампании — в нижней безопасной зоне,
  крупный шрифт, показ 3.5 с; по 4 живым фразам на событие и на баннер
  Кампании (детерминированная ротация), 3 подписи награды сундука.
- **Победы Кампании**: уровни 1..5 играют обычную тему `victory`, финальная
  `fanfare` — только после 6-го босса. На экране поражения — «Ещё раз» и
  «В Гараж» рядом (`CampaignDefeatOverlay`).
- **FPS-счётчик** скрыт по умолчанию; `settings.showFps` (v2-совместимо,
  по умолчанию `false`) и тумблеры в Паузе и Настройках.

Проверки 7А (после закрытия замечаний ревью): `typecheck` — успешно;
`test:run` — **85 файлов, 690 тестов** (после `build`, включая 4 dist-теста;
все passed, exit 0), `build` — успешно, `verify:dist` — успешно, `e2e` —
**9/9 сценариев, 171 проверка**, exit 0. База 7А — 84 файла, 678 тестов;
+12 новых тестов (6 — раскладка баннера `tests/render/banner-layout.test.ts`,
4 — защита модалок в `tests/ui/pause-state.test.ts`, 1 — CSS кнопок поражения
в `tests/ui/campaign-defeat.test.ts`, 1 — Back с поражения в
`tests/native/back-button.test.ts`). До этапа было 612 passed + 4 skipped
(616); существующие тесты 7А осмысленно обновлены под новые правила
(см. `docs/evolution-api.md`).

## Этап 7Б — перки, контракты, кубки, Пилот, 3 звезды, спутники и Save v3 (в составе 1.1.0)

Этап **7Б** реализован в составе релиза **1.1.0** (исторически на этапе 7Б
версия оставалась **1.0.1**, без push). API — `docs/perks-api.md`,
`docs/progression-api.md`, `docs/save-api.md`.

- **6 квантовых перков в бою** (`src/game/perks.ts`): выбор 1 из 3 при первом
  за забег достижении Ур. 3, 5 и 7 (битовая маска порогов в `PerkState`;
  после потери уровня повторно не выдаётся), выдача детерминирована
  `World.rng`, мягкая пауза (мир и время стоят), 3 крупные карточки
  (`src/ui/perks.ts`, один тап), маска/состояние входят в `stateHash`:
  Огненный след (искры каждые 0.3 с, жизнь 2 с, радиус 28, пул ≤12,
  замедляют мелких ботов и сжигают змеёнышей), Шоковая аура (раз в 3 с
  молния по ближайшему миньону в радиусе 220 с дропом; без цели заряд не
  тратится), Квантовый пылесос (пассивный магнит +150 px, скорость 450),
  Бронебойный хвост (монеты ×1.4 за убийства и +40 единиц энергии за
  убийство/снятие брони босса), Энерго-вампир (убийство → 100% энергии),
  Орбитальный щит (шар на орбите `headRadius + 30` сбивает снаряды
  Императора и миньонов; спрайт в атласе).
- **Контракты** (`src/game/contracts.ts`): 12 типов (кристаллы, монеты,
  убийства, сундуки, броня босса, время, уровень, зелья, буст, Топ-5,
  боссы, дистанция), один активный, прогресс в HUD, выполнение → фанфара +
  тост, затем следующий контракт детерминированно; награды (монеты/кубки/XP)
  начисляются в `recordRun` идемпотентно по `runId`.
- **Кубки и 7 званий** (`src/game/progression.ts`): Юный Пилот 0, Следопыт
  100, Охотник 250, Капитан 450, Мастер Арены 700, Командир Отряда 1000,
  Легенда Арены 1500; +5 за Топ-5 (после ≥30 с), +10 за Короля Арены (#1),
  −10 за раннюю смерть (<30 с вне Топ-5), не ниже 0; + контрактные кубки.
- **Уровень Пилота 1–50**: XP за забег (кристалл 2, убийство 8, босс 40,
  100 px дистанции = 1, + XP контрактов), кривая `100 + 25×(ур−1)`
  (порог 50 уровня — 34 300 XP); каждый уровень +25 монет и +1% к монетам
  (накопительно, максимум +49%; бонус применяется к наградам и лут-монетам
  в `recordRun`), каждый 5-й уровень — Обычный сундук (`chests.common`).
- **Кампания и 3 звезды**: на чистом сохранении открыт только Ур. 1,
  победа открывает следующий; ★ пройден, ★★ осталось ≥2 жизней, ★★★ 3
  жизни или быстрая победа (время уровня ≤90 с); `stageStars[6]` хранит
  максимум; звёздные сундуки 6★/12★/16★ и Дорога Кубков 100..1500 с
  кнопками «Забрать награду» (один раз, награды монеты/XP/сундуки);
  `campaignLevelTime`/`campaignStars` в `World`, миграция старых сохранений
  без потери открытых уровней.
- **8 спутников** (`src/game/companions.ts`): Сборщик (раз в 0.5 с забирает
  до 3 ближайших монет/кристаллов в радиусе 150), Защитник (раз в 25 с
  сбивает ближайший снаряд/миньона в радиусе 220, иначе мини-щит 1.5 с),
  Охотник (раз в 1.8 с убивает змеёныша в радиусе 200); открываются за
  боссов Кампании 1–6, 6★ и 16★ (и API `unlockCompanion` для сундуков 7В);
  один активный, сглаженно летит рядом, спрайт в атласе, выбор в гараже.
- **Save v3** (`src/save/`): цепочка миграций v0/v1/v2 → v3; новые поля
  `trophies, xp, pilotLevel, stageStars[6], claimedStarChests,
  claimedTrophyRewards, inventory {items}, equipped {slots}, chestPity,
  unlockedCompanions, activeCompanion, debugHud, medals, chests
  {common,golden}`; `settings.showFps` перенесён в `debugHud` (зеркало
  сохранено для совместимости 7А); битый JSON — безопасные дефолты.
- **UI**: компактный HUD контракта/кубков/Пилота (`ProgressHud`), окно
  прогресса с вкладками «Звания и Кубки», «Уровень Пилота», «Звёзды и
  награды» (`ProgressionOverlay`, кнопка меню «Звания, Пилот и Звёзды»),
  выбор спутника в гараже, перк-оверлей; для кликабельной шапки меню 7В
  экспортированы `menuHeaderSummary` и др.
- **MINOR 7А**: прямоугольник BOOST учитывает реальный safe-area
  (`computeBoostRect`), пересчитывается при resize (`renderer.setSafeArea`
  + перечитывание `readSafeAreaInsets` в `resize`), кэш раскладки баннера
  сбрасывается (разовый cache miss задокументирован); в `docs/SPEC.md:49`
  баннер событий исправлен на 3.5 с.

Проверки 7Б: `typecheck` — успешно; `test:run` — **92 файла, 793 теста**
(после `build`, включая dist-тесты), все passed, exit 0; `build` — успешно;
`verify:dist` — успешно; `e2e` — **9/9 сценариев, 173 проверки**, exit 0;
`e2e:stress` — 20/20, exit 0. Новые тесты: `tests/game/perks.test.ts` (19),
`contracts.test.ts` (17), `progression.test.ts` (15), `companions.test.ts`
(10), `tests/save/progression-save.test.ts` (19),
`tests/save/save-v3-migration.test.ts` (7),
`tests/ui/progression-ui.test.ts` (9), плюс тесты safe-area BOOST в
`tests/render/banner-layout.test.ts` (+3) и +1 тест миграции в
`tests/save/storage.test.ts`. Закрытие ревью 7Б добавило 11 тестов:
+2 к `tests/game/leaderboard.test.ts` (ранг на момент смерти),
+1 к `tests/game/campaign.test.ts` (сброс на переходе victory → уровень),
+4 к `tests/save/progression-save.test.ts` (учёт Кампании и Blitz),
+3 к `tests/ui/progression-ui.test.ts` (кэш HUD, серии контрактов),
+1 к `tests/game/contracts.test.ts` (сброс трекера). Существующие тесты 7А осмысленно
обновлены под v3 и выбор перков (без ослабления проверок).

## Этап 7В — арсенал, «Квантовый Клинок Всевластия», слияние 3→1, сундуки и UI (в составе 1.1.0)

Этап **7В** реализован в составе релиза **1.1.0** (исторически на этапе 7В
версия оставалась **1.0.1**, без push; 7Г поднял её до **1.1.0**). API —
`docs/equipment-api.md`, обновления — `docs/save-api.md`, `docs/garage-api.md`,
`docs/progression-api.md`, `docs/e2e-api.md`.

- **Экипировка: 4 слота × 12 предметов × 4 редкости = 48 вариантов**
  (`src/game/equipment.ts`, `docs/equipment-api.md`): `weapon` (Плазменные
  Клыки, Крио-Жало, Квантовый Клинок Всевластия), `armor` (Карбон-Чешуя,
  Анкило-Панцирь, Эгида Титана), `tail` (Форсаж Раптора, Вихрь-Турбина,
  Реактор «Сверхновая»), `core` (Ядро Алчности, Ядро Магнита, Сердце
  Метатрона). Редкости Обычный/Редкий/Эпик/Легенда (×1.0/1.3/1.7/2.2), уровень
  предмета 1–5 (+15% ТТХ за ступень, ×1.60 на Ур. 5). Все ТТХ влияют на бой:
  урон/радиусы/интервалы, замедление, авто-щит (18/scale с), снижение подрезки
  и защита, скорость/буст/расход, хвостовое притяжение и урон, мини-мины
  (пул ≤8, жизнь 4 с, кулдаун 0.8 с), бонус монет, магнит, реген/зарядка/волна.
- **4 Легендарные Реликвии и пути** (Витрина Мечты в гараже):
  Квантовый Клинок и Сердце Метатрона — Золотой сундук (легендарный пул 50/50,
  в т.ч. гарантия на 5-м золотом); **Эгида Титана** — Звёздный сундук **16★**;
  **Реактор «Сверхновая»** — Дорога Кубков **1500 Кубков**. Награды 7Б
  расширены полем `RewardBundle.items` и реально выдают
  `titan-aegis:legendary:1` / `supernova-reactor:legendary:1`.
- **Квантовый Клинок Всевластия**: при бусте перед головой появляется
  энергомеч (отрезок `headRadius×0.5 … +bladeLength`, радиус `bladeRadius`),
  рубящий ледяные снаряды и миньонов; на Легенде порог пожирания снижается
  с `+2` до **`+1` уровня** (`World.eatGapFor`, интеграция с пищевой цепочкой
  7А — голова/тело/лоб в лоб).
- **Эгида Титана**: +1 жизнь в Кампании (`Campaign.setExtraLives` → старт
  уровня `lives = 3 + 1`); при потере щита или жизни — волна отброса
  (`shockwaveRadius = 260×scale`, `shockwavePush = 180×scale`) ботов, миньонов
  и босса с клэмпом в арену; радиус арены не меняется. Снятие бонуса не
  опускает текущие жизни ниже 1 (фаза boss не застревает на `lives=0`);
  повторное надевание снова добавляет бонус, старт уровня даёт 3+1.
- **Реактор «Сверхновая»**: при бусте каждые ~0.6 с (с учётом `chargeRate`)
  сбрасывает мини-мину в точку хвоста (клэмп в арену), пул ≤8, жизнь 4 с;
  мина бьёт ботов (урон длине + замедление), миньонов и броню босса
  (`hitArmor('mine')`) с кулдауном 0.8 с; один проход на мину за шаг — без
  двойного срабатывания за тик.
- **Сердце Метатрона**: `chargeRate = 1 + 0.15×scale` ускоряет регенерацию
  энергии буста, накопление шоковой ауры перка и таймеры экипировки; ударная
  волна (`heartWaveRadius = 150×scale`, кулдаун `4/√scale` с, урон
  `16×scale`) по ботам/миньонам/снарядам/броне босса.
- **Прокачка, слияние 3→1, сундуки**: уровни предмета 1–5 (цены 60/120/220/360
  монет), слияние 3 копий одной редкости → 1 копия следующей с тем же уровнем
  (Легенда не сливается; надетый предмет переезжает в новый ключ; атомарно);
  Квантовые сундуки Обычный **120** / Золотой **320** монет (веса 70/23/6/1 и
  35/40/20/5), `chest_pity`: каждый 5-й Золотой гарантирует Эпик/Легенду
  (счётчик `chestPity` 0..4 виден в гараже/шапке/экране открытия и
  сбрасывается после гарантии); токены 7Б (`chests.common/golden`) открываются
  там же (`openChestToken`); шанс спутника из сундука 8%/20%; яркий экран
  открытия (`ChestRevealOverlay`): `slotTitle` — точное название слота
  (Оружие носа/Броня корпуса/Хвостовой реактор/Квантовое ядро), предмет
  показывается отдельно; экран закрывается кнопкой «Забрать», фоном и Escape
  (первым в модальном стеке гаража; Back/закрытие гаража учитывают
  `garage.chestRevealOpen`). В E2E (`?e2e=1`) RNG сундуков фиксируется
  seed `E2E_CHEST_SEED = 20261216` (в обычной игре — время/случайность),
  проверки идут по дельте инвентаря и точной строке `equipmentStatSummary`.
- **Save v3**: `inventory.items` использует ключи `item:rarity:level` (лимит
  ключей поднят до 512), `equipped.slots` — `weapon|armor|tail|core` → ключ;
  миграция v0/v1/v2→v3 и нормализация старых v3-заготовок сохранены,
  битый JSON — дефолты, монеты/скины/рекорды/прогресс не теряются.
- **Визуал на змейке**: 48 спрайтов предметов + `effects.blade/wave/miniMine`
  в Sprite Atlas (`EQUIPMENT_SPRITES = 48`, `EFFECT_SPRITES = 14`); в бою
  оружие у головы (с энергомечом при бусте), броня на корпусе, реактор у
  хвоста и ядро-аура рисуются только `drawImage`/`drawSprite`, без
  `shadowBlur`, `createRadialGradient`, `.map/.filter/.slice` и новых `arc()`,
  0 аллокаций в кадре; цвета/скины (включая Artem Edition) не изменены.
- **UI**: в гараже — секции «Экипировка» (4 слота, инвентарь, «Надеть»/«Снять»,
  прокачка, слияние), «Квантовые сундуки» (цены, веса, токены, pity) и
  «Витрина Мечты» (4 реликвии с эффектами и путями; «Получено» — при наличии
  любой Легендарной версии реликвии любого уровня, в т.ч. после прокачки);
  окна прогресса и шапки показывают реликвии 16★/1500 через общий
  `formatRewardBundle`; кликабельная шапка меню
  (Звание/Кубки, Уровень Пилота 1–50, Звёзды X/18 ★, Монеты) открывает
  подробные окна (`HeaderInfoOverlay`); «? Как играть» в Меню и Паузе
  (`HowToPlayOverlay`, 8 блоков, прокрутка, Esc/Back); обновлённый экран итогов
  Арены (`BlitzResultsOverlay`): место, макс. уровень, контракты, монеты, +XP,
  Δ Кубков и кнопка «В Гараж» рядом с «Играть снова»/«В меню». В `World.result`
  добавлены `maxLevel, contracts, coins, xp, trophies`; в итогах показывается
  фактическая net-дельта сохранения из `finishRun` (флаг `recorded`, без
  fallback на gross `world.result.coins`; траты в гараже дают отрицательную
  или нулевую дельту) без двойного начисления. `World.stateHash` включает
  `EquipmentState.mineCursor` и `Campaign.extraLives`.

Проверки 7В (после закрытия CHANGES_REQUESTED): `typecheck` — успешно;
`test:run` — **97 файлов, 848 тестов** (все passed, exit 0; после `build`
включая dist-тесты); `build` — успешно; `verify:dist` — успешно;
`e2e` — **9/9 сценариев, 196 проверок**, три прогона подряд exit 0;
`e2e:stress` — 20/20, exit 0. Новые тесты 7В (+55 к 793):
`tests/game/equipment.test.ts` (14: каталог/ТТХ/сундуки + точные значения и
единицы всех 48 вариантов + монотонность), `tests/game/equipment-effects.test.ts`
(17: + снятие Эгиды на 1 жизни), `tests/save/equipment-save.test.ts` (10:
+ точный `slotTitle` всех 4 слотов), `tests/ui/equipment-ui.test.ts` (8:
+ точная строка «редкость · слот», Escape/фон сундука, Витрина после
прокачки), `tests/render/equipment-visual.test.ts` (2); доработка ревью
добавила тесты `tests/game/world-determinism.test.ts` (+2: `mineCursor` и
`Campaign.extraLives` в `stateHash`), `tests/ui/progression-ui.test.ts`
(награды-реликвии 16★/1500), `tests/ui/blitz-results.test.ts` (+1: net-дельта
монет, отрицательная/нулевая), `tests/ui/pause-state.test.ts` (+1:
`chestRevealOpen` — модальный слой); осмысленно обновлены
`tests/ui/blitz-results.test.ts`, `tests/game/blitz-results.test.ts` и
`tests/game/events.test.ts` (новые поля `TreasureResult`, сводка итогов и
«В Гараж»), существующие тесты 7А/7Б не ослаблены.

## Этап 7Г — финальный релиз 1.1.0

- **Версия 1.1.0:** `package.json`/`package-lock.json`, `src/version.ts`
  (`APP_VERSION = '1.1.0'`), Android `versionName "1.1.0"`, **`versionCode 3`**
  (осознанное решение: у 1.0.1 был `versionCode 2`; Android требует большего
  `versionCode` для установки обновления поверх, поэтому 3, а не 2).
  UI-версия (`Версия 1.1.0`), ожидания E2E и релизный тест согласованы.
- **OTA-манифест:** `scripts/generate-manifest.mjs` берёт `version` из
  `package.json` → `version: 1.1.0`, `currentVersion: 1.1.0`, `ios/android:
  1.1.0`, `url: https://lbb4000-dotcom.github.io/snake-arena/dist.zip`;
  `minNativeVersion` по умолчанию оставлен **`1.0.1`** — APK 1.0.1 совместим
  с веб-бандлом 1.1.0 (новых нативных плагинов нет; состав плагинов
  `@capacitor/app`, `@capacitor/haptics`, `@capgo/capacitor-updater` не
  менялся). Переопределяется `--min-native`/`MANIFEST_MIN_NATIVE`.
- **Android sync:** `npm run build && npx cap sync android` проходит без
  SDK/JDK, копирует актуальные веб-ассеты в
  `android/app/src/main/assets/public` (index.html, favicon.png,
  icon-192.png, assets/*), плагины найдены (3); `art-source`/`release`/
  `emblem-source` отсутствуют.
- **CI/CD:** workflow `release.yml` не менялся; job `android` уже использует
  предустановленный Android SDK раннера (шаг с `ANDROID_HOME`/
  `ANDROID_SDK_ROOT`, без `setup-android`/`sdkmanager tools`),
  `verify:workflow` — 78 проверок, exit 0.
- **Финальные гейты 1.1.0 (фактический прогон):** `npm run typecheck` —
  exit 0; `npm run test:run` — **97 файлов, 849 тестов** (после
  `npm run build`, включая dist-тесты; +1 тест согласования версий в
  `tests/release/manifest.test.ts`); `npm run build` — exit 0;
  `npm run verify:dist` — exit 0; `npm run verify:workflow` — exit 0 (78);
  `npm run e2e` — **9/9 сценариев, 196 проверок**, exit 0; `npm run
  e2e:stress` — **20/20**, exit 0.
- **Пуш и тег:** коммит `chore(release): v1.1.0 — версия, CHANGELOG/README,
  гейты` в `main`; аннотированный тег `v1.1.0` и пуш выполняет руководитель
  после ревью: `git push -u origin main && git push origin v1.1.0`.

## Обзор игры и возможностей

- **Три режима:**
  - `classic` — бесконечная арена с лидербордом Топ-5 и ростом массы;
  - `treasure` (Blitz) — забег на 180 секунд с таймером, счётом и рекордом
    `best.blitzScore`; по окончании времени — яркое «ВРЕМЯ ВЫШЛО!», итоги с
    разбивкой очков (враги, сюрпризы-сундуки, лут) и таблица лидеров по очкам;
  - `campaign` — шесть уровней с фазами `collect → siren → boss → victory`,
    целью по массе, тремя жизнями, наградами и победами над боссами.
- **Шесть боссов** с бронёй, фазами и уникальными атаками: Железный Таран
  (`iron-ram`), Токсичная Гидра (`toxic-hydra`), Королева Роя (`swarm-queen`),
  Мираж-Фантом (`mirage-phantom`), Ледяной Император (`ice-emperor`),
  Неоновый Титан (`neon-titan`).
- **Шесть зелий:** магнит, масса, турбо, манёвренность, «Орлиный глаз»,
  радар лута.
- **Пять живых событий:** метеорит, сундук с прогресс-кольцом и наградой,
  охота (Bounty), лихорадка, сжатие арены; нижние баннеры 3.5 с с ротацией
  3–4 живых фраз, метки на радаре.
- **Столкновения, уровни и пищевая цепочка (7А):** над головами — бейдж
  «Ур. 1..10» (золотой игрок, зелёная добыча, красный хищник, голубой
  нейтральный). При разнице уровней ≥ 2 меньший съедается при контакте без
  урона для хищника (лут, монеты, убийство); при разнице < 2 — прежние
  правила: лоб в лоб — крупнее выигрывает (равные — обе), подрезка телом
  режет хвост слабейшей (25%); удар о стену укорачивает хвост и отбрасывает;
  щит и неуязвимость защищают. Толщина змеи растёт 0.85x → 2.20x.
- **11 скинов в 5 рангах**, включая «Огненный Всадник (Artem Edition)»
  (`legend-artem`, оранжево-золотой градиент и голубые неоновые треугольники).
- **Гараж и прогрессия:** четыре апгрейда за монеты (стартовая длина,
  скорость, магнит, длительность эффектов), покупка/выбор скинов, три набора
  еды; сохранение схемы v3 (монеты, скины, апгрейды, рекорды, кампания,
  кубки/XP/Пилот, звёзды, спутники, сундуки, инвентарь/экипировка 7В с ключами
  `item:rarity:level`, 48 вариантов предметов, прокачка 1–5, слияние 3→1 и
  `chest_pity`), идемпотентный `recordRun`, троттлинг записи монет.
- **Сезонные ивенты:** конфиг `activeSeason: 'none' | 'newyear' | 'spring'`,
  **по умолчанию `none`**; `newyear` — снег, шапочки, Санта с подарками;
  `spring` — лепестки и весенние бонусные коробки; упрощаются/отключаются при
  `econom` или `renderScale < 0.85`.
- **Управление:** «плавающий джойстик» и «тык и полёт» (тап задаёт курс,
  удержание ведёт), крупная кнопка BOOST, второй палец/двойной тап, ПК-ввод
  WASD/стрелки + мышь + Пробел; пауза, автопауза, «Заново» без двойных наград.
- **Рендер и производительность:** Canvas 2D, Offscreen Sprite Atlas,
  фон-`CanvasPattern`, LOD тела, камера с zoom-out и «Орлиным глазом»,
  Auto-FPS governor (`renderScale 1.0 → 0.85 → 0.72`), мини-карта, радар,
  HUD, процедурный Web Audio (без ассетов), вибро/Haptics.
- **Эмблема и splash:** `emblem-512.webp` (512×512, WebP < 120 КБ), экран
  загрузки с реальными шагами, прогресс-баром и CSS-marquee; вкладка
  «Создатель проекта» с эмблемой, подписью «Руководитель и создатель проекта —
  Артём Кузьмин», Creator Edition и живой статистикой.
- **Android (Capacitor 7):** `com.kuzmin.snakearena`, adaptive-иконки с
  safe-padding 16–18%, `INTERNET`, системная кнопка «Назад», нативный Haptics,
  `versionName 1.1.0` / `versionCode 3`.
- **OTA:** self-hosted через GitHub Pages (`manifest.json` + `dist.zip`),
  `@capgo/capacitor-updater` с `autoUpdate: false`, `notifyAppReady()` после
  первого кадра, тихая проверка с таймаутом 3.5 с, плашка «Доступна версия
  X.Y.Z» с «Обновить»/«Позже», прогресс, список пакетов, ручной откат и сброс
  к базовой версии APK; в браузере/оффлайн — безопасное «Доступно в
  приложении».

## Стек и версии (1.1.0)

| Компонент | Версия | Примечание |
| --- | --- | --- |
| Приложение | **1.1.0** | `package.json`, `src/version.ts` (`APP_VERSION`), Android `versionName 1.1.0` / `versionCode 3` |
| TypeScript | 5.9.3 | strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride` |
| Vite | 6.4.6 | dev-сервер и production-сборка (`base: './'`, target `es2022`) |
| Vitest | 3.2.7 | unit-тесты и бенчмарки |
| Capacitor | 7.6.11 | `@capacitor/core`, `@capacitor/cli`, `@capacitor/android` — линейка 7.x |
| `@capacitor/app` | 7.1.2 | кнопка «Назад» |
| `@capacitor/haptics` | 7.0.5 | нативная вибрация |
| `@capgo/capacitor-updater` | 7.53.0 | OTA, ручное обновление (`autoUpdate: false`) |
| Node.js | 22.x | требуется для E2E (встроенные `fetch`/`WebSocket`) и CI |
| `yaml` (dev) | 2.9.1 | парсинг workflow в `verify:workflow` и тестах |
| Java / Android SDK | JDK 17+/21, Android SDK 35 | для локальной сборки APK; в workflow — Temurin 21 + предустановленный Android SDK (`ANDROID_HOME`) |
| Gradle wrapper | 8.11.1 | AGP 8.7.2, `compileSdk/targetSdk 35`, `minSdk 23` |

## Установка и локальный запуск

Требования: Node.js 22+ и npm; для E2E — Google Chrome (`google-chrome` или
`CHROME_PATH`); для ассетов — Python 3 + Pillow.

```bash
npm install
npm run dev          # http://localhost:5173 — меню и играбельная арена
npm run build        # production-бандл в dist/
npm run preview      # предпросмотр dist/
npm run verify:dist  # проверка артефактов и лимитов dist/
```

Полезные query-параметры: `?skipSplash=1`, `?mode=classic|treasure|campaign`,
`?season=none|newyear|spring`, `?quality=auto|econom|ultra`,
`?skin=<id>`, `?ui=menu|creator|garage|settings|pause`, `?e2e=1`, `?stress=1`.
Отладочный API `window.__snakeArenaDebug` выставляется **только** при `?e2e=1`
(см. `docs/e2e-api.md`).

## npm-скрипты

| Скрипт | Действие |
| --- | --- |
| `npm run dev` | Vite dev-сервер |
| `npm run build` | production-сборка в `dist/` |
| `npm run preview` | предпросмотр собранного `dist/` |
| `npm run typecheck` | `tsc --noEmit` по `src`, `tests`, конфигам |
| `npm test` | Vitest в watch-режиме |
| `npm run test:run` | однократный прогон unit-тестов (без `dist/` dist-тесты пропускаются) |
| `npm run bench` | бенчмарки ядра и `world.step` (`vitest bench --run`) |
| `npm run e2e` | Chrome CDP E2E: 9 сценариев, 196 проверок; отчёты `reports/stage5c/`, `reports/stage6b/` |
| `npm run e2e:stress` | стресс CPU 4x + 16 акторов + 700 лута + босс/эффекты; 20/20; отчёты `reports/stage5c2/` |
| `npm run verify:dist` | проверка `dist/`: `index.html`, JS, CSS, WebP < 120 КБ, иконки, нет `emblem-source`/`art-source`/`release`, файлы ≤ 1.5 МБ; при наличии проверяется `android/app/src/main/assets/public` |
| `npm run verify:workflow` | статическая проверка `.github/workflows/release.yml` (YAML, триггеры, permissions, jobs, шаги, секреты, `.gitignore`) |
| `npm run assets:prepare` | `python3 scripts/prepare-assets.py`: WebP 512, favicon 64, icon-192 (Pillow) |
| `npm run assets:icons` | `python3 scripts/prepare-android-icons.py`: Android mipmap/adaptive-иконки с assert safe-padding |

Генератор OTA-манифеста запускается напрямую:

```bash
node scripts/generate-manifest.mjs --out dist/manifest.json \
  --date 2026-12-16T12:00:00Z --changelog "Snake Arena 1.1.0"
# опции: --out, --date, --changelog, --min-native (1.0.1), --base
# env:   MANIFEST_OUT, MANIFEST_DATE, MANIFEST_CHANGELOG, MANIFEST_MIN_NATIVE, MANIFEST_BASE
```

## Сборка Android (Capacitor 7)

Требования: **JDK 17+ (в CI используется Temurin 21)** и **Android SDK**
(`ANDROID_HOME`/`ANDROID_SDK_ROOT`, platform 35, build-tools). Порядок:

```bash
npm ci
npm run build
npx cap sync android          # копирует dist/ и плагины в android/
cd android && ./gradlew assembleDebug --no-daemon
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

Локальное окружение исполнителя: **OpenJDK 11** и **Android SDK отсутствуют**;
AGP 8.7.2 требует JDK 17+, поэтому локально `app-debug.apk` **не собирается**
(см. `docs/android-api.md` §7). Проект `android/`, конфигурация Gradle,
`cap sync` и иконки подготовлены; **облачная сборка APK** выполняется в job
`android` workflow `release.yml` на `ubuntu-latest` (JDK 21 Temurin и
предустановленный Android SDK раннера: шаг проверяет
`ANDROID_HOME`/`ANDROID_SDK_ROOT`, fallback `/usr/local/lib/android/sdk`,
`platforms/android-35` и `build-tools`, без `setup-android`/`sdkmanager tools`),
APK всегда загружается артефактом `snake-arena-debug-apk` и прикрепляется к
GitHub Release на теге `v*`.

## OTA-обновления

- База: `https://lbb4000-dotcom.github.io/snake-arena/`
  (`src/updater/config.ts`), `manifest.json` и `dist.zip` лежат в корне Pages.
- Манифест (`src/updater/manifest.ts`, парсер `parseUpdateManifest`): поля
  `version`, `currentVersion`, `minNativeVersion`, `date` (ISO 8601),
  `changelog`, `url` (обязательный абсолютный https-URL),
  `ios`, `android`, `assets`. Генератор `scripts/generate-manifest.mjs` пишет
  `version/currentVersion` из `package.json` (сейчас `1.1.0`),
  `minNativeVersion: '1.0.1'` (первый рабочий APK; совместим с веб-бандлом
  1.1.0, переопределяется `--min-native`/`MANIFEST_MIN_NATIVE`),
  `url: https://lbb4000-dotcom.github.io/snake-arena/dist.zip`, `ios/android =
  version`, `assets: ['dist.zip']`; результат проходит `parseUpdateManifest`.
- Архив: `cd dist && zip -r ../dist.zip .` — `index.html` строго в корне;
  workflow дополнительно проверяет `unzip -l dist.zip index.html` и
  `manifest.json`, затем копирует `dist.zip` в `dist/dist.zip` для Pages.
- Сравнение версий — строгий SemVer 2.0.0; `minNativeVersion` сравнивается с
  версией нативного APK из `current().native` (`UpdateService.nativeVersion()`),
  а не с версией веб-бандла; в браузере/при ошибке — fallback `APP_VERSION`.
  Тихая проверка на старте после первого кадра и по кнопке с таймаутом 3.5 с;
  оффлайн/ошибка — тихие состояния без `console.error` и блокировки splash.
- «Обновить»: `download(url, version)` с прогрессом → `set(id)` без ожидания
  разрешения (терминальная перезагрузка приложения; `reload()` не вызывается)
  → статус `applying`. Ручной откат: «Откатиться на предыдущую версию»
  (`list`/`set`) и «Сбросить к базовой версии из APK» (`reset`); set/reset
  терминальные, их Promise не ожидается; `autoDeletePrevious: false`.
- В браузере/без нативного плагина — `unsupported` («Доступно в приложении»),
  без сетевых запросов на скачивание. Подробно — `docs/updater-api.md`.

## CI/CD (GitHub Actions)

Workflow `.github/workflows/release.yml` (подробно — `docs/ci-cd.md`):

- **Триггеры:** `push` тегов `v*` и `workflow_dispatch`.
- **Permissions:** `contents: write`, `pages: write`, `id-token: write`;
  `concurrency: { group: pages, cancel-in-progress: false }`.
- **Job `web` (ubuntu-latest, Node 22):** checkout → `setup-node@v4`
  (`cache: npm`) → `npm ci` → `typecheck` → `build` → `test:run` →
  `verify:dist` → `generate-manifest.mjs --out dist/manifest.json` →
  `cd dist && zip -r ../dist.zip .` → `unzip -l` (`index.html`,
  `manifest.json` в корне) → `cp dist.zip dist/dist.zip` → `npm run e2e` →
  `upload-pages-artifact@v3` (`path: dist`).
- **Job `deploy`:** `needs: web`, environment `github-pages`,
  `deploy-pages@v4`.
- **Job `android` (ubuntu-latest):** Node 22 → `setup-java@v4`
  (`temurin`, Java 21) → проверка предустановленного Android SDK
  (`ANDROID_HOME`/`ANDROID_SDK_ROOT`, fallback `/usr/local/lib/android/sdk`,
  проверка `platforms/android-35` и `build-tools`, без
  `setup-android`/`sdkmanager tools`) → `npm ci` →
  `npm run build` → `npx cap sync android` →
  `./gradlew assembleDebug --no-daemon` → `upload-artifact@v4`
  (`if: always()`, name `snake-arena-debug-apk`, path
  `android/app/build/outputs/apk/debug/app-debug.apk`) → при теге `v*`
  `softprops/action-gh-release@v2` с APK и changelog.
- **Секреты:** в файле нет захардкоженных токенов; используется только
  `${{ secrets.GITHUB_TOKEN }}` (штатный токен workflow). Дополнительные
  секреты не нужны.
- **Валидация:** `npm run verify:workflow` (парсит YAML через `yaml`, 78
  проверок, включая порядок `typecheck → build → test:run → verify:dist`,
  наличие SDK-шага с `ANDROID_HOME` и отсутствие
  `setup-android`/`sdkmanager tools`) и `tests/release/workflow.test.ts`
  (позитивные и негативные случаи, включая exit≠0 при нарушениях,
  запрещённых `setup-android`/`sdkmanager tools` и перепутанном порядке
  build/test:run).

Первый облачный запуск `v1.0.0` (run 49672062678): `web` — успех; `deploy` —
блокировка Pages environment (исправлено настройками репозитория: добавлена
tag-политика `v*`); `android` — падение `android-actions/setup-android@v3` на
`sdkmanager tools` (`Failed to find package 'tools'`), исправлено в `1.0.1`.
Релиз `1.1.0` подготовлен локальным коммитом; аннотированный тег `v1.1.0`
и пуш `main` выполняет руководитель после ревью. До пуша облачная сборка
APK 1.1.0, GitHub Release и обновление Pages не проверялись.

## Пуш (инструкция владельцу)

Remote:

```text
origin  https://github.com/lbb4000-dotcom/snake-arena.git (fetch)
origin  https://github.com/lbb4000-dotcom/snake-arena.git (push)
```

Ветка `main`. Для релиза `v1.1.0` после ревью создать аннотированный тег
`v1.1.0` на коммите `chore(release): v1.1.0 — версия, CHANGELOG/README, гейты`
и выполнить:

```bash
git remote -v
git push -u origin main && git push origin v1.1.0
```

Исторически патч `v1.0.1` готовился коммитом
`fix(ci): Android SDK раннера и версия 1.0.1`.

После пуша тега запустится workflow: `web` → `deploy` (GitHub Pages, для тегов
`v*` уже разрешена tag-политика environment) и `android` (APK-артефакт +
GitHub Release с APK).

## Структура проекта

```text
snake-arena/
├── .github/workflows/release.yml  # 6В: CI/CD — тесты, OTA, E2E, Pages, APK, Release
├── android/                       # Capacitor 7 Android-проект (com.kuzmin.snakearena)
├── art-source/emblem-source.png   # исходник 1254×1254 (не в dist и не в APK)
├── capacitor.config.ts            # appId/appName/webDir + CapacitorUpdater (autoUpdate=false)
├── docs/
│   ├── SPEC.md                    # спецификация продукта
│   ├── core-api.md, events-api.md, bosses-api.md, campaign-api.md
│   ├── render-api.md, save-api.md, garage-api.md, audio-api.md
│   ├── splash-api.md, input-api.md, e2e-api.md
│   ├── perks-api.md, progression-api.md  # 7Б: перки, контракты, кубки, Пилот, звёзды, спутники
│   ├── equipment-api.md           # 7В: 48 вариантов экипировки, сундуки, слияние 3→1
│   ├── android-api.md             # 6А: Capacitor, иконки, Back, Haptics, статус сборки
│   ├── updater-api.md             # 6Б: OTA-модуль, UI, оффлайн, откат
│   ├── ci-cd.md                   # 6В: workflow, jobs, артефакты, секреты, пуш
│   └── release.md                 # 6В: чек-лист релиза и отката
├── index.html
├── package.json / package-lock.json
├── public/                        # favicon.png, icon-192.png
├── scripts/
│   ├── prepare-assets.py          # emblem-512.webp, favicon, icon-192
│   ├── prepare-android-icons.py   # Android-иконки с safe-padding
│   ├── verify-dist.mjs            # проверка dist/
│   ├── generate-manifest.mjs      # 6В: генератор manifest.json для OTA
│   ├── verify-workflow.mjs        # 6В: валидатор release.yml
│   ├── e2e-cdp.mjs                # Chrome CDP E2E (сценарии 01–09)
│   └── stress-cdp.mjs             # стресс CPU 4x, rAF/память/пулы
├── src/
│   ├── core/                      # детерминированное ядро без DOM
│   ├── game/                      # игровой слой без DOM: мир, боты, боссы, кампания,
│   │                              #   события, зелья, скины, апгрейды, сигналы,
│   │                              #   перки, контракты, прогрессия, спутники
│   ├── save/                      # схема v3, миграции, localStorage, сессия монет, прогрессия 7Б
│   ├── audio/                     # Web Audio синтезатор, Haptics
│   ├── input/                     # PointerRouter, TouchInput
│   ├── ui/                        # меню, гараж, настройки, пауза, splash, updates
│   ├── updater/                   # config, semver, manifest, native, service, state
│   ├── native/                    # BackButtonController, attachNativeHaptics
│   ├── render/                    # renderer, atlas, quality/Auto-FPS, camera, LOD,
│   │                              #   radar, minimap, app.ts, debug-invuln.ts
│   ├── seasons/                   # activeSeason='none', seasonalAmbientEnabled
│   ├── assets/emblem-512.webp     # эмблема 512×512 (< 120 КБ)
│   ├── style.css
│   └── main.ts
├── tests/
│   ├── core/ game/ render/ save/ audio/ input/ ui/ seasons/ assets/ android/ native/ updater/
│   ├── release/                   # 6В: manifest.test.ts, workflow.test.ts
│   └── render/debug-invuln.test.ts # NIT этапа 5: восстановление invulnUntil
├── vite.config.ts / vitest.config.ts / tsconfig.json
└── README.md
```

## Документация

- `docs/SPEC.md` — спецификация и контрольные требования этапов.
- `docs/core-api.md`, `docs/events-api.md`, `docs/bosses-api.md`,
  `docs/campaign-api.md` — ядро, события, боссы, кампания.
- `docs/render-api.md`, `docs/save-api.md`, `docs/garage-api.md`,
  `docs/audio-api.md`, `docs/splash-api.md`, `docs/input-api.md` — рендер,
  сохранения, гараж, звук, splash, ввод.
- `docs/e2e-api.md` — CDP-харнесс, отладочный API, сценарии, стресс.
- `docs/perks-api.md`, `docs/progression-api.md` — этап 7Б: перки и выбор
  1 из 3, контракты, кубки/звания, Пилот 1–50, 3 звезды, звёздные сундуки,
  Дорога Кубков, спутники, UI прогресса.
- `docs/equipment-api.md` — этап 7В: 4 слота × 12 предметов × 4 редкости
  (48 вариантов), формулы ТТХ, 4 Легендарные Реликвии и пути, прокачка 1–5,
  слияние 3→1, Квантовые сундуки и `chest_pity`, ключи Save v3, визуал и UI.
- `docs/android-api.md` — Capacitor 7, иконки, Back, Haptics, локальный статус.
- `docs/updater-api.md` — OTA-модуль, UI, состояния, откат.
- `docs/ci-cd.md` — workflow, jobs, артефакты, секреты, ручной запуск и пуш.
- `docs/release.md` — чек-лист релиза, тега, пуша, OTA и отката.

## Отчёты и скриншоты

Пути указаны относительно корня рабочей папки `DSH_Work/`:

| Отчёт / скриншот | Описание |
| --- | --- |
| `reports/snake-arena/stage6/6c/RELEASE-GATE-FINAL.md` | Release Gate этапа 6В после исправлений: команды, числа, exit-коды, SHA, статус APK |
| `reports/snake-arena/stage6/6c/RELEASE-GATE-FINAL.json` | те же результаты в машиночитаемом виде |
| `reports/stage5c/E2E-REPORT.md`, `e2e.json` | E2E 9 сценариев / 196 проверок (актуальный прогон 7Г/1.1.0) |
| `reports/snake-arena/stage6/6b/E2E-REPORT.md`, `e2e.json` | исторический отчёт E2E этапа 6В |
| `reports/stage7a/banner-portrait.png`, `banner-landscape.png` | баннеры `?demo=event` 390×844 и 844×390 (Pillow: 18 904 и 21 498 цветов; без перекрытия мини-карты) |
| `reports/snake-arena/stage6/6b/STRESS-REPORT.md`, `stress.json` | стресс 20/20 |
| `reports/snake-arena/stage6/6b/menu-portrait.png` | меню (390×844) |
| `reports/snake-arena/stage6/6b/creator-portrait.png` | вкладка «Создатель проекта» |
| `reports/snake-arena/stage6/6b/game-landscape-touch.png` | игра, ландшафт 844×390 |
| `reports/snake-arena/stage6/6b/update-banner.png` | OTA-плашка «Доступна версия 1.1.0» |
| `reports/snake-arena/stage6/6b/stress.png` | стресс-сцена 390×844 |
| `reports/snake-arena/stage5/spring-boxes.png` | весенние коробки (`?season=spring`) |
| `reports/snake-arena/stage4/4c2/splash.png`, `settings.png` | splash и настройки |
| `reports/snake-arena/stage4/4c1/garage.png`, `artem.png` | гараж и скин Artem Edition |
| `reports/snake-arena/stage4/4a/render.png` | ранний рендер 1280×800 |

## Тесты и Release Gate

- **Unit-тесты:** **97 файлов, 849 тестов** (`npm run test:run` — 849 passed,
  exit 0; после `npm run build` выполняются и dist-тесты; без `dist/` они
  пропускаются). Прирост 7Г/1.1.0: +1 тест согласования версий
  (`tests/release/manifest.test.ts`: `package.json` = `APP_VERSION` = Android
  `versionName 1.1.0`, `versionCode 3`, манифест 1.1.0 с `minNativeVersion
  1.0.1` и прямым `url`). Прирост 7В (+55 к 793): 14 тестов каталога/ТТХ/сундуков
  (`tests/game/equipment.test.ts`, включая точные значения/единицы всех 48
  вариантов), 17 тестов эффектов в `World`
  (`tests/game/equipment-effects.test.ts`), 10 тестов сохранения
  (`tests/save/equipment-save.test.ts`), 8 UI-тестов (`tests/ui/equipment-ui.test.ts`),
  2 теста визуала (`tests/render/equipment-visual.test.ts`), +2 в
  `tests/game/world-determinism.test.ts` (`mineCursor`/`extraLives` в
  `stateHash`), +1 в `tests/ui/blitz-results.test.ts` (net-дельта монет),
  +1 в `tests/ui/pause-state.test.ts` (`chestRevealOpen`), плюс проверки
  наград-реликвий в `tests/ui/progression-ui.test.ts`.
  **Арифметика 7Б (исправлено):** 690 → 793 = **+103**, при этом в 7Б
  добавлено 113 `it(...)` и заменено/удалено 10 прежних проверок 7А
  (`113 − 10 = 103`); перечисленные наборы 7Б — 19 перков, 17 контрактов,
  15 прогрессии, 10 спутников, 19 сохранений прогрессии, 7 миграций v3,
  9 UI прогресса, 3 safe-area BOOST, +1 миграция в storage.test.ts и 11 тестов
  закрытия ревью (2 — ранг смерти, 1 — сброс на переходе Кампании, 4 — учёт
  Кампании/Blitz, 3 — кэш HUD/серии контрактов, 1 — сброс трекера) — сумма
  111 включает 8 тестов, заменивших старые проверки, поэтому не равна +103.
  Включая 35 тестов 4Б, 40 — 4C1, 59 — 4C2, 21 — 5А,
  32 — 5Б, 77 тестов OTA/6Б (`tests/updater/*`), 9 тестов раскладки баннера
  `tests/render/banner-layout.test.ts`, защиту модалок в
  `tests/ui/pause-state.test.ts` (8) и 2 теста `tests/ui/campaign-defeat.test.ts`,
  а также: NIT `tests/render/debug-invuln.test.ts` (5), генератор манифеста
  `tests/release/manifest.test.ts` (6), workflow
  `tests/release/workflow.test.ts` (9), B-1
  `tests/native/back-button.test.ts` (11) и
  `tests/native/back-integration.test.ts` (6), H-1
  `tests/audio/haptics.test.ts` (16), `tests/native/haptics.test.ts` (2) и
  `tests/native/haptics-bridge.test.ts` (3), `tests/game/collisions.test.ts` (5),
  `tests/game/blitz-results.test.ts` (1) и `tests/ui/blitz-results.test.ts` (1).
- **E2E:** `npm run e2e` — 9 сценариев, **196 проверок** (196/196, exit 0;
  финальный прогон 7Г/1.1.0 — 9/9 за 107.5 с, исторически в 7В — три
  прогона подряд; 7В: сценарий 02 — 23 проверки (шапка и «Как играть»),
  05 — 16 (памятка из паузы), 06 — 24 (детерминированный seed сундуков,
  дельты инвентаря, точная строка ТТХ, Escape на экране сундука, прокачка и
  слияние 3→1), 07 — 29 (сводка итогов Арены, «В Гараж», повторный Blitz),
  01 — 14, 03 — 20, 04 — 14, 08 — 11, `09-updates` — 45); сценарий `09-updates`
  (OTA-UI) блокирует `*lbb4000-dotcom.github.io*` и проверяет ровно 3
  запроса `manifest.json`; отчёты в `reports/stage5c/` и `reports/stage6b/`.
- **Стресс:** `npm run e2e:stress` — 20/20 проверок, exit 0; CPU 4x,
  16 акторов, 700 лута, `neon-titan`, rAF-кадры, Auto-FPS, память и пулы;
  отчёты в `reports/stage5c2/`.
- **Workflow:** `npm run verify:workflow` — 78 проверок, exit 0.
- **Release Gate 1.1.0 (7Г, фактические результаты):** `npm run typecheck` —
  exit 0 (18 с); `npm run build` — exit 0 (5 с); `npm run verify:dist` —
  exit 0 (13 файлов dist, android assets/public — 15 файлов, без утечек);
  `npm run test:run` — **97 файлов, 849 тестов**, exit 0 (126 с);
  `npm run verify:workflow` — **78 проверок**, exit 0; `npm run e2e` —
  **9/9, 196 проверок**, exit 0 (107.5 с); `npm run e2e:stress` —
  **20/20**, exit 0 (42.1 с). Исторический Release Gate 6В (1.0.0)
  зафиксирован в `reports/stage6c/RELEASE-GATE-FINAL.md` и
  `RELEASE-GATE-FINAL.json`; в 1.0.1 обновлены ожидания версии в E2E.

## Ограничения

- **Локальный APK не собран:** JDK 11 и нет Android SDK; облачная сборка
  выполняется workflow на `ubuntu-latest` (JDK 21 + предустановленный Android
  SDK) после пуша; исправление шага SDK вошло в `1.0.1`, финальный релиз
  `1.1.0` подготовлен локально, тег `v1.1.0` и пуш — за руководителем
  (`v1.0.0` не собрался из-за `setup-android@v3`). Реальная установка APK на
  Android-устройство, кнопка «Назад», Haptics и нативный OTA
  (download/set/reset) на устройстве не проверялись — OTA-действия покрыты
  unit-тестами с фейковым адаптером, в браузере дают `unsupported`.
- **Headless-стресс — не эталон устройства:** `--disable-gpu` = программный
  Canvas 2D, CPU-троттлинг не эмулирует слабый GPU/память Android;
  абсолютные FPS в отчёте носят сравнительный характер. Под 4x возможны
  длительные паузы главного потока; кадры/renderScale/сущности собираются
  in-page сборщиком.
- **Сеть E2E изолирована:** `lbb4000-dotcom.github.io` блокируется
  `Network.setBlockedURLs`; реальные запросы к Pages не выполняются.
- **Облако проверено частично:** запуск `v1.0.0` (run 49672062678) — `web`
  успешен, `deploy` требовал tag-политику Pages (настроена в репозитории),
  `android` падал на `setup-android@v3`; исправление 1.0.1 и релиз 1.1.0
  готовятся локально, сборка APK и GitHub Release на `v1.1.0` до пуша в
  облаке не проверялись.
- **Сезоны:** `newyear`/`spring` — визуальные хуки (снег/шапочки/Санта/
  лепестки/коробки) без изменения игрового баланса; по умолчанию `none`.
- **E2E-сценарий кампании** проверяет экран поражения (`ПОРАЖЕНИЕ`, скрытый
  HUD, кнопки «Ещё раз» / «В Гараж» в одном ряду на 390 px и «В меню»,
  защиту от Esc/P/visibility, ветки «Ещё раз», «В меню» и «В Гараж») и
  рестарты без двойных наград; победа над боссом и награда +100 покрыты
  unit-тестами.
- `Input.dispatchTouchEvent` `touchCancel` отменяет все касания; отмена
  одного `pointerId` проверяется синтетическим `PointerEvent`.
- `Emulation.setDeviceMetricsOverride` не эмулирует safe-area вырезы
  (`env(safe-area-inset-*) = 0`); проверены размеры 390×844 и 844×390.
- Вкладка «Создатель проекта» использует `emblem-512.webp` (отдельного фото
  `artem-kuzmin.*` нет); статистика живая из `creatorStats`.
- В режиме follow камера жёстко центрируется на голове; чувствительность
  джойстика не настраивается (dead zone 6 px, радиус 56 px).
- Звук не панорамируется; громкость/вибро глобальные. Счётчик комбо для звука
  `combo` не подключён (хук `AudioEngine.play('combo', ...)` есть).
- В демо-режимах `?ui=menu|garage|settings|creator` мир заморожен, покупки и
  настройки не пишутся в `localStorage`.
