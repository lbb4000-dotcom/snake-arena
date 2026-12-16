import { describe, expect, it } from 'vitest';
import {
  POTION_DURATIONS,
  POTION_KINDS,
  PotionState,
  potionIndex,
} from '../../src/game/potions';
import type { PotionKind } from '../../src/game/potions';
import { World } from '../../src/game/world';
import { Actor } from '../../src/game/actor';
import { Arena } from '../../src/core/arena';
import { LootPool } from '../../src/game/loot';
import { MagnetSystem } from '../../src/game/magnet';

describe('Зелья: длительности, таймеры и эффекты', () => {
  it('каждое зелье имеет свою базовую длительность и флаг', () => {
    const flags: Record<PotionKind, (state: PotionState) => boolean> = {
      magnet: (s) => s.magnet,
      mass: (s) => s.mass,
      turbo: (s) => s.turbo,
      maneuver: (s) => s.maneuver,
      eagle: (s) => s.eagleEye,
      radar: (s) => s.lootRadar,
    };
    for (let i = 0; i < POTION_KINDS.length; i++) {
      const kind = POTION_KINDS[i] as PotionKind;
      const state = new PotionState();
      state.apply(kind);
      expect(state.timers[potionIndex(kind)]).toBeCloseTo(POTION_DURATIONS[i] as number, 5);
      expect(flags[kind](state)).toBe(true);
      state.update((POTION_DURATIONS[i] as number) + 0.01);
      expect(state.timers[potionIndex(kind)]).toBe(0);
      expect(flags[kind](state)).toBe(false);
    }
  });

  it('повторный приём обновляет таймер, но не суммирует', () => {
    const state = new PotionState();
    state.apply('magnet');
    state.update(3);
    expect(state.timers[0]).toBeCloseTo(5, 5);
    state.apply('magnet');
    expect(state.timers[0]).toBeCloseTo(8, 5);
    state.update(1);
    state.apply('magnet');
    expect(state.timers[0]).toBeCloseTo(8, 5);
  });

  it('разные зелья складываются одновременно', () => {
    const state = new PotionState();
    state.apply('magnet');
    state.apply('turbo');
    state.apply('radar');
    state.update(2);
    expect(state.magnet).toBe(true);
    expect(state.turbo).toBe(true);
    expect(state.lootRadar).toBe(true);
  });

  it('durationScale умножает длительность', () => {
    const state = new PotionState(2);
    state.apply('turbo');
    expect(state.timers[2]).toBeCloseTo(12, 5);
    state.apply('magnet', 0.5);
    expect(state.timers[0]).toBeCloseTo(4, 5);
  });

  it('mass даёт множитель ×5', () => {
    const state = new PotionState();
    expect(state.massMultiplier).toBe(1);
    state.apply('mass');
    expect(state.massMultiplier).toBe(5);
  });

  it('turbo ускоряет без траты энергии', () => {
    const world = new World({ seed: 5, botCount: 0, lootTarget: 0, arenaRadius: 20000 });
    const player = world.player;
    player.effects.apply('turbo');
    world.setPlayerBoost(true);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(1 / 60);
    expect(player.energy).toBe(100);
    expect(player.boostActive).toBe(false);
    expect(player.snake.speed).toBeCloseTo(160 * 1.6, 5);
  });

  it('maneuver удваивает turnRate и уменьшает радиус разворота', () => {
    const normal = new Actor({ id: 0, isPlayer: true, x: 0, y: 0, angle: 0 });
    const maneuver = new Actor({ id: 1, isPlayer: true, x: 0, y: 0, angle: 0 });
    normal.snake.steerTo(Math.PI / 2);
    maneuver.snake.steerTo(Math.PI / 2);
    maneuver.effects.apply('maneuver');
    normal.update(0.2, 0);
    maneuver.update(0.2, 0);
    expect(normal.snake.angle).toBeCloseTo(0.64, 5);
    expect(maneuver.snake.angle).toBeCloseTo(1.28, 5);
    expect(maneuver.snake.turnRate).toBeCloseTo(6.4, 5);
    const normalRadius = normal.snake.speed / normal.snake.turnRate;
    const maneuverRadius = maneuver.snake.speed / maneuver.snake.turnRate;
    expect(maneuverRadius).toBeCloseTo(normalRadius / 2, 5);
  });

  it('magnet притягивает лут в радиусе 600 со скоростью до 900 px/s', () => {
    const actor = new Actor({ id: 0, isPlayer: true, x: 0, y: 0, angle: 0 });
    actor.effects.apply('magnet');
    const arena = new Arena(2800);
    const loot = new LootPool('crystals');
    const item = loot.spawnCrystal(300, 0, 1, 10, 0);
    expect(item).not.toBeNull();
    if (item === null) return;
    const magnet = new MagnetSystem();
    const moved = magnet.apply(actor, loot, 0.2);
    expect(moved).toBe(1);
    expect(item.x).toBeCloseTo(120, 5);
    expect(item.y).toBeCloseTo(0, 5);
    expect(item.vx).toBeLessThan(0);

    const far = loot.spawnCrystal(700, 0, 1, 10, 0);
    expect(far).not.toBeNull();
    if (far === null) return;
    expect(magnet.apply(actor, loot, 0.2)).toBe(1);
    expect(far.x).toBe(700);
    expect(arena.isInside(120, 0, 0)).toBe(true);
  });
});
