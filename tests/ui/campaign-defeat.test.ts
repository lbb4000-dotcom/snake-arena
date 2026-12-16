import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAMPAIGN_DEFEAT_GARAGE_LABEL,
  CAMPAIGN_DEFEAT_MENU_LABEL,
  CAMPAIGN_DEFEAT_OVERLAY_TITLE,
  CAMPAIGN_DEFEAT_RESTART_LABEL,
  CampaignDefeatOverlay,
} from '../../src/ui/campaign-defeat';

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
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ currentTarget: this, ...(event as object) });
    }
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CampaignDefeatOverlay: «Ещё раз» и «В Гараж» на экране поражения', () => {
  it('показывает поражение, сводку и кнопки; «В Гараж» рядом с «Ещё раз»', () => {
    vi.stubGlobal('document', {
      createElement: (tagName: string): FakeElement => new FakeElement(tagName),
    });
    const host = new FakeElement('div');
    const calls: string[] = [];
    const overlay = new CampaignDefeatOverlay(host.asHTMLElement(), {
      onRestart: () => calls.push('restart'),
      onGoGarage: () => calls.push('garage'),
      onGoMenu: () => calls.push('menu'),
      onUiClick: () => calls.push('ui'),
    });
    const overlayEl = host.children[0] as FakeElement;
    expect(overlayEl.hidden).toBe(true);
    expect(overlay.isOpen).toBe(false);

    overlay.open({ level: 3, score: 1250, kills: 4 });
    expect(overlay.isOpen).toBe(true);
    expect(overlayEl.hidden).toBe(false);
    expect(findByClass(overlayEl, 'campaign-defeat-title')?.textContent).toBe(
      CAMPAIGN_DEFEAT_OVERLAY_TITLE,
    );
    expect(findByClass(overlayEl, 'campaign-defeat-summary')?.textContent).toContain('Уровень 3');
    expect(findByClass(overlayEl, 'campaign-defeat-summary')?.textContent).toContain('1250');
    expect(findByClass(overlayEl, 'campaign-defeat-summary')?.textContent).toContain('4');

    const buttons = findAllByClass(overlayEl, 'campaign-defeat-button');
    expect(buttons).toHaveLength(3);
    const restart = buttons.find((b) => b.dataset.action === 'restart');
    const garage = buttons.find((b) => b.dataset.action === 'garage');
    const menu = buttons.find((b) => b.dataset.action === 'menu');
    expect(restart?.textContent).toBe(CAMPAIGN_DEFEAT_RESTART_LABEL);
    expect(garage?.textContent).toBe(CAMPAIGN_DEFEAT_GARAGE_LABEL);
    expect(menu?.textContent).toBe(CAMPAIGN_DEFEAT_MENU_LABEL);
    expect(CAMPAIGN_DEFEAT_GARAGE_LABEL).toBe('В Гараж');
    expect(CAMPAIGN_DEFEAT_RESTART_LABEL).toBe('Ещё раз');
    // «В Гараж» стоит рядом с «Ещё раз» (соседние кнопки в одном контейнере).
    const actions = restart?.tagName === undefined ? null : findByClass(overlayEl, 'campaign-defeat-actions');
    expect(actions?.children.indexOf(garage as FakeElement)).toBe(
      (actions?.children.indexOf(restart as FakeElement) ?? -1) + 1,
    );

    restart?.emit('click', {});
    expect(calls).toEqual(['ui', 'restart']);
    garage?.emit('click', {});
    expect(calls).toEqual(['ui', 'restart', 'ui', 'garage']);
    menu?.emit('click', {});
    expect(calls).toEqual(['ui', 'restart', 'ui', 'garage', 'ui', 'menu']);

    overlay.close();
    expect(overlay.isOpen).toBe(false);
    expect(overlayEl.hidden).toBe(true);
    overlay.destroy();
    expect(overlayEl.removed).toBe(true);
  });

  it('CSS ≤420 px: «Ещё раз» и «В Гараж» в двух колонках, «В меню» — второй строкой', () => {
    const css = readFileSync(
      fileURLToPath(new URL('../../src/style.css', import.meta.url)),
      'utf8',
    );
    const mediaStart = css.indexOf('@media (max-width: 420px) {\n  .campaign-defeat-actions');
    expect(mediaStart).toBeGreaterThan(-1);
    const mediaBlock = css.slice(mediaStart, mediaStart + 320);
    expect(mediaBlock).toContain('grid-template-columns: repeat(2, minmax(0, 1fr));');
    expect(mediaBlock).toContain('.campaign-defeat-button[data-action="menu"]');
    expect(mediaBlock).toContain('grid-column: 1 / -1;');
    expect(css).toContain('min-height: 46px;');
  });
});
