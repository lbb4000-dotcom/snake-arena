/**
 * Чистые операции прогрессии этапа 7Б над `SaveData`: начисление XP и наград,
 * звёздные сундуки, Дорога Кубков, спутники и сводка для шапки меню.
 * Входные данные не мутируются; при отказе возвращается `null`.
 */
import {
  PILOT_MAX_LEVEL,
  PILOT_COIN_BONUS_PER_LEVEL,
  STAR_CHEST_REWARDS,
  TOTAL_MAX_STARS,
  applyTrophyDelta,
  clampPilotLevel,
  clampXp,
  pilotChestsForLevels,
  pilotCoinMultiplier,
  pilotLevelForXp,
  pilotLevelUpCoins,
  pilotXpProgress,
  pilotXpToNext,
  rankForTrophies,
  nextTrophyRank,
  starChestAt,
  totalStars,
  trophyRoadMilestoneAt,
  runXpFor,
  starsForCampaignResult,
} from '../game/progression';
import type { RewardBundle } from '../game/progression';
import { companionById, companionsForStars, companionForBossLevel } from '../game/companions';
import type { CompanionDefinition } from '../game/companions';
import { cloneSave } from './storage';
import { addItemInPlace } from './equipment';
import { MAX_COINS, MAX_STAT_VALUE } from './schema';
import type { SaveData } from './schema';

/** Добавляет XP и начисляет награды за новые уровни (+25 монет, сундук каждый 5-й). */
export function grantXpInPlace(next: SaveData, gain: number): number {
  const before = pilotLevelForXp(next.xp);
  if (Number.isFinite(gain) && gain > 0) {
    next.xp = clampXp(next.xp + Math.trunc(gain));
  }
  const after = pilotLevelForXp(next.xp);
  if (after > before) {
    next.coins = Math.min(MAX_COINS, next.coins + pilotLevelUpCoins(before, after));
    next.chests.common = Math.min(
      MAX_STAT_VALUE,
      next.chests.common + pilotChestsForLevels(before, after),
    );
  }
  next.pilotLevel = after;
  return after - before;
}

export function grantRewardInPlace(next: SaveData, reward: RewardBundle): void {
  next.coins = Math.min(MAX_COINS, next.coins + Math.max(0, Math.trunc(reward.coins)));
  next.chests.common = Math.min(
    MAX_STAT_VALUE,
    next.chests.common + Math.max(0, Math.trunc(reward.commonChests)),
  );
  next.chests.golden = Math.min(
    MAX_STAT_VALUE,
    next.chests.golden + Math.max(0, Math.trunc(reward.goldenChests)),
  );
  if (reward.items !== undefined) {
    for (let i = 0; i < reward.items.length; i++) {
      const grant = reward.items[i];
      if (grant === undefined) continue;
      addItemInPlace(next, grant.key, grant.count);
    }
  }
  grantXpInPlace(next, reward.xp);
}

/** Чистое начисление XP: уровень Пилота, +25 монет за уровень, сундук каждый 5-й. */
export function applyXpGain(data: SaveData, gain: number): SaveData {
  const next = cloneSave(data);
  grantXpInPlace(next, gain);
  return next;
}

function addUniqueCompanion(next: SaveData, id: string): void {
  if (next.unlockedCompanions.includes(id)) return;
  next.unlockedCompanions.push(id);
}

/** Открывает спутников, положенных за сумму звёзд (6★/16★). */
export function unlockCompanionsForStarsInPlace(next: SaveData): void {
  const unlocked = companionsForStars(totalStars(next.stageStars));
  for (let i = 0; i < unlocked.length; i++) {
    addUniqueCompanion(next, (unlocked[i] as CompanionDefinition).id);
  }
}

/** Открывает спутника за победу над боссом уровня 1..6 (внутренний helper). */
export function unlockCompanionForBossInPlace(next: SaveData, level: number): void {
  const def = companionForBossLevel(level);
  if (def !== null) addUniqueCompanion(next, def.id);
}

/** Ручное открытие спутника (сундуки 7В/награды): известный и ещё не открыт. */
export function unlockCompanion(data: SaveData, id: string): SaveData | null {
  if (companionById(id) === null || data.unlockedCompanions.includes(id)) return null;
  const next = cloneSave(data);
  next.unlockedCompanions.push(id);
  return next;
}

/** Выбор активного спутника: '' (без спутника) или открытый известный id. */
export function selectCompanion(data: SaveData, id: string): SaveData | null {
  if (id !== '') {
    if (companionById(id) === null || !data.unlockedCompanions.includes(id)) return null;
  }
  if (data.activeCompanion === id) return data;
  const next = cloneSave(data);
  next.activeCompanion = id;
  return next;
}

/* --- Звёздные сундуки и Дорога Кубков --- */

export function canClaimStarChest(data: SaveData, threshold: number): boolean {
  if (starChestAt(threshold) === null) return false;
  if (data.claimedStarChests.includes(threshold)) return false;
  return totalStars(data.stageStars) >= threshold;
}

/** Забрать звёздный сундук 6★/12★/16★ ровно один раз. */
export function claimStarChest(data: SaveData, threshold: number): SaveData | null {
  if (!canClaimStarChest(data, threshold)) return null;
  const def = starChestAt(threshold);
  if (def === null) return null;
  const next = cloneSave(data);
  grantRewardInPlace(next, def.reward);
  next.claimedStarChests = [...data.claimedStarChests, threshold].sort((a, b) => a - b);
  return next;
}

export function canClaimTrophyReward(data: SaveData, threshold: number): boolean {
  if (trophyRoadMilestoneAt(threshold) === null) return false;
  if (data.claimedTrophyRewards.includes(threshold)) return false;
  return data.trophies >= threshold;
}

/** Забрать награду Дороги Кубков (порог 100..1500) ровно один раз. */
export function claimTrophyReward(data: SaveData, threshold: number): SaveData | null {
  if (!canClaimTrophyReward(data, threshold)) return null;
  const def = trophyRoadMilestoneAt(threshold);
  if (def === null) return null;
  const next = cloneSave(data);
  grantRewardInPlace(next, def.reward);
  next.claimedTrophyRewards = [...data.claimedTrophyRewards, threshold].sort((a, b) => a - b);
  return next;
}

/** Все определения звёздных сундуков (для UI и тестов). */
export function starChestDefinitions(): typeof STAR_CHEST_REWARDS {
  return STAR_CHEST_REWARDS;
}

/* --- Сводка для шапки меню (данные для 7В) --- */

export interface MenuHeaderSummary {
  coins: number;
  trophies: number;
  rankId: string;
  rankTitle: string;
  nextRankTitle: string;
  nextRankAt: number;
  pilotLevel: number;
  xp: number;
  xpIntoLevel: number;
  xpToNext: number;
  coinBonusPercent: number;
  stars: number;
  maxStars: number;
  commonChests: number;
  goldenChests: number;
  activeCompanionId: string;
  activeCompanionTitle: string;
}

/** Компактная сводка для кликабельной шапки меню 7В и HUD. */
export function menuHeaderSummary(data: SaveData): MenuHeaderSummary {
  const rank = rankForTrophies(data.trophies);
  const next = nextTrophyRank(data.trophies);
  const level = clampPilotLevel(data.pilotLevel);
  const progress = pilotXpProgress(data.xp);
  const companion = companionById(data.activeCompanion);
  return {
    coins: data.coins,
    trophies: data.trophies,
    rankId: rank.id,
    rankTitle: rank.title,
    nextRankTitle: next === null ? '' : next.title,
    nextRankAt: next === null ? rank.minTrophies : next.minTrophies,
    pilotLevel: level,
    xp: data.xp,
    xpIntoLevel: progress.into,
    xpToNext: level >= PILOT_MAX_LEVEL ? 0 : pilotXpToNext(level),
    coinBonusPercent: Math.round((pilotCoinMultiplier(level) - 1) * 100),
    stars: totalStars(data.stageStars),
    maxStars: TOTAL_MAX_STARS,
    commonChests: data.chests.common,
    goldenChests: data.chests.golden,
    activeCompanionId: data.activeCompanion,
    activeCompanionTitle: companion === null ? '' : companion.title,
  };
}

/** Публичный помощник для тестов/UI: бонус к монетам в процентах. */
export function pilotBonusPercent(data: SaveData): number {
  return Math.round(PILOT_COIN_BONUS_PER_LEVEL * 100 * (clampPilotLevel(data.pilotLevel) - 1));
}

/** Чистый расчёт XP забега по статистике мира (без контрактов). */
export function runXpFromStats(input: {
  crystals: number;
  kills: number;
  bosses: number;
  distance?: number;
}): number {
  return runXpFor(input);
}

/** Чистая проверка звёзд за уровень (реэкспорт для удобства UI). */
export function stageStarsFor(completed: boolean, livesLeft: number, levelTime: number): number {
  return starsForCampaignResult(completed, livesLeft, levelTime);
}

/** Кубки после дельты (не ниже 0) — реэкспорт чистой функции. */
export function trophiesAfterDelta(current: number, delta: number): number {
  return applyTrophyDelta(current, delta);
}
