/**
 * Чистая машина меню этапа 5Б: вкладки «Игра» (по умолчанию), «Гараж»,
 * «Настройки», «Создатель проекта» и открытие/закрытие меню. Без DOM.
 */
export type MenuTabId = 'game' | 'garage' | 'settings' | 'creator';

export interface MenuTabDefinition {
  readonly id: MenuTabId;
  readonly label: string;
}

export const MENU_TABS: readonly MenuTabDefinition[] = [
  { id: 'game', label: 'Игра' },
  { id: 'garage', label: 'Гараж' },
  { id: 'settings', label: 'Настройки' },
  { id: 'creator', label: 'Создатель проекта' },
];

export const DEFAULT_MENU_TAB: MenuTabId = 'game';

export function isMenuTabId(value: unknown): value is MenuTabId {
  return value === 'game' || value === 'garage' || value === 'settings' || value === 'creator';
}

export function menuTabLabel(id: MenuTabId): string {
  for (let i = 0; i < MENU_TABS.length; i++) {
    const tab = MENU_TABS[i] as MenuTabDefinition;
    if (tab.id === id) return tab.label;
  }
  return 'Игра';
}

export class MenuState {
  private openValue = false;
  private tabValue: MenuTabId = DEFAULT_MENU_TAB;

  get isOpen(): boolean {
    return this.openValue;
  }

  get activeTab(): MenuTabId {
    return this.tabValue;
  }

  /** Открыть меню (по умолчанию на вкладке «Игра»), не сбрасывая текущую. */
  open(tab?: MenuTabId): void {
    this.openValue = true;
    if (tab !== undefined && isMenuTabId(tab)) this.tabValue = tab;
  }

  close(): void {
    this.openValue = false;
  }

  /** Переключение вкладки; неизвестное значение игнорируется. */
  setTab(tab: MenuTabId): void {
    if (!isMenuTabId(tab)) return;
    this.tabValue = tab;
  }
}
