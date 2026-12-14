/**
 * Сезонный ambient этапа 4Б: снег в newyear и лепестки в spring.
 * Частицы живут в экранных координатах, предсозданы и не аллоцируют в кадре.
 * Количество считается по seasonalParticleCount (0 при «Эконом»/деградации).
 */
import type { QualityPreset } from './quality';
import { seasonalParticleCount, seasonalHatEnabled } from '../seasons/ambient';
import type { ActiveSeason } from '../seasons/config';
import type { SpriteAtlas } from './atlas';

export const SEASONAL_CAPACITY = 96;

function hash(index: number, salt: number): number {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

export class SeasonalAmbient {
  private presetValue: QualityPreset;
  private count = 0;
  private season: ActiveSeason = 'none';
  private initialized = false;
  private readonly x = new Float32Array(SEASONAL_CAPACITY);
  private readonly y = new Float32Array(SEASONAL_CAPACITY);
  private readonly speed = new Float32Array(SEASONAL_CAPACITY);
  private readonly size = new Float32Array(SEASONAL_CAPACITY);
  private readonly spin = new Float32Array(SEASONAL_CAPACITY);
  private readonly phase = new Float32Array(SEASONAL_CAPACITY);

  constructor(preset: QualityPreset) {
    this.presetValue = preset;
  }

  get preset(): QualityPreset {
    return this.presetValue;
  }

  /** Смена пресета из настроек: частицы пересчитаются на следующем кадре. */
  setPreset(preset: QualityPreset): void {
    this.presetValue = preset;
    this.initialized = false;
  }

  get particleCount(): number {
    return this.count;
  }

  get hatsEnabled(): boolean {
    return seasonalHatEnabled(this.season, {
      preset: this.preset,
      renderScale: this.lastScale,
    });
  }

  private lastScale = 1;

  update(
    dt: number,
    width: number,
    height: number,
    season: ActiveSeason,
    renderScale: number,
    particleLimit: number,
  ): void {
    const safeWidth = Number.isFinite(width) && width > 0 ? width : 1;
    const safeHeight = Number.isFinite(height) && height > 0 ? height : 1;
    this.season = season;
    this.lastScale = renderScale;
    const desired = seasonalParticleCount(season, {
      preset: this.preset,
      renderScale,
      particleLimit,
    });
    if (desired !== this.count) {
      this.count = desired;
      this.initialized = false;
    }
    if (this.count === 0) return;
    if (!this.initialized) {
      this.seed(safeWidth, safeHeight);
      this.initialized = true;
    }
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    const isSnow = season === 'newyear';
    for (let i = 0; i < this.count; i++) {
      const drift = Math.sin(this.phase[i] as number) * (isSnow ? 22 : 36);
      this.x[i] = (this.x[i] as number) + (drift + (isSnow ? 8 : 52)) * step;
      this.y[i] = (this.y[i] as number) + (this.speed[i] as number) * step;
      if ((this.y[i] as number) > safeHeight + 24) {
        this.y[i] = -24;
        this.x[i] = hash(i, 7) * safeWidth;
      }
      if ((this.x[i] as number) > safeWidth + 24) this.x[i] = -24;
      if ((this.x[i] as number) < -24) this.x[i] = safeWidth + 24;
      this.phase[i] = (this.phase[i] as number) + step * (isSnow ? 0.9 : 1.4);
    }
  }

  private seed(width: number, height: number): void {
    const isSnow = this.season === 'newyear';
    for (let i = 0; i < this.count; i++) {
      this.x[i] = hash(i, 1) * width;
      this.y[i] = hash(i, 2) * height;
      this.speed[i] = (isSnow ? 34 : 26) + hash(i, 3) * (isSnow ? 46 : 38);
      this.size[i] = (isSnow ? 9 : 11) + hash(i, 4) * 8;
      this.spin[i] = (hash(i, 5) - 0.5) * 2.4;
      this.phase[i] = hash(i, 6) * Math.PI * 2;
    }
  }

  draw(ctx: CanvasRenderingContext2D, atlas: SpriteAtlas, time: number): void {
    if (this.count === 0) return;
    const isSnow = this.season === 'newyear';
    const sprite = isSnow ? atlas.seasonal.snowflake : atlas.seasonal.petal;
    ctx.save();
    for (let i = 0; i < this.count; i++) {
      const size = this.size[i] as number;
      const rotation = time * (this.spin[i] as number) + (this.phase[i] as number);
      const alpha = isSnow ? 0.62 + 0.3 * Math.sin(time * 1.7 + i) : 0.55;
      ctx.save();
      ctx.translate(this.x[i] as number, this.y[i] as number);
      ctx.rotate(rotation);
      ctx.globalAlpha = Math.max(0.15, Math.min(0.95, alpha));
      ctx.drawImage(
        atlas.canvas,
        sprite.x,
        sprite.y,
        sprite.w,
        sprite.h,
        -size * 0.5,
        -size * 0.5,
        size,
        size,
      );
      ctx.restore();
    }
    ctx.restore();
  }
}
