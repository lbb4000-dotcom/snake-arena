import { afterEach, describe, expect, it } from 'vitest';
import {
  ACTIVE_SEASONS,
  SEASONAL_MIN_RENDER_SCALE,
  activeSeason,
  seasonalAmbientEnabled,
  setActiveSeason,
} from '../../src/seasons/config';
import type { ActiveSeason } from '../../src/seasons/config';

afterEach(() => setActiveSeason('none'));

describe('Сезонный конфиг', () => {
  it('по умолчанию сезон none и ambient выключен', () => {
    expect(activeSeason).toBe('none');
    expect(ACTIVE_SEASONS).toEqual(['none', 'newyear', 'spring']);
    expect(seasonalAmbientEnabled({ preset: 'auto', renderScale: 1 })).toBe(false);
    expect(seasonalAmbientEnabled({ preset: 'ultra', renderScale: 2 })).toBe(false);
  });

  it('newyear/spring включают ambient на Auto/Ultra при renderScale ≥ 0.85', () => {
    setActiveSeason('newyear');
    expect(activeSeason).toBe('newyear');
    expect(seasonalAmbientEnabled({ preset: 'auto', renderScale: 1 })).toBe(true);
    expect(seasonalAmbientEnabled({ preset: 'ultra', renderScale: SEASONAL_MIN_RENDER_SCALE })).toBe(true);
    setActiveSeason('spring');
    expect(seasonalAmbientEnabled({ preset: 'auto', renderScale: 0.85 })).toBe(true);
  });

  it('Эконом и renderScale < 0.85 отключают сезонные эффекты', () => {
    setActiveSeason('newyear');
    expect(seasonalAmbientEnabled({ preset: 'econom', renderScale: 0.72 })).toBe(false);
    expect(seasonalAmbientEnabled({ preset: 'auto', renderScale: 0.84 })).toBe(false);
    expect(seasonalAmbientEnabled({ preset: 'auto', renderScale: Number.NaN })).toBe(false);
    expect(seasonalAmbientEnabled({ preset: 'ultra', renderScale: 0.72 })).toBe(false);
  });

  it('setActiveSeason валидирует значение', () => {
    expect(() => setActiveSeason('summer' as ActiveSeason)).toThrow(RangeError);
  });
});
