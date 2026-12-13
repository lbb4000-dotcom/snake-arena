# SNAKE ARENA: HYPER EVOLUTION

Мобильная змейка-арена в духе Worms Zone.io / Snake Clash. Цель — стабильные 16 ботов
и 500+ объектов лута на не самом новом Android, финальная сборка — Capacitor APK.

**Текущий статус: этап 1 — детерминированное ядро симуляции.** Рендер, UI, звук,
AI-боты, зелья, события и Capacitor сознательно не реализованы; под них заложены чистые API.

## Стек

- TypeScript 5.9 (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)
- Vite 6.4 — dev-сервер и production-сборка
- Vitest 3.2 — unit-тесты и бенчмарки
- Runtime-зависимостей нет: `src/core/**` не импортирует ничего, кроме собственных модулей

## Быстрый старт

```bash
npm install
npm run dev        # http://localhost:5173 — заглушка статуса
npm run build      # dist/ — production-бандл
```

## Скрипты

| Скрипт | Действие |
| --- | --- |
| `npm run dev` | Vite dev-сервер |
| `npm run build` | production-сборка в `dist/` |
| `npm run preview` | предпросмотр собранного бандла |
| `npm run typecheck` | `tsc --noEmit` по `src`, `tests` и конфигам |
| `npm test` | Vitest в watch-режиме |
| `npm run test:run` | однократный прогон тестов |
| `npm run bench` | бенчмарк шага симуляции (`vitest bench --run`) |

## Структура

```
snake-arena/
├── docs/
│   ├── SPEC.md              # утверждённая спецификация продукта
│   └── core-api.md          # API ядра, инварианты, zero-GC
├── src/
│   ├── core/
│   │   ├── math.ts          # углы, clamp, lerp, расстояния
│   │   ├── rng.ts           # детерминированный mulberry32
│   │   ├── pool.ts          # пул объектов с предсозданием
│   │   ├── spatial-hash-grid.ts
│   │   ├── arena.ts         # круглая арена и сжатие
│   │   ├── path-history.ts  # кольцевая история пути
│   │   ├── snake.ts         # змейка фиксированного шага
│   │   ├── body-grid.ts     # точки тела для коллизий
│   │   ├── collision.ts     # чистые функции пересечений
│   │   └── index.ts         # публичный баррель
│   └── main.ts              # заглушка статуса (не ядро)
├── tests/core/              # unit-тесты и bench.perf.test.ts
├── index.html
├── vite.config.ts
├── vitest.config.ts
└── tsconfig.json
```

## Что готово на этапе 1

- 360°-поворот с ограничением `turnRate`, тело строго по истории пути.
- Детерминированный `Rng` (mulberry32), ноль `Math.random()` в ядре.
- `SpatialHashGrid` на типизированных массивах: без аллокаций в горячих операциях,
  поддержка отрицательных координат и границ ячеек.
- `Pool` с предсозданием объектов и идемпотентным `release`.
- `PathHistory` — кольцевой `Float32Array` с кумулятивными длинами и O(log n) выборкой.
- `BodyGrid` с LOD-шагом для коллизий головы с телами.
- 94+ unit-теста, включая изоляцию ядра от DOM и бенчмарк 10 000 шагов.

## Ограничения этапа 1

- Максимальное число точек истории (`maxPathPoints`) фиксируется в конструкторе `Snake`;
  `reset()` переиспользует буфер и не меняет его размер.
- `segmentCount` для рендера ограничен 512 сегментами.
- `BodyGrid` молча перестаёт вставлять точки при достижении `maxPoints`
  (для 16 змей запаса 32 768 точек достаточно).
- Рендер, ввод, камера, звук, боты и упаковка APK появятся на этапах 2–6.
