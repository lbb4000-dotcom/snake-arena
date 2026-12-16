/**
 * DOM-оверлей «Настройки» этапа 4C2: mute, громкость, вибрация, пресет
 * качества и набор еды. Оверлей только рисует состояние и шлёт колбэки;
 * сохранение и применение к аудио/вибро/рендеру делает приложение через
 * чистые операции `src/save/settings.ts`. Открытие — кнопка HUD, `S`/`Ы`,
 * закрытие — `Esc`, «×», «Закрыть» или клик по фону.
 */
import { createDefaultSave } from '../save/defaults';
import { CONTROL_MODES, FOOD_SET_IDS, QUALITY_SETTINGS } from '../save/schema';
import type { ControlMode, FoodSetId, QualitySetting, SaveData } from '../save/schema';
import { UpdatesSlot } from './updates';
import type { UpdatesController } from './updates';

export interface SettingsCallbacks {
  onSetMute(mute: boolean): void;
  onSetVolume(volume: number): void;
  onSetVibration(enabled: boolean): void;
  onSetQuality(quality: QualitySetting): void;
  onSetControlMode(mode: ControlMode): void;
  onSetShowFps(enabled: boolean): void;
  onSelectFood(food: FoodSetId): void;
  updates: UpdatesController;
  onUiClick(): void;
  onOpen(): void;
  onClose(): void;
}

const QUALITY_LABELS: Readonly<Record<QualitySetting, string>> = {
  auto: 'Авто',
  econom: 'Эконом',
  ultra: 'Ультра',
};

const FOOD_LABELS: Readonly<Record<FoodSetId, string>> = {
  crystals: 'Кристаллы',
  neon: 'Неоновые сферы',
  fruits: 'Фрукты',
};

const CONTROL_LABELS: Readonly<Record<ControlMode, string>> = {
  joystick: 'Джойстик',
  follow: 'Тык и полёт',
};

/** Демонстрационное сохранение для скриншота `?ui=settings` (без записи в localStorage). */
export function createSettingsShowcaseSave(): SaveData {
  const data = createDefaultSave();
  return {
    ...data,
    coins: 2600,
    settings: {
      quality: 'auto',
      mute: false,
      volume: 0.65,
      vibration: true,
      controlMode: 'joystick',
      showFps: false,
    },
    selectedFood: 'crystals',
  };
}

export class SettingsOverlay {
  private readonly callbacks: SettingsCallbacks;
  private readonly overlay: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly soundToggle: HTMLInputElement;
  private readonly volumeSlider: HTMLInputElement;
  private readonly volumeValue: HTMLSpanElement;
  private readonly vibrationToggle: HTMLInputElement;
  private readonly fpsToggle: HTMLInputElement;
  private readonly qualityRow: HTMLDivElement;
  private readonly controlRow: HTMLDivElement;
  private readonly foodRow: HTMLDivElement;
  private readonly qualityButtons: HTMLButtonElement[] = [];
  private readonly controlButtons: HTMLButtonElement[] = [];
  private readonly foodButtons: HTMLButtonElement[] = [];
  private readonly updates: UpdatesSlot;
  private readonly closeButton: HTMLButtonElement;
  private data: SaveData = createDefaultSave();
  private openValue = false;
  private syncing = false;

  constructor(host: HTMLElement, callbacks: SettingsCallbacks) {
    this.callbacks = callbacks;

    const overlay = document.createElement('div');
    overlay.className = 'settings-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Настройки');

    const panel = document.createElement('div');
    panel.className = 'settings-panel';

    const header = document.createElement('header');
    header.className = 'settings-header';
    const title = document.createElement('h2');
    title.className = 'settings-title';
    title.textContent = 'НАСТРОЙКИ';
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'settings-close';
    closeButton.setAttribute('aria-label', 'Закрыть настройки');
    closeButton.textContent = '×';
    closeButton.addEventListener('click', () => this.close());
    header.append(title, closeButton);

    const body = document.createElement('div');
    body.className = 'settings-body';

    const soundSection = document.createElement('section');
    soundSection.className = 'settings-section settings-section-sound';
    const soundTitle = document.createElement('h3');
    soundTitle.textContent = 'Звук и вибро';
    soundSection.append(soundTitle);

    const soundToggle = this.createToggle(
      'Звук',
      'Выключить или включить все звуки игры',
      'settings-sound',
    );
    this.soundToggle = soundToggle.input;
    soundSection.append(soundToggle.row);

    const volumeRow = document.createElement('label');
    volumeRow.className = 'settings-row settings-row-slider';
    const volumeInfo = document.createElement('span');
    volumeInfo.className = 'settings-row-text';
    const volumeTitle = document.createElement('strong');
    volumeTitle.textContent = 'Громкость';
    const volumeHint = document.createElement('small');
    volumeHint.textContent = 'Общая громкость звуков и UI-клика';
    volumeInfo.append(volumeTitle, volumeHint);
    const volumeSlider = document.createElement('input');
    volumeSlider.type = 'range';
    volumeSlider.className = 'settings-slider';
    volumeSlider.min = '0';
    volumeSlider.max = '100';
    volumeSlider.step = '1';
    volumeSlider.value = '80';
    volumeSlider.setAttribute('aria-label', 'Громкость');
    const volumeValue = document.createElement('span');
    volumeValue.className = 'settings-value';
    volumeValue.textContent = '80%';
    volumeRow.append(volumeInfo, volumeSlider, volumeValue);
    this.volumeSlider = volumeSlider;
    this.volumeValue = volumeValue;
    volumeSlider.addEventListener('input', this.onVolumeInput);
    volumeSlider.addEventListener('change', this.onVolumeChange);
    soundSection.append(volumeRow);

    const vibrationToggle = this.createToggle(
      'Вибрация',
      'Короткие паттерны на убийства, боссов и победу',
      'settings-vibration',
    );
    this.vibrationToggle = vibrationToggle.input;
    vibrationToggle.input.addEventListener('change', this.onVibrationChange);
    soundSection.append(vibrationToggle.row);
    soundToggle.input.addEventListener('change', this.onSoundChange);

    const controlSection = document.createElement('section');
    controlSection.className = 'settings-section settings-section-control';
    const controlTitle = document.createElement('h3');
    controlTitle.textContent = 'Управление';
    const controlRow = document.createElement('div');
    controlRow.className = 'settings-segmented';
    for (let i = 0; i < CONTROL_MODES.length; i++) {
      const mode = CONTROL_MODES[i] as ControlMode;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'settings-segment';
      button.dataset.controlMode = mode;
      button.textContent = CONTROL_LABELS[mode];
      button.setAttribute('aria-pressed', 'false');
      this.controlButtons.push(button);
      controlRow.append(button);
    }
    const controlHint = document.createElement('p');
    controlHint.className = 'settings-control-hint';
    controlHint.textContent =
      'Сенсор: плавающий джойстик или «за пальцем». Клавиатура и мышь работают всегда.';
    controlSection.append(controlTitle, controlRow, controlHint);
    this.controlRow = controlRow;
    controlRow.addEventListener('click', this.onControlClick);

    const qualitySection = document.createElement('section');
    qualitySection.className = 'settings-section settings-section-quality';
    const qualityTitle = document.createElement('h3');
    qualityTitle.textContent = 'Качество графики';
    const qualityRow = document.createElement('div');
    qualityRow.className = 'settings-segmented';
    for (let i = 0; i < QUALITY_SETTINGS.length; i++) {
      const quality = QUALITY_SETTINGS[i] as QualitySetting;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'settings-segment';
      button.dataset.quality = quality;
      button.textContent = QUALITY_LABELS[quality];
      button.setAttribute('aria-pressed', 'false');
      this.qualityButtons.push(button);
      qualityRow.append(button);
    }
    qualitySection.append(qualityTitle, qualityRow);
    this.qualityRow = qualityRow;
    qualityRow.addEventListener('click', this.onQualityClick);

    const foodSection = document.createElement('section');
    foodSection.className = 'settings-section settings-section-food';
    const foodTitle = document.createElement('h3');
    foodTitle.textContent = 'Набор еды';
    const foodRow = document.createElement('div');
    foodRow.className = 'settings-segmented';
    for (let i = 0; i < FOOD_SET_IDS.length; i++) {
      const food = FOOD_SET_IDS[i] as FoodSetId;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'settings-segment';
      button.dataset.food = food;
      button.textContent = FOOD_LABELS[food];
      button.setAttribute('aria-pressed', 'false');
      this.foodButtons.push(button);
      foodRow.append(button);
    }
    foodSection.append(foodTitle, foodRow);
    this.foodRow = foodRow;
    foodRow.addEventListener('click', this.onFoodClick);

    const updatesSection = document.createElement('section');
    updatesSection.className = 'settings-section settings-section-updates';
    const updatesTitle = document.createElement('h3');
    updatesTitle.textContent = 'Обновления / Версия';
    this.updates = new UpdatesSlot({
      controller: callbacks.updates,
      variant: 'settings',
      onUiClick: callbacks.onUiClick,
    });
    updatesSection.append(updatesTitle, this.updates.element);

    const debugSection = document.createElement('section');
    debugSection.className = 'settings-section settings-section-debug';
    const debugTitle = document.createElement('h3');
    debugTitle.textContent = 'Отладка';
    const fpsToggle = this.createToggle(
      'FPS-счётчик',
      'Показывать счётчик кадров в HUD (по умолчанию скрыт)',
      'settings-show-fps',
    );
    this.fpsToggle = fpsToggle.input;
    fpsToggle.input.addEventListener('change', this.onFpsChange);
    debugSection.append(debugTitle, fpsToggle.row);

    body.append(soundSection, controlSection, qualitySection, foodSection, debugSection, updatesSection);

    const footer = document.createElement('footer');
    footer.className = 'settings-footer';
    const hint = document.createElement('span');
    hint.className = 'settings-hint';
    hint.textContent = 'S / Ы — открыть или закрыть · Esc — закрыть';
    const footerClose = document.createElement('button');
    footerClose.type = 'button';
    footerClose.className = 'settings-button settings-button-close';
    footerClose.textContent = 'Закрыть';
    footerClose.addEventListener('click', () => this.close());
    footer.append(hint, footerClose);

    panel.append(header, body, footer);
    overlay.append(panel);
    host.append(overlay);

    this.overlay = overlay;
    this.panel = panel;
    this.closeButton = closeButton;

    this.overlay.addEventListener('click', this.onBackdropClick);
    window.addEventListener('keydown', this.onKeyDown);
  }

  private createToggle(
    titleText: string,
    hintText: string,
    className: string,
  ): { row: HTMLLabelElement; input: HTMLInputElement } {
    const row = document.createElement('label');
    row.className = 'settings-row settings-row-toggle';
    const info = document.createElement('span');
    info.className = 'settings-row-text';
    const title = document.createElement('strong');
    title.textContent = titleText;
    const hint = document.createElement('small');
    hint.textContent = hintText;
    info.append(title, hint);
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = `settings-switch ${className}`;
    row.append(info, input);
    return { row, input };
  }

  get isOpen(): boolean {
    return this.openValue;
  }

  setData(data: SaveData): void {
    this.data = data;
    this.syncing = true;
    try {
      this.soundToggle.checked = !data.settings.mute;
      const percent = Math.round(data.settings.volume * 100);
      this.volumeSlider.value = String(percent);
      this.volumeValue.textContent = `${percent}%`;
      this.vibrationToggle.checked = data.settings.vibration;
      this.fpsToggle.checked = data.settings.showFps === true;
      for (let i = 0; i < this.qualityButtons.length; i++) {
        const button = this.qualityButtons[i] as HTMLButtonElement;
        const selected = button.dataset.quality === data.settings.quality;
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-pressed', selected ? 'true' : 'false');
      }
      for (let i = 0; i < this.controlButtons.length; i++) {
        const button = this.controlButtons[i] as HTMLButtonElement;
        const selected = button.dataset.controlMode === data.settings.controlMode;
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-pressed', selected ? 'true' : 'false');
      }
      for (let i = 0; i < this.foodButtons.length; i++) {
        const button = this.foodButtons[i] as HTMLButtonElement;
        const selected = button.dataset.food === data.selectedFood;
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-pressed', selected ? 'true' : 'false');
      }
    } finally {
      this.syncing = false;
    }
  }

  open(): void {
    if (this.openValue) return;
    this.openValue = true;
    this.overlay.hidden = false;
    this.panel.classList.add('is-open');
    this.setData(this.data);
    this.closeButton.focus();
    this.updates.refresh();
    this.callbacks.onUiClick();
    this.callbacks.onOpen();
  }

  close(): void {
    if (!this.openValue) return;
    this.openValue = false;
    this.overlay.hidden = true;
    this.panel.classList.remove('is-open');
    this.callbacks.onUiClick();
    this.callbacks.onClose();
  }

  toggle(): void {
    if (this.openValue) this.close();
    else this.open();
  }

  private readonly onSoundChange = (): void => {
    if (this.syncing) return;
    this.callbacks.onSetMute(!this.soundToggle.checked);
    this.callbacks.onUiClick();
  };

  private readonly onVolumeInput = (): void => {
    if (this.syncing) return;
    const percent = Number(this.volumeSlider.value);
    const volume = Number.isFinite(percent) ? percent / 100 : 0;
    this.volumeValue.textContent = `${Math.round(Math.min(100, Math.max(0, percent)))}%`;
    this.callbacks.onSetVolume(volume);
  };

  private readonly onVolumeChange = (): void => {
    if (this.syncing) return;
    this.callbacks.onUiClick();
  };

  private readonly onVibrationChange = (): void => {
    if (this.syncing) return;
    this.callbacks.onSetVibration(this.vibrationToggle.checked);
    this.callbacks.onUiClick();
  };

  private readonly onFpsChange = (): void => {
    if (this.syncing) return;
    this.callbacks.onSetShowFps(this.fpsToggle.checked);
    this.callbacks.onUiClick();
  };

  private readonly onQualityClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>('button[data-quality]');
    const value = button?.dataset.quality;
    if (value === 'auto' || value === 'econom' || value === 'ultra') {
      this.callbacks.onSetQuality(value);
      this.callbacks.onUiClick();
    }
  };

  private readonly onControlClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>('button[data-control-mode]');
    const value = button?.dataset.controlMode;
    if (value === 'joystick' || value === 'follow') {
      this.callbacks.onSetControlMode(value);
      this.callbacks.onUiClick();
    }
  };

  private readonly onFoodClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>('button[data-food]');
    const value = button?.dataset.food;
    if (value === 'crystals' || value === 'neon' || value === 'fruits') {
      this.callbacks.onSelectFood(value);
      this.callbacks.onUiClick();
    }
  };

  private readonly onBackdropClick = (event: MouseEvent): void => {
    if (event.target === this.overlay) this.close();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    if (event.key === 's' || event.key === 'S' || event.key === 'ы' || event.key === 'Ы') {
      event.preventDefault();
      this.toggle();
      return;
    }
    if (event.key === 'Escape' && this.openValue) {
      event.preventDefault();
      this.close();
    }
  };

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.overlay.removeEventListener('click', this.onBackdropClick);
    this.volumeSlider.removeEventListener('input', this.onVolumeInput);
    this.volumeSlider.removeEventListener('change', this.onVolumeChange);
    this.soundToggle.removeEventListener('change', this.onSoundChange);
    this.vibrationToggle.removeEventListener('change', this.onVibrationChange);
    this.fpsToggle.removeEventListener('change', this.onFpsChange);
    this.qualityRow.removeEventListener('click', this.onQualityClick);
    this.controlRow.removeEventListener('click', this.onControlClick);
    this.foodRow.removeEventListener('click', this.onFoodClick);
    this.updates.destroy();
    this.overlay.remove();
  }
}

/** Кнопка «Настройки» в HUD (под кнопкой гаража). */
export class SettingsHudButton {
  private readonly button: HTMLButtonElement;

  constructor(host: HTMLElement, onClick: () => void) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'settings-hud-button';
    button.setAttribute('aria-label', 'Открыть настройки (S)');
    button.textContent = 'НАСТРОЙКИ';
    button.addEventListener('click', onClick);
    host.append(button);
    this.button = button;
  }

  setOpen(open: boolean): void {
    this.button.classList.toggle('is-active', open);
    this.button.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  destroy(): void {
    this.button.remove();
  }
}
