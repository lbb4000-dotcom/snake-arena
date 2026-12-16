import { describe, expect, it } from 'vitest';
import type { Actor } from '../../src/game/actor';
import { TREASURE_DURATION } from '../../src/game/events';
import { World } from '../../src/game/world';

describe('Blitz: итоги, разбивка очков и таблица лидеров', () => {
  it('считает очки по врагам и сюрпризам, ранжирует по очкам и сохраняет время', () => {
    const world = new World({
      seed: 903,
      botCount: 1,
      lootTarget: 0,
      arenaRadius: 60000,
      mode: 'treasure',
    });
    const player = world.player;
    const bot = world.actors[1] as Actor;
    player.baseSpeed = 0;
    bot.brain = null;
    bot.baseSpeed = 0;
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
      x: 2000,
      y: 0,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: 22,
      startLength: 240,
    });
    player.score = 1000;
    player.kills = 2;
    player.chests = 1;
    player.killScore = 120;
    player.chestScore = 300;
    bot.score = 1500;
    bot.kills = 3;
    bot.chests = 0;
    bot.killScore = 500;
    bot.chestScore = 0;

    let steps = 0;
    while (!world.finished && steps < 4000) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(0.05);
      steps++;
    }
    expect(world.finished).toBe(true);
    expect(steps).toBe(TREASURE_DURATION / 0.05);

    const result = world.result;
    expect(result.score).toBe(1000);
    expect(result.kills).toBe(2);
    expect(result.chests).toBe(1);
    expect(result.killScore).toBe(120);
    expect(result.chestScore).toBe(300);
    expect(result.lootScore).toBe(580);
    expect(result.timePlayed).toBe(TREASURE_DURATION);
    expect(result.rank).toBe(2);
    // Этап 7В: поля экрана итогов Арены.
    expect(result.maxLevel).toBe(1);
    expect(result.contracts).toBe(0);
    expect(result.coins).toBe(0);
    expect(result.xp).toBe(0);
    expect(result.trophies).toBe(5);

    const standings = world.blitzStandings;
    expect(standings.length).toBe(2);
    expect(standings[0]?.isPlayer).toBe(false);
    expect(standings[0]?.score).toBe(1500);
    expect(standings[0]?.rank).toBe(1);
    expect(standings[1]?.isPlayer).toBe(true);
    expect(standings[1]?.score).toBe(1000);
    expect(standings[1]?.kills).toBe(2);
    expect(standings[1]?.chests).toBe(1);
    expect(standings[1]?.rank).toBe(2);
  }, 30000);
});
