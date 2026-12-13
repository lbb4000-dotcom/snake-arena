import { describe, expect, it } from 'vitest';
import { Arena } from '../../src/core/arena';
import {
  circleArenaOverlap,
  circleOverlap,
  squaredDistanceToSegment,
} from '../../src/core/collision';

describe('collision: чистые функции пересечений', () => {
  it('circleOverlap определяет пересечение и касание', () => {
    expect(circleOverlap(0, 0, 5, 8, 0, 3)).toBe(true);
    expect(circleOverlap(0, 0, 5, 8, 0, 5)).toBe(true);
    expect(circleOverlap(0, 0, 5, 9, 0, 3)).toBe(false);
    expect(circleOverlap(0, 0, 0, 0, 0, 0)).toBe(true);
    expect(circleOverlap(0, 0, 5, 100, 0, 5)).toBe(false);
  });

  it('circleArenaOverlap ловит касание и выход за границу', () => {
    const arena = new Arena(100);
    expect(circleArenaOverlap(arena, 0, 0, 10)).toBe(false);
    expect(circleArenaOverlap(arena, 90, 0, 10)).toBe(true);
    expect(circleArenaOverlap(arena, 95, 0, 10)).toBe(true);
    expect(circleArenaOverlap(arena, 150, 0, 10)).toBe(true);
    expect(circleArenaOverlap(arena, 0, 0, 100)).toBe(true);
  });

  it('squaredDistanceToSegment считает перпендикуляр и концы', () => {
    expect(squaredDistanceToSegment(0, 5, -10, 0, 10, 0)).toBe(25);
    expect(squaredDistanceToSegment(0, 0, -10, 0, 10, 0)).toBe(0);
    expect(squaredDistanceToSegment(-20, 0, -10, 0, 10, 0)).toBe(100);
    expect(squaredDistanceToSegment(20, 0, -10, 0, 10, 0)).toBe(100);
    expect(squaredDistanceToSegment(3, 4, 0, 0, 0, 0)).toBe(25);
    expect(squaredDistanceToSegment(1, 2, 3, 4, 3, 4)).toBe(8);
  });
});
