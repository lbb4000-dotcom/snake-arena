import { describe, expect, it } from 'vitest';
import { CameraShake } from '../../src/render/camera';

describe('CameraShake: затухающая тряска ~0.25 с (этап 7А)', () => {
  it('trigger запускает тряску, амплитуда затухает квадратично и обнуляется', () => {
    const shake = new CameraShake();
    expect(shake.active).toBe(false);
    expect(shake.offsetX).toBe(0);
    expect(shake.offsetY).toBe(0);

    shake.trigger(0.25, 12);
    expect(shake.active).toBe(true);
    expect(shake.timer).toBeCloseTo(0.25, 9);
    expect(shake.amplitude).toBe(12);

    shake.update(0.05, 0.123);
    expect(shake.timer).toBeCloseTo(0.2, 9);
    const k1 = 0.2 / 0.25;
    expect(Math.abs(shake.offsetX)).toBeLessThanOrEqual(12 * k1 * k1 + 1e-9);
    expect(Math.abs(shake.offsetY)).toBeLessThanOrEqual(12 * k1 * k1 + 1e-9);
    expect(Math.hypot(shake.offsetX, shake.offsetY)).toBeGreaterThan(0);

    shake.update(0.15, 0.4);
    expect(shake.timer).toBeCloseTo(0.05, 9);
    const k2 = 0.05 / 0.25;
    expect(Math.abs(shake.offsetX)).toBeLessThanOrEqual(12 * k2 * k2 + 1e-9);
    expect(Math.abs(shake.offsetY)).toBeLessThanOrEqual(12 * k2 * k2 + 1e-9);

    shake.update(0.06, 0.5);
    expect(shake.timer).toBe(0);
    expect(shake.active).toBe(false);
    expect(shake.offsetX).toBe(0);
    expect(shake.offsetY).toBe(0);
  });

  it('детерминирована по времени и перезапускается повторным trigger', () => {
    const a = new CameraShake();
    const b = new CameraShake();
    a.trigger(0.25, 12);
    b.trigger(0.25, 12);
    a.update(0.1, 0.37);
    b.update(0.1, 0.37);
    expect(a.offsetX).toBe(b.offsetX);
    expect(a.offsetY).toBe(b.offsetY);

    a.trigger(0.25, 20);
    expect(a.timer).toBeCloseTo(0.25, 9);
    expect(a.amplitude).toBe(20);
  });

  it('некорректные параметры игнорируются, reset очищает состояние', () => {
    const shake = new CameraShake();
    shake.trigger(0, 10);
    shake.trigger(0.25, -5);
    shake.trigger(Number.NaN, 10);
    shake.trigger(0.25, Number.NaN);
    expect(shake.active).toBe(false);
    shake.trigger(0.25, 12);
    shake.reset();
    expect(shake.active).toBe(false);
    expect(shake.timer).toBe(0);
    expect(shake.offsetX).toBe(0);
  });
});
