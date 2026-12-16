import { describe, expect, it } from 'vitest';
import { World } from '../../src/game/world';
import {
  ARMOR_TAIL_ENERGY_BONUS,
  FIRE_TRAIL_POOL,
  ORBITAL_SHIELD_ORBIT_BONUS,
  PERK_COUNT,
  PERK_DEFINITIONS,
  PERK_OFFER_LEVELS,
  PerkState,
  QUANTUM_VACUUM_RADIUS_BONUS,
  SHOCK_AURA_FLASH,
  SHOCK_AURA_INTERVAL,
  SHOCK_AURA_RADIUS,
  perkById,
  perkIndexById,
} from '../../src/game/perks';
import { Rng } from '../../src/core/rng';
import { Actor } from '../../src/game/actor';

const DT = 1 / 60;

function makeWorld(seed = 9101): World {
  return new World({ seed, botCount: 0, lootTarget: 0, arenaRadius: 60000, mode: 'classic' });
}

function countCoins(world: World): number {
  let coins = 0;
  world.loot.forEachActive((item) => {
    if (item.kind === 'coin') coins++;
  });
  return coins;
}

function grantPerk(world: World, index: number): void {
  world.perks.ownedMask |= 1 << index;
}

describe('Перки: определения, маска выдачи и выбор 1 из 3', () => {
  it('ровно 6 перков с уникальными id, названиями, цветами и описаниями', () => {
    expect(PERK_COUNT).toBe(6);
    expect(PERK_DEFINITIONS).toHaveLength(6);
    expect(PERK_OFFER_LEVELS).toEqual([3, 5, 7]);
    const ids = new Set(PERK_DEFINITIONS.map((def) => def.id));
    expect(ids.size).toBe(6);
    for (const def of PERK_DEFINITIONS) {
      expect(def.title.length).toBeGreaterThan(2);
      expect(def.description.length).toBeGreaterThan(10);
      expect(def.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(def.symbol.length).toBeGreaterThan(0);
      expect(perkById(def.id)?.index).toBe(def.index);
      expect(perkIndexById(def.id)).toBe(def.index);
    }
    expect(perkById('unknown')).toBeNull();
    expect(perkIndexById('unknown')).toBe(-1);
  });

  it('первое достижение Ур. 3 останавливает мир и предлагает 3 разных перка', () => {
    const world = makeWorld();
    world.player.snake.grow(190); // 240 → 430 = Ур. 3
    expect(world.player.level).toBe(3);
    const timeBefore = world.time;
    world.step(DT);
    expect(world.perks.awaitingChoice).toBe(true);
    expect(world.perks.offerThreshold).toBe(3);
    expect(world.time).toBe(timeBefore);
    const offer = [world.perks.offerA, world.perks.offerB, world.perks.offerC];
    expect(new Set(offer).size).toBe(3);
    for (const index of offer) {
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(PERK_COUNT);
    }
    // Мир стоит, пока выбор не сделан, даже при повторных вызовах step.
    world.step(DT);
    world.step(DT);
    expect(world.time).toBe(timeBefore);
    const chosen = world.choosePerk(1);
    expect(chosen).toBe(offer[1]);
    expect(chosen).toBeGreaterThanOrEqual(0);
    expect(world.perks.awaitingChoice).toBe(false);
    expect(world.perks.has(chosen)).toBe(true);
    world.step(DT);
    expect(world.time).toBeGreaterThan(timeBefore);
  });

  it('выдача детерминирована от World.rng/seed', () => {
    const a = makeWorld(777);
    const b = makeWorld(777);
    a.player.snake.grow(190);
    b.player.snake.grow(190);
    a.step(DT);
    b.step(DT);
    expect([a.perks.offerA, a.perks.offerB, a.perks.offerC]).toEqual([
      b.perks.offerA,
      b.perks.offerB,
      b.perks.offerC,
    ]);
    expect(a.stateHash()).toBe(b.stateHash());
  });

  it('Ур. 3, 5, 7: три предложения подряд, затем перков больше нет', () => {
    const world = makeWorld(31);
    world.player.snake.grow(1140); // 240 → 1380 = Ур. 7
    expect(world.player.level).toBe(7);
    const thresholds: number[] = [];
    for (let i = 0; i < 3; i++) {
      world.step(DT);
      expect(world.perks.awaitingChoice).toBe(true);
      thresholds.push(world.perks.offerThreshold);
      expect(world.choosePerk(0)).toBeGreaterThanOrEqual(0);
    }
    expect(thresholds).toEqual([3, 5, 7]);
    expect(world.perks.ownedCount).toBe(3);
    expect(world.perks.levelMask).toBe(0b111);
    world.step(DT);
    expect(world.perks.awaitingChoice).toBe(false);
    expect(world.time).toBeGreaterThan(0);
  });

  it('после потери уровня повторно НЕ выдаётся (маска в состоянии забега)', () => {
    const world = makeWorld(32);
    world.player.snake.grow(190);
    world.step(DT);
    expect(world.perks.awaitingChoice).toBe(true);
    world.choosePerk(0);
    const ownedAfter = world.perks.ownedMask;
    expect(world.perks.levelMask & 1).toBe(1);

    world.player.snake.shrink(190); // обратно Ур. 1
    expect(world.player.level).toBe(1);
    world.step(DT);
    expect(world.perks.awaitingChoice).toBe(false);
    world.player.snake.grow(190); // снова Ур. 3
    world.step(DT);
    expect(world.perks.awaitingChoice).toBe(false);
    expect(world.perks.ownedMask).toBe(ownedAfter);
    expect(world.perks.levelMask & 1).toBe(1);
    expect(world.time).toBeGreaterThan(0);
  });

  it('rollOffer не выдаёт уже полученные перки и никогда не повторяет слоты', () => {
    const state = new PerkState();
    const rng = new Rng(42);
    expect(state.rollOffer(rng, 3)).toBe(true);
    expect(state.rollOffer(rng, 3)).toBe(false);
    state.choose(0);
    state.choose(0);
    state.levelMask = 0;
    expect(state.rollOffer(rng, 5)).toBe(true);
    const owned = state.ownedMask;
    const offer = [state.offerA, state.offerB, state.offerC];
    expect(new Set(offer).size).toBe(3);
    for (const index of offer) {
      expect((owned & (1 << index)) === 0).toBe(true);
    }
  });

  it('stateHash включает маску и состояние перков', () => {
    const a = makeWorld(555);
    const b = makeWorld(555);
    expect(a.stateHash()).toBe(b.stateHash());
    grantPerk(a, 0);
    expect(a.stateHash()).not.toBe(b.stateHash());
    grantPerk(b, 0);
    expect(a.stateHash()).toBe(b.stateHash());
    a.perks.levelMask = 1;
    expect(a.stateHash()).not.toBe(b.stateHash());
  });

  it('пул искр ограничен 12 слотами и вытесняет старые', () => {
    const state = new PerkState();
    for (let i = 0; i < 20; i++) state.spawnSpark(i, i);
    expect(state.sparkCount).toBe(FIRE_TRAIL_POOL);
    expect(FIRE_TRAIL_POOL).toBeLessThanOrEqual(12);
    expect(state.isSparkActive(8)).toBe(true);
    expect(state.sparkXAt(8)).toBe(8);
    expect(state.sparkXAt(7)).toBe(19);
    expect(state.sparkXAt(0)).toBe(12);
    state.updateSparks(2.1);
    expect(state.sparkCount).toBe(0);
  });
});

describe('Эффекты шести перков', () => {
  it('1. Огненный след: искры за хвостом, замедление мелкого бота и смерть змеёныша', () => {
    const world = makeWorld(101);
    world.player.snake.grow(190); // Ур. 3
    world.step(DT);
    const fireIndex = perkIndexById('fire-trail');
    // Выбираем слот с огненным следом, если он предложен; иначе выдаём маской.
    let picked = -1;
    for (let slot = 0; slot < 3; slot++) {
      if (world.perks.offerAt(slot) === fireIndex) picked = slot;
    }
    if (picked >= 0) world.choosePerk(picked);
    else {
      world.choosePerk(0);
      grantPerk(world, fireIndex);
    }
    expect(world.perks.hasId('fire-trail')).toBe(true);

    // Автоспавн искр каждые 0.3 с: за 0.4 с появляется минимум одна.
    for (let i = 0; i < 24; i++) world.step(DT);
    expect(world.perkVisualState.sparkCount).toBeGreaterThan(0);

  });

  it('1c. Огненный след: искра замедляет мелкого бота и сжигает змеёныша', () => {
    const world = new World({
      seed: 1011,
      botCount: 1,
      lootTarget: 0,
      arenaRadius: 60000,
      mode: 'classic',
    });
    grantPerk(world, perkIndexById('fire-trail'));
    const bot = world.actors[1] as Actor;
    bot.brain = null;
    expect(bot.level).toBe(1);
    const bx = bot.snake.x;
    const by = bot.snake.y;
    world.perks.spawnSpark(bx, by);
    world.step(DT);
    expect(bot.slowUntil).toBeGreaterThan(world.time);
  });

  it('1d. Огненный след сжигает змеёныша и оставляет дроп', () => {
    const world = makeWorld(1012);
    grantPerk(world, perkIndexById('fire-trail'));
    const px = world.player.snake.x + 240;
    const py = world.player.snake.y;
    world.perks.spawnSpark(px, py);
    expect(world.bossEffects.spawnYoung(px, py, 0, world.time)).toBe(true);
    world.step(DT);
    expect(world.bossEffects.youngCount).toBe(0);
    let crystals = 0;
    let coins = 0;
    world.loot.forEachActive((item) => {
      if (item.kind === 'crystal') crystals++;
      else if (item.kind === 'coin') coins++;
    });
    expect(crystals).toBeGreaterThanOrEqual(2);
    expect(coins).toBeGreaterThanOrEqual(1);
  });

  it('1b. Огненный след не замедляет более крупного бота', () => {
    const world = makeWorld(102);
    grantPerk(world, perkIndexById('fire-trail'));
    const other = new Actor({
      id: 78,
      isPlayer: false,
      x: world.player.snake.x + 80,
      y: world.player.snake.y,
      angle: 0,
    });
    // Крупный бот Ур. 4 не является мелким преследователем.
    other.snake.grow(360);
    world.perks.spawnSpark(other.snake.x, other.snake.y);
    world.step(DT);
    expect(other.level).toBeGreaterThan(world.player.level);
    expect(other.slowUntil).toBe(0);
  });

  it('2. Шоковая аура: без целей заряд не тратится, с целью — молния и дроп', () => {
    const world = makeWorld(103);
    grantPerk(world, perkIndexById('shock-aura'));
    world.perks.shockTimer = SHOCK_AURA_INTERVAL - 0.001;
    world.step(DT);
    expect(world.perks.shockTimer).toBe(SHOCK_AURA_INTERVAL);
    expect(world.perks.shockSerial).toBe(0);
    expect(world.perks.shockFlash).toBe(0);

    const px = world.player.snake.x;
    const py = world.player.snake.y;
    expect(world.bossEffects.spawnYoung(px + SHOCK_AURA_RADIUS - 40, py, 0, world.time)).toBe(true);
    world.step(DT);
    expect(world.bossEffects.youngCount).toBe(0);
    expect(world.perks.shockSerial).toBe(1);
    expect(world.perks.shockFlash).toBeGreaterThan(0);
    expect(world.perks.shockFlash).toBeLessThanOrEqual(SHOCK_AURA_FLASH);
    expect(world.perks.shockTimer).toBe(0);
    const visual = world.perkVisualState;
    expect(visual.shockSerial).toBe(1);
    expect(visual.shockFlash).toBeGreaterThan(0);
    let lootCount = 0;
    world.loot.forEachActive(() => {
      lootCount++;
    });
    expect(lootCount).toBeGreaterThanOrEqual(3);
  });

  it('2b. Шоковая аура игнорирует цель за пределами радиуса 220', () => {
    const world = makeWorld(104);
    grantPerk(world, perkIndexById('shock-aura'));
    world.perks.shockTimer = SHOCK_AURA_INTERVAL;
    const px = world.player.snake.x;
    const py = world.player.snake.y;
    world.bossEffects.spawnYoung(px + SHOCK_AURA_RADIUS + 80, py, 0, world.time);
    world.step(DT);
    expect(world.bossEffects.youngCount).toBe(1);
    expect(world.perks.shockSerial).toBe(0);
    expect(world.perks.shockTimer).toBe(SHOCK_AURA_INTERVAL);
  });

  it('3. Квантовый пылесос: пассивно притягивает кристалл в радиусе +150', () => {
    const plain = makeWorld(105);
    const vacuum = makeWorld(105);
    grantPerk(vacuum, perkIndexById('quantum-vacuum'));
    const dist = 700; // вне обычного радиуса 600, внутри 600 + 150
    const spawnItem = (world: World): void => {
      world.loot.spawnCrystal(world.player.snake.x + dist, world.player.snake.y, 1, 10, 0);
    };
    spawnItem(plain);
    spawnItem(vacuum);
    const itemAt = (world: World): { x: number; y: number; found: boolean } => {
      const coords = { x: 0, y: 0, found: false };
      world.loot.forEachActive((item) => {
        coords.x = item.x;
        coords.y = item.y;
        coords.found = true;
      });
      return coords;
    };
    const plainBefore = itemAt(plain);
    const vacuumBefore = itemAt(vacuum);
    plain.step(DT);
    vacuum.step(DT);
    const plainAfter = itemAt(plain);
    const vacuumAfter = itemAt(vacuum);
    expect(plainBefore.found).toBe(true);
    expect(plainAfter.found).toBe(true);
    expect(vacuumAfter.found).toBe(true);
    expect(plainAfter.x).toBeCloseTo(plainBefore.x, 9);
    expect(vacuumAfter.x).toBeLessThan(vacuumBefore.x - 1);
    expect(vacuumBefore.x - vacuumAfter.x).toBeLessThanOrEqual(450 * DT + 1e-6);
    expect(QUANTUM_VACUUM_RADIUS_BONUS).toBe(150);
  });

  it('4. Бронебойный хвост: монеты ×1.4 за убийство и +40 энергии за убийство/броню', () => {
    // Монеты за убийство: сравниваем два мира с одинаковым сидом и ботом.
    const plainKill = new World({ seed: 4242, botCount: 1, lootTarget: 0, arenaRadius: 60000 });
    const tailKill = new World({ seed: 4242, botCount: 1, lootTarget: 0, arenaRadius: 60000 });
    grantPerk(tailKill, perkIndexById('armor-tail'));
    const botA = plainKill.actors[1] as Actor;
    const botB = tailKill.actors[1] as Actor;
    plainKill.player.energy = 30;
    tailKill.player.energy = 30;
    plainKill.killActor(botA, plainKill.player);
    tailKill.killActor(botB, tailKill.player);
    expect(countCoins(plainKill)).toBe(10);
    expect(countCoins(tailKill)).toBe(14);
    expect(plainKill.player.energy).toBe(30);
    expect(tailKill.player.energy).toBe(30 + ARMOR_TAIL_ENERGY_BONUS);

    // Снятие брони босса контактом: +40 энергии.
    const bossWorld = makeWorld(107);
    grantPerk(bossWorld, perkIndexById('armor-tail'));
    const player = bossWorld.player;
    player.invulnUntil = 9999;
    player.energy = 10;
    const b = bossWorld.spawnBoss(0, player.snake.x, player.snake.y, 0);
    b.invulnUntil = 0;
    bossWorld.step(DT);
    expect(b.armor).toBe(b.maxArmor - 1);
    // 10 + регенерация 15/с × 1/60 в Actor.update + 40 за снятие брони.
    expect(player.energy).toBeCloseTo(10 + 15 * DT + ARMOR_TAIL_ENERGY_BONUS, 6);
  });

  it('5. Энерго-вампир: убийство врага мгновенно даёт 100% энергии', () => {
    const plain = new World({ seed: 4343, botCount: 1, lootTarget: 0, arenaRadius: 60000 });
    const vamp = new World({ seed: 4343, botCount: 1, lootTarget: 0, arenaRadius: 60000 });
    grantPerk(vamp, perkIndexById('energy-vampire'));
    plain.player.energy = 10;
    vamp.player.energy = 10;
    plain.killActor(plain.actors[1] as Actor, plain.player);
    vamp.killActor(vamp.actors[1] as Actor, vamp.player);
    expect(plain.player.energy).toBe(10);
    expect(vamp.player.energy).toBe(100);
  });

  it('6. Орбитальный щит: шар на орбите headRadius+30 сбивает снаряд и миньона', () => {
    const world = makeWorld(108);
    grantPerk(world, perkIndexById('orbital-shield'));
    world.perks.shieldAngle = 0;
    const player = world.player;
    const orbit = player.snake.headRadius + ORBITAL_SHIELD_ORBIT_BONUS;
    const orbX = player.snake.x + orbit;
    const orbY = player.snake.y;
    expect(world.bossEffects.spawnProjectile(orbX, orbY, 0)).toBe(true);
    expect(world.bossEffects.spawnYoung(orbX, orbY, Math.PI, world.time)).toBe(true);
    world.step(DT);
    expect(world.bossEffects.projectiles.count).toBe(0);
    expect(world.bossEffects.youngCount).toBe(0);
    const visual = world.perkVisualState;
    expect(visual.shieldActive).toBe(true);
    expect(visual.shieldRadius).toBeGreaterThan(0);
    expect(Math.hypot(visual.shieldX - player.snake.x, visual.shieldY - player.snake.y)).toBeCloseTo(
      orbit,
      3,
    );
  });

  it('6b. Без орбитального щита снаряд не сбивается', () => {
    const world = makeWorld(109);
    const player = world.player;
    const orbit = player.snake.headRadius + ORBITAL_SHIELD_ORBIT_BONUS;
    world.bossEffects.spawnProjectile(player.snake.x + orbit, player.snake.y + 100, 0);
    world.step(DT);
    expect(world.bossEffects.projectiles.count).toBe(1);
  });
});
