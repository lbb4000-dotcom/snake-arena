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
