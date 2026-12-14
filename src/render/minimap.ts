/**
 * Мини-карта этапа 4Б: арена, игрок, боты, босс, кучи лута, метки событий
 * и зона сжатия. Браузерный модуль; в кадре — только drawImage/fill/stroke.
 */
import type { World } from '../game';
import { METEOR_ANGLE_HALF } from '../game/events';
import type { Camera } from './camera';
import type { SpriteAtlas } from './atlas';
import type { RadarHeap } from './radar';

const TAU = Math.PI * 2;
export const MINIMAP_SIZE = 150;
export const MINIMAP_MARGIN = 14;

function dot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
}

function drawCrown(
  ctx: CanvasRenderingContext2D,
  atlas: SpriteAtlas,
  x: number,
  y: number,
  size: number,
): void {
  const sprite = atlas.effects.crown;
  ctx.drawImage(
    atlas.canvas,
    sprite.x,
    sprite.y,
    sprite.w,
    sprite.h,
    x - size * 0.5,
    y - size * 1.1,
    size,
    size,
  );
}

export function drawMinimap(
  ctx: CanvasRenderingContext2D,
  world: World,
  camera: Camera,
  atlas: SpriteAtlas,
  heaps: readonly RadarHeap[],
  heapCount: number,
  cssHeight: number,
  time: number,
): void {
  const size = MINIMAP_SIZE;
  const margin = MINIMAP_MARGIN;
  const left = margin;
  const top = cssHeight - margin - size;
  const cx = left + size * 0.5;
  const cy = top + size * 0.5;
  const arena = world.arena.radius;
  const scale = (size * 0.5 - 14) / Math.max(1, arena);
  const inv = 1 / scale;
  const event = world.eventVisualState;
  const boss = world.bossVisualState;

  ctx.save();
  ctx.fillStyle = 'rgba(4, 10, 22, 0.68)';
  ctx.fillRect(left, top, size, size);
  ctx.strokeStyle = 'rgba(70, 190, 255, 0.32)';
  ctx.lineWidth = 1;
  ctx.strokeRect(left + 0.5, top + 0.5, size - 1, size - 1);
  ctx.fillStyle = '#7fd4ff';
  ctx.font = '700 10px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('КАРТА', left + 8, top + 6);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.5 - 10, 0, TAU);
  ctx.clip();
  ctx.fillStyle = 'rgba(7, 18, 38, 0.9)';
  ctx.fillRect(left, top, size, size);
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  ctx.strokeStyle = 'rgba(90, 200, 255, 0.55)';
  ctx.lineWidth = 3 / scale;
  ctx.beginPath();
  ctx.arc(0, 0, arena, 0, TAU);
  ctx.stroke();

  if (event.compressionActive && event.compressionTargetRadius > 0) {
    ctx.strokeStyle = 'rgba(255, 90, 70, 0.75)';
    ctx.lineWidth = 6 / scale;
    ctx.setLineDash([18 / scale, 12 / scale]);
    ctx.beginPath();
    ctx.arc(0, 0, event.compressionTargetRadius, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  for (let i = 0; i < heapCount; i++) {
    const heap = heaps[i];
    if (heap === undefined) break;
    const pulse = 0.7 + 0.3 * Math.sin(time * 4 + i);
    const radius = (2.5 + Math.min(3, heap.weight * 0.12)) * pulse * inv;
    dot(ctx, heap.x, heap.y, radius, 'rgba(255, 210, 74, 0.85)');
  }

  const actors = world.actors;
  for (let i = 0; i < actors.length; i++) {
    const actor = actors[i];
    if (actor === undefined || !actor.alive) continue;
    if (actor.isPlayer) {
      dot(ctx, actor.snake.x, actor.snake.y, 4.5 * inv, '#ffffff');
      dot(ctx, actor.snake.x, actor.snake.y, 2.8 * inv, '#35d8ff');
    } else {
      dot(ctx, actor.snake.x, actor.snake.y, 3 * inv, 'rgba(150, 220, 255, 0.75)');
    }
  }

  if (boss.active) {
    dot(ctx, boss.x, boss.y, 5 * inv, 'rgba(255, 70, 60, 0.9)');
    ctx.globalAlpha = 0.95;
    drawCrown(ctx, atlas, boss.x, boss.y, 15 * inv);
    ctx.globalAlpha = 1;
  }

  if (event.markerKind === 'meteor') {
    const angle = Math.atan2(event.markerY, event.markerX);
    ctx.fillStyle = 'rgba(120, 210, 255, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, arena * 0.78, angle - METEOR_ANGLE_HALF, angle + METEOR_ANGLE_HALF);
    ctx.closePath();
    ctx.fill();
  } else if (event.markerKind !== '') {
    const icon =
      event.markerKind === 'chest'
        ? atlas.effects.chest
        : event.markerKind === 'bounty'
          ? atlas.effects.crown
          : atlas.effects.spark;
    const iconSize = 18 * inv;
    ctx.drawImage(
      atlas.canvas,
      icon.x,
      icon.y,
      icon.w,
      icon.h,
      event.markerX - iconSize * 0.5,
      event.markerY - iconSize * 0.5,
      iconSize,
      iconSize,
    );
  }

  if (event.bountyActive) {
    drawCrown(ctx, atlas, event.bountyX, event.bountyY, 14 * inv);
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 2 / scale;
  const halfW = camera.viewportWidth / (2 * camera.zoom);
  const halfH = camera.viewportHeight / (2 * camera.zoom);
  ctx.strokeRect(camera.x - halfW, camera.y - halfH, halfW * 2, halfH * 2);
  ctx.restore();
  ctx.restore();
}
