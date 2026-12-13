import { describe, expect, it } from 'vitest';
import {
  TAU,
  angleDelta,
  approachAngle,
  clamp,
  distance,
  distanceSq,
  lerp,
  wrapAngle,
} from '../../src/core/math';

describe('math: углы, интерполяция и расстояния', () => {
  it('TAU равен 2 * PI', () => {
    expect(TAU).toBeCloseTo(Math.PI * 2, 12);
  });

  it('wrapAngle приводит углы к диапазону (-PI, PI]', () => {
    expect(wrapAngle(0)).toBeCloseTo(0, 12);
    expect(wrapAngle(Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(-Math.PI * 3)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(Math.PI * 2.5)).toBeCloseTo(Math.PI * 0.5, 12);
    expect(wrapAngle(-Math.PI * 2.5)).toBeCloseTo(-Math.PI * 0.5, 12);
    expect(wrapAngle(TAU)).toBeCloseTo(0, 12);
  });

  it('wrapAngle не теряет знак на границе ±PI', () => {
    expect(wrapAngle(Math.PI - 1e-9)).toBeGreaterThan(0);
    expect(wrapAngle(Math.PI - 1e-9)).toBeLessThan(Math.PI);
    expect(wrapAngle(Math.PI + 1e-9)).toBeLessThan(0);
    expect(wrapAngle(Math.PI + 1e-9)).toBeGreaterThan(-Math.PI);
    expect(wrapAngle(-Math.PI + 1e-9)).toBeLessThan(0);
    expect(wrapAngle(-Math.PI - 1e-9)).toBeGreaterThan(0);
    expect(wrapAngle(-Math.PI - 1e-9)).toBeLessThan(Math.PI);
  });

  it('angleDelta возвращает кратчайшую разницу в обе стороны', () => {
    expect(angleDelta(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2, 12);
    expect(angleDelta(0, -Math.PI / 2)).toBeCloseTo(-Math.PI / 2, 12);
    expect(angleDelta(Math.PI * 0.9, -Math.PI * 0.9)).toBeCloseTo(Math.PI * 0.2, 12);
    expect(angleDelta(-Math.PI * 0.9, Math.PI * 0.9)).toBeCloseTo(-Math.PI * 0.2, 12);
  });

  it('angleDelta на границе ±PI выбирает значение из (-PI, PI]', () => {
    expect(angleDelta(0, Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(angleDelta(0, -Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(angleDelta(Math.PI, -Math.PI)).toBeCloseTo(0, 12);
    expect(angleDelta(Math.PI / 2, -Math.PI / 2)).toBeCloseTo(Math.PI, 12);
  });

  it('approachAngle не перескакивает цель', () => {
    const target = Math.PI / 2;
    let angle = 0;
    for (let i = 0; i < 100; i++) {
      angle = approachAngle(angle, target, 0.1);
      expect(angleDelta(angle, target)).toBeGreaterThanOrEqual(-1e-12);
      expect(angle).toBeLessThanOrEqual(target + 1e-12);
    }
    expect(angle).toBeCloseTo(target, 12);
    expect(approachAngle(0, target, 10)).toBeCloseTo(target, 12);
  });

  it('approachAngle корректно идёт через границу ±PI', () => {
    const start = Math.PI - 0.1;
    const target = -Math.PI + 0.1;
    const next = approachAngle(start, target, 0.05);
    expect(angleDelta(start, next)).toBeCloseTo(0.05, 12);
    expect(Math.abs(angleDelta(next, target))).toBeCloseTo(0.15, 12);
  });

  it('approachAngle с нулевым лимитом не двигает угол', () => {
    expect(approachAngle(1.2, 2.4, 0)).toBeCloseTo(1.2, 12);
    expect(approachAngle(1.2, 2.4, -1)).toBeCloseTo(1.2, 12);
  });

  it('clamp ограничивает значение на границах', () => {
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(0, 0, 10)).toBe(0);
    expect(clamp(10, 0, 10)).toBe(10);
  });

  it('lerp интерполирует и не выходит за границы на t=0 и t=1', () => {
    expect(lerp(10, 20, 0)).toBe(10);
    expect(lerp(10, 20, 1)).toBe(20);
    expect(lerp(10, 20, 0.25)).toBeCloseTo(12.5, 12);
    expect(lerp(-10, 10, 0.5)).toBeCloseTo(0, 12);
  });

  it('distance и distanceSq считают пифагорову пару', () => {
    expect(distanceSq(0, 0, 3, 4)).toBe(25);
    expect(distance(0, 0, 3, 4)).toBe(5);
    expect(distance(-3, -4, 0, 0)).toBe(5);
    expect(distance(5, 5, 5, 5)).toBe(0);
  });
});
