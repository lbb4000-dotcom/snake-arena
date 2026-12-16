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
  /** Этап 7В: итоги Арены — макс. уровень, контракты, монеты, +XP и Δ Кубков. */
  readonly maxLevel: number;
  readonly contracts: number;
  readonly coins: number;
  readonly xp: number;
  readonly trophyDelta: number;
}

/** Зафиксированная net-дельта сохранения за Blitz (после finishRun). */
export interface BlitzRunGains {
  readonly coins: number;
  readonly xp: number;
  readonly trophies: number;
  /** true только после успешного SaveSession.finishRun. */
  readonly recorded: boolean;
}

export interface BlitzSummaryDelta {
  readonly coins: number;
  readonly xp: number;
  readonly trophyDelta: number;
}

/**
 * Фактическая net-дельта монет/XP/Кубков за забег. Без fallback на
 * gross-счёт `world.result.coins`: траты в гараже во время Blitz дают
 * отрицательную/нулевую дельту, и итоги показывают именно её.
 */
export function blitzSummaryDelta(gains: BlitzRunGains): BlitzSummaryDelta {
  if (!gains.recorded) return { coins: 0, xp: 0, trophyDelta: 0 };
  return {
    coins: Number.isFinite(gains.coins) ? gains.coins : 0,
    xp: Number.isFinite(gains.xp) ? gains.xp : 0,
    trophyDelta: Number.isFinite(gains.trophies) ? gains.trophies : 0,
  };
}

export interface BlitzResultsCallbacks {
  onRestart(): void;
  onGoGarage(): void;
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
  private readonly summaryRows: HTMLElement[] = [];
  private readonly summaryValues: Partial<Record<string, HTMLElement>> = {};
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

    // Этап 7В: сводка Арены (уровень, контракты, монеты, XP, Кубки).
    const summaryDefs: readonly { key: string; label: string }[] = [
      { key: 'maxLevel', label: 'Макс. уровень' },
      { key: 'contracts', label: 'Контракты' },
      { key: 'coins', label: 'Монеты' },
      { key: 'xp', label: 'Опыт Пилота' },
      { key: 'trophies', label: 'Кубки' },
    ];
    const summary = document.createElement('section');
    summary.className = 'blitz-results-summary';
    for (let i = 0; i < summaryDefs.length; i++) {
      const def = summaryDefs[i] as (typeof summaryDefs)[number];
      const row = document.createElement('div');
      row.className = 'blitz-summary-row';
      row.dataset.summary = def.key;
      const label = document.createElement('span');
      label.className = 'blitz-summary-label';
      label.textContent = def.label;
      const value = document.createElement('strong');
      value.className = 'blitz-summary-value';
      value.textContent = '—';
      row.append(label, value);
      summary.append(row);
      this.summaryRows.push(row);
      this.summaryValues[def.key] = value;
    }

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
    const garageButton = this.createButton('В Гараж', 'garage', 'blitz-results-button-garage');
    const menuButton = this.createButton('В меню', 'menu', '');
    actions.append(restartButton, garageButton, menuButton);

    panel.append(header, scoreBlock, summary, stats, meta, board, actions);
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
    const setSummary = (key: string, text: string): void => {
      const el = this.summaryValues[key];
      if (el !== undefined) el.textContent = text;
    };
    const maxLevel = Number.isFinite(data.maxLevel) && data.maxLevel > 0 ? Math.round(data.maxLevel) : 1;
    setSummary('maxLevel', `Ур. ${maxLevel}`);
    setSummary('contracts', `${Math.max(0, Math.round(data.contracts))}`);
    const coinsDelta = Number.isFinite(data.coins) ? Math.round(data.coins) : 0;
    setSummary('coins', coinsDelta > 0 ? `+${formatNumber(coinsDelta)}` : formatNumber(coinsDelta));
    setSummary('xp', `+${formatNumber(data.xp)} XP`);
    const delta = Number.isFinite(data.trophyDelta) ? Math.round(data.trophyDelta) : 0;
    setSummary('trophies', `${delta >= 0 ? '+' : ''}${delta}`);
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
    else if (action === 'garage') this.callbacks.onGoGarage();
    else if (action === 'menu') this.callbacks.onGoMenu();
  };
}
