/**
 * Оверлей выбора квантового перка (этап 7Б): 3 крупные карточки (название,
 * цветная иконка-символ, описание), один тап по карточке → выбор и продолжение.
 * Пока оверлей открыт, мир стоит (мягкая пауза в World.step) и касания не
 * доходят до канваса/кнопки BOOST — мультитач и пауза не ломаются.
 */
import { PERK_DEFINITIONS } from '../game/perks';

export interface PerkChoiceCallbacks {
  onChoose(slot: number): void;
  onUiClick?(): void;
}

export class PerkChoiceOverlay {
  private readonly callbacks: PerkChoiceCallbacks;
  private readonly overlay: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly subtitle: HTMLSpanElement;
  private readonly cards: HTMLButtonElement[] = [];
  private openValue = false;
  private chosen = false;

  constructor(host: HTMLElement, callbacks: PerkChoiceCallbacks) {
    this.callbacks = callbacks;
    const overlay = document.createElement('div');
    overlay.className = 'perk-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Выбор квантового перка');

    const panel = document.createElement('div');
    panel.className = 'perk-panel';

    const header = document.createElement('header');
    header.className = 'perk-header';
    const title = document.createElement('h2');
    title.className = 'perk-title';
    title.textContent = 'ВЫБЕРИ ПЕРК';
    const subtitle = document.createElement('span');
    subtitle.className = 'perk-subtitle';
    subtitle.textContent = 'Достигнут новый уровень эволюции';
    header.append(title, subtitle);

    const grid = document.createElement('div');
    grid.className = 'perk-cards';
    for (let slot = 0; slot < 3; slot++) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'perk-card';
      card.dataset.perkSlot = String(slot);
      const icon = document.createElement('span');
      icon.className = 'perk-card-icon';
      const titleEl = document.createElement('strong');
      titleEl.className = 'perk-card-title';
      const desc = document.createElement('span');
      desc.className = 'perk-card-desc';
      card.append(icon, titleEl, desc);
      card.addEventListener('click', (event) => {
        event.stopPropagation();
        this.choose(slot);
      });
      this.cards.push(card);
      grid.append(card);
    }

    panel.append(header, grid);
    overlay.append(panel);
    overlay.addEventListener('click', (event) => {
      event.stopPropagation();
    });
    host.append(overlay);
    this.overlay = overlay;
    this.panel = panel;
    this.subtitle = subtitle;
  }

  get isOpen(): boolean {
    return this.openValue;
  }

  /** Показать 3 карточки для порога `threshold` (3/5/7). */
  show(threshold: number, offerA: number, offerB: number, offerC: number): void {
    const offers: readonly number[] = [offerA, offerB, offerC];
    for (let slot = 0; slot < this.cards.length; slot++) {
      const card = this.cards[slot] as HTMLButtonElement;
      const perkIndex = offers[slot] ?? -1;
      const definition = PERK_DEFINITIONS[perkIndex];
      if (definition === undefined) {
        card.hidden = true;
        continue;
      }
      card.hidden = false;
      card.disabled = false;
      card.dataset.perk = definition.id;
      card.style.setProperty('--perk-color', definition.color);
      const icon = card.querySelector<HTMLElement>('.perk-card-icon');
      const titleEl = card.querySelector<HTMLElement>('.perk-card-title');
      const desc = card.querySelector<HTMLElement>('.perk-card-desc');
      if (icon !== null) icon.textContent = definition.symbol;
      if (titleEl !== null) titleEl.textContent = definition.title;
      if (desc !== null) desc.textContent = definition.description;
    }
    this.subtitle.textContent = `Достигнут Ур. ${threshold} — выбери 1 из 3 перков`;
    this.chosen = false;
    this.openValue = true;
    this.overlay.hidden = false;
    this.panel.classList.add('is-open');
  }

  hide(): void {
    if (!this.openValue) return;
    this.openValue = false;
    this.overlay.hidden = true;
    this.panel.classList.remove('is-open');
  }

  /** Выбор слота 0..2 (защита от двойного тапа). */
  choose(slot: number): void {
    if (!this.openValue || this.chosen) return;
    if (slot < 0 || slot > 2) return;
    this.chosen = true;
    for (let i = 0; i < this.cards.length; i++) {
      (this.cards[i] as HTMLButtonElement).disabled = true;
    }
    if (this.callbacks.onUiClick !== undefined) this.callbacks.onUiClick();
    this.callbacks.onChoose(slot);
  }

  destroy(): void {
    this.overlay.remove();
  }
}
