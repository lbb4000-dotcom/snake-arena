/**
 * Базовый ввод этапа 4А: WASD/стрелки (абсолютное направление), мышь —
 * угол от головы, Пробел — буст. Сенсорный ввод появится на этапе 5:
 * для него оставлен хук setTouchSteer().
 */
const KEY_UP = 1;
const KEY_DOWN = 2;
const KEY_LEFT = 4;
const KEY_RIGHT = 8;

export class BasicInput {
  private bits = 0;
  private keyboardActive = false;
  private keyboardAngle = 0;
  private pointerActive = false;
  private pointerX = 0;
  private pointerY = 0;
  private boostHeld = false;
  private attached = false;
  private element: HTMLElement | null = null;

  get boost(): boolean {
    return this.boostHeld;
  }

  get hasPointer(): boolean {
    return this.pointerActive;
  }

  /** Клавиатурное управление активно (имеет приоритет над сенсором). */
  get hasKeyboard(): boolean {
    return this.keyboardActive;
  }

  /** Полный сброс ввода (пауза, оверлей, смена управления). */
  reset(): void {
    this.bits = 0;
    this.keyboardActive = false;
    this.pointerActive = false;
    this.boostHeld = false;
  }

  attach(element: HTMLElement): void {
    if (this.attached) this.detach();
    this.element = element;
    this.attached = true;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    element.addEventListener('pointermove', this.onPointerMove);
  }

  detach(): void {
    if (!this.attached) return;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.element?.removeEventListener('pointermove', this.onPointerMove);
    this.element = null;
    this.attached = false;
    this.bits = 0;
    this.boostHeld = false;
    this.keyboardActive = false;
  }

  /** Угол: клавиатура → мышь → последний угол. Без аллокаций. */
  resolveAngle(fallbackAngle: number, originX: number, originY: number): number {
    if (this.keyboardActive) return this.keyboardAngle;
    if (this.pointerActive) {
      const dx = this.pointerX - originX;
      const dy = this.pointerY - originY;
      if (dx * dx + dy * dy > 9) return Math.atan2(dy, dx);
    }
    return fallbackAngle;
  }

  /** Хук для этапа 5: экранные координаты касания. */
  setTouchSteer(screenX: number, screenY: number): void {
    this.pointerX = screenX;
    this.pointerY = screenY;
    this.pointerActive = true;
  }

  private updateKeyboardAngle(): void {
    const right = (this.bits & KEY_RIGHT) !== 0;
    const left = (this.bits & KEY_LEFT) !== 0;
    const down = (this.bits & KEY_DOWN) !== 0;
    const up = (this.bits & KEY_UP) !== 0;
    const dx = (right ? 1 : 0) - (left ? 1 : 0);
    const dy = (down ? 1 : 0) - (up ? 1 : 0);
    if (dx === 0 && dy === 0) {
      this.keyboardActive = false;
      return;
    }
    this.keyboardActive = true;
    this.keyboardAngle = Math.atan2(dy, dx);
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) {
      if (event.code === 'Space') event.preventDefault();
      return;
    }
    switch (event.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.bits |= KEY_UP;
        event.preventDefault();
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.bits |= KEY_DOWN;
        event.preventDefault();
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.bits |= KEY_LEFT;
        event.preventDefault();
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.bits |= KEY_RIGHT;
        event.preventDefault();
        break;
      case 'Space':
        this.boostHeld = true;
        event.preventDefault();
        break;
      default:
        return;
    }
    this.updateKeyboardAngle();
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    switch (event.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.bits &= ~KEY_UP;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.bits &= ~KEY_DOWN;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.bits &= ~KEY_LEFT;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.bits &= ~KEY_RIGHT;
        break;
      case 'Space':
        this.boostHeld = false;
        event.preventDefault();
        break;
      default:
        return;
    }
    this.updateKeyboardAngle();
  };

  private readonly onBlur = (): void => {
    this.bits = 0;
    this.keyboardActive = false;
    this.boostHeld = false;
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    this.pointerX = event.offsetX;
    this.pointerY = event.offsetY;
    this.pointerActive = true;
  };
}
