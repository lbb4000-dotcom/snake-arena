/**
 * DOM-оверлей splash-экрана этапа 4C2: круглая эмблема, название, полоса
 * реальных шагов инициализации и CSS-marquee внизу. Машина состояний —
 * `splash-state.ts` (чистая); здесь только отображение, fade и пропуск тапом
 * после готовности. При `prefers-reduced-motion` анимации отключаются CSS и
 * исчезновение происходит мгновенно. `hold` — режим скриншота: оверлей не
 * закрывается сам.
 */
import emblemUrl from '../assets/emblem-512.webp';
import { BRAND_SUBTITLE, BRAND_TITLE } from '../render/brand';
import {
  SPLASH_MARQUEE_TEXT,
  SplashMachine,
} from './splash-state';

export interface SplashOverlayOptions {
  /** Не закрывать автоматически (скриншот `?splash=hold`). */
  hold?: boolean;
  onFinished?: () => void;
}

const LEAVE_MS = 360;

export class SplashOverlay {
  readonly machine = new SplashMachine();

  private readonly overlay: HTMLDivElement;
  private readonly progressFill: HTMLDivElement;
  private readonly progressBar: HTMLDivElement;
  private readonly stepLabel: HTMLDivElement;
  private readonly hold: boolean;
  private readonly reduceMotion: boolean;
  private readonly onFinished: (() => void) | null;
  private tickTimer = 0;
  private hardTimer = 0;
  private lastTick = 0;
  private leaveTimer: number | null = null;
  private leaving = false;
  private removed = false;
  private lastProgress = -1;
  private lastStep = -1;

  constructor(host: HTMLElement, options: SplashOverlayOptions = {}) {
    this.hold = options.hold ?? false;
    this.onFinished = options.onFinished ?? null;
    this.reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const overlay = document.createElement('div');
    overlay.className = 'splash-overlay';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.setAttribute('aria-label', 'Загрузка Snake Arena: Hyper Evolution');

    const content = document.createElement('div');
    content.className = 'splash-content';

    const emblemWrap = document.createElement('div');
    emblemWrap.className = 'splash-emblem';
    const emblem = document.createElement('img');
    emblem.src = emblemUrl;
    emblem.width = 176;
    emblem.height = 176;
    emblem.alt = 'Эмблема Snake Arena';
    emblem.decoding = 'async';
    emblem.addEventListener('error', () => {
      emblemWrap.classList.add('is-fallback');
      emblem.hidden = true;
    });
    emblemWrap.append(emblem);

    const title = document.createElement('h1');
    title.className = 'splash-title';
    title.textContent = BRAND_TITLE;
    const subtitle = document.createElement('div');
    subtitle.className = 'splash-subtitle';
    subtitle.textContent = BRAND_SUBTITLE;

    const progressBar = document.createElement('div');
    progressBar.className = 'splash-progress';
    progressBar.setAttribute('role', 'progressbar');
    progressBar.setAttribute('aria-valuemin', '0');
    progressBar.setAttribute('aria-valuemax', '100');
    progressBar.setAttribute('aria-valuenow', '0');
    const progressFill = document.createElement('div');
    progressFill.className = 'splash-progress-fill';
    progressFill.style.transform = 'scaleX(0)';
    progressBar.append(progressFill);

    const stepLabel = document.createElement('div');
    stepLabel.className = 'splash-step';
    stepLabel.textContent = this.machine.step.label;

    content.append(emblemWrap, title, subtitle, progressBar, stepLabel);

    const marquee = document.createElement('div');
    marquee.className = 'splash-marquee';
    marquee.setAttribute('aria-hidden', 'true');
    const track = document.createElement('div');
    track.className = 'splash-marquee-track';
    const first = document.createElement('span');
    first.textContent = SPLASH_MARQUEE_TEXT;
    const second = document.createElement('span');
    second.textContent = SPLASH_MARQUEE_TEXT;
    track.append(first, second);
    marquee.append(track);

    overlay.append(content, marquee);
    overlay.addEventListener('click', this.onClick);
    host.append(overlay);

    this.overlay = overlay;
    this.progressFill = progressFill;
    this.progressBar = progressBar;
    this.stepLabel = stepLabel;

    this.updateUi();
    this.lastTick = performance.now();
    this.tickTimer = window.setInterval(this.tick, 100);
    this.hardTimer = window.setTimeout(
      this.onHardTimeout,
      this.machine.hardTimeout * 1000,
    );
  }

  get isFinished(): boolean {
    return this.removed;
  }

  get isLeaving(): boolean {
    return this.leaving;
  }

  /** Переход к реальному шагу инициализации (только вперёд). */
  setStep(index: number): void {
    if (this.removed) return;
    this.machine.advance(index);
    this.updateUi();
    this.maybeFinish();
  }

  /** Инициализация завершена: прогресс 1, шаг «Готово!». */
  markReady(): void {
    if (this.removed) return;
    this.machine.markReady();
    this.updateUi();
    this.maybeFinish();
  }

  /** Пропуск тапом/кликом: срабатывает только после готовности и минимума. */
  skip(): boolean {
    if (this.removed) return true;
    if (!this.machine.canSkip) return false;
    if (!this.machine.finish()) return false;
    this.beginLeave();
    return true;
  }

  destroy(): void {
    if (this.removed) return;
    this.complete();
  }

  private updateUi(): void {
    if (this.machine.stepIndex !== this.lastStep) {
      this.lastStep = this.machine.stepIndex;
      this.stepLabel.textContent = this.machine.step.label;
    }
    const progress = Math.min(1, Math.max(0, this.machine.progress));
    if (progress !== this.lastProgress) {
      this.lastProgress = progress;
      this.progressFill.style.transform = `scaleX(${progress})`;
      this.progressBar.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    }
  }

  private maybeFinish(): void {
    if (this.hold || this.removed || this.leaving) return;
    if (!this.machine.ready || !this.machine.minElapsed) return;
    if (this.machine.finish()) this.beginLeave();
  }

  private readonly tick = (): void => {
    if (this.removed) return;
    const now = performance.now();
    const dt = Math.max(0, (now - this.lastTick) / 1000);
    this.lastTick = now;
    const timedOut = this.machine.tick(dt);
    this.updateUi();
    if (this.hold) return;
    if (timedOut) {
      this.completeImmediately();
      return;
    }
    this.maybeFinish();
  };

  private readonly onHardTimeout = (): void => {
    this.hardTimer = 0;
    if (this.hold || this.removed) return;
    if (!this.machine.finished) this.machine.tick(this.machine.hardTimeout);
    this.completeImmediately();
  };

  private readonly onClick = (): void => {
    this.skip();
  };

  private completeImmediately(): void {
    if (this.removed) return;
    this.leaving = true;
    this.overlay.classList.add('is-leaving');
    this.complete();
  }

  private beginLeave(): void {
    if (this.leaving || this.removed) return;
    this.leaving = true;
    this.overlay.classList.add('is-leaving');
    if (this.reduceMotion) {
      this.complete();
      return;
    }
    const remainingMs = Math.max(
      0,
      (this.machine.hardTimeout - this.machine.elapsed) * 1000,
    );
    const delay = Math.min(LEAVE_MS, remainingMs);
    if (delay <= 0) {
      this.complete();
      return;
    }
    this.leaveTimer = window.setTimeout(() => {
      this.leaveTimer = null;
      this.complete();
    }, delay);
  }

  private complete(): void {
    if (this.removed) return;
    this.removed = true;
    if (this.tickTimer !== 0) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = 0;
    }
    if (this.hardTimer !== 0) {
      window.clearTimeout(this.hardTimer);
      this.hardTimer = 0;
    }
    if (this.leaveTimer !== null) {
      window.clearTimeout(this.leaveTimer);
      this.leaveTimer = null;
    }
    this.overlay.removeEventListener('click', this.onClick);
    this.overlay.remove();
    if (this.onFinished !== null) this.onFinished();
  }
}
