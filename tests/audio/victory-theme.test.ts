import { describe, expect, it } from 'vitest';
import { SOUND_KINDS, campaignVictorySound } from '../../src/audio/synth';

describe('Победы Кампании: обычная тема victory vs финальная fanfare', () => {
  it('уровни 1..5 играют victory, финальная тема — только после 6-го', () => {
    for (let level = 1; level <= 5; level++) {
      expect(campaignVictorySound(level)).toBe('victory');
    }
    expect(campaignVictorySound(6)).toBe('fanfare');
    expect(campaignVictorySound(7)).toBe('fanfare');
    expect(campaignVictorySound(0)).toBe('victory');
    expect(campaignVictorySound(-3)).toBe('victory');
    expect(campaignVictorySound(Number.NaN)).toBe('victory');
  });

  it('оба звука зарегистрированы в SOUND_KINDS', () => {
    expect(SOUND_KINDS).toContain('victory');
    expect(SOUND_KINDS).toContain('fanfare');
    expect(new Set(SOUND_KINDS).size).toBe(SOUND_KINDS.length);
  });
});
