/**
 * Углы в радианах, экранная система координат (ось Y направлена вниз).
 * Положительное направление поворота — по часовой стрелке.
 */

export const TAU: number = Math.PI * 2;

/** Ограничивает значение отрезком [min, max]. */
export function clamp(v: number, min: number, max: number): number {
  if (v < min) return min;
  if (v > max) return max;
  return v;
}

/** Линейная интерполяция от a к b по параметру t. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Приводит угол к диапазону (-PI, PI]. */
export function wrapAngle(a: number): number {
  let r = a % TAU;
  if (r > Math.PI) r -= TAU;
  else if (r <= -Math.PI) r += TAU;
  return r;
}

/** Кратчайшая угловая разница от from к to в диапазоне (-PI, PI]. */
export function angleDelta(from: number, to: number): number {
  return wrapAngle(to - from);
}

/** Поворачивает current к target не более чем на maxDelta. */
export function approachAngle(current: number, target: number, maxDelta: number): number {
  const delta = angleDelta(current, target);
  if (maxDelta <= 0) return wrapAngle(current);
  if (Math.abs(delta) <= maxDelta) return wrapAngle(current + delta);
  return wrapAngle(current + (delta < 0 ? -maxDelta : maxDelta));
}

/** Квадрат расстояния между точками. */
export function distanceSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

/** Евклидово расстояние между точками. */
export function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.sqrt(distanceSq(ax, ay, bx, by));
}
