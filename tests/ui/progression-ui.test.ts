import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerkChoiceOverlay } from '../../src/ui/perks';
import { ProgressionOverlay } from '../../src/ui/progression';
import { ProgressHud } from '../../src/ui/progress-hud';
import { ContractEventCursor } from '../../src/ui/contract-events';
import { createDefaultSave } from '../../src/save';
import type { SaveData } from '../../src/save';
import { ContractTracker } from '../../src/game/contracts';
import type { ContractState } from '../../src/game/contracts';
import { PERK_DEFINITIONS } from '../../src/game/perks';
import { isModalOpen, resolvePauseKeyAction, shouldAutoPauseOnHidden } from '../../src/ui/pause-state';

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

  constructor(tagName: string) {
    this.tagName = tagName;
  }
  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: FakeElement[]): void {
    this.children.length = 0;
    this.children.push(...nodes);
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
  emit(type: string, event: unknown = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ target: this, stopPropagation: () => undefined, ...(event as object) });
    }
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    const out: FakeElement[] = [];
    collectMatches(this, selector, out);
    return out;
  }
  closest(selector: string): FakeElement | null {
    if (matchesSelector(this, selector)) return this;
    return null;
  }
  asHTMLElement(): HTMLElement {
    return this as unknown as HTMLElement;
  }
}

function matchesSelector(el: FakeElement, selector: string): boolean {
  if (selector.startsWith('.')) {
    return el.className.split(/\s+/).includes(selector.slice(1));
  }
  const attr = /^([a-z]+)?\[data-([a-z-]+)="([^"]*)"\]$/.exec(selector);
  if (attr !== null) {
    const tag = attr[1];
    if (tag !== undefined && tag !== el.tagName) return false;
    const rawKey = attr[2] ?? '';
    const key = rawKey.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase());
    return el.dataset[key] === attr[3];
  }
  return el.tagName === selector;
}

function collectMatches(root: FakeElement, selector: string, out: FakeElement[]): void {
  for (const child of root.children) {
    if (matchesSelector(child, selector)) out.push(child);
    collectMatches(child, selector, out);
  }
}

function findByClass(root: FakeElement, className: string): FakeElement {
  const found = root.querySelector(`.${className}`);
  if (found === null) throw new Error(`не найден .${className}`);
  return found;
}

function findAllByClass(root: FakeElement, className: string): FakeElement[] {
  return root.querySelectorAll(`.${className}`);
}

function makeContract(overrides: Partial<ContractState> = {}): ContractState {
  return {
    index: 0,
    id: 'crystals-20',
    kind: 'crystals',
    title: 'Собери 20 кристаллов',
    progress: 5,
    target: 20,
    unit: 'шт',
    ratio: 0.25,
    completedCount: 0,
    completedSerial: 0,
    lastCompletedId: '',
    lastRewardCoins: 0,
    lastRewardTrophies: 0,
    lastRewardXp: 0,
    awardedCoins: 0,
    awardedTrophies: 0,
    awardedXp: 0,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function stubDocument(): void {
  vi.stubGlobal('document', {
    createElement: (tagName: string): FakeElement => new FakeElement(tagName),
  });
}

describe('PerkChoiceOverlay: 3 крупные карточки и один тап', () => {
  it('показывает 3 карточки с названием/цветом/описанием и выбирает слот ровно один раз', () => {
    stubDocument();
    const host = new FakeElement('div');
    const calls: number[] = [];
    const overlay = new PerkChoiceOverlay(host.asHTMLElement(), {
      onChoose: (slot) => calls.push(slot),
    });
    expect(overlay.isOpen).toBe(false);
    overlay.show(5, 0, 1, 2);
    expect(overlay.isOpen).toBe(true);
    const overlayEl = findByClass(host, 'perk-overlay');
    expect(overlayEl.hidden).toBe(false);
    const cards = findAllByClass(host, 'perk-card');
    expect(cards).toHaveLength(3);
    for (let slot = 0; slot < 3; slot++) {
      const card = cards[slot] as FakeElement;
      const def = PERK_DEFINITIONS[slot] as (typeof PERK_DEFINITIONS)[number];
      expect(card.dataset.perk).toBe(def.id);
      expect(card.style.getProperty('--perk-color')).toBe(def.color);
      expect(card.querySelector('.perk-card-title')?.textContent).toBe(def.title);
      expect(card.querySelector('.perk-card-desc')?.textContent).toBe(def.description);
      expect(card.querySelector('.perk-card-icon')?.textContent).toBe(def.symbol);
    }
    const subtitle = findByClass(host, 'perk-subtitle');
    expect(subtitle.textContent).toContain('Ур. 5');
    (cards[1] as FakeElement).emit('click');
    expect(calls).toEqual([1]);
    // Повторный тап (даже по другой карточке) игнорируется.
    (cards[0] as FakeElement).emit('click');
    expect(calls).toEqual([1]);
    expect((cards[0] as FakeElement).disabled).toBe(true);
    overlay.hide();
    expect(overlay.isOpen).toBe(false);
    expect(overlayEl.hidden).toBe(true);
    // Повторный показ снова разрешает выбор.
    overlay.show(7, 3, 4, 5);
    const cardsAgain = findAllByClass(host, 'perk-card');
    expect((cardsAgain[2] as FakeElement).dataset.perk).toBe(PERK_DEFINITIONS[5]?.id);
    expect((cardsAgain[2] as FakeElement).disabled).toBe(false);
    (cardsAgain[2] as FakeElement).emit('click');
    expect(calls).toEqual([1, 2]);
    overlay.destroy();
    expect(findByClass(host, 'perk-overlay').removed).toBe(true);
  });
});

describe('ProgressionOverlay: Звания/Пилот/Звёзды, награды и запуск уровня', () => {
  function setup(data: SaveData) {
    stubDocument();
    const host = new FakeElement('div');
    const events: string[] = [];
    const overlay = new ProgressionOverlay(host.asHTMLElement(), {
      onClaimStarChest: (threshold) => events.push(`star:${threshold}`),
      onClaimTrophyReward: (threshold) => events.push(`trophy:${threshold}`),
      onPlayCampaignLevel: (level) => events.push(`play:${level}`),
      onOpen: () => events.push('open'),
      onClose: () => events.push('close'),
    });
    overlay.setData(data);
    overlay.open('rank');
    return { host, overlay, events };
  }

  it('вкладка «Звания и Кубки»: 7 званий и кнопки Дороги Кубков', () => {
    const data: SaveData = { ...createDefaultSave(), trophies: 260 };
    const { host, overlay, events } = setup(data);
    expect(overlay.isOpen).toBe(true);
    expect(overlay.activeTab).toBe('rank');
    expect(findAllByClass(host, 'progression-rank-row')).toHaveLength(7);
    const current = findByClass(host, 'progression-rank-title');
    expect(current.textContent).toBe('Охотник');
    expect(findByClass(host, 'progression-trophies').textContent).toBe('Кубки: 260');
    const rows = findAllByClass(host, 'trophy-reward');
    expect(rows).toHaveLength(6);
    // MINOR-2: награды-реликвии 1500 Кубков видны в окне прогресса.
    const row1500 = rows.find((row) => row.dataset.threshold === '1500');
    expect(row1500).toBeDefined();
    const info1500 = row1500?.querySelector('.trophy-reward-info');
    const text1500 = (info1500?.children ?? []).map((child) => child.textContent).join(' | ');
    expect(text1500).toContain('Реактор «Сверхновая»');
    expect(text1500).toContain('+500 монет');
    expect(text1500).toContain('+300 XP');
    expect(text1500).toContain('Золотой сундук ×1');
    const claim100 = rows[0]?.querySelector('button[data-action="claim-trophy"]');
    const claim250 = rows[1]?.querySelector('button[data-action="claim-trophy"]');
    const claim450 = rows[2]?.querySelector('button[data-action="claim-trophy"]');
    expect(claim100?.disabled).toBe(false);
    expect(claim250?.disabled).toBe(false);
    expect(claim450?.disabled).toBe(true);
    claim100?.emit('click');
    claim250?.emit('click');
    expect(events).toContain('trophy:100');
    expect(events).toContain('trophy:250');

    // Забранные награды отображаются как «Получено» и заблокированы.
    overlay.setData({
      ...data,
      claimedTrophyRewards: [100, 250],
    });
    const updated = findAllByClass(host, 'trophy-reward')[0]?.querySelector(
      'button[data-action="claim-trophy"]',
    );
    expect(updated?.textContent).toBe('Получено');
    expect(updated?.disabled).toBe(true);
  });

  it('вкладка «Уровень Пилота»: 1–50, бонус и сундуки', () => {
    const data: SaveData = {
      ...createDefaultSave(),
      xp: 130,
      pilotLevel: 2,
      chests: { common: 2, golden: 1 },
    };
    const { host, overlay } = setup(data);
    overlay.showTab('pilot');
    expect(overlay.activeTab).toBe('pilot');
    const level = findByClass(host, 'progression-pilot-level');
    expect(level.textContent).toBe('Пилот Ур. 2/50');
    expect(findByClass(host, 'progression-pilot-bonus').textContent).toContain('+1%');
    expect(findByClass(host, 'progression-chest-common').textContent).toBe('Обычные сундуки: 2');
    expect(findByClass(host, 'progression-chest-golden').textContent).toBe('Золотые сундуки: 1');
    const panelHidden = host.querySelectorAll('[data-progress-panel="pilot"]')[0]?.hidden;
    expect(panelHidden).toBe(false);
    expect(host.querySelectorAll('[data-progress-panel="rank"]')[0]?.hidden).toBe(true);
  });

  it('вкладка «Звёзды и награды»: 6 уровней, звёздные сундуки и запуск открытых', () => {
    const data: SaveData = {
      ...createDefaultSave(),
      campaign: { level: 2, complete: false },
      stageStars: [3, 3, 0, 0, 0, 0],
    };
    const { host, overlay, events } = setup(data);
    overlay.showTab('stars');
    expect(overlay.activeTab).toBe('stars');
    expect(findByClass(host, 'progression-stars-total').textContent).toBe(
      'Звёзды Кампании: 6/18',
    );
    const levels = findAllByClass(host, 'star-level');
    expect(levels).toHaveLength(6);
    expect(levels[0]?.querySelector('.star-level-stars')?.textContent).toBe('★★★');
    expect(levels[2]?.classList.contains('is-locked')).toBe(true);
    const play1 = levels[0]?.querySelector('button[data-action="play-campaign-level"]');
    const play2 = levels[1]?.querySelector('button[data-action="play-campaign-level"]');
    const play3 = levels[2]?.querySelector('button[data-action="play-campaign-level"]');
    expect(play1?.disabled).toBe(false);
    expect(play2?.disabled).toBe(false);
    expect(play3?.disabled).toBe(true);
    play2?.emit('click');
    expect(events).toContain('play:2');

    const chests = findAllByClass(host, 'star-chest');
    expect(chests).toHaveLength(3);
    // MINOR-2: награда 16★ показывает реликвию «Эгида Титана».
    const chest16 = chests.find((chest) => chest.dataset.threshold === '16');
    expect(chest16).toBeDefined();
    const info16 = chest16?.querySelector('.star-chest-info');
    const text16 = (info16?.children ?? []).map((child) => child.textContent).join(' | ');
    expect(text16).toContain('Эгида Титана');
    expect(text16).toContain('+500 монет');
    expect(text16).toContain('Обычный сундук ×1');
    expect(text16).toContain('Золотой сундук ×1');
    const claim6 = chests[0]?.querySelector('button[data-action="claim-star"]');
    const claim12 = chests[1]?.querySelector('button[data-action="claim-star"]');
    expect(claim6?.disabled).toBe(false);
    expect(claim12?.disabled).toBe(true);
    claim6?.emit('click');
    expect(events).toContain('star:6');

    overlay.setData({ ...data, claimedStarChests: [6] });
    const claimed = findAllByClass(host, 'star-chest')[0]?.querySelector(
      'button[data-action="claim-star"]',
    );
    expect(claimed?.textContent).toBe('Получено');
    expect(claimed?.disabled).toBe(true);
    overlay.close();
    expect(overlay.isOpen).toBe(false);
    expect(events).toContain('close');
  });
});

describe('ProgressHud: компактный HUD контракта, кубков и Пилота', () => {
  it('обновляет текст только при изменении и показывает тост', () => {
    vi.useFakeTimers();
    stubDocument();
    const host = new FakeElement('div');
    const hud = new ProgressHud(host.asHTMLElement());
    const save: SaveData = { ...createDefaultSave(), trophies: 120 };
    const contract = makeContract();
    hud.update(contract, save);
    const label = findByClass(host, 'progress-hud-label');
    expect(label.textContent).toBe('Контракт: Собери 20 кристаллов 5/20');
    const bars = findAllByClass(host, 'progress-hud-bar');
    expect(bars[0]?.children[0]?.style.width).toBe('25.0%');
    expect(findByClass(host, 'progress-hud-trophies').textContent).toBe('Кубки 120 · Следопыт');
    expect(findByClass(host, 'progress-hud-pilot').textContent).toBe('Пилот Ур. 1 · 0/100 XP');

    hud.update({ ...contract, progress: 20, ratio: 1 }, { ...save, xp: 130 });
    expect(label.textContent).toBe('Контракт: Собери 20 кристаллов 20/20');
    expect(bars[0]?.children[0]?.style.width).toBe('100.0%');
    expect(findByClass(host, 'progress-hud-pilot').textContent).toBe('Пилот Ур. 2 · 30/125 XP');

    hud.showToast('Контракт выполнен!');
    const toast = findByClass(host, 'progress-toast');
    expect(toast.hidden).toBe(false);
    expect(toast.classList.contains('is-visible')).toBe(true);
    vi.advanceTimersByTime(2700);
    expect(toast.hidden).toBe(true);
    hud.destroy();
  });

  it('повторный update с теми же данными не пишет DOM (кэш по изменяющимся значениям)', () => {
    stubDocument();
    const host = new FakeElement('div');
    const hud = new ProgressHud(host.asHTMLElement());
    const save: SaveData = { ...createDefaultSave(), trophies: 120, coins: 55, xp: 30 };
    const contract = makeContract();
    hud.update(contract, save);
    const label = findByClass(host, 'progress-hud-label');
    const trophies = findByClass(host, 'progress-hud-trophies');
    const pilot = findByClass(host, 'progress-hud-pilot');
    const root = findByClass(host, 'progress-hud');
    const bars = findAllByClass(host, 'progress-hud-bar');
    const contractFill = bars[0]?.children[0] as FakeElement;
    const pilotFill = bars[1]?.children[0] as FakeElement;
    // Помечаем DOM сентинелами: неизменные данные не должны перезаписывать узлы.
    label.textContent = 'sentinel';
    trophies.textContent = 'sentinel';
    pilot.textContent = 'sentinel';
    contractFill.style.width = 'sentinel';
    pilotFill.style.width = 'sentinel';
    root.title = 'sentinel';
    hud.update(contract, save);
    expect(label.textContent).toBe('sentinel');
    expect(trophies.textContent).toBe('sentinel');
    expect(pilot.textContent).toBe('sentinel');
    expect(contractFill.style.width).toBe('sentinel');
    expect(pilotFill.style.width).toBe('sentinel');
    expect(root.title).toBe('sentinel');

    // Изменение XP обновляет только полосу/текст Пилота.
    hud.update(contract, { ...save, xp: 130 });
    expect(pilot.textContent).toBe('Пилот Ур. 2 · 30/125 XP');
    expect(pilotFill.style.width).toBe('24.0%');
    expect(label.textContent).toBe('sentinel');
    hud.destroy();
  });
});

describe('ContractEventCursor: серия контрактов после сброса забега', () => {
  it('новый забег: первое выполнение снова даёт событие', () => {
    const cursor = new ContractEventCursor();
    const tracker = new ContractTracker();
    cursor.reset(tracker.resetCount);
    tracker.onCrystal(20);
    expect(tracker.completedSerial).toBe(1);
    expect(cursor.poll(tracker.completedSerial, tracker.resetCount)).toBe(1);
    expect(cursor.poll(tracker.completedSerial, tracker.resetCount)).toBe(0);

    tracker.reset();
    expect(cursor.poll(tracker.completedSerial, tracker.resetCount)).toBe(0);
    tracker.onCrystal(20);
    expect(tracker.completedSerial).toBe(1);
    expect(cursor.poll(tracker.completedSerial, tracker.resetCount)).toBe(1);
  });

  it('сброс и выполнение в одном шаге не теряют фанфару (resetCount отличает серию)', () => {
    const cursor = new ContractEventCursor();
    const tracker = new ContractTracker();
    cursor.reset(tracker.resetCount);
    tracker.onCrystal(20);
    expect(cursor.poll(tracker.completedSerial, tracker.resetCount)).toBe(1);

    tracker.reset();
    tracker.onCrystal(20);
    expect(tracker.completedSerial).toBe(1);
    expect(tracker.resetCount).toBe(1);
    expect(cursor.poll(tracker.completedSerial, tracker.resetCount)).toBe(1);
    expect(cursor.poll(tracker.completedSerial, tracker.resetCount)).toBe(0);
  });
});

describe('Пауза и выбор перка (7Б): модальность', () => {
  it('perkOpen блокирует паузу, Esc/P и автопаузу поверх выбора', () => {
    const modal = { resultsOpen: false, defeatOpen: false, perkOpen: true };
    expect(isModalOpen(modal)).toBe(true);
    expect(
      resolvePauseKeyAction({
        screen: 'playing',
        modal,
        garageOpen: false,
        settingsOpen: false,
      }),
    ).toBeNull();
    expect(
      shouldAutoPauseOnHidden({ screen: 'playing', modal, frozen: false, showcase: false }),
    ).toBe(false);
    // Без perkOpen поведение прежнее.
    expect(
      resolvePauseKeyAction({
        screen: 'playing',
        modal: { resultsOpen: false, defeatOpen: false },
        garageOpen: false,
        settingsOpen: false,
      }),
    ).toBe('pause');
  });
});
