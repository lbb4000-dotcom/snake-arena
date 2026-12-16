/**
 * Offscreen Sprite Atlas (этап 4А). Все спрайты рисуются один раз при
 * инициализации: еда трёх наборов, монета, шесть колб, щит, крио, частица,
 * вспышка, а также тело/свечение/акцент/глаз каждого скина.
 * В игровом цикле используется только drawImage с областью атласа.
 */
import { SKINS } from '../game/skins';
import type { SkinPattern } from '../game/skins';
import { COMPANION_DEFINITIONS } from '../game/companions';
import type { FoodSet } from '../game/loot';
import { BOSS_VISUALS } from './visual-descriptors';
import type { BossVisualDescriptor } from './visual-descriptors';
import { EQUIPMENT_ITEMS, EQUIPMENT_RARITIES, RARITY_COLORS } from '../game/equipment';

export const ATLAS_CELL = 96;
export const ATLAS_COLUMNS = 12;
const STATIC_SPRITES = 21;
const SKIN_SPRITES = 6;
const BOSS_SPRITES = 6;
const EFFECT_SPRITES = 14;
const COMPANION_SPRITES = COMPANION_DEFINITIONS.length;
const EQUIPMENT_SPRITES = EQUIPMENT_ITEMS.length * EQUIPMENT_RARITIES.length;
/** Сезонные ключи: снежинка, шапка, подарок, сани, лепесток, весенняя коробка. */
export const SEASONAL_SPRITE_KEYS = [
  'snowflake',
  'santaHat',
  'gift',
  'santaSleigh',
  'petal',
  'springBox',
] as const;
const SEASONAL_SPRITES = SEASONAL_SPRITE_KEYS.length;
const TOTAL_SPRITES =
  STATIC_SPRITES +
  SKINS.length * SKIN_SPRITES +
  BOSS_VISUALS.length * BOSS_SPRITES +
  EFFECT_SPRITES +
  COMPANION_SPRITES +
  EQUIPMENT_SPRITES +
  SEASONAL_SPRITES;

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

/** Тело, свечение, глаз и уникальная деталь каждого из шести боссов. */
export interface BossSprites {
  readonly body: readonly AtlasSprite[];
  readonly glow: AtlasSprite;
  readonly eye: AtlasSprite;
  readonly detail: AtlasSprite;
}

/** Спрайты атак, событий и индикаторов. */
export interface EffectSprites {
  readonly beam: AtlasSprite;
  readonly puddle: AtlasSprite;
  readonly projectile: AtlasSprite;
  readonly mine: AtlasSprite;
  readonly spark: AtlasSprite;
  readonly chest: AtlasSprite;
  readonly chestGlow: AtlasSprite;
  readonly crown: AtlasSprite;
  readonly armor: AtlasSprite;
  readonly arrow: AtlasSprite;
  /** Орбитальный щит перка «Орбитальный щит» (этап 7Б). */
  readonly orb: AtlasSprite;
  /** Этап 7В: энергомеч Квантового Клинка при бусте. */
  readonly blade: AtlasSprite;
  /** Этап 7В: кольцо ударной волны / отброса. */
  readonly wave: AtlasSprite;
  /** Этап 7В: мини-мина Реактора «Сверхновая». */
  readonly miniMine: AtlasSprite;
}

/** Сезонные хуки: снежинка, шапка, подарок, сани, лепесток и весенняя коробка. */
export interface SeasonalSprites {
  readonly snowflake: AtlasSprite;
  readonly santaHat: AtlasSprite;
  readonly gift: AtlasSprite;
  readonly santaSleigh: AtlasSprite;
  readonly petal: AtlasSprite;
  readonly springBox: AtlasSprite;
}

function emptySprite(): AtlasSprite {
  return { x: 0, y: 0, w: ATLAS_CELL, h: ATLAS_CELL };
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

// Построение атласа — вне кадра: parseHex вызывается только при инициализации.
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

function paintSkinAccent(
  ctx: CanvasRenderingContext2D,
  pattern: SkinPattern,
  color: string,
): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.fillStyle = rgba(color, 0.62);
  ctx.strokeStyle = rgba('#ffffff', 0.75);
  ctx.lineWidth = 2.5;
  switch (pattern) {
    case 'scales': {
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 3; col++) {
          ctx.beginPath();
          ctx.ellipse(cx - 20 + col * 20, cy - 8 + row * 18, 9, 12, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      break;
    }
    case 'flames': {
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        ctx.moveTo(cx - 8 + i * 16, cy + 24);
        ctx.quadraticCurveTo(cx - 22 + i * 16, cy, cx - 2 + i * 16, cy - 26);
        ctx.quadraticCurveTo(cx + 8 + i * 16, cy - 2, cx + 4 + i * 16, cy + 24);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case 'waves': {
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(cx - 26, cy - 14 + i * 14);
        ctx.bezierCurveTo(cx - 12, cy - 26 + i * 14, cx + 12, cy - 2 + i * 14, cx + 26, cy - 14 + i * 14);
        ctx.stroke();
      }
      break;
    }
    case 'hex': {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2 - Math.PI * 0.5;
        const x = cx + Math.cos(angle) * 24;
        const y = cy + Math.sin(angle) * 24;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'stripes': {
      for (let i = -1; i <= 1; i++) {
        ctx.save();
        ctx.translate(cx + i * 15, cy);
        ctx.rotate(-0.6);
        ctx.fillRect(-4, -24, 8, 48);
        ctx.restore();
      }
      break;
    }
    case 'ice': {
      ctx.translate(cx, cy);
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((i / 6) * Math.PI * 2);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -24);
        ctx.moveTo(0, -14);
        ctx.lineTo(-7, -20);
        ctx.moveTo(0, -14);
        ctx.lineTo(7, -20);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case 'petals': {
      for (let i = 0; i < 5; i++) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((i / 5) * Math.PI * 2);
        ctx.beginPath();
        ctx.ellipse(0, -15, 7, 14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case 'dunes': {
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        ctx.arc(cx - 6 + i * 18, cy + 6, 18, Math.PI, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy - 4, 8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'triangles': {
      // Фирменный Artem-узор: крупный непрозрачный треугольник на ~70% ячейки,
      // белый контур и светлый внутренний треугольник. Цвет акцента #35d8ff
      // должен читаться на оранжево-золотом теле.
      const reach = ATLAS_CELL * 0.35;
      ctx.shadowColor = color;
      ctx.shadowBlur = 16;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(cx, cy - reach - 1);
      ctx.lineTo(cx + reach, cy + reach - 3);
      ctx.lineTo(cx - reach, cy + reach - 3);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      const inner = reach * 0.34;
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(234, 255, 255, 0.92)';
      ctx.beginPath();
      ctx.moveTo(cx, cy - inner + 5);
      ctx.lineTo(cx + inner, cy + inner + 1);
      ctx.lineTo(cx - inner, cy + inner + 1);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'stars': {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const radius = i % 2 === 0 ? 26 : 11;
        const angle = -Math.PI * 0.5 + (i / 10) * Math.PI * 2;
        const x = cx + Math.cos(angle) * radius;
        const y = cy + Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'circuits': {
      ctx.beginPath();
      ctx.moveTo(cx - 24, cy - 18);
      ctx.lineTo(cx - 6, cy - 18);
      ctx.lineTo(cx - 6, cy);
      ctx.lineTo(cx + 16, cy);
      ctx.lineTo(cx + 16, cy + 20);
      ctx.lineTo(cx + 24, cy + 20);
      ctx.stroke();
      ctx.fillRect(cx - 28, cy - 22, 8, 8);
      ctx.fillRect(cx + 12, cy + 16, 8, 8);
      break;
    }
  }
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

function paintBossDetail(ctx: CanvasRenderingContext2D, descriptor: BossVisualDescriptor): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = descriptor.accent;
  ctx.shadowBlur = 10;
  switch (descriptor.pattern) {
    case 'plates': {
      ctx.fillStyle = 'rgba(24, 36, 52, 0.92)';
      ctx.strokeStyle = descriptor.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 30, cy - 20);
      ctx.lineTo(cx + 6, cy - 26);
      ctx.lineTo(cx + 28, cy - 4);
      ctx.lineTo(cx + 10, cy + 20);
      ctx.lineTo(cx - 26, cy + 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = descriptor.accent;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(cx - 18 + i * 12, cy - 6 + (i % 2) * 12, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'drops': {
      ctx.fillStyle = descriptor.accent;
      const drops = [
        [-20, -14, 8],
        [8, -22, 6],
        [18, 4, 9],
        [-8, 18, 7],
      ] as const;
      for (const drop of drops) {
        ctx.beginPath();
        ctx.arc(cx + drop[0], cy + drop[1], drop[2], 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(4, 20, 10, 0.6)';
      ctx.beginPath();
      ctx.arc(cx - 17, cy - 17, 3, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'crown': {
      ctx.fillStyle = '#ffd24a';
      ctx.strokeStyle = '#fff2b0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 28, cy + 10);
      ctx.lineTo(cx - 30, cy - 18);
      ctx.lineTo(cx - 14, cy - 2);
      ctx.lineTo(cx, cy - 24);
      ctx.lineTo(cx + 14, cy - 2);
      ctx.lineTo(cx + 30, cy - 18);
      ctx.lineTo(cx + 28, cy + 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = descriptor.accent;
      ctx.beginPath();
      ctx.arc(cx, cy - 2, 5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'ghost': {
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = descriptor.accent;
      ctx.lineWidth = 5;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(cx - 30 + i * 14, cy + 16);
        ctx.lineTo(cx - 10 + i * 14, cy - 16);
        ctx.lineTo(cx + 2 + i * 14, cy + 4);
        ctx.stroke();
      }
      break;
    }
    case 'crystal': {
      ctx.fillStyle = descriptor.accent;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.5;
      const spikes = [
        [0, -30, 8, 18],
        [-20, -12, 7, 14],
        [20, -12, 7, 14],
        [0, 8, 9, 20],
      ] as const;
      for (const spike of spikes) {
        ctx.beginPath();
        ctx.moveTo(cx + spike[0], cy + spike[1] - spike[3]);
        ctx.lineTo(cx + spike[0] + spike[2], cy + spike[1]);
        ctx.lineTo(cx + spike[0], cy + spike[1] + spike[3] * 0.45);
        ctx.lineTo(cx + spike[0] - spike[2], cy + spike[1]);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case 'neon': {
      const rainbow = ctx.createLinearGradient(cx - 30, cy - 30, cx + 30, cy + 30);
      rainbow.addColorStop(0, '#ff5cf4');
      rainbow.addColorStop(0.5, '#35d8ff');
      rainbow.addColorStop(1, '#ffd24a');
      ctx.strokeStyle = rainbow;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, 24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 14, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

function paintBeam(ctx: CanvasRenderingContext2D): void {
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#ff4d3d';
  ctx.shadowBlur = 16;
  const gradient = ctx.createLinearGradient(0, cy, ATLAS_CELL, cy);
  gradient.addColorStop(0, 'rgba(255, 70, 50, 0)');
  gradient.addColorStop(0.18, 'rgba(255, 90, 60, 0.55)');
  gradient.addColorStop(0.5, 'rgba(255, 220, 170, 0.95)');
  gradient.addColorStop(0.82, 'rgba(255, 90, 60, 0.55)');
  gradient.addColorStop(1, 'rgba(255, 70, 50, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(2, cy - 14, ATLAS_CELL - 4, 28);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillRect(8, cy - 4, ATLAS_CELL - 16, 8);
  ctx.restore();
}

function paintPuddle(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  const gradient = ctx.createRadialGradient(cx - 10, cy - 12, 6, cx, cy, 44);
  gradient.addColorStop(0, 'rgba(190, 255, 120, 0.95)');
  gradient.addColorStop(0.45, 'rgba(90, 220, 70, 0.72)');
  gradient.addColorStop(0.82, 'rgba(30, 130, 40, 0.42)');
  gradient.addColorStop(1, 'rgba(10, 60, 20, 0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 44, 38, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(210, 255, 150, 0.8)';
  const bubbles = [
    [-18, -8, 7],
    [10, -16, 5],
    [20, 10, 6],
    [-6, 18, 4],
  ] as const;
  for (const bubble of bubbles) {
    ctx.beginPath();
    ctx.arc(cx + bubble[0], cy + bubble[1], bubble[2], 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function paintIceProjectile(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#9fe7ff';
  ctx.shadowBlur = 16;
  const trail = ctx.createLinearGradient(cx - 42, cy, cx, cy);
  trail.addColorStop(0, 'rgba(120, 220, 255, 0)');
  trail.addColorStop(1, 'rgba(180, 245, 255, 0.85)');
  ctx.fillStyle = trail;
  ctx.beginPath();
  ctx.moveTo(cx - 44, cy);
  ctx.lineTo(cx - 12, cy - 8);
  ctx.lineTo(cx - 12, cy + 8);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx + 30, cy);
  ctx.lineTo(cx + 2, cy - 22);
  ctx.lineTo(cx - 12, cy);
  ctx.lineTo(cx + 2, cy + 22);
  ctx.closePath();
  ctx.fillStyle = '#d8f6ff';
  ctx.fill();
  ctx.strokeStyle = '#35a7ff';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx + 2, cy - 18);
  ctx.lineTo(cx - 4, cy);
  ctx.lineTo(cx + 2, cy + 18);
  ctx.stroke();
  ctx.restore();
}

function paintMine(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#35d8ff';
  ctx.shadowBlur = 16;
  ctx.fillStyle = 'rgba(10, 24, 40, 0.9)';
  ctx.beginPath();
  ctx.arc(cx, cy, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#35d8ff';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, 28, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(180, 240, 255, 0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#d8f6ff';
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(angle) * 36, cy + Math.sin(angle) * 36, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#35d8ff';
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function paintSpark(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#b8f6ff';
  ctx.shadowBlur = 10;
  ctx.fillStyle = 'rgba(220, 250, 255, 0.95)';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 22);
  ctx.lineTo(cx + 5, cy - 5);
  ctx.lineTo(cx + 22, cy);
  ctx.lineTo(cx + 5, cy + 5);
  ctx.lineTo(cx, cy + 22);
  ctx.lineTo(cx - 5, cy + 5);
  ctx.lineTo(cx - 22, cy);
  ctx.lineTo(cx - 5, cy - 5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function paintChest(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#ffd24a';
  ctx.shadowBlur = 14;
  const wood = ctx.createLinearGradient(cx - 32, 34, cx + 32, 78);
  wood.addColorStop(0, '#b8762e');
  wood.addColorStop(1, '#5e3214');
  ctx.fillStyle = wood;
  ctx.fillRect(cx - 32, 46, 64, 30);
  ctx.beginPath();
  ctx.moveTo(cx - 32, 46);
  ctx.quadraticCurveTo(cx - 32, 24, cx, 24);
  ctx.quadraticCurveTo(cx + 32, 24, cx + 32, 46);
  ctx.closePath();
  ctx.fillStyle = '#8a4f20';
  ctx.fill();
  ctx.strokeStyle = '#ffd24a';
  ctx.lineWidth = 3;
  ctx.strokeRect(cx - 32, 46, 64, 30);
  ctx.beginPath();
  ctx.moveTo(cx - 32, 46);
  ctx.quadraticCurveTo(cx - 32, 24, cx, 24);
  ctx.quadraticCurveTo(cx + 32, 24, cx + 32, 46);
  ctx.stroke();
  ctx.fillStyle = '#ffd24a';
  ctx.fillRect(cx - 5, 44, 10, 16);
  ctx.fillStyle = '#5e3214';
  ctx.beginPath();
  ctx.arc(cx, 52, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function paintChestGlow(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  const gradient = ctx.createRadialGradient(cx, cy, 2, cx, cy, 46);
  gradient.addColorStop(0, 'rgba(255, 240, 160, 0.9)');
  gradient.addColorStop(0.4, 'rgba(255, 200, 70, 0.45)');
  gradient.addColorStop(1, 'rgba(255, 160, 30, 0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(cx, cy, 46, 0, Math.PI * 2);
  ctx.fill();
}

function paintCrown(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.52;
  ctx.save();
  ctx.shadowColor = '#ffe58a';
  ctx.shadowBlur = 14;
  ctx.fillStyle = '#ffd24a';
  ctx.strokeStyle = '#fff2b0';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx - 32, cy + 14);
  ctx.lineTo(cx - 34, cy - 20);
  ctx.lineTo(cx - 16, cy - 2);
  ctx.lineTo(cx, cy - 28);
  ctx.lineTo(cx + 16, cy - 2);
  ctx.lineTo(cx + 34, cy - 20);
  ctx.lineTo(cx + 32, cy + 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ff4f9a';
  ctx.beginPath();
  ctx.arc(cx, cy + 2, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function paintArmor(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#8fd8ff';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 30);
  ctx.lineTo(cx + 24, cy - 18);
  ctx.lineTo(cx + 20, cy + 12);
  ctx.quadraticCurveTo(cx + 12, cy + 28, cx, cy + 34);
  ctx.quadraticCurveTo(cx - 12, cy + 28, cx - 20, cy + 12);
  ctx.lineTo(cx - 24, cy - 18);
  ctx.closePath();
  const gradient = ctx.createLinearGradient(cx, cy - 30, cx, cy + 34);
  gradient.addColorStop(0, '#e8f8ff');
  gradient.addColorStop(0.55, '#7fc8ff');
  gradient.addColorStop(1, '#1b4f8a');
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.stroke();
  ctx.restore();
}

function paintArrow(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#ffd24a';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.moveTo(cx + 34, cy);
  ctx.lineTo(cx - 24, cy - 22);
  ctx.lineTo(cx - 10, cy);
  ctx.lineTo(cx - 24, cy + 22);
  ctx.closePath();
  ctx.fillStyle = '#ffd24a';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff6cf';
  ctx.stroke();
  ctx.restore();
}

function paintOrb(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#4fe0c0';
  ctx.shadowBlur = 18;
  const gradient = ctx.createRadialGradient(cx - 8, cy - 8, 4, cx, cy, 32);
  gradient.addColorStop(0, '#ffffff');
  gradient.addColorStop(0.45, '#6ff7dc');
  gradient.addColorStop(1, '#0d7a86');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(cx, cy, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(234, 255, 252, 0.9)';
  ctx.beginPath();
  ctx.arc(cx, cy, 30, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function paintCompanion(ctx: CanvasRenderingContext2D, color: string): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 32);
  ctx.quadraticCurveTo(cx + 32, cy - 20, cx + 28, cy + 8);
  ctx.quadraticCurveTo(cx + 22, cy + 32, cx, cy + 32);
  ctx.quadraticCurveTo(cx - 22, cy + 32, cx - 28, cy + 8);
  ctx.quadraticCurveTo(cx - 32, cy - 20, cx, cy - 32);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.stroke();
  ctx.fillStyle = 'rgba(8, 12, 24, 0.85)';
  ctx.beginPath();
  ctx.arc(cx - 11, cy - 4, 6.5, 0, Math.PI * 2);
  ctx.arc(cx + 11, cy - 4, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx - 9, cy - 6, 2.4, 0, Math.PI * 2);
  ctx.arc(cx + 13, cy - 6, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function paintSnowflake(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = '#d8f6ff';
  ctx.shadowBlur = 8;
  ctx.strokeStyle = 'rgba(240, 252, 255, 0.95)';
  ctx.lineWidth = 3.2;
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i / 6) * Math.PI * 2);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -34);
    ctx.moveTo(0, -20);
    ctx.lineTo(-9, -28);
    ctx.moveTo(0, -20);
    ctx.lineTo(9, -28);
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function paintSantaHat(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#ff5a5a';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(cx - 30, 64);
  ctx.quadraticCurveTo(cx - 12, 20, cx + 8, 14);
  ctx.quadraticCurveTo(cx + 30, 8, cx + 34, 34);
  ctx.quadraticCurveTo(cx + 18, 42, cx + 6, 62);
  ctx.closePath();
  ctx.fillStyle = '#e8323e';
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.ellipse(cx - 12, 64, 32, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx + 34, 34, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function paintGift(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#ffd24a';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#e8323e';
  ctx.fillRect(cx - 28, 38, 56, 40);
  ctx.fillStyle = '#b41f2e';
  ctx.fillRect(cx - 28, 38, 56, 8);
  ctx.fillStyle = '#ffd24a';
  ctx.fillRect(cx - 6, 38, 12, 40);
  ctx.fillRect(cx - 28, 54, 56, 10);
  ctx.beginPath();
  ctx.ellipse(cx - 12, 32, 12, 8, -0.5, 0, Math.PI * 2);
  ctx.ellipse(cx + 12, 32, 12, 8, 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function paintSantaSleigh(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#ffd24a';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#b41f2e';
  ctx.beginPath();
  ctx.moveTo(cx - 34, 52);
  ctx.lineTo(cx + 22, 52);
  ctx.lineTo(cx + 30, 38);
  ctx.lineTo(cx + 38, 40);
  ctx.lineTo(cx + 32, 62);
  ctx.lineTo(cx - 30, 62);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#ffd24a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 36, 68);
  ctx.quadraticCurveTo(cx - 44, 56, cx - 28, 54);
  ctx.lineTo(cx + 34, 54);
  ctx.stroke();
  ctx.fillStyle = '#ffd24a';
  ctx.fillRect(cx - 22, 34, 16, 16);
  ctx.fillRect(cx - 4, 30, 14, 20);
  ctx.restore();
}

function paintSpringBox(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.52;
  ctx.save();
  ctx.shadowColor = '#8dffc0';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#2f9e68';
  ctx.fillRect(cx - 28, cy - 18, 56, 38);
  ctx.fillStyle = '#1f7a50';
  ctx.fillRect(cx - 28, cy + 12, 56, 8);
  ctx.fillStyle = '#ff8ec4';
  ctx.fillRect(cx - 6, cy - 18, 12, 38);
  ctx.fillRect(cx - 28, cy - 4, 56, 9);
  ctx.fillStyle = '#48c986';
  ctx.fillRect(cx - 32, cy - 24, 64, 12);
  ctx.fillStyle = '#ffd1e8';
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(angle) * 10, cy - 28 + Math.sin(angle) * 6, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffd24a';
  ctx.beginPath();
  ctx.arc(cx, cy - 28, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function paintPetal(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#ff8ec4';
  ctx.shadowBlur = 8;
  const gradient = ctx.createLinearGradient(cx - 20, cy - 24, cx + 20, cy + 24);
  gradient.addColorStop(0, '#ffd1e8');
  gradient.addColorStop(0.6, '#ff8ec4');
  gradient.addColorStop(1, '#d44a90');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 30);
  ctx.quadraticCurveTo(cx + 26, cy - 6, cx + 8, cy + 24);
  ctx.quadraticCurveTo(cx, cy + 30, cx - 8, cy + 24);
  ctx.quadraticCurveTo(cx - 26, cy - 6, cx, cy - 30);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}


function paintEquipmentIcon(
  ctx: CanvasRenderingContext2D,
  itemIndex: number,
  rarityIndex: number,
): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  const rarity = EQUIPMENT_RARITIES[rarityIndex] ?? 'common';
  const item = EQUIPMENT_ITEMS[itemIndex];
  const color = RARITY_COLORS[rarity];
  const accent = item === undefined ? '#ffffff' : item.color;
  const slotIndex = item === undefined ? 0 : item.slotIndex;
  const variant = itemIndex % 3;
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = rarity === 'legendary' ? 16 : 10;
  const outer = ctx.createLinearGradient(12, 12, 84, 84);
  outer.addColorStop(0, accent);
  outer.addColorStop(0.55, color);
  outer.addColorStop(1, shade(color, 0.45));
  ctx.fillStyle = outer;
  ctx.strokeStyle = rgba('#ffffff', 0.78);
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  if (slotIndex === 0) {
    // Оружие: клинок, направленный вправо.
    ctx.moveTo(14, cy);
    ctx.lineTo(30, cy - 9);
    ctx.lineTo(78, cy - 5);
    ctx.lineTo(86, cy);
    ctx.lineTo(78, cy + 5);
    ctx.lineTo(30, cy + 9);
    ctx.closePath();
  } else if (slotIndex === 1) {
    // Броня: щит-гексагон.
    ctx.moveTo(cx, 12);
    ctx.lineTo(80, 26);
    ctx.lineTo(74, 62);
    ctx.lineTo(cx, 86);
    ctx.lineTo(22, 62);
    ctx.lineTo(16, 26);
    ctx.closePath();
  } else if (slotIndex === 2) {
    // Хвостовой реактор: сопло с лопатками.
    ctx.moveTo(22, cy - 18);
    ctx.lineTo(54, cy - 22);
    ctx.lineTo(82, cy - 12);
    ctx.lineTo(82, cy + 12);
    ctx.lineTo(54, cy + 22);
    ctx.lineTo(22, cy + 18);
    ctx.closePath();
  } else {
    // Квантовое ядро: гексагон.
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i - Math.PI / 2;
      const px = cx + Math.cos(angle) * 34;
      const py = cy + Math.sin(angle) * 34;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.stroke();
  // Внутренний рисунок: различает предметы внутри слота.
  ctx.beginPath();
  if (slotIndex === 0) {
    if (variant === 0) {
      ctx.moveTo(42, cy - 4);
      ctx.lineTo(70, cy);
      ctx.lineTo(42, cy + 4);
    } else if (variant === 1) {
      ctx.moveTo(46, cy);
      ctx.lineTo(58, cy - 8);
      ctx.lineTo(58, cy + 8);
    } else {
      ctx.moveTo(40, cy);
      ctx.lineTo(52, cy - 6);
      ctx.lineTo(64, cy);
      ctx.lineTo(76, cy);
    }
    ctx.closePath();
  } else if (slotIndex === 1) {
    if (variant === 0) {
      ctx.moveTo(cx, 26);
      ctx.lineTo(cx + 16, cy + 4);
      ctx.lineTo(cx, 72);
      ctx.lineTo(cx - 16, cy + 4);
    } else if (variant === 1) {
      ctx.moveTo(cx - 16, cy - 8);
      ctx.lineTo(cx + 16, cy - 8);
      ctx.lineTo(cx + 16, cy + 10);
      ctx.lineTo(cx - 16, cy + 10);
    } else {
      ctx.moveTo(cx, 24);
      ctx.lineTo(cx + 14, 52);
      ctx.lineTo(cx, 74);
      ctx.lineTo(cx - 14, 52);
    }
    ctx.closePath();
  } else if (slotIndex === 2) {
    if (variant === 0) {
      ctx.moveTo(40, cy);
      ctx.lineTo(70, cy - 10);
      ctx.lineTo(70, cy + 10);
    } else if (variant === 1) {
      ctx.moveTo(44, cy - 8);
      ctx.lineTo(64, cy - 8);
      ctx.lineTo(64, cy + 8);
      ctx.lineTo(44, cy + 8);
    } else {
      ctx.moveTo(38, cy);
      ctx.lineTo(50, cy - 7);
      ctx.lineTo(62, cy);
      ctx.lineTo(50, cy + 7);
    }
    ctx.closePath();
  } else {
    if (variant === 0) {
      ctx.moveTo(cx, cy - 16);
      ctx.lineTo(cx + 15, cy);
      ctx.lineTo(cx, cy + 16);
      ctx.lineTo(cx - 15, cy);
    } else if (variant === 1) {
      ctx.moveTo(cx, cy - 14);
      ctx.lineTo(cx + 12, cy + 10);
      ctx.lineTo(cx - 12, cy + 10);
    } else {
      ctx.moveTo(cx - 12, cy);
      ctx.lineTo(cx, cy - 12);
      ctx.lineTo(cx + 12, cy);
      ctx.lineTo(cx, cy + 12);
    }
    ctx.closePath();
  }
  ctx.fillStyle = rgba('#ffffff', 0.55);
  ctx.fill();
  ctx.strokeStyle = rgba('#ffffff', 0.4);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  if (rarity === 'legendary') {
    // Золотая корона реликвии: три луча над иконкой.
    ctx.beginPath();
    for (let i = -1; i <= 1; i++) {
      const x = cx + i * 16;
      ctx.moveTo(x, 12);
      ctx.lineTo(x + 4, 4);
      ctx.lineTo(x - 4, 4);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffe58a';
    ctx.fill();
  }
  ctx.restore();
}

function paintBlade(ctx: CanvasRenderingContext2D): void {
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#ffc83d';
  ctx.shadowBlur = 18;
  const beam = ctx.createLinearGradient(6, cy, 94, cy);
  beam.addColorStop(0, 'rgba(255, 232, 150, 0.55)');
  beam.addColorStop(0.35, 'rgba(255, 200, 61, 0.95)');
  beam.addColorStop(0.75, 'rgba(255, 255, 255, 1)');
  beam.addColorStop(1, 'rgba(255, 200, 61, 0.25)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(4, cy - 12);
  ctx.lineTo(64, cy - 16);
  ctx.lineTo(94, cy);
  ctx.lineTo(64, cy + 16);
  ctx.lineTo(4, cy + 12);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.beginPath();
  ctx.moveTo(12, cy - 4);
  ctx.lineTo(74, cy - 4);
  ctx.lineTo(90, cy);
  ctx.lineTo(74, cy + 4);
  ctx.lineTo(12, cy + 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#35d8ff';
  ctx.fillRect(0, cy - 14, 8, 28);
  ctx.restore();
}

function paintWave(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  const ring = ctx.createRadialGradient(cx, cy, 22, cx, cy, 44);
  ring.addColorStop(0, 'rgba(53, 216, 255, 0)');
  ring.addColorStop(0.62, 'rgba(53, 216, 255, 0.18)');
  ring.addColorStop(0.8, 'rgba(255, 232, 150, 0.92)');
  ring.addColorStop(1, 'rgba(255, 200, 61, 0)');
  ctx.fillStyle = ring;
  circle(ctx, cx, cy, 45);
  ctx.fill();
  ctx.restore();
}

function paintMiniMine(ctx: CanvasRenderingContext2D): void {
  const cx = ATLAS_CELL * 0.5;
  const cy = ATLAS_CELL * 0.5;
  ctx.save();
  ctx.shadowColor = '#ff8a3d';
  ctx.shadowBlur = 14;
  ctx.fillStyle = '#ff8a3d';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (Math.PI / 4) * i;
    const reach = i % 2 === 0 ? 30 : 18;
    const px = cx + Math.cos(angle) * reach;
    const py = cy + Math.sin(angle) * reach;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff3b0';
  circle(ctx, cx, cy, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.lineWidth = 2;
  circle(ctx, cx, cy, 14);
  ctx.stroke();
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
  bosses: BossSprites[] = [];
  effects: EffectSprites = {
    beam: emptySprite(),
    puddle: emptySprite(),
    projectile: emptySprite(),
    mine: emptySprite(),
    spark: emptySprite(),
    chest: emptySprite(),
    chestGlow: emptySprite(),
    crown: emptySprite(),
    armor: emptySprite(),
    arrow: emptySprite(),
    orb: emptySprite(),
    blade: emptySprite(),
    wave: emptySprite(),
    miniMine: emptySprite(),
  };
  companions: AtlasSprite[] = [];
  /** Этап 7В: 48 спрайтов предметов (itemIndex × 4 + rarityIndex). */
  equipment: AtlasSprite[] = [];
  seasonal: SeasonalSprites = {
    snowflake: emptySprite(),
    santaHat: emptySprite(),
    gift: emptySprite(),
    santaSleigh: emptySprite(),
    petal: emptySprite(),
    springBox: emptySprite(),
  };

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
    const total = TOTAL_SPRITES;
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
    this.bosses = [];
    this.companions = [];
    this.equipment = [];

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
      this.paint((current) => paintSkinAccent(current, skin.palette.pattern, skin.palette.accent));
      const accent = this.lastSprite();
      this.paint((current) => paintEye(current, skin.palette.eye));
      const eye = this.lastSprite();
      this.skins.push({ body, glow, accent, eye });
    }

    for (const descriptor of BOSS_VISUALS) {
      const body: AtlasSprite[] = [];
      for (let index = 0; index < descriptor.body.length; index++) {
        const color = descriptor.body[index] as string;
        const rim = shade(color, 0.42);
        this.paint((current) => paintBody(current, color, rim));
        body.push(this.lastSprite());
      }
      this.paint((current) => paintGlow(current, descriptor.glow));
      const glow = this.lastSprite();
      this.paint((current) => paintEye(current, descriptor.eye));
      const eye = this.lastSprite();
      this.paint((current) => paintBossDetail(current, descriptor));
      const detail = this.lastSprite();
      this.bosses.push({ body, glow, eye, detail });
    }

    this.paint(paintBeam);
    const beam = this.lastSprite();
    this.paint(paintPuddle);
    const puddle = this.lastSprite();
    this.paint(paintIceProjectile);
    const projectile = this.lastSprite();
    this.paint(paintMine);
    const mine = this.lastSprite();
    this.paint(paintSpark);
    const spark = this.lastSprite();
    this.paint(paintChest);
    const chest = this.lastSprite();
    this.paint(paintChestGlow);
    const chestGlow = this.lastSprite();
    this.paint(paintCrown);
    const crown = this.lastSprite();
    this.paint(paintArmor);
    const armor = this.lastSprite();
    this.paint(paintArrow);
    const arrow = this.lastSprite();
    this.paint(paintOrb);
    const orb = this.lastSprite();
    this.paint(paintBlade);
    const blade = this.lastSprite();
    this.paint(paintWave);
    const wave = this.lastSprite();
    this.paint(paintMiniMine);
    const miniMine = this.lastSprite();
    this.effects = {
      beam,
      puddle,
      projectile,
      mine,
      spark,
      chest,
      chestGlow,
      crown,
      armor,
      arrow,
      orb,
      blade,
      wave,
      miniMine,
    };

    for (let itemIndex = 0; itemIndex < EQUIPMENT_ITEMS.length; itemIndex++) {
      for (let rarityIndex = 0; rarityIndex < EQUIPMENT_RARITIES.length; rarityIndex++) {
        const item = itemIndex;
        const rarity = rarityIndex;
        this.paint((current) => paintEquipmentIcon(current, item, rarity));
        this.equipment.push(this.lastSprite());
      }
    }

    for (const companion of COMPANION_DEFINITIONS) {
      this.paint((current) => paintCompanion(current, companion.color));
      this.companions.push(this.lastSprite());
    }

    this.paint(paintSnowflake);
    const snowflake = this.lastSprite();
    this.paint(paintSantaHat);
    const santaHat = this.lastSprite();
    this.paint(paintGift);
    const gift = this.lastSprite();
    this.paint(paintSantaSleigh);
    const santaSleigh = this.lastSprite();
    this.paint(paintPetal);
    const petal = this.lastSprite();
    this.paint(paintSpringBox);
    const springBox = this.lastSprite();
    this.seasonal = { snowflake, santaHat, gift, santaSleigh, petal, springBox };

    if (this.cursor > rows * ATLAS_COLUMNS) {
      throw new Error(`SpriteAtlas: переполнение сетки (${this.cursor} > ${rows * ATLAS_COLUMNS})`);
    }
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
  }

  get skinCount(): number {
    return SKINS.length;
  }

  get spriteCount(): number {
    return this.cursor;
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
