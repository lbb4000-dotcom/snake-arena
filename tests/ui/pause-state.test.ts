import { describe, expect, it } from 'vitest';
import {
  ScreenState,
  isModalOpen,
  resolvePauseKeyAction,
  shouldAutoPauseOnHidden,
} from '../../src/ui/pause-state';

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

describe('Защита модалок: экран поражения Кампании как результаты (7А)', () => {
  const resultsOnly = { resultsOpen: true, defeatOpen: false };
  const defeatOnly = { resultsOpen: false, defeatOpen: true };
  const noModal = { resultsOpen: false, defeatOpen: false };

  it('isModalOpen учитывает и итоги Blitz, и поражение Кампании', () => {
    expect(isModalOpen(resultsOnly)).toBe(true);
    expect(isModalOpen(defeatOnly)).toBe(true);
    expect(isModalOpen(noModal)).toBe(false);
  });

  it('Esc/P не открывают паузу поверх поражения и результатов', () => {
    for (const modal of [resultsOnly, defeatOnly]) {
      expect(
        resolvePauseKeyAction({
          screen: 'playing',
          modal,
          garageOpen: false,
          settingsOpen: false,
        }),
      ).toBeNull();
    }
    expect(
      resolvePauseKeyAction({
        screen: 'playing',
        modal: noModal,
        garageOpen: false,
        settingsOpen: false,
      }),
    ).toBe('pause');
  });

  it('Esc/P в паузе по-прежнему дают «Продолжить», а в гараже/настройках игнорируются', () => {
    expect(
      resolvePauseKeyAction({
        screen: 'paused',
        modal: noModal,
        garageOpen: false,
        settingsOpen: false,
      }),
    ).toBe('resume');
    expect(
      resolvePauseKeyAction({
        screen: 'playing',
        modal: noModal,
        garageOpen: true,
        settingsOpen: false,
      }),
    ).toBeNull();
    expect(
      resolvePauseKeyAction({
        screen: 'playing',
        modal: noModal,
        garageOpen: false,
        settingsOpen: true,
      }),
    ).toBeNull();
  });

  it('автопауза по скрытию вкладки не срабатывает поверх поражения/результатов', () => {
    for (const modal of [resultsOnly, defeatOnly]) {
      expect(
        shouldAutoPauseOnHidden({ screen: 'playing', modal, frozen: false, showcase: false }),
      ).toBe(false);
    }
    expect(
      shouldAutoPauseOnHidden({ screen: 'playing', modal: noModal, frozen: false, showcase: false }),
    ).toBe(true);
    expect(
      shouldAutoPauseOnHidden({ screen: 'playing', modal: noModal, frozen: true, showcase: false }),
    ).toBe(false);
    expect(
      shouldAutoPauseOnHidden({ screen: 'menu', modal: noModal, frozen: false, showcase: false }),
    ).toBe(false);
  });

  it('экран открытия сундука (chestRevealOpen) — модальный слой: блокирует паузу/автопаузу', () => {
    const chestModal = { resultsOpen: false, defeatOpen: false, chestRevealOpen: true };
    expect(isModalOpen(chestModal)).toBe(true);
    expect(isModalOpen({ resultsOpen: false, defeatOpen: false, chestRevealOpen: false })).toBe(false);
    expect(
      resolvePauseKeyAction({
        screen: 'playing',
        modal: chestModal,
        garageOpen: false,
        settingsOpen: false,
      }),
    ).toBeNull();
    expect(
      shouldAutoPauseOnHidden({ screen: 'playing', modal: chestModal, frozen: false, showcase: false }),
    ).toBe(false);
  });
});
