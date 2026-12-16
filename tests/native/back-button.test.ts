import { describe, expect, it } from 'vitest';
import {
  hasRunResults,
  resolveBackAction,
  resolveBackScreen,
} from '../../src/native/back-button';
import type { BackState, BackWorldState } from '../../src/native/back-button';

function state(partial: Partial<BackState>): BackState {
  return {
    screen: 'menu',
    menuOpen: true,
    menuTab: 'game',
    overlayOpen: false,
    ...partial,
  };
}

describe('resolveBackAction: маппинг кнопки «Назад» (этап 6А)', () => {
  it('открытый оверлей всегда закрывается', () => {
    expect(resolveBackAction(state({ screen: 'playing', overlayOpen: true }))).toBe('closeOverlay');
    expect(resolveBackAction(state({ screen: 'paused', overlayOpen: true }))).toBe('closeOverlay');
    expect(resolveBackAction(state({ screen: 'menu', menuTab: 'garage', overlayOpen: true }))).toBe('closeOverlay');
  });

  it('в игре без оверлеев → пауза', () => {
    expect(resolveBackAction(state({ screen: 'playing' }))).toBe('pause');
  });

  it('в паузе/результатах → главное меню', () => {
    expect(resolveBackAction(state({ screen: 'paused' }))).toBe('showMenu');
    expect(resolveBackAction(state({ screen: 'results' }))).toBe('showMenu');
  });

  it('в меню на не-«Игра» вкладке → вернуться на «Игра»', () => {
    expect(resolveBackAction(state({ screen: 'menu', menuTab: 'garage' }))).toBe('gameTab');
    expect(resolveBackAction(state({ screen: 'menu', menuTab: 'settings' }))).toBe('gameTab');
    expect(resolveBackAction(state({ screen: 'menu', menuTab: 'creator' }))).toBe('gameTab');
  });

  it('в меню на корневой вкладке «Игра» без оверлеев → выход/сворачивание', () => {
    expect(resolveBackAction(state({ screen: 'menu', menuTab: 'game', menuOpen: true }))).toBe('exit');
  });

  it('главное меню не открыто на «Игре» → выход', () => {
    expect(resolveBackAction(state({ screen: 'menu', menuOpen: false, menuTab: 'game' }))).toBe('exit');
  });
});

describe('resolveBackScreen / hasRunResults: результаты Blitz и кампании (B-1)', () => {
  function world(partial: Partial<BackWorldState>): BackWorldState {
    return { mode: 'classic', finished: false, campaignPhase: 'collect', ...partial };
  }

  it('resolveBackScreen превращает playing+результаты в results, не трогая другие экраны', () => {
    expect(resolveBackScreen('playing', true)).toBe('results');
    expect(resolveBackScreen('playing', false)).toBe('playing');
    expect(resolveBackScreen('paused', true)).toBe('paused');
    expect(resolveBackScreen('menu', true)).toBe('menu');
    expect(resolveBackScreen('results', true)).toBe('results');
  });

  it('resolveBackAction: results из playing даёт showMenu, а не pause', () => {
    const results = state({ screen: resolveBackScreen('playing', true) });
    expect(resolveBackAction(results)).toBe('showMenu');
  });

  it('hasRunResults: treasure только при finished, classic — никогда', () => {
    expect(hasRunResults(world({ mode: 'treasure', finished: true }))).toBe(true);
    expect(hasRunResults(world({ mode: 'treasure', finished: false }))).toBe(false);
    expect(hasRunResults(world({ mode: 'classic', finished: true }))).toBe(false);
  });

  it('hasRunResults: кампания только в victory/defeat/complete', () => {
    for (const phase of ['victory', 'defeat', 'complete']) {
      expect(hasRunResults(world({ mode: 'campaign', campaignPhase: phase }))).toBe(true);
    }
    for (const phase of ['collect', 'siren', 'boss']) {
      expect(hasRunResults(world({ mode: 'campaign', campaignPhase: phase }))).toBe(false);
    }
  });

  it('экран поражения Кампании: Back ведёт в меню, а не в паузу', () => {
    const defeatWorld = world({ mode: 'campaign', campaignPhase: 'defeat' });
    expect(hasRunResults(defeatWorld)).toBe(true);
    const screen = resolveBackScreen('playing', hasRunResults(defeatWorld));
    expect(screen).toBe('results');
    expect(resolveBackAction(state({ screen }))).toBe('showMenu');
  });
});