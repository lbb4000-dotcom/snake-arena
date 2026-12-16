/** Публичный API слоя сохранений этапа 5А (схема v2). */
export {
  CAMPAIGN_MAX_LEVEL,
  CONTROL_MODES,
  DEFAULT_CONTROL_MODE,
  DEFAULT_FOOD_SET,
  DEFAULT_QUALITY,
  FOOD_SET_IDS,
  MAX_COINS,
  MAX_STAT_VALUE,
  MAX_TIMESTAMP,
  MAX_UPGRADE_LEVEL,
  QUALITY_SETTINGS,
  RUN_MODES,
  SAVE_STORAGE_KEY,
  SAVE_VERSION,
  UPGRADE_IDS,
  isControlMode,
  isFoodSetId,
  isQualitySetting,
  isRunMode,
  isUpgradeId,
} from './schema';
export type {
  ControlMode,
  FoodSetId,
  QualitySetting,
  RunMode,
  SaveBest,
  SaveCampaign,
  SaveData,
  SaveSettings,
  SaveStats,
  UpgradeId,
  UpgradeLevels,
} from './schema';
export {
  BASE_UNLOCKED_SKINS,
  createDefaultSave,
  createEmptyStats,
  createEmptyUpgrades,
} from './defaults';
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
export { setControlMode, setMute, setQuality, setShowFps, setVibration, setVolume } from './settings';
export { creatorStats, recordRun } from './progress';
export type { CreatorStats, RunSummary, RunSummaryMode } from './progress';
export { PERSIST_INTERVAL_MS, SaveSession } from './session';
export type { RunFinishInput, SaveChangeReason, SaveSessionOptions } from './session';
