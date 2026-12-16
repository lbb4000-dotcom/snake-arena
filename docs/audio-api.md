# Audio API этапа 4C2 — сигналы, процедурный звук, вибро и настройки

Этап 4C2 замыкает этап 4: игровые события превращаются в сигналы
(`src/game/signals.ts`), `AudioEngine` синтезирует звуки процедурно через
Web Audio без ассетов и сетевых загрузок, `Haptics` даёт вибро-отклик, а
оверлей «Настройки» (`src/ui/settings.ts`) сохраняет и применяет mute,
громкость, вибрацию, пресет качества и набор еды. `src/game/**` по-прежнему
не импортирует DOM и аудио.

## Файлы

| Файл | Назначение |
| --- | --- |
| `src/game/signals.ts` | `SignalKind`, `SIGNAL_KINDS`, `SignalBuffer` (кольцо на 64 сигнала, zero-GC) |
| `src/audio/synth.ts` | `AudioEngine`, `SIGNAL_SOUND`, процедурные звуки, структурные типы Web Audio |
| `src/audio/haptics.ts` | `Haptics`, `HAPTIC_PATTERNS`, `SIGNAL_HAPTIC` |
| `src/audio/index.ts` | Публичный реэкспорт аудио-слоя |
| `src/save/settings.ts` | Чистые `setMute`, `setVolume`, `setVibration`, `setQuality` |
| `src/ui/settings.ts` | `SettingsOverlay`, `SettingsHudButton`, `createSettingsShowcaseSave` |
| `tests/game/signals.test.ts` | 18 тестов сигналов и их эмиссии `World` |
| `tests/audio/synth.test.ts` | 16 тестов движка и таблицы звуков (15 из 4C2 + 1 A-1) |
| `tests/audio/haptics.test.ts` | 8 тестов вибро-паттернов |
| `tests/save/settings.test.ts` | 5 тестов чистых операций настроек |

## 1. Сигналы (`src/game/signals.ts`)

```ts
type SignalKind =
  | 'crystal' | 'coin' | 'potion' | 'shield' | 'cryo'
  | 'kill' | 'death' | 'boss-hit' | 'boss-defeated'
  | 'chest' | 'siren' | 'victory' | 'defeat';

const SIGNAL_CAPACITY = 64;
type SignalVisitor = (kind, x, y, value) => void;

class SignalBuffer {
  constructor(capacity = 64);
  readonly capacity: number;
  get size(): number;       // 0..capacity
  get dropped(): number;    // вытеснено с последнего clear()
  get isEmpty(): boolean;
  push(kind, x, y, value = 0): void;
  read(visitor): number;    // обход FIFO без очистки
  drain(visitor): number;   // обход FIFO + clear()
  clear(): void;
}
```

- Данные лежат в предсозданных `Uint8Array`/`Float64Array`; `push`/`read`/
  `drain` не создают объектов и замыканий. `read`/`drain` передают поля
  аргументами посетителю.
- При переполнении вытесняется самый старый сигнал, `dropped`
  инкрементируется; игра не бросает исключений.
- Нечисловые `x`, `y`, `value` заменяются нулём.
- `World.signals` — публичное поле; буфер не входит в `stateHash` и не влияет
  на `Rng`, логику и баланс. Тест очищает буфер каждый шаг и сравнивает
  `stateHash` с миром без очистки.

### Эмиссия в `World`

| Сигнал | Когда | `x, y` | `value` |
| --- | --- | --- | --- |
| `crystal` | игрок съел кристалл | координаты предмета | `item.mass` |
| `coin` | игрок съел монету | координаты предмета | `item.score` (25) |
| `potion` | игрок выпил зелье | координаты предмета | `item.variant` (0..5) |
| `shield` | игрок подобрал щит | координаты предмета | `1` |
| `cryo` | игрок подобрал крио | координаты предмета | `1` |
| `kill` | игрок убил другого актора | позиция жертвы | масса жертвы, px |
| `death` | погиб игрок | позиция игрока | масса игрока, px |
| `boss-hit` | снято бронеделение (контакт или мина) | точка удара | остаток брони после удара |
| `boss-defeated` | босс побеждён (один раз) | точка удара/голова босса | `boss.maxArmor` |
| `chest` | сундук открыт (`EventDirector.rewardChest`) | координаты сундука | `CHEST_REWARD_SCORE` (300) |
| `siren` | кампания: `collect → siren` | позиция игрока | номер уровня |
| `victory` | победа над боссом уровня, финал кампании или конец блица | позиция игрока | уровень / счёт блица |
| `defeat` | кампания: потеряна последняя жизнь в бою | позиция игрока | номер уровня |

Порядок внутри шага: при последнем ударе `boss-hit` → `boss-defeated`, затем
`boss-defeated` → `victory`; при смерти в кампании `death` → `defeat`.
Поедание ботов и убийства ботом бота сигналов не создают. `EventDirector`
получает буфер необязательным 7-м аргументом конструктора (тесты и старые
вызовы с 6 аргументами работают без изменений).

## 2. Звук (`src/audio/synth.ts`)

### Таблица `SIGNAL → SOUND`

| Сигнал | `SoundKind` | Синтез |
| --- | --- | --- |
| `crystal` | `crystal` | короткий высокий blip (triangle + square), высота от массы 1..4 |
| `coin` | `coin` | двойной звон (sine 1318.5 → 1760 Гц) |
| `potion` | `potion` | shimmer из трёх восходящих нот (660/880/1320 Гц) |
| `shield` | `shield` | whoosh: bandpass-шум 1200 → 260 Гц + низкий sine |
| `cryo` | `cryo` | icy: два высоких triangle с highpass |
| `kill` | `explosion` | noise burst lowpass 1400 → 80 Гц + низкий thump |
| `death` | `death` | низкий нисходящий тон (saw 240 → 60 Гц + sine) |
| `boss-hit` | `boss-hit` | metallic: square с bandpass + короткий highpass-шум |
| `boss-defeated` | `boss-defeated` | большой noise burst + низкий saw |
| `chest` | `chest` | арпеджио C5–E5–G5–C6 |
| `siren` | `siren` | saw-sweep 380 → 850 → 420 Гц |
| `victory` | `victory` | фанфары: C5–E5–G5–C6 |
| `defeat` | `defeat` | два нисходящих низких saw-тона |

Дополнительные звуки вне сигналов: `ui-click` (короткий клик интерфейса) и
`combo` (нарастающий тон по `value` — хук этапа 5). Полный список —
`SOUND_KINDS` (15 значений).

### `AudioEngine`

```ts
interface AudioEngineOptions {
  volume?: number;              // 0..1, по умолчанию 0.8
  muted?: boolean;              // по умолчанию false
  factory?: () => AudioContextLike | null; // инъекция для тестов
}
interface SoundOptions { value?: number; volume?: number; }

class AudioEngine {
  constructor(options?: AudioEngineOptions);
  get volume(): number;
  get muted(): boolean;
  get unlocked(): boolean;
  get hasContext(): boolean;
  get disposed(): boolean;
  setVolume(value: number): void;   // кламп 0..1, NaN → 0
  setMuted(value: boolean): void;
  setPaused(value: boolean): void;  // 5Б: пауза приглушает master gain ×0.35
  get paused(): boolean;
  unlock(): void;                   // первый жест: создать/resume контекст
  play(kind: SoundKind, options?: SoundOptions): boolean;
  dispose(): void;                  // close(), дальнейшие звуки — no-op
}
```

- **Ленивый контекст**: `AudioContext` создаётся только в `unlock()` (вызов
  из обработчиков первого `pointerdown`/`keydown`); до этого и в
  node/headless без `AudioContext` `play()` возвращает `false` и ничего не
  создаёт. Исключение фабрики/`resume`/`close` перехватывается.
- **Master gain**: один `GainNode` → `destination`; `setVolume`/`setMuted`
  плавно меняют его через `setTargetAtTime(target, now, 0.02)`. В 5Б добавлен
  `setPaused(true)`: целевой gain = `volume × PAUSED_GAIN_FACTOR (0.35)`, при
  снятии паузы возвращается к `volume`; пользовательская громкость не меняется.
  В `app.ts` пауза/оверлеи вызывают `audio.setPaused(...)`, а `World.step` не
  шагает, поэтому новых звуковых событий нет (буфер сигналов очищается).
- **Локальная громкость без квадрата (A-1)**: `peak = SOUND_PEAKS[kind] ×
  clampVolume(options.volume)`; master gain (`targetGain()`) применяется один
  раз на выходе. Поэтому peak при `volume 1` и `0.5` относится 2:1, а mute/0
  дают тишину и `play() === false`.
- **Голоса**: не более `MAX_VOICES = 12` одновременно; учёт по кольцу
  `Float64Array` из 12 времён окончания без таймеров. Если для звука не
  хватает голосов, `play` возвращает `false`.
- **Шум**: один кэшированный буфер 1 с (детерминированный LCG), создаётся
  лениво при первом noise-звуке; сетевых загрузок и ассетов нет.
- **Формат**: `AudioContextLike` и узлы — минимальные структурные типы;
  настоящий `AudioContext` им соответствует, тесты подставляют фейковую
  фабрику.

## 3. Вибро (`src/audio/haptics.ts`)

| `HapticKind` | Паттерн, мс | Источник сигнала |
| --- | --- | --- |
| `kill` | `[20, 30, 40]` | `kill` |
| `potion` | `[15]` | `potion` |
| `bossHit` | `[30]` | `boss-hit` |
| `shield` | `[25]` | `shield` |
| `victory` | `[40, 40, 80]` | `victory` |

```ts
type NativeVibrateFunction = (kind: HapticKind, pattern: number[]) => boolean | Promise<boolean>;

class Haptics {
  constructor(options?: {
    enabled?: boolean;
    vibrate?: ((pattern) => boolean) | null;
    nativeVibrate?: NativeVibrateFunction | null;
  });
  get enabled(): boolean;
  get supported(): boolean;
  get nativeSupported(): boolean;
  setEnabled(value: boolean): void;
  setNativeVibrate(fn: NativeVibrateFunction | null): void;
  vibrate(kind: HapticKind): boolean;
}
```

`navigator.vibrate` вызывается только если `enabled === true`, API доступен
(или передана функция) и не бросил исключение; иначе — no-op и `false`.
`SIGNAL_HAPTIC` сопоставляет только `kill`, `potion`, `boss-hit`, `shield`,
`victory`; остальные сигналы вибрации не дают.

Нативный выход этапа 6А (`src/native/haptics.ts`, `@capacitor/haptics`)
подключается через `attachNativeHaptics(haptics)`. Он возвращает
`Promise<boolean>`: успешные `impact` → `vibrate` дают `true`, а reject или
`false` (H-1) приводят к асинхронному fallback на `navigator.vibrate`, если
вибрация всё ещё включена. `Haptics.vibrate` для асинхронного нативного пути
возвращает `true` сразу после запуска попытки; синхронные `boolean`-выходы
(включая тестовые фейки) сохраняют прежнюю семантику. `supported` относится
к браузерной функции, `nativeSupported` — к наличию нативного выхода.

## 4. Настройки и сохранение

Чистые операции `src/save/settings.ts` (вход не мутируется, возвращается
копия с новым `settings`):

```ts
setMute(data, mute): SaveData;
setVolume(data, volume): SaveData;      // кламп 0..1, NaN → 0
setVibration(data, enabled): SaveData;
setQuality(data, quality): SaveData;    // неизвестный пресет игнорируется
```

Оверлей `SettingsOverlay` (`src/ui/settings.ts`):

- переключатели «Звук» (mute) и «Вибрация»;
- слайдер «Громкость» 0..100 % (шаг 1, значение показывается рядом);
- сегменты «Качество графики»: `Авто` / `Эконом` / `Ультра`;
- сегменты «Набор еды»: `Кристаллы` / `Неоновые сферы` / `Фрукты`;
- кнопки «×» и «Закрыть», клик по фону, клавиши `S`/`Ы` (открыть/закрыть)
  и `Esc` (закрыть); кнопка HUD «НАСТРОЙКИ» под кнопкой гаража.
- При открытии оверлея `World.step` не вызывается (пауза), буфер сигналов
  очищается; клики интерфейса проигрывают `ui-click`.
- Применение: `audio.setMuted/setVolume`, `haptics.setEnabled`,
  `renderer.setPreset` + `loop.setPreset` (Auto-FPS governor, сезонные
  частицы, DPR-лимит), `world.setFoodSet` + `atlas.rebuild`.
- Сохранение: `persistSave` с ключом `snake-arena-save-v1`; при
  `?ui=settings` используется `createSettingsShowcaseSave()` (2600 монет,
  громкость 0.65) и запись в `localStorage` отключена.
- `AutoFpsGovernor.setPreset(preset)` сбрасывает окно и ступень; `Эконом`
  стартует с 0.72 и не восстанавливается выше (`minIndex = 2`).

Скриншот: `reports/stage4c2/settings.png` (1280×800, `?ui=settings`) —
8 473 цветов Pillow, центральная область непустая.

## 5. Интеграция в приложение (`src/render/app.ts`)

- После `world.step(dt)` вызывается `world.signals.drain(onSignal)`:
  `audio.play(SIGNAL_SOUND[kind], { value })` и `haptics.vibrate(...)` по
  `SIGNAL_HAPTIC`. На паузе/замороженных демо буфер очищается без звука.
- Первый `pointerdown`/`keydown` на `window` вызывает `audio.unlock()`
  (`{ once: true }`), поэтому звук включается после первого жеста.
- Начальные mute/volume/vibration берутся из `loadSave().settings` (или
  демо-сохранения); `?quality=` по-прежнему перекрывает сохранённый пресет.
- `SettingsOverlay` и `GarageOverlay` взаимоисключающи: открытие одного
  закрывает другой.

## 6. Тесты

| Файл | Число | Покрытие |
| --- | --- | --- |
| `tests/game/signals.test.ts` | 18 | буфер: порядок, read/drain/clear, ёмкость 64, переполнение и `dropped`, NaN-санитизация, некорректная ёмкость; сигналы поедания (5 видов), отсутствие сигналов бота, kill/death, босс (hit/defeat), сундук, сирена, victory/defeat кампании, финиш блица, неизменность `stateHash` |
| `tests/audio/synth.test.ts` | 16 | таблица `SIGNAL_SOUND` (13 сигналов), ленивый контекст до `unlock`, no-op без контекста/при исключении фабрики, клампы громкости, mute и плавный master gain, лимит 12 голосов, двойной coin, 4-нотное chest, noise-burst и один буфер шума, `value`-зависимая высота, `dispose`, все 15 звуков, линейность локальной громкости 2:1 и mute (A-1) |
| `tests/audio/haptics.test.ts` | 16 | точные паттерны, инъекция функции, выключение, отсутствие API, исключение, `false`-ответ, node no-op, `SIGNAL_HAPTIC`; приоритет нативного пути и fallback, включая асинхронные `false`/reject |
| `tests/save/settings.test.ts` | 8 | чистота и неизменность входа, клампы громкости, пресеты качества, сохранение остальных полей, `controlMode` default/миграция/кламп (5Б) |

`AutoFpsGovernor.setPreset` покрыт тестом в `tests/render/quality.test.ts`.
Итого новых тестов 4C2: **59** (18 + 15 synth + 8 + 5 + 12 splash + 1 quality).
Исправление A-1 добавило ещё 1 тест synth (итого в файле 16, аудио-слой 24
вместе с 8 haptics). Общий прогон после 4fix — 418 тестов (47 файлов):
415 passed + 3 skipped без `dist/`, 418 passed после сборки.

Этап 6 и исправления Release Gate: `tests/audio/haptics.test.ts` — 16 тестов,
`tests/native/haptics.test.ts` — 2, `tests/native/haptics-bridge.test.ts` — 3
(отклоняющие `impact`/`vibrate` вызывают `navigator.vibrate`, успешный путь
его не вызывает). После исправлений этапа 6 общий прогон — 70 файлов,
607 тестов; на этапе 7А — 85 файлов, 690 тестов; на этапе 7Б — **92 файла,
793 теста**, все passed (после `npm run build`).

## 7. Отложено на этап 5

- Нарастающий комбо-тон: звук `combo` и его `play('combo', { value })` уже
  готовы, но счётчик комбо и подача сигналов появятся вместе с этапом 5.
- Пространственная панорама по `x, y` сигналов, вибро для UI и настройки
  чувствительности — не входили в 4C2.

## Этап 7А — финальная тема `fanfare`

- `SoundKind` дополнен `'fanfare'` (`SOUND_KINDS`), `SOUND_VOICES.fanfare = 8`,
  длительность 1.25 с; `AudioEngine.playFanfare` — арпеджио из 7 тонов с
  басовым слоем. Чистая функция `campaignVictorySound(level)` возвращает
  `'victory'` для уровней 1..5 и `'fanfare'` для 6-го; `app.ts` использует её
  для сигнала `victory` в кампании (промежуточные победы играют обычную тему,
  финальная — только после шестого босса; переход `complete` звук не повторяет).
