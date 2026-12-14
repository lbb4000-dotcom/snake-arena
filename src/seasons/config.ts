/**
 * Сезонный конфиг (этап 4А): по умолчанию сезон выключен. Этап 4Б
 * использует seasonalAmbientEnabled() для снега/лепестков/шапочек из атласа,
 * упрощая или отключая эффекты при деградации Auto-FPS.
 */
import type { QualityPreset } from '../render/quality';

export type ActiveSeason = 'none' | 'newyear' | 'spring';

export const ACTIVE_SEASONS: readonly ActiveSeason[] = ['none', 'newyear', 'spring'];

/** Текущий сезон; включается OTA-обновлением через setActiveSeason. */
export let activeSeason: ActiveSeason = 'none';

export const SEASONAL_MIN_RENDER_SCALE = 0.85;

export interface SeasonalQuality {
  readonly preset: QualityPreset;
  readonly renderScale: number;
}

export function setActiveSeason(season: ActiveSeason): void {
  if (!ACTIVE_SEASONS.includes(season)) {
    throw new RangeError(`setActiveSeason: неизвестный сезон "${String(season)}"`);
  }
  activeSeason = season;
}

/**
 * true только при включённом сезоне, пресете не «Эконом» и renderScale ≥ 0.85.
 * Чистая функция, удобна для unit-тестов и рендерера.
 */
export function seasonalAmbientEnabled(quality: SeasonalQuality): boolean {
  if (activeSeason === 'none') return false;
  if (quality.preset === 'econom') return false;
  return Number.isFinite(quality.renderScale) && quality.renderScale >= SEASONAL_MIN_RENDER_SCALE;
}
