/**
 * Вибро-отклик этапа 4C2. `Haptics` вызывает `navigator.vibrate` только
 * если вибрация включена настройками и API доступен; в node/headless и при
 * отключённой вибрации — безопасный no-op. Функция вибрации инъецируется
 * для тестов.
 */
import type { SignalKind } from '../game/signals';

export type HapticKind = 'kill' | 'potion' | 'bossHit' | 'shield' | 'victory';

/** Паттерны вибрации (мс) из ТЗ этапа 4C2. */
export const HAPTIC_PATTERNS: Readonly<Record<HapticKind, number[]>> = {
  kill: [20, 30, 40],
  potion: [15],
  bossHit: [30],
  shield: [25],
  victory: [40, 40, 80],
};

export const HAPTIC_KINDS: readonly HapticKind[] = [
  'kill',
  'potion',
  'bossHit',
  'shield',
  'victory',
];

/** Соответствие игровых сигналов вибро-паттернам (часть сигналов без вибро). */
export const SIGNAL_HAPTIC: Readonly<Partial<Record<SignalKind, HapticKind>>> = {
  kill: 'kill',
  potion: 'potion',
  'boss-hit': 'bossHit',
  shield: 'shield',
  victory: 'victory',
};

export type VibrateFunction = (pattern: number | number[]) => boolean;

/**
 * Нативный вибро-выход (этап 6А, @capacitor/haptics): получает вид сигнала и
 * паттерн. Синхронный `true` — нативная вибрация принята; `false`/исключение —
 * откат на `navigator.vibrate`. Promise-результат (асинхронный мост) при
 * `false`/reject также откатывается на `navigator.vibrate`.
 */
export type NativeVibrateFunction = (
  kind: HapticKind,
  pattern: number[],
) => boolean | Promise<boolean>;

export interface HapticsOptions {
  /** Начальное состояние переключателя вибрации; по умолчанию true. */
  enabled?: boolean;
  /** Инъекция функции вибрации; null — считать API недоступным. */
  vibrate?: VibrateFunction | null;
  /** Нативный вибро-выход; null/не задан — только браузерный путь. */
  nativeVibrate?: NativeVibrateFunction | null;
}

function resolveNavigatorVibrate(): VibrateFunction | null {
  if (typeof navigator === 'undefined') return null;
  const target = navigator as Navigator & {
    vibrate?: (pattern: number | number[]) => boolean;
  };
  if (typeof target.vibrate !== 'function') return null;
  return (pattern: number | number[]) => target.vibrate?.(pattern) ?? false;
}

export class Haptics {
  private enabledValue: boolean;
  private readonly vibrateFn: VibrateFunction | null;
  private nativeVibrateFn: NativeVibrateFunction | null;

  constructor(options: HapticsOptions = {}) {
    this.enabledValue = options.enabled ?? true;
    this.vibrateFn =
      options.vibrate === undefined ? resolveNavigatorVibrate() : options.vibrate;
    this.nativeVibrateFn = options.nativeVibrate ?? null;
  }

  /** Подключение/снятие нативного вибро-выхода (этап 6А). */
  setNativeVibrate(fn: NativeVibrateFunction | null): void {
    this.nativeVibrateFn = fn;
  }

  /** Доступен ли нативный вибро-выход. */
  get nativeSupported(): boolean {
    return this.nativeVibrateFn !== null;
  }

  get enabled(): boolean {
    return this.enabledValue;
  }

  /** Доступно ли API вибрации в текущем окружении/через инъекцию. */
  get supported(): boolean {
    return this.vibrateFn !== null;
  }

  setEnabled(enabled: boolean): void {
    this.enabledValue = Boolean(enabled);
  }

  /**
   * Запускает паттерн, только если вибрация включена и функция доступна.
   * Возвращает true, если вибрация запущена: синхронный нативный путь принят
   * или сработал браузерный fallback. Для асинхронного нативного моста `true`
   * означает запуск попытки; при её reject/`false` асинхронно вызывается
   * `navigator.vibrate` (если вибрация всё ещё включена).
   */
  vibrate(kind: HapticKind): boolean {
    if (!this.enabledValue) return false;
    const pattern = HAPTIC_PATTERNS[kind];
    const nativeFn = this.nativeVibrateFn;
    if (nativeFn !== null) {
      let nativeResult: boolean | Promise<boolean>;
      try {
        nativeResult = nativeFn(kind, pattern);
      } catch {
        /* нативный путь недоступен — откатываемся на navigator.vibrate */
        nativeResult = false;
      }
      if (typeof nativeResult === 'boolean') {
        if (nativeResult) return true;
      } else {
        try {
          void nativeResult.then(
            (ok) => {
              if (!ok && this.enabledValue) this.fallbackVibrate(pattern);
            },
            () => {
              if (this.enabledValue) this.fallbackVibrate(pattern);
            },
          );
          return true;
        } catch {
          /* ошибка подключения обработчика — сразу браузерный fallback */
        }
      }
    }
    return this.fallbackVibrate(pattern);
  }

  private fallbackVibrate(pattern: number[]): boolean {
    const fn = this.vibrateFn;
    if (fn === null) return false;
    try {
      return Boolean(fn(pattern));
    } catch {
      return false;
    }
  }
}
