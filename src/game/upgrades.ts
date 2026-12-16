/**
 * Гараж: четыре апгрейда за монеты (этап 4C1). Модуль чистый, без DOM.
 * `buy` и `canBuy` не мутируют вход; эффекты применяются к `World` через
 * `WorldOptions`/`World.applyUpgradeEffects`.
 */
import { ACTOR_START_LENGTH } from './actor';
import { MAX_UPGRADE_LEVEL, UPGRADE_IDS, isUpgradeId } from '../save/schema';
import type { SaveData, UpgradeId, UpgradeLevels } from '../save/schema';

export { MAX_UPGRADE_LEVEL, UPGRADE_IDS };
export type { UpgradeId, UpgradeLevels };

/** Цена перехода с уровня N на N+1 (5 уровней). */
export const UPGRADE_COSTS: readonly number[] = [100, 200, 350, 550, 800];

/** Прирост за уровень: px длины, доли скорости/радиуса/длительности. */
export const UPGRADE_GAINS: Readonly<Record<UpgradeId, number>> = {
  startLength: 20,
  speed: 0.04,
  magnet: 0.08,
  effects: 0.08,
};

export interface UpgradeDefinition {
  readonly id: UpgradeId;
  readonly title: string;
  readonly description: string;
  readonly unit: string;
}

export const UPGRADES: Readonly<Record<UpgradeId, UpgradeDefinition>> = {
  startLength: {
    id: 'startLength',
    title: 'Стартовая длина',
    description: '+20 px к длине при старте и респавне',
    unit: 'px',
  },
  speed: {
    id: 'speed',
    title: 'Скорость и буст',
    description: '+4% к базовой скорости и бусту за уровень',
    unit: '%',
  },
  magnet: {
    id: 'magnet',
    title: 'Радиус магнита',
    description: '+8% к радиусу и скорости притяжения',
    unit: '%',
  },
  effects: {
    id: 'effects',
    title: 'Длительность эффектов',
    description: '+8% к зельям и щиту за уровень',
    unit: '%',
  },
};

export interface UpgradeEffects {
  /** Абсолютная стартовая длина игрока, px (240 + 20·уровень). */
  readonly startLength: number;
  /** Множитель базовой скорости игрока (1 + 0.04·уровень). */
  readonly speedScale: number;
  /** Множитель радиуса и скорости магнита (1 + 0.08·уровень). */
  readonly magnetScale: number;
  /** Множитель длительности зелий и щита (1 + 0.08·уровень). */
  readonly effectScale: number;
}

export const DEFAULT_UPGRADE_EFFECTS: UpgradeEffects = {
  startLength: ACTOR_START_LENGTH,
  speedScale: 1,
  magnetScale: 1,
  effectScale: 1,
};

export function clampUpgradeLevel(level: number): number {
  if (!Number.isFinite(level)) return 0;
  const value = Math.trunc(level);
  if (value < 0) return 0;
  return value > MAX_UPGRADE_LEVEL ? MAX_UPGRADE_LEVEL : value;
}

/** Цена следующего уровня; `Infinity`, если уровень максимальный. */
export function upgradeCost(id: UpgradeId, level: number): number {
  if (!isUpgradeId(id)) return Number.POSITIVE_INFINITY;
  const safe = clampUpgradeLevel(level);
  if (safe >= MAX_UPGRADE_LEVEL) return Number.POSITIVE_INFINITY;
  return UPGRADE_COSTS[safe] as number;
}

export function upgradeLevel(data: SaveData, id: UpgradeId): number {
  return clampUpgradeLevel(data.upgrades[id]);
}

export function canBuy(data: SaveData, id: UpgradeId): boolean {
  if (!isUpgradeId(id)) return false;
  const level = upgradeLevel(data, id);
  if (level >= MAX_UPGRADE_LEVEL) return false;
  return data.coins >= upgradeCost(id, level);
}

/**
 * Покупка уровня апгрейда. Возвращает новый объект сохранения или `null`
 * (максимум достигнут / не хватает монет). Вход не мутируется.
 */
export function buy(data: SaveData, id: UpgradeId): SaveData | null {
  if (!canBuy(data, id)) return null;
  const level = upgradeLevel(data, id);
  const price = upgradeCost(id, level);
  const upgrades: Record<UpgradeId, number> = {
    startLength: data.upgrades.startLength,
    speed: data.upgrades.speed,
    magnet: data.upgrades.magnet,
    effects: data.upgrades.effects,
  };
  upgrades[id] = level + 1;
  return {
    ...data,
    coins: data.coins - price,
    unlockedSkins: [...data.unlockedSkins],
    upgrades,
    best: { ...data.best },
    settings: { ...data.settings },
    campaign: { ...data.campaign },
    stats: { ...data.stats },
    stageStars: [...data.stageStars],
    claimedStarChests: [...data.claimedStarChests],
    claimedTrophyRewards: [...data.claimedTrophyRewards],
    inventory: { items: { ...data.inventory.items } },
    equipped: { slots: { ...data.equipped.slots } },
    unlockedCompanions: [...data.unlockedCompanions],
    medals: [...data.medals],
    chests: { ...data.chests },
  };
}

/** Эффекты апгрейдов для мира; нулевые уровни дают нейтральные значения. */
export function upgradeEffects(levels: UpgradeLevels): UpgradeEffects {
  const start = clampUpgradeLevel(levels.startLength);
  const speed = clampUpgradeLevel(levels.speed);
  const magnet = clampUpgradeLevel(levels.magnet);
  const effects = clampUpgradeLevel(levels.effects);
  return {
    startLength: ACTOR_START_LENGTH + UPGRADE_GAINS.startLength * start,
    speedScale: 1 + UPGRADE_GAINS.speed * speed,
    magnetScale: 1 + UPGRADE_GAINS.magnet * magnet,
    effectScale: 1 + UPGRADE_GAINS.effects * effects,
  };
}

export function effectsFromSave(data: SaveData): UpgradeEffects {
  return upgradeEffects(data.upgrades);
}

/** Текст эффекта для UI: «+60 px» или «+12%». */
export function formatUpgradeGain(id: UpgradeId, level: number): string {
  const safe = clampUpgradeLevel(level);
  if (safe <= 0) return '—';
  const gain = UPGRADE_GAINS[id] * safe;
  if (id === 'startLength') return `+${gain} px`;
  return `+${Math.round(gain * 100)}%`;
}
