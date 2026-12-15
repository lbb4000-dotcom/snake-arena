# Splash API этапа 4C2 — экран загрузки с эмблемой

Splash показывается при старте игры: круглая эмблема
`src/assets/emblem-512.webp` (Vite-импорт), название, полоса реальных шагов
инициализации и CSS-marquee внизу. Машина состояний чистая
(`src/ui/splash-state.ts`), DOM/таймеры — в `src/ui/splash.ts`. Инициализация
приложения разбита на кадры в `src/render/app.ts`, поэтому подписи шагов
реально соответствуют выполняемой работе, а не таймеру.

## Файлы

| Файл | Назначение |
| --- | --- |
| `src/ui/splash-state.ts` | `SplashMachine`, шаги, прогресс, `ready`, `canSkip`, `finished`, hard timeout, текст marquee |
| `src/ui/splash.ts` | `SplashOverlay`: DOM, эмблема, прогресс-бар, fade, пропуск, таймеры |
| `src/style.css` | Стили `.splash-*`, анимации, `prefers-reduced-motion` |
| `src/render/app.ts` | Последовательность splash → мир → атлас → рендер/аудио/UI → цикл |
| `src/main.ts` | Запуск `startApp` с обработкой ошибок |
| `tests/ui/splash-state.test.ts` | 12 тестов машины состояний и констант |

## 1. Машина состояний

```ts
type SplashStepId = 'arena' | 'atlas' | 'world' | 'ready';

const SPLASH_STEPS = [
  { id: 'arena', label: 'Подготовка арены…',  progress: 0.12 },
  { id: 'atlas', label: 'Генерация атласа…',  progress: 0.45 },
  { id: 'world', label: 'Загрузка мира…',     progress: 0.78 },
  { id: 'ready', label: 'Готово!',            progress: 1 },
];
const SPLASH_MIN_DURATION = 1.2;   // секунды
const SPLASH_HARD_TIMEOUT = 2.2;   // секунды, жёсткий предел
const SPLASH_MARQUEE_TEXT =
  '★ SNAKE ARENA: HYPER EVOLUTION ★ РУКОВОДИТЕЛЬ ПРОЕКТА — АРТЁМ КУЗЬМИН ★ ' +
  'СОБИРАЙ КРИСТАЛЛЫ И ЗЕЛЬЯ ★ ПОБЕЖДАЙ БОССОВ АРЕНЫ ★';

class SplashMachine {
  constructor(options?: { minDuration?: number; hardTimeout?: number });
  readonly minDuration: number;   // кламп 0..hardTimeout
  readonly hardTimeout: number;   // кламп 0.1..2.2
  get stepIndex(): number;
  get step(): SplashStep;
  get progress(): number;         // 0..1, только растёт
  get ready(): boolean;
  get elapsed(): number;
  get finished(): boolean;
  get timedOut(): boolean;
  get minElapsed(): boolean;
  get canSkip(): boolean;         // ready && elapsed >= minDuration && !finished
  advance(index: number): void;   // только вперёд; последний шаг → ready
  markReady(): void;              // шаг 3, progress 1, ready
  tick(dt: number): boolean;      // время; hard timeout → finished/timedOut
  finish(): boolean;              // только ready && minElapsed
}
```

Правила:

- `advance` с неизвестным/дробным/отрицательным индексом бросает
  `RangeError`; повторный или меньший индекс игнорируется, прогресс не
  откатывается.
- `markReady()` и `advance(3)` выставляют `ready = true` и `progress = 1`.
- `tick(dt)` игнорирует `NaN`/`dt <= 0`; по `elapsed >= hardTimeout`
  выставляет `finished` и `timedOut` даже без готовности.
- `finish()` не срабатывает до готовности и минимума 1.2 с; после
  `hardTimeout` экран уже завершён.
- Опции клампятся: `hardTimeout ≤ 2.2`, `minDuration ≤ hardTimeout`;
  `NaN` даёт дефолт/ноль.

## 2. DOM и тайминги (`SplashOverlay`)

```ts
interface SplashOverlayOptions {
  hold?: boolean;          // ?splash=hold — не закрывать автоматически
  onFinished?: () => void; // markSplashDone()
}
class SplashOverlay {
  readonly machine: SplashMachine;
  get isFinished(): boolean;
  get isLeaving(): boolean;
  setStep(index: number): void;
  markReady(): void;
  skip(): boolean;         // тап/клик; только при canSkip
  destroy(): void;
}
```

- Разметка: `.splash-overlay` (`role="status"`, `aria-live="polite"`) →
  `.splash-content` (эмблема, `h1`, подзаголовок, `role="progressbar"`,
  подпись шага) + `.splash-marquee` с двумя копиями текста.
- Эмблема: `img` 176×176, `border-radius: 50%`, появление
  `splash-emblem-in` 0.6 с и неоновое свечение `splash-glow`. При ошибке
  загрузки изображения (`error`) картинка скрывается, включается
  CSS-fallback круг `.is-fallback`; на закрытие оверлея это не влияет.
- Прогресс: `scaleX(progress)` на `.splash-progress-fill` (GPU,
  `transform-origin: left`), `aria-valuenow` обновляется.
- Marquee: CSS-анимация `splash-marquee` (`translateX(0 → -50%)`,
  `will-change: transform`, 24 с, бесконечно), без JS.
- Тикер: `setInterval` 100 мс вычисляет реальный `dt` по `performance.now()`
  и двигает `SplashMachine`; отдельный `setTimeout` на `hardTimeout`
  гарантирует закрытие даже при троттлинге rAF/таймеров.
- Автозакрытие: когда `ready && elapsed >= 1.2 с`, начинается fade 0.35 с.
  Задержка fade ограничена остатком до 2.2 с, поэтому по жёсткому таймауту
  оверлей удаляется не позже 2.2 с (при троттлинге — сразу).
- `canSkip`: пропуск тапом/кликом разрешён только после готовности и
  минимума 1.2 с. Тап до готовности игнорируется.
- `hold` (скриншот): автозакрытие и жёсткий таймаут не удаляют оверлей;
  прогресс и анимации продолжают работать.
- `prefers-reduced-motion: reduce`: CSS отключает marquee, появление,
  свечение и transition; JS (`matchMedia`) удаляет оверлей мгновенно без
  fade.

## 3. Интеграция в приложение

`startApp` стал асинхронным (`Promise<AppHandle>`), `main.ts` обрабатывает
ошибку через `.catch`:

1. Создаются canvas, бренд и подсказка; при `?skipSplash=1` splash не
   создаётся, сразу выставляются `window.__snakeArenaSplashDone = true` и
   `data-splash-done="1"`.
2. `SplashOverlay` добавляется в `#app` (z-index 30, выше галереи/настроек).
3. Шаг 0 «Подготовка арены…»: чтение save/query, пресет, `WorldOptions`,
   `AutoFpsGovernor`; затем `await` кадра, чтобы подпись успела отрисоваться.
4. Шаг 1 «Генерация атласа…»: `SpriteAtlas(foodSet)`; снова кадр.
5. Шаг 2 «Загрузка мира…»: `World`, камера, `Renderer`, аудио, вибро, гараж,
   настройки, ввод, `GameLoop`.
6. `loop.start()`, открытие демо-оверлея (`?ui=`), `splash.markReady()`.
7. `onFinished` → `window.__snakeArenaSplashDone = true` и
   `data-splash-done="1"`; при ошибке инициализации splash уничтожается и
   ошибка уходит в `main.ts`.

Query-параметры:

| Параметр | Действие |
| --- | --- |
| `?skipSplash=1` | без оверлея; E2E не ждёт анимацию |
| `?splash=hold` | оверлей остаётся для скриншота, прогресс «Готово!» |
| `?ui=settings` / `?ui=garage` | демо-оверлей после инициализации (splash закрывается сам) |
| `?ui=menu` / `?ui=creator` / `?ui=pause` | меню/вкладка Создателя/пауза (5Б); splash закрывается сам |
| `?skipSplash=1` | сразу без splash; в 5Б по умолчанию открывается меню «Игра» |

## 4. Скриншоты и проверки

```bash
npm run build
npx vite preview --port 4174 &
google-chrome --headless=new --disable-gpu --hide-scrollbars \
  --window-size=1280,800 --virtual-time-budget=4000 \
  --screenshot=reports/stage4c2/splash.png \
  "http://127.0.0.1:4174/?splash=hold"
google-chrome --headless=new --disable-gpu --hide-scrollbars \
  --window-size=1280,800 --virtual-time-budget=6000 \
  --screenshot=reports/stage4c2/settings.png \
  "http://127.0.0.1:4174/?ui=settings"
```

| Файл | Сцена | Размер | Цветов (Pillow) | Центр (доля не-фона) |
| --- | --- | --- | --- | --- |
| `reports/stage4c2/splash.png` | `?splash=hold`: эмблема, название, «Готово!», marquee | 1280×800 | 33 151 | 1.000 |
| `reports/stage4c2/settings.png` | `?ui=settings`: mute/громкость/вибро/качество/еда | 1280×800 | 8 473 | 0.977 |

Проверки Pillow: > 20 цветов, непустая центральная область
`x ∈ [240, 1040], y ∈ [200, 640]`, средняя яркость/разброс ненулевые.

E2E-смоук через CDP (headless Chrome, реальное время): `?skipSplash=1` →
`__snakeArenaSplashDone === true`, оверлея нет; обычный запуск → splash
закрывается к 2.7 с; открытие настроек по `S`, изменение mute/громкости/
качества/еды/вибро пишется в `localStorage` (`settings.mute`, `volume`,
`quality`, `selectedFood`, `vibration`), `Esc` закрывает оверлей, исключений
нет.

## 5. Тесты

`tests/ui/splash-state.test.ts` (12):

- шаги, подписи, прогресс `[0.12, 0.45, 0.78, 1]`, `SPLASH_MIN_DURATION`,
  `SPLASH_HARD_TIMEOUT`, точный текст marquee;
- начальное состояние, монотонный `advance`, пропуск назад, `advance(3)` и
  `markReady`, `RangeError` на неверный шаг;
- `canSkip`/`finish` до и после 1.2 с, готовность после минимума;
- жёсткий таймаут без готовности (`timedOut`), игнор `NaN`/отрицательного
  `dt`, неизменность после `finished`, клампы опций.

## 6. Отложено на этап 5

- Вкладка «Создатель проекта» с той же эмблемой и подписью.
- Мобильный splash/иконки Android и `notifyAppReady()` для OTA (этап 6).
- Дополнительные подсказки на splash (управление, советы) — не входили в
  4C2.
