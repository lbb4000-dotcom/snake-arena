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
  exclusions?: RadarExclusions,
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
  if (exclusions !== undefined) applyRadarExclusions(out, width, height, margin, exclusions);
  return out;
}

/* ===== Этап 7А: запретные зоны стрелок (BOOST, пауза, верхние иконки/таймеры) ===== */

export interface RadarRectZone {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RadarCircleZone {
  x: number;
  y: number;
  r: number;
}

/** Набор запретных зон в screen-координатах (массивы переиспользуются). */
export interface RadarExclusions {
  readonly rects: readonly RadarRectZone[];
  readonly circles: readonly RadarCircleZone[];
  /** Дополнительный отступ вокруг зон (радиус стрелки + зазор), px. */
  padding: number;
}

export const RADAR_ZONE_PADDING = 20;

export function createRadarRectZone(): RadarRectZone {
  return { x: 0, y: 0, w: 0, h: 0 };
}

export function createRadarCircleZone(): RadarCircleZone {
  return { x: 0, y: 0, r: 0 };
}

function clampZoneValue(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function insideRect(x: number, y: number, z: RadarRectZone, pad: number): boolean {
  return x > z.x - pad && x < z.x + z.w + pad && y > z.y - pad && y < z.y + z.h + pad;
}

function insideCircle(x: number, y: number, c: RadarCircleZone, r: number): boolean {
  const dx = x - c.x;
  const dy = y - c.y;
  return dx * dx + dy * dy < r * r;
}

function inAnyZone(
  x: number,
  y: number,
  exclusions: RadarExclusions,
  pad: number,
): boolean {
  for (let i = 0; i < exclusions.rects.length; i++) {
    const z = exclusions.rects[i];
    if (z !== undefined && insideRect(x, y, z, pad)) return true;
  }
  for (let i = 0; i < exclusions.circles.length; i++) {
    const c = exclusions.circles[i];
    if (c !== undefined && insideCircle(x, y, c, Math.max(0, c.r + pad))) return true;
  }
  return false;
}

/**
 * Сдвигает стрелку из запретных зон (прямоугольники и круги) к ближайшей
 * свободной точке внутри safe-area. Не аллоцирует, меняет только x/y.
 * Возвращает true, если позиция изменилась.
 */
export function applyRadarExclusions(
  arrow: RadarArrow,
  width: number,
  height: number,
  margin: number,
  exclusions: RadarExclusions,
): boolean {
  const safe = Number.isFinite(margin) ? Math.max(0, margin) : 0;
  const minX = safe;
  const minY = safe;
  const maxX = Math.max(minX, (Number.isFinite(width) ? width : 0) - safe);
  const maxY = Math.max(minY, (Number.isFinite(height) ? height : 0) - safe);
  const pad = Number.isFinite(exclusions.padding) ? Math.max(0, exclusions.padding) : 0;
  let x = clampZoneValue(Number.isFinite(arrow.x) ? arrow.x : minX, minX, maxX);
  let y = clampZoneValue(Number.isFinite(arrow.y) ? arrow.y : minY, minY, maxY);
  const startX = x;
  const startY = y;

  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (let i = 0; i < exclusions.rects.length; i++) {
      const z = exclusions.rects[i];
      if (z === undefined || !insideRect(x, y, z, pad)) continue;
      const edgeL = clampZoneValue(z.x - pad, minX, maxX);
      const edgeR = clampZoneValue(z.x + z.w + pad, minX, maxX);
      const edgeT = clampZoneValue(z.y - pad, minY, maxY);
      const edgeB = clampZoneValue(z.y + z.h + pad, minY, maxY);
      const ySafe = clampZoneValue(y, minY, maxY);
      const xSafe = clampZoneValue(x, minX, maxX);
      let bestX = x;
      let bestY = y;
      let bestScore = Infinity;
      for (let k = 0; k < 4; k++) {
        let cx = xSafe;
        let cy = ySafe;
        if (k === 0) cx = edgeL;
        else if (k === 1) cx = edgeR;
        else if (k === 2) cy = edgeT;
        else cy = edgeB;
        if (insideRect(cx, cy, z, pad)) continue;
        const dx = cx - x;
        const dy = cy - y;
        const dist = dx * dx + dy * dy + (inAnyZone(cx, cy, exclusions, pad) ? 1e9 : 0);
        if (dist < bestScore) {
          bestScore = dist;
          bestX = cx;
          bestY = cy;
        }
      }
      if (bestScore < Infinity) {
        x = bestX;
        y = bestY;
        moved = true;
      }
    }
    for (let i = 0; i < exclusions.circles.length; i++) {
      const c = exclusions.circles[i];
      if (c === undefined) continue;
      const r = Math.max(0, c.r + pad);
      if (!insideCircle(x, y, c, r)) continue;
      const dx = x - c.x;
      const dy = y - c.y;
      const d2 = dx * dx + dy * dy;
      let nx: number;
      let ny: number;
      if (d2 > 1e-9) {
        const dist = Math.sqrt(d2);
        nx = clampZoneValue(c.x + (dx / dist) * r, minX, maxX);
        ny = clampZoneValue(c.y + (dy / dist) * r, minY, maxY);
      } else {
        nx = clampZoneValue(c.x + r, minX, maxX);
        ny = clampZoneValue(c.y, minY, maxY);
      }
      if (insideCircle(nx, ny, c, r) || inAnyZone(nx, ny, exclusions, pad)) {
        // Кламп вернул точку в круг/другую зону — пробуем 4 края описанного квадрата.
        let bestX = nx;
        let bestY = ny;
        let bestScore = Infinity;
        const cxSafe = clampZoneValue(x, minX, maxX);
        const cySafe = clampZoneValue(y, minY, maxY);
        for (let k = 0; k < 5; k++) {
          let cx = cxSafe;
          let cy = cySafe;
          if (k === 0) {
            cx = clampZoneValue(c.x - r, minX, maxX);
            cy = clampZoneValue(y, minY, maxY);
          } else if (k === 1) {
            cx = clampZoneValue(c.x + r, minX, maxX);
            cy = clampZoneValue(y, minY, maxY);
          } else if (k === 2) {
            cx = clampZoneValue(x, minX, maxX);
            cy = clampZoneValue(c.y - r, minY, maxY);
          } else if (k === 3) {
            cx = clampZoneValue(x, minX, maxX);
            cy = clampZoneValue(c.y + r, minY, maxY);
          } else {
            cx = nx;
            cy = ny;
          }
          const inCircle = insideCircle(cx, cy, c, r - 1e-6);
          if (inCircle) continue;
          const ex = cx - x;
          const ey = cy - y;
          const d =
            ex * ex + ey * ey + (inAnyZone(cx, cy, exclusions, pad) ? 1e9 : 0);
          if (d < bestScore) {
            bestScore = d;
            bestX = cx;
            bestY = cy;
          }
        }
        nx = bestX;
        ny = bestY;
      }
      x = clampZoneValue(nx, minX, maxX);
      y = clampZoneValue(ny, minY, maxY);
      moved = true;
    }
    if (!moved) break;
  }

  arrow.x = x;
  arrow.y = y;
  return x !== startX || y !== startY;
}

/** Точка (x, y) внутри запретной зоны с учётом padding (для тестов/диагностики). */
export function isInExclusionZone(
  x: number,
  y: number,
  exclusions: RadarExclusions,
): boolean {
  const pad = Number.isFinite(exclusions.padding) ? Math.max(0, exclusions.padding) : 0;
  for (let i = 0; i < exclusions.rects.length; i++) {
    const z = exclusions.rects[i];
    if (z === undefined) continue;
    if (x > z.x - pad && x < z.x + z.w + pad && y > z.y - pad && y < z.y + z.h + pad) {
      return true;
    }
  }
  for (let i = 0; i < exclusions.circles.length; i++) {
    const c = exclusions.circles[i];
    if (c === undefined) continue;
    const r = Math.max(0, c.r + pad);
    const dx = x - c.x;
    const dy = y - c.y;
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}

/** Минимальный размер HUD для показа кнопок гаража/настроек (как в CSS). */
export const HUD_EXCLUSION_MIN_WIDTH = 700;
export const HUD_EXCLUSION_MIN_HEIGHT = 500;
export const HUD_PANEL_WIDTH = 236;
export const HUD_PANEL_HEIGHT = 96;
export const HUD_PANEL_HEIGHT_CAMPAIGN = 122;
export const HUD_PAUSE_SIZE = 48;
export const HUD_BOOST_SIZE = 104;
export const HUD_MINIMAP_SIZE = 150;

export interface MutableRadarExclusions {
  rects: RadarRectZone[];
  circles: RadarCircleZone[];
  padding: number;
}

/** Создаёт переиспользуемый набор запретных зон под HUD (один раз при инициализации). */
export function createHudExclusions(): MutableRadarExclusions {
  const rects: RadarRectZone[] = [];
  for (let i = 0; i < 6; i++) rects.push(createRadarRectZone());
  const circles: RadarCircleZone[] = [createRadarCircleZone()];
  return { rects, circles, padding: RADAR_ZONE_PADDING };
}

/**
 * Заполняет запретные зоны HUD в screen-координатах: панель слева сверху,
 * верхняя полоса режима/таймера, кнопка паузы, кнопки гаража и настроек
 * (когда видны по CSS), мини-карта и круглая кнопка BOOST. Не аллоцирует.
 */
export function fillHudExclusions(
  out: MutableRadarExclusions,
  width: number,
  height: number,
  campaign = false,
): void {
  const w = Number.isFinite(width) && width > 0 ? width : 1;
  const h = Number.isFinite(height) && height > 0 ? height : 1;
  const panel = out.rects[0];
  if (panel !== undefined) {
    panel.x = 14;
    panel.y = 14;
    panel.w = HUD_PANEL_WIDTH;
    panel.h = campaign ? HUD_PANEL_HEIGHT_CAMPAIGN : HUD_PANEL_HEIGHT;
  }
  const strip = out.rects[1];
  if (strip !== undefined) {
    const stripW = Math.min(320, w);
    strip.x = w * 0.5 - stripW * 0.5;
    strip.y = 8;
    strip.w = stripW;
    strip.h = 84;
  }
  const pause = out.rects[2];
  if (pause !== undefined) {
    pause.x = w - 12 - HUD_PAUSE_SIZE;
    pause.y = 10;
    pause.w = HUD_PAUSE_SIZE;
    pause.h = HUD_PAUSE_SIZE;
  }
  const showSide =
    w > HUD_EXCLUSION_MIN_WIDTH && h > HUD_EXCLUSION_MIN_HEIGHT;
  const garage = out.rects[3];
  if (garage !== undefined) {
    garage.x = w - 14 - 130;
    garage.y = 134;
    garage.w = showSide ? 130 : 0;
    garage.h = showSide ? 34 : 0;
  }
  const settings = out.rects[4];
  if (settings !== undefined) {
    settings.x = w - 14 - 130;
    settings.y = 178;
    settings.w = showSide ? 130 : 0;
    settings.h = showSide ? 34 : 0;
  }
  const minimap = out.rects[5];
  if (minimap !== undefined) {
    minimap.x = 14;
    minimap.y = h - 14 - HUD_MINIMAP_SIZE;
    minimap.w = HUD_MINIMAP_SIZE;
    minimap.h = HUD_MINIMAP_SIZE;
  }
  const boost = out.circles[0];
  if (boost !== undefined) {
    const radius = HUD_BOOST_SIZE * 0.5;
    boost.x = w - 16 - radius;
    boost.y = h - 18 - radius;
    boost.r = radius;
  }
}
