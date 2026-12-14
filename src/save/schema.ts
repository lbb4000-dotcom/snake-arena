/**
 * Схема сохранения этапа 4C1 (версия 1). Модуль чистый: без DOM,
 * localStorage и системных часов. Все поля обязательны; нормализацию,
 * клампы и миграции выполняет `storage.ts`.
 */

export const SAVE_VERSION = 1;
export const SAVE_STORAGE_KEY = 'snake-arena-save-v1';

/** Максимальный уровень каждого апгрейда (5 уровней: 1..5). */
export const MAX_UPGRADE_LEVEL = 5;

export type UpgradeId = 'startLength' | 'speed' | 'magnet' | 'effects';

export const UPGRADE_IDS: readonly UpgradeId[] = ['startLength', 'speed', 'magnet', 'effects'];

export type UpgradeLevels = Readonly<Record<UpgradeId, number>>;

export type FoodSetId = 'crystals' | 'neon' | 'fruits';
export type QualitySetting = 'auto' | 'econom' | 'ultra';

export interface SaveBest {
  /** Лучшая масса в classic, px. */
  classicMass: number;
  /** Лучший счёт в блиц-режиме. */
  blitzScore: number;
  /** Максимальный пройденный уровень кампании, 0..6. */
  campaignLevel: number;
}

export interface SaveSettings {
  quality: QualitySetting;
  mute: boolean;
  /** Громкость 0..1. */
  volume: number;
  vibration: boolean;
}

export interface SaveCampaign {
  level: number;
  complete: boolean;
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
  updatedAt: number;
}

export const DEFAULT_FOOD_SET: FoodSetId = 'crystals';
export const DEFAULT_QUALITY: QualitySetting = 'auto';
export const FOOD_SET_IDS: readonly FoodSetId[] = ['crystals', 'neon', 'fruits'];
export const QUALITY_SETTINGS: readonly QualitySetting[] = ['auto', 'econom', 'ultra'];

export function isFoodSetId(value: unknown): value is FoodSetId {
  return value === 'crystals' || value === 'neon' || value === 'fruits';
}

export function isQualitySetting(value: unknown): value is QualitySetting {
  return value === 'auto' || value === 'econom' || value === 'ultra';
}

export function isUpgradeId(value: unknown): value is UpgradeId {
  return value === 'startLength' || value === 'speed' || value === 'magnet' || value === 'effects';
}
