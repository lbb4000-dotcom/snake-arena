/**
 * Круглая арена с центром в (0, 0). Радиус может уменьшаться
 * («Королевское сжатие»), поэтому хранится как изменяемое поле.
 */
import type { Rng } from './rng';

export class Arena {
  private currentRadius: number;

  constructor(radius = 2800) {
    if (!Number.isFinite(radius) || radius <= 0) {
      throw new RangeError(`Arena: радиус должен быть > 0, получено ${radius}`);
    }
    this.currentRadius = radius;
  }

  get radius(): number {
    return this.currentRadius;
  }

  set radius(v: number) {
    if (!Number.isFinite(v) || v <= 0) {
      throw new RangeError(`Arena.radius: радиус должен быть > 0, получено ${v}`);
    }
    this.currentRadius = v;
  }

  /** Точка внутри арены с учётом отступа. Граница включительно. */
  isInside(x: number, y: number, margin = 0): boolean {
    const limit = this.currentRadius - margin;
    if (limit < 0) return false;
    return x * x + y * y <= limit * limit;
  }

  /** Расстояние от точки до границы; отрицательно снаружи. */
  distanceToEdge(x: number, y: number): number {
    return this.currentRadius - Math.sqrt(x * x + y * y);
  }

  /** Прижимает точку внутрь арены с отступом margin. */
  clampInto(x: number, y: number, margin: number, out: { x: number; y: number }): void {
    const limit = Math.max(0, this.currentRadius - margin);
    const d = Math.sqrt(x * x + y * y);
    if (d <= limit || d === 0) {
      out.x = x;
      out.y = y;
      return;
    }
    const scale = limit / d;
    out.x = x * scale;
    out.y = y * scale;
  }

  /**
   * Детерминированная случайная точка внутри арены.
   * minRadiusFraction ограничивает точку кольцом [r * fraction, r].
   */
  randomPointInto(rng: Rng, out: { x: number; y: number }, minRadiusFraction = 0): void {
    const fraction = Math.min(1, Math.max(0, minRadiusFraction));
    const angle = rng.range(0, Math.PI * 2);
    const minSq = fraction * fraction;
    const radius = Math.sqrt(minSq + rng.next() * (1 - minSq)) * this.currentRadius;
    out.x = Math.cos(angle) * radius;
    out.y = Math.sin(angle) * radius;
  }
}
