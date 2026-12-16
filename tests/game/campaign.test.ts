import { describe, expect, it } from 'vitest';
import { RESPAWN_DELAY } from '../../src/game/actor';
import type { Actor } from '../../src/game/actor';
import type { Boss } from '../../src/game/boss';
import { BOSS_ID_BASE } from '../../src/game/boss';
import { BOSS_DEFINITIONS } from '../../src/game/bosses';
import {
  BOSS_DEFEAT_BURSTS,
} from '../../src/game/boss';
import {
  CAMPAIGN_BANNER_DURATION,
  CAMPAIGN_BOSS_ENTRY_INVULN,
  CAMPAIGN_COIN_REWARD,
  CAMPAIGN_LEVEL_COUNT,
  CAMPAIGN_LEVELS,
  CAMPAIGN_LIVES,
  CAMPAIGN_RESPAWN_INVULN,
  CAMPAIGN_SCORE_REWARD,
  CAMPAIGN_SIREN_DURATION,
  CAMPAIGN_SIREN_TITLE,
  CAMPAIGN_VICTORY_TITLE,
  campaignLevelData,
} from '../../src/game/campaign';
import type { CampaignLevelData } from '../../src/game/campaign';
import { World } from '../../src/game/world';

const DT = 1 / 60;
const SEED = 20261213;

function makeCampaign(seed = SEED, level = 1): World {
  return new World({ seed, mode: 'campaign', campaignLevel: level });
}

function resolvePerks(world: World): void {
  for (let i = 0; i < 4; i++) {
    if (!world.perks.awaitingChoice) world.pollPerkOffer();
    if (!world.perks.awaitingChoice) break;
    world.choosePerk(0);
  }
}

function growToTarget(world: World): void {
  const target = world.campaignState.targetMass;
  const missing = target - world.player.snake.length;
  if (missing > 0) world.player.snake.grow(missing + 20);
  resolvePerks(world);
}

function advanceUntil(
  world: World,
  predicate: () => boolean,
  maxSteps = 600,
): number {
  let steps = 0;
  while (!predicate() && steps < maxSteps) {
    if (world.perks.awaitingChoice) {
      world.choosePerk(0);
      continue;
    }
    world.step(DT);
    steps++;
  }
  return steps;
}

/** collect → siren: игрок набирает целевую массу. */
function reachSiren(world: World): number {
  growToTarget(world);
  return advanceUntil(world, () => world.campaignPhase === 'siren', 10);
}

/** siren → boss: 2 с сирены. */
function reachBoss(world: World): number {
  return advanceUntil(world, () => world.campaignPhase === 'boss', 400);
}

function activeBoss(world: World): Boss {
  const boss = world.boss;
  if (boss === null) throw new Error('босс кампании не появился');
  return boss;
}

/**
 * Снимает последнюю броню босса и ждёт победу после 1.2-сек серии взрывов
 * (этап 7А): victory наступает не в том же шаге, а через BOSS_DEFEAT_DURATION.
 */
function defeatBoss(world: World): Boss {
  const boss = activeBoss(world);
  boss.armor = 1;
  boss.contactCooldown = 0;
  boss.mineCooldown = 0;
  boss.invulnUntil = 0;
  expect(boss.hitArmor(world.time, 'contact')).toBe(true);
  world.step(DT);
  expect(boss.defeated).toBe(true);
  expect(world.campaignPhase).toBe('boss');
  expect(boss.defeatTimer).toBeGreaterThan(0);
  expect(boss.defeatBursts).toBe(1);
  const steps = advanceUntil(world, () => world.campaignPhase === 'victory', 120);
  expect(steps).toBeGreaterThanOrEqual(70);
  expect(steps).toBeLessThanOrEqual(73);
  expect(boss.defeatBursts).toBe(BOSS_DEFEAT_BURSTS);
  expect(boss.defeatTimer).toBe(0);
  expect(world.campaignPhase).toBe('victory');
  return boss;
}

function levelsData(level: number): CampaignLevelData {
  return campaignLevelData(level);
}

describe('Кампания: инициализация и уровни', () => {
  it('уровень 1: collect, 6 ботов, арена 2800, лут 350, mode=campaign не бросает', () => {
    const world = makeCampaign(101, 1);
    expect(world.mode).toBe('campaign');
    expect(world.campaignLevel).toBe(1);
    expect(world.campaignPhase).toBe('collect');
    expect(world.actors.length).toBe(7);
    expect(world.aliveCount).toBe(7);
    expect(world.arena.radius).toBe(2800);
    expect(world.lootTarget).toBe(350);
    expect(world.loot.activeCount).toBe(350);
    expect(world.lives).toBe(CAMPAIGN_LIVES);
    expect(world.levelCoins).toBe(0);
    expect(world.campaignCoins).toBe(0);
    expect(world.campaignComplete).toBe(false);
    expect(world.campaignLevelComplete).toBe(false);
    expect(world.bossIndex).toBe(0);
    expect(world.boss).toBeNull();
    expect(world.massProgress).toBeCloseTo(240 / 400, 9);

    const state = world.campaignState;
    expect(state.active).toBe(true);
    expect(state.botCount).toBe(6);
    expect(state.targetMass).toBe(400);
  });

  it('данные шести уровней детерминированы и соответствуют боссам', () => {
    expect(CAMPAIGN_LEVELS.length).toBe(CAMPAIGN_LEVEL_COUNT);
    expect(CAMPAIGN_LEVEL_COUNT).toBe(6);
    for (let i = 0; i < CAMPAIGN_LEVELS.length; i++) {
      const level = CAMPAIGN_LEVELS[i] as CampaignLevelData;
      expect(level.index).toBe(i + 1);
      expect(level.bossIndex).toBe(i);
      const definition = BOSS_DEFINITIONS[i];
      expect(definition).toBeDefined();
      if (definition === undefined) continue;
      expect(level.kind).toBe(definition.kind);
      expect(level.bossTitle).toBe(definition.title);
    }
    expect(CAMPAIGN_LEVELS.map((level) => level.targetMass)).toEqual([
      400, 600, 850, 1100, 1400, 1800,
    ]);
    expect(CAMPAIGN_LEVELS.map((level) => level.botCount)).toEqual([
      6, 7, 8, 9, 10, 12,
    ]);
    expect(CAMPAIGN_LEVELS.map((level) => level.arenaRadius)).toEqual([
      2800, 2700, 2600, 2500, 2400, 2300,
    ]);
    expect(CAMPAIGN_LEVELS.map((level) => level.lootTarget)).toEqual([
      350, 380, 420, 460, 500, 550,
    ]);
    expect(() => new World({ seed: 1, mode: 'campaign', campaignLevel: 7 })).toThrow(
      RangeError,
    );
    expect(() => new World({ seed: 1, mode: 'campaign', campaignLevel: 0 })).toThrow(
      RangeError,
    );
  });

  it('startCampaign(level) переключает уровень и сбрасывает монеты/очки', () => {
    const world = makeCampaign(107, 1);
    world.player.score = 999;
    world.player.kills = 5;
    world.startCampaign(3);
    const data = levelsData(3);
    expect(world.campaignLevel).toBe(3);
    expect(world.campaignPhase).toBe('collect');
    expect(world.lives).toBe(CAMPAIGN_LIVES);
    expect(world.arena.radius).toBe(data.arenaRadius);
    expect(world.lootTarget).toBe(data.lootTarget);
    expect(world.actors.length).toBe(data.botCount + 1);
    expect(world.player.score).toBe(0);
    expect(world.player.kills).toBe(0);
    expect(world.campaignCoins).toBe(0);
    expect(world.levelCoins).toBe(0);
    expect(world.campaignComplete).toBe(false);
    expect(world.bossIndex).toBe(data.bossIndex);
    expect(world.boss).toBeNull();
    expect(() => world.startCampaign(9)).toThrow(RangeError);
  });
});

describe('Кампания: сирена и появление босса', () => {
  it('масса ≥ target → siren, баннер 2 с, боты исчезают, игрок неуязвим', () => {
    const world = makeCampaign(102, 1);
    const steps = reachSiren(world);
    expect(steps).toBeLessThanOrEqual(1);
    expect(world.campaignPhase).toBe('siren');
    expect(world.sirenTimer).toBe(CAMPAIGN_SIREN_DURATION);
    expect(world.campaignState.bannerTitle).toBe(CAMPAIGN_SIREN_TITLE);
    expect(world.campaignState.bannerTimer).toBe(CAMPAIGN_BANNER_DURATION);
    expect(world.player.invulnUntil).toBeGreaterThan(world.time);
    expect(world.massProgress).toBe(1);
    expect(world.actors.length).toBe(1);
    expect(world.aliveCount).toBe(1);
    for (let i = 0; i < world.actors.length; i++) {
      const actor = world.actors[i] as Actor;
      expect(actor.isPlayer).toBe(true);
    }
  });

  it('через 2 с сирены — boss, правильный босс в 1800 px, игрок неуязвим', () => {
    const world = makeCampaign(103, 1);
    reachSiren(world);
    const steps = reachBoss(world);
    expect(steps).toBeGreaterThanOrEqual(Math.round(CAMPAIGN_SIREN_DURATION / DT) - 2);
    expect(steps).toBeLessThanOrEqual(Math.round(CAMPAIGN_SIREN_DURATION / DT) + 2);
    expect(world.campaignPhase).toBe('boss');
    expect(world.sirenTimer).toBe(0);

    const boss = activeBoss(world);
    expect(boss.kind).toBe('iron-ram');
    expect(boss.id).toBe(BOSS_ID_BASE);
    expect(boss.defeated).toBe(false);
    expect(boss.armor).toBe(boss.maxArmor);
    const dx = boss.snake.x - world.player.snake.x;
    const dy = boss.snake.y - world.player.snake.y;
    expect(Math.hypot(dx, dy)).toBeCloseTo(1800, 6);
    expect(world.player.invulnUntil).toBeGreaterThan(world.time);
    expect(world.player.invulnUntil - world.time).toBeCloseTo(
      CAMPAIGN_BOSS_ENTRY_INVULN,
      5,
    );
  });
});

describe('Кампания: победа, цепочка 1→6 и награды', () => {
  it('победа → victory +500/+100, через 2 с — уровень 2; цепочка до complete', () => {
    const world = makeCampaign(104, 1);
    reachSiren(world);
    reachBoss(world);
    const scoreBefore = world.player.score;
    const boss = defeatBoss(world);
    expect(boss.defeated).toBe(true);
    expect(world.campaignLevelComplete).toBe(true);
    expect(world.campaignFanfare).toBe(true);
    expect(world.levelCoins).toBe(CAMPAIGN_COIN_REWARD);
    expect(world.campaignCoins).toBe(CAMPAIGN_COIN_REWARD);
    expect(world.player.score).toBeGreaterThanOrEqual(scoreBefore + CAMPAIGN_SCORE_REWARD);
    expect(world.campaignState.bannerTitle).toBe(CAMPAIGN_VICTORY_TITLE);

    const victorySteps = advanceUntil(world, () => world.campaignLevel === 2, 200);
    expect(victorySteps).toBeGreaterThanOrEqual(118);
    expect(victorySteps).toBeLessThanOrEqual(122);
    const level2 = levelsData(2);
    expect(world.campaignPhase).toBe('collect');
    expect(world.lives).toBe(CAMPAIGN_LIVES);
    expect(world.arena.radius).toBe(level2.arenaRadius);
    expect(world.lootTarget).toBe(level2.lootTarget);
    expect(world.loot.activeCount).toBeGreaterThanOrEqual(level2.lootTarget - 5);
    expect(world.loot.activeCount).toBeLessThanOrEqual(level2.lootTarget);
    expect(world.actors.length).toBe(level2.botCount + 1);
    expect(world.boss).toBeNull();
    expect(world.levelCoins).toBe(0);
    expect(world.campaignCoins).toBe(CAMPAIGN_COIN_REWARD);

    for (let level = 2; level <= CAMPAIGN_LEVEL_COUNT; level++) {
      expect(world.campaignLevel).toBe(level);
      expect(world.campaignPhase).toBe('collect');
      const data = levelsData(level);
      expect(world.arena.radius).toBe(data.arenaRadius);
      expect(world.lootTarget).toBe(data.lootTarget);
      expect(world.actors.length).toBe(data.botCount + 1);

      growToTarget(world);
      advanceUntil(world, () => world.campaignPhase === 'siren', 10);
      expect(world.campaignPhase).toBe('siren');
      advanceUntil(world, () => world.campaignPhase === 'boss', 400);
      expect(world.campaignPhase).toBe('boss');
      const bossNow = activeBoss(world);
      expect(bossNow.kind).toBe(data.kind);
      expect(bossNow.id).toBe(BOSS_ID_BASE + data.bossIndex);

      defeatBoss(world);
      expect(world.levelCoins).toBe(CAMPAIGN_COIN_REWARD);
      expect(world.campaignCoins).toBe(level * CAMPAIGN_COIN_REWARD);
      if (level === CAMPAIGN_LEVEL_COUNT) {
        expect(world.campaignComplete).toBe(true);
        expect(world.campaignPhase).toBe('victory');
      }

      if (level < CAMPAIGN_LEVEL_COUNT) {
        advanceUntil(world, () => world.campaignLevel === level + 1, 200);
      }
    }

    advanceUntil(world, () => world.campaignPhase === 'complete', 200);
    expect(world.campaignPhase).toBe('complete');
    expect(world.campaignComplete).toBe(true);
    expect(world.campaignCoins).toBe(CAMPAIGN_LEVEL_COUNT * CAMPAIGN_COIN_REWARD);
    expect(world.campaignLevel).toBe(CAMPAIGN_LEVEL_COUNT);
  }, 60000);
});

describe('Кампания: сброс контрактов и статистики на переходе victory → следующий уровень', () => {
  it('после победы и перехода на Ур. 2 contracts/runStats чистые', () => {
    const world = makeCampaign(109, 1);
    const player = world.player;
    for (let i = 0; i < 20; i++) {
      const item = world.loot.spawnCrystal(player.snake.x + 4, player.snake.y, 1, 10, world.time);
      if (item === null) throw new Error('не удалось создать кристалл');
      world.consumeLoot(player, item);
    }
    expect(world.runStats.crystals).toBe(20);
    expect(world.contractState.completedCount).toBe(1);

    reachSiren(world);
    reachBoss(world);
    defeatBoss(world);
    expect(world.campaignPhase).toBe('victory');
    expect(world.runStats.bosses).toBe(1);
    expect(world.runStats.crystals).toBeGreaterThanOrEqual(20);
    expect(world.contractState.completedCount).toBeGreaterThanOrEqual(1);

    advanceUntil(world, () => world.campaignLevel === 2, 200);
    expect(world.campaignLevel).toBe(2);
    expect(world.campaignPhase).toBe('collect');
    expect(world.runStats.crystals).toBe(0);
    expect(world.runStats.bosses).toBe(0);
    expect(world.runStats.kills).toBe(0);
    // Переход происходит внутри шага: первый шаг нового уровня уже успевает
    // добавить один dt/aliveTime, но накопленных значений прошлого уровня нет.
    expect(world.runStats.aliveTime).toBeLessThan(0.05);
    expect(world.runStats.distance).toBeLessThan(5);
    expect(world.runStats.top5Reached).toBe(false);
    expect(world.runStats.kingReached).toBe(false);
    expect(world.contractState.completedCount).toBe(0);
    expect(world.contractState.index).toBe(0);
    expect(world.contractState.completedSerial).toBe(0);
    expect(world.contractState.awardedCoins).toBe(0);
    expect(world.contractState.awardedTrophies).toBe(0);
    expect(world.contractState.awardedXp).toBe(0);
  });
});

describe('Кампания: жизни и респавн', () => {
  it('смерть в boss: lives 3→2, респавн в центре, броня босса сохраняется; три смерти → defeat', () => {
    const world = makeCampaign(105, 1);
    reachSiren(world);
    reachBoss(world);
    const boss = activeBoss(world);
    boss.armor = 2;
    const score = world.player.score;
    world.player.invulnUntil = 0;

    world.killActor(world.player);
    expect(world.lives).toBe(2);
    expect(world.campaignPhase).toBe('boss');
    expect(world.player.alive).toBe(true);
    expect(world.player.snake.x).toBeCloseTo(0, 9);
    expect(world.player.snake.y).toBeCloseTo(0, 9);
    expect(world.player.invulnUntil - world.time).toBeCloseTo(
      CAMPAIGN_RESPAWN_INVULN,
      6,
    );
    expect(world.player.score).toBe(score);
    expect(boss.armor).toBe(2);
    expect(world.boss).toBe(boss);

    world.killActor(world.player);
    expect(world.lives).toBe(1);
    expect(world.campaignPhase).toBe('boss');
    expect(world.player.alive).toBe(true);

    world.killActor(world.player);
    expect(world.lives).toBe(0);
    expect(world.campaignPhase).toBe('defeat');
    expect(world.player.alive).toBe(false);
    expect(world.player.respawnIn).toBe(0);

    const frozenX = world.player.snake.x;
    world.step(DT);
    expect(world.campaignPhase).toBe('defeat');
    expect(world.player.snake.x).toBe(frozenX);

    world.restartLevel();
    expect(world.campaignLevel).toBe(1);
    expect(world.campaignPhase).toBe('collect');
    expect(world.lives).toBe(CAMPAIGN_LIVES);
    expect(world.player.alive).toBe(true);
    expect(world.boss).toBeNull();
    expect(world.actors.length).toBe(7);
    expect(world.arena.radius).toBe(2800);
    expect(world.lootTarget).toBe(350);
  });

  it('респавн в boss-фазе смотрит на босса, а не от него', () => {
    const world = makeCampaign(108, 1);
    reachSiren(world);
    reachBoss(world);
    const boss = activeBoss(world);
    boss.snake.reset({
      x: -1480,
      y: 0,
      angle: 0,
      speed: boss.baseSpeed,
      turnRate: boss.definition.turnRate,
      thickness: boss.snake.thickness,
      startLength: boss.snake.length,
    });
    world.player.invulnUntil = 0;
    world.killActor(world.player);

    expect(world.player.alive).toBe(true);
    expect(world.player.snake.x).toBeCloseTo(0, 9);
    expect(world.player.snake.y).toBeCloseTo(0, 9);
    expect(Math.cos(world.player.snake.angle)).toBeLessThan(0);
    expect(world.player.snake.angle).toBeCloseTo(Math.PI, 6);
  });

  it('смерть в collect не уменьшает жизни и сохраняет очки кампании', () => {
    const world = makeCampaign(106, 1);
    expect(world.lives).toBe(CAMPAIGN_LIVES);
    world.player.score = 123;
    world.player.invulnUntil = 0;
    world.killActor(world.player);
    expect(world.lives).toBe(CAMPAIGN_LIVES);
    expect(world.campaignPhase).toBe('collect');
    expect(world.player.alive).toBe(false);
    expect(world.player.respawnIn).toBeCloseTo(RESPAWN_DELAY, 6);

    const steps = advanceUntil(world, () => world.player.alive, 300);
    expect(steps).toBeGreaterThanOrEqual(Math.round(RESPAWN_DELAY / DT) - 2);
    expect(steps).toBeLessThanOrEqual(Math.round(RESPAWN_DELAY / DT) + 2);
    expect(world.lives).toBe(CAMPAIGN_LIVES);
    expect(world.player.score).toBe(123);
  });
});

describe('Кампания: детерминизм и стабильность', () => {
  it('300 шагов одинаковы по stateHash; разные уровни дают разный хэш', () => {
    const a = makeCampaign(555, 1);
    const b = makeCampaign(555, 1);
    expect(a.stateHash()).toBe(b.stateHash());

    for (let step = 0; step < 300; step++) {
      const steer = Math.sin(step * 0.05) * 0.9;
      a.setPlayerSteer(steer);
      b.setPlayerSteer(steer);
      a.setPlayerBoost(step % 120 < 30);
      b.setPlayerBoost(step % 120 < 30);
      a.step(DT);
      b.step(DT);
      if (step % 30 === 0) expect(a.stateHash()).toBe(b.stateHash());
    }
    expect(a.stateHash()).toBe(b.stateHash());

    const level1 = makeCampaign(555, 1);
    const level2 = makeCampaign(555, 2);
    expect(level2.campaignLevel).toBe(2);
    expect(level1.stateHash()).not.toBe(level2.stateHash());
    expect(level1.campaignState.level).toBe(1);
    expect(level2.campaignState.level).toBe(2);
  });

  it('1800 шагов кампании без NaN и переполнений, вплоть до complete', () => {
    const world = makeCampaign(801, 1);
    for (let step = 0; step < 1800; step++) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      if (world.campaignPhase === 'collect') growToTarget(world);
      if (world.campaignPhase === 'boss' && world.boss !== null) {
        const boss = world.boss;
        boss.armor = 1;
        boss.contactCooldown = 0;
        boss.mineCooldown = 0;
        boss.invulnUntil = 0;
        boss.hitArmor(world.time, 'contact');
      }
      world.setPlayerSteer(Math.sin(step * 0.05) * 0.9);
      world.setPlayerBoost(step % 300 < 40);
      world.step(0.05);
    }

    expect(world.campaignComplete).toBe(true);
    expect(world.campaignPhase).toBe('complete');
    expect(world.campaignLevel).toBe(CAMPAIGN_LEVEL_COUNT);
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
    expect(world.bossEffects.puddles.count).toBeLessThanOrEqual(6);
    expect(world.minesState.count).toBeLessThanOrEqual(8);
    expect(Number.isFinite(world.stateHash())).toBe(true);
  }, 60000);
});
