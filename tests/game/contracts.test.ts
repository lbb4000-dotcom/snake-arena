import { describe, expect, it } from 'vitest';
import { World } from '../../src/game/world';
import {
  CONTRACTS,
  CONTRACT_COUNT,
  ContractTracker,
} from '../../src/game/contracts';
import type { ContractDefinition, ContractKind } from '../../src/game/contracts';
import { Actor } from '../../src/game/actor';

const DT = 1 / 60;

function feed(tracker: ContractTracker, def: ContractDefinition, fraction = 1): void {
  const amount = def.target * fraction;
  switch (def.kind) {
    case 'crystals':
      tracker.onCrystal(amount);
      break;
    case 'coins':
      tracker.onCoin(amount);
      break;
    case 'kills':
      tracker.onKill(amount);
      break;
    case 'chests':
      tracker.onChest(amount);
      break;
    case 'boss-armor':
      tracker.onBossArmor(amount);
      break;
    case 'survive':
      tracker.onSurvive(amount);
      break;
    case 'level':
      tracker.onLevel(amount);
      break;
    case 'potions':
      tracker.onPotion(amount);
      break;
    case 'boost':
      tracker.onBoost(amount);
      break;
    case 'top5':
      tracker.onTop5(true);
      break;
    case 'bosses':
      tracker.onBossDefeated(amount);
      break;
    case 'distance':
      tracker.onDistance(amount);
      break;
  }
}

/** Прокручивает трекер до нужного контракта, «выполняя» предыдущие. */
function advanceTo(world: World, id: string): ContractDefinition {
  for (let guard = 0; guard < CONTRACT_COUNT + 2; guard++) {
    const def = world.contracts.definition;
    if (def.id === id) return def;
    feed(world.contracts, def);
  }
  throw new Error(`не дошли до контракта ${id}`);
}

function makeWorld(seed = 8800): World {
  return new World({ seed, botCount: 0, lootTarget: 0, arenaRadius: 60000, mode: 'classic' });
}

function consumeAt(world: World, kind: 'crystal' | 'coin' | 'potion'): void {
  const player = world.player;
  const x = player.snake.x + 4;
  const y = player.snake.y;
  let item = null;
  if (kind === 'crystal') item = world.loot.spawnCrystal(x, y, 1, 10, world.time);
  else if (kind === 'coin') item = world.loot.spawnCoin(x, y, world.time);
  else item = world.loot.spawnPotion(x, y, 0, world.time);
  if (item === null) throw new Error('не удалось создать предмет');
  world.consumeLoot(player, item);
}

describe('Контракты: 12 типов, прогресс, награда и следующий контракт', () => {
  it('10+ типов контрактов с уникальными id и поддержкой всех видов событий', () => {
    expect(CONTRACT_COUNT).toBe(12);
    expect(CONTRACTS.length).toBeGreaterThanOrEqual(10);
    const ids = new Set(CONTRACTS.map((def) => def.id));
    const kinds = new Set<ContractKind>(CONTRACTS.map((def) => def.kind));
    expect(ids.size).toBe(CONTRACTS.length);
    expect(kinds.size).toBeGreaterThanOrEqual(10);
    for (const kind of [
      'crystals',
      'coins',
      'kills',
      'chests',
      'boss-armor',
      'survive',
      'level',
      'potions',
      'boost',
      'top5',
      'bosses',
      'distance',
    ] as const) {
      expect(kinds.has(kind)).toBe(true);
    }
    for (const def of CONTRACTS) {
      expect(def.target).toBeGreaterThan(0);
      expect(def.rewardCoins).toBeGreaterThan(0);
      expect(def.rewardTrophies).toBeGreaterThan(0);
      expect(def.rewardXp).toBeGreaterThan(0);
    }
  });

  it('один активный контракт: прогресс копится, выполнение даёт награды и следующий', () => {
    const tracker = new ContractTracker();
    const first = tracker.definition;
    expect(first.id).toBe(CONTRACTS[0]?.id);
    expect(tracker.state).toMatchObject({ progress: 0, target: first.target, completedCount: 0 });
    tracker.onCrystal(10);
    expect(tracker.progress).toBe(10);
    expect(tracker.state.ratio).toBeCloseTo(10 / first.target, 6);
    tracker.onCrystal(10);
    expect(tracker.completedCount).toBe(1);
    expect(tracker.completedSerial).toBe(1);
    expect(tracker.index).toBe(1);
    expect(tracker.progress).toBe(0);
    expect(tracker.awardedCoins).toBe(first.rewardCoins);
    expect(tracker.awardedTrophies).toBe(first.rewardTrophies);
    expect(tracker.awardedXp).toBe(first.rewardXp);
    const state = tracker.state;
    expect(state.lastCompletedId).toBe(first.id);
    expect(state.lastRewardCoins).toBe(first.rewardCoins);
    expect(state.lastRewardTrophies).toBe(first.rewardTrophies);
    expect(state.lastRewardXp).toBe(first.rewardXp);
    // Чужие события не двигают активный контракт.
    tracker.onCrystal(5);
    expect(tracker.progress).toBe(0);
  });

  it('все 12 контрактов проходятся по кругу, награды суммируются', () => {
    const tracker = new ContractTracker();
    let expectedCoins = 0;
    let expectedTrophies = 0;
    let expectedXp = 0;
    for (let i = 0; i < CONTRACT_COUNT; i++) {
      const def = tracker.definition;
      if (def.kind === 'level' || def.kind === 'top5') {
        expect(tracker.completedCount).toBe(i);
        feed(tracker, def);
        expect(tracker.completedCount).toBe(i + 1);
      } else {
        feed(tracker, def, 0.5);
        expect(tracker.completedCount).toBe(i);
        feed(tracker, def, 0.5);
        expect(tracker.completedCount).toBe(i + 1);
      }
      expectedCoins += def.rewardCoins;
      expectedTrophies += def.rewardTrophies;
      expectedXp += def.rewardXp;
      expect(tracker.index).toBe((i + 1) % CONTRACT_COUNT);
    }
    expect(tracker.awardedCoins).toBe(expectedCoins);
    expect(tracker.awardedTrophies).toBe(expectedTrophies);
    expect(tracker.awardedXp).toBe(expectedXp);
    // Цикл замыкается: следующий — снова первый контракт.
    expect(tracker.definition.id).toBe(CONTRACTS[0]?.id);
    feed(tracker, tracker.definition);
    expect(tracker.completedCount).toBe(CONTRACT_COUNT + 1);
  });

  it('последовательность детерминирована: два трекера дают одинаковые снимки', () => {
    const a = new ContractTracker();
    const b = new ContractTracker();
    for (let i = 0; i < 3; i++) {
      feed(a, a.definition, 0.4);
      feed(b, b.definition, 0.4);
      feed(a, a.definition, 0.7);
      feed(b, b.definition, 0.7);
    }
    expect(a.state).toEqual(b.state);
  });

  it('reset() возвращает первый контракт, обнуляет награды и растит resetCount', () => {
    const tracker = new ContractTracker();
    expect(tracker.resetCount).toBe(0);
    feed(tracker, tracker.definition);
    tracker.reset();
    expect(tracker.resetCount).toBe(1);
    expect(tracker.index).toBe(0);
    expect(tracker.completedCount).toBe(0);
    expect(tracker.completedSerial).toBe(0);
    expect(tracker.awardedCoins).toBe(0);
    expect(tracker.awardedTrophies).toBe(0);
    expect(tracker.awardedXp).toBe(0);
    // Новый забег: первое выполнение снова даёт серийный номер 1.
    feed(tracker, tracker.definition);
    expect(tracker.completedCount).toBe(1);
    expect(tracker.completedSerial).toBe(1);
    expect(tracker.awardedCoins).toBe(CONTRACTS[0]!.rewardCoins);
  });
});

describe('Контракты: события мира обновляют прогресс', () => {
  it('кристаллы и монеты из consumeLoot', () => {
    const world = makeWorld(9001);
    for (let i = 0; i < 20; i++) consumeAt(world, 'crystal');
    expect(world.runStats.crystals).toBe(20);
    expect(world.contractState.completedCount).toBe(1);
    expect(world.contractState.awardedCoins).toBe(CONTRACTS[0]!.rewardCoins);
    expect(world.contractState.title).toBe(CONTRACTS[1]!.title);
    for (let i = 0; i < 40; i++) consumeAt(world, 'coin');
    expect(world.runStats.coins).toBe(40);
    expect(world.contractState.completedCount).toBe(2);
    expect(world.contractState.title).toBe(CONTRACTS[2]!.title);
  });

  it('убийства игроком', () => {
    const world = makeWorld(9002);
    advanceTo(world, 'kills-3');
    for (let i = 0; i < 3; i++) {
      const victim = new Actor({
        id: 50 + i,
        isPlayer: false,
        x: world.player.snake.x + 200 + i * 20,
        y: world.player.snake.y,
        angle: 0,
      });
      world.killActor(victim, world.player);
    }
    expect(world.runStats.kills).toBe(3);
    expect(world.contractState.completedCount).toBe(3);
    expect(world.contractState.index).toBe(3);
  });

  it('сундуки: рост player.chests фиксируется в шаге', () => {
    const world = makeWorld(9003);
    advanceTo(world, 'chests-2');
    world.player.chests = 1;
    world.step(DT);
    expect(world.contractState.completedCount).toBe(3);
    expect(world.contractState.progress).toBe(1);
    world.player.chests = 2;
    world.step(DT);
    expect(world.runStats.chests).toBe(2);
    expect(world.contractState.completedCount).toBe(4);
  });

  it('снятие брони босса', () => {
    const world = makeWorld(9004);
    advanceTo(world, 'boss-armor-3');
    const player = world.player;
    player.invulnUntil = 9999;
    const boss = world.spawnBoss(0, player.snake.x, player.snake.y, 0);
    boss.invulnUntil = 0;
    world.step(DT);
    expect(world.runStats.bossArmorHits).toBe(1);
    expect(world.contractState.progress).toBe(1);
    expect(world.contractState.index).toBe(4);
  });

  it('время жизни: 45 секунд', () => {
    const world = makeWorld(9005);
    advanceTo(world, 'survive-45');
    world.player.invulnUntil = 9999;
    for (let i = 0; i < 44 * 60; i++) world.step(DT);
    expect(world.contractState.completedCount).toBe(5);
    expect(world.contractState.index).toBe(5);
    for (let i = 0; i < 70; i++) world.step(DT);
    expect(world.contractState.completedCount).toBe(6);
  });

  it('уровень эволюции', () => {
    const world = makeWorld(9006);
    advanceTo(world, 'level-4');
    world.player.invulnUntil = 9999;
    world.player.snake.grow(340); // 240 → 580 = Ур. 4
    world.pollPerkOffer();
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(DT);
    expect(world.runStats.maxLevel).toBe(4);
    expect(world.contractState.completedCount).toBe(7);
  });

  it('зелья', () => {
    const world = makeWorld(9007);
    advanceTo(world, 'potions-2');
    consumeAt(world, 'potion');
    expect(world.contractState.progress).toBe(1);
    consumeAt(world, 'potion');
    expect(world.runStats.potions).toBe(2);
    expect(world.contractState.completedCount).toBe(8);
  });

  it('буст', () => {
    const world = makeWorld(9008);
    advanceTo(world, 'boost-12');
    world.player.invulnUntil = 9999;
    world.setPlayerBoost(true);
    for (let i = 0; i < 11.8 * 60; i++) {
      world.player.energy = 100;
      world.step(DT);
    }
    expect(world.runStats.boostTime).toBeGreaterThan(11.5);
    expect(world.contractState.completedCount).toBe(8);
    for (let i = 0; i < 30; i++) {
      world.player.energy = 100;
      world.step(DT);
    }
    // Буст (12 с) завершён; следом «Войди в Топ-5» выполняется на ближайшем
    // обновлении лидерборда (ботов нет — игрок #1).
    expect(world.contractState.completedCount).toBe(10);
  });

  it('Топ-5', () => {
    const world = makeWorld(9009);
    advanceTo(world, 'top5-1');
    world.player.invulnUntil = 9999;
    for (let i = 0; i < 20; i++) world.step(DT);
    expect(world.contractState.completedCount).toBe(10);
  });

  it('победа над боссом', () => {
    const world = makeWorld(9010);
    advanceTo(world, 'bosses-1');
    world.player.invulnUntil = 9999;
    const boss = world.spawnBoss(0, world.player.snake.x + 1200, world.player.snake.y, Math.PI);
    boss.armor = 1;
    boss.hitArmor(world.time, 'contact');
    world.step(DT);
    expect(world.runStats.bosses).toBe(1);
    expect(world.contractState.completedCount).toBe(11);
    expect(world.contractState.index).toBe(11);
  });

  it('дистанция', () => {
    const world = makeWorld(9011);
    advanceTo(world, 'distance-3000');
    world.player.invulnUntil = 9999;
    world.setPlayerSteer(0);
    for (let i = 0; i < 21 * 60; i++) world.step(DT);
    expect(world.runStats.distance).toBeGreaterThan(3000);
    expect(world.contractState.completedCount).toBe(12);
  });
});

describe('Контракты и статистика: сброс на границе уровня Кампании', () => {
  function expectCleanRun(world: World): void {
    expect(world.contractState.completedCount).toBe(0);
    expect(world.contractState.index).toBe(0);
    expect(world.contractState.progress).toBe(0);
    expect(world.contractState.completedSerial).toBe(0);
    expect(world.contractState.awardedCoins).toBe(0);
    expect(world.contractState.awardedTrophies).toBe(0);
    expect(world.contractState.awardedXp).toBe(0);
    expect(world.runStats.crystals).toBe(0);
    expect(world.runStats.coins).toBe(0);
    expect(world.runStats.potions).toBe(0);
    expect(world.runStats.chests).toBe(0);
    expect(world.runStats.kills).toBe(0);
    expect(world.runStats.bosses).toBe(0);
    expect(world.runStats.bossArmorHits).toBe(0);
    expect(world.runStats.distance).toBe(0);
    expect(world.runStats.boostTime).toBe(0);
    expect(world.runStats.aliveTime).toBe(0);
    expect(world.runStats.maxLevel).toBe(1);
    expect(world.runStats.top5Reached).toBe(false);
    expect(world.runStats.kingReached).toBe(false);
  }

  it('startCampaign и restartLevel обнуляют контракты и счётчики забега', () => {
    const world = new World({
      seed: 9012,
      mode: 'campaign',
      campaignLevel: 1,
      arenaRadius: 60000,
    });
    world.player.invulnUntil = 9999;
    for (let i = 0; i < 20; i++) consumeAt(world, 'crystal');
    expect(world.runStats.crystals).toBe(20);
    expect(world.contractState.completedCount).toBe(1);
    expect(world.contractState.awardedCoins).toBe(CONTRACTS[0]!.rewardCoins);

    world.startCampaign(2);
    expect(world.campaignLevel).toBe(2);
    expect(world.campaignPhase).toBe('collect');
    expectCleanRun(world);

    for (let i = 0; i < 20; i++) consumeAt(world, 'crystal');
    expect(world.contractState.completedCount).toBe(1);
    expect(world.runStats.crystals).toBe(20);

    world.restartLevel();
    expect(world.campaignLevel).toBe(2);
    expectCleanRun(world);
  });
});
