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
  private lastContractTitle = '';
  private lastContractProgress = -1;
  private lastContractTarget = -1;
  private lastContractRatio = -1;
  private lastTrophiesValue = -1;
  private lastXp = -1;
  private lastTitleCoins = -1;
  private lastTitleStars = -1;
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
    const progressValue = Math.floor(contract.progress);
    if (
      contract.title !== this.lastContractTitle ||
      progressValue !== this.lastContractProgress ||
      contract.target !== this.lastContractTarget
    ) {
      this.lastContractTitle = contract.title;
      this.lastContractProgress = progressValue;
      this.lastContractTarget = contract.target;
      this.contractLabel.textContent = `Контракт: ${contract.title} ${progressValue}/${contract.target}`;
    }
    const contractRatio = Number.isFinite(contract.ratio) ? contract.ratio : 0;
    if (contractRatio !== this.lastContractRatio) {
      this.lastContractRatio = contractRatio;
      const clamped = Math.max(0, Math.min(1, contractRatio));
      this.contractFill.style.width = `${(clamped * 100).toFixed(1)}%`;
    }

    const trophies = Number.isFinite(data.trophies) ? data.trophies : 0;
    if (trophies !== this.lastTrophiesValue) {
      this.lastTrophiesValue = trophies;
      const rank = rankForTrophies(trophies);
      this.trophiesLabel.textContent = `Кубки ${trophies} · ${rank.title}`;
    }

    const xp = Number.isFinite(data.xp) ? data.xp : 0;
    if (xp !== this.lastXp) {
      this.lastXp = xp;
      const progress = pilotXpProgress(xp);
      const need = pilotXpToNext(progress.level);
      const pilotText =
        progress.level >= PILOT_MAX_LEVEL
          ? `Пилот Ур. ${PILOT_MAX_LEVEL} · MAX`
          : `Пилот Ур. ${progress.level} · ${Math.floor(progress.into)}/${need} XP`;
      this.pilotLabel.textContent = pilotText;
      const pilotRatio = need > 0 ? Math.max(0, Math.min(1, progress.into / need)) : 1;
      this.pilotFill.style.width = `${(pilotRatio * 100).toFixed(1)}%`;
    }

    const coins = Number.isFinite(data.coins) ? data.coins : 0;
    const stars = totalStars(data.stageStars);
    if (coins !== this.lastTitleCoins || stars !== this.lastTitleStars) {
      this.lastTitleCoins = coins;
      this.lastTitleStars = stars;
      this.root.title = `Монеты: ${coins} · Звёзды: ${stars}/18`;
    }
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
