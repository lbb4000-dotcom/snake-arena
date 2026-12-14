import { describe, expect, it } from 'vitest';
import {
  SEASONAL_MAX_PARTICLES,
  SEASONAL_NEWYEAR_BASE,
  SEASONAL_SPRING_BASE,
  seasonalHatEnabled,
  seasonalParticleCount,
} from '../../src/seasons/ambient';

describe('Сезонный ambient', () => {
  it('none и econom дают 0 частиц', () => {
    expect(seasonalParticleCount('none', { preset: 'auto', renderScale: 1 })).toBe(0);
    expect(seasonalParticleCount('newyear', { preset: 'econom', renderScale: 1 })).toBe(0);
    expect(seasonalParticleCount('spring', { preset: 'econom', renderScale: 0.72 })).toBe(0);
  });

  it('при деградации renderScale < 0.85 частицы отключаются', () => {
    expect(seasonalParticleCount('newyear', { preset: 'auto', renderScale: 0.72 })).toBe(0);
    expect(seasonalParticleCount('spring', { preset: 'ultra', renderScale: 0.849 })).toBe(0);
    expect(seasonalParticleCount('newyear', { preset: 'auto', renderScale: Number.NaN })).toBe(0);
  });

  it('количество адаптивно: newyear и spring, scale и лимит governor', () => {
    expect(seasonalParticleCount('newyear', { preset: 'auto', renderScale: 1 })).toBe(
      SEASONAL_NEWYEAR_BASE,
    );
    expect(seasonalParticleCount('spring', { preset: 'auto', renderScale: 1 })).toBe(
      SEASONAL_SPRING_BASE,
    );
    expect(seasonalParticleCount('newyear', { preset: 'auto', renderScale: 0.85 })).toBe(82);
    expect(seasonalParticleCount('spring', { preset: 'auto', renderScale: 0.85 })).toBe(61);
    expect(
      seasonalParticleCount('newyear', { preset: 'auto', renderScale: 1, particleLimit: 64 }),
    ).toBe(64);
    expect(seasonalParticleCount('newyear', { preset: 'auto', renderScale: 1 })).toBeLessThanOrEqual(
      SEASONAL_MAX_PARTICLES,
    );
  });

  it('шапочки Деда Мороза только в newyear и при живом ambient', () => {
    expect(seasonalHatEnabled('newyear', { preset: 'auto', renderScale: 1 })).toBe(true);
    expect(seasonalHatEnabled('newyear', { preset: 'econom', renderScale: 1 })).toBe(false);
    expect(seasonalHatEnabled('spring', { preset: 'auto', renderScale: 1 })).toBe(false);
    expect(seasonalHatEnabled('none', { preset: 'auto', renderScale: 1 })).toBe(false);
  });
});
