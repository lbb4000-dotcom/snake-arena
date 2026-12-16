import { describe, expect, it } from 'vitest';
import { RESPAWN_DELAY } from '../../src/game/actor';
import {
  BOSS_CONTACT_COOLDOWN,
  BOSS_CONTACT_COINS,
  BOSS_CONTACT_CRYSTALS,
  BOSS_CONTACT_CRYSTAL_MASS,
  BOSS_EXPLOSION_COINS,
  BOSS_EXPLOSION_CRYSTAL_MASS,
  BOSS_EXPLOSION_MASS,
  BOSS_MINE_COOLDOWN,
} from '../../src/game/boss';
import type { Boss } from '../../src/game/boss';
import { World } from '../../src/game/world';

const DT = 1 / 60;

interface LootSummary {
  crystals: number;
  coins: number;
  crystalMass: number;
}

function makeCombatWorld(seed: number): World {
  const world = new World({ seed, botCount: 0, lootTarget: 0 });
  world.player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
  world.setPlayerSteer(0);
  return world;
}

function countLoot(world: World): LootSummary {
  const summary: LootSummary = { crystals: 0, coins: 0, crystalMass: 0 };
  world.loot.forEachActive((item) => {
    if (item.kind === 'crystal') {
      summary.crystals++;
      summary.crystalMass += item.mass;
    } else if (item.kind === 'coin') {
      summary.coins++;
    }
  });
  return summary;
}

function parkBoss(boss: Boss, x = 1500, y = 1500): void {
  boss.snake.reset({
    x,
    y,
    angle: 0,
    speed: boss.baseSpeed,
    turnRate: boss.definition.turnRate,
    thickness: boss.snake.thickness,
    startLength: boss.snake.length,
  });
}

function placeContact(world: World, boss: Boss): void {
  world.player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
  boss.snake.reset({
    x: -100,
    y: 0,
    angle: 0,
    speed: boss.baseSpeed,
    turnRate: boss.definition.turnRate,
    thickness: boss.snake.thickness,
    startLength: boss.snake.length,
  });
}

describe('Урон по броне босса', () => {
  it('касание головы босса по телу игрока: −1 броня, отскок ~60 px и дроп 12+8', () => {
    const world = makeCombatWorld(1);
    const boss = world.spawnBoss(0, -100, 0, 0);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);

    expect(boss.armor).toBe(2);
    expect(boss.maxArmor).toBe(3);
    expect(boss.contactCooldown).toBeCloseTo(BOSS_CONTACT_COOLDOWN, 5);
    confirmDrop(world, BOSS_CONTACT_CRYSTALS, BOSS_CONTACT_COINS);

    const movedBack = -100 - boss.snake.x;
    expect(movedBack).toBeGreaterThan(50);
    expect(movedBack).toBeLessThan(70);
  });

  it('два касания в окне 2 с снимают только одну броню; после кулдауна — вторую', () => {
    const world = makeCombatWorld(2);
    const boss = world.spawnBoss(0, -100, 0, 0);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(boss.armor).toBe(2);
    const firstLoot = countLoot(world);
    expect(firstLoot.crystals).toBe(BOSS_CONTACT_CRYSTALS);

    placeContact(world, boss);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(boss.armor).toBe(2);
    expect(countLoot(world)).toEqual(firstLoot);

    for (let i = 0; i < 130; i++) {
      world.player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
      parkBoss(boss);
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
    }
    expect(boss.contactCooldown).toBe(0);

    placeContact(world, boss);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(boss.armor).toBe(1);
    const secondLoot = countLoot(world);
    expect(secondLoot.crystals).toBe(BOSS_CONTACT_CRYSTALS * 2);
    expect(secondLoot.coins).toBe(BOSS_CONTACT_COINS * 2);
  });

  it('фазы меняются на порогах 2/3 и 1/3 брони и ускоряют босса', () => {
    const world = makeCombatWorld(3);
    const boss = world.spawnBoss(0, 1500, 1500, 0);
    expect(boss.phase).toBe(1);
    const phase1Speed = boss.phaseSpeedMultiplier;

    expect(boss.hitArmor(0, 'contact')).toBe(true);
    expect(boss.armor).toBe(2);
    expect(boss.phase).toBe(2);
    const phase2Speed = boss.phaseSpeedMultiplier;
    expect(phase2Speed).toBeGreaterThan(phase1Speed);

    boss.tick(2.1, 2.1);
    expect(boss.hitArmor(2.1, 'contact')).toBe(true);
    expect(boss.armor).toBe(1);
    expect(boss.phase).toBe(3);
    expect(boss.phaseSpeedMultiplier).toBeGreaterThan(phase2Speed);

    boss.tick(4.3, 4.3);
    expect(boss.hitArmor(4.3, 'contact')).toBe(true);
    expect(boss.armor).toBe(0);
    expect(boss.phase).toBe(3);
    expect(boss.defeated).toBe(true);
  });

  it('armor 0: defeated, victoryBurst и взрыв-дроп массы 120 плюс 40 монет', () => {
    const world = makeCombatWorld(4);
    const boss = world.spawnBoss(0, -100, 0, 0);
    boss.armor = 1;
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);

    expect(boss.armor).toBe(0);
    expect(boss.defeated).toBe(true);
    expect(boss.alive).toBe(false);
    expect(boss.victoryBurst).toBe(true);
    expect(world.bossDefeated).toBe(true);
    expect(world.bossState.active).toBe(false);
    expect(world.bossState.defeated).toBe(true);
    expect(world.bossState.attack).toBe('salute');

    const explosionCrystals = Math.ceil(BOSS_EXPLOSION_MASS / BOSS_EXPLOSION_CRYSTAL_MASS);
    const explosionMass = explosionCrystals * BOSS_EXPLOSION_CRYSTAL_MASS;
    const loot = countLoot(world);
    expect(loot.crystals).toBe(BOSS_CONTACT_CRYSTALS + explosionCrystals);
    expect(loot.coins).toBe(BOSS_CONTACT_COINS + BOSS_EXPLOSION_COINS);
    expect(loot.crystalMass).toBe(
      BOSS_CONTACT_CRYSTALS * BOSS_CONTACT_CRYSTAL_MASS + explosionMass,
    );
    expect(explosionMass).toBe(BOSS_EXPLOSION_MASS);
  });

  it('новый spawnBoss сбрасывает defeat и очищает лужи, змеёнышей, снаряды и мины', () => {
    const world = makeCombatWorld(5);
    const boss = world.spawnBoss(0, -100, 0, 0);
    boss.armor = 1;
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(world.bossDefeated).toBe(true);
    expect(world.bossEffects.spawnPuddle(0, 0, world.time)).toBe(true);
    expect(world.bossEffects.spawnYoung(0, 0, 0, world.time)).toBe(true);
    expect(world.bossEffects.spawnProjectile(0, 0, 0)).toBe(true);
    expect(world.mines.spawnAt(100, 100, world.time)).toBe(true);

    const next = world.spawnBoss(1);
    expect(world.boss).toBe(next);
    expect(world.bossDefeated).toBe(false);
    expect(next.armor).toBe(4);
    expect(next.phase).toBe(1);
    expect(world.bossEffects.puddles.count).toBe(0);
    expect(world.bossEffects.young.count).toBe(0);
    expect(world.bossEffects.projectiles.count).toBe(0);
    expect(world.mines.count).toBe(0);
  });
});

describe('Энерго-мины против босса', () => {
  it('мина снимает броню, исчезает, кулдаун 1 с отдельный от контактного', () => {
    const world = makeCombatWorld(6);
    const boss = world.spawnBoss(0, 1500, 1500, 0);
    expect(boss.mineCooldown).toBe(0);
    expect(boss.contactCooldown).toBe(0);

    expect(world.mines.spawnAt(boss.snake.x, boss.snake.y, world.time)).toBe(true);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(boss.armor).toBe(2);
    expect(world.mines.count).toBe(0);
    expect(boss.mineCooldown).toBeGreaterThan(0);
    expect(boss.contactCooldown).toBe(0);

    expect(world.mines.spawnAt(boss.snake.x, boss.snake.y, world.time)).toBe(true);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(boss.armor).toBe(2);
    expect(world.mines.count).toBe(1);

    const blockedMine = findActiveMine(world);
    const mineX = blockedMine.x;
    const mineY = blockedMine.y;
    let wait = 0;
    while (boss.armor === 2 && wait < 80) {
      boss.snake.reset({
        x: mineX,
        y: mineY,
        angle: 0,
        speed: boss.baseSpeed,
        turnRate: boss.definition.turnRate,
        thickness: boss.snake.thickness,
        startLength: boss.snake.length,
      });
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
      wait++;
    }
    expect(wait).toBeGreaterThanOrEqual(Math.round(BOSS_MINE_COOLDOWN / DT) - 1);
    expect(wait).toBeLessThanOrEqual(Math.round(BOSS_MINE_COOLDOWN / DT) + 3);
    expect(boss.armor).toBe(1);
    expect(world.mines.count).toBe(0);
  });

  it('игрок не умирает от мины, мина только пульсирует', () => {
    const world = makeCombatWorld(7);
    world.player.snake.reset({ x: 600, y: 0, angle: 0, startLength: 240 });
    world.spawnBoss(0, -1800, -1800, 0);
    expect(world.mines.spawnAt(600, 0, world.time)).toBe(true);

    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(world.player.alive).toBe(true);
    expect(world.minesState.playerInside).toBe(1);
    expect(findActiveMine(world).pulse).toBeGreaterThan(0);

    for (let i = 0; i < 30; i++) world.step(DT);
    expect(world.player.alive).toBe(true);
  });
});

describe('Тело босса смертельно для игрока', () => {
  it('голова игрока в теле босса: обычная смерть, дроп и респавн через 2.5 с', () => {
    const world = makeCombatWorld(8);
    world.player.snake.reset({ x: 300, y: 0, angle: 0, startLength: 240 });
    world.spawnBoss(0, 100, 0, Math.PI);

    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(world.player.alive).toBe(false);
    expect(world.player.respawnIn).toBeGreaterThan(0);

    const deadAt = world.time;
    for (let i = 0; i < 220 && !world.player.alive; i++) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
    }
    expect(world.player.alive).toBe(true);
    expect(world.time - deadAt).toBeGreaterThanOrEqual(RESPAWN_DELAY - 0.1);
    expect(world.time - deadAt).toBeLessThan(RESPAWN_DELAY + 1);
    expect(world.player.invulnUntil).toBeGreaterThan(world.time);
  });
});

function findActiveMine(world: World) {
  for (let i = 0; i < world.mines.capacity; i++) {
    const mine = world.mines.getAt(i);
    if (mine.active) return mine;
  }
  throw new Error('активная мина не найдена');
}

function confirmDrop(world: World, crystals: number, coins: number): void {
  const loot = countLoot(world);
  expect(loot.crystals).toBe(crystals);
  expect(loot.coins).toBe(coins);
  expect(loot.crystalMass).toBe(crystals * BOSS_CONTACT_CRYSTAL_MASS);
}
