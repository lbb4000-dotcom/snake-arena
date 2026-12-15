/**
 * DOM-адаптер Pointer Events этапа 5Б: canvas (игровое поле) и кнопка BOOST.
 * Мышь на поле не перехватывается — ей управляет `BasicInput` (ПК).
 * Для касаний/пера включается `setPointerCapture`, отключены contextmenu,
 * выделение и drag; координаты — CSS-пиксели вьюпорта.
 */
import { PointerRouter } from './pointer-router';
import type { ControlMode, PointerInput, PointerTarget } from './pointer-router';

export interface TouchInputElements {
  canvas: HTMLElement;
  boostButton: HTMLElement;
}

function preventDefault(event: Event): void {
  if (event.cancelable) event.preventDefault();
}

export class TouchInput {
  readonly router: PointerRouter;
  private readonly canvas: HTMLElement;
  private readonly boostButton: HTMLElement;
  private attached = false;

  constructor(elements: TouchInputElements, router: PointerRouter = new PointerRouter()) {
    this.canvas = elements.canvas;
    this.boostButton = elements.boostButton;
    this.router = router;
  }

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    this.canvas.style.touchAction = 'none';
    this.boostButton.style.touchAction = 'none';
    this.canvas.addEventListener('pointerdown', this.onCanvasDown, { passive: false });
    this.canvas.addEventListener('pointermove', this.onCanvasMove, { passive: false });
    this.canvas.addEventListener('pointerup', this.onCanvasUp);
    this.canvas.addEventListener('pointercancel', this.onCanvasCancel);
    this.canvas.addEventListener('lostpointercapture', this.onCanvasLostCapture);
    this.canvas.addEventListener('contextmenu', preventDefault);
    this.canvas.addEventListener('selectstart', preventDefault);
    this.canvas.addEventListener('dragstart', preventDefault);

    this.boostButton.addEventListener('pointerdown', this.onBoostDown, { passive: false });
    this.boostButton.addEventListener('pointermove', this.onBoostMove, { passive: false });
    this.boostButton.addEventListener('pointerup', this.onBoostUp);
    this.boostButton.addEventListener('pointercancel', this.onBoostCancel);
    this.boostButton.addEventListener('lostpointercapture', this.onBoostLostCapture);
    this.boostButton.addEventListener('contextmenu', preventDefault);
    this.boostButton.addEventListener('selectstart', preventDefault);
    this.boostButton.addEventListener('dragstart', preventDefault);

    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('pointerdown', this.onWindowPointerDown);
    window.addEventListener('pointerup', this.onWindowPointerUp);
    window.addEventListener('pointercancel', this.onWindowPointerCancel);
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    this.canvas.removeEventListener('pointerdown', this.onCanvasDown);
    this.canvas.removeEventListener('pointermove', this.onCanvasMove);
    this.canvas.removeEventListener('pointerup', this.onCanvasUp);
    this.canvas.removeEventListener('pointercancel', this.onCanvasCancel);
    this.canvas.removeEventListener('lostpointercapture', this.onCanvasLostCapture);
    this.canvas.removeEventListener('contextmenu', preventDefault);
    this.canvas.removeEventListener('selectstart', preventDefault);
    this.canvas.removeEventListener('dragstart', preventDefault);

    this.boostButton.removeEventListener('pointerdown', this.onBoostDown);
    this.boostButton.removeEventListener('pointermove', this.onBoostMove);
    this.boostButton.removeEventListener('pointerup', this.onBoostUp);
    this.boostButton.removeEventListener('pointercancel', this.onBoostCancel);
    this.boostButton.removeEventListener('lostpointercapture', this.onBoostLostCapture);
    this.boostButton.removeEventListener('contextmenu', preventDefault);
    this.boostButton.removeEventListener('selectstart', preventDefault);
    this.boostButton.removeEventListener('dragstart', preventDefault);

    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('pointerdown', this.onWindowPointerDown);
    window.removeEventListener('pointerup', this.onWindowPointerUp);
    window.removeEventListener('pointercancel', this.onWindowPointerCancel);
    this.router.blur();
  }

  setMode(mode: ControlMode): void {
    this.router.setMode(mode);
  }

  setViewport(width: number, height: number): void {
    this.router.setViewport(width, height);
  }

  update(dt: number): void {
    this.router.update(dt);
  }

  reset(): void {
    this.router.blur();
  }

  private static isTouchLike(pointerType: string): boolean {
    return pointerType === 'touch' || pointerType === 'pen';
  }

  private static capture(element: HTMLElement, pointerId: number): void {
    try {
      element.setPointerCapture(pointerId);
    } catch {
      /* синтетические события/старый браузер могут не поддержать захват */
    }
  }

  private readonly onCanvasDown = (event: PointerEvent): void => {
    if (!TouchInput.isTouchLike(event.pointerType)) return;
    if (event.cancelable) event.preventDefault();
    TouchInput.capture(this.canvas, event.pointerId);
    this.router.pointerDown({
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      pointerType: event.pointerType,
      target: 'field',
    });
  };

  private readonly onCanvasMove = (event: PointerEvent): void => {
    if (!TouchInput.isTouchLike(event.pointerType)) return;
    if (event.cancelable) event.preventDefault();
    this.router.pointerMove({
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    });
  };

  private readonly onCanvasUp = (event: PointerEvent): void => {
    if (!TouchInput.isTouchLike(event.pointerType)) return;
    this.router.pointerUp(event.pointerId);
  };

  private readonly onCanvasCancel = (event: PointerEvent): void => {
    this.router.pointerCancel(event.pointerId);
  };

  private readonly onCanvasLostCapture = (event: PointerEvent): void => {
    this.router.lostPointerCapture(event.pointerId);
  };

  private readonly onBoostDown = (event: PointerEvent): void => {
    if (event.cancelable) event.preventDefault();
    TouchInput.capture(this.boostButton, event.pointerId);
    this.router.pointerDown(this.boostEvent(event, 'boost'));
  };

  private readonly onBoostMove = (event: PointerEvent): void => {
    if (event.cancelable) event.preventDefault();
    this.router.pointerMove({
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    });
  };

  private readonly onBoostUp = (event: PointerEvent): void => {
    this.router.pointerUp(event.pointerId);
  };

  private readonly onBoostCancel = (event: PointerEvent): void => {
    this.router.pointerCancel(event.pointerId);
  };

  private readonly onBoostLostCapture = (event: PointerEvent): void => {
    this.router.lostPointerCapture(event.pointerId);
  };

  private readonly onWindowBlur = (): void => {
    this.router.blur();
  };

  private isOwnTarget(target: EventTarget | null): boolean {
    if (target === null) return false;
    if (target === this.canvas || target === this.boostButton) return true;
    const node = target as Node;
    if (typeof this.canvas.contains === 'function' && this.canvas.contains(node)) return true;
    if (typeof this.boostButton.contains === 'function' && this.boostButton.contains(node)) {
      return true;
    }
    return false;
  }

  /** HUD/пауза/меню: учитываем pointerId как роль ui, но не для управления. */
  private readonly onWindowPointerDown = (event: PointerEvent): void => {
    if (this.isOwnTarget(event.target)) return;
    this.router.pointerDown({
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      pointerType: event.pointerType,
      target: 'ui',
    });
  };

  private readonly onWindowPointerUp = (event: PointerEvent): void => {
    this.router.pointerUp(event.pointerId);
  };

  private readonly onWindowPointerCancel = (event: PointerEvent): void => {
    this.router.pointerCancel(event.pointerId);
  };

  private boostEvent(event: PointerEvent, target: PointerTarget): PointerInput {
    return {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      pointerType: event.pointerType,
      target,
    };
  }
}
