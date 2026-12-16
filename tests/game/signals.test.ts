import { describe, expect, it } from 'vitest';
import {
  SIGNAL_CAPACITY,
  SIGNAL_KINDS,
  SignalBuffer,
} from '../../src/game/signals';
import type { SignalKind } from '../../src/game/signals';
import { World } from '../../src/game/world';
import type { Actor } from '../../src/game/actor';

const DT = 1 / 60;

interface SignalRecord {
  kind: SignalKind;
  x: number;
  y: number;
  value: number;
}

function collect(buffer: SignalBuffer): SignalRecord[] {
  const out: SignalRecord[] = [];
  buffer.read((kind, x, y, value) => {
    out.push({ kind, x, y, value });
  });
  return out;
}

function drain(buffer: SignalBuffer): SignalRecord[] {
  const out: SignalRecord[] = [];
  buffer.drain((kind, x, y, value) => {
    out.push({ kind, x, y, value });
  });
  return out;
}

function ofKind(records: readonly SignalRecord[], kind: SignalKind): SignalRecord[] {
  return records.filter((record) => record.kind === kind);
}

function advanceUntil(world: World, predicate: () => boolean, maxSteps: number): number {
  let steps = 0;
  while (!predicate() && steps < maxSteps) {
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    steps++;
  }
  return steps;
}

describe('SignalBuffer: кольцевой буфер', () => {
  it('push/read сохраняют порядок, координаты и value; read не очищает', () => {
    const buffer = new SignalBuffer();
    buffer.push('crystal', 10, -20, 2);
    buffer.push('coin', 30, 40, 25);
    buffer.push('kill', -5.5, 6.25, 240);
    expect(buffer.size).toBe(3);
    expect(collect(buffer)).toEqual([
      { kind: 'crystal', x: 10, y: -20, value: 2 },
      { kind: 'coin', x: 30, y: 40, value: 25 },
      { kind: 'kill', x: -5.5, y: 6.25, value: 240 },
    ]);
    expect(collect(buffer)).toHaveLength(3);
  });

  it('drain отдаёт сигналы и очищает буфер; clear сбрасывает dropped', () => {
    const buffer = new SignalBuffer(8);
    buffer.push('death', 1, 2, 3);
    buffer.push('victory', 4, 5, 6);
    expect(drain(buffer)).toEqual([
      { kind: 'death', x: 1, y: 2, value: 3 },
      { kind: 'victory', x: 4, y: 5, value: 6 },
    ]);
    expect(buffer.size).toBe(0);
    expect(collect(buffer)).toEqual([]);

    for (let i = 0; i < 10; i++) buffer.push('chest', i, i, i);
    expect(buffer.dropped).toBe(2);
    buffer.clear();
    expect(buffer.dropped).toBe(0);
    expect(buffer.isEmpty).toBe(true);
  });

  it('переполнение вытесняет самый старый сигнал и не бросает', () => {
    const buffer = new SignalBuffer(4);
    buffer.push('crystal', 1, 1, 1);
    buffer.push('coin', 2, 2, 2);
    buffer.push('potion', 3, 3, 3);
    buffer.push('shield', 4, 4, 4);
    buffer.push('cryo', 5, 5, 5);
    expect(buffer.size).toBe(4);
    expect(buffer.dropped).toBe(1);
    expect(collect(buffer)).toEqual([
      { kind: 'coin', x: 2, y: 2, value: 2 },
      { kind: 'potion', x: 3, y: 3, value: 3 },
      { kind: 'shield', x: 4, y: 4, value: 4 },
      { kind: 'cryo', x: 5, y: 5, value: 5 },
    ]);
  });

  it('нечисловые координаты и value заменяются нулём', () => {
    const buffer = new SignalBuffer(2);
    buffer.push('boss-hit', Number.NaN, Number.POSITIVE_INFINITY, Number.NaN);
    expect(collect(buffer)).toEqual([{ kind: 'boss-hit', x: 0, y: 0, value: 0 }]);
  });

  it('ёмкость по умолчанию 64 и некорректная ёмкость отклоняется', () => {
    expect(SIGNAL_CAPACITY).toBe(64);
    expect(new SignalBuffer().capacity).toBe(64);
    expect(() => new SignalBuffer(0)).toThrow(RangeError);
    expect(() => new SignalBuffer(1.5)).toThrow(RangeError);
    expect(() => new SignalBuffer(5000)).toThrow(RangeError);
  });

  it('список видов содержит все 13 сигналов без дублей', () => {
    expect(SIGNAL_KINDS).toHaveLength(13);
    expect(new Set(SIGNAL_KINDS).size).toBe(13);
  });
});

describe('World: сигналы поедания игроком', () => {
  it('кристалл, монета, зелье, щит и крио дают сигналы с value предмета', () => {
    const world = new World({ seed: 31, botCount: 0, lootTarget: 0 });
    const player = world.player;
    player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
    const x = player.snake.x;
    const y = player.snake.y;
    world.loot.spawnCrystal(x, y, 3, 30, world.time);
    world.loot.spawnCoin(x, y, world.time);
    world.loot.spawnPotion(x, y, 0, world.time);
    world.loot.spawnShield(x, y, world.time);
    world.loot.spawnCryo(x, y, world.time);

    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    const records = collect(world.signals);
    expect(ofKind(records, 'crystal')).toEqual([
      { kind: 'crystal', x, y, value: 3 },
    ]);
    expect(ofKind(records, 'coin')).toEqual([{ kind: 'coin', x, y, value: 25 }]);
    expect(ofKind(records, 'potion')).toEqual([{ kind: 'potion', x, y, value: 0 }]);
    expect(ofKind(records, 'shield')).toEqual([{ kind: 'shield', x, y, value: 1 }]);
    expect(ofKind(records, 'cryo')).toEqual([{ kind: 'cryo', x, y, value: 1 }]);
    expect(world.loot.activeCount).toBe(0);
  });

  it('поедание ботом не создаёт сигналов игрока', () => {
    const world = new World({ seed: 32, botCount: 1, lootTarget: 0 });
    const bot = world.actors[1] as Actor;
    bot.snake.reset({ x: 500, y: 500, angle: 0, startLength: 240 });
    world.loot.spawnCrystal(bot.snake.x, bot.snake.y, 1, 10, world.time);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(collect(world.signals)).toEqual([]);
  });
});

describe('World: убийства и смерти', () => {
  it('убийство игроком даёт kill в точке жертвы, смерть игрока — death', () => {
    const world = new World({ seed: 41, botCount: 3, lootTarget: 0 });
    const player = world.player;
    const victim = world.actors[1] as Actor;
    const victimX = victim.snake.x;
    const victimY = victim.snake.y;
    const victimMass = victim.mass;
    world.killActor(victim, player);

    let records = collect(world.signals);
    expect(ofKind(records, 'kill')).toEqual([
      { kind: 'kill', x: victimX, y: victimY, value: victimMass },
    ]);
    expect(ofKind(records, 'death')).toEqual([]);

    world.signals.clear();
    const playerMass = player.mass;
    const playerX = player.snake.x;
    const playerY = player.snake.y;
    world.killActor(player);
    records = collect(world.signals);
    expect(ofKind(records, 'death')).toEqual([
      { kind: 'death', x: playerX, y: playerY, value: playerMass },
    ]);
  });

  it('убийство ботом бота не даёт kill-сигнала', () => {
    const world = new World({ seed: 42, botCount: 3, lootTarget: 0 });
    const killer = world.actors[1] as Actor;
    const victim = world.actors[2] as Actor;
    world.killActor(victim, killer);
    expect(collect(world.signals)).toEqual([]);
  });
});

describe('World: босс и сундук', () => {
  it('урон по броне босса даёт boss-hit с остатком брони', () => {
    const world = new World({ seed: 51, botCount: 0, lootTarget: 0 });
    world.player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
    world.spawnBoss(0, -100, 0, 0);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);

    const records = collect(world.signals);
    expect(ofKind(records, 'boss-hit')).toHaveLength(1);
    expect(ofKind(records, 'boss-hit')[0]?.value).toBe(2);
    expect(ofKind(records, 'boss-defeated')).toEqual([]);
  });

  it('последний удар даёт boss-hit, затем boss-defeated', () => {
    const world = new World({ seed: 52, botCount: 0, lootTarget: 0 });
    world.player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
    const boss = world.spawnBoss(0, -100, 0, 0);
    boss.armor = 1;
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);

    const records = collect(world.signals);
    const hits = records.filter(
      (record) => record.kind === 'boss-hit' || record.kind === 'boss-defeated',
    );
    expect(hits.map((record) => record.kind)).toEqual(['boss-hit', 'boss-defeated']);
    expect(hits[0]?.value).toBe(0);
    expect(hits[1]?.value).toBe(boss.maxArmor);
  });

  it('открытие сундука даёт chest с координатами и наградой 300', () => {
    const world = new World({ seed: 53, botCount: 0, lootTarget: 0 });
    world.startEvent('chest');
    const chest = world.chestState;
    const chestX = chest.x;
    const chestY = chest.y;
    let steps = 0;
    while (world.chestState.active && steps < 240) {
      world.player.snake.reset({
        x: chestX,
        y: chestY,
        angle: 0,
        startLength: 240,
      });
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
      steps++;
    }
    expect(world.chestState.active).toBe(false);
    expect(ofKind(collect(world.signals), 'chest')).toEqual([
      { kind: 'chest', x: chestX, y: chestY, value: 300 },
    ]);
  });
});

describe('World: кампания и блиц', () => {
  function reachBoss(world: World): void {
    const target = world.campaignState.targetMass;
    const missing = target - world.player.snake.length;
    if (missing > 0) world.player.snake.grow(missing + 20);
    advanceUntil(world, () => world.campaignPhase === 'siren', 10);
    advanceUntil(world, () => world.campaignPhase === 'boss', 400);
  }

  it('сирена кампании даёт siren, победа над боссом — boss-defeated и victory', () => {
    const world = new World({ seed: 61, mode: 'campaign', campaignLevel: 1 });
    reachBoss(world);
    world.signals.clear();
    const boss = world.boss;
    expect(boss).not.toBeNull();
    if (boss === null) return;
    boss.armor = 1;
    boss.invulnUntil = 0;
    boss.contactCooldown = 0;
    expect(boss.hitArmor(world.time, 'contact')).toBe(true);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    // Этап 7А: victory приходит после 1.2-сек серии взрывов вдоль тела босса.
    expect(world.campaignPhase).toBe('boss');
    let guard = 0;
    while (world.campaignPhase !== 'victory' && guard < 120) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
      guard++;
    }

    const records = collect(world.signals);
    expect(world.campaignPhase).toBe('victory');
    expect(ofKind(records, 'boss-defeated')).toHaveLength(1);
    expect(ofKind(records, 'victory')).toEqual([
      { kind: 'victory', x: world.player.snake.x, y: world.player.snake.y, value: 1 },
    ]);
    const order = records
      .filter((record) => record.kind === 'boss-defeated' || record.kind === 'victory')
      .map((record) => record.kind);
    expect(order).toEqual(['boss-defeated', 'victory']);
  });

  it('сирена пушится при переходе collect → siren', () => {
    const world = new World({ seed: 62, mode: 'campaign', campaignLevel: 1 });
    const target = world.campaignState.targetMass;
    world.player.snake.grow(target - world.player.snake.length + 20);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(world.campaignPhase).toBe('siren');
    expect(ofKind(collect(world.signals), 'siren')).toHaveLength(1);
  });

  it('три смерти в бою с боссом дают три death и один defeat', () => {
    const world = new World({ seed: 63, mode: 'campaign', campaignLevel: 1 });
    reachBoss(world);
    world.signals.clear();
    for (let death = 0; death < 3; death++) {
      world.player.invulnUntil = 0;
      world.killActor(world.player);
    }
    expect(world.campaignPhase).toBe('defeat');
    const records = collect(world.signals);
    expect(ofKind(records, 'death')).toHaveLength(3);
    expect(ofKind(records, 'defeat')).toHaveLength(1);
    expect(records[records.length - 1]?.kind).toBe('defeat');
  });

  it('финиш блиц-режима даёт victory со счётом', () => {
    const world = new World({ seed: 64, mode: 'treasure', botCount: 0, lootTarget: 0 });
    let steps = 0;
    while (!world.finished && steps < 4000) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(0.05);
      steps++;
    }
    expect(world.finished).toBe(true);
    const victories = ofKind(collect(world.signals), 'victory');
    expect(victories).toHaveLength(1);
    expect(victories[0]?.value).toBe(world.result.score);
  }, 20000);
});

describe('Сигналы не влияют на детерминизм', () => {
  it('очистка буфера каждый шаг не меняет stateHash', () => {
    const options = { seed: 71, botCount: 3, lootTarget: 30 };
    const withDrain = new World(options);
    const withoutDrain = new World(options);
    for (let i = 0; i < 180; i++) {
      if (withDrain.perks.awaitingChoice) withDrain.choosePerk(0);
      withDrain.step(DT);
      if (withoutDrain.perks.awaitingChoice) withoutDrain.choosePerk(0);
      withoutDrain.step(DT);
      withoutDrain.signals.clear();
    }
    expect(withDrain.stateHash()).toBe(withoutDrain.stateHash());
    expect(withDrain.player.snake.x).toBe(withoutDrain.player.snake.x);
    expect(withDrain.loot.activeCount).toBe(withoutDrain.loot.activeCount);
  });
});
