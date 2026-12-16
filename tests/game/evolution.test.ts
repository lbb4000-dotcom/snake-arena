import { describe, expect, it } from 'vitest';
import {
  EVOLUTION_BASE_THICKNESS,
  EVOLUTION_MAX_LEVEL,
  EVOLUTION_MAX_MULTIPLIER,
  EVOLUTION_MIN_LEVEL,
  EVOLUTION_MIN_MULTIPLIER,
  FOOD_CHAIN_LEVEL_GAP,
  LEVEL_THRESHOLDS,
  badgeRelationFor,
  canEat,
  clampEvolutionLevel,
  foodChainRelation,
  lengthAfterLevelLoss,
  levelForLength,
  levelThreshold,
  reachScaleForLevel,
  thicknessForLevel,
  thicknessMultiplier,
} from '../../src/game/evolution';
import { ACTOR_START_LENGTH, Actor, ACTOR_DEFAULT_SPEED, ACTOR_DEFAULT_TURN_RATE } from '../../src/game/actor';
import { MagnetSystem } from '../../src/game/magnet';
import { LootPool } from '../../src/game/loot';

describe('Эволюция: пороги уровней 1..10', () => {
  it('таблица порогов: 10 ступеней, строго растёт, ранние пороги сжаты', () => {
    expect(LEVEL_THRESHOLDS).toHaveLength(10);
    expect(EVOLUTION_MIN_LEVEL).toBe(1);
    expect(EVOLUTION_MAX_LEVEL).toBe(10);
    expect(LEVEL_THRESHOLDS[0]).toBe(0);
    for (let i = 1; i < LEVEL_THRESHOLDS.length; i++) {
      expect(LEVEL_THRESHOLDS[i] as number).toBeGreaterThan(LEVEL_THRESHOLDS[i - 1] as number);
    }
    // Заметный рост Ур. 2–3 за первые 30–60 с: пороги близки к стартовой длине 240.
    expect((LEVEL_THRESHOLDS[1] as number) - ACTOR_START_LENGTH).toBeLessThanOrEqual(100);
    expect((LEVEL_THRESHOLDS[2] as number) - ACTOR_START_LENGTH).toBeLessThanOrEqual(220);
    expect((LEVEL_THRESHOLDS[2] as number) - (LEVEL_THRESHOLDS[1] as number)).toBeLessThanOrEqual(140);
  });

  it('levelForLength: границы ступеней и безопасные значения', () => {
    expect(levelForLength(0)).toBe(1);
    expect(levelForLength(-10)).toBe(1);
    expect(levelForLength(Number.NaN)).toBe(1);
    expect(levelForLength(Number.POSITIVE_INFINITY)).toBe(1);
    expect(levelForLength(ACTOR_START_LENGTH)).toBe(1);
    expect(levelForLength(319)).toBe(1);
    expect(levelForLength(320)).toBe(2);
    expect(levelForLength(429)).toBe(2);
    expect(levelForLength(430)).toBe(3);
    expect(levelForLength(579)).toBe(3);
    expect(levelForLength(580)).toBe(4);
    expect(levelForLength(779)).toBe(4);
    expect(levelForLength(780)).toBe(5);
    expect(levelForLength(1040)).toBe(6);
    expect(levelForLength(1380)).toBe(7);
    expect(levelForLength(1820)).toBe(8);
    expect(levelForLength(2400)).toBe(9);
    expect(levelForLength(3149)).toBe(9);
    expect(levelForLength(3150)).toBe(10);
    expect(levelForLength(999999)).toBe(10);
  });

  it('levelThreshold и clampEvolutionLevel работают в 1..10', () => {
    expect(levelThreshold(1)).toBe(0);
    expect(levelThreshold(2)).toBe(320);
    expect(levelThreshold(10)).toBe(3150);
    expect(levelThreshold(0)).toBe(0);
    expect(levelThreshold(99)).toBe(3150);
    expect(clampEvolutionLevel(5.4)).toBe(5);
    expect(clampEvolutionLevel(-3)).toBe(1);
    expect(clampEvolutionLevel(42)).toBe(10);
    expect(clampEvolutionLevel(Number.NaN)).toBe(1);
  });

  it('множитель толщины: 0.85x на Ур. 1 → 2.20x на Ур. 10, линейно с шагом 0.15', () => {
    expect(thicknessMultiplier(1)).toBeCloseTo(EVOLUTION_MIN_MULTIPLIER, 12);
    expect(thicknessMultiplier(10)).toBeCloseTo(EVOLUTION_MAX_MULTIPLIER, 12);
    for (let level = 1; level <= 10; level++) {
      const expected = 0.85 + 0.15 * (level - 1);
      expect(thicknessMultiplier(level)).toBeCloseTo(expected, 12);
      if (level > 1) {
        expect(
          thicknessMultiplier(level) - thicknessMultiplier(level - 1),
        ).toBeCloseTo(0.15, 12);
      }
    }
    expect(thicknessMultiplier(0)).toBeCloseTo(0.85, 12);
    expect(thicknessMultiplier(99)).toBeCloseTo(2.2, 12);
    expect(thicknessForLevel(1)).toBeCloseTo(22 * 0.85, 10);
    expect(thicknessForLevel(10)).toBeCloseTo(22 * 2.2, 10);
    expect(thicknessForLevel(2)).toBeCloseTo(22, 10);
  });

  it('reachScaleForLevel: 1.0 на Ур. 1 → 2.20/0.85 на Ур. 10', () => {
    expect(reachScaleForLevel(1)).toBeCloseTo(1, 12);
    expect(reachScaleForLevel(10)).toBeCloseTo(2.2 / 0.85, 12);
    for (let level = 2; level <= 10; level++) {
      expect(reachScaleForLevel(level)).toBeGreaterThan(reachScaleForLevel(level - 1));
    }
  });

  it('потеря уровня: длина ровно на один уровень ниже; Ур. 1 не меняется', () => {
    expect(lengthAfterLevelLoss(240)).toBe(240);
    expect(levelForLength(lengthAfterLevelLoss(240))).toBe(1);
    for (let level = 2; level <= 10; level++) {
      const threshold = levelThreshold(level);
      const length = threshold;
      const reduced = lengthAfterLevelLoss(length);
      expect(levelForLength(length)).toBe(level);
      expect(levelForLength(reduced)).toBe(level - 1);
      expect(reduced).toBeLessThan(threshold);
      // Дополнительно: произвольная длина внутри уровня тоже даёт ровно −1.
      const inside = Math.floor(threshold + 10);
      if (level < 10) {
        expect(levelForLength(lengthAfterLevelLoss(inside))).toBe(level - 1);
      }
    }
  });

  it('пищевая цепочка: разница ≥2 — добыча/хищник, <2 — нейтрально', () => {
    expect(FOOD_CHAIN_LEVEL_GAP).toBe(2);
    expect(foodChainRelation(3, 1)).toBe('prey');
    expect(foodChainRelation(1, 3)).toBe('predator');
    expect(foodChainRelation(5, 3)).toBe('prey');
    expect(foodChainRelation(3, 5)).toBe('predator');
    expect(foodChainRelation(2, 1)).toBe('neutral');
    expect(foodChainRelation(1, 2)).toBe('neutral');
    expect(foodChainRelation(5, 5)).toBe('neutral');
    expect(foodChainRelation(10, 8)).toBe('prey');
    expect(foodChainRelation(8, 10)).toBe('predator');
    expect(canEat(4, 2)).toBe(true);
    expect(canEat(4, 3)).toBe(false);
    expect(canEat(2, 4)).toBe(false);
    // Бейдж: золотой игрок, зелёная добыча, красный хищник, голубой нейтрал.
    expect(badgeRelationFor(1, 5, true)).toBe('player');
    expect(badgeRelationFor(5, 2, false)).toBe('prey');
    expect(badgeRelationFor(2, 5, false)).toBe('predator');
    expect(badgeRelationFor(4, 3, false)).toBe('neutral');
  });
});

describe('Эволюция: Actor, толщина, голова, шаг сегментов и магнит', () => {
  it('Actor.level растёт по длине, thickness пересчитывается, база скорости не ломается', () => {
    const actor = new Actor({ id: 0, isPlayer: true, x: 0, y: 0, angle: 0 });
    expect(actor.level).toBe(1);
    expect(actor.snake.thickness).toBeCloseTo(22 * 0.85, 10);
    expect(actor.headRadius).toBeCloseTo(actor.snake.thickness * 0.5, 10);
    expect(actor.baseSpeed).toBe(ACTOR_DEFAULT_SPEED);
    expect(actor.baseTurnRate).toBe(ACTOR_DEFAULT_TURN_RATE);

    actor.snake.grow(80); // 240 → 320 = Ур. 2
    expect(actor.level).toBe(2);
    expect(actor.syncEvolution()).toBe(true);
    expect(actor.snake.thickness).toBeCloseTo(22, 10);
    expect(actor.headRadius).toBeCloseTo(11, 10);
    expect(actor.syncEvolution()).toBe(false);
    expect(actor.baseSpeed).toBe(ACTOR_DEFAULT_SPEED);
    expect(actor.baseTurnRate).toBe(ACTOR_DEFAULT_TURN_RATE);

    actor.snake.grow(3150 - 320); // Ур. 10
    expect(actor.level).toBe(10);
    actor.update(1 / 60, 0);
    expect(actor.snake.thickness).toBeCloseTo(EVOLUTION_BASE_THICKNESS * 2.2, 10);
    expect(actor.snake.headRadius).toBeCloseTo(EVOLUTION_BASE_THICKNESS * 2.2 * 0.5, 10);
    expect(actor.baseSpeed).toBe(ACTOR_DEFAULT_SPEED);
    expect(actor.baseTurnRate).toBe(ACTOR_DEFAULT_TURN_RATE);

    // Длина и шаг сегментов при росте толщины: сегментов становится меньше.
    const segmentsAt10 = actor.snake.segmentCount;
    const thin = new Actor({ id: 1, isPlayer: false, x: 0, y: 0, angle: 0 });
    thin.snake.grow(3150 - 240);
    thin.syncEvolution();
    expect(thin.snake.segmentCount).toBe(segmentsAt10);
    expect(thin.snake.segmentCount).toBeLessThan(
      Math.floor(3150 / (22 * 0.6)) + 1,
    );
  });

  it('магнит и radius подбора растут с уровнем (Ур.1 = 600, Ур.10 ≈ 600×2.588)', () => {
    const actor = new Actor({ id: 0, isPlayer: true, x: 0, y: 0, angle: 0 });
    actor.effects.apply('magnet');
    const magnet = new MagnetSystem();
    expect(actor.reachScale).toBeCloseTo(1, 12);
    expect(600 * actor.reachScale).toBeCloseTo(600, 9);

    const lowLoot = new LootPool('crystals');
    const farItem = lowLoot.spawnCrystal(900, 0, 1, 10, 0);
    expect(farItem).not.toBeNull();
    expect(magnet.apply(actor, lowLoot, 0.1)).toBe(0);
    if (farItem !== null) expect(farItem.x).toBe(900);

    actor.snake.grow(3150 - 240);
    expect(actor.level).toBe(10);
    expect(actor.reachScale).toBeCloseTo(2.2 / 0.85, 10);
    expect(600 * actor.reachScale).toBeGreaterThan(1500);
    expect(magnet.apply(actor, lowLoot, 0.1)).toBe(1);
    if (farItem !== null) expect(farItem.x).toBeLessThan(900);
  });

  it('апгрейд скорости/поворота сохраняется при смене уровня', () => {
    const actor = new Actor({
      id: 0,
      isPlayer: true,
      x: 0,
      y: 0,
      angle: 0,
      speed: 200,
      turnRate: 4.5,
    });
    actor.baseSpeed = 200;
    actor.snake.grow(800);
    actor.update(0.05, 0);
    expect(actor.level).toBeGreaterThan(1);
    expect(actor.baseSpeed).toBe(200);
    expect(actor.baseTurnRate).toBe(4.5);
    expect(actor.snake.speed).toBeCloseTo(200 * 1, 6);
    expect(actor.snake.turnRate).toBeCloseTo(4.5, 6);
  });
});
