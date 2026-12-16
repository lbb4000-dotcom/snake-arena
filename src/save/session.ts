/**
 * Сессия сохранения этапа 5А: монеты из лута (сигнал `coin` → +1),
 * троттлинг записи в localStorage (не чаще 2 раз/с), принудительный flush
 * и идемпотентное завершение забега через `recordRun`.
 *
 * Модуль чистый: время и функция записи инжектируются (для тестов —
 * in-memory storage и ручные часы); DOM и `window.localStorage` не трогаются.
 */
import { cloneSave } from './storage';
import { recordRun } from './progress';
import { MAX_COINS } from './schema';
import type { RunSummary, RunSummaryMode } from './progress';
import type { SaveData } from './schema';
import type { SignalKind } from '../game/signals';

export const PERSIST_INTERVAL_MS = 500;

export type SaveChangeReason = 'coin' | 'commit' | 'run';

export interface SaveSessionOptions {
  data: SaveData;
  write: (data: SaveData) => boolean;
  now: () => number;
  intervalMs?: number;
  onChange?: (data: SaveData, reason: SaveChangeReason) => void;
  makeRunId?: (data: SaveData, sequence: number, now: number) => string;
}

/** Параметры завершения активного забега (счётчики по умолчанию из сигналов). */
export interface RunFinishInput {
  mode: RunSummaryMode;
  score: number;
  mass: number;
  campaignLevel: number;
  campaignComplete: boolean;
  coinsEarned: number;
  kills?: number;
  bosses?: number;
  crystals?: number;
  /* --- Этап 7Б: прогрессия забега (опционально) --- */
  rank?: number;
  timePlayed?: number;
  top5Reached?: boolean;
  kingReached?: boolean;
  xp?: number;
  distance?: number;
  contracts?: number;
  contractCoins?: number;
  contractTrophies?: number;
  contractXp?: number;
  campaignLevelIndex?: number;
  livesLeft?: number;
  levelTime?: number;
  stageStars?: number;
}

interface ActiveRun {
  id: string;
  kills: number;
  bosses: number;
  crystals: number;
  coins: number;
}

function defaultRunId(data: SaveData, sequence: number, now: number): string {
  const stamp = Math.max(0, Math.floor(Number.isFinite(now) ? now : 0)).toString(36);
  let id = `run-${stamp}-${sequence}`;
  let guard = 0;
  while (id === data.lastRunId && guard < 16) {
    id += 'x';
    guard++;
  }
  return id;
}

export class SaveSession {
  private save: SaveData;
  private readonly writeFn: (data: SaveData) => boolean;
  private readonly nowFn: () => number;
  private readonly intervalMs: number;
  private readonly onChange: ((data: SaveData, reason: SaveChangeReason) => void) | undefined;
  private readonly makeRunId: (data: SaveData, sequence: number, now: number) => string;
  private lastWriteAt: number | null = null;
  private pending = false;
  private run: ActiveRun | null = null;
  private sequence = 0;

  constructor(options: SaveSessionOptions) {
    this.save = cloneSave(options.data);
    this.writeFn = options.write;
    this.nowFn = options.now;
    const interval = options.intervalMs;
    this.intervalMs =
      interval !== undefined && Number.isFinite(interval) && interval > 0
        ? interval
        : PERSIST_INTERVAL_MS;
    this.onChange = options.onChange;
    this.makeRunId = options.makeRunId ?? defaultRunId;
  }

  /** Текущее сохранение (копия, которой владеет сессия). */
  get data(): SaveData {
    return this.save;
  }

  /** id активного забега или null (забег ещё не начат/уже завершён). */
  get activeRunId(): string | null {
    return this.run === null ? null : this.run.id;
  }

  /** Есть ли отложенная троттлингом запись. */
  get hasPendingWrite(): boolean {
    return this.pending;
  }

  /** Начать новый забег; если активный уже есть — вернуть его id. */
  beginRun(): string {
    if (this.run !== null) return this.run.id;
    this.sequence++;
    const id = this.makeRunId(this.save, this.sequence, this.nowFn());
    this.run = { id, kills: 0, bosses: 0, crystals: 0, coins: 0 };
    return id;
  }

  /**
   * Обработка сигнала игрока: `coin` → +1 монета и троттлинг записи;
   * `kill`/`boss-defeated`/`crystal` накапливаются в активном забеге.
   */
  handleSignal(kind: SignalKind): void {
    switch (kind) {
      case 'coin':
        this.addCoin();
        break;
      case 'kill':
        if (this.run !== null) this.run.kills++;
        break;
      case 'boss-defeated':
        if (this.run !== null) this.run.bosses++;
        break;
      case 'crystal':
        if (this.run !== null) this.run.crystals++;
        break;
      default:
        break;
    }
  }

  /** Монета из лута: ровно +1 к `save.coins`, запись не чаще 2 раз/с. */
  addCoin(): void {
    const next = cloneSave(this.save);
    if (next.coins < MAX_COINS) next.coins += 1;
    this.save = next;
    if (this.run !== null) this.run.coins++;
    this.emit(next, 'coin');
    this.requestWrite(this.nowFn());
  }

  /** Покупка/настройки/выбор: новое сохранение, немедленная запись. */
  commit(next: SaveData): void {
    this.save = cloneSave(next);
    this.emit(this.save, 'commit');
    this.writeCurrent(this.nowFn());
  }

  /**
   * Завершить активный забег ровно один раз: счётчики из сигналов,
   * `recordRun` (идемпотентно по runId) и принудительный flush.
   * Повторный вызов без активного забега возвращает null.
   */
  finishRun(input: RunFinishInput): SaveData | null {
    const run = this.run;
    if (run === null) return null;
    const summary: RunSummary = {
      runId: run.id,
      mode: input.mode,
      score: input.score,
      mass: input.mass,
      kills: input.kills ?? run.kills,
      bosses: input.bosses ?? run.bosses,
      crystals: input.crystals ?? run.crystals,
      campaignLevel: input.campaignLevel,
      campaignComplete: input.campaignComplete,
      coinsEarned: input.coinsEarned,
      lootCoins: run.coins,
    };
    if (input.rank !== undefined) summary.rank = input.rank;
    if (input.timePlayed !== undefined) summary.timePlayed = input.timePlayed;
    if (input.top5Reached !== undefined) summary.top5Reached = input.top5Reached;
    if (input.kingReached !== undefined) summary.kingReached = input.kingReached;
    if (input.xp !== undefined) summary.xp = input.xp;
    if (input.distance !== undefined) summary.distance = input.distance;
    if (input.contracts !== undefined) summary.contracts = input.contracts;
    if (input.contractCoins !== undefined) summary.contractCoins = input.contractCoins;
    if (input.contractTrophies !== undefined) summary.contractTrophies = input.contractTrophies;
    if (input.contractXp !== undefined) summary.contractXp = input.contractXp;
    if (input.campaignLevelIndex !== undefined) summary.campaignLevelIndex = input.campaignLevelIndex;
    if (input.livesLeft !== undefined) summary.livesLeft = input.livesLeft;
    if (input.levelTime !== undefined) summary.levelTime = input.levelTime;
    if (input.stageStars !== undefined) summary.stageStars = input.stageStars;
    const next = recordRun(this.save, summary);
    this.save = next;
    this.run = null;
    this.emit(next, 'run');
    this.writeCurrent(this.nowFn());
    return next;
  }

  /** Периодический вызов из игрового цикла: записать отложенные монеты по сроку. */
  tick(): boolean {
    if (!this.pending) return false;
    const now = this.nowFn();
    if (this.lastWriteAt !== null && now - this.lastWriteAt < this.intervalMs) return false;
    return this.writeCurrent(now);
  }

  /** Принудительная запись (visibilitychange, pagehide, конец забега). */
  flush(): boolean {
    return this.writeCurrent(this.nowFn());
  }

  private emit(data: SaveData, reason: SaveChangeReason): void {
    if (this.onChange !== undefined) this.onChange(data, reason);
  }

  private requestWrite(now: number): void {
    if (this.lastWriteAt === null || now - this.lastWriteAt >= this.intervalMs) {
      this.writeCurrent(now);
    } else {
      this.pending = true;
    }
  }

  private writeCurrent(now: number): boolean {
    this.pending = false;
    const ok = this.writeFn(this.save);
    this.lastWriteAt = now;
    return ok;
  }
}
