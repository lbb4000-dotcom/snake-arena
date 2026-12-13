/**
 * Пул объектов с предсозданием: все экземпляры создаются в конструкторе,
 * после этого acquire/release не выполняют аллокаций.
 */
export interface Poolable {
  active: boolean;
  id: number;
}

export class Pool<T extends Poolable> {
  private readonly items: T[];
  private readonly indices: Map<T, number>;
  private readonly free: Int32Array;
  private readonly resetFn: ((item: T) => void) | undefined;
  private freeTop: number;
  private activeTotal: number;
  readonly capacity: number;

  constructor(capacity: number, factory: (index: number) => T, reset?: (item: T) => void) {
    if (!Number.isInteger(capacity) || capacity < 0) {
      throw new RangeError(`Pool: capacity должна быть целым неотрицательным числом, получено ${capacity}`);
    }
    this.capacity = capacity;
    this.items = new Array<T>(capacity);
    this.indices = new Map<T, number>();
    this.free = new Int32Array(capacity);
    this.resetFn = reset;
    this.freeTop = capacity;
    this.activeTotal = 0;
    for (let i = 0; i < capacity; i++) {
      const item = factory(i);
      this.items[i] = item;
      this.indices.set(item, i);
      this.free[i] = capacity - 1 - i;
    }
  }

  get activeCount(): number {
    return this.activeTotal;
  }

  get freeCount(): number {
    return this.freeTop;
  }

  /** Занимает объект или возвращает null, если пул исчерпан. */
  acquire(): T | null {
    if (this.freeTop === 0) return null;
    const idx = this.free[--this.freeTop] as number;
    const item = this.items[idx] as T;
    item.active = true;
    this.activeTotal++;
    return item;
  }

  /** Возвращает объект в пул. Повторный или чужой объект игнорируется. */
  release(item: T): void {
    const idx = this.indices.get(item);
    if (idx === undefined) return;
    const target = this.items[idx] as T;
    if (!target.active) return;
    target.active = false;
    if (this.resetFn !== undefined) this.resetFn(target);
    this.free[this.freeTop++] = idx;
    this.activeTotal--;
  }

  /** Освобождает все занятые объекты. */
  releaseAll(): void {
    this.freeTop = 0;
    this.activeTotal = 0;
    for (let i = 0; i < this.capacity; i++) {
      const item = this.items[i] as T;
      if (item.active) {
        item.active = false;
        if (this.resetFn !== undefined) this.resetFn(item);
      }
      this.free[this.freeTop++] = i;
    }
  }

  /** Объект по физическому индексу (не по порядку активности). */
  getAt(index: number): T {
    if (!Number.isInteger(index) || index < 0 || index >= this.capacity) {
      throw new RangeError(`Pool.getAt: индекс ${index} вне диапазона [0, ${this.capacity})`);
    }
    return this.items[index] as T;
  }

  /** Обход только активных объектов; временных массивов не создаёт. */
  forEachActive(cb: (item: T) => void): void {
    for (let i = 0; i < this.capacity; i++) {
      const item = this.items[i] as T;
      if (item.active) cb(item);
    }
  }
}
