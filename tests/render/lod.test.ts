import { describe, expect, it } from 'vitest';
import {
  MAX_BODY_SEGMENTS,
  bodySegmentCount,
  bodySegmentStep,
  isCircleVisible,
  isPointVisible,
} from '../../src/render/lod';
import type { FrustumBounds } from '../../src/render/lod';

const BOUNDS: FrustumBounds = { minX: -100, minY: -50, maxX: 100, maxY: 50 };

describe('LOD тела', () => {
  it('шаг зависит от толщины и увеличивается при низком renderScale', () => {
    const high = bodySegmentStep(22, 240, 1);
    const low = bodySegmentStep(22, 240, 0.72);
    const thick = bodySegmentStep(44, 240, 1);
    expect(low).toBeGreaterThan(high);
    expect(thick).toBeGreaterThan(high);
    expect(high).toBeGreaterThanOrEqual(7);
  });

  it('число сегментов не превышает MAX_BODY_SEGMENTS', () => {
    for (const length of [240, 1200, 5000, 100000]) {
      const step = bodySegmentStep(22, length, 1);
      const count = bodySegmentCount(length, step);
      expect(count).toBeLessThanOrEqual(MAX_BODY_SEGMENTS);
    }
    expect(bodySegmentCount(100000, bodySegmentStep(22, 100000, 1))).toBe(MAX_BODY_SEGMENTS);
    expect(bodySegmentCount(240, bodySegmentStep(22, 240, 1))).toBeGreaterThan(10);
  });

  it('некорректные параметры дают безопасные значения', () => {
    expect(bodySegmentStep(Number.NaN, 240, 1)).toBe(bodySegmentStep(22, 240, 1));
    expect(bodySegmentStep(22, -5, 1)).toBe(bodySegmentStep(22, 0, 1));
    expect(bodySegmentStep(22, 240, 0.1)).toBe(bodySegmentStep(22, 240, 0.5));
    expect(bodySegmentCount(Number.NaN, 10)).toBe(0);
    expect(bodySegmentCount(100, 0)).toBe(0);
  });

  it('frustum culling точки и круга', () => {
    expect(isPointVisible(0, 0, BOUNDS)).toBe(true);
    expect(isPointVisible(100, 50, BOUNDS)).toBe(true);
    expect(isPointVisible(101, 0, BOUNDS)).toBe(false);
    expect(isPointVisible(110, 0, BOUNDS, 12)).toBe(true);
    expect(isPointVisible(-120, 0, BOUNDS, 12)).toBe(false);

    expect(isCircleVisible(105, 0, 10, BOUNDS)).toBe(true);
    expect(isCircleVisible(120, 0, 10, BOUNDS)).toBe(false);
    expect(isCircleVisible(0, -58, 10, BOUNDS)).toBe(true);
  });
});
