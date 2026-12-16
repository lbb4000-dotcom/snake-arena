/**
 * Курсор событий выполнения контрактов для фанфары/тоста в app.
 *
 * Серийный номер `completedSerial` сбрасывается вместе с трекером на границе
 * забега/уровня Кампании; `resetCount` отличает такой сброс от обычной дельты,
 * поэтому первое выполнение в новом забеге снова даёт событие.
 */
export class ContractEventCursor {
  private serial = 0;
  private resetCount = 0;

  /** Синхронизация с новым миром (без генерации события). */
  reset(initialResetCount = 0): void {
    this.serial = 0;
    this.resetCount = initialResetCount;
  }

  /** Число новых выполнений контракта с прошлого вызова (0 — событий нет). */
  poll(completedSerial: number, resetCount: number): number {
    if (resetCount !== this.resetCount) {
      this.resetCount = resetCount;
      this.serial = 0;
    } else if (completedSerial < this.serial) {
      this.serial = completedSerial;
    }
    if (completedSerial === this.serial) return 0;
    const delta = completedSerial - this.serial;
    this.serial = completedSerial;
    return delta > 0 ? delta : 0;
  }
}
