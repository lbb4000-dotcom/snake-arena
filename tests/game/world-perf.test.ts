import { describe, expect, it } from 'vitest';
import { World } from '../../src/game/world';

const STEPS = 3000;
const DT = 1 / 60;

describe('World: стабильность длинной симуляции', () => {
  it('16 акторов + 700 лута: без NaN/Infinity и с живыми акторами', () => {
    const world = new World({ seed: 2026, botCount: 15, lootTarget: 700 });
    expect(world.loot.activeCount).toBe(700);

    for (let i = 0; i < 120; i++) {
      world.setPlayerSteer(Math.sin(i * 0.04) * 0.9);
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
    }

    for (let i = 0; i < STEPS; i++) {
      const t = i * DT;
      world.setPlayerSteer(Math.sin(t * 1.3) * 1.1 + Math.cos(t * 0.2) * 0.4);
      world.setPlayerBoost(i % 300 < 60);
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(DT);
    }

    for (const actor of world.actors) {
      expect(Number.isFinite(actor.snake.x)).toBe(true);
      expect(Number.isFinite(actor.snake.y)).toBe(true);
      expect(Number.isFinite(actor.snake.angle)).toBe(true);
      expect(Number.isFinite(actor.snake.length)).toBe(true);
    }
    world.loot.forEachActive((item) => {
      expect(Number.isFinite(item.x)).toBe(true);
      expect(Number.isFinite(item.y)).toBe(true);
    });

    expect(world.aliveCount).toBeGreaterThan(0);
    console.info(
      `[world-stability] 16 акторов + 700 лута: ${STEPS} шагов, ` +
        `живых ${world.aliveCount}, лута ${world.loot.activeCount}`,
    );
  }, 60000);
});
