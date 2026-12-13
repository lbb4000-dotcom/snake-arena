import { describe, expect, it } from 'vitest';
import { Snake } from '../../src/core/snake';
import { distance, TAU } from '../../src/core/math';

function makeSnake(overrides: Partial<{ x: number; y: number; angle: number }> = {}): Snake {
  return new Snake(1, {
    x: overrides.x ?? 0,
    y: overrides.y ?? 0,
    angle: overrides.angle ?? 0,
  });
}

function circumradius(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): number {
  const a = distance(bx, by, cx, cy);
  const b = distance(ax, ay, cx, cy);
  const c = distance(ax, ay, bx, by);
  const area = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) * 0.5;
  return (a * b * c) / (4 * area);
}

describe('Snake: движение, поворот и тело', () => {
  it('конструктор применяет значения по умолчанию', () => {
    const snake = makeSnake();
    expect(snake.id).toBe(1);
    expect(snake.x).toBe(0);
    expect(snake.y).toBe(0);
    expect(snake.angle).toBe(0);
    expect(snake.speed).toBe(160);
    expect(snake.turnRate).toBe(3.2);
    expect(snake.thickness).toBe(22);
    expect(snake.length).toBe(240);
    expect(snake.headRadius).toBe(11);
    expect(snake.segmentCount).toBe(19);
  });

  it('конструктор применяет переданные параметры', () => {
    const snake = new Snake(4, {
      x: 10,
      y: 20,
      angle: -1,
      speed: 90,
      turnRate: 5,
      thickness: 30,
      startLength: 100,
    });
    expect(snake.id).toBe(4);
    expect(snake.x).toBe(10);
    expect(snake.y).toBe(20);
    expect(snake.speed).toBe(90);
    expect(snake.turnRate).toBe(5);
    expect(snake.thickness).toBe(30);
    expect(snake.length).toBe(100);
  });

  it('разворачивается на 90° за время PI / (2 * turnRate)', () => {
    const snake = makeSnake();
    const dt = 1 / 60;
    snake.steerTo(Math.PI / 2);
    let steps = 0;
    while (Math.abs(snake.angle - Math.PI / 2) > 1e-9 && steps < 1000) {
      snake.update(dt);
      steps++;
    }
    const expected = Math.PI / 2 / 3.2;
    expect(Math.abs(steps * dt - expected)).toBeLessThanOrEqual(dt + 1e-12);
    expect(snake.angle).toBeCloseTo(Math.PI / 2, 9);
  });

  it('поворачивает в отрицательном направлении', () => {
    const snake = makeSnake();
    const dt = 1 / 60;
    snake.steerTo(-Math.PI / 2);
    for (let i = 0; i < 60; i++) snake.update(dt);
    expect(snake.angle).toBeCloseTo(-Math.PI / 2, 9);
  });

  it('радиус окружности при постоянном повороте близок к speed / turnRate', () => {
    const speed = 200;
    const turnRate = 2;
    const dt = 1 / 60;
    const snake = new Snake(2, { x: 0, y: 0, angle: 0, speed, turnRate });
    const points: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < 400; i++) {
      snake.steerTo(snake.angle + turnRate * dt);
      snake.update(dt);
      if (i === 99 || i === 199 || i === 299) points.push({ x: snake.x, y: snake.y });
    }
    expect(points.length).toBe(3);
    const [p1, p2, p3] = points as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
    const radius = circumradius(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
    const expected = speed / turnRate;
    expect(Math.abs(radius - expected) / expected).toBeLessThan(0.05);
  });

  it('рост увеличивает length, но не сдвигает голову', () => {
    const snake = makeSnake();
    const x = snake.x;
    const y = snake.y;
    snake.grow(100);
    expect(snake.length).toBe(340);
    expect(snake.x).toBe(x);
    expect(snake.y).toBe(y);
    snake.grow(-50);
    expect(snake.length).toBe(340);
  });

  it('рост открывает новые точки хвоста, не двигая голову', () => {
    const snake = makeSnake();
    for (let i = 0; i < 120; i++) snake.update(1 / 60);
    const headX = snake.x;
    const headY = snake.y;
    const out = { x: 0, y: 0 };
    expect(snake.getBodyPoint(25, out)).toBe(false);
    snake.grow(100);
    expect(snake.x).toBe(headX);
    expect(snake.y).toBe(headY);
    expect(snake.getBodyPoint(25, out)).toBe(true);
    expect(distance(headX, headY, out.x, out.y)).toBeCloseTo(330, 1);
  });

  it('шаг точек тела равен thickness * 0.6', () => {
    const snake = makeSnake();
    const dt = 1 / 60;
    for (let i = 0; i < 120; i++) snake.update(dt);
    const out = { x: 0, y: 0 };
    let prevX = snake.x;
    let prevY = snake.y;
    for (let i = 1; i <= 10; i++) {
      expect(snake.getBodyPoint(i, out)).toBe(true);
      const step = distance(prevX, prevY, out.x, out.y);
      expect(Math.abs(step - 13.2)).toBeLessThan(1e-3);
      prevX = out.x;
      prevY = out.y;
    }
  });

  it('тело на старте уходит назад по направлению движения', () => {
    const snake = makeSnake({ angle: 0 });
    const out = { x: 0, y: 0 };
    expect(snake.getBodyPoint(18, out)).toBe(true);
    expect(out.x).toBeCloseTo(-237.6, 3);
    expect(out.y).toBeCloseTo(0, 3);
  });

  it('getBodyPoint(0) — точная голова, за длиной возвращает false', () => {
    const snake = makeSnake();
    const out = { x: 0, y: 0 };
    expect(snake.getBodyPoint(0, out)).toBe(true);
    expect(out.x).toBe(snake.x);
    expect(out.y).toBe(snake.y);
    expect(snake.getBodyPoint(-1, out)).toBe(false);
    expect(snake.getBodyPoint(18, out)).toBe(true);
    expect(snake.getBodyPoint(19, out)).toBe(false);
    expect(snake.getBodyPoint(1.5, out)).toBe(false);
  });

  it('10 000 шагов по прямой не дают NaN/Infinity и дрейфа', () => {
    const snake = makeSnake();
    const dt = 1 / 60;
    for (let i = 0; i < 10000; i++) snake.update(dt);
    expect(Number.isFinite(snake.x)).toBe(true);
    expect(Number.isFinite(snake.y)).toBe(true);
    expect(Number.isFinite(snake.angle)).toBe(true);
    expect(snake.x).toBeCloseTo((10000 / 60) * 160, 3);
    expect(snake.y).toBeCloseTo(0, 6);
  });

  it('повторные шаги детерминированы при одинаковом сценарии', () => {
    const a = makeSnake();
    const b = makeSnake();
    const dt = 1 / 60;
    for (let i = 0; i < 500; i++) {
      const target = Math.sin(i * 0.05) * Math.PI;
      a.steerTo(target);
      b.steerTo(target);
      a.update(dt);
      b.update(dt);
    }
    expect(a.x).toBe(b.x);
    expect(a.y).toBe(b.y);
    expect(a.angle).toBe(b.angle);
    expect(a.length).toBe(b.length);
  });

  it('steerTo нормализует угол и не мешает переполнению за 2 * PI', () => {
    const snake = makeSnake();
    snake.steerTo(Math.PI * 1.5);
    for (let i = 0; i < 120; i++) snake.update(1 / 60);
    expect(snake.angle).toBeCloseTo(-Math.PI / 2, 9);
    snake.steerTo(TAU + 0.25);
    for (let i = 0; i < 120; i++) snake.update(1 / 60);
    expect(snake.angle).toBeCloseTo(0.25, 9);
  });

  it('speed и turnRate меняют движение', () => {
    const snake = makeSnake();
    snake.speed = 100;
    snake.update(0.5);
    expect(snake.x).toBeCloseTo(50, 6);
    snake.speed = 0;
    snake.update(1);
    expect(snake.x).toBeCloseTo(50, 6);

    const fast = makeSnake();
    fast.turnRate = 10;
    fast.steerTo(Math.PI / 2);
    fast.update(0.2);
    expect(fast.angle).toBeCloseTo(Math.PI / 2, 9);
  });

  it('setters проверяют корректность значений', () => {
    const snake = makeSnake();
    expect(() => {
      snake.speed = -1;
    }).toThrow(RangeError);
    expect(() => {
      snake.turnRate = -1;
    }).toThrow(RangeError);
    expect(() => {
      snake.thickness = 0;
    }).toThrow(RangeError);
    snake.thickness = 30;
    expect(snake.headRadius).toBe(15);
  });

  it('reset отклоняет NaN и Infinity в x, y, angle', () => {
    expect(() => new Snake(1, { x: Number.NaN, y: 0, angle: 0 })).toThrow(RangeError);
    expect(() => new Snake(1, { x: 0, y: Number.POSITIVE_INFINITY, angle: 0 })).toThrow(RangeError);
    expect(() => new Snake(1, { x: 0, y: 0, angle: Number.NEGATIVE_INFINITY })).toThrow(RangeError);
    expect(() => new Snake(1, { x: 0, y: 0, angle: Number.NaN })).toThrow(/angle/);

    const snake = makeSnake();
    expect(() => snake.reset({ x: Number.NaN, y: 0, angle: 0 })).toThrow(/x/);
    expect(() => snake.reset({ x: 0, y: Number.NEGATIVE_INFINITY, angle: 0 })).toThrow(/y/);
    expect(() => snake.reset({ x: 0, y: 0, angle: Number.POSITIVE_INFINITY })).toThrow(/angle/);
    expect(snake.x).toBe(0);
    expect(snake.y).toBe(0);
  });

  it('reset отклоняет NaN, Infinity и отрицательный startLength', () => {
    expect(
      () => new Snake(1, { x: 0, y: 0, angle: 0, startLength: Number.NaN }),
    ).toThrow(/startLength/);
    expect(
      () => new Snake(1, { x: 0, y: 0, angle: 0, startLength: Number.POSITIVE_INFINITY }),
    ).toThrow(/startLength/);
    expect(() => new Snake(1, { x: 0, y: 0, angle: 0, startLength: -1 })).toThrow(/startLength/);

    const snake = makeSnake();
    expect(() =>
      snake.reset({ x: 0, y: 0, angle: 0, startLength: Number.NEGATIVE_INFINITY }),
    ).toThrow(/startLength/);
    expect(snake.length).toBe(240);
  });

  it('getBodyPointAtDistance отдаёт точки вдоль истории', () => {
    const snake = makeSnake({ angle: 0 });
    const out = { x: 0, y: 0 };
    expect(snake.getBodyPointAtDistance(0, out)).toBe(true);
    expect(out.x).toBeCloseTo(0, 5);
    expect(snake.getBodyPointAtDistance(120, out)).toBe(true);
    expect(out.x).toBeCloseTo(-120, 3);
    expect(snake.getBodyPointAtDistance(snake.length + 1, out)).toBe(false);
    expect(snake.getBodyPointAtDistance(Number.NaN, out)).toBe(false);
  });

  it('reset возвращает змейку в новое состояние без изменения id', () => {
    const snake = makeSnake();
    for (let i = 0; i < 100; i++) snake.update(1 / 60);
    snake.grow(500);
    snake.reset({ x: 100, y: 200, angle: Math.PI / 2, startLength: 120 });
    expect(snake.id).toBe(1);
    expect(snake.x).toBe(100);
    expect(snake.y).toBe(200);
    expect(snake.length).toBe(120);
    expect(snake.angle).toBeCloseTo(Math.PI / 2, 9);
    const out = { x: 0, y: 0 };
    expect(snake.getBodyPoint(0, out)).toBe(true);
    expect(out.x).toBe(100);
    expect(out.y).toBe(200);
    snake.update(0.5);
    expect(snake.y).toBeGreaterThan(200);
  });

  it('segmentCount ограничен сверху для очень длинной змеи', () => {
    const snake = makeSnake();
    snake.grow(1_000_000);
    expect(snake.segmentCount).toBe(512);
  });
});
