/**
 * Детерминированный генератор псевдослучайных чисел (mulberry32).
 * Состояние — 32 бита, результат воспроизводим на любой платформе.
 */
const DEFAULT_SEED = 0x9e3779b9;

export class Rng {
  private currentState: number;
  private initialSeed: number;

  constructor(seed?: number) {
    const s = seed === undefined ? DEFAULT_SEED : seed;
    this.initialSeed = s >>> 0;
    this.currentState = this.initialSeed | 0;
  }

  /** Следующее значение в диапазоне [0, 1). */
  next(): number {
    let t = (this.currentState = (this.currentState + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Вещественное значение в диапазоне [min, max). */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Целое значение в диапазоне [min, max] включительно. */
  int(min: number, max: number): number {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }

  /** Вероятностный исход с вероятностью p. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** Случайный элемент непустого массива. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new RangeError('Rng.pick: массив пуст');
    }
    return items[this.int(0, items.length - 1)] as T;
  }

  /** Перезапуск последовательности с новым seed. */
  reset(seed: number): void {
    this.initialSeed = seed >>> 0;
    this.currentState = this.initialSeed | 0;
  }

  /** Исходное зерно генератора. */
  get seed(): number {
    return this.initialSeed;
  }

  /** Текущее 32-битное состояние (беззнаковое) для хэширования. */
  get state(): number {
    return this.currentState >>> 0;
  }
}
