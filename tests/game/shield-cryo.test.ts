import { describe, expect, it } from 'vitest';
import { World } from '../../src/game/world';
import type { Actor } from '../../src/game/actor';

const DT = 0.05;

describe('Щит и крио-волна', () => {
  it('щит съедает первое смертельное, даёт 1.5 с неуязвимости и отскок', () => {
    const world = new World({ seed: 9, botCount: 0, lootTarget: 0 });
    const player = world.player;
    const radius = world.arena.radius;
    player.snake.reset({ x: radius - 15, y: 0, angle: 0, startLength: 240 });
    player.shieldCharges = 1;
    world.setPlayerSteer(0);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);

    expect(player.alive).toBe(true);
    expect(player.shieldCharges).toBe(0);
    expect(player.invulnUntil).toBeCloseTo(world.time + 1.5, 5);
    expect(world.arena.isInside(player.snake.x, player.snake.y, player.snake.headRadius)).toBe(true);
    expect(Math.hypot(player.snake.x, player.snake.y)).toBeLessThan(radius - 20);
  });

  it('после щита удар о стену укорачивает хвост и отбрасывает, не убивая', () => {
    const world = new World({ seed: 10, botCount: 0, lootTarget: 0 });
    const player = world.player;
    const radius = world.arena.radius;
    player.snake.reset({ x: radius - 15, y: 0, angle: 0, startLength: 240 });
    player.shieldCharges = 1;
    world.setPlayerSteer(0);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(player.shieldCharges).toBe(0);
    const afterShieldLength = player.snake.length;
    expect(afterShieldLength).toBe(240);

    player.snake.reset({ x: radius - 15, y: 0, angle: 0, startLength: 240 });
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(player.alive).toBe(true);

    player.invulnUntil = 0;
    player.snake.reset({ x: radius - 15, y: 0, angle: 0, startLength: 240 });
    world.setPlayerSteer(0);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(player.snake.length).toBeLessThan(240);
    expect(player.invulnUntil).toBeGreaterThan(world.time);
    expect(world.arena.isInside(player.snake.x, player.snake.y, player.snake.headRadius)).toBe(true);
  });

  it('крио замедляет ботов в радиусе 450 на 5 с и не замедляет игрока', () => {
    const world = new World({ seed: 11, botCount: 2, lootTarget: 0 });
    const player = world.player;
    const near = world.actors[1] as Actor;
    const far = world.actors[2] as Actor;
    player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
    near.snake.reset({ x: 300, y: 0, angle: 0, startLength: 240 });
    far.snake.reset({ x: 700, y: 0, angle: 0, startLength: 240 });

    const item = world.loot.spawnCryo(0, 0, world.time);
    expect(item).not.toBeNull();
    if (item === null) return;
    world.consumeLoot(player, item);
    expect(near.slowUntil).toBeCloseTo(world.time + 5, 5);
    expect(far.slowUntil).toBe(0);
    expect(player.slowUntil).toBe(0);

    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(1 / 60);
    expect(near.snake.speed).toBeCloseTo(80, 5);
    expect(player.snake.speed).toBeCloseTo(160, 5);
    expect(far.snake.speed).toBeCloseTo(160, 5);

    for (let i = 0; i < 10; i++) world.step(DT);
    const oldUntil = near.slowUntil;
    near.snake.reset({
      x: player.snake.x + 100,
      y: player.snake.y,
      angle: 0,
      startLength: 240,
    });
    const second = world.loot.spawnCryo(player.snake.x, player.snake.y, world.time);
    expect(second).not.toBeNull();
    if (second === null) return;
    world.consumeLoot(player, second);
    expect(near.slowUntil).toBeGreaterThan(oldUntil);
    expect(near.slowUntil).toBeCloseTo(world.time + 5, 5);
    expect(player.slowUntil).toBe(0);
  });

  it('крио, подобранное ботом, не запускает волну вокруг игрока', () => {
    const world = new World({ seed: 13, botCount: 2, lootTarget: 0 });
    const player = world.player;
    const bot = world.actors[1] as Actor;
    const near = world.actors[2] as Actor;
    player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
    bot.snake.reset({ x: 100, y: 0, angle: 0, startLength: 240 });
    near.snake.reset({ x: 200, y: 0, angle: 0, startLength: 240 });

    const item = world.loot.spawnCryo(bot.snake.x, bot.snake.y, world.time);
    expect(item).not.toBeNull();
    if (item === null) return;
    world.consumeLoot(bot, item);
    expect(near.slowUntil).toBe(0);
    expect(player.slowUntil).toBe(0);

    const byPlayer = world.loot.spawnCryo(player.snake.x, player.snake.y, world.time);
    expect(byPlayer).not.toBeNull();
    if (byPlayer === null) return;
    world.consumeLoot(player, byPlayer);
    expect(near.slowUntil).toBeCloseTo(world.time + 5, 5);
    expect(player.slowUntil).toBe(0);
  });

  it('отскок щита сохраняет текущие speed и turnRate при турбо и манёвре', () => {
    const world = new World({ seed: 14, botCount: 0, lootTarget: 0 });
    const player = world.player;
    const radius = world.arena.radius;
    player.effects.apply('turbo');
    player.effects.apply('maneuver');
    player.snake.reset({ x: radius - 15, y: 0, angle: 0, startLength: 240 });
    player.shieldCharges = 1;
    world.setPlayerSteer(0);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);

    expect(player.alive).toBe(true);
    expect(player.shieldCharges).toBe(0);
    expect(player.snake.speed).toBeCloseTo(160 * 1.6, 4);
    expect(player.snake.turnRate).toBeCloseTo(3.2 * 2, 4);
  });
});
