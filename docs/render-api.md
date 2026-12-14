# Render API этапа 4А — инфраструктура рендера и играбельный каркас

Этап 4А добавляет ассеты эмблемы, чистые модули качества/камеры/LOD,
браузерный слой Canvas 2D и базовый ввод. Боссы, лужи, мины, кольцо сундука,
радар-стрелки и сезонные частицы остаются на этапе 4Б; гараж, апгрейды,
`localStorage`, звук и splash — на этапе 4В.

## Границы слоёв

- `src/core/**` и `src/game/**` не импортируют DOM и браузерные API.
  Исключения по расположению: `src/game/skins.ts` — чистая таблица палитр.
- `src/seasons/config.ts` — чистый конфиг сезонов (по умолчанию `'none'`).
- Браузерные модули находятся только в `src/render/**`:
  `atlas.ts`, `background.ts`, `renderer.ts`, `loop.ts`, `input-basic.ts`,
  `app.ts`, `brand.ts`.
- Чистые модули рендера (`quality.ts`, `camera.ts`, `lod.ts`) не используют
  `window`/`document` и тестируются в node.

## Ассеты эмблемы

```bash
npm run assets:prepare   # python3 scripts/prepare-assets.py (Pillow)
```

| Файл | Размер | Назначение |
| --- | --- | --- |
| `src/assets/emblem-512.webp` | 512×512, WebP q=84, method=6, 68 112 байт (66.5 КБ) | импортируется через `src/render/brand.ts`; Vite кладёт в `dist/assets/` |
| `public/favicon.png` | 64×64 PNG | favicon |
| `public/icon-192.png` | 192×192 PNG | иконка/`apple-touch-icon` |

- Лимит WebP — 120 КБ (122 880 байт); при превышении скрипт удаляет временный
  файл и завершается с кодом 1 и понятным сообщением.
- Скрипт идемпотентен: повторный запуск даёт те же байты.
- Оригинал `art-source/emblem-source.png` (1254×1254, 2.4 МБ) не импортируется
  и не попадает в `dist/`; это проверяют `tests/assets/emblem.test.ts` (ссылки
  в `src/**` и `public/**`) и `tests/assets/dist.test.ts` (имя `emblem-source`
  и файлы > 1.5 МБ в `dist/`).

## quality.ts — пресеты и Auto-FPS

| Экспорт | Значение |
| --- | --- |
| `QualityPreset` | `'auto' | 'econom' | 'ultra'` (по умолчанию `auto`) |
| `clampDpr(preset, dpr)` | Auto/Эконом — `min(dpr, 1.5)`, Ультра — `min(dpr, 2)` |
| `RENDER_SCALE_STEPS` | `[1, 0.85, 0.72]` |
| `PARTICLE_LIMITS` | `[150, 100, 64]` |
| `TRAIL_QUALITY_STEPS` | `[1, 0.68, 0.45]` |
| `FPS_WINDOW_MS` | `1500` |
| `SLOW_FRAME_MS` / `FAST_FRAME_MS` | `19` / `16` (гистерезис 3 мс) |
| `RECOVERY_INTERVAL_MS` | `5000` |

`AutoFpsGovernor(initialIndex = 0, minIndex = 0)`:

- `pushFrame(ms)` возвращает `true` при смене ступени; окно 1.5 с.
- Средний кадр `> 19 мс` → ступень вниз: `renderScale` `1.0 → 0.85 → 0.72`,
  урезаются `particleLimit` и `trailQuality`.
- Восстановление только при среднем `< 16 мс` и не чаще раза в 5 с,
  не ниже `minIndex` (пресет Эконом стартует с `initialIndex = 2`, `minIndex = 2`).
- Состояние: `qualityIndex`, `renderScale`, `particleLimit`, `trailQuality`,
  `averageFrameMs`, `sampleElapsedMs`. `reset()` возвращает стартовую ступень.
- В приложении цикл передаёт длительности кадров в `pushFrame`; рендерер
  замечает смену `renderScale` и пересчитывает буфер canvas (CSS-размер остаётся
  прежним, картинка масштабируется браузером).

## camera.ts — камера

Константы: `BASE_ZOOM = 1`, `MIN_ZOOM = 0.55`, `MAX_ZOOM = 1`,
`EAGLE_EYE_ZOOM_FACTOR = 0.6`, `MIN_EAGLE_ZOOM = 0.32`,
`CAMERA_START_LENGTH = 240`, `CAMERA_ZOOM_EXPONENT = 0.28`,
`FOLLOW_RATE = 7`, `ZOOM_RATE = 4.5`.

- `zoomForLength(length)` — плавный zoom-out от 1.0 (длина ≤ 240) до 0.55.
- `update(dt, targetX, targetY, length, eagleEye = false)` — экспоненциальное
  сглаживание позиции и зума; `eagleEye` (зелье «Орлиный глаз») временно
  умножает зум на 0.6.
- `setViewport(w, h)`, `snapTo(x, y)`, `worldToScreen(x, y, out)`,
  `screenToWorld(x, y, out)`, `getVisibleBounds(out)` — видимый world-AABB.
- Тряска камеры в 4А не реализована. Все методы записи результата принимают
  переиспользуемый объект `out`, горячие вызовы не аллоцируют.

## lod.ts — LOD тела и frustum culling

- `MAX_BODY_SEGMENTS = 256`, `MIN_SEGMENT_STEP = 7`,
  `SEGMENT_THICKNESS_FACTOR = 0.45`.
- `bodySegmentStep(thickness, length, renderScale)` — шаг точек тела
  `max(max(7, thickness·0.45) / sqrt(renderScale), length / 256)`;
  при низком `renderScale` шаг растёт, число точек не превышает 256.
- `bodySegmentCount(length, step)` — число рисуемых точек.
- `isPointVisible(x, y, bounds, margin)` и `isCircleVisible(x, y, r, bounds)` —
  culling без аллокаций.

## skins.ts — 11 скинов в 5 рангах

`src/game/skins.ts` (чистый, без DOM):

- `SKINS` / `SKIN_COUNT = 11`, ранги `Common` (3), `Rare` (2), `Epic` (2),
  `Legend` (2), `VIP` (2).
- `SkinPalette`: `body` (3 цвета градиента), `glow`, `eye`, `accent`, `pattern`.
  Паттерны: `scales`, `flames`, `waves`, `hex`, `stripes`, `ice`, `petals`,
  `dunes`, `triangles`, `stars`, `circuits`.
- `DEFAULT_SKIN_ID = 'common-emerald'` — скин игрока по умолчанию (Common).
- `ARTEM_SKIN_ID = 'legend-artem'` — «Огненный Всадник (Artem Edition)»:
  тело `#ff9a2e → #ffd75e → #ff6a00`, акцент/треугольники `#35d8ff`,
  свечение `#5fe8ff`, глаза `#7ff6ff`, паттерн `triangles`.
- API: `skinIndex(id)`, `getSkin(id)`, `skinAt(index)`,
  `skinForActorId(id)` (детерминированный скин бота),
  `buildBodyRamp(skin, steps)` (плавный градиент тела, например для атласа).

## seasons/config.ts — сезонные хуки

- `activeSeason: 'none' | 'newyear' | 'spring'`, по умолчанию `'none'`.
- `setActiveSeason(season)` — переключение (например, OTA-конфигом).
- `seasonalAmbientEnabled({ preset, renderScale })` возвращает `false`, если
  сезон `none`, пресет `econom` или `renderScale < 0.85` (включая NaN).
- Этап 4Б использует функцию для снега/лепестков/шапок из атласа.

## atlas.ts — Offscreen Sprite Atlas

- Один offscreen canvas: сетка `8 × 11` ячеек по 96 px (`768 × 1056`),
  строится один раз в конструкторе; `rebuild(foodSet)` — при смене набора еды.
- Спрайты (87 ячеек):
  - 4 кристалла (рубин, сапфир, изумруд, алмаз);
  - 3 неоновые сферы;
  - 3 фрукта (пончик, арбуз, бургер);
  - монета;
  - 6 колб зелий (магнит, масса, турбо, манёвр, орлиный глаз, радар);
  - щит, крио, частица, вспышка;
  - для каждого из 11 скинов: 3 спрайта тела, свечение, акцентный треугольник,
    глаз (всего 66).
- `shadowBlur` и `createRadialGradient` используются только внутри построения
  атласа. В кадре — только `ctx.drawImage(atlas.canvas, sx, sy, sw, sh, ...)`.

## background.ts — фон арены

- Тайл 192×192 (тёмный градиент, сетка, звёзды, круг) рисуется один раз.
- `ArenaBackground` создаёт один `CanvasPattern`; в кадре — `clip` по кругу
  арены и один `fillRect` с паттерном. Матрица паттерна следует за камерой
  (`zoom`, смещение), линии сетки в кадре не рисуются.

## renderer.ts — кадр

`new Renderer({ canvas, world, atlas, camera, governor, playerSkinId })`,
контекст `getContext('2d', { alpha: false, desynchronized: true })`.

Порядок кадра `render(world, dt, totalTime)`:

1. обновление камеры (слежение, zoom по длине, `eagleEye`), видимый AABB;
2. заливка `#050816` и фон-паттерн внутри круга арены;
3. пульсирующая граница арены (два `stroke` по окружности);
4. лут: только видимые предметы, спрайты атласа по `foodSet`/`kind`/`variant`;
5. акторы: тело с LOD-шагом и frustum culling, 3 цвета скина по длине тела,
   акцентный паттерн, свечение головы, глаза (спрайт с iris), щит,
   мигание неуязвимости, шлейф буста из спрайтов свечения;
6. частицы буста (пул `Float32Array(150)`, лимит governor);
7. HUD в CSS-пикселях: масса, очки, место, энергия, Топ-5 (обновление 4 Гц).

В `renderer.ts` нет `shadowBlur`, `createRadialGradient`, `.map/.filter/.slice`
и литералов `{x, y}` на объекты лута; статистика кадра — `renderer.stats`
(`drawnLoot`, `drawnSnakes`, `visibleSegments`, `visibleParticles`,
`renderScale`).

## loop.ts — игровой цикл

- `FIXED_STEP = 1/60`, accumulator, максимум 5 шагов за кадр,
  ограничение кадра 0.25 с, `requestAnimationFrame`.
- `visibilitychange`: скрытие вкладки — пауза, возврат — продолжение.
- `resize`/`orientationchange`: размеры окна и `clampDpr(preset, devicePixelRatio)`.
- В каждый кадр вызывает `host.update(dt)`, `host.render(dt, totalTime)`,
  `host.pushFrame(frameMs)`.
- После 20 прогревочных кадров усредняет 180 кадров, пишет
  `window.__snakeArenaStats` и `data-avg-frame-ms`/`data-fps`/`data-render-scale`
  на `<html>`, дублирует в `console.info`.

## input-basic.ts — ввод 4А

- WASD и стрелки задают абсолютное направление (диагонали нормализуются).
- Мышь: угол от экранной позиции головы игрока к курсору (позиция головы
  передаётся из камеры); приоритет у клавиатуры, иначе мышь, иначе последний
  угол.
- Пробел — буст (`input.boost`).
- Касания (`pointerType === 'touch'`) игнорируются; для этапа 5 оставлен хук
  `setTouchSteer(screenX, screenY)`.
- Обработчики снимаются в `detach()`; `blur` сбрасывает клавиши и буст.

## app.ts — сборка

`startApp(root)` создаёт canvas, `World({ seed: 20261214, mode: 'classic',
botCount: 15, lootTarget: 520 })`, камеру, атлас, рендерер, ввод и цикл.
Пресет выбирается query-параметром `?quality=auto|econom|ultra` (по умолчанию
`auto`), скин игрока — `DEFAULT_SKIN_ID` (Common). Эмблема из `brand.ts`
показывается в углу как DOM-марка. `index.html` и `src/style.css` задают
полноэкранный canvas, тёмный фон `#050816`, `touch-action: none`,
`overscroll-behavior: none`, `user-select: none`, `viewport-fit=cover`.

## Проверки и скриншот

```bash
npm run typecheck
npm run test:run
npm run build
npx vite preview --port 4173 &
google-chrome --headless=new --disable-gpu --hide-scrollbars \
  --window-size=1280,800 --virtual-time-budget=6000 \
  --screenshot=reports/stage4a/render.png http://127.0.0.1:4173/
```

Смоук-скриншот: `reports/stage4a/render.png` (1280×800, PNG, > 20 цветов,
непустая центральная область — проверяется Pillow). Замер среднего кадра
в headless Chrome (программный рендер, `--disable-gpu`) по данным
`window.__snakeArenaStats` и контрольного окна `requestAnimationFrame`:
первое окно 180 кадров — 28.15 мс (35.5 FPS, `renderScale` спустился до 0.72),
установившийся режим — 24.44 мс (40.9 FPS, p95 33.4 мс, min 16.6 / max 50.1 мс).
Порогов в unit-тестах нет; на устройстве с GPU значения иные.

## Отложено

- **4Б**: 6 боссов и их атаки, ядовитые лужи, ледяные снаряды, энерго-мины,
  прогресс-кольцо сундука, корона Bounty, зона сжатия, радар-стрелки,
  сезонные частицы/шапки/Санта, визуализация событий и баннеров.
- **4В**: гараж и апгрейды, `localStorage`, звук и вибрация, splash-экран,
  вкладка «Создатель проекта», выбор набора еды из UI.
- **5**: сенсорный ввод (джойстик/тык и полёт), UI смартфона, мини-радар.
