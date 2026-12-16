/**
 * Меню паузы и кнопка паузы в HUD (этап 5Б). Оверлей только рисует состояние
 * и шлёт колбэки; мир и звук останавливает приложение.
 */
import { createDefaultSave } from '../save/defaults';
import type { ControlMode, SaveData } from '../save/schema';

export interface PauseCallbacks {
  onResume(): void;
  onRestart(): void;
  onGoMenu(): void;
  onOpenSettings(): void;
  onOpenGarage(): void;
  /** Этап 7В: памятка «? Как играть» (необязательный колбэк для старых тестов). */
  onOpenHelp?(): void;
  onSetControlMode(mode: ControlMode): void;
  onSetShowFps(showFps: boolean): void;
  onUiClick(): void;
}

const CONTROL_LABELS: Readonly<Record<ControlMode, string>> = {
  joystick: 'Джойстик',
  follow: 'Тык и полёт',
};

const CONTROL_MODES: readonly ControlMode[] = ['joystick', 'follow'];

export class PauseOverlay {
  private readonly callbacks: PauseCallbacks;
  private readonly overlay: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly resumeButton: HTMLButtonElement;
  private readonly controlButtons: HTMLButtonElement[] = [];
  private readonly fpsButton: HTMLButtonElement;
  private data: SaveData = createDefaultSave();
  private openValue = false;

  constructor(host: HTMLElement, callbacks: PauseCallbacks) {
    this.callbacks = callbacks;

    const overlay = document.createElement('div');
    overlay.className = 'pause-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Пауза');

    const panel = document.createElement('div');
    panel.className = 'pause-panel';

    const header = document.createElement('header');
    header.className = 'pause-header';
    const title = document.createElement('h2');
    title.className = 'pause-title';
    title.textContent = 'ПАУЗА';
    const subtitle = document.createElement('span');
    subtitle.className = 'pause-subtitle';
    subtitle.textContent = 'Забег приостановлен';
    header.append(title, subtitle);

    const actions = document.createElement('div');
    actions.className = 'pause-actions';

    const resumeButton = this.createAction('Продолжить', 'resume', 'pause-button-primary');
    const restartButton = this.createAction('Заново', 'restart', '');
    const menuButton = this.createAction('В меню', 'menu', '');
    const settingsButton = this.createAction('Настройки', 'settings', '');
    const garageButton = this.createAction('Гараж', 'garage', '');
    const helpButton = this.createAction('? Как играть', 'help', 'pause-help-button');
    actions.append(resumeButton, restartButton, menuButton, settingsButton, garageButton, helpButton);
    actions.addEventListener('click', this.onActionClick);

    const controlSection = document.createElement('section');
    controlSection.className = 'pause-control';
    const controlTitle = document.createElement('h3');
    controlTitle.textContent = 'Управление';
    const controlRow = document.createElement('div');
    controlRow.className = 'pause-segmented';
    for (let i = 0; i < CONTROL_MODES.length; i++) {
      const mode = CONTROL_MODES[i] as ControlMode;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pause-segment';
      button.dataset.controlMode = mode;
      button.textContent = CONTROL_LABELS[mode];
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => this.onControlClick(mode));
      this.controlButtons.push(button);
      controlRow.append(button);
    }
    const controlHint = document.createElement('p');
    controlHint.className = 'pause-control-hint';
    controlHint.textContent =
      'Джойстик появляется под пальцем. «Тык и полёт» ведёт змейку к точке касания.';
    controlSection.append(controlTitle, controlRow, controlHint);

    const debugRow = document.createElement('div');
    debugRow.className = 'pause-segmented pause-debug-row';
    const fpsButton = document.createElement('button');
    fpsButton.type = 'button';
    fpsButton.className = 'pause-segment pause-fps-button';
    fpsButton.dataset.showFps = 'true';
    fpsButton.textContent = 'FPS-счётчик';
    fpsButton.setAttribute('aria-pressed', 'false');
    fpsButton.addEventListener('click', () => this.onFpsClick());
    debugRow.append(fpsButton);
    controlSection.append(debugRow);

    panel.append(header, actions, controlSection);
    overlay.append(panel);
    host.append(overlay);

    this.overlay = overlay;
    this.panel = panel;
    this.resumeButton = resumeButton;
    this.fpsButton = fpsButton;
    this.actions = actions;
    this.overlay.addEventListener('click', this.onBackdropClick);
  }

  private readonly actions: HTMLDivElement;

  get isOpen(): boolean {
    return this.openValue;
  }

  setData(data: SaveData): void {
    this.data = data;
    for (let i = 0; i < this.controlButtons.length; i++) {
      const button = this.controlButtons[i] as HTMLButtonElement;
      const selected = button.dataset.controlMode === data.settings.controlMode;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    }
    const fpsSelected = data.settings.showFps === true;
    this.fpsButton.classList.toggle('is-selected', fpsSelected);
    this.fpsButton.setAttribute('aria-pressed', fpsSelected ? 'true' : 'false');
  }

  open(): void {
    if (this.openValue) return;
    this.openValue = true;
    this.overlay.hidden = false;
    this.panel.classList.add('is-open');
    this.setData(this.data);
    this.resumeButton.focus();
  }

  close(): void {
    if (!this.openValue) return;
    this.openValue = false;
    this.overlay.hidden = true;
    this.panel.classList.remove('is-open');
  }

  toggle(): void {
    if (this.openValue) this.close();
    else this.open();
  }

  destroy(): void {
    this.overlay.removeEventListener('click', this.onBackdropClick);
    this.actions.removeEventListener('click', this.onActionClick);
    this.overlay.remove();
  }

  private createAction(
    label: string,
    action: string,
    extraClass: string,
  ): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `pause-button ${extraClass}`.trim();
    button.dataset.action = action;
    button.textContent = label;
    return button;
  }

  private onAction(action: string): void {
    this.callbacks.onUiClick();
    switch (action) {
      case 'resume':
        this.callbacks.onResume();
        break;
      case 'restart':
        this.callbacks.onRestart();
        break;
      case 'menu':
        this.callbacks.onGoMenu();
        break;
      case 'settings':
        this.callbacks.onOpenSettings();
        break;
      case 'garage':
        this.callbacks.onOpenGarage();
        break;
      case 'help':
        if (this.callbacks.onOpenHelp !== undefined) this.callbacks.onOpenHelp();
        break;
      default:
        break;
    }
  }

  private onControlClick(mode: ControlMode): void {
    this.callbacks.onUiClick();
    this.callbacks.onSetControlMode(mode);
  }

  private onFpsClick(): void {
    this.callbacks.onUiClick();
    this.callbacks.onSetShowFps(!(this.data.settings.showFps === true));
  }

  /**
   * Тап по фону оверлея — та же семантика, что у кнопки «Продолжить»:
   * приложение должно вернуть экран в игру (ScreenState.resume), а не просто
   * скрыть разметку. Иначе игра остаётся в 'paused' без видимого меню паузы.
   */
  private readonly onBackdropClick = (event: MouseEvent): void => {
    if (event.target !== this.overlay) return;
    this.callbacks.onUiClick();
    this.callbacks.onResume();
  };

  private readonly onActionClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>('button[data-action]');
    const action = button?.dataset.action;
    if (action !== undefined) this.onAction(action);
  };
}

/** Кнопка паузы в HUD (верх, safe-area). */
export class PauseHudButton {
  readonly element: HTMLButtonElement;

  constructor(host: HTMLElement, onClick: () => void) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pause-hud-button';
    button.setAttribute('aria-label', 'Пауза (Esc или P)');
    const bars = document.createElement('span');
    bars.className = 'pause-hud-icon';
    bars.setAttribute('aria-hidden', 'true');
    bars.append(document.createElement('i'), document.createElement('i'));
    button.append(bars);
    button.addEventListener('click', onClick);
    host.append(button);
    this.element = button;
  }

  setVisible(visible: boolean): void {
    this.element.hidden = !visible;
  }

  destroy(): void {
    this.element.remove();
  }
}
