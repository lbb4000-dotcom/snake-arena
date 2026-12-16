/**
 * Значения сохранения по умолчанию. Два скина открыты со старта:
 * `common-emerald` (базовый) и `legend-artem` («Огненный Всадник»,
 * фирменный скин проекта). Монеты на старте не начисляются.
 */
import { ARTEM_SKIN_ID, DEFAULT_SKIN_ID } from '../game/skins';
import { DEFAULT_CONTROL_MODE, DEFAULT_FOOD_SET, DEFAULT_QUALITY, SAVE_VERSION } from './schema';
import type { SaveData, SaveStats, UpgradeLevels } from './schema';

export const BASE_UNLOCKED_SKINS: readonly string[] = [DEFAULT_SKIN_ID, ARTEM_SKIN_ID];

export function createEmptyUpgrades(): UpgradeLevels {
  return { startLength: 0, speed: 0, magnet: 0, effects: 0 };
}

export function createEmptyStats(): SaveStats {
  return { kills: 0, bosses: 0, maxLength: 0, crystals: 0, runs: 0 };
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
  };
}
