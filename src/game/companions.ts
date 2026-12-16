/**
 * Боевые мини-спутники этапа 7Б: 8 определений, три роли (Сборщик, Защитник,
 * Охотник), правила открытия за боссов Кампании и звёзды (плюс API для
 * сундуков 7В) и константы поведения.
 *
 * Модуль чистый: без DOM, таймеров и Math.random. Исполнение ролей и
 * сглаженное следование за змейкой выполняет World по этим константам.
 */

export type CompanionRole = 'collector' | 'defender' | 'hunter';
export type CompanionUnlockKind = 'boss' | 'stars';

export interface CompanionDefinition {
  readonly index: number;
  readonly id: string;
  readonly title: string;
  readonly role: CompanionRole;
  readonly roleTitle: string;
  readonly description: string;
  readonly color: string;
  readonly symbol: string;
  readonly unlockKind: CompanionUnlockKind;
  /** Для `boss` — индекс босса 0..5 (уровень Кампании = index+1); для `stars` — порог звёзд. */
  readonly unlockValue: number;
}

export const COMPANION_COUNT = 8;

export const COMPANION_ROLE_TITLES: Readonly<Record<CompanionRole, string>> = {
  collector: 'Сборщик',
  defender: 'Защитник',
  hunter: 'Охотник',
};

export const COMPANION_DEFINITIONS: readonly CompanionDefinition[] = [
  {
    index: 0,
    id: 'spark-moth',
    title: 'Искра',
    role: 'collector',
    roleTitle: 'Сборщик',
    description: 'Раз в 0.5 с подбирает ближайшие монеты и кристаллы в радиусе 150 и отдаёт их пилоту.',
    color: '#ffd24a',
    symbol: '✦',
    unlockKind: 'boss',
    unlockValue: 0,
  },
  {
    index: 1,
    id: 'shell-turtle',
    title: 'Панцирь',
    role: 'defender',
    roleTitle: 'Защитник',
    description: 'Раз в 25 с сбивает ближайший ледяной снаряд или миньона в радиусе 220, иначе даёт мини-щит на 1.5 с.',
    color: '#4fe0c0',
    symbol: '◈',
    unlockKind: 'boss',
    unlockValue: 1,
  },
  {
    index: 2,
    id: 'swarm-hawk',
    title: 'Ястреб',
    role: 'hunter',
    roleTitle: 'Охотник',
    description: 'Раз в 1.8 с атакует и убивает ближайшего змеёныша-миньона в радиусе 200.',
    color: '#ff8a3d',
    symbol: '➤',
    unlockKind: 'boss',
    unlockValue: 2,
  },
  {
    index: 3,
    id: 'mirage-fox',
    title: 'Мираж',
    role: 'collector',
    roleTitle: 'Сборщик',
    description: 'Раз в 0.5 с подбирает ближайшие монеты и кристаллы в радиусе 150 и отдаёт их пилоту.',
    color: '#b46cff',
    symbol: '✦',
    unlockKind: 'boss',
    unlockValue: 3,
  },
  {
    index: 4,
    id: 'frost-owl',
    title: 'Сова',
    role: 'defender',
    roleTitle: 'Защитник',
    description: 'Раз в 25 с сбивает ближайший ледяной снаряд или миньона в радиусе 220, иначе даёт мини-щит на 1.5 с.',
    color: '#9fe7ff',
    symbol: '◈',
    unlockKind: 'boss',
    unlockValue: 4,
  },
  {
    index: 5,
    id: 'titan-wolf',
    title: 'Волк',
    role: 'hunter',
    roleTitle: 'Охотник',
    description: 'Раз в 1.8 с атакует и убивает ближайшего змеёныша-миньона в радиусе 200.',
    color: '#ff4fd8',
    symbol: '➤',
    unlockKind: 'boss',
    unlockValue: 5,
  },
  {
    index: 6,
    id: 'star-panda',
    title: 'Панда',
    role: 'collector',
    roleTitle: 'Сборщик',
    description: 'Раз в 0.5 с подбирает ближайшие монеты и кристаллы в радиусе 150 и отдаёт их пилоту.',
    color: '#9cff4f',
    symbol: '✦',
    unlockKind: 'stars',
    unlockValue: 6,
  },
  {
    index: 7,
    id: 'star-golem',
    title: 'Голем',
    role: 'defender',
    roleTitle: 'Защитник',
    description: 'Раз в 25 с сбивает ближайший ледяной снаряд или миньона в радиусе 220, иначе даёт мини-щит на 1.5 с.',
    color: '#35d8ff',
    symbol: '◈',
    unlockKind: 'stars',
    unlockValue: 16,
  },
];

/** Константы поведения ролей (секунды, px). */
export const COLLECTOR_INTERVAL = 0.5;
export const COLLECTOR_RADIUS = 150;
export const COLLECTOR_MAX_ITEMS = 3;
export const DEFENDER_INTERVAL = 25;
export const DEFENDER_RADIUS = 220;
export const DEFENDER_SHIELD_TIME = 1.5;
export const HUNTER_INTERVAL = 1.8;
export const HUNTER_RADIUS = 200;
/** Сглаженное следование за головой змейки. */
export const COMPANION_FOLLOW_BACK = 46;
export const COMPANION_FOLLOW_SIDE = 28;
export const COMPANION_FOLLOW_LERP = 6;

const COMPANION_BY_ID: ReadonlyMap<string, CompanionDefinition> = new Map(
  COMPANION_DEFINITIONS.map((definition) => [definition.id, definition]),
);

export function companionById(id: string): CompanionDefinition | null {
  return COMPANION_BY_ID.get(id) ?? null;
}

export function companionIndexById(id: string): number {
  const definition = COMPANION_BY_ID.get(id);
  return definition === undefined ? -1 : definition.index;
}

/** Спутник за победу над боссом уровня Кампании 1..6 (или null). */
export function companionForBossLevel(level: number): CompanionDefinition | null {
  if (!Number.isInteger(level) || level < 1 || level > 6) return null;
  const bossIndex = level - 1;
  for (let i = 0; i < COMPANION_DEFINITIONS.length; i++) {
    const def = COMPANION_DEFINITIONS[i] as CompanionDefinition;
    if (def.unlockKind === 'boss' && def.unlockValue === bossIndex) return def;
  }
  return null;
}

/** Спутники, открываемые за достижение суммы звёзд (все пороги ≤ totalStars). */
export function companionsForStars(totalStarsValue: number): CompanionDefinition[] {
  const result: CompanionDefinition[] = [];
  const stars = Number.isFinite(totalStarsValue) ? Math.max(0, Math.trunc(totalStarsValue)) : 0;
  for (let i = 0; i < COMPANION_DEFINITIONS.length; i++) {
    const def = COMPANION_DEFINITIONS[i] as CompanionDefinition;
    if (def.unlockKind === 'stars' && stars >= def.unlockValue) result.push(def);
  }
  return result;
}

/** Снимок активного спутника для рендера (объект переиспользуется). */
export interface CompanionVisualState {
  active: boolean;
  id: string;
  index: number;
  role: CompanionRole | '';
  x: number;
  y: number;
  shieldFlash: number;
  pulse: number;
}

export function createCompanionVisualState(): CompanionVisualState {
  return {
    active: false,
    id: '',
    index: -1,
    role: '',
    x: 0,
    y: 0,
    shieldFlash: 0,
    pulse: 0,
  };
}
