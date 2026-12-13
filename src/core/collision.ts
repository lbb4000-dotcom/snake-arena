/**
 * Чистые функции коллизий без состояния и аллокаций.
 */
import type { Arena } from './arena';

/** Пересечение двух кругов (касание считается пересечением). */
export function circleOverlap(
  ax: number,
  ay: number,
  ar: number,
  bx: number,
  by: number,
  br: number,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const r = ar + br;
  return dx * dx + dy * dy <= r * r;
}

/**
 * Круг касается или выходит за границу арены.
 * true, если расстояние от центра арены до круга плюс радиус >= радиуса арены.
 */
export function circleArenaOverlap(arena: Arena, x: number, y: number, radius: number): boolean {
  const dist = Math.sqrt(x * x + y * y);
  return dist + radius >= arena.radius;
}

/** Квадрат расстояния от точки до отрезка AB. */
export function squaredDistanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq === 0) return apx * apx + apy * apy;
  let t = (apx * abx + apy * aby) / abLenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}
