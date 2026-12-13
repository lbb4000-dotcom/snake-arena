import { describe, expect, it } from 'vitest';
import { BodyGrid } from '../../src/core/body-grid';
import { Snake } from '../../src/core/snake';
import { distance } from '../../src/core/math';

describe('BodyGrid: точки тела и коллизии', () => {
  it('вставляет точки прямой змейки и отдаёт их координаты', () => {
    const snake = new Snake(0, { x: 0, y: 0, angle: 0 });
    for (let i = 0; i < 120; i++) snake.update(1 / 60);
    const grid = new BodyGrid();
    grid.begin();
    const added = grid.addSnake(snake);
    // Голова + точки через каждые 11 px (step = thickness * 0.5) + хвост на 240 px.
    expect(added).toBe(23);
    expect(grid.getPointX(0)).toBeCloseTo(snake.x, 4);
    expect(grid.getPointY(0)).toBeCloseTo(snake.y, 4);
    expect(grid.getPointOwner(0)).toBe(0);
    expect(grid.getPointOwner(added - 1)).toBe(0);
    const firstStep = distance(
      grid.getPointX(0),
      grid.getPointY(0),
      grid.getPointX(1),
      grid.getPointY(1),
    );
    expect(firstStep).toBeCloseTo(11, 4);
  });

  it('query возвращает индексы точек в круге', () => {
    const snake = new Snake(3, { x: 0, y: 0, angle: 0, startLength: 240 });
    const grid = new BodyGrid();
    grid.begin();
    const added = grid.addSnake(snake);
    const out = new Int32Array(512);
    const n = grid.query(0, 0, 1, out);
    expect(n).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < n; i++) {
      const index = out[i] as number;
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(added);
    }
  });

  it('hitTest не задевает собственную голову при excludeOwner', () => {
    const snake = new Snake(7, { x: 0, y: 0, angle: 0 });
    const grid = new BodyGrid();
    grid.begin();
    grid.addSnake(snake);
    expect(grid.hitTest(0, 0, 5)).toBe(7);
    expect(grid.hitTest(0, 0, 5, 7)).toBe(-1);
  });

  it('две змеи: попадание возвращает чужой id', () => {
    const a = new Snake(0, { x: 0, y: 0, angle: 0 });
    const b = new Snake(1, { x: 1000, y: 0, angle: 0 });
    const grid = new BodyGrid();
    grid.begin();
    grid.addSnake(a);
    grid.addSnake(b);
    expect(grid.hitTest(1000, 0, 5, 0)).toBe(1);
    expect(grid.hitTest(1000, 0, 5)).toBe(1);
    expect(grid.hitTest(0, 0, 5, 0)).toBe(-1);
  });

  it('hitTest не дублирует владельцев в out', () => {
    const a = new Snake(0, { x: 0, y: 0, angle: 0 });
    const b = new Snake(1, { x: 0, y: 0, angle: 0 });
    const grid = new BodyGrid();
    grid.begin();
    grid.addSnake(a);
    grid.addSnake(b);
    const out = new Int32Array(8);
    const first = grid.hitTest(0, 0, 5, undefined, out);
    expect(first === 0 || first === 1).toBe(true);
    expect(out[0] === 0 || out[0] === 1).toBe(true);
    expect(out[1] === 0 || out[1] === 1).toBe(true);
    expect(out[0]).not.toBe(out[1]);
  });

  it('hitTestAll возвращает всех уникальных владельцев без мусора', () => {
    const grid = new BodyGrid();
    grid.begin();
    for (let id = 0; id < 3; id++) {
      grid.addSnake(new Snake(id, { x: 0, y: 0, angle: 0, startLength: 60 }));
    }
    const out = new Int32Array(8).fill(999);
    const count = grid.hitTestAll(0, 0, 5, -1, out);
    expect(count).toBe(3);
    const ids = new Set<number>();
    for (let i = 0; i < count; i++) ids.add(out[i] as number);
    expect([...ids].sort((a, b) => a - b)).toEqual([0, 1, 2]);
    for (let i = 3; i < out.length; i++) expect(out[i]).toBe(999);

    const excluded = new Int32Array(8);
    expect(grid.hitTestAll(0, 0, 5, 1, excluded)).toBe(2);
    expect(excluded[0]).not.toBe(1);
    expect(excluded[1]).not.toBe(1);
  });

  it('hitTestAll усекает вывод по out.length и не пишет лишнего', () => {
    const grid = new BodyGrid();
    grid.begin();
    for (let id = 0; id < 4; id++) {
      grid.addSnake(new Snake(id, { x: 0, y: 0, angle: 0, startLength: 60 }));
    }
    const out = new Int32Array(2).fill(-7);
    expect(grid.hitTestAll(0, 0, 5, -1, out)).toBe(2);
    expect(out[0]).toBeGreaterThanOrEqual(0);
    expect(out[1]).toBeGreaterThanOrEqual(0);
    expect(out[0]).not.toBe(out[1]);

    const empty = new Int32Array(0);
    expect(grid.hitTestAll(0, 0, 5, -1, empty)).toBe(0);

    const miss = new Int32Array(4).fill(123);
    expect(grid.hitTestAll(5000, 5000, 5, -1, miss)).toBe(0);
    for (let i = 0; i < miss.length; i++) expect(miss[i]).toBe(123);
  });

  it('точки на границе ячеек находятся', () => {
    const snake = new Snake(5, { x: 128, y: 0, angle: 0, startLength: 0 });
    const grid = new BodyGrid(128, 1024, 8);
    grid.begin();
    expect(grid.addSnake(snake)).toBe(1);
    const out = new Int32Array(8);
    expect(grid.query(128, 0, 0, out)).toBe(1);
    expect(out[0]).toBe(0);
    expect(grid.query(0, 0, 200, out)).toBe(1);
  });

  it('begin очищает сетку перед новым кадром', () => {
    const snake = new Snake(1, { x: 10, y: 10, angle: 0 });
    const grid = new BodyGrid();
    grid.begin();
    grid.addSnake(snake);
    const out = new Int32Array(8);
    expect(grid.query(10, 10, 5, out)).toBeGreaterThan(0);
    grid.begin();
    expect(grid.query(10, 10, 5, out)).toBe(0);
    expect(() => grid.getPointX(0)).toThrow(RangeError);
  });

  it('длинная змея вставляет все точки по расстоянию без LOD', () => {
    const snake = new Snake(9, { x: 0, y: 0, angle: 0, startLength: 5000 });
    // segmentCount — только для рендера; BodyGrid идёт по расстоянию.
    const grid = new BodyGrid();
    grid.begin();
    const added = grid.addSnake(snake);
    // 5000 = 454 * 11 + 6: голова, 454 точки тела, отдельная точка хвоста.
    expect(added).toBe(456);
    expect(grid.getPointX(added - 1)).toBeCloseTo(-5000, 2);
    const step = distance(grid.getPointX(0), grid.getPointY(0), grid.getPointX(1), grid.getPointY(1));
    expect(step).toBeCloseTo(11, 4);
  });

  it('точная геометрия: голова в 30 px от осевой линии НЕ попадает в тело', () => {
    const snake = new Snake(9, { x: 0, y: 0, angle: 0, startLength: 5000 });
    const grid = new BodyGrid();
    grid.begin();
    grid.addSnake(snake);
    expect(grid.hitTest(0, 30, snake.headRadius)).toBe(-1);
    const out = new Int32Array(4).fill(-1);
    expect(grid.hitTestAll(0, 30, snake.headRadius, -1, out)).toBe(0);
  });

  it('точная геометрия: голова в 21–22 px от осевой линии попадает в тело', () => {
    const snake = new Snake(9, { x: 0, y: 0, angle: 0, startLength: 5000 });
    const grid = new BodyGrid();
    grid.begin();
    grid.addSnake(snake);
    const out = new Int32Array(4).fill(-1);
    expect(grid.hitTest(0, 21, snake.headRadius)).toBe(9);
    expect(grid.hitTest(0, 21.99, snake.headRadius)).toBe(9);
    expect(grid.hitTestAll(0, 22, snake.headRadius, -1, out)).toBe(1);
    expect(out[0]).toBe(9);
  });

  it('хвост: точка на расстоянии length даёт попадание', () => {
    const snake = new Snake(9, { x: 0, y: 0, angle: 0, startLength: 5000 });
    const grid = new BodyGrid();
    grid.begin();
    const added = grid.addSnake(snake);
    const tailX = grid.getPointX(added - 1);
    const tailY = grid.getPointY(added - 1);
    expect(tailX).toBeCloseTo(-5000, 2);
    expect(grid.hitTest(tailX, tailY, snake.headRadius)).toBe(9);
    const out = new Int32Array(4).fill(-1);
    expect(grid.hitTestAll(tailX, tailY, snake.headRadius, -1, out)).toBe(1);
    const midX = (tailX + grid.getPointX(added - 2)) / 2;
    const midY = (tailY + grid.getPointY(added - 2)) / 2;
    expect(grid.hitTest(midX, midY, snake.headRadius)).toBe(9);
  });

  it('getPointX/Y/Owner проверяют диапазон', () => {
    const snake = new Snake(1, { x: 0, y: 0, angle: 0 });
    const grid = new BodyGrid();
    grid.begin();
    grid.addSnake(snake);
    expect(() => grid.getPointX(-1)).toThrow(RangeError);
    expect(() => grid.getPointY(10000)).toThrow(RangeError);
    expect(() => grid.getPointOwner(10000)).toThrow(RangeError);
  });

  it('10000 px: тело в 8000 px от головы находится', () => {
    const snake = new Snake(0, { x: 0, y: 0, angle: 0, thickness: 22, startLength: 10000 });
    const grid = new BodyGrid();
    grid.begin();
    expect(grid.addSnake(snake)).toBe(911);
    // Точка на 8000 px вдоль тела: ближайшие сэмплы на 7997 и 8008 px.
    expect(grid.hitTest(-8000, 0, 10)).toBe(0);
  });

  it('30 px от оси — нет, 21 px — да, 21.5 px — да', () => {
    const snake = new Snake(0, { x: 0, y: 0, angle: 0, thickness: 22, startLength: 5000 });
    const grid = new BodyGrid();
    grid.begin();
    grid.addSnake(snake);
    expect(grid.hitTest(0, 30, 11)).toBe(-1);
    expect(grid.hitTest(0, 21, 11)).toBe(0);
    expect(grid.hitTest(0, 21.5, 11)).toBe(0);
  });

  it('середина между точками: на 21.2 px — да, на 21.4 px — уже нет', () => {
    const snake = new Snake(0, { x: 0, y: 0, angle: 0, thickness: 22, startLength: 5000 });
    const grid = new BodyGrid();
    grid.begin();
    grid.addSnake(snake);
    // Половинный шаг 5.5: максимум перекрытия кругов sqrt(22^2 - 5.5^2) = 21.30.
    expect(grid.hitTest(-5.5, 21.2, 11)).toBe(0);
    expect(grid.hitTest(-5.5, 21.4, 11)).toBe(-1);
  });

  it('некорректные параметры конструктора отклоняются', () => {
    expect(() => new BodyGrid(128, 0, 8)).toThrow(RangeError);
    expect(() => new BodyGrid(128, 8, 0)).toThrow(RangeError);
  });
});
