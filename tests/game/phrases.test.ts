import { describe, expect, it } from 'vitest';
import { Arena } from '../../src/core/arena';
import { Rng } from '../../src/core/rng';
import { Actor } from '../../src/game/actor';
import {
  BANNER_DURATION,
  CHEST_REWARD_SUBTITLES,
  EVENT_PHRASES,
  EventDirector,
  chestRewardSubtitleAt,
  eventPhraseAt,
} from '../../src/game/events';
import type { EventKind } from '../../src/game/events';
import {
  CAMPAIGN_BANNER_DURATION,
  CAMPAIGN_COMPLETE_SUBTITLES,
  CAMPAIGN_DEFEAT_SUBTITLES,
  CAMPAIGN_SIREN_SUBTITLES,
  CAMPAIGN_SIREN_TITLE,
  CAMPAIGN_VICTORY_SUBTITLES,
  CAMPAIGN_VICTORY_TITLE,
  Campaign,
  campaignPhraseAt,
} from '../../src/game/campaign';
import { LootPool } from '../../src/game/loot';

const EVENT_KINDS: readonly EventKind[] = ['meteor', 'chest', 'bounty', 'frenzy', 'compression'];

describe('Живые фразы событий: ротация и длительность 3.5 с', () => {
  it('на каждое событие 3–4 разные непустые фразы', () => {
    expect(BANNER_DURATION).toBeCloseTo(3.5, 9);
    for (const kind of EVENT_KINDS) {
      const phrases = EVENT_PHRASES[kind];
      expect(phrases.length).toBeGreaterThanOrEqual(3);
      expect(phrases.length).toBeLessThanOrEqual(4);
      const titles = new Set<string>();
      const subtitles = new Set<string>();
      for (const phrase of phrases) {
        expect(phrase.title.length).toBeGreaterThan(0);
        expect(phrase.subtitle.length).toBeGreaterThan(0);
        titles.add(phrase.title);
        subtitles.add(phrase.subtitle);
      }
      expect(titles.size).toBe(phrases.length);
      expect(subtitles.size).toBe(phrases.length);
    }
  });

  it('eventPhraseAt детерминирован и циклически перебирает фразы', () => {
    for (const kind of EVENT_KINDS) {
      const phrases = EVENT_PHRASES[kind];
      for (let i = 0; i < phrases.length * 2; i++) {
        const phrase = eventPhraseAt(kind, i);
        expect(phrase).toBe(phrases[i % phrases.length]);
      }
      expect(eventPhraseAt(kind, -1)).toBe(phrases[0]);
      expect(eventPhraseAt(kind, Number.NaN)).toBe(phrases[0]);
      expect(eventPhraseAt(kind, 1000)).toBe(phrases[1000 % phrases.length]);
    }
  });

  it('подписи награды сундука: 3 разные фразы, выбор циклический', () => {
    expect(CHEST_REWARD_SUBTITLES).toHaveLength(3);
    expect(new Set(CHEST_REWARD_SUBTITLES).size).toBe(3);
    for (let i = 0; i < 6; i++) {
      expect(chestRewardSubtitleAt(i)).toBe(CHEST_REWARD_SUBTITLES[i % 3]);
    }
    expect(chestRewardSubtitleAt(Number.NaN)).toBe(CHEST_REWARD_SUBTITLES[0]);
  });

  it('EventDirector ротирует фразы разных запусков и держит баннер 3.5 с', () => {
    const rng = new Rng(501);
    const arena = new Arena(2800);
    const loot = new LootPool('crystals', 900);
    const player = new Actor({ id: 0, isPlayer: true, x: 0, y: 0, angle: 0 });
    const director = new EventDirector(rng, arena, [player], player, loot, 'classic');

    const titles: string[] = [];
    const subtitles: string[] = [];
    const phrases = EVENT_PHRASES.meteor;
    for (let run = 0; run < phrases.length + 1; run++) {
      director.startEvent('meteor', 10 + run * 100);
      titles.push(director.bannerTitle);
      subtitles.push(director.bannerSubtitle);
      expect(director.bannerTimer).toBeCloseTo(BANNER_DURATION, 9);
      expect(director.bannerKind).toBe('meteor');
    }
    for (let i = 0; i < phrases.length; i++) {
      expect(titles[i]).toBe(phrases[i]?.title);
      expect(subtitles[i]).toBe(phrases[i]?.subtitle);
    }
    expect(new Set(titles.slice(0, phrases.length)).size).toBe(phrases.length);
    expect(titles[phrases.length]).toBe(titles[0]);

    // Баннер гаснет через 3.5 с, событие продолжает жить.
    const fresh = new EventDirector(new Rng(502), arena, [player], player, loot, 'classic');
    fresh.startEvent('frenzy', 0);
    fresh.step(3.4, 3.4);
    expect(fresh.bannerTimer).toBeGreaterThan(0);
    expect(fresh.bannerTitle.length).toBeGreaterThan(0);
    fresh.step(0.2, 3.6);
    expect(fresh.bannerTimer).toBe(0);
    expect(fresh.bannerTitle).toBe('');
    expect(fresh.bannerKind).toBeNull();
  });
});

describe('Живые фразы Кампании: ротация баннеров сирены/победы/поражения/финала', () => {
  it('для каждого баннера кампании 3–4 разные фразы, длительность 3.5 с', () => {
    expect(CAMPAIGN_BANNER_DURATION).toBeCloseTo(3.5, 9);
    for (const list of [
      CAMPAIGN_SIREN_SUBTITLES,
      CAMPAIGN_VICTORY_SUBTITLES,
      CAMPAIGN_DEFEAT_SUBTITLES,
      CAMPAIGN_COMPLETE_SUBTITLES,
    ]) {
      expect(list.length).toBeGreaterThanOrEqual(3);
      expect(list.length).toBeLessThanOrEqual(4);
      expect(new Set(list).size).toBe(list.length);
      for (const line of list) expect(line.length).toBeGreaterThan(0);
    }
    for (let i = 0; i < 10; i++) {
      expect(campaignPhraseAt(CAMPAIGN_SIREN_SUBTITLES, i)).toBe(
        CAMPAIGN_SIREN_SUBTITLES[i % CAMPAIGN_SIREN_SUBTITLES.length],
      );
    }
    expect(campaignPhraseAt([], 0)).toBe('');
  });

  it('Campaign перебирает фразы по кругу при последовательных событиях', () => {
    const campaign = new Campaign(1);
    campaign.beginSiren();
    expect(campaign.bannerTitle).toBe(CAMPAIGN_SIREN_TITLE);
    expect(campaign.bannerSubtitle).toBe(CAMPAIGN_SIREN_SUBTITLES[0]);
    expect(campaign.bannerTimer).toBeCloseTo(CAMPAIGN_BANNER_DURATION, 9);

    campaign.beginBoss();
    campaign.beginVictory();
    expect(campaign.bannerTitle).toBe(CAMPAIGN_VICTORY_TITLE);
    expect(campaign.bannerSubtitle).toBe(CAMPAIGN_VICTORY_SUBTITLES[1]);
    expect(campaign.bannerTimer).toBeCloseTo(CAMPAIGN_BANNER_DURATION, 9);

    campaign.beginBoss();
    campaign.loseLife();
    campaign.loseLife();
    campaign.loseLife();
    expect(campaign.phase).toBe('defeat');
    expect(campaign.bannerSubtitle).toBe(CAMPAIGN_DEFEAT_SUBTITLES[2]);

    campaign.beginComplete();
    expect(campaign.bannerSubtitle).toBe(CAMPAIGN_COMPLETE_SUBTITLES[3]);
    expect(campaign.bannerTimer).toBeCloseTo(CAMPAIGN_BANNER_DURATION, 9);
  });
});
