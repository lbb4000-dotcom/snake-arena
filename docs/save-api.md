# Save API этапа 4C1 — схема, миграции и localStorage

Слой сохранений хранит монеты, открытые скины, апгрейды гаража, рекорды,
настройки и прогресс кампании. Все модули, кроме `local-store.ts`, чистые:
без DOM, `window`, `localStorage` и системных часов.

## Файлы

| Файл | Назначение |
| --- | --- |
| `src/save/schema.ts` | Типы `SaveData`, `UpgradeId`, `FoodSetId`, `QualitySetting`; версия 1, ключ `snake-arena-save-v1`, `UPGRADE_IDS`, `MAX_UPGRADE_LEVEL = 5` |
| `src/save/defaults.ts` | `createDefaultSave()`, `createEmptyUpgrades()`, `BASE_UNLOCKED_SKINS` |
| `src/save/storage.ts` | `parseSave`, `serializeSave`, `cloneSave`, `knownSkinIds`, `upgradeIds` |
| `src/save/local-store.ts` | `loadSave`, `persistSave`, `clearSave`, `hasLocalStorage`; единственное место с `window.localStorage` |
| `src/save/skins.ts` | Цены скинов по рангам, `unlockSkin`, `selectSkin`, `canUnlockSkin` |
| `src/save/food.ts` | `selectFood`, `foodSetIds` |
| `src/save/settings.ts` | 4C2: `setMute`, `setVolume`, `setVibration`, `setQuality` (чистые, без мутации входа) |
| `src/save/index.ts` | Публичный реэкспорт |

## Схема `SaveData` (версия 1)

```ts
interface SaveData {
  version: 1;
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
    classicMass: number;         // 0..1e9
    blitzScore: number;          // 0..1e9, целое
    campaignLevel: number;       // 0..6, целое
  };
  settings: {
    quality: 'auto' | 'econom' | 'ultra';
    mute: boolean;
    volume: number;              // 0..1
    vibration: boolean;
  };
  campaign: {
    level: number;               // 1..6
    complete: boolean;
  };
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
| `settings` | `{ quality: 'auto', mute: false, volume: 0.8, vibration: true }` |
| `campaign` | `{ level: 1, complete: false }` |
| `updatedAt` | `0` |

`legend-artem` («Огненный Всадник», Artem Edition) открыт со старта как
фирменный скин; `common-emerald` — базовый.

## Разбор и сериализация

```ts
parseSave(raw: string | null): SaveData
serializeSave(data: SaveData): string
```

Правила `parseSave`:

1. `null`, пустая строка, битый JSON, `[]`, число, строка → `createDefaultSave()`.
2. Объект с `version: 1` нормализуется по полям.
3. `version: 0` или отсутствие `version` → миграция v0 → v1: совместимые поля
   (`coins`, `unlockedSkins`, `selectedSkin`, `selectedFood`) переносятся,
   отсутствующие заполняются дефолтами.
4. Любая другая версия (например, `2` или строка `"1"`) → безопасные дефолты.
5. Неизвестные скины отбрасываются; `common-emerald` и `legend-artem`
   добавляются всегда; порядок — сначала базовые, затем остальные в порядке
   входного массива.
6. `selectedSkin` принимается только если он есть в `unlockedSkins`, иначе
   `common-emerald`.
7. Числа клампятся: монеты и рекорды `0..1e9`, апгрейды `0..5` (дробная часть
   отбрасывается), громкость `0..1`, уровень кампании `1..6`,
   `best.campaignLevel` `0..6`, `updatedAt` `0..8.64e15`.
8. Неверные типы (`coins: "500"`, `upgrades: "max"`, `volume: "loud"`)
   заменяются дефолтами соответствующих полей; неизвестные поля игнорируются.

`serializeSave` всегда пишет `version: 1`, канонический порядок полей и
нормализованные значения. Roundtrip `parseSave(serializeSave(save))` равен
входному `save`, если он уже нормализован.

## localStorage-адаптер

```ts
const STORAGE_KEY = 'snake-arena-save-v1';
loadSave(storage?: StorageLike | null): SaveData
persistSave(data: SaveData, storage?: StorageLike | null): boolean
clearSave(storage?: StorageLike | null): boolean
hasLocalStorage(): StorageLike | null
```

- `window.localStorage` читается только здесь и только через `try/catch`.
- В node/SSR (`typeof window === 'undefined'`), приватном режиме и при
  `SecurityError` чтение возвращает дефолт, запись/удаление — `false`;
  приложение не падает.
- Адаптер принимает `StorageLike` (`getItem`/`setItem`/`removeItem`), поэтому
  тесты используют in-memory хранилище.

## Пример

```ts
import { loadSave, persistSave, parseSave, serializeSave, createDefaultSave } from '../save';

const save = loadSave();
save.coins += 100;
persistSave(save);

const fallback = parseSave('{broken'); // createDefaultSave()
const raw = serializeSave(fallback);    // version: 1
```

## Тесты

`tests/save/storage.test.ts` (10): дефолт, roundtrip, `null`, пустая строка,
битый JSON, не-объект, будущая версия, неверные типы, клампы, отбрасывание
неизвестных скинов, миграция v0 → v1, отсутствие `version`.

`tests/save/local-store.test.ts` (6): работа без `localStorage`, node-окружение,
roundtrip по ключу, битые данные, исключения `SecurityError`/`QuotaExceeded`,
`clearSave`.

`tests/save/layers.test.ts` (4): `localStorage` только в `local-store.ts`,
`src/game` не импортирует UI, `src/save` не импортирует UI, состав гаража.

`tests/save/settings.test.ts` (5, этап 4C2): `setMute`/`setVolume`/
`setVibration`/`setQuality` не мутируют вход, клампят громкость 0..1,
игнорируют неизвестный пресет и сохраняют остальные поля.

Экран настроек 4C2 применяет эти операции через `persistSave`; громкость
клампится, mute/вибрация/качество/еда сразу влияют на аудио, вибро,
Auto-FPS и мир (см. `docs/audio-api.md`).
