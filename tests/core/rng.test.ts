import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';

describe('Rng: детерминированный генератор', () => {
  it('одинаковый seed даёт одинаковую последовательность', () => {
    const a = new Rng(12345);
    const b = new Rng(12345);
    for (let i = 0; i < 200; i++) {
      expect(a.next()).toBe(b.next());
    }
  });

  it('разные seed дают разные последовательности', () => {
    const a = new Rng(1);
    const b = new Rng(2);
    let same = 0;
    for (let i = 0; i < 100; i++) {
      if (a.next() === b.next()) same++;
    }
    expect(same).toBeLessThan(5);
  });

  it('значения next лежат в [0, 1)', () => {
    const rng = new Rng(777);
    for (let i = 0; i < 1000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('распределение близко к равномерному (среднее ~0.5)', () => {
    const rng = new Rng(2024);
    let sum = 0;
    const n = 10000;
    for (let i = 0; i < n; i++) sum += rng.next();
    const mean = sum / n;
    expect(mean).toBeGreaterThan(0.48);
    expect(mean).toBeLessThan(0.52);
  });

  it('range не выходит за границы', () => {
    const rng = new Rng(99);
    for (let i = 0; i < 5000; i++) {
      const v = rng.range(-3.5, 7.25);
      expect(v).toBeGreaterThanOrEqual(-3.5);
      expect(v).toBeLessThan(7.25);
    }
  });

  it('int возвращает целые в [min, max] включительно', () => {
    const rng = new Rng(5);
    const seen = new Set<number>();
    for (let i = 0; i < 10000; i++) {
      const v = rng.int(3, 7);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
      seen.add(v);
    }
    expect(seen).toEqual(new Set([3, 4, 5, 6, 7]));
    expect(rng.int(42, 42)).toBe(42);
  });

  it('int корректно работает с перевёрнутыми границами', () => {
    const rng = new Rng(6);
    for (let i = 0; i < 100; i++) {
      const v = rng.int(9, 4);
      expect(v).toBeGreaterThanOrEqual(4);
      expect(v).toBeLessThanOrEqual(9);
    }
  });

  it('chance(0) всегда false, chance(1) всегда true', () => {
    const rng = new Rng(11);
    for (let i = 0; i < 100; i++) {
      expect(rng.chance(0)).toBe(false);
      expect(rng.chance(1)).toBe(true);
    }
  });

  it('pick возвращает элемент массива и бросает на пустом', () => {
    const rng = new Rng(12);
    const items = ['a', 'b', 'c'] as const;
    for (let i = 0; i < 100; i++) {
      expect(items.includes(rng.pick(items))).toBe(true);
    }
    expect(() => rng.pick([])).toThrow(RangeError);
  });

  it('reset повторяет последовательность, seed доступен', () => {
    const rng = new Rng(314);
    const first = [rng.next(), rng.next(), rng.next()];
    rng.reset(314);
    expect(rng.seed).toBe(314);
    expect([rng.next(), rng.next(), rng.next()]).toEqual(first);
  });

  it('state отражает текущее состояние и воспроизводится', () => {
    const a = new Rng(4242);
    const b = new Rng(4242);
    expect(a.state).toBe(b.state);
    a.next();
    expect(a.state).not.toBe(b.state);
    b.next();
    expect(a.state).toBe(b.state);
    a.reset(4242);
    expect(a.state).toBe(new Rng(4242).state);
  });

  it('конструктор без seed детерминирован', () => {
    const a = new Rng();
    const b = new Rng();
    expect(a.next()).toBe(b.next());
    expect(a.seed).toBe(0x9e3779b9);
  });
});
