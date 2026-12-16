/**
 * Схема сохранения (версия 2, этап 5А). Модуль чистый: без DOM,
 * localStorage и системных часов. Все поля обязательны; нормализацию,
 * клампы и миграции выполняет `storage.ts`.
 */
export const SAVE_VERSION = 2;
export const SAVE_STORAGE_KEY = 'snake-arena-save-v1';

/** Максимальный уровень каждого апгрейда (5 уровней: 1..5). */
export const MAX_UPGRADE_LEVEL = 5;
/** Максимальные значения монет, рекордов, статистики и таймстампа. */
export const MAX_COINS = 1_000_000_000;
export const MAX_STAT_VALUE = 1_000_000_000;
export const MAX_TIMESTAMP = 8_640_000_000_000_000;
export const CAMPAIGN_MAX_LEVEL = 6;

export type UpgradeId = 'startLength' | 'speed' | 'magnet' | 'effects';

export const UPGRADE_IDS: readonly UpgradeId[] = ['startLength', 'speed', 'magnet', 'effects'];

export type UpgradeLevels = Readonly<Record<UpgradeId, number>>;

export type FoodSetId = 'crystals' | 'neon' | 'fruits';
export type QualitySetting = 'auto' | 'econom' | 'ultra';
export type ControlMode = 'joystick' | 'follow';

export interface SaveBest {
  /** Лучшая масса в classic, px. */
  classicMass: number;
  /** Лучший счёт в блиц-режиме (treasure). */
  blitzScore: number;
  /** Максимальный достигнутый уровень кампании, 0..6. */
  campaignLevel: number;
}

export interface SaveSettings {
  quality: QualitySetting;
  mute: boolean;
  /** Громкость 0..1. */
  volume: number;
  vibration: boolean;
  /** Режим сенсорного управления: плавающий джойстик или «тык и полёт». */
  controlMode: ControlMode;
  /**
   * Показ FPS-счётчика в HUD (этап 7А, по умолчанию скрыт). Совместимое
   * поле v2; в v3 этапа 7В переедет в общий `debugHud`.
   */
  showFps: boolean;
}

export interface SaveCampaign {
  level: number;
  complete: boolean;
}

/** Накопленная статистика забегов для вкладки «Создатель проекта». */
export interface SaveStats {
  /** Убийства игроком других змей. */
  kills: number;
  /** Побеждённые боссы. */
  bosses: number;
  /** Максимальная длина змеи игрока за забег, px. */
  maxLength: number;
  /** Собранные кристаллы (количество предметов). */
  crystals: number;
  /** Завершённые/учтённые забеги. */
  runs: number;
}

export interface SaveData {
  version: typeof SAVE_VERSION;
  coins: number;
  unlockedSkins: string[];
  selectedSkin: string;
  selectedFood: FoodSetId;
  upgrades: UpgradeLevels;
  best: SaveBest;
  settings: SaveSettings;
  campaign: SaveCampaign;
  stats: SaveStats;
  /** id последнего учтённого забега — защита от двойного начисления. */
  lastRunId: string;
  updatedAt: number;
}

export const DEFAULT_FOOD_SET: FoodSetId = 'crystals';
export const DEFAULT_QUALITY: QualitySetting = 'auto';
export const DEFAULT_CONTROL_MODE: ControlMode = 'joystick';
export const FOOD_SET_IDS: readonly FoodSetId[] = ['crystals', 'neon', 'fruits'];
export const QUALITY_SETTINGS: readonly QualitySetting[] = ['auto', 'econom', 'ultra'];
export const CONTROL_MODES: readonly ControlMode[] = ['joystick', 'follow'];
export type RunMode = 'classic' | 'treasure' | 'campaign';
export const RUN_MODES: readonly RunMode[] = ['classic', 'treasure', 'campaign'];

export function isFoodSetId(value: unknown): value is FoodSetId {
  return value === 'crystals' || value === 'neon' || value === 'fruits';
}

export function isQualitySetting(value: unknown): value is QualitySetting {
  return value === 'auto' || value === 'econom' || value === 'ultra';
}

export function isControlMode(value: unknown): value is ControlMode {
  return value === 'joystick' || value === 'follow';
}

export function isUpgradeId(value: unknown): value is UpgradeId {
  return value === 'startLength' || value === 'speed' || value === 'magnet' || value === 'effects';
}

export function isRunMode(value: unknown): value is RunMode {
  return value === 'classic' || value === 'treasure' || value === 'campaign';
}
