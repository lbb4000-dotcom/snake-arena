/**
 * DOM-оверлей «Гараж» этапа 4C1: монеты, четыре апгрейда, 11 скинов и выбор
 * набора еды. Слой UI не импортируется в `src/game/**`; все решения о покупке
 * принимает приложение, оверлей только рисует состояние и шлёт колбэки.
 */
import { SKINS } from '../game/skins';
import {
  MAX_UPGRADE_LEVEL,
  UPGRADES,
  UPGRADE_IDS,
  canBuy,
  formatUpgradeGain,
  upgradeCost,
  upgradeLevel,
} from '../game/upgrades';
import type { UpgradeId } from '../game/upgrades';
import { canUnlockSkin, isSkinUnlocked, skinPrice } from '../save/skins';
import { createDefaultSave } from '../save/defaults';
import { ARTEM_SKIN_ID, DEFAULT_SKIN_ID } from '../game/skins';
import { COMPANION_DEFINITIONS } from '../game/companions';
import type { CompanionDefinition } from '../game/companions';
import type { FoodSetId, SaveData } from '../save/schema';

export interface GarageCallbacks {
  onBuyUpgrade(id: UpgradeId): void;
  onUnlockSkin(id: string): void;
  onSelectSkin(id: string): void;
  onSelectFood(food: FoodSetId): void;
  onSelectCompanion(id: string): void;
  onOpen(): void;
  onClose(): void;
}

function companionUnlockHint(def: CompanionDefinition): string {
  if (def.unlockKind === 'boss') return `Победа над боссом Ур. ${def.unlockValue + 1}`;
  return `Звёзды Кампании: ${def.unlockValue}★`;
}

const FOOD_LABELS: Readonly<Record<FoodSetId, string>> = {
  crystals: 'Кристаллы',
  neon: 'Неоновые сферы',
  fruits: 'Фрукты',
};

const FOOD_ORDER: readonly FoodSetId[] = ['crystals', 'neon', 'fruits'];

/** Демонстрационное сохранение для скриншота `?ui=garage` (не пишется в localStorage). */
export function createGarageShowcaseSave(): SaveData {
  const data = createDefaultSave();
  return {
    ...data,
    coins: 2600,
    unlockedSkins: [
      DEFAULT_SKIN_ID,
      ARTEM_SKIN_ID,
      'rare-violet',
      'epic-frost',
      'legend-gold',
    ],
    selectedSkin: ARTEM_SKIN_ID,
    upgrades: { startLength: 2, speed: 1, magnet: 0, effects: 0 },
    best: { classicMass: 1840, blitzScore: 12600, campaignLevel: 3 },
    campaign: { level: 3, complete: false },
  };
}

export class GarageOverlay {
  private readonly callbacks: GarageCallbacks;
  private readonly overlay: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly coinsValue: HTMLSpanElement;
  private readonly upgradesBody: HTMLDivElement;
  private readonly skinsGrid: HTMLDivElement;
  private readonly foodRow: HTMLDivElement;
  private readonly companionsGrid: HTMLDivElement;
  private readonly companionsTitle: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private data: SaveData = createDefaultSave();
  private openValue = false;

  constructor(host: HTMLElement, callbacks: GarageCallbacks) {
    this.callbacks = callbacks;

    const overlay = document.createElement('div');
    overlay.className = 'garage-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Гараж');

    const panel = document.createElement('div');
    panel.className = 'garage-panel';

    const header = document.createElement('header');
    header.className = 'garage-header';
    const title = document.createElement('h2');
    title.className = 'garage-title';
    title.textContent = 'ГАРАЖ';
    const coins = document.createElement('div');
    coins.className = 'garage-coins';
    const coinsLabel = document.createElement('span');
    coinsLabel.textContent = 'Монеты';
    const coinsValue = document.createElement('strong');
    coinsValue.textContent = '0';
    coins.append(coinsLabel, coinsValue);
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'garage-close';
    closeButton.setAttribute('aria-label', 'Закрыть гараж');
    closeButton.textContent = '×';
    closeButton.addEventListener('click', () => this.close());
    header.append(title, coins, closeButton);

    const body = document.createElement('div');
    body.className = 'garage-body';

    const upgradesSection = document.createElement('section');
    upgradesSection.className = 'garage-section garage-section-upgrades';
    const upgradesTitle = document.createElement('h3');
    upgradesTitle.textContent = 'Апгрейды';
    const upgradesBody = document.createElement('div');
    upgradesBody.className = 'garage-upgrades';
    upgradesSection.append(upgradesTitle, upgradesBody);

    const skinsSection = document.createElement('section');
    skinsSection.className = 'garage-section garage-section-skins';
    const skinsTitle = document.createElement('h3');
    skinsTitle.textContent = 'Скины · 11';
    const skinsGrid = document.createElement('div');
    skinsGrid.className = 'garage-skins';
    skinsSection.append(skinsTitle, skinsGrid);

    const foodSection = document.createElement('section');
    foodSection.className = 'garage-section garage-section-food';
    const foodTitle = document.createElement('h3');
    foodTitle.textContent = 'Набор еды';
    const foodRow = document.createElement('div');
    foodRow.className = 'garage-food';
    foodSection.append(foodTitle, foodRow);

    const companionsSection = document.createElement('section');
    companionsSection.className = 'garage-section garage-section-companions';
    const companionsTitle = document.createElement('h3');
    companionsTitle.textContent = 'Спутники';
    const companionsGrid = document.createElement('div');
    companionsGrid.className = 'garage-companions';
    companionsSection.append(companionsTitle, companionsGrid);

    body.append(upgradesSection, skinsSection, foodSection, companionsSection);

    const footer = document.createElement('footer');
    footer.className = 'garage-footer';
    const best = document.createElement('span');
    best.className = 'garage-best';
    const footerClose = document.createElement('button');
    footerClose.type = 'button';
    footerClose.className = 'garage-button garage-button-close';
    footerClose.textContent = 'Закрыть';
    footerClose.addEventListener('click', () => this.close());
    footer.append(best, footerClose);
    this.bestLabel = best;

    panel.append(header, body, footer);
    overlay.append(panel);
    host.append(overlay);

    this.overlay = overlay;
    this.panel = panel;
    this.coinsValue = coinsValue;
    this.upgradesBody = upgradesBody;
    this.skinsGrid = skinsGrid;
    this.foodRow = foodRow;
    this.companionsGrid = companionsGrid;
    this.companionsTitle = companionsTitle;
    this.closeButton = closeButton;

    this.upgradesBody.addEventListener('click', this.onUpgradeClick);
    this.skinsGrid.addEventListener('click', this.onSkinClick);
    this.foodRow.addEventListener('click', this.onFoodClick);
    this.companionsGrid.addEventListener('click', this.onCompanionClick);
    this.overlay.addEventListener('click', this.onBackdropClick);
    window.addEventListener('keydown', this.onKeyDown);
  }

  private readonly bestLabel: HTMLSpanElement;

  get isOpen(): boolean {
    return this.openValue;
  }

  setData(data: SaveData): void {
    this.data = data;
    this.coinsValue.textContent = String(data.coins);
    this.bestLabel.textContent =
      `Рекорд classic ${Math.round(data.best.classicMass)} px · ` +
      `блиц ${data.best.blitzScore} · кампания ${data.best.campaignLevel}/6`;
    this.renderUpgrades();
    this.renderSkins();
    this.renderFood();
    this.renderCompanions();
  }

  /**
   * Дешёвое обновление только монет (сигналы лута в игровом цикле):
   * без перестройки сетки скинов/апгрейдов. Полный setData произойдёт
   * при открытии оверлея или изменении не-монетных полей.
   */
  setCoins(coins: number): void {
    if (this.data.coins === coins) return;
    this.data = { ...this.data, coins };
    this.coinsValue.textContent = String(coins);
    if (this.openValue) this.setData(this.data);
  }

  open(): void {
    if (this.openValue) return;
    this.openValue = true;
    this.overlay.hidden = false;
    this.panel.classList.add('is-open');
    this.setData(this.data);
    this.closeButton.focus();
    this.callbacks.onOpen();
  }

  close(): void {
    if (!this.openValue) return;
    this.openValue = false;
    this.overlay.hidden = true;
    this.panel.classList.remove('is-open');
    this.callbacks.onClose();
  }

  toggle(): void {
    if (this.openValue) this.close();
    else this.open();
  }

  private renderUpgrades(): void {
    const nodes: HTMLElement[] = [];
    for (let i = 0; i < UPGRADE_IDS.length; i++) {
      const id = UPGRADE_IDS[i] as UpgradeId;
      const definition = UPGRADES[id];
      const level = upgradeLevel(this.data, id);
      const maxed = level >= MAX_UPGRADE_LEVEL;
      const price = upgradeCost(id, level);
      const affordable = canBuy(this.data, id);

      const row = document.createElement('div');
      row.className = 'garage-upgrade';
      row.dataset.id = id;

      const info = document.createElement('div');
      info.className = 'garage-upgrade-info';
      const name = document.createElement('strong');
      name.textContent = definition.title;
      const detail = document.createElement('span');
      detail.textContent = `${formatUpgradeGain(id, level)} · ${definition.description}`;
      info.append(name, detail);

      const pips = document.createElement('div');
      pips.className = 'garage-pips';
      pips.setAttribute('aria-label', `Уровень ${level} из ${MAX_UPGRADE_LEVEL}`);
      for (let p = 0; p < MAX_UPGRADE_LEVEL; p++) {
        const pip = document.createElement('i');
        if (p < level) pip.classList.add('is-filled');
        pips.append(pip);
      }

      const levelLabel = document.createElement('span');
      levelLabel.className = 'garage-level';
      levelLabel.textContent = `Ур. ${level}/${MAX_UPGRADE_LEVEL}`;

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'garage-button garage-buy';
      button.dataset.action = 'buy-upgrade';
      button.dataset.id = id;
      if (maxed) {
        button.textContent = 'МАКС';
        button.disabled = true;
        button.classList.add('is-max');
      } else {
        button.textContent = `${price}`;
        button.disabled = !affordable;
        button.title = `Купить уровень ${level + 1} за ${price} монет`;
      }

      row.append(info, pips, levelLabel, button);
      nodes.push(row);
    }
    this.upgradesBody.replaceChildren(...nodes);
  }

  private renderSkins(): void {
    const nodes: HTMLElement[] = [];
    for (let i = 0; i < SKINS.length; i++) {
      const skin = SKINS[i];
      if (skin === undefined) continue;
      const unlocked = isSkinUnlocked(this.data, skin.id);
      const selected = this.data.selectedSkin === skin.id;
      const price = skinPrice(skin.id);
      const affordable = canUnlockSkin(this.data, skin.id);

      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'garage-skin';
      card.dataset.action = unlocked ? 'select-skin' : 'unlock-skin';
      card.dataset.id = skin.id;
      if (selected) card.classList.add('is-selected');
      if (unlocked) card.classList.add('is-unlocked');
      if (!unlocked && !affordable) card.classList.add('is-locked');
      card.style.setProperty('--skin-a', skin.palette.body[0]);
      card.style.setProperty('--skin-b', skin.palette.body[1]);
      card.style.setProperty('--skin-c', skin.palette.body[2]);
      card.style.setProperty('--skin-accent', skin.palette.accent);
      card.title = `${skin.name} · ${skin.rank}`;

      const swatch = document.createElement('span');
      swatch.className = 'garage-skin-swatch';
      if (skin.palette.pattern === 'triangles') swatch.classList.add('is-artem');

      const name = document.createElement('strong');
      name.className = 'garage-skin-name';
      name.textContent = skin.name;

      const meta = document.createElement('span');
      meta.className = 'garage-skin-meta';
      if (selected) meta.textContent = `Выбран · ${skin.rank}`;
      else if (unlocked) meta.textContent = skin.rank;
      else meta.textContent = `${price} монет · ${skin.rank}`;

      card.append(swatch, name, meta);
      nodes.push(card);
    }
    this.skinsGrid.replaceChildren(...nodes);
  }

  private renderFood(): void {
    const nodes: HTMLElement[] = [];
    for (let i = 0; i < FOOD_ORDER.length; i++) {
      const food = FOOD_ORDER[i] as FoodSetId;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'garage-food-button';
      button.dataset.action = 'select-food';
      button.dataset.id = food;
      if (this.data.selectedFood === food) button.classList.add('is-selected');
      button.textContent = FOOD_LABELS[food];
      nodes.push(button);
    }
    this.foodRow.replaceChildren(...nodes);
  }

  private renderCompanions(): void {
    const nodes: HTMLElement[] = [];
    const none = document.createElement('button');
    none.type = 'button';
    none.className = 'garage-companion garage-companion-none';
    none.dataset.action = 'select-companion';
    none.dataset.id = '';
    if (this.data.activeCompanion === '') none.classList.add('is-selected');
    none.textContent = 'Без спутника';
    nodes.push(none);
    for (let i = 0; i < COMPANION_DEFINITIONS.length; i++) {
      const def = COMPANION_DEFINITIONS[i] as CompanionDefinition;
      const unlocked = this.data.unlockedCompanions.includes(def.id);
      const selected = this.data.activeCompanion === def.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'garage-companion';
      card.dataset.action = 'select-companion';
      card.dataset.id = def.id;
      card.style.setProperty('--companion-color', def.color);
      if (selected) card.classList.add('is-selected');
      if (!unlocked) {
        card.classList.add('is-locked');
        card.disabled = true;
      }
      card.title = `${def.title} · ${def.roleTitle} — ${def.description}`;
      const icon = document.createElement('span');
      icon.className = 'garage-companion-icon';
      icon.textContent = def.symbol;
      const name = document.createElement('strong');
      name.className = 'garage-companion-name';
      name.textContent = def.title;
      const meta = document.createElement('span');
      meta.className = 'garage-companion-meta';
      meta.textContent = unlocked ? `${def.roleTitle}${selected ? ' · выбран' : ''}` : companionUnlockHint(def);
      card.append(icon, name, meta);
      nodes.push(card);
    }
    this.companionsTitle.textContent =
      `Спутники · открыто ${this.data.unlockedCompanions.length}/${COMPANION_DEFINITIONS.length}`;
    this.companionsGrid.replaceChildren(...nodes);
  }

  private readonly onCompanionClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>('button[data-action="select-companion"]');
    const id = button?.dataset.id;
    if (id === undefined) return;
    this.callbacks.onSelectCompanion(id);
  };

  private readonly onUpgradeClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>('button[data-action="buy-upgrade"]');
    const id = button?.dataset.id;
    if (id === undefined) return;
    this.callbacks.onBuyUpgrade(id as UpgradeId);
  };

  private readonly onSkinClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    const card = target?.closest<HTMLButtonElement>('button[data-action]');
    const id = card?.dataset.id;
    const action = card?.dataset.action;
    if (id === undefined || action === undefined) return;
    if (action === 'unlock-skin') this.callbacks.onUnlockSkin(id);
    else if (action === 'select-skin') this.callbacks.onSelectSkin(id);
  };

  private readonly onFoodClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>('button[data-action="select-food"]');
    const id = button?.dataset.id;
    if (id === 'crystals' || id === 'neon' || id === 'fruits') {
      this.callbacks.onSelectFood(id);
    }
  };

  private readonly onBackdropClick = (event: MouseEvent): void => {
    if (event.target === this.overlay) this.close();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    if (event.key === 'g' || event.key === 'G' || event.key === 'п' || event.key === 'П') {
      event.preventDefault();
      this.toggle();
      return;
    }
    if (event.key === 'Escape' && this.openValue) {
      event.preventDefault();
      this.close();
    }
  };

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.upgradesBody.removeEventListener('click', this.onUpgradeClick);
    this.skinsGrid.removeEventListener('click', this.onSkinClick);
    this.foodRow.removeEventListener('click', this.onFoodClick);
    this.companionsGrid.removeEventListener('click', this.onCompanionClick);
    this.overlay.removeEventListener('click', this.onBackdropClick);
    this.overlay.remove();
  }
}

/** Кнопка «Гараж» в HUD (правый верхний угол). */
export class GarageHudButton {
  private readonly button: HTMLButtonElement;
  private readonly coins: HTMLSpanElement;

  constructor(host: HTMLElement, onClick: () => void) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'garage-hud-button';
    button.setAttribute('aria-label', 'Открыть гараж (G)');
    const label = document.createElement('span');
    label.textContent = 'ГАРАЖ';
    const coins = document.createElement('span');
    coins.className = 'garage-hud-coins';
    coins.textContent = '0';
    button.append(label, coins);
    button.addEventListener('click', onClick);
    host.append(button);
    this.button = button;
    this.coins = coins;
  }

  setCoins(value: number): void {
    this.coins.textContent = String(value);
  }

  setOpen(open: boolean): void {
    this.button.classList.toggle('is-active', open);
    this.button.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  destroy(): void {
    this.button.remove();
  }
}
