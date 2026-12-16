import { describe, expect, it } from 'vitest';
import { World } from '../../src/game/world';
import {
  COLLECTOR_INTERVAL,
  COLLECTOR_RADIUS,
  COMPANION_COUNT,
  COMPANION_DEFINITIONS,
  DEFENDER_INTERVAL,
  DEFENDER_SHIELD_TIME,
  HUNTER_INTERVAL,
  HUNTER_RADIUS,
  companionById,
  companionForBossLevel,
  companionIndexById,
  companionsForStars,
} from '../../src/game/companions';
import type { BossEffects } from '../../src/game/bosses';

const DT = 1 / 60;

function makeWorld(seed = 7700, companion = ''): World {
  const world = new World({
    seed,
    botCount: 0,
    lootTarget: 0,
    arenaRadius: 60000,
    mode: 'classic',
    companion,
  });
  world.player.baseSpeed = 0;
  world.player.snake.speed = 0;
  return world;
}

function stepSeconds(world: World, seconds: number, dt = DT): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(dt);
  }
}

function countLoot(world: World): number {
  let count = 0;
  world.loot.forEachActive(() => {
    count++;
  });
  return count;
}

describe('Спутники: 8 определений, роли и открытие', () => {
  it('8 спутников с тремя ролями (Сборщик/Защитник/Охотник)', () => {
    expect(COMPANION_COUNT).toBe(8);
    expect(COMPANION_DEFINITIONS).toHaveLength(8);
    const ids = new Set(COMPANION_DEFINITIONS.map((def) => def.id));
    expect(ids.size).toBe(8);
    const roles = new Set(COMPANION_DEFINITIONS.map((def) => def.role));
    expect(roles).toEqual(new Set(['collector', 'defender', 'hunter']));
    for (const def of COMPANION_DEFINITIONS) {
      expect(def.title.length).toBeGreaterThan(1);
      expect(def.description.length).toBeGreaterThan(10);
      expect(def.roleTitle.length).toBeGreaterThan(3);
      expect(companionById(def.id)?.index).toBe(def.index);
      expect(companionIndexById(def.id)).toBe(def.index);
    }
    expect(companionById('unknown')).toBeNull();
    expect(companionIndexById('unknown')).toBe(-1);
  });

  it('открытие за боссов 1..6 и звёзды 6★/16★', () => {
    const bosses = [1, 2, 3, 4, 5, 6].map((level) => companionForBossLevel(level)?.id);
    expect(bosses).toEqual([
      'spark-moth',
      'shell-turtle',
      'swarm-hawk',
      'mirage-fox',
      'frost-owl',
      'titan-wolf',
    ]);
    expect(companionForBossLevel(0)).toBeNull();
    expect(companionForBossLevel(7)).toBeNull();
    expect(companionsForStars(0)).toEqual([]);
    expect(companionsForStars(5)).toEqual([]);
    expect(companionsForStars(6).map((def) => def.id)).toEqual(['star-panda']);
    expect(companionsForStars(15).map((def) => def.id)).toEqual(['star-panda']);
    expect(companionsForStars(16).map((def) => def.id)).toEqual(['star-panda', 'star-golem']);
    expect(companionsForStars(18).map((def) => def.id)).toEqual(['star-panda', 'star-golem']);
  });

  it('World.setCompanion: известный id активен, неизвестный сбрасывает', () => {
    const world = makeWorld(7701, 'spark-moth');
    expect(world.companionId).toBe('spark-moth');
    expect(world.companionVisualState.active).toBe(true);
    expect(world.companionVisualState.role).toBe('collector');
    world.setCompanion('no-such');
    expect(world.companionId).toBe('');
    expect(world.companionVisualState.active).toBe(false);
    expect(world.companionVisualState.index).toBe(-1);
  });

  it('stateHash учитывает активного спутника', () => {
    const a = makeWorld(7702);
    const b = makeWorld(7702);
    expect(a.stateHash()).toBe(b.stateHash());
    a.setCompanion('spark-moth');
    expect(a.stateHash()).not.toBe(b.stateHash());
    b.setCompanion('spark-moth');
    expect(a.stateHash()).toBe(b.stateHash());
  });
});

describe('Спутники: роли в бою', () => {
  it('Сборщик раз в 0.5 с подбирает монеты/кристаллы в радиусе 150 и отдаёт игроку', () => {
    const world = makeWorld(7710, 'spark-moth');
    expect(COLLECTOR_INTERVAL).toBe(0.5);
    expect(COLLECTOR_RADIUS).toBe(150);
    const comp = world.companionVisualState;
    const cx = comp.x;
    const cy = comp.y;
    world.loot.spawnCoin(cx + 20, cy, 0);
    world.loot.spawnCrystal(cx - 30, cy, 1, 10, 0);
    world.loot.spawnCoin(cx + COLLECTOR_RADIUS + 120, cy, 0);
    expect(countLoot(world)).toBe(3);
    const lengthBefore = world.player.snake.length;
    stepSeconds(world, 0.45);
    // До 0.5 с сборщик ещё не срабатывает.
    expect(countLoot(world)).toBe(3);
    stepSeconds(world, 0.15);
    expect(countLoot(world)).toBe(1);
    expect(world.runStats.coins).toBe(1);
    expect(world.runStats.crystals).toBe(1);
    expect(world.player.snake.length).toBeGreaterThan(lengthBefore);
    // Дальняя монета осталась.
    let farCoins = 0;
    world.loot.forEachActive((item) => {
      if (item.kind === 'coin') farCoins++;
    });
    expect(farCoins).toBe(1);
  });

  it('Защитник: без целей даёт мини-щит (неуязвимость 1.5 с) раз в 25 с', () => {
    const world = makeWorld(7711, 'shell-turtle');
    expect(DEFENDER_INTERVAL).toBe(25);
    expect(DEFENDER_SHIELD_TIME).toBe(1.5);
    world.player.invulnUntil = 0;
    stepSeconds(world, 24.8, 0.05);
    expect(world.player.invulnUntil).toBe(0);
    stepSeconds(world, 0.3, 0.05);
    expect(world.player.invulnUntil).toBeGreaterThan(world.time + 0.8);
    expect(world.player.invulnUntil).toBeLessThanOrEqual(world.time + 1.5 + 1e-6);
    expect(world.companionVisualState.shieldFlash).toBeGreaterThan(0);
    // Мини-щит не расходует заряды щита и не снимает уже большую неуязвимость.
    expect(world.player.shieldCharges).toBe(0);
  });

  it('Защитник: сбивает ближайший ледяной снаряд в радиусе 220 вместо мини-щита', () => {
    const world = makeWorld(7712, 'shell-turtle');
    world.player.invulnUntil = 0;
    stepSeconds(world, 24.8, 0.05);
    const comp = world.companionVisualState;
    expect(world.bossEffects.spawnProjectile(comp.x, comp.y, 0)).toBe(true);
    const pool: BossEffects['projectiles']['pool'] = world.bossEffects.projectiles.pool;
    let projectile = null;
    for (let i = 0; i < pool.capacity; i++) {
      const candidate = pool.getAt(i);
      if (candidate.active) projectile = candidate;
    }
    expect(projectile).not.toBeNull();
    if (projectile === null) return;
    projectile.vx = 0;
    projectile.vy = 0;
    projectile.life = 100;
    stepSeconds(world, 0.3, 0.05);
    expect(world.bossEffects.projectiles.count).toBe(0);
    expect(world.player.invulnUntil).toBe(0);
    expect(world.companionVisualState.shieldFlash).toBeGreaterThan(0);
  });

  it('Защитник: сбивает миньона-змеёныша в радиусе 220', () => {
    const world = makeWorld(7713, 'shell-turtle');
    world.player.invulnUntil = 0;
    stepSeconds(world, 24.8, 0.05);
    const comp = world.companionVisualState;
    expect(world.bossEffects.spawnYoung(comp.x, comp.y, 0, world.time)).toBe(true);
    stepSeconds(world, 0.3, 0.05);
    expect(world.bossEffects.youngCount).toBe(0);
    expect(world.player.invulnUntil).toBe(0);
    expect(world.bossEffects.projectiles.count).toBe(0);
  });

  it('Охотник раз в 1.8 с убивает змеёныша в радиусе 200; без цели заряд сохраняется', () => {
    const world = makeWorld(7714, 'swarm-hawk');
    expect(HUNTER_INTERVAL).toBe(1.8);
    expect(HUNTER_RADIUS).toBe(200);
    world.player.invulnUntil = 9999;
    // 3 секунды без цели: таймер заряжен на пороге и не теряет заряд.
    stepSeconds(world, 3);
    const comp = world.companionVisualState;
    expect(world.bossEffects.spawnYoung(comp.x, comp.y, 0, world.time)).toBe(true);
    world.step(DT);
    expect(world.bossEffects.youngCount).toBe(0);
    let loot = 0;
    world.loot.forEachActive(() => {
      loot++;
    });
    expect(loot).toBeGreaterThanOrEqual(3);

    // Цель за пределами радиуса 200 не убивается.
    world.bossEffects.spawnYoung(comp.x + HUNTER_RADIUS + 150, comp.y, 0, world.time);
    stepSeconds(world, 2);
    expect(world.bossEffects.youngCount).toBe(1);
  });

  it('активный спутник сглаженно летит рядом со змейкой', () => {
    const world = makeWorld(7715, 'spark-moth');
    const player = world.player;
    player.baseSpeed = 160;
    world.setPlayerSteer(0);
    const startX = player.snake.x;
    const startY = player.snake.y;
    let maxJump = 0;
    let prevX = world.companionVisualState.x;
    let prevY = world.companionVisualState.y;
    for (let i = 0; i < 60; i++) {
      world.step(DT);
      const visual = world.companionVisualState;
      maxJump = Math.max(maxJump, Math.hypot(visual.x - prevX, visual.y - prevY));
      prevX = visual.x;
      prevY = visual.y;
    }
    const visual = world.companionVisualState;
    const distToPlayer = Math.hypot(visual.x - player.snake.x, visual.y - player.snake.y);
    expect(player.snake.x - startX).toBeGreaterThan(100);
    expect(Math.hypot(player.snake.x - startX, player.snake.y - startY)).toBeGreaterThan(100);
    // Спутник рядом (в пределах ~60 px от головы) и не телепортируется.
    expect(distToPlayer).toBeGreaterThan(20);
    expect(distToPlayer).toBeLessThan(90);
    expect(maxJump).toBeLessThan(30);
  });
});
