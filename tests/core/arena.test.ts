import { describe, expect, it } from 'vitest';
import { Arena } from '../../src/core/arena';
import { Rng } from '../../src/core/rng';
import { distance } from '../../src/core/math';

describe('Arena: круглая арена и случайные точки', () => {
  it('по умолчанию радиус 2800 и меняется сеттером', () => {
    const arena = new Arena();
    expect(arena.radius).toBe(2800);
    arena.radius = 1200;
    expect(arena.radius).toBe(1200);
    expect(() => {
      arena.radius = 0;
    }).toThrow(RangeError);
    expect(() => new Arena(-10)).toThrow(RangeError);
  });

  it('isInside учитывает границу и margin', () => {
    const arena = new Arena(100);
    expect(arena.isInside(0, 0)).toBe(true);
    expect(arena.isInside(100, 0)).toBe(true);
    expect(arena.isInside(100.001, 0)).toBe(false);
    expect(arena.isInside(99, 0, 1)).toBe(true);
    expect(arena.isInside(99.999, 0, 1)).toBe(false);
    expect(arena.isInside(0, 0, 100)).toBe(true);
    expect(arena.isInside(0, 0, 101)).toBe(false);
  });

  it('distanceToEdge положительна внутри и отрицательна снаружи', () => {
    const arena = new Arena(100);
    expect(arena.distanceToEdge(0, 0)).toBe(100);
    expect(arena.distanceToEdge(100, 0)).toBe(0);
    expect(arena.distanceToEdge(150, 0)).toBe(-50);
    expect(arena.distanceToEdge(60, 80)).toBe(0);
  });

  it('clampInto ставит внешнюю точку на границу с margin', () => {
    const arena = new Arena(100);
    const out = { x: 0, y: 0 };
    arena.clampInto(500, 0, 10, out);
    expect(out.x).toBeCloseTo(90, 6);
    expect(out.y).toBeCloseTo(0, 6);
    expect(distance(0, 0, out.x, out.y)).toBeCloseTo(90, 6);

    arena.clampInto(10, 20, 10, out);
    expect(out.x).toBeCloseTo(10, 6);
    expect(out.y).toBeCloseTo(20, 6);

    arena.clampInto(50, 0, 10, out);
    expect(out.x).toBeCloseTo(50, 6);
  });

  it('clampInto при слишком большом margin прижимает к центру', () => {
    const arena = new Arena(100);
    const out = { x: 0, y: 0 };
    arena.clampInto(50, 50, 200, out);
    expect(out.x).toBeCloseTo(0, 6);
    expect(out.y).toBeCloseTo(0, 6);
  });

  it('randomPointInto всегда даёт точку внутри арены', () => {
    const arena = new Arena(2800);
    const rng = new Rng(123);
    const out = { x: 0, y: 0 };
    for (let i = 0; i < 2000; i++) {
      arena.randomPointInto(rng, out);
      expect(arena.isInside(out.x, out.y)).toBe(true);
    }
  });

  it('randomPointInto уважает minRadiusFraction', () => {
    const arena = new Arena(1000);
    const rng = new Rng(9);
    const out = { x: 0, y: 0 };
    for (let i = 0; i < 1000; i++) {
      arena.randomPointInto(rng, out, 0.5);
      const r = distance(0, 0, out.x, out.y);
      expect(r).toBeGreaterThanOrEqual(500 - 1e-6);
      expect(r).toBeLessThanOrEqual(1000 + 1e-6);
    }
  });

  it('randomPointInto детерминирован для одинакового seed', () => {
    const arena = new Arena(500);
    const a = new Rng(77);
    const b = new Rng(77);
    const p1 = { x: 0, y: 0 };
    const p2 = { x: 0, y: 0 };
    for (let i = 0; i < 50; i++) {
      arena.randomPointInto(a, p1);
      arena.randomPointInto(b, p2);
      expect(p1.x).toBe(p2.x);
      expect(p1.y).toBe(p2.y);
    }
  });

  it('randomPointInto меняет результат при смене seed', () => {
    const arena = new Arena(500);
    const a = new Rng(1);
    const b = new Rng(2);
    const p1 = { x: 0, y: 0 };
    const p2 = { x: 0, y: 0 };
    arena.randomPointInto(a, p1);
    arena.randomPointInto(b, p2);
    expect(p1.x !== p2.x || p1.y !== p2.y).toBe(true);
  });
});
