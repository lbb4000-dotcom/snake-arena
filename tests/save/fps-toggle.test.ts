import { describe, expect, it } from 'vitest';
import {
  createDefaultSave,
  parseSave,
  serializeSave,
  setShowFps,
} from '../../src/save';
import type { SaveData } from '../../src/save';

function snapshot(data: SaveData): string {
  return JSON.stringify(data);
}

describe('FPS-счётчик: настройка showFps (этап 7А)', () => {
  it('по умолчанию скрыт: showFps = false', () => {
    const save = createDefaultSave();
    expect(save.settings.showFps).toBe(false);
  });

  it('setShowFps персистентен, не мутирует вход и сохраняет остальные поля', () => {
    const input = createDefaultSave();
    input.coins = 777;
    input.settings.volume = 0.4;
    const before = snapshot(input);
    const on = setShowFps(input, true);
    expect(on).not.toBe(input);
    expect(on.settings).not.toBe(input.settings);
    expect(on.settings.showFps).toBe(true);
    expect(on.settings.volume).toBeCloseTo(0.4, 9);
    expect(on.coins).toBe(777);
    expect(snapshot(input)).toBe(before);
    const off = setShowFps(on, false);
    expect(off.settings.showFps).toBe(false);
    expect(setShowFps(input, true)).toEqual(setShowFps(input, true));
  });

  it('roundtrip serialize → parse сохраняет включённый счётчик', () => {
    const save = setShowFps(createDefaultSave(), true);
    const raw = serializeSave(save);
    expect(raw).toContain('"showFps":true');
    const parsed = parseSave(raw);
    expect(parsed.settings.showFps).toBe(true);
    expect(parseSave(serializeSave(parsed))).toEqual(parsed);
  });

  it('старые сохранения v1/v2 без showFps мигрируют со значением false', () => {
    const v1 = parseSave(JSON.stringify({ version: 1, coins: 5, settings: { quality: 'ultra' } }));
    expect(v1.settings.showFps).toBe(false);
    const v2 = parseSave(
      JSON.stringify({ version: 2, settings: { quality: 'auto', mute: false, volume: 0.5 } }),
    );
    expect(v2.settings.showFps).toBe(false);
    expect(v1.version).toBe(2);
  });

  it('явный showFps валиден, битый тип даёт false; совместимый debugHud читается', () => {
    expect(
      parseSave(JSON.stringify({ version: 2, settings: { showFps: true } })).settings.showFps,
    ).toBe(true);
    expect(
      parseSave(JSON.stringify({ version: 2, settings: { showFps: 'yes' } })).settings.showFps,
    ).toBe(false);
    expect(
      parseSave(JSON.stringify({ version: 2, settings: { debugHud: true } })).settings.showFps,
    ).toBe(true);
    expect(
      parseSave(JSON.stringify({ version: 2, settings: { showFps: false, debugHud: true } }))
        .settings.showFps,
    ).toBe(false);
  });
});
