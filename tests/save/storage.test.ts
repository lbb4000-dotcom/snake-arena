import { describe, expect, it } from 'vitest';
import {
  createDefaultSave,
  parseSave,
  serializeSave,
  SAVE_VERSION,
  MAX_UPGRADE_LEVEL,
} from '../../src/save';
import { ARTEM_SKIN_ID, DEFAULT_SKIN_ID } from '../../src/game/skins';

describe('Сохранение: схема v2, нормализация и миграции', () => {
  it('дефолт версии 2: два открытых скина, нулевые апгрейды, рекорды и статистика', () => {
    const save = createDefaultSave();
    expect(save.version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBe(2);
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
  });

  it('roundtrip: serialize → parse сохраняет все поля v2', () => {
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
    save.campaign = { level: 4, complete: false };
    save.stats = { kills: 17, bosses: 3, maxLength: 960.5, crystals: 204, runs: 9 };
    save.lastRunId = 'run-abc-1';
    save.updatedAt = 1_766_000_000_000;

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
    expect(parseSave(JSON.stringify({ version: 3, coins: 999 }))).toEqual(createDefaultSave());
    expect(parseSave(JSON.stringify({ version: '2', coins: 999 }))).toEqual(createDefaultSave());
    expect(parseSave(JSON.stringify({ version: '1', coins: 999 }))).toEqual(createDefaultSave());
  });

  it('неверные типы полей заменяются безопасными значениями', () => {
    const parsed = parseSave(
      JSON.stringify({
        version: 2,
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
  });

  it('числа клампятся: монеты, апгрейды, громкость, уровень кампании и статистика', () => {
    const parsed = parseSave(
      JSON.stringify({
        version: 2,
        coins: -50,
        upgrades: { startLength: 9, speed: -3, magnet: 2.7, effects: 99 },
        best: { classicMass: -1, blitzScore: -20, campaignLevel: 99 },
        settings: { volume: 4.2, quality: 'econom', mute: false, vibration: true },
        campaign: { level: 0, complete: true },
        stats: { kills: -5, bosses: 9e12, maxLength: -10, crystals: 12.9, runs: 3.8 },
        updatedAt: -100,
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

    const high = parseSave(JSON.stringify({ version: 2, coins: 9e12, settings: { volume: 2 } }));
    expect(high.coins).toBe(1_000_000_000);
    expect(high.settings.volume).toBe(1);
  });

  it('неизвестные скины отбрасываются, выбранный скин обязан быть открыт', () => {
    const parsed = parseSave(
      JSON.stringify({
        version: 2,
        unlockedSkins: ['common-emerald', 'unknown-skin', 'rare-violet', 'rare-violet'],
        selectedSkin: 'unknown-skin',
      }),
    );
    expect(parsed.unlockedSkins).toEqual([DEFAULT_SKIN_ID, ARTEM_SKIN_ID, 'rare-violet']);
    expect(parsed.selectedSkin).toBe(DEFAULT_SKIN_ID);

    const locked = parseSave(
      JSON.stringify({
        version: 2,
        unlockedSkins: ['common-emerald'],
        selectedSkin: 'vip-nebula',
      }),
    );
    expect(locked.selectedSkin).toBe(DEFAULT_SKIN_ID);
  });

  it('версия 0 мигрирует в 2 с сохранением совместимых полей', () => {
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
  });

  it('отсутствие version трактуется как миграция v0', () => {
    const parsed = parseSave(JSON.stringify({ coins: 42, selectedFood: 'neon' }));
    expect(parsed.version).toBe(SAVE_VERSION);
    expect(parsed.coins).toBe(42);
    expect(parsed.selectedFood).toBe('neon');
  });

  it('миграция v1 → v2 сохраняет прогресс и добавляет дефолты stats/lastRunId', () => {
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
    expect(parsed.version).toBe(2);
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
  });

  it('serializeSave всегда пишет version 2 и канонические поля', () => {
    const raw = serializeSave(createDefaultSave());
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(parsed.version).toBe(SAVE_VERSION);
    expect(raw.startsWith('{"version":2,"coins":')).toBe(true);
    expect(raw).toContain('"stats":{"kills":0');
    expect(raw).toContain('"lastRunId":""');
    expect(parseSave(raw)).toEqual(createDefaultSave());
  });
});
