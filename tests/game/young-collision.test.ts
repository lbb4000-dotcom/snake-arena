import { describe, expect, it } from 'vitest';
import { World } from '../../src/game/world';
import type { YoungSnake } from '../../src/game/bosses';

const DT = 1 / 60;

function findYoung(world: World): YoungSnake | null {
  const pool = world.bossEffects.young;
  for (let i = 0; i < pool.pool.capacity; i++) {
    const young = pool.getAt(i);
    if (young.active) return young;
  }
  return null;
}

describe('YoungSnakePool: коллизия по актуальной сетке шага', () => {
  it('змеёныш, чья позиция/тело игрока изменились в шаге, проверяется по новой BodyGrid', () => {
    const world = new World({ seed: 91, botCount: 0, lootTarget: 0 });
    const player = world.player;
    player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
    world.setPlayerSteer(0);
    world.spawnBoss(0, 2200, 0, Math.PI);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);

    // Прошлая сетка осталась около (0, 0), затем тело игрока резко перенесено сюда.
    player.snake.reset({ x: 1000, y: 1000, angle: 0, startLength: 240 });
    player.alive = true;
    world.setPlayerSteer(0);
    const lootBefore = world.loot.activeCount;
    expect(world.bossEffects.spawnYoung(950, 1000, 0, world.time)).toBe(true);
    const young = findYoung(world);
    expect(young).not.toBeNull();
    if (young === null) return;
    expect(young.active).toBe(true);

    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);

    // Старая сетка (у 0,0) не содержала тело игрока у x≈1000; новая — содержит.
    expect(young.active).toBe(false);
    expect(world.bossEffects.young.count).toBe(0);
    expect(world.loot.activeCount).toBe(lootBefore + 3);
  });

  it('змеёныш вне актуального тела игрока остаётся жив', () => {
    const world = new World({ seed: 92, botCount: 0, lootTarget: 0 });
    const player = world.player;
    player.snake.reset({ x: 0, y: 0, angle: 0, startLength: 240 });
    world.spawnBoss(0, 2200, 0, Math.PI);
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    player.snake.reset({ x: 1000, y: 1000, angle: 0, startLength: 240 });
    world.setPlayerSteer(0);
    expect(world.bossEffects.spawnYoung(400, 400, 0, world.time)).toBe(true);
    const young = findYoung(world);
    expect(young).not.toBeNull();
    if (young === null) return;
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(young.active).toBe(true);
    expect(world.bossEffects.young.count).toBe(1);
  });
});
