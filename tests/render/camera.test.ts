import { describe, expect, it } from 'vitest';
import {
  BASE_ZOOM,
  Camera,
  EAGLE_EYE_ZOOM_FACTOR,
  MIN_ZOOM,
} from '../../src/render/camera';
import type { CameraBounds, CameraPoint } from '../../src/render/camera';

function settle(camera: Camera, x: number, y: number, length: number, eagle = false): void {
  for (let i = 0; i < 300; i++) camera.update(1 / 60, x, y, length, eagle);
}

describe('Камера', () => {
  it('зум уменьшается с длиной змеи и ограничен MIN_ZOOM', () => {
    const camera = new Camera();
    expect(camera.zoomForLength(0)).toBe(BASE_ZOOM);
    expect(camera.zoomForLength(240)).toBe(BASE_ZOOM);
    const medium = camera.zoomForLength(900);
    const long = camera.zoomForLength(5000);
    expect(medium).toBeLessThan(BASE_ZOOM);
    expect(medium).toBeGreaterThan(long);
    expect(long).toBe(MIN_ZOOM);
  });

  it('плавно следует за целью и не телепортируется за один кадр', () => {
    const camera = new Camera();
    camera.setViewport(800, 600);
    camera.snapTo(0, 0);
    camera.update(1 / 60, 100, 50, 240);
    expect(camera.x).toBeGreaterThan(0);
    expect(camera.x).toBeLessThan(100);
    expect(camera.y).toBeGreaterThan(0);
    expect(camera.y).toBeLessThan(50);
    settle(camera, 100, 50, 240);
    expect(camera.x).toBeCloseTo(100, 1);
    expect(camera.y).toBeCloseTo(50, 1);
    expect(camera.zoom).toBeCloseTo(BASE_ZOOM, 3);
  });

  it('Орлиный глаз временно отдаляет камеру', () => {
    const camera = new Camera();
    camera.setViewport(1280, 800);
    settle(camera, 0, 0, 240, false);
    const base = camera.zoom;
    settle(camera, 0, 0, 240, true);
    expect(camera.zoom).toBeLessThan(base);
    expect(camera.zoom).toBeCloseTo(base * EAGLE_EYE_ZOOM_FACTOR, 2);
    settle(camera, 0, 0, 240, false);
    expect(camera.zoom).toBeCloseTo(base, 2);
  });

  it('world↔screen — обратимые преобразования', () => {
    const camera = new Camera();
    camera.setViewport(1000, 700);
    camera.snapTo(120, -80);
    for (let i = 0; i < 100; i++) camera.update(1 / 60, 120, -80, 700);
    const screen: CameraPoint = { x: 0, y: 0 };
    const world: CameraPoint = { x: 0, y: 0 };
    camera.worldToScreen(180, -40, screen);
    camera.screenToWorld(screen.x, screen.y, world);
    expect(world.x).toBeCloseTo(180, 5);
    expect(world.y).toBeCloseTo(-40, 5);
  });

  it('видимый AABB соответствует viewport/zoom', () => {
    const camera = new Camera();
    camera.setViewport(800, 600);
    camera.snapTo(10, 20);
    camera.zoom = 1;
    const bounds: CameraBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    camera.getVisibleBounds(bounds);
    expect(bounds.minX).toBeCloseTo(-390, 5);
    expect(bounds.maxX).toBeCloseTo(410, 5);
    expect(bounds.minY).toBeCloseTo(-280, 5);
    expect(bounds.maxY).toBeCloseTo(320, 5);
  });

  it('валидирует viewport', () => {
    const camera = new Camera();
    expect(() => camera.setViewport(0, 600)).toThrow(RangeError);
    expect(() => camera.setViewport(800, Number.NaN)).toThrow(RangeError);
  });
});
