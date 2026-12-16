/**
 * Яркий оверлей завершения режима «Охота за сокровищами» (Blitz):
 * «ВРЕМЯ ВЫШЛО!», итоги с разбивкой очков (враги, сюрпризы, лут) и таблица
 * лидеров по очкам. Оверлей только отображает данные и шлёт колбэки.
 */
import { formatTimer } from '../render/hud-format';

/** Строка таблицы лидеров Blitz (структурно совместима с World.blitzStandings). */
export interface BlitzStandingRow {
  readonly id: number;
  readonly isPlayer: boolean;
  readonly score: number;
  readonly mass: number;
  readonly kills: number;
  readonly chests: number;
  readonly rank: number;
}

export interface BlitzResultsData {
  readonly score: number;
  readonly mass: number;
  readonly rank: number;
  readonly kills: number;
  readonly chests: number;
  readonly killScore: number;
  readonly chestScore: number;
  readonly lootScore: number;
  readonly timePlayed: number;
  readonly bestScore: number;
  readonly newRecord: boolean;
  readonly standings: readonly BlitzStandingRow[];
}

export interface BlitzResultsCallbacks {
  onRestart(): void;
  onGoMenu(): void;
  onUiClick(): void;
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return String(Math.round(value));
}

export class BlitzResultsOverlay {
  private readonly callbacks: BlitzResultsCallbacks;
  private readonly overlay: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly title: HTMLHeadingElement;
  private readonly subtitle: HTMLParagraphElement;
  private readonly scoreValue: HTMLElement;
  private readonly recordBadge: HTMLElement;
  private readonly rankValue: HTMLElement;
  private readonly bestValue: HTMLElement;
  private readonly killsCount: HTMLElement;
  private readonly killsPoints: HTMLElement;
  private readonly chestsCount: HTMLElement;
  private readonly chestsPoints: HTMLElement;
  private readonly lootPoints: HTMLElement;
  private readonly boardRows: HTMLElement;
  private readonly buttons: HTMLButtonElement[] = [];
  private readonly rows: HTMLElement[] = [];
  private openValue = false;

  constructor(host: HTMLElement, callbacks: BlitzResultsCallbacks) {
    this.callbacks = callbacks;

    const overlay = document.createElement('div');
    overlay.className = 'blitz-results-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Время вышло');

    const panel = document.createElement('div');
    panel.className = 'blitz-results-panel';

    const header = document.createElement('header');
    header.className = 'blitz-results-header';
    const title = document.createElement('h2');
    title.className = 'blitz-results-title';
    title.textContent = 'ВРЕМЯ ВЫШЛО!';
    const subtitle = document.createElement('p');
    subtitle.className = 'blitz-results-subtitle';
    subtitle.textContent = 'Охота за сокровищами завершена';
    header.append(title, subtitle);

    const scoreBlock = document.createElement('section');
    scoreBlock.className = 'blitz-results-score';
    const scoreLabel = document.createElement('span');
    scoreLabel.className = 'blitz-results-score-label';
    scoreLabel.textContent = 'Набранные очки';
    const scoreValue = document.createElement('strong');
    scoreValue.className = 'blitz-results-score-value';
    scoreValue.textContent = '0';
    const recordBadge = document.createElement('span');
    recordBadge.className = 'blitz-results-record';
    recordBadge.textContent = 'НОВЫЙ РЕКОРД!';
    recordBadge.hidden = true;
    scoreBlock.append(scoreLabel, scoreValue, recordBadge);

    const stats = document.createElement('section');
    stats.className = 'blitz-results-stats';

    const killsRow = this.createStatRow('kills', 'Врагов побеждено');
    const chestsRow = this.createStatRow('chests', 'Сюрпризов взято');
    const lootRow = this.createStatRow('loot', 'Лут и бонусы');
    stats.append(killsRow.row, chestsRow.row, lootRow.row);

    const meta = document.createElement('div');
    meta.className = 'blitz-results-meta';
    const rankValue = document.createElement('span');
    rankValue.className = 'blitz-results-rank';
    rankValue.textContent = 'Место —';
    const bestValue = document.createElement('span');
    bestValue.className = 'blitz-results-best';
    bestValue.textContent = 'Рекорд 0';
    meta.append(rankValue, bestValue);

    const board = document.createElement('section');
    board.className = 'blitz-leaderboard';
    const boardTitle = document.createElement('h3');
    boardTitle.className = 'blitz-leaderboard-title';
    boardTitle.textContent = 'Таблица лидеров';
    const head = document.createElement('div');
    head.className = 'blitz-leaderboard-row blitz-leaderboard-head';
    for (const [cls, text] of [
      ['blitz-board-rank', 'Место'],
      ['blitz-board-name', 'Змейка'],
      ['blitz-board-score', 'Очки'],
      ['blitz-board-kills', 'Враги'],
      ['blitz-board-chests', 'Сюрпризы'],
    ] as const) {
      const cell = document.createElement('span');
      cell.className = cls;
      cell.textContent = text;
      head.append(cell);
    }
    const boardRows = document.createElement('div');
    boardRows.className = 'blitz-leaderboard-rows';
    board.append(boardTitle, head, boardRows);

    const actions = document.createElement('div');
    actions.className = 'blitz-results-actions';
    const restartButton = this.createButton('Играть снова', 'restart', 'blitz-results-button-primary');
    const menuButton = this.createButton('В меню', 'menu', '');
    actions.append(restartButton, menuButton);

    panel.append(header, scoreBlock, stats, meta, board, actions);
    overlay.append(panel);
    host.append(overlay);

    this.overlay = overlay;
    this.panel = panel;
    this.title = title;
    this.subtitle = subtitle;
    this.scoreValue = scoreValue;
    this.recordBadge = recordBadge;
    this.rankValue = rankValue;
    this.bestValue = bestValue;
    this.killsCount = killsRow.count;
    this.killsPoints = killsRow.points;
    this.chestsCount = chestsRow.count;
    this.chestsPoints = chestsRow.points;
    this.lootPoints = lootRow.points;
    this.boardRows = boardRows;
  }

  get isOpen(): boolean {
    return this.openValue;
  }

  setData(data: BlitzResultsData): void {
    this.title.textContent = 'ВРЕМЯ ВЫШЛО!';
    this.subtitle.textContent = `Охота за сокровищами завершена · ${formatTimer(data.timePlayed)}`;
    this.scoreValue.textContent = formatNumber(data.score);
    this.recordBadge.hidden = !data.newRecord;
    this.rankValue.textContent = `Место ${data.rank} из ${data.standings.length}`;
    this.bestValue.textContent = `Рекорд ${formatNumber(data.bestScore)}`;
    this.killsCount.textContent = `${formatNumber(data.kills)} ×`;
    this.killsPoints.textContent = `+${formatNumber(data.killScore)} очков`;
    this.chestsCount.textContent = `${formatNumber(data.chests)} ×`;
    this.chestsPoints.textContent = `+${formatNumber(data.chestScore)} очков`;
    this.lootPoints.textContent = `+${formatNumber(data.lootScore)} очков`;
    this.fillStandings(data.standings);
  }

  open(data: BlitzResultsData): void {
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

  private createStatRow(stat: string, label: string): {
    row: HTMLElement;
    count: HTMLElement;
    points: HTMLElement;
  } {
    const row = document.createElement('div');
    row.className = 'blitz-stat-row';
    row.dataset.stat = stat;
    const name = document.createElement('span');
    name.className = 'blitz-stat-label';
    name.textContent = label;
    const count = document.createElement('span');
    count.className = 'blitz-stat-count';
    count.textContent = '0 ×';
    const points = document.createElement('span');
    points.className = 'blitz-stat-points';
    points.textContent = '+0 очков';
    row.append(name, count, points);
    return { row, count, points };
  }

  private createButton(label: string, action: string, extraClass: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `blitz-results-button ${extraClass}`.trim();
    button.dataset.action = action;
    button.textContent = label;
    button.addEventListener('click', this.onButtonClick);
    this.buttons.push(button);
    return button;
  }

  private fillStandings(standings: readonly BlitzStandingRow[]): void {
    for (const row of this.rows) row.remove();
    this.rows.length = 0;
    for (const entry of standings) {
      const row = document.createElement('div');
      row.className = 'blitz-leaderboard-row';
      if (entry.isPlayer) {
        row.classList.add('is-player');
        row.dataset.player = 'true';
      }
      row.dataset.rank = String(entry.rank);
      const cells: readonly [string, string][] = [
        ['blitz-board-rank', String(entry.rank)],
        ['blitz-board-name', entry.isPlayer ? 'Вы' : `#${entry.id}`],
        ['blitz-board-score', formatNumber(entry.score)],
        ['blitz-board-kills', formatNumber(entry.kills)],
        ['blitz-board-chests', formatNumber(entry.chests)],
      ];
      for (const [cls, text] of cells) {
        const cell = document.createElement('span');
        cell.className = cls;
        cell.textContent = text;
        row.append(cell);
      }
      this.boardRows.append(row);
      this.rows.push(row);
    }
  }

  private readonly onButtonClick = (event: MouseEvent): void => {
    const target = event.currentTarget as HTMLButtonElement | null;
    const action = target?.dataset.action;
    if (action === undefined) return;
    this.callbacks.onUiClick();
    if (action === 'restart') this.callbacks.onRestart();
    else if (action === 'menu') this.callbacks.onGoMenu();
  };
}
