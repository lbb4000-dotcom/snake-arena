# Input API этапа 5Б — PointerRouter, мультитач-джойстик и «тык и полёт»

Этап 5Б заменил базовый сенсорный хук на полноценную машину ввода по
`pointerId`: плавающий джойстик, режим «За пальцем (тык и полёт)», буст
кнопкой/вторым пальцем/двойным тапом, строгую изоляцию UI-указателей.
`PointerRouter` — чистый TypeScript без DOM, таймеров и аллокаций в кадре,
тестируется в node. DOM-адаптер Pointer Events — `src/input/touch.ts`.
Клавиатура (WASD/стрелки/Пробел) и мышь на ПК остаются за `BasicInput`.

## Файлы

| Файл | Назначение |
| --- | --- |
| `src/input/pointer-router.ts` | Чистая машина `PointerRouter`, роли/режимы/константы, визуальные снимки для рендера |
| `src/input/touch.ts` | DOM-адаптер Pointer Events для canvas и кнопки BOOST (`setPointerCapture`, фильтрация `pointerType`) |
| `src/input/index.ts` | Публичный реэкспорт |
| `src/render/input-visual.ts` | Экранные примитивы: база/стик джойстика и индикатор тапа ~0.35 с |
| `src/save/schema.ts`, `settings.ts`, `storage.ts` | `controlMode: 'joystick' \| 'follow'` в `save.settings` (v2, клампы/миграция) |
| `src/ui/settings.ts`, `src/ui/pause.ts`, `src/ui/menu.ts` | Ручной выбор режима управления в настройках, паузе и через настройки меню |
| `src/render/app.ts` | Интеграция: `PointerRouter` ↔ `World.setPlayerSteer` / `setPlayerBoost`, пауза, меню |
| `tests/input/pointer-router.test.ts` | 15 сценариев машины состояний |
| `tests/input/touch.test.ts` | 5 сценариев DOM-адаптера (фейковые элементы, node) |

## Константы

| Константа | Значение | Смысл |
| --- | --- | --- |
| `JOYSTICK_DEAD_ZONE` | `6` px | Мёртвая зона вектора от origin джойстика |
| `JOYSTICK_RADIUS` | `56` px | Максимальное отклонение стика (визуал и `strength`) |
| `FOLLOW_DEAD_ZONE` | `6` px | Мёртвая зона от центра экрана в follow |
| `FOLLOW_TAP_INDICATOR_SECONDS` | `0.35` с | Время индикатора тапа/ведения |
| `DOUBLE_TAP_WINDOW` | `0.3` с | Окно двойного тапа |
| `DOUBLE_TAP_DISTANCE` | `48` px | Максимальное расстояние между тапами |
| `DOUBLE_TAP_BOOST_SECONDS` | `0.2` с | Длительность краткого буста от двойного тапа |
| `MAX_POINTERS` | `12` | Максимум одновременно отслеживаемых указателей |

## API `PointerRouter`

```ts
type ControlMode = 'joystick' | 'follow';
type PointerTarget = 'field' | 'boost' | 'ui';
type PointerRole = 'steer' | 'boost' | 'ui';

interface PointerInput {
  pointerId: number;
  x: number; y: number;          // CSS-пиксели вьюпорта
  pointerType: string;           // 'touch' | 'pen' | 'mouse' | ...
  target: PointerTarget;
}
interface PointerMoveInput { pointerId: number; x: number; y: number; }

class PointerRouter implements InputVisualSource {
  constructor(mode?: ControlMode);           // по умолчанию 'joystick'
  get mode(): ControlMode;
  get steering(): boolean;                   // joystick: активен указатель вне dead zone; follow: курс задан
  get boost(): boolean;                      // удержание boost-указателя ИЛИ краткий двойной тап
  get joystick(): JoystickVisualState;       // переиспользуемый объект, без аллокаций
  get followIndicator(): FollowIndicatorVisualState;
  get activePointers(): number;
  getPointerRole(pointerId: number): PointerRole | null;

  setViewport(width: number, height: number): void; // центр экрана для follow
  setMode(mode: ControlMode): void;                  // смена на лету сбрасывает указатели/визуал
  blur(): void;                                      // сброс всех указателей (window blur/пауза)

  pointerDown(input: PointerInput): void;
  pointerMove(input: PointerMoveInput): void;
  pointerUp(pointerId: number): void;
  pointerCancel(pointerId: number): void;
  lostPointerCapture(pointerId: number): void;

  update(dt: number): void;      // таймеры индикатора и двойного тапа; NaN/<=0 игнорируются
  resolveAngle(fallback: number): number; // угол управления или fallback (текущий курс змеи)
}
```

### Правила `pointerId`

- Все активные указатели хранятся в фиксированном пуле записей (12 шт.);
  поиск/освобождение — строго по `pointerId`.
- `pointerDown` с уже активным `pointerId` сначала освобождает старую запись
  (как `pointerUp`), затем регистрирует новую роль — повторное использование
  `pointerId` безопасно.
- `pointerMove`/`pointerUp`/`pointerCancel`/`lostPointerCapture` с неизвестным
  или уже освобождённым `pointerId` игнорируются.
- `pointerCancel` и `lostPointerCapture` снимают только свою запись: отмена
  boost-пальца не сбрасывает джойстик/курс, отмена/отпускание джойстика не
  снимает буст, удерживаемый другим указателем.
- `blur()` очищает все указатели, джойстик, буст, индикатор и follow-курс.
- Нечисловые `pointerId`/`x`/`y` и неизвестные `target` игнорируются.

### Роли

| Роль | Как назначается | Влияние на управление |
| --- | --- | --- |
| `steer` | первый touch/pen на `field` (нет активного `steer`) | джойстик или follow-курс |
| `boost` | `target: 'boost'` (кнопка BOOST, любой `pointerType`), либо touch/pen на `field` при уже активном `steer` | `boost === true`, пока указатель удерживается; движение/отпускание не меняет курс |
| `ui` | `target: 'ui'` | запоминается и игнорируется для управления (HUD/пауза/меню) |

`pointerType: 'mouse'` на `field` игнорируется — мышь на ПК обрабатывает
`BasicInput`. На кнопке BOOST мышь работает (клик мышью по кнопке на ПК).

### Режим `joystick` (по умолчанию)

- `pointerDown` первым touch/pen на поле: `joystick.active = true`,
  `origin = (x, y)`, стик в origin; управление ещё не активно.
- `pointerMove`: `dx = x - originX`, `dy = y - originY`.
  При `sqrt(dx² + dy²) > JOYSTICK_DEAD_ZONE` включается `steering`, угол
  `atan2(dy, dx)`, `strength = min(1, dist / JOYSTICK_RADIUS)`, стик клампится
  радиусом 56 px. Внутри мёртвой зоны `steering = false`, курс — `fallback`.
- `pointerUp`/`pointerCancel`/`lostPointerCapture` указателя-джойстика:
  `steering = false`, `joystick.active = false`; `resolveAngle` возвращает
  `fallback` (текущий угол змеи).
- Второй палец на поле/кнопка BOOST/UI-указатели не меняют origin, угол и не
  сбрасывают джойстик.

### Режим `follow` («За пальцем / Тык и полёт»)

- `pointerDown` первым touch/pen на поле: курс
  `atan2(y - centerY, x - centerX)` от центра экрана (`setViewport`), если
  расстояние от центра больше `FOLLOW_DEAD_ZONE`. Курс сохраняется в
  `hasFollowCourse`; `steering === true` и после отпускания пальца.
- `pointerMove` удерживаемого указателя обновляет курс в реальном времени и
  перезапускает индикатор (`remaining = 0.35`, `progress = remaining / 0.35`).
  Движение внутри мёртвой зоны у центра курс не меняет.
- `pointerUp` оставляет курс и плавно дожигает индикатор через `update(dt)`.
  `update(0.35)` полностью гасит индикатор; курс при этом сохраняется.
- Второй палец на поле/кнопка BOOST/UI не сбивают курс.
- В приложении при `controlMode === 'follow'` рендерер вызывает
  `camera.snapTo(head)` каждый кадр, поэтому голова всегда точно в центре
  экрана и угол от центра совпадает с направлением от головы.

### BOOST и двойной тап

- Удержание `boost`-указателя (кнопка BOOST или второй палец на поле при
  активном `steer`) → `boost === true`. Несколько boost-указателей
  суммируются: буст гаснет только после отпускания последнего.
- Двойной тап по полю (два `pointerDown` без активного `steer` в пределах
  `DOUBLE_TAP_WINDOW = 0.3 с` и `DOUBLE_TAP_DISTANCE = 48 px`) даёт краткий
  буст `DOUBLE_TAP_BOOST_SECONDS = 0.2 с`; таймер тикает в `update(dt)`.
  Третий тап подряд не продлевает буст (память первого тапа сбрасывается).
- В `app.ts` итоговый буст: `basicInput.boost || router.boost` (Пробел и
  сенсор работают независимо).

### Визуальные снимки (без аллокаций)

`router.joystick` и `router.followIndicator` — переиспользуемые объекты:

```ts
interface JoystickVisualState {
  active: boolean; originX: number; originY: number;
  knobX: number; knobY: number; angle: number; strength: number; // 0..1
}
interface FollowIndicatorVisualState {
  active: boolean; x: number; y: number; angle: number;
  remaining: number; progress: number; // 0..1
}
```

`Renderer.setInputSource(router)` рисует после HUD через
`src/render/input-visual.ts`: базу/стик только у активного joystick-указателя
и кольцо с arrow-индикатором ~0.35 с в follow. Только простые примитивы
(`arc`, `moveTo/lineTo`), статические цвета, ноль объектов/строк в кадре.

## DOM-адаптер `TouchInput` (`src/input/touch.ts`)

```ts
class TouchInput {
  readonly router: PointerRouter;
  constructor(elements: { canvas: HTMLElement; boostButton: HTMLElement }, router?: PointerRouter);
  attach(): void; detach(): void;
  setMode(mode: ControlMode): void;
  setViewport(width: number, height: number): void;
  update(dt: number): void;
  reset(): void;
}
```

- Canvas: `pointerdown/pointermove/pointerup/pointercancel/lostpointercapture`;
  принимаются только `pointerType === 'touch' | 'pen'` (мышь остаётся
  `BasicInput`). На `pointerdown` — `preventDefault()`, `setPointerCapture(id)`
  (в try/catch), `router.pointerDown(... target:'field')`.
- Кнопка BOOST: те же события, любой `pointerType` (включая мышь),
  `target:'boost'`, `setPointerCapture`.
- `contextmenu`, `selectstart`, `dragstart` отменяются на canvas и кнопке;
  `style.touchAction = 'none'`; в CSS также `touch-action: none`,
  `overscroll-behavior: none`, `user-select: none`, `-webkit-touch-callout: none`.
- `window.blur` → `router.blur()`. Координаты — `clientX/clientY` (canvas
  полноэкранный, CSS-пиксели совпадают с экранными).
- `window` `pointerdown/pointerup/pointercancel`: события, пришедшие не на
  canvas/BOOST (HUD, пауза, меню, гараж, настройки), регистрируются как роль
  `ui` и освобождаются по `pointerId`; на управление они не влияют.
- Клавиатура/мышь ПК (`BasicInput`): `hasKeyboard` имеет приоритет над
  сенсором; при отсутствии клавиатуры/активного сенсора используется
  `BasicInput.resolveAngle` (мышь от головы). `BasicInput.reset()` добавлен
  для паузы/оверлеев.

## Интеграция в приложение

- Настройка `save.settings.controlMode: 'joystick' | 'follow'` (по умолчанию
  `'joystick'`, схема v2; отсутствие/неизвестное значение → `'joystick'`).
  Меняется в `SettingsOverlay` (секция «Управление») и в меню паузы
  (`PauseOverlay`), сохраняется через `setControlMode` + `SaveSession.commit`.
- `handleSaveChange` вызывает `applyControlMode`: `router.setMode(mode)` и
  `renderer.setFollowCamera(mode === 'follow')` на лету.
- В игровом цикле (`src/render/app.ts`):
  - `touchInput.update(dt)` тикает таймеры индикатора/двойного тапа;
  - при активной игре: угол — `basicInput.hasKeyboard ? basicInput :
    router.steering ? router.resolveAngle(fallback) : basicInput.resolveAngle(...)`;
  - `world.setPlayerSteer(angle)`, `world.setPlayerBoost(basicInput.boost || router.boost)`;
  - в паузе/меню/оверлеях ввод сбрасывается, буст гасится, `World.step` не
    вызывается.
- `?touch=joystick|follow` — демо-переопределение режима (без записи в
  сохранение); `?ui=pause&touch=follow` показывает выбранный режим в паузе.
- `?demo=touch&touch=joystick&skipSplash=1` — замороженная сцена для
  скриншота `reports/stage5b/game-landscape-touch.png`: синтетический
  `pointerDown`/`pointerMove` (pointerId 9001) активирует джойстик.

## Тесты

| Файл | Число | Покрытие |
| --- | --- | --- |
| `tests/input/pointer-router.test.ts` | 15 | джойстик (origin/стик/отпускание), dead zone и кламп радиуса, второй палец BOOST, кнопка BOOST и суммирование удержаний, UI-указатели, follow (тап/ведение/отпускание/сохранение курса/индикатор 0.35 с), второй палец и BOOST в follow, cancel/lostpointercapture по одному id, blur, повтор pointerId, смена режима на лету, mouse-ввод ПК, двойной тап и таймеры |
| `tests/input/touch.test.ts` | 5 | canvas touch → capture/джойстик, mouse на поле игнорируется, кнопка BOOST (touch/mouse/lostpointercapture), второй палец и cancel, UI-указатели через window → роль ui, contextmenu/selectstart/dragstart, blur окна, reset/detach |
| `tests/save/settings.test.ts` | +3 (итого 8) | `controlMode` default/`setControlMode`/неизвестный режим, миграция v1/v2 и битые значения, roundtrip |
| `tests/ui/menu-state.test.ts` | 3 | 4 вкладки, «Игра» по умолчанию, open/close/setTab, игнор неизвестной вкладки |
| `tests/ui/pause-state.test.ts` | 4 | экраны menu/playing/paused, requestPause/resume, автопауза, openMenu |
| `tests/ui/updates.test.ts` | 2 | статус-заглушка OTA и готовые строки хука этапа 6 |

Итого новых тестов 5Б: **32** (15 + 5 + 3 + 3 + 4 + 2). Общий прогон —
471 тест в 55 файлах (468 passed + 3 skipped без `dist/`, 471 passed после
`npm run build`).

## Отложено на 5В/6

- E2E (CDP, мультитач-события, пауза/рестарт/вкладки) и стресс CPU 4x — 5В.
- OTA-логика (`src/updater/`, `@capgo/capacitor-updater`, manifest) — этап 6;
  сейчас только слот «Обновления» и хук `onCheckUpdates` без сети.
- Android Back (Capacitor) и нативная вибрация — этап 6.
- Комбо-тон и настройка чувствительности джойстика в 5Б не добавлялись.
