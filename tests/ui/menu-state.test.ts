import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MENU_TAB,
  MENU_TABS,
  MenuState,
  isMenuTabId,
  menuTabLabel,
} from '../../src/ui/menu-state';

describe('MenuState: вкладки и открытие меню (этап 5Б)', () => {
  it('определяет четыре вкладки, «Игра» открыта по умолчанию', () => {
    expect(MENU_TABS.map((tab) => tab.id)).toEqual(['game', 'garage', 'settings', 'creator']);
    expect(MENU_TABS.map((tab) => tab.label)).toEqual([
      'Игра',
      'Гараж',
      'Настройки',
      'Создатель проекта',
    ]);
    expect(DEFAULT_MENU_TAB).toBe('game');
    const state = new MenuState();
    expect(state.isOpen).toBe(false);
    expect(state.activeTab).toBe('game');
    expect(menuTabLabel('creator')).toBe('Создатель проекта');
  });

  it('open/close и переключение вкладок без мутации неизвестных значений', () => {
    const state = new MenuState();
    state.open();
    expect(state.isOpen).toBe(true);
    expect(state.activeTab).toBe('game');
    state.setTab('creator');
    expect(state.activeTab).toBe('creator');
    state.setTab('garage');
    expect(state.activeTab).toBe('garage');
    // Неизвестная вкладка игнорируется.
    state.setTab('unknown' as never);
    expect(state.activeTab).toBe('garage');
    state.close();
    expect(state.isOpen).toBe(false);
    expect(state.activeTab).toBe('garage');
    state.open('game');
    expect(state.activeTab).toBe('game');
    expect(isMenuTabId('settings')).toBe(true);
    expect(isMenuTabId('pause')).toBe(false);
  });

  it('open с валидной вкладкой сразу выбирает её (для ?ui=creator)', () => {
    const state = new MenuState();
    state.open('creator');
    expect(state.isOpen).toBe(true);
    expect(state.activeTab).toBe('creator');
    state.open();
    expect(state.activeTab).toBe('creator');
  });
});
