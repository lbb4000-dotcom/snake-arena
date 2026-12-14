/**
 * Индикаторы арены этапа 4Б: кольцо взлома сундука и опасная кромка
 * «Королевского сжатия». Единственные места кадра, где допустимы дуги:
 * это одиночные индикаторы, а не сотни объектов. Паттерн кромки строится
 * один раз в конструкторе, в кадре — только stroke.
 */
import type { World } from '../game';
import type { Camera } from './camera';

const TAU = Math.PI * 2;
const RING_SEGMENTS = 16;
const DANGER_TILE = 64;

function buildDangerPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const tile = document.createElement('canvas');
  tile.width = DANGER_TILE;
  tile.height = DANGER_TILE;
  const tileCtx = tile.getContext('2d');
  if (tileCtx === null) return null;
  // Градиент строится один раз в конструкторе, не в кадре.
  const gradient = tileCtx.createRadialGradient(
    DANGER_TILE * 0.5,
    DANGER_TILE * 0.5,
    4,
    DANGER_TILE * 0.5,
    DANGER_TILE * 0.5,
    DANGER_TILE * 0.5,
  );
  gradient.addColorStop(0, 'rgba(255, 80, 60, 0.75)');
  gradient.addColorStop(0.5, 'rgba(255, 60, 40, 0.42)');
  gradient.addColorStop(1, 'rgba(120, 20, 10, 0.08)');
  tileCtx.fillStyle = gradient;
  tileCtx.fillRect(0, 0, DANGER_TILE, DANGER_TILE);
  tileCtx.strokeStyle = 'rgba(255, 180, 140, 0.35)';
  tileCtx.lineWidth = 1.5;
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * TAU;
    tileCtx.beginPath();
    tileCtx.moveTo(DANGER_TILE * 0.5, DANGER_TILE * 0.5);
    tileCtx.lineTo(
      DANGER_TILE * 0.5 + Math.cos(angle) * DANGER_TILE * 0.5,
      DANGER_TILE * 0.5 + Math.sin(angle) * DANGER_TILE * 0.5,
    );
    tileCtx.stroke();
  }
  return ctx.createPattern(tile, 'repeat');
}

export class ArenaFx {
  private readonly pattern: CanvasPattern | null;
  private readonly chestColors: string[] = [];

  constructor(ctx: CanvasRenderingContext2D) {
    this.pattern = buildDangerPattern(ctx);
    for (let i = 0; i < RING_SEGMENTS; i++) {
      const t = i / (RING_SEGMENTS - 1);
      const r = Math.round(255 + (60 - 255) * t);
      const g = Math.round(210 + (255 - 210) * t);
      const b = Math.round(74 + (140 - 74) * t);
      this.chestColors.push(`rgb(${r}, ${g}, ${b})`);
    }
  }

  /** Красноватая кромка у текущей границы арены во время сжатия. */
  drawCompression(ctx: CanvasRenderingContext2D, world: World, camera: Camera, time: number): void {
    if (!world.eventVisualState.compressionActive) return;
    const radius = world.arena.radius;
    const zoom = camera.zoom > 0 ? camera.zoom : 1;
    const pulse = 0.72 + 0.28 * Math.sin(time * 5.4);
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.lineWidth = 26 / zoom;
    ctx.globalAlpha = 0.55 + 0.25 * pulse;
    if (this.pattern !== null) {
      ctx.strokeStyle = this.pattern;
    } else {
      ctx.strokeStyle = 'rgba(255, 70, 50, 0.55)';
    }
    ctx.stroke();
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 6 / zoom;
    ctx.strokeStyle = `rgba(255, 120, 90, ${(0.45 + pulse * 0.35).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, radius - 9 / zoom, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  /** Прогресс-кольцо взлома сундука: толщина 6, жёлтый → зелёный. */
  drawChestRing(ctx: CanvasRenderingContext2D, world: World, time: number): void {
    const event = world.eventVisualState;
    if (!event.chestActive) return;
    const progress = Math.max(0, Math.min(1, event.chestProgress));
    const colorIndex = Math.min(
      this.chestColors.length - 1,
      Math.floor(progress * this.chestColors.length),
    );
    const color = this.chestColors[colorIndex] ?? '#ffd24a';
    const pulse = 0.5 + 0.5 * Math.sin(time * 6.2);

    ctx.save();
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(5, 12, 24, 0.55)';
    ctx.beginPath();
    ctx.arc(event.chestX, event.chestY, 60, 0, TAU);
    ctx.stroke();
    if (progress > 0) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(event.chestX, event.chestY, 60, -Math.PI * 0.5, -Math.PI * 0.5 + TAU * progress);
      ctx.stroke();
    }
    if (event.chestWrapped) {
      ctx.globalAlpha = 0.3 + pulse * 0.35;
      ctx.strokeStyle = '#5cff8a';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(event.chestX, event.chestY, 70, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }
}
