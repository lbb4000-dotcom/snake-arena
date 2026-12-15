/**
 * Debug-флаг неуязвимости E2E (`?e2e=1`): при включении запоминает текущее
 * `invulnUntil` цели, а при выключении возвращает его обратно. Обычная игра
 * этот класс не использует.
 */
export interface DebugInvulnerabilityTarget {
  invulnUntil: number;
}

export class DebugInvulnerability {
  private active = false;
  private savedTarget: DebugInvulnerabilityTarget | null = null;
  private savedInvulnUntil = 0;

  /** Включён ли debug-флаг в данный момент. */
  get enabled(): boolean {
    return this.active;
  }

  /**
   * Включает/выключает флаг. Повторное включение не перезаписывает снимок,
   * выключение восстанавливает `invulnUntil`, только если цель та же.
   */
  setEnabled(enabled: boolean, target: DebugInvulnerabilityTarget): void {
    const next = enabled === true;
    if (next === this.active) return;
    if (next) {
      this.active = true;
      this.savedTarget = target;
      this.savedInvulnUntil = target.invulnUntil;
      return;
    }
    this.active = false;
    if (this.savedTarget === target) {
      target.invulnUntil = this.savedInvulnUntil;
    }
    this.savedTarget = null;
  }

  /** Держит цель неуязвимой на 1 секунду вперёд; вне флага ничего не делает. */
  apply(time: number, target: DebugInvulnerabilityTarget, alive: boolean): void {
    if (this.active && alive) target.invulnUntil = time + 1;
  }
}
