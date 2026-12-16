import { describe, expect, it } from 'vitest';
import {
  SaveSession,
  applyXpGain,
  buildRunProgressExtras,
  canClaimStarChest,
  canClaimTrophyReward,
  claimStarChest,
  claimTrophyReward,
  createDefaultSave,
  menuHeaderSummary,
  parseSave,
  recordRun,
  selectCompanion,
  serializeSave,
  unlockCompanion,
} from '../../src/save';
import type { RunSummary, SaveData } from '../../src/save';
import { isCampaignLevelUnlocked } from '../../src/game/progression';
import { World } from '../../src/game/world';

function summary(overrides: Partial<RunSummary> = {}): RunSummary {
  return {
    runId: 'run-1',
    mode: 'classic',
    score: 500,
    mass: 420,
    kills: 0,
    bosses: 0,
    crystals: 0,
    campaignLevel: 0,
    campaignComplete: false,
    coinsEarned: 0,
    ...overrides,
  };
}

function snapshot(data: SaveData): string {
  return JSON.stringify(data);
}

describe('recordRun 7Б: кубки, XP Пилота и бонус к монетам', () => {
  it('кубки: +10 Король, +5 Топ-5, −10 ранняя смерть, не ниже 0', () => {
    const king = recordRun(
      createDefaultSave(),
      summary({ runId: 'king', timePlayed: 45, rank: 1, top5Reached: true, kingReached: true }),
    );
    expect(king.trophies).toBe(10);

    const top5 = recordRun(
      createDefaultSave(),
      summary({ runId: 'top5', timePlayed: 45, rank: 3, top5Reached: true }),
    );
    expect(top5.trophies).toBe(5);

    const early = recordRun(
      createDefaultSave(),
      summary({ runId: 'early', timePlayed: 10, rank: 7 }),
    );
    expect(early.trophies).toBe(0);

    const base: SaveData = { ...createDefaultSave(), trophies: 5 };
    const penalized = recordRun(base, summary({ runId: 'early2', timePlayed: 10, rank: 8 }));
    expect(penalized.trophies).toBe(0);
    const rich: SaveData = { ...createDefaultSave(), trophies: 50 };
    expect(recordRun(rich, summary({ runId: 'early3', timePlayed: 10, rank: 8 })).trophies).toBe(40);

    const longOut = recordRun(
      createDefaultSave(),
      summary({ runId: 'out', timePlayed: 60, rank: 9 }),
    );
    expect(longOut.trophies).toBe(0);

    const campaign = recordRun(
      createDefaultSave(),
      summary({
        runId: 'camp',
        mode: 'campaign',
        timePlayed: 20,
        rank: 1,
        top5Reached: true,
        kingReached: true,
      }),
    );
    expect(campaign.trophies).toBe(0);
  });

  it('контрактные кубки складываются с забеговыми', () => {
    const next = recordRun(
      createDefaultSave(),
      summary({
        runId: 'c1',
        timePlayed: 40,
        rank: 2,
        top5Reached: true,
        contractTrophies: 8,
        contractCoins: 150,
        contractXp: 100,
        contracts: 1,
      }),
    );
    expect(next.trophies).toBe(13);
    // 100 XP → Пилот Ур. 2 (+25 монет); 150 монет контракта × множитель 1.0.
    expect(next.xp).toBe(100);
    expect(next.pilotLevel).toBe(2);
    expect(next.coins).toBe(150 + 25);
  });

  it('XP забега повышает Пилота: +25 монет за уровень, множитель монет со следующего забега', () => {
    const first = recordRun(
      createDefaultSave(),
      summary({ runId: 'xp1', xp: 100, coinsEarned: 100, lootCoins: 100 }),
    );
    expect(first.xp).toBe(100);
    expect(first.pilotLevel).toBe(2);
    // Множитель применяется к текущему уровню до повышения (1.0): 100 награды + 0 бонуса лута + 25 за уровень.
    expect(first.coins).toBe(125);

    const second = recordRun(
      first,
      summary({ runId: 'xp2', xp: 0, coinsEarned: 100, lootCoins: 100 }),
    );
    expect(second.pilotLevel).toBe(2);
    // Ур. 2: +1% → floor(100 × 1.01) = 101 и бонус к луту floor(100 × 0.01) = 1.
    expect(second.coins).toBe(125 + 101 + 1);
    expect(second.xp).toBe(100);
  });

  it('applyXpGain: 50 уровней, +25 монет за уровень, Обычный сундук каждый 5-й', () => {
    const base = createDefaultSave();
    const before = snapshot(base);
    const same = applyXpGain(base, 0);
    expect(same).toEqual(base);
    expect(same).not.toBe(base);
    expect(applyXpGain(base, -50)).toEqual(base);
    expect(snapshot(base)).toBe(before);

    const level5 = applyXpGain(base, 550);
    expect(level5.pilotLevel).toBe(5);
    expect(level5.xp).toBe(550);
    expect(level5.coins).toBe(4 * 25);
    expect(level5.chests.common).toBe(1);
    expect(level5.chests.golden).toBe(0);

    const max = applyXpGain(base, 34300);
    expect(max.pilotLevel).toBe(50);
    expect(max.coins).toBe(49 * 25);
    expect(max.chests.common).toBe(10);
    expect(applyXpGain(base, 999_999).pilotLevel).toBe(50);
    expect(snapshot(base)).toBe(before);
  });
});

describe('recordRun 7Б: Кампания, 3 звезды, спутники и уровни', () => {
  function camp(overrides: Partial<RunSummary>): RunSummary {
    return summary({
      mode: 'campaign',
      runId: 'camp-1',
      campaignLevel: 2,
      campaignLevelIndex: 1,
      livesLeft: 3,
      levelTime: 60,
      stageStars: 3,
      ...overrides,
    });
  }

  it('победа на Ур. 1: ★★★, открывается Ур. 2 и спутник за босса 1', () => {
    const next = recordRun(createDefaultSave(), camp({}));
    expect(next.campaign).toEqual({ level: 2, complete: false });
    expect(next.best.campaignLevel).toBe(2);
    expect(next.stageStars).toEqual([3, 0, 0, 0, 0, 0]);
    expect(next.unlockedCompanions).toEqual(['spark-moth']);
    expect(isCampaignLevelUnlocked(next.campaign.level, 1)).toBe(true);
    expect(isCampaignLevelUnlocked(next.campaign.level, 2)).toBe(true);
    expect(isCampaignLevelUnlocked(next.campaign.level, 3)).toBe(false);
  });

  it('поражение не даёт звёзд и не откатывает открытые уровни', () => {
    const won = recordRun(createDefaultSave(), camp({}));
    const lost = recordRun(
      won,
      camp({
        runId: 'camp-2',
        campaignLevel: 2,
        campaignLevelIndex: 2,
        stageStars: 0,
        livesLeft: 0,
        levelTime: 30,
      }),
    );
    expect(lost.stageStars).toEqual([3, 0, 0, 0, 0, 0]);
    expect(lost.campaign).toEqual({ level: 2, complete: false });
    expect(lost.unlockedCompanions).toEqual(['spark-moth']);
  });

  it('звёзды хранят максимум: повторное прохождение с меньшим результатом не снижает', () => {
    const first = recordRun(createDefaultSave(), camp({ stageStars: 3 }));
    const replay = recordRun(
      first,
      camp({
        runId: 'camp-replay',
        campaignLevelIndex: 1,
        stageStars: 1,
        livesLeft: 1,
        levelTime: 200,
      }),
    );
    expect(replay.stageStars[0]).toBe(3);
    const better = recordRun(
      replay,
      camp({
        runId: 'camp-2',
        campaignLevel: 3,
        campaignLevelIndex: 2,
        stageStars: 2,
        livesLeft: 2,
        levelTime: 200,
      }),
    );
    expect(better.stageStars).toEqual([3, 2, 0, 0, 0, 0]);
    expect(better.unlockedCompanions).toEqual(['spark-moth', 'shell-turtle']);
  });

  it('победа на 6-м уровне: complete, спутник за босса 6', () => {
    const next = recordRun(
      createDefaultSave(),
      camp({
        campaignLevel: 6,
        campaignLevelIndex: 6,
        campaignComplete: true,
        stageStars: 3,
        livesLeft: 3,
      }),
    );
    expect(next.campaign).toEqual({ level: 6, complete: true });
    expect(next.best.campaignLevel).toBe(6);
    expect(next.stageStars[5]).toBe(3);
    expect(next.unlockedCompanions).toContain('titan-wolf');
  });

  it('звёзды 6★ и 16★ открывают спутников Панду и Голема', () => {
    const nearSix: SaveData = { ...createDefaultSave(), stageStars: [3, 2, 0, 0, 0, 0] };
    const six = recordRun(
      nearSix,
      camp({
        runId: 'star-6',
        campaignLevel: 4,
        campaignLevelIndex: 3,
        stageStars: 1,
        livesLeft: 0,
        levelTime: 200,
      }),
    );
    expect(six.stageStars).toEqual([3, 2, 1, 0, 0, 0]);
    expect(six.unlockedCompanions).toContain('star-panda');
    expect(six.unlockedCompanions).toContain('swarm-hawk');

    const nearSixteen: SaveData = {
      ...createDefaultSave(),
      stageStars: [3, 3, 3, 3, 3, 0],
      unlockedCompanions: ['star-panda'],
    };
    const sixteen = recordRun(
      nearSixteen,
      camp({
        runId: 'star-16',
        campaignLevel: 6,
        campaignLevelIndex: 6,
        campaignComplete: true,
        stageStars: 1,
        livesLeft: 0,
        levelTime: 300,
      }),
    );
    expect(sixteen.stageStars[5]).toBe(1);
    expect(sixteen.unlockedCompanions).toContain('star-golem');
    expect(sixteen.unlockedCompanions).toContain('titan-wolf');
  });
});

describe('Спутники, звёздные сундуки и Дорога Кубков: чистые операции', () => {
  it('unlockCompanion/selectCompanion: только известные и открытые, персистентно', () => {
    const base = createDefaultSave();
    expect(selectCompanion(base, 'spark-moth')).toBeNull();
    expect(unlockCompanion(base, 'unknown')).toBeNull();
    const unlocked = unlockCompanion(base, 'spark-moth');
    expect(unlocked).not.toBeNull();
    if (unlocked === null) return;
    expect(unlocked.unlockedCompanions).toEqual(['spark-moth']);
    expect(unlockCompanion(unlocked, 'spark-moth')).toBeNull();
    expect(selectCompanion(unlocked, 'shell-turtle')).toBeNull();
    const selected = selectCompanion(unlocked, 'spark-moth');
    expect(selected?.activeCompanion).toBe('spark-moth');
    if (selected === null) return;
    expect(selectCompanion(selected, 'spark-moth')).toBe(selected);
    const none = selectCompanion(selected, '');
    expect(none?.activeCompanion).toBe('');
    const roundtrip = parseSave(serializeSave(selected));
    expect(roundtrip.unlockedCompanions).toEqual(['spark-moth']);
    expect(roundtrip.activeCompanion).toBe('spark-moth');
    // Вход не мутирован.
    expect(base.unlockedCompanions).toEqual([]);
    expect(base.activeCompanion).toBe('');
  });

  it('звёздные сундуки 6★/12★/16★: награда выдаётся ровно один раз', () => {
    const six: SaveData = {
      ...createDefaultSave(),
      stageStars: [3, 3, 0, 0, 0, 0],
    };
    expect(canClaimStarChest(six, 6)).toBe(true);
    expect(canClaimStarChest(six, 12)).toBe(false);
    expect(claimStarChest(six, 12)).toBeNull();
    expect(claimStarChest(six, 7)).toBeNull();
    const claimed6 = claimStarChest(six, 6);
    expect(claimed6).not.toBeNull();
    if (claimed6 === null) return;
    expect(claimed6.coins).toBe(150 + 25); // +100 XP → Пилот Ур. 2 (+25)
    expect(claimed6.xp).toBe(100);
    expect(claimed6.chests.common).toBe(1);
    expect(claimed6.claimedStarChests).toEqual([6]);
    expect(claimStarChest(claimed6, 6)).toBeNull();
    expect(canClaimStarChest(claimed6, 6)).toBe(false);

    const twelve: SaveData = {
      ...createDefaultSave(),
      stageStars: [3, 3, 3, 3, 0, 0],
    };
    expect(canClaimStarChest(twelve, 12)).toBe(true);
    const claimed12 = claimStarChest(twelve, 12);
    // 300 монет + 25 за новый уровень Пилота (100→200 XP даёт Ур. 2? 200 < 225 → Ур. 2, +25).
    expect(claimed12?.coins).toBe(325);
    expect(claimed12?.xp).toBe(200);
    expect(claimed12?.pilotLevel).toBe(2);
    expect(claimed12?.chests).toEqual({ common: 1, golden: 1 });
    expect(claimed12?.claimedStarChests).toEqual([12]);

    const sixteen: SaveData = {
      ...createDefaultSave(),
      stageStars: [3, 3, 3, 3, 3, 1],
    };
    expect(canClaimStarChest(sixteen, 16)).toBe(true);
    const claimed16 = claimStarChest(sixteen, 16);
    // +300 XP → Ур. 3 (пороги 100 и 225: +2 уровня = +50 монет).
    expect(claimed16?.coins).toBe(500 + 50);
    expect(claimed16?.pilotLevel).toBe(3);
    expect(claimed16?.chests).toEqual({ common: 1, golden: 1 });
    expect(claimed16?.claimedStarChests).toEqual([16]);
    expect(claimStarChest(claimed16!, 16)).toBeNull();
  });

  it('Дорога Кубков 100..1500: каждая награда забирается один раз', () => {
    const base: SaveData = { ...createDefaultSave(), trophies: 1500 };
    expect(canClaimTrophyReward(base, 100)).toBe(true);
    expect(canClaimTrophyReward(base, 1500)).toBe(true);
    expect(claimTrophyReward(base, 123)).toBeNull();
    const low: SaveData = { ...createDefaultSave(), trophies: 99 };
    expect(canClaimTrophyReward(low, 100)).toBe(false);
    expect(claimTrophyReward(low, 100)).toBeNull();

    const claimed100 = claimTrophyReward(base, 100);
    expect(claimed100).not.toBeNull();
    if (claimed100 === null) return;
    expect(claimed100.coins).toBe(100);
    expect(claimed100.xp).toBe(50);
    expect(claimed100.claimedTrophyRewards).toEqual([100]);
    expect(claimTrophyReward(claimed100, 100)).toBeNull();
    expect(claimed100.trophies).toBe(1500);

    // Забираем по порядку все оставшиеся награды.
    const thresholds = [250, 450, 700, 1000, 1500];
    let current: SaveData = claimed100;
    for (const threshold of thresholds) {
      expect(canClaimTrophyReward(current, threshold)).toBe(true);
      const next = claimTrophyReward(current, threshold);
      expect(next).not.toBeNull();
      if (next === null) return;
      current = next;
    }
    expect(current.claimedTrophyRewards).toEqual([100, 250, 450, 700, 1000, 1500]);
    expect(current.xp).toBe(50 + 100 + 100 + 150 + 200 + 300);
    expect(current.chests.golden).toBe(2);
    // Вход не мутирован.
    expect(base.claimedTrophyRewards).toEqual([]);
  });

  it('menuHeaderSummary: звание, Пилот, звёзды, сундуки и спутник', () => {
    const save: SaveData = {
      ...createDefaultSave(),
      coins: 500,
      trophies: 300,
      stageStars: [3, 2, 1, 0, 0, 0],
      xp: 130,
      pilotLevel: 2,
      chests: { common: 2, golden: 1 },
      unlockedCompanions: ['spark-moth'],
      activeCompanion: 'spark-moth',
    };
    const header = menuHeaderSummary(save);
    expect(header.coins).toBe(500);
    expect(header.trophies).toBe(300);
    expect(header.rankTitle).toBe('Охотник');
    expect(header.nextRankTitle).toBe('Капитан');
    expect(header.nextRankAt).toBe(450);
    expect(header.pilotLevel).toBe(2);
    expect(header.xpIntoLevel).toBe(30);
    expect(header.xpToNext).toBe(125);
    expect(header.coinBonusPercent).toBe(1);
    expect(header.stars).toBe(6);
    expect(header.maxStars).toBe(18);
    expect(header.commonChests).toBe(2);
    expect(header.goldenChests).toBe(1);
    expect(header.activeCompanionTitle).toBe('Искра');
  });
});

describe('Идемпотентность начислений 7Б', () => {
  it('повторный recordRun с тем же runId не дублирует кубки, XP, звёзды, спутников и монеты', () => {
    const input = createDefaultSave();
    const runSummary = summary({
      runId: 'idem-1',
      mode: 'campaign',
      campaignLevel: 2,
      campaignLevelIndex: 1,
      stageStars: 3,
      livesLeft: 3,
      levelTime: 60,
      coinsEarned: 100,
      xp: 120,
      contractCoins: 60,
      contractTrophies: 2,
      contractXp: 40,
      timePlayed: 60,
      rank: 1,
      top5Reached: true,
      kingReached: true,
    });
    const first = recordRun(input, runSummary);
    expect(first.stageStars[0]).toBe(3);
    expect(first.unlockedCompanions).toEqual(['spark-moth']);
    expect(first.trophies).toBe(2);
    expect(first.xp).toBe(160);
    expect(first.pilotLevel).toBe(2);
    const before = snapshot(first);
    const second = recordRun(first, runSummary);
    expect(second).toEqual(first);
    expect(snapshot(first)).toBe(before);
    expect(second.coins).toBe(first.coins);
    expect(second.stageStars).toEqual(first.stageStars);
    expect(second.unlockedCompanions).toEqual(first.unlockedCompanions);
    expect(second.chests).toEqual(first.chests);
  });

  it('SaveSession.finishRun передаёт прогресс 7Б и после reload не начисляет повторно', () => {
    let writes = 0;
    const session = new SaveSession({
      data: createDefaultSave(),
      write: () => {
        writes++;
        return true;
      },
      now: () => 1000,
    });
    const runId = session.beginRun();
    session.handleSignal('coin');
    session.handleSignal('crystal');
    const finished = session.finishRun({
      mode: 'campaign',
      score: 900,
      mass: 500,
      campaignLevel: 2,
      campaignComplete: false,
      coinsEarned: 100,
      campaignLevelIndex: 1,
      livesLeft: 2,
      levelTime: 120,
      stageStars: 2,
      contractCoins: 60,
      contractTrophies: 2,
      contractXp: 40,
      xp: 20,
      timePlayed: 120,
    });
    expect(finished).not.toBeNull();
    if (finished === null) return;
    expect(finished.stageStars).toEqual([2, 0, 0, 0, 0, 0]);
    expect(finished.unlockedCompanions).toEqual(['spark-moth']);
    expect(finished.trophies).toBe(2);
    expect(finished.xp).toBe(60);
    expect(finished.lastRunId).toBe(runId);
    const stored = parseSave(serializeSave(finished));
    expect(stored).toEqual(finished);
    const afterReload = recordRun(stored, {
      runId,
      mode: 'campaign',
      score: 900,
      mass: 500,
      kills: 0,
      bosses: 0,
      crystals: 1,
      campaignLevel: 2,
      campaignComplete: false,
      coinsEarned: 100,
      campaignLevelIndex: 1,
      livesLeft: 2,
      levelTime: 120,
      stageStars: 2,
      contractCoins: 60,
      contractTrophies: 2,
      contractXp: 40,
      xp: 20,
    });
    expect(afterReload).toEqual(stored);
    // 1 запись от сигнала монеты + 1 принудительная запись finishRun.
    expect(writes).toBe(2);
    expect(session.finishRun({
      mode: 'campaign',
      score: 900,
      mass: 500,
      campaignLevel: 2,
      campaignComplete: false,
      coinsEarned: 100,
    })).toBeNull();
  });
});

function makeSession(): SaveSession {
  return new SaveSession({
    data: createDefaultSave(),
    write: () => true,
    now: () => 1000,
  });
}

function consumeCrystals(world: World, session: SaveSession, count: number): void {
  const player = world.player;
  for (let i = 0; i < count; i++) {
    const item = world.loot.spawnCrystal(player.snake.x + 4, player.snake.y, 1, 10, world.time);
    if (item === null) throw new Error('не удалось создать кристалл');
    world.consumeLoot(player, item);
    world.signals.drain((kind) => session.handleSignal(kind));
  }
}

function consumeCoins(world: World, session: SaveSession, count: number): void {
  const player = world.player;
  for (let i = 0; i < count; i++) {
    const item = world.loot.spawnCoin(player.snake.x + 4, player.snake.y, world.time);
    if (item === null) throw new Error('не удалось создать монету');
    world.consumeLoot(player, item);
    world.signals.drain((kind) => session.handleSignal(kind));
  }
}

function stepWorld(world: World, session: SaveSession, seconds: number, dt = 0.05): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(dt);
    world.signals.drain((kind) => session.handleSignal(kind));
  }
}

describe('Учёт Кампании 7Б: два последовательных уровня без двойного начисления', () => {
  it('два уровня с контрактом и XP: награды, XP, кубки, Пилот, +25 и сундук 5-го не дублируются', () => {
    const session = makeSession();
    const world = new World({ seed: 5151, mode: 'campaign', campaignLevel: 1 });
    session.beginRun();

    // Ур. 1: 290 кристаллов → контракт «20 кристаллов» и 20 XP за кристаллы.
    consumeCrystals(world, session, 290);
    expect(world.runStats.crystals).toBe(290);
    expect(world.contractState.completedCount).toBe(1);
    expect(world.contractState.awardedCoins).toBe(60);
    expect(world.contractState.awardedTrophies).toBe(2);
    expect(world.contractState.awardedXp).toBe(40);

    const first = session.finishRun({
      mode: 'campaign',
      score: world.player.score,
      mass: world.player.mass,
      campaignLevel: 2,
      campaignComplete: false,
      coinsEarned: 0,
      ...buildRunProgressExtras(world.runStats, world.contractState, {
        levelIndex: 1,
        livesLeft: 3,
        levelTime: 60,
        stageStars: 3,
      }),
    });
    expect(first).not.toBeNull();
    if (first === null) return;
    expect(first.xp).toBe(620);
    expect(first.pilotLevel).toBe(5);
    expect(first.coins).toBe(60 + 4 * 25);
    expect(first.trophies).toBe(2);
    expect(first.chests.common).toBe(1);
    expect(first.chests.golden).toBe(0);
    expect(first.stageStars).toEqual([3, 0, 0, 0, 0, 0]);
    expect(first.campaign).toEqual({ level: 2, complete: false });
    expect(first.stats.runs).toBe(1);
    expect(first.stats.crystals).toBe(290);
    const firstSnapshot = JSON.stringify(first);
    // Повторный finishRun без активного забега ничего не начисляет.
    expect(
      session.finishRun({
        mode: 'campaign',
        score: world.player.score,
        mass: world.player.mass,
        campaignLevel: 2,
        campaignComplete: false,
        coinsEarned: 0,
      }),
    ).toBeNull();
    expect(JSON.stringify(session.data)).toBe(firstSnapshot);

    // Граница уровня: счётчики и контракты очищаются.
    world.startCampaign(2);
    expect(world.campaignLevel).toBe(2);
    expect(world.runStats.crystals).toBe(0);
    expect(world.contractState.completedCount).toBe(0);
    expect(world.contractState.awardedCoins).toBe(0);

    session.beginRun();
    consumeCrystals(world, session, 290);
    expect(world.runStats.crystals).toBe(290);
    expect(world.contractState.completedCount).toBe(1);
    expect(world.contractState.awardedCoins).toBe(60);
    expect(world.contractState.awardedTrophies).toBe(2);
    expect(world.contractState.awardedXp).toBe(40);

    const second = session.finishRun({
      mode: 'campaign',
      score: world.player.score,
      mass: world.player.mass,
      campaignLevel: 3,
      campaignComplete: false,
      coinsEarned: 0,
      ...buildRunProgressExtras(world.runStats, world.contractState, {
        levelIndex: 2,
        livesLeft: 3,
        levelTime: 60,
        stageStars: 3,
      }),
    });
    expect(second).not.toBeNull();
    if (second === null) return;
    expect(second.xp).toBe(1240);
    expect(second.pilotLevel).toBe(8);
    // 60×1.00 (Ур. 1) + 4×25 + 60×1.04 (Ур. 5) + 3×25 = 297.
    expect(second.coins).toBe(297);
    expect(second.trophies).toBe(4);
    expect(second.chests.common).toBe(1);
    expect(second.chests.golden).toBe(0);
    expect(second.stageStars).toEqual([3, 3, 0, 0, 0, 0]);
    expect(second.campaign).toEqual({ level: 3, complete: false });
    expect(second.unlockedCompanions).toEqual(['spark-moth', 'shell-turtle', 'star-panda']);
    expect(second.stats.runs).toBe(2);
    expect(second.stats.crystals).toBe(580);
  });

  it('награды Ур. 1 не теряются при переходе на Ур. 2 без нового прогресса', () => {
    const session = makeSession();
    const world = new World({ seed: 5152, mode: 'campaign', campaignLevel: 1 });
    session.beginRun();
    consumeCrystals(world, session, 20);
    const first = session.finishRun({
      mode: 'campaign',
      score: world.player.score,
      mass: world.player.mass,
      campaignLevel: 2,
      campaignComplete: false,
      coinsEarned: 0,
      ...buildRunProgressExtras(world.runStats, world.contractState, {
        levelIndex: 1,
        livesLeft: 3,
        levelTime: 60,
        stageStars: 3,
      }),
    });
    expect(first).not.toBeNull();
    if (first === null) return;
    expect(first.xp).toBe(80);
    expect(first.pilotLevel).toBe(1);
    expect(first.coins).toBe(60);
    expect(first.trophies).toBe(2);
    expect(first.chests.common).toBe(0);

    world.startCampaign(2);
    session.beginRun();
    const second = session.finishRun({
      mode: 'campaign',
      score: world.player.score,
      mass: world.player.mass,
      campaignLevel: 3,
      campaignComplete: false,
      coinsEarned: 0,
      ...buildRunProgressExtras(world.runStats, world.contractState, {
        levelIndex: 2,
        livesLeft: 3,
        levelTime: 10,
        stageStars: 1,
      }),
    });
    expect(second).not.toBeNull();
    if (second === null) return;
    expect(second.xp).toBe(80);
    expect(second.pilotLevel).toBe(1);
    expect(second.coins).toBe(60);
    expect(second.trophies).toBe(2);
    expect(second.chests.common).toBe(0);
    expect(second.stageStars).toEqual([3, 1, 0, 0, 0, 0]);
    expect(second.campaign).toEqual({ level: 3, complete: false });
    expect(second.stats.runs).toBe(2);
    expect(second.stats.crystals).toBe(20);
  });
});

describe('Учёт забега Blitz (treasure) при смерти и респавне', () => {
  it('Blitz: смерть/респавн не сбрасывают контракты, статистику и перки; итог за весь забег', () => {
    const session = makeSession();
    const world = new World({
      seed: 7071,
      mode: 'treasure',
      botCount: 0,
      lootTarget: 0,
      arenaRadius: 60000,
    });
    const player = world.player;
    player.baseSpeed = 0;
    player.respawnAt(0, 0, 0, world.time);
    player.invulnUntil = 1e9;
    session.beginRun();
    const runId = session.activeRunId;
    expect(runId).not.toBeNull();

    consumeCrystals(world, session, 20);
    expect(world.runStats.crystals).toBe(20);
    expect(world.contractState.completedCount).toBe(1);
    expect(world.contractState.awardedCoins).toBe(60);
    expect(world.contractState.awardedTrophies).toBe(2);
    expect(world.contractState.awardedXp).toBe(40);
    // Дорастаем до Ур. 3 (≥430 px), чтобы получить перк до респавна.
    player.snake.grow(100);
    player.syncEvolution();
    expect(player.level).toBe(3);

    // 32 с живым: флаги Топ-5/Короля после ≥30 с, перк Ур. 3 получен.
    stepWorld(world, session, 32);
    expect(world.runStats.aliveTime).toBeGreaterThanOrEqual(30);
    expect(world.runStats.top5Reached).toBe(true);
    expect(world.runStats.kingReached).toBe(true);
    expect(world.perks.ownedCount).toBeGreaterThan(0);
    const ownedBeforeDeath = world.perks.ownedMask;
    const aliveBeforeDeath = world.runStats.aliveTime;

    world.killActor(player);
    expect(player.alive).toBe(false);
    expect(world.runStats.crystals).toBe(20);
    expect(world.contractState.completedCount).toBe(1);

    // Респавн через RESPAWN_DELAY: тот же забег, те же контракты/статистика.
    stepWorld(world, session, 3.0);
    expect(player.alive).toBe(true);
    expect(session.activeRunId).toBe(runId);
    expect(world.runStats.crystals).toBe(20);
    expect(world.runStats.top5Reached).toBe(true);
    expect(world.runStats.kingReached).toBe(true);
    expect(world.runStats.aliveTime).toBeGreaterThanOrEqual(aliveBeforeDeath);
    expect(world.contractState.completedCount).toBe(1);
    expect(world.contractState.awardedCoins).toBe(60);
    expect(world.contractState.awardedTrophies).toBe(2);
    expect(world.contractState.awardedXp).toBe(40);
    expect(world.perks.ownedMask).toBe(ownedBeforeDeath);
    expect(world.leaderboard.playerRank).toBeGreaterThan(0);

    world.loot.clear();
    player.invulnUntil = 1e9;
    consumeCoins(world, session, 40);
    expect(world.runStats.coins).toBe(40);
    expect(world.contractState.completedCount).toBe(2);
    expect(world.contractState.awardedCoins).toBe(140);
    expect(world.contractState.awardedTrophies).toBe(5);
    expect(world.contractState.awardedXp).toBe(90);

    let guard = 0;
    while (!world.finished && guard < 8000) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      player.invulnUntil = 1e9;
      world.step(0.05);
      world.signals.drain((kind) => session.handleSignal(kind));
      guard++;
    }
    expect(world.finished).toBe(true);
    expect(session.activeRunId).toBe(runId);

    const stats = world.runStats;
    const contract = world.contractState;
    expect(stats.crystals).toBe(20);
    expect(stats.coins).toBe(40);
    expect(stats.distance).toBe(0);
    expect(stats.aliveTime).toBeGreaterThan(175);
    expect(stats.aliveTime).toBeLessThanOrEqual(180);
    expect(stats.top5Reached).toBe(true);
    expect(stats.kingReached).toBe(true);
    expect(contract.completedCount).toBe(2);
    expect(contract.awardedCoins).toBe(140);
    expect(contract.awardedTrophies).toBe(5);
    expect(contract.awardedXp).toBe(90);

    const extras = buildRunProgressExtras(stats, contract, null);
    expect(extras.xp).toBe(40);
    expect(extras.distance).toBe(0);
    expect(extras.timePlayed).toBe(stats.aliveTime);
    expect(extras.top5Reached).toBe(true);
    expect(extras.kingReached).toBe(true);
    expect(extras.contracts).toBe(2);
    expect(extras.contractCoins).toBe(140);
    expect(extras.contractTrophies).toBe(5);
    expect(extras.contractXp).toBe(90);

    const result = world.result;
    expect(result.rank).toBe(1);
    const finished = session.finishRun({
      mode: 'treasure',
      score: result.score,
      mass: result.mass,
      campaignLevel: 0,
      campaignComplete: false,
      coinsEarned: 0,
      rank: result.rank,
      ...extras,
    });
    expect(finished).not.toBeNull();
    if (finished === null) return;
    expect(finished.xp).toBe(130);
    expect(finished.pilotLevel).toBe(2);
    expect(finished.trophies).toBe(15);
    expect(finished.coins).toBe(40 + 140 + 25);
    expect(finished.chests.common).toBe(0);
    expect(finished.chests.golden).toBe(0);
    expect(finished.stats.runs).toBe(1);
    expect(finished.stats.crystals).toBe(20);
    expect(finished.best.blitzScore).toBe(result.score);
    expect(finished.lastRunId).toBe(runId);
    expect(session.activeRunId).toBeNull();
    expect(
      session.finishRun({
        mode: 'treasure',
        score: result.score,
        mass: result.mass,
        campaignLevel: 0,
        campaignComplete: false,
        coinsEarned: 0,
      }),
    ).toBeNull();
  });

  it('Classic: смерть завершает забег, респавн начинает новый (прежнее поведение)', () => {
    const session = makeSession();
    const world = new World({
      seed: 7072,
      mode: 'classic',
      botCount: 0,
      lootTarget: 0,
      arenaRadius: 60000,
    });
    const player = world.player;
    player.baseSpeed = 0;
    player.respawnAt(0, 0, 0, world.time);
    player.invulnUntil = 1e9;
    session.beginRun();
    const firstRunId = session.activeRunId;
    expect(firstRunId).not.toBeNull();

    consumeCrystals(world, session, 20);
    expect(world.runStats.crystals).toBe(20);
    expect(world.contractState.completedCount).toBe(1);
    player.snake.grow(100);
    player.syncEvolution();
    expect(player.level).toBe(3);
    stepWorld(world, session, 0.6);
    expect(world.runStats.aliveTime).toBeLessThan(30);
    expect(world.leaderboard.playerRank).toBe(1);
    const ownedInFirstRun = world.perks.ownedMask;
    expect(ownedInFirstRun).not.toBe(0);
    world.killActor(player);
    expect(world.rankAtDeath).toBe(1);

    const first = session.finishRun({
      mode: 'classic',
      score: player.score,
      mass: player.mass,
      campaignLevel: 0,
      campaignComplete: false,
      coinsEarned: 0,
      rank: world.rankAtDeath,
      ...buildRunProgressExtras(world.runStats, world.contractState, null),
    });
    expect(first).not.toBeNull();
    if (first === null) return;
    expect(first.xp).toBe(80);
    expect(first.pilotLevel).toBe(1);
    expect(first.coins).toBe(60);
    expect(first.trophies).toBe(2);
    expect(first.chests.common).toBe(0);
    expect(first.stats.runs).toBe(1);
    expect(first.stats.crystals).toBe(20);
    expect(session.activeRunId).toBeNull();

    let guard = 0;
    while (!player.alive && guard < 200) {
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(0.05);
      world.signals.drain((kind) => session.handleSignal(kind));
      guard++;
    }
    expect(player.alive).toBe(true);
    expect(world.contractState.completedCount).toBe(0);
    expect(world.contractState.index).toBe(0);
    expect(world.contractState.completedSerial).toBe(0);
    expect(world.contractState.awardedCoins).toBe(0);
    expect(world.contractState.awardedTrophies).toBe(0);
    expect(world.contractState.awardedXp).toBe(0);
    expect(world.runStats.crystals).toBe(0);
    expect(world.runStats.coins).toBe(0);
    expect(world.runStats.aliveTime).toBe(0);
    expect(world.runStats.top5Reached).toBe(false);
    expect(world.runStats.kingReached).toBe(false);
    expect(world.perks.ownedMask).toBe(0);
    expect(world.rankAtDeath).toBe(0);

    world.loot.clear();
    player.invulnUntil = 1e9;
    const secondRunId = session.beginRun();
    expect(secondRunId).not.toBeNull();
    expect(secondRunId).not.toBe(firstRunId);
    consumeCrystals(world, session, 20);
    expect(world.runStats.crystals).toBe(20);
    expect(world.contractState.completedCount).toBe(1);
    expect(world.contractState.awardedCoins).toBe(60);
    expect(world.contractState.awardedTrophies).toBe(2);
    expect(world.contractState.awardedXp).toBe(40);
    stepWorld(world, session, 0.6);
    expect(world.leaderboard.playerRank).toBe(1);
    world.killActor(player);
    const second = session.finishRun({
      mode: 'classic',
      score: player.score,
      mass: player.mass,
      campaignLevel: 0,
      campaignComplete: false,
      coinsEarned: 0,
      rank: world.rankAtDeath,
      ...buildRunProgressExtras(world.runStats, world.contractState, null),
    });
    expect(second).not.toBeNull();
    if (second === null) return;
    expect(second.stats.runs).toBe(2);
    expect(second.stats.crystals).toBe(40);
    expect(second.xp).toBe(160);
    expect(second.pilotLevel).toBe(2);
    expect(second.coins).toBe(60 + 60 + 25);
    expect(second.trophies).toBe(4);
    expect(second.chests.common).toBe(0);
  });
});
