import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultSave, setShowFps } from '../../src/save';
import { PauseOverlay } from '../../src/ui/pause';
import type { PauseCallbacks } from '../../src/ui/pause';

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
    // не используется после destroy
  }
  emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PauseOverlay: тумблер FPS-счётчика', () => {
  it('по умолчанию выключен, клик вызывает onSetShowFps(true), состояние синхронизируется с save', () => {
    vi.stubGlobal('document', {
      createElement: (tagName: string): FakeElement => new FakeElement(tagName),
    });
    const host = new FakeElement('div');
    const fpsCalls: boolean[] = [];
    const callbacks: PauseCallbacks = {
      onResume: () => undefined,
      onRestart: () => undefined,
      onGoMenu: () => undefined,
      onOpenSettings: () => undefined,
      onOpenGarage: () => undefined,
      onSetControlMode: () => undefined,
      onSetShowFps: (showFps) => {
        fpsCalls.push(showFps);
      },
      onUiClick: () => undefined,
    };
    const overlay = new PauseOverlay(host.asHTMLElement(), callbacks);
    const overlayEl = host.children[0] as FakeElement;
    const fpsButton = findByClass(overlayEl, 'pause-fps-button');
    expect(fpsButton).not.toBeNull();
    if (fpsButton === null) return;

    overlay.setData(createDefaultSave());
    expect(fpsButton.attributes.get('aria-pressed')).toBe('false');
    expect(fpsButton.classList.contains('is-selected')).toBe(false);

    fpsButton.emit('click', {});
    expect(fpsCalls).toEqual([true]);

    overlay.setData(setShowFps(createDefaultSave(), true));
    expect(fpsButton.attributes.get('aria-pressed')).toBe('true');
    expect(fpsButton.classList.contains('is-selected')).toBe(true);

    fpsButton.emit('click', {});
    expect(fpsCalls).toEqual([true, false]);
    overlay.destroy();
  });
});
