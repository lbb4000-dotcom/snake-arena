import { describe, expect, it } from 'vitest';
import { performance } from 'node:perf_hooks';
import { World } from '../../src/game/world';

const STEPS = 3000;
const DT = 1 / 60;
const MAX_AVG_MS = 3;

describe('World: производительность шага', () => {
  it('16 акторов + 700 лута: среднее < 3 мс/шаг, без NaN', () => {
    const world = new World({ seed: 2026, botCount: 15, lootTarget: 700 });
    expect(world.loot.activeCount).toBe(700);

    for (let i = 0; i < 120; i++) {
      world.setPlayerSteer(Math.sin(i * 0.04) * 0.9);
      world.step(DT);
    }

    const start = performance.now();
    for (let i = 0; i < STEPS; i++) {
      const t = i * DT;
      world.setPlayerSteer(Math.sin(t * 1.3) * 1.1 + Math.cos(t * 0.2) * 0.4);
      world.setPlayerBoost(i % 300 < 60);
      world.step(DT);
    }
    const totalMs = performance.now() - start;
    const avgMs = totalMs / STEPS;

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

    console.info(
      `[world-perf] 16 акторов + 700 лута: ${STEPS} шагов за ${totalMs.toFixed(2)} мс, ` +
        `${avgMs.toFixed(4)} мс/шаг, живых ${world.aliveCount}, лута ${world.loot.activeCount}`,
    );
    expect(avgMs).toBeLessThan(MAX_AVG_MS);
  }, 60000);
});