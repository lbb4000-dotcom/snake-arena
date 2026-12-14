/**
 * Canvas 2D рендерер этапа 4А: фон-паттерн, пульсирующая граница, лут,
 * змейки с LOD-телом и палитрами скинов, свечение головы, шлейф буста,
 * частицы и лёгкий HUD. В кадре нет shadowBlur/createRadialGradient/arc+fill
 * для сотен объектов: только drawImage, один clip и несколько stroke.
 */
import type { World } from '../game';
import type { Actor } from '../game/actor';
import type { LootItem } from '../game/loot';
import { DEFAULT_SKIN_ID, SKINS, skinIndex } from '../game/skins';
import type { Camera, CameraBounds } from './camera';
import type { AutoFpsGovernor } from './quality';
import type { AtlasSprite, SkinSprites, SpriteAtlas } from './atlas';
import { ArenaBackground } from './background';
import {
  bodySegmentStep,
  isCircleVisible,
  isPointVisible,
} from './lod';

const TAU = Math.PI * 2;
const PARTICLE_CAPACITY = 150;
const PARTICLE_LIFE = 0.55;
const HUD_INTERVAL = 0.25;
const BODY_OVERSCAN = 2.2;

export interface RenderStats {
  drawnLoot: number;
  drawnSnakes: number;
  visibleSegments: number;
  visibleParticles: number;
  renderScale: number;
}

export interface RendererOptions {
  canvas: HTMLCanvasElement;
  world: World;
  atlas: SpriteAtlas;
  camera: Camera;
  governor: AutoFpsGovernor;
  playerSkinId?: string;
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly camera: Camera;
  readonly governor: AutoFpsGovernor;
  readonly stats: RenderStats = {
    drawnLoot: 0,
    drawnSnakes: 0,
    visibleSegments: 0,
    visibleParticles: 0,
    renderScale: 1,
  };

  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: SpriteAtlas;
  private readonly background: ArenaBackground;
  private readonly bounds: CameraBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  private readonly point: { x: number; y: number } = { x: 0, y: 0 };

  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;
  private appliedScale = 1;
  private pixelScale = 1;
  private playerSkin = 0;

  private readonly particleX = new Float32Array(PARTICLE_CAPACITY);
  private readonly particleY = new Float32Array(PARTICLE_CAPACITY);
  private readonly particleVx = new Float32Array(PARTICLE_CAPACITY);
  private readonly particleVy = new Float32Array(PARTICLE_CAPACITY);
  private readonly particleLife = new Float32Array(PARTICLE_CAPACITY);
  private particleCursor = 0;

  private hudTimer = 0;
  private readonly hudTop: string[] = ['', '', '', '', ''];
  private hudMass = '';
  private hudScore = '';
  private hudRank = '';
  private hudEnergy = 0;

  constructor(options: RendererOptions) {
    this.canvas = options.canvas;
    this.atlas = options.atlas;
    this.camera = options.camera;
    this.governor = options.governor;
    const ctx = this.canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (ctx === null) {
      throw new Error('Renderer: браузер не дал 2d-контекст');
    }
    this.ctx = ctx;
    this.background = new ArenaBackground(ctx);
    this.playerSkin = skinIndex(options.playerSkinId ?? DEFAULT_SKIN_ID);
    this.ctx.imageSmoothingEnabled = true;
  }

  setPlayerSkin(id: string): void {
    this.playerSkin = skinIndex(id);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number, renderScale: number): void {
    if (!Number.isFinite(cssWidth) || !Number.isFinite(cssHeight) || cssWidth <= 0 || cssHeight <= 0) {
      return;
    }
    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    this.dpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
    this.appliedScale = Number.isFinite(renderScale) && renderScale > 0 ? renderScale : 1;
    this.camera.setViewport(cssWidth, cssHeight);
    this.applyCanvasSize();
  }

  private applyCanvasSize(): void {
    const width = Math.max(1, Math.floor(this.cssWidth * this.dpr * this.appliedScale));
    const height = Math.max(1, Math.floor(this.cssHeight * this.dpr * this.appliedScale));
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.canvas.style.width = `${this.cssWidth}px`;
    this.canvas.style.height = `${this.cssHeight}px`;
    this.pixelScale = width / this.cssWidth;
  }

  render(world: World, dt: number, totalTime: number): RenderStats {
    if (this.appliedScale !== this.governor.renderScale) {
      this.appliedScale = this.governor.renderScale;
      this.applyCanvasSize();
    }
    const player = world.player;
    this.camera.update(
      dt,
      player.snake.x,
      player.snake.y,
      player.snake.length,
      player.effects.eagleEye,
    );
    this.camera.getVisibleBounds(this.bounds);
    this.updateParticles(dt);

    this.stats.drawnLoot = 0;
    this.stats.drawnSnakes = 0;
    this.stats.visibleSegments = 0;
    this.stats.visibleParticles = 0;
    this.stats.renderScale = this.governor.renderScale;

    const ctx = this.ctx;
    const pixel = this.pixelScale;
    ctx.setTransform(pixel, 0, 0, pixel, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#050816';
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    this.background.draw(ctx, this.camera, this.cssWidth, this.cssHeight, world.arena.radius);
    this.setWorldTransform(ctx);
    this.drawArenaBorder(ctx, world, totalTime);
    this.drawLoot(ctx, world, totalTime);
    this.drawActors(ctx, world, totalTime);
    if (player.alive && player.boostActive) this.spawnBoostParticle(player, totalTime);
    this.drawParticles(ctx);
    this.drawHud(ctx, world, dt);
    return this.stats;
  }

  private setWorldTransform(ctx: CanvasRenderingContext2D): void {
    const zoom = this.camera.zoom;
    const scale = this.pixelScale * zoom;
    const tx = this.pixelScale * (this.cssWidth * 0.5 - this.camera.x * zoom);
    const ty = this.pixelScale * (this.cssHeight * 0.5 - this.camera.y * zoom);
    ctx.setTransform(scale, 0, 0, scale, tx, ty);
  }

  private drawArenaBorder(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const pulse = 0.62 + 0.18 * Math.sin(time * 2.1);
    const radius = world.arena.radius;
    const line = 5 / this.camera.zoom;
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.lineWidth = line * 2.4;
    ctx.strokeStyle = `rgba(70, 190, 255, ${(0.1 + pulse * 0.1).toFixed(3)})`;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.lineWidth = line;
    ctx.strokeStyle = `rgba(120, 225, 255, ${(0.35 + pulse * 0.35).toFixed(3)})`;
    ctx.stroke();
    ctx.restore();
  }

  private drawLoot(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const loot = world.loot;
    const bounds = this.bounds;
    const foodSet = world.foodSet;
    for (let i = 0; i < loot.capacity; i++) {
      const item = loot.getItem(i);
      if (!item.active) continue;
      if (!isCircleVisible(item.x, item.y, item.radius + 18, bounds)) continue;
      const sprite = this.lootSprite(item, foodSet);
      if (sprite === null) continue;
      const pulse = 1 + 0.07 * Math.sin(time * 2.6 + item.id * 0.7);
      const size = (item.radius + 5) * 2.4 * pulse;
      this.drawSprite(ctx, sprite, item.x, item.y, size, size, 0, 1);
      this.stats.drawnLoot++;
    }
  }

  private lootSprite(item: LootItem, foodSet: World['foodSet']): AtlasSprite | null {
    switch (item.kind) {
      case 'crystal':
        if (foodSet === 'neon') {
          return this.atlas.neonOrbs[item.variant % this.atlas.neonOrbs.length] ?? null;
        }
        if (foodSet === 'fruits') {
          return this.atlas.fruits[item.variant % this.atlas.fruits.length] ?? null;
        }
        return this.atlas.crystals[item.variant % this.atlas.crystals.length] ?? null;
      case 'coin':
        return this.atlas.coin;
      case 'potion':
        return this.atlas.potions[item.variant % this.atlas.potions.length] ?? null;
      case 'shield':
        return this.atlas.shield;
      case 'cryo':
        return this.atlas.cryo;
      default:
        return null;
    }
  }

  private drawActors(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const actors = world.actors;
    for (let i = 0; i < actors.length; i++) {
      const actor = actors[i] as Actor;
      if (!actor.alive) continue;
      const skinIdx = actor.isPlayer
        ? this.playerSkin
        : (actor.snake.id * 3 + 1) % SKINS.length;
      const sprites = this.atlas.skins[skinIdx];
      if (sprites === undefined) continue;
      this.drawSnake(ctx, actor, sprites, world, time);
      this.stats.drawnSnakes++;
    }
  }

  private drawSnake(
    ctx: CanvasRenderingContext2D,
    actor: Actor,
    sprites: SkinSprites,
    world: World,
    time: number,
  ): void {
    const snake = actor.snake;
    const length = snake.length;
    if (length <= 0) return;
    const thickness = snake.thickness;
    const step = bodySegmentStep(thickness, length, this.governor.renderScale);
    const bodySize = thickness * 1.12;
    const bounds = this.bounds;
    const overscan = thickness * BODY_OVERSCAN;
    const maxDistance = Math.floor(length / step) * step;
    const ramp = sprites.body;
    const bandCount = ramp.length;
    let segmentIndex = 0;

    for (let distance = maxDistance; distance >= 0; distance -= step) {
      if (!snake.getBodyPointAtDistance(distance, this.point)) continue;
      if (!isPointVisible(this.point.x, this.point.y, bounds, overscan)) {
        segmentIndex++;
        continue;
      }
      const t = length > 0 ? distance / length : 0;
      const band = Math.min(bandCount - 1, Math.floor(t * bandCount));
      const bodySprite = ramp[band] ?? ramp[0];
      if (bodySprite === undefined) continue;
      this.drawSprite(ctx, bodySprite, this.point.x, this.point.y, bodySize, bodySize, 0, 1);
      this.stats.visibleSegments++;
      if (segmentIndex % 6 === 0 && sprites.accent !== undefined) {
        const accentSize = thickness * 0.62;
        this.drawSprite(
          ctx,
          sprites.accent,
          this.point.x,
          this.point.y,
          accentSize,
          accentSize,
          0,
          0.8,
        );
      }
      segmentIndex++;
    }

    if (actor.boostActive) {
      this.drawBoostTrail(ctx, actor, sprites, thickness);
    }

    const headX = snake.x;
    const headY = snake.y;
    if (!isPointVisible(headX, headY, bounds, thickness * 3)) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glowSize = thickness * (3.2 + 0.35 * Math.sin(time * 3.2 + actor.snake.id));
    this.drawSprite(ctx, sprites.glow, headX, headY, glowSize, glowSize, 0, 0.55);
    ctx.restore();

    const headSize = thickness * 1.2;
    this.drawSprite(ctx, sprites.body[0] ?? sprites.glow, headX, headY, headSize, headSize, 0, 1);

    if (actor.invulnUntil > world.time) {
      const blink = 0.55 + 0.35 * Math.sin(time * 16);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      this.drawSprite(ctx, sprites.glow, headX, headY, thickness * 2.6, thickness * 2.6, 0, blink * 0.6);
      ctx.restore();
    }
    if (actor.shieldCharges > 0) {
      const shieldSize = thickness * 2.7;
      this.drawSprite(ctx, this.atlas.shield, headX, headY, shieldSize, shieldSize, 0, 0.72);
    }

    const angle = snake.angle;
    const forwardX = Math.cos(angle);
    const forwardY = Math.sin(angle);
    const sideX = -forwardY;
    const sideY = forwardX;
    const eyeSize = thickness * 0.86;
    const eyeForward = thickness * 0.34;
    const eyeSide = thickness * 0.4;
    for (let side = -1; side <= 1; side += 2) {
      const ex = headX + forwardX * eyeForward + sideX * side * eyeSide;
      const ey = headY + forwardY * eyeForward + sideY * side * eyeSide;
      this.drawSprite(ctx, sprites.eye, ex, ey, eyeSize, eyeSize, angle, 0.96);
    }
  }

  private drawBoostTrail(
    ctx: CanvasRenderingContext2D,
    actor: Actor,
    sprites: SkinSprites,
    thickness: number,
  ): void {
    const quality = this.governor.trailQuality;
    const count = Math.max(2, Math.floor(8 * quality));
    const snake = actor.snake;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 1; i <= count; i++) {
      const distance = thickness * 0.9 * i;
      if (!snake.getBodyPointAtDistance(distance, this.point)) break;
      if (!isPointVisible(this.point.x, this.point.y, this.bounds, thickness)) continue;
      const size = thickness * (2.2 - i * 0.16);
      const alpha = Math.max(0.06, 0.3 - i * 0.028) * quality;
      this.drawSprite(ctx, sprites.glow, this.point.x, this.point.y, size, size, 0, alpha);
    }
    ctx.restore();
  }

  private updateParticles(dt: number): void {
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    for (let i = 0; i < PARTICLE_CAPACITY; i++) {
      const life = this.particleLife[i] as number;
      if (life <= 0) continue;
      const next = life - step;
      if (next <= 0) {
        this.particleLife[i] = 0;
        continue;
      }
      this.particleLife[i] = next;
      this.particleX[i] = (this.particleX[i] as number) + (this.particleVx[i] as number) * step;
      this.particleY[i] = (this.particleY[i] as number) + (this.particleVy[i] as number) * step;
    }
  }

  private spawnBoostParticle(actor: Actor, time: number): void {
    let active = 0;
    for (let i = 0; i < PARTICLE_CAPACITY; i++) {
      if ((this.particleLife[i] as number) > 0) active++;
    }
    if (active >= this.governor.particleLimit) return;
    const snake = actor.snake;
    const index = this.particleCursor;
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_CAPACITY;
    const angle = snake.angle + Math.PI;
    const jitter = Math.sin(time * 12.7 + index) * 7;
    this.particleX[index] = snake.x + Math.cos(angle) * snake.thickness * 0.7 + Math.cos(angle + Math.PI * 0.5) * jitter;
    this.particleY[index] = snake.y + Math.sin(angle) * snake.thickness * 0.7 + Math.sin(angle + Math.PI * 0.5) * jitter;
    this.particleVx[index] = Math.cos(angle) * 30 + Math.sin(time * 5 + index) * 14;
    this.particleVy[index] = Math.sin(angle) * 30 + Math.cos(time * 4 + index) * 14;
    this.particleLife[index] = PARTICLE_LIFE;
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < PARTICLE_CAPACITY; i++) {
      const life = this.particleLife[i] as number;
      if (life <= 0) continue;
      const x = this.particleX[i] as number;
      const y = this.particleY[i] as number;
      if (!isPointVisible(x, y, this.bounds, 20)) continue;
      const alpha = Math.min(1, life / PARTICLE_LIFE);
      const size = 10 + (1 - alpha) * 12;
      this.drawSprite(ctx, this.atlas.particle, x, y, size, size, 0, alpha);
      this.stats.visibleParticles++;
    }
    ctx.restore();
  }

  private drawSprite(
    ctx: CanvasRenderingContext2D,
    sprite: AtlasSprite,
    x: number,
    y: number,
    width: number,
    height: number,
    rotation: number,
    alpha: number,
  ): void {
    if (rotation === 0) {
      ctx.globalAlpha = alpha;
      ctx.drawImage(
        this.atlas.canvas,
        sprite.x,
        sprite.y,
        sprite.w,
        sprite.h,
        x - width * 0.5,
        y - height * 0.5,
        width,
        height,
      );
      ctx.globalAlpha = 1;
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.globalAlpha = alpha;
    ctx.drawImage(
      this.atlas.canvas,
      sprite.x,
      sprite.y,
      sprite.w,
      sprite.h,
      -width * 0.5,
      -height * 0.5,
      width,
      height,
    );
    ctx.restore();
  }

  private updateHud(world: World, dt: number): void {
    this.hudTimer -= dt;
    if (this.hudTimer > 0) return;
    this.hudTimer = HUD_INTERVAL;
    const player = world.player;
    this.hudMass = `Масса ${Math.round(player.snake.length)}`;
    this.hudScore = `Очки ${Math.round(player.score)}`;
    const rank = world.leaderboard.playerRank;
    this.hudRank = rank > 0 ? `Место ${rank}` : 'Место —';
    this.hudEnergy = Math.round(player.energy);
    const board = world.leaderboard;
    for (let i = 0; i < this.hudTop.length; i++) {
      if (i >= board.count) {
        this.hudTop[i] = '';
        continue;
      }
      const id = board.getId(i);
      const name = id === player.snake.id ? 'Вы' : `#${id}`;
      this.hudTop[i] = `${i + 1}. ${name} · ${Math.round(board.getMass(i))}`;
    }
  }

  private drawHud(ctx: CanvasRenderingContext2D, world: World, dt: number): void {
    this.updateHud(world, dt);
    ctx.setTransform(this.pixelScale, 0, 0, this.pixelScale, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    ctx.fillStyle = 'rgba(4, 10, 22, 0.62)';
    ctx.fillRect(14, 14, 202, 76);
    ctx.strokeStyle = 'rgba(70, 190, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(14.5, 14.5, 201, 75);

    ctx.font = '600 14px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillStyle = '#dff6ff';
    ctx.fillText(this.hudMass, 26, 34);
    ctx.fillStyle = '#9fe7ff';
    ctx.fillText(this.hudScore, 26, 56);

    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(26, 70, 176, 7);
    const energy = this.hudEnergy / 100;
    ctx.fillStyle = energy > 0.3 ? '#4fe0c0' : '#ff9a3d';
    ctx.fillRect(26, 70, 176 * Math.max(0, Math.min(1, energy)), 7);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#7fd4ff';
    ctx.fillText(this.hudRank, 204, 34);

    if (world.leaderboard.count > 0) {
      const panelHeight = 22 + this.hudTop.length * 18;
      const panelX = this.cssWidth - 208;
      ctx.fillStyle = 'rgba(4, 10, 22, 0.62)';
      ctx.fillRect(panelX, 14, 194, panelHeight);
      ctx.strokeStyle = 'rgba(70, 190, 255, 0.25)';
      ctx.strokeRect(panelX + 0.5, 14.5, 193, panelHeight - 1);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#7fd4ff';
      ctx.font = '700 13px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillText('ТОП-5', panelX + 12, 30);
      ctx.font = '500 13px system-ui, -apple-system, "Segoe UI", sans-serif';
      for (let i = 0; i < this.hudTop.length; i++) {
        const line = this.hudTop[i] as string;
        if (line === '') continue;
        const isPlayer = i === world.leaderboard.playerRank - 1;
        ctx.fillStyle = isPlayer ? '#ffe58a' : '#cfe9f7';
        ctx.fillText(line, panelX + 12, 50 + i * 18);
      }
    }
  }
}
