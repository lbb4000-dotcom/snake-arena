import { describe, expect, it } from 'vitest';
import { Arena } from '../../src/core/arena';
import { BodyGrid } from '../../src/core/body-grid';
import { Rng } from '../../src/core/rng';
import { Actor } from '../../src/game/actor';
import { BotBrain, archetypeFor } from '../../src/game/bot';
import type { BotArchetype, BotContext } from '../../src/game/bot';
import { LootPool } from '../../src/game/loot';

const DT = 1 / 60;

function makeContext(
  arena: Arena,
  bodies: BodyGrid,
  loot: LootPool,
  actors: readonly Actor[],
): BotContext {
  return { arena, bodies, loot, actors, time: 0 };
}

describe('AI-боты: уклонение, цели и стабильность', () => {
  it('бот за 3 секунды не врезается в статичную стену из тела', () => {
    const arena = new Arena(2800);
    const bodies = new BodyGrid(128, 32768, 64);
    const loot = new LootPool('crystals');
    const bot = new Actor({ id: 0, isPlayer: false, x: -500, y: 0, angle: 0 });
    const wall = new Actor({
      id: 1,
      isPlayer: false,
      x: 0,
      y: 300,
      angle: Math.PI / 2,
      startLength: 600,
      speed: 0,
    });
    const actors = [bot, wall];
    const brain = new BotBrain(0, 42, 'survivor');
    const ctx = makeContext(arena, bodies, loot, actors);
    const ownerBuffer = new Int32Array(16);

    for (let step = 0; step < 180; step++) {
      ctx.time = step * DT;
      brain.think(bot, ctx, DT);
      bot.update(DT, ctx.time);
      wall.update(DT, ctx.time);
      bodies.begin();
      bodies.addSnake(bot.snake);
      bodies.addSnake(wall.snake);
      const hits = bodies.hitTestAll(
        bot.snake.x,
        bot.snake.y,
        bot.snake.headRadius,
        bot.snake.id,
        ownerBuffer,
      );
      expect(hits, `шаг ${step}: столкновение со стеной`).toBe(0);
    }
    expect(bot.snake.x).toBeLessThan(0);
  });

  it('hunter выбирает более слабую цель, а не ближайшую сильную', () => {
    const arena = new Arena(2800);
    const bodies = new BodyGrid(128, 32768, 64);
    const loot = new LootPool('crystals');
    const hunter = new Actor({ id: 0, isPlayer: false, x: 0, y: 0, angle: 0 });
    hunter.snake.grow(160);
    const strong = new Actor({ id: 1, isPlayer: false, x: 100, y: 0, angle: 0 });
    strong.snake.grow(360);
    const weak = new Actor({ id: 2, isPlayer: false, x: 300, y: 0, angle: 0 });
    const actors = [hunter, strong, weak];
    const brain = new BotBrain(0, 7, 'hunter');
    const ctx = makeContext(arena, bodies, loot, actors);
    bodies.begin();
    for (const actor of actors) bodies.addSnake(actor.snake);
    brain.think(hunter, ctx, 0.3);
    expect(brain.lastTargetId).toBe(2);

    const loneHunter = new Actor({ id: 0, isPlayer: false, x: 0, y: 0, angle: 0 });
    const loneCtx = makeContext(arena, bodies, loot, [loneHunter, strong]);
    const loneBrain = new BotBrain(0, 7, 'hunter');
    bodies.begin();
    bodies.addSnake(loneHunter.snake);
    bodies.addSnake(strong.snake);
    loneBrain.think(loneHunter, loneCtx, 0.3);
    expect(loneBrain.lastTargetId).toBe(-1);
  });

  it('hunter без более слабой цели ведёт себя как survivor и уходит от угрозы', () => {
    const arena = new Arena(2800);
    const bodies = new BodyGrid(128, 32768, 64);
    const loot = new LootPool('crystals');
    const hunter = new Actor({ id: 0, isPlayer: false, x: 0, y: 0, angle: -Math.PI / 2 });
    const threat = new Actor({
      id: 1,
      isPlayer: false,
      x: 300,
      y: 0,
      angle: Math.PI / 2,
      startLength: 600,
      speed: 0,
    });
    const actors = [hunter, threat];
    const brain = new BotBrain(0, 7, 'hunter');
    const ctx = makeContext(arena, bodies, loot, actors);
    const ownerBuffer = new Int32Array(16);

    bodies.begin();
    bodies.addSnake(hunter.snake);
    bodies.addSnake(threat.snake);
    brain.think(hunter, ctx, 0.3);
    expect(brain.lastTargetId).toBe(-1);
    expect(brain.lastSteerAngle).toBeCloseTo(-Math.PI, 7);

    const startDist = Math.hypot(hunter.snake.x - threat.snake.x, hunter.snake.y - threat.snake.y);
    for (let step = 0; step < 180; step++) {
      ctx.time = step * DT;
      brain.think(hunter, ctx, DT);
      hunter.update(DT, ctx.time);
      threat.update(DT, ctx.time);
      bodies.begin();
      bodies.addSnake(hunter.snake);
      bodies.addSnake(threat.snake);
      const hits = bodies.hitTestAll(
        hunter.snake.x,
        hunter.snake.y,
        hunter.snake.headRadius,
        hunter.snake.id,
        ownerBuffer,
      );
      expect(hits, `шаг ${step}: hunter врезался в угрозу`).toBe(0);
    }

    const endDist = Math.hypot(hunter.snake.x - threat.snake.x, hunter.snake.y - threat.snake.y);
    expect(endDist).toBeGreaterThan(startDist + 100);
  });

  it('collector поворачивает к ближайшему луту', () => {
    const arena = new Arena(2800);
    const bodies = new BodyGrid(128, 32768, 64);
    const loot = new LootPool('crystals');
    const collector = new Actor({ id: 0, isPlayer: false, x: 0, y: 0, angle: 0 });
    const item = loot.spawnCrystal(0, 200, 1, 10, 0);
    expect(item).not.toBeNull();
    const brain = new BotBrain(0, 13, 'collector');
    const ctx = makeContext(arena, bodies, loot, [collector]);
    bodies.begin();
    bodies.addSnake(collector.snake);
    brain.think(collector, ctx, 0.3);
    expect(brain.lastSteerAngle).toBeCloseTo(Math.PI / 2, 5);
  });

  it('одинаковый сид даёт одинаковые решения и траекторию', () => {
    function run(): { x: number; y: number; angle: number; steer: number } {
      const arena = new Arena(2800);
      const bodies = new BodyGrid(128, 32768, 64);
      const loot = new LootPool('crystals');
      const bot = new Actor({ id: 3, isPlayer: false, x: 0, y: 0, angle: 0.3 });
      loot.spawnCrystal(200, 200, 1, 10, 0);
      loot.spawnCoin(-200, 150, 0);
      const brain = new BotBrain(3, 77, 'collector');
      const ctx = makeContext(arena, bodies, loot, [bot]);
      for (let step = 0; step < 200; step++) {
        ctx.time = step * DT;
        brain.think(bot, ctx, DT);
        bot.update(DT, ctx.time);
        bodies.begin();
        bodies.addSnake(bot.snake);
      }
      return { x: bot.snake.x, y: bot.snake.y, angle: bot.snake.angle, steer: brain.lastSteerAngle };
    }
    const a = run();
    const b = run();
    expect(a).toEqual(b);
  });

  it('архетипы детерминированы по id и сиду', () => {
    const seen = new Set<BotArchetype>();
    for (let id = 0; id < 15; id++) {
      const first = archetypeFor(id, 12345);
      const second = archetypeFor(id, 12345);
      expect(first).toBe(second);
      seen.add(first);
    }
    expect(seen.size).toBeGreaterThanOrEqual(2);
  });

  it('не менее 90% ботов доживают 5 секунд в пустой арене', () => {
    let survived = 0;
    const seeds = 100;
    const bodies = new BodyGrid(128, 32768, 64);
    const loot = new LootPool('crystals');
    for (let seed = 0; seed < seeds; seed++) {
      const arena = new Arena(2800);
      const rng = new Rng(seed + 1);
      const spawn = { x: 0, y: 0 };
      const clamped = { x: 0, y: 0 };
      arena.randomPointInto(rng, spawn, 0.15);
      arena.clampInto(spawn.x, spawn.y, 300, clamped);
      const bot = new Actor({
        id: 0,
        isPlayer: false,
        x: clamped.x,
        y: clamped.y,
        angle: Math.atan2(-clamped.y, -clamped.x) + rng.range(-0.4, 0.4),
      });
      const brain = new BotBrain(0, seed + 1);
      const ctx = makeContext(arena, bodies, loot, [bot]);
      let alive = true;
      for (let step = 0; step < 300; step++) {
        ctx.time = step * DT;
        brain.think(bot, ctx, DT);
        bot.update(DT, ctx.time);
        bodies.begin();
        if (!arena.isInside(bot.snake.x, bot.snake.y, bot.snake.headRadius)) {
          alive = false;
          break;
        }
      }
      if (alive) survived++;
    }
    console.info(
      `[bot-survival] ${survived}/${seeds} ботов дожили 5 с ` +
        `(${((survived / seeds) * 100).toFixed(0)}%)`,
    );
    expect(survived / seeds).toBeGreaterThanOrEqual(0.9);
  }, 30000);
});
