import { bench, describe, expect } from 'vitest';
import { performance } from 'node:perf_hooks';
import { Rng } from '../../src/core/rng';
import { Arena } from '../../src/core/arena';
import { Snake } from '../../src/core/snake';
import { SpatialHashGrid } from '../../src/core/spatial-hash-grid';
import { BodyGrid } from '../../src/core/body-grid';

const STEP_DT = 1 / 60;
const SNAKE_COUNT = 16;
const LOOT_COUNT = 700;
const MEASURED_STEPS = 10000;
const WARMUP_STEPS = 500;
const MAX_AVG_STEP_MS = 50;

interface World {
  arena: Arena;
  snakes: Snake[];
  loot: SpatialHashGrid;
  bodies: BodyGrid;
  lootBuffer: Int32Array;
  ownerBuffer: Int32Array;
  step: number;
  lootHits: number;
}

function createWorld(): World {
  const arena = new Arena(2800);
  const rng = new Rng(2026);
  const snakes: Snake[] = [];
  const spawn = { x: 0, y: 0 };
  for (let i = 0; i < SNAKE_COUNT; i++) {
    arena.randomPointInto(rng, spawn);
    snakes.push(
      new Snake(i, {
        x: spawn.x,
        y: spawn.y,
        angle: rng.range(-Math.PI, Math.PI),
        speed: 120 + rng.range(0, 80),
        turnRate: 2.5 + rng.range(0, 1.5),
        startLength: 240,
      }),
    );
  }
  const loot = new SpatialHashGrid(128, LOOT_COUNT);
  for (let i = 0; i < LOOT_COUNT; i++) {
    arena.randomPointInto(rng, spawn);
    loot.insert(i, spawn.x, spawn.y);
  }
  return {
    arena,
    snakes,
    loot,
    bodies: new BodyGrid(128, 32768, SNAKE_COUNT),
    lootBuffer: new Int32Array(512),
    ownerBuffer: new Int32Array(SNAKE_COUNT),
    step: 0,
    lootHits: 0,
  };
}

function stepWorld(world: World, steps: number): void {
  const { arena, snakes, loot, bodies, lootBuffer, ownerBuffer } = world;
  for (let s = 0; s < steps; s++) {
    world.step++;
    bodies.begin();
    for (let i = 0; i < snakes.length; i++) {
      const snake = snakes[i] as Snake;
      if (arena.isInside(snake.x, snake.y, 300)) {
        snake.steerTo(snake.angle + Math.sin(world.step * 0.01 + i) * 0.04);
      } else {
        snake.steerTo(Math.atan2(-snake.y, -snake.x));
      }
      snake.update(STEP_DT);
      bodies.addSnake(snake);
      world.lootHits += loot.queryCircle(snake.x, snake.y, 220, lootBuffer);
    }
    for (let i = 0; i < snakes.length; i++) {
      const snake = snakes[i] as Snake;
      bodies.hitTest(snake.x, snake.y, snake.headRadius, snake.id, ownerBuffer);
    }
  }
}

describe('bench: производительность шага симуляции', () => {
  let measured = false;
  const benchWorld = createWorld();

  bench(
    'шаг мира: 16 змей + 700 объектов + BodyGrid',
    () => {
      stepWorld(benchWorld, 1);
    },
    {
      setup() {
        if (measured) return;
        measured = true;

        const warmWorld = createWorld();
        const warmStart = performance.now();
        stepWorld(warmWorld, WARMUP_STEPS);
        const warmMs = performance.now() - warmStart;

        const runWorld = createWorld();
        const start = performance.now();
        stepWorld(runWorld, MEASURED_STEPS);
        const totalMs = performance.now() - start;
        const avgMs = totalMs / MEASURED_STEPS;

        console.info(
          `[bench] прогрев: ${WARMUP_STEPS} шагов за ${warmMs.toFixed(2)} мс, ` +
            `${(warmMs / WARMUP_STEPS).toFixed(4)} мс/шаг`,
        );
        console.info(
          `[bench] замер: ${MEASURED_STEPS} шагов за ${totalMs.toFixed(2)} мс, ` +
            `${avgMs.toFixed(4)} мс/шаг, попаданий в лут: ${runWorld.lootHits}`,
        );
        expect(Number.isFinite(avgMs)).toBe(true);
        expect(avgMs).toBeLessThan(MAX_AVG_STEP_MS);
      },
    },
  );
});
