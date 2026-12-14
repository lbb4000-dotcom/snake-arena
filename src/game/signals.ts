/**
 * Сигналы игровых событий для звука и вибрации (этап 4C2).
 *
 * Чистый модуль без DOM: кольцевой буфер фиксированной ёмкости (64) хранит
 * события в порядке поступления. `push` не аллоцирует (только запись в
 * предсозданные типизированные массивы), `drain(visitor)` обходит буфер без
 * создания объектов и очищает его. При переполнении вытесняется самый старый
 * сигнал — игра продолжает работать без исключений и без влияния на
 * детерминизм `World`.
 */

export type SignalKind =
  | 'crystal'
  | 'coin'
  | 'potion'
  | 'shield'
  | 'cryo'
  | 'kill'
  | 'death'
  | 'boss-hit'
  | 'boss-defeated'
  | 'chest'
  | 'siren'
  | 'victory'
  | 'defeat';

/** Порядок соответствует числовым кодам внутри буфера. */
export const SIGNAL_KINDS: readonly SignalKind[] = [
  'crystal',
  'coin',
  'potion',
  'shield',
  'cryo',
  'kill',
  'death',
  'boss-hit',
  'boss-defeated',
  'chest',
  'siren',
  'victory',
  'defeat',
];

export const SIGNAL_CAPACITY = 64;
const MAX_CAPACITY = 4096;

const SIGNAL_CODE: Readonly<Record<SignalKind, number>> = {
  crystal: 0,
  coin: 1,
  potion: 2,
  shield: 3,
  cryo: 4,
  kill: 5,
  death: 6,
  'boss-hit': 7,
  'boss-defeated': 8,
  chest: 9,
  siren: 10,
  victory: 11,
  defeat: 12,
};

/** Посетитель сигналов: без аллокаций, поля передаются аргументами. */
export type SignalVisitor = (
  kind: SignalKind,
  x: number,
  y: number,
  value: number,
) => void;

export class SignalBuffer {
  readonly capacity: number;
  private readonly codes: Uint8Array;
  private readonly xs: Float64Array;
  private readonly ys: Float64Array;
  private readonly values: Float64Array;
  private head = 0;
  private countValue = 0;
  private droppedValue = 0;

  constructor(capacity = SIGNAL_CAPACITY) {
    if (!Number.isInteger(capacity) || capacity <= 0 || capacity > MAX_CAPACITY) {
      throw new RangeError(
        `SignalBuffer: capacity должна быть целой в [1, ${MAX_CAPACITY}], получено ${capacity}`,
      );
    }
    this.capacity = capacity;
    this.codes = new Uint8Array(capacity);
    this.xs = new Float64Array(capacity);
    this.ys = new Float64Array(capacity);
    this.values = new Float64Array(capacity);
  }

  /** Число сигналов в буфере (0..capacity). */
  get size(): number {
    return this.countValue;
  }

  /** Сколько сигналов было вытеснено переполнением с последнего clear(). */
  get dropped(): number {
    return this.droppedValue;
  }

  get isEmpty(): boolean {
    return this.countValue === 0;
  }

  /**
   * Добавляет сигнал. При заполненном буфере вытесняет самый старый.
   * Нечисловые координаты и значения заменяются нулём; не бросает.
   */
  push(kind: SignalKind, x: number, y: number, value = 0): void {
    const code = SIGNAL_CODE[kind];
    if (code === undefined) return;
    const safeX = Number.isFinite(x) ? x : 0;
    const safeY = Number.isFinite(y) ? y : 0;
    const safeValue = Number.isFinite(value) ? value : 0;

    if (this.countValue === this.capacity) {
      this.head = (this.head + 1) % this.capacity;
      this.countValue--;
      this.droppedValue++;
    }
    const index = (this.head + this.countValue) % this.capacity;
    this.codes[index] = code;
    this.xs[index] = safeX;
    this.ys[index] = safeY;
    this.values[index] = safeValue;
    this.countValue++;
  }

  /** Обходит сигналы в порядке FIFO, не очищая буфер. Возвращает число визитов. */
  read(visitor: SignalVisitor): number {
    let visited = 0;
    for (let i = 0; i < this.countValue; i++) {
      const index = (this.head + i) % this.capacity;
      const kind = SIGNAL_KINDS[this.codes[index] as number];
      if (kind === undefined) continue;
      visitor(
        kind,
        this.xs[index] as number,
        this.ys[index] as number,
        this.values[index] as number,
      );
      visited++;
    }
    return visited;
  }

  /** Обходит все сигналы и очищает буфер. Возвращает число обработанных. */
  drain(visitor: SignalVisitor): number {
    const visited = this.read(visitor);
    this.clear();
    return visited;
  }

  /** Очищает содержимое и счётчик вытеснений. */
  clear(): void {
    this.head = 0;
    this.countValue = 0;
    this.droppedValue = 0;
  }
}
