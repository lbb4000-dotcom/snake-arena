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

/**
 * Общий выключатель сезонных эффектов (частицы, Санта, подарки, коробки).
 * Скалярная форма нужна горячему пути: объект качества не создаётся в кадре.
 */
export function seasonalEffectsEnabled(
  season: ActiveSeason,
  preset: QualityPreset,
  renderScale: number,
  particleLimit?: number,
): boolean {
  if (season === 'none') return false;
  if (preset === 'econom') return false;
  if (!Number.isFinite(renderScale) || renderScale < SEASONAL_MIN_SCALE) return false;
  return particleLimit === undefined || particleLimit > 0;
}

/** 0 при 'none'/econom/низком renderScale, иначе база × scale с потолком. */
export function seasonalParticleCount(
  season: ActiveSeason,
  quality: SeasonalAmbientQuality,
): number {
  return seasonalParticleCountFor(
    season,
    quality.preset,
    quality.renderScale,
    quality.particleLimit,
  );
}

/** Скалярная форма для горячего пути: без объекта качества в кадре. */
export function seasonalParticleCountFor(
  season: ActiveSeason,
  preset: QualityPreset,
  renderScale: number,
  particleLimit?: number,
): number {
  if (!seasonalEffectsEnabled(season, preset, renderScale, particleLimit)) return 0;
  const base = season === 'newyear' ? SEASONAL_NEWYEAR_BASE : SEASONAL_SPRING_BASE;
  const scaled = Math.round(base * Math.min(1, renderScale));
  const cap = particleLimit === undefined ? SEASONAL_MAX_PARTICLES : particleLimit;
  return Math.max(0, Math.min(SEASONAL_MAX_PARTICLES, scaled, cap));
}

/** Шапочки Деда Мороза рисуются только в newyear при живом ambient. */
export function seasonalHatEnabled(
  season: ActiveSeason,
  quality: SeasonalAmbientQuality,
): boolean {
  return seasonalHatEnabledFor(
    season,
    quality.preset,
    quality.renderScale,
    quality.particleLimit,
  );
}

/** Скалярная форма seasonalHatEnabled для рендерера (без аллокаций). */
export function seasonalHatEnabledFor(
  season: ActiveSeason,
  preset: QualityPreset,
  renderScale: number,
  particleLimit?: number,
): boolean {
  return season === 'newyear' && seasonalParticleCountFor(season, preset, renderScale, particleLimit) > 0;
}
