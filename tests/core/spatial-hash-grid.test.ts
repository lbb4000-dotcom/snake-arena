import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { SpatialHashGrid } from '../../src/core/spatial-hash-grid';

function bruteCircle(
  points: ReadonlyArray<{ id: number; x: number; y: number }>,
  x: number,
  y: number,
  radius: number,
): number[] {
  const r2 = radius * radius;
  const result: number[] = [];
  for (const p of points) {
    const dx = p.x - x;
    const dy = p.y - y;
    if (dx * dx + dy * dy <= r2) result.push(p.id);
  }
  return result.sort((a, b) => a - b);
}

function readOut(out: Int32Array, n: number): number[] {
  const result: number[] = [];
  for (let i = 0; i < n; i++) result.push(out[i] as number);
  return result.sort((a, b) => a - b);
}

describe('SpatialHashGrid: вставка, поиск и удаление', () => {
  it('queryCircle совпадает с brute-force на 700 случайных точках', () => {
    const rng = new Rng(4242);
    const points: Array<{ id: number; x: number; y: number }> = [];
    const grid = new SpatialHashGrid(128, 4096);
    for (let i = 0; i < 700; i++) {
      const x = rng.range(-4000, 4000);
      const y = rng.range(-4000, 4000);
      points.push({ id: i, x, y });
      grid.insert(i, x, y);
    }
    expect(grid.size).toBe(700);
    const out = new Int32Array(4096);
    for (let q = 0; q < 25; q++) {
      const x = rng.range(-4200, 4200);
      const y = rng.range(-4200, 4200);
      const radius = rng.range(0, 1600);
      const n = grid.queryCircle(x, y, radius, out);
      expect(readOut(out, n)).toEqual(bruteCircle(points, x, y, radius));
      const ids = readOut(out, n);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('queryAABB совпадает с brute-force и включает границы', () => {
    const rng = new Rng(808);
    const points: Array<{ id: number; x: number; y: number }> = [];
    const grid = new SpatialHashGrid(64, 4096);
    for (let i = 0; i < 700; i++) {
      const x = rng.range(-2000, 2000);
      const y = rng.range(-2000, 2000);
      points.push({ id: i, x, y });
      grid.insert(i, x, y);
    }
    const out = new Int32Array(4096);
    for (let q = 0; q < 20; q++) {
      const minX = rng.range(-2200, 1800);
      const minY = rng.range(-2200, 1800);
      const maxX = minX + rng.range(0, 900);
      const maxY = minY + rng.range(0, 900);
      const n = grid.queryAABB(minX, minY, maxX, maxY, out);
      const expected = points
        .filter((p) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY)
        .map((p) => p.id)
        .sort((a, b) => a - b);
      expect(readOut(out, n)).toEqual(expected);
    }
  });

  it('точки на границах ячеек находятся без дубликатов', () => {
    const grid = new SpatialHashGrid(128, 16);
    grid.insert(1, 128, 0);
    grid.insert(2, 127.999, 0);
    grid.insert(3, 128.001, 0);
    grid.insert(4, 0, 128);
    grid.insert(5, 0, -128);
    const out = new Int32Array(16);
    const n = grid.queryCircle(128, 0, 0.002, out);
    expect(readOut(out, n)).toEqual([1, 2, 3]);
    const m = grid.queryAABB(0, 0, 129, 128, out);
    expect(readOut(out, m)).toEqual([1, 2, 3, 4]);
  });

  it('отрицательные координаты обрабатываются корректно', () => {
    const grid = new SpatialHashGrid(50, 32);
    grid.insert(10, -0.5, -0.5);
    grid.insert(11, -50, -50);
    grid.insert(12, -50.5, -49.5);
    grid.insert(13, -1000, -1000);
    const out = new Int32Array(32);
    expect(readOut(out, grid.queryCircle(-50, -50, 1, out))).toEqual([11, 12]);
    expect(readOut(out, grid.queryCircle(-1000, -1000, 0, out))).toEqual([13]);
    expect(readOut(out, grid.queryAABB(-60, -60, 0, 0, out))).toEqual([10, 11, 12]);
  });

  it('radius 0 возвращает только точное совпадение', () => {
    const grid = new SpatialHashGrid(32, 8);
    grid.insert(1, 10, 10);
    grid.insert(2, 10.0001, 10);
    const out = new Int32Array(8);
    expect(readOut(out, grid.queryCircle(10, 10, 0, out))).toEqual([1]);
  });

  it('большой radius покрывает всю сетку', () => {
    const grid = new SpatialHashGrid(128, 4096);
    for (let i = 0; i < 700; i++) {
      grid.insert(i, (i % 40) * 200 - 4000, Math.floor(i / 40) * 200 - 2000);
    }
    const out = new Int32Array(4096);
    const n = grid.queryCircle(0, 0, 100000, out);
    expect(n).toBe(700);
    expect(new Set(readOut(out, n)).size).toBe(700);
  });

  it('remove уменьшает size и убирает точку из результатов', () => {
    const grid = new SpatialHashGrid(64, 16);
    grid.insert(1, 0, 0);
    grid.insert(2, 10, 0);
    grid.insert(3, 20, 0);
    expect(grid.size).toBe(3);
    const out = new Int32Array(16);
    grid.remove(2);
    expect(grid.size).toBe(2);
    expect(readOut(out, grid.queryCircle(10, 0, 15, out))).toEqual([1, 3]);
    grid.remove(2);
    expect(grid.size).toBe(2);
    grid.remove(1);
    grid.remove(3);
    expect(grid.size).toBe(0);
    expect(grid.queryCircle(10, 10, 100, out)).toBe(0);
  });

  it('повторная вставка id обновляет позицию без дубликата', () => {
    const grid = new SpatialHashGrid(32, 8);
    grid.insert(7, 0, 0);
    grid.insert(7, 500, 500);
    expect(grid.size).toBe(1);
    const out = new Int32Array(8);
    expect(grid.queryCircle(0, 0, 10, out)).toBe(0);
    expect(readOut(out, grid.queryCircle(500, 500, 1, out))).toEqual([7]);
  });

  it('переиспользование out не даёт мусора после clear', () => {
    const grid = new SpatialHashGrid(32, 8);
    grid.insert(1, 0, 0);
    grid.insert(2, 5, 5);
    const out = new Int32Array(8);
    out.fill(999);
    expect(grid.queryCircle(0, 0, 10, out)).toBe(2);
    grid.clear();
    expect(grid.size).toBe(0);
    expect(grid.queryCircle(0, 0, 10, out)).toBe(0);
    expect(grid.queryAABB(-10, -10, 10, 10, out)).toBe(0);
  });

  it('маленький out ограничивает число записанных id', () => {
    const grid = new SpatialHashGrid(64, 16);
    for (let i = 0; i < 5; i++) grid.insert(i, i * 2, 0);
    const out = new Int32Array(3);
    const n = grid.queryCircle(0, 0, 100, out);
    expect(n).toBe(3);
    expect(new Set(readOut(out, n)).size).toBe(3);
  });

  it('переполнение maxItems бросает RangeError', () => {
    const grid = new SpatialHashGrid(16, 2);
    grid.insert(1, 0, 0);
    grid.insert(2, 1, 0);
    expect(() => grid.insert(3, 2, 0)).toThrow(RangeError);
  });

  it('стресс перемещений и удалений совпадает с brute-force', () => {
    const rng = new Rng(31337);
    const grid = new SpatialHashGrid(96, 512);
    const points: Array<{ id: number; x: number; y: number; active: boolean }> = [];
    for (let i = 0; i < 300; i++) {
      const x = rng.range(-1200, 1200);
      const y = rng.range(-1200, 1200);
      points.push({ id: i, x, y, active: true });
      grid.insert(i, x, y);
    }
    const out = new Int32Array(1024);
    for (let round = 0; round < 150; round++) {
      const victim = rng.int(0, 299);
      const point = points[victim] as { id: number; x: number; y: number; active: boolean };
      if (point.active) {
        grid.remove(victim);
        point.active = false;
      }
      const x = rng.range(-1500, 1500);
      const y = rng.range(-1500, 1500);
      point.x = x;
      point.y = y;
      point.active = true;
      grid.insert(victim, x, y);

      const qx = rng.range(-1400, 1400);
      const qy = rng.range(-1400, 1400);
      const qr = rng.range(0, 700);
      const n = grid.queryCircle(qx, qy, qr, out);
      const expected = points
        .filter((p) => p.active)
        .filter((p) => {
          const dx = p.x - qx;
          const dy = p.y - qy;
          return dx * dx + dy * dy <= qr * qr;
        })
        .map((p) => p.id)
        .sort((a, b) => a - b);
      expect(readOut(out, n)).toEqual(expected);
    }
  });

  it('некорректные параметры конструктора отклоняются', () => {
    expect(() => new SpatialHashGrid(0, 10)).toThrow(RangeError);
    expect(() => new SpatialHashGrid(16, 0)).toThrow(RangeError);
    expect(() => new SpatialHashGrid(16, 2.5)).toThrow(RangeError);
    const grid = new SpatialHashGrid();
    expect(grid.cellSize).toBe(128);
    expect(grid.maxItems).toBe(4096);
  });
});
