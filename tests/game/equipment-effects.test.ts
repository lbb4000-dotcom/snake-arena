import { describe, expect, it } from 'vitest';
import { World } from '../../src/game/world';
import type { GameMode, WorldOptions } from '../../src/game/world';
import type { Actor } from '../../src/game/actor';
import { resolveEquipment } from '../../src/game/equipment';
import type { EquipmentLoadout } from '../../src/game/equipment';

const DT = 1 / 60;

function loadout(slots: Record<string, string>): EquipmentLoadout {
  const inventory: Record<string, number> = {};
  for (const key of Object.values(slots)) inventory[key] = 1;
  return resolveEquipment(inventory, slots);
}

interface WorldSetup {
  seed?: number;
  mode?: GameMode;
  botCount?: number;
  arenaRadius?: number;
  lootTarget?: number;
  equipment?: EquipmentLoadout;
  campaignLevel?: number;
}

function makeWorld(setup: WorldSetup = {}): World {
  const options: WorldOptions = {
    seed: setup.seed ?? 9001,
    botCount: setup.botCount ?? 0,
    lootTarget: setup.lootTarget ?? 0,
    arenaRadius: setup.arenaRadius ?? 60000,
    mode: setup.mode ?? 'classic',
  };
  if (setup.equipment !== undefined) options.equipment = setup.equipment;
  if (setup.campaignLevel !== undefined) options.campaignLevel = setup.campaignLevel;
  return new World(options);
}

function place(actor: Actor, x: number, y: number, angle: number, length: number): void {
  actor.brain = null;
  actor.baseSpeed = 0;
  actor.alive = true;
  actor.respawnIn = 0;
  actor.invulnUntil = 0;
  actor.slowUntil = 0;
  actor.shieldCharges = 0;
  actor.boostActive = false;
  actor.boostWanted = false;
  actor.snake.reset({
    x,
    y,
    angle,
    speed: 0,
    turnRate: 0,
    thickness: 22,
    startLength: length,
  });
  actor.syncEvolution();
}

function resolvePerks(world: World): void {
  for (let i = 0; i < 4; i++) {
    if (!world.perks.awaitingChoice) world.pollPerkOffer();
    if (!world.perks.awaitingChoice) break;
    world.choosePerk(0);
  }
}

describe('Экипировка в бою: оружие носа', () => {
  it('Плазменные Клыки: периодический урон и замедление мелкого бота, сбивание снаряда и миньона', () => {
    const world = makeWorld({
      botCount: 1,
      equipment: loadout({ weapon: 'plasma-fangs:common:1' }),
    });
    const player = world.player;
    const bot = world.actors[1] as Actor;
    place(player, 0, 0, 0, 300);
    place(bot, 28, 0, Math.PI, 300);
    expect(player.level).toBe(1);
    expect(bot.level).toBe(1);
    // 30 шагов: таймер 0.5 с — клыки срабатывают на 31-м шаге.
    for (let i = 0; i < 30; i++) world.step(DT);
    expect(bot.snake.length).toBe(300);
    // Снаряд и змеёныш рядом с головой перед срабатыванием клыков.
    expect(world.bossEffects.spawnProjectile(18, 0, Math.PI / 2)).toBe(true);
    expect(world.bossEffects.spawnYoung(22, 0, 0, world.time)).toBe(true);
    world.step(DT);
    expect(bot.snake.length).toBeCloseTo(300 - 18, 5);
    expect(bot.slowUntil).toBeGreaterThan(world.time);
    expect(world.bossEffects.projectiles.count).toBe(0);
    expect(world.bossEffects.youngCount).toBe(0);
  });

  it('Крио-Жало: замедляет бота в радиусе головы (скорость ×0.5)', () => {
    const world = makeWorld({
      botCount: 1,
      equipment: loadout({ weapon: 'cryo-sting:common:1' }),
    });
    const player = world.player;
    const bot = world.actors[1] as Actor;
    place(player, 0, 0, 0, 300);
    place(bot, 35, 0, Math.PI, 300);
    bot.brain = null;
    bot.baseSpeed = 160;
    world.step(DT);
    expect(bot.slowUntil).toBeGreaterThan(world.time);
    world.step(DT);
    expect(bot.snake.speed).toBeCloseTo(80, 5);
    expect(bot.alive).toBe(true);
  });

  it('Квантовый Клинок: энергомеч при бусте рубит снаряды и миньонов', () => {
    const bladeWorld = makeWorld({
      equipment: loadout({ weapon: 'quantum-blade:legendary:1' }),
    });
    const player = bladeWorld.player;
    place(player, 0, 0, 0, 240);
    expect(bladeWorld.bossEffects.spawnProjectile(60, 0, 0)).toBe(true);
    expect(bladeWorld.bossEffects.spawnYoung(60, 0, 0, bladeWorld.time)).toBe(true);
    bladeWorld.setPlayerBoost(true);
    bladeWorld.step(DT);
    expect(bladeWorld.equipment.bladeActive).toBe(true);
    expect(bladeWorld.equipmentVisualState.bladeActive).toBe(true);
    expect(bladeWorld.equipmentVisualState.bladeLength).toBeGreaterThan(100);
    expect(bladeWorld.bossEffects.projectiles.count).toBe(0);
    expect(bladeWorld.bossEffects.youngCount).toBe(0);

    const idleWorld = makeWorld({
      equipment: loadout({ weapon: 'quantum-blade:legendary:1' }),
    });
    place(idleWorld.player, 0, 0, 0, 240);
    expect(idleWorld.bossEffects.spawnProjectile(60, 0, 0)).toBe(true);
    idleWorld.setPlayerBoost(false);
    idleWorld.step(DT);
    expect(idleWorld.equipment.bladeActive).toBe(false);
    expect(idleWorld.bossEffects.projectiles.count).toBe(1);
  });

  it('Квантовый Клинок (Легенда) снижает порог пожирания с +2 до +1 уровня', () => {
    const placeBotBody = (bot: Actor): { x: number; y: number } => {
      bot.brain = null;
      bot.baseSpeed = 0;
      bot.snake.reset({
        x: 1000,
        y: 0,
        angle: Math.PI,
        speed: 160,
        turnRate: 0,
        thickness: 22,
        startLength: 350,
      });
      const steps = Math.ceil(350 / (160 * DT)) + 4;
      for (let i = 0; i < steps; i++) bot.snake.update(DT);
      bot.snake.speed = 0;
      const out = { x: 0, y: 0 };
      if (!bot.snake.getBodyPointAtDistance(120, out)) throw new Error('нет точки тела');
      return out;
    };

    const withBlade = makeWorld({
      botCount: 1,
      equipment: loadout({ weapon: 'quantum-blade:legendary:1' }),
    });
    const playerA = withBlade.player;
    const botA = withBlade.actors[1] as Actor;
    const pointA = placeBotBody(botA);
    place(playerA, pointA.x, pointA.y, 0, 430);
    expect(playerA.level).toBe(3);
    expect(botA.level).toBe(2);
    resolvePerks(withBlade);
    withBlade.step(DT);
    expect(playerA.alive).toBe(true);
    expect(botA.alive).toBe(false);
    expect(playerA.kills).toBe(1);

    const withoutBlade = makeWorld({ botCount: 1 });
    const playerB = withoutBlade.player;
    const botB = withoutBlade.actors[1] as Actor;
    const pointB = placeBotBody(botB);
    place(playerB, pointB.x, pointB.y, 0, 430);
    resolvePerks(withoutBlade);
    withoutBlade.step(DT);
    expect(playerB.alive).toBe(true);
    expect(botB.alive).toBe(true);
    expect(playerB.kills).toBe(0);
    expect(botB.snake.length).toBeLessThan(350);

    const epicBlade = makeWorld({
      botCount: 1,
      equipment: loadout({ weapon: 'quantum-blade:epic:5' }),
    });
    const playerC = epicBlade.player;
    const botC = epicBlade.actors[1] as Actor;
    const pointC = placeBotBody(botC);
    place(playerC, pointC.x, pointC.y, 0, 430);
    resolvePerks(epicBlade);
    epicBlade.step(DT);
    expect(botC.alive).toBe(true);
    expect(playerC.kills).toBe(0);
  });
});

describe('Экипировка в бою: броня корпуса', () => {
  it('Карбон-Чешуя: снижает подрезку хвоста и продлевает неуязвимость', () => {
    const baseWorld = makeWorld({ arenaRadius: 3000 });
    place(baseWorld.player, 2998, 0, 0, 400);
    baseWorld.step(DT);
    const baseLength = baseWorld.player.snake.length;
    const baseInvuln = baseWorld.player.invulnUntil;
    expect(baseLength).toBe(300);

    const armored = makeWorld({
      arenaRadius: 3000,
      equipment: loadout({ armor: 'carbon-scales:common:1' }),
    });
    place(armored.player, 2998, 0, 0, 400);
    armored.step(DT);
    expect(armored.player.snake.length).toBeGreaterThan(baseLength);
    expect(armored.player.snake.length).toBeCloseTo(400 - 88, 4);
    expect(armored.player.invulnUntil).toBeGreaterThan(baseInvuln);
    expect(armored.equipment.protection).toBeCloseTo(0.15, 10);
  });

  it('Анкило-Панцирь: раз в 18 с автоматически даёт щит, если его нет', () => {
    const world = makeWorld({ equipment: loadout({ armor: 'ankylo-shell:common:1' }) });
    const player = world.player;
    expect(world.equipment.autoShieldInterval).toBeCloseTo(18, 10);
    for (let i = 0; i < 359; i++) world.step(0.05);
    expect(player.shieldCharges).toBe(0);
    for (let i = 0; i < 3; i++) world.step(0.05);
    expect(player.shieldCharges).toBe(1);
    expect(world.equipment.autoShieldFlash).toBeGreaterThan(0);
  });

  it('Эгида Титана: +1 жизнь в Кампании (3+1) только на Легенде', () => {
    const normal = makeWorld({ mode: 'campaign', campaignLevel: 1 });
    expect(normal.lives).toBe(3);
    const aegis = makeWorld({
      mode: 'campaign',
      campaignLevel: 1,
      equipment: loadout({ armor: 'titan-aegis:legendary:1' }),
    });
    expect(aegis.lives).toBe(4);
    const epicAegis = makeWorld({
      mode: 'campaign',
      campaignLevel: 1,
      equipment: loadout({ armor: 'titan-aegis:epic:5' }),
    });
    expect(epicAegis.lives).toBe(3);
  });

  it('Эгида Титана: при потере жизни в Кампании волна отбрасывает босса, +1 жизнь расходуется', () => {
    const world = makeWorld({
      mode: 'campaign',
      campaignLevel: 1,
      seed: 4242,
      equipment: loadout({ armor: 'titan-aegis:legendary:1' }),
    });
    const player = world.player;
    expect(world.lives).toBe(4);
    player.snake.grow(160);
    player.baseSpeed = 0;
    player.snake.speed = 0;
    player.syncEvolution();
    resolvePerks(world);
    for (let i = 0; i < 10 && world.campaignPhase !== 'siren'; i++) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
    }
    expect(world.campaignPhase).toBe('siren');
    for (let i = 0; i < 400 && world.campaignPhase !== 'boss'; i++) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
    }
    expect(world.campaignPhase).toBe('boss');
    const boss = world.boss;
    if (boss === null) throw new Error('босс не появился');
    boss.teleportTo(300, 0, Math.PI);
    player.invulnUntil = 0;
    const radiusBefore = world.arena.radius;
    world.killActor(player);
    expect(world.lives).toBe(3);
    expect(boss.snake.x).toBeGreaterThan(400);
    expect(world.arena.isInside(boss.snake.x, boss.snake.y, boss.snake.headRadius)).toBe(true);
    expect(world.arena.radius).toBe(radiusBefore);
    expect(world.equipmentVisualState.shockwaveSerial).toBe(1);
    expect(player.alive).toBe(true);
  });

  it('Эгида Титана: снятие на 1 жизни в фазе boss не оставляет 0 жизней; повторное надевание корректно', () => {
    const aegis = loadout({ armor: 'titan-aegis:legendary:1' });
    const world = makeWorld({
      mode: 'campaign',
      campaignLevel: 1,
      seed: 4242,
      equipment: aegis,
    });
    expect(world.lives).toBe(4);
    const player = world.player;
    player.snake.grow(160);
    player.baseSpeed = 0;
    player.snake.speed = 0;
    player.syncEvolution();
    resolvePerks(world);
    for (let i = 0; i < 10 && world.campaignPhase !== 'siren'; i++) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
    }
    expect(world.campaignPhase).toBe('siren');
    for (let i = 0; i < 400 && world.campaignPhase !== 'boss'; i++) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
    }
    expect(world.campaignPhase).toBe('boss');

    // Три потери жизни: 4 → 1, фаза boss продолжается.
    for (let i = 0; i < 3; i++) world.killActor(player);
    expect(world.campaignPhase).toBe('boss');
    expect(world.lives).toBe(1);
    expect(player.alive).toBe(true);

    // Снятие Эгиды на 1 жизни: жизни не опускаются до 0, поражения нет.
    world.setEquipment(null);
    expect(world.equipment.extraLives).toBe(0);
    expect(world.lives).toBe(1);
    expect(world.campaignPhase).toBe('boss');
    expect(world.player.alive).toBe(true);

    // Повторное надевание снова добавляет бонус к текущим жизням (1 → 2).
    world.setEquipment(aegis);
    expect(world.equipment.extraLives).toBe(1);
    expect(world.lives).toBe(2);
    expect(world.campaignPhase).toBe('boss');

    // Рестарт уровня с Эгидой даёт корректный максимум 3 + 1 = 4.
    world.restartLevel();
    expect(world.campaignPhase).toBe('collect');
    expect(world.lives).toBe(4);

    // Снятие/надевание при полных жизнях: обычная дельта 4→3→4.
    world.setEquipment(null);
    expect(world.lives).toBe(3);
    world.setEquipment(aegis);
    expect(world.lives).toBe(4);
    expect(world.campaignPhase).toBe('collect');
  });

  it('Эгида Титана: при потере щита волна отбрасывает бота и не ломает арену', () => {
    const world = makeWorld({
      botCount: 1,
      arenaRadius: 3000,
      equipment: loadout({ armor: 'titan-aegis:legendary:1' }),
    });
    const player = world.player;
    const bot = world.actors[1] as Actor;
    place(player, 2998, 0, 0, 240);
    place(bot, 2940, 0, Math.PI, 300);
    player.shieldCharges = 1;
    const radiusBefore = world.arena.radius;
    world.step(DT);
    expect(player.shieldCharges).toBe(0);
    expect(bot.snake.x).toBeLessThan(2940 - 100);
    expect(world.arena.isInside(bot.snake.x, bot.snake.y, bot.snake.headRadius)).toBe(true);
    expect(world.arena.radius).toBe(radiusBefore);
    expect(world.equipmentVisualState.shockwaveTimer).toBeGreaterThan(0);
    expect(world.equipmentVisualState.shockwaveSerial).toBe(1);
    expect(world.equipment.shockwaveRadius).toBeCloseTo(260 * 2.2, 6);
    expect(world.equipment.shockwavePush).toBeCloseTo(180 * 2.2, 6);
  });
});

describe('Экипировка в бою: хвостовой реактор', () => {
  it('Форсаж Раптора: выше скорость и буст, ниже расход энергии', () => {
    const fastWorld = makeWorld({
      equipment: loadout({ tail: 'raptor-overdrive:legendary:5' }),
    });
    const baseWorld = makeWorld();
    const eq = fastWorld.equipment;
    expect(eq.speedBonus).toBeGreaterThan(0);
    expect(eq.boostSpeedBonus).toBeGreaterThan(0);
    expect(eq.boostDrainReduction).toBeGreaterThan(0);
    // Статический бонус применён к базовой скорости игрока.
    expect(fastWorld.player.baseSpeed).toBeCloseTo(160 * (1 + eq.speedBonus), 6);
    expect(fastWorld.player.boostSpeedScale).toBeCloseTo(1 + eq.boostSpeedBonus, 8);
    expect(fastWorld.player.boostDrainScale).toBeCloseTo(1 - eq.boostDrainReduction, 8);
    const basePlayer = baseWorld.player;
    const fastPlayer = fastWorld.player;
    place(basePlayer, 0, 0, 0, 240);
    place(fastPlayer, 0, 0, 0, 240);
    basePlayer.baseSpeed = 160;
    fastPlayer.baseSpeed = 160;
    baseWorld.setPlayerBoost(true);
    fastWorld.setPlayerBoost(true);
    baseWorld.step(DT);
    fastWorld.step(DT);
    expect(fastPlayer.snake.speed).toBeCloseTo(
      basePlayer.snake.speed * (1 + eq.boostSpeedBonus),
      4,
    );
    expect(fastPlayer.energy).toBeGreaterThan(basePlayer.energy);
  });

  it('Вихрь-Турбина: притягивает лут к хвосту и ранит бота рядом с хвостом', () => {
    const world = makeWorld({
      botCount: 1,
      equipment: loadout({ tail: 'vortex-turbine:common:1' }),
    });
    const player = world.player;
    const bot = world.actors[1] as Actor;
    place(player, 0, 0, 0, 240);
    place(bot, -240, 30, 0, 300);
    const coin = world.loot.spawnCoin(-300, 0, 0);
    expect(coin).not.toBeNull();
    if (coin === null) return;
    const startDist = Math.hypot(coin.x - -240, coin.y - 0);
    world.step(DT);
    expect(Math.hypot(coin.x - -240, coin.y - 0)).toBeLessThan(startDist);
    // 49 шагов: интервал 0.8 с → одно срабатывание урона у хвоста.
    for (let i = 0; i < 49; i++) world.step(DT);
    expect(bot.snake.length).toBeLessThan(300);
    expect(bot.snake.length).toBeCloseTo(300 - 10, 4);
    expect(bot.slowUntil).toBeGreaterThan(world.time);
  });

  it('Реактор «Сверхновая»: при бусте оставляет мини-мины за хвостом с клэмпом в арену', () => {
    const world = makeWorld({
      arenaRadius: 800,
      equipment: loadout({ tail: 'supernova-reactor:legendary:1' }),
    });
    const player = world.player;
    place(player, 700, 0, Math.PI, 240);
    world.setPlayerSteer(Math.PI);
    world.setPlayerBoost(true);
    for (let i = 0; i < 40; i++) world.step(DT);
    expect(world.equipment.mineCount).toBeGreaterThanOrEqual(1);
    const eq = world.equipment;
    for (let i = 0; i < 8; i++) {
      if (eq.mineActive[i] !== 1) continue;
      expect(world.arena.isInside(eq.mineX[i] as number, eq.mineY[i] as number, eq.supernovaRadius)).toBe(true);
      expect(eq.mineX[i] as number).toBeLessThan(700);
    }
    // Пул ≤8.
    for (let i = 0; i < 10; i++) eq.spawnMine(0, 0, 4);
    expect(eq.mineCount).toBeLessThanOrEqual(8);
    // Жизнь мины ~4 с: после 4.2 с без новых спавнов мины исчезают.
    world.setPlayerBoost(false);
    eq.clearMines();
    eq.spawnMine(0, 0, 4);
    for (let i = 0; i < 85; i++) world.step(0.05);
    expect(eq.mineCount).toBe(0);
  });

  it('Реактор «Сверхновая»: мина бьёт бота и босса один раз за кулдаун (0.8 с), без двойного урона за тик', () => {
    const world = makeWorld({
      botCount: 1,
      equipment: loadout({ tail: 'supernova-reactor:legendary:1' }),
    });
    const player = world.player;
    const bot = world.actors[1] as Actor;
    place(player, 0, 0, 0, 240);
    place(bot, 500, 0, 0, 300);
    expect(world.equipment.spawnMine(500, 0, 4)).toBe(0);
    world.step(DT);
    const afterFirst = bot.snake.length;
    expect(afterFirst).toBeCloseTo(300 - 22 * 2.2, 4);
    world.step(DT);
    expect(bot.snake.length).toBe(afterFirst);
    for (let i = 0; i < 50; i++) world.step(DT);
    expect(bot.snake.length).toBeLessThan(afterFirst);

    const bossWorld = makeWorld({
      equipment: loadout({ tail: 'supernova-reactor:legendary:1' }),
    });
    place(bossWorld.player, 0, 0, 0, 240);
    const boss = bossWorld.spawnBoss(0, 400, 0, 0);
    const armorBefore = boss.armor;
    const bx = boss.snake.x;
    const by = boss.snake.y;
    expect(bossWorld.equipment.spawnMine(bx, by, 4)).toBe(0);
    bossWorld.step(DT);
    expect(boss.armor).toBe(armorBefore - 1);
    const armorAfter = boss.armor;
    bossWorld.step(DT);
    expect(boss.armor).toBe(armorAfter);
  });
});

describe('Экипировка в бою: квантовое ядро', () => {
  it('Ядро Алчности: +10% монет — 10 собранных монет дают 11 сигналов и +11 в счётчике', () => {
    const world = makeWorld({ equipment: loadout({ core: 'greed-core:common:1' }) });
    const player = world.player;
    place(player, 0, 0, 0, 240);
    for (let i = 0; i < 10; i++) {
      const coin = world.loot.spawnCoin(0, 0, 0);
      if (coin === null) throw new Error('нет монеты');
      world.consumeLoot(player, coin);
    }
    expect(world.runStats.coins).toBe(11);
    expect(world.signals.size).toBe(11);
    const drainKinds: string[] = [];
    world.signals.drain((kind) => {
      drainKinds.push(kind);
    });
    expect(drainKinds.filter((kind) => kind === 'coin')).toHaveLength(11);
  });

  it('Ядро Магнита: усиливает активный магнит и даёт пассивный магнит', () => {
    const base = makeWorld();
    place(base.player, 0, 0, 0, 240);
    base.player.effects.apply('magnet');
    const farBase = base.loot.spawnCoin(800, 0, 0);
    if (farBase === null) throw new Error('нет монеты');
    base.step(DT);
    expect(Math.hypot(farBase.x, farBase.y)).toBeCloseTo(800, 3);

    const strong = makeWorld({
      equipment: loadout({ core: 'magnet-core:legendary:1' }),
    });
    place(strong.player, 0, 0, 0, 240);
    strong.player.effects.apply('magnet');
    const farCoin = strong.loot.spawnCoin(800, 0, 0);
    if (farCoin === null) throw new Error('нет монеты');
    strong.step(DT);
    expect(Math.hypot(farCoin.x, farCoin.y)).toBeLessThan(800);

    const passiveCommon = makeWorld({
      equipment: loadout({ core: 'magnet-core:common:1' }),
    });
    place(passiveCommon.player, 0, 0, 0, 240);
    const nearCommon = passiveCommon.loot.spawnCoin(100, 0, 0);
    if (nearCommon === null) throw new Error('нет монеты');
    passiveCommon.step(DT);
    expect(Math.hypot(nearCommon.x, nearCommon.y)).toBeCloseTo(100, 3);

    const passiveLegend = makeWorld({
      equipment: loadout({ core: 'magnet-core:legendary:1' }),
    });
    place(passiveLegend.player, 0, 0, 0, 240);
    const nearLegend = passiveLegend.loot.spawnCoin(100, 0, 0);
    if (nearLegend === null) throw new Error('нет монеты');
    passiveLegend.step(DT);
    expect(Math.hypot(nearLegend.x, nearLegend.y)).toBeLessThan(100);
  });

  it('Сердце Метатрона: ускоряет реген энергии и зарядку, выпускает ударную волну с кулдауном', () => {
    const baseWorld = makeWorld();
    const heartWorld = makeWorld({
      equipment: loadout({ core: 'metatron-heart:legendary:1' }),
    });
    const basePlayer = baseWorld.player;
    const heartPlayer = heartWorld.player;
    place(basePlayer, 0, 0, 0, 240);
    place(heartPlayer, 0, 0, 0, 240);
    basePlayer.energy = 20;
    heartPlayer.energy = 20;
    baseWorld.step(DT);
    heartWorld.step(DT);
    expect(heartPlayer.energy).toBeGreaterThan(basePlayer.energy);
    expect(heartWorld.equipment.chargeRate).toBeCloseTo(1 + 0.15 * 2.2, 6);

    // Зарядка шоковой ауры перка ускоряется на chargeRate.
    heartWorld.perks.ownedMask = 1 << 1;
    baseWorld.perks.ownedMask = 1 << 1;
    for (let i = 0; i < 5; i++) {
      baseWorld.step(DT);
      heartWorld.step(DT);
    }
    expect(heartWorld.perks.shockTimer).toBeGreaterThan(baseWorld.perks.shockTimer);

    // Ударная волна: бот получает урон и замедление, снаряд сбивается, повторно — только через кулдаун.
    const waveWorld = makeWorld({
      botCount: 1,
      equipment: loadout({ core: 'metatron-heart:legendary:1' }),
    });
    const wp = waveWorld.player;
    const wb = waveWorld.actors[1] as Actor;
    place(wp, 0, 0, 0, 240);
    place(wb, 120, 0, 0, 300);
    const cooldown = waveWorld.equipment.heartWaveCooldown;
    expect(cooldown).toBeCloseTo(4 / Math.sqrt(2.2), 6);
    const charge = waveWorld.equipment.chargeRate;
    const steps = Math.ceil(cooldown / (DT * charge)) + 1;
    for (let i = 0; i < steps - 3; i++) waveWorld.step(DT);
    expect(waveWorld.equipmentVisualState.shockwaveSerial).toBe(0);
    expect(waveWorld.bossEffects.spawnProjectile(160, 0, Math.PI / 2)).toBe(true);
    for (let i = steps - 3; i < steps; i++) waveWorld.step(DT);
    const damaged = wb.snake.length;
    expect(damaged).toBeCloseTo(300 - 16 * 2.2, 4);
    expect(wb.slowUntil).toBeGreaterThan(waveWorld.time);
    expect(waveWorld.bossEffects.projectiles.count).toBe(0);
    expect(waveWorld.equipmentVisualState.shockwaveSerial).toBe(1);
    waveWorld.step(DT);
    expect(wb.snake.length).toBe(damaged);
    for (let i = 0; i < steps + 1; i++) waveWorld.step(DT);
    expect(wb.snake.length).toBeLessThan(damaged);
    expect(waveWorld.equipmentVisualState.shockwaveSerial).toBe(2);
  });
});
