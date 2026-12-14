/** Публичный API слоя сохранений этапа 4C1. */
export {
  DEFAULT_FOOD_SET,
  DEFAULT_QUALITY,
  FOOD_SET_IDS,
  MAX_UPGRADE_LEVEL,
  QUALITY_SETTINGS,
  SAVE_STORAGE_KEY,
  SAVE_VERSION,
  UPGRADE_IDS,
  isFoodSetId,
  isQualitySetting,
  isUpgradeId,
} from './schema';
export type {
  FoodSetId,
  QualitySetting,
  SaveBest,
  SaveCampaign,
  SaveData,
  SaveSettings,
  UpgradeId,
  UpgradeLevels,
} from './schema';
export { BASE_UNLOCKED_SKINS, createDefaultSave, createEmptyUpgrades } from './defaults';
export { cloneSave, knownSkinIds, parseSave, serializeSave, upgradeIds } from './storage';
export { STORAGE_KEY, clearSave, hasLocalStorage, loadSave, persistSave } from './local-store';
export type { StorageLike } from './local-store';
export {
  FREE_SKINS,
  SKIN_PRICE_BY_RANK,
  canUnlockSkin,
  garageSkinIds,
  isFreeSkin,
  isKnownSkin,
  isSkinUnlocked,
  selectSkin,
  skinPrice,
  unlockSkin,
} from './skins';
export { foodSetIds, selectFood } from './food';
export { setMute, setQuality, setVibration, setVolume } from './settings';
