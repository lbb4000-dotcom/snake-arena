/**
 * Магнит: притягивает лут в радиусе 600 к голове со скоростью до 900 px/s.
 * Буфер запроса фиксированный, аллокаций в apply нет.
 */
import type { Actor } from './actor';
import type { LootPool } from './loot';

export const MAGNET_RADIUS = 600;
export const MAGNET_MAX_SPEED = 900;
const DEFAULT_BUFFER_SIZE = 512;

export class MagnetSystem {
  private readonly buffer: Int32Array;

  constructor(bufferSize = DEFAULT_BUFFER_SIZE) {
    if (!Number.isInteger(bufferSize) || bufferSize <= 0) {
      throw new RangeError(`MagnetSystem: bufferSize должен быть целым > 0, получено ${bufferSize}`);
    }
    this.buffer = new Int32Array(bufferSize);
  }

  /** Возвращает число притянутых предметов. */
  apply(actor: Actor, loot: LootPool, dt: number): number {
    if (!actor.alive || !actor.effects.magnet || !Number.isFinite(dt) || dt <= 0) return 0;
    const head = actor.snake;
    const found = loot.grid.queryCircle(head.x, head.y, MAGNET_RADIUS, this.buffer);
    let moved = 0;
    for (let i = 0; i < found; i++) {
      const item = loot.getItem(this.buffer[i] as number);
      if (!item.active) continue;
      const dx = head.x - item.x;
      const dy = head.y - item.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < 1e-6) continue;
      const dist = Math.sqrt(distSq);
      const speed = Math.min(MAGNET_MAX_SPEED, dist / dt);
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
