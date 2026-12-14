/**
 * Игровой цикл: фиксированный шаг 60 Гц, accumulator, requestAnimationFrame,
 * пауза по visibilitychange, resize с DPR clamp. Первые 180 кадров после
 * прогрева усредняются и публикуются в dataset/консоль для замера.
 */
import { clampDpr } from './quality';
import type { QualityPreset } from './quality';

export const FIXED_STEP = 1 / 60;
export const MAX_FRAME_SECONDS = 0.25;
export const MAX_STEPS_PER_FRAME = 5;
export const MEASURE_WARMUP_FRAMES = 20;
export const MEASURE_FRAMES = 180;

export interface LoopHost {
  update(dt: number): void;
  render(dt: number, totalTime: number): void;
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  renderScale?(): number;
  pushFrame?(frameMs: number): void;
}

export interface FrameStats {
  averageFrameMs: number;
  fps: number;
  measuredFrames: number;
  renderScale: number;
}

declare global {
  interface Window {
    __snakeArenaStats?: FrameStats;
  }
}

export class GameLoop {
  private readonly host: LoopHost;
  private presetValue: QualityPreset;
  private running = false;
  private pausedByVisibility = false;
  private rafId = 0;
  private lastTime = 0;
  private accumulator = 0;
  private totalTime = 0;
  private warmupLeft = MEASURE_WARMUP_FRAMES;
  private measureSum = 0;
  private measureCount = 0;
  private measured = false;
  private averageFrameMs = 0;

  constructor(host: LoopHost, preset: QualityPreset = 'auto') {
    this.host = host;
    this.presetValue = preset;
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  /** Смена пресета из настроек: DPR-лимит применяется сразу. */
  setPreset(preset: QualityPreset): void {
    this.presetValue = preset;
    this.handleResize();
  }

  get isRunning(): boolean {
    return this.running;
  }

  get average(): number {
    return this.averageFrameMs;
  }

  get time(): number {
    return this.totalTime;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.pausedByVisibility = false;
    this.lastTime = performance.now();
    this.accumulator = 0;
    this.handleResize();
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    this.pausedByVisibility = false;
    if (this.rafId !== 0) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  destroy(): void {
    this.stop();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  private readonly frame = (now: number): void => {
    if (!this.running) return;
    const rawDelta = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const delta = Number.isFinite(rawDelta) && rawDelta > 0 ? Math.min(rawDelta, MAX_FRAME_SECONDS) : 0;
    this.accumulator += delta;
    let steps = 0;
    while (this.accumulator >= FIXED_STEP && steps < MAX_STEPS_PER_FRAME) {
      this.host.update(FIXED_STEP);
      this.totalTime += FIXED_STEP;
      this.accumulator -= FIXED_STEP;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) this.accumulator = 0;
    this.host.render(delta, this.totalTime);
    if (Number.isFinite(rawDelta) && rawDelta > 0) {
      const frameMs = rawDelta * 1000;
      this.host.pushFrame?.(frameMs);
      this.measureFrame(frameMs);
    }
    this.rafId = requestAnimationFrame(this.frame);
  };

  private measureFrame(frameMs: number): void {
    if (this.measured) return;
    if (this.warmupLeft > 0) {
      this.warmupLeft--;
      return;
    }
    this.measureSum += frameMs;
    this.measureCount++;
    if (this.measureCount < MEASURE_FRAMES) return;
    this.averageFrameMs = this.measureSum / this.measureCount;
    this.measured = true;
    const renderScale = this.host.renderScale?.() ?? 1;
    const stats: FrameStats = {
      averageFrameMs: Number(this.averageFrameMs.toFixed(2)),
      fps: Number((1000 / this.averageFrameMs).toFixed(1)),
      measuredFrames: this.measureCount,
      renderScale: Number(renderScale.toFixed(2)),
    };
    window.__snakeArenaStats = stats;
    document.documentElement.dataset.avgFrameMs = String(stats.averageFrameMs);
    document.documentElement.dataset.fps = String(stats.fps);
    document.documentElement.dataset.renderScale = String(stats.renderScale);
    console.info(
      `[snake-arena] средний кадр ${stats.averageFrameMs} мс (${stats.fps} FPS) ` +
        `на ${stats.measuredFrames} кадрах, renderScale=${stats.renderScale}`,
    );
  }

  private handleResize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = clampDpr(this.presetValue, window.devicePixelRatio);
    this.host.resize(width, height, dpr);
  }

  private readonly onResize = (): void => {
    this.handleResize();
  };

  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      if (this.running) {
        this.stop();
        this.pausedByVisibility = true;
      }
      return;
    }
    if (this.pausedByVisibility) this.start();
  };
}
