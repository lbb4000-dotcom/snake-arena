import { describe, expect, it } from 'vitest';
import {
  createDefaultSave,
  creatorStats,
  parseSave,
  recordRun,
  serializeSave,
  unlockSkin,
} from '../../src/save';
import type { RunSummary, SaveData } from '../../src/save';

function summary(overrides: Partial<RunSummary> = {}): RunSummary {
  return {
    runId: 'run-1',
    mode: 'classic',
    score: 500,
    mass: 420,
    kills: 3,
    bosses: 0,
    crystals: 12,
    campaignLevel: 0,
    campaignComplete: false,
    coinsEarned: 5,
    ...overrides,
  };
}

function snapshot(data: SaveData): string {
  return JSON.stringify(data);
}

describe('recordRun: рекорды, статистика, кампания и монеты', () => {
  it('classic обновляет рекорд массы, статистику, монеты и lastRunId без мутации входа', () => {
    const input = createDefaultSave();
    const before = snapshot(input);
    const next = recordRun(input, summary({ coinsEarned: 7 }));

    expect(snapshot(input)).toBe(before);
    expect(next).not.toBe(input);
    expect(next.coins).toBe(7);
    expect(next.best).toEqual({ classicMass: 420, blitzScore: 0, campaignLevel: 0 });
    expect(next.stats).toEqual({
      kills: 3,
      bosses: 0,
      maxLength: 420,
      crystals: 12,
      runs: 1,
    });
    expect(next.lastRunId).toBe('run-1');
    expect(next.campaign).toEqual({ level: 1, complete: false });
  });

  it('treasure обновляет blitzScore, classic-рекорд не трогает', () => {
    const base = recordRun(createDefaultSave(), summary({ runId: 'r-c', mass: 900 }));
    const next = recordRun(
      base,
      summary({
        runId: 'r-t',
        mode: 'treasure',
        score: 12_600,
        mass: 300,
        kills: 2,
        crystals: 40,
        coinsEarned: 0,
      }),
    );
    expect(next.best.classicMass).toBe(900);
    expect(next.best.blitzScore).toBe(12_600);
    expect(next.stats.runs).toBe(2);
    expect(next.stats.kills).toBe(5);
    expect(next.stats.crystals).toBe(52);
    expect(next.stats.maxLength).toBe(900);
    // 7Б: 48 + 96 = 144 XP → Пилот Ур. 2 (+25 монет за уровень); 5 монет сохранены.
    expect(next.xp).toBe(144);
    expect(next.pilotLevel).toBe(2);
    expect(next.coins).toBe(30);

    const lower = recordRun(
      next,
      summary({ runId: 'r-t2', mode: 'treasure', score: 100, mass: 100 }),
    );
    expect(lower.best.blitzScore).toBe(12_600);
    expect(lower.best.classicMass).toBe(900);
    expect(lower.stats.maxLength).toBe(900);
  });

  it('кампания: победа двигает уровень, поражение не откатывает, complete фиксирует 6', () => {
    const start = createDefaultSave();
    const win1 = recordRun(
      start,
      summary({
        runId: 'c-1',
        mode: 'campaign',
        score: 800,
        mass: 460,
        bosses: 1,
        campaignLevel: 2,
        campaignComplete: false,
        coinsEarned: 100,
      }),
    );
    expect(win1.campaign).toEqual({ level: 2, complete: false });
    expect(win1.best.campaignLevel).toBe(2);
    expect(win1.coins).toBe(100);
    expect(win1.stats.bosses).toBe(1);
    expect(win1.best.classicMass).toBe(0);

    const defeat = recordRun(
      win1,
      summary({
        runId: 'c-2',
        mode: 'campaign',
        score: 100,
        mass: 600,
        bosses: 0,
        campaignLevel: 2,
        campaignComplete: false,
        coinsEarned: 0,
      }),
    );
    expect(defeat.campaign).toEqual({ level: 2, complete: false });
    expect(defeat.best.campaignLevel).toBe(2);
    expect(defeat.stats.maxLength).toBe(600);

    const complete = recordRun(
      defeat,
      summary({
        runId: 'c-6',
        mode: 'campaign',
        score: 5000,
        mass: 1900,
        bosses: 1,
        campaignLevel: 6,
        campaignComplete: true,
        coinsEarned: 100,
      }),
    );
    expect(complete.campaign).toEqual({ level: 6, complete: true });
    expect(complete.best.campaignLevel).toBe(6);
    expect(complete.stats.runs).toBe(3);
    expect(complete.stats.bosses).toBe(2);
    expect(complete.stats.maxLength).toBe(1900);
  });

  it('повторный вызов с тем же runId не увеличивает статистику, рекорды, кампанию и монеты', () => {
    const first = recordRun(
      createDefaultSave(),
      summary({ runId: 'same', mode: 'campaign', campaignLevel: 3, coinsEarned: 100 }),
    );
    const before = snapshot(first);
    const second = recordRun(first, summary({ runId: 'same', mode: 'campaign', campaignLevel: 3, coinsEarned: 100 }));
    expect(second).toEqual(first);
    expect(snapshot(first)).toBe(before);
    expect(second.coins).toBe(first.coins);
    expect(second.stats).toEqual(first.stats);
    expect(second.best).toEqual(first.best);
    expect(second.campaign).toEqual(first.campaign);

    const fresh = recordRun(second, summary({ runId: 'new', coinsEarned: 2 }));
    expect(fresh.coins).toBe(first.coins + 2);
    expect(fresh.stats.runs).toBe(2);
    expect(fresh.stats.kills).toBe(6);
    expect(fresh.stats.crystals).toBe(24);
    expect(fresh.lastRunId).toBe('new');
  });

  it('идемпотентность сохраняется после reload (serialize → parse)', () => {
    const first = recordRun(
      createDefaultSave(),
      summary({ runId: 'reload-run', mode: 'treasure', score: 777, coinsEarned: 3 }),
    );
    const reloaded = parseSave(serializeSave(first));
    expect(reloaded).toEqual(first);
    const again = recordRun(
      reloaded,
      summary({ runId: 'reload-run', mode: 'treasure', score: 777, coinsEarned: 3 }),
    );
    expect(again).toEqual(reloaded);
    expect(again.coins).toBe(3);
    expect(again.stats.runs).toBe(1);
    expect(again.best.blitzScore).toBe(777);

    const nextRun = recordRun(
      again,
      summary({ runId: 'reload-run-2', mode: 'treasure', score: 10, coinsEarned: 0 }),
    );
    expect(nextRun.stats.runs).toBe(2);
    expect(nextRun.best.blitzScore).toBe(777);
  });

  it('некорректные/отрицательные значения безопасно клампятся, пустой runId игнорируется', () => {
    const input = createDefaultSave();
    const empty = recordRun(input, summary({ runId: '' }));
    expect(empty).toEqual(input);

    const negative = recordRun(
      input,
      summary({
        runId: 'neg',
        score: -50,
        mass: -100,
        kills: -4,
        bosses: -2,
        crystals: -1,
        campaignLevel: 99,
        coinsEarned: -10,
      }),
    );
    expect(negative.coins).toBe(0);
    expect(negative.stats.kills).toBe(0);
    expect(negative.stats.bosses).toBe(0);
    expect(negative.stats.maxLength).toBe(0);
    expect(negative.stats.crystals).toBe(0);
    expect(negative.stats.runs).toBe(1);

    const campaign = recordRun(
      input,
      summary({ runId: 'camp-high', mode: 'campaign', campaignLevel: 99 }),
    );
    expect(campaign.campaign.level).toBe(6);
    expect(campaign.best.campaignLevel).toBe(6);
  });
});

describe('creatorStats: сводка для вкладки Создателя', () => {
  it('считает открытые скины, монеты, статистику, рекорды и кампанию', () => {
    const base = recordRun(
      createDefaultSave(),
      summary({ runId: 'creator-1', mode: 'classic', mass: 640, coinsEarned: 5 }),
    );
    const rich: SaveData = { ...base, coins: 1000 };
    const unlocked = unlockSkin(rich, 'common-ember');
    expect(unlocked).not.toBeNull();
    if (unlocked === null) return;
    const stats = creatorStats(unlocked);
    expect(stats.coins).toBe(700);
    expect(stats.skinsUnlocked).toBe(3);
    expect(stats.skinsTotal).toBe(11);
    expect(stats.kills).toBe(3);
    expect(stats.maxLength).toBe(640);
    expect(stats.crystals).toBe(12);
    expect(stats.runs).toBe(1);
    expect(stats.best).toEqual({ classicMass: 640, blitzScore: 0, campaignLevel: 0 });
    expect(stats.campaign).toEqual({ level: 1, complete: false });
    expect(stats.best).not.toBe(unlocked.best);
    expect(stats.campaign).not.toBe(unlocked.campaign);
  });
});
