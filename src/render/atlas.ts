/**
 * Offscreen Sprite Atlas (этап 4А). Все спрайты рисуются один раз при
 * инициализации: еда трёх наборов, монета, шесть колб, щит, крио, частица,
 * вспышка, а также тело/свечение/акцент/глаз каждого скина.
 * В игровом цикле используется только drawImage с областью атласа.
 */
import { SKINS } from '../game/skins';
import type { FoodSet } from '../game/loot';

export const ATLAS_CELL = 96;
export const ATLAS_COLUMNS = 8;
const STATIC_SPRITES = 21;
const SKIN_SPRITES = 6;

export interface AtlasSprite {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface SkinSprites {
  readonly body: readonly AtlasSprite[];
  readonly glow: AtlasSprite;
  readonly accent: AtlasSprite;
  readonly eye: AtlasSprite;
}

type Paint = (ctx: CanvasRenderingContext2D) => void;

const POTION_COLORS: readonly string[] = [
  '#ff4fd8',
  '#ffd24a',
  '#35d8ff',
  '#9cff4f',
  '#b46cff',
  '#ff8a3d',
];

function parseHex(color: string): [number, number, number] {
  const raw = color.startsWith('#') ? color.slice(1) : color;
  const value = Number.parseInt(raw, 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function shade(color: string, factor: number, alpha = 1): string {
  const [r, g, b] = parseHex(color);
  const clampByte = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  return `rgba(${clampByte(r * factor)}, ${clampByte(g * factor)}, ${clampByte(b * factor)}, ${alpha})`;
}

function rgba(color: string, alpha: number): string {
  const [r, g, b] = parseHex(color);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
}

function paintCrystal(ctx: CanvasRenderingContext2D, colors: readonly [string, string, string]): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  const gradient = ctx.createLinearGradient(cx - 24, cy - 36, cx + 24, cy + 36);
  gradient.addColorStop(0, colors[0]);
  gradient.addColorStop(0.55, colors[1]);
  gradient.addColorStop(1, colors[2]);
  ctx.save();
  ctx.shadowColor = colors[0];
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 38);
  ctx.lineTo(cx + 28, cy - 12);
  ctx.lineTo(cx + 20, cy + 24);
  ctx.lineTo(cx, cy + 38);
  ctx.lineTo(cx - 20, cy + 24);
  ctx.lineTo(cx - 28, cy - 12);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2;
  ctx.strokeStyle = rgba('#ffffff', 0.65);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy - 38);
  ctx.lineTo(cx - 4, cy + 38);
  ctx.moveTo(cx - 28, cy - 12);
  ctx.lineTo(cx + 20, cy + 24);
  ctx.moveTo(cx + 28, cy - 12);
  ctx.lineTo(cx - 20, cy + 24);
  ctx.strokeStyle = rgba('#ffffff', 0.28);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

function paintNeonOrb(ctx: CanvasRenderingContext2D, color: string, core: string): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  const gradient = ctx.createRadialGradient(cx - 8, cy - 10, 3, cx, cy, 36);
  gradient.addColorStop(0, '#ffffff');
  gradient.addColorStop(0.25, core);
  gradient.addColorStop(0.7, color);
  gradient.addColorStop(1, shade(color, 0.35, 0));
  circle(ctx, cx, cy, 36);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2;
  ctx.strokeStyle = rgba('#ffffff', 0.55);
  circle(ctx, cx, cy, 34);
  ctx.stroke();
  ctx.restore();
}

function paintDonut(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  const dough = ctx.createRadialGradient(cx, cy, 10, cx, cy, 38);
  dough.addColorStop(0, '#ffcf8a');
  dough.addColorStop(1, '#b86b2a');
  circle(ctx, cx, cy, 37);
  ctx.fillStyle = dough;
  ctx.fill();
  const glaze = ctx.createRadialGradient(cx - 8, cy - 10, 6, cx, cy, 34);
  glaze.addColorStop(0, '#ff9ad5');
  glaze.addColorStop(1, '#d63384');
  circle(ctx, cx, cy, 32);
  ctx.fillStyle = glaze;
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  circle(ctx, cx, cy, 12);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  const sprinkles = ['#ffe14a', '#5fe8ff', '#9cff4f', '#ffffff'] as const;
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2 + 0.3;
    const radius = 23 + (i % 2) * 5;
    ctx.save();
    ctx.translate(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    ctx.rotate(angle + 0.9);
    ctx.fillStyle = sprinkles[i % sprinkles.length] as string;
    ctx.fillRect(-3, -1, 6, 2);
    ctx.restore();
  }
  ctx.restore();
}

function paintWatermelon(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.52;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 38, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = '#3fae4a';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 32, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = '#e9f7d0';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 27, Math.PI, 0);
  ctx.closePath();
  const flesh = ctx.createLinearGradient(cx, cy - 27, cx, cy);
  flesh.addColorStop(0, '#ff6b7a');
  flesh.addColorStop(1, '#d92d47');
  ctx.fillStyle = flesh;
  ctx.fill();
  ctx.fillStyle = '#2a1720';
  const seeds = [
    [-14, -12],
    [0, -18],
    [14, -12],
    [-6, -7],
    [7, -7],
  ] as const;
  for (const seed of seeds) {
    ctx.beginPath();
    ctx.ellipse(cx + seed[0], cy + seed[1], 2.2, 3.6, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function paintBurger(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.fillStyle = '#e8a34a';
  ctx.beginPath();
  ctx.ellipse(cx, 36, 34, 19, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffe6a8';
  for (let i = 0; i < 7; i++) {
    ctx.beginPath();
    ctx.arc(cx - 26 + i * 9, 31 - (i % 3) * 3, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#62c94e';
  ctx.beginPath();
  ctx.moveTo(cx - 34, 48);
  ctx.quadraticCurveTo(cx - 20, 58, cx - 8, 48);
  ctx.quadraticCurveTo(cx + 4, 58, cx + 16, 48);
  ctx.quadraticCurveTo(cx + 27, 57, cx + 34, 48);
  ctx.lineTo(cx + 32, 53);
  ctx.lineTo(cx - 32, 53);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffd24a';
  ctx.beginPath();
  ctx.moveTo(cx - 32, 52);
  ctx.lineTo(cx + 24, 52);
  ctx.lineTo(cx + 32, 60);
  ctx.lineTo(cx - 26, 60);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#6b3021';
  ctx.fillRect(cx - 33, 58, 66, 11);
  ctx.fillStyle = '#f0b35b';
  ctx.beginPath();
  ctx.ellipse(cx, 71, 33, 10, 0, 0, Math.PI);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function paintCoin(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#ffd24a';
  ctx.shadowBlur = 14;
  const gradient = ctx.createRadialGradient(cx - 8, cy - 10, 4, cx, cy, 34);
  gradient.addColorStop(0, '#fff6c8');
  gradient.addColorStop(0.4, '#ffd24a');
  gradient.addColorStop(1, '#b77900');
  circle(ctx, cx, cy, 34);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffe98a';
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    const x = cx + Math.cos(angle) * 18;
    const y = cy + Math.sin(angle) * 18;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
    const innerAngle = angle + Math.PI / 5;
    ctx.lineTo(cx + Math.cos(innerAngle) * 8, cy + Math.sin(innerAngle) * 8);
  }
  ctx.closePath();
  ctx.fillStyle = '#a86b00';
  ctx.fill();
  ctx.restore();
}

function paintPotion(ctx: CanvasRenderingContext2D, color: string): void {
  const cx = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.moveTo(cx - 9, 22);
  ctx.lineTo(cx - 9, 38);
  ctx.lineTo(cx - 26, 58);
  ctx.quadraticCurveTo(cx - 30, 78, cx - 10, 80);
  ctx.lineTo(cx + 10, 80);
  ctx.quadraticCurveTo(cx + 30, 78, cx + 26, 58);
  ctx.lineTo(cx + 9, 38);
  ctx.lineTo(cx + 9, 22);
  ctx.closePath();
  const glass = ctx.createLinearGradient(cx - 20, 30, cx + 22, 80);
  glass.addColorStop(0, shade(color, 1.25, 0.95));
  glass.addColorStop(0.55, color);
  glass.addColorStop(1, shade(color, 0.45, 0.95));
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2;
  ctx.strokeStyle = rgba('#ffffff', 0.55);
  ctx.stroke();
  ctx.fillStyle = rgba('#ffffff', 0.55);
  ctx.beginPath();
  ctx.ellipse(cx - 12, 60, 5, 12, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d8b06a';
  ctx.fillRect(cx - 10, 14, 20, 9);
  ctx.fillStyle = '#8a5a2a';
  ctx.fillRect(cx - 10, 20, 20, 3);
  ctx.restore();
}

function paintShield(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#5fe8ff';
  ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 38);
  ctx.lineTo(cx + 30, cy - 24);
  ctx.lineTo(cx + 26, cy + 12);
  ctx.quadraticCurveTo(cx + 18, cy + 34, cx, cy + 42);
  ctx.quadraticCurveTo(cx - 18, cy + 34, cx - 26, cy + 12);
  ctx.lineTo(cx - 30, cy - 24);
  ctx.closePath();
  const gradient = ctx.createLinearGradient(cx, cy - 38, cx, cy + 42);
  gradient.addColorStop(0, '#e8ffff');
  gradient.addColorStop(0.45, '#35d8ff');
  gradient.addColorStop(1, '#0b5c9e');
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = rgba('#ffffff', 0.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy - 22);
  ctx.lineTo(cx, cy + 24);
  ctx.moveTo(cx - 16, cy - 4);
  ctx.lineTo(cx + 16, cy - 4);
  ctx.strokeStyle = rgba('#ffffff', 0.75);
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
}

function paintCryo(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = '#9fe7ff';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = '#d8f6ff';
  ctx.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    ctx.save();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -36);
    ctx.moveTo(0, -22);
    ctx.lineTo(-9, -30);
    ctx.moveTo(0, -22);
    ctx.lineTo(9, -30);
    ctx.stroke();
    ctx.restore();
  }
  circle(ctx, 0, 0, 7);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.restore();
}

function paintParticle(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, 34);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.35, 'rgba(140,240,255,0.85)');
  gradient.addColorStop(1, 'rgba(80,180,255,0)');
  circle(ctx, cx, cy, 34);
  ctx.fillStyle = gradient;
  ctx.fill();
}

function paintFlash(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, 44);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.25, 'rgba(255,240,160,0.9)');
  gradient.addColorStop(0.7, 'rgba(255,140,80,0.35)');
  gradient.addColorStop(1, 'rgba(255,80,40,0)');
  circle(ctx, cx, cy, 44);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 40, cy);
  ctx.lineTo(cx + 40, cy);
  ctx.moveTo(cx, cy - 40);
  ctx.lineTo(cx, cy + 40);
  ctx.stroke();
}

function paintBody(ctx: CanvasRenderingContext2D, color: string, rim: string): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  const gradient = ctx.createRadialGradient(cx - 8, cy - 10, 4, cx, cy, 43);
  gradient.addColorStop(0, shade(color, 1.35));
  gradient.addColorStop(0.6, color);
  gradient.addColorStop(1, rim);
  circle(ctx, cx, cy, 43);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = rgba('#ffffff', 0.18);
  ctx.stroke();
}

function paintGlow(ctx: CanvasRenderingContext2D, color: string): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  const gradient = ctx.createRadialGradient(cx, cy, 2, cx, cy, 46);
  gradient.addColorStop(0, rgba(color, 0.9));
  gradient.addColorStop(0.45, rgba(color, 0.4));
  gradient.addColorStop(1, rgba(color, 0));
  circle(ctx, cx, cy, 46);
  ctx.fillStyle = gradient;
  ctx.fill();
}

function paintAccentTriangle(ctx: CanvasRenderingContext2D, color: string): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 26);
  ctx.lineTo(cx + 24, cy + 18);
  ctx.lineTo(cx - 24, cy + 18);
  ctx.closePath();
  ctx.fillStyle = rgba(color, 0.62);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = rgba('#ffffff', 0.75);
  ctx.stroke();
  ctx.restore();
}

function paintEye(ctx: CanvasRenderingContext2D, iris: string): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, 21, 16, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#f7fdff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(5, 12, 24, 0.55)';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + 6, cy, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = iris;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx + 7.5, cy, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#061018';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx + 4.5, cy - 4, 2.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.fill();
  ctx.restore();
}

export class SpriteAtlas {
  readonly canvas: HTMLCanvasElement;
  crystals: AtlasSprite[] = [];
  neonOrbs: AtlasSprite[] = [];
  fruits: AtlasSprite[] = [];
  coin: AtlasSprite = { x: 0, y: 0, w: ATLAS_CELL, h: ATLAS_CELL };
  potions: AtlasSprite[] = [];
  shield: AtlasSprite = { x: 0, y: 0, w: ATLAS_CELL, h: ATLAS_CELL };
  cryo: AtlasSprite = { x: 0, y: 0, w: ATLAS_CELL, h: ATLAS_CELL };
  particle: AtlasSprite = { x: 0, y: 0, w: ATLAS_CELL, h: ATLAS_CELL };
  flash: AtlasSprite = { x: 0, y: 0, w: ATLAS_CELL, h: ATLAS_CELL };
  skins: SkinSprites[] = [];

  private foodSet: FoodSet;
  private cursor = 0;

  constructor(foodSet: FoodSet = 'crystals') {
    this.foodSet = foodSet;
    this.canvas = document.createElement('canvas');
    this.rebuild(foodSet);
  }

  get currentFoodSet(): FoodSet {
    return this.foodSet;
  }

  /** Пересборка при смене набора еды (по умолчанию атлас строится один раз). */
  rebuild(foodSet: FoodSet = this.foodSet): void {
    this.foodSet = foodSet;
    const total = STATIC_SPRITES + SKINS.length * SKIN_SPRITES;
    const rows = Math.max(1, Math.ceil(total / ATLAS_COLUMNS));
    this.canvas.width = ATLAS_COLUMNS * ATLAS_CELL;
    this.canvas.height = rows * ATLAS_CELL;
    const ctx = this.canvas.getContext('2d');
    if (ctx === null) {
      throw new Error('SpriteAtlas: не удалось получить 2d-контекст offscreen-канваса');
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.imageSmoothingEnabled = true;
    this.cursor = 0;
    this.crystals = [];
    this.neonOrbs = [];
    this.fruits = [];
    this.potions = [];
    this.skins = [];

    const crystalPalettes: readonly (readonly [string, string, string])[] = [
      ['#ffd1dc', '#ff3d6e', '#8a0b2e'],
      ['#bfe9ff', '#35a7ff', '#0b3d91'],
      ['#c6ffe8', '#2ee6a8', '#0b6b4a'],
      ['#ffffff', '#9fd8f2', '#5a86a8'],
    ];
    for (const palette of crystalPalettes) {
      this.paint((current) => paintCrystal(current, palette));
      this.crystals.push(this.lastSprite());
    }

    const orbColors: readonly (readonly [string, string])[] = [
      ['#6bff7a', '#d8ffcf'],
      ['#ff5cf4', '#ffd1fb'],
      ['#59d8ff', '#d8f7ff'],
    ];
    for (const orb of orbColors) {
      this.paint((current) => paintNeonOrb(current, orb[0], orb[1]));
      this.neonOrbs.push(this.lastSprite());
    }

    this.paint(paintDonut);
    this.fruits.push(this.lastSprite());
    this.paint(paintWatermelon);
    this.fruits.push(this.lastSprite());
    this.paint(paintBurger);
    this.fruits.push(this.lastSprite());

    this.paint(paintCoin);
    this.coin = this.lastSprite();

    for (const color of POTION_COLORS) {
      this.paint((current) => paintPotion(current, color));
      this.potions.push(this.lastSprite());
    }

    this.paint(paintShield);
    this.shield = this.lastSprite();
    this.paint(paintCryo);
    this.cryo = this.lastSprite();
    this.paint(paintParticle);
    this.particle = this.lastSprite();
    this.paint(paintFlash);
    this.flash = this.lastSprite();

    for (const skin of SKINS) {
      const body: AtlasSprite[] = [];
      for (let index = 0; index < skin.palette.body.length; index++) {
        const color = skin.palette.body[index] as string;
        const rim = shade(color, 0.45);
        this.paint((current) => paintBody(current, color, rim));
        body.push(this.lastSprite());
      }
      this.paint((current) => paintGlow(current, skin.palette.glow));
      const glow = this.lastSprite();
      this.paint((current) => paintAccentTriangle(current, skin.palette.accent));
      const accent = this.lastSprite();
      this.paint((current) => paintEye(current, skin.palette.eye));
      const eye = this.lastSprite();
      this.skins.push({ body, glow, accent, eye });
    }

    if (this.cursor > rows * ATLAS_COLUMNS) {
      throw new Error(`SpriteAtlas: переполнение сетки (${this.cursor} > ${rows * ATLAS_COLUMNS})`);
    }
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
  }

  get skinCount(): number {
    return SKINS.length;
  }

  private paint(paint: Paint): void {
    const ctx = this.canvas.getContext('2d');
    if (ctx === null) throw new Error('SpriteAtlas: контекст потерян');
    const column = this.cursor % ATLAS_COLUMNS;
    const row = Math.floor(this.cursor / ATLAS_COLUMNS);
    ctx.save();
    ctx.translate(column * ATLAS_CELL, row * ATLAS_CELL);
    ctx.beginPath();
    ctx.rect(0, 0, ATLAS_CELL, ATLAS_CELL);
    ctx.clip();
    paint(ctx);
    ctx.restore();
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  private lastSprite(): AtlasSprite {
    const index = this.cursor;
    this.cursor++;
    const column = index % ATLAS_COLUMNS;
    const row = Math.floor(index / ATLAS_COLUMNS);
    return {
      x: column * ATLAS_CELL,
      y: row * ATLAS_CELL,
      w: ATLAS_CELL,
      h: ATLAS_CELL,
    };
  }
}
