import { describe, expect, it } from 'vitest';
import {
  createDefaultSave,
  parseSave,
  serializeSave,
  SAVE_VERSION,
  MAX_UPGRADE_LEVEL,
} from '../../src/save';
import { ARTEM_SKIN_ID, DEFAULT_SKIN_ID } from '../../src/game/skins';

describe('Сохранение: схема v3, нормализация и миграции', () => {
  it('дефолт версии 3: скины, апгрейды, рекорды, прогрессия 7Б и заготовки 7В', () => {
    const save = createDefaultSave();
    expect(save.version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBe(3);
    expect(save.coins).toBe(0);
    expect(save.unlockedSkins).toEqual([DEFAULT_SKIN_ID, ARTEM_SKIN_ID]);
    expect(save.selectedSkin).toBe(DEFAULT_SKIN_ID);
    expect(save.selectedFood).toBe('crystals');
    expect(save.upgrades).toEqual({ startLength: 0, speed: 0, magnet: 0, effects: 0 });
    expect(save.best).toEqual({ classicMass: 0, blitzScore: 0, campaignLevel: 0 });
    expect(save.settings).toEqual({
      quality: 'auto',
      mute: false,
      volume: 0.8,
      vibration: true,
      controlMode: 'joystick',
      showFps: false,
    });
    expect(save.campaign).toEqual({ level: 1, complete: false });
    expect(save.stats).toEqual({ kills: 0, bosses: 0, maxLength: 0, crystals: 0, runs: 0 });
    expect(save.lastRunId).toBe('');
    expect(save.updatedAt).toBe(0);
    expect(save.trophies).toBe(0);
    expect(save.xp).toBe(0);
    expect(save.pilotLevel).toBe(1);
    expect(save.stageStars).toEqual([0, 0, 0, 0, 0, 0]);
    expect(save.claimedStarChests).toEqual([]);
    expect(save.claimedTrophyRewards).toEqual([]);
    expect(save.inventory).toEqual({ items: {} });
    expect(save.equipped).toEqual({ slots: {} });
    expect(save.chestPity).toBe(0);
    expect(save.unlockedCompanions).toEqual([]);
    expect(save.activeCompanion).toBe('');
    expect(save.debugHud).toBe(false);
    expect(save.medals).toEqual([]);
    expect(save.chests).toEqual({ common: 0, golden: 0 });
  });

  it('roundtrip: serialize → parse сохраняет все поля v3', () => {
    const save = createDefaultSave();
    save.coins = 1234;
    save.unlockedSkins.push('rare-violet', 'epic-frost');
    save.selectedSkin = ARTEM_SKIN_ID;
    save.selectedFood = 'neon';
    save.upgrades = { startLength: 3, speed: 1, magnet: 5, effects: 2 };
    save.best = { classicMass: 1840.5, blitzScore: 12600, campaignLevel: 4 };
    save.settings = {
      quality: 'ultra',
      mute: true,
      volume: 0.35,
      vibration: false,
      controlMode: 'follow',
      showFps: true,
    };
    save.debugHud = true;
    save.campaign = { level: 4, complete: false };
    save.stats = { kills: 17, bosses: 3, maxLength: 960.5, crystals: 204, runs: 9 };
    save.lastRunId = 'run-abc-1';
    save.updatedAt = 1_766_000_000_000;
    save.trophies = 760;
    save.xp = 560;
    save.pilotLevel = 5;
    save.stageStars = [3, 2, 1, 0, 0, 3];
    save.claimedStarChests = [6];
    save.claimedTrophyRewards = [100, 250];
    save.inventory = { items: { 'nose-plasma-fangs': 2, 'core-greed': 1 } };
    save.equipped = { slots: { nose: 'nose-plasma-fangs' } };
    save.chestPity = 3;
    save.unlockedCompanions = ['spark-moth', 'shell-turtle'];
    save.activeCompanion = 'shell-turtle';
    save.medals = ['first-blood', 'top5'];
    save.chests = { common: 2, golden: 1 };

    const parsed = parseSave(serializeSave(save));
    expect(parsed).toEqual(save);
  });

  it('null, пустая строка и битый JSON дают дефолт', () => {
    expect(parseSave(null)).toEqual(createDefaultSave());
    expect(parseSave('')).toEqual(createDefaultSave());
    expect(parseSave('{broken')).toEqual(createDefaultSave());
    expect(parseSave('{"version":2,"coins":')).toEqual(createDefaultSave());
  });

  it('не-объект и неизвестная будущая версия дают дефолт', () => {
    expect(parseSave('[]')).toEqual(createDefaultSave());
    expect(parseSave('42')).toEqual(createDefaultSave());
    expect(parseSave('"save"')).toEqual(createDefaultSave());
    expect(parseSave(JSON.stringify({ version: 4, coins: 999 }))).toEqual(createDefaultSave());
    expect(parseSave(JSON.stringify({ version: '2', coins: 999 }))).toEqual(createDefaultSave());
    expect(parseSave(JSON.stringify({ version: '1', coins: 999 }))).toEqual(createDefaultSave());
  });

  it('неверные типы полей заменяются безопасными значениями', () => {
    const parsed = parseSave(
      JSON.stringify({
        version: 3,
        coins: '500',
        unlockedSkins: 'common-emerald',
        selectedSkin: 5,
        selectedFood: 'pizza',
        upgrades: 'max',
        best: 7,
        settings: { quality: 'cinema', mute: 'yes', volume: 'loud', vibration: 0, showFps: 'yes' },
        campaign: { level: 'six', complete: 'yes' },
        stats: { kills: 'many', bosses: null, maxLength: 'long', crystals: {}, runs: [] },
        lastRunId: 42,
        updatedAt: 'now',
        trophies: 'many',
        xp: 'lots',
        pilotLevel: 'ten',
        stageStars: 'none',
        claimedStarChests: 'all',
        claimedTrophyRewards: {},
        inventory: 'bag',
        equipped: 42,
        chestPity: 'pity',
        unlockedCompanions: 'all',
        activeCompanion: 7,
        debugHud: 'yes',
        medals: 'hero',
        chests: 'gold',
      }),
    );
    expect(parsed.coins).toBe(0);
    expect(parsed.unlockedSkins).toEqual([DEFAULT_SKIN_ID, ARTEM_SKIN_ID]);
    expect(parsed.selectedSkin).toBe(DEFAULT_SKIN_ID);
    expect(parsed.selectedFood).toBe('crystals');
    expect(parsed.upgrades).toEqual({ startLength: 0, speed: 0, magnet: 0, effects: 0 });
    expect(parsed.best).toEqual({ classicMass: 0, blitzScore: 0, campaignLevel: 0 });
    expect(parsed.settings).toEqual({
      quality: 'auto',
      mute: false,
      volume: 0.8,
      vibration: true,
      controlMode: 'joystick',
      showFps: false,
    });
    expect(parsed.campaign).toEqual({ level: 1, complete: false });
    expect(parsed.stats).toEqual({ kills: 0, bosses: 0, maxLength: 0, crystals: 0, runs: 0 });
    expect(parsed.lastRunId).toBe('');
    expect(parsed.updatedAt).toBe(0);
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

  it('числа клампятся: монеты, апгрейды, громкость, уровень кампании, статистика и прогрессия', () => {
    const parsed = parseSave(
      JSON.stringify({
        version: 3,
        coins: -50,
        upgrades: { startLength: 9, speed: -3, magnet: 2.7, effects: 99 },
        best: { classicMass: -1, blitzScore: -20, campaignLevel: 99 },
        settings: { volume: 4.2, quality: 'econom', mute: false, vibration: true },
        campaign: { level: 0, complete: true },
        stats: { kills: -5, bosses: 9e12, maxLength: -10, crystals: 12.9, runs: 3.8 },
        updatedAt: -100,
        trophies: -500,
        xp: 1e12,
        stageStars: [9, -2, 2.9, 3, 1, 'x'],
        chestPity: 99,
        claimedStarChests: [6, 6, 7, 12, 999],
        claimedTrophyRewards: [250, 100, 100, 123],
        activeCompanion: 'spark-moth',
        unlockedCompanions: ['spark-moth', 'unknown', 'spark-moth'],
        medals: ['first-blood', 'first-blood', '', 42],
        chests: { common: -3, golden: 4.9 },
      }),
    );
    expect(parsed.coins).toBe(0);
    expect(parsed.upgrades).toEqual({
      startLength: MAX_UPGRADE_LEVEL,
      speed: 0,
      magnet: 2,
      effects: MAX_UPGRADE_LEVEL,
    });
    expect(parsed.best).toEqual({ classicMass: 0, blitzScore: 0, campaignLevel: 6 });
    expect(parsed.settings.volume).toBe(1);
    expect(parsed.settings.quality).toBe('econom');
    expect(parsed.campaign).toEqual({ level: 1, complete: true });
    expect(parsed.stats).toEqual({
      kills: 0,
      bosses: 1_000_000_000,
      maxLength: 0,
      crystals: 12,
      runs: 3,
    });
    expect(parsed.updatedAt).toBe(0);
    expect(parsed.trophies).toBe(0);
    expect(parsed.xp).toBe(1_000_000_000);
    expect(parsed.pilotLevel).toBe(50);
    expect(parsed.stageStars).toEqual([3, 0, 2, 3, 1, 0]);
    expect(parsed.chestPity).toBe(4);
    expect(parsed.claimedStarChests).toEqual([6, 12]);
    expect(parsed.claimedTrophyRewards).toEqual([100, 250]);
    expect(parsed.unlockedCompanions).toEqual(['spark-moth']);
    expect(parsed.activeCompanion).toBe('spark-moth');
    expect(parsed.medals).toEqual(['first-blood']);
    expect(parsed.chests).toEqual({ common: 0, golden: 4 });

    const high = parseSave(JSON.stringify({ version: 3, coins: 9e12, settings: { volume: 2 } }));
    expect(high.coins).toBe(1_000_000_000);
    expect(high.settings.volume).toBe(1);
  });

  it('неизвестные скины и спутники отбрасываются, выбранный скин/спутник обязаны быть открыты', () => {
    const parsed = parseSave(
      JSON.stringify({
        version: 3,
        unlockedSkins: ['common-emerald', 'unknown-skin', 'rare-violet', 'rare-violet'],
        selectedSkin: 'unknown-skin',
        unlockedCompanions: ['unknown-companion', 'spark-moth'],
        activeCompanion: 'unknown-companion',
      }),
    );
    expect(parsed.unlockedSkins).toEqual([DEFAULT_SKIN_ID, ARTEM_SKIN_ID, 'rare-violet']);
    expect(parsed.selectedSkin).toBe(DEFAULT_SKIN_ID);
    expect(parsed.unlockedCompanions).toEqual(['spark-moth']);
    expect(parsed.activeCompanion).toBe('');

    const locked = parseSave(
      JSON.stringify({
        version: 3,
        unlockedSkins: ['common-emerald'],
        selectedSkin: 'vip-nebula',
        unlockedCompanions: ['spark-moth'],
        activeCompanion: 'shell-turtle',
      }),
    );
    expect(locked.selectedSkin).toBe(DEFAULT_SKIN_ID);
    expect(locked.activeCompanion).toBe('');
  });

  it('версия 0 мигрирует в 3 с сохранением совместимых полей', () => {
    const parsed = parseSave(
      JSON.stringify({
        version: 0,
        coins: 500,
        unlockedSkins: ['common-emerald', 'rare-violet'],
        selectedSkin: 'rare-violet',
        selectedFood: 'fruits',
      }),
    );
    expect(parsed.version).toBe(SAVE_VERSION);
    expect(parsed.coins).toBe(500);
    expect(parsed.unlockedSkins).toEqual([DEFAULT_SKIN_ID, ARTEM_SKIN_ID, 'rare-violet']);
    expect(parsed.selectedSkin).toBe('rare-violet');
    expect(parsed.selectedFood).toBe('fruits');
    expect(parsed.upgrades).toEqual({ startLength: 0, speed: 0, magnet: 0, effects: 0 });
    expect(parsed.campaign.level).toBe(1);
    expect(parsed.stats).toEqual({ kills: 0, bosses: 0, maxLength: 0, crystals: 0, runs: 0 });
    expect(parsed.lastRunId).toBe('');
    expect(parsed.trophies).toBe(0);
    expect(parsed.pilotLevel).toBe(1);
  });

  it('отсутствие version трактуется как миграция v0', () => {
    const parsed = parseSave(JSON.stringify({ coins: 42, selectedFood: 'neon' }));
    expect(parsed.version).toBe(SAVE_VERSION);
    expect(parsed.coins).toBe(42);
    expect(parsed.selectedFood).toBe('neon');
  });

  it('миграция v1 → 3 сохраняет прогресс и добавляет дефолты stats/lastRunId/7Б', () => {
    const v1 = {
      version: 1,
      coins: 2600,
      unlockedSkins: ['common-emerald', 'legend-artem', 'rare-violet', 'epic-frost'],
      selectedSkin: 'rare-violet',
      selectedFood: 'neon',
      upgrades: { startLength: 2, speed: 1, magnet: 0, effects: 3 },
      best: { classicMass: 1840, blitzScore: 12600, campaignLevel: 3 },
      settings: { quality: 'ultra', mute: true, volume: 0.4, vibration: false },
      campaign: { level: 4, complete: false },
      updatedAt: 1_766_000_000_000,
    };
    const parsed = parseSave(JSON.stringify(v1));
    expect(parsed.version).toBe(3);
    expect(parsed.coins).toBe(2600);
    expect(parsed.unlockedSkins).toEqual(v1.unlockedSkins);
    expect(parsed.selectedSkin).toBe('rare-violet');
    expect(parsed.selectedFood).toBe('neon');
    expect(parsed.upgrades).toEqual(v1.upgrades);
    expect(parsed.best).toEqual(v1.best);
    expect(parsed.settings).toEqual({ ...v1.settings, controlMode: 'joystick', showFps: false });
    expect(parsed.campaign).toEqual(v1.campaign);
    expect(parsed.updatedAt).toBe(v1.updatedAt);
    expect(parsed.stats).toEqual({ kills: 0, bosses: 0, maxLength: 0, crystals: 0, runs: 0 });
    expect(parsed.lastRunId).toBe('');
    expect(parsed.stageStars).toEqual([0, 0, 0, 0, 0, 0]);
    expect(parsed.unlockedCompanions).toEqual([]);
  });

  it('миграция v2 → 3 сохраняет монеты, скины, рекорды, кампанию и переносит showFps в debugHud', () => {
    const v2 = {
      version: 2,
      coins: 1500,
      unlockedSkins: ['common-emerald', 'legend-artem', 'epic-frost'],
      selectedSkin: 'epic-frost',
      selectedFood: 'crystals',
      upgrades: { startLength: 3, speed: 2, magnet: 1, effects: 4 },
      best: { classicMass: 2100, blitzScore: 9800, campaignLevel: 5 },
      settings: {
        quality: 'econom',
        mute: false,
        volume: 0.6,
        vibration: true,
        controlMode: 'follow',
        showFps: true,
      },
      campaign: { level: 5, complete: false },
      stats: { kills: 40, bosses: 4, maxLength: 2100, crystals: 320, runs: 22 },
      lastRunId: 'run-v2-9',
      updatedAt: 1_766_111_000_000,
    };
    const parsed = parseSave(JSON.stringify(v2));
    expect(parsed.version).toBe(3);
    expect(parsed.coins).toBe(1500);
    expect(parsed.unlockedSkins).toEqual(v2.unlockedSkins);
    expect(parsed.selectedSkin).toBe('epic-frost');
    expect(parsed.upgrades).toEqual(v2.upgrades);
    expect(parsed.best).toEqual(v2.best);
    expect(parsed.campaign).toEqual(v2.campaign);
    expect(parsed.stats).toEqual(v2.stats);
    expect(parsed.lastRunId).toBe('run-v2-9');
    expect(parsed.updatedAt).toBe(v2.updatedAt);
    expect(parsed.settings.quality).toBe('econom');
    expect(parsed.settings.controlMode).toBe('follow');
    expect(parsed.settings.showFps).toBe(true);
    expect(parsed.debugHud).toBe(true);
    expect(parsed.trophies).toBe(0);
    expect(parsed.xp).toBe(0);
    expect(parsed.pilotLevel).toBe(1);
    expect(parsed.stageStars).toEqual([0, 0, 0, 0, 0, 0]);
    expect(parsed.unlockedCompanions).toEqual([]);
    expect(parsed.activeCompanion).toBe('');
  });

  it('serializeSave всегда пишет version 3 и канонические поля', () => {
    const raw = serializeSave(createDefaultSave());
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(parsed.version).toBe(SAVE_VERSION);
    expect(raw.startsWith('{"version":3,"coins":')).toBe(true);
    expect(raw).toContain('"stats":{"kills":0');
    expect(raw).toContain('"lastRunId":""');
    expect(raw).toContain('"trophies":0');
    expect(raw).toContain('"debugHud":false');
    expect(parseSave(raw)).toEqual(createDefaultSave());
  });
});
