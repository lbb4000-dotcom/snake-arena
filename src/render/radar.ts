/**
 * Радар лута (этап 4Б): поиск 2–3 самых «жирных» куч предметов и стрелки
 * у краёв экрана. Чистый модуль без DOM: координаты экрана передаются
 * аргументами, все буферы переиспользуются.
 */
import type { LootItem, LootPool } from '../game/loot';

export const RADAR_MAX_HEAPS = 3;
export const RADAR_CELL_SIZE = 420;
export const RADAR_EDGE_MARGIN = 46;

export interface RadarHeap {
  x: number;
  y: number;
  weight: number;
  count: number;
}

export interface RadarArrow {
  /** Позиция стрелки у края экрана. */
  x: number;
  y: number;
  /** Угол направления на кучу, радианы. */
  angle: number;
  /** Экранная дистанция до цели, px. */
  distance: number;
  /** Цель уже видна на экране — стрелка не нужна. */
  onScreen: boolean;
}

export function createRadarHeap(): RadarHeap {
  return { x: 0, y: 0, weight: 0, count: 0 };
}

export function createRadarArrow(): RadarArrow {
  return { x: 0, y: 0, angle: 0, distance: 0, onScreen: false };
}

/** Вес предмета для радара: кристаллы — масса, валюта/зелья — эквивалент. */
export function lootWeight(item: LootItem): number {
  if (!item.active) return 0;
  switch (item.kind) {
    case 'crystal':
      return item.mass > 0 ? item.mass : 1;
    case 'coin':
      return 1;
    case 'potion':
      return 2;
    case 'shield':
    case 'cryo':
      return 3;
  }
}

const HASH_CAPACITY = 1024;
const HASH_MASK = HASH_CAPACITY - 1;
const CELL_OFFSET = 16384;

/**
 * Сканер куч с фиксированными буферами: один проход по пулу лута, хеш-таблица
 * ячеек и выбор top-N вставкой. scan() не аллоцирует.
 */
export class LootHeapScanner {
  private readonly keys = new Int32Array(HASH_CAPACITY);
  private readonly stamps = new Int32Array(HASH_CAPACITY);
  private readonly weights = new Float64Array(HASH_CAPACITY);
  private readonly sumX = new Float64Array(HASH_CAPACITY);
  private readonly sumY = new Float64Array(HASH_CAPACITY);
  private readonly counts = new Int32Array(HASH_CAPACITY);
  private generation = 0;

  /** Заполняет out (до maxHeaps) и возвращает число куч. */
  scan(loot: LootPool, maxHeaps: number, out: readonly RadarHeap[]): number {
    const limit = Math.max(0, Math.min(maxHeaps, out.length));
    if (limit === 0) return 0;
    this.generation++;
    if (this.generation > 0x3fffffff) {
      this.stamps.fill(0);
      this.generation = 1;
    }
    const generation = this.generation;
    const cellSize = RADAR_CELL_SIZE;

    for (let i = 0; i < loot.capacity; i++) {
      const item = loot.getItem(i);
      if (!item.active) continue;
      const weight = lootWeight(item);
      if (weight <= 0) continue;
      const cellX = Math.floor(item.x / cellSize) + CELL_OFFSET;
      const cellY = Math.floor(item.y / cellSize) + CELL_OFFSET;
      const key = cellX * 32768 + cellY;
      let slot = (Math.imul(key, 0x9e3779b1) >>> 0) & HASH_MASK;
      for (;;) {
        if (this.stamps[slot] !== generation) {
          this.stamps[slot] = generation;
          this.keys[slot] = key;
          this.weights[slot] = weight;
          this.sumX[slot] = item.x * weight;
          this.sumY[slot] = item.y * weight;
          this.counts[slot] = 1;
          break;
        }
        if (this.keys[slot] === key) {
          const total = (this.weights[slot] as number) + weight;
          this.weights[slot] = total;
          this.sumX[slot] = (this.sumX[slot] as number) + item.x * weight;
          this.sumY[slot] = (this.sumY[slot] as number) + item.y * weight;
          this.counts[slot] = (this.counts[slot] as number) + 1;
          break;
        }
        slot = (slot + 1) & HASH_MASK;
      }
    }

    let found = 0;
    for (let slot = 0; slot < HASH_CAPACITY; slot++) {
      if (this.stamps[slot] !== generation) continue;
      const weight = this.weights[slot] as number;
      if (weight <= 0) continue;
      if (found >= limit && weight <= (out[limit - 1]?.weight ?? 0)) continue;
      let index = found < limit ? found : limit - 1;
      while (index > 0) {
        const previous = out[index - 1];
        if (previous === undefined || previous.weight >= weight) break;
        index--;
      }
      const last = found < limit ? found : limit - 1;
      for (let j = last; j > index; j--) {
        const from = out[j - 1];
        const to = out[j];
        if (from === undefined || to === undefined) break;
        to.x = from.x;
        to.y = from.y;
        to.weight = from.weight;
        to.count = from.count;
      }
      const target = out[index];
      if (target === undefined) continue;
      target.x = (this.sumX[slot] as number) / weight;
      target.y = (this.sumY[slot] as number) / weight;
      target.weight = weight;
      target.count = this.counts[slot] as number;
      if (found < limit) found++;
    }
    return found;
  }
}

/**
 * Стрелка от игрока к цели с клампом к прямоугольнику экрана. Если цель
 * внутри safe-area, onScreen = true и стрелка стоит на цели.
 */
export function computeRadarArrow(
  playerX: number,
  playerY: number,
  targetX: number,
  targetY: number,
  width: number,
  height: number,
  margin: number,
  out: RadarArrow,
): RadarArrow {
  const dx = targetX - playerX;
  const dy = targetY - playerY;
  const distance = Math.sqrt(dx * dx + dy * dy);
  out.distance = distance;
  if (distance < 1e-6) {
    out.x = playerX;
    out.y = playerY;
    out.angle = 0;
    out.onScreen = true;
    return out;
  }
  out.angle = Math.atan2(dy, dx);
  const safe = Number.isFinite(margin) ? Math.max(0, margin) : 0;
  const minX = safe;
  const minY = safe;
  const maxX = Math.max(minX, width - safe);
  const maxY = Math.max(minY, height - safe);
  if (targetX >= minX && targetX <= maxX && targetY >= minY && targetY <= maxY) {
    out.x = targetX;
    out.y = targetY;
    out.onScreen = true;
    return out;
  }
  let t = Number.POSITIVE_INFINITY;
  if (dx > 1e-9) t = Math.min(t, (maxX - playerX) / dx);
  else if (dx < -1e-9) t = Math.min(t, (minX - playerX) / dx);
  if (dy > 1e-9) t = Math.min(t, (maxY - playerY) / dy);
  else if (dy < -1e-9) t = Math.min(t, (minY - playerY) / dy);
  if (!Number.isFinite(t) || t < 0) t = 0;
  out.x = Math.max(minX, Math.min(maxX, playerX + dx * t));
  out.y = Math.max(minY, Math.min(maxY, playerY + dy * t));
  out.onScreen = false;
  return out;
}
