# Core API — SNAKE ARENA: HYPER EVOLUTION (этап 1)

Ядро `src/core/**` — чистый TypeScript без DOM, без внешних зависимостей и без
недетерминированных источников случайности. Все углы — радианы, экранная система
координат (Y вниз), положительное направление поворота — по часовой стрелке.

## Сводная таблица модулей

| Модуль | Экспорт | Назначение |
| --- | --- | --- |
| `math.ts` | `TAU`, `clamp`, `lerp`, `wrapAngle`, `angleDelta`, `approachAngle`, `distanceSq`, `distance` | Угловая математика и расстояния |
| `rng.ts` | `Rng` | Детерминированный PRNG mulberry32 |
| `pool.ts` | `Pool<T>`, `Poolable` | Пул предсозданных объектов |
| `spatial-hash-grid.ts` | `SpatialHashGrid` | Пространственный хеш на типизированных массивах |
| `arena.ts` | `Arena` | Круглая арена, сжатие, случайные точки |
| `path-history.ts` | `PathHistory` | Кольцевая история пути головы |
| `snake.ts` | `Snake`, `SnakeConfig` | Змейка фиксированного шага |
| `body-grid.ts` | `BodyGrid` | Точки тела для коллизий |
| `collision.ts` | `circleOverlap`, `circleArenaOverlap`, `squaredDistanceToSegment` | Чистые проверки пересечений |

## Сигнатуры

### math

```ts
export const TAU: number; // Math.PI * 2
export function clamp(v: number, min: number, max: number): number;
export function lerp(a: number, b: number, t: number): number;
export function wrapAngle(a: number): number;                 // → (-PI, PI]
export function angleDelta(from: number, to: number): number; // кратчайшая разница, (-PI, PI]
export function approachAngle(current: number, target: number, maxDelta: number): number;
export function distanceSq(ax: number, ay: number, bx: number, by: number): number;
export function distance(ax: number, ay: number, bx: number, by: number): number;
```

Инварианты:

- `wrapAngle` возвращает значение строго в `(-PI, PI]`: `PI` остаётся `PI`,
  `-PI` превращается в `PI`, `3PI` и `-3PI` — в `PI`.
- `angleDelta` — кратчайший поворот со знаком; на границе `±PI` результат
  нормализуется в `(-PI, PI]`, поэтому `angleDelta(0, -PI) === PI`.
- `approachAngle` не перескакивает цель: при `|delta| <= maxDelta` возвращает
  ровно нормализованную цель, иначе двигает на `maxDelta` в сторону цели.
  При `maxDelta <= 0` угол не меняется.

### rng

```ts
export class Rng {
  constructor(seed?: number);            // по умолчанию 0x9e3779b9
  next(): number;                        // [0, 1)
  range(min: number, max: number): number; // [min, max)
  int(min: number, max: number): number; // включительно
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;       // RangeError на пустом массиве
  reset(seed: number): void;
  get seed(): number;                    // беззнаковое исходное зерно
  get state(): number;                   // текущее 32-битное состояние, беззнаковое
}
```

- Алгоритм mulberry32, состояние 32 бита, последовательность воспроизводима.
- `state` — аддитивный геттер для хэширования симуляции; чтение не меняет
  последовательность. `reset` возвращает состояние к исходному зерну.
- `int` нормализует перевёрнутые границы (`int(9, 4)` эквивалентен `int(4, 9)`).
- `chance(0)` всегда `false`, `chance(1)` всегда `true` (`next() < 1`).
- Один `Rng` на систему; глобального состояния нет.

### pool

```ts
export interface Poolable { active: boolean; id: number; }

export class Pool<T extends Poolable> {
  constructor(capacity: number, factory: (index: number) => T, reset?: (item: T) => void);
  readonly capacity: number;
  readonly activeCount: number;
  readonly freeCount: number;
  acquire(): T | null;
  release(item: T): void;
  releaseAll(): void;
  getAt(index: number): T;
  forEachActive(cb: (item: T) => void): void;
}
```

- Все `capacity` объектов создаются в конструкторе; `acquire`/`release` не аллоцируют.
- `release` идемпотентен: повторный вызов и чужой объект игнорируются.
- `reset`-колбэк вызывается при возврате объекта в пул (`release`, `releaseAll`),
  но не при `acquire`.
- `getAt` принимает физический индекс `[0, capacity)`, а не порядок активности.
- `forEachActive` обходит массив без временных коллекций и замыканий.

### spatial-hash-grid

```ts
export class SpatialHashGrid {
  constructor(cellSize?: number, maxItems?: number); // 128 и 4096
  readonly cellSize: number;
  readonly maxItems: number;
  readonly size: number;
  clear(): void;
  insert(id: number, x: number, y: number): void;
  remove(id: number): void;
  queryCircle(x: number, y: number, radius: number, out: Int32Array): number;
  queryAABB(minX: number, minY: number, maxX: number, maxY: number, out: Int32Array): number;
}
```

Инварианты и правила:

- Ячейка: `floor(x / cellSize)`, `floor(y / cellSize)`; отрицательные координаты
  поддерживаются, границы ячеек включительно.
- Один `id` хранится не более одного раза: повторный `insert` обновляет позицию.
  Результаты запросов не содержат дубликатов.
- `out` может быть меньше найденного: записывается только поместившееся,
  возвращается число записанных id. Значения за пределами возвращённого количества
  не считаются результатом.
- При переполнении `maxItems` `insert` бросает `RangeError` (сигнатура `void`
  сохранена). Некорректные координаты (`NaN`, `Infinity`) также дают `RangeError`.
- `remove` отсутствующего id — no-op; `size` уменьшается только при реальном удалении.
- `clear` полностью очищает таблицы без аллокаций.
- Внутренние таблицы — открытая адресация с tombstone-метками; всё в типизированных
  массивах. Границы занятых ячеек кешируются и лениво пересчитываются после удалений.

### arena

```ts
export class Arena {
  constructor(radius?: number);   // 2800
  get radius(): number;
  set radius(v: number);          // для «Королевского сжатия»
  isInside(x: number, y: number, margin?: number): boolean;
  distanceToEdge(x: number, y: number): number;
  clampInto(x: number, y: number, margin: number, out: { x: number; y: number }): void;
  randomPointInto(rng: Rng, out: { x: number; y: number }, minRadiusFraction?: number): void;
}
```

- Центр арены — `(0, 0)`. Граница включается в `isInside` при `margin = 0`.
- `distanceToEdge` положительна внутри, `0` на границе, отрицательна снаружи.
- `margin > radius` делает `isInside` ложным, а `clampInto` прижимает точку к центру.
- `randomPointInto` даёт равномерное по площади распределение в диске;
  `minRadiusFraction` ограничивает кольцом `[r * fraction, r]`. Результат зависит
  только от состояния `Rng`.

### path-history

```ts
export class PathHistory {
  constructor(maxPoints?: number, minDistance?: number); // 4096 и 2
  clear(x: number, y: number): void;
  push(x: number, y: number): void;
  readonly count: number;
  readonly length: number;
  pointAt(distanceBack: number, out: { x: number; y: number }): boolean;
  getPoint(index: number, out: { x: number; y: number }): boolean;
}
```

- Кольцевой буфер: физический индекс `(start + i) % maxPoints`.
  Точки — `Float32Array`; кумулятивные дистанции — `Float32Array`;
  длины сегментов и суммарная длина — `Float64`, поэтому `length` не накапливает
  ошибку при вытеснении старых точек.
- `push` добавляет точку только при сдвиге `>= minDistance` от последней записанной.
- `pointAt(0)` — голова, `pointAt(length)` — самый старый конец; внутри сегмента
  выполняется линейная интерполяция. За пределами истории возвращается `false`.
- `getPoint(0)` — самая старая точка, `getPoint(count - 1)` — самая новая.
- Поиск в `pointAt` — бинарный, O(log n). При переполнении старые точки вытесняются.
- Редкий rebase кумулятивных длин (порог 1e6 px) сохраняет точность `Float32`
  без аллокаций.

### snake

```ts
export interface SnakeConfig {
  x: number; y: number; angle: number;
  speed?: number;         // 160 px/s
  turnRate?: number;      // 3.2 rad/s
  thickness?: number;     // 22 px
  startLength?: number;   // 240 px
  maxPathPoints?: number; // 4096, фиксируется в конструкторе
}

export class Snake {
  constructor(id: number, config: SnakeConfig);
  readonly id: number;
  get x(): number; get y(): number; get angle(): number;
  get speed(): number; set speed(v: number);
  get turnRate(): number; set turnRate(v: number);
  get thickness(): number; set thickness(v: number);
  get length(): number;
  get headRadius(): number;
  get segmentCount(): number;             // ≤ 512
  steerTo(targetAngle: number): void;
  update(dt: number): void;
  grow(amount: number): void;
  shrink(amount: number): void;
  getBodyPoint(index: number, out: { x: number; y: number }): boolean;
  getBodyPointAtDistance(distanceBack: number, out: { x: number; y: number }): boolean;
  reset(config: SnakeConfig): void;
}
```

- `update(dt)` — фиксированный шаг в секундах: поворот к `targetAngle` не более
  `turnRate * dt`, затем движение `speed * dt` и запись точки в историю.
  При `dt <= 0` или нечисловом `dt` шаг игнорируется.
- Радиус установившегося круга ≈ `speed / turnRate`.
- `grow` увеличивает только длину: голова не смещается, хвост вытягивается.
- `shrink` уменьшает длину не ниже нуля (используется перегрузкой буста).
- `getBodyPointAtDistance` возвращает точку на расстоянии от головы вдоль истории пути;
  `false`, если расстояние больше длины или истории.
- Шаг точек тела — `thickness * 0.6`, радиус точки коллизии — `thickness / 2`,
  соседние круги перекрываются; `getBodyPoint(0)` возвращает точную голову,
  `false` — если индекс выходит за длину или историю.
- На старте история заполняется отрезком длиной `startLength` позади головы,
  поэтому тело видно сразу, до первых шагов.
- `reset` не аллоцирует: переиспользует `PathHistory` и её буферы; `id` не меняется.
  Размер `maxPathPoints` при `reset` не изменяется. Нечисловые `x`, `y`, `angle`
  (NaN/Infinity) и нечисловой или отрицательный `startLength` дают `RangeError`;
  `startLength = 0` допустим.
- `segmentCount` ограничен 512 для рендера.

### body-grid

```ts
export class BodyGrid {
  constructor(cellSize?: number, maxPoints?: number, maxOwners?: number);
  begin(): void;
  addSnake(snake: Snake): number;
  query(x: number, y: number, radius: number, out: Int32Array): number;
  getPointX(index: number): number;
  getPointY(index: number): number;
  getPointOwner(index: number): number;
  hitTest(x: number, y: number, radius: number, excludeOwner?: number, out?: Int32Array): number;
  hitTestAll(x: number, y: number, radius: number, excludeOwner: number, out: Int32Array): number;
}
```

- `begin()` очищает сетку и счётчики перед кадром.
- `addSnake` вставляет точки тела без LOD-прореживания **перебором по расстоянию
  вдоль тела**: голова (`d = 0`), затем точки с шагом `step = thickness * 0.5`
  на дистанциях `d = step, 2·step, … < length`, затем отдельная финальная точка
  хвоста на расстоянии `d = length` (если не совпадает с последней точкой тела).
  Радиус каждой точки — `thickness / 2`; соседние круги перекрываются, коллизия
  повторяет точную геометрию тела без раздувания радиуса, а не зависит от
  `segmentCount` (тот ограничен 512 только для рендера). Возвращает число
  вставленных точек. При достижении `maxPoints` вставка молча прекращается.
- Точки вставляются и для длины 10 000 px и более (пока хватает истории пути):
  точка тела на 8000 px от головы находится `hitTest`-ом; контрольные радиусы:
  на оси 21 px — попадание, 30 px — нет. Шаг точек — `0.5·thickness`, поэтому
  между соседними точками (полшага 5.5 px при толщине 22) эффективный порог
  равен `sqrt((2r)² − (r/2)²)`; при `r = 11` это `sqrt(22² − 5.5²) ≈ 21.3 px`
  при точном радиусе 22 px — допуск меньше 1 px. Поэтому 21.2 px в середине
  между точками — попадание, 21.4 px — уже зазор. Для точной капсулы (без
  дискретизации) нужно считать расстояние до сегментов тела, а не до точек.
- `query` отдаёт индексы точек (не id владельцев), попавших в круг.
- `hitTest` учитывает радиус точки (`thickness / 2`, см. `addSnake`):
  попадание при `distance <= radius + pointRadius`. Возвращает id первого найденного владельца
  или `-1`. `excludeOwner` исключает все точки указанной змеи.
  Если передан `out`, в него пишутся уникальные id владельцев (без повторов).
  Порядок владельцев — порядок обхода ячеек, не гарантируется «ближайший».
- `getPointX/Y/Owner` бросают `RangeError` при индексе вне `[0, pointCount)`.
- `hitTestAll` пишет в `out` только уникальные id владельцев (не больше `out.length`)
  и возвращает число записанных; значения за пределами результата не меняются.

### collision

```ts
export function circleOverlap(ax, ay, ar, bx, by, br): boolean;
export function circleArenaOverlap(arena: Arena, x, y, radius): boolean;
export function squaredDistanceToSegment(px, py, ax, ay, bx, by): number;
```

- `circleOverlap` считает касание пересечением (`<= (ar + br)^2`).
- `circleArenaOverlap` возвращает `true`, если круг касается границы или выходит
  за неё: `distance(center) + radius >= arena.radius`.
- `squaredDistanceToSegment` проецирует точку на отрезок с клампом `t` в `[0, 1]`;
  вырожденный отрезок (`a == b`) даёт расстояние до точки.

## Примечания этапа 2

- `Snake.reset` валидирует `startLength`: NaN/Infinity и отрицательные значения
  дают `RangeError`, ноль допустим.
- `BodyGrid` вставляет все точки тела без прореживания перебором по расстоянию:
  шаг точек — `thickness * 0.5`, радиус точки — `thickness / 2`; соседние круги
  перекрываются, радиус не раздувается, финальная точка хвоста закрывает зазор.
  LOD применяется только к рендеру; при переполнении `maxPoints` вставка
  прекращается.
- При активном зелье Turbo (`PotionState.turbo`) удержание буста даёт ×1.6
  и не тратит энергию; перегрузка в этом состоянии не запускается. Без удержания
  буста энергия восстанавливается штатно 15/с до 100.

## Zero-GC правила

1. В горячих путях (`update`, `insert`, `query`, `hitTest`, `addSnake`, `push`)
   запрещены `.map/.filter/.slice`, литералы `{ x, y }`, замыкания и `new`.
2. Временные `{ x, y }` создаются один раз как поля классов (`Snake`, `BodyGrid`)
   и передаются в `out`-параметры.
3. `Pool` предсоздаёт весь запас объектов; `SpatialHashGrid` и `PathHistory`
   выделяют типизированные массивы только в конструкторе (или при `reset`,
   который переиспользует существующие буферы).
4. `forEachActive` и обходы пула — обычные `for`-циклы без промежуточных массивов.
5. «Горячий» рендер должен использовать `segmentCount` и `getBodyPoint`, а не
   строить массивы точек.

## Лимиты

| Сущность | Значение по умолчанию | Поведение при переполнении |
| --- | --- | --- |
| `SpatialHashGrid.maxItems` | 4096 | `RangeError` в `insert` |
| `PathHistory.maxPoints` | 4096 | вытеснение старых точек |
| `Snake.maxPathPoints` | 4096 | фиксируется в конструкторе |
| `Snake.segmentCount` | ≤ 512 | верхняя граница для рендера |
| `BodyGrid.maxPoints` | 32768 (World — 49152) | вставка прекращается |
| `BodyGrid.maxOwners` | 64 (World — 80) | лишние владельцы не пишутся в `out` |
| `Pool.capacity` | задаётся | `acquire` возвращает `null` |

## Примечания этапа 3А

- `BodyGrid` переведён на перебор по расстоянию (`thickness * 0.5`) вместо
  `segmentCount`: длинные змеи коллизятся по всей длине, точка хвоста и
  ограничение `maxPoints` сохранены.
- Событийный слой и режимы описаны в `docs/events-api.md`; `World.stateHash()`
  дополнительно включает состояние событий, сундука и режима.

## Примечания этапа 3Б-1

- `World` создаёт `BodyGrid(128, 49152, 80)` (`BODY_GRID_MAX_POINTS`,
  `BODY_GRID_MAX_OWNERS`) — запас под 16 акторов, босса и змеёнышей. Расчёт по
  конструкторам даёт около 5.2 МиБ типизированных массивов `BodyGrid` +
  `SpatialHashGrid` (при 32768 было около 2.9 МиБ); в тесте устойчивости
  1800 шагов heap Node — порядка 18 МБ (зависит от прогона). Горячие операции
  сетки по-прежнему без аллокаций.
- `Actor.terrainSlow` — множитель скорости от среды (по умолчанию 1). `World`
  ставит `0.7`, пока голова игрока в активной ядовитой луже босса, иначе 1;
  итоговая скорость: `baseSpeed · boost · turbo · cryo-slow · terrainSlow`.
  Поле сбрасывается при респавне и входит в `stateHash`.
- Слой боссов описан в `docs/bosses-api.md`: `Boss` (броня 3–5, фазы 1..3,
  контактный кулдаун 2 с, минный 1 с, отскок 60 px, дроп 12+8, взрыв 120+40),
  шесть автоматов атак и энерго-мины (пул 8, 8 с, 500–1500 px, радиус 40, 20 с).
  Тело босса входит в `BodyGrid` с id `100 + index`; владелец вне диапазона
  акторов в `World.checkCollisions` трактуется как смертельное препятствие без
  очков убийце.
- Порядок `World.step` расширен: события → ввод → мозги → акторы → босс-атаки →
  тела (акторы + босс) → поедание → магнит → сундуки → коллизии игроков →
  голова босса против тела игрока → мины → смерти/респавн → лидерборд →
  пополнение лута.
- `World.stateHash()` дополнительно включает босса, мины, лужи, снаряды,
  змеёнышей, `bossDefeated` и `Actor.terrainSlow`, а также `arena.radius`,
  `MineSystem.spawnTimer` и внутренние таймеры/стадии поведений боссов
  (`Boss.behaviorTimer/behaviorStage/behaviorSubTimer/behaviorSubStage/
  behaviorAimAngle`).

## Примечания этапа 3Б-2

- Кампания описана в `docs/campaign-api.md`: `World` в режиме `campaign`
  создаёт 13 акторов и шесть `Boss` один раз; сирена сокращает видимый срез
  `actors` до игрока, переход уровня переиспользует объекты через
  `Boss.resetForSpawn`, `Actor.snake.reset` и `EventDirector.reset`.
- Шаг кампании начинается с `Campaign.tick`: в `victory`/`defeat`/`complete`
  бой не двигается (только время/таймеры/баннеры), в `siren`/`boss` события не
  вызываются. Спавн босса замораживает один шаг, чтобы дистанция 1800 px была
  точной.
- `World.stateHash()` дополнительно включает уровень, фазу, жизни,
  `massProgress`, `sirenTimer`, `victoryTimer`, `levelCoins`, `campaignCoins`,
  `levelComplete`, `campaignComplete`, фанфару, `bossIndex`, `botCount`,
  `bannerTimer` и `arena.radius` текущего уровня.
- Неоткрытый сундук закрывается через `CHEST_TIMEOUT = 20` с; прогресс и маркер
  сбрасываются, следующее событие может стартовать.
