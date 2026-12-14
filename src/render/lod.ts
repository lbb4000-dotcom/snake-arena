/**
 * LOD тела: шаг отрисовки сегментов зависит от толщины и renderScale,
 * количество ограничено MAX_BODY_SEGMENTS; frustum culling — чистая
 * проверка точки по world-AABB. Без аллокаций.
 */
import { clamp } from '../core/math';

export const MAX_BODY_SEGMENTS = 256;
export const MIN_SEGMENT_STEP = 7;
export const SEGMENT_THICKNESS_FACTOR = 0.45;

export interface FrustumBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Расстояние между рисуемыми точками тела.
 * При низком renderScale шаг растёт (меньше деталей), но не настолько,
 * чтобы проредить тело сильнее MAX_BODY_SEGMENTS.
 */
export function bodySegmentStep(thickness: number, length: number, renderScale: number): number {
  const safeThickness = Number.isFinite(thickness) && thickness > 0 ? thickness : 22;
  const safeLength = Number.isFinite(length) && length > 0 ? length : 0;
  const scale = Number.isFinite(renderScale) ? clamp(renderScale, 0.5, 2) : 1;
  const spacing = Math.max(MIN_SEGMENT_STEP, safeThickness * SEGMENT_THICKNESS_FACTOR) / Math.sqrt(scale);
  const capStep = safeLength > 0 ? safeLength / MAX_BODY_SEGMENTS : 0;
  return Math.max(spacing, capStep);
}

/** Сколько точек тела будет нарисовано при данном шаге (включая голову). */
export function bodySegmentCount(length: number, step: number): number {
  if (!Number.isFinite(length) || length < 0) return 0;
  if (!Number.isFinite(step) || step <= 0) return 0;
  const count = Math.floor(length / step) + 1;
  return count > MAX_BODY_SEGMENTS ? MAX_BODY_SEGMENTS : count;
}

/** Видима ли точка с учётом необязательного отступа. */
export function isPointVisible(
  x: number,
  y: number,
  bounds: FrustumBounds,
  margin = 0,
): boolean {
  return (
    x >= bounds.minX - margin &&
    x <= bounds.maxX + margin &&
    y >= bounds.minY - margin &&
    y <= bounds.maxY + margin
  );
}

/** Видимый прямоугольник целиком внутри bounds (для лут-спрайтов). */
export function isCircleVisible(
  x: number,
  y: number,
  radius: number,
  bounds: FrustumBounds,
): boolean {
  return (
    x + radius >= bounds.minX &&
    x - radius <= bounds.maxX &&
    y + radius >= bounds.minY &&
    y - radius <= bounds.maxY
  );
}
