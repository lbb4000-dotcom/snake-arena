import { afterEach, describe, expect, it, vi } from 'vitest';
import { Rng } from '../../src/core/rng';
import { buyChest, createDefaultSave, upgradeItem } from '../../src/save';
import { RARITY_TITLES, SLOT_TITLES } from '../../src/game/equipment';
import type { ChestOpenResult } from '../../src/save';
import type { SaveData } from '../../src/save';
import { HeaderInfoOverlay } from '../../src/ui/header-info';
import { HowToPlayOverlay, HOW_TO_PLAY_BLOCKS } from '../../src/ui/how-to-play';
import { ChestRevealOverlay } from '../../src/ui/chest-reveal';
import { MenuOverlay } from '../../src/ui/menu';
import { GarageOverlay } from '../../src/ui/garage';
import type { UpdatesController } from '../../src/ui/updates';

type Listener = (event: unknown) => void;

class FakeClassList {
  private readonly names = new Set<string>();
  add(...names: string[]): void {
    for (const name of names) this.names.add(name);
  }
  remove(...names: string[]): void {
    for (const name of names) this.names.delete(name);
  }
  toggle(name: string, force?: boolean): boolean {
    if (force === undefined) {
      if (this.names.has(name)) {
        this.names.delete(name);
        return false;
      }
      this.names.add(name);
      return true;
    }
    if (force) this.names.add(name);
    else this.names.delete(name);
    return force;
  }
  contains(name: string): boolean {
    return this.names.has(name);
  }
}

class FakeStyle {
  private readonly props = new Map<string, string>();
  width = '';
  setProperty(name: string, value: string): void {
    this.props.set(name, value);
  }
  getProperty(name: string): string {
    return this.props.get(name) ?? '';
  }
}

class FakeElement {
  readonly tagName: string;
  readonly dataset: Record<string, string> = {};
  readonly classList = new FakeClassList();
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  readonly listeners = new Map<string, Set<Listener>>();
  readonly style = new FakeStyle();
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  disabled = false;
  title = '';
  focused = false;
  removed = false;
  offsetWidth = 0;
  src = '';
  alt = '';
  decoding = '';
  width = 0;
  height = 0;
  value = '';
  parent: FakeElement | null = null;

  constructor(tagName: string) {
    this.tagName = tagName;
  }
  append(...nodes: FakeElement[]): void {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes: FakeElement[]): void {
    this.children.length = 0;
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }
  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (set === undefined) {
      set = new Set<Listener>();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }
  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  focus(): void {
    this.focused = true;
  }
  remove(): void {
    this.removed = true;
  }
  closest(_selector: string): FakeElement | null {
    return null;
  }
  emit(type: string, event: unknown = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ target: this, stopPropagation: () => undefined, ...(event as object) });
    }
  }
  asHTMLElement(): HTMLElement {
    return this as unknown as HTMLElement;
  }
}

function allByClass(root: FakeElement, className: string, out: FakeElement[] = []): FakeElement[] {
  if (root.className.split(/\s+/).includes(className)) out.push(root);
  for (const child of root.children) allByClass(child, className, out);
  return out;
}

function findAllByData(root: FakeElement, key: string, value: string, out: FakeElement[] = []): FakeElement[] {
  if (root.dataset[key] === value) out.push(root);
  for (const child of root.children) findAllByData(child, key, value, out);
  return out;
}

function findByData(root: FakeElement, key: string, value: string): FakeElement | null {
  if (root.dataset[key] === value) return root;
  for (const child of root.children) {
    const found = findByData(child, key, value);
    if (found !== null) return found;
  }
  return null;
}

function findByClass(root: FakeElement, className: string): FakeElement | null {
  return allByClass(root, className)[0] ?? null;
}

function stubDocument(): void {
  vi.stubGlobal('document', {
    createElement: (tagName: string): FakeElement => new FakeElement(tagName),
  });
}

function updatesStub(): UpdatesController {
  return {
    currentVersion: '1.1.0',
    support: 'unsupported',
    listStatus: 'idle',
    listError: null,
    actionMessage: null,
    bundles: [],
    state: { kind: 'unsupported' },
    subscribe: () => () => undefined,
    check: () => Promise.resolve(),
    update: () => Promise.resolve(),
    dismiss: () => undefined,
    rollback: () => Promise.resolve(),
    reset: () => Promise.resolve(),
    refreshBundles: () => Promise.resolve(),
  } as unknown as UpdatesController;
}

function sampleSave(): SaveData {
  const base = createDefaultSave();
  return {
    ...base,
    coins: 500,
    trophies: 300,
    xp: 130,
    pilotLevel: 2,
    stageStars: [3, 2, 1, 0, 0, 0],
    campaign: { level: 3, complete: false },
    chests: { common: 2, golden: 1 },
    chestPity: 2,
    claimedStarChests: [6],
    claimedTrophyRewards: [100],
    inventory: {
      items: { 'plasma-fangs:common:2': 1, 'titan-aegis:legendary:1': 1 },
    },
    equipped: { slots: { weapon: 'plasma-fangs:common:2' } },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('HeaderInfoOverlay: подробные окна кликабельной шапки', () => {
  it('4 раздела: звания и Дорога Кубков, Пилот, звёзды и сундуки, монеты и сундуки', () => {
    stubDocument();
    const host = new FakeElement('div');
    const events: string[] = [];
    const overlay = new HeaderInfoOverlay(host.asHTMLElement(), {
      onUiClick: () => events.push('ui'),
      onOpen: () => events.push('open'),
      onClose: () => events.push('close'),
    });
    overlay.setData(sampleSave());
    expect(overlay.isOpen).toBe(false);
    overlay.open('rank');
    expect(overlay.isOpen).toBe(true);
    const root = host.children[0] as FakeElement;
    expect(root.hidden).toBe(false);
    expect(findByClass(host, 'header-info-title')?.textContent).toBe('Звание и Кубки');
    expect(findByClass(host, 'header-info-rank-current')?.textContent).toBe('Охотник');
    expect(findByClass(host, 'header-info-trophies')?.textContent).toBe('Кубки: 300');
    expect(allByClass(host, 'header-rank-row')).toHaveLength(7);
    expect(findByData(host, 'rank', 'hunter')?.classList.contains('is-current')).toBe(true);
    expect(allByClass(host, 'header-road-row')).toHaveLength(6);
    expect(findByData(host, 'threshold', '100')?.classList.contains('is-claimed')).toBe(true);
    expect(findByData(host, 'threshold', '100')?.children.some((c) => c.textContent === 'Получено')).toBe(true);
    expect(findByData(host, 'threshold', '1500')?.children.some((c) => c.textContent?.includes('Реактор «Сверхновая»'))).toBe(true);

    overlay.open('pilot');
    expect(findByClass(host, 'header-info-title')?.textContent).toBe('Уровень Пилота');
    expect(findByClass(host, 'header-info-pilot-level')?.textContent).toBe('Пилот Ур. 2/50');
    expect(findByClass(host, 'header-info-pilot-xp')?.textContent).toContain('30/125');
    expect(findByClass(host, 'header-info-pilot-bonus')?.textContent).toBe('Бонус к монетам: +1%');
    expect(findByClass(host, 'header-info-chest-common')?.textContent).toBe('Обычные сундуки: 2');
    expect(findByClass(host, 'header-info-chest-golden')?.textContent).toBe('Золотые сундуки: 1');

    overlay.open('stars');
    expect(findByClass(host, 'header-info-stars')?.textContent).toBe('Звёзды: 6/18');
    expect(allByClass(host, 'header-star-level')).toHaveLength(6);
    expect(allByClass(host, 'header-star-chest')).toHaveLength(3);
    expect(findByData(host, 'threshold', '6')?.classList.contains('is-claimed')).toBe(true);
    expect(findByData(host, 'threshold', '16')?.children.some((c) => c.textContent?.includes('Эгида Титана'))).toBe(true);

    overlay.open('coins');
    expect(findByClass(host, 'header-info-coins-balance')?.textContent).toBe('Баланс: 500 монет');
    const prices = allByClass(host, 'header-info-chest-price').map((el) => el.textContent);
    expect(prices[0]).toContain('120');
    expect(prices[1]).toContain('320');
    expect(findByClass(host, 'header-info-pity')?.textContent).toContain('2/4');

    const close = findByClass(host, 'header-info-close');
    close?.emit('click');
    expect(overlay.isOpen).toBe(false);
    expect(root.hidden).toBe(true);
    expect(events).toContain('open');
    expect(events).toContain('close');
    expect(events).toContain('ui');
    overlay.open('rank');
    root.emit('click'); // клик по фону закрывает
    expect(overlay.isOpen).toBe(false);
    overlay.destroy();
  });
});

describe('HowToPlayOverlay: «? Как играть» с 8 блоками правил', () => {
  it('открывается/закрывается, содержит все темы и не ломает колбэки', () => {
    stubDocument();
    const host = new FakeElement('div');
    const events: string[] = [];
    const overlay = new HowToPlayOverlay(host.asHTMLElement(), {
      onOpen: () => events.push('open'),
      onClose: () => events.push('close'),
      onUiClick: () => events.push('ui'),
    });
    expect(HOW_TO_PLAY_BLOCKS).toHaveLength(8);
    expect(HOW_TO_PLAY_BLOCKS.map((b) => b.id)).toEqual([
      'controls',
      'loot',
      'evolution',
      'bosses',
      'perks',
      'contracts',
      'garage',
      'updates',
    ]);
    overlay.open();
    expect(overlay.isOpen).toBe(true);
    const root = host.children[0] as FakeElement;
    expect(root.hidden).toBe(false);
    expect(findByClass(host, 'howto-title')?.textContent).toBe('? КАК ИГРАТЬ');
    expect(allByClass(host, 'howto-block')).toHaveLength(8);
    const text = allByClass(host, 'howto-block-line')
      .map((el) => el.textContent)
      .join(' ');
    expect(text).toContain('BOOST');
    expect(text).toContain('Квантовый Клинок Всевластия');
    expect(text).toContain('16★');
    expect(text).toContain('1500 Кубков');
    expect(text).toContain('Золотой сундук');
    expect(findByClass(host, 'howto-close')?.getAttribute('aria-label')).toContain('Как играть');
    overlay.open();
    expect(events.filter((e) => e === 'open')).toHaveLength(1);
    findByClass(host, 'howto-close')?.emit('click');
    expect(overlay.isOpen).toBe(false);
    expect(root.hidden).toBe(true);
    overlay.open();
    root.emit('click');
    expect(overlay.isOpen).toBe(false);
    expect(events.filter((e) => e === 'close')).toHaveLength(2);
    expect(events).toContain('ui');
    overlay.destroy();
    expect(root.removed).toBe(true);
  });
});

describe('ChestRevealOverlay: яркий экран открытия сундука', () => {
  it('показывает редкость, предмет, ТТХ, счётчик pity, гарантию и спутника', () => {
    stubDocument();
    const host = new FakeElement('div');
    const events: string[] = [];
    const overlay = new ChestRevealOverlay(host.asHTMLElement(), {
      onClose: () => events.push('close'),
      onUiClick: () => events.push('ui'),
    });
    const save: SaveData = { ...createDefaultSave(), coins: 1000, chestPity: 3 };
    const outcome = buyChest(save, 'golden', new Rng(555));
    if (outcome === null) throw new Error('сундук не открылся');
    overlay.open(outcome.result);
    expect(overlay.isOpen).toBe(true);
    const panel = findByClass(host, 'chest-reveal-panel');
    expect(panel?.dataset.rarity).toBe(outcome.result.rarity);
    expect(panel?.dataset.item).toBe(outcome.result.itemId);
    expect(findByClass(host, 'chest-reveal-title')?.textContent).toBe('ЗОЛОТОЙ СУНДУК ОТКРЫТ!');
    expect(findByClass(host, 'chest-reveal-item')?.textContent).toBe(outcome.result.itemTitle);
    const rarityLine = findByClass(host, 'chest-reveal-rarity')?.textContent ?? '';
    // Строка «редкость · слот»: точное название слота, название предмета отдельно.
    expect(rarityLine).toBe(`${RARITY_TITLES[outcome.result.rarity]} · ${outcome.result.slotTitle}`);
    expect(rarityLine).not.toContain(outcome.result.itemTitle);
    expect(findByClass(host, 'chest-reveal-slot')?.textContent).toBe(
      `Слот: ${outcome.result.slotTitle} · Ур. 1/5`,
    );
    expect(findByClass(host, 'chest-reveal-pity')?.textContent).toContain(`${outcome.result.pityAfter}/4`);
    expect(findByClass(host, 'chest-reveal-guaranteed')?.hidden).toBe(true);
    expect(findByClass(host, 'chest-reveal-companion')?.hidden).toBe(true);
    findByClass(host, 'chest-reveal-close')?.emit('click');
    expect(overlay.isOpen).toBe(false);
    expect(events).toEqual(['ui', 'close']);

    // Точные названия слотов для всех 4 слотов (без дублирования предмета).
    const slots: readonly ['weapon' | 'armor' | 'tail' | 'core', string, number][] = [
      ['weapon', 'Оружие носа', 0],
      ['armor', 'Броня корпуса', 3],
      ['tail', 'Хвостовой реактор', 6],
      ['core', 'Квантовое ядро', 9],
    ];
    for (const [slot, slotTitle, itemIndex] of slots) {
      expect(SLOT_TITLES[slot]).toBe(slotTitle);
      overlay.open({
        ...outcome.result,
        rarity: 'epic',
        rarityIndex: 2,
        itemIndex,
        itemTitle: `Предмет ${slot}`,
        slotTitle,
      });
      expect(findByClass(host, 'chest-reveal-rarity')?.textContent).toBe(`Эпик · ${slotTitle}`);
      expect(findByClass(host, 'chest-reveal-item')?.textContent).toBe(`Предмет ${slot}`);
      expect(findByClass(host, 'chest-reveal-rarity')?.textContent).not.toContain(`Предмет ${slot}`);
      expect(findByClass(host, 'chest-reveal-slot')?.textContent).toContain(`Слот: ${slotTitle}`);
    }
    overlay.close();
    events.length = 0;

    const guaranteed: ChestOpenResult = {
      ...outcome.result,
      rarity: 'legendary',
      rarityIndex: 3,
      guaranteed: true,
      companionId: 'spark-moth',
      companionTitle: 'Искра',
      pityAfter: 0,
    };
    overlay.open(guaranteed);
    expect(panel?.dataset.guaranteed).toBe('1');
    expect(findByClass(host, 'chest-reveal-guaranteed')?.hidden).toBe(false);
    expect(findByClass(host, 'chest-reveal-companion')?.hidden).toBe(false);
    expect(findByClass(host, 'chest-reveal-companion')?.textContent).toBe('Открыт спутник: Искра');
    expect(findByClass(host, 'chest-reveal-pity')?.textContent).toContain('0/4');
    // Клик по фону закрывает экран сундука.
    const overlayRoot = host.children[0] as FakeElement;
    overlayRoot.emit('click');
    expect(overlay.isOpen).toBe(false);
    expect(events).toEqual(['ui', 'close']);
    overlay.close();
    overlay.destroy();
  });
});

describe('MenuOverlay 7В: кликабельная шапка и кнопка «? Как играть»', () => {
  it('4 кнопки шапки с данными 7Б открывают окна, help-кнопка вызывает onOpenHelp', () => {
    stubDocument();
    const host = new FakeElement('div');
    const headerCalls: string[] = [];
    let helpCalls = 0;
    const overlay = new MenuOverlay(host.asHTMLElement(), {
      onPlay: () => undefined,
      onOpenGarage: () => undefined,
      onOpenSettings: () => undefined,
      onSelectSkin: () => undefined,
      onSelectFood: () => undefined,
      onOpenProgress: () => undefined,
      onOpenHeaderInfo: (section) => headerCalls.push(section),
      onOpenHelp: () => {
        helpCalls++;
      },
      updates: updatesStub(),
      onUiClick: () => undefined,
    });
    overlay.setData(sampleSave());
    const root = host.children[0] as FakeElement;
    const stats = allByClass(root, 'menu-header-stat');
    expect(stats).toHaveLength(4);
    const values = stats.map((button) => button.children[1]?.textContent);
    expect(values).toEqual(['Охотник · 300', 'Ур. 2/50', '6/18 ★', '500']);
    const coins = findByData(root, 'headerStat', 'coins');
    expect((coins?.className ?? '').split(' ')).toContain('menu-coins');
    expect(coins?.children[1]?.tagName).toBe('strong');
    expect(coins?.getAttribute('aria-haspopup')).toBe('dialog');

    findByData(root, 'headerStat', 'rank')?.emit('click');
    findByData(root, 'headerStat', 'pilot')?.emit('click');
    findByData(root, 'headerStat', 'stars')?.emit('click');
    findByData(root, 'headerStat', 'coins')?.emit('click');
    expect(headerCalls).toEqual(['rank', 'pilot', 'stars', 'coins']);
    overlay.setHeaderExpanded('pilot');
    expect(findByData(root, 'headerStat', 'pilot')?.getAttribute('aria-expanded')).toBe('true');
    expect(findByData(root, 'headerStat', 'rank')?.getAttribute('aria-expanded')).toBe('false');
    overlay.setHeaderExpanded(null);
    expect(findByData(root, 'headerStat', 'pilot')?.getAttribute('aria-expanded')).toBe('false');

    const help = findByData(root, 'menuAction', 'open-help');
    expect(help?.textContent).toBe('? Как играть');
    help?.emit('click');
    expect(helpCalls).toBe(1);

    overlay.setCoins(777);
    expect(findByData(root, 'headerStat', 'coins')?.children[1]?.textContent).toBe('777');
    overlay.open();
    overlay.destroy();
  });
});

describe('GarageOverlay 7В: экипировка, сундуки, витрина и экран сундука', () => {
  function setupGarage() {
    stubDocument();
    const windowListeners = new Map<string, Set<Listener>>();
    vi.stubGlobal('window', {
      addEventListener: (type: string, listener: Listener) => {
        let set = windowListeners.get(type);
        if (set === undefined) {
          set = new Set<Listener>();
          windowListeners.set(type, set);
        }
        set.add(listener);
      },
      removeEventListener: (type: string, listener: Listener) => {
        windowListeners.get(type)?.delete(listener);
      },
    });
    const emitWindow = (type: string, event: unknown): void => {
      for (const listener of windowListeners.get(type) ?? []) listener(event);
    };
    const host = new FakeElement('div');
    const calls: string[] = [];
    const garage = new GarageOverlay(host.asHTMLElement(), {
      onBuyUpgrade: (id) => calls.push(`upgrade:${id}`),
      onUnlockSkin: (id) => calls.push(`skin:${id}`),
      onSelectSkin: (id) => calls.push(`select-skin:${id}`),
      onSelectFood: (food) => calls.push(`food:${food}`),
      onSelectCompanion: (id) => calls.push(`companion:${id}`),
      onEquipItem: (key) => calls.push(`equip:${key}`),
      onUnequipSlot: (slot) => calls.push(`unequip:${slot}`),
      onUpgradeItem: (key) => calls.push(`item-upgrade:${key}`),
      onMergeItems: (key) => calls.push(`merge:${key}`),
      onBuyChest: (kind) => calls.push(`buy-chest:${kind}`),
      onOpenChestToken: (kind) => calls.push(`open-chest:${kind}`),
      onOpen: () => calls.push('open'),
      onClose: () => calls.push('close'),
    });
    return { host, calls, garage, emitWindow };
  }

  it('рисует слоты, инвентарь с кнопками, сундуки с pity и 4 реликвии Витрины Мечты', () => {
    const { host, calls, garage } = setupGarage();
    const save = sampleSave();
    save.inventory = {
      items: {
        'plasma-fangs:common:2': 3,
        'titan-aegis:legendary:1': 1,
      },
    };
    save.coins = 500;
    garage.setData(save);
    expect(allByClass(host, 'garage-equip-slot')).toHaveLength(4);
    const weaponSlot = findByData(host, 'slot', 'weapon');
    expect(weaponSlot?.classList.contains('is-filled')).toBe(true);
    expect(findByClass(weaponSlot as FakeElement, 'garage-equip-slot-value')?.textContent).toContain(
      'Плазменные Клыки · Обычный · Ур. 2/5',
    );
    const items = allByClass(host, 'garage-item');
    expect(items).toHaveLength(2);
    const fangs = findAllByData(host, 'key', 'plasma-fangs:common:2').find((el) =>
      el.className.split(' ').includes('garage-item'),
    );
    expect(fangs?.dataset.rarity).toBe('common');
    expect(findByClass(fangs as FakeElement, 'garage-item-meta')?.textContent).toContain('×3');
    expect(findByClass(fangs as FakeElement, 'garage-item-stats')?.textContent).toContain('Урон');
    expect(findByClass(fangs as FakeElement, 'garage-item-equip')?.disabled).toBe(true);
    expect(findByClass(fangs as FakeElement, 'garage-item-upgrade')?.textContent).toBe('Ур. +1 · 120');
    const mergeButton = findByClass(fangs as FakeElement, 'garage-item-merge');
    expect(mergeButton?.disabled).toBe(false);
    expect(mergeButton?.textContent).toContain('Обычный → Редкий');
    const aegis = findAllByData(host, 'key', 'titan-aegis:legendary:1').find((el) =>
      el.className.split(' ').includes('garage-item'),
    );
    expect(findByClass(aegis as FakeElement, 'garage-item-merge')?.disabled).toBe(true);

    // Клик по кнопкам внутри секции экипировки (делегирование).
    const equipmentSection = findByClass(host, 'garage-section-equipment') as FakeElement;
    const fakeButton = (action: string, key: string, slot = ''): FakeElement => {
      const button = new FakeElement('button');
      button.dataset.action = action;
      button.dataset.key = key;
      if (slot !== '') button.dataset.slot = slot;
      button.closest = ((selector: string) =>
        selector === 'button[data-action]' ? button : null) as FakeElement['closest'];
      return button;
    };
    equipmentSection.emit('click', { target: fakeButton('merge-items', 'plasma-fangs:common:2') });
    equipmentSection.emit('click', { target: fakeButton('upgrade-item', 'plasma-fangs:common:2') });
    equipmentSection.emit('click', { target: fakeButton('equip-item', 'titan-aegis:legendary:1') });
    equipmentSection.emit('click', { target: fakeButton('unequip-slot', '', 'weapon') });

    const chests = allByClass(host, 'garage-chest');
    expect(chests).toHaveLength(2);
    expect(findByData(host, 'kind', 'common')?.children.some((c) => c.textContent === 'Обычный сундук')).toBe(true);
    expect(findByData(host, 'kind', 'golden')?.children.some((c) => c.textContent === '320 монет')).toBe(true);
    expect(findByClass(host, 'garage-chest-pity')?.textContent).toBe(
      'Гарантия Золотого сундука: 2/4 · осталось 3 золотых до Эпик/Легенды',
    );
    const chestsSection = findByClass(host, 'garage-chests') as FakeElement;
    const chestButton = (action: string, kind: string): FakeElement => {
      const button = new FakeElement('button');
      button.dataset.action = action;
      button.dataset.kind = kind;
      button.closest = ((selector: string) =>
        selector === 'button[data-action]' ? button : null) as FakeElement['closest'];
      return button;
    };
    chestsSection.emit('click', { target: chestButton('buy-chest', 'golden') });
    chestsSection.emit('click', { target: chestButton('open-chest', 'common') });

    const relics = allByClass(host, 'relic-card');
    expect(relics).toHaveLength(4);
    expect(relics.map((card) => card.dataset.item)).toEqual([
      'quantum-blade',
      'titan-aegis',
      'supernova-reactor',
      'metatron-heart',
    ]);
    const relicCard = (item: string): FakeElement | undefined =>
      findAllByData(host, 'item', item).find((el) => el.className.split(' ').includes('relic-card'));
    const aegisCard = relicCard('titan-aegis');
    expect(aegisCard?.classList.contains('is-owned')).toBe(true);
    expect(findByClass(aegisCard as FakeElement, 'relic-card-path')?.textContent).toContain('16★');
    expect(findByClass(relicCard('supernova-reactor') as FakeElement, 'relic-card-path')?.textContent).toContain('1500');

    expect(calls).toEqual([
      'merge:plasma-fangs:common:2',
      'item-upgrade:plasma-fangs:common:2',
      'equip:titan-aegis:legendary:1',
      'unequip:weapon',
      'buy-chest:golden',
      'open-chest:common',
    ]);

    const outcome = buyChest({ ...createDefaultSave(), coins: 500 }, 'common', new Rng(9));
    if (outcome === null) throw new Error('сундук не открылся');
    garage.showChestReveal(outcome.result);
    expect(garage.chestRevealOpen).toBe(true);
    const reveal = findByClass(host, 'chest-reveal-overlay');
    expect(reveal?.hidden).toBe(false);
    garage.destroy();
  });

  it('Escape при открытом сундуке закрывает сначала ChestReveal, гараж остаётся открытым', () => {
    const { host, calls, garage, emitWindow } = setupGarage();
    garage.setData(sampleSave());
    garage.open();
    const outcome = buyChest({ ...createDefaultSave(), coins: 500 }, 'common', new Rng(9));
    if (outcome === null) throw new Error('сундук не открылся');
    garage.showChestReveal(outcome.result);
    expect(garage.isOpen).toBe(true);
    expect(garage.chestRevealOpen).toBe(true);
    const reveal = findByClass(host, 'chest-reveal-overlay');
    let prevented = 0;
    emitWindow('keydown', {
      key: 'Escape',
      preventDefault: () => {
        prevented++;
      },
    });
    expect(prevented).toBe(1);
    expect(garage.chestRevealOpen).toBe(false);
    expect(reveal?.hidden).toBe(true);
    expect(garage.isOpen).toBe(true);
    expect(calls).toContain('open');
    expect(calls).not.toContain('close');
    // Повторный Escape закрывает уже гараж.
    emitWindow('keydown', {
      key: 'Escape',
      preventDefault: () => {
        prevented++;
      },
    });
    expect(garage.isOpen).toBe(false);
    expect(calls).toContain('close');
    expect(garage.chestRevealOpen).toBe(false);
    garage.destroy();
  });

  it('клик по фону сундука и closeChestReveal закрывают только экран сундука', () => {
    const { host, calls, garage } = setupGarage();
    garage.setData(sampleSave());
    garage.open();
    const outcome = buyChest({ ...createDefaultSave(), coins: 500 }, 'golden', new Rng(17));
    if (outcome === null) throw new Error('сундук не открылся');
    garage.showChestReveal(outcome.result);
    const reveal = findByClass(host, 'chest-reveal-overlay');
    expect(reveal?.hidden).toBe(false);
    // Клик по самому оверлею (фон) — цель события overlay, не панель.
    reveal?.emit('click');
    expect(garage.chestRevealOpen).toBe(false);
    expect(reveal?.hidden).toBe(true);
    expect(garage.isOpen).toBe(true);
    expect(calls).not.toContain('close');
    // Повторное открытие и закрытие методом garage.closeChestReveal().
    garage.showChestReveal(outcome.result);
    expect(garage.chestRevealOpen).toBe(true);
    garage.closeChestReveal();
    expect(garage.chestRevealOpen).toBe(false);
    expect(garage.isOpen).toBe(true);
    // Закрытие гаража закрывает и экран сундука, если он был открыт.
    garage.showChestReveal(outcome.result);
    garage.close();
    expect(garage.chestRevealOpen).toBe(false);
    expect(garage.isOpen).toBe(false);
    expect(calls).toContain('close');
    garage.destroy();
  });

  it('Витрина Мечты: после прокачки Легенды статус «Получено» сохраняется', () => {
    const { host, garage } = setupGarage();
    const base = sampleSave();
    // Эгида Титана Легенда Ур. 1 → прокачка до Ур. 2 (ключ :legendary:2).
    const upgraded = upgradeItem(base, 'titan-aegis:legendary:1');
    expect(upgraded).not.toBeNull();
    if (upgraded === null) return;
    expect(upgraded.inventory.items['titan-aegis:legendary:1']).toBeUndefined();
    expect(upgraded.inventory.items['titan-aegis:legendary:2']).toBe(1);
    garage.setData(upgraded);
    const findRelic = (item: string): FakeElement | undefined =>
      findAllByData(host, 'item', item).find((el) => el.className.split(' ').includes('relic-card'));
    const aegisCard = findRelic('titan-aegis');
    expect(aegisCard?.classList.contains('is-owned')).toBe(true);
    expect(findByClass(aegisCard as FakeElement, 'relic-card-state')?.textContent).toBe('Получено');
    // Уровень 5 тоже считается полученной Легендарной версией.
    garage.setData({
      ...base,
      inventory: {
        items: {
          'titan-aegis:legendary:5': 1,
          'quantum-blade:legendary:3': 1,
        },
      },
    });
    expect(findRelic('titan-aegis')?.classList.contains('is-owned')).toBe(true);
    expect(findRelic('quantum-blade')?.classList.contains('is-owned')).toBe(true);
    expect(findRelic('supernova-reactor')?.classList.contains('is-owned')).toBe(false);
    expect(findRelic('metatron-heart')?.classList.contains('is-owned')).toBe(false);
    // Не-Легендарная версия не даёт статус «Получено».
    garage.setData({
      ...base,
      inventory: { items: { 'titan-aegis:epic:5': 1, 'supernova-reactor:rare:1': 3 } },
    });
    expect(findRelic('titan-aegis')?.classList.contains('is-owned')).toBe(false);
    expect(findRelic('supernova-reactor')?.classList.contains('is-owned')).toBe(false);
    garage.destroy();
  });
});
