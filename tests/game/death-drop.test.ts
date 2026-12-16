import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { Arena } from '../../src/core/arena';
import { Actor } from '../../src/game/actor';
import { LootPool } from '../../src/game/loot';
import { DropSystem, DROP_POTION_CHANCE } from '../../src/game/drop';
import { World } from '../../src/game/world';

function crystalMass(loot: LootPool): number {
  let total = 0;
  loot.forEachActive((item) => {
    if (item.kind === 'crystal') total += item.mass;
  });
  return total;
}

describe('Смерть и дроп тела', () => {
  it('бюджет дропа ≈ length / 8 ±10% и всё внутри арены', () => {
    const world = new World({ seed: 31, botCount: 0, lootTarget: 0 });
    const player = world.player;
    player.snake.grow(760);
    expect(player.snake.length).toBe(1000);
    world.killActor(player);

    const budget = Math.min(250, Math.max(10, Math.floor(1000 / 8)));
    const dropped = crystalMass(world.loot);
    expect(Math.abs(dropped - 1000 / 8) / (1000 / 8)).toBeLessThan(0.1);
    expect(dropped).toBe(budget);

    world.loot.forEachActive((item) => {
      expect(world.arena.isInside(item.x, item.y, 0)).toBe(true);
      if (item.kind === 'crystal') expect(item.score).toBe(item.mass * 12);
    });
  });

  it('редкое зелье выпадает примерно в 12% смертей', () => {
    const arena = new Arena(2800);
    const loot = new LootPool('crystals');
    const rng = new Rng(987654);
    const drop = new DropSystem();
    let potions = 0;
    const deaths = 1000;
    const actor = new Actor({ id: 0, isPlayer: false, x: 0, y: 0, angle: 0 });
    actor.alive = false;
    for (let i = 0; i < deaths; i++) {
      actor.dropDone = false;
      drop.drop(actor, loot, arena, rng, i);
      if (drop.lastPotion) potions++;
      loot.clear();
    }
    const chance = potions / deaths;
    expect(Math.abs(chance - DROP_POTION_CHANCE)).toBeLessThanOrEqual(0.03);
  });

  it('повторный kill не дублирует дроп', () => {
    const world = new World({ seed: 32, botCount: 0, lootTarget: 0 });
    const player = world.player;
    world.killActor(player);
    const afterFirst = world.loot.activeCount;
    expect(afterFirst).toBeGreaterThan(0);
    world.killActor(player);
    expect(world.loot.activeCount).toBe(afterFirst);
    expect(player.alive).toBe(false);
    expect(player.respawnIn).toBeCloseTo(2.5, 5);
  });

  it('убийца получает 50 + floor(mass / 10) очков и kill', () => {
    const world = new World({ seed: 33, botCount: 1, lootTarget: 0 });
    const player = world.player;
    const bot = world.actors[1] as Actor;
    const mass = bot.mass;
    world.killActor(bot, player);
    expect(bot.alive).toBe(false);
    expect(player.score).toBe(50 + Math.floor(mass / 10));
    expect(player.kills).toBe(1);
  });

  it('при короткой истории дроп раскладывается назад по направлению, а не в голову', () => {
    const arena = new Arena(2800);
    const loot = new LootPool('crystals');
    const rng = new Rng(20261213);
    const drop = new DropSystem();
    const actor = new Actor({
      id: 0,
      isPlayer: false,
      x: 0,
      y: 0,
      angle: 0,
      startLength: 0,
    });
    actor.snake.grow(400);
    actor.alive = false;
    drop.drop(actor, loot, arena, rng, 0);

    const xs: number[] = [];
    loot.forEachActive((item) => {
      if (item.kind === 'crystal') xs.push(item.x);
    });
    expect(xs.length).toBeGreaterThan(10);
    const minX = xs.reduce((min, x) => (x < min ? x : min), 0);
    const behind = xs.filter((x) => x < -50).length;
    expect(minX).toBeLessThan(-200);
    expect(behind).toBeGreaterThanOrEqual(8);
  });

  it('после 1000 смертей каждый дроп-предмет внутри арены с учётом радиуса', () => {
    const arena = new Arena(2800);
    const loot = new LootPool('crystals');
    const rng = new Rng(424242);
    const drop = new DropSystem();
    const actor = new Actor({ id: 0, isPlayer: false, x: 0, y: 0, angle: 0 });
    actor.alive = false;
    for (let i = 0; i < 1000; i++) {
      actor.dropDone = false;
      actor.snake.reset({ x: 0, y: 0, angle: 0, startLength: 280 + (i % 8) });
      drop.drop(actor, loot, arena, rng, i);
      loot.forEachActive((item) => {
        expect(
          arena.isInside(item.x, item.y, item.radius),
          `смерть ${i}: ${item.kind} r=${item.radius} вне арены`,
        ).toBe(true);
      });
      loot.clear();
    }
  });

  it('после респавна 1.5 с неуязвимости: тело рядом не убивает на следующем шаге', () => {
    const world = new World({ seed: 34, botCount: 1, lootTarget: 0 });
    const player = world.player;
    const bot = world.actors[1] as Actor;
    bot.brain = null;
    bot.snake.reset({ x: 0, y: 0, angle: 0, startLength: 120 });
    world.killActor(player);
    expect(player.alive).toBe(false);

    let guard = 0;
    while (!player.alive && guard < 100) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(0.05);
      guard++;
    }
    expect(player.alive).toBe(true);
    expect(player.invulnUntil).toBeCloseTo(world.time + 1.5, 5);

    bot.snake.reset({
      x: player.snake.x,
      y: player.snake.y,
      angle: 0,
      startLength: 300,
    });
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(0.02);
    expect(player.alive).toBe(true);
  });
});