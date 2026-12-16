import { describe, expect, it } from 'vitest';
import {
  FAST_WIN_SECONDS,
  MAX_TROPHIES,
  PILOT_CHEST_EVERY,
  PILOT_COIN_BONUS_PER_LEVEL,
  PILOT_LEVEL_UP_COINS,
  PILOT_MAX_LEVEL,
  PILOT_XP_THRESHOLDS,
  STAR_CHEST_REWARDS,
  STAR_CHEST_THRESHOLDS,
  STAGE_COUNT,
  TOTAL_MAX_STARS,
  TROPHY_EARLY_DEATH_PENALTY,
  TROPHY_KING_REWARD,
  TROPHY_RANKS,
  TROPHY_ROAD_MILESTONES,
  TROPHY_TOP5_REWARD,
  XP_PER_BOSS,
  XP_PER_CRYSTAL,
  XP_PER_DISTANCE_PX,
  XP_PER_KILL,
  applyTrophyDelta,
  clampTrophies,
  isCampaignLevelUnlocked,
  nextTrophyRank,
  pilotChestsForLevels,
  pilotCoinMultiplier,
  pilotLevelForXp,
  pilotLevelUpCoins,
  pilotXpProgress,
  pilotXpThreshold,
  pilotXpToNext,
  rankForTrophies,
  rankIndexForTrophies,
  runXpFor,
  starsForCampaignResult,
  starChestAt,
  totalStars,
  trophyDeltaForRun,
  trophyRoadMilestoneAt,
} from '../../src/game/progression';

describe('Кубки и 7 званий', () => {
  it('шкала званий: 7 порогов и названий из спецификации', () => {
    expect(TROPHY_RANKS.map((rank) => rank.title)).toEqual([
      'Юный Пилот',
      'Следопыт',
      'Охотник',
      'Капитан',
      'Мастер Арены',
      'Командир Отряда',
      'Легенда Арены',
    ]);
    expect(TROPHY_RANKS.map((rank) => rank.minTrophies)).toEqual([
      0, 100, 250, 450, 700, 1000, 1500,
    ]);
  });

  it('rankForTrophies на границах и между ними', () => {
    expect(rankForTrophies(0).title).toBe('Юный Пилот');
    expect(rankForTrophies(99).title).toBe('Юный Пилот');
    expect(rankForTrophies(100).title).toBe('Следопыт');
    expect(rankForTrophies(249).title).toBe('Следопыт');
    expect(rankForTrophies(250).title).toBe('Охотник');
    expect(rankForTrophies(449).title).toBe('Охотник');
    expect(rankForTrophies(450).title).toBe('Капитан');
    expect(rankForTrophies(700).title).toBe('Мастер Арены');
    expect(rankForTrophies(1000).title).toBe('Командир Отряда');
    expect(rankForTrophies(1499).title).toBe('Командир Отряда');
    expect(rankForTrophies(1500).title).toBe('Легенда Арены');
    expect(rankForTrophies(1e12).title).toBe('Легенда Арены');
    expect(rankIndexForTrophies(-5)).toBe(0);
    expect(rankIndexForTrophies(Number.NaN)).toBe(0);
    expect(nextTrophyRank(0)?.title).toBe('Следопыт');
    expect(nextTrophyRank(100)?.title).toBe('Охотник');
    expect(nextTrophyRank(1500)).toBeNull();
    expect(nextTrophyRank(9999)).toBeNull();
  });

  it('дельта кубков: +5 Топ-5, +10 Король, −10 ранняя смерть, 0 в кампании', () => {
    expect(TROPHY_TOP5_REWARD).toBe(5);
    expect(TROPHY_KING_REWARD).toBe(10);
    expect(TROPHY_EARLY_DEATH_PENALTY).toBe(10);
    expect(
      trophyDeltaForRun({ mode: 'classic', timePlayed: 31, rank: 1, top5Reached: true, kingReached: true }),
    ).toBe(10);
    expect(
      trophyDeltaForRun({ mode: 'classic', timePlayed: 31, rank: 3, top5Reached: true }),
    ).toBe(5);
    expect(
      trophyDeltaForRun({ mode: 'treasure', timePlayed: 180, rank: 1, top5Reached: true, kingReached: true }),
    ).toBe(10);
    expect(
      trophyDeltaForRun({ mode: 'classic', timePlayed: 12, rank: 6 }),
    ).toBe(-10);
    expect(trophyDeltaForRun({ mode: 'classic', timePlayed: 12, rank: 0 })).toBe(-10);
    expect(trophyDeltaForRun({ mode: 'classic', timePlayed: 29.9, rank: 3 })).toBe(0);
    expect(trophyDeltaForRun({ mode: 'classic', timePlayed: 60, rank: 8 })).toBe(0);
    // Флаги без 30 секунд не дают награду.
    expect(
      trophyDeltaForRun({ mode: 'classic', timePlayed: 20, rank: 1, top5Reached: true, kingReached: true }),
    ).toBe(0);
    expect(
      trophyDeltaForRun({ mode: 'campaign', timePlayed: 60, rank: 1, top5Reached: true, kingReached: true }),
    ).toBe(0);
  });

  it('applyTrophyDelta не опускает ниже 0 и клампит', () => {
    expect(applyTrophyDelta(0, -10)).toBe(0);
    expect(applyTrophyDelta(5, -10)).toBe(0);
    expect(applyTrophyDelta(50, -10)).toBe(40);
    expect(applyTrophyDelta(10, 10)).toBe(20);
    expect(applyTrophyDelta(10, Number.NaN)).toBe(10);
    expect(clampTrophies(-100)).toBe(0);
    expect(clampTrophies(MAX_TROPHIES + 5)).toBe(MAX_TROPHIES);
    expect(clampTrophies(12.9)).toBe(12);
  });
});

describe('Уровень Пилота 1–50: XP, пороги, награды', () => {
  it('кривая 1→50: 50 уровней, растущие пороги, максимум на 50', () => {
    expect(PILOT_MAX_LEVEL).toBe(50);
    expect(PILOT_XP_THRESHOLDS).toHaveLength(50);
    expect(PILOT_XP_THRESHOLDS[0]).toBe(0);
    expect(pilotXpToNext(1)).toBe(100);
    expect(pilotXpToNext(2)).toBe(125);
    expect(pilotXpToNext(49)).toBe(100 + 25 * 48);
    expect(pilotXpToNext(50)).toBe(0);
    expect(pilotXpThreshold(1)).toBe(0);
    expect(pilotXpThreshold(2)).toBe(100);
    expect(pilotXpThreshold(3)).toBe(225);
    expect(pilotXpThreshold(5)).toBe(550);
    expect(pilotXpThreshold(50)).toBe(34300);
    expect(PILOT_XP_THRESHOLDS[49]).toBe(34300);
    for (let level = 2; level <= PILOT_MAX_LEVEL; level++) {
      expect(pilotXpThreshold(level)).toBeGreaterThan(pilotXpThreshold(level - 1));
    }
  });

  it('pilotLevelForXp на границах 1..50', () => {
    expect(pilotLevelForXp(0)).toBe(1);
    expect(pilotLevelForXp(99)).toBe(1);
    expect(pilotLevelForXp(100)).toBe(2);
    expect(pilotLevelForXp(224)).toBe(2);
    expect(pilotLevelForXp(225)).toBe(3);
    expect(pilotLevelForXp(549)).toBe(4);
    expect(pilotLevelForXp(550)).toBe(5);
    expect(pilotLevelForXp(34299)).toBe(49);
    expect(pilotLevelForXp(34300)).toBe(50);
    expect(pilotLevelForXp(1e12)).toBe(50);
    expect(pilotLevelForXp(-5)).toBe(1);
    expect(pilotLevelForXp(Number.NaN)).toBe(1);
  });

  it('+25 монет за уровень и +1% к монетам накопительно', () => {
    expect(PILOT_LEVEL_UP_COINS).toBe(25);
    expect(PILOT_COIN_BONUS_PER_LEVEL).toBe(0.01);
    expect(pilotLevelUpCoins(1, 1)).toBe(0);
    expect(pilotLevelUpCoins(1, 2)).toBe(25);
    expect(pilotLevelUpCoins(1, 10)).toBe(225);
    expect(pilotLevelUpCoins(5, 4)).toBe(0);
    expect(pilotCoinMultiplier(1)).toBe(1);
    expect(pilotCoinMultiplier(2)).toBeCloseTo(1.01, 9);
    expect(pilotCoinMultiplier(10)).toBeCloseTo(1.09, 9);
    expect(pilotCoinMultiplier(50)).toBeCloseTo(1.49, 9);
    expect(pilotCoinMultiplier(99)).toBeCloseTo(1.49, 9);
  });

  it('каждый 5-й уровень даёт Обычный сундук', () => {
    expect(PILOT_CHEST_EVERY).toBe(5);
    expect(pilotChestsForLevels(1, 4)).toBe(0);
    expect(pilotChestsForLevels(1, 5)).toBe(1);
    expect(pilotChestsForLevels(1, 10)).toBe(2);
    expect(pilotChestsForLevels(3, 11)).toBe(2);
    expect(pilotChestsForLevels(4, 6)).toBe(1);
    expect(pilotChestsForLevels(5, 5)).toBe(0);
    expect(pilotChestsForLevels(5, 15)).toBe(2);
    expect(pilotChestsForLevels(1, 50)).toBe(10);
  });

  it('pilotXpProgress: XP внутри уровня и порог следующего', () => {
    expect(pilotXpProgress(0)).toEqual({ level: 1, into: 0, need: 100 });
    expect(pilotXpProgress(130)).toEqual({ level: 2, into: 30, need: 125 });
    expect(pilotXpProgress(34300)).toEqual({ level: 50, into: 0, need: 0 });
  });

  it('XP за забег: кристаллы×2, убийства×8, боссы×40, 100 px = 1 XP', () => {
    expect(XP_PER_CRYSTAL).toBe(2);
    expect(XP_PER_KILL).toBe(8);
    expect(XP_PER_BOSS).toBe(40);
    expect(XP_PER_DISTANCE_PX).toBe(100);
    expect(runXpFor({ crystals: 10, kills: 2, bosses: 1, distance: 350 })).toBe(
      10 * 2 + 2 * 8 + 1 * 40 + 3,
    );
    expect(runXpFor({ crystals: 0, kills: 0, bosses: 0 })).toBe(0);
    expect(runXpFor({ crystals: -5, kills: -2, bosses: -1, distance: -100 })).toBe(0);
    expect(runXpFor({ crystals: 5.9, kills: 1, bosses: 0, distance: 99 })).toBe(10 + 8);
  });
});

describe('Кампания: 3 звезды, звёздные сундуки и Дорога Кубков', () => {
  it('звёзды: ★ пройден, ★★ ≥2 жизней, ★★★ 3 жизни или быстрая победа ≤90 с', () => {
    expect(FAST_WIN_SECONDS).toBe(90);
    expect(starsForCampaignResult(false, 3, 30)).toBe(0);
    expect(starsForCampaignResult(true, 1, 200)).toBe(1);
    expect(starsForCampaignResult(true, 2, 200)).toBe(2);
    expect(starsForCampaignResult(true, 3, 200)).toBe(3);
    expect(starsForCampaignResult(true, 3, 0)).toBe(3);
    expect(starsForCampaignResult(true, 1, 90)).toBe(3);
    expect(starsForCampaignResult(true, 1, 90.01)).toBe(1);
    expect(starsForCampaignResult(true, 2, 90)).toBe(3);
    expect(starsForCampaignResult(true, 0, 89.9)).toBe(3);
    expect(starsForCampaignResult(true, 0, 120)).toBe(1);
    expect(starsForCampaignResult(true, 1, Number.NaN)).toBe(1);
  });

  it('totalStars суммирует 6 уровней и ограничен 18', () => {
    expect(STAGE_COUNT).toBe(6);
    expect(TOTAL_MAX_STARS).toBe(18);
    expect(totalStars([0, 0, 0, 0, 0, 0])).toBe(0);
    expect(totalStars([3, 2, 1, 0, 0, 3])).toBe(9);
    expect(totalStars([3, 3, 3, 3, 3, 3])).toBe(18);
    expect(totalStars([9, 9, 9, 9, 9, 9])).toBe(18);
    expect(totalStars([-1, Number.NaN, 2])).toBe(2);
  });

  it('звёздные сундуки 6★/12★/16★ с наградами', () => {
    expect(STAR_CHEST_THRESHOLDS).toEqual([6, 12, 16]);
    expect(STAR_CHEST_REWARDS.map((def) => def.threshold)).toEqual([6, 12, 16]);
    expect(starChestAt(6)?.reward).toEqual({ coins: 150, xp: 100, commonChests: 1, goldenChests: 0 });
    expect(starChestAt(12)?.reward.goldenChests).toBe(1);
    expect(starChestAt(16)?.reward.coins).toBe(500);
    expect(starChestAt(7)).toBeNull();
  });

  it('Дорога Кубков на 100..1500: 6 порогов с наградами', () => {
    expect(TROPHY_ROAD_MILESTONES.map((m) => m.threshold)).toEqual([
      100, 250, 450, 700, 1000, 1500,
    ]);
    for (const milestone of TROPHY_ROAD_MILESTONES) {
      expect(milestone.reward.coins).toBeGreaterThan(0);
      expect(milestone.reward.xp).toBeGreaterThan(0);
      expect(trophyRoadMilestoneAt(milestone.threshold)).toEqual(milestone);
    }
    expect(trophyRoadMilestoneAt(123)).toBeNull();
  });

  it('открытие уровней Кампании: на чистом сохранении только Ур. 1', () => {
    expect(isCampaignLevelUnlocked(1, 1)).toBe(true);
    expect(isCampaignLevelUnlocked(1, 2)).toBe(false);
    expect(isCampaignLevelUnlocked(1, 6)).toBe(false);
    expect(isCampaignLevelUnlocked(3, 1)).toBe(true);
    expect(isCampaignLevelUnlocked(3, 3)).toBe(true);
    expect(isCampaignLevelUnlocked(3, 4)).toBe(false);
    expect(isCampaignLevelUnlocked(6, 6)).toBe(true);
    expect(isCampaignLevelUnlocked(0, 1)).toBe(true);
    expect(isCampaignLevelUnlocked(99, 6)).toBe(true);
    expect(isCampaignLevelUnlocked(6, 0)).toBe(false);
    expect(isCampaignLevelUnlocked(6, 7)).toBe(false);
    expect(isCampaignLevelUnlocked(6, 1.5)).toBe(false);
  });
});
