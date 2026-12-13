/**
 * Зелья этапа 2: шесть типов, независимые таймеры в Float32Array.
 * Апдейт и применение не выполняют аллокаций.
 */
export type PotionKind = 'magnet' | 'mass' | 'turbo' | 'maneuver' | 'eagle' | 'radar';

export const POTION_COUNT = 6;

export const POTION_KINDS: readonly PotionKind[] = [
  'magnet',
  'mass',
  'turbo',
  'maneuver',
  'eagle',
  'radar',
];

/** Базовые длительности в секундах, порядок совпадает с POTION_KINDS. */
export const POTION_DURATIONS: readonly number[] = [8, 10, 6, 8, 8, 10];

const POTION_INDEX: Readonly<Record<PotionKind, number>> = {
  magnet: 0,
  mass: 1,
  turbo: 2,
  maneuver: 3,
  eagle: 4,
  radar: 5,
};

export function potionIndex(kind: PotionKind): number {
  return POTION_INDEX[kind];
}

export function potionKindAt(index: number): PotionKind {
  const kind = POTION_KINDS[index];
  if (kind === undefined) {
    throw new RangeError(`PotionState: индекс зелья ${index} вне диапазона [0, ${POTION_COUNT})`);
  }
  return kind;
}

export class PotionState {
  readonly timers: Float32Array;
  durationScale: number;

  constructor(durationScale = 1) {
    if (!Number.isFinite(durationScale) || durationScale <= 0) {
      throw new RangeError(`PotionState: durationScale должен быть > 0, получено ${durationScale}`);
    }
    this.timers = new Float32Array(POTION_COUNT);
    this.durationScale = durationScale;
  }

  /** Тот же тип продлевает таймер до max(остаток, база * scale). */
  apply(kind: PotionKind, scale = this.durationScale): void {
    const index = potionIndex(kind);
    const base = POTION_DURATIONS[index] as number;
    const duration = base * (Number.isFinite(scale) && scale > 0 ? scale : 1);
    if (duration > (this.timers[index] as number)) {
      this.timers[index] = duration;
    }
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (let i = 0; i < POTION_COUNT; i++) {
      const value = this.timers[i] as number;
      if (value <= 0) continue;
      const next = value - dt;
      this.timers[i] = next > 0 ? next : 0;
    }
  }

  clear(): void {
    this.timers.fill(0);
  }

  isActive(kind: PotionKind): boolean {
    return (this.timers[potionIndex(kind)] as number) > 0;
  }

  get magnet(): boolean {
    return (this.timers[0] as number) > 0;
  }

  get mass(): boolean {
    return (this.timers[1] as number) > 0;
  }

  get turbo(): boolean {
    return (this.timers[2] as number) > 0;
  }

  get maneuver(): boolean {
    return (this.timers[3] as number) > 0;
  }

  get eagleEye(): boolean {
    return (this.timers[4] as number) > 0;
  }

  get lootRadar(): boolean {
    return (this.timers[5] as number) > 0;
  }

  get massMultiplier(): number {
    return (this.timers[1] as number) > 0 ? 5 : 1;
  }
}
