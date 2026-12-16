import { describe, expect, it } from 'vitest';
import type { BossContext } from '../../src/game/boss';
import { MINE_INTERVAL } from '../../src/game/mines';
import { World } from '../../src/game/world';

const STEP_DT = 1 / 60;
const STEPS = 600;

function runWorld(seed: number): World {
  const world = new World({ seed, botCount: 15, lootTarget: 520 });
  for (let step = 0; step < STEPS; step++) {
    const t = step * STEP_DT;
    world.setPlayerSteer(Math.sin(t * 1.7) * 1.1 + Math.sin(t * 0.37) * 0.4);
    world.setPlayerBoost(step % 240 < 50);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(STEP_DT);
  }
  return world;
}

describe('World: детерминизм симуляции', () => {
  it('одинаковый сид и сценарий дают одинаковый stateHash', () => {
    const a = runWorld(20261213);
    const b = runWorld(20261213);
    expect(a.stateHash()).toBe(b.stateHash());
    expect(a.time).toBe(b.time);
    expect(a.aliveCount).toBe(b.aliveCount);
  }, 20000);

  it('разные сиды дают разный stateHash', () => {
    const a = runWorld(11);
    const b = runWorld(12);
    expect(a.stateHash()).not.toBe(b.stateHash());
  }, 20000);

  it('хэш совпадает на промежуточных шагах', () => {
    const a = new World({ seed: 777, botCount: 4, lootTarget: 120 });
    const b = new World({ seed: 777, botCount: 4, lootTarget: 120 });
    for (let step = 0; step < 120; step++) {
      const steer = Math.sin(step * 0.05) * 0.8;
      a.setPlayerSteer(steer);
      b.setPlayerSteer(steer);
      if (a.perks.awaitingChoice) a.choosePerk(0);
      a.step(STEP_DT);
      if (b.perks.awaitingChoice) b.choosePerk(0);
      b.step(STEP_DT);
      if (step % 30 === 0) expect(a.stateHash()).toBe(b.stateHash());
    }
    expect(a.stateHash()).toBe(b.stateHash());
  });

  it('stateHash учитывает таймеры зелий и состояние Rng', () => {
    const a = new World({ seed: 555, botCount: 0, lootTarget: 0 });
    const b = new World({ seed: 555, botCount: 0, lootTarget: 0 });
    expect(a.stateHash()).toBe(b.stateHash());

    a.player.effects.apply('turbo');
    expect(a.stateHash()).not.toBe(b.stateHash());
    b.player.effects.apply('turbo');
    expect(a.stateHash()).toBe(b.stateHash());

    const c = new World({ seed: 556, botCount: 0, lootTarget: 0 });
    const d = new World({ seed: 556, botCount: 0, lootTarget: 0 });
    expect(c.stateHash()).toBe(d.stateHash());
    c.rng.next();
    expect(c.stateHash()).not.toBe(d.stateHash());
  });

  it('stateHash учитывает overloadTimer и pendingOverload', () => {
    const a = new World({ seed: 557, botCount: 0, lootTarget: 0 });
    const b = new World({ seed: 557, botCount: 0, lootTarget: 0 });
    expect(a.stateHash()).toBe(b.stateHash());

    a.player.overloadTimer = 0.5;
    expect(a.stateHash()).not.toBe(b.stateHash());
    b.player.overloadTimer = 0.5;
    expect(a.stateHash()).toBe(b.stateHash());

    b.player.pendingOverload = 2;
    expect(a.stateHash()).not.toBe(b.stateHash());
    a.player.pendingOverload = 2;
    expect(a.stateHash()).toBe(b.stateHash());
  });

  it('stateHash учитывает вариант зелья в луте', () => {
    function worldWithPotionVariant(variant: number): World {
      const world = new World({ seed: 558, botCount: 0, lootTarget: 0 });
      const item = world.loot.spawnPotion(world.player.snake.x + 10, world.player.snake.y, variant, world.time);
      expect(item).not.toBeNull();
      return world;
    }
    const a = worldWithPotionVariant(0);
    const b = worldWithPotionVariant(0);
    expect(a.stateHash()).toBe(b.stateHash());

    const c = worldWithPotionVariant(1);
    expect(c.stateHash()).not.toBe(a.stateHash());
  });
});

describe('World: полнота stateHash (M-3)', () => {
  it('arena.radius через setter меняет stateHash', () => {
    const a = new World({ seed: 601, botCount: 0, lootTarget: 0 });
    const b = new World({ seed: 601, botCount: 0, lootTarget: 0 });
    expect(a.stateHash()).toBe(b.stateHash());

    a.arena.radius = 2600;
    expect(a.arena.radius).toBe(2600);
    expect(a.stateHash()).not.toBe(b.stateHash());
    b.arena.radius = 2600;
    expect(a.stateHash()).toBe(b.stateHash());
  });

  it('MineSystem.spawnTimer меняет stateHash', () => {
    const a = new World({ seed: 602, botCount: 0, lootTarget: 0 });
    const b = new World({ seed: 602, botCount: 0, lootTarget: 0 });
    const bossA = a.spawnBoss(0, 1000, 0, 0);
    b.spawnBoss(0, 1000, 0, 0);
    expect(a.stateHash()).toBe(b.stateHash());
    expect(a.mines.spawnTimer).toBe(MINE_INTERVAL);

    a.mines.update(1, a.time, bossA, a.arena, a.rng, a.player);
    expect(a.mines.spawnTimer).toBeCloseTo(MINE_INTERVAL - 1, 9);
    expect(a.stateHash()).not.toBe(b.stateHash());

    b.mines.update(1, b.time, b.boss, b.arena, b.rng, b.player);
    expect(a.stateHash()).toBe(b.stateHash());
  });

  it('внутренний таймер поведения босса меняет stateHash', () => {
    const a = new World({ seed: 603, botCount: 0, lootTarget: 0 });
    const b = new World({ seed: 603, botCount: 0, lootTarget: 0 });
    const bossA = a.spawnBoss(4, 500, 0, 0);
    const bossB = b.spawnBoss(4, 500, 0, 0);
    expect(a.stateHash()).toBe(b.stateHash());
    expect(bossA.behaviorTimer).toBe(0);
    expect(bossA.behaviorStage).toBe(0);

    const x = bossA.snake.x;
    const y = bossA.snake.y;
    const angle = bossA.snake.angle;
    const length = bossA.snake.length;
    const ctxA: BossContext = {
      arena: a.arena,
      rng: a.rng,
      player: a.player,
      loot: a.loot,
      effects: a.bossEffects,
      time: a.time + 0.1,
    };
    bossA.behavior.update(bossA, ctxA, 0.1);
    expect(bossA.behaviorTimer).toBeCloseTo(0.1, 9);
    expect(bossA.snake.x).not.toBeCloseTo(x, 9);
    bossA.snake.reset({
      x,
      y,
      angle,
      speed: bossA.baseSpeed,
      turnRate: bossA.definition.turnRate,
      thickness: bossA.snake.thickness,
      startLength: length,
    });
    expect(a.stateHash()).not.toBe(b.stateHash());

    const bx = bossB.snake.x;
    const by = bossB.snake.y;
    const bAngle = bossB.snake.angle;
    const bLength = bossB.snake.length;
    const ctxB: BossContext = {
      arena: b.arena,
      rng: b.rng,
      player: b.player,
      loot: b.loot,
      effects: b.bossEffects,
      time: b.time + 0.1,
    };
    bossB.behavior.update(bossB, ctxB, 0.1);
    bossB.snake.reset({
      x: bx,
      y: by,
      angle: bAngle,
      speed: bossB.baseSpeed,
      turnRate: bossB.definition.turnRate,
      thickness: bossB.snake.thickness,
      startLength: bLength,
    });
    expect(a.stateHash()).toBe(b.stateHash());
  });
});

describe('World: stateHash апгрейдов и флагов Титана (H-1)', () => {
  it('startLength, speedScale, magnetScale, effectScale меняют stateHash', () => {
    const base = new World({ seed: 701, botCount: 0, lootTarget: 0 });
    const baseCopy = new World({ seed: 701, botCount: 0, lootTarget: 0 });
    expect(base.stateHash()).toBe(baseCopy.stateHash());

    const longer = new World({ seed: 701, botCount: 0, lootTarget: 0, startLength: 340 });
    const faster = new World({ seed: 701, botCount: 0, lootTarget: 0, speedScale: 1.2 });
    const magnet = new World({ seed: 701, botCount: 0, lootTarget: 0, magnetScale: 1.4 });
    const effects = new World({ seed: 701, botCount: 0, lootTarget: 0, effectScale: 1.5 });

    expect(longer.player.startLength).toBe(340);
    expect(faster.player.baseSpeed).not.toBe(base.player.baseSpeed);
    expect(effects.player.effects.durationScale).toBe(1.5);
    expect(longer.stateHash()).not.toBe(base.stateHash());
    expect(faster.stateHash()).not.toBe(base.stateHash());
    expect(magnet.stateHash()).not.toBe(base.stateHash());
    expect(effects.stateHash()).not.toBe(base.stateHash());
  });

  it('applyUpgradeEffects в рантайме меняет stateHash и поля игрока', () => {
    const a = new World({ seed: 702, botCount: 0, lootTarget: 0 });
    const b = new World({ seed: 702, botCount: 0, lootTarget: 0 });
    expect(a.stateHash()).toBe(b.stateHash());

    a.applyUpgradeEffects({
      startLength: 380,
      speedScale: 1.16,
      magnetScale: 1.32,
      effectScale: 1.24,
    });
    expect(a.player.startLength).toBe(380);
    expect(a.player.baseSpeed).toBeCloseTo(160 * 1.16, 9);
    expect(a.player.effects.durationScale).toBeCloseTo(1.24, 9);
    expect(a.stateHash()).not.toBe(b.stateHash());

    b.applyUpgradeEffects({
      startLength: 380,
      speedScale: 1.16,
      magnetScale: 1.32,
      effectScale: 1.24,
    });
    expect(a.stateHash()).toBe(b.stateHash());
  });

  it('флаги Титана behaviorAimSet и behaviorStageBurstDone входят в stateHash', () => {
    const a = new World({ seed: 703, botCount: 0, lootTarget: 0 });
    const b = new World({ seed: 703, botCount: 0, lootTarget: 0 });
    const bossA = a.spawnBoss(5, 1000, 0, 0);
    const bossB = b.spawnBoss(5, 1000, 0, 0);
    bossA.attackKind = 'telegraph';
    bossB.attackKind = 'telegraph';
    bossA.telegraph = 0;
    bossB.telegraph = 0;
    expect(a.stateHash()).toBe(b.stateHash());
    expect(bossA.behaviorAimSet).toBe(false);
    expect(bossA.behaviorStageBurstDone).toBe(false);

    const ctx = {
      arena: a.arena,
      rng: a.rng,
      player: a.player,
      loot: a.loot,
      effects: a.bossEffects,
      time: a.time,
    };
    bossA.behavior.update(bossA, ctx, 0);
    expect(bossA.behaviorAimSet).toBe(true);
    expect(bossB.behaviorAimSet).toBe(false);
    expect(a.stateHash()).not.toBe(b.stateHash());
  });

  it('behaviorStageBurstDone Титана меняет stateHash отдельно от позиции', () => {
    const a = new World({ seed: 704, botCount: 0, lootTarget: 0 });
    const b = new World({ seed: 704, botCount: 0, lootTarget: 0 });
    const bossA = a.spawnBoss(5, 1000, 0, 0);
    const bossB = b.spawnBoss(5, 1000, 0, 0);
    const ctxA: BossContext = {
      arena: a.arena,
      rng: a.rng,
      player: a.player,
      loot: a.loot,
      effects: a.bossEffects,
      time: 0,
    };
    const ctxB: BossContext = {
      arena: b.arena,
      rng: b.rng,
      player: b.player,
      loot: b.loot,
      effects: b.bossEffects,
      time: 0,
    };
    const dt = 1 / 60;
    let step = 0;
    while (step < 1200 && bossA.behaviorStage < 2) {
      ctxA.time = step * dt;
      ctxB.time = step * dt;
      bossA.behavior.update(bossA, ctxA, dt);
      bossB.behavior.update(bossB, ctxB, dt);
      step++;
    }
    expect(bossA.behaviorStage).toBe(2);
    expect(bossB.behaviorStage).toBe(2);
    expect(bossA.behaviorStageBurstDone).toBe(false);
    expect(bossB.behaviorStageBurstDone).toBe(false);
    a.bossEffects.clear();
    b.bossEffects.clear();
    bossA.attackKind = 'swarm';
    bossB.attackKind = 'swarm';
    bossA.telegraph = 0;
    bossB.telegraph = 0;
    expect(a.stateHash()).toBe(b.stateHash());

    ctxA.time = 12.1;
    bossA.behavior.update(bossA, ctxA, 0);
    expect(bossA.behaviorStageBurstDone).toBe(true);
    expect(bossB.behaviorStageBurstDone).toBe(false);
    a.bossEffects.clear();
    b.bossEffects.clear();
    bossA.attackKind = 'swarm';
    bossB.attackKind = 'swarm';
    expect(a.stateHash()).not.toBe(b.stateHash());
  });
});

describe('World: stateHash включает mineCursor и Campaign.extraLives (7В)', () => {
  it('EquipmentState.mineCursor входит в stateHash (после освобождения мины)', () => {
    const a = new World({ seed: 705, botCount: 0, lootTarget: 0 });
    const b = new World({ seed: 705, botCount: 0, lootTarget: 0 });
    expect(a.stateHash()).toBe(b.stateHash());
    expect(a.equipment.mineCursor).toBe(0);

    const index = a.equipment.spawnMine(10, 20, 4);
    expect(index).toBe(0);
    expect(a.equipment.mineCount).toBe(1);
    expect(a.stateHash()).not.toBe(b.stateHash());

    // Мина освобождена: активных мин нет, отличается только mineCursor.
    a.equipment.releaseMine(index);
    expect(a.equipment.mineCount).toBe(0);
    expect(a.equipment.mineCursor).toBe(1);
    expect(b.equipment.mineCursor).toBe(0);
    const releasedHash = a.stateHash();
    expect(releasedHash).not.toBe(b.stateHash());

    b.equipment.mineCursor = 1;
    expect(a.stateHash()).toBe(b.stateHash());

    a.equipment.clearMines();
    b.equipment.clearMines();
    expect(a.equipment.mineCursor).toBe(0);
    expect(a.stateHash()).toBe(b.stateHash());
  });

  it('Campaign.extraLives входит в stateHash даже при исчерпанных жизнях', () => {
    const world = new World({
      seed: 4242,
      mode: 'campaign',
      campaignLevel: 1,
      botCount: 0,
      lootTarget: 0,
      arenaRadius: 60000,
    });
    interface CampaignAccess {
      setExtraLives(extra: number): void;
      extraLives: number;
    }
    const access = world as unknown as { campaign: CampaignAccess | null };
    const campaign = access.campaign;
    if (campaign === null) throw new Error('кампания не создана');
    expect(campaign.extraLives).toBe(0);

    const player = world.player;
    player.snake.grow(160);
    player.baseSpeed = 0;
    player.snake.speed = 0;
    player.syncEvolution();
    for (let i = 0; i < 10 && world.campaignPhase !== 'siren'; i++) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(STEP_DT);
    }
    expect(world.campaignPhase).toBe('siren');
    for (let i = 0; i < 400 && world.campaignPhase !== 'boss'; i++) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(STEP_DT);
    }
    expect(world.campaignPhase).toBe('boss');
    for (let i = 0; i < 3; i++) world.killActor(player);
    expect(world.campaignPhase).toBe('defeat');
    expect(world.lives).toBe(0);

    const before = world.stateHash();
    // Жизни уже 0 (фаза defeat), поэтому setExtraLives меняет только extraLives.
    campaign.setExtraLives(1);
    expect(campaign.extraLives).toBe(1);
    expect(world.lives).toBe(0);
    expect(world.campaignPhase).toBe('defeat');
    expect(world.stateHash()).not.toBe(before);
  });
});
