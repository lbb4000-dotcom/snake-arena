/**
 * Значения сохранения по умолчанию (v3, этап 7Б). Два скина открыты со
 * старта: `common-emerald` (базовый) и `legend-artem` («Огненный Всадник»,
 * фирменный скин проекта). Монеты на старте не начисляются. Пилот — Ур. 1,
 * звёзды Кампании — нули, спутников нет.
 */
import { ARTEM_SKIN_ID, DEFAULT_SKIN_ID } from '../game/skins';
import {
  DEFAULT_CONTROL_MODE,
  DEFAULT_FOOD_SET,
  DEFAULT_QUALITY,
  SAVE_VERSION,
  STAGE_STARS_COUNT,
} from './schema';
import type {
  SaveChests,
  SaveData,
  SaveEquipped,
  SaveInventory,
  SaveStats,
  UpgradeLevels,
} from './schema';

export const BASE_UNLOCKED_SKINS: readonly string[] = [DEFAULT_SKIN_ID, ARTEM_SKIN_ID];

export function createEmptyUpgrades(): UpgradeLevels {
  return { startLength: 0, speed: 0, magnet: 0, effects: 0 };
}

export function createEmptyStats(): SaveStats {
  return { kills: 0, bosses: 0, maxLength: 0, crystals: 0, runs: 0 };
}

export function createEmptyStageStars(): number[] {
  const stars: number[] = [];
  for (let i = 0; i < STAGE_STARS_COUNT; i++) stars.push(0);
  return stars;
}

export function createEmptyInventory(): SaveInventory {
  return { items: {} };
}

export function createEmptyEquipped(): SaveEquipped {
  return { slots: {} };
}

export function createEmptyChests(): SaveChests {
  return { common: 0, golden: 0 };
}

export function createDefaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    coins: 0,
    unlockedSkins: [...BASE_UNLOCKED_SKINS],
    selectedSkin: DEFAULT_SKIN_ID,
    selectedFood: DEFAULT_FOOD_SET,
    upgrades: createEmptyUpgrades(),
    best: { classicMass: 0, blitzScore: 0, campaignLevel: 0 },
    settings: {
      quality: DEFAULT_QUALITY,
      mute: false,
      volume: 0.8,
      vibration: true,
      controlMode: DEFAULT_CONTROL_MODE,
      showFps: false,
    },
    campaign: { level: 1, complete: false },
    stats: createEmptyStats(),
    lastRunId: '',
    updatedAt: 0,
    trophies: 0,
    xp: 0,
    pilotLevel: 1,
    stageStars: createEmptyStageStars(),
    claimedStarChests: [],
    claimedTrophyRewards: [],
    inventory: createEmptyInventory(),
    equipped: createEmptyEquipped(),
    chestPity: 0,
    unlockedCompanions: [],
    activeCompanion: '',
    debugHud: false,
    medals: [],
    chests: createEmptyChests(),
  };
}
