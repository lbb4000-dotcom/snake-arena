import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { Arena } from '../../src/core/arena';
import { LootPool } from '../../src/game/loot';
import type { LootKind } from '../../src/game/loot';
import { World } from '../../src/game/world';
import { LOOT_CAPACITY } from '../../src/game/loot';

const KINDS: readonly LootKind[] = ['crystal', 'coin', 'potion', 'shield', 'cryo'];

describe('LootPool: распределение, лимиты и экономика', () => {
  it('виды спавнятся с заявленными вероятностями ±3 п.п.', () => {
    const pool = new LootPool('crystals');
    const rng = new Rng(424242);
    const arena = new Arena(2800);
    const counts = new Map<LootKind, number>();
    for (const kind of KINDS) counts.set(kind, 0);
    const total = 10000;
    for (let i = 0; i < total; i++) {
      const item = pool.spawnRandom(rng, arena, i / 60);
      expect(item).not.toBeNull();
      if (item === null) break;
      counts.set(item.kind, (counts.get(item.kind) as number) + 1);
      pool.remove(item);
    }
    const expected: Record<LootKind, number> = {
      crystal: 70,
      coin: 15,
      potion: 8,
      shield: 4,
      cryo: 3,
    };
    for (const kind of KINDS) {
      const percent = ((counts.get(kind) as number) / total) * 100;
      expect(Math.abs(percent - expected[kind]), `${kind}: ${percent.toFixed(2)}%`).toBeLessThanOrEqual(3);
    }
  });

  it('пул не превышает 900 предметов', () => {
    const pool = new LootPool('crystals');
    const rng = new Rng(7);
    const arena = new Arena(2800);
    for (let i = 0; i < 2000; i++) {
      const item = pool.spawnRandom(rng, arena, 0);
      if (item === null) break;
    }
    expect(pool.activeCount).toBe(LOOT_CAPACITY);
    expect(pool.spawnRandom(rng, arena, 0)).toBeNull();
  });

  it('кристалл mass 2 даёт +10 px и +20 очков', () => {
    const world = new World({ seed: 1, botCount: 0, lootTarget: 0 });
    const player = world.player;
    const length = player.snake.length;
    const score = player.score;
    const item = world.loot.spawnCrystal(player.snake.x, player.snake.y, 2, 20, world.time);
    expect(item).not.toBeNull();
    if (item === null) return;
    world.consumeLoot(player, item);
    expect(player.snake.length).toBe(length + 10);
    expect(player.score).toBe(score + 20);
  });

  it('зелье массы умножает рост и очки на 5', () => {
    const world = new World({ seed: 2, botCount: 0, lootTarget: 0 });
    const player = world.player;
    player.effects.apply('mass');
    const length = player.snake.length;
    const score = player.score;
    const item = world.loot.spawnCrystal(player.snake.x, player.snake.y, 2, 20, world.time);
    expect(item).not.toBeNull();
    if (item === null) return;
    world.consumeLoot(player, item);
    expect(player.snake.length).toBe(length + 50);
    expect(player.score).toBe(score + 100);
  });

  it('монета даёт 25 очков и не удлиняет змею', () => {
    const world = new World({ seed: 3, botCount: 0, lootTarget: 0 });
    const player = world.player;
    const length = player.snake.length;
    const item = world.loot.spawnCoin(player.snake.x, player.snake.y, world.time);
    expect(item).not.toBeNull();
    if (item === null) return;
    world.consumeLoot(player, item);
    expect(player.snake.length).toBe(length);
    expect(player.score).toBe(25);
  });

  it('монета под зельем массы даёт ×5: +125 очков', () => {
    const world = new World({ seed: 4, botCount: 0, lootTarget: 0 });
    const player = world.player;
    player.effects.apply('mass');
    const item = world.loot.spawnCoin(player.snake.x, player.snake.y, world.time);
    expect(item).not.toBeNull();
    if (item === null) return;
    world.consumeLoot(player, item);
    expect(player.score).toBe(125);
  });
});
