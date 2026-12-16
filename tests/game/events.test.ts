import { describe, expect, it } from 'vitest';
import { Arena } from '../../src/core/arena';
import { Rng } from '../../src/core/rng';
import { angleDelta } from '../../src/core/math';
import { Actor } from '../../src/game/actor';
import {
  CHEST_COINS,
  CHEST_DECAY_RATE,
  CHEST_HOLD_TIME,
  CHEST_REWARD_SCORE,
  CHEST_SPAWN_FRACTION,
  EventDirector,
  FRENZY_DURATION,
  METEOR_ANGLE_HALF,
  METEOR_COUNT,
  METEOR_R_MAX,
  METEOR_R_MIN,
  METEOR_SCORE_PER_MASS,
  TREASURE_DURATION,
} from '../../src/game/events';
import type { EventKind } from '../../src/game/events';
import { LootPool } from '../../src/game/loot';
import { World } from '../../src/game/world';

const DT = 1 / 60;

interface Fixture {
  director: EventDirector;
  arena: Arena;
  loot: LootPool;
  player: Actor;
  actors: Actor[];
}

function makeFixture(
  seed: number,
  mode: 'classic' | 'treasure' = 'classic',
  botCount = 0,
): Fixture {
  const rng = new Rng(seed);
  const arena = new Arena(2800);
  const loot = new LootPool('crystals', 900);
  const player = new Actor({ id: 0, isPlayer: true, x: 0, y: 0, angle: 0 });
  const actors: Actor[] = [player];
  for (let id = 1; id <= botCount; id++) {
    actors.push(
      new Actor({ id, isPlayer: false, x: id * 500 - 1000, y: 0, angle: 0 }),
    );
  }
  const director = new EventDirector(rng, arena, actors, player, loot, mode);
  return { director, arena, loot, player, actors };
}

interface ScheduleResult {
  starts: number[];
  kinds: EventKind[];
}

/** Двигает директор и удерживает игрока на сундуке, чтобы расписание шло дальше. */
function runSchedule(
  seed: number,
  seconds: number,
  mode: 'classic' | 'treasure' = 'classic',
): ScheduleResult {
  const { director, player } = makeFixture(seed, mode, 2);
  const starts: number[] = [];
  const kinds: EventKind[] = [];
  let previous: EventKind | null = director.lastKind;
  let time = 0;
  const dt = 0.1;
  while (time < seconds) {
    time += dt;
    director.step(dt, time);
    if (director.activeKind === 'chest') {
      const chest = director.chestState;
      player.snake.reset({
        x: chest.x,
        y: chest.y,
        angle: 0,
        speed: 160,
        turnRate: 3.2,
        thickness: 22,
        startLength: 240,
      });
    }
    director.updateChest(dt, time);
    const current = director.lastKind;
    if (current !== null && current !== previous) {
      starts.push(time);
      kinds.push(current);
      previous = current;
    }
  }
  return { starts, kinds };
}

function actorById(world: World, id: number): Actor {
  for (let i = 0; i < world.actors.length; i++) {
    const actor = world.actors[i] as Actor;
    if (actor.snake.id === id) return actor;
  }
  throw new Error(`actor ${id} не найден`);
}

describe('События: расписание, баннер и метки', () => {
  it('первое событие через 45 с, далее интервал 45–60 с, без повтора подряд', () => {
    const { starts, kinds } = runSchedule(101, 500);
    expect(starts.length).toBeGreaterThanOrEqual(8);
    expect(starts[0] as number).toBeGreaterThanOrEqual(45);
    expect(starts[0] as number).toBeLessThanOrEqual(45.2);
    for (let i = 1; i < starts.length; i++) {
      const gap = (starts[i] as number) - (starts[i - 1] as number);
      expect(gap).toBeGreaterThanOrEqual(45 - 0.1 - 1e-9);
      expect(gap).toBeLessThanOrEqual(60 + 0.1 + 1e-9);
      expect(kinds[i]).not.toBe(kinds[i - 1]);
    }
    expect(kinds).not.toContain('compression');
  });

  it('баннер живёт 3.5 с (этап 7А), метка держится всё событие', () => {
    const { director } = makeFixture(102);
    director.startEvent('frenzy', 10);
    expect(director.bannerKind).toBe('frenzy');
    expect(director.bannerTitle.length).toBeGreaterThan(0);
    expect(director.bannerSubtitle.length).toBeGreaterThan(0);
    expect(director.bannerTimer).toBe(3.5);
    expect(director.markerKind).toBe('frenzy');
    expect(director.timeLeft).toBeCloseTo(FRENZY_DURATION, 6);

    director.step(1, 11);
    expect(director.bannerTimer).toBeCloseTo(2.5, 6);
    expect(director.isFrenzyActive()).toBe(true);

    director.step(2.6, 13.6);
    expect(director.bannerTimer).toBe(0);
    expect(director.bannerKind).toBeNull();
    expect(director.markerKind).toBe('frenzy');

    director.step(6.5, 20.1);
    expect(director.isFrenzyActive()).toBe(false);
    expect(director.activeKind).toBeNull();
    expect(director.markerKind).toBe('');
    expect(director.eventState.timeLeft).toBe(0);
  });

  it('campaign создаётся без RangeError (детали — campaign.test.ts)', () => {
    expect(() => new World({ seed: 1, mode: 'campaign' })).not.toThrow();
  });
});

describe('Метеорит', () => {
  it('60 кристаллов за 6 с в секторе ±35°, радиус 900–2200, масса 2–4', () => {
    const { director, arena, loot } = makeFixture(103);
    director.startEvent('meteor', 0);
    const baseAngle = Math.atan2(director.markerY, director.markerX);
    expect(director.markerKind).toBe('meteor');

    for (let i = 0; i < 60; i++) director.step(DT, (i + 1) * DT);
    let early = 0;
    loot.forEachActive((item) => {
      if (item.kind === 'crystal') early++;
    });
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(20);

    for (let i = 60; i < 420; i++) director.step(DT, (i + 1) * DT);
    expect(director.activeKind).toBeNull();

    let count = 0;
    loot.forEachActive((item) => {
      if (item.kind !== 'crystal') return;
      count++;
      const dist = Math.hypot(item.x, item.y);
      expect(dist).toBeGreaterThanOrEqual(METEOR_R_MIN - 1e-6);
      expect(dist).toBeLessThanOrEqual(METEOR_R_MAX + 1e-6);
      expect(arena.isInside(item.x, item.y, 0)).toBe(true);
      expect(item.mass).toBeGreaterThanOrEqual(2);
      expect(item.mass).toBeLessThanOrEqual(4);
      expect(item.score).toBe(item.mass * METEOR_SCORE_PER_MASS);
      const angle = Math.atan2(item.y, item.x);
      expect(Math.abs(angleDelta(baseAngle, angle))).toBeLessThanOrEqual(
        METEOR_ANGLE_HALF + 1e-6,
      );
    });
    expect(count).toBe(METEOR_COUNT);
  });
});

describe('Сундук', () => {
  it('точка спавна r ≤ 0.6R, прогресс 0, активный маркер', () => {
    const { director, arena } = makeFixture(104);
    director.startEvent('chest', 20);
    const chest = director.chestState;
    expect(chest.active).toBe(true);
    expect(chest.progress).toBe(0);
    expect(chest.wrapped).toBe(false);
    expect(Math.hypot(chest.x, chest.y)).toBeLessThanOrEqual(
      arena.radius * CHEST_SPAWN_FRACTION + 1e-9,
    );
    expect(director.markerKind).toBe('chest');
    expect(director.markerX).toBeCloseTo(chest.x, 6);
    expect(director.markerY).toBeCloseTo(chest.y, 6);
  });

  it('в радиусе 60 px прогресс +1/2.5 с, вне радиуса убывает 0.15/с', () => {
    const { director, player } = makeFixture(105);
    director.startEvent('chest', 30);
    const chest = director.chestState;

    player.snake.reset({
      x: chest.x,
      y: chest.y,
      angle: 0,
      speed: 160,
      turnRate: 3.2,
      thickness: 22,
      startLength: 240,
    });
    director.updateChest(1, 31);
    expect(director.chestState.wrapped).toBe(false);
    expect(director.chestState.progress).toBeCloseTo(1 / CHEST_HOLD_TIME, 6);

    player.snake.reset({
      x: chest.x + 500,
      y: chest.y,
      angle: 0,
      speed: 160,
      turnRate: 3.2,
      thickness: 22,
      startLength: 240,
    });
    director.updateChest(1, 32);
    expect(director.chestState.progress).toBeCloseTo(1 / CHEST_HOLD_TIME - CHEST_DECAY_RATE, 6);
    director.updateChest(2, 34);
    expect(director.chestState.progress).toBe(0);
  });

  it('обвивание телом (≥270° в радиусе 90 px) ускоряет прогресс ×2', () => {
    const { director, player } = makeFixture(106);
    director.startEvent('chest', 35);
    const chest = director.chestState;
    const radius = 50;

    player.snake.reset({
      x: chest.x + radius,
      y: chest.y,
      angle: Math.PI / 2,
      speed: 160,
      turnRate: 3.2,
      thickness: 22,
      startLength: 0,
    });
    player.snake.grow(900);
    for (let i = 0; i < 180; i++) {
      player.snake.steerTo(player.snake.angle + Math.PI / 2);
      player.snake.update(DT);
    }
    // Голова на окружности радиуса 50 < 60 — удержание, тело обвило сундук.
    director.updateChest(0.1, 36);
    expect(director.chestState.wrapped).toBe(true);
    expect(director.chestState.progress).toBeCloseTo(2 / CHEST_HOLD_TIME * 0.1, 6);
  });

  it('награда ровно один раз: +300 очков, 30 монет и зелье', () => {
    const { director, player, loot } = makeFixture(107);
    director.startEvent('chest', 40);
    const chest = director.chestState;
    player.snake.reset({
      x: chest.x,
      y: chest.y,
      angle: 0,
      speed: 160,
      turnRate: 3.2,
      thickness: 22,
      startLength: 240,
    });
    const before = player.score;
    let steps = 0;
    while (director.chestState.active && steps < 100) {
      steps++;
      director.updateChest(0.1, 40 + steps * 0.1);
    }
    expect(director.chestState.active).toBe(false);
    expect(steps).toBeGreaterThanOrEqual(25);
    expect(steps).toBeLessThanOrEqual(26);
    expect(player.score - before).toBe(CHEST_REWARD_SCORE);
    expect(player.chests).toBe(1);
    expect(player.chestScore).toBe(CHEST_REWARD_SCORE);
    expect(director.activeKind).toBeNull();
    expect(director.bannerTitle).toBe('Сундук открыт!');

    let coins = 0;
    let potions = 0;
    loot.forEachActive((item) => {
      if (item.kind === 'coin') coins++;
      if (item.kind === 'potion') potions++;
    });
    expect(coins).toBe(CHEST_COINS);
    expect(potions).toBe(1);

    const score = player.score;
    const lootCount = loot.activeCount;
    director.updateChest(1, 100);
    expect(player.score).toBe(score);
    expect(loot.activeCount).toBe(lootCount);
  });

  it('авто-закрытие через 20 с без награды, затем стартует следующее событие', () => {
    const { director, player, loot } = makeFixture(109, 'classic', 2);
    director.startEvent('chest', 0);
    const chest = director.chestState;
    player.snake.reset({
      x: chest.x + 500,
      y: chest.y,
      angle: 0,
      speed: 160,
      turnRate: 3.2,
      thickness: 22,
      startLength: 240,
    });
    const score = player.score;
    const lootCount = loot.activeCount;
    let time = 0;
    const dt = 0.1;

    for (let i = 0; i < 199; i++) {
      time += dt;
      director.step(dt, time);
      director.updateChest(dt, time);
    }
    expect(director.chestState.active).toBe(true);
    expect(director.chestState.progress).toBe(0);

    time += dt;
    director.step(dt, time);
    director.updateChest(dt, time);
    expect(director.chestState.active).toBe(false);
    expect(director.activeKind).toBeNull();
    expect(player.score).toBe(score);
    expect(loot.activeCount).toBe(lootCount);

    let steps = 0;
    while (director.activeKind === null && steps < 400) {
      time += dt;
      director.step(dt, time);
      director.updateChest(dt, time);
      steps++;
    }
    expect(director.activeKind).not.toBeNull();
    expect(director.activeKind).not.toBe('chest');
    expect(steps).toBeGreaterThan(0);
  });
});

describe('Охота за головой', () => {
  it('выбирает самого жирного бота, живёт 20 с, маркер следует за целью', () => {
    const { director, actors } = makeFixture(108, 'classic', 3);
    const fat = actors[1] as Actor;
    fat.snake.grow(300);
    director.startEvent('bounty', 60);
    expect(director.isBountyActive()).toBe(true);
    expect(director.getBountyTargetId()).toBe(fat.snake.id);
    expect(director.markerKind).toBe('bounty');
    expect(director.markerX).toBeCloseTo(fat.snake.x, 6);

    for (let i = 0; i < 39; i++) director.step(0.5, 60 + (i + 1) * 0.5);
    expect(director.isBountyActive()).toBe(true);
    director.step(0.5, 80.5);
    expect(director.isBountyActive()).toBe(false);
    expect(director.activeKind).toBeNull();
  });

  it('игрок получает ×3 за цель и обычную награду за другого бота', () => {
    const world = new World({ seed: 301, botCount: 3, lootTarget: 0 });
    world.startEvent('bounty');
    const targetId = world.bountyTargetId;
    expect(targetId).toBeGreaterThan(0);
    const target = actorById(world, targetId);

    const otherId = targetId === 1 ? 2 : 1;
    const other = actorById(world, otherId);
    const otherReward = 50 + Math.floor(other.mass / 10);
    const beforeOther = world.player.score;
    world.killActor(other, world.player);
    expect(world.player.score - beforeOther).toBe(otherReward);

    target.snake.grow(400);
    const mass = target.mass;
    const base = 50 + Math.floor(mass / 10);
    const beforeTarget = world.player.score;
    const kills = world.player.kills;
    world.killActor(target, world.player);
    expect(world.player.score - beforeTarget).toBe(base * 3);
    expect(world.player.kills).toBe(kills + 1);
    expect(world.eventState.activeKind).not.toBe('bounty');
    expect(world.isBountyActive).toBe(false);
  });
});

describe('Безумная лихорадка', () => {
  it('10 с бесплатного буста всем: скорость ×1.75 без траты энергии', () => {
    const world = new World({
      seed: 401,
      botCount: 0,
      lootTarget: 0,
      arenaRadius: 60000,
    });
    world.startEvent('frenzy');
    const energy = world.player.energy;
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(0.05);
    expect(world.isFrenzyActive).toBe(true);
    expect(world.eventState.activeKind).toBe('frenzy');
    expect(world.player.snake.speed).toBeCloseTo(160 * 1.75, 5);
    expect(world.player.boostActive).toBe(true);
    expect(world.player.energy).toBe(energy);

    for (let i = 0; i < 200; i++) world.step(0.05);
    expect(world.isFrenzyActive).toBe(false);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(0.05);
    expect(world.player.snake.speed).toBeCloseTo(160, 5);
    expect(world.player.boostActive).toBe(false);
  });

  it('пополнение лута ×2', () => {
    function run(frenzy: boolean): number {
      const world = new World({
        seed: 402,
        botCount: 0,
        lootTarget: 100,
        arenaRadius: 60000,
      });
      world.loot.clear();
      if (frenzy) world.startEvent('frenzy');
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(0.05);
      return world.loot.activeCount;
    }
    expect(run(false)).toBe(2);
    expect(run(true)).toBe(4);
  });
});

describe('Королевское сжатие', () => {
  it('разрешено только в treasure в последние 30 с', () => {
    const treasure = makeFixture(501, 'treasure');
    expect(treasure.director.canStartCompression(149.99)).toBe(false);
    expect(treasure.director.canStartCompression(150)).toBe(true);
    expect(treasure.director.canStartCompression(180)).toBe(true);
    const classic = makeFixture(502, 'classic');
    expect(classic.director.canStartCompression(999)).toBe(false);
  });

  it('в treasure выбирается по расписанию только после 150 с', () => {
    const { starts, kinds } = runSchedule(8, 180, 'treasure');
    const index = kinds.indexOf('compression');
    expect(index).toBeGreaterThanOrEqual(0);
    expect(starts[index] as number).toBeGreaterThanOrEqual(150 - 0.1 - 1e-9);
    expect(starts[index] as number).toBeLessThan(180);
  });

  it('20 с: радиус монотонно к max(1700, 0.62R), акторы и лут внутри, затем фиксация', () => {
    const { director, arena, loot, actors } = makeFixture(503, 'treasure', 1);
    const outer = actors[1] as Actor;
    outer.snake.reset({
      x: 2700,
      y: 0,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: 22,
      startLength: 240,
    });
    const item = loot.spawnCrystal(2750, 0, 1, 10, 0);
    expect(item).not.toBeNull();
    if (item === null) return;

    director.startEvent('compression', 150);
    expect(director.isCompressionActive()).toBe(true);
    const start = arena.radius;
    const target = Math.max(1700, start * 0.62);
    let previous = start;
    for (let i = 0; i < 200; i++) {
      director.step(0.1, 150 + (i + 1) * 0.1);
      expect(arena.radius).toBeLessThanOrEqual(previous + 1e-9);
      previous = arena.radius;
    }
    expect(arena.radius).toBeCloseTo(target, 6);
    expect(director.isCompressionActive()).toBe(false);
    expect(director.activeKind).toBeNull();

    for (let i = 0; i < actors.length; i++) {
      const actor = actors[i] as Actor;
      if (!actor.alive) continue;
      expect(Math.hypot(actor.snake.x, actor.snake.y)).toBeLessThanOrEqual(
        arena.radius + 1e-6,
      );
    }
    expect(Math.hypot(item.x, item.y)).toBeLessThanOrEqual(
      arena.radius - item.radius + 1e-6,
    );

    const fixed = arena.radius;
    director.step(1, 200);
    expect(arena.radius).toBe(fixed);
  });
});

describe('Режимы: treasure и classic', () => {
  it('treasure: 180 с, finished, timeLeft 0, result и остановка мира', () => {
    const world = new World({
      seed: 701,
      botCount: 0,
      lootTarget: 0,
      arenaRadius: 60000,
      mode: 'treasure',
    });
    expect(world.timeLeft).toBe(TREASURE_DURATION);
    let steps = 0;
    while (!world.finished && steps < 12000) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
      steps++;
    }
    expect(world.finished).toBe(true);
    expect(world.timeLeft).toBe(0);
    expect(steps).toBeGreaterThanOrEqual(10800);
    expect(steps).toBeLessThanOrEqual(10801);

    const result = world.result;
    expect(result.rank).toBe(1);
    expect(result.score).toBe(world.player.score);
    expect(result.mass).toBe(world.player.snake.length);
    expect(result.kills).toBe(world.player.kills);

    const hash = world.stateHash();
    const time = world.time;
    const x = world.player.snake.x;
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(1);
    expect(world.time).toBe(time);
    expect(world.player.snake.x).toBe(x);
    expect(world.stateHash()).toBe(hash);
  }, 30000);

  it('treasure: lootTarget ×2 с потолком 900 и пополнение ×2', () => {
    const classic = new World({
      seed: 601,
      botCount: 0,
      lootTarget: 50,
      arenaRadius: 60000,
    });
    const treasure = new World({
      seed: 601,
      botCount: 0,
      lootTarget: 50,
      arenaRadius: 60000,
      mode: 'treasure',
    });
    expect(classic.lootTarget).toBe(50);
    expect(treasure.lootTarget).toBe(100);
    expect(
      new World({ seed: 1, botCount: 0, lootTarget: 600, mode: 'treasure' }).lootTarget,
    ).toBe(900);

    classic.loot.clear();
    treasure.loot.clear();
    if (classic.perks.awaitingChoice) classic.choosePerk(0);
    classic.step(0.05);
    if (treasure.perks.awaitingChoice) treasure.choosePerk(0);
    treasure.step(0.05);
    expect(classic.loot.activeCount).toBe(2);
    expect(treasure.loot.activeCount).toBe(4);
  });

  it('classic: таймера нет, >180 с мир не завершается', () => {
    const world = new World({
      seed: 702,
      botCount: 0,
      lootTarget: 0,
      arenaRadius: 60000,
    });
    for (let i = 0; i < 11000; i++) world.step(DT);
    expect(world.time).toBeGreaterThan(TREASURE_DURATION);
    expect(world.finished).toBe(false);
    expect(world.timeLeft).toBe(0);
    expect(world.result).toEqual({
      score: 0,
      mass: 0,
      rank: 0,
      kills: 0,
      chests: 0,
      killScore: 0,
      chestScore: 0,
      lootScore: 0,
      timePlayed: 0,
      maxLevel: 0,
      contracts: 0,
      coins: 0,
      xp: 0,
      trophies: 0,
    });
  }, 30000);
});

describe('Детерминизм и стабильность событий', () => {
  it('два мира с одним сидом: 900 шагов с событиями дают одинаковый stateHash', () => {
    const a = new World({ seed: 42, botCount: 4, lootTarget: 100 });
    const b = new World({ seed: 42, botCount: 4, lootTarget: 100 });
    a.startEvent('meteor');
    b.startEvent('meteor');
    for (let i = 0; i < 900; i++) {
      const steer = Math.sin(i * 0.05) * 0.9;
      a.setPlayerSteer(steer);
      b.setPlayerSteer(steer);
      a.setPlayerBoost(i % 180 < 40);
      b.setPlayerBoost(i % 180 < 40);
      if (i === 300) {
        a.startEvent('frenzy');
        b.startEvent('frenzy');
      }
      if (i === 600) {
        a.startEvent('chest');
        b.startEvent('chest');
      }
      if (a.perks.awaitingChoice) a.choosePerk(0);
      a.step(DT);
      if (b.perks.awaitingChoice) b.choosePerk(0);
      b.step(DT);
      expect(a.stateHash()).toBe(b.stateHash());
    }
  }, 20000);

  it('stateHash включает режим и состояние сундука', () => {
    const classic = new World({ seed: 901, botCount: 0, lootTarget: 0 });
    const treasure = new World({
      seed: 901,
      botCount: 0,
      lootTarget: 0,
      mode: 'treasure',
    });
    expect(classic.stateHash()).not.toBe(treasure.stateHash());

    const a = new World({ seed: 902, botCount: 0, lootTarget: 0 });
    const b = new World({ seed: 902, botCount: 0, lootTarget: 0 });
    expect(a.stateHash()).toBe(b.stateHash());
    a.startEvent('chest');
    expect(a.stateHash()).not.toBe(b.stateHash());
  });

  it('1800 шагов с событиями: без NaN, без переполнения пула', () => {
    const world = new World({
      seed: 801,
      botCount: 5,
      lootTarget: 200,
      mode: 'treasure',
    });
    world.startEvent('meteor');
    for (let i = 0; i < 1800; i++) {
      if (i === 200) world.startEvent('frenzy');
      if (i === 500) world.startEvent('compression');
      world.setPlayerSteer(Math.sin(i * 0.03));
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(0.05);
    }
    for (let i = 0; i < world.actors.length; i++) {
      const actor = world.actors[i] as Actor;
      expect(Number.isFinite(actor.snake.x)).toBe(true);
      expect(Number.isFinite(actor.snake.y)).toBe(true);
      expect(Number.isFinite(actor.snake.angle)).toBe(true);
      expect(Number.isFinite(actor.snake.length)).toBe(true);
    }
    world.loot.forEachActive((item) => {
      expect(Number.isFinite(item.x)).toBe(true);
      expect(Number.isFinite(item.y)).toBe(true);
      expect(world.arena.isInside(item.x, item.y, item.radius)).toBe(true);
    });
    expect(world.loot.activeCount).toBeLessThanOrEqual(world.loot.capacity);
    expect(Number.isFinite(world.stateHash())).toBe(true);
  }, 30000);
});
