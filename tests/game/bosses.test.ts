import { describe, expect, it } from 'vitest';
import { Arena } from '../../src/core/arena';
import { BodyGrid } from '../../src/core/body-grid';
import { Rng } from '../../src/core/rng';
import { Actor } from '../../src/game/actor';
import type { Boss, BossContext } from '../../src/game/boss';
import {
  BOSS_COUNT,
  BOSS_DEFINITIONS,
  BossEffects,
  EMPEROR_FIRE_INTERVAL,
  HYDRA_PUDDLE_INTERVAL,
  IRON_RAM_COOLDOWN,
  IRON_RAM_DASH_DURATION,
  IRON_RAM_DASH_MULTIPLIER,
  IRON_RAM_TELEGRAPH,
  PHANTOM_JUMP_DISTANCE,
  PHANTOM_JUMP_INTERVAL,
  PROJECTILE_CAPACITY,
  PROJECTILE_LIFETIME,
  PROJECTILE_SLOW_DURATION,
  PROJECTILE_SLOW_FACTOR,
  PROJECTILE_SPEED,
  PUDDLE_CAPACITY,
  PUDDLE_LIFETIME,
  PUDDLE_RADIUS,
  PUDDLE_SLOW_FACTOR,
  QUEEN_SPAWN_INTERVAL,
  TITAN_STAGE_DURATION,
  YOUNG_CAPACITY,
  YOUNG_LENGTH,
  YOUNG_LIFETIME,
  YOUNG_SPEED,
  YOUNG_THICKNESS,
  spawnBoss,
} from '../../src/game/bosses';
import { LootPool } from '../../src/game/loot';
import {
  MINE_CAPACITY,
  MINE_INTERVAL,
  MINE_LIFETIME,
  MINE_PAIR_RADIUS_MAX,
  MINE_RADIUS,
  MINE_SPAWN_MAX,
  MINE_SPAWN_MIN,
} from '../../src/game/mines';
import { World } from '../../src/game/world';

const DT = 1 / 60;

interface BossFixture {
  boss: Boss;
  context: BossContext;
  effects: BossEffects;
  loot: LootPool;
  player: Actor;
  bodies: BodyGrid;
  advance(seconds: number): void;
}

function makeBossFixture(index: number, playerX = 1500, playerY = 0): BossFixture {
  const arena = new Arena(2800);
  const rng = new Rng(1000 + index);
  const player = new Actor({ id: 0, isPlayer: true, x: playerX, y: playerY, angle: 0 });
  const loot = new LootPool('crystals', 900);
  const bodies = new BodyGrid(128, 8192, 16);
  const effects = new BossEffects();
  const boss = spawnBoss(index, 0, 0, 0, 0);
  const context: BossContext = { arena, rng, player, loot, effects, time: 0 };
  const advance = (seconds: number): void => {
    const steps = Math.max(1, Math.round(seconds / DT));
    for (let i = 0; i < steps; i++) {
      context.time += DT;
      boss.tick(DT, context.time);
      boss.behavior.update(boss, context, DT);
      bodies.begin();
      if (player.alive) bodies.addSnake(player.snake);
      effects.update(DT, context.time, player, bodies, loot, arena, rng);
    }
  };
  return { boss, context, effects, loot, player, bodies, advance };
}

function attackSignature(index: number): string {
  const fixture = makeBossFixture(index, 2200, 0);
  const kinds = new Set<string>();
  for (let i = 0; i < 20 * 60; i++) {
    fixture.advance(DT);
    kinds.add(fixture.boss.attackKind);
  }
  return Array.from(kinds).sort().join('|');
}

function findActiveMine(world: World): { x: number; y: number; radius: number; life: number } {
  for (let i = 0; i < world.mines.capacity; i++) {
    const mine = world.mines.getAt(i);
    if (mine.active) return mine;
  }
  throw new Error('активная мина не найдена');
}

describe('Боссы: определения', () => {
  it('шесть боссов: id ≥ 100, armor 3–5, толщина/скорость/поворот в диапазонах', () => {
    expect(BOSS_COUNT).toBe(6);
    expect(BOSS_DEFINITIONS).toHaveLength(BOSS_COUNT);
    const ids = new Set<number>();
    const kinds = new Set<string>();
    for (let index = 0; index < BOSS_COUNT; index++) {
      const definition = BOSS_DEFINITIONS[index] as (typeof BOSS_DEFINITIONS)[number];
      const boss = spawnBoss(index, 0, 0, 0);
      ids.add(boss.id);
      kinds.add(definition.kind);
      expect(boss.id).toBeGreaterThanOrEqual(100);
      expect(boss.id).toBeLessThan(1000);
      expect(definition.maxArmor).toBeGreaterThanOrEqual(3);
      expect(definition.maxArmor).toBeLessThanOrEqual(5);
      expect(definition.thickness).toBeGreaterThanOrEqual(46);
      expect(definition.thickness).toBeLessThanOrEqual(64);
      expect(definition.speed).toBeGreaterThanOrEqual(120);
      expect(definition.speed).toBeLessThanOrEqual(190);
      expect(definition.turnRate).toBeGreaterThanOrEqual(1.6);
      expect(definition.turnRate).toBeLessThanOrEqual(2.8);
      expect(definition.phaseSpeed).toHaveLength(3);
      expect(definition.phaseCooldown).toHaveLength(3);
      expect(boss.armor).toBe(definition.maxArmor);
      expect(boss.maxArmor).toBe(definition.maxArmor);
      expect(boss.phase).toBe(1);
      expect(boss.alive).toBe(true);
      expect(boss.defeated).toBe(false);
      expect(boss.definition.createBehavior().kind).toBe(definition.kind);
    }
    expect(ids.size).toBe(6);
    expect(kinds.size).toBe(6);
  });

  it('у каждого босса уникальный набор атак', () => {
    const signatures: string[] = [];
    for (let index = 0; index < BOSS_COUNT; index++) {
      signatures.push(attackSignature(index));
    }
    expect(new Set(signatures).size).toBe(6);
    expect(signatures[0]).toContain('telegraph');
    expect(signatures[0]).toContain('charge');
    expect(signatures[1]).toBe('puddle');
    expect(signatures[2]).toBe('swarm');
    expect(signatures[3]).toContain('jump');
    expect(signatures[4]).toBe('projectile');
    expect(signatures[5]).toContain('jump');
    expect(signatures[5]).toContain('swarm');
  });
});

describe('Атаки боссов', () => {
  it('Железный Таран: телеграф 1.2 с, фиксация направления, рывок ×3 1.6 с, кулдаун 3 с', () => {
    const fixture = makeBossFixture(0, 600, 0);
    fixture.advance(DT);
    expect(fixture.boss.attackKind).toBe('telegraph');
    expect(fixture.boss.aimAngle).toBeCloseTo(0, 6);
    expect(fixture.boss.telegraph).toBeLessThanOrEqual(0.05);

    fixture.player.snake.reset({ x: 0, y: 900, angle: 0, startLength: 240 });
    fixture.advance(0.6);
    expect(fixture.boss.aimAngle).toBeCloseTo(0, 6);
    expect(fixture.boss.telegraph).toBeGreaterThan(0.4);
    expect(fixture.boss.telegraph).toBeLessThan(0.6);

    fixture.advance(0.6);
    expect(fixture.boss.attackKind).toBe('charge');
    expect(fixture.boss.telegraph).toBe(0);
    fixture.advance(DT);
    expect(fixture.boss.snake.speed).toBeCloseTo(
      fixture.boss.baseSpeed *
        fixture.boss.phaseSpeedMultiplier *
        IRON_RAM_DASH_MULTIPLIER,
      5,
    );

    fixture.advance(1.5);
    expect(fixture.boss.attackKind).toBe('charge');
    expect(IRON_RAM_DASH_DURATION).toBe(1.6);
    fixture.advance(0.1);
    expect(fixture.boss.attackKind).toBe('recover');

    fixture.advance(2.8);
    expect(fixture.boss.attackKind).toBe('recover');
    expect(IRON_RAM_COOLDOWN).toBe(3);
    fixture.advance(0.3);
    expect(fixture.boss.attackKind).toBe('telegraph');
    expect(IRON_RAM_TELEGRAPH).toBe(1.2);
  });

  it('Токсичная Гидра: лужа каждые 1.2 с, не более 6, без перекрытий, живёт 8 с', () => {
    const fixture = makeBossFixture(1, 2000, 0);
    fixture.advance(HYDRA_PUDDLE_INTERVAL - 0.1);
    expect(fixture.effects.puddles.count).toBe(0);
    fixture.advance(0.2);
    expect(fixture.effects.puddles.count).toBe(1);
    const puddle = fixture.effects.puddles.getAt(0);
    expect(puddle.radius).toBe(PUDDLE_RADIUS);
    expect(puddle.life).toBeGreaterThan(PUDDLE_LIFETIME - 0.2);
    expect(puddle.life).toBeLessThanOrEqual(PUDDLE_LIFETIME);

    fixture.effects.puddles.clear();
    for (let i = 0; i < PUDDLE_CAPACITY; i++) {
      expect(fixture.effects.spawnPuddle(i * 200, 1200, 0)).toBe(true);
    }
    expect(fixture.effects.puddles.count).toBe(PUDDLE_CAPACITY);
    expect(fixture.effects.spawnPuddle(5000, 5000, 0)).toBe(false);

    fixture.effects.puddles.clear();
    expect(fixture.effects.spawnPuddle(0, 0, 0)).toBe(true);
    expect(fixture.effects.spawnPuddle(PUDDLE_RADIUS, 0, 0)).toBe(false);
    expect(fixture.effects.spawnPuddle(PUDDLE_RADIUS * 2 + 1, 0, 0)).toBe(true);

    fixture.effects.puddles.update(PUDDLE_LIFETIME + 0.1);
    expect(fixture.effects.puddles.count).toBe(0);
  });

  it('лужа замедляет игрока на 30%, пока он в ней', () => {
    const world = new World({ seed: 21, botCount: 0, lootTarget: 0 });
    const player = world.player;
    player.snake.reset({ x: 500, y: 0, angle: 0, startLength: 240 });
    world.setPlayerSteer(0);
    world.spawnBoss(1, -2200, 0, 0);
    expect(world.bossEffects.spawnPuddle(player.snake.x, player.snake.y, world.time)).toBe(true);

    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(world.player.terrainSlow).toBeCloseTo(PUDDLE_SLOW_FACTOR, 6);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(world.player.snake.speed).toBeCloseTo(160 * PUDDLE_SLOW_FACTOR, 5);

    player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(world.player.terrainSlow).toBe(1);
  });

  it('Королева Роя: ≤4 змеёнышей, преследование и мелкий дроп при смерти', () => {
    const fixture = makeBossFixture(2, 2000, 0);
    fixture.advance(QUEEN_SPAWN_INTERVAL + 0.1);
    expect(fixture.effects.young.count).toBe(YOUNG_CAPACITY);
    const young = fixture.effects.young.getAt(0);
    expect(young.active).toBe(true);
    expect(young.snake.thickness).toBe(YOUNG_THICKNESS);
    expect(young.snake.length).toBe(YOUNG_LENGTH);
    expect(young.snake.speed).toBe(YOUNG_SPEED);

    const before = Math.hypot(
      fixture.player.snake.x - young.snake.x,
      fixture.player.snake.y - young.snake.y,
    );
    fixture.advance(0.5);
    const after = Math.hypot(
      fixture.player.snake.x - young.snake.x,
      fixture.player.snake.y - young.snake.y,
    );
    expect(after).toBeLessThan(before);
    expect(fixture.effects.young.count).toBeLessThanOrEqual(YOUNG_CAPACITY);

    const victim = fixture.effects.young.getAt(1);
    expect(victim.active).toBe(true);
    const lootBefore = fixture.loot.activeCount;
    victim.life = 0.01;
    fixture.advance(DT * 2);
    expect(victim.active).toBe(false);
    expect(fixture.loot.activeCount).toBe(lootBefore + 3);
  });

  it('змеёныши живут не дольше 12 с и оставляют дроп при истечении', () => {
    const fixture = makeBossFixture(2, 1000, 0);
    fixture.advance(QUEEN_SPAWN_INTERVAL + 0.1);
    expect(fixture.effects.young.count).toBe(YOUNG_CAPACITY);
    fixture.boss.defeated = true;
    fixture.player.alive = false;
    const lootBefore = fixture.loot.activeCount;
    fixture.advance(YOUNG_LIFETIME + 0.2);
    expect(fixture.effects.young.count).toBe(0);
    expect(fixture.loot.activeCount).toBe(lootBefore + YOUNG_CAPACITY * 3);
  });

  it('Мираж-Фантом: скачок 400 px к игроку, 0.4 с неуязвимости и afterimage', () => {
    const fixture = makeBossFixture(3, 1500, 0);
    let beforeX = fixture.boss.x;
    let beforeY = fixture.boss.y;
    let jumped = false;
    for (let i = 0; i < 400; i++) {
      beforeX = fixture.boss.x;
      beforeY = fixture.boss.y;
      fixture.advance(DT);
      if (fixture.boss.attackKind === 'jump') {
        jumped = true;
        break;
      }
    }
    expect(jumped).toBe(true);
    const jumpDistance = Math.hypot(fixture.boss.x - beforeX, fixture.boss.y - beforeY);
    expect(jumpDistance).toBeCloseTo(PHANTOM_JUMP_DISTANCE, 3);
    expect(PHANTOM_JUMP_INTERVAL).toBe(5);
    expect(fixture.boss.afterimage).toBe(true);
    expect(fixture.boss.invulnUntil).toBeCloseTo(fixture.context.time + 0.4, 6);
    expect(fixture.boss.hitArmor(fixture.context.time, 'contact')).toBe(false);

    fixture.advance(0.45);
    expect(fixture.boss.afterimage).toBe(false);
    expect(fixture.boss.hitArmor(fixture.context.time, 'contact')).toBe(true);
    expect(fixture.boss.armor).toBe(3);
  });

  it('Ледяной Император: снаряд 600 px/с, замедление 50% на 3 с, лимит 12', () => {
    const fixture = makeBossFixture(4, 600, 0);
    let guard = 0;
    while (fixture.effects.projectiles.count === 0 && guard < 300) {
      fixture.advance(DT);
      guard++;
    }
    expect(guard).toBeGreaterThanOrEqual(Math.round(EMPEROR_FIRE_INTERVAL / DT));
    expect(guard).toBeLessThan(300);
    expect(fixture.effects.projectiles.count).toBe(1);
    const projectile = fixture.effects.projectiles.getAt(0);
    expect(projectile.active).toBe(true);
    const startX = projectile.x;
    const startY = projectile.y;
    fixture.advance(DT);
    if (projectile.active) {
      const travelled = Math.hypot(projectile.x - startX, projectile.y - startY);
      expect(travelled).toBeCloseTo(PROJECTILE_SPEED * DT, 5);
    }

    let steps = 0;
    while (fixture.effects.projectiles.count > 0 && steps < 120) {
      fixture.advance(DT);
      steps++;
    }
    expect(steps).toBeGreaterThan(0);
    expect(steps).toBeLessThan(120);
    expect(fixture.player.slowUntil).toBeGreaterThan(fixture.context.time);
    expect(fixture.player.slowUntil).toBeCloseTo(fixture.context.time + 3, 5);
    expect(PROJECTILE_SLOW_FACTOR).toBe(0.5);
    fixture.player.update(DT, fixture.context.time);
    expect(fixture.player.snake.speed).toBeCloseTo(160 * PROJECTILE_SLOW_FACTOR, 5);

    fixture.effects.projectiles.clear();
    for (let i = 0; i < PROJECTILE_CAPACITY + 8; i++) {
      fixture.effects.spawnProjectile(0, 0, 0);
    }
    expect(fixture.effects.projectiles.count).toBe(PROJECTILE_CAPACITY);

    fixture.effects.projectiles.clear();
    expect(fixture.effects.spawnProjectile(0, 0, 0)).toBe(true);
    fixture.effects.projectiles.update(PROJECTILE_LIFETIME + 0.1, fixture.context.time, fixture.player);
    expect(fixture.effects.projectiles.count).toBe(0);
  });

  it('Неоновый Титан: цикл стадий по 6 с и salute при поражении', () => {
    const definition = BOSS_DEFINITIONS[5] as (typeof BOSS_DEFINITIONS)[number];
    expect(definition.maxArmor).toBe(5);
    expect(definition.thickness).toBe(64);
    expect(definition.speed).toBe(190);
    expect(TITAN_STAGE_DURATION).toBe(6);

    const fixture = makeBossFixture(5, 2700, 0);
    fixture.advance(0.9);
    expect(fixture.boss.attackKind).toBe('charge');
    fixture.advance(TITAN_STAGE_DURATION - 0.9 + 0.1);
    expect(fixture.boss.attackKind).toBe('puddle');
    fixture.advance(TITAN_STAGE_DURATION);
    expect(fixture.boss.attackKind).toBe('swarm');
    expect(fixture.effects.young.count).toBeGreaterThan(0);
    fixture.advance(TITAN_STAGE_DURATION);
    expect(fixture.boss.attackKind).toBe('jump');
    expect(fixture.boss.afterimage).toBe(true);
    fixture.advance(TITAN_STAGE_DURATION);
    expect(fixture.boss.attackKind).toBe('telegraph');

    const boss = fixture.boss;
    let time = fixture.context.time;
    for (let hit = 0; hit < 5; hit++) {
      boss.tick(2.1, time + 2.1);
      time += 2.1;
      expect(boss.hitArmor(time, 'contact')).toBe(true);
    }
    expect(boss.armor).toBe(0);
    expect(boss.defeated).toBe(true);
    expect(boss.victoryBurst).toBe(true);
    expect(boss.salute).toBe(true);
    expect(boss.attackKind).toBe('salute');
  });
});

describe('Ледяной снаряд: swept-попадание', () => {
  it('снаряд в 5 px от головы замедляет на первом шаге, даже улетая прочь', () => {
    const effects = new BossEffects();
    const player = new Actor({ id: 0, isPlayer: true, x: 0, y: 0, angle: 0 });
    expect(effects.spawnProjectile(5, 0, 0)).toBe(true);
    effects.projectiles.update(0.05, 10, player);

    expect(player.slowUntil).toBeCloseTo(10 + PROJECTILE_SLOW_DURATION, 9);
    expect(effects.projectiles.count).toBe(0);
  });

  it('промах на 40 px не замедляет и не тратит снаряд', () => {
    const effects = new BossEffects();
    const player = new Actor({ id: 0, isPlayer: true, x: 0, y: 0, angle: 0 });
    expect(effects.spawnProjectile(40, 0, 0)).toBe(true);
    effects.projectiles.update(0.05, 20, player);

    expect(player.slowUntil).toBe(0);
    expect(effects.projectiles.count).toBe(1);
  });

  it('пересечение головы на отрезке шага ловится при пролёте мимо', () => {
    const effects = new BossEffects();
    const player = new Actor({ id: 0, isPlayer: true, x: 0, y: 0, angle: 0 });
    expect(effects.spawnProjectile(-100, 0, 0)).toBe(true);
    effects.projectiles.update(140 / PROJECTILE_SPEED, 30, player);

    expect(player.slowUntil).toBeCloseTo(30 + PROJECTILE_SLOW_DURATION, 9);
    expect(effects.projectiles.count).toBe(0);
  });

  it('таймер замедления не продлевается дважды и не сокращается', () => {
    const effects = new BossEffects();
    const player = new Actor({ id: 0, isPlayer: true, x: 0, y: 0, angle: 0 });
    expect(effects.spawnProjectile(5, 0, 0)).toBe(true);
    expect(effects.spawnProjectile(6, 0, 0)).toBe(true);
    effects.projectiles.update(0.05, 100, player);
    expect(player.slowUntil).toBeCloseTo(100 + PROJECTILE_SLOW_DURATION, 9);

    player.slowUntil = 200;
    expect(effects.spawnProjectile(5, 0, 0)).toBe(true);
    effects.projectiles.update(0.05, 101, player);
    expect(player.slowUntil).toBe(200);
    expect(effects.projectiles.count).toBe(0);
  });
});

describe('Мир: API босса и мин', () => {
  it('bossState/minesState/bossDefeated и проверка индекса spawnBoss', () => {
    const world = new World({ seed: 31, botCount: 0, lootTarget: 0 });
    expect(world.boss).toBeNull();
    expect(world.bossState.active).toBe(false);
    expect(world.bossState.defeated).toBe(false);
    expect(world.bossDefeated).toBe(false);
    expect(world.minesState.active).toBe(false);

    const boss = world.spawnBoss(0);
    expect(world.boss).toBe(boss);
    expect(world.bossState.active).toBe(true);
    expect(world.bossState.id).toBe(boss.id);
    expect(world.bossState.kind).toBe('iron-ram');
    expect(world.bossState.armor).toBe(3);
    expect(world.bossState.maxArmor).toBe(3);
    expect(world.bossState.phase).toBe(1);
    expect(world.bossState.attack).toBe('idle');
    expect(world.bossState.telegraph).toBe(0);
    expect(Number.isFinite(world.bossState.x)).toBe(true);
    expect(Number.isFinite(world.bossState.y)).toBe(true);
    expect(Number.isFinite(world.bossState.angle)).toBe(true);
    expect(world.minesState.active).toBe(true);
    expect(world.minesState.count).toBe(0);
    expect(world.minesState.nextIn).toBeCloseTo(MINE_INTERVAL, 5);

    expect(() => world.spawnBoss(6)).toThrow(RangeError);
    expect(() => world.spawnBoss(-1)).toThrow(RangeError);
    expect(() => world.spawnBoss(0, Number.NaN, 0)).toThrow(RangeError);
  });

  it('мины: спавн каждые 8 с ближе к паре игрок–босс (300–900), радиус 40, жизнь 20 с, пул 8', () => {
    const world = new World({ seed: 32, botCount: 0, lootTarget: 0 });
    world.player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
    const boss = world.spawnBoss(0, 1900, 1900, 0);
    let steps = 0;
    const limit = Math.round(MINE_INTERVAL / DT) + 60;
    while (world.minesState.count === 0 && steps < limit) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
      steps++;
    }
    expect(world.minesState.count).toBe(1);
    expect(steps).toBeGreaterThanOrEqual(Math.round(MINE_INTERVAL / DT) - 1);
    const mine = findActiveMine(world);
    expect(mine.radius).toBe(MINE_RADIUS);
    expect(mine.life).toBeGreaterThan(MINE_LIFETIME - 0.1);
    // Этап 7А: пара жива — мина в радиусе 300–900 от игрока, босса или их середины.
    const dPlayer = Math.hypot(mine.x - world.player.snake.x, mine.y - world.player.snake.y);
    const dBoss = Math.hypot(mine.x - boss.snake.x, mine.y - boss.snake.y);
    const dMid = Math.hypot(
      mine.x - (world.player.snake.x + boss.snake.x) * 0.5,
      mine.y - (world.player.snake.y + boss.snake.y) * 0.5,
    );
    expect(Math.min(dPlayer, dBoss, dMid)).toBeLessThanOrEqual(MINE_PAIR_RADIUS_MAX + 1e-6);
    mine.life = 0.01;
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(world.minesState.count).toBe(0);

    // Fallback без пары по-прежнему использует кольцо 500–1500 вокруг босса.
    world.player.alive = false;
    world.mines.clear();
    world.mines.update(MINE_INTERVAL, world.time, boss, world.arena, world.rng, world.player);
    const farMine = findActiveMine(world);
    const fallbackDistance = Math.hypot(farMine.x - boss.snake.x, farMine.y - boss.snake.y);
    expect(fallbackDistance).toBeGreaterThanOrEqual(MINE_SPAWN_MIN);
    expect(fallbackDistance).toBeLessThanOrEqual(MINE_SPAWN_MAX);
    world.player.alive = true;
    world.mines.clear();

    for (let i = 0; i < MINE_CAPACITY + 4; i++) {
      world.mines.spawnAt(1000 + i * 2, 1000, world.time);
    }
    expect(world.mines.count).toBe(MINE_CAPACITY);
    expect(world.mines.spawnAt(0, 0, world.time)).toBe(false);
  });
});

describe('Мир: детерминизм и устойчивость с боссом', () => {
  function runBossWorld(seed: number): World {
    const world = new World({ seed, botCount: 4, lootTarget: 120 });
    world.spawnBoss(5);
    for (let step = 0; step < 600; step++) {
      const t = step * DT;
      world.setPlayerSteer(Math.sin(t * 1.7) * 1.1 + Math.sin(t * 0.37) * 0.4);
      world.setPlayerBoost(step % 240 < 50);
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
    }
    return world;
  }

  it('600 шагов с боссом: одинаковый сид и сценарий дают одинаковый stateHash', () => {
    const a = runBossWorld(20261213);
    const b = runBossWorld(20261213);
    expect(a.stateHash()).toBe(b.stateHash());
    expect(a.time).toBeCloseTo(b.time, 10);
    expect(a.bossState.id).toBe(b.bossState.id);
    expect(a.bossState.armor).toBe(b.bossState.armor);
    expect(a.bossState.phase).toBe(b.bossState.phase);
    expect(a.bossState.attack).toBe(b.bossState.attack);
    expect(a.bossState.defeated).toBe(b.bossState.defeated);
    expect(a.minesState.count).toBe(b.minesState.count);
    expect(a.bossEffects.puddles.count).toBe(b.bossEffects.puddles.count);
    expect(a.bossEffects.young.count).toBe(b.bossEffects.young.count);
    expect(a.bossEffects.projectiles.count).toBe(b.bossEffects.projectiles.count);
  });

  it('stateHash учитывает босса, лужи, снаряды, змеёнышей и мины', () => {
    const a = new World({ seed: 41, botCount: 0, lootTarget: 0 });
    const b = new World({ seed: 41, botCount: 0, lootTarget: 0 });
    expect(a.stateHash()).toBe(b.stateHash());

    a.spawnBoss(0);
    expect(a.stateHash()).not.toBe(b.stateHash());
    b.spawnBoss(0);
    expect(a.stateHash()).toBe(b.stateHash());

    expect(a.bossEffects.spawnPuddle(0, 0, 0)).toBe(true);
    expect(a.stateHash()).not.toBe(b.stateHash());
    expect(b.bossEffects.spawnPuddle(0, 0, 0)).toBe(true);
    expect(a.stateHash()).toBe(b.stateHash());

    expect(a.bossEffects.spawnProjectile(10, 10, 0)).toBe(true);
    expect(a.stateHash()).not.toBe(b.stateHash());
    expect(b.bossEffects.spawnProjectile(10, 10, 0)).toBe(true);
    expect(a.stateHash()).toBe(b.stateHash());

    expect(a.bossEffects.spawnYoung(20, 20, 0, 0)).toBe(true);
    expect(a.stateHash()).not.toBe(b.stateHash());
    expect(b.bossEffects.spawnYoung(20, 20, 0, 0)).toBe(true);
    expect(a.stateHash()).toBe(b.stateHash());

    expect(a.mines.spawnAt(30, 30, 0)).toBe(true);
    expect(a.stateHash()).not.toBe(b.stateHash());
    expect(b.mines.spawnAt(30, 30, 0)).toBe(true);
    expect(a.stateHash()).toBe(b.stateHash());
  });

  it('1800 шагов с Титаном: без NaN и без переполнения пулов', () => {
    const world = new World({ seed: 77, botCount: 4, lootTarget: 120 });
    world.spawnBoss(5);
    for (let step = 0; step < 1800; step++) {
      const t = step * DT;
      world.setPlayerSteer(Math.sin(t * 1.3) * 1.1 + Math.cos(t * 0.2) * 0.4);
      world.setPlayerBoost(step % 300 < 60);
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
    }

    expect(Number.isFinite(world.bossState.x)).toBe(true);
    expect(Number.isFinite(world.bossState.y)).toBe(true);
    expect(Number.isFinite(world.bossState.angle)).toBe(true);
    expect(Number.isFinite(world.bossState.telegraph)).toBe(true);
    expect(world.bossState.phase).toBeGreaterThanOrEqual(1);
    expect(world.bossState.phase).toBeLessThanOrEqual(3);

    for (const actor of world.actors) {
      expect(Number.isFinite(actor.snake.x)).toBe(true);
      expect(Number.isFinite(actor.snake.y)).toBe(true);
      expect(Number.isFinite(actor.snake.angle)).toBe(true);
      expect(Number.isFinite(actor.snake.length)).toBe(true);
    }

    expect(world.bossEffects.puddles.count).toBeLessThanOrEqual(PUDDLE_CAPACITY);
    expect(world.bossEffects.young.count).toBeLessThanOrEqual(YOUNG_CAPACITY);
    expect(world.bossEffects.projectiles.count).toBeLessThanOrEqual(PROJECTILE_CAPACITY);
    expect(world.minesState.count).toBeLessThanOrEqual(MINE_CAPACITY);

    for (let i = 0; i < world.bossEffects.puddles.pool.capacity; i++) {
      const puddle = world.bossEffects.puddles.getAt(i);
      if (!puddle.active) continue;
      expect(Number.isFinite(puddle.x)).toBe(true);
      expect(Number.isFinite(puddle.y)).toBe(true);
      expect(Number.isFinite(puddle.life)).toBe(true);
    }
    for (let i = 0; i < world.bossEffects.young.pool.capacity; i++) {
      const young = world.bossEffects.young.getAt(i);
      if (!young.active) continue;
      expect(Number.isFinite(young.snake.x)).toBe(true);
      expect(Number.isFinite(young.snake.y)).toBe(true);
      expect(Number.isFinite(young.life)).toBe(true);
    }
    for (let i = 0; i < world.bossEffects.projectiles.pool.capacity; i++) {
      const projectile = world.bossEffects.projectiles.getAt(i);
      if (!projectile.active) continue;
      expect(Number.isFinite(projectile.x)).toBe(true);
      expect(Number.isFinite(projectile.y)).toBe(true);
      expect(Number.isFinite(projectile.life)).toBe(true);
    }
    for (let i = 0; i < world.mines.capacity; i++) {
      const mine = world.mines.getAt(i);
      if (!mine.active) continue;
      expect(Number.isFinite(mine.x)).toBe(true);
      expect(Number.isFinite(mine.y)).toBe(true);
      expect(Number.isFinite(mine.life)).toBe(true);
    }

    const heapMb = process.memoryUsage().heapUsed / (1024 * 1024);
    console.info(
      `[boss-stability] 1800 шагов, босс: ${world.bossState.kind}, броня ${world.bossState.armor}, ` +
        `лужи ${world.bossEffects.puddles.count}, змеёныши ${world.bossEffects.young.count}, ` +
        `снаряды ${world.bossEffects.projectiles.count}, мины ${world.minesState.count}, ` +
        `heap ${heapMb.toFixed(1)} МБ`,
    );
  }, 60000);
});
