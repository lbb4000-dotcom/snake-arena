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

  next.coins = Math.min(MAX_COINS, Math.max(0, data.coins) + coinsEarned);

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
  }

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
