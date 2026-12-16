/**
 * Экран поражения Кампании (этап 7А): «ПОРАЖЕНИЕ», краткая сводка и кнопки
 * «Ещё раз», «В Гараж» рядом и «В меню». Оверлей только отображает данные и
 * шлёт колбэки; мир и навигацию ведёт приложение.
 */

export interface CampaignDefeatData {
  readonly level: number;
  readonly score: number;
  readonly kills: number;
}

export interface CampaignDefeatCallbacks {
  onRestart(): void;
  onGoGarage(): void;
  onGoMenu(): void;
  onUiClick(): void;
}

export const CAMPAIGN_DEFEAT_OVERLAY_TITLE = 'ПОРАЖЕНИЕ';
export const CAMPAIGN_DEFEAT_RESTART_LABEL = 'Ещё раз';
export const CAMPAIGN_DEFEAT_GARAGE_LABEL = 'В Гараж';
export const CAMPAIGN_DEFEAT_MENU_LABEL = 'В меню';

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return String(Math.round(value));
}

export class CampaignDefeatOverlay {
  private readonly callbacks: CampaignDefeatCallbacks;
  private readonly overlay: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly title: HTMLHeadingElement;
  private readonly summary: HTMLParagraphElement;
  private readonly buttons: HTMLButtonElement[] = [];
  private openValue = false;

  constructor(host: HTMLElement, callbacks: CampaignDefeatCallbacks) {
    this.callbacks = callbacks;

    const overlay = document.createElement('div');
    overlay.className = 'campaign-defeat-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', CAMPAIGN_DEFEAT_OVERLAY_TITLE);

    const panel = document.createElement('div');
    panel.className = 'campaign-defeat-panel';

    const header = document.createElement('header');
    header.className = 'campaign-defeat-header';
    const title = document.createElement('h2');
    title.className = 'campaign-defeat-title';
    title.textContent = CAMPAIGN_DEFEAT_OVERLAY_TITLE;
    const subtitle = document.createElement('p');
    subtitle.className = 'campaign-defeat-subtitle';
    subtitle.textContent = 'Жизни закончились — попробуйте ещё раз или загляните в Гараж';
    header.append(title, subtitle);

    const summary = document.createElement('p');
    summary.className = 'campaign-defeat-summary';
    summary.textContent = 'Уровень 1 · Очки 0';

    const actions = document.createElement('div');
    actions.className = 'campaign-defeat-actions';
    const restartButton = this.createButton(
      CAMPAIGN_DEFEAT_RESTART_LABEL,
      'restart',
      'campaign-defeat-button-primary',
    );
    const garageButton = this.createButton(CAMPAIGN_DEFEAT_GARAGE_LABEL, 'garage', '');
    const menuButton = this.createButton(CAMPAIGN_DEFEAT_MENU_LABEL, 'menu', '');
    actions.append(restartButton, garageButton, menuButton);

    panel.append(header, summary, actions);
    overlay.append(panel);
    host.append(overlay);

    this.overlay = overlay;
    this.panel = panel;
    this.title = title;
    this.summary = summary;
  }

  get isOpen(): boolean {
    return this.openValue;
  }

  setData(data: CampaignDefeatData): void {
    const level = Number.isFinite(data.level) && data.level > 0 ? Math.floor(data.level) : 1;
    this.title.textContent = CAMPAIGN_DEFEAT_OVERLAY_TITLE;
    this.summary.textContent =
      `Уровень ${level} · Очки ${formatNumber(data.score)} · Убийства ${formatNumber(data.kills)}`;
  }

  open(data: CampaignDefeatData): void {
    this.setData(data);
    if (this.openValue) return;
    this.openValue = true;
    this.overlay.hidden = false;
    this.panel.classList.add('is-open');
    const first = this.buttons[0];
    if (first !== undefined) first.focus();
  }

  close(): void {
    if (!this.openValue) return;
    this.openValue = false;
    this.overlay.hidden = true;
    this.panel.classList.remove('is-open');
  }

  destroy(): void {
    for (const button of this.buttons) {
      button.removeEventListener('click', this.onButtonClick);
    }
    this.overlay.remove();
  }

  private createButton(label: string, action: string, extraClass: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `campaign-defeat-button ${extraClass}`.trim();
    button.dataset.action = action;
    button.textContent = label;
    button.addEventListener('click', this.onButtonClick);
    this.buttons.push(button);
    return button;
  }

  private readonly onButtonClick = (event: MouseEvent): void => {
    const target = event.currentTarget as HTMLButtonElement | null;
    const action = target?.dataset.action;
    if (action === undefined) return;
    this.callbacks.onUiClick();
    if (action === 'restart') this.callbacks.onRestart();
    else if (action === 'garage') this.callbacks.onGoGarage();
    else if (action === 'menu') this.callbacks.onGoMenu();
  };
}
