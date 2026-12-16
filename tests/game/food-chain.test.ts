import { describe, expect, it } from 'vitest';
import { Arena } from '../../src/core/arena';
import { BodyGrid } from '../../src/core/body-grid';
import { Actor } from '../../src/game/actor';
import { BotBrain } from '../../src/game/bot';
import type { BotContext } from '../../src/game/bot';
import { LootPool } from '../../src/game/loot';
import { RESPAWN_DELAY } from '../../src/game/actor';
import { World } from '../../src/game/world';

const DT = 1 / 60;

function makeWorld(botCount = 1): World {
  return new World({
    seed: 771,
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

/** 7Б: гасит детерминированные предложения перков (выбор слота 0) до шага. */
function resolvePerks(world: World): void {
  for (let i = 0; i < 4; i++) {
    if (!world.perks.awaitingChoice) world.pollPerkOffer();
    if (!world.perks.awaitingChoice) break;
    world.choosePerk(0);
  }
}

/** Раскладывает историю тела змеи по прямой и останавливает её. */
function placeBody(actor: Actor, x: number, y: number, angle: number, length: number): void {
  actor.brain = null;
  actor.baseSpeed = 0;
  actor.snake.reset({
    x,
    y,
    angle,
    speed: 160,
    turnRate: 0,
    thickness: 22,
    startLength: length,
  });
  const steps = Math.ceil(length / (160 * DT)) + 4;
  for (let i = 0; i < steps; i++) actor.snake.update(DT);
  actor.snake.speed = 0;
}

function bodyPoint(actor: Actor, distance: number): { x: number; y: number } {
  const out = { x: 0, y: 0 };
  if (!actor.snake.getBodyPointAtDistance(distance, out)) {
    throw new Error(`нет точки тела на расстоянии ${distance}`);
  }
  return out;
}

function countLoot(world: World): { crystals: number; coins: number } {
  let crystals = 0;
  let coins = 0;
  world.loot.forEachActive((item) => {
    if (item.kind === 'crystal') crystals++;
    else if (item.kind === 'coin') coins++;
  });
  return { crystals, coins };
}

describe('Пищевая цепочка: большой ест маленького (разница ≥2 уровня)', () => {
  it('игрок Ур.3 лоб в лоб пожирает бота Ур.1 без урона: лут, монеты, убийство', () => {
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
      startLength: 430,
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

    expect(player.level).toBe(3);
    expect(bot.level).toBe(1);
    resolvePerks(world);
    world.step(DT);

    expect(player.alive).toBe(true);
    expect(player.snake.length).toBe(430);
    expect(player.kills).toBe(1);
    expect(player.killScore).toBe(50 + Math.floor(240 / 10));
    expect(player.score).toBe(50 + Math.floor(240 / 10));
    expect(bot.alive).toBe(false);
    const loot = countLoot(world);
    expect(loot.crystals).toBeGreaterThan(0);
    expect(loot.coins).toBeGreaterThan(0);
  });

  it('голова крупного игрока в теле мелкого бота — бот съеден без урона', () => {
    const world = makeWorld(1);
    const player = world.player;
    const bot = world.actors[1] as Actor;
    placeBody(bot, 1000, 0, Math.PI, 240);
    const point = bodyPoint(bot, 120);
    stopActor(player);
    player.snake.reset({
      x: point.x,
      y: point.y,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: 22,
      startLength: 430,
    });
    player.invulnUntil = 0;
    bot.invulnUntil = 0;
    expect(player.level).toBe(3);
    expect(bot.level).toBe(1);

    resolvePerks(world);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(player.snake.length).toBe(430);
    expect(player.kills).toBe(1);
    expect(bot.alive).toBe(false);
    expect(countLoot(world).crystals).toBeGreaterThan(0);
  });

  it('голова мелкого бота в теле крупного игрока — бот съеден игроком', () => {
    const world = makeWorld(1);
    const player = world.player;
    const bot = world.actors[1] as Actor;
    placeBody(player, 1000, 0, Math.PI, 430);
    const point = bodyPoint(player, 260);
    stopActor(bot);
    bot.snake.reset({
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
    expect(player.level).toBe(3);
    expect(bot.level).toBe(1);

    resolvePerks(world);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(player.kills).toBe(1);
    expect(bot.alive).toBe(false);
    expect(player.snake.length).toBe(430);
  });

  it('разница <2 уровня сохраняет прежнюю подрезку хвоста (не поедание)', () => {
    const world = makeWorld(1);
    const player = world.player;
    const bot = world.actors[1] as Actor;
    placeBody(player, 1000, 0, Math.PI, 430); // Ур. 3
    const point = bodyPoint(player, 260);
    stopActor(bot);
    bot.snake.reset({
      x: point.x,
      y: point.y,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: 22,
      startLength: 320, // Ур. 2
    });
    player.invulnUntil = 0;
    bot.invulnUntil = 0;
    expect(player.level).toBe(3);
    expect(bot.level).toBe(2);

    resolvePerks(world);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(bot.alive).toBe(true);
    expect(player.kills).toBe(0);
    expect(bot.snake.length).toBe(240);
  });

  it('лоб в лоб при разнице в 1 уровень решает длина (прежние правила)', () => {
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
      startLength: 430,
    });
    bot.snake.reset({
      x: 10,
      y: 0,
      angle: Math.PI,
      speed: 0,
      turnRate: 0,
      thickness: 22,
      startLength: 320,
    });
    player.invulnUntil = 0;
    bot.invulnUntil = 0;
    resolvePerks(world);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(bot.alive).toBe(false);
    expect(player.kills).toBe(1);
  });
});

describe('Пищевая цепочка: опасный хищник (бот на ≥2 уровня выше)', () => {
  function setupHeadOn(): { world: World; player: Actor; bot: Actor } {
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
      startLength: 600,
    });
    player.invulnUntil = 0;
    bot.invulnUntil = 0;
    return { world, player, bot };
  }

  it('контакт с хищником Ур.4 убивает игрока Ур.1 (обычная смерть и респавн)', () => {
    const { world, player, bot } = setupHeadOn();
    expect(player.level).toBe(1);
    expect(bot.level).toBe(4);
    resolvePerks(world);
    world.step(DT);
    expect(player.alive).toBe(false);
    expect(player.respawnIn).toBeGreaterThan(RESPAWN_DELAY - 0.1);
    expect(bot.alive).toBe(true);
    expect(bot.kills).toBe(1);
    expect(bot.score).toBe(50 + Math.floor(240 / 10));
  });

  it('щит спасает игрока от хищника: расход щита, отскок и неуязвимость', () => {
    const { world, player, bot } = setupHeadOn();
    player.shieldCharges = 1;
    resolvePerks(world);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(player.shieldCharges).toBe(0);
    expect(player.invulnUntil).toBeGreaterThan(world.time);
    expect(bot.kills).toBe(0);
  });

  it('неуязвимость защищает игрока от хищника', () => {
    const { world, player, bot } = setupHeadOn();
    player.invulnUntil = world.time + 5;
    resolvePerks(world);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(bot.kills).toBe(0);
  });

  it('голова игрока в теле хищника — смерть по обычным правилам', () => {
    const world = makeWorld(1);
    const player = world.player;
    const bot = world.actors[1] as Actor;
    placeBody(bot, 0, 0, 0, 600); // Ур. 4
    const point = bodyPoint(bot, 150);
    stopActor(player);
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
    expect(player.alive).toBe(false);
    expect(bot.kills).toBe(1);
  });
});

describe('Пищевая цепочка: боты учитывают уровни', () => {
  function context(actors: readonly Actor[]): BotContext {
    const arena = new Arena(2800);
    const bodies = new BodyGrid(128, 32768, 64);
    const loot = new LootPool('crystals');
    bodies.begin();
    for (const actor of actors) bodies.addSnake(actor.snake);
    return { arena, bodies, loot, actors, time: 0 };
  }

  it('бот-хищник Ур.3 преследует добычу Ур.1 (hunter наводится на игрока)', () => {
    const player = new Actor({ id: 0, isPlayer: true, x: 200, y: 0, angle: 0 });
    const bot = new Actor({ id: 1, isPlayer: false, x: 0, y: 0, angle: 0 });
    bot.snake.grow(190); // 430 → Ур. 3
    expect(bot.level).toBe(3);
    expect(player.level).toBe(1);
    const brain = new BotBrain(1, 7, 'hunter');
    brain.think(bot, context([player, bot]), 0.3);
    expect(brain.lastPreyId).toBe(0);
    expect(brain.lastTargetId).toBe(0);
    expect(Math.abs(brain.lastSteerAngle)).toBeLessThan(0.6);
  });

  it('не-hunter бот-хищник тоже не игнорирует добычу (collector тянется к цели)', () => {
    const player = new Actor({ id: 0, isPlayer: true, x: 260, y: 0, angle: 0 });
    const bot = new Actor({ id: 1, isPlayer: false, x: 0, y: 0, angle: 0 });
    bot.snake.grow(190); // Ур. 3
    const brain = new BotBrain(1, 9, 'collector');
    brain.think(bot, context([player, bot]), 0.3);
    expect(brain.lastPreyId).toBe(0);
    expect(Math.abs(brain.lastSteerAngle)).toBeLessThan(0.9);
  });

  it('бот-добыча Ур.1 видит хищника Ур.3 и уходит от него', () => {
    const predator = new Actor({ id: 2, isPlayer: false, x: 220, y: 0, angle: Math.PI });
    predator.snake.grow(190); // Ур. 3
    const prey = new Actor({ id: 1, isPlayer: false, x: 0, y: 0, angle: Math.PI });
    expect(prey.level).toBe(1);
    expect(predator.level).toBe(3);
    const brain = new BotBrain(1, 5, 'survivor');
    brain.think(prey, context([prey, predator]), 0.3);
    expect(brain.lastPredatorId).toBe(2);
    expect(Math.abs(brain.lastSteerAngle - Math.PI)).toBeLessThan(0.3);
  });
});
