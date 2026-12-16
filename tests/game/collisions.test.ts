import { describe, expect, it } from 'vitest';
import type { Actor } from '../../src/game/actor';
import { World } from '../../src/game/world';

const DT = 1 / 60;

function resolvePerks(world: World): void {
  for (let i = 0; i < 4; i++) {
    if (!world.perks.awaitingChoice) world.pollPerkOffer();
    if (!world.perks.awaitingChoice) break;
    world.choosePerk(0);
  }
}
const POINT = { x: 0, y: 0 };

function makeWorld(botCount = 1): World {
  return new World({
    seed: 901,
    botCount,
    lootTarget: 0,
    arenaRadius: 60000,
    mode: 'classic',
  });
}

function stopActor(actor: Actor): void {
  actor.brain = null;
  actor.baseSpeed = 0;
}

/** Строит длинное тело бота и возвращает точку на расстоянии distance от головы. */
function makeBodyPoint(bot: Actor, distance: number): { x: number; y: number } {
  bot.snake.reset({
    x: 1000,
    y: 0,
    angle: Math.PI,
    speed: 160,
    turnRate: 0,
    thickness: 22,
    startLength: 400,
  });
  for (let i = 0; i < 180; i++) bot.snake.update(DT);
  bot.snake.speed = 0;
  if (!bot.snake.getBodyPointAtDistance(distance, POINT)) {
    throw new Error('не удалось получить точку тела бота');
  }
  return { x: POINT.x, y: POINT.y };
}

describe('Столкновения змей: сила решает исход', () => {
  it('подрезка: слабая змея теряет часть хвоста, сильная остаётся целой', () => {
    const world = makeWorld(1);
    const player = world.player;
    const bot = world.actors[1] as Actor;
    stopActor(player);
    stopActor(bot);
    const point = makeBodyPoint(bot, 120);
    player.snake.reset({
      x: point.x,
      y: point.y,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: 22,
      startLength: 240,
    });
    player.invulnUntil = 0;
    bot.invulnUntil = 0;

    resolvePerks(world);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(bot.alive).toBe(true);
    expect(player.snake.length).toBeLessThan(240);
    expect(player.snake.length).toBe(180);
    expect(bot.snake.length).toBe(400);
    expect(player.invulnUntil).toBeGreaterThan(world.time);
  });

  it('подрезка: сильная змея режет хвост слабой, сама остаётся целой', () => {
    const world = makeWorld(1);
    const player = world.player;
    const bot = world.actors[1] as Actor;
    stopActor(player);
    stopActor(bot);
    const point = makeBodyPoint(bot, 120);
    player.snake.reset({
      x: point.x,
      y: point.y,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: 22,
      startLength: 500,
    });
    player.invulnUntil = 0;
    bot.invulnUntil = 0;

    resolvePerks(world);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(bot.alive).toBe(true);
    expect(player.snake.length).toBe(500);
    expect(bot.snake.length).toBe(300);
  });

  it('лоб в лоб: крупнее выигрывает и остаётся целой, меньшая погибает', () => {
    const world = makeWorld(1);
    const player = world.player;
    const bot = world.actors[1] as Actor;
    stopActor(player);
    stopActor(bot);
    player.snake.reset({
      x: 0,
      y: 0,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: 22,
      startLength: 300,
    });
    bot.snake.reset({
      x: 10,
      y: 0,
      angle: Math.PI,
      speed: 0,
      turnRate: 0,
      thickness: 22,
      startLength: 200,
    });
    player.invulnUntil = 0;
    bot.invulnUntil = 0;

    resolvePerks(world);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(player.snake.length).toBe(300);
    expect(bot.alive).toBe(false);
    expect(player.kills).toBe(1);
    expect(player.killScore).toBe(50 + Math.floor(200 / 10));
    expect(player.score).toBe(50 + Math.floor(200 / 10));
  });

  it('лоб в лоб при равной длине: погибают обе змеи без начисления убийства', () => {
    const world = makeWorld(1);
    const player = world.player;
    const bot = world.actors[1] as Actor;
    stopActor(player);
    stopActor(bot);
    player.snake.reset({
      x: 0,
      y: 0,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: 22,
      startLength: 240,
    });
    bot.snake.reset({
      x: 10,
      y: 0,
      angle: Math.PI,
      speed: 0,
      turnRate: 0,
      thickness: 22,
      startLength: 240,
    });
    player.invulnUntil = 0;
    bot.invulnUntil = 0;

    resolvePerks(world);
    world.step(DT);
    expect(player.alive).toBe(false);
    expect(bot.alive).toBe(false);
    expect(player.kills).toBe(0);
    expect(player.score).toBe(0);
  });

  it('удар о стену укорачивает хвост и не убивает', () => {
    const world = new World({ seed: 902, botCount: 0, lootTarget: 0 });
    const player = world.player;
    const radius = world.arena.radius;
    player.snake.reset({
      x: radius - 5,
      y: 0,
      angle: 0,
      startLength: 300,
    });
    player.invulnUntil = 0;
    resolvePerks(world);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(player.snake.length).toBeLessThan(300);
    expect(player.invulnUntil).toBeGreaterThan(world.time);
    expect(world.arena.isInside(player.snake.x, player.snake.y, player.snake.headRadius)).toBe(true);
  });
});
