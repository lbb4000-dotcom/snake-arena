/**
 * Внутриматчевые квантовые перки этапа 7Б: шесть определений, выбор 1 из 3
 * при первом достижении Ур. 3, 5 и 7 за забег, маска выданных порогов и
 * состояние эффектов (таймеры, пул искр, орбитальный щит).
 *
 * Модуль чистый: без DOM, таймеров и Math.random. Случайность выдачи идёт
 * только через переданный `Rng`; состояние и пул искр — типизированные
 * массивы фиксированной длины, аллокаций в шаге нет.
 */
import type { Rng } from '../core/rng';

export type PerkId =
  | 'fire-trail'
  | 'shock-aura'
  | 'quantum-vacuum'
  | 'armor-tail'
  | 'energy-vampire'
  | 'orbital-shield';

export interface PerkDefinition {
  readonly id: PerkId;
  readonly index: number;
  readonly title: string;
  readonly description: string;
  readonly color: string;
  /** Геометрический символ для карточки выбора (без эмодзи). */
  readonly symbol: string;
}

export const PERK_COUNT = 6;
export const PERK_CHOICES = 3;
/** Уровни эволюции, при первом достижении которых выдаётся выбор перка. */
export const PERK_OFFER_LEVELS: readonly number[] = [3, 5, 7];
export const PERK_OFFER_THRESHOLD_COUNT = PERK_OFFER_LEVELS.length;

/** Огненный след. */
export const FIRE_TRAIL_INTERVAL = 0.3;
export const FIRE_TRAIL_LIFE = 2;
export const FIRE_TRAIL_RADIUS = 28;
export const FIRE_TRAIL_POOL = 12;
/** Замедление мелкого преследователя при контакте с искрой, секунды. */
export const FIRE_TRAIL_SLOW_DURATION = 0.8;

/** Шоковая аура. */
export const SHOCK_AURA_INTERVAL = 3;
export const SHOCK_AURA_RADIUS = 220;
export const SHOCK_AURA_FLASH = 0.28;

/** Квантовый пылесос. */
export const QUANTUM_VACUUM_RADIUS_BONUS = 150;
export const QUANTUM_VACUUM_SPEED = 450;

/** Бронебойный хвост: монеты ×1.4 и +40 единиц энергии за убийство/снятие брони. */
export const ARMOR_TAIL_COIN_MULTIPLIER = 1.4;
export const ARMOR_TAIL_ENERGY_BONUS = 40;

/** Орбитальный щит. */
export const ORBITAL_SHIELD_ORBIT_BONUS = 30;
export const ORBITAL_SHIELD_SPEED = 3.2;
export const ORBITAL_SHIELD_HIT_RADIUS = 14;

export const PERK_DEFINITIONS: readonly PerkDefinition[] = [
  {
    id: 'fire-trail',
    index: 0,
    title: 'Огненный след',
    description:
      'Искры за хвостом (каждые 0.3 с, жизнь 2 с) замедляют мелких преследователей и сжигают змеёнышей.',
    color: '#ff7a2f',
    symbol: '▲',
  },
  {
    id: 'shock-aura',
    index: 1,
    title: 'Шоковая аура',
    description:
      'Раз в 3 с молния бьёт в ближайшего миньона или змеёныша в радиусе 220 и выбивает из него дроп.',
    color: '#35d8ff',
    symbol: 'ϟ',
  },
  {
    id: 'quantum-vacuum',
    index: 2,
    title: 'Квантовый пылесос',
    description:
      'Постоянный пассивный магнит: +150 px к радиусу и притяжение со скоростью 450 px/с.',
    color: '#b46cff',
    symbol: '◎',
  },
  {
    id: 'armor-tail',
    index: 3,
    title: 'Бронебойный хвост',
    description:
      '+40% монет за убийства и +40 единиц энергии буста за убийство и снятие брони босса.',
    color: '#ffd24a',
    symbol: '➤',
  },
  {
    id: 'energy-vampire',
    index: 4,
    title: 'Энерго-вампир',
    description: 'Каждое убийство врага мгновенно восстанавливает энергию буста до 100%.',
    color: '#ff4fd8',
    symbol: '♦',
  },
  {
    id: 'orbital-shield',
    index: 5,
    title: 'Орбитальный щит',
    description:
      'Шар вращается вокруг головы и на контакте сбивает ледяные снаряды Императора и миньонов.',
    color: '#4fe0c0',
    symbol: '⬤',
  },
];

const PERK_BY_ID: ReadonlyMap<string, PerkDefinition> = new Map(
  PERK_DEFINITIONS.map((definition) => [definition.id, definition]),
);

export function perkById(id: string): PerkDefinition | null {
  return PERK_BY_ID.get(id) ?? null;
}

export function perkIndexById(id: string): number {
  const definition = PERK_BY_ID.get(id);
  return definition === undefined ? -1 : definition.index;
}

/** Бит порога выдачи (Ур. 3 → бит 0, Ур. 5 → бит 1, Ур. 7 → бит 2). */
export function offerThresholdBit(level: number): number {
  if (level === PERK_OFFER_LEVELS[0]) return 0;
  if (level === PERK_OFFER_LEVELS[1]) return 1;
  if (level === PERK_OFFER_LEVELS[2]) return 2;
  return -1;
}

export function thresholdForBit(bit: number): number {
  if (bit === 0) return PERK_OFFER_LEVELS[0] as number;
  if (bit === 1) return PERK_OFFER_LEVELS[1] as number;
  if (bit === 2) return PERK_OFFER_LEVELS[2] as number;
  return 0;
}

/** Временный буфер для детерминированной выборки без аллокаций. */
const offerScratch = new Int8Array(PERK_COUNT);

/**
 * Состояние перков забега. Поля читаются `World` и `stateHash`; изменение —
 * только методами этого класса. Маска порогов `levelMask` не сбрасывается
 * при потере уровня: повторно выбор на том же пороге не выдаётся.
 */
export class PerkState {
  /** Биты выданных порогов (Ур. 3/5/7). */
  levelMask = 0;
  /** Биты полученных перков (6 штук). */
  ownedMask = 0;
  /** Предложенные слоты (индексы перков) и порог, 0 — выбора нет. */
  offerA = -1;
  offerB = -1;
  offerC = -1;
  offerThreshold = 0;
  /** Таймеры эффектов. */
  fireTrailTimer = 0;
  shockTimer = 0;
  /** Угол шара орбитального щита, радианы. */
  shieldAngle = 0;
  /** Визуал молнии: серийный номер и остаток вспышки. */
  shockSerial = 0;
  shockFlash = 0;
  shockX = 0;
  shockY = 0;
  /** Пул искр огненного следа (≤12). */
  private readonly sparkX = new Float64Array(FIRE_TRAIL_POOL);
  private readonly sparkY = new Float64Array(FIRE_TRAIL_POOL);
  private readonly sparkAge = new Float64Array(FIRE_TRAIL_POOL);
  private readonly sparkActive = new Uint8Array(FIRE_TRAIL_POOL);
  private sparkCursor = 0;
  private sparkCountValue = 0;

  get awaitingChoice(): boolean {
    return this.offerThreshold > 0;
  }

  get sparkCount(): number {
    return this.sparkCountValue;
  }

  get ownedCount(): number {
    let count = 0;
    for (let i = 0; i < PERK_COUNT; i++) {
      if ((this.ownedMask & (1 << i)) !== 0) count++;
    }
    return count;
  }

  has(index: number): boolean {
    return index >= 0 && index < PERK_COUNT && (this.ownedMask & (1 << index)) !== 0;
  }

  hasId(id: PerkId): boolean {
    return this.has(perkIndexById(id));
  }

  /** Сброс всего состояния (новый забег). */
  reset(): void {
    this.levelMask = 0;
    this.ownedMask = 0;
    this.offerA = -1;
    this.offerB = -1;
    this.offerC = -1;
    this.offerThreshold = 0;
    this.fireTrailTimer = 0;
    this.shockTimer = 0;
    this.shieldAngle = 0;
    this.shockSerial = 0;
    this.shockFlash = 0;
    this.shockX = 0;
    this.shockY = 0;
    this.clearSparks();
  }

  /** Сброс только таймеров и визуала (например, смена уровня кампании). */
  clearTransient(): void {
    this.fireTrailTimer = 0;
    this.shockTimer = 0;
    this.shockFlash = 0;
    this.clearSparks();
  }

  /**
   * Отмечает порог выданным и детерминированно выбирает 3 разных перка из
   * ещё не полученных через `Rng`. Возвращает true, если выбор создан.
   */
  rollOffer(rng: Rng, threshold: number): boolean {
    const bit = offerThresholdBit(threshold);
    if (bit < 0 || bit > 2) return false;
    if ((this.levelMask & (1 << bit)) !== 0) return false;
    this.levelMask |= 1 << bit;
    let poolSize = 0;
    for (let i = 0; i < PERK_COUNT; i++) {
      if ((this.ownedMask & (1 << i)) !== 0) continue;
      offerScratch[poolSize] = i;
      poolSize++;
    }
    if (poolSize === 0) return false;
    let a = -1;
    let b = -1;
    let c = -1;
    for (let slot = 0; slot < PERK_CHOICES && poolSize > 0; slot++) {
      const pick = rng.int(0, poolSize - 1);
      const chosen = offerScratch[pick] as number;
      if (slot === 0) a = chosen;
      else if (slot === 1) b = chosen;
      else c = chosen;
      poolSize--;
      offerScratch[pick] = offerScratch[poolSize] as number;
    }
    this.offerA = a;
    this.offerB = b;
    this.offerC = c;
    this.offerThreshold = threshold;
    return true;
  }

  /** Индекс перка в слоте 0..2 (или -1). */
  offerAt(slot: number): number {
    if (slot === 0) return this.offerA;
    if (slot === 1) return this.offerB;
    if (slot === 2) return this.offerC;
    return -1;
  }

  /** Выбор слота 0..2: выдаёт перк и снимает предложение. */
  choose(slot: number): number {
    if (!this.awaitingChoice) return -1;
    const index = this.offerAt(slot);
    if (index < 0 || index >= PERK_COUNT) return -1;
    this.ownedMask |= 1 << index;
    this.offerA = -1;
    this.offerB = -1;
    this.offerC = -1;
    this.offerThreshold = 0;
    if (index === 0) this.fireTrailTimer = 0;
    if (index === 1) this.shockTimer = 0;
    return index;
  }

  /** Помещает искру в пул (вытесняя самую старую при переполнении). */
  spawnSpark(x: number, y: number): void {
    const index = this.sparkCursor;
    this.sparkCursor = (this.sparkCursor + 1) % FIRE_TRAIL_POOL;
    if (this.sparkActive[index] === 0) this.sparkCountValue++;
    this.sparkActive[index] = 1;
    this.sparkX[index] = Number.isFinite(x) ? x : 0;
    this.sparkY[index] = Number.isFinite(y) ? y : 0;
    this.sparkAge[index] = 0;
  }

  /** Старение искр; истёкшие (≥ FIRE_TRAIL_LIFE) освобождаются. */
  updateSparks(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (let i = 0; i < FIRE_TRAIL_POOL; i++) {
      if (this.sparkActive[i] === 0) continue;
      const age = (this.sparkAge[i] as number) + dt;
      if (age >= FIRE_TRAIL_LIFE) {
        this.sparkActive[i] = 0;
        this.sparkCountValue--;
        continue;
      }
      this.sparkAge[i] = age;
    }
  }

  clearSparks(): void {
    this.sparkActive.fill(0);
    this.sparkAge.fill(0);
    this.sparkCountValue = 0;
    this.sparkCursor = 0;
  }

  isSparkActive(index: number): boolean {
    return index >= 0 && index < FIRE_TRAIL_POOL && this.sparkActive[index] === 1;
  }

  sparkXAt(index: number): number {
    return this.isSparkActive(index) ? (this.sparkX[index] as number) : 0;
  }

  sparkYAt(index: number): number {
    return this.isSparkActive(index) ? (this.sparkY[index] as number) : 0;
  }

  sparkAgeAt(index: number): number {
    return this.isSparkActive(index) ? (this.sparkAge[index] as number) : 0;
  }
}

/** Снимок перков для рендера (объект переиспользуется). */
export interface PerkVisualState {
  ownedMask: number;
  levelMask: number;
  sparkCount: number;
  sparks: { x: number; y: number; age: number }[];
  shieldActive: boolean;
  shieldX: number;
  shieldY: number;
  shieldRadius: number;
  shockFlash: number;
  shockX: number;
  shockY: number;
  shockSerial: number;
  shockTimerRatio: number;
  awaitingChoice: boolean;
}

export function createPerkVisualState(): PerkVisualState {
  const sparks: { x: number; y: number; age: number }[] = new Array(FIRE_TRAIL_POOL);
  for (let i = 0; i < sparks.length; i++) sparks[i] = { x: 0, y: 0, age: 0 };
  return {
    ownedMask: 0,
    levelMask: 0,
    sparkCount: 0,
    sparks,
    shieldActive: false,
    shieldX: 0,
    shieldY: 0,
    shieldRadius: 0,
    shockFlash: 0,
    shockX: 0,
    shockY: 0,
    shockSerial: 0,
    shockTimerRatio: 0,
    awaitingChoice: false,
  };
}
