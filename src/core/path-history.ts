/**
 * История пути головы змейки в кольцевом буфере.
 * Координаты точек — Float32Array, кумулятивные длины — Float32Array,
 * суммарная длина и длины сегментов — Float64 (точное накопление без дрейфа).
 * pointAt выполняет бинарный поиск O(log n).
 */
export class PathHistory {
  readonly maxPoints: number;
  readonly minDistance: number;

  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly cum: Float32Array;
  private readonly seg: Float64Array;

  private start: number;
  private points: number;
  private totalLength: number;

  constructor(maxPoints = 4096, minDistance = 2) {
    if (!Number.isInteger(maxPoints) || maxPoints < 2) {
      throw new RangeError(`PathHistory: maxPoints должен быть целым >= 2, получено ${maxPoints}`);
    }
    if (!Number.isFinite(minDistance) || minDistance < 0) {
      throw new RangeError(`PathHistory: minDistance должен быть >= 0, получено ${minDistance}`);
    }
    this.maxPoints = maxPoints;
    this.minDistance = minDistance;
    this.px = new Float32Array(maxPoints);
    this.py = new Float32Array(maxPoints);
    this.cum = new Float32Array(maxPoints);
    this.seg = new Float64Array(maxPoints);
    this.start = 0;
    this.points = 0;
    this.totalLength = 0;
  }

  /** Сброс истории в точку (x, y): одна точка, длина 0. */
  clear(x: number, y: number): void {
    this.start = 0;
    this.points = 1;
    this.totalLength = 0;
    this.px[0] = x;
    this.py[0] = y;
    this.cum[0] = 0;
    this.seg[0] = 0;
  }

  /** Добавляет точку, если сдвиг от последней >= minDistance. */
  push(x: number, y: number): void {
    if (this.points === 0) {
      this.clear(x, y);
      return;
    }
    const newest = (this.start + this.points - 1) % this.maxPoints;
    const dx = x - (this.px[newest] as number);
    const dy = y - (this.py[newest] as number);
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < this.minDistance) return;

    if (this.points < this.maxPoints) {
      const next = (this.start + this.points) % this.maxPoints;
      this.px[next] = x;
      this.py[next] = y;
      this.cum[next] = (this.cum[newest] as number) + d;
      this.seg[next] = d;
      this.points++;
      this.totalLength += d;
    } else {
      const evictedSeg = this.seg[(this.start + 1) % this.maxPoints] as number;
      this.start = (this.start + 1) % this.maxPoints;
      const next = (this.start + this.points - 1) % this.maxPoints;
      this.px[next] = x;
      this.py[next] = y;
      this.cum[next] = (this.cum[newest] as number) + d;
      this.seg[next] = d;
      this.totalLength += d - evictedSeg;
    }

    if ((this.cum[(this.start + this.points - 1) % this.maxPoints] as number) > 1e6) {
      this.rebase();
    }
  }

  get count(): number {
    return this.points;
  }

  get length(): number {
    return this.totalLength;
  }

  /**
   * Точка на расстоянии distanceBack от головы (0 — голова).
   * Возвращает false, если история пуста или дистанция больше длины.
   */
  pointAt(distanceBack: number, out: { x: number; y: number }): boolean {
    if (this.points === 0 || distanceBack < 0 || distanceBack > this.totalLength) return false;
    const newest = (this.start + this.points - 1) % this.maxPoints;
    if (distanceBack >= this.totalLength) {
      out.x = this.px[this.start] as number;
      out.y = this.py[this.start] as number;
      return true;
    }
    if (distanceBack === 0 || this.points === 1) {
      out.x = this.px[newest] as number;
      out.y = this.py[newest] as number;
      return true;
    }
    let target = (this.cum[newest] as number) - distanceBack;
    const oldestCum = this.cumAt(0);
    if (target <= oldestCum) {
      out.x = this.xAt(0);
      out.y = this.yAt(0);
      return true;
    }
    let lo = 0;
    let hi = this.points - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cumAt(mid) <= target) lo = mid;
      else hi = mid - 1;
    }
    const nextIndex = lo + 1 <= this.points - 1 ? lo + 1 : lo;
    const c0 = this.cumAt(lo);
    const x0 = this.xAt(lo);
    const y0 = this.yAt(lo);
    if (nextIndex === lo) {
      out.x = x0;
      out.y = y0;
      return true;
    }
    const c1 = this.cumAt(nextIndex);
    const denom = c1 - c0;
    if (denom <= 0) {
      out.x = x0;
      out.y = y0;
      return true;
    }
    const t = (target - c0) / denom;
    out.x = x0 + (this.xAt(nextIndex) - x0) * t;
    out.y = y0 + (this.yAt(nextIndex) - y0) * t;
    return true;
  }

  /** Точка по индексу от самой старой (0) к самой новой. */
  getPoint(index: number, out: { x: number; y: number }): boolean {
    if (!Number.isInteger(index) || index < 0 || index >= this.points) return false;
    const phys = (this.start + index) % this.maxPoints;
    out.x = this.px[phys] as number;
    out.y = this.py[phys] as number;
    return true;
  }

  private cumAt(index: number): number {
    return this.cum[(this.start + index) % this.maxPoints] as number;
  }

  private xAt(index: number): number {
    return this.px[(this.start + index) % this.maxPoints] as number;
  }

  private yAt(index: number): number {
    return this.py[(this.start + index) % this.maxPoints] as number;
  }

  private rebase(): void {
    const base = this.cum[this.start] as number;
    if (base === 0) return;
    for (let i = 0; i < this.points; i++) {
      const phys = (this.start + i) % this.maxPoints;
      this.cum[phys] = (this.cum[phys] as number) - base;
    }
  }
}
