import { describe, expect, it } from 'vitest';
import { World } from '../../src/game/world';
import { BOOST_OVERLOAD_LENGTH_COST } from '../../src/game/boost';
import type { BoostState } from '../../src/game/boost';
import {
  updateBoostState,
  BOOST_MAX_ENERGY,
  BOOST_MIN_LENGTH,
  BOOST_OVERLOAD_INTERVAL,
} from '../../src/game/boost';

const DT = 0.05;

function freshState(energy: number, wanted: boolean): BoostState {
  return {
    energy,
    boostActive: false,
    boostWanted: wanted,
    overloadTimer: 0,
    pendingOverload: 0,
  };
}

describe('Буст: энергия, гистерезис и перегрузка', () => {
  it('расход 40/с и восстановление 15/с', () => {
    const world = new World({ seed: 21, botCount: 0, lootTarget: 0, arenaRadius: 20000 });
    const player = world.player;
    world.setPlayerBoost(true);
    for (let i = 0; i < 20; i++) world.step(DT);
    expect(player.energy).toBeCloseTo(60, 5);
    expect(player.boostActive).toBe(true);
    expect(player.snake.speed).toBeCloseTo(280, 5);

    world.setPlayerBoost(false);
    for (let i = 0; i < 20; i++) world.step(DT);
    expect(player.energy).toBeCloseTo(75, 5);
    expect(player.boostActive).toBe(false);
    expect(player.snake.speed).toBeCloseTo(160, 5);
  });

  it('гистерезис: не включается при энергии < 5', () => {
    const state = freshState(4.9, true);
    updateBoostState(state, 1 / 60, false);
    expect(state.boostActive).toBe(false);
    state.energy = 5;
    updateBoostState(state, 1 / 60, false);
    expect(state.boostActive).toBe(true);
  });

  it('перегрузка сбрасывает кристаллы и длину, не ниже 120 px', () => {
    const world = new World({ seed: 22, botCount: 0, lootTarget: 0, arenaRadius: 20000 });
    const player = world.player;
    player.snake.shrink(player.snake.length - 122);
    player.energy = 0;
    world.setPlayerBoost(true);
    for (let i = 0; i < 13; i++) world.step(DT);
    expect(player.snake.length).toBe(120);
    expect(player.energy).toBe(0);

    let crystals = 0;
    world.loot.forEachActive((item) => {
      if (item.kind === 'crystal') crystals++;
    });
    expect(crystals).toBe(1);
  });

  it('перегрузка накапливает pendingOverload каждые 0.6 с', () => {
    const state = freshState(0, true);
    for (let i = 0; i < 12; i += 1) updateBoostState(state, 0.05, false);
    expect(state.pendingOverload).toBe(1);
    for (let i = 0; i < 13; i += 1) updateBoostState(state, 0.05, false);
    expect(state.pendingOverload).toBe(2);
  });

  it('перегрузка на молодой змее не оставляет stale-точки и роняет кристалл', () => {
    const world = new World({ seed: 24, botCount: 0, lootTarget: 0, arenaRadius: 20000 });
    const player = world.player;
    player.snake.reset({
      x: 0,
      y: 0,
      angle: 0,
      speed: player.snake.speed,
      turnRate: player.snake.turnRate,
      thickness: player.snake.thickness,
      startLength: 126,
    });
    world.rng.next();
    const before = world.loot.activeCount;
    player.pendingOverload = 5;
    for (let i = 0; i < 5; i++) world.step(DT);
    expect(player.snake.length).toBe(120);
    expect(world.loot.activeCount).toBeGreaterThan(before);

    let crystals = 0;
    world.loot.forEachActive((item) => {
      if (item.kind === 'crystal') crystals++;
      expect(Number.isFinite(item.x)).toBe(true);
      expect(Number.isFinite(item.y)).toBe(true);
    });
    expect(crystals).toBeGreaterThan(0);
  });

  it('кристалл перегрузки падает вне радиуса подбора и не съедается в том же шаге', () => {
    const world = new World({ seed: 55, botCount: 0, lootTarget: 0, arenaRadius: 20000 });
    const player = world.player;
    player.snake.reset({
      x: 0,
      y: 0,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: player.snake.thickness,
      startLength: 0,
    });
    player.snake.grow(400);
    const startLength = player.snake.length;
    const startScore = player.score;
    player.energy = 0;
    world.setPlayerBoost(true);
    // Перегрузка копится раз в 0.6 с: шагов с запасом на срабатывание сброса.
    const steps = Math.ceil(BOOST_OVERLOAD_INTERVAL / DT) + 2;
    for (let i = 0; i < steps; i += 1) world.step(DT);
    expect(player.pendingOverload).toBe(0);

    let crystalCount = 0;
    let crystalX = 0;
    let crystalY = 0;
    let crystalRadiusValue = 0;
    world.loot.forEachActive((item) => {
      if (item.kind !== 'crystal') return;
      crystalCount++;
      crystalX = item.x;
      crystalY = item.y;
      crystalRadiusValue = item.radius;
    });
    expect(crystalCount).toBe(1);
    expect(Number.isFinite(crystalX)).toBe(true);
    expect(Number.isFinite(crystalY)).toBe(true);
    const dx = crystalX - player.snake.x;
    const dy = crystalY - player.snake.y;
    const distanceToCrystal = Math.sqrt(dx * dx + dy * dy);
    expect(distanceToCrystal).toBeGreaterThan(player.snake.headRadius + crystalRadiusValue);
    expect(player.snake.length).toBe(startLength - BOOST_OVERLOAD_LENGTH_COST);
    expect(player.snake.length).toBeGreaterThanOrEqual(BOOST_MIN_LENGTH);
    expect(player.score).toBe(startScore);
  });

  it('граница m2: голова у стены арены, fallback-кристалл после клампа вне радиуса подбора', () => {
    const world = new World({ seed: 57, botCount: 0, lootTarget: 0, arenaRadius: 2800 });
    const player = world.player;
    const arenaRadius = world.arena.radius;
    // Голова в 5 px от правой стены, носом внутрь: сброс «позади» уходит наружу
    // и после клампа оказывается рядом с головой — срабатывает защитный отвод.
    player.snake.reset({
      x: arenaRadius - 5,
      y: 0,
      angle: Math.PI,
      speed: player.snake.speed,
      turnRate: player.snake.turnRate,
      thickness: player.snake.thickness,
      startLength: 0,
    });
    player.snake.grow(400);
    const startLength = player.snake.length;
    const startScore = player.score;
    player.energy = 0;
    player.pendingOverload = 1;
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(0.05);

    expect(player.pendingOverload).toBe(0);
    expect(player.snake.length).toBe(startLength - BOOST_OVERLOAD_LENGTH_COST);
    expect(player.score).toBe(startScore);

    let crystalCount = 0;
    let crystalX = 0;
    let crystalY = 0;
    let crystalRadiusValue = 0;
    world.loot.forEachActive((item) => {
      if (item.kind !== 'crystal') return;
      crystalCount++;
      crystalX = item.x;
      crystalY = item.y;
      crystalRadiusValue = item.radius;
    });
    expect(crystalCount).toBe(1);
    expect(Number.isFinite(crystalX)).toBe(true);
    expect(Number.isFinite(crystalY)).toBe(true);
    expect(world.arena.isInside(crystalX, crystalY, crystalRadiusValue)).toBe(true);
    const dx = crystalX - player.snake.x;
    const dy = crystalY - player.snake.y;
    const distanceToCrystal = Math.sqrt(dx * dx + dy * dy);
    expect(distanceToCrystal).toBeGreaterThan(player.snake.headRadius + crystalRadiusValue);
  });

  it('перегрузка при короткой истории пути: кристалл не съедается сразу', () => {
    const world = new World({ seed: 56, botCount: 0, lootTarget: 0, arenaRadius: 20000 });
    const player = world.player;
    player.snake.reset({
      x: 0,
      y: 0,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: player.snake.thickness,
      startLength: 0,
    });
    player.snake.grow(300);
    const startLength = player.snake.length;
    const startScore = player.score;
    player.energy = 0;
    world.setPlayerBoost(true);
    const steps = Math.ceil(BOOST_OVERLOAD_INTERVAL / DT) + 2;
    for (let i = 0; i < steps; i += 1) world.step(DT);
    expect(player.pendingOverload).toBe(0);

    let crystalCount = 0;
    let crystalX = 0;
    let crystalY = 0;
    let crystalRadiusValue = 0;
    world.loot.forEachActive((item) => {
      if (item.kind !== 'crystal') return;
      crystalCount++;
      crystalX = item.x;
      crystalY = item.y;
      crystalRadiusValue = item.radius;
    });
    expect(crystalCount).toBe(1);
    expect(Number.isFinite(crystalX)).toBe(true);
    expect(Number.isFinite(crystalY)).toBe(true);
    const dx = crystalX - player.snake.x;
    const dy = crystalY - player.snake.y;
    const distanceToCrystal = Math.sqrt(dx * dx + dy * dy);
    expect(distanceToCrystal).toBeGreaterThan(player.snake.headRadius + crystalRadiusValue);
    expect(player.snake.length).toBe(startLength - BOOST_OVERLOAD_LENGTH_COST);
    expect(player.snake.length).toBeGreaterThanOrEqual(BOOST_MIN_LENGTH);
    expect(player.score).toBe(startScore);
  });

  it('энергия не превышает максимум при восстановлении', () => {
    const state = freshState(98, false);
    for (let i = 0; i < 100; i += 1) updateBoostState(state, 0.05, false);
    expect(state.energy).toBe(BOOST_MAX_ENERGY);
    expect(state.energy).toBeLessThanOrEqual(100);
    expect(state.energy).toBeGreaterThanOrEqual(99.99);
  });

  it('turbo: энергия восстанавливается 15/с, пока буст не удерживается', () => {
    const world = new World({ seed: 23, botCount: 0, lootTarget: 0, arenaRadius: 20000 });
    const player = world.player;
    player.energy = 50;
    player.effects.apply('turbo');
    for (let i = 0; i < 20; i++) world.step(DT);
    expect(player.energy).toBeCloseTo(65, 5);
    expect(player.boostActive).toBe(false);
    expect(player.pendingOverload).toBe(0);
  });

  it('turbo: удержание буста не тратит энергию и не запускает перегрузку', () => {
    const state = freshState(50, true);
    for (let i = 0; i < 100; i += 1) updateBoostState(state, 0.05, true);
    expect(state.energy).toBe(50);
    expect(state.boostActive).toBe(false);
    expect(state.pendingOverload).toBe(0);
  });

  it('включение при energy > 0 и отключение на нуле', () => {
    const state = freshState(1, true);
    state.energy = 5;
    updateBoostState(state, 0.05, false);
    expect(state.boostActive).toBe(true);
    state.energy = 0.01;
    updateBoostState(state, 0.005, false);
    expect(state.boostActive).toBe(false);
    expect(state.energy).toBe(0);
    expect(BOOST_MIN_LENGTH).toBe(120);
  });
});