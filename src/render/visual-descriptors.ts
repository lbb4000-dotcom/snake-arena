/**
 * Визуальные дескрипторы этапа 4Б: уникальные палитры шести боссов,
 * три набора еды и иконки событий. Чистый модуль без DOM — используется
 * атласом, рендерером и unit-тестами.
 */
import type { BossKind } from '../game/boss';
import type { EventKind } from '../game/events';
import type { FoodSet } from '../game/loot';

export type BossVisualPattern =
  | 'plates'
  | 'drops'
  | 'crown'
  | 'ghost'
  | 'crystal'
  | 'neon';

export interface BossVisualDescriptor {
  readonly kind: BossKind;
  readonly title: string;
  /** Три цвета тела от головы к хвосту. */
  readonly body: readonly [string, string, string];
  readonly glow: string;
  readonly eye: string;
  /** Акцентный цвет деталей и брони. */
  readonly accent: string;
  readonly pattern: BossVisualPattern;
  /** Масштаб тела относительно обычной змеи (Титан крупнее). */
  readonly scale: number;
  /** Базовая прозрачность тела (Фантом полупрозрачный). */
  readonly alpha: number;
}

export const BOSS_VISUALS: readonly BossVisualDescriptor[] = [
  {
    kind: 'iron-ram',
    title: 'Железный Таран',
    body: ['#c3d2e2', '#7d95ad', '#39485a'],
    glow: '#ff5a3d',
    eye: '#ffd9c9',
    accent: '#ff4d3d',
    pattern: 'plates',
    scale: 1,
    alpha: 1,
  },
  {
    kind: 'toxic-hydra',
    title: 'Токсичная Гидра',
    body: ['#a8ff7a', '#35c95a', '#0d6b32'],
    glow: '#7dff4f',
    eye: '#eaffd0',
    accent: '#b6ff3d',
    pattern: 'drops',
    scale: 1.05,
    alpha: 1,
  },
  {
    kind: 'swarm-queen',
    title: 'Королева Роя',
    body: ['#e0a8ff', '#9a4dff', '#46157a'],
    glow: '#d07dff',
    eye: '#f6e8ff',
    accent: '#ff6ae0',
    pattern: 'crown',
    scale: 0.95,
    alpha: 1,
  },
  {
    kind: 'mirage-phantom',
    title: 'Мираж-Фантом',
    body: ['#b8e8ff', '#6a7dff', '#2a2a86'],
    glow: '#7aa8ff',
    eye: '#e6f4ff',
    accent: '#9a6aff',
    pattern: 'ghost',
    scale: 0.95,
    alpha: 0.72,
  },
  {
    kind: 'ice-emperor',
    title: 'Ледяной Император',
    body: ['#e8fdff', '#5ad8ff', '#145a9e'],
    glow: '#9fe7ff',
    eye: '#ffffff',
    accent: '#d8f6ff',
    pattern: 'crystal',
    scale: 1.08,
    alpha: 1,
  },
  {
    kind: 'neon-titan',
    title: 'Неоновый Титан',
    body: ['#ff5cf4', '#35d8ff', '#ffd24a'],
    glow: '#ff4fd8',
    eye: '#ffffff',
    accent: '#7dffef',
    pattern: 'neon',
    scale: 1.18,
    alpha: 1,
  },
];

const BOSS_VISUAL_TABLE: Readonly<Record<BossKind, BossVisualDescriptor>> = (() => {
  const table: Partial<Record<BossKind, BossVisualDescriptor>> = {};
  for (const descriptor of BOSS_VISUALS) table[descriptor.kind] = descriptor;
  return table as Readonly<Record<BossKind, BossVisualDescriptor>>;
})();

const BOSS_VISUAL_INDEX: Readonly<Record<BossKind, number>> = (() => {
  const table: Partial<Record<BossKind, number>> = {};
  for (let index = 0; index < BOSS_VISUALS.length; index++) {
    const descriptor = BOSS_VISUALS[index];
    if (descriptor !== undefined) table[descriptor.kind] = index;
  }
  return table as Readonly<Record<BossKind, number>>;
})();

export function bossVisual(kind: BossKind): BossVisualDescriptor {
  return BOSS_VISUAL_TABLE[kind];
}

export function bossVisualIndex(kind: BossKind): number {
  return BOSS_VISUAL_INDEX[kind];
}

export interface FoodSetDescriptor {
  readonly id: FoodSet;
  readonly label: string;
  /** Имя группы спрайтов атласа. */
  readonly spriteGroup: 'crystals' | 'neonOrbs' | 'fruits';
  readonly variants: number;
  readonly color: string;
}

export const FOOD_SET_VISUALS: readonly FoodSetDescriptor[] = [
  { id: 'crystals', label: 'Драгоценные кристаллы', spriteGroup: 'crystals', variants: 4, color: '#35a7ff' },
  { id: 'neon', label: 'Неоновые сферы', spriteGroup: 'neonOrbs', variants: 3, color: '#ff5cf4' },
  { id: 'fruits', label: 'Вкусняшки и фрукты', spriteGroup: 'fruits', variants: 3, color: '#ffb347' },
];

const FOOD_SET_TABLE: Readonly<Record<FoodSet, FoodSetDescriptor>> = (() => {
  const table: Partial<Record<FoodSet, FoodSetDescriptor>> = {};
  for (const descriptor of FOOD_SET_VISUALS) table[descriptor.id] = descriptor;
  return table as Readonly<Record<FoodSet, FoodSetDescriptor>>;
})();

export function foodSetVisual(id: FoodSet): FoodSetDescriptor {
  return FOOD_SET_TABLE[id];
}

export interface EventVisualDescriptor {
  readonly kind: EventKind;
  /** Спрайт-иконка атласа для баннера и мини-карты. */
  readonly icon: 'crystal' | 'chest' | 'crown' | 'flash' | 'beam';
  readonly color: string;
}

export const EVENT_VISUALS: readonly EventVisualDescriptor[] = [
  { kind: 'meteor', icon: 'crystal', color: '#7fd4ff' },
  { kind: 'chest', icon: 'chest', color: '#ffd24a' },
  { kind: 'bounty', icon: 'crown', color: '#ffe58a' },
  { kind: 'frenzy', icon: 'flash', color: '#ff8a3d' },
  { kind: 'compression', icon: 'beam', color: '#ff5a5a' },
];

const EVENT_VISUAL_TABLE: Readonly<Record<EventKind, EventVisualDescriptor>> = (() => {
  const table: Partial<Record<EventKind, EventVisualDescriptor>> = {};
  for (const descriptor of EVENT_VISUALS) table[descriptor.kind] = descriptor;
  return table as Readonly<Record<EventKind, EventVisualDescriptor>>;
})();

export function eventVisual(kind: EventKind): EventVisualDescriptor {
  return EVENT_VISUAL_TABLE[kind];
}
