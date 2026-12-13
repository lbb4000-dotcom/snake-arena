import { describe, expect, it } from 'vitest';
import { PathHistory } from '../../src/core/path-history';

describe('PathHistory: кольцевая история пути', () => {
  it('чистая история: count и length растут по шагам', () => {
    const path = new PathHistory();
    expect(path.maxPoints).toBe(4096);
    expect(path.minDistance).toBe(2);
    path.clear(0, 0);
    expect(path.count).toBe(1);
    expect(path.length).toBe(0);

    path.push(10, 0);
    path.push(20, 0);
    path.push(30, 0);
    expect(path.count).toBe(4);
    expect(path.length).toBeCloseTo(30, 6);
  });

  it('getPoint отдаёт точки от старой к новой', () => {
    const path = new PathHistory();
    path.clear(0, 0);
    path.push(5, 0);
    path.push(12, 0);
    const out = { x: 0, y: 0 };
    expect(path.getPoint(0, out)).toBe(true);
    expect(out.x).toBeCloseTo(0, 6);
    expect(path.getPoint(1, out)).toBe(true);
    expect(out.x).toBeCloseTo(5, 6);
    expect(path.getPoint(2, out)).toBe(true);
    expect(out.x).toBeCloseTo(12, 6);
    expect(path.getPoint(3, out)).toBe(false);
    expect(path.getPoint(-1, out)).toBe(false);
  });

  it('pointAt(0) возвращает голову, pointAt(length) — самый старый конец', () => {
    const path = new PathHistory();
    path.clear(0, 0);
    path.push(100, 0);
    const out = { x: 0, y: 0 };
    expect(path.pointAt(0, out)).toBe(true);
    expect(out.x).toBeCloseTo(100, 6);
    expect(path.pointAt(100, out)).toBe(true);
    expect(out.x).toBeCloseTo(0, 6);
    expect(path.pointAt(25, out)).toBe(true);
    expect(out.x).toBeCloseTo(75, 6);
  });

  it('pointAt интерполирует внутри сегмента с точностью 1e-3', () => {
    const path = new PathHistory(64, 2);
    path.clear(0, 0);
    path.push(30, 0);
    path.push(60, 0);
    const out = { x: 0, y: 0 };
    expect(path.pointAt(15, out)).toBe(true);
    expect(out.x).toBeCloseTo(45, 3);
    expect(out.y).toBeCloseTo(0, 3);
    expect(path.pointAt(10, out)).toBe(true);
    expect(out.x).toBeCloseTo(50, 3);
    expect(path.pointAt(55, out)).toBe(true);
    expect(out.x).toBeCloseTo(5, 3);
  });

  it('pointAt интерполирует по диагонали', () => {
    const path = new PathHistory(64, 2);
    path.clear(0, 0);
    path.push(30, 40);
    const out = { x: 0, y: 0 };
    expect(path.pointAt(25, out)).toBe(true);
    expect(out.x).toBeCloseTo(15, 3);
    expect(out.y).toBeCloseTo(20, 3);
  });

  it('pointAt за пределами истории возвращает false', () => {
    const path = new PathHistory();
    path.clear(0, 0);
    path.push(10, 0);
    const out = { x: 0, y: 0 };
    expect(path.pointAt(10.0001, out)).toBe(false);
    expect(path.pointAt(11, out)).toBe(false);
    expect(path.pointAt(-0.001, out)).toBe(false);
  });

  it('push игнорирует сдвиг меньше minDistance', () => {
    const path = new PathHistory(64, 2);
    path.clear(0, 0);
    path.push(1.999, 0);
    expect(path.count).toBe(1);
    expect(path.length).toBe(0);
    path.push(2, 0);
    expect(path.count).toBe(2);
    expect(path.length).toBeCloseTo(2, 6);
  });

  it('переполнение кольца сохраняет длину без дрейфа', () => {
    const maxPoints = 8;
    const step = 3;
    const path = new PathHistory(maxPoints, 2);
    path.clear(0, 0);
    for (let i = 1; i <= 100; i++) path.push(i * step, 0);
    expect(path.count).toBe(maxPoints);
    expect(path.length).toBeCloseTo((maxPoints - 1) * step, 6);

    for (let i = 101; i <= 2000; i++) path.push(i * step, 0);
    expect(path.count).toBe(maxPoints);
    expect(path.length).toBeCloseTo((maxPoints - 1) * step, 6);

    const out = { x: 0, y: 0 };
    expect(path.getPoint(0, out)).toBe(true);
    expect(out.x).toBeCloseTo((2000 - maxPoints + 1) * step, 4);
    expect(path.getPoint(maxPoints - 1, out)).toBe(true);
    expect(out.x).toBeCloseTo(2000 * step, 3);
    expect(path.pointAt((maxPoints - 1) * step, out)).toBe(true);
    expect(out.x).toBeCloseTo((2000 - maxPoints + 1) * step, 3);
  });

  it('длина растёт ровно на длину шага', () => {
    const path = new PathHistory(32, 1);
    path.clear(0, 0);
    for (let i = 0; i < 20; i++) path.push((i + 1) * 2.5, 0);
    expect(path.length).toBeCloseTo(50, 9);
  });

  it('clear сбрасывает историю на новую точку', () => {
    const path = new PathHistory(16, 2);
    path.clear(0, 0);
    path.push(50, 50);
    path.clear(500, -500);
    expect(path.count).toBe(1);
    expect(path.length).toBe(0);
    const out = { x: 0, y: 0 };
    expect(path.pointAt(0, out)).toBe(true);
    expect(out.x).toBeCloseTo(500, 6);
    expect(out.y).toBeCloseTo(-500, 6);
  });

  it('некорректные параметры отклоняются', () => {
    const custom = new PathHistory(64, 3);
    expect(custom.maxPoints).toBe(64);
    expect(custom.minDistance).toBe(3);
    expect(() => new PathHistory(0, 2)).toThrow(RangeError);
    expect(() => new PathHistory(2, -1)).toThrow(RangeError);
  });
});
