/**
 * Камера арены: слежение за головой со сглаживанием, zoom-out по длине змеи
 * и временный режим «Орлиный глаз». Чистая математика без DOM.
 */
import { clamp } from '../core/math';

export const BASE_ZOOM = 1;
export const MIN_ZOOM = 0.55;
export const MAX_ZOOM = 1;
export const EAGLE_EYE_ZOOM_FACTOR = 0.6;
export const MIN_EAGLE_ZOOM = 0.32;
export const CAMERA_START_LENGTH = 240;
export const CAMERA_ZOOM_EXPONENT = 0.28;
export const FOLLOW_RATE = 7;
export const ZOOM_RATE = 4.5;

export interface CameraPoint {
  x: number;
  y: number;
}

export interface CameraBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  viewportWidth = 1;
  viewportHeight = 1;

  private targetX = 0;
  private targetY = 0;
  private targetZoom = 1;

  setViewport(width: number, height: number): void {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new RangeError(
        `Camera.setViewport: ширина и высота должны быть > 0, получено ${width}x${height}`,
      );
    }
    this.viewportWidth = width;
    this.viewportHeight = height;
  }

  snapTo(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.x = x;
    this.y = y;
    this.targetX = x;
    this.targetY = y;
  }

  /** Целевой zoom по длине змеи: короткая — 1.0, длинная — до MIN_ZOOM. */
  zoomForLength(length: number): number {
    const safe = Number.isFinite(length) && length > 0 ? length : CAMERA_START_LENGTH;
    const ratio = CAMERA_START_LENGTH / Math.max(safe, CAMERA_START_LENGTH);
    return clamp(BASE_ZOOM * Math.pow(ratio, CAMERA_ZOOM_EXPONENT), MIN_ZOOM, MAX_ZOOM);
  }

  update(dt: number, targetX: number, targetY: number, length: number, eagleEye = false): void {
    if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) return;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    this.targetX = targetX;
    this.targetY = targetY;
    const base = this.zoomForLength(length);
    this.targetZoom = eagleEye ? Math.max(MIN_EAGLE_ZOOM, base * EAGLE_EYE_ZOOM_FACTOR) : base;

    const shift = 1 - Math.exp(-FOLLOW_RATE * step);
    this.x += (this.targetX - this.x) * shift;
    this.y += (this.targetY - this.y) * shift;
    const zoomShift = 1 - Math.exp(-ZOOM_RATE * step);
    this.zoom += (this.targetZoom - this.zoom) * zoomShift;
    if (step === 0) {
      this.x = this.targetX;
      this.y = this.targetY;
      this.zoom = this.targetZoom;
    }
    this.zoom = clamp(this.zoom, MIN_EAGLE_ZOOM, MAX_ZOOM);
  }

  worldToScreen(x: number, y: number, out: CameraPoint): void {
    out.x = (x - this.x) * this.zoom + this.viewportWidth * 0.5;
    out.y = (y - this.y) * this.zoom + this.viewportHeight * 0.5;
  }

  screenToWorld(x: number, y: number, out: CameraPoint): void {
    out.x = (x - this.viewportWidth * 0.5) / this.zoom + this.x;
    out.y = (y - this.viewportHeight * 0.5) / this.zoom + this.y;
  }

  /** Видимый world-AABB (без отступов). */
  getVisibleBounds(out: CameraBounds): void {
    const halfW = this.viewportWidth / (2 * this.zoom);
    const halfH = this.viewportHeight / (2 * this.zoom);
    out.minX = this.x - halfW;
    out.minY = this.y - halfH;
    out.maxX = this.x + halfW;
    out.maxY = this.y + halfH;
  }
}
