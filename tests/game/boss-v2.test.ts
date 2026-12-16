import { describe, expect, it } from 'vitest';
import {
  BOSS_DEFEAT_BURSTS,
  BOSS_DEFEAT_DURATION,
  BOSS_DEFEAT_INTERVAL,
  BOSS_STUN_DURATION,
} from '../../src/game/boss';
import type { Boss } from '../../src/game/boss';
import {
  IMPACT_CODE_CONTACT,
  IMPACT_CODE_MINE,
  IMPACT_POPUP_CAPACITY,
  IMPACT_POPUP_LIFE,
  IMPACT_TEXT_CONTACT,
  IMPACT_TEXT_MINE,
  ImpactPopupPool,
  impactText,
} from '../../src/game/impact';
import {
  MINE_INTERVAL,
  MINE_PAIR_RADIUS_MAX,
  MINE_PAIR_RADIUS_MIN,
  MINE_SPAWN_MAX,
  MINE_SPAWN_MIN,
} from '../../src/game/mines';
import type { Mine } from '../../src/game/mines';
import { World } from '../../src/game/world';

const DT = 1 / 60;

function findActiveMine(world: World): Mine {
  for (let i = 0; i < world.mines.capacity; i++) {
    const mine = world.mines.getAt(i);
    if (mine.active) return mine;
  }
  throw new Error('активная мина не найдена');
}

function parkBossAt(boss: Boss, x: number, y: number): void {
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

function placePlayerAt(world: World, x: number, y: number, length = 240): void {
  world.player.snake.reset({
    x,
    y,
    angle: 0,
    speed: 0,
    turnRate: 0,
    thickness: world.player.snake.thickness,
    startLength: length,
  });
}

describe('Boss 2.0: оглушение после снятия брони', () => {
  it('hitArmor снимает броню и ставит stun = BOSS_STUN_DURATION; tick уменьшает до нуля', () => {
    const world = new World({ seed: 11, botCount: 0, lootTarget: 0 });
    const boss = world.spawnBoss(0, 1500, 1500, 0);
    expect(boss.stun).toBe(0);
    expect(boss.hitArmor(0, 'contact')).toBe(true);
    expect(boss.armor).toBe(boss.maxArmor - 1);
    expect(boss.stun).toBe(BOSS_STUN_DURATION);
    boss.tick(1, 1);
    expect(boss.stun).toBeCloseTo(BOSS_STUN_DURATION - 1, 6);
    boss.tick(1, 2);
    expect(boss.stun).toBe(0);
  });

  it('оглушённый босс не снимает броню контактом, после истечения stun снова опасен', () => {
    const world = new World({ seed: 12, botCount: 0, lootTarget: 0 });
    const player = world.player;
    placePlayerAt(world, 0, 0);
    player.baseSpeed = 0;
    const boss = world.spawnBoss(0, -100, 0, 0);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(boss.armor).toBe(2);
    expect(boss.stun).toBeGreaterThan(0);
    expect(player.alive).toBe(true);

    // Контакт при готовом кулдауне, но оглушённый босс — броня не теряется.
    placePlayerAt(world, 0, 0);
    parkBossAt(boss, -100, 0);
    boss.contactCooldown = 0;
    boss.invulnUntil = 0;
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(boss.armor).toBe(2);
    expect(boss.stun).toBeGreaterThan(0);

    // Ждём истечения оглушения (контакт каждый шаг, кулдаун сброшен): броня падает.
    let steps = 0;
    while (boss.armor === 2 && steps < 140) {
      placePlayerAt(world, 0, 0);
      parkBossAt(boss, -100, 0);
      boss.contactCooldown = 0;
      boss.invulnUntil = 0;
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
      steps++;
    }
    expect(boss.armor).toBe(1);
    expect(steps).toBeGreaterThan(95);
    expect(steps).toBeLessThan(120);
    expect(boss.stun).toBeGreaterThan(0);
  });

  it('тело оглушённого босса не убивает игрока; после истечения stun — снова смертельно', () => {
    const world = new World({ seed: 13, botCount: 0, lootTarget: 0 });
    const player = world.player;
    placePlayerAt(world, 0, 0);
    player.baseSpeed = 0;
    const boss = world.spawnBoss(0, 100, 0, 0);
    boss.stun = 1;
    player.invulnUntil = 0;
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(player.alive).toBe(true);
    expect(boss.armor).toBe(boss.maxArmor);

    boss.stun = 0;
    placePlayerAt(world, 0, 0);
    player.invulnUntil = 0;
    parkBossAt(boss, 100, 0);
    player.baseSpeed = 0;
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(player.alive).toBe(false);
  });
});

describe('Boss 2.0: мины спавнятся ближе к паре игрок–босс', () => {
  it('при живой паре мина в радиусе 300–900 от игрока, босса или их середины', () => {
    const world = new World({ seed: 21, botCount: 0, lootTarget: 0, arenaRadius: 2800 });
    const player = world.player;
    placePlayerAt(world, 0, 0);
    const boss = world.spawnBoss(0, 0, 900, 0);
    const midX = 0;
    const midY = 450;
    let spawned = 0;
    for (let i = 0; i < 10; i++) {
      world.mines.clear();
      world.mines.update(MINE_INTERVAL, i * 8, boss, world.arena, world.rng, player);
      if (world.mines.count === 0) continue;
      spawned++;
      const mine = findActiveMine(world);
      const dPlayer = Math.hypot(mine.x - player.snake.x, mine.y - player.snake.y);
      const dBoss = Math.hypot(mine.x - boss.snake.x, mine.y - boss.snake.y);
      const dMid = Math.hypot(mine.x - midX, mine.y - midY);
      const nearest = Math.min(dPlayer, dBoss, dMid);
      expect(nearest).toBeLessThanOrEqual(MINE_PAIR_RADIUS_MAX + 1e-6);
      const maxAnchor = Math.max(dPlayer, dBoss, dMid);
      expect(maxAnchor).toBeGreaterThanOrEqual(MINE_PAIR_RADIUS_MIN - 1e-6);
      // Мина не может оказаться на другом краю арены.
      expect(Math.hypot(mine.x, mine.y)).toBeLessThan(1600);
      // Хотя бы один якорь ровно в целевом кольце 300..900.
      const anchors = [dPlayer, dBoss, dMid];
      expect(anchors.some((d) => d >= MINE_PAIR_RADIUS_MIN - 1e-6 && d <= MINE_PAIR_RADIUS_MAX + 1e-6)).toBe(true);
    }
    expect(spawned).toBeGreaterThanOrEqual(8);
  });

  it('без пары (игрок мёртв) — прежнее кольцо 500–1500 от босса', () => {
    const world = new World({ seed: 22, botCount: 0, lootTarget: 0, arenaRadius: 2800 });
    const player = world.player;
    placePlayerAt(world, 0, 0);
    player.alive = false;
    const boss = world.spawnBoss(0, 0, 0, 0);
    let spawned = 0;
    for (let i = 0; i < 6; i++) {
      world.mines.clear();
      world.mines.update(MINE_INTERVAL, i * 8, boss, world.arena, world.rng, player);
      if (world.mines.count === 0) continue;
      spawned++;
      const mine = findActiveMine(world);
      const distance = Math.hypot(mine.x - boss.snake.x, mine.y - boss.snake.y);
      expect(distance).toBeGreaterThanOrEqual(MINE_SPAWN_MIN - 1e-6);
      expect(distance).toBeLessThanOrEqual(MINE_SPAWN_MAX + 1e-6);
    }
    expect(spawned).toBeGreaterThanOrEqual(4);
  });
});

describe('Boss 2.0: импакт снятия брони (попапы и серия тряски)', () => {
  it('контакт даёт попап «ХВОСТ! -1 БРОНЯ!», серийный номер и время импакта', () => {
    const world = new World({ seed: 31, botCount: 0, lootTarget: 0 });
    world.player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
    world.setPlayerSteer(0);
    world.spawnBoss(0, -100, 0, 0);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);

    const impact = world.impactVisualState;
    expect(impact.bossImpactSerial).toBe(1);
    expect(impact.bossImpactTime).toBeCloseTo(world.time, 10);
    expect(impact.popupCount).toBe(1);
    const popup = impact.popups[0];
    expect(popup).toBeDefined();
    expect(popup?.code).toBe(IMPACT_CODE_CONTACT);
    expect(impactText(popup?.code ?? 0)).toBe(IMPACT_TEXT_CONTACT);
    expect(IMPACT_TEXT_CONTACT).toBe('ХВОСТ! -1 БРОНЯ!');
    expect(popup?.life).toBeCloseTo(IMPACT_POPUP_LIFE, 9);
    expect(Number.isFinite(popup?.x)).toBe(true);
    expect(Number.isFinite(popup?.y)).toBe(true);

    // Игрок далеко и неуязвим: через 1.3 с попап истекает.
    world.player.invulnUntil = 99999;
    placePlayerAt(world, 1500, 1500);
    for (let i = 0; i < 80; i++) world.step(DT);
    expect(world.impactVisualState.popupCount).toBe(0);
  });

  it('мина даёт попап «МИНА! -1 БРОНЯ!» и оглушение босса', () => {
    const world = new World({ seed: 32, botCount: 0, lootTarget: 0 });
    placePlayerAt(world, 0, 0);
    const boss = world.spawnBoss(0, 1500, 1500, 0);
    expect(world.mines.spawnAt(boss.snake.x, boss.snake.y, world.time)).toBe(true);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);

    const impact = world.impactVisualState;
    expect(boss.armor).toBe(boss.maxArmor - 1);
    expect(boss.stun).toBeGreaterThan(0);
    expect(impact.bossImpactSerial).toBe(1);
    expect(impact.popupCount).toBe(1);
    expect(impact.popups[0]?.code).toBe(IMPACT_CODE_MINE);
    expect(impactText(IMPACT_CODE_MINE)).toBe(IMPACT_TEXT_MINE);
    expect(IMPACT_TEXT_MINE).toBe('МИНА! -1 БРОНЯ!');
  });

  it('пул попапов фиксированной ёмкости: вытесняет старые и истекает по возрасту', () => {
    const pool = new ImpactPopupPool();
    for (let i = 0; i < IMPACT_POPUP_CAPACITY + 4; i++) {
      pool.push('boss-armor-mine', i, -i, 1.3);
    }
    expect(pool.count).toBe(IMPACT_POPUP_CAPACITY);
    expect(pool.capacity).toBe(IMPACT_POPUP_CAPACITY);
    for (let i = 0; i < pool.capacity; i++) {
      expect(pool.isActive(i)).toBe(true);
      expect(pool.getCode(i)).toBe(IMPACT_CODE_MINE);
    }
    pool.push('level-loss', 5, 5, 0.5);
    pool.update(0.4);
    expect(pool.count).toBe(IMPACT_POPUP_CAPACITY);
    pool.update(1.0);
    expect(pool.count).toBe(0);
  });
});

describe('Boss 2.0: финал — 1.2-сек серия взрывов вдоль тела до победы', () => {
  function reachCampaignBoss(seed: number): World {
    const world = new World({ seed, mode: 'campaign', campaignLevel: 1 });
    const target = world.campaignState.targetMass;
    const missing = target - world.player.snake.length;
    if (missing > 0) world.player.snake.grow(missing + 20);
    let steps = 0;
    while (world.campaignPhase !== 'siren' && steps < 20) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
      steps++;
    }
    steps = 0;
    while (world.campaignPhase !== 'boss' && steps < 400) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
      steps++;
    }
    expect(world.campaignPhase).toBe('boss');
    return world;
  }

  it('снятие последней брони запускает 8 взрывов вдоль тела и победу ровно через ~1.2 с', () => {
    const world = reachCampaignBoss(41);
    const boss = world.boss;
    if (boss === null) throw new Error('босс не появился');
    boss.armor = 1;
    boss.contactCooldown = 0;
    boss.mineCooldown = 0;
    boss.invulnUntil = 0;
    expect(world.mines.spawnAt(boss.snake.x, boss.snake.y, world.time)).toBe(true);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);

    expect(boss.defeated).toBe(true);
    expect(world.campaignPhase).toBe('boss');
    expect(boss.defeatTimer).toBeCloseTo(BOSS_DEFEAT_DURATION, 9);
    expect(boss.defeatElapsed).toBe(0);
    expect(boss.defeatBursts).toBe(1);
    expect(BOSS_DEFEAT_BURSTS).toBe(8);

    // Точки взрывов распределены вдоль тела от головы к хвосту.
    const length = boss.snake.length;
    let previousDistance = -1;
    for (let i = 0; i < BOSS_DEFEAT_BURSTS; i++) {
      const distance = boss.defeatDistance[i] as number;
      expect(distance).toBeGreaterThan(previousDistance);
      expect(distance).toBeGreaterThanOrEqual(0);
      expect(distance).toBeLessThanOrEqual(length + 1e-6);
      expect(distance).toBeCloseTo((length * i) / (BOSS_DEFEAT_BURSTS - 1), 4);
      previousDistance = distance;
      expect(Number.isFinite(boss.defeatX[i])).toBe(true);
      expect(Number.isFinite(boss.defeatY[i])).toBe(true);
    }
    expect(boss.defeatX[0]).toBeCloseTo(boss.snake.x, 6);
    expect(boss.defeatY[0]).toBeCloseTo(boss.snake.y, 6);

    let victoryStep = -1;
    let burstsAtHalf = 0;
    let previousBursts = boss.defeatBursts;
    for (let step = 1; step <= 90; step++) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
      expect(boss.defeatBursts).toBeGreaterThanOrEqual(previousBursts);
      previousBursts = boss.defeatBursts;
      if (step === 36) {
        burstsAtHalf = boss.defeatBursts;
        expect(world.campaignPhase).toBe('boss');
      }
      if (step === 70) {
        expect(world.campaignPhase).toBe('boss');
        expect(boss.defeatTimer).toBeGreaterThan(0);
      }
      if (world.campaignPhase === 'victory') {
        victoryStep = step;
        break;
      }
    }
    expect(burstsAtHalf).toBeGreaterThanOrEqual(4);
    expect(burstsAtHalf).toBeLessThan(BOSS_DEFEAT_BURSTS);
    expect(victoryStep).toBeGreaterThanOrEqual(71);
    expect(victoryStep).toBeLessThanOrEqual(73);
    expect(boss.defeatBursts).toBe(BOSS_DEFEAT_BURSTS);
    expect(boss.defeatTimer).toBe(0);
    expect(boss.defeatElapsed).toBeCloseTo(BOSS_DEFEAT_DURATION, 6);
    expect(BOSS_DEFEAT_INTERVAL).toBeCloseTo(0.15, 12);
    expect(world.campaignPhase).toBe('victory');
  });

  it('resetForSpawn сбрасывает stun, серию взрывов и броню', () => {
    const world = new World({ seed: 42, botCount: 0, lootTarget: 0 });
    const boss = world.spawnBoss(0, 1000, 1000, 0);
    boss.armor = 1;
    expect(boss.hitArmor(0, 'contact')).toBe(true);
    expect(boss.defeatTimer).toBeGreaterThan(0);
    boss.resetForSpawn(0, 0, 0, 0);
    expect(boss.stun).toBe(0);
    expect(boss.defeatTimer).toBe(0);
    expect(boss.defeatElapsed).toBe(0);
    expect(boss.defeatBursts).toBe(0);
    expect(boss.defeated).toBe(false);
    expect(boss.armor).toBe(boss.maxArmor);
    expect(boss.defeatX[0]).toBe(0);
  });
});
