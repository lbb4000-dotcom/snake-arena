# Save API этапов 5А/5Б — схема v2, миграции, рекорды, монеты забегов и controlMode

Слой сохранений хранит монеты, открытые скины, апгрейды гаража, рекорды,
настройки (включая `controlMode` этапа 5Б), прогресс кампании, накопленную
статистику и id последнего учтённого забега. Все модули, кроме `local-store.ts`, чистые: без DOM,
`window`, `localStorage` и системных часов (время и запись в сессию
инжектируются).

## Файлы

| Файл | Назначение |
| --- | --- |
| `src/save/schema.ts` | Типы `SaveData`, `SaveStats`, `SaveBest`, `SaveCampaign`, `SaveSettings`, `RunMode`; `SAVE_VERSION = 2`, ключ `snake-arena-save-v1`, `UPGRADE_IDS`, `MAX_UPGRADE_LEVEL = 5`, `RUN_MODES` |
| `src/save/defaults.ts` | `createDefaultSave()`, `createEmptyUpgrades()`, `createEmptyStats()`, `BASE_UNLOCKED_SKINS` |
| `src/save/storage.ts` | `parseSave`, `serializeSave`, `cloneSave`, `knownSkinIds`, `upgradeIds`; миграция v0/v1 → v2 |
| `src/save/local-store.ts` | `loadSave`, `persistSave`, `clearSave`, `hasLocalStorage`; единственное место с `window.localStorage` |
| `src/save/skins.ts` | Цены скинов по рангам, `unlockSkin`, `selectSkin`, `canUnlockSkin` |
| `src/save/food.ts` | `selectFood`, `foodSetIds` |
| `src/save/settings.ts` | `setMute`, `setVolume`, `setVibration`, `setQuality`, `setControlMode` (чистые, без мутации входа) |
| `src/save/progress.ts` | 5А: `recordRun(data, summary)`, `creatorStats(data)` |
| `src/save/session.ts` | 5А: `SaveSession` — монеты из сигналов, троттлинг записи, flush, завершение забега |
| `src/save/index.ts` | Публичный реэкспорт |

Ключ хранилища **оставлен `snake-arena-save-v1`**: существующие сохранения
пользователей читаются тем же `loadSave()` и мигрируют внутри `parseSave()`
до версии 2 без потери прогресса.

## Схема `SaveData` (версия 2)

```ts
interface SaveStats {
  kills: number;       // убийства игроком, целое 0..1e9
  bosses: number;      // побеждённые боссы, целое 0..1e9
  maxLength: number;   // максимальная длина змеи за забег, px, 0..1e9
  crystals: number;    // собранные кристаллы (количество), целое 0..1e9
  runs: number;        // учтённые забеги, целое 0..1e9
}

interface SaveData {
  version: 2;
  coins: number;                 // 0..1 000 000 000, целое
  unlockedSkins: string[];       // только известные id, без дублей
  selectedSkin: string;          // обязан быть открыт
  selectedFood: 'crystals' | 'neon' | 'fruits';
  upgrades: {
    startLength: number;         // 0..5
    speed: number;               // 0..5
    magnet: number;              // 0..5
    effects: number;             // 0..5
  };
  best: {
    classicMass: number;         // 0..1e9, px
    blitzScore: number;          // 0..1e9, целое (режим treasure)
    campaignLevel: number;       // 0..6, целое
  };
  settings: {
    quality: 'auto' | 'econom' | 'ultra';
    mute: boolean;
    volume: number;              // 0..1
    vibration: boolean;
    controlMode: 'joystick' | 'follow'; // 5Б, по умолчанию 'joystick'
  };
  campaign: {
    level: number;               // 1..6
    complete: boolean;
  };
  stats: SaveStats;
  lastRunId: string;             // '' или id последнего учтённого забега (≤128 символов)
  updatedAt: number;             // мс, 0..8.64e15; 0 = не проставлялся
}
```

Значения по умолчанию (`createDefaultSave`):

| Поле | Значение |
| --- | --- |
| `coins` | `0` |
| `unlockedSkins` | `['common-emerald', 'legend-artem']` |
| `selectedSkin` | `common-emerald` |
| `selectedFood` | `crystals` |
| `upgrades` | все `0` |
| `best` | все `0` |
| `settings` | `{ quality: 'auto', mute: false, volume: 0.8, vibration: true, controlMode: 'joystick' }` |
| `campaign` | `{ level: 1, complete: false }` |
| `stats` | `{ kills: 0, bosses: 0, maxLength: 0, crystals: 0, runs: 0 }` |
| `lastRunId` | `''` |
| `updatedAt` | `0` |

`legend-artem` («Огненный Всадник», Artem Edition) открыт со старта как
фирменный скин; `common-emerald` — базовый.

## Разбор, сериализация и миграция

```ts
parseSave(raw: string | null): SaveData
serializeSave(data: SaveData): string
cloneSave(data: SaveData): SaveData
```

Правила `parseSave`:

1. `null`, пустая строка, битый JSON, `[]`, число, строка → `createDefaultSave()`.
2. Объект с `version: 2` нормализуется по полям (включая `stats` и `lastRunId`).
3. `version: 1` → миграция v1 → v2: все поля v1 (`coins`, скины, еда,
   апгрейды, `best`, `settings`, `campaign`, `updatedAt`) сохраняются и
   нормализуются; отсутствующие `stats` получают нулевые значения,
   `lastRunId` — `''`. Если в v1-объекте уже встречаются `stats`/`lastRunId`,
   они нормализуются как поля v2.
4. `version: 0` или отсутствие `version` → цепочка v0 → v1 → v2 с сохранением
   совместимых полей (`coins`, `unlockedSkins`, `selectedSkin`, `selectedFood`).
5. Любая другая версия (например, `3` или строка `"2"`) → безопасные дефолты.
6. Неизвестные скины отбрасываются; `common-emerald` и `legend-artem`
   добавляются всегда; порядок — сначала базовые, затем остальные в порядке
   входного массива.
7. `selectedSkin` принимается только если он есть в `unlockedSkins`, иначе
   `common-emerald`.
8. Числа клампятся: монеты и рекорды `0..1e9`, апгрейды `0..5` (дробная часть
   отбрасывается), громкость `0..1`, уровень кампании `1..6`,
   `best.campaignLevel` `0..6`, `stats.*` `0..1e9` (целые поля — `trunc`),
   `lastRunId` обрезается до 128 символов, `updatedAt` `0..8.64e15`.
   `settings.controlMode` принимается только `'joystick' | 'follow'`;
   отсутствие (старые v1/v2) или неизвестное значение → `'joystick'` (5Б).
9. Неверные типы (`coins: "500"`, `upgrades: "max"`, `stats: "max"`,
   `lastRunId: 42`) заменяются дефолтами соответствующих полей; неизвестные
   поля игнорируются.

`serializeSave` всегда пишет `version: 2`, канонический порядок полей и
нормализованные значения. Roundtrip `parseSave(serializeSave(save))` равен
входному `save`, если он уже нормализован.

## Режим управления `controlMode` (этап 5Б)

Схема остаётся `version: 2`: поле `settings.controlMode` добавлено
аддитивно. `createDefaultSave()` даёт `'joystick'`; `parseSave` для v0/v1/v2
без поля или с неизвестным значением подставляет `'joystick'` (миграция не
теряет остальные настройки); `serializeSave` пишет поле последним в
`settings`. Чистая операция `setControlMode(data, mode)` возвращает копию с
новым `settings.controlMode` и игнорирует неизвестный режим (копия без
изменений). В приложении изменение идёт через `SaveSession.commit`, применяется
на лету (`PointerRouter.setMode`, фиксация камеры в follow, см.
`docs/input-api.md`). Демо-параметр `?touch=joystick|follow` переопределяет
режим только в памяти и не пишется в `localStorage`.

## Завершение забега: `recordRun`

```ts
type RunMode = 'classic' | 'treasure' | 'campaign';
// в RunSummary mode также принимает алиас 'blitz' (нормализуется в 'treasure')

interface RunSummary {
  runId: string;
  mode: RunMode | 'blitz'; // 'blitz' — алиас 'treasure'
  score: number;
  mass: number;              // длина змеи игрока, px
  kills: number;
  bosses: number;
  crystals: number;          // количество собранных кристаллов
  campaignLevel: number;     // достигнутый уровень (0 вне кампании)
  campaignComplete: boolean; // кампания пройдена (победа на 6-м уровне)
  coinsEarned: number;       // монеты-награды к начислению в конце
}

recordRun(data: SaveData, summary: RunSummary): SaveData
```

`recordRun` — чистая функция: возвращает новое сохранение, не мутируя вход.

- **Идемпотентность.** Если `summary.runId === data.lastRunId`, возвращается
  копия без изменений: статистика, рекорды, кампания и монеты не
  увеличиваются. Пустой `runId` игнорируется (копия без изменений). Новый
  `runId` увеличивает счётчики один раз и записывает `lastRunId`.
  Идемпотентность действует **только относительно последнего учтённого id**:
  история завершённых `runId` не хранится, поэтому повторное завершение более
  старого `runId` после нового забега будет учтено снова. Схема `SaveData` и
  тесты не менялись.
- **Монеты.** `coins = min(1e9, coins + coinsEarned)`. Лут-монеты из мира
  начисляются по сигналам `coin` через `SaveSession` (по +1 за монету), а
  `coinsEarned` в `recordRun`/`finishRun` передаётся только для наград,
  ещё не зачисленных по сигналам (например, +100 за победу над боссом
  кампании). Поэтому лут-монеты не удваиваются.
- **Статистика.** `stats.runs += 1`, `kills/bosses/crystals` прибавляются,
  `stats.maxLength = max(maxLength, mass)`.
- **Рекорды.** `best.classicMass = max(...)` только для `mode: 'classic'`;
  `best.blitzScore = max(...)` только для `mode: 'treasure'`;
  `best.campaignLevel` — максимум достигнутого уровня кампании.
- **Кампания.** Для `mode: 'campaign'`: `campaign.level` не уменьшается
  (`max(текущий, campaignLevel)`, при `campaignComplete` — `6`);
  `campaign.complete` становится `true` только при `campaignComplete: true`
  (победа на 6-м уровне). Победа на уровне L < 6 передаёт `campaignLevel: L + 1`;
  поражение — текущий уровень L; завершение — `6` и `campaignComplete: true`.
- **Неверные значения** (отрицательные числа, NaN, дробные счётчики,
  `campaignLevel > 6`) безопасно клампятся/обнуляются.

### Сводка для вкладки Создателя

```ts
interface CreatorStats {
  coins: number;
  skinsUnlocked: number;   // вычисляется из unlockedSkins.length
  skinsTotal: number;      // 11
  kills: number;
  bosses: number;
  maxLength: number;
  crystals: number;
  runs: number;
  best: SaveBest;          // копия
  campaign: SaveCampaign;  // копия
}
creatorStats(data: SaveData): CreatorStats
```

UI вкладки «Создатель проекта» появится в 5Б; `creatorStats` уже отдаёт
монеты, рекорды, прогресс кампании, статистику и число открытых скинов.

## Сессия, монеты забегов и троттлинг: `SaveSession`

```ts
const PERSIST_INTERVAL_MS = 500; // не чаще 2 записей в секунду
type SaveChangeReason = 'coin' | 'commit' | 'run';

interface SaveSessionOptions {
  data: SaveData;
  write: (data: SaveData) => boolean;     // обычно persistSave
  now: () => number;                      // инжектируемые часы (Date.now в app)
  intervalMs?: number;                    // по умолчанию 500
  onChange?: (data: SaveData, reason: SaveChangeReason) => void;
  makeRunId?: (data: SaveData, sequence: number, now: number) => string;
}

class SaveSession {
  get data(): SaveData;
  get activeRunId(): string | null;
  get hasPendingWrite(): boolean;
  beginRun(): string;
  handleSignal(kind: SignalKind): void;
  addCoin(): void;
  commit(next: SaveData): void;
  finishRun(input: RunFinishInput): SaveData | null;
  tick(): boolean;
  flush(): boolean;
}
```

- **Монета из лута.** `handleSignal('coin')` → `addCoin()` → ровно `+1` к
  `save.coins` (и к счётчику монет активного забега). Значение сигнала
  (`item.score = 25`, очки) на кошелёк не влияет — геймплейный баланс очков
  не изменён.
- **Троттлинг.** Первая запись выполняется сразу; следующие изменения монет
  копятся в памяти и пишутся не чаще одного раза в `intervalMs` (500 мс →
  ≤ 2 записей/с). `tick()` вызывается из игрового цикла и записывает
  отложенное состояние по сроку.
- **Принудительный flush.** `flush()` пишет актуальное сохранение немедленно
  и вызывается в `app.ts` на `visibilitychange` (hidden), `pagehide`,
  `destroy()`, а также `finishRun()` всегда пишет сразу.
- **Сигналы забега.** `handleSignal` накапливает `kill`, `boss-defeated`,
  `crystal` в активном забеге; остальные сигналы (`death`, `victory`,
  `defeat` и т. п.) приложение обрабатывает по состоянию мира.
- **Завершение забега.** `finishRun(input)` вызывает `recordRun` с
  `runId` активного забега, счётчиками из сигналов и переданными
  `mode/score/mass/campaignLevel/campaignComplete/coinsEarned`, затем
  принудительно пишет сохранение и сбрасывает активный забег. Повторный
  вызов возвращает `null`; повторный вызов с тем же `runId` после reload
  отсекается `recordRun` по `lastRunId`.
- **commit.** Покупки/настройки/выбор скина/еды используют `commit(next)` —
  немедленная запись через тот же инжектированный `write`; в
  `?ui=garage`/`?ui=settings` (showcase) `write` — no-op, запись в
  `localStorage` не выполняется.

### Интеграция в `app.ts`

- На каждом шаге игрового цикла `world.signals.drain(onSignal)` вызывается
  один раз; `onSignal` проигрывает звук/вибро и передаёт вид сигнала в
  `session.handleSignal(kind)`. Буфер очищается `drain`, поэтому один и тот же
  сигнал не начисляется повторно; после reload создаётся новый `World` с
  пустым буфером.
- `updateRunLifecycle()` вызывается до и после шага:
  - `treasure` (Blitz, `?mode=treasure`/`blitz`) — завершение один раз при
    `world.finished`, итог из `world.result`;
  - `campaign` — завершение один раз на фазе `victory` (уровень L → L+1,
    `coinsEarned = world.levelCoins = 100`, на 6-м уровне `campaignComplete`),
    на фазе `defeat` (текущий уровень, без награды) и страховочно на
    `complete`; новый забег начинается в `collect`;
  - `classic` — завершение один раз в шаге смерти игрока (`death` сигнал
    даёт массу на момент смерти), новый забег начинается после респавна;
  - завершение по `pagehide`/`destroy()` фиксирует текущий активный забег
    (счётчики/рекорды/кампания/статистика) и делает flush; повторно тот же
    `runId` не начисляется.
- `session.onChange(data, reason)`: при `reason === 'coin'` обновляются
  только счётчики монет HUD/гаража (`GarageOverlay.setCoins` — без
  перестройки DOM), при `commit`/`run` — полный `setData` оверлеев.

## Пример

```ts
import {
  loadSave, persistSave, SaveSession, createDefaultSave, recordRun, creatorStats,
} from '../save';

const save = createDefaultSave();
const next = recordRun(save, {
  runId: 'run-1',
  mode: 'classic',
  score: 900,
  mass: 520,
  kills: 2,
  bosses: 0,
  crystals: 12,
  campaignLevel: 0,
  campaignComplete: false,
  coinsEarned: 0,
});
console.log(next.best.classicMass, next.stats.runs, creatorStats(next).skinsUnlocked);
```

## Тесты этапа 5А

- `tests/save/storage.test.ts` (11): дефолт v2, roundtrip, `null`/битый JSON/
  не-объект, неверные типы, клампы (включая `stats`), неизвестные скины,
  v0→v2, отсутствие версии, явная миграция v1→v2, каноническая сериализация v2.
- `tests/save/local-store.test.ts` (7): работа без `localStorage`, node-окружение,
  roundtrip по ключу `snake-arena-save-v1`, миграция v1→v2 из хранилища,
  битые данные, `SecurityError`/`QuotaExceeded`, `clearSave`.
- `tests/save/layers.test.ts` (4): `localStorage` только в `local-store.ts`,
  `src/game` не импортирует UI, `src/save` не импортирует UI, состав гаража.
- `tests/save/settings.test.ts` (8): чистые операции настроек, клампы,
  `controlMode` default/миграция/кламп/roundtrip (3 новых теста 5Б).
- `tests/save/skins.test.ts` (7): 11 скинов, цены, покупка, выбор, еда.
- `tests/save/progress.test.ts` (7): `recordRun` для classic/treasure/campaign,
  рекорды/статистика/монеты, идемпотентность того же `runId` (включая
  serialize→parse/reload), новый `runId` увеличивает, клампы, `creatorStats`.
- `tests/save/session.test.ts` (7): сигнал `coin` → +1, троттлинг ≤2 записей/с,
  `tick`/`flush`/видимость, накопление сигналов забега, завершение один раз,
  reload без повторного начисления, `commit` покупки.

Итого слой сохранений: **51 тест** в 7 файлах (48 после 5А + 3 новых 5Б).

## Этап 7А — `settings.showFps` (v2-совместимо)

- `SaveSettings.showFps: boolean` (по умолчанию `false`): тумблер отладочного
  FPS-счётчика в HUD. Поле добавлено в схему v2 без смены `SAVE_VERSION` и
  ключа хранилища; старые v0/v1/v2 без поля получают `false`.
- `parseSave` читает `settings.showFps`; для совместимости с будущей v3
  допускается также `settings.debugHud` (используется, если `showFps` не
  задан). Неверные типы → `false`.
- Чистая операция `setShowFps(data, enabled)` (клон без мутации входа) в
  `src/save/settings.ts`; реэкспорт из `src/save/index.ts`.
- UI: тумблер «FPS-счётчик» в `PauseOverlay` (`.pause-fps-button`,
  `onSetShowFps`) и в `SettingsOverlay` (`settings-show-fps`, `onSetShowFps`);
  `Renderer.setShowFps()` рисует счётчик только при включении, по умолчанию
  скрыт. В v3 этапа 7В поле переедет в общий `debugHud`.

## Этап 7Б — схема v3 и миграция v0/v1/v2 → v3

`SAVE_VERSION = 3` (ключ хранилища по-прежнему `snake-arena-save-v1`).
Модули `src/save/*` остаются чистыми (кроме `local-store.ts`). Старые
сохранения читаются тем же `parseSave()` и мигрируют цепочкой
`migrateV0ToV1 → migrateV1ToV2 → migrateV2ToV3` с сохранением монет,
скинов, еды, апгрейдов, рекордов `best.*`, кампании (`campaign.level`,
`campaign.complete`, открытые уровни) и настроек. Битый JSON, не-объект и
неизвестная версия (например `4` или `"3"`) → `createDefaultSave()`.

### Новые поля v3

| Поле | Тип | Дефолт | Смысл |
| --- | --- | --- | --- |
| `trophies` | number | `0` | Кубки (0..1e9, не ниже 0) |
| `xp` | number | `0` | Накопленный XP Пилота (0..1e9) |
| `pilotLevel` | number | `1` | Уровень Пилота 1..50; нормализуется из `xp` (`pilotLevelForXp`) |
| `stageStars` | number[6] | `[0,0,0,0,0,0]` | Звёзды 6 уровней Кампании, каждая 0..3 |
| `claimedStarChests` | number[] | `[]` | Забранные звёздные сундуки — подмножество `[6,12,16]`, уникально, по возрастанию |
| `claimedTrophyRewards` | number[] | `[]` | Забранные награды Дороги Кубков — подмножество `[100,250,450,700,1000,1500]` |
| `inventory` | `{ items: Record<string, number> }` | `{ items: {} }` | 7В: ключ `item:rarity:level` → количество копий (целое 0..1e9, ключ ≤48 символов, ≤512 записей, нулевые отбрасываются) |
| `equipped` | `{ slots: Record<string, string> }` | `{ slots: {} }` | 7В: слот `weapon\|armor\|tail\|core` → ключ `item:rarity:level` (ключ ≤32, значение ≤64, ≤16 записей; валидирует `resolveEquipment`) |
| `chestPity` | number | `0` | 7В: счётчик pity Золотого сундука 0..4 (5-й золотой гарантирует Эпик/Легенду и сбрасывает в 0) |
| `unlockedCompanions` | string[] | `[]` | Открытые спутники (только известные id, без дублей) |
| `activeCompanion` | string | `''` | Активный спутник; пустая строка или id из `unlockedCompanions` |
| `debugHud` | boolean | `false` | Отладочный HUD, перенесён из `settings.showFps` (7А) |
| `medals` | string[] | `[]` | Минимальные медали/достижения (id, без дублей, ≤64) |
| `chests` | `{ common: number; golden: number }` | `{ common: 0, golden: 0 }` | Токены сундуков (Обычный/Золотой) для уровней Пилота и наград; открываются `openChestToken` (7В) |

`settings.showFps` остаётся в схеме v3 как **синхронное зеркало**
`debugHud` для обратной совместимости с UI/тестами 7А: при нормализации,
`cloneSave` и `serializeSave` оба поля равны; `setDebugHud(data, enabled)`
(и его синоним `setShowFps`) выставляют оба. При миграции v2 приоритет:
`debugHud` (top-level) → `settings.showFps` → `settings.debugHud` → `false`.

`cloneSave` копирует все новые массивы/объекты глубоко (без общих ссылок).
`serializeSave` пишет `version: 3` и канонический порядок полей.
`createDefaultSave()` даёт: `trophies: 0`, `xp: 0`, `pilotLevel: 1`,
`stageStars: [0,0,0,0,0,0]`, `claimedStarChests: []`,
`claimedTrophyRewards: []`, `inventory: { items: {} }`,
`equipped: { slots: {} }`, `chestPity: 0`, `unlockedCompanions: []`,
`activeCompanion: ''`, `debugHud: false`, `medals: []`,
`chests: { common: 0, golden: 0 }`.

### `recordRun` v3 (обратно совместимо с 5А)

`RunSummary` дополнен опциональными полями 7Б:

```ts
interface RunSummary {
  // ... поля 5А без изменений ...
  rank?: number;                 // место в конце забега
  timePlayed?: number;           // секунды (aliveTime)
  top5Reached?: boolean;         // Топ-5 после ≥30 с
  kingReached?: boolean;         // #1 после ≥30 с
  lootCoins?: number;            // монеты из сигналов coin (бонус Пилота)
  xp?: number;                   // XP забега; иначе runXpFor(crystals,kills,bosses,distance)
  distance?: number;             // px для базового XP
  contracts?: number;
  contractCoins?: number;
  contractTrophies?: number;
  contractXp?: number;
  campaignLevelIndex?: number;   // уровень 1..6, на котором победа
  livesLeft?: number;
  levelTime?: number;
  stageStars?: number;           // 0..3
}
```

Порядок начисления (всё в одной чистой операции, вход не мутируется):

1. **Идемпотентность:** `runId === ''` или `runId === data.lastRunId` →
   копия без изменений (кубки/XP/звёзды/спутники/сундуки не дублируются).
2. **Монеты:** `mult = pilotCoinMultiplier(pilotLevelForXp(data.xp))` (уровень
   **до** забега); `coins = min(1e9, coins + floor((coinsEarned +
   contractCoins) × mult) + floor(lootCoins × (mult − 1)))`; при множителе 1
   поведение 5А сохраняется.
3. **Статистика и рекорды** `stats.*`, `best.*` — как в 5А.
4. **Кампания:** `campaign.level = max(текущий, campaignLevel, complete ? 6 :
   0)`, `campaign.complete ||= campaignComplete`, `best.campaignLevel` — как
   в 5А; при `mode: 'campaign'` и `stageStars > 0` для
   `campaignLevelIndex` 1..6: `stageStars[idx−1] = max(текущее, stars)`,
   открывается спутник за босса этого уровня, затем открываются спутники за
   сумму звёзд (6★/16★).
5. **Кубки:** `contractTrophies + trophyDeltaForRun({mode, timePlayed, rank,
   top5Reached, kingReached})`, кламп ≥0 (см. `docs/progression-api.md`).
6. **XP Пилота:** `baseXp = summary.xp ?? runXpFor({crystals, kills, bosses,
   distance})`, `total = baseXp + contractXp`; начисление через
   `grantXpInPlace`: `+25` монет за каждый новый уровень, `+1` Обычный
   сундук за каждый пересечённый уровень, кратный 5.
7. **Медали:** минимальный набор id (см. `docs/progression-api.md`).
8. `lastRunId = runId`.

### Награды и спутники: чистые операции (`src/save/progression.ts`)

- `applyXpGain(data, gain)`, `claimStarChest(data, threshold)`,
  `claimTrophyReward(data, threshold)`, `unlockCompanion(data, id)`,
  `selectCompanion(data, id)`, `menuHeaderSummary(data)`,
  `pilotBonusPercent(data)`, `runXpFromStats(input)`, `stageStarsFor(...)`,
  `trophiesAfterDelta(current, delta)`, `starChestDefinitions()` — все
  возвращают новый `SaveData` (или `null` при отказе/недоступности), вход не
  мутируется; забранные пороги хранятся в `claimedStarChests` /
  `claimedTrophyRewards` (повторный вызов → `null`).
- `SaveSession.finishRun` пробрасывает новые поля `RunFinishInput` в
  `recordRun` и добавляет `lootCoins = run.coins`; `FinishRunInput` получил
  те же опциональные поля 7Б. `commit(next)` используется для покупок,
  выбора спутника и получения наград; в `app.ts` `onChange` обновляет все
  оверлеи и HUD прогресса.

### Тесты v3

- `tests/save/storage.test.ts` (12): дефолт v3, roundtrip, битый JSON,
  неверные типы, клампы новых полей, неизвестные спутники, миграции
  v0/v1/v2 → v3, каноническая сериализация.
- `tests/save/save-v3-migration.test.ts` (7): цепочка миграций, v2 с
  кампанией, `debugHud`/`showFps`, битые строки, нормализация
  `stageStars/claimed/inventory/equipped/chests`, глубокая копия,
  roundtrip.
- `tests/save/progression-save.test.ts` (15): кубки, XP/Пилот, звёзды,
  спутники, звёздные сундуки, Дорога Кубков, `menuHeaderSummary`,
  идемпотентность `recordRun` и `SaveSession.finishRun`.
- `tests/save/fps-toggle.test.ts`, `tests/save/local-store.test.ts`,
  `tests/save/progress.test.ts`, `tests/save/session.test.ts` осмысленно
  обновлены под v3 и бонус Пилота (существующие проверки не ослаблены).


## Этап 7В — активный инвентарь, экипировка и Квантовые сундуки

Схема v3 не менялась (`SAVE_VERSION = 3`, ключ `snake-arena-save-v1`); поля
`inventory`, `equipped`, `chestPity`, `chests` переведены из заготовок в
рабочий формат (`docs/equipment-api.md`):

- `inventory.items`: ключ **`<itemId>:<rarity>:<level>`** (например,
  `plasma-fangs:rare:2`, `titan-aegis:legendary:1`) → число копий (целое
  1..1e9). Всего 12 предметов × 4 редкости × 5 уровней = до 240 ключей;
  лимит `normalizeInventory` поднят с 128 до **512** записей, ключ ≤48
  символов (новые ключи ≤27). Нулевые/дробные значения нормализуются как
  раньше.
- `equipped.slots`: `weapon | armor | tail | core` → канонический ключ
  варианта. `resolveEquipment(inventory.items, equipped.slots)` надевает
  предмет только при каноническом ключе, совпадении слота и количестве > 0.
  Старые v3-заготовки с произвольными ключами (`nose-plasma-fangs`,
  `core-greed`) и ключами-«мусором» сохраняются в JSON без потери, но
  экипировкой игнорируются (слот пуст).
- `chestPity`: 0..4; каждый Золотой сундук увеличивает счётчик; при значении
  4 (5-й золотой) выпадает гарантированный Эпик/Легенда и счётчик
  сбрасывается в 0. Обычный сундук счётчик не меняет.
- `chests.common/golden`: токены открываются `openChestToken(data, kind, rng)`
  (без списания монет); покупка `buyChest(data, kind, rng)` списывает
  `CHEST_PRICES` (Обычный 120, Золотой 320) и токены не расходует.
- `unlockedCompanions` может пополняться из сундуков (`CHEST_COMPANION_CHANCE`:
  8% Обычный / 20% Золотой, если есть закрытые спутники).
- Награды 16★ и 1500 Кубков добавляют `titan-aegis:legendary:1` и
  `supernova-reactor:legendary:1` через `grantRewardInPlace` (`RewardBundle.items`).
- Миграция `v0/v1/v2 → v3` и `normalizeRecord` не менялись; битый JSON —
  дефолты; `cloneSave` глубоко копирует `inventory.items` и `equipped.slots`.
- Чистые операции слоя (`src/save/equipment.ts`, реэкспорт из `src/save/index.ts`):
  `equipmentLoadoutFromSave`, `equipItem`, `unequipSlot`, `upgradeItem`
  (цены 60/120/220/360, обновляет `equipped`), `mergeItems` / `canMergeItems`
  (3→1, уровень сохраняется, Легенда не сливается), `itemLevelUpPrice`,
  `buyChest`, `openChestToken`, `addItemInPlace`, `equippedSlotCount`.
  Все функции чистые (вход не мутируется; при отказе `null`), случайность —
  только через `Rng`.

Тесты: `tests/save/equipment-save.test.ts` (9) — экипировка, прокачка,
слияние с `equipped`, покупка/токены сундуков, `chest_pity`, реликвии 16★/1500,
v3-заготовки и миграция v2→v3, битый JSON; `tests/save/storage.test.ts` и
`tests/save/save-v3-migration.test.ts` не ослаблены.
