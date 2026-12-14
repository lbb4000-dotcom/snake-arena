import { describe, expect, it } from 'vitest';
import {
  AutoFpsGovernor,
  FPS_WINDOW_MS,
  FAST_FRAME_MS,
  PARTICLE_LIMITS,
  RENDER_SCALE_STEPS,
  SLOW_FRAME_MS,
  TRAIL_QUALITY_STEPS,
  clampDpr,
  initialQualityIndex,
  qualitySnapshot,
} from '../../src/render/quality';
import type { QualityPreset } from '../../src/render/quality';

function feed(governor: AutoFpsGovernor, frameMs: number, frames: number): number {
  let changes = 0;
  for (let i = 0; i < frames; i++) {
    if (governor.pushFrame(frameMs)) changes++;
  }
  return changes;
}

describe('Пресеты качества и DPR', () => {
  it('Auto и Эконом ограничивают DPR 1.5, Ультра — 2', () => {
    expect(clampDpr('auto', 3)).toBe(1.5);
    expect(clampDpr('auto', 1.25)).toBe(1.25);
    expect(clampDpr('econom', 2)).toBe(1.5);
    expect(clampDpr('ultra', 3)).toBe(2);
    expect(clampDpr('auto', 0)).toBe(1);
    expect(clampDpr('ultra', Number.NaN)).toBe(1);
  });

  it('Эконом стартует с нижней ступени, Auto — с 1.0', () => {
    expect(initialQualityIndex('auto')).toBe(0);
    expect(initialQualityIndex('ultra')).toBe(0);
    expect(initialQualityIndex('econom')).toBe(2);
    expect(RENDER_SCALE_STEPS).toEqual([1, 0.85, 0.72]);
    expect(PARTICLE_LIMITS).toEqual([150, 100, 64]);
    expect(TRAIL_QUALITY_STEPS[0]).toBe(1);
  });
});

describe('AutoFpsGovernor', () => {
  it('окно 1.5 с: медленные кадры снижают 1.0 → 0.85 → 0.72 и урезают частицы', () => {
    const governor = new AutoFpsGovernor();
    expect(governor.renderScale).toBe(1);
    expect(feed(governor, SLOW_FRAME_MS + 2, 71)).toBe(0);
    expect(feed(governor, SLOW_FRAME_MS + 2, 1)).toBe(1);
    expect(governor.renderScale).toBe(0.85);
    expect(governor.particleLimit).toBe(100);
    expect(governor.trailQuality).toBeCloseTo(0.68, 5);

    expect(feed(governor, SLOW_FRAME_MS + 2, 75)).toBe(1);
    expect(governor.renderScale).toBe(0.72);
    expect(governor.particleLimit).toBe(64);
    expect(governor.trailQuality).toBeCloseTo(0.45, 5);

    expect(feed(governor, 40, 300)).toBe(0);
    expect(governor.renderScale).toBe(0.72);
  });

  it('быстрые кадры не меняют качество и не вызывают осцилляцию', () => {
    const governor = new AutoFpsGovernor();
    expect(feed(governor, 16.7, 1000)).toBe(0);
    expect(governor.renderScale).toBe(1);
    expect(governor.averageFrameMs).toBeGreaterThanOrEqual(FAST_FRAME_MS);
  });

  it('восстановление не чаще раза в 5 с и только при среднем < 16 мс', () => {
    const governor = new AutoFpsGovernor(2);
    feed(governor, 25, 1000);
    expect(governor.renderScale).toBe(0.72);

    let changes = 0;
    let firstChangeAt = -1;
    for (let i = 0; i < 1000; i++) {
      const before = governor.renderScale;
      governor.pushFrame(15.5);
      if (governor.renderScale !== before) {
        changes++;
        firstChangeAt = governor.sampleElapsedMs;
        break;
      }
    }
    expect(changes).toBe(1);
    expect(firstChangeAt).toBeGreaterThanOrEqual(5000);
    expect(governor.renderScale).toBe(0.85);

    for (let i = 0; i < 1000; i++) governor.pushFrame(15.5);
    expect(governor.renderScale).toBe(1);
    expect(governor.qualityIndex).toBe(0);
  });

  it('minIndex не даёт Эконому восстановиться выше стартовой ступени', () => {
    const governor = new AutoFpsGovernor(2, 2);
    feed(governor, 12, 2000);
    expect(governor.renderScale).toBe(0.72);
    expect(governor.qualityIndex).toBe(2);
  });

  it('валидирует конструктор и игнорирует некорректные кадры', () => {
    expect(() => new AutoFpsGovernor(3)).toThrow(RangeError);
    expect(() => new AutoFpsGovernor(0, 1)).toThrow(RangeError);
    const governor = new AutoFpsGovernor();
    expect(governor.pushFrame(Number.NaN)).toBe(false);
    expect(governor.pushFrame(-1)).toBe(false);
    expect(governor.pushFrame(0)).toBe(false);
    expect(governor.sampleElapsedMs).toBe(0);
  });

  it('окно измеряется по времени, а не по числу кадров', () => {
    const governor = new AutoFpsGovernor();
    governor.pushFrame(FPS_WINDOW_MS / 2);
    expect(governor.renderScale).toBe(1);
    governor.pushFrame(FPS_WINDOW_MS / 2 - 1);
    expect(governor.renderScale).toBe(1);
    governor.pushFrame(1);
    expect(governor.renderScale).toBe(0.85);
  });

  it('qualitySnapshot отдаёт согласованные значения', () => {
    const governor = new AutoFpsGovernor();
    const snapshot = qualitySnapshot('auto', 4, governor);
    expect(snapshot.dpr).toBe(1.5);
    expect(snapshot.renderScale).toBe(1);
    expect(snapshot.particleLimit).toBe(150);
    expect(snapshot.trailQuality).toBe(1);
  });

  it('setPreset в рантайме сбрасывает окно и применяет лимиты Эконома', () => {
    const governor = new AutoFpsGovernor();
    feed(governor, 24, 2000);
    expect(governor.renderScale).toBe(0.72);
    governor.setPreset('econom');
    expect(governor.initialIndex).toBe(2);
    expect(governor.minIndex).toBe(2);
    expect(governor.renderScale).toBe(0.72);
    expect(governor.sampleElapsedMs).toBe(0);
    governor.setPreset('ultra');
    expect(governor.initialIndex).toBe(0);
    expect(governor.minIndex).toBe(0);
    expect(governor.renderScale).toBe(1);
    expect(() => governor.setPreset('potato' as QualityPreset)).toThrow(RangeError);
  });
});
