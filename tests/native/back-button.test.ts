import { describe, expect, it } from 'vitest';
import { resolveBackAction } from '../../src/native/back-button';
import type { BackState } from '../../src/native/back-button';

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