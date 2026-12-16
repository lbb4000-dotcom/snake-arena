/**
 * Экран открытия Квантового сундука (этап 7В): яркая модальная карточка
 * с редкостью, предметом, ТТХ, бонусным спутником и счётчиком гарантии.
 */
import {
  EQUIPMENT_RARITY_COUNT,
  ITEM_LEVEL_MAX,
  RARITY_COLORS,
  RARITY_TITLES,
  SLOT_TITLES,
} from '../game/equipment';
import type { ChestOpenResult } from '../save/equipment';

export interface ChestRevealCallbacks {
  onUiClick?(): void;
  onClose?(): void;
}

export const CHEST_REVEAL_TITLES: Readonly<Record<'common' | 'golden', string>> = {
  common: 'ОБЫЧНЫЙ СУНДУК ОТКРЫТ!',
  golden: 'ЗОЛОТОЙ СУНДУК ОТКРЫТ!',
};

export class ChestRevealOverlay {
  private readonly callbacks: ChestRevealCallbacks;
  private readonly overlay: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly title: HTMLHeadingElement;
  private readonly rarityEl: HTMLElement;
  private readonly iconEl: HTMLElement;
  private readonly itemEl: HTMLElement;
  private readonly slotEl: HTMLElement;
  private readonly statsEl: HTMLElement;
  private readonly companionEl: HTMLElement;
  private readonly pityEl: HTMLElement;
  private readonly guaranteedEl: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private openValue = false;

  constructor(host: HTMLElement, callbacks: ChestRevealCallbacks = {}) {
    this.callbacks = callbacks;
    const overlay = document.createElement('div');
    overlay.className = 'chest-reveal-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Сундук открыт');

    const panel = document.createElement('div');
    panel.className = 'chest-reveal-panel';

    const rays = document.createElement('div');
    rays.className = 'chest-reveal-rays';
    rays.setAttribute('aria-hidden', 'true');

    const title = document.createElement('h2');
    title.className = 'chest-reveal-title';
    title.textContent = CHEST_REVEAL_TITLES.common;

    const rarityEl = document.createElement('span');
    rarityEl.className = 'chest-reveal-rarity';

    const iconEl = document.createElement('div');
    iconEl.className = 'chest-reveal-icon';

    const itemEl = document.createElement('strong');
    itemEl.className = 'chest-reveal-item';

    const slotEl = document.createElement('span');
    slotEl.className = 'chest-reveal-slot';

    const statsEl = document.createElement('span');
    statsEl.className = 'chest-reveal-stats';

    const companionEl = document.createElement('span');
    companionEl.className = 'chest-reveal-companion';
    companionEl.hidden = true;

    const guaranteedEl = document.createElement('span');
    guaranteedEl.className = 'chest-reveal-guaranteed';
    guaranteedEl.textContent = 'ГАРАНТИРОВАННЫЙ ДРОП';
    guaranteedEl.hidden = true;

    const pityEl = document.createElement('span');
    pityEl.className = 'chest-reveal-pity';

    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'chest-reveal-close';
    closeButton.textContent = 'Забрать';
    closeButton.addEventListener('click', () => {
      if (this.callbacks.onUiClick !== undefined) this.callbacks.onUiClick();
      this.close();
    });

    panel.append(
      rays,
      title,
      rarityEl,
      iconEl,
      itemEl,
      slotEl,
      statsEl,
      guaranteedEl,
      companionEl,
      pityEl,
      closeButton,
    );
    overlay.append(panel);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        if (this.callbacks.onUiClick !== undefined) this.callbacks.onUiClick();
        this.close();
      }
    });
    host.append(overlay);

    this.overlay = overlay;
    this.panel = panel;
    this.title = title;
    this.rarityEl = rarityEl;
    this.iconEl = iconEl;
    this.itemEl = itemEl;
    this.slotEl = slotEl;
    this.statsEl = statsEl;
    this.companionEl = companionEl;
    this.pityEl = pityEl;
    this.guaranteedEl = guaranteedEl;
    this.closeButton = closeButton;
  }

  get isOpen(): boolean {
    return this.openValue;
  }

  setData(result: ChestOpenResult): void {
    const rarity = RARITY_TITLES[result.rarity];
    const color = RARITY_COLORS[result.rarity];
    this.panel.dataset.rarity = result.rarity;
    this.panel.dataset.item = result.itemId;
    this.panel.dataset.guaranteed = result.guaranteed ? '1' : '0';
    this.panel.style.setProperty('--rarity-color', color);
    this.title.textContent = CHEST_REVEAL_TITLES[result.kind];
    this.rarityEl.textContent = `${rarity} · ${result.slotTitle}`;
    this.iconEl.textContent = result.itemSymbol;
    this.itemEl.textContent = result.itemTitle;
    this.slotEl.textContent =
      `Слот: ${SLOT_TITLES[this.slotOf(result)]} · Ур. ${result.level}/${ITEM_LEVEL_MAX}`;
    this.statsEl.textContent = result.statSummary;
    if (result.companionTitle.length > 0) {
      this.companionEl.textContent = `Открыт спутник: ${result.companionTitle}`;
      this.companionEl.hidden = false;
    } else {
      this.companionEl.hidden = true;
    }
    this.guaranteedEl.hidden = !result.guaranteed;
    this.pityEl.textContent = `Гарантия Эпик/Легенда: ${result.pityAfter}/${EQUIPMENT_RARITY_COUNT} · осталось ${EQUIPMENT_RARITY_COUNT + 1 - result.pityAfter}`;
  }

  open(result: ChestOpenResult): void {
    this.setData(result);
    if (this.openValue) return;
    this.openValue = true;
    this.overlay.hidden = false;
    this.panel.classList.add('is-open');
    this.closeButton.focus();
  }

  close(): void {
    if (!this.openValue) return;
    this.openValue = false;
    this.overlay.hidden = true;
    this.panel.classList.remove('is-open');
    if (this.callbacks.onClose !== undefined) this.callbacks.onClose();
  }

  destroy(): void {
    this.overlay.remove();
  }

  private slotOf(result: ChestOpenResult): 'weapon' | 'armor' | 'tail' | 'core' {
    const slotIndex = Math.floor(result.itemIndex / 3);
    if (slotIndex === 0) return 'weapon';
    if (slotIndex === 1) return 'armor';
    if (slotIndex === 2) return 'tail';
    return 'core';
  }
}
