/**
 * Кэш спрайтов бейджа «Ур. N» над головами змей (этап 7А).
 *
 * Все 10 уровней × 4 цветовых состояния (игрок, нейтральный, добыча, хищник)
 * рисуются один раз в offscreen-холсты при инициализации. В кадре — только
 * drawImage, без создания строк и объектов.
 */
import { EVOLUTION_MAX_LEVEL } from '../game/evolution';

export const LEVEL_BADGE_WIDTH = 62;
export const LEVEL_BADGE_HEIGHT = 26;
export const LEVEL_BADGE_PIXEL_SCALE = 2;

export const BADGE_RELATION_PLAYER = 0;
export const BADGE_RELATION_NEUTRAL = 1;
export const BADGE_RELATION_PREY = 2;
export const BADGE_RELATION_PREDATOR = 3;
export const BADGE_RELATION_COUNT = 4;

interface BadgeColors {
  readonly fill: string;
  readonly border: string;
  readonly text: string;
}

const BADGE_COLORS: readonly BadgeColors[] = [
  { fill: 'rgba(46, 32, 4, 0.92)', border: '#ffe58a', text: '#fff3b0' },
  { fill: 'rgba(10, 20, 36, 0.9)', border: '#9fe7ff', text: '#e6f7ff' },
  { fill: 'rgba(4, 38, 30, 0.92)', border: '#58ffc2', text: '#b6ffe6' },
  { fill: 'rgba(54, 8, 14, 0.92)', border: '#ff7a6a', text: '#ffd0c8' },
];

export class LevelBadgeCache {
  private readonly canvases: HTMLCanvasElement[] = [];

  constructor() {
    if (typeof document === 'undefined') return;
    for (let level = 1; level <= EVOLUTION_MAX_LEVEL; level++) {
      for (let relation = 0; relation < BADGE_RELATION_COUNT; relation++) {
        this.canvases.push(this.build(level, relation));
      }
    }
  }

  /** Рисует бейдж уровня по центру (centerX, centerY) в CSS-пикселях. */
  draw(
    ctx: CanvasRenderingContext2D,
    level: number,
    relation: number,
    centerX: number,
    centerY: number,
    alpha: number,
  ): boolean {
    const safeLevel = Math.max(1, Math.min(EVOLUTION_MAX_LEVEL, Math.round(level)));
    const safeRelation = Math.max(0, Math.min(BADGE_RELATION_COUNT - 1, Math.round(relation)));
    const canvas = this.canvases[(safeLevel - 1) * BADGE_RELATION_COUNT + safeRelation];
    if (canvas === undefined) return false;
    ctx.globalAlpha = alpha;
    ctx.drawImage(
      canvas,
      centerX - LEVEL_BADGE_WIDTH * 0.5,
      centerY - LEVEL_BADGE_HEIGHT * 0.5,
      LEVEL_BADGE_WIDTH,
      LEVEL_BADGE_HEIGHT,
    );
    ctx.globalAlpha = 1;
    return true;
  }

  get size(): number {
    return this.canvases.length;
  }

  private build(level: number, relation: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = LEVEL_BADGE_WIDTH * LEVEL_BADGE_PIXEL_SCALE;
    canvas.height = LEVEL_BADGE_HEIGHT * LEVEL_BADGE_PIXEL_SCALE;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return canvas;
    ctx.scale(LEVEL_BADGE_PIXEL_SCALE, LEVEL_BADGE_PIXEL_SCALE);
    const colors = BADGE_COLORS[relation] ?? BADGE_COLORS[1] as BadgeColors;
    const w = LEVEL_BADGE_WIDTH;
    const h = LEVEL_BADGE_HEIGHT;
    const r = 7;
    ctx.beginPath();
    ctx.moveTo(r + 0.5, 0.5);
    ctx.lineTo(w - r - 0.5, 0.5);
    ctx.quadraticCurveTo(w - 0.5, 0.5, w - 0.5, r + 0.5);
    ctx.lineTo(w - 0.5, h - r - 0.5);
    ctx.quadraticCurveTo(w - 0.5, h - 0.5, w - r - 0.5, h - 0.5);
    ctx.lineTo(r + 0.5, h - 0.5);
    ctx.quadraticCurveTo(0.5, h - 0.5, 0.5, h - r - 0.5);
    ctx.lineTo(0.5, r + 0.5);
    ctx.quadraticCurveTo(0.5, 0.5, r + 0.5, 0.5);
    ctx.closePath();
    ctx.fillStyle = colors.fill;
    ctx.fill();
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = colors.text;
    ctx.font = '800 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`Ур. ${level}`, w * 0.5, h * 0.5 + 0.5);
    return canvas;
  }
}
