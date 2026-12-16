import { describe, expect, it } from 'vitest';
import { World } from '../../src/game/world';
import type { Actor } from '../../src/game/actor';
import {
  LEVEL_THRESHOLDS,
  levelForLength,
  levelThreshold,
  thicknessForLevel,
} from '../../src/game/evolution';
import { LEVEL_LOSS_FLASH_DURATION } from '../../src/game/impact';
import type { Boss } from '../../src/game/boss';

const DT = 1 / 60;

function resolvePerks(world: World): void {
  for (let i = 0; i < 4; i++) {
    if (!world.perks.awaitingChoice) world.pollPerkOffer();
    if (!world.perks.awaitingChoice) break;
    world.choosePerk(0);
  }
}

function advanceUntil(world: World, predicate: () => boolean, maxSteps = 600): number {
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

/** Кампания уровня 1: игрок неподвижен, доведён до нужной длины и фазы boss. */
function reachBossWithLength(length: number): { world: World; boss: Boss } {
  const world = new World({ seed: 4242, mode: 'campaign', campaignLevel: 1 });
  const player = world.player;
  const missing = length - player.snake.length;
  if (missing > 0) player.snake.grow(missing);
  player.baseSpeed = 0;
  player.snake.speed = 0;
  player.syncEvolution();
  resolvePerks(world);
  advanceUntil(world, () => world.campaignPhase === 'siren', 10);
  expect(world.campaignPhase).toBe('siren');
  advanceUntil(world, () => world.campaignPhase === 'boss', 400);
  expect(world.campaignPhase).toBe('boss');
  const boss = world.boss;
  if (boss === null) throw new Error('босс не появился');
  return { world, boss };
}

function countLevelLossCrystals(world: World): number {
  let count = 0;
  world.loot.forEachActive((item) => {
    if (item.kind !== 'crystal') return;
    if (item.mass !== 2 || item.score !== 20) return;
    const dist = Math.hypot(item.x, item.y);
    if (dist >= 60 && dist <= 170) count++;
  });
  return count;
}

describe('Кампания: потеря уровня при смерти в boss-фазе', () => {
  it('Ур. 2 → Ур. 1: длина чуть ниже порога, толщина пересчитана, дроп 8–10 и вспышка', () => {
    const { world, boss } = reachBossWithLength(420); // Ур. 2 (320..429)
    const player = world.player;
    expect(player.level).toBe(2);
    const scoreBefore = player.score;
    const bossArmor = boss.armor;
    player.invulnUntil = 0;

    world.killActor(player);

    expect(world.lives).toBe(2);
    expect(world.campaignPhase).toBe('boss');
    expect(player.alive).toBe(true);
    expect(player.level).toBe(1);
    expect(player.snake.length).toBe(levelThreshold(2) - 1);
    expect(player.snake.length).toBe(LEVEL_THRESHOLDS[1] as number - 1);
    expect(levelForLength(player.snake.length)).toBe(1);
    expect(player.snake.thickness).toBeCloseTo(thicknessForLevel(1), 10);
    expect(player.headRadius).toBeCloseTo(thicknessForLevel(1) * 0.5, 10);
    expect(player.snake.x).toBeCloseTo(0, 9);
    expect(player.snake.y).toBeCloseTo(0, 9);
    expect(player.invulnUntil).toBeGreaterThan(world.time);
    expect(player.score).toBe(scoreBefore);
    expect(boss.armor).toBe(bossArmor);

    const impact = world.impactVisualState;
    expect(impact.levelLossFlashTimer).toBe(LEVEL_LOSS_FLASH_DURATION);
    expect(impact.levelLossFlashSerial).toBe(1);
    expect(impact.levelLossDropCount).toBeGreaterThanOrEqual(8);
    expect(impact.levelLossDropCount).toBeLessThanOrEqual(10);
    expect(countLevelLossCrystals(world)).toBe(impact.levelLossDropCount);

    world.step(DT);
    expect(world.impactVisualState.levelLossFlashTimer).toBeLessThan(LEVEL_LOSS_FLASH_DURATION);
    expect(world.impactVisualState.levelLossFlashTimer).toBeGreaterThan(0);
  });

  it('Ур. 4 → Ур. 3: теряется ровно один уровень (длина = порог Ур.4 − 1)', () => {
    const { world } = reachBossWithLength(600); // Ур. 4 (580..779)
    const player = world.player;
    expect(player.level).toBe(4);
    player.invulnUntil = 0;
    const oldLength = player.snake.length;
    expect(oldLength).toBe(600);

    world.killActor(player);

    expect(world.lives).toBe(2);
    expect(player.level).toBe(3);
    expect(player.snake.length).toBe(levelThreshold(4) - 1);
    expect(player.snake.length).toBe(579);
    expect(player.snake.thickness).toBeCloseTo(thicknessForLevel(3), 10);
    expect(player.headRadius).toBeCloseTo(thicknessForLevel(3) * 0.5, 10);
    const impact = world.impactVisualState;
    expect(impact.levelLossDropCount).toBeGreaterThanOrEqual(8);
    expect(impact.levelLossDropCount).toBeLessThanOrEqual(10);
    expect(impact.levelLossFlashTimer).toBe(LEVEL_LOSS_FLASH_DURATION);
  });

  it('Ур. 1 остаётся Ур. 1, но кристаллы и вспышка по правилам; третья смерть — поражение', () => {
    const { world } = reachBossWithLength(420); // Ур. 2
    const player = world.player;
    player.invulnUntil = 0;
    world.killActor(player);
    expect(player.level).toBe(1);
    expect(world.lives).toBe(2);
    const lengthAtOne = player.snake.length;
    const thicknessAtOne = player.snake.thickness;
    const serialAfterFirst = world.impactVisualState.levelLossFlashSerial;

    // Вторая смерть: игрок уже Ур. 1 — остаётся Ур. 1, но дроп и вспышка срабатывают.
    player.invulnUntil = 0;
    world.killActor(player);
    expect(world.lives).toBe(1);
    expect(player.alive).toBe(true);
    expect(player.level).toBe(1);
    expect(player.snake.length).toBe(lengthAtOne);
    expect(player.snake.thickness).toBeCloseTo(thicknessAtOne, 10);
    const impact = world.impactVisualState;
    expect(impact.levelLossFlashSerial).toBe(serialAfterFirst + 1);
    expect(impact.levelLossFlashTimer).toBe(LEVEL_LOSS_FLASH_DURATION);
    expect(impact.levelLossDropCount).toBeGreaterThanOrEqual(8);
    expect(impact.levelLossDropCount).toBeLessThanOrEqual(10);

    // Третья смерть: жизней не осталось — поражение без возрождения.
    player.invulnUntil = 0;
    world.killActor(player);
    expect(world.lives).toBe(0);
    expect(world.campaignPhase).toBe('defeat');
    expect(player.alive).toBe(false);
    expect(player.respawnIn).toBe(0);
  });

  it('смерть вне boss-фазы (collect) не отнимает уровень и не роняет кристаллы', () => {
    const world = new World({ seed: 4243, mode: 'campaign', campaignLevel: 1 });
    const player: Actor = world.player;
    player.snake.grow(400); // 640 → Ур. 4
    player.syncEvolution();
    expect(player.level).toBe(4);
    const lengthBefore = player.snake.length;
    player.invulnUntil = 0;
    world.killActor(player);
    expect(player.level).toBe(4);
    expect(player.snake.length).toBe(lengthBefore);
    expect(world.impactVisualState.levelLossFlashTimer).toBe(0);
    expect(world.impactVisualState.levelLossDropCount).toBe(0);
  });

  it('детерминизм: одинаковые смерти дают одинаковый stateHash и уровень', () => {
    function scenario(): World {
      const { world } = reachBossWithLength(600);
      world.player.invulnUntil = 0;
      world.killActor(world.player);
      return world;
    }
    const a = scenario();
    const b = scenario();
    expect(a.player.level).toBe(3);
    expect(b.player.level).toBe(3);
    expect(a.player.snake.length).toBe(579);
    expect(a.stateHash()).toBe(b.stateHash());
    expect(a.impactVisualState.levelLossDropCount).toBe(b.impactVisualState.levelLossDropCount);
  });
});
