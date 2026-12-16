import { describe, expect, it } from 'vitest';
import { World } from '../../src/game/world';
import { ACTOR_DEFAULT_SPEED, ACTOR_START_LENGTH, Actor } from '../../src/game/actor';
import { MAGNET_RADIUS, MagnetSystem } from '../../src/game/magnet';
import {
  MAX_UPGRADE_LEVEL,
  UPGRADES,
  UPGRADE_COSTS,
  UPGRADE_GAINS,
  UPGRADE_IDS,
  buy,
  canBuy,
  effectsFromSave,
  formatUpgradeGain,
  upgradeCost,
  upgradeEffects,
  upgradeLevel,
} from '../../src/game/upgrades';
import { createDefaultSave } from '../../src/save/defaults';
import { potionIndex } from '../../src/game/potions';

describe('Гараж: цены и покупка апгрейдов', () => {
  it('четыре апгрейда и цены 100/200/350/550/800', () => {
    expect(UPGRADE_IDS).toEqual(['startLength', 'speed', 'magnet', 'effects']);
    expect(Object.keys(UPGRADES)).toHaveLength(4);
    expect(MAX_UPGRADE_LEVEL).toBe(5);
    expect(UPGRADE_COSTS).toEqual([100, 200, 350, 550, 800]);
    for (let level = 0; level < 5; level++) {
      expect(upgradeCost('startLength', level)).toBe(UPGRADE_COSTS[level]);
    }
    expect(upgradeCost('speed', 5)).toBe(Number.POSITIVE_INFINITY);
    expect(upgradeCost('speed', 99)).toBe(Number.POSITIVE_INFINITY);
    expect(upgradeCost('speed', -1)).toBe(100);
  });

  it('покупка списывает цену, повышает уровень и не мутирует вход', () => {
    const save = createDefaultSave();
    save.coins = 1000;
    const before = JSON.parse(JSON.stringify(save)) as typeof save;
    const next = buy(save, 'startLength');
    expect(next).not.toBeNull();
    if (next === null) return;
    expect(next.coins).toBe(900);
    expect(next.upgrades.startLength).toBe(1);
    expect(save).toEqual(before);
    expect(next.upgrades).not.toBe(save.upgrades);

    const second = buy(next, 'startLength');
    expect(second).not.toBeNull();
    if (second === null) return;
    expect(second.coins).toBe(700);
    expect(second.upgrades.startLength).toBe(2);
    expect(second.upgrades.speed).toBe(0);
  });

  it('нехватка монет и максимальный уровень отклоняются', () => {
    const poor = createDefaultSave();
    poor.coins = 99;
    expect(canBuy(poor, 'startLength')).toBe(false);
    expect(buy(poor, 'startLength')).toBeNull();

    const rich = createDefaultSave();
    rich.coins = 100_000;
    let current = rich;
    for (let level = 0; level < MAX_UPGRADE_LEVEL; level++) {
      const next = buy(current, 'magnet');
      expect(next).not.toBeNull();
      if (next === null) return;
      current = next;
    }
    expect(upgradeLevel(current, 'magnet')).toBe(MAX_UPGRADE_LEVEL);
    expect(canBuy(current, 'magnet')).toBe(false);
    expect(buy(current, 'magnet')).toBeNull();
    expect(current.upgrades.magnet).toBe(MAX_UPGRADE_LEVEL);
  });

  it('эффекты апгрейдов: +20 px, +4%, +8%, +8% за уровень', () => {
    expect(UPGRADE_GAINS).toEqual({ startLength: 20, speed: 0.04, magnet: 0.08, effects: 0.08 });
    const zero = upgradeEffects({ startLength: 0, speed: 0, magnet: 0, effects: 0 });
    expect(zero).toEqual({
      startLength: ACTOR_START_LENGTH,
      speedScale: 1,
      magnetScale: 1,
      effectScale: 1,
    });
    const max = upgradeEffects({
      startLength: MAX_UPGRADE_LEVEL,
      speed: MAX_UPGRADE_LEVEL,
      magnet: MAX_UPGRADE_LEVEL,
      effects: MAX_UPGRADE_LEVEL,
    });
    expect(max.startLength).toBe(ACTOR_START_LENGTH + 100);
    expect(max.speedScale).toBeCloseTo(1.2, 10);
    expect(max.magnetScale).toBeCloseTo(1.4, 10);
    expect(max.effectScale).toBeCloseTo(1.4, 10);
    expect(formatUpgradeGain('startLength', 3)).toBe('+60 px');
    expect(formatUpgradeGain('speed', 5)).toBe('+20%');
    expect(formatUpgradeGain('magnet', 0)).toBe('—');
  });

  it('effectsFromSave берёт уровни из сохранения', () => {
    const save = createDefaultSave();
    save.upgrades = { startLength: 1, speed: 2, magnet: 3, effects: 4 };
    const effects = effectsFromSave(save);
    expect(effects.startLength).toBe(260);
    expect(effects.speedScale).toBeCloseTo(1.08, 10);
    expect(effects.magnetScale).toBeCloseTo(1.24, 10);
    expect(effects.effectScale).toBeCloseTo(1.32, 10);
  });
});

describe('Применение апгрейдов к миру', () => {
  it('нулевые апгрейды не меняют базовое поведение', () => {
    const base = new World({ seed: 77, botCount: 4, lootTarget: 40 });
    const explicit = new World({
      seed: 77,
      botCount: 4,
      lootTarget: 40,
      startLength: ACTOR_START_LENGTH,
      speedScale: 1,
      magnetScale: 1,
      effectScale: 1,
    });
    expect(explicit.player.snake.length).toBe(base.player.snake.length);
    expect(explicit.player.snake.speed).toBe(base.player.snake.speed);
    expect(explicit.player.baseSpeed).toBe(base.player.baseSpeed);
    expect(explicit.player.effects.durationScale).toBe(1);
    expect(explicit.upgradeEffects).toEqual({
      startLength: ACTOR_START_LENGTH,
      speedScale: 1,
      magnetScale: 1,
      effectScale: 1,
    });
    for (let i = 0; i < 120; i++) {
      if (base.perks.awaitingChoice) base.choosePerk(0);
      base.step(1 / 60);
      if (explicit.perks.awaitingChoice) explicit.choosePerk(0);
      explicit.step(1 / 60);
    }
    expect(explicit.stateHash()).toBe(base.stateHash());
  });

  it('стартовая длина, скорость, магнит и длительность применяются', () => {
    const effects = upgradeEffects({ startLength: 5, speed: 5, magnet: 4, effects: 3 });
    const world = new World({
      seed: 5,
      botCount: 0,
      lootTarget: 0,
      startLength: effects.startLength,
      speedScale: effects.speedScale,
      magnetScale: effects.magnetScale,
      effectScale: effects.effectScale,
    });
    const player = world.player;
    expect(player.snake.length).toBeCloseTo(340, 5);
    expect(player.baseSpeed).toBeCloseTo(ACTOR_DEFAULT_SPEED * 1.2, 6);
    expect(player.effects.durationScale).toBeCloseTo(1.24, 10);
    expect(player.invulnScale).toBeCloseTo(1.24, 10);
    expect(world.upgradeEffects.magnetScale).toBeCloseTo(1.32, 10);

    player.effects.apply('magnet');
    expect(player.effects.timers[potionIndex('magnet')]).toBeCloseTo(8 * 1.24, 6);

    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(1 / 60);
    expect(player.snake.speed).toBeCloseTo(ACTOR_DEFAULT_SPEED * 1.2, 6);
  });

  it('магнит с апгрейдом притягивает предмет за пределами базового радиуса', () => {
    const base = new World({ seed: 31, botCount: 0, lootTarget: 0 });
    const upgraded = new World({
      seed: 31,
      botCount: 0,
      lootTarget: 0,
      magnetScale: 1.4,
    });
    const item = base.loot.spawnCrystal(MAGNET_RADIUS + 120, 0, 2, 24, base.time);
    expect(item).not.toBeNull();
    const upgradedItem = upgraded.loot.spawnCrystal(MAGNET_RADIUS + 120, 0, 2, 24, upgraded.time);
    expect(upgradedItem).not.toBeNull();
    if (item === null || upgradedItem === null) return;

    base.player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
    upgraded.player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
    base.player.effects.apply('magnet');
    upgraded.player.effects.apply('magnet');

    const baseDistance = Math.hypot(item.x, item.y);
    const upgradedDistance = Math.hypot(upgradedItem.x, upgradedItem.y);
    expect(baseDistance).toBeCloseTo(MAGNET_RADIUS + 120, 5);

    for (let i = 0; i < 3; i++) {
      if (base.perks.awaitingChoice) base.choosePerk(0);
      base.step(1 / 60);
      if (upgraded.perks.awaitingChoice) upgraded.choosePerk(0);
      upgraded.step(1 / 60);
    }
    expect(Math.hypot(item.x, item.y)).toBeCloseTo(baseDistance, 3);
    expect(Math.hypot(upgradedItem.x, upgradedItem.y)).toBeLessThan(upgradedDistance - 30);
  });

  it('MagnetSystem.configure масштабирует радиус и скорость', () => {
    const magnet = new MagnetSystem();
    expect(magnet.radius).toBe(MAGNET_RADIUS);
    magnet.configure(1.4);
    expect(magnet.radius).toBeCloseTo(840, 6);
    expect(magnet.maxSpeed).toBeCloseTo(1260, 6);
    magnet.configure(0, -1);
    expect(magnet.radius).toBe(MAGNET_RADIUS);
    expect(magnet.maxSpeed).toBe(900);
  });

  it('applyUpgradeEffects обновляет мир без изменения текущей длины', () => {
    const world = new World({ seed: 12, botCount: 0, lootTarget: 0 });
    const player = world.player;
    const lengthBefore = player.snake.length;
    world.applyUpgradeEffects({ startLength: 340, speedScale: 1.16, magnetScale: 1.24, effectScale: 1.32 });
    expect(player.snake.length).toBe(lengthBefore);
    expect(player.startLength).toBe(340);
    expect(player.baseSpeed).toBeCloseTo(ACTOR_DEFAULT_SPEED * 1.16, 6);
    expect(player.effects.durationScale).toBeCloseTo(1.32, 10);
    expect(player.invulnScale).toBeCloseTo(1.32, 10);
    expect(world.upgradeEffects).toEqual({
      startLength: 340,
      speedScale: 1.16,
      magnetScale: 1.24,
      effectScale: 1.32,
    });

    player.respawnAt(0, 0, 0, world.time);
    expect(player.snake.length).toBeCloseTo(340, 5);
  });

  it('щит получает масштаб длительности неуязвимости', () => {
    const world = new World({ seed: 14, botCount: 0, lootTarget: 0, effectScale: 1.4 });
    const player = world.player;
    const radius = world.arena.radius;
    player.snake.reset({ x: radius - 15, y: 0, angle: 0, startLength: 240 });
    player.shieldCharges = 1;
    world.setPlayerSteer(0);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(0.05);
    expect(player.alive).toBe(true);
    expect(player.shieldCharges).toBe(0);
    expect(player.invulnUntil).toBeCloseTo(world.time + 1.5 * 1.4, 5);
  });

  it('Actor хранит стартовую длину и переиспользует её при респавне', () => {
    const actor = new Actor({
      id: 9,
      isPlayer: true,
      x: 0,
      y: 0,
      angle: 0,
      startLength: 320,
      effectScale: 1.16,
    });
    expect(actor.startLength).toBe(320);
    expect(actor.snake.length).toBeCloseTo(320, 5);
    expect(actor.effects.durationScale).toBeCloseTo(1.16, 10);
    actor.respawnAt(0, 0, 0, 1);
    expect(actor.snake.length).toBeCloseTo(320, 5);
  });

  it('набор еды переключается без пересоздания мира', () => {
    const world = new World({ seed: 2, botCount: 0, lootTarget: 0 });
    expect(world.foodSet).toBe('crystals');
    world.setFoodSet('neon');
    expect(world.foodSet).toBe('neon');
    expect(world.loot.foodSet).toBe('neon');
    const item = world.loot.spawnRandom(world.rng, world.arena, world.time);
    expect(item).not.toBeNull();
  });
});
