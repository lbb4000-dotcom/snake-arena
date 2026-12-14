/**
 * Фон арены: один закешированный CanvasPattern (тёмный градиент, сетка,
 * звёзды). Сетка рисуется один раз в offscreen-тайл, в кадре — только
 * fillRect с паттерном и clip по кругу арены.
 */
import type { Camera } from './camera';

export const BACKGROUND_TILE = 192;
const TAU = Math.PI * 2;

function buildTile(): HTMLCanvasElement {
  const tile = document.createElement('canvas');
  tile.width = BACKGROUND_TILE;
  tile.height = BACKGROUND_TILE;
  const ctx = tile.getContext('2d');
  if (ctx === null) throw new Error('ArenaBackground: не удалось создать тайл');
  const gradient = ctx.createLinearGradient(0, 0, BACKGROUND_TILE, BACKGROUND_TILE);
  gradient.addColorStop(0, '#071226');
  gradient.addColorStop(0.55, '#081a31');
  gradient.addColorStop(1, '#050d1c');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, BACKGROUND_TILE, BACKGROUND_TILE);

  ctx.strokeStyle = 'rgba(45, 110, 165, 0.32)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0.5, 0);
  ctx.lineTo(0.5, BACKGROUND_TILE);
  ctx.moveTo(0, 0.5);
  ctx.lineTo(BACKGROUND_TILE, 0.5);
  ctx.moveTo(BACKGROUND_TILE * 0.5, 0);
  ctx.lineTo(BACKGROUND_TILE * 0.5, BACKGROUND_TILE);
  ctx.moveTo(0, BACKGROUND_TILE * 0.5);
  ctx.lineTo(BACKGROUND_TILE, BACKGROUND_TILE * 0.5);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(80, 190, 255, 0.08)';
  ctx.beginPath();
  ctx.arc(BACKGROUND_TILE * 0.5, BACKGROUND_TILE * 0.5, 54, 0, TAU);
  ctx.stroke();

  let seed = 0x1a2b3c4d;
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < 34; i++) {
    const x = next() * BACKGROUND_TILE;
    const y = next() * BACKGROUND_TILE;
    const radius = next() < 0.82 ? 0.7 : 1.5;
    ctx.fillStyle = `rgba(${150 + Math.floor(next() * 80)}, ${210 + Math.floor(next() * 40)}, 255, ${0.16 + next() * 0.35})`;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fill();
  }
  return tile;
}

export class ArenaBackground {
  private readonly pattern: CanvasPattern;
  private readonly matrix: DOMMatrix;

  constructor(ctx: CanvasRenderingContext2D) {
    const tile = buildTile();
    const pattern = ctx.createPattern(tile, 'repeat');
    if (pattern === null) throw new Error('ArenaBackground: createPattern вернул null');
    this.pattern = pattern;
    this.matrix = new DOMMatrix();
  }

  /** Заливает круг арены паттерном; снаружи остаётся базовый тёмный фон. */
  draw(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    width: number,
    height: number,
    arenaRadius: number,
  ): void {
    const zoom = camera.zoom;
    const matrix = this.matrix;
    matrix.a = zoom;
    matrix.b = 0;
    matrix.c = 0;
    matrix.d = zoom;
    matrix.e = width * 0.5 - camera.x * zoom;
    matrix.f = height * 0.5 - camera.y * zoom;
    this.pattern.setTransform(matrix);

    ctx.save();
    ctx.beginPath();
    ctx.arc(width * 0.5, height * 0.5, arenaRadius * zoom, 0, TAU);
    ctx.clip();
    ctx.fillStyle = this.pattern;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}
