import { describe, expect, it } from 'vitest';
import { ScreenState } from '../../src/ui/pause-state';

describe('ScreenState: меню / игра / пауза и автопауза (этап 5Б)', () => {
  it('начальное состояние по умолчанию — меню; startPlaying запускает игру', () => {
    const state = new ScreenState();
    expect(state.current).toBe('menu');
    expect(state.inMenu).toBe(true);
    expect(state.playing).toBe(false);
    expect(state.paused).toBe(false);
    state.startPlaying();
    expect(state.current).toBe('playing');
    expect(state.playing).toBe(true);
  });

  it('пауза запрашивается только из игры, продолжить — только из паузы', () => {
    const state = new ScreenState('playing');
    expect(state.resume()).toBe(false);
    expect(state.requestPause()).toBe(true);
    expect(state.current).toBe('paused');
    expect(state.requestPause()).toBe(false);
    expect(state.resume()).toBe(true);
    expect(state.current).toBe('playing');

    const menu = new ScreenState('menu');
    expect(menu.requestPause()).toBe(false);
    expect(menu.current).toBe('menu');
  });

  it('автопауза по visibilitychange переводит игру в паузу один раз', () => {
    const state = new ScreenState('playing');
    expect(state.autoPause()).toBe(true);
    expect(state.paused).toBe(true);
    expect(state.autoPause()).toBe(false);

    const paused = new ScreenState('paused');
    expect(paused.autoPause()).toBe(false);
    const menu = new ScreenState('menu');
    expect(menu.autoPause()).toBe(false);
  });

  it('openMenu доступен из любого состояния и сбрасывает экран в меню', () => {
    const state = new ScreenState('paused');
    state.openMenu();
    expect(state.inMenu).toBe(true);
    state.setScreen('playing');
    expect(state.current).toBe('playing');
    state.setScreen('bogus' as never);
    expect(state.current).toBe('playing');
  });
});
