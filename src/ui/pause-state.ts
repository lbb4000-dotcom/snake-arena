/**
 * Чистая машина экранов этапа 5Б: главное меню / игра / пауза.
 * Управляет переходами и автопаузой; без DOM и таймеров.
 */
export type PlayScreen = 'menu' | 'playing' | 'paused';

export class ScreenState {
  private screenValue: PlayScreen;

  constructor(initial: PlayScreen = 'menu') {
    this.screenValue = initial;
  }

  get current(): PlayScreen {
    return this.screenValue;
  }

  get inMenu(): boolean {
    return this.screenValue === 'menu';
  }

  get playing(): boolean {
    return this.screenValue === 'playing';
  }

  get paused(): boolean {
    return this.screenValue === 'paused';
  }

  /** Прямая установка экрана (старт демо/меню/паузы). */
  setScreen(next: PlayScreen): void {
    if (next === 'menu' || next === 'playing' || next === 'paused') {
      this.screenValue = next;
    }
  }

  /** Кнопка «Играть» / «Продолжить»: переводит в игру. */
  startPlaying(): void {
    this.screenValue = 'playing';
  }

  /** Пауза доступна только из игры. */
  requestPause(): boolean {
    if (this.screenValue !== 'playing') return false;
    this.screenValue = 'paused';
    return true;
  }

  /** Возврат из паузы по «Продолжить». */
  resume(): boolean {
    if (this.screenValue !== 'paused') return false;
    this.screenValue = 'playing';
    return true;
  }

  /** Выход в главное меню из любого состояния. */
  openMenu(): void {
    this.screenValue = 'menu';
  }

  /**
   * Автопауза по visibilitychange: срабатывает только во время игры.
   * Возвращает true, если экран был переведён в паузу.
   */
  autoPause(): boolean {
    return this.requestPause();
  }
}

/** Модальные экраны результатов: Blitz-итоги и поражение Кампании. */
export interface ModalState {
  readonly resultsOpen: boolean;
  readonly defeatOpen: boolean;
  /** Выбор перка (7Б): мягкая пауза, блокирует паузу/автопаузу поверх. */
  readonly perkOpen?: boolean;
  /** Памятка «Как играть» (7В): модальный слой поверх меню/паузы. */
  readonly helpOpen?: boolean;
  /** Экран открытия сундука (7В): модальный слой поверх гаража. */
  readonly chestRevealOpen?: boolean;
}

/** Модальные экраны (результаты, поражение, перк, памятка, сундук) блокируют паузу. */
export function isModalOpen(modal: ModalState): boolean {
  return (
    modal.resultsOpen === true ||
    modal.defeatOpen === true ||
    modal.perkOpen === true ||
    modal.helpOpen === true ||
    modal.chestRevealOpen === true
  );
}

export interface PauseKeyState {
  readonly screen: PlayScreen;
  readonly modal: ModalState;
  readonly garageOpen: boolean;
  readonly settingsOpen: boolean;
}

export type PauseKeyAction = 'pause' | 'resume';

/**
 * Esc/P: при открытых результатах/поражении пауза поверх них не
 * открывается; в гараже/настройках клавиша игнорируется; иначе — пауза из
 * игры или «Продолжить» из паузы. Без DOM, покрывается unit-тестами.
 */
export function resolvePauseKeyAction(input: PauseKeyState): PauseKeyAction | null {
  if (isModalOpen(input.modal)) return null;
  if (input.garageOpen || input.settingsOpen) return null;
  if (input.screen === 'playing') return 'pause';
  if (input.screen === 'paused') return 'resume';
  return null;
}

export interface AutoPauseState {
  readonly screen: PlayScreen;
  readonly modal: ModalState;
  readonly frozen: boolean;
  readonly showcase: boolean;
}

/** Автопауза при скрытии вкладки: не срабатывает поверх результатов/поражения. */
export function shouldAutoPauseOnHidden(input: AutoPauseState): boolean {
  if (input.frozen || input.showcase) return false;
  if (input.screen !== 'playing') return false;
  return !isModalOpen(input.modal);
}
