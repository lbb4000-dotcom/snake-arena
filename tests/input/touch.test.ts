import { afterEach, describe, expect, it, vi } from 'vitest';
import { PointerRouter } from '../../src/input/pointer-router';
import { TouchInput } from '../../src/input/touch';

type Listener = (event: unknown) => void;

class FakeElement {
  readonly style: { touchAction: string } = { touchAction: '' };
  readonly listeners = new Map<string, Set<Listener>>();
  readonly captured: number[] = [];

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

  setPointerCapture(pointerId: number): void {
    this.captured.push(pointerId);
  }

  emit(type: string, event: unknown): void {
    const set = this.listeners.get(type);
    if (set === undefined) return;
    for (const listener of set) listener(event);
  }

  listenerCount(): number {
    let count = 0;
    for (const set of this.listeners.values()) count += set.size;
    return count;
  }

  asHTMLElement(): HTMLElement {
    return this as unknown as HTMLElement;
  }
}

interface FakeEvent {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  cancelable: boolean;
  prevented: boolean;
  preventDefault(): void;
}

function pointerEvent(
  pointerId: number,
  pointerType: string,
  x: number,
  y: number,
): FakeEvent {
  const event: FakeEvent = {
    pointerId,
    pointerType,
    clientX: x,
    clientY: y,
    cancelable: true,
    prevented: false,
    preventDefault() {
      event.prevented = true;
    },
  };
  return event;
}

function setup(): {
  canvas: FakeElement;
  boost: FakeElement;
  router: PointerRouter;
  input: TouchInput;
  blurWindow: () => void;
  emitWindow: (type: string, event: unknown) => void;
  clearWindow: () => void;
} {
  const canvas = new FakeElement();
  const boost = new FakeElement();
  const windowListeners = new Map<string, Set<Listener>>();
  const fakeWindow = {
    addEventListener(type: string, listener: Listener): void {
      let set = windowListeners.get(type);
      if (set === undefined) {
        set = new Set<Listener>();
        windowListeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type: string, listener: Listener): void {
      windowListeners.get(type)?.delete(listener);
    },
  };
  vi.stubGlobal('window', fakeWindow);
  const router = new PointerRouter('joystick');
  router.setViewport(390, 844);
  const input = new TouchInput(
    { canvas: canvas.asHTMLElement(), boostButton: boost.asHTMLElement() },
    router,
  );
  input.attach();
  return {
    canvas,
    boost,
    router,
    input,
    blurWindow: () => {
      for (const listener of windowListeners.get('blur') ?? []) listener({});
    },
    emitWindow: (type: string, event: unknown) => {
      for (const listener of windowListeners.get(type) ?? []) listener(event);
    },
    clearWindow: () => {
      windowListeners.clear();
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('TouchInput: DOM-адаптер Pointer Events (этап 5Б)', () => {
  it('касание canvas перехватывается, захватывает pointerId и ведёт джойстик; mouse игнорируется', () => {
    const env = setup();
    const down = pointerEvent(1, 'touch', 100, 600);
    env.canvas.emit('pointerdown', down);
    expect(down.prevented).toBe(true);
    expect(env.canvas.captured).toEqual([1]);
    expect(env.canvas.style.touchAction).toBe('none');
    expect(env.router.joystick.active).toBe(true);

    env.canvas.emit('pointermove', pointerEvent(1, 'touch', 140, 600));
    expect(env.router.steering).toBe(true);
    expect(env.router.resolveAngle(0)).toBeCloseTo(0, 9);

    // Мышь на поле не создаёт джойстик и не перехватывается.
    const mouseDown = pointerEvent(9, 'mouse', 250, 400);
    env.canvas.emit('pointerdown', mouseDown);
    expect(mouseDown.prevented).toBe(false);
    expect(env.canvas.captured).toEqual([1]);
    expect(env.router.getPointerRole(9)).toBeNull();
    expect(env.router.joystick.originX).toBe(100);

    env.canvas.emit('pointerup', pointerEvent(1, 'touch', 140, 600));
    expect(env.router.steering).toBe(false);
    env.input.detach();
    expect(env.canvas.listenerCount()).toBe(0);
    env.clearWindow();
  });

  it('кнопка BOOST принимает touch и mouse, отпускание и потеря захвата снимают буст', () => {
    const env = setup();
    const down = pointerEvent(5, 'touch', 320, 720);
    env.boost.emit('pointerdown', down);
    expect(down.prevented).toBe(true);
    expect(env.boost.captured).toEqual([5]);
    expect(env.router.boost).toBe(true);
    env.boost.emit('pointerup', pointerEvent(5, 'touch', 320, 720));
    expect(env.router.boost).toBe(false);

    env.boost.emit('pointerdown', pointerEvent(6, 'mouse', 320, 720));
    expect(env.router.boost).toBe(true);
    env.boost.emit('lostpointercapture', pointerEvent(6, 'mouse', 320, 720));
    expect(env.router.boost).toBe(false);
    env.input.detach();
    env.clearWindow();
  });

  it('второй палец на поле — буст, cancel одного указателя не сбрасывает джойстик', () => {
    const env = setup();
    env.canvas.emit('pointerdown', pointerEvent(1, 'touch', 100, 600));
    env.canvas.emit('pointermove', pointerEvent(1, 'touch', 150, 600));
    const angle = env.router.resolveAngle(0);
    env.canvas.emit('pointerdown', pointerEvent(2, 'touch', 300, 500));
    expect(env.router.boost).toBe(true);
    expect(env.router.resolveAngle(0)).toBeCloseTo(angle, 9);
    env.canvas.emit('pointercancel', pointerEvent(2, 'touch', 300, 500));
    expect(env.router.boost).toBe(false);
    expect(env.router.steering).toBe(true);
    expect(env.router.joystick.active).toBe(true);
    env.input.detach();
    env.clearWindow();
  });

  it('указатели HUD/меню регистрируются как ui и не влияют на джойстик', () => {
    const env = setup();
    env.canvas.emit('pointerdown', pointerEvent(1, 'touch', 100, 600));
    env.canvas.emit('pointermove', pointerEvent(1, 'touch', 150, 600));
    const angle = env.router.resolveAngle(0);
    const uiTarget = new FakeElement();
    const down = pointerEvent(40, 'touch', 350, 24);
    env.emitWindow('pointerdown', { ...down, target: uiTarget.asHTMLElement() });
    expect(env.router.getPointerRole(40)).toBe('ui');
    env.emitWindow('pointerup', { ...down, target: uiTarget.asHTMLElement() });
    expect(env.router.getPointerRole(40)).toBeNull();
    expect(env.router.resolveAngle(0)).toBeCloseTo(angle, 9);
    expect(env.router.steering).toBe(true);
    expect(env.router.joystick.originX).toBe(100);
    // События самого canvas/BOOST не дублируются как ui.
    env.emitWindow('pointerdown', { ...pointerEvent(1, 'touch', 100, 600), target: env.canvas.asHTMLElement() });
    expect(env.router.getPointerRole(1)).toBe('steer');
    env.input.detach();
    env.clearWindow();
  });

  it('contextmenu/selectstart/dragstart отменяются, blur окна очищает ввод, reset сбрасывает', () => {
    const env = setup();
    const menu = pointerEvent(0, 'touch', 0, 0);
    env.canvas.emit('contextmenu', menu);
    expect(menu.prevented).toBe(true);
    const select = pointerEvent(0, 'touch', 0, 0);
    env.canvas.emit('selectstart', select);
    expect(select.prevented).toBe(true);
    const drag = pointerEvent(0, 'touch', 0, 0);
    env.boost.emit('dragstart', drag);
    expect(drag.prevented).toBe(true);

    env.canvas.emit('pointerdown', pointerEvent(1, 'touch', 100, 600));
    env.boost.emit('pointerdown', pointerEvent(2, 'touch', 320, 720));
    expect(env.router.steering).toBe(false);
    env.canvas.emit('pointermove', pointerEvent(1, 'touch', 150, 600));
    expect(env.router.steering).toBe(true);
    expect(env.router.boost).toBe(true);
    env.blurWindow();
    expect(env.router.activePointers).toBe(0);
    expect(env.router.steering).toBe(false);
    expect(env.router.boost).toBe(false);

    env.canvas.emit('pointerdown', pointerEvent(3, 'touch', 100, 600));
    env.input.reset();
    expect(env.router.activePointers).toBe(0);
    env.input.detach();
    env.clearWindow();
  });
});
