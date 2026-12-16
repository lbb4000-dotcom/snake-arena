/**
 * Чистые функции прогресса этапа 5А: завершение забега (`recordRun`) и
 * сводка для вкладки «Создатель проекта» (`creatorStats`). Модуль без DOM,
 * localStorage и системных часов; входные данные не мутируются.
 */
import { garageSkinIds } from './skins';
import { cloneSave } from './storage';
import {
  CAMPAIGN_MAX_LEVEL,
  MAX_COINS,
  MAX_STAT_VALUE,
} from './schema';
import type { RunMode, SaveBest, SaveCampaign, SaveData } from './schema';
import {
  MAX_TROPHIES,
  MAX_XP,
  TOTAL_MAX_STARS,
  clampPilotLevel,
  clampTrophies,
  pilotCoinMultiplier,
  pilotLevelForXp,
  runXpFor,
  totalStars,
  trophyDeltaForRun,
} from '../game/progression';
import {
  grantXpInPlace,
  unlockCompanionForBossInPlace,
  unlockCompanionsForStarsInPlace,
} from './progression';

export type RunSummaryMode = RunMode | 'blitz';

/** Итог одного забега. `coinsEarned` — монеты к начислению в конце (награды). */
export interface RunSummary {
  runId: string;
  mode: RunSummaryMode;
  score: number;
  mass: number;
  kills: number;
  bosses: number;
  crystals: number;
  /** Максимальный достигнутый уровень кампании (0 вне кампании). */
  campaignLevel: number;
  /** Кампания пройдена полностью (победа на 6-м уровне). */
  campaignComplete: boolean;
  /** Монеты-награды, ещё не зачисленные по сигналам (например, кампания). */
  coinsEarned: number;
  /* --- Этап 7Б (все поля опциональны для совместимости с 5А) --- */
  /** Место игрока в конце забега (1..N; 0 — неизвестно). */
  rank?: number;
  /** Длительность забега, секунды. */
  timePlayed?: number;
  /** Достигал ли игрок Топ-5 после ≥30 с. */
  top5Reached?: boolean;
  /** Достигал ли игрок #1 после ≥30 с. */
  kingReached?: boolean;
  /** Монеты, собранные из лута по сигналам (для бонуса Пилота +1%/ур.). */
  lootCoins?: number;
  /** XP забега (кристаллы/убийства/боссы/дистанция); если нет — расчёт базовый. */
  xp?: number;
  /** Пройденная дистанция игрока, px (для базового расчёта XP). */
  distance?: number;
  /** Выполненные контракты и их награды. */
  contracts?: number;
  contractCoins?: number;
  contractTrophies?: number;
  contractXp?: number;
  /** Уровень Кампании, на котором одержана победа (1..6). */
  campaignLevelIndex?: number;
  /** Остаток жизней на момент победы (0..3). */
  livesLeft?: number;
  /** Время уровня от старта до победы, секунды. */
  levelTime?: number;
  /** Звёзды за уровень 0..3. */
  stageStars?: number;
}

/** Сводка для вкладки «Создатель проекта» (чистая, без мутации входа). */
export interface CreatorStats {
  coins: number;
  skinsUnlocked: number;
  skinsTotal: number;
  kills: number;
  bosses: number;
  maxLength: number;
  crystals: number;
  runs: number;
  best: SaveBest;
  campaign: SaveCampaign;
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const raw = finiteOr(value, fallback);
  return Math.min(max, Math.max(min, raw));
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  return Math.trunc(clampNumber(value, min, max, fallback));
}

function addClamped(base: number, delta: number, max: number): number {
  return Math.min(max, Math.max(0, base) + delta);
}

/**
 * Завершение забега. Возвращает новое сохранение, не мутируя вход.
 *
 * Идемпотентность: если `summary.runId` совпадает с `data.lastRunId`,
 * возвращается копия без изменений (статистика, рекорды, кампания и монеты
 * не увеличиваются повторно). Новый `runId` увеличивает счётчики один раз.
 *
 * Семантика `campaignLevel`: достигнутый уровень (после победы на уровне L
 * передаётся L + 1; на 6-м уровне — 6 и `campaignComplete: true`).
 * `mass` — длина змеи игрока в px; `stats.maxLength` хранит максимум.
 */
export function recordRun(data: SaveData, summary: RunSummary): SaveData {
  const runId = typeof summary.runId === 'string' ? summary.runId : '';
  const next = cloneSave(data);
  if (runId.length === 0) return next;
  if (runId === data.lastRunId) return next;

  const mode: RunMode =
    summary.mode === 'campaign'
      ? 'campaign'
      : summary.mode === 'treasure' || summary.mode === 'blitz'
        ? 'treasure'
        : 'classic';
  const score = clampNumber(summary.score, 0, MAX_STAT_VALUE, 0);
  const mass = clampNumber(summary.mass, 0, MAX_STAT_VALUE, 0);
  const kills = clampInt(summary.kills, 0, MAX_STAT_VALUE, 0);
  const bosses = clampInt(summary.bosses, 0, MAX_STAT_VALUE, 0);
  const crystals = clampInt(summary.crystals, 0, MAX_STAT_VALUE, 0);
  const coinsEarned = clampInt(summary.coinsEarned, 0, MAX_COINS, 0);
  const reached = clampInt(summary.campaignLevel, 0, CAMPAIGN_MAX_LEVEL, 0);
  const complete = summary.campaignComplete === true;

  // Этап 7Б: бонус Пилота (+1% к монетам за уровень) на награды и лут-монеты.
  const pilotLevelBefore = clampPilotLevel(pilotLevelForXp(data.xp));
  const coinMultiplier = pilotCoinMultiplier(pilotLevelBefore);
  const lootCoins = clampInt(summary.lootCoins ?? 0, 0, MAX_COINS, 0);
  const contractCoins = clampInt(summary.contractCoins ?? 0, 0, MAX_COINS, 0);
  const rewardCoins = Math.min(MAX_COINS, coinsEarned + contractCoins);
  const rewarded = Math.floor(rewardCoins * coinMultiplier);
  const lootBonus = Math.floor(lootCoins * (coinMultiplier - 1));
  next.coins = Math.min(MAX_COINS, Math.max(0, data.coins) + rewarded + lootBonus);

  next.stats = {
    kills: addClamped(data.stats.kills, kills, MAX_STAT_VALUE),
    bosses: addClamped(data.stats.bosses, bosses, MAX_STAT_VALUE),
    maxLength: Math.max(data.stats.maxLength, mass),
    crystals: addClamped(data.stats.crystals, crystals, MAX_STAT_VALUE),
    runs: addClamped(data.stats.runs, 1, MAX_STAT_VALUE),
  };

  next.best = {
    classicMass:
      mode === 'classic'
        ? Math.max(data.best.classicMass, mass)
        : data.best.classicMass,
    blitzScore:
      mode === 'treasure'
        ? Math.max(data.best.blitzScore, Math.trunc(score))
        : data.best.blitzScore,
    campaignLevel: data.best.campaignLevel,
  };

  if (mode === 'campaign') {
    const nextLevel = Math.max(
      data.campaign.level,
      reached,
      complete ? CAMPAIGN_MAX_LEVEL : 0,
    );
    next.campaign = {
      level: clampInt(nextLevel, 1, CAMPAIGN_MAX_LEVEL, 1),
      complete: data.campaign.complete || complete,
    };
    next.best.campaignLevel = Math.min(
      CAMPAIGN_MAX_LEVEL,
      Math.max(data.best.campaignLevel, reached, complete ? CAMPAIGN_MAX_LEVEL : 0),
    );
    // Этап 7Б: звёзды за пройденный уровень (максимум), спутник за босса,
    // спутники за сумму звёзд.
    const completedLevel = clampInt(summary.campaignLevelIndex ?? 0, 0, CAMPAIGN_MAX_LEVEL, 0);
    const stars = clampInt(summary.stageStars ?? 0, 0, 3, 0);
    if (completedLevel >= 1 && stars > 0) {
      const currentStars = next.stageStars[completedLevel - 1] ?? 0;
      next.stageStars[completedLevel - 1] = Math.max(currentStars, stars);
      unlockCompanionForBossInPlace(next, completedLevel);
    }
    unlockCompanionsForStarsInPlace(next);
  }

  // Этап 7Б: кубки (Топ-5/Король/ранняя смерть + контракты), не ниже 0.
  const contractTrophies = clampInt(summary.contractTrophies ?? 0, 0, MAX_TROPHIES, 0);
  const timePlayed = clampNumber(summary.timePlayed ?? 0, 0, MAX_STAT_VALUE, 0);
  const rank = clampInt(summary.rank ?? 0, 0, MAX_STAT_VALUE, 0);
  const trophyDelta = trophyDeltaForRun({
    mode,
    timePlayed,
    rank,
    top5Reached: summary.top5Reached === true,
    kingReached: summary.kingReached === true,
  });
  next.trophies = clampTrophies(Math.max(0, data.trophies) + contractTrophies + trophyDelta);

  // Этап 7Б: XP забега + контрактов → уровень Пилота, +25 монет, сундуки 5/10/...
  const distance = clampNumber(summary.distance ?? 0, 0, MAX_STAT_VALUE, 0);
  const baseXp =
    summary.xp !== undefined
      ? clampInt(summary.xp, 0, MAX_XP, 0)
      : runXpFor({ crystals, kills, bosses, distance });
  const contractXp = clampInt(summary.contractXp ?? 0, 0, MAX_XP, 0);
  grantXpInPlace(next, Math.min(MAX_XP, baseXp + contractXp));

  // Минимальные медали (этап 7Б): string[] без дублей.
  const addMedal = (id: string): void => {
    if (!next.medals.includes(id)) next.medals.push(id);
  };
  if (kills > 0) addMedal('first-blood');
  if (bosses > 0) addMedal('boss-slayer');
  if (summary.top5Reached === true) addMedal('top5');
  if (summary.kingReached === true) addMedal('arena-king');
  if (mode === 'campaign' && complete) addMedal('campaign-hero');
  if (totalStars(next.stageStars) >= TOTAL_MAX_STARS - 2) addMedal('star-master');
  if (next.pilotLevel >= 10) addMedal('pilot-10');
  if (next.pilotLevel >= 50) addMedal('pilot-50');
  if (next.trophies >= 1500) addMedal('arena-legend');

  next.lastRunId = runId;
  return next;
}

/** Сводка достижений для вкладки Создателя. */
export function creatorStats(data: SaveData): CreatorStats {
  return {
    coins: data.coins,
    skinsUnlocked: data.unlockedSkins.length,
    skinsTotal: garageSkinIds().length,
    kills: data.stats.kills,
    bosses: data.stats.bosses,
    maxLength: data.stats.maxLength,
    crystals: data.stats.crystals,
    runs: data.stats.runs,
    best: { ...data.best },
    campaign: { ...data.campaign },
  };
}
