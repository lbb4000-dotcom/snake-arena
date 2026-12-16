/** Публичный API слоя сохранений этапа 7Б (схема v3). */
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
  MAX_CHEST_PITY,
  MAX_STAGE_STARS,
  MAX_UPGRADE_LEVEL,
  QUALITY_SETTINGS,
  STAGE_STARS_COUNT,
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
  SaveChests,
  SaveData,
  SaveEquipped,
  SaveInventory,
  SaveSettings,
  SaveStats,
  UpgradeId,
  UpgradeLevels,
} from './schema';
export {
  BASE_UNLOCKED_SKINS,
  createDefaultSave,
  createEmptyChests,
  createEmptyEquipped,
  createEmptyInventory,
  createEmptyStageStars,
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
export {
  setControlMode,
  setDebugHud,
  setMute,
  setQuality,
  setShowFps,
  setVibration,
  setVolume,
} from './settings';
export { creatorStats, recordRun } from './progress';
export type { CreatorStats, RunSummary, RunSummaryMode } from './progress';
export { PERSIST_INTERVAL_MS, SaveSession } from './session';
export type { RunFinishInput, SaveChangeReason, SaveSessionOptions } from './session';
export { buildRunProgressExtras } from './run-progress';
export type { CampaignLevelSummaryInput, RunProgressExtras } from './run-progress';
export {
  applyXpGain,
  canClaimStarChest,
  canClaimTrophyReward,
  claimStarChest,
  claimTrophyReward,
  grantRewardInPlace,
  grantXpInPlace,
  menuHeaderSummary,
  pilotBonusPercent,
  runXpFromStats,
  selectCompanion,
  stageStarsFor,
  starChestDefinitions,
  trophiesAfterDelta,
  unlockCompanion,
  unlockCompanionForBossInPlace,
  unlockCompanionsForStarsInPlace,
} from './progression';
export type { MenuHeaderSummary } from './progression';
export {
  MAX_INVENTORY_KEYS_PER_SAVE,
  addItemInPlace,
  buyChest,
  canMergeItems,
  clampedRarity,
  emptyEquipmentLoadout,
  equipItem,
  equipmentLoadoutFromSave,
  equippedSlotCount,
  itemLevelUpPrice,
  mergeItems,
  openChestToken,
  unequipSlot,
  upgradeItem,
} from './equipment';
export type { ChestOpenOutcome, ChestOpenResult } from './equipment';
