/**
 * Сезонный ambient этапа 4Б: снег в newyear и лепестки в spring.
 * Частицы живут в экранных координатах, предсозданы и не аллоцируют в кадре.
 * Количество считается по seasonalParticleCount (0 при «Эконом»/деградации).
 */
import type { QualityPreset } from './quality';
import {
  seasonalParticleCountFor,
  seasonalHatEnabledFor,
} from '../seasons/ambient';
import type { ActiveSeason } from '../seasons/config';
import type { SpriteAtlas } from './atlas';
import { SeasonalScene } from './seasonal-scene';

export const SEASONAL_CAPACITY = 96;
const TAU = Math.PI * 2;
const SANTA_DRAW_WIDTH = 196;
const SANTA_DRAW_HEIGHT = 124;
const GIFT_GLOW_SIZE = 1.9;
const SPRING_BOX_SIZE = 70;
const SPRING_PETAL_SIZE = 17;

function hash(index: number, salt: number): number {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

export class SeasonalAmbient {
  /** Санта/подарки/весенние коробки: чистая модель, без DOM. */
  readonly scene: SeasonalScene;
  private presetValue: QualityPreset;
  private count = 0;
  private season: ActiveSeason = 'none';
  private initialized = false;
  private hatsEnabledValue = false;
  private readonly x = new Float32Array(SEASONAL_CAPACITY);
  private readonly y = new Float32Array(SEASONAL_CAPACITY);
  private readonly speed = new Float32Array(SEASONAL_CAPACITY);
  private readonly size = new Float32Array(SEASONAL_CAPACITY);
  private readonly spin = new Float32Array(SEASONAL_CAPACITY);
  private readonly phase = new Float32Array(SEASONAL_CAPACITY);

  constructor(preset: QualityPreset, santaNow = false, boxesNow = false) {
    this.presetValue = preset;
    this.scene = new SeasonalScene();
    if (santaNow) this.scene.requestSantaNow();
    if (boxesNow) this.scene.requestBoxesNow();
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
    return this.hatsEnabledValue;
  }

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
    this.scene.update(
      dt,
      safeWidth,
      safeHeight,
      season,
      this.presetValue,
      renderScale,
      particleLimit,
    );
    this.hatsEnabledValue = seasonalHatEnabledFor(
      season,
      this.presetValue,
      renderScale,
      particleLimit,
    );
    const desired = seasonalParticleCountFor(
      season,
      this.presetValue,
      renderScale,
      particleLimit,
    );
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
    if (this.count > 0) {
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
    this.drawScene(ctx, atlas);
  }

  private drawScene(ctx: CanvasRenderingContext2D, atlas: SpriteAtlas): void {
    if (!this.scene.enabled) return;
    if (this.season === 'spring') {
      this.drawSpringBoxes(ctx, atlas);
      return;
    }
    if (this.season !== 'newyear') return;
    this.drawGifts(ctx, atlas);
    const santa = this.scene.santa;
    if (!santa.active || santa.alpha <= 0) return;
    const sprite = atlas.seasonal.santaSleigh;
    ctx.save();
    ctx.translate(santa.x, santa.y);
    ctx.rotate(santa.rotation);
    ctx.globalAlpha = santa.alpha;
    ctx.drawImage(
      atlas.canvas,
      sprite.x,
      sprite.y,
      sprite.w,
      sprite.h,
      -SANTA_DRAW_WIDTH * 0.5,
      -SANTA_DRAW_HEIGHT * 0.5,
      SANTA_DRAW_WIDTH,
      SANTA_DRAW_HEIGHT,
    );
    ctx.restore();
  }

  private drawSpringBoxes(ctx: CanvasRenderingContext2D, atlas: SpriteAtlas): void {
    const boxes = this.scene.boxes;
    const boxSprite = atlas.seasonal.springBox;
    const petalSprite = atlas.seasonal.petal;
    const sceneTime = this.scene.time;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box === undefined || !box.active) continue;
      const fadeIn = box.age < 0.45 ? box.age / 0.45 : 1;
      const fadeOut = box.life < 0.9 ? box.life / 0.9 : 1;
      const alpha = Math.max(0, Math.min(1, fadeIn, fadeOut));
      if (alpha <= 0) continue;
      const bob = Math.sin(sceneTime * 1.9 + box.phase) * 5;
      const size = SPRING_BOX_SIZE + Math.sin(sceneTime * 2.4 + box.phase) * 4;
      ctx.save();
      ctx.translate(box.x, box.y + bob);
      ctx.rotate(box.rotation + Math.sin(sceneTime * 1.2 + box.phase) * 0.08);
      ctx.globalAlpha = alpha * 0.85;
      for (let petal = 0; petal < 3; petal++) {
        const orbit = sceneTime * 0.9 + box.phase + petal * (TAU / 3);
        const px = Math.cos(orbit) * size * 0.55;
        const py = Math.sin(orbit * 1.3) * size * 0.36 - size * 0.08;
        const petalSize = SPRING_PETAL_SIZE + Math.sin(sceneTime * 3 + petal) * 2;
        ctx.drawImage(
          atlas.canvas,
          petalSprite.x,
          petalSprite.y,
          petalSprite.w,
          petalSprite.h,
          px - petalSize * 0.5,
          py - petalSize * 0.5,
          petalSize,
          petalSize,
        );
      }
      ctx.globalAlpha = alpha;
      ctx.drawImage(
        atlas.canvas,
        boxSprite.x,
        boxSprite.y,
        boxSprite.w,
        boxSprite.h,
        -size * 0.5,
        -size * 0.5,
        size,
        size,
      );
      ctx.restore();
    }
  }

  private drawGifts(ctx: CanvasRenderingContext2D, atlas: SpriteAtlas): void {
    const gifts = this.scene.gifts;
    const giftSprite = atlas.seasonal.gift;
    const glowSprite = atlas.particle;
    for (let i = 0; i < gifts.length; i++) {
      const gift = gifts[i];
      if (gift === undefined || !gift.active) continue;
      const fade = Math.min(1, gift.life / 1.2);
      if (fade <= 0) continue;
      const glowSize = gift.size * GIFT_GLOW_SIZE;
      ctx.save();
      ctx.translate(gift.x, gift.y);
      ctx.rotate(gift.rotation);
      ctx.globalAlpha = fade * 0.22;
      ctx.drawImage(
        atlas.canvas,
        glowSprite.x,
        glowSprite.y,
        glowSprite.w,
        glowSprite.h,
        -glowSize * 0.5,
        -glowSize * 0.5,
        glowSize,
        glowSize,
      );
      ctx.globalAlpha = fade;
      ctx.drawImage(
        atlas.canvas,
        giftSprite.x,
        giftSprite.y,
        giftSprite.w,
        giftSprite.h,
        -gift.size * 0.5,
        -gift.size * 0.5,
        gift.size,
        gift.size,
      );
      ctx.restore();
    }
  }
}
