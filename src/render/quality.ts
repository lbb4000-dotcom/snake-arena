/**
 * Пресеты качества и Auto-FPS governor. Модуль чистый: без DOM,
 * таймеров и requestAnimationFrame — на вход приходят длительности кадров.
 */
export type QualityPreset = 'auto' | 'econom' | 'ultra';

export const QUALITY_PRESETS: readonly QualityPreset[] = ['auto', 'econom', 'ultra'];

export const DPR_LIMIT_AUTO = 1.5;
export const DPR_LIMIT_ECONOM = 1.5;
export const DPR_LIMIT_ULTRA = 2;

/** Ступени динамического разрешения: 1.0 → 0.85 → 0.72. */
export const RENDER_SCALE_STEPS: readonly number[] = [1, 0.85, 0.72];
/** Лимит живых частиц для каждой ступени. */
export const PARTICLE_LIMITS: readonly number[] = [150, 100, 64];
/** Качество шлейфа буста (доля сегментов) для каждой ступени. */
export const TRAIL_QUALITY_STEPS: readonly number[] = [1, 0.68, 0.45];

export const FPS_WINDOW_MS = 1500;
export const SLOW_FRAME_MS = 19;
export const FAST_FRAME_MS = 16;
/** Восстановление не чаще раза в 5 секунд и только в пределах deadband. */
export const RECOVERY_INTERVAL_MS = 5000;

/** Начальная ступень деградации для пресета. */
export function initialQualityIndex(preset: QualityPreset): number {
  return preset === 'econom' ? 2 : 0;
}

/** DPR clamp: Auto/Эконом ≤ 1.5, Ультра ≤ 2. Некорректный DPR даёт 1. */
export function clampDpr(preset: QualityPreset, dpr: number): number {
  const safe = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const limit =
    preset === 'ultra' ? DPR_LIMIT_ULTRA : preset === 'econom' ? DPR_LIMIT_ECONOM : DPR_LIMIT_AUTO;
  return Math.min(safe, limit);
}

/**
 * Гистерезисный регулятор: окно 1.5 с, при среднем кадре > 19 мс ступень
 * снижается (1.0 → 0.85 → 0.72), при среднем < 16 мс — восстанавливается,
 * но не чаще чем раз в 5 с и не ниже стартовой ступени пресета.
 * pushFrame() не аллоцирует и возвращает true при смене ступени.
 */
export class AutoFpsGovernor {
  private initialIndexValue: number;
  private minIndexValue: number;

  private scaleIndex: number;
  private windowMs = 0;
  private windowFrames = 0;
  private elapsedMs = 0;
  private lastChangeMs = 0;
  private lastAverageMs = 0;

  constructor(initialIndex = 0, minIndex = 0) {
    if (!Number.isInteger(initialIndex) || initialIndex < 0 || initialIndex >= RENDER_SCALE_STEPS.length) {
      throw new RangeError(
        `AutoFpsGovernor: initialIndex должен быть целым в [0, ${RENDER_SCALE_STEPS.length}), ` +
          `получено ${initialIndex}`,
      );
    }
    if (!Number.isInteger(minIndex) || minIndex < 0 || minIndex > initialIndex) {
      throw new RangeError(
        `AutoFpsGovernor: minIndex должен быть целым в [0, initialIndex], получено ${minIndex}`,
      );
    }
    this.initialIndexValue = initialIndex;
    this.minIndexValue = minIndex;
    this.scaleIndex = initialIndex;
  }

  get initialIndex(): number {
    return this.initialIndexValue;
  }

  get minIndex(): number {
    return this.minIndexValue;
  }

  /** Смена пресета в рантайме (экран настроек): сброс окна и стартовой ступени. */
  setPreset(preset: QualityPreset): void {
    if (!QUALITY_PRESETS.includes(preset)) {
      throw new RangeError(`AutoFpsGovernor.setPreset: неизвестный пресет "${String(preset)}"`);
    }
    const initial = initialQualityIndex(preset);
    this.initialIndexValue = initial;
    this.minIndexValue = preset === 'econom' ? initial : 0;
    this.scaleIndex = initial;
    this.windowMs = 0;
    this.windowFrames = 0;
    this.elapsedMs = 0;
    this.lastChangeMs = 0;
    this.lastAverageMs = 0;
  }

  get qualityIndex(): number {
    return this.scaleIndex;
  }

  get renderScale(): number {
    return RENDER_SCALE_STEPS[this.scaleIndex] as number;
  }

  get particleLimit(): number {
    return PARTICLE_LIMITS[this.scaleIndex] as number;
  }

  get trailQuality(): number {
    return TRAIL_QUALITY_STEPS[this.scaleIndex] as number;
  }

  /** Средний кадр последнего завершённого окна, мс. */
  get averageFrameMs(): number {
    return this.lastAverageMs;
  }

  get sampleElapsedMs(): number {
    return this.elapsedMs;
  }

  /** Сброс окна и возврат к стартовой ступени пресета. */
  reset(): void {
    this.scaleIndex = this.initialIndexValue;
    this.windowMs = 0;
    this.windowFrames = 0;
    this.elapsedMs = 0;
    this.lastChangeMs = 0;
    this.lastAverageMs = 0;
  }

  /** Возвращает true, если ступень качества изменилась. */
  pushFrame(ms: number): boolean {
    if (!Number.isFinite(ms) || ms <= 0) return false;
    this.elapsedMs += ms;
    this.windowMs += ms;
    this.windowFrames++;
    if (this.windowMs < FPS_WINDOW_MS) return false;

    const average = this.windowMs / this.windowFrames;
    this.lastAverageMs = average;
    this.windowMs = 0;
    this.windowFrames = 0;

    if (average > SLOW_FRAME_MS && this.scaleIndex < RENDER_SCALE_STEPS.length - 1) {
      this.scaleIndex++;
      this.lastChangeMs = this.elapsedMs;
      return true;
    }
    if (
      average < FAST_FRAME_MS &&
      this.scaleIndex > this.minIndexValue &&
      this.elapsedMs - this.lastChangeMs >= RECOVERY_INTERVAL_MS
    ) {
      this.scaleIndex--;
      this.lastChangeMs = this.elapsedMs;
      return true;
    }
    return false;
  }
}

/** Компактный снимок настроек для передачи в рендерер и сезонные хуки. */
export interface QualitySnapshot {
  readonly preset: QualityPreset;
  readonly dpr: number;
  readonly renderScale: number;
  readonly particleLimit: number;
  readonly trailQuality: number;
}

export function qualitySnapshot(
  preset: QualityPreset,
  dpr: number,
  governor: AutoFpsGovernor,
): QualitySnapshot {
  return {
    preset,
    dpr: clampDpr(preset, dpr),
    renderScale: governor.renderScale,
    particleLimit: governor.particleLimit,
    trailQuality: governor.trailQuality,
  };
}
