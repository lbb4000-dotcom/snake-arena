import { describe, expect, it } from 'vitest';
import {
  armorSegmentCount,
  formatArmor,
  formatBossPhase,
  formatCampaignPhase,
  formatLives,
  formatMassProgress,
  formatMode,
  formatScore,
  formatTimer,
  strengthRelation,
  strengthValue,
} from '../../src/render/hud-format';

describe('HUD: форматирование', () => {
  it('таймер блица M:SS и безопасные значения', () => {
    expect(formatTimer(0)).toBe('0:00');
    expect(formatTimer(59.9)).toBe('0:59');
    expect(formatTimer(60)).toBe('1:00');
    expect(formatTimer(125)).toBe('2:05');
    expect(formatTimer(180)).toBe('3:00');
    expect(formatTimer(-5)).toBe('0:00');
    expect(formatTimer(Number.NaN)).toBe('0:00');
  });

  it('броня и число сегментов клампятся', () => {
    expect(formatArmor(3, 5)).toBe('Броня 3/5');
    expect(formatArmor(7, 5)).toBe('Броня 5/5');
    expect(formatArmor(-1, 3)).toBe('Броня 0/3');
    expect(formatArmor(2, 0)).toBe('Броня —');
    expect(formatArmor(Number.NaN, 4)).toBe('Броня 0/4');
    expect(armorSegmentCount(3, 5)).toBe(3);
    expect(armorSegmentCount(9, 5)).toBe(5);
    expect(armorSegmentCount(2, 0)).toBe(0);
  });

  it('жизни, масса и очки', () => {
    expect(formatLives(3)).toBe('Жизни 3/3');
    expect(formatLives(1)).toBe('Жизни 1/3');
    expect(formatLives(0)).toBe('Жизни 0/3');
    expect(formatLives(5)).toBe('Жизни 3/3');
    expect(formatLives(Number.NaN)).toBe('Жизни 0/3');
    expect(formatMassProgress(0)).toBe('Масса 0%');
    expect(formatMassProgress(0.456)).toBe('Масса 46%');
    expect(formatMassProgress(1.4)).toBe('Масса 100%');
    expect(formatMassProgress(Number.NaN)).toBe('Масса 0%');
    expect(formatScore(1234.7)).toBe('Очки 1235');
    expect(formatScore(Number.NaN)).toBe('Очки 0');
  });


  it('число силы у головы и сравнение с игроком', () => {
    expect(strengthValue(339.6)).toBe(340);
    expect(strengthValue(-5)).toBe(0);
    expect(strengthValue(Number.NaN)).toBe(0);
    expect(strengthRelation(400, 300, false)).toBe('stronger');
    expect(strengthRelation(200, 300, false)).toBe('weaker');
    expect(strengthRelation(300, 300, false)).toBe('equal');
    expect(strengthRelation(400, 300, true)).toBe('player');
  });

  it('режимы, фазы кампании и фаза босса', () => {
    expect(formatMode('classic')).toBe('Бесконечная арена');
    expect(formatMode('treasure')).toBe('Охота за сокровищами');
    expect(formatMode('campaign')).toBe('Кампания');
    expect(formatCampaignPhase('collect')).toBe('Сбор массы');
    expect(formatCampaignPhase('siren')).toBe('Сирена');
    expect(formatCampaignPhase('boss')).toBe('Бой с боссом');
    expect(formatCampaignPhase('defeat')).toBe('Поражение');
    expect(formatBossPhase(2)).toBe('Фаза 2');
    expect(formatBossPhase(0)).toBe('Фаза —');
  });
});
