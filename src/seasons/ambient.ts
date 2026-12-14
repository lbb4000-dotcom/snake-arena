/**
 * Адаптивный лимит сезонных частиц (этап 4Б). Чистая функция: количество
 * снежинок/лепестков зависит от сезона, пресета и текущего renderScale.
 * При «Эконом» и renderScale < 0.85 эффекты полностью отключаются.
 */
import type { QualityPreset } from '../render/quality';
import type { ActiveSeason } from './config';

export const SEASONAL_MAX_PARTICLES = 96;
export const SEASONAL_NEWYEAR_BASE = 96;
export const SEASONAL_SPRING_BASE = 72;
export const SEASONAL_MIN_SCALE = 0.85;

export interface SeasonalAmbientQuality {
  readonly preset: QualityPreset;
  readonly renderScale: number;
  /** Лимит частиц Auto-FPS governor; необязателен для чистых тестов. */
  readonly particleLimit?: number;
}

/** 0 при 'none'/econom/низком renderScale, иначе база × scale с потолком. */
export function seasonalParticleCount(
  season: ActiveSeason,
  quality: SeasonalAmbientQuality,
): number {
  if (season === 'none') return 0;
  if (quality.preset === 'econom') return 0;
  const scale = quality.renderScale;
  if (!Number.isFinite(scale) || scale < SEASONAL_MIN_SCALE) return 0;
  const base = season === 'newyear' ? SEASONAL_NEWYEAR_BASE : SEASONAL_SPRING_BASE;
  const scaled = Math.round(base * Math.min(1, scale));
  const cap = quality.particleLimit === undefined ? SEASONAL_MAX_PARTICLES : quality.particleLimit;
  return Math.max(0, Math.min(SEASONAL_MAX_PARTICLES, scaled, cap));
}

/** Шапочки Деда Мороза рисуются только в newyear при живом ambient. */
export function seasonalHatEnabled(
  season: ActiveSeason,
  quality: SeasonalAmbientQuality,
): boolean {
  return season === 'newyear' && seasonalParticleCount(season, quality) > 0;
}
