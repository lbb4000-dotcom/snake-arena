import { describe, expect, it } from 'vitest';
import {
  createDefaultSave,
  parseSave,
  serializeSave,
  setControlMode,
  setMute,
  setQuality,
  setVibration,
  setVolume,
} from '../../src/save';
import type { ControlMode, QualitySetting, SaveData } from '../../src/save';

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

describe('controlMode: дефолт, миграция и клампы (этап 5Б)', () => {
  it('по умолчанию controlMode = joystick и возвращается в дефолтном сохранении', () => {
    const input = createDefaultSave();
    expect(input.settings.controlMode).toBe('joystick');
    expect(setControlMode(input, 'follow').settings.controlMode).toBe('follow');
    expect(input.settings.controlMode).toBe('joystick');
    expect(setControlMode(input, 'follow')).not.toBe(input);
  });

  it('setControlMode не мутирует вход и игнорирует неизвестный режим', () => {
    const input = createDefaultSave();
    const before = snapshot(input);
    const next = setControlMode(input, 'follow');
    expect(next.settings.controlMode).toBe('follow');
    expect(next.settings.volume).toBe(input.settings.volume);
    expect(snapshot(input)).toBe(before);
    const invalid = setControlMode(next, 'gyro' as ControlMode);
    expect(invalid.settings.controlMode).toBe('follow');
    expect(invalid).not.toBe(next);
    expect(setControlMode(input, 'joystick').settings.controlMode).toBe('joystick');
  });

  it('parseSave мигрирует v1/v2 без controlMode в joystick, валидный сохраняет, битый клампит', () => {
    const migratedV1 = parseSave(
      JSON.stringify({ version: 1, coins: 10, settings: { quality: 'ultra', mute: true } }),
    );
    expect(migratedV1.settings.controlMode).toBe('joystick');
    expect(migratedV1.settings.quality).toBe('ultra');

    const migratedV2 = parseSave(
      JSON.stringify({ version: 2, settings: { quality: 'auto', mute: false, volume: 0.5, vibration: true } }),
    );
    expect(migratedV2.settings.controlMode).toBe('joystick');
    expect(migratedV2.settings.volume).toBe(0.5);

    const follow = parseSave(
      JSON.stringify({ version: 2, settings: { controlMode: 'follow', volume: 0.7 } }),
    );
    expect(follow.settings.controlMode).toBe('follow');

    const broken = parseSave(
      JSON.stringify({ version: 2, settings: { controlMode: 'gyro', volume: 'loud' } }),
    );
    expect(broken.settings.controlMode).toBe('joystick');
    expect(broken.settings.volume).toBe(0.8);

    const roundtrip = parseSave(serializeSave(setControlMode(createDefaultSave(), 'follow')));
    expect(roundtrip.settings.controlMode).toBe('follow');
  });
});
