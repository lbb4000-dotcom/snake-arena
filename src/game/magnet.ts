/**
 * Магнит: притягивает лут в радиусе 600 к голове со скоростью до 900 px/s.
 * Апгрейд гаража масштабирует радиус и скорость притяжения через
 * `configure`; дефолт 1 сохраняет базовое поведение. Буфер запроса
 * фиксированный, аллокаций в apply нет.
 */
import type { Actor } from './actor';
import type { LootPool } from './loot';

export const MAGNET_RADIUS = 600;
export const MAGNET_MAX_SPEED = 900;
const DEFAULT_BUFFER_SIZE = 512;

function positiveScale(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

export class MagnetSystem {
  private readonly buffer: Int32Array;
  private radiusScale = 1;
  private speedScale = 1;

  constructor(bufferSize = DEFAULT_BUFFER_SIZE) {
    if (!Number.isInteger(bufferSize) || bufferSize <= 0) {
      throw new RangeError(`MagnetSystem: bufferSize должен быть целым > 0, получено ${bufferSize}`);
    }
    this.buffer = new Int32Array(bufferSize);
  }

  /** Масштаб радиуса и скорости притяжения (апгрейд `magnet`). */
  configure(radiusScale: number, speedScale = radiusScale): void {
    this.radiusScale = positiveScale(radiusScale);
    this.speedScale = positiveScale(speedScale);
  }

  get radius(): number {
    return MAGNET_RADIUS * this.radiusScale;
  }

  get maxSpeed(): number {
    return MAGNET_MAX_SPEED * this.speedScale;
  }

  /** Возвращает число притянутых предметов. */
  apply(actor: Actor, loot: LootPool, dt: number): number {
    if (!actor.alive || !actor.effects.magnet || !Number.isFinite(dt) || dt <= 0) return 0;
    return this.pull(actor, loot, dt, this.radius * actor.reachScale, this.maxSpeed);
  }

  /**
   * Пассивный магнит перка «Квантовый пылесос»: работает без зелья магнита,
   * радиус = базовый радиус с учётом эволюции + `radiusBonus`, скорость
   * ограничена `maxSpeed`. Без аллокаций, буфер фиксированный.
   */
  applyPassive(
    actor: Actor,
    loot: LootPool,
    dt: number,
    radiusBonus: number,
    maxSpeed: number,
  ): number {
    if (!actor.alive || !Number.isFinite(dt) || dt <= 0) return 0;
    const bonus = Number.isFinite(radiusBonus) && radiusBonus > 0 ? radiusBonus : 0;
    const speed = Number.isFinite(maxSpeed) && maxSpeed > 0 ? maxSpeed : this.maxSpeed;
    return this.pull(actor, loot, dt, this.radius * actor.reachScale + bonus, speed);
  }

  /**
   * Точечное притяжение лута к произвольной точке (экипировка 7В: пассивное
   * ядро магнита и вихрь у хвоста). Без аллокаций, фиксированный буфер.
   */
  applyPull(
    x: number,
    y: number,
    loot: LootPool,
    dt: number,
    radius: number,
    maxSpeed: number,
  ): number {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(dt) || dt <= 0) return 0;
    if (!Number.isFinite(radius) || radius <= 0) return 0;
    const speedLimit = Number.isFinite(maxSpeed) && maxSpeed > 0 ? maxSpeed : MAGNET_MAX_SPEED;
    return this.pullAt(x, y, loot, dt, radius, speedLimit);
  }

  private pull(
    actor: Actor,
    loot: LootPool,
    dt: number,
    radius: number,
    maxSpeed: number,
  ): number {
    const head = actor.snake;
    return this.pullAt(head.x, head.y, loot, dt, radius, maxSpeed);
  }

  private pullAt(
    x: number,
    y: number,
    loot: LootPool,
    dt: number,
    radius: number,
    maxSpeed: number,
  ): number {
    const found = loot.grid.queryCircle(x, y, radius, this.buffer);
    let moved = 0;
    for (let i = 0; i < found; i++) {
      const item = loot.getItem(this.buffer[i] as number);
      if (!item.active) continue;
      const dx = x - item.x;
      const dy = y - item.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < 1e-6) continue;
      const dist = Math.sqrt(distSq);
      const speed = Math.min(maxSpeed, dist / dt);
      const inv = 1 / dist;
      const travel = Math.min(dist, speed * dt);
      item.vx = dx * inv * speed;
      item.vy = dy * inv * speed;
      item.x += dx * inv * travel;
      item.y += dy * inv * travel;
      loot.updateGrid(item);
      moved++;
    }
    return moved;
  }
}
