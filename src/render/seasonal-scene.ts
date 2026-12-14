/**
 * Чистая модель сезонной сцены (этап 4, исправление S-1): Санта на санях
 * с подарками в newyear и весенние бонусные коробки в spring.
 *
 * Модуль не знает DOM и Canvas: только таймеры, координаты и счётчики.
 * Все объекты/массивы создаются в конструкторе; `update()` не аллоцирует.
 * Рендер (`drawImage` из атласа) живёт в `seasonal.ts`/`renderer.ts`.
 * Эффекты полностью выключаются при `seasonalEffectsEnabled() === false`
 * (none/econom/renderScale < 0.85), как снег и лепестки.
 */
import type { QualityPreset } from './quality';
import type { ActiveSeason } from '../seasons/config';
import { seasonalEffectsEnabled } from '../seasons/ambient';

export const SANTA_INTERVAL_MIN = 18;
export const SANTA_INTERVAL_MAX = 25;
export const SANTA_FLIGHT_SECONDS = 4.4;
export const SANTA_GIFT_MIN = 3;
export const SANTA_GIFT_MAX = 5;
export const SANTA_GIFT_CAPACITY = 8;
export const SPRING_BOX_MIN = 2;
export const SPRING_BOX_MAX = 3;
export const SPRING_BOX_CAPACITY = 3;
export const SPRING_BOX_LIFE = 6.4;
export const SPRING_WAVE_MIN = 8;
export const SPRING_WAVE_MAX = 12;
export const SEASONAL_SCENE_SEED = 20261214;

/** Падающий подарок из саней. Объект переиспользуется. */
export interface SeasonalGift {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  spin: number;
  life: number;
  maxLife: number;
  size: number;
}

/** Снимок саней: позиция, наклон и прозрачность у краёв экрана. */
export interface SeasonalSanta {
  active: boolean;
  x: number;
  y: number;
  rotation: number;
  alpha: number;
  direction: number;
}

/** Весенняя коробка на экране; лепестки рисуются вокруг по phase. */
export interface SeasonalBox {
  active: boolean;
  x: number;
  y: number;
  age: number;
  life: number;
  maxLife: number;
  phase: number;
  rotation: number;
}

const TAU = Math.PI * 2;

export class SeasonalScene {
  private readonly giftsValue: SeasonalGift[] = [];
  private readonly boxesValue: SeasonalBox[] = [];
  private readonly santaValue: SeasonalSanta = {
    active: false,
    x: 0,
    y: 0,
    rotation: 0,
    alpha: 0,
    direction: 1,
  };

  private rngState: number;
  private timeValue = 0;
  private widthValue = 1;
  private heightValue = 1;
  private lastSeason: ActiveSeason = 'none';
  private enabledValue = false;
  private santaNowRequested = false;

  private santaScheduled = false;
  private nextSantaAt = 0;
  private flightStart = 0;
  private flightDuration = SANTA_FLIGHT_SECONDS;
  private flightStartX = 0;
  private flightEndX = 0;
  private flightY = 0;
  private flightGiftCountValue = 0;
  private dropIndex = 0;
  private giftsDroppedValue = 0;
  private santaFlightsValue = 0;
  private giftCursor = 0;

  private boxWaveScheduled = false;
  private nextBoxWaveAt = 0;
  private boxWavesValue = 0;
  private boxesNowRequested = false;

  constructor(seed = SEASONAL_SCENE_SEED) {
    this.rngState = Number.isFinite(seed) && seed > 0 ? seed >>> 0 : SEASONAL_SCENE_SEED;
    for (let i = 0; i < SANTA_GIFT_CAPACITY; i++) {
      this.giftsValue.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        rotation: 0,
        spin: 0,
        life: 0,
        maxLife: 0,
        size: 0,
      });
    }
    for (let i = 0; i < SPRING_BOX_CAPACITY; i++) {
      this.boxesValue.push({
        active: false,
        x: 0,
        y: 0,
        age: 0,
        life: 0,
        maxLife: 0,
        phase: 0,
        rotation: 0,
      });
    }
  }

  get time(): number {
    return this.timeValue;
  }

  get enabled(): boolean {
    return this.enabledValue;
  }

  get santa(): SeasonalSanta {
    return this.santaValue;
  }

  get gifts(): readonly SeasonalGift[] {
    return this.giftsValue;
  }

  get boxes(): readonly SeasonalBox[] {
    return this.boxesValue;
  }

  get giftsDropped(): number {
    return this.giftsDroppedValue;
  }

  get giftCount(): number {
    return this.flightGiftCountValue;
  }

  get santaFlights(): number {
    return this.santaFlightsValue;
  }

  get boxWaves(): number {
    return this.boxWavesValue;
  }

  get activeGiftCount(): number {
    let count = 0;
    for (let i = 0; i < this.giftsValue.length; i++) {
      if ((this.giftsValue[i] as SeasonalGift).active) count++;
    }
    return count;
  }

  get activeBoxCount(): number {
    let count = 0;
    for (let i = 0; i < this.boxesValue.length; i++) {
      if ((this.boxesValue[i] as SeasonalBox).active) count++;
    }
    return count;
  }

  /** Демо `?santa=now`: первый пролёт начнётся на следующем update. */
  requestSantaNow(): void {
    this.santaNowRequested = true;
  }

  /** Демо `?season=spring&boxes=now`: первая волна коробок сразу на следующем update. */
  requestBoxesNow(): void {
    this.boxesNowRequested = true;
  }

  /**
   * Шаг сцены. Все параметры скалярные: объект качества не создаётся в кадре.
   * Возвращает true, если сцена активна.
   */
  update(
    dt: number,
    width: number,
    height: number,
    season: ActiveSeason,
    preset: QualityPreset,
    renderScale: number,
    particleLimit: number,
  ): boolean {
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    this.timeValue += step;
    this.widthValue = Number.isFinite(width) && width > 0 ? width : 1;
    this.heightValue = Number.isFinite(height) && height > 0 ? height : 1;

    if (season !== this.lastSeason) {
      this.lastSeason = season;
      this.clearEffects();
      this.santaScheduled = false;
      this.boxWaveScheduled = false;
    } else {
    }

    const enabled = seasonalEffectsEnabled(season, preset, renderScale, particleLimit);
    if (!enabled) {
      if (this.enabledValue) this.clearEffects();
      this.enabledValue = false;
      this.santaScheduled = false;
      this.boxWaveScheduled = false;
      return false;
    }

    this.enabledValue = true;
    if (season === 'newyear') this.updateNewyear(step);
    else if (season === 'spring') this.updateSpring(step);
    return true;
  }

  private updateNewyear(step: number): void {
    if (!this.santaScheduled) {
      this.santaScheduled = true;
      this.nextSantaAt = this.timeValue + this.randomRange(SANTA_INTERVAL_MIN, SANTA_INTERVAL_MAX);
    }
    if (this.santaNowRequested && !this.santaValue.active) {
      this.santaNowRequested = false;
      this.startSantaFlight(0.18);
    }

    const santa = this.santaValue;
    if (santa.active) {
      const progress = (this.timeValue - this.flightStart) / this.flightDuration;
      if (progress >= 1) {
        santa.active = false;
        santa.alpha = 0;
      } else {
        santa.x = this.flightStartX + (this.flightEndX - this.flightStartX) * progress;
        santa.y = this.flightY + Math.sin(progress * Math.PI) * -22;
        santa.alpha = Math.min(1, progress / 0.08, (1 - progress) / 0.08);
        santa.rotation = 0.05 * santa.direction;
        while (this.dropIndex < this.flightGiftCountValue) {
          const threshold = (this.dropIndex + 1) / (this.flightGiftCountValue + 1);
          if (progress < threshold) break;
          this.dropGift(santa);
          this.dropIndex++;
        }
      }
    }

    if (!santa.active && this.timeValue >= this.nextSantaAt) {
      this.startSantaFlight();
    }

    for (let i = 0; i < this.giftsValue.length; i++) {
      const gift = this.giftsValue[i] as SeasonalGift;
      if (!gift.active) continue;
      gift.vy += 58 * step;
      gift.x += gift.vx * step;
      gift.y += gift.vy * step;
      gift.rotation += gift.spin * step;
      gift.life -= step;
      if (gift.life <= 0 || gift.y > this.heightValue + 60) {
        gift.active = false;
        gift.life = 0;
      }
    }
  }

  private updateSpring(step: number): void {
    if (!this.boxWaveScheduled) {
      this.boxWaveScheduled = true;
      this.nextBoxWaveAt = this.timeValue + 0.8;
    }
    if (this.boxesNowRequested) {
      this.boxesNowRequested = false;
      this.spawnBoxWave();
      this.nextBoxWaveAt = this.timeValue + this.randomRange(SPRING_WAVE_MIN, SPRING_WAVE_MAX);
    } else if (this.timeValue >= this.nextBoxWaveAt) {
      this.spawnBoxWave();
      this.nextBoxWaveAt = this.timeValue + this.randomRange(SPRING_WAVE_MIN, SPRING_WAVE_MAX);
    }
    for (let i = 0; i < this.boxesValue.length; i++) {
      const box = this.boxesValue[i] as SeasonalBox;
      if (!box.active) continue;
      box.age += step;
      box.life -= step;
      if (box.life <= 0) {
        box.active = false;
        box.life = 0;
      }
    }
  }

  private startSantaFlight(progressOffset = 0): void {
    const santa = this.santaValue;
    const direction = this.random() < 0.5 ? -1 : 1;
    santa.active = true;
    santa.direction = direction;
    santa.alpha = 0;
    santa.rotation = 0.05 * direction;
    this.flightDuration = SANTA_FLIGHT_SECONDS + this.random() * 0.8;
    this.flightStart =
      this.timeValue - this.flightDuration * Math.max(0, Math.min(0.5, progressOffset));
    this.flightStartX = direction > 0 ? -140 : this.widthValue + 140;
    this.flightEndX = direction > 0 ? this.widthValue + 140 : -140;
    this.flightY = this.heightValue * (0.16 + this.random() * 0.08);
    santa.x = this.flightStartX;
    santa.y = this.flightY;
    this.flightGiftCountValue =
      SANTA_GIFT_MIN + Math.floor(this.random() * (SANTA_GIFT_MAX - SANTA_GIFT_MIN + 1));
    this.dropIndex = 0;
    this.santaFlightsValue++;
    this.nextSantaAt =
      this.timeValue + this.randomRange(SANTA_INTERVAL_MIN, SANTA_INTERVAL_MAX);
  }

  private dropGift(santa: SeasonalSanta): void {
    const gift = this.giftsValue[this.giftCursor] as SeasonalGift;
    this.giftCursor = (this.giftCursor + 1) % this.giftsValue.length;
    gift.active = true;
    gift.x = santa.x + (this.random() - 0.5) * 18;
    gift.y = santa.y + 16;
    gift.vx = (this.random() - 0.5) * 34;
    gift.vy = 60 + this.random() * 45;
    gift.rotation = (this.random() - 0.5) * 0.6;
    gift.spin = (this.random() - 0.5) * 2.8;
    gift.life = 2.8 + this.random() * 0.8;
    gift.maxLife = gift.life;
    gift.size = 34 + this.random() * 8;
    this.giftsDroppedValue++;
  }

  private spawnBoxWave(): void {
    this.boxWavesValue++;
    const count =
      SPRING_BOX_MIN + Math.floor(this.random() * (SPRING_BOX_MAX - SPRING_BOX_MIN + 1));
    for (let i = 0; i < this.boxesValue.length; i++) {
      const box = this.boxesValue[i] as SeasonalBox;
      if (i >= count) {
        box.active = false;
        continue;
      }
      box.active = true;
      box.x = this.widthValue * (0.18 + this.random() * 0.64);
      box.y = this.heightValue * (0.52 + this.random() * 0.25);
      box.age = 0;
      box.life = SPRING_BOX_LIFE + this.random() * 0.9;
      box.maxLife = box.life;
      box.phase = this.random() * TAU;
      box.rotation = (this.random() - 0.5) * 0.2;
    }
  }

  private clearEffects(): void {
    const santa = this.santaValue;
    santa.active = false;
    santa.alpha = 0;
    for (let i = 0; i < this.giftsValue.length; i++) {
      const gift = this.giftsValue[i] as SeasonalGift;
      gift.active = false;
      gift.life = 0;
    }
    for (let i = 0; i < this.boxesValue.length; i++) {
      const box = this.boxesValue[i] as SeasonalBox;
      box.active = false;
      box.life = 0;
    }
    this.giftCursor = 0;
  }

  private random(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  private randomRange(min: number, max: number): number {
    return min + this.random() * (max - min);
  }
}
