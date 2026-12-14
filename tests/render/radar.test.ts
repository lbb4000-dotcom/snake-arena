import { describe, expect, it } from 'vitest';
import {
  LootHeapScanner,
  RADAR_MAX_HEAPS,
  computeRadarArrow,
  createRadarArrow,
  createRadarHeap,
  lootWeight,
} from '../../src/render/radar';
import { LootPool } from '../../src/game/loot';
import type { RadarHeap } from '../../src/render/radar';

function heaps(count = RADAR_MAX_HEAPS): RadarHeap[] {
  const result: RadarHeap[] = [];
  for (let i = 0; i < count; i++) result.push(createRadarHeap());
  return result;
}

describe('Радар лута: стрелки', () => {
  it('цель справа за экраном клампится к правому краю и смотрит вправо', () => {
    const out = createRadarArrow();
    computeRadarArrow(640, 400, 2000, 400, 1280, 800, 46, out);
    expect(out.onScreen).toBe(false);
    expect(out.x).toBeCloseTo(1234, 5);
    expect(out.y).toBeCloseTo(400, 5);
    expect(out.angle).toBeCloseTo(0, 5);
    expect(out.distance).toBeCloseTo(1360, 5);
  });

  it('цель снизу клампится к нижнему краю, угол ~π/2', () => {
    const out = createRadarArrow();
    computeRadarArrow(640, 400, 640, 900, 1280, 800, 46, out);
    expect(out.onScreen).toBe(false);
    expect(out.x).toBeCloseTo(640, 5);
    expect(out.y).toBeCloseTo(754, 5);
    expect(out.angle).toBeCloseTo(Math.PI / 2, 5);
  });

  it('диагональная цель клампится по обеим осям и не выходит за поля', () => {
    const out = createRadarArrow();
    computeRadarArrow(640, 400, 2000, 2000, 1280, 800, 46, out);
    expect(out.onScreen).toBe(false);
    expect(out.x).toBeLessThanOrEqual(1234);
    expect(out.y).toBeLessThanOrEqual(754);
    expect(out.x).toBeCloseTo(940.9, 5);
    expect(out.y).toBeCloseTo(754, 5);
    expect(out.angle).toBeGreaterThan(0);
    expect(out.angle).toBeLessThan(Math.PI / 2);
  });

  it('цель внутри safe-area не превращается в стрелку', () => {
    const out = createRadarArrow();
    computeRadarArrow(640, 400, 500, 300, 1280, 800, 46, out);
    expect(out.onScreen).toBe(true);
    expect(out.x).toBe(500);
    expect(out.y).toBe(300);
  });

  it('совпадение позиций безопасно и не даёт NaN', () => {
    const out = createRadarArrow();
    computeRadarArrow(640, 400, 640, 400, 1280, 800, 46, out);
    expect(out.onScreen).toBe(true);
    expect(out.distance).toBe(0);
    expect(Number.isFinite(out.angle)).toBe(true);
  });
});

describe('Радар лута: кучи', () => {
  it('находит самую жирную кучу и считает вес/центроид', () => {
    const loot = new LootPool('crystals');
    loot.spawnCrystal(100, 100, 4, 40, 0);
    loot.spawnCrystal(110, 100, 4, 40, 0);
    loot.spawnCrystal(100, 120, 2, 20, 0);
    loot.spawnCoin(-500, -500, 0);
    const scanner = new LootHeapScanner();
    const out = heaps();
    const count = scanner.scan(loot, RADAR_MAX_HEAPS, out);
    expect(count).toBe(2);
    expect(out[0]?.weight).toBe(10);
    expect(out[0]?.count).toBe(3);
    expect(out[0]?.x).toBeCloseTo(104, 5);
    expect(out[1]?.weight).toBe(1);
    expect(out[1]?.x).toBeCloseTo(-500, 5);
  });

  it('maxHeaps ограничивает число куч и оставляет сильнейшие', () => {
    const loot = new LootPool('crystals');
    loot.spawnCoin(-900, 0, 0);
    loot.spawnCrystal(400, 0, 4, 40, 0);
    loot.spawnCrystal(800, 0, 2, 20, 0);
    const scanner = new LootHeapScanner();
    const out = heaps(1);
    const count = scanner.scan(loot, 1, out);
    expect(count).toBe(1);
    expect(out[0]?.weight).toBe(4);
  });

  it('пустой пул и нулевой лимит возвращают 0 без ошибок', () => {
    const loot = new LootPool('crystals');
    const scanner = new LootHeapScanner();
    expect(scanner.scan(loot, 3, heaps())).toBe(0);
    loot.spawnCoin(0, 0, 0);
    expect(scanner.scan(loot, 0, heaps())).toBe(0);
  });

  it('вес предмета соответствует типу', () => {
    const loot = new LootPool('crystals');
    const crystal = loot.spawnCrystal(0, 0, 4, 40, 0);
    const coin = loot.spawnCoin(10, 0, 0);
    const potion = loot.spawnPotion(20, 0, 0, 0);
    const shield = loot.spawnShield(30, 0, 0);
    expect(crystal === null ? 0 : lootWeight(crystal)).toBe(4);
    expect(coin === null ? 0 : lootWeight(coin)).toBe(1);
    expect(potion === null ? 0 : lootWeight(potion)).toBe(2);
    expect(shield === null ? 0 : lootWeight(shield)).toBe(3);
  });
});
