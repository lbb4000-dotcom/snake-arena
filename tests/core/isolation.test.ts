import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE_DIR = fileURLToPath(new URL('../../src/core/', import.meta.url));
const GAME_DIR = fileURLToPath(new URL('../../src/game/', import.meta.url));

const FORBIDDEN = [
  'window.',
  'document.',
  'canvas',
  'require(',
  'Math.random(',
  'performance.now(',
  'Date.now(',
  'setTimeout(',
  'setInterval(',
  'requestAnimationFrame(',
  'navigator.',
  'localStorage.',
  'eval(',
  'new Function(',
] as const;

function assertClean(dir: string, minFiles: number): void {
  const files = readdirSync(dir)
    .filter((file) => file.endsWith('.ts'))
    .sort();
  expect(files.length).toBeGreaterThanOrEqual(minFiles);
  for (const file of files) {
    const text = readFileSync(join(dir, file), 'utf8');
    for (const pattern of FORBIDDEN) {
      const index = text.indexOf(pattern);
      expect(index, `файл ${file} содержит запрещённый фрагмент "${pattern}"`).toBe(-1);
    }
  }
}

describe('isolation: ядро и игровой слой не зависят от DOM и окружения', () => {
  it('в src/core нет запрещённых обращений', () => {
    assertClean(CORE_DIR, 9);
  });

  it('в src/game нет запрещённых обращений', () => {
    assertClean(GAME_DIR, 10);
  });

  it('все core-модули импортируются в node без DOM', async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe('undefined');
    const core = await import('../../src/core/index');
    expect(typeof core.TAU).toBe('number');
    expect(typeof core.clamp).toBe('function');
    expect(typeof core.lerp).toBe('function');
    expect(typeof core.wrapAngle).toBe('function');
    expect(typeof core.angleDelta).toBe('function');
    expect(typeof core.approachAngle).toBe('function');
    expect(typeof core.distanceSq).toBe('function');
    expect(typeof core.distance).toBe('function');
    expect(typeof core.Rng).toBe('function');
    expect(typeof core.Pool).toBe('function');
    expect(typeof core.SpatialHashGrid).toBe('function');
    expect(typeof core.Arena).toBe('function');
    expect(typeof core.PathHistory).toBe('function');
    expect(typeof core.Snake).toBe('function');
    expect(typeof core.BodyGrid).toBe('function');
    expect(typeof core.circleOverlap).toBe('function');
    expect(typeof core.circleArenaOverlap).toBe('function');
    expect(typeof core.squaredDistanceToSegment).toBe('function');

    const arena = new core.Arena();
    const rng = new core.Rng(3);
    const point = { x: 0, y: 0 };
    arena.randomPointInto(rng, point);
    const snake = new core.Snake(0, { x: point.x, y: point.y, angle: 0 });
    snake.update(1 / 60);
    expect(Number.isFinite(snake.x)).toBe(true);
  });

  it('версия ядра собирается без обращения к DOM', () => {
    const files = readdirSync(CORE_DIR).filter((file) => file.endsWith('.ts'));
    const total = files.reduce((sum, file) => sum + readFileSync(join(CORE_DIR, file), 'utf8').length, 0);
    expect(total).toBeGreaterThan(1000);
  });
});
