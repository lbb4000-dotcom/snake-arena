/**
 * Canvas 2D рендерер этапа 4Б: атласные боссы с бронёй и телеграфом,
 * лужи/снаряды/змеёныши/мины, кольцо сундука, Bounty, сжатие, сезонные
 * эффекты, радар лута, мини-карта и расширенный HUD.
 * В кадре нет shadowBlur/createRadialGradient/arc+fill для сотен объектов:
 * только drawImage; единичные дуги вынесены в arena-fx/minimap.
 */
import type { World } from '../game';
import type { Actor } from '../game/actor';
import type { Boss } from '../game/boss';
import type { HudState } from '../game/visual';
import { BANNER_DURATION } from '../game/events';
import type { EventKind } from '../game/events';
import type { LootItem } from '../game/loot';
import { badgeRelationFor } from '../game/evolution';
import {
  CAMERA_SHAKE_AMPLITUDE,
  CAMERA_SHAKE_DURATION,
  IMPACT_TEXT_LEVEL_LOSS,
  LEVEL_LOSS_FLASH_DURATION,
  impactText,
} from '../game/impact';
import { BOSS_DEFEAT_DURATION, BOSS_DEFEAT_INTERVAL, BOSS_DEFEAT_BURSTS } from '../game/boss';
import { DEFAULT_SKIN_ID, SKINS, skinIndex } from '../game/skins';
import { activeSeason } from '../seasons/config';
import { CameraShake } from './camera';
import type { Camera, CameraBounds, CameraPoint } from './camera';
import type { AutoFpsGovernor, QualityPreset } from './quality';
import type { AtlasSprite, BossSprites, SkinSprites, SpriteAtlas } from './atlas';
import { ArenaBackground } from './background';
import { ArenaFx } from './arena-fx';
import { drawMinimap, MINIMAP_MARGIN, MINIMAP_SIZE } from './minimap';
import { computeBoostRect, layoutBanner } from './banner-layout';
import type { BannerLayout, BannerSafeArea } from './banner-layout';
import {
  FIRE_TRAIL_LIFE,
  FIRE_TRAIL_RADIUS,
  SHOCK_AURA_FLASH,
} from '../game/perks';
import { SeasonalAmbient } from './seasonal';
import {
  LootHeapScanner,
  RADAR_MAX_HEAPS,
  RADAR_EDGE_MARGIN,
  computeRadarArrow,
  createHudExclusions,
  createRadarArrow,
  createRadarHeap,
  fillHudExclusions,
} from './radar';
import type { MutableRadarExclusions, RadarArrow, RadarHeap } from './radar';
import {
  BADGE_RELATION_NEUTRAL,
  BADGE_RELATION_PLAYER,
  BADGE_RELATION_PREDATOR,
  BADGE_RELATION_PREY,
  LevelBadgeCache,
} from './level-badge';
import {
  armorSegmentCount,
  formatArmor,
  formatBossPhase,
  formatCampaignPhase,
  formatLives,
  formatMassProgress,
  formatMode,
  formatScore,
  formatTimer,
} from './hud-format';
import { bossVisual, bossVisualIndex, eventVisual } from './visual-descriptors';
import { bodySegmentStep, isCircleVisible, isPointVisible } from './lod';
import { drawInputVisuals } from './input-visual';
import type { InputVisualSource } from '../input/pointer-router';

const TAU = Math.PI * 2;
const PARTICLE_CAPACITY = 150;
const PARTICLE_LIFE = 0.55;
const HUD_INTERVAL = 0.25;
const BODY_OVERSCAN = 2.2;
const TELEGRAPH_LENGTH = 820;
const TELEGRAPH_WIDTH = 72;
const BOSS_ARMOR_SIZE = 18;

export interface RenderStats {
  drawnLoot: number;
  drawnSnakes: number;
  drawnBosses: number;
  visibleSegments: number;
  visibleParticles: number;
  radarArrows: number;
  seasonalParticles: number;
  renderScale: number;
}

export interface RendererOptions {
  canvas: HTMLCanvasElement;
  world: World;
  atlas: SpriteAtlas;
  camera: Camera;
  governor: AutoFpsGovernor;
  playerSkinId?: string;
  preset?: QualityPreset;
  /** Демо `?santa=now`: Санта стартует в первом же кадре newyear. */
  santaNow?: boolean;
  /** Демо `?season=spring&boxes=now`: первая волна коробок в первом кадре. */
  boxesNow?: boolean;
  /** Отступы safe-area (CSS env) для раскладки нижнего баннера. */
  safeArea?: Partial<BannerSafeArea>;
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly camera: Camera;
  readonly governor: AutoFpsGovernor;
  readonly stats: RenderStats = {
    drawnLoot: 0,
    drawnSnakes: 0,
    drawnBosses: 0,
    visibleSegments: 0,
    visibleParticles: 0,
    radarArrows: 0,
    seasonalParticles: 0,
    renderScale: 1,
  };

  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: SpriteAtlas;
  private readonly background: ArenaBackground;
  private readonly arenaFx: ArenaFx;
  private readonly seasonal: SeasonalAmbient;
  private readonly heapScanner = new LootHeapScanner();
  private readonly heaps: RadarHeap[] = [
    createRadarHeap(),
    createRadarHeap(),
    createRadarHeap(),
  ];
  private readonly arrow: RadarArrow = createRadarArrow();
  private heapCount = 0;
  private readonly bounds: CameraBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  private readonly point: { x: number; y: number } = { x: 0, y: 0 };
  private readonly screenPoint: CameraPoint = { x: 0, y: 0 };
  private readonly badgeCache = new LevelBadgeCache();
  private readonly shake = new CameraShake();
  private readonly exclusions: MutableRadarExclusions = createHudExclusions();
  private lastBossImpactSerial = 0;
  private showFps = false;
  private fpsText = '';
  private fpsSampleMs = 0;
  private fpsSampleFrames = 0;
  private readonly bannerSafe = { top: 0, right: 0, bottom: 0, left: 0 };
  private bannerLayout: BannerLayout | null = null;
  private bannerCacheTitle = '';
  private bannerCacheSubtitle = '';
  private bannerCacheKind: EventKind | null = null;
  private bannerCacheWidth = 0;
  private bannerCacheHeight = 0;

  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;
  private appliedScale = 1;
  private pixelScale = 1;
  private playerSkin = 0;
  private inputSource: InputVisualSource | null = null;
  private followCamera = false;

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
  private hudMode = '';
  private hudTime = '';
  private hudCampaign = '';
  private hudLives = '';
  private hudMassProgress = '';
  private hudSiren = '';
  private hudBossPhase = '';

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
    this.arenaFx = new ArenaFx(ctx);
    this.seasonal = new SeasonalAmbient(
      options.preset ?? 'auto',
      options.santaNow ?? false,
      options.boxesNow ?? false,
    );
    this.playerSkin = skinIndex(options.playerSkinId ?? DEFAULT_SKIN_ID);
    const safe = options.safeArea;
    if (safe !== undefined) {
      this.bannerSafe.top = safe.top !== undefined && Number.isFinite(safe.top) && safe.top > 0 ? safe.top : 0;
      this.bannerSafe.right = safe.right !== undefined && Number.isFinite(safe.right) && safe.right > 0 ? safe.right : 0;
      this.bannerSafe.bottom = safe.bottom !== undefined && Number.isFinite(safe.bottom) && safe.bottom > 0 ? safe.bottom : 0;
      this.bannerSafe.left = safe.left !== undefined && Number.isFinite(safe.left) && safe.left > 0 ? safe.left : 0;
    }
    this.ctx.imageSmoothingEnabled = true;
  }

  setPlayerSkin(id: string): void {
    this.playerSkin = skinIndex(id);
  }

  /** Источник визуализации ввода (джойстик/индикатор тапа), без аллокаций. */
  setInputSource(source: InputVisualSource | null): void {
    this.inputSource = source;
  }

  /** В режиме follow голова всегда точно в центре экрана (без лага камеры). */
  setFollowCamera(enabled: boolean): void {
    this.followCamera = Boolean(enabled);
  }

  /** Тумблер FPS-счётчика (этап 7А, по умолчанию скрыт). */
  setShowFps(enabled: boolean): void {
    this.showFps = Boolean(enabled);
    if (!this.showFps) {
      this.fpsText = '';
      this.fpsSampleMs = 0;
      this.fpsSampleFrames = 0;
    }
  }

  /**
   * Обновление safe-area отступов (resize/поворот/смена выреза): пересчёт
   * раскладки баннера и прямоугольника BOOST. Кэш баннера сбрасывается
   * (разовый cache miss на следующем кадре с баннером; полный предрасчёт
   * вне кадра не требуется — раскладка кэшируется до смены текста/размера).
   */
  setSafeArea(safeArea: Partial<BannerSafeArea>): void {
    const read = (value: number | undefined): number =>
      value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
    this.bannerSafe.top = read(safeArea.top);
    this.bannerSafe.right = read(safeArea.right);
    this.bannerSafe.bottom = read(safeArea.bottom);
    this.bannerSafe.left = read(safeArea.left);
    this.bannerCacheWidth = -1;
    this.bannerCacheHeight = -1;
  }

  /** Смена пресета качества из настроек: governor, сезонные частицы, размер. */
  setPreset(preset: QualityPreset): void {
    this.governor.setPreset(preset);
    this.seasonal.setPreset(preset);
    this.resize(this.cssWidth, this.cssHeight, this.dpr, this.governor.renderScale);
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
    if (this.followCamera) this.camera.snapTo(player.snake.x, player.snake.y);
    this.camera.getVisibleBounds(this.bounds);
    const impactState = world.impactVisualState;
    if (impactState.bossImpactSerial !== this.lastBossImpactSerial) {
      this.lastBossImpactSerial = impactState.bossImpactSerial;
      if (impactState.bossImpactSerial > 0) {
        this.shake.trigger(CAMERA_SHAKE_DURATION, CAMERA_SHAKE_AMPLITUDE);
      }
    }
    this.shake.update(dt, totalTime);
    this.updateFps(dt);
    this.updateParticles(dt);
    this.seasonal.update(
      dt,
      this.cssWidth,
      this.cssHeight,
      activeSeason,
      this.governor.renderScale,
      this.governor.particleLimit,
    );
    this.heapCount = this.heapScanner.scan(world.loot, RADAR_MAX_HEAPS, this.heaps);

    this.stats.drawnLoot = 0;
    this.stats.drawnSnakes = 0;
    this.stats.drawnBosses = 0;
    this.stats.visibleSegments = 0;
    this.stats.visibleParticles = 0;
    this.stats.radarArrows = 0;
    this.stats.seasonalParticles = this.seasonal.particleCount;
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
    this.arenaFx.drawCompression(ctx, world, this.camera, totalTime);
    this.drawPuddles(ctx, world, totalTime);
    this.drawTelegraph(ctx, world, totalTime);
    this.drawLoot(ctx, world, totalTime);
    this.drawChest(ctx, world, totalTime);
    this.drawMines(ctx, world, totalTime);
    this.drawProjectiles(ctx, world, totalTime);
    this.drawYoung(ctx, world, totalTime);
    this.drawActors(ctx, world, totalTime);
    this.drawPerkEffects(ctx, world, totalTime);
    this.drawEquipmentEffects(ctx, world, totalTime);
    this.drawCompanion(ctx, world, totalTime);
    this.drawBounty(ctx, world, totalTime);
    this.drawBoss(ctx, world, totalTime);
    if (player.alive && player.boostActive) this.spawnBoostParticle(player, totalTime);
    this.drawParticles(ctx);

    ctx.setTransform(pixel, 0, 0, pixel, 0, 0);
    this.seasonal.draw(ctx, this.atlas, totalTime);
    this.drawImpactPopups(ctx, world);
    this.drawLevelBadges(ctx, world);
    this.drawLevelLossFlash(ctx, world);
    this.drawRadar(ctx, world, totalTime);
    drawMinimap(
      ctx,
      world,
      this.camera,
      this.atlas,
      this.heaps,
      this.heapCount,
      this.cssHeight,
      totalTime,
    );
    this.drawHud(ctx, world, dt, totalTime);
    if (this.inputSource !== null) {
      drawInputVisuals(ctx, this.inputSource, this.pixelScale);
    }
    return this.stats;
  }

  private setWorldTransform(ctx: CanvasRenderingContext2D): void {
    const zoom = this.camera.zoom;
    const scale = this.pixelScale * zoom;
    const tx =
      this.pixelScale * (this.cssWidth * 0.5 - this.camera.x * zoom) +
      this.shake.offsetX * this.pixelScale;
    const ty =
      this.pixelScale * (this.cssHeight * 0.5 - this.camera.y * zoom) +
      this.shake.offsetY * this.pixelScale;
    ctx.setTransform(scale, 0, 0, scale, tx, ty);
  }

  private updateFps(dt: number): void {
    if (!this.showFps) return;
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.fpsSampleMs += dt * 1000;
    this.fpsSampleFrames++;
    if (this.fpsSampleMs >= 250) {
      const fps = (this.fpsSampleFrames * 1000) / this.fpsSampleMs;
      this.fpsText = `FPS ${Math.round(fps)}`;
      this.fpsSampleMs = 0;
      this.fpsSampleFrames = 0;
    }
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

  private drawPuddles(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const effects = world.bossEffectsVisualState;
    const sprite = this.atlas.effects.puddle;
    for (let i = 0; i < effects.puddleCount; i++) {
      const puddle = effects.puddles[i];
      if (puddle === undefined) break;
      const pulse = 1 + 0.06 * Math.sin(time * 3.2 + i * 1.7);
      const size = puddle.radius * 2.5 * pulse;
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.translate(puddle.x, puddle.y);
      ctx.rotate(puddle.age * 0.14 + i);
      ctx.drawImage(
        this.atlas.canvas,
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
  }

  private drawTelegraph(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const boss = world.bossVisualState;
    if (!boss.active || boss.attackKind !== 'telegraph' || boss.telegraph <= 0) return;
    const progress = Math.max(0, Math.min(1, boss.telegraph));
    const pulse = 0.78 + 0.22 * Math.sin(time * 14);
    const length = TELEGRAPH_LENGTH - 120 + progress * 120;
    const width = TELEGRAPH_WIDTH * (0.55 + progress * 0.75);
    const cos = Math.cos(boss.aimAngle);
    const sin = Math.sin(boss.aimAngle);
    const centerX = boss.x + cos * length * 0.5;
    const centerY = boss.y + sin * length * 0.5;
    this.drawSprite(
      ctx,
      this.atlas.effects.beam,
      centerX,
      centerY,
      length,
      width,
      boss.aimAngle,
      (0.3 + progress * 0.62) * pulse,
    );
    this.drawSprite(
      ctx,
      this.atlas.effects.beam,
      centerX,
      centerY,
      length,
      width * 0.42,
      boss.aimAngle,
      (0.42 + progress * 0.5) * pulse,
    );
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

  private drawChest(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const event = world.eventVisualState;
    if (!event.chestActive) return;
    const bob = 0.5 + 0.5 * Math.sin(time * 3.4);
    const glowSize = 230 + bob * 30 + (event.chestWrapped ? 70 : 0);
    this.drawSprite(
      ctx,
      this.atlas.effects.chestGlow,
      event.chestX,
      event.chestY,
      glowSize,
      glowSize,
      0,
      0.5 + bob * 0.2,
    );
    const chestSize = 104;
    this.drawSprite(
      ctx,
      this.atlas.effects.chest,
      event.chestX,
      event.chestY - 4 - bob * 3,
      chestSize,
      chestSize,
      0,
      1,
    );
    this.arenaFx.drawChestRing(ctx, world, time);
  }

  private drawMines(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const effects = world.bossEffectsVisualState;
    const sprite = this.atlas.effects.mine;
    for (let i = 0; i < effects.mineCount; i++) {
      const mine = effects.mines[i];
      if (mine === undefined) break;
      const ringPulse = 0.3 + 0.25 * Math.sin(time * 3.6 + i * 1.4);
      const pulse = Math.min(1, mine.pulse);
      const size = mine.radius * 2.3 * (1 + ringPulse * 0.12 + pulse * 0.18);
      this.drawSprite(
        ctx,
        sprite,
        mine.x,
        mine.y,
        size,
        size,
        time * 0.6 + i,
        0.64 + ringPulse * 0.22 + pulse * 0.14,
      );
      const heated = pulse > 0.08;
      const sparkCount = heated ? 3 : 2;
      const sparkAngle = time * (heated ? 5 : 1.8) + i;
      for (let k = 0; k < sparkCount; k++) {
        const angle = sparkAngle + (k / sparkCount) * TAU;
        const distance = mine.radius * (1.15 + pulse * 0.5);
        this.drawSprite(
          ctx,
          this.atlas.effects.spark,
          mine.x + Math.cos(angle) * distance,
          mine.y + Math.sin(angle) * distance,
          12 + pulse * 10,
          12 + pulse * 10,
          angle,
          heated ? pulse * 0.85 : 0.28 + ringPulse * 0.2,
        );
      }
    }
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const effects = world.bossEffectsVisualState;
    for (let i = 0; i < effects.projectileCount; i++) {
      const projectile = effects.projectiles[i];
      if (projectile === undefined) break;
      const cos = Math.cos(projectile.angle);
      const sin = Math.sin(projectile.angle);
      this.drawSprite(
        ctx,
        this.atlas.particle,
        projectile.x - cos * 22,
        projectile.y - sin * 22,
        46,
        46,
        0,
        0.35,
      );
      this.drawSprite(
        ctx,
        this.atlas.effects.projectile,
        projectile.x,
        projectile.y,
        54,
        54,
        projectile.angle + time * 4.5,
        1,
      );
    }
  }

  private drawYoung(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const effects = world.bossEffectsVisualState;
    for (let i = 0; i < effects.youngCount; i++) {
      const young = effects.young[i];
      if (young === undefined || !young.alive) continue;
      const skin = this.atlas.skins[(i * 3 + 2) % this.atlas.skins.length];
      if (skin === undefined) continue;
      const body = skin.body[0] ?? skin.glow;
      const cos = Math.cos(young.angle);
      const sin = Math.sin(young.angle);
      const thickness = young.thickness;
      this.drawSprite(
        ctx,
        skin.glow,
        young.x,
        young.y,
        thickness * 3,
        thickness * 3,
        0,
        0.4 + 0.1 * Math.sin(time * 4 + i),
      );
      for (let k = 3; k >= 1; k--) {
        this.drawSprite(
          ctx,
          body,
          young.x - cos * thickness * k * 0.9,
          young.y - sin * thickness * k * 0.9,
          thickness * 1.5,
          thickness * 1.5,
          0,
          0.9,
        );
      }
      this.drawSprite(ctx, body, young.x, young.y, thickness * 1.8, thickness * 1.8, 0, 1);
      const eyeSize = thickness * 1.2;
      const sideX = -sin;
      const sideY = cos;
      for (let side = -1; side <= 1; side += 2) {
        this.drawSprite(
          ctx,
          skin.eye,
          young.x + cos * thickness * 0.3 + sideX * side * thickness * 0.4,
          young.y + sin * thickness * 0.3 + sideY * side * thickness * 0.4,
          eyeSize,
          eyeSize,
          young.angle,
          0.95,
        );
      }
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
      if (segmentIndex % 3 === 0 && sprites.accent !== undefined) {
        const accentSize = thickness * 0.9;
        this.drawSprite(
          ctx,
          sprites.accent,
          this.point.x,
          this.point.y,
          accentSize,
          accentSize,
          actor.snake.angle,
          1,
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
    if (actor.level >= 2) {
      // Визуальный ореол эволюции: растёт с уровнем и толщиной, только drawImage.
      const auraSize = thickness * (3.4 + 0.22 * actor.level + 0.18 * Math.sin(time * 2.2 + actor.snake.id));
      const auraAlpha = Math.min(0.5, 0.14 + 0.04 * actor.level);
      this.drawSprite(ctx, sprites.glow, headX, headY, auraSize, auraSize, 0, auraAlpha);
    }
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
    if (this.seasonal.hatsEnabled && this.seasonal.particleCount > 0) {
      this.drawSprite(
        ctx,
        this.atlas.seasonal.santaHat,
        headX + forwardX * thickness * 0.12 + Math.sin(angle) * thickness * 0.5,
        headY + forwardY * thickness * 0.12 - Math.cos(angle) * thickness * 0.5,
        thickness * 1.35,
        thickness * 1.35,
        angle - Math.PI * 0.5,
        0.96,
      );
    }
    if (actor.isPlayer) this.drawPlayerEquipment(ctx, actor, world, time);
  }

  /**
   * Визуал надетой экипировки игрока (этап 7В): оружие у головы (с
   * энергомечом при бусте), броня на корпусе, реактор у хвоста и ядро-аура.
   * Только drawImage из атласа, без shadowBlur и аллокаций в кадре.
   */
  private drawPlayerEquipment(
    ctx: CanvasRenderingContext2D,
    actor: Actor,
    world: World,
    time: number,
  ): void {
    const eqv = world.equipmentVisualState;
    if (eqv.activeCount <= 0 && !eqv.bladeActive) return;
    const snake = actor.snake;
    const thickness = snake.thickness;
    const headX = snake.x;
    const headY = snake.y;
    const angle = snake.angle;
    const forwardX = Math.cos(angle);
    const forwardY = Math.sin(angle);

    if (eqv.coreIcon >= 0) {
      const coreSprite = this.atlas.equipment[eqv.coreIcon];
      if (coreSprite !== undefined) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const auraSize = thickness * (3.0 + 0.16 * Math.sin(time * 3.4));
        this.drawSprite(ctx, coreSprite, headX, headY, auraSize, auraSize, 0, 0.2);
        ctx.restore();
        const orbit = thickness * (1.5 + 0.08 * Math.sin(time * 2.8));
        const cx = headX - forwardX * thickness * 0.85 - forwardY * orbit * 0.55;
        const cy = headY - forwardY * thickness * 0.85 + forwardX * orbit * 0.55;
        const size = thickness * (1.15 + 0.06 * Math.sin(time * 5));
        this.drawSprite(ctx, coreSprite, cx, cy, size, size, time * 1.4, 0.95);
      }
    }

    if (eqv.bladeActive) {
      const length = snake.headRadius + eqv.bladeLength;
      const center = snake.headRadius * 0.35 + length * 0.5;
      const bx = headX + forwardX * center;
      const by = headY + forwardY * center;
      const bladeHeight = Math.max(thickness * 1.5, eqv.bladeRadius * 2.1);
      const flicker = 0.86 + 0.14 * Math.sin(time * 18);
      this.drawSprite(
        ctx,
        this.atlas.effects.blade,
        bx,
        by,
        length,
        bladeHeight,
        angle,
        flicker,
      );
    }

    if (eqv.weaponIcon >= 0) {
      const weaponSprite = this.atlas.equipment[eqv.weaponIcon];
      if (weaponSprite !== undefined) {
        const reach = snake.headRadius + thickness * 0.9;
        const size = thickness * 1.3;
        this.drawSprite(
          ctx,
          weaponSprite,
          headX + forwardX * reach,
          headY + forwardY * reach,
          size,
          size,
          angle,
          1,
        );
      }
    }

    if (eqv.armorIcon >= 0) {
      const armorSprite = this.atlas.equipment[eqv.armorIcon];
      if (armorSprite !== undefined && snake.getBodyPointAtDistance(snake.length * 0.38, this.point)) {
        const size = thickness * 1.65;
        this.drawSprite(ctx, armorSprite, this.point.x, this.point.y, size, size, angle, 0.96);
      }
    }

    if (eqv.tailIcon >= 0) {
      const tailSprite = this.atlas.equipment[eqv.tailIcon];
      if (tailSprite !== undefined && snake.getBodyPointAtDistance(snake.length, this.point)) {
        const pulse = 1 + (actor.boostActive ? 0.16 * Math.sin(time * 20) : 0.05 * Math.sin(time * 4));
        const size = thickness * 1.5 * pulse;
        this.drawSprite(ctx, tailSprite, this.point.x, this.point.y, size, size, time * 2.2, 0.98);
      }
    }

    if (eqv.autoShieldFlash > 0) {
      const flash = Math.min(1, eqv.autoShieldFlash / 0.6);
      const shieldSize = thickness * 3.1;
      this.drawSprite(ctx, this.atlas.shield, headX, headY, shieldSize, shieldSize, 0, flash * 0.75);
    }
  }

  /** Мини-мины «Сверхновой» и кольцо ударной волны экипировки (drawImage, 0 аллокаций). */
  private drawEquipmentEffects(
    ctx: CanvasRenderingContext2D,
    world: World,
    time: number,
  ): void {
    const eqv = world.equipmentVisualState;
    if (eqv.mineCount > 0) {
      const mineSprite = this.atlas.effects.miniMine;
      for (let i = 0; i < eqv.mineCount; i++) {
        const life = eqv.mineLife[i] as number;
        const maxLife = eqv.mineMaxLife[i] as number;
        const ratio = maxLife > 0 ? Math.max(0, Math.min(1, life / maxLife)) : 1;
        const pulse = 1 + 0.1 * Math.sin(time * 12 + i * 1.7);
        const size = Math.max(28, eqv.mineRadius * 2.1) * pulse;
        this.drawSprite(
          ctx,
          mineSprite,
          eqv.mineX[i] as number,
          eqv.mineY[i] as number,
          size,
          size,
          time * 1.6 + i,
          0.55 + 0.4 * ratio,
        );
      }
    }
    if (eqv.shockwaveTimer > 0) {
      const duration = eqv.shockwaveDuration > 0 ? eqv.shockwaveDuration : 0.45;
      const progress = 1 - Math.max(0, Math.min(1, eqv.shockwaveTimer / duration));
      const size = eqv.shockwaveRadius * 2 * (0.35 + 0.65 * progress);
      const alpha = (1 - progress) * 0.85;
      this.drawSprite(
        ctx,
        this.atlas.effects.wave,
        eqv.shockwaveX,
        eqv.shockwaveY,
        size,
        size,
        0,
        alpha,
      );
    }
  }

  /**
   * Визуал перков 7Б: искры огненного следа, вспышка молнии шоковой ауры и
   * орбитальный шар. Только drawImage из атласа, без shadowBlur и аллокаций.
   */
  private drawPerkEffects(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const state = world.perkVisualState;
    if (state.sparkCount > 0) {
      const spark = this.atlas.effects.spark;
      for (let i = 0; i < state.sparkCount; i++) {
        const item = state.sparks[i];
        if (item === undefined) break;
        const k = Math.max(0, Math.min(1, item.age / FIRE_TRAIL_LIFE));
        const size = FIRE_TRAIL_RADIUS * (2.2 - k * 0.8);
        const pulse = 0.75 + 0.25 * Math.sin(time * 16 + i);
        this.drawSprite(ctx, spark, item.x, item.y, size, size, time * 2.4 + i, (1 - k) * 0.85 * pulse);
      }
    }
    if (state.shockFlash > 0) {
      const player = world.player;
      const alpha = Math.max(0, Math.min(1, state.shockFlash / SHOCK_AURA_FLASH));
      const dx = state.shockX - player.snake.x;
      const dy = state.shockY - player.snake.y;
      const length = Math.max(24, Math.hypot(dx, dy));
      const angle = Math.atan2(dy, dx);
      const cx = player.snake.x + dx * 0.5;
      const cy = player.snake.y + dy * 0.5;
      this.drawSprite(ctx, this.atlas.effects.beam, cx, cy, length, 30, angle, alpha * 0.85);
      this.drawSprite(
        ctx,
        this.atlas.effects.spark,
        state.shockX,
        state.shockY,
        86,
        86,
        time * 6,
        alpha,
      );
    }
    if (state.shieldActive) {
      const size = (state.shieldRadius + 6) * 2.8;
      this.drawSprite(
        ctx,
        this.atlas.effects.orb,
        state.shieldX,
        state.shieldY,
        size,
        size,
        time * 3,
        0.95,
      );
    }
  }

  /** Активный спутник рядом со змейкой (спрайт атласа, 0 аллокаций в кадре). */
  private drawCompanion(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const state = world.companionVisualState;
    if (!state.active || state.index < 0) return;
    const sprite = this.atlas.companions[state.index];
    if (sprite === undefined) return;
    const bob = 1 + 0.06 * Math.sin(time * 5.2 + state.index);
    const size = 46 * bob;
    const bounds = this.bounds;
    if (isPointVisible(state.x, state.y, bounds, 40)) {
      this.drawSprite(ctx, sprite, state.x, state.y, size, size, Math.sin(time * 2) * 0.12, 1);
    }
    if (state.shieldFlash > 0) {
      this.drawSprite(
        ctx,
        this.atlas.effects.orb,
        state.x,
        state.y,
        72,
        72,
        time * 2,
        0.45 + 0.25 * Math.sin(time * 10),
      );
    }
  }

  private drawBounty(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const event = world.eventVisualState;
    if (!event.bountyActive) return;
    const bob = Math.sin(time * 4.2) * 5;
    const x = event.bountyX;
    const y = event.bountyY - 54 + bob;
    this.drawSprite(ctx, this.atlas.particle, x, y, 84, 84, 0, 0.4);
    this.drawSprite(ctx, this.atlas.effects.crown, x, y, 52, 52, 0, 1);
  }

  private drawBoss(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const visual = world.bossVisualState;
    if (visual.kind === '') return;
    const defeatActive = visual.defeatTimer > 0;
    if (!visual.active && !defeatActive) return;
    const boss = world.boss;
    if (boss === null) return;
    const descriptor = bossVisual(visual.kind);
    const spriteIndex = bossVisualIndex(visual.kind);
    const sprites = this.atlas.bosses[spriteIndex];
    if (sprites === undefined) return;
    const alpha = defeatActive
      ? Math.max(0.25, descriptor.alpha * (visual.defeatTimer / BOSS_DEFEAT_DURATION))
      : descriptor.alpha;
    this.drawBossBody(ctx, boss, sprites, descriptor.scale, alpha, time);
    if (visual.active) {
      this.drawBossArmor(ctx, visual.x, visual.y, visual.angle, visual.armor, visual.maxArmor, visual.invulnUntil > world.time, time);
      if (visual.stun > 0) {
        const radius = boss.snake.thickness * 0.95;
        for (let i = 0; i < 3; i++) {
          const a = time * 5 + i * 2.094;
          this.drawSprite(
            ctx,
            this.atlas.effects.spark,
            visual.x + Math.cos(a) * radius,
            visual.y + Math.sin(a) * radius,
            28,
            28,
            a,
            0.85,
          );
        }
      }
    }
    if (defeatActive) {
      this.drawBossDefeatExplosions(ctx, boss, visual.defeatElapsed, visual.defeatBursts);
    }
    if (this.seasonal.hatsEnabled && this.seasonal.particleCount > 0 && visual.active) {
      this.drawSprite(
        ctx,
        this.atlas.seasonal.santaHat,
        visual.x + Math.cos(visual.angle) * 20 + Math.sin(visual.angle) * boss.snake.thickness * 0.5,
        visual.y + Math.sin(visual.angle) * 20 - Math.cos(visual.angle) * boss.snake.thickness * 0.5,
        boss.snake.thickness * 1.3,
        boss.snake.thickness * 1.3,
        visual.angle - Math.PI * 0.5,
        0.95,
      );
    }
    this.stats.drawnBosses = 1;
  }

  /** 1.2-сек серия взрывов вдоль тела босса (пул спрайтов атласа, без аллокаций). */
  private drawBossDefeatExplosions(
    ctx: CanvasRenderingContext2D,
    boss: Boss,
    elapsed: number,
    bursts: number,
  ): void {
    const count = Math.min(BOSS_DEFEAT_BURSTS, bursts);
    for (let i = 0; i < count; i++) {
      const age = elapsed - i * BOSS_DEFEAT_INTERVAL;
      if (age < 0 || age > 0.45) continue;
      const k = age / 0.45;
      const x = boss.defeatX[i] ?? 0;
      const y = boss.defeatY[i] ?? 0;
      const size = 46 + 86 * k;
      this.drawSprite(ctx, this.atlas.flash, x, y, size, size, 0, (1 - k) * 0.85);
      this.drawSprite(ctx, this.atlas.particle, x, y, size * 1.2, size * 1.2, i + k * 3, (1 - k) * 0.55);
      this.drawSprite(ctx, this.atlas.effects.spark, x, y, 36, 36, k * 4, (1 - k) * 0.9);
    }
  }

  private drawBossBody(
    ctx: CanvasRenderingContext2D,
    boss: Boss,
    sprites: BossSprites,
    scale: number,
    alpha: number,
    time: number,
  ): void {
    const snake = boss.snake;
    const length = snake.length;
    const thickness = snake.thickness;
    const step = bodySegmentStep(thickness * scale, length, this.governor.renderScale);
    const maxDistance = Math.floor(length / step) * step;
    const bodySize = thickness * 1.2 * scale;
    const ramp = sprites.body;
    const bandCount = ramp.length;
    let segmentIndex = 0;

    if (boss.afterimage) {
      for (let ghost = 1; ghost <= 3; ghost++) {
        const distance = thickness * 1.5 * ghost + 40;
        if (!snake.getBodyPointAtDistance(distance, this.point)) break;
        this.drawSprite(
          ctx,
          ramp[0] ?? sprites.glow,
          this.point.x,
          this.point.y,
          bodySize,
          bodySize,
          0,
          alpha * (0.2 - ghost * 0.04),
        );
      }
    }

    for (let distance = maxDistance; distance >= 0; distance -= step) {
      if (!snake.getBodyPointAtDistance(distance, this.point)) continue;
      if (!isPointVisible(this.point.x, this.point.y, this.bounds, thickness * BODY_OVERSCAN)) {
        segmentIndex++;
        continue;
      }
      const t = length > 0 ? distance / length : 0;
      const band = Math.min(bandCount - 1, Math.floor(t * bandCount));
      const sprite = ramp[band] ?? ramp[0];
      if (sprite === undefined) continue;
      this.drawSprite(ctx, sprite, this.point.x, this.point.y, bodySize, bodySize, 0, alpha);
      if (segmentIndex % 7 === 0) {
        this.drawSprite(
          ctx,
          sprites.detail,
          this.point.x,
          this.point.y,
          bodySize * 0.52,
          bodySize * 0.52,
          boss.snake.angle + time * 0.6,
          alpha * 0.72,
        );
      }
      segmentIndex++;
    }

    const headX = snake.x;
    const headY = snake.y;
    if (!isPointVisible(headX, headY, this.bounds, thickness * 3)) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glowSize = thickness * (3.4 + 0.3 * Math.sin(time * 2.6));
    this.drawSprite(ctx, sprites.glow, headX, headY, glowSize, glowSize, 0, 0.5 * alpha);
    ctx.restore();
    this.drawSprite(ctx, ramp[0] ?? sprites.glow, headX, headY, bodySize * 1.08, bodySize * 1.08, 0, alpha);
    this.drawSprite(
      ctx,
      sprites.detail,
      headX,
      headY,
      bodySize * 0.9,
      bodySize * 0.9,
      snake.angle + Math.PI * 0.5,
      alpha * 0.9,
    );

    const angle = snake.angle;
    const forwardX = Math.cos(angle);
    const forwardY = Math.sin(angle);
    const sideX = -forwardY;
    const sideY = forwardX;
    const eyeSize = thickness * 0.78;
    const eyeForward = thickness * 0.34;
    const eyeSide = thickness * 0.36;
    for (let side = -1; side <= 1; side += 2) {
      this.drawSprite(
        ctx,
        sprites.eye,
        headX + forwardX * eyeForward + sideX * side * eyeSide,
        headY + forwardY * eyeForward + sideY * side * eyeSide,
        eyeSize,
        eyeSize,
        angle,
        0.98,
      );
    }
  }

  private drawBossArmor(
    ctx: CanvasRenderingContext2D,
    headX: number,
    headY: number,
    angle: number,
    armor: number,
    maxArmor: number,
    invulnerable: boolean,
    time: number,
  ): void {
    if (maxArmor <= 0) return;
    const size = BOSS_ARMOR_SIZE;
    const spacing = size + 5;
    const total = maxArmor * spacing;
    const back = size * 1.7;
    const baseX = headX - Math.cos(angle) * back;
    const baseY = headY - Math.sin(angle) * back - size * 2.1;
    for (let i = 0; i < maxArmor; i++) {
      const filled = i < armor;
      const pulse = invulnerable ? 0.55 + 0.25 * Math.sin(time * 8 + i) : 0.9;
      this.drawSprite(
        ctx,
        this.atlas.effects.armor,
        baseX + i * spacing - total * 0.5 + size * 0.5,
        baseY,
        size,
        size,
        0,
        filled ? 0.95 : 0.18 + pulse * 0.12,
      );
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

  private drawRadar(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const event = world.eventVisualState;
    const boss = world.bossVisualState;
    const hasBossArrow = boss.active;
    const hasEventArrow = event.markerKind !== '';
    if (!event.lootRadar && !hasBossArrow && !hasEventArrow) return;
    const player = world.player;
    fillHudExclusions(this.exclusions, this.cssWidth, this.cssHeight, world.mode === 'campaign');
    this.camera.worldToScreen(player.snake.x, player.snake.y, this.screenPoint);
    const playerScreenX = this.screenPoint.x;
    const playerScreenY = this.screenPoint.y;
    if (event.lootRadar) {
      for (let i = 0; i < this.heapCount; i++) {
        const heap = this.heaps[i];
        if (heap === undefined) continue;
        this.camera.worldToScreen(heap.x, heap.y, this.screenPoint);
        this.drawRadarArrow(
          ctx,
          playerScreenX,
          playerScreenY,
          this.screenPoint.x,
          this.screenPoint.y,
          time,
          i,
          34,
        );
      }
    }
    if (hasBossArrow) {
      this.camera.worldToScreen(boss.x, boss.y, this.screenPoint);
      this.drawRadarArrow(
        ctx,
        playerScreenX,
        playerScreenY,
        this.screenPoint.x,
        this.screenPoint.y,
        time,
        0.5,
        40,
      );
    }
    if (hasEventArrow) {
      this.camera.worldToScreen(event.markerX, event.markerY, this.screenPoint);
      this.drawRadarArrow(
        ctx,
        playerScreenX,
        playerScreenY,
        this.screenPoint.x,
        this.screenPoint.y,
        time,
        1.3,
        34,
      );
    }
  }

  /**
   * Стрелка-указатель к цели (куча лута, босс или метка события). Позиция
   * отсекается от запретных зон HUD (BOOST, пауза, верхние панели, мини-карта).
   */
  private drawRadarArrow(
    ctx: CanvasRenderingContext2D,
    playerScreenX: number,
    playerScreenY: number,
    targetScreenX: number,
    targetScreenY: number,
    time: number,
    seed: number,
    size: number,
  ): void {
    computeRadarArrow(
      playerScreenX,
      playerScreenY,
      targetScreenX,
      targetScreenY,
      this.cssWidth,
      this.cssHeight,
      RADAR_EDGE_MARGIN,
      this.arrow,
      this.exclusions,
    );
    if (this.arrow.onScreen) return;
    const pulse = 0.78 + 0.22 * Math.sin(time * 5 + seed);
    this.drawSprite(
      ctx,
      this.atlas.effects.arrow,
      this.arrow.x,
      this.arrow.y,
      size,
      size,
      this.arrow.angle,
      pulse,
    );
    this.stats.radarArrows++;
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

  /**
   * Компактный бейдж «Ур. N» над видимыми головами змей (этап 7А).
   * Цвет: золотой — игрок, зелёный — добыча (player.level ≥ bot.level + 2),
   * красный — опасный хищник (bot.level ≥ player.level + 2), голубой — нейтральный.
   * Спрайты уровней закэшированы в LevelBadgeCache, в кадре только drawImage.
   */
  private drawLevelBadges(ctx: CanvasRenderingContext2D, world: World): void {
    const actors = world.actors;
    const playerLevel = world.player.level;
    for (let i = 0; i < actors.length; i++) {
      const actor = actors[i] as Actor;
      if (!actor.alive) continue;
      const snake = actor.snake;
      this.camera.worldToScreen(snake.x, snake.y, this.screenPoint);
      const x = this.screenPoint.x;
      const y = this.screenPoint.y;
      if (x < -60 || x > this.cssWidth + 60 || y < -60 || y > this.cssHeight + 60) continue;
      let relation = BADGE_RELATION_NEUTRAL;
      if (actor.isPlayer) {
        relation = BADGE_RELATION_PLAYER;
      } else {
        const chain = badgeRelationFor(playerLevel, actor.level, false);
        if (chain === 'prey') relation = BADGE_RELATION_PREY;
        else if (chain === 'predator') relation = BADGE_RELATION_PREDATOR;
      }
      const offset = snake.headRadius * this.camera.zoom + 22;
      ctx.globalCompositeOperation = 'source-over';
      this.badgeCache.draw(ctx, actor.level, relation, x, y - offset, 1);
    }
  }

  /** Всплывающие боевые тексты снятия брони (мировые координаты → экран). */
  private drawImpactPopups(ctx: CanvasRenderingContext2D, world: World): void {
    const state = world.impactVisualState;
    if (state.popupCount === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 20px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(8, 6, 12, 0.88)';
    for (let i = 0; i < state.popupCount; i++) {
      const popup = state.popups[i];
      if (popup === undefined) continue;
      const text = impactText(popup.code);
      if (text === '') continue;
      this.camera.worldToScreen(popup.x, popup.y, this.screenPoint);
      const k = popup.life > 0 ? Math.max(0, Math.min(1, popup.age / popup.life)) : 1;
      const alpha = Math.max(0, Math.min(1, (1 - k) * 1.6));
      if (alpha <= 0) continue;
      const sx = this.screenPoint.x;
      const sy = this.screenPoint.y - 34 - k * 48;
      ctx.globalAlpha = alpha;
      ctx.strokeText(text, sx, sy);
      ctx.fillStyle = popup.code === 1 ? '#ffd24a' : '#ff9a6a';
      ctx.fillText(text, sx, sy);
    }
    ctx.restore();
  }

  /** Крупная вспышка «-1 УРОВЕНЬ!» при потере уровня в Кампании (~1.8 с). */
  private drawLevelLossFlash(ctx: CanvasRenderingContext2D, world: World): void {
    const timer = world.impactVisualState.levelLossFlashTimer;
    if (timer <= 0) return;
    const k = Math.max(0, Math.min(1, timer / LEVEL_LOSS_FLASH_DURATION));
    const alpha = Math.max(0, Math.min(1, Math.min(1, k * 4) * Math.min(1, (1 - k) * 6 + 0.25)));
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha * 0.16;
    ctx.fillStyle = '#ff3024';
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const pop = 1 + (1 - k) * 0.12;
    ctx.translate(this.cssWidth * 0.5, this.cssHeight * 0.42);
    ctx.scale(pop, pop);
    ctx.font =
      this.cssWidth < 600
        ? '900 34px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
        : '900 54px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#2a0505';
    ctx.strokeText(IMPACT_TEXT_LEVEL_LOSS, 0, 0);
    ctx.fillStyle = '#ffe58a';
    ctx.fillText(IMPACT_TEXT_LEVEL_LOSS, 0, 0);
    ctx.restore();
  }

  private updateHud(world: World, dt: number): void {
    this.hudTimer -= dt;
    if (this.hudTimer > 0) return;
    this.hudTimer = HUD_INTERVAL;
    const player = world.player;
    this.hudMass = `Масса ${Math.round(player.snake.length)}`;
    this.hudScore = formatScore(player.score);
    const rank = world.leaderboard.playerRank;
    this.hudRank = rank > 0 ? `Место ${rank}` : 'Место —';
    this.hudEnergy = Math.round(player.energy);
    this.hudMode = formatMode(world.mode);
    this.hudTime = world.mode === 'treasure' ? formatTimer(world.timeLeft) : '';
    if (world.mode === 'campaign') {
      this.hudCampaign = `Уровень ${world.campaignLevel} · ${formatCampaignPhase(world.campaignPhase)}`;
      this.hudLives = formatLives(world.lives);
      this.hudMassProgress = formatMassProgress(world.massProgress);
      this.hudSiren = world.sirenTimer > 0 ? `Сигнал ${world.sirenTimer.toFixed(1)} с` : '';
    } else {
      this.hudCampaign = '';
      this.hudLives = '';
      this.hudMassProgress = '';
      this.hudSiren = '';
    }
    const boss = world.hudState;
    this.hudBossPhase =
      boss.bossActive || boss.bossDefeated ? formatBossPhase(boss.bossPhase) : '';
    const board = world.leaderboard;
    for (let i = 0; i < this.hudTop.length; i++) {
      if (i >= board.count) {
        this.hudTop[i] = '';
        continue;
      }
      const id = board.getId(i);
      const name = id === player.snake.id ? 'Вы' : `#${id}`;
      this.hudTop[i] =
        world.mode === 'treasure'
          ? `${i + 1}. ${name} · ${Math.round(board.getScore(i))} очк.`
          : `${i + 1}. ${name} · ${Math.round(board.getMass(i))}`;
    }
  }

  private drawHud(
    ctx: CanvasRenderingContext2D,
    world: World,
    dt: number,
    time: number,
  ): void {
    this.updateHud(world, dt);
    ctx.setTransform(this.pixelScale, 0, 0, this.pixelScale, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    const panelX = 14;
    const panelY = 14;
    const panelW = 236;
    const panelH = world.mode === 'campaign' ? 122 : 96;
    ctx.fillStyle = 'rgba(4, 10, 22, 0.68)';
    ctx.fillRect(panelX, panelY, panelW, panelH);
    ctx.strokeStyle = 'rgba(70, 190, 255, 0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(panelX + 0.5, panelY + 0.5, panelW - 1, panelH - 1);

    ctx.font = '600 14px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillStyle = '#dff6ff';
    ctx.fillText(this.hudMass, panelX + 12, panelY + 20);
    ctx.fillStyle = '#9fe7ff';
    ctx.fillText(this.hudScore, panelX + 12, panelY + 42);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#7fd4ff';
    ctx.fillText(this.hudRank, panelX + panelW - 12, panelY + 20);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(panelX + 12, panelY + 58, panelW - 24, 7);
    const energy = this.hudEnergy / 100;
    ctx.fillStyle = energy > 0.3 ? '#4fe0c0' : '#ff9a3d';
    ctx.fillRect(
      panelX + 12,
      panelY + 58,
      (panelW - 24) * Math.max(0, Math.min(1, energy)),
      7,
    );
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(panelX + 12, panelY + 72, panelW - 24, 5);
    const massRatio =
      world.mode === 'campaign'
        ? Math.max(0, Math.min(1, world.massProgress))
        : Math.max(0, Math.min(1, world.player.snake.length / 1200));
    ctx.fillStyle = '#35d8ff';
    ctx.fillRect(panelX + 12, panelY + 72, (panelW - 24) * massRatio, 5);
    if (world.mode === 'campaign') {
      ctx.fillStyle = '#cfe9f7';
      ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillText(this.hudCampaign, panelX + 12, panelY + 90);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(panelX + 12, panelY + 102, panelW - 24, 6);
      const progress = Math.max(0, Math.min(1, world.massProgress));
      ctx.fillStyle = progress >= 1 ? '#ffe58a' : '#35d8ff';
      ctx.fillRect(panelX + 12, panelY + 102, (panelW - 24) * progress, 6);
      ctx.fillStyle = '#8fd8ff';
      ctx.font = '500 11px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillText(this.hudMassProgress, panelX + 12, panelY + 116);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ff9a9a';
      ctx.fillText(this.hudLives, panelX + panelW - 12, panelY + 116);
      ctx.textAlign = 'left';
    }

    if (this.showFps) {
      const fx = panelX;
      const fy = panelY + panelH + 8;
      ctx.fillStyle = 'rgba(4, 10, 22, 0.72)';
      ctx.fillRect(fx, fy, 96, 22);
      ctx.strokeStyle = 'rgba(53, 216, 255, 0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(fx + 0.5, fy + 0.5, 95, 21);
      ctx.textAlign = 'left';
      ctx.font = '700 12px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillStyle = '#9fe7ff';
      ctx.fillText(this.fpsText === '' ? 'FPS …' : this.fpsText, fx + 10, fy + 12);
    }

    const narrow = this.cssWidth < 600;
    ctx.textAlign = 'center';
    if (!narrow) {
      ctx.font = '700 14px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillStyle = 'rgba(190, 236, 255, 0.9)';
      ctx.fillText(this.hudMode, this.cssWidth * 0.5, 24);
    }

    if (this.hudTime !== '') {
      ctx.font = narrow
        ? '800 24px system-ui, -apple-system, "Segoe UI", sans-serif'
        : '800 26px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillStyle = '#ffe58a';
      ctx.fillText(this.hudTime, this.cssWidth * 0.5, narrow ? panelY + panelH + 28 : 56);
    }
    if (this.hudSiren !== '') {
      ctx.font = '700 12px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillStyle = '#ff9a8a';
      ctx.fillText(this.hudSiren, this.cssWidth * 0.5, narrow ? panelY + panelH + 56 : 78);
    }

    const boss = world.hudState;
    if (boss.bossActive || boss.bossDefeated) {
      this.drawBossBar(ctx, boss);
    }

    if (world.isCompressionActive) {
      const pulse = 0.6 + 0.4 * Math.sin(time * 6);
      ctx.font = '700 13px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillStyle = `rgba(255, 120, 90, ${(0.65 + pulse * 0.3).toFixed(3)})`;
      ctx.fillText('ЗОНА СЖАТИЯ', this.cssWidth * 0.5, boss.bossActive ? 122 : 92);
    }

    if (world.leaderboard.count > 0 && !(narrow && this.cssWidth < 480)) {
      const topX = narrow ? this.cssWidth - 208 : this.cssWidth - 272;
      const topY = narrow ? panelY + panelH + 76 : 14;
      const topH = 22 + this.hudTop.length * 18;
      ctx.fillStyle = 'rgba(4, 10, 22, 0.68)';
      ctx.fillRect(topX, topY, 194, topH);
      ctx.strokeStyle = 'rgba(70, 190, 255, 0.28)';
      ctx.strokeRect(topX + 0.5, topY + 0.5, 193, topH - 1);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#7fd4ff';
      ctx.font = '700 13px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillText(world.mode === 'treasure' ? 'ТОП-5 ПО ОЧКАМ' : 'ТОП-5', topX + 12, topY + 16);
      ctx.font = '500 13px system-ui, -apple-system, "Segoe UI", sans-serif';
      for (let i = 0; i < this.hudTop.length; i++) {
        const line = this.hudTop[i] as string;
        if (line === '') continue;
        const isPlayer = i === world.leaderboard.playerRank - 1;
        ctx.fillStyle = isPlayer ? '#ffe58a' : '#cfe9f7';
        ctx.fillText(line, topX + 12, topY + 36 + i * 18);
      }
    }

    this.drawBanner(ctx, world);
    if (world.campaignPhase === 'siren') {
      const flash = 0.1 + 0.08 * Math.sin(time * 12);
      ctx.fillStyle = `rgba(255, 40, 30, ${flash.toFixed(3)})`;
      ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
      ctx.textAlign = 'center';
      ctx.font = '800 20px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillStyle = '#ffd0c0';
      ctx.fillText('ВНИМАНИЕ: БОСС!', this.cssWidth * 0.5, 154);
    }
  }

  private drawBossBar(ctx: CanvasRenderingContext2D, boss: HudState): void {
    const width = Math.min(360, this.cssWidth - 28);
    const x = this.cssWidth * 0.5 - width * 0.5;
    const y = this.cssWidth < 600 ? 122 + 90 : 36;
    ctx.fillStyle = 'rgba(4, 10, 22, 0.7)';
    ctx.fillRect(x, y, width, 48);
    ctx.strokeStyle = 'rgba(255, 120, 90, 0.4)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, width - 1, 47);
    ctx.textAlign = 'left';
    ctx.font = '700 13px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillStyle = '#ffd8c8';
    ctx.fillText(boss.bossTitle, x + 12, y + 15);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#9fe7ff';
    ctx.font = '500 11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(this.hudBossPhase, x + width - 12, y + 15);
    const maxArmor = boss.bossMaxArmor;
    const filled = armorSegmentCount(boss.bossArmor, maxArmor);
    const segmentW = 26;
    const segmentH = 10;
    const total = maxArmor * (segmentW + 6);
    const start = this.cssWidth * 0.5 - total * 0.5;
    for (let i = 0; i < maxArmor; i++) {
      ctx.fillStyle = i < filled ? '#ff7a5a' : 'rgba(255, 255, 255, 0.14)';
      ctx.fillRect(start + i * (segmentW + 6), y + 27, segmentW, segmentH);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#b8d8e8';
    ctx.font = '500 10px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(formatArmor(boss.bossArmor, maxArmor), x + 12, y + 33);
  }

  private drawBanner(ctx: CanvasRenderingContext2D, world: World): void {
    const event = world.eventVisualState;
    let title = '';
    let subtitle = '';
    let timer = 0;
    let kind: EventKind | null = null;
    if (event.bannerTimer > 0 && event.bannerTitle !== '') {
      title = event.bannerTitle;
      subtitle = event.bannerSubtitle;
      timer = event.bannerTimer;
      kind = event.bannerKind;
    } else {
      const campaign = world.campaignState;
      if (campaign.active && campaign.bannerTimer > 0 && campaign.bannerTitle !== '') {
        title = campaign.bannerTitle;
        subtitle = campaign.bannerSubtitle;
        timer = campaign.bannerTimer;
      }
    }
    if (title === '' || timer <= 0) return;
    const iconKind = kind !== null && this.eventIcon(kind) !== null ? kind : null;
    if (
      this.bannerLayout === null ||
      this.bannerCacheTitle !== title ||
      this.bannerCacheSubtitle !== subtitle ||
      this.bannerCacheKind !== iconKind ||
      this.bannerCacheWidth !== this.cssWidth ||
      this.bannerCacheHeight !== this.cssHeight
    ) {
      // Разовый cache miss: первый показ баннера, смена текста/иконки,
      // размера вида или safe-area. layoutBanner аллоцирует строки один раз
      // на баннер; в остальных кадрах — только чтение готовых строк/координат.
      this.bannerLayout = layoutBanner({
        width: this.cssWidth,
        height: this.cssHeight,
        title,
        subtitle,
        minimap: {
          x: MINIMAP_MARGIN,
          y: this.cssHeight - MINIMAP_MARGIN - MINIMAP_SIZE,
          width: MINIMAP_SIZE,
          height: MINIMAP_SIZE,
        },
        boost: computeBoostRect(this.cssWidth, this.cssHeight, this.bannerSafe),
        safeArea: this.bannerSafe,
        hasIcon: iconKind !== null,
      });
      this.bannerCacheTitle = title;
      this.bannerCacheSubtitle = subtitle;
      this.bannerCacheKind = iconKind;
      this.bannerCacheWidth = this.cssWidth;
      this.bannerCacheHeight = this.cssHeight;
    }
    const layout = this.bannerLayout;
    const alpha = Math.min(1, timer / 0.35);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(4, 10, 22, 0.88)';
    ctx.fillRect(layout.x, layout.y, layout.width, layout.height);
    ctx.strokeStyle = 'rgba(255, 210, 74, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(layout.x + 0.75, layout.y + 0.75, layout.width - 1.5, layout.height - 1.5);
    if (iconKind !== null && layout.iconSize > 0) {
      const icon = this.eventIcon(iconKind);
      if (icon !== null) {
        this.drawSprite(
          ctx,
          icon,
          layout.iconX + layout.iconSize * 0.5,
          layout.iconY + layout.iconSize * 0.5,
          layout.iconSize,
          layout.iconSize,
          0,
          0.95,
        );
      }
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = layout.titleFont;
    ctx.fillStyle = '#ffe58a';
    for (let i = 0; i < layout.titleLines.length; i++) {
      ctx.fillText(layout.titleLines[i] as string, layout.textX, layout.titleTop + i * layout.titleLineHeight);
    }
    ctx.font = layout.subtitleFont;
    ctx.fillStyle = '#e6f7ff';
    for (let i = 0; i < layout.subtitleLines.length; i++) {
      ctx.fillText(
        layout.subtitleLines[i] as string,
        layout.textX,
        layout.subtitleTop + i * layout.subtitleLineHeight,
      );
    }
    // Полоса остатка показа 3.5 с вместо строки секунд (без аллокаций в кадре).
    const ratio = Math.max(0, Math.min(1, timer / BANNER_DURATION));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(layout.progressX, layout.progressY, layout.progressWidth, layout.progressHeight);
    ctx.fillStyle = '#ffd24a';
    ctx.fillRect(
      layout.progressX,
      layout.progressY,
      layout.progressWidth * ratio,
      layout.progressHeight,
    );
    ctx.restore();
  }

  private eventIcon(kind: EventKind): AtlasSprite | null {
    const descriptor = eventVisual(kind);
    switch (descriptor.icon) {
      case 'crystal':
        return this.atlas.crystals[0] ?? null;
      case 'chest':
        return this.atlas.effects.chest;
      case 'crown':
        return this.atlas.effects.crown;
      case 'flash':
        return this.atlas.flash;
      case 'beam':
        return this.atlas.effects.beam;
    }
  }
}
