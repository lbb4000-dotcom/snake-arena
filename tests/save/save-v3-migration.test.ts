import { describe, expect, it } from 'vitest';
import {
  createDefaultSave,
  cloneSave,
  parseSave,
  serializeSave,
  setDebugHud,
  setShowFps,
  SAVE_VERSION,
} from '../../src/save';
import type { SaveData } from '../../src/save';

describe('Save v3: цепочка миграций, битые данные и глубокая копия', () => {
  it('v0 → v1 → v2 → v3: совместимые поля сохраняются, новые получают дефолты', () => {
    const parsed = parseSave(
      JSON.stringify({
        version: 0,
        coins: 777,
        unlockedSkins: ['common-emerald', 'rare-toxic'],
        selectedSkin: 'rare-toxic',
        selectedFood: 'neon',
        campaign: { level: 3, complete: false },
      }),
    );
    expect(parsed.version).toBe(3);
    expect(parsed.coins).toBe(777);
    expect(parsed.selectedSkin).toBe('rare-toxic');
    expect(parsed.selectedFood).toBe('neon');
    expect(parsed.campaign).toEqual({ level: 3, complete: false });
    expect(parsed.best).toEqual({ classicMass: 0, blitzScore: 0, campaignLevel: 0 });
    expect(parsed.trophies).toBe(0);
    expect(parsed.xp).toBe(0);
    expect(parsed.pilotLevel).toBe(1);
    expect(parsed.stageStars).toEqual([0, 0, 0, 0, 0, 0]);
    expect(parsed.claimedStarChests).toEqual([]);
    expect(parsed.claimedTrophyRewards).toEqual([]);
    expect(parsed.inventory).toEqual({ items: {} });
    expect(parsed.equipped).toEqual({ slots: {} });
    expect(parsed.chestPity).toBe(0);
    expect(parsed.unlockedCompanions).toEqual([]);
    expect(parsed.activeCompanion).toBe('');
    expect(parsed.debugHud).toBe(false);
    expect(parsed.medals).toEqual([]);
    expect(parsed.chests).toEqual({ common: 0, golden: 0 });
  });

  it('v2 с открытой кампанией мигрирует без потери прогресса и уровня', () => {
    const v2 = {
      version: 2,
      coins: 999,
      unlockedSkins: ['common-emerald', 'legend-artem', 'legend-gold'],
      selectedSkin: 'legend-gold',
      selectedFood: 'fruits',
      upgrades: { startLength: 5, speed: 4, magnet: 3, effects: 2 },
      best: { classicMass: 3200, blitzScore: 15400, campaignLevel: 6 },
      settings: {
        quality: 'ultra',
        mute: true,
        volume: 0.25,
        vibration: false,
        controlMode: 'follow',
        showFps: true,
      },
      campaign: { level: 6, complete: true },
      stats: { kills: 120, bosses: 6, maxLength: 3200, crystals: 900, runs: 60 },
      lastRunId: 'run-last',
      updatedAt: 1_766_222_000_000,
    };
    const parsed = parseSave(JSON.stringify(v2));
    expect(parsed.version).toBe(SAVE_VERSION);
    expect(parsed.coins).toBe(999);
    expect(parsed.unlockedSkins).toEqual(v2.unlockedSkins);
    expect(parsed.selectedSkin).toBe('legend-gold');
    expect(parsed.upgrades).toEqual(v2.upgrades);
    expect(parsed.best).toEqual(v2.best);
    expect(parsed.campaign).toEqual({ level: 6, complete: true });
    expect(parsed.stats).toEqual(v2.stats);
    expect(parsed.lastRunId).toBe('run-last');
    expect(parsed.settings.controlMode).toBe('follow');
    expect(parsed.debugHud).toBe(true);
    expect(parsed.settings.showFps).toBe(true);
    expect(parsed.updatedAt).toBe(v2.updatedAt);
    expect(parsed.pilotLevel).toBe(1);
    expect(parsed.stageStars).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('v3: debugHud — каноническое поле, settings.showFps синхронизируется', () => {
    const raw = JSON.stringify({
      version: 3,
      debugHud: true,
      settings: { quality: 'auto', mute: false, volume: 0.8, vibration: true, showFps: false },
    });
    const parsed = parseSave(raw);
    expect(parsed.debugHud).toBe(true);
    expect(parsed.settings.showFps).toBe(true);
    const fromLegacy = parseSave(
      JSON.stringify({ version: 2, settings: { debugHud: true } }),
    );
    expect(fromLegacy.debugHud).toBe(true);
    expect(fromLegacy.settings.showFps).toBe(true);
    const off = setDebugHud(parsed, false);
    expect(off.debugHud).toBe(false);
    expect(off.settings.showFps).toBe(false);
    const on = setShowFps(off, true);
    expect(on.debugHud).toBe(true);
    expect(on.settings.showFps).toBe(true);
    expect(parseSave(serializeSave(on)).debugHud).toBe(true);
  });

  it('битый JSON и обрезанные строки v2/v3 дают безопасные дефолты', () => {
    expect(parseSave('{"version":3,"coins":10')).toEqual(createDefaultSave());
    expect(parseSave('{"version":2,"unlockedSkins":["rare-violet"')).toEqual(createDefaultSave());
    expect(parseSave('null')).toEqual(createDefaultSave());
    expect(parseSave('true')).toEqual(createDefaultSave());
    expect(parseSave('{"version":5,"coins":1}')).toEqual(createDefaultSave());
  });

  it('некорректные stageStars/claimed/сундуки/инвентарь нормализуются', () => {
    const parsed = parseSave(
      JSON.stringify({
        version: 3,
        stageStars: [3, 1, 99, -5],
        claimedStarChests: [12, '6', 12, 18],
        claimedTrophyRewards: [1500, 100, 100, 999],
        inventory: { items: { 'nose-plasma-fangs': 2, '': 5, ['x'.repeat(60)]: 1, bad: -2, core: 1.9 } },
        equipped: { slots: { nose: 'nose-plasma-fangs', '': 'x', core: 42, tail: '' } },
        chestPity: -7,
        chests: { common: 2.9, golden: 'many' },
      }),
    );
    expect(parsed.stageStars).toEqual([3, 1, 3, 0, 0, 0]);
    expect(parsed.claimedStarChests).toEqual([12]);
    expect(parsed.claimedTrophyRewards).toEqual([100, 1500]);
    expect(parsed.inventory.items).toEqual({ 'nose-plasma-fangs': 2, core: 1 });
    expect(parsed.equipped.slots).toEqual({ nose: 'nose-plasma-fangs' });
    expect(parsed.chestPity).toBe(0);
    expect(parsed.chests).toEqual({ common: 2, golden: 0 });
  });

  it('cloneSave копирует все вложенные структуры v3 без общих ссылок', () => {
    const source: SaveData = {
      ...createDefaultSave(),
      stageStars: [3, 2, 1, 0, 0, 0],
      claimedStarChests: [6],
      claimedTrophyRewards: [100],
      inventory: { items: { core: 1 } },
      equipped: { slots: { core: 'core-greed' } },
      unlockedCompanions: ['spark-moth'],
      medals: ['first-blood'],
      chests: { common: 1, golden: 2 },
    };
    const copy = cloneSave(source);
    expect(copy).toEqual(source);
    expect(copy.stageStars).not.toBe(source.stageStars);
    expect(copy.claimedStarChests).not.toBe(source.claimedStarChests);
    expect(copy.claimedTrophyRewards).not.toBe(source.claimedTrophyRewards);
    expect(copy.inventory).not.toBe(source.inventory);
    expect(copy.inventory.items).not.toBe(source.inventory.items);
    expect(copy.equipped.slots).not.toBe(source.equipped.slots);
    expect(copy.unlockedCompanions).not.toBe(source.unlockedCompanions);
    expect(copy.medals).not.toBe(source.medals);
    expect(copy.chests).not.toBe(source.chests);
    copy.stageStars[0] = 0;
    copy.claimedStarChests.push(12);
    copy.inventory.items.core = 99;
    copy.unlockedCompanions.push('shell-turtle');
    copy.medals.push('top5');
    copy.chests.common = 0;
    expect(source.stageStars[0]).toBe(3);
    expect(source.claimedStarChests).toEqual([6]);
    expect(source.inventory.items.core).toBe(1);
    expect(source.unlockedCompanions).toEqual(['spark-moth']);
    expect(source.medals).toEqual(['first-blood']);
    expect(source.chests.common).toBe(1);
  });

  it('roundtrip v3 через serialize/parse стабилен для всех новых полей', () => {
    let save = createDefaultSave();
    save = { ...save, trophies: 1500, xp: 34300, pilotLevel: 50, stageStars: [3, 3, 3, 3, 3, 3] };
    save.claimedStarChests = [6, 12, 16];
    save.claimedTrophyRewards = [100, 250, 450, 700, 1000, 1500];
    save.inventory = { items: { a: 1, b: 2 } };
    save.equipped = { slots: { nose: 'a' } };
    save.chestPity = 4;
    save.unlockedCompanions = ['spark-moth', 'star-golem'];
    save.activeCompanion = 'star-golem';
    save.debugHud = true;
    save.settings.showFps = true;
    save.medals = ['first-blood', 'arena-legend'];
    save.chests = { common: 10, golden: 3 };
    const parsed = parseSave(serializeSave(save));
    expect(parsed).toEqual(save);
    expect(parseSave(serializeSave(parsed))).toEqual(parsed);
  });
});
