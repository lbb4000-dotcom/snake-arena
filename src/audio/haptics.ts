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

export interface HapticsOptions {
  /** Начальное состояние переключателя вибрации; по умолчанию true. */
  enabled?: boolean;
  /** Инъекция функции вибрации; null — считать API недоступным. */
  vibrate?: VibrateFunction | null;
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

  constructor(options: HapticsOptions = {}) {
    this.enabledValue = options.enabled ?? true;
    this.vibrateFn =
      options.vibrate === undefined ? resolveNavigatorVibrate() : options.vibrate;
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
   * Возвращает true, если вибрация реально сработала.
   */
  vibrate(kind: HapticKind): boolean {
    if (!this.enabledValue) return false;
    const fn = this.vibrateFn;
    if (fn === null) return false;
    try {
      return Boolean(fn(HAPTIC_PATTERNS[kind]));
    } catch {
      return false;
    }
  }
}
