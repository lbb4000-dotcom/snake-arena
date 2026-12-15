/**
 * Слот OTA-обновлений этапа 5Б: текущая версия, кнопка «Проверить обновления»
 * и статус-заглушка. Сетевых запросов и реализации OTA здесь нет — только
 * хук `onCheckUpdates` для этапа 6.
 */
import { APP_VERSION, UPDATES_PLACEHOLDER_STATUS } from '../version';
export { APP_VERSION, UPDATES_PLACEHOLDER_STATUS } from '../version';

export interface UpdateCheckResult {
  /** Короткий статус: none/available/later/error (этап 6). */
  status: 'none' | 'available' | 'later' | 'error';
  /** Готовая строка статуса для UI. */
  message: string;
}

export type UpdateCheckHook = () => UpdateCheckResult | null | void;

export interface UpdatesSlotOptions {
  version?: string;
  onCheckUpdates?: UpdateCheckHook;
  onUiClick?: () => void;
}

/** Чистое приведение ответа хука к строке статуса. */
export function updateStatusText(result: UpdateCheckResult | null | undefined): string {
  if (result === null || result === undefined) return UPDATES_PLACEHOLDER_STATUS;
  if (typeof result.message === 'string' && result.message.trim() !== '') return result.message;
  return UPDATES_PLACEHOLDER_STATUS;
}

export class UpdatesSlot {
  readonly element: HTMLDivElement;
  private readonly button: HTMLButtonElement;
  private readonly statusLabel: HTMLSpanElement;
  private readonly onCheckUpdates: UpdateCheckHook | null;
  private readonly onUiClick: (() => void) | null;
  private statusValue = UPDATES_PLACEHOLDER_STATUS;

  constructor(options: UpdatesSlotOptions = {}) {
    this.onCheckUpdates = options.onCheckUpdates ?? null;
    this.onUiClick = options.onUiClick ?? null;

    const root = document.createElement('div');
    root.className = 'updates-slot';

    const info = document.createElement('div');
    info.className = 'updates-slot-info';
    const title = document.createElement('strong');
    title.textContent = 'Обновления';
    const version = document.createElement('span');
    version.className = 'updates-slot-version';
    version.textContent = `Версия ${options.version ?? APP_VERSION}`;
    info.append(title, version);

    const status = document.createElement('span');
    status.className = 'updates-slot-status';
    status.setAttribute('role', 'status');
    status.textContent = this.statusValue;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'updates-slot-button';
    button.textContent = 'Проверить обновления';
    button.addEventListener('click', this.onClick);

    root.append(info, status, button);
    this.element = root;
    this.button = button;
    this.statusLabel = status;
  }

  get status(): string {
    return this.statusValue;
  }

  setStatus(text: string): void {
    this.statusValue = text;
    this.statusLabel.textContent = text;
  }

  /** Ручная проверка: только локальный хук/заглушка, без сети. */
  check(): UpdateCheckResult {
    if (this.onUiClick !== null) this.onUiClick();
    let result: UpdateCheckResult | null | void = null;
    if (this.onCheckUpdates !== null) {
      try {
        result = this.onCheckUpdates();
      } catch {
        result = null;
      }
    }
    const text = updateStatusText(result ?? null);
    this.setStatus(text);
    return result ?? { status: 'none', message: text };
  }

  destroy(): void {
    this.button.removeEventListener('click', this.onClick);
    this.element.remove();
  }

  private readonly onClick = (): void => {
    this.check();
  };
}
