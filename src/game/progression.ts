/**
 * Долгосрочная прогрессия этапа 7Б: кубки и 7 званий, кривая Уровня Пилота
 * 1–50, звёзды Кампании, звёздные сундуки, Дорога Кубков и XP за забег.
 *
 * Чистые детерминированные функции без DOM, таймеров и случайности.
 */

/* --- Кубки и звания --- */

export interface TrophyRank {
  readonly id: string;
  readonly title: string;
  readonly minTrophies: number;
}

export const TROPHY_RANKS: readonly TrophyRank[] = [
  { id: 'young-pilot', title: 'Юный Пилот', minTrophies: 0 },
  { id: 'pathfinder', title: 'Следопыт', minTrophies: 100 },
  { id: 'hunter', title: 'Охотник', minTrophies: 250 },
  { id: 'captain', title: 'Капитан', minTrophies: 450 },
  { id: 'arena-master', title: 'Мастер Арены', minTrophies: 700 },
  { id: 'squad-commander', title: 'Командир Отряда', minTrophies: 1000 },
  { id: 'arena-legend', title: 'Легенда Арены', minTrophies: 1500 },
];

export const TROPHY_RANK_COUNT = TROPHY_RANKS.length;
export const MAX_TROPHIES = 1_000_000_000;

/** Награды за кубки. */
export const TROPHY_TOP5_REWARD = 5;
export const TROPHY_KING_REWARD = 10;
export const TROPHY_EARLY_DEATH_PENALTY = 10;
/** Минимальное время забега для начисления кубков за Топ-5/Короля. */
export const TROPHY_MIN_TIME = 30;
export const TROPHY_TOP5_MAX_RANK = 5;

export function clampTrophies(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_TROPHIES, Math.max(0, Math.trunc(value)));
}

/** Индекс звания 0..6 по кубкам. */
export function rankIndexForTrophies(trophies: number): number {
  const value = clampTrophies(trophies);
  let index = 0;
  for (let i = 1; i < TROPHY_RANKS.length; i++) {
    if (value >= (TROPHY_RANKS[i] as TrophyRank).minTrophies) index = i;
    else break;
  }
  return index;
}

export function rankForTrophies(trophies: number): TrophyRank {
  return TROPHY_RANKS[rankIndexForTrophies(trophies)] as TrophyRank;
}

/** Следующее звание или null на максимуме. */
export function nextTrophyRank(trophies: number): TrophyRank | null {
  const index = rankIndexForTrophies(trophies);
  return TROPHY_RANKS[index + 1] ?? null;
}

export interface TrophyRunInput {
  readonly mode: 'classic' | 'treasure' | 'campaign';
  readonly timePlayed: number;
  readonly rank: number;
  readonly top5Reached?: boolean;
  readonly kingReached?: boolean;
}

/**
 * Дельта кубков за забег (без контрактов):
 *  - classic/treasure: Король Арены (#1 после ≥30 с) → +10; иначе Топ-5
 *    (после ≥30 с) → +5; ранняя смерть (<30 с и место вне Топ-5) → −10;
 *  - campaign: 0 (прогресс кампании измеряется звёздами).
 */
export function trophyDeltaForRun(input: TrophyRunInput): number {
  if (input.mode === 'campaign') return 0;
  const time = Number.isFinite(input.timePlayed) && input.timePlayed > 0 ? input.timePlayed : 0;
  const rank = Number.isFinite(input.rank) ? input.rank : 0;
  if (input.kingReached === true && time >= TROPHY_MIN_TIME) return TROPHY_KING_REWARD;
  if (input.top5Reached === true && time >= TROPHY_MIN_TIME) return TROPHY_TOP5_REWARD;
  if (time < TROPHY_MIN_TIME && (rank <= 0 || rank > TROPHY_TOP5_MAX_RANK)) {
    return -TROPHY_EARLY_DEATH_PENALTY;
  }
  return 0;
}

/** Применяет дельту кубков, не опуская значение ниже нуля. */
export function applyTrophyDelta(current: number, delta: number): number {
  const base = clampTrophies(current);
  const d = Number.isFinite(delta) ? Math.trunc(delta) : 0;
  return clampTrophies(base + d);
}

/* --- Уровень Пилота 1–50 --- */

export const PILOT_MAX_LEVEL = 50;
export const PILOT_LEVEL_UP_COINS = 25;
export const PILOT_COIN_BONUS_PER_LEVEL = 0.01;
export const PILOT_CHEST_EVERY = 5;
export const MAX_XP = 1_000_000_000;
/** Базовый XP для перехода с уровня 1 на 2; шаг +25 за каждый следующий. */
export const PILOT_XP_BASE = 100;
export const PILOT_XP_STEP = 25;

export function clampPilotLevel(level: number): number {
  if (!Number.isFinite(level)) return 1;
  const rounded = Math.trunc(level);
  if (rounded < 1) return 1;
  if (rounded > PILOT_MAX_LEVEL) return PILOT_MAX_LEVEL;
  return rounded;
}

/** Сколько XP нужно для перехода с уровня `level` на следующий (0 на 50). */
export function pilotXpToNext(level: number): number {
  const clamped = clampPilotLevel(level);
  if (clamped >= PILOT_MAX_LEVEL) return 0;
  return PILOT_XP_BASE + PILOT_XP_STEP * (clamped - 1);
}

/** Кумулятивный порог XP для достижения уровня 1..50 (ур. 1 → 0). */
export function pilotXpThreshold(level: number): number {
  const clamped = clampPilotLevel(level);
  let total = 0;
  for (let levelIndex = 1; levelIndex < clamped; levelIndex++) {
    total += PILOT_XP_BASE + PILOT_XP_STEP * (levelIndex - 1);
  }
  return total;
}

/** Предрассчитанные пороги: индекс level-1 → кумулятивный XP. */
export const PILOT_XP_THRESHOLDS: readonly number[] = (() => {
  const list: number[] = [];
  let total = 0;
  for (let level = 1; level <= PILOT_MAX_LEVEL; level++) {
    list.push(total);
    total += PILOT_XP_BASE + PILOT_XP_STEP * (level - 1);
  }
  return list;
})();

export function clampXp(xp: number): number {
  if (!Number.isFinite(xp)) return 0;
  return Math.min(MAX_XP, Math.max(0, Math.trunc(xp)));
}

/** Уровень Пилота 1..50 по накопленному XP. */
export function pilotLevelForXp(xp: number): number {
  const value = clampXp(xp);
  let level = 1;
  for (let i = 1; i < PILOT_XP_THRESHOLDS.length; i++) {
    if (value >= (PILOT_XP_THRESHOLDS[i] as number)) level = i + 1;
    else break;
  }
  return level;
}

/** Накопительный бонус к монетам: +1% за каждый уровень выше первого. */
export function pilotCoinMultiplier(level: number): number {
  return 1 + PILOT_COIN_BONUS_PER_LEVEL * (clampPilotLevel(level) - 1);
}

/** Монеты за повышение уровня: +25 за каждый новый уровень. */
export function pilotLevelUpCoins(fromLevel: number, toLevel: number): number {
  const from = clampPilotLevel(fromLevel);
  const to = clampPilotLevel(toLevel);
  if (to <= from) return 0;
  return (to - from) * PILOT_LEVEL_UP_COINS;
}

/** Сколько Обычных сундуков даёт пересечение уровней (каждый 5-й). */
export function pilotChestsForLevels(fromLevel: number, toLevel: number): number {
  const from = clampPilotLevel(fromLevel);
  const to = clampPilotLevel(toLevel);
  if (to <= from) return 0;
  let count = 0;
  for (let level = from + 1; level <= to; level++) {
    if (level % PILOT_CHEST_EVERY === 0) count++;
  }
  return count;
}

/** XP внутри текущего уровня и длина полосы до следующего. */
export function pilotXpProgress(xp: number): { level: number; into: number; need: number } {
  const value = clampXp(xp);
  const level = pilotLevelForXp(value);
  const base = PILOT_XP_THRESHOLDS[level - 1] as number;
  const need = pilotXpToNext(level);
  return { level, into: value - base, need };
}

/* --- XP за забег --- */

export const XP_PER_CRYSTAL = 2;
export const XP_PER_KILL = 8;
export const XP_PER_BOSS = 40;
export const XP_PER_DISTANCE_PX = 100;

export interface RunXpInput {
  readonly crystals: number;
  readonly kills: number;
  readonly bosses: number;
  readonly distance?: number;
}

/** Базовый XP забега: кристаллы×2 + убийства×8 + боссы×40 + 1 за 100 px. */
export function runXpFor(input: RunXpInput): number {
  const crystals = Number.isFinite(input.crystals) && input.crystals > 0 ? Math.trunc(input.crystals) : 0;
  const kills = Number.isFinite(input.kills) && input.kills > 0 ? Math.trunc(input.kills) : 0;
  const bosses = Number.isFinite(input.bosses) && input.bosses > 0 ? Math.trunc(input.bosses) : 0;
  const distance =
    input.distance !== undefined && Number.isFinite(input.distance) && input.distance > 0
      ? input.distance
      : 0;
  return (
    crystals * XP_PER_CRYSTAL +
    kills * XP_PER_KILL +
    bosses * XP_PER_BOSS +
    Math.floor(distance / XP_PER_DISTANCE_PX)
  );
}

/* --- Кампания: 3 звезды, звёздные сундуки, Дорога Кубков --- */

export const STAGE_COUNT = 6;
export const STAGE_MAX_STARS = 3;
export const TOTAL_MAX_STARS = STAGE_COUNT * STAGE_MAX_STARS;
/** Быстрая победа (время уровня от старта до победы над боссом), секунды. */
export const FAST_WIN_SECONDS = 90;

/**
 * Звёзды за пройденный уровень:
 *  ★ — пройден; ★★ — осталось ≥2 жизней; ★★★ — 3 жизни ИЛИ быстрая победа
 *  (время уровня ≤ 90 с). Не пройден → 0.
 */
export function starsForCampaignResult(
  completed: boolean,
  livesLeft: number,
  levelTime: number,
): number {
  if (!completed) return 0;
  const lives = Number.isFinite(livesLeft) ? Math.trunc(livesLeft) : 0;
  const time = Number.isFinite(levelTime) && levelTime > 0 ? levelTime : Number.POSITIVE_INFINITY;
  if (lives >= 3 || time <= FAST_WIN_SECONDS) return 3;
  if (lives >= 2) return 2;
  return 1;
}

/** Сумма звёзд по массиву 6 уровней (0..18). */
export function totalStars(stageStars: readonly number[]): number {
  let total = 0;
  for (let i = 0; i < STAGE_COUNT; i++) {
    const value = stageStars[i];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    total += Math.min(STAGE_MAX_STARS, Math.max(0, Math.trunc(value)));
  }
  return Math.min(TOTAL_MAX_STARS, total);
}

/** Выдача предмета экипировки в награду (этап 7В). */
export interface RewardItemGrant {
  readonly key: string;
  readonly count: number;
}

export interface RewardBundle {
  readonly coins: number;
  readonly xp: number;
  readonly commonChests: number;
  readonly goldenChests: number;
  /** Предметы экипировки (ключ `item:rarity:level`) — этап 7В. */
  readonly items?: readonly RewardItemGrant[];
}

export interface StarChestDefinition {
  readonly threshold: number;
  readonly title: string;
  readonly reward: RewardBundle;
}

export const STAR_CHEST_THRESHOLDS: readonly number[] = [6, 12, 16];

export const STAR_CHEST_REWARDS: readonly StarChestDefinition[] = [
  {
    threshold: 6,
    title: 'Звёздный сундук 6★',
    reward: { coins: 150, xp: 100, commonChests: 1, goldenChests: 0 },
  },
  {
    threshold: 12,
    title: 'Звёздный сундук 12★',
    reward: { coins: 300, xp: 200, commonChests: 1, goldenChests: 1 },
  },
  {
    threshold: 16,
    title: 'Звёздный сундук 16★',
    reward: {
      coins: 500,
      xp: 300,
      commonChests: 1,
      goldenChests: 1,
      items: [{ key: 'titan-aegis:legendary:1', count: 1 }],
    },
  },
];

export function starChestAt(threshold: number): StarChestDefinition | null {
  for (let i = 0; i < STAR_CHEST_REWARDS.length; i++) {
    const def = STAR_CHEST_REWARDS[i] as StarChestDefinition;
    if (def.threshold === threshold) return def;
  }
  return null;
}

export interface TrophyRoadMilestone {
  readonly threshold: number;
  readonly rankTitle: string;
  readonly reward: RewardBundle;
}

/** Дорога Кубков: пороги званий 100..1500 и награды за них. */
export const TROPHY_ROAD_MILESTONES: readonly TrophyRoadMilestone[] = [
  {
    threshold: 100,
    rankTitle: 'Следопыт',
    reward: { coins: 100, xp: 50, commonChests: 0, goldenChests: 0 },
  },
  {
    threshold: 250,
    rankTitle: 'Охотник',
    reward: { coins: 150, xp: 100, commonChests: 1, goldenChests: 0 },
  },
  {
    threshold: 450,
    rankTitle: 'Капитан',
    reward: { coins: 200, xp: 100, commonChests: 0, goldenChests: 0 },
  },
  {
    threshold: 700,
    rankTitle: 'Мастер Арены',
    reward: { coins: 250, xp: 150, commonChests: 1, goldenChests: 0 },
  },
  {
    threshold: 1000,
    rankTitle: 'Командир Отряда',
    reward: { coins: 350, xp: 200, commonChests: 0, goldenChests: 1 },
  },
  {
    threshold: 1500,
    rankTitle: 'Легенда Арены',
    reward: {
      coins: 500,
      xp: 300,
      commonChests: 0,
      goldenChests: 1,
      items: [{ key: 'supernova-reactor:legendary:1', count: 1 }],
    },
  },
];

export function trophyRoadMilestoneAt(threshold: number): TrophyRoadMilestone | null {
  for (let i = 0; i < TROPHY_ROAD_MILESTONES.length; i++) {
    const def = TROPHY_ROAD_MILESTONES[i] as TrophyRoadMilestone;
    if (def.threshold === threshold) return def;
  }
  return null;
}

/** Доступен ли уровень кампании: открыты 1..campaignLevel. */
export function isCampaignLevelUnlocked(campaignLevel: number, level: number): boolean {
  if (!Number.isInteger(level) || level < 1 || level > STAGE_COUNT) return false;
  const unlocked = Number.isFinite(campaignLevel) ? Math.trunc(campaignLevel) : 1;
  return level <= Math.max(1, Math.min(STAGE_COUNT, unlocked));
}
