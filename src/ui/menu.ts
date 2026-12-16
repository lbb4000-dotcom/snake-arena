/**
 * Главное меню этапа 5Б: вкладки «Игра» (по умолчанию), «Гараж», «Настройки»,
 * «Создатель проекта». Вкладка «Игра» — карточки Classic/Blitz/Campaign и
 * компактный выбор скина/еды; вкладка Создателя — эмблема, подпись, бейдж
 * Creator Edition и живая статистика `creatorStats`; вкладки Гараж/Настройки
 * открывают существующие оверлеи. Слот OTA этапа 6Б работает через UpdatesController.
 */
import { SKINS } from '../game/skins';
import { createDefaultSave } from '../save/defaults';
import { isSkinUnlocked } from '../save/skins';
import { FOOD_SET_IDS } from '../save/schema';
import type { FoodSetId, SaveData } from '../save/schema';
import { creatorStats } from '../save/progress';
import { menuHeaderSummary } from '../save/progression';
import { totalStars, TOTAL_MAX_STARS } from '../game/progression';
import { APP_VERSION } from '../version';
import {
  BRAND_SUBTITLE,
  BRAND_TITLE,
  CREATOR_NAME,
  EMBLEM_512_URL,
} from '../render/brand';
import { MenuState, isMenuTabId } from './menu-state';
import type { MenuTabId } from './menu-state';
import { UpdatesSlot } from './updates';
import type { UpdatesController } from './updates';
import type { HeaderInfoSection } from './header-info';

export type MenuGameMode = 'classic' | 'treasure' | 'campaign';

export interface MenuCallbacks {
  onPlay(mode: MenuGameMode): void;
  onOpenGarage(): void;
  onOpenSettings(): void;
  onSelectSkin(id: string): void;
  onSelectFood(food: FoodSetId): void;
  onOpenProgress(): void;
  /** Этап 7В: кликабельная шапка — подробное окно раздела. */
  onOpenHeaderInfo?(section: HeaderInfoSection): void;
  /** Этап 7В: памятка «? Как играть». */
  onOpenHelp?(): void;
  updates: UpdatesController;
  onUiClick(): void;
}

const HEADER_SECTIONS: readonly HeaderInfoSection[] = ['rank', 'pilot', 'stars', 'coins'];

const FOOD_LABELS: Readonly<Record<FoodSetId, string>> = {
  crystals: 'Кристаллы',
  neon: 'Неоновые сферы',
  fruits: 'Фрукты',
};

const CREATOR_TILE_LABELS: readonly string[] = [
  'Монеты',
  'Забеги',
  'Убийства',
  'Боссы',
  'Макс. длина',
  'Открыто скинов',
  'Рекорд Classic',
  'Рекорд Blitz',
  'Рекорд кампании',
  'Кристаллы',
];

/** Демонстрационное сохранение для скриншотов `?ui=menu|creator` (без записи). */
export function createMenuShowcaseSave(): SaveData {
  const data = createDefaultSave();
  return {
    ...data,
    coins: 2600,
    unlockedSkins: [
      'common-emerald',
      'legend-artem',
      'rare-violet',
      'epic-frost',
      'legend-gold',
    ],
    selectedSkin: 'legend-artem',
    selectedFood: 'crystals',
    upgrades: { startLength: 2, speed: 1, magnet: 0, effects: 0 },
    best: { classicMass: 1840, blitzScore: 12600, campaignLevel: 3 },
    campaign: { level: 3, complete: false },
    stats: { kills: 17, bosses: 3, maxLength: 1840, crystals: 204, runs: 9 },
  };
}

function makePanel(className: string): HTMLElement {
  const section = document.createElement('section');
  section.className = `menu-section ${className}`;
  section.setAttribute('role', 'tabpanel');
  section.hidden = true;
  return section;
}

export class MenuOverlay {
  private readonly callbacks: MenuCallbacks;
  private readonly state = new MenuState();
  private readonly overlay: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly coinsValue: HTMLElement;
  private readonly tabButtons: HTMLButtonElement[] = [];
  private readonly sections: HTMLElement[] = [];
  private readonly modeButtons: HTMLButtonElement[] = [];
  private readonly campaignLevelLabel: HTMLSpanElement;
  private readonly skinSelect: HTMLSelectElement;
  private readonly foodSelect: HTMLSelectElement;
  private readonly creatorValueEls: HTMLSpanElement[] = [];
  private readonly creatorCampaignLabel: HTMLElement;
  private readonly creatorCampaignFill: HTMLElement;
  private readonly updates: UpdatesSlot;
  private readonly gameModes: HTMLDivElement;
  private readonly headerButtons: Partial<Record<HeaderInfoSection, HTMLButtonElement>> = {};
  private readonly headerValues: Partial<Record<HeaderInfoSection, HTMLElement>> = {};
  private data: SaveData = createDefaultSave();

  constructor(host: HTMLElement, callbacks: MenuCallbacks) {
    this.callbacks = callbacks;

    const overlay = document.createElement('div');
    overlay.className = 'menu-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Главное меню');

    const panel = document.createElement('div');
    panel.className = 'menu-panel';

    const header = document.createElement('header');
    header.className = 'menu-header';
    const brand = document.createElement('div');
    brand.className = 'menu-brand';
    const emblem = document.createElement('img');
    emblem.className = 'menu-emblem';
    emblem.src = EMBLEM_512_URL;
    emblem.width = 46;
    emblem.height = 46;
    emblem.alt = 'Эмблема Snake Arena';
    emblem.decoding = 'async';
    const brandText = document.createElement('div');
    brandText.className = 'menu-brand-text';
    const brandTitle = document.createElement('strong');
    brandTitle.textContent = BRAND_TITLE;
    const brandSubtitle = document.createElement('span');
    brandSubtitle.textContent = BRAND_SUBTITLE;
    brandText.append(brandTitle, brandSubtitle);
    brand.append(emblem, brandText);

    const headerStats = document.createElement('div');
    headerStats.className = 'menu-header-stats';
    const statDefs: readonly { id: HeaderInfoSection; label: string; initial: string }[] = [
      { id: 'rank', label: 'Звание', initial: 'Юный Пилот · 0' },
      { id: 'pilot', label: 'Пилот', initial: 'Ур. 1/50' },
      { id: 'stars', label: 'Звёзды', initial: '0/18 ★' },
      { id: 'coins', label: 'Монеты', initial: '0' },
    ];
    let coinsValue: HTMLElement | null = null;
    for (let i = 0; i < statDefs.length; i++) {
      const def = statDefs[i] as (typeof statDefs)[number];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = def.id === 'coins' ? 'menu-header-stat menu-coins' : 'menu-header-stat';
      button.dataset.headerStat = def.id;
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-label', `${def.label}: подробности`);
      const label = document.createElement('span');
      label.className = 'menu-header-stat-label';
      label.textContent = def.label;
      const value = document.createElement('strong');
      value.className = 'menu-header-stat-value';
      value.textContent = def.initial;
      button.append(label, value);
      button.addEventListener('click', () => this.onHeaderStatClick(def.id));
      this.headerButtons[def.id] = button;
      this.headerValues[def.id] = value;
      if (def.id === 'coins') coinsValue = value;
      headerStats.append(button);
    }
    header.append(brand, headerStats);

    const tabs = document.createElement('nav');
    tabs.className = 'menu-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Разделы меню');
    const tabDefs: readonly { id: MenuTabId; label: string }[] = [
      { id: 'game', label: 'Игра' },
      { id: 'garage', label: 'Гараж' },
      { id: 'settings', label: 'Настройки' },
      { id: 'creator', label: 'Создатель проекта' },
    ];
    for (let i = 0; i < tabDefs.length; i++) {
      const def = tabDefs[i] as { id: MenuTabId; label: string };
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'menu-tab';
      button.setAttribute('role', 'tab');
      button.dataset.menuTab = def.id;
      button.textContent = def.label;
      button.setAttribute('aria-selected', 'false');
      this.tabButtons.push(button);
      tabs.append(button);
    }
    tabs.addEventListener('click', this.onTabClick);

    const body = document.createElement('div');
    body.className = 'menu-body';

    // --- Вкладка «Игра» ---
    const gameSection = makePanel('menu-section-game');
    gameSection.dataset.menuPanel = 'game';
    const gameTitle = document.createElement('h2');
    gameTitle.className = 'menu-heading';
    gameTitle.textContent = 'Выбери режим';
    const modes = document.createElement('div');
    modes.className = 'menu-modes';
    let campaignLevelLabel: HTMLSpanElement | null = null;
    const modeCards: readonly {
      mode: MenuGameMode;
      badge: string;
      title: string;
      text: string;
    }[] = [
      {
        mode: 'classic',
        badge: 'Classic',
        title: 'Бесконечная арена',
        text: '15 ботов, Топ-5, события и сундуки. Играй, пока позволяет арена.',
      },
      {
        mode: 'treasure',
        badge: 'Blitz',
        title: 'Охота за сокровищами',
        text: '3 минуты, ×2 лут, зелья и сундуки. Успей собрать максимум очков.',
      },
      {
        mode: 'campaign',
        badge: 'Campaign',
        title: 'Кампания',
        text: '6 уровней и 6 боссов, 3 жизни на уровень. Победи Неонового Титана.',
      },
    ];
    for (let i = 0; i < modeCards.length; i++) {
      const cardDef = modeCards[i] as (typeof modeCards)[number];
      const card = document.createElement('article');
      card.className = 'menu-mode-card';
      card.dataset.mode = cardDef.mode;
      const cardHead = document.createElement('div');
      cardHead.className = 'menu-mode-head';
      const badge = document.createElement('span');
      badge.className = 'menu-mode-badge';
      badge.textContent = cardDef.badge;
      const cardTitle = document.createElement('h3');
      cardTitle.className = 'menu-mode-title';
      cardTitle.textContent = cardDef.title;
      cardHead.append(badge, cardTitle);
      const text = document.createElement('p');
      text.className = 'menu-mode-text';
      text.textContent = cardDef.text;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'menu-play-button';
      button.dataset.playMode = cardDef.mode;
      button.textContent = 'Играть';
      this.modeButtons.push(button);
      card.append(cardHead, text);
      if (cardDef.mode === 'campaign') {
        const levelLabel = document.createElement('span');
        levelLabel.className = 'menu-mode-meta';
        levelLabel.textContent = 'Уровень 1/6';
        campaignLevelLabel = levelLabel;
        card.append(levelLabel);
      }
      card.append(button);
      modes.append(card);
    }
    modes.addEventListener('click', this.onModesClick);
    this.gameModes = modes;
    this.campaignLevelLabel = campaignLevelLabel ?? document.createElement('span');

    const compact = document.createElement('div');
    compact.className = 'menu-compact';
    const skinLabel = document.createElement('label');
    skinLabel.className = 'menu-select-label';
    const skinCaption = document.createElement('span');
    skinCaption.textContent = 'Скин';
    const skinSelect = document.createElement('select');
    skinSelect.className = 'menu-select';
    skinSelect.setAttribute('aria-label', 'Выбор скина');
    skinSelect.dataset.menuSelect = 'skin';
    skinSelect.addEventListener('change', this.onSkinChange);
    skinLabel.append(skinCaption, skinSelect);
    this.skinSelect = skinSelect;

    const foodLabel = document.createElement('label');
    foodLabel.className = 'menu-select-label';
    const foodCaption = document.createElement('span');
    foodCaption.textContent = 'Еда';
    const foodSelect = document.createElement('select');
    foodSelect.className = 'menu-select';
    foodSelect.setAttribute('aria-label', 'Выбор набора еды');
    foodSelect.dataset.menuSelect = 'food';
    for (let i = 0; i < FOOD_SET_IDS.length; i++) {
      const food = FOOD_SET_IDS[i] as FoodSetId;
      const option = document.createElement('option');
      option.value = food;
      option.textContent = FOOD_LABELS[food];
      foodSelect.append(option);
    }
    foodSelect.addEventListener('change', this.onFoodChange);
    foodLabel.append(foodCaption, foodSelect);
    this.foodSelect = foodSelect;
    compact.append(skinLabel, foodLabel);

    const progressButton = document.createElement('button');
    progressButton.type = 'button';
    progressButton.className = 'menu-secondary-button menu-progress-button';
    progressButton.dataset.menuAction = 'open-progress';
    progressButton.textContent = 'Звания, Пилот и Звёзды';
    progressButton.addEventListener('click', this.onOpenProgressClick);

    const helpButton = document.createElement('button');
    helpButton.type = 'button';
    helpButton.className = 'menu-secondary-button menu-help-button';
    helpButton.dataset.menuAction = 'open-help';
    helpButton.textContent = '? Как играть';
    helpButton.addEventListener('click', this.onOpenHelpClick);

    const menuTools = document.createElement('div');
    menuTools.className = 'menu-tools';
    menuTools.append(progressButton, helpButton);

    gameSection.append(gameTitle, modes, compact, menuTools);

    // --- Вкладка «Создатель проекта» ---
    const creatorSection = makePanel('menu-section-creator');
    creatorSection.dataset.menuPanel = 'creator';
    const creatorCard = document.createElement('div');
    creatorCard.className = 'creator-card';
    const creatorPhoto = document.createElement('div');
    creatorPhoto.className = 'creator-photo';
    const creatorEmblem = document.createElement('img');
    creatorEmblem.className = 'creator-emblem';
    creatorEmblem.src = EMBLEM_512_URL;
    creatorEmblem.width = 112;
    creatorEmblem.height = 112;
    creatorEmblem.alt = 'Эмблема SNAKE ARENA: HYPER EVOLUTION';
    creatorEmblem.decoding = 'async';
    creatorPhoto.append(creatorEmblem);
    const creatorHeading = document.createElement('div');
    creatorHeading.className = 'creator-heading';
    const creatorBadge = document.createElement('span');
    creatorBadge.className = 'creator-badge';
    creatorBadge.textContent = 'Creator Edition';
    const creatorTitle = document.createElement('h2');
    creatorTitle.className = 'creator-title';
    creatorTitle.textContent = 'Создатель проекта';
    const creatorCaption = document.createElement('p');
    creatorCaption.className = 'creator-caption';
    creatorCaption.textContent = `Руководитель и создатель проекта — ${CREATOR_NAME}`;
    creatorHeading.append(creatorBadge, creatorTitle, creatorCaption);
    creatorCard.append(creatorPhoto, creatorHeading);

    const statsGrid = document.createElement('div');
    statsGrid.className = 'creator-stats';
    for (let i = 0; i < CREATOR_TILE_LABELS.length; i++) {
      const tile = document.createElement('div');
      tile.className = 'creator-stat';
      const label = document.createElement('span');
      label.className = 'creator-stat-label';
      label.textContent = CREATOR_TILE_LABELS[i] as string;
      const value = document.createElement('strong');
      value.className = 'creator-stat-value';
      value.textContent = '0';
      this.creatorValueEls.push(value);
      tile.append(label, value);
      statsGrid.append(tile);
    }

    const creatorCampaign = document.createElement('div');
    creatorCampaign.className = 'creator-campaign';
    const campaignHead = document.createElement('div');
    campaignHead.className = 'creator-campaign-head';
    const campaignLabel = document.createElement('span');
    campaignLabel.textContent = 'Прогресс кампании';
    const campaignValue = document.createElement('strong');
    campaignValue.textContent = 'Уровень 1/6';
    this.creatorCampaignLabel = campaignValue;
    campaignHead.append(campaignLabel, campaignValue);
    const campaignBar = document.createElement('div');
    campaignBar.className = 'creator-campaign-bar';
    const campaignFill = document.createElement('i');
    campaignFill.style.width = '16.67%';
    campaignBar.append(campaignFill);
    this.creatorCampaignFill = campaignFill;
    creatorCampaign.append(campaignHead, campaignBar);

    creatorSection.append(creatorCard, statsGrid, creatorCampaign);

    // --- Вкладка «Гараж» ---
    const garageSection = makePanel('menu-section-garage');
    garageSection.dataset.menuPanel = 'garage';
    const garageTitle = document.createElement('h2');
    garageTitle.className = 'menu-heading';
    garageTitle.textContent = 'Гараж';
    const garageText = document.createElement('p');
    garageText.className = 'menu-text';
    garageText.textContent =
      'Апгрейды, 11 скинов в 5 рангах и наборы еды. Покупки идут за монеты, заработанные в забегах.';
    const garageButton = document.createElement('button');
    garageButton.type = 'button';
    garageButton.className = 'menu-secondary-button';
    garageButton.dataset.menuAction = 'open-garage';
    garageButton.textContent = 'Открыть гараж';
    garageButton.addEventListener('click', this.onOpenGarageClick);
    garageSection.append(garageTitle, garageText, garageButton);

    // --- Вкладка «Настройки» ---
    const settingsSection = makePanel('menu-section-settings');
    settingsSection.dataset.menuPanel = 'settings';
    const settingsTitle = document.createElement('h2');
    settingsTitle.className = 'menu-heading';
    settingsTitle.textContent = 'Настройки';
    const settingsText = document.createElement('p');
    settingsText.className = 'menu-text';
    settingsText.textContent =
      'Звук, вибрация, качество графики, набор еды и режим управления. Всё сохраняется автоматически.';
    const settingsButton = document.createElement('button');
    settingsButton.type = 'button';
    settingsButton.className = 'menu-secondary-button';
    settingsButton.dataset.menuAction = 'open-settings';
    settingsButton.textContent = 'Открыть настройки';
    settingsButton.addEventListener('click', this.onOpenSettingsClick);
    const updatesWrap = document.createElement('div');
    updatesWrap.className = 'menu-updates';
    this.updates = new UpdatesSlot({
      controller: callbacks.updates,
      variant: 'menu',
      version: APP_VERSION,
      onUiClick: callbacks.onUiClick,
    });
    updatesWrap.append(this.updates.element);
    settingsSection.append(settingsTitle, settingsText, settingsButton);

    body.append(gameSection, creatorSection, garageSection, settingsSection);
    this.sections.push(gameSection, creatorSection, garageSection, settingsSection);

    const footer = document.createElement('footer');
    footer.className = 'menu-footer';
    const version = document.createElement('span');
    version.className = 'menu-version';
    version.textContent = `Версия ${APP_VERSION}`;
    const hint = document.createElement('span');
    hint.className = 'menu-footer-hint';
    hint.textContent = 'Быстрый старт: выбери режим и нажми «Играть»';
    footer.append(version, hint);

    panel.append(header, tabs, updatesWrap, body, footer);
    overlay.append(panel);
    host.append(overlay);

    this.overlay = overlay;
    this.panel = panel;
    this.coinsValue = coinsValue ?? document.createElement('strong');
    this.syncTab();
  }

  get isOpen(): boolean {
    return this.state.isOpen;
  }

  get activeTab(): MenuTabId {
    return this.state.activeTab;
  }

  setData(data: SaveData): void {
    this.data = data;
    this.coinsValue.textContent = String(data.coins);
    this.syncHeader(data);
    const stats = creatorStats(data);
    const values: readonly string[] = [
      String(stats.coins),
      String(stats.runs),
      String(stats.kills),
      String(stats.bosses),
      `${Math.round(stats.maxLength)} px`,
      `${stats.skinsUnlocked}/${stats.skinsTotal}`,
      `${Math.round(stats.best.classicMass)} px`,
      String(stats.best.blitzScore),
      `${stats.best.campaignLevel}/6`,
      String(stats.crystals),
    ];
    for (let i = 0; i < this.creatorValueEls.length; i++) {
      const el = this.creatorValueEls[i] as HTMLSpanElement;
      el.textContent = values[i] ?? '0';
    }
    this.creatorCampaignLabel.textContent =
      `Уровень ${stats.campaign.level}/6` + (stats.campaign.complete ? ' · пройдена' : '');
    const progress = stats.campaign.complete
      ? 1
      : Math.max(0, Math.min(1, stats.campaign.level / 6));
    this.creatorCampaignFill.style.width = `${(progress * 100).toFixed(2)}%`;
    this.campaignLevelLabel.textContent =
      `Уровень ${data.campaign.level}/6 · ★ ${totalStars(data.stageStars)}/${TOTAL_MAX_STARS}`;
    this.renderSkinOptions();
    this.foodSelect.value = data.selectedFood;
  }

  setCoins(coins: number): void {
    if (this.data.coins === coins) return;
    this.data = { ...this.data, coins };
    this.coinsValue.textContent = String(coins);
    const coinsTile = this.creatorValueEls[0];
    if (coinsTile !== undefined) coinsTile.textContent = String(coins);
  }

  /** Состояние aria-expanded для кнопок кликабельной шапки. */
  setHeaderExpanded(section: HeaderInfoSection | null): void {
    for (let i = 0; i < HEADER_SECTIONS.length; i++) {
      const id = HEADER_SECTIONS[i] as HeaderInfoSection;
      const button = this.headerButtons[id];
      if (button === undefined) continue;
      button.setAttribute('aria-expanded', id === section ? 'true' : 'false');
    }
  }

  private syncHeader(data: SaveData): void {
    const summary = menuHeaderSummary(data);
    const rank = this.headerValues.rank;
    if (rank !== undefined) rank.textContent = `${summary.rankTitle} · ${summary.trophies}`;
    const pilot = this.headerValues.pilot;
    if (pilot !== undefined) pilot.textContent = `Ур. ${summary.pilotLevel}/50`;
    const stars = this.headerValues.stars;
    if (stars !== undefined) stars.textContent = `${summary.stars}/${summary.maxStars} ★`;
    const coins = this.headerValues.coins;
    if (coins !== undefined) coins.textContent = String(summary.coins);
  }

  open(tab?: MenuTabId): void {
    this.state.open(tab);
    this.overlay.hidden = false;
    this.panel.classList.add('is-open');
    this.syncTab();
  }

  close(): void {
    if (!this.state.isOpen) return;
    this.state.close();
    this.overlay.hidden = true;
    this.panel.classList.remove('is-open');
  }

  showTab(tab: MenuTabId): void {
    if (!isMenuTabId(tab)) return;
    this.state.setTab(tab);
    this.syncTab();
  }

  destroy(): void {
    this.gameModes.removeEventListener('click', this.onModesClick);
    this.skinSelect.removeEventListener('change', this.onSkinChange);
    this.foodSelect.removeEventListener('change', this.onFoodChange);
    this.updates.destroy();
    this.overlay.remove();
  }

  private syncTab(): void {
    const active = this.state.activeTab;
    for (let i = 0; i < this.tabButtons.length; i++) {
      const button = this.tabButtons[i] as HTMLButtonElement;
      const selected = button.dataset.menuTab === active;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-selected', selected ? 'true' : 'false');
    }
    for (let i = 0; i < this.sections.length; i++) {
      const section = this.sections[i] as HTMLElement;
      section.hidden = section.dataset.menuPanel !== active;
    }
  }

  private renderSkinOptions(): void {
    const previous = this.data.selectedSkin;
    const nodes: HTMLOptionElement[] = [];
    for (let i = 0; i < SKINS.length; i++) {
      const skin = SKINS[i];
      if (skin === undefined) continue;
      if (!isSkinUnlocked(this.data, skin.id)) continue;
      const option = document.createElement('option');
      option.value = skin.id;
      option.textContent = `${skin.name} · ${skin.rank}`;
      nodes.push(option);
    }
    this.skinSelect.replaceChildren(...nodes);
    this.skinSelect.value = previous;
  }

  private readonly onTabClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>('button[data-menu-tab]');
    const value = button?.dataset.menuTab;
    if (!isMenuTabId(value)) return;
    this.callbacks.onUiClick();
    this.state.setTab(value);
    this.syncTab();
    if (value === 'garage') this.callbacks.onOpenGarage();
    else if (value === 'settings') this.callbacks.onOpenSettings();
  };

  private readonly onModesClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>('button[data-play-mode]');
    const mode = button?.dataset.playMode;
    if (mode !== 'classic' && mode !== 'treasure' && mode !== 'campaign') return;
    this.callbacks.onUiClick();
    this.callbacks.onPlay(mode);
  };

  private readonly onOpenGarageClick = (): void => {
    this.callbacks.onUiClick();
    this.callbacks.onOpenGarage();
  };

  private readonly onOpenSettingsClick = (): void => {
    this.callbacks.onUiClick();
    this.callbacks.onOpenSettings();
  };

  private readonly onOpenProgressClick = (): void => {
    this.callbacks.onUiClick();
    this.callbacks.onOpenProgress();
  };

  private readonly onOpenHelpClick = (): void => {
    this.callbacks.onUiClick();
    if (this.callbacks.onOpenHelp !== undefined) this.callbacks.onOpenHelp();
  };

  private onHeaderStatClick(section: HeaderInfoSection): void {
    this.callbacks.onUiClick();
    if (this.callbacks.onOpenHeaderInfo !== undefined) this.callbacks.onOpenHeaderInfo(section);
  }

  private readonly onSkinChange = (): void => {
    this.callbacks.onUiClick();
    this.callbacks.onSelectSkin(this.skinSelect.value);
    this.skinSelect.value = this.data.selectedSkin;
  };

  private readonly onFoodChange = (): void => {
    this.callbacks.onUiClick();
    const value = this.foodSelect.value;
    if (value === 'crystals' || value === 'neon' || value === 'fruits') {
      this.callbacks.onSelectFood(value);
    }
    this.foodSelect.value = this.data.selectedFood;
  };
}
