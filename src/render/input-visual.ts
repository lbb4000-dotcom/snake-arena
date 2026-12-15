/**
 * Экранные примитивы ввода этапа 5Б: база/стик активного джойстика и
 * индикатор тапа «тык и полёт» (~0.35 с). Только простые примитивы, без
 * аллокаций и динамических строк в кадре; вызывается после HUD.
 */
import {
  JOYSTICK_RADIUS,
  type InputVisualSource,
} from '../input/pointer-router';

const TAU = Math.PI * 2;
const KNOB_RADIUS = 22;
const INDICATOR_BASE_RADIUS = 16;
const INDICATOR_GROW = 24;
const INDICATOR_ARROW = 46;

export function drawInputVisuals(
  ctx: CanvasRenderingContext2D,
  source: InputVisualSource,
  pixelScale: number,
): void {
  const joy = source.joystick;
  const tap = source.followIndicator;
  if (!joy.active && !tap.active) return;

  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  if (joy.active) {
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = '#35d8ff';
    ctx.beginPath();
    ctx.arc(joy.originX, joy.originY, JOYSTICK_RADIUS, 0, TAU);
    ctx.fill();

    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = '#35d8ff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(joy.originX, joy.originY, JOYSTICK_RADIUS, 0, TAU);
    ctx.stroke();

    if (joy.strength > 0) {
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#9fe7ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(joy.originX, joy.originY);
      ctx.lineTo(joy.knobX, joy.knobY);
      ctx.stroke();
    }

    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#9fe7ff';
    ctx.beginPath();
    ctx.arc(joy.knobX, joy.knobY, KNOB_RADIUS, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#eafcff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(joy.knobX, joy.knobY, KNOB_RADIUS, 0, TAU);
    ctx.stroke();
  }

  if (tap.active) {
    const progress = Math.max(0, Math.min(1, tap.progress));
    const radius = INDICATOR_BASE_RADIUS + (1 - progress) * INDICATOR_GROW;
    ctx.globalAlpha = 0.25 + progress * 0.65;
    ctx.strokeStyle = '#35d8ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(tap.x, tap.y, radius, 0, TAU);
    ctx.stroke();

    const cos = Math.cos(tap.angle);
    const sin = Math.sin(tap.angle);
    const endX = tap.x + cos * INDICATOR_ARROW;
    const endY = tap.y + sin * INDICATOR_ARROW;
    ctx.strokeStyle = '#eafcff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(tap.x, tap.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(endX, endY);
    ctx.lineTo(endX - cos * 14 - sin * 9, endY - sin * 14 + cos * 9);
    ctx.moveTo(endX, endY);
    ctx.lineTo(endX - cos * 14 + sin * 9, endY - sin * 14 - cos * 9);
    ctx.stroke();

    ctx.globalAlpha = 0.95;
    ctx.fillStyle = '#eafcff';
    ctx.beginPath();
    ctx.arc(tap.x, tap.y, 5, 0, TAU);
    ctx.fill();
  }

  ctx.globalAlpha = 1;
}
