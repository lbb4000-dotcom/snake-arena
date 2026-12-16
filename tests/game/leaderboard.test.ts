import { describe, expect, it } from 'vitest';
import { Actor } from '../../src/game/actor';
import { Leaderboard } from '../../src/game/leaderboard';
import { applyTrophyDelta, trophyDeltaForRun } from '../../src/game/progression';
import { World } from '../../src/game/world';

function makeActor(id: number, length: number, score: number, alive = true): Actor {
  const actor = new Actor({ id, isPlayer: false, x: id * 100, y: 0, angle: 0 });
  actor.snake.grow(length - actor.snake.length);
  actor.score = score;
  actor.alive = alive;
  return actor;
}

describe('Leaderboard: топ-5, корона и ранги', () => {
  it('сортирует по массе, затем по очкам, затем по id', () => {
    const actors = [
      makeActor(1, 500, 10),
      makeActor(2, 400, 50),
      makeActor(3, 400, 70),
      makeActor(4, 300, 0),
      makeActor(5, 300, 0),
      makeActor(6, 300, 0),
      makeActor(7, 200, 0),
      makeActor(8, 100, 0),
    ];
    const board = new Leaderboard();
    const player = actors[0] as Actor;
    board.update(actors, player);
    expect(board.count).toBe(5);
    expect([board.getId(0), board.getId(1), board.getId(2), board.getId(3), board.getId(4)]).toEqual([
      1, 3, 2, 4, 5,
    ]);
    expect(board.crownId).toBe(1);
    expect(board.playerRank).toBe(1);
    expect(board.getMass(0)).toBe(500);
    expect(board.getScore(1)).toBe(70);
  });

  it('ранг игрока учитывает всех живых, а не только топ-5', () => {
    const actors = [
      makeActor(10, 100, 0),
      makeActor(11, 600, 0),
      makeActor(12, 500, 0),
      makeActor(13, 400, 0),
      makeActor(14, 300, 0),
      makeActor(15, 200, 0),
    ];
    const board = new Leaderboard();
    board.update(actors, actors[0] as Actor);
    expect(board.playerRank).toBe(5);
  });

  it('мёртвый игрок получает ранг 0', () => {
    const actors = [makeActor(1, 300, 0), makeActor(2, 200, 0)];
    const board = new Leaderboard();
    board.update(actors, actors[0] as Actor);
    expect(board.playerRank).toBe(1);
    (actors[0] as Actor).alive = false;
    board.update(actors, actors[0] as Actor);
    expect(board.playerRank).toBe(0);
    expect(board.count).toBe(1);
    expect(board.crownId).toBe(2);
  });

  it('при полном равенстве порядок стабилен по id', () => {
    const actors = [
      makeActor(9, 300, 40),
      makeActor(2, 300, 40),
      makeActor(5, 300, 40),
      makeActor(7, 300, 40),
    ];
    const board = new Leaderboard();
    board.update(actors, actors[0] as Actor);
    expect([board.getId(0), board.getId(1), board.getId(2), board.getId(3)]).toEqual([
      2, 5, 7, 9,
    ]);
    expect(board.playerRank).toBe(4);
  });


  it('в режиме по очкам (Blitz) сортирует по очкам, затем по массе, затем по id', () => {
    const actors = [
      makeActor(1, 900, 10),
      makeActor(2, 200, 500),
      makeActor(3, 400, 500),
      makeActor(4, 100, 700),
    ];
    const board = new Leaderboard();
    board.update(actors, actors[0] as Actor, true);
    expect([board.getId(0), board.getId(1), board.getId(2), board.getId(3)]).toEqual([4, 3, 2, 1]);
    expect(board.getScore(0)).toBe(700);
    expect(board.playerRank).toBe(4);
  });

  it('get-методы проверяют диапазон', () => {
    const actors = [makeActor(1, 300, 0)];
    const board = new Leaderboard();
    board.update(actors, actors[0] as Actor);
    expect(() => board.getId(1)).toThrow(RangeError);
    expect(() => board.getMass(-1)).toThrow(RangeError);
    expect(() => board.getScore(5)).toThrow(RangeError);
  });
});

describe('World: ранг на момент смерти (MINOR 7Б)', () => {
  const DT = 1 / 60;

  it('ранняя смерть в Топ-5: rankAtDeath сохраняет ранг, даже если лидерборд уже 0; сброс при респавне', () => {
    const world = new World({
      seed: 7801,
      botCount: 0,
      lootTarget: 0,
      arenaRadius: 60000,
      mode: 'classic',
    });
    const player = world.player;
    player.invulnUntil = 9999;
    for (let i = 0; i < 18; i++) world.step(DT);
    expect(world.leaderboard.playerRank).toBe(1);
    expect(world.runStats.aliveTime).toBeLessThan(30);

    world.killActor(player);
    expect(world.rankAtDeath).toBe(1);
    // Кадр обновления лидерборда после смерти обнуляет живой ранг,
    // но ранг смерти остаётся для расчёта кубков.
    for (let i = 0; i < 18; i++) world.step(DT);
    expect(world.leaderboard.playerRank).toBe(0);
    expect(world.rankAtDeath).toBe(1);
    expect(
      trophyDeltaForRun({
        mode: 'classic',
        timePlayed: world.runStats.aliveTime,
        rank: world.rankAtDeath,
      }),
    ).toBe(0);

    // Респавн classic начинает новый забег и сбрасывает ранг смерти.
    for (let i = 0; i < 200 && !player.alive; i++) world.step(DT);
    expect(player.alive).toBe(true);
    expect(world.rankAtDeath).toBe(0);
  });

  it('ранняя смерть вне Топ-5 даёт −10 кубков (пол 0)', () => {
    const world = new World({
      seed: 7802,
      botCount: 6,
      lootTarget: 0,
      arenaRadius: 60000,
      mode: 'classic',
    });
    const player = world.player;
    player.invulnUntil = 9999;
    for (let i = 1; i < world.actors.length; i++) {
      const bot = world.actors[i] as Actor;
      bot.snake.grow(400);
    }
    for (let i = 0; i < 18; i++) world.step(DT);
    expect(world.leaderboard.playerRank).toBe(7);
    expect(world.runStats.aliveTime).toBeLessThan(30);
    world.killActor(player);
    expect(world.rankAtDeath).toBe(7);
    const delta = trophyDeltaForRun({
      mode: 'classic',
      timePlayed: world.runStats.aliveTime,
      rank: world.rankAtDeath,
    });
    expect(delta).toBe(-10);
    expect(applyTrophyDelta(0, delta)).toBe(0);
    expect(applyTrophyDelta(5, delta)).toBe(0);
    expect(applyTrophyDelta(50, delta)).toBe(40);
  });
});