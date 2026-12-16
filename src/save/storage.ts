/**
 * Сериализация и защищённый разбор сохранения. Чистый модуль: не трогает
 * `localStorage`, DOM и системные часы. Битый JSON, не-объект, чужая версия
 * и неверные типы полей дают безопасные дефолты; известные поля нормализуются
 * (клампы, отбрасывание неизвестных скинов). Версии 0 и 1 мигрируют в
 * версию 2 с сохранением совместимых полей и безопасными дефолтами новых.
 */
import { SKINS, DEFAULT_SKIN_ID } from '../game/skins';
import { BASE_UNLOCKED_SKINS, createDefaultSave, createEmptyStats } from './defaults';
import {
  CAMPAIGN_MAX_LEVEL,
  DEFAULT_CONTROL_MODE,
  DEFAULT_FOOD_SET,
  DEFAULT_QUALITY,
  MAX_COINS,
  MAX_STAT_VALUE,
  MAX_TIMESTAMP,
  MAX_UPGRADE_LEVEL,
  SAVE_VERSION,
  UPGRADE_IDS,
  isControlMode,
  isFoodSetId,
  isQualitySetting,
} from './schema';
import type { SaveData, SaveStats, UpgradeId, UpgradeLevels } from './schema';

const MAX_BEST = 1_000_000_000;
const MAX_RUN_ID_LENGTH = 128;

const SKIN_IDS: ReadonlySet<string> = new Set<string>(SKINS.map((skin) => skin.id));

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

function normalizeSettings(raw: unknown): SaveData['settings'] {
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
    // Совместимость с будущим v3: допускаем также сырой флаг debugHud.
    showFps: boolOr(source.showFps, boolOr(source.debugHud, false)),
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

function normalizeRecord(source: Record<string, unknown>): SaveData {
  const unlockedSkins = normalizeUnlocked(source.unlockedSkins);
  return {
    version: SAVE_VERSION,
    coins: clampInt(source.coins, 0, MAX_COINS, 0),
    unlockedSkins,
    selectedSkin: normalizeSelectedSkin(source.selectedSkin, unlockedSkins),
    selectedFood: isFoodSetId(source.selectedFood) ? source.selectedFood : DEFAULT_FOOD_SET,
    upgrades: normalizeUpgrades(source.upgrades),
    best: normalizeBest(source.best),
    settings: normalizeSettings(source.settings),
    campaign: normalizeCampaign(source.campaign),
    stats: normalizeStats(source.stats),
    lastRunId: normalizeLastRunId(source.lastRunId),
    updatedAt: clampInt(source.updatedAt, 0, MAX_TIMESTAMP, 0),
  };
}

/**
 * Разбор сырой строки сохранения. `null`, пустая строка, битый JSON,
 * не-объект и неизвестная версия → дефолты. Версии 0/1 (или отсутствие
 * версии) мигрируют в версию 2; отсутствующие поля v2 получают дефолты.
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
  const version = parsed.version;
  if (version !== SAVE_VERSION && version !== 1 && version !== 0 && version !== undefined) {
    return createDefaultSave();
  }
  return normalizeRecord(parsed);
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
