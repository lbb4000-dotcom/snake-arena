import { describe, expect, it } from 'vitest';
import { STORAGE_KEY, clearSave, hasLocalStorage, loadSave, persistSave } from '../../src/save/local-store';
import { serializeSave } from '../../src/save/storage';
import type { StorageLike } from '../../src/save/local-store';
import { createDefaultSave } from '../../src/save/defaults';

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe('localStorage-адаптер сохранений', () => {
  it('без localStorage чтение даёт дефолт, запись не падает', () => {
    expect(loadSave(null)).toEqual(createDefaultSave());
    expect(persistSave(createDefaultSave(), null)).toBe(false);
    expect(clearSave(null)).toBe(false);
  });

  it('в node-окружении window отсутствует и адаптер не падает', () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe('undefined');
    expect(hasLocalStorage()).toBeNull();
    expect(loadSave()).toEqual(createDefaultSave());
    expect(persistSave(createDefaultSave())).toBe(false);
  });

  it('запись и чтение по ключу snake-arena-save-v1', () => {
    const storage = memoryStorage();
    expect(STORAGE_KEY).toBe('snake-arena-save-v1');
    const save = createDefaultSave();
    save.coins = 777;
    save.selectedFood = 'fruits';
    expect(persistSave(save, storage)).toBe(true);
    expect(storage.data.get(STORAGE_KEY)).toBe(serializeSave(save));
    expect(loadSave(storage)).toEqual(save);
  });

  it('сохранение v1 из localStorage читается и мигрирует в v3', () => {
    const storage = memoryStorage();
    storage.data.set(
      STORAGE_KEY,
      JSON.stringify({ version: 1, coins: 321, selectedFood: 'neon', campaign: { level: 2, complete: false } }),
    );
    const loaded = loadSave(storage);
    expect(loaded.version).toBe(3);
    expect(loaded.coins).toBe(321);
    expect(loaded.selectedFood).toBe('neon');
    expect(loaded.campaign.level).toBe(2);
    expect(loaded.stats).toEqual({ kills: 0, bosses: 0, maxLength: 0, crystals: 0, runs: 0 });
    expect(loaded.lastRunId).toBe('');
    expect(loaded.trophies).toBe(0);
    expect(loaded.pilotLevel).toBe(1);
  });

  it('битые данные в хранилище дают дефолт', () => {
    const storage = memoryStorage();
    storage.data.set(STORAGE_KEY, '{not json');
    expect(loadSave(storage)).toEqual(createDefaultSave());
  });

  it('исключения хранилища (SecurityError) перехватываются', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(loadSave(broken)).toEqual(createDefaultSave());
    expect(persistSave(createDefaultSave(), broken)).toBe(false);
    expect(clearSave(broken)).toBe(false);
  });

  it('clearSave удаляет сохранение', () => {
    const storage = memoryStorage();
    persistSave(createDefaultSave(), storage);
    expect(storage.data.has(STORAGE_KEY)).toBe(true);
    expect(clearSave(storage)).toBe(true);
    expect(storage.data.has(STORAGE_KEY)).toBe(false);
    expect(loadSave(storage)).toEqual(createDefaultSave());
  });
});
