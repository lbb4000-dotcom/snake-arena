/**
 * Сериализация и защищённый разбор сохранения. Чистый модуль: не трогает
 * `localStorage`, DOM и системные часы. Битый JSON, не-объект, чужая версия
 * и неверные типы полей дают безопасные дефолты; известные поля нормализуются
 * (клампы, отбрасывание неизвестных скинов/спутников).
 *
 * Миграция — цепочкой v0 → v1 → v2 → v3: старые сохранения сохраняют монеты,
 * скины, еду, апгрейды, рекорды, кампанию и настройки; `settings.showFps`
 * 7А переносится в `debugHud` (и остаётся синхронным зеркалом для v2-UI).
 */
import { SKINS, DEFAULT_SKIN_ID } from '../game/skins';
import {
  STAR_CHEST_THRESHOLDS,
  TROPHY_ROAD_MILESTONES,
  clampTrophies,
  clampXp,
  pilotLevelForXp,
} from '../game/progression';
import { COMPANION_DEFINITIONS } from '../game/companions';
import {
  BASE_UNLOCKED_SKINS,
  createDefaultSave,
  createEmptyChests,
  createEmptyEquipped,
  createEmptyInventory,
  createEmptyStageStars,
  createEmptyStats,
} from './defaults';
import {
  CAMPAIGN_MAX_LEVEL,
  DEFAULT_CONTROL_MODE,
  DEFAULT_FOOD_SET,
  DEFAULT_QUALITY,
  MAX_CHEST_PITY,
  MAX_COINS,
  MAX_STAGE_STARS,
  MAX_STAT_VALUE,
  MAX_TIMESTAMP,
  MAX_UPGRADE_LEVEL,
  SAVE_VERSION,
  STAGE_STARS_COUNT,
  UPGRADE_IDS,
  isControlMode,
  isFoodSetId,
  isQualitySetting,
} from './schema';
import type {
  SaveChests,
  SaveData,
  SaveEquipped,
  SaveInventory,
  SaveStats,
  UpgradeId,
  UpgradeLevels,
} from './schema';

const MAX_BEST = 1_000_000_000;
const MAX_RUN_ID_LENGTH = 128;
const MAX_MEDALS = 64;
const MAX_MEDAL_LENGTH = 64;
const MAX_INVENTORY_KEYS = 128;
const MAX_INVENTORY_KEY_LENGTH = 48;
const MAX_EQUIPPED_KEYS = 16;
const MAX_EQUIPPED_KEY_LENGTH = 32;
const MAX_EQUIPPED_VALUE_LENGTH = 64;

const SKIN_IDS: ReadonlySet<string> = new Set<string>(SKINS.map((skin) => skin.id));
const COMPANION_IDS: ReadonlySet<string> = new Set<string>(
  COMPANION_DEFINITIONS.map((definition) => definition.id),
);
const STAR_CHEST_SET: ReadonlySet<number> = new Set<number>(STAR_CHEST_THRESHOLDS);
const TROPHY_ROAD_SET: ReadonlySet<number> = new Set<number>(
  TROPHY_ROAD_MILESTONES.map((milestone) => milestone.threshold),
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const raw = numberOr(value, fallback);
  return Math.min(max, Math.max(min, raw));
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  return Math.trunc(clampNumber(value, min, max, fallback));
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizeUnlocked(raw: unknown): string[] {
  const result: string[] = [];
  const present = new Set<string>();
  const add = (id: string): void => {
    if (!SKIN_IDS.has(id) || present.has(id)) return;
    present.add(id);
    result.push(id);
  };
  for (let i = 0; i < BASE_UNLOCKED_SKINS.length; i++) add(BASE_UNLOCKED_SKINS[i] as string);
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) {
      const id = raw[i];
      if (typeof id === 'string') add(id);
    }
  }
  return result;
}

function normalizeUpgrades(raw: unknown): UpgradeLevels {
  const source: Record<string, unknown> = isRecord(raw) ? raw : {};
  return {
    startLength: clampInt(source.startLength, 0, MAX_UPGRADE_LEVEL, 0),
    speed: clampInt(source.speed, 0, MAX_UPGRADE_LEVEL, 0),
    magnet: clampInt(source.magnet, 0, MAX_UPGRADE_LEVEL, 0),
    effects: clampInt(source.effects, 0, MAX_UPGRADE_LEVEL, 0),
  };
}

function normalizeBest(raw: unknown): SaveData['best'] {
  const source: Record<string, unknown> = isRecord(raw) ? raw : {};
  return {
    classicMass: clampNumber(source.classicMass, 0, MAX_BEST, 0),
    blitzScore: clampInt(source.blitzScore, 0, MAX_BEST, 0),
    campaignLevel: clampInt(source.campaignLevel, 0, CAMPAIGN_MAX_LEVEL, 0),
  };
}

/** `debugHud` — приоритет у v3-поля, затем v2 `settings.showFps`, затем v1 `settings.debugHud`. */
function resolveDebugHud(source: Record<string, unknown>): boolean {
  if (typeof source.debugHud === 'boolean') return source.debugHud;
  const settings = isRecord(source.settings) ? source.settings : {};
  if (typeof settings.showFps === 'boolean') return settings.showFps;
  return boolOr(settings.debugHud, false);
}

function normalizeSettings(raw: unknown, debugHud: boolean): SaveData['settings'] {
  const source: Record<string, unknown> = isRecord(raw) ? raw : {};
  const quality = isQualitySetting(source.quality) ? source.quality : DEFAULT_QUALITY;
  const controlMode = isControlMode(source.controlMode)
    ? source.controlMode
    : DEFAULT_CONTROL_MODE;
  return {
    quality,
    mute: boolOr(source.mute, false),
    volume: clampNumber(source.volume, 0, 1, 0.8),
    vibration: boolOr(source.vibration, true),
    controlMode,
    // Зеркало debugHud для обратной совместимости с UI/тестами 7А.
    showFps: debugHud,
  };
}

function normalizeCampaign(raw: unknown): SaveData['campaign'] {
  const source: Record<string, unknown> = isRecord(raw) ? raw : {};
  return {
    level: clampInt(source.level, 1, CAMPAIGN_MAX_LEVEL, 1),
    complete: boolOr(source.complete, false),
  };
}

function normalizeStats(raw: unknown): SaveStats {
  if (!isRecord(raw)) return createEmptyStats();
  const source: Record<string, unknown> = raw;
  return {
    kills: clampInt(source.kills, 0, MAX_STAT_VALUE, 0),
    bosses: clampInt(source.bosses, 0, MAX_STAT_VALUE, 0),
    maxLength: clampNumber(source.maxLength, 0, MAX_STAT_VALUE, 0),
    crystals: clampInt(source.crystals, 0, MAX_STAT_VALUE, 0),
    runs: clampInt(source.runs, 0, MAX_STAT_VALUE, 0),
  };
}

function normalizeLastRunId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.length > MAX_RUN_ID_LENGTH ? raw.slice(0, MAX_RUN_ID_LENGTH) : raw;
}

function normalizeSelectedSkin(raw: unknown, unlocked: readonly string[]): string {
  if (typeof raw === 'string' && unlocked.includes(raw)) return raw;
  if (unlocked.includes(DEFAULT_SKIN_ID)) return DEFAULT_SKIN_ID;
  return (unlocked[0] as string | undefined) ?? DEFAULT_SKIN_ID;
}

function normalizeStageStars(raw: unknown): number[] {
  const result = createEmptyStageStars();
  if (!Array.isArray(raw)) return result;
  for (let i = 0; i < STAGE_STARS_COUNT; i++) {
    result[i] = clampInt(raw[i], 0, MAX_STAGE_STARS, 0);
  }
  return result;
}

function normalizeThresholds(raw: unknown, allowed: ReadonlySet<number>): number[] {
  if (!Array.isArray(raw)) return [];
  const result: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const value = raw[i];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const threshold = Math.trunc(value);
    if (!allowed.has(threshold) || result.includes(threshold)) continue;
    result.push(threshold);
  }
  result.sort((a, b) => a - b);
  return result;
}

function normalizeUnlockedCompanions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const result: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const id = raw[i];
    if (typeof id !== 'string' || !COMPANION_IDS.has(id) || result.includes(id)) continue;
    result.push(id);
  }
  return result;
}

function normalizeActiveCompanion(raw: unknown, unlocked: readonly string[]): string {
  if (typeof raw === 'string' && unlocked.includes(raw)) return raw;
  return '';
}

function normalizeInventory(raw: unknown): SaveInventory {
  const result = createEmptyInventory();
  if (!isRecord(raw)) return result;
  const source = isRecord(raw.items) ? raw.items : raw;
  let count = 0;
  const keys = Object.keys(source);
  for (let i = 0; i < keys.length && count < MAX_INVENTORY_KEYS; i++) {
    const key = keys[i] as string;
    const trimmed = key.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_INVENTORY_KEY_LENGTH) continue;
    const value = clampInt(source[key], 0, MAX_STAT_VALUE, 0);
    if (value <= 0) continue;
    result.items[trimmed] = value;
    count++;
  }
  return result;
}

function normalizeEquipped(raw: unknown): SaveEquipped {
  const result = createEmptyEquipped();
  if (!isRecord(raw)) return result;
  const source = isRecord(raw.slots) ? raw.slots : raw;
  let count = 0;
  const keys = Object.keys(source);
  for (let i = 0; i < keys.length && count < MAX_EQUIPPED_KEYS; i++) {
    const key = keys[i] as string;
    const value = source[key];
    const trimmedKey = key.trim();
    if (trimmedKey.length === 0 || trimmedKey.length > MAX_EQUIPPED_KEY_LENGTH) continue;
    if (typeof value !== 'string') continue;
    const trimmedValue = value.trim();
    if (trimmedValue.length === 0 || trimmedValue.length > MAX_EQUIPPED_VALUE_LENGTH) continue;
    result.slots[trimmedKey] = trimmedValue;
    count++;
  }
  return result;
}

function normalizeMedals(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const result: string[] = [];
  for (let i = 0; i < raw.length && result.length < MAX_MEDALS; i++) {
    const value = raw[i];
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_MEDAL_LENGTH) continue;
    if (!result.includes(trimmed)) result.push(trimmed);
  }
  return result;
}

function normalizeChests(raw: unknown): SaveChests {
  const source: Record<string, unknown> = isRecord(raw) ? raw : {};
  const result = createEmptyChests();
  result.common = clampInt(source.common, 0, MAX_STAT_VALUE, 0);
  result.golden = clampInt(source.golden, 0, MAX_STAT_VALUE, 0);
  return result;
}

/* --- Цепочка миграций v0 → v1 → v2 → v3 --- */

function migrateV0ToV1(raw: Record<string, unknown>): Record<string, unknown> {
  return {
    ...raw,
    version: 1,
  };
}

function migrateV1ToV2(raw: Record<string, unknown>): Record<string, unknown> {
  return {
    ...raw,
    version: 2,
    stats: raw.stats,
    lastRunId: raw.lastRunId,
  };
}

function migrateV2ToV3(raw: Record<string, unknown>): Record<string, unknown> {
  const settings = isRecord(raw.settings) ? raw.settings : {};
  const debugHud =
    typeof raw.debugHud === 'boolean'
      ? raw.debugHud
      : typeof settings.showFps === 'boolean'
        ? settings.showFps
        : boolOr(settings.debugHud, false);
  return {
    ...raw,
    version: 3,
    debugHud,
  };
}

/** Приводит сырой объект любой поддерживаемой версии к v3 цепочкой миграций. */
function migrateToV3(parsed: Record<string, unknown>): Record<string, unknown> | null {
  const version = parsed.version;
  if (version !== undefined && version !== 0 && version !== 1 && version !== 2 && version !== 3) {
    return null;
  }
  let current = parsed;
  if (version === undefined || version === 0) current = migrateV0ToV1(current);
  if (current.version === 1) current = migrateV1ToV2(current);
  if (current.version === 2) current = migrateV2ToV3(current);
  if (current.version !== 3) return null;
  return current;
}

function normalizeRecord(source: Record<string, unknown>): SaveData {
  const unlockedSkins = normalizeUnlocked(source.unlockedSkins);
  const debugHud = resolveDebugHud(source);
  const xp = clampXp(numberOr(source.xp, 0));
  const unlockedCompanions = normalizeUnlockedCompanions(source.unlockedCompanions);
  return {
    version: SAVE_VERSION,
    coins: clampInt(source.coins, 0, MAX_COINS, 0),
    unlockedSkins,
    selectedSkin: normalizeSelectedSkin(source.selectedSkin, unlockedSkins),
    selectedFood: isFoodSetId(source.selectedFood) ? source.selectedFood : DEFAULT_FOOD_SET,
    upgrades: normalizeUpgrades(source.upgrades),
    best: normalizeBest(source.best),
    settings: normalizeSettings(source.settings, debugHud),
    campaign: normalizeCampaign(source.campaign),
    stats: normalizeStats(source.stats),
    lastRunId: normalizeLastRunId(source.lastRunId),
    updatedAt: clampInt(source.updatedAt, 0, MAX_TIMESTAMP, 0),
    trophies: clampTrophies(numberOr(source.trophies, 0)),
    xp,
    pilotLevel: pilotLevelForXp(xp),
    stageStars: normalizeStageStars(source.stageStars),
    claimedStarChests: normalizeThresholds(source.claimedStarChests, STAR_CHEST_SET),
    claimedTrophyRewards: normalizeThresholds(source.claimedTrophyRewards, TROPHY_ROAD_SET),
    inventory: normalizeInventory(source.inventory),
    equipped: normalizeEquipped(source.equipped),
    chestPity: clampInt(source.chestPity, 0, MAX_CHEST_PITY, 0),
    unlockedCompanions,
    activeCompanion: normalizeActiveCompanion(source.activeCompanion, unlockedCompanions),
    debugHud,
    medals: normalizeMedals(source.medals),
    chests: normalizeChests(source.chests),
  };
}

/**
 * Разбор сырой строки сохранения. `null`, пустая строка, битый JSON,
 * не-объект и неизвестная версия → дефолты. Версии 0/1/2 (или отсутствие
 * версии) мигрируют цепочкой в версию 3; отсутствующие поля v3 получают
 * дефолты.
 */
export function parseSave(raw: string | null): SaveData {
  if (raw === null) return createDefaultSave();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return createDefaultSave();
  }
  if (!isRecord(parsed)) return createDefaultSave();
  const migrated = migrateToV3(parsed);
  if (migrated === null) return createDefaultSave();
  return normalizeRecord(migrated);
}

/** Каноническая сериализация: поля в порядке схемы, значения нормализованы. */
export function serializeSave(data: SaveData): string {
  const normalized = normalizeRecord(data as unknown as Record<string, unknown>);
  return JSON.stringify(normalized);
}

/** Глубокая копия сохранения (без общих ссылок на массивы и вложенные объекты). */
export function cloneSave(data: SaveData): SaveData {
  return {
    version: SAVE_VERSION,
    coins: data.coins,
    unlockedSkins: [...data.unlockedSkins],
    selectedSkin: data.selectedSkin,
    selectedFood: data.selectedFood,
    upgrades: { ...data.upgrades },
    best: { ...data.best },
    settings: { ...data.settings },
    campaign: { ...data.campaign },
    stats: { ...data.stats },
    lastRunId: data.lastRunId,
    updatedAt: data.updatedAt,
    trophies: data.trophies,
    xp: data.xp,
    pilotLevel: data.pilotLevel,
    stageStars: [...data.stageStars],
    claimedStarChests: [...data.claimedStarChests],
    claimedTrophyRewards: [...data.claimedTrophyRewards],
    inventory: { items: { ...data.inventory.items } },
    equipped: { slots: { ...data.equipped.slots } },
    chestPity: data.chestPity,
    unlockedCompanions: [...data.unlockedCompanions],
    activeCompanion: data.activeCompanion,
    debugHud: data.debugHud,
    medals: [...data.medals],
    chests: { ...data.chests },
  };
}

/** Список известных скинов (для UI и тестов). */
export function knownSkinIds(): readonly string[] {
  return SKINS.map((skin) => skin.id);
}

/** Идентификаторы апгрейдов в порядке схемы (для итерации без аллокаций). */
export function upgradeIds(): readonly UpgradeId[] {
  return UPGRADE_IDS;
}
