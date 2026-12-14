import { describe, expect, it } from 'vitest';
import {
  createDefaultSave,
  setMute,
  setQuality,
  setVibration,
  setVolume,
} from '../../src/save';
import type { QualitySetting, SaveData } from '../../src/save';

function snapshot(data: SaveData): string {
  return JSON.stringify(data);
}

describe('Настройки сохранения: чистые операции 4C2', () => {
  it('setMute меняет только mute и не мутирует вход', () => {
    const input = createDefaultSave();
    input.settings.volume = 0.55;
    const before = snapshot(input);
    const next = setMute(input, true);
    expect(next).not.toBe(input);
    expect(next.settings).not.toBe(input.settings);
    expect(next.settings.mute).toBe(true);
    expect(next.settings.volume).toBe(0.55);
    expect(snapshot(input)).toBe(before);
    expect(setMute(input, false).settings.mute).toBe(false);
  });

  it('setVolume клампит 0..1 и трактует NaN как 0', () => {
    const input = createDefaultSave();
    expect(setVolume(input, -3).settings.volume).toBe(0);
    expect(setVolume(input, 4).settings.volume).toBe(1);
    expect(setVolume(input, Number.NaN).settings.volume).toBe(0);
    expect(setVolume(input, 0.42).settings.volume).toBeCloseTo(0.42, 9);
    expect(input.settings.volume).toBeCloseTo(0.8, 9);
  });

  it('setVibration меняет переключатель без мутации', () => {
    const input = createDefaultSave();
    const next = setVibration(input, false);
    expect(next.settings.vibration).toBe(false);
    expect(input.settings.vibration).toBe(true);
    expect(setVibration(input, true).settings.vibration).toBe(true);
  });

  it('setQuality принимает auto/econom/ultra и игнорирует неизвестный пресет', () => {
    const input = createDefaultSave();
    expect(setQuality(input, 'econom').settings.quality).toBe('econom');
    expect(setQuality(input, 'ultra').settings.quality).toBe('ultra');
    expect(setQuality(input, 'auto').settings.quality).toBe('auto');
    const invalid = setQuality(input, 'potato' as QualitySetting);
    expect(invalid.settings.quality).toBe(input.settings.quality);
    expect(invalid).not.toBe(input);
    expect(input.settings.quality).toBe('auto');
  });

  it('остальные поля сохранения сохраняются без изменений', () => {
    const input: SaveData = {
      ...createDefaultSave(),
      coins: 1234,
      selectedFood: 'fruits',
      upgrades: { startLength: 0, speed: 3, magnet: 0, effects: 0 },
    };
    const next = setMute(setVolume(input, 0.3), true);
    expect(next.coins).toBe(1234);
    expect(next.selectedFood).toBe('fruits');
    expect(next.upgrades.speed).toBe(3);
    expect(next.unlockedSkins).not.toBe(input.unlockedSkins);
    expect(next.settings.volume).toBeCloseTo(0.3, 9);
    expect(next.settings.mute).toBe(true);
  });
});
