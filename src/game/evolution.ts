/**
 * Эволюция змей этапа 7А: шкала уровней 1..10 по массе (длине), пороговая
 * таблица, множитель толщины 0.85x → 2.20x и правила пищевой цепочки.
 *
 * Модуль чистый: без DOM, таймеров и случайности. Все функции детерминированы
 * и не выполняют аллокаций.
 */

export const EVOLUTION_MIN_LEVEL = 1;
export const EVOLUTION_MAX_LEVEL = 10;
/** Базовая толщина змеи (игрок и боты) до множителя эволюции, px. */
export const EVOLUTION_BASE_THICKNESS = 22;
export const EVOLUTION_MIN_MULTIPLIER = 0.85;
export const EVOLUTION_MAX_MULTIPLIER = 2.2;
/** Разница уровней, при которой работает правило «большой ест маленького». */
export const FOOD_CHAIN_LEVEL_GAP = 2;

/**
 * Нижние пороги длины (px) для уровней 1..10. Ранние ступени сжаты, чтобы
 * заметный рост (Ур. 2–3) происходил за первые 30–60 секунд активной игры.
 */
export const LEVEL_THRESHOLDS: readonly number[] = [
  0, 320, 430, 580, 780, 1040, 1380, 1820, 2400, 3150,
];

/** Уровень змеи 1..10 по длине; некорректные значения трактуются как Ур. 1. */
export function levelForLength(length: number): number {
  if (!Number.isFinite(length) || length <= 0) return EVOLUTION_MIN_LEVEL;
  let level = EVOLUTION_MIN_LEVEL;
  for (let i = 1; i < LEVEL_THRESHOLDS.length; i++) {
    const threshold = LEVEL_THRESHOLDS[i] as number;
    if (length >= threshold) level = i + 1;
    else break;
  }
  return level;
}

/** Номер уровня клампится в 1..10. */
export function clampEvolutionLevel(level: number): number {
  if (!Number.isFinite(level)) return EVOLUTION_MIN_LEVEL;
  const rounded = Math.round(level);
  if (rounded < EVOLUTION_MIN_LEVEL) return EVOLUTION_MIN_LEVEL;
  if (rounded > EVOLUTION_MAX_LEVEL) return EVOLUTION_MAX_LEVEL;
  return rounded;
}

/** Нижний порог длины для уровня 1..10. */
export function levelThreshold(level: number): number {
  const clamped = clampEvolutionLevel(level);
  return LEVEL_THRESHOLDS[clamped - 1] as number;
}

/**
 * Множитель толщины по уровню: 0.85 (Ур. 1) → 2.20 (Ур. 10), шаг 0.15.
 */
export function thicknessMultiplier(level: number): number {
  const clamped = clampEvolutionLevel(level);
  return EVOLUTION_MIN_MULTIPLIER + (clamped - 1) * 0.15;
}

/** Итоговая толщина змеи (px) для уровня с учётом базовых 22 px. */
export function thicknessForLevel(level: number): number {
  return EVOLUTION_BASE_THICKNESS * thicknessMultiplier(level);
}

/**
 * Множитель радиуса подбора/магнита относительно Ур. 1: 1.0 на Ур. 1 и
 * 2.20 / 0.85 ≈ 2.588 на Ур. 10 (пропорционально росту толщины).
 */
export function reachScaleForLevel(level: number): number {
  return thicknessMultiplier(level) / EVOLUTION_MIN_MULTIPLIER;
}

/**
 * Длина после потери ровно одного уровня: чуть ниже нижнего порога текущего
 * уровня (Ур. 1 не меняется). Для Ур. 2: 319 px → Ур. 1; для Ур. 3: 429 → Ур. 2.
 */
export function lengthAfterLevelLoss(length: number): number {
  const level = levelForLength(length);
  if (level <= EVOLUTION_MIN_LEVEL) return length;
  const threshold = LEVEL_THRESHOLDS[level - 1] as number;
  return Math.max(1, threshold - 1);
}

/** Итог пищевой цепочки с точки зрения игрока/змеи. */
export type FoodChainRelation = 'prey' | 'predator' | 'neutral';

/**
 * Отношение к другой змее по уровням: 'prey' — добыча (можно съесть без
 * урона, разница ≥ 2), 'predator' — опасный хищник (разница ≥ 2 в его пользу),
 * 'neutral' — обычные правила коллизий.
 */
export function foodChainRelation(ownLevel: number, otherLevel: number): FoodChainRelation {
  const own = clampEvolutionLevel(ownLevel);
  const other = clampEvolutionLevel(otherLevel);
  if (own >= other + FOOD_CHAIN_LEVEL_GAP) return 'prey';
  if (other >= own + FOOD_CHAIN_LEVEL_GAP) return 'predator';
  return 'neutral';
}

/** true, если первая змея на ≥2 уровня выше второй и может её съесть. */
export function canEat(ownLevel: number, otherLevel: number): boolean {
  return foodChainRelation(ownLevel, otherLevel) === 'prey';
}

/** Статус бейджа над головой: игрок (золотой), добыча (зелёный), хищник (красный), нейтральный. */
export type BadgeRelation = 'player' | 'neutral' | 'prey' | 'predator';

export function badgeRelationFor(
  playerLevel: number,
  otherLevel: number,
  isPlayer: boolean,
): BadgeRelation {
  if (isPlayer) return 'player';
  return foodChainRelation(playerLevel, otherLevel);
}
