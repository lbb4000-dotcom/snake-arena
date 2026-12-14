/**
 * Чистая машина состояний splash-экрана (этап 4C2), без DOM и таймеров:
 * шаги реальной инициализации, монотонный прогресс 0..1, готовность,
 * разрешение пропуска и жёсткий таймаут ≤ 2.2 с.
 */
export type SplashStepId = 'arena' | 'atlas' | 'world' | 'ready';

export interface SplashStep {
  readonly id: SplashStepId;
  readonly label: string;
  /** Прогресс на шаге, 0..1 (строго возрастает). */
  readonly progress: number;
}

export const SPLASH_STEPS: readonly SplashStep[] = [
  { id: 'arena', label: 'Подготовка арены…', progress: 0.12 },
  { id: 'atlas', label: 'Генерация атласа…', progress: 0.45 },
  { id: 'world', label: 'Загрузка мира…', progress: 0.78 },
  { id: 'ready', label: 'Готово!', progress: 1 },
];

export const SPLASH_STEP_COUNT = SPLASH_STEPS.length;
export const SPLASH_LAST_STEP = SPLASH_STEP_COUNT - 1;

export const SPLASH_MARQUEE_TEXT =
  '★ SNAKE ARENA: HYPER EVOLUTION ★ РУКОВОДИТЕЛЬ ПРОЕКТА — АРТЁМ КУЗЬМИН ★ ' +
  'СОБИРАЙ КРИСТАЛЛЫ И ЗЕЛЬЯ ★ ПОБЕЖДАЙ БОССОВ АРЕНЫ ★';

/** Минимальная длительность показа, секунды. */
export const SPLASH_MIN_DURATION = 1.2;
/** Жёсткий верхний предел показа (включая ожидание загрузки), секунды. */
export const SPLASH_HARD_TIMEOUT = 2.2;

export interface SplashMachineOptions {
  minDuration?: number;
  hardTimeout?: number;
}

export class SplashMachine {
  /** Минимум показа до разрешённого закрытия/пропуска, секунды. */
  readonly minDuration: number;
  /** Жёсткий таймаут закрытия, секунды (не больше 2.2). */
  readonly hardTimeout: number;

  private stepIndexValue = 0;
  private progressValue = 0;
  private readyValue = false;
  private finishedValue = false;
  private timedOutValue = false;
  private elapsedValue = 0;

  constructor(options: SplashMachineOptions = {}) {
    const hardRaw =
      options.hardTimeout === undefined ? SPLASH_HARD_TIMEOUT : options.hardTimeout;
    const hard = Number.isFinite(hardRaw)
      ? Math.min(SPLASH_HARD_TIMEOUT, Math.max(0.1, hardRaw))
      : SPLASH_HARD_TIMEOUT;
    const minRaw =
      options.minDuration === undefined ? SPLASH_MIN_DURATION : options.minDuration;
    const min = Number.isFinite(minRaw) ? Math.min(hard, Math.max(0, minRaw)) : 0;
    this.hardTimeout = hard;
    this.minDuration = min;
  }

  get stepIndex(): number {
    return this.stepIndexValue;
  }

  get step(): SplashStep {
    return SPLASH_STEPS[this.stepIndexValue] as SplashStep;
  }

  get progress(): number {
    return this.progressValue;
  }

  get ready(): boolean {
    return this.readyValue;
  }

  get elapsed(): number {
    return this.elapsedValue;
  }

  get finished(): boolean {
    return this.finishedValue;
  }

  get timedOut(): boolean {
    return this.timedOutValue;
  }

  /** Минимум показа прошёл. */
  get minElapsed(): boolean {
    return this.elapsedValue >= this.minDuration;
  }

  /** Пропуск тапом разрешён только после готовности и минимума показа. */
  get canSkip(): boolean {
    return this.readyValue && this.elapsedValue >= this.minDuration && !this.finishedValue;
  }

  /**
   * Переход к шагу (строго вперёд). Неизвестный индекс — RangeError;
   * повторный/меньший индекс игнорируется, прогресс не откатывается.
   * Последний шаг «Готово!» автоматически выставляет готовность.
   */
  advance(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index > SPLASH_LAST_STEP) {
      throw new RangeError(
        `SplashMachine: шаг должен быть целым в [0, ${SPLASH_LAST_STEP}], получено ${index}`,
      );
    }
    if (index > this.stepIndexValue) this.stepIndexValue = index;
    const step = this.step;
    if (step.progress > this.progressValue) this.progressValue = step.progress;
    if (this.stepIndexValue === SPLASH_LAST_STEP) this.readyValue = true;
  }

  /** Ресурсы готовы: прогресс 1, шаг «Готово!». */
  markReady(): void {
    this.stepIndexValue = SPLASH_LAST_STEP;
    this.progressValue = 1;
    this.readyValue = true;
  }

  /**
   * Продвижение времени. По достижении жёсткого таймаута помечает экран
   * завершённым (`timedOut = true`) даже при незавершённой загрузке.
   * Возвращает true, если машина завершена.
   */
  tick(dt: number): boolean {
    if (this.finishedValue) return true;
    if (!Number.isFinite(dt) || dt <= 0) return false;
    this.elapsedValue += dt;
    if (this.elapsedValue >= this.hardTimeout) {
      this.finishedValue = true;
      this.timedOutValue = true;
    }
    return this.finishedValue;
  }

  /**
   * Закрытие по готовности/пропуску: разрешено только когда ресурсы готовы
   * и прошёл минимум показа. Возвращает true, если экран завершён.
   */
  finish(): boolean {
    if (this.finishedValue) return true;
    if (!this.readyValue || this.elapsedValue < this.minDuration) return false;
    this.finishedValue = true;
    return true;
  }
}
