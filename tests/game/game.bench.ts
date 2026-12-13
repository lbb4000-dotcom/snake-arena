import { bench, describe, expect } from 'vitest';
import { performance } from 'node:perf_hooks';
import { World } from '../../src/game/world';

const STEP_DT = 1 / 60;
const MEASURED_STEPS = 2000;
const WARMUP_STEPS = 200;

function createWorld(): World {
  return new World({ seed: 2026, botCount: 15, lootTarget: 700 });
}

/** Мир с финальным боссом: все пулы атак и мины задействованы. */
function createBossWorld(): World {
  const world = new World({ seed: 2026, botCount: 15, lootTarget: 700 });
  world.spawnBoss(5);
  return world;
}

function measure(world: World, steps: number): number {
  const start = performance.now();
  for (let i = 0; i < steps; i++) {
    const t = i * STEP_DT;
    world.setPlayerSteer(Math.sin(t * 1.3) * 1.1 + Math.cos(t * 0.2) * 0.4);
    world.setPlayerBoost(i % 300 < 60);
    world.step(STEP_DT);
  }
  return performance.now() - start;
}

describe('bench: производительность world.step', () => {
  let measured = false;
  const benchWorld = createWorld();

  bench(
    'world.step: 15 ботов + игрок + 700 лута',
    () => {
      benchWorld.step(STEP_DT);
    },
    {
      setup() {
        if (measured) return;
        measured = true;
        const warmWorld = createWorld();
        const warmMs = measure(warmWorld, WARMUP_STEPS);
        const runWorld = createWorld();
        const totalMs = measure(runWorld, MEASURED_STEPS);
        const avgMs = totalMs / MEASURED_STEPS;
        console.info(
          `[bench][game] прогрев: ${WARMUP_STEPS} шагов за ${warmMs.toFixed(2)} мс, ` +
            `${(warmMs / WARMUP_STEPS).toFixed(4)} мс/шаг`,
        );
        console.info(
          `[bench][game] замер: ${MEASURED_STEPS} шагов за ${totalMs.toFixed(2)} мс, ` +
            `${avgMs.toFixed(4)} мс/шаг, живых ${runWorld.aliveCount}, лута ${runWorld.loot.activeCount}`,
        );
        expect(Number.isFinite(avgMs)).toBe(true);
        expect(avgMs).toBeGreaterThan(0);
      },
    },
  );

  let bossMeasured = false;
  const bossBenchWorld = createBossWorld();

  bench(
    'world.step: 15 ботов + Неоновый Титан + 700 лута',
    () => {
      bossBenchWorld.step(STEP_DT);
    },
    {
      setup() {
        if (bossMeasured) return;
        bossMeasured = true;
        const warmWorld = createBossWorld();
        const warmMs = measure(warmWorld, WARMUP_STEPS);
        const runWorld = createBossWorld();
        const totalMs = measure(runWorld, MEASURED_STEPS);
        const avgMs = totalMs / MEASURED_STEPS;
        console.info(
          `[bench][game][boss] прогрев: ${WARMUP_STEPS} шагов за ${warmMs.toFixed(2)} мс, ` +
            `${(warmMs / WARMUP_STEPS).toFixed(4)} мс/шаг`,
        );
        console.info(
          `[bench][game][boss] замер: ${MEASURED_STEPS} шагов за ${totalMs.toFixed(2)} мс, ` +
            `${avgMs.toFixed(4)} мс/шаг, живых ${runWorld.aliveCount}, лута ${runWorld.loot.activeCount}, ` +
            `броня ${runWorld.bossState.armor}, полоса ${runWorld.bossState.attack}, ` +
            `лужи ${runWorld.bossEffects.puddles.count}, змеёныши ${runWorld.bossEffects.young.count}, ` +
            `мины ${runWorld.minesState.count}`,
        );
        expect(Number.isFinite(avgMs)).toBe(true);
        expect(avgMs).toBeGreaterThan(0);
      },
    },
  );
});
