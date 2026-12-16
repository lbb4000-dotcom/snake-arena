import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScreenState } from '../../src/ui/pause-state';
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
    for (const node of nodes) this.children.push(node);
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
    // В тесте узел после destroy не используется.
  }

  emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  asHTMLElement(): HTMLElement {
    return this as unknown as HTMLElement;
  }
}

interface SetupResult {
  overlay: PauseOverlay;
  overlayElement: FakeElement;
  panelElement: FakeElement;
  calls: string[];
}

function setup(overrides: Partial<PauseCallbacks> = {}): SetupResult {
  vi.stubGlobal('document', {
    createElement: (tagName: string): FakeElement => new FakeElement(tagName),
  });
  const host = new FakeElement('div');
  const calls: string[] = [];
  const callbacks: PauseCallbacks = {
    onResume: () => {
      calls.push('resume');
    },
    onRestart: () => {
      calls.push('restart');
    },
    onGoMenu: () => {
      calls.push('menu');
    },
    onOpenSettings: () => {
      calls.push('settings');
    },
    onOpenGarage: () => {
      calls.push('garage');
    },
    onSetControlMode: () => {
      calls.push('mode');
    },
    onSetShowFps: () => {
      calls.push('fps');
    },
    onUiClick: () => {
      calls.push('ui');
    },
    ...overrides,
  };
  const overlay = new PauseOverlay(host.asHTMLElement(), callbacks);
  const overlayElement = host.children[0];
  if (overlayElement === undefined) throw new Error('PauseOverlay не добавил оверлей в host');
  const panelElement = overlayElement.children[0];
  if (panelElement === undefined) throw new Error('PauseOverlay не добавил панель в оверлей');
  return { overlay, overlayElement, panelElement, calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PauseOverlay: тап по фону (этап 5, P-1)', () => {
  it('фон вызывает onResume (как «Продолжить»), а не только скрывает оверлей', () => {
    const env = setup();
    env.overlay.open();
    env.overlayElement.emit('click', { target: env.overlayElement });
    expect(env.calls).toEqual(['ui', 'resume']);
    // Решение о закрытии принимает приложение (onResume → resumeGame → pause.close).
    // Здесь колбэк — шпион, поэтому оверлей обязан остаться открытым, а не
    // «молча» закрыться в обход ScreenState.
    expect(env.overlay.isOpen).toBe(true);
    expect(env.overlayElement.hidden).toBe(false);
  });

  it('клик по панели не считается фоном и не запускает resume', () => {
    const env = setup();
    env.overlay.open();
    env.overlayElement.emit('click', { target: env.panelElement });
    expect(env.calls).toEqual([]);
    expect(env.overlay.isOpen).toBe(true);
  });

  it('фон возвращает ScreenState из paused в playing и закрывает оверлей через onResume', () => {
    const state = new ScreenState('paused');
    let overlayRef: PauseOverlay | null = null;
    const env = setup({
      onResume: () => {
        state.resume();
        overlayRef?.close();
      },
    });
    overlayRef = env.overlay;
    env.overlay.open();
    env.overlayElement.emit('click', { target: env.overlayElement });
    expect(state.current).toBe('playing');
    expect(env.overlay.isOpen).toBe(false);
    expect(env.overlayElement.hidden).toBe(true);
  });
});
