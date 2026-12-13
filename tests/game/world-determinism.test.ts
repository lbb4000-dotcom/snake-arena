import { describe, expect, it } from 'vitest';
import { World } from '../../src/game/world';

const STEP_DT = 1 / 60;
const STEPS = 600;

function runWorld(seed: number): World {
  const world = new World({ seed, botCount: 15, lootTarget: 520 });
  for (let step = 0; step < STEPS; step++) {
    const t = step * STEP_DT;
    world.setPlayerSteer(Math.sin(t * 1.7) * 1.1 + Math.sin(t * 0.37) * 0.4);
    world.setPlayerBoost(step % 240 < 50);
    world.step(STEP_DT);
  }
  return world;
}

describe('World: детерминизм симуляции', () => {
  it('одинаковый сид и сценарий дают одинаковый stateHash', () => {
    const a = runWorld(20261213);
    const b = runWorld(20261213);
    expect(a.stateHash()).toBe(b.stateHash());
    expect(a.time).toBe(b.time);
    expect(a.aliveCount).toBe(b.aliveCount);
  });

  it('разные сиды дают разный stateHash', () => {
    const a = runWorld(11);
    const b = runWorld(12);
    expect(a.stateHash()).not.toBe(b.stateHash());
  });

  it('хэш совпадает на промежуточных шагах', () => {
    const a = new World({ seed: 777, botCount: 4, lootTarget: 120 });
    const b = new World({ seed: 777, botCount: 4, lootTarget: 120 });
    for (let step = 0; step < 120; step++) {
      const steer = Math.sin(step * 0.05) * 0.8;
      a.setPlayerSteer(steer);
      b.setPlayerSteer(steer);
      a.step(STEP_DT);
      b.step(STEP_DT);
      if (step % 30 === 0) expect(a.stateHash()).toBe(b.stateHash());
    }
    expect(a.stateHash()).toBe(b.stateHash());
  });

  it('stateHash учитывает таймеры зелий и состояние Rng', () => {
    const a = new World({ seed: 555, botCount: 0, lootTarget: 0 });
    const b = new World({ seed: 555, botCount: 0, lootTarget: 0 });
    expect(a.stateHash()).toBe(b.stateHash());

    a.player.effects.apply('turbo');
    expect(a.stateHash()).not.toBe(b.stateHash());
    b.player.effects.apply('turbo');
    expect(a.stateHash()).toBe(b.stateHash());

    const c = new World({ seed: 556, botCount: 0, lootTarget: 0 });
    const d = new World({ seed: 556, botCount: 0, lootTarget: 0 });
    expect(c.stateHash()).toBe(d.stateHash());
    c.rng.next();
    expect(c.stateHash()).not.toBe(d.stateHash());
  });
});
