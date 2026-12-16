import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlitzResultsOverlay, blitzSummaryDelta } from '../../src/ui/blitz-results';
import type { BlitzResultsData } from '../../src/ui/blitz-results';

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

class FakeElement {
  readonly tagName: string;
  readonly dataset: Record<string, string> = {};
  readonly classList = new FakeClassList();
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  readonly listeners = new Map<string, Set<Listener>>();
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  focused = false;
  removed = false;
  currentTarget: FakeElement | null = null;

  constructor(tagName: string) {
    this.tagName = tagName;
  }
  append(...nodes: FakeElement[]): void {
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
  focus(): void {
    this.focused = true;
  }
  remove(): void {
    this.removed = true;
  }
  emit(type: string, event: unknown): void {
    this.currentTarget = this;
    for (const listener of this.listeners.get(type) ?? []) listener({ currentTarget: this, ...(event as object) });
  }
  asHTMLElement(): HTMLElement {
    return this as unknown as HTMLElement;
  }
}

function findByClass(root: FakeElement, className: string): FakeElement | null {
  if (root.className.split(/\s+/).includes(className)) return root;
  for (const child of root.children) {
    const found = findByClass(child, className);
    if (found !== null) return found;
  }
  return null;
}

function findAllByClass(root: FakeElement, className: string, out: FakeElement[] = []): FakeElement[] {
  if (root.className.split(/\s+/).includes(className)) out.push(root);
  for (const child of root.children) findAllByClass(child, className, out);
  return out;
}

function makeData(): BlitzResultsData {
  return {
    score: 1000,
    mass: 320,
    rank: 2,
    kills: 2,
    chests: 1,
    killScore: 120,
    chestScore: 300,
    lootScore: 580,
    timePlayed: 180,
    bestScore: 1200,
    newRecord: false,
    maxLevel: 4,
    contracts: 2,
    coins: 137,
    xp: 86,
    trophyDelta: -10,
    standings: [
      { id: 3, isPlayer: false, score: 1500, mass: 500, kills: 3, chests: 0, rank: 1 },
      { id: 0, isPlayer: true, score: 1000, mass: 320, kills: 2, chests: 1, rank: 2 },
    ],
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BlitzResultsOverlay: итоги и таблица лидеров', () => {
  it('открывает яркое «ВРЕМЯ ВЫШЛО!», заполняет разбивку и строки, кнопки работают', () => {
    vi.stubGlobal('document', {
      createElement: (tagName: string): FakeElement => new FakeElement(tagName),
    });
    const host = new FakeElement('div');
    const calls: string[] = [];
    const overlay = new BlitzResultsOverlay(host.asHTMLElement(), {
      onRestart: () => calls.push('restart'),
      onGoGarage: () => calls.push('garage'),
      onGoMenu: () => calls.push('menu'),
      onUiClick: () => calls.push('ui'),
    });
    const overlayEl = host.children[0] as FakeElement;
    overlay.open(makeData());
    expect(overlay.isOpen).toBe(true);
    expect(overlayEl.hidden).toBe(false);
    const title = findByClass(overlayEl, 'blitz-results-title');
    expect(title?.textContent).toBe('ВРЕМЯ ВЫШЛО!');
    expect(findByClass(overlayEl, 'blitz-results-score-value')?.textContent).toBe('1000');
    const rows = findAllByClass(overlayEl, 'blitz-leaderboard-row').filter(
      (el) => !el.className.includes('blitz-leaderboard-head'),
    );
    expect(rows.length).toBe(2);
    expect(rows[0]?.dataset.rank).toBe('1');
    expect(rows[1]?.dataset.player).toBe('true');
    expect(findByClass(overlayEl, 'blitz-results-rank')?.textContent).toBe('Место 2 из 2');

    const restart = findAllByClass(overlayEl, 'blitz-results-button').find(
      (el) => el.dataset.action === 'restart',
    );
    expect(restart).toBeDefined();
    restart?.emit('click', {});
    expect(calls).toEqual(['ui', 'restart']);
    const garage = findAllByClass(overlayEl, 'blitz-results-button').find(
      (el) => el.dataset.action === 'garage',
    );
    expect(garage).toBeDefined();
    expect(garage?.textContent).toBe('В Гараж');
    garage?.emit('click', {});
    expect(calls).toEqual(['ui', 'restart', 'ui', 'garage']);
    const menu = findAllByClass(overlayEl, 'blitz-results-button').find(
      (el) => el.dataset.action === 'menu',
    );
    menu?.emit('click', {});
    expect(calls).toEqual(['ui', 'restart', 'ui', 'garage', 'ui', 'menu']);
    const summaryRows = findAllByClass(overlayEl, 'blitz-summary-row');
    const summary = Object.fromEntries(
      summaryRows.map((row) => [
        row.dataset.summary,
        row.children.find((child) => child.className.includes('blitz-summary-value'))?.textContent,
      ]),
    );
    expect(summary).toEqual({
      maxLevel: 'Ур. 4',
      contracts: '2',
      coins: '+137',
      xp: '+86 XP',
      trophies: '-10',
    });
    overlay.close();
    expect(overlay.isOpen).toBe(false);
    expect(overlayEl.hidden).toBe(true);
    overlay.destroy();
    expect(overlayEl.removed).toBe(true);
  });

  it('итоги показывают фактическую net-дельту монет: отрицательную и нулевую без fallback', () => {
    vi.stubGlobal('document', {
      createElement: (tagName: string): FakeElement => new FakeElement(tagName),
    });
    const host = new FakeElement('div');
    const overlay = new BlitzResultsOverlay(host.asHTMLElement(), {
      onRestart: () => undefined,
      onGoGarage: () => undefined,
      onGoMenu: () => undefined,
      onUiClick: () => undefined,
    });
    const overlayEl = host.children[0] as FakeElement;
    const coinsText = (): string | undefined => {
      const row = findAllByClass(overlayEl, 'blitz-summary-row').find(
        (el) => el.dataset.summary === 'coins',
      );
      return row?.children.find((child) => child.className.includes('blitz-summary-value'))?.textContent;
    };
    overlay.open({ ...makeData(), coins: 137 });
    expect(coinsText()).toBe('+137');
    overlay.open({ ...makeData(), coins: -50 });
    expect(coinsText()).toBe('-50');
    overlay.open({ ...makeData(), coins: 0 });
    expect(coinsText()).toBe('0');
    overlay.open({ ...makeData(), coins: -320 });
    expect(coinsText()).toBe('-320');
    overlay.destroy();

    // Явный флаг успешного finishRun: до фиксации дельта нулевая, без gross-подстановки.
    expect(blitzSummaryDelta({ coins: 250, xp: 40, trophies: 15, recorded: true })).toEqual({
      coins: 250,
      xp: 40,
      trophyDelta: 15,
    });
    expect(blitzSummaryDelta({ coins: -50, xp: 10, trophies: -10, recorded: true })).toEqual({
      coins: -50,
      xp: 10,
      trophyDelta: -10,
    });
    expect(blitzSummaryDelta({ coins: 999, xp: 999, trophies: 999, recorded: false })).toEqual({
      coins: 0,
      xp: 0,
      trophyDelta: 0,
    });
  });
});
