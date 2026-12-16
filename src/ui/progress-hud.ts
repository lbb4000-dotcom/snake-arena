/**
 * Компактный DOM-HUD прогрессии этапа 7Б: активный контракт с полосой,
 * кубки/звание и уровень Пилота. Расположен под левой канвас-панелью, не
 * пересекается с нижними баннерами 7А; обновляет текст только при изменении.
 */
import type { ContractState } from '../game/contracts';
import {
  rankForTrophies,
  totalStars,
  pilotXpProgress,
  pilotXpToNext,
  PILOT_MAX_LEVEL,
} from '../game/progression';
import type { SaveData } from '../save/schema';

export class ProgressHud {
  private readonly root: HTMLDivElement;
  private readonly contractLabel: HTMLSpanElement;
  private readonly contractFill: HTMLElement;
  private readonly trophiesLabel: HTMLSpanElement;
  private readonly pilotLabel: HTMLSpanElement;
  private readonly pilotFill: HTMLElement;
  private readonly toast: HTMLDivElement;
  private lastContract = '';
  private lastTrophies = '';
  private lastPilot = '';
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(host: HTMLElement) {
    const root = document.createElement('div');
    root.className = 'progress-hud';
    root.setAttribute('aria-live', 'polite');

    const contractRow = document.createElement('div');
    contractRow.className = 'progress-hud-row progress-hud-contract';
    const contractLabel = document.createElement('span');
    contractLabel.className = 'progress-hud-label';
    const contractBar = document.createElement('div');
    contractBar.className = 'progress-hud-bar';
    const contractFill = document.createElement('i');
    contractBar.append(contractFill);
    contractRow.append(contractLabel, contractBar);

    const metaRow = document.createElement('div');
    metaRow.className = 'progress-hud-row progress-hud-meta';
    const trophiesLabel = document.createElement('span');
    trophiesLabel.className = 'progress-hud-trophies';
    const pilotLabel = document.createElement('span');
    pilotLabel.className = 'progress-hud-pilot';
    metaRow.append(trophiesLabel, pilotLabel);

    const pilotBar = document.createElement('div');
    pilotBar.className = 'progress-hud-bar progress-hud-pilot-bar';
    const pilotFill = document.createElement('i');
    pilotBar.append(pilotFill);
    metaRow.append(pilotBar);

    root.append(contractRow, metaRow);

    const toast = document.createElement('div');
    toast.className = 'progress-toast';
    toast.hidden = true;

    host.append(root, toast);
    this.root = root;
    this.contractLabel = contractLabel;
    this.contractFill = contractFill;
    this.trophiesLabel = trophiesLabel;
    this.pilotLabel = pilotLabel;
    this.pilotFill = pilotFill;
    this.toast = toast;
  }

  update(contract: ContractState, data: SaveData): void {
    const contractText = `Контракт: ${contract.title} ${Math.floor(contract.progress)}/${contract.target}`;
    if (contractText !== this.lastContract) {
      this.lastContract = contractText;
      this.contractLabel.textContent = contractText;
    }
    const contractRatio = Math.max(0, Math.min(1, contract.ratio));
    this.contractFill.style.width = `${(contractRatio * 100).toFixed(1)}%`;

    const rank = rankForTrophies(data.trophies);
    const trophiesText = `Кубки ${data.trophies} · ${rank.title}`;
    if (trophiesText !== this.lastTrophies) {
      this.lastTrophies = trophiesText;
      this.trophiesLabel.textContent = trophiesText;
    }

    const progress = pilotXpProgress(data.xp);
    const need = pilotXpToNext(progress.level);
    const pilotText =
      progress.level >= PILOT_MAX_LEVEL
        ? `Пилот Ур. ${PILOT_MAX_LEVEL} · MAX`
        : `Пилот Ур. ${progress.level} · ${Math.floor(progress.into)}/${need} XP`;
    if (pilotText !== this.lastPilot) {
      this.lastPilot = pilotText;
      this.pilotLabel.textContent = pilotText;
    }
    const pilotRatio = need > 0 ? Math.max(0, Math.min(1, progress.into / need)) : 1;
    this.pilotFill.style.width = `${(pilotRatio * 100).toFixed(1)}%`;

    const title = `Монеты: ${data.coins} · Звёзды: ${totalStars(data.stageStars)}/18`;
    this.root.title = title;
  }

  /** Короткое всплывающее сообщение (контракт выполнен/награда). */
  showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.hidden = false;
    this.toast.classList.remove('is-visible');
    // Перезапуск CSS-анимации без утечек: один таймер на последнее сообщение.
    void this.toast.offsetWidth;
    this.toast.classList.add('is-visible');
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toast.classList.remove('is-visible');
      this.toast.hidden = true;
      this.toastTimer = null;
    }, 2600);
  }

  destroy(): void {
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.root.remove();
    this.toast.remove();
  }
}
