/**
 * Пространственный хеш на типизированных массивах.
 * После конструктора insert/remove/query/clear не выполняют аллокаций.
 *
 * Каждый id хранится в сетке не более одного раза: повторная вставка
 * обновляет позицию. При переполнении maxItems insert бросает RangeError.
 */
export class SpatialHashGrid {
  readonly cellSize: number;
  readonly maxItems: number;

  private readonly tableMask: number;
  private readonly tableSize: number;

  // Записи (по одной на id).
  private readonly entryX: Float64Array;
  private readonly entryY: Float64Array;
  private readonly entryId: Int32Array;
  private readonly entryCell: Int32Array;
  private readonly entryNext: Int32Array;
  private readonly freeEntries: Int32Array;
  private freeTop: number;
  private count: number;

  // Ячейки: открытая адресация с tombstone-метками.
  private readonly bucketState: Uint8Array;
  private readonly bucketKeyX: Int32Array;
  private readonly bucketKeyY: Int32Array;
  private readonly bucketHead: Int32Array;

  // Карта id -> запись.
  private readonly idState: Uint8Array;
  private readonly idKey: Int32Array;
  private readonly idSlot: Int32Array;

  // Границы занятых ячеек (для быстрого отсечения пустых диапазонов).
  private minCellX: number;
  private maxCellX: number;
  private minCellY: number;
  private maxCellY: number;
  private extentsDirty: boolean;

  constructor(cellSize = 128, maxItems = 4096) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new RangeError(`SpatialHashGrid: cellSize должна быть > 0, получено ${cellSize}`);
    }
    if (!Number.isInteger(maxItems) || maxItems <= 0) {
      throw new RangeError(`SpatialHashGrid: maxItems должен быть целым > 0, получено ${maxItems}`);
    }
    this.cellSize = cellSize;
    this.maxItems = maxItems;
    this.tableSize = nextPowerOfTwo(Math.max(16, maxItems * 2));
    this.tableMask = this.tableSize - 1;

    this.entryX = new Float64Array(maxItems);
    this.entryY = new Float64Array(maxItems);
    this.entryId = new Int32Array(maxItems);
    this.entryCell = new Int32Array(maxItems);
    this.entryNext = new Int32Array(maxItems);
    this.freeEntries = new Int32Array(maxItems);
    this.freeTop = 0;
    this.count = 0;
    for (let i = 0; i < maxItems; i++) {
      this.freeEntries[i] = maxItems - 1 - i;
      this.entryNext[i] = -1;
    }
    this.freeTop = maxItems;

    this.bucketState = new Uint8Array(this.tableSize);
    this.bucketKeyX = new Int32Array(this.tableSize);
    this.bucketKeyY = new Int32Array(this.tableSize);
    this.bucketHead = new Int32Array(this.tableSize).fill(-1);

    this.idState = new Uint8Array(this.tableSize);
    this.idKey = new Int32Array(this.tableSize);
    this.idSlot = new Int32Array(this.tableSize);

    this.minCellX = 0;
    this.maxCellX = 0;
    this.minCellY = 0;
    this.maxCellY = 0;
    this.extentsDirty = true;
  }

  /** Число вставленных записей. */
  get size(): number {
    return this.count;
  }

  /** Полная очистка без аллокаций. */
  clear(): void {
    this.bucketState.fill(0);
    this.bucketHead.fill(-1);
    this.idState.fill(0);
    this.count = 0;
    this.freeTop = this.maxItems;
    for (let i = 0; i < this.maxItems; i++) {
      this.freeEntries[i] = this.maxItems - 1 - i;
      this.entryNext[i] = -1;
    }
    this.extentsDirty = true;
  }

  /** Вставляет или обновляет запись. Бросает RangeError при переполнении. */
  insert(id: number, x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError(`SpatialHashGrid.insert: недопустимые координаты (${x}, ${y})`);
    }
    const cellX = Math.floor(x / this.cellSize);
    const cellY = Math.floor(y / this.cellSize);

    const idSlot = this.findId(id);
    if (idSlot >= 0) {
      const entry = this.idSlot[idSlot]! - 1;
      const oldCell = this.entryCell[entry]!;
      if (this.bucketKeyX[oldCell] === cellX && this.bucketKeyY[oldCell] === cellY) {
        this.entryX[entry] = x;
        this.entryY[entry] = y;
        return;
      }
      const oldCellX = this.bucketKeyX[oldCell]!;
      const oldCellY = this.bucketKeyY[oldCell]!;
      this.unlinkEntry(entry, oldCell);
      const newCell = this.obtainBucket(cellX, cellY);
      this.linkEntry(entry, newCell);
      this.entryX[entry] = x;
      this.entryY[entry] = y;
      this.onCellsChanged(oldCellX, oldCellY, cellX, cellY);
      return;
    }

    if (this.freeTop === 0) {
      throw new RangeError(
        `SpatialHashGrid: переполнение, максимум ${this.maxItems} записей (cellSize=${this.cellSize})`,
      );
    }
    const entry = this.freeEntries[--this.freeTop]!;
    this.entryId[entry] = id;
    this.entryX[entry] = x;
    this.entryY[entry] = y;
    const cell = this.obtainBucket(cellX, cellY);
    this.linkEntry(entry, cell);
    this.insertId(id, entry);
    this.count++;
    this.extendExtents(cellX, cellY);
  }

  /** Удаляет запись по id; отсутствующий id игнорируется. */
  remove(id: number): void {
    const idSlot = this.findId(id);
    if (idSlot < 0) return;
    const entry = this.idSlot[idSlot]! - 1;
    const cell = this.entryCell[entry]!;
    const cellX = this.bucketKeyX[cell]!;
    const cellY = this.bucketKeyY[cell]!;
    this.unlinkEntry(entry, cell);
    this.removeIdAt(idSlot);
    this.entryNext[entry] = -1;
    this.freeEntries[this.freeTop++] = entry;
    this.count--;
    if (
      cellX === this.minCellX ||
      cellX === this.maxCellX ||
      cellY === this.minCellY ||
      cellY === this.maxCellY
    ) {
      this.extentsDirty = true;
    }
  }

  /**
   * Записывает id точек в круге в out (не более out.length).
   * Возвращает число записанных элементов. Дубликатов нет.
   */
  queryCircle(x: number, y: number, radius: number, out: Int32Array): number {
    if (radius < 0 || out.length === 0) return 0;
    if (this.count === 0) return 0;
    this.ensureExtents();
    const cs = this.cellSize;
    let minCX = Math.floor((x - radius) / cs);
    let maxCX = Math.floor((x + radius) / cs);
    let minCY = Math.floor((y - radius) / cs);
    let maxCY = Math.floor((y + radius) / cs);
    minCX = Math.max(minCX, this.minCellX);
    maxCX = Math.min(maxCX, this.maxCellX);
    minCY = Math.max(minCY, this.minCellY);
    maxCY = Math.min(maxCY, this.maxCellY);
    if (minCX > maxCX || minCY > maxCY) return 0;

    const cellSpan = (maxCX - minCX + 1) * (maxCY - minCY + 1);
    if (cellSpan > this.tableSize * 4) {
      return this.queryCircleByScan(x, y, radius, out);
    }

    const r2 = radius * radius;
    let written = 0;
    for (let cy = minCY; cy <= maxCY; cy++) {
      for (let cx = minCX; cx <= maxCX; cx++) {
        const cell = this.findExistingBucket(cx, cy);
        if (cell < 0) continue;
        for (let e = this.bucketHead[cell]!; e !== -1; e = this.entryNext[e]!) {
          const dx = this.entryX[e]! - x;
          const dy = this.entryY[e]! - y;
          if (dx * dx + dy * dy <= r2) {
            if (written >= out.length) return written;
            out[written++] = this.entryId[e]!;
          }
        }
      }
    }
    return written;
  }

  /**
   * Записывает id точек в AABB (границы включительно) в out.
   * Возвращает число записанных элементов. Дубликатов нет.
   */
  queryAABB(minX: number, minY: number, maxX: number, maxY: number, out: Int32Array): number {
    if (out.length === 0) return 0;
    if (this.count === 0) return 0;
    if (minX > maxX || minY > maxY) return 0;
    this.ensureExtents();
    const cs = this.cellSize;
    const startCX = Math.max(Math.floor(minX / cs), this.minCellX);
    const endCX = Math.min(Math.floor(maxX / cs), this.maxCellX);
    const startCY = Math.max(Math.floor(minY / cs), this.minCellY);
    const endCY = Math.min(Math.floor(maxY / cs), this.maxCellY);
    if (startCX > endCX || startCY > endCY) return 0;

    const cellSpan = (endCX - startCX + 1) * (endCY - startCY + 1);
    if (cellSpan > this.tableSize * 4) {
      return this.queryAABBByScan(minX, minY, maxX, maxY, out);
    }

    let written = 0;
    for (let cy = startCY; cy <= endCY; cy++) {
      for (let cx = startCX; cx <= endCX; cx++) {
        const cell = this.findExistingBucket(cx, cy);
        if (cell < 0) continue;
        for (let e = this.bucketHead[cell]!; e !== -1; e = this.entryNext[e]!) {
          const ex = this.entryX[e]!;
          const ey = this.entryY[e]!;
          if (ex >= minX && ex <= maxX && ey >= minY && ey <= maxY) {
            if (written >= out.length) return written;
            out[written++] = this.entryId[e]!;
          }
        }
      }
    }
    return written;
  }

  private queryCircleByScan(x: number, y: number, radius: number, out: Int32Array): number {
    const r2 = radius * radius;
    let written = 0;
    for (let cell = 0; cell < this.tableSize; cell++) {
      if (this.bucketState[cell] !== 1) continue;
      for (let e = this.bucketHead[cell]!; e !== -1; e = this.entryNext[e]!) {
        const dx = this.entryX[e]! - x;
        const dy = this.entryY[e]! - y;
        if (dx * dx + dy * dy <= r2) {
          if (written >= out.length) return written;
          out[written++] = this.entryId[e]!;
        }
      }
    }
    return written;
  }

  private queryAABBByScan(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    out: Int32Array,
  ): number {
    let written = 0;
    for (let cell = 0; cell < this.tableSize; cell++) {
      if (this.bucketState[cell] !== 1) continue;
      for (let e = this.bucketHead[cell]!; e !== -1; e = this.entryNext[e]!) {
        const ex = this.entryX[e]!;
        const ey = this.entryY[e]!;
        if (ex >= minX && ex <= maxX && ey >= minY && ey <= maxY) {
          if (written >= out.length) return written;
          out[written++] = this.entryId[e]!;
        }
      }
    }
    return written;
  }

  private findExistingBucket(cx: number, cy: number): number {
    const mask = this.tableMask;
    let i = cellHash(cx, cy) & mask;
    for (let probe = 0; probe < this.tableSize; probe++) {
      const state = this.bucketState[i]!;
      if (state === 0) return -1;
      if (state === 1 && this.bucketKeyX[i] === cx && this.bucketKeyY[i] === cy) return i;
      i = (i + 1) & mask;
    }
    return -1;
  }

  private obtainBucket(cx: number, cy: number): number {
    const mask = this.tableMask;
    let i = cellHash(cx, cy) & mask;
    let firstTombstone = -1;
    for (let probe = 0; probe < this.tableSize; probe++) {
      const state = this.bucketState[i]!;
      if (state === 0) {
        const slot = firstTombstone >= 0 ? firstTombstone : i;
        this.bucketState[slot] = 1;
        this.bucketKeyX[slot] = cx;
        this.bucketKeyY[slot] = cy;
        this.bucketHead[slot] = -1;
        return slot;
      }
      if (state === 1) {
        if (this.bucketKeyX[i] === cx && this.bucketKeyY[i] === cy) return i;
      } else if (firstTombstone < 0) {
        firstTombstone = i;
      }
      i = (i + 1) & mask;
    }
    if (firstTombstone >= 0) {
      this.bucketState[firstTombstone] = 1;
      this.bucketKeyX[firstTombstone] = cx;
      this.bucketKeyY[firstTombstone] = cy;
      this.bucketHead[firstTombstone] = -1;
      return firstTombstone;
    }
    throw new RangeError('SpatialHashGrid: таблица ячеек переполнена');
  }

  private linkEntry(entry: number, cell: number): void {
    this.entryCell[entry] = cell;
    this.entryNext[entry] = this.bucketHead[cell]!;
    this.bucketHead[cell] = entry;
  }

  private unlinkEntry(entry: number, cell: number): void {
    let current = this.bucketHead[cell]!;
    if (current === entry) {
      this.bucketHead[cell] = this.entryNext[entry]!;
    } else {
      let prev = current;
      current = this.entryNext[current]!;
      while (current !== -1 && current !== entry) {
        prev = current;
        current = this.entryNext[current]!;
      }
      if (current === entry) {
        this.entryNext[prev] = this.entryNext[entry]!;
      }
    }
    if (this.bucketHead[cell] === -1) {
      this.bucketState[cell] = 2;
    }
  }

  private findId(id: number): number {
    const mask = this.tableMask;
    let i = idHash(id) & mask;
    for (let probe = 0; probe < this.tableSize; probe++) {
      const state = this.idState[i]!;
      if (state === 0) return -1;
      if (state === 1 && this.idKey[i] === id) return i;
      i = (i + 1) & mask;
    }
    return -1;
  }

  private insertId(id: number, entry: number): void {
    const mask = this.tableMask;
    let i = idHash(id) & mask;
    let firstTombstone = -1;
    for (let probe = 0; probe < this.tableSize; probe++) {
      const state = this.idState[i]!;
      if (state === 0) {
        const slot = firstTombstone >= 0 ? firstTombstone : i;
        this.idState[slot] = 1;
        this.idKey[slot] = id;
        this.idSlot[slot] = entry + 1;
        return;
      }
      if (state === 1) {
        if (this.idKey[i] === id) {
          this.idSlot[i] = entry + 1;
          return;
        }
      } else if (firstTombstone < 0) {
        firstTombstone = i;
      }
      i = (i + 1) & mask;
    }
    if (firstTombstone >= 0) {
      this.idState[firstTombstone] = 1;
      this.idKey[firstTombstone] = id;
      this.idSlot[firstTombstone] = entry + 1;
      return;
    }
    throw new RangeError('SpatialHashGrid: таблица id переполнена');
  }

  private removeIdAt(slot: number): void {
    this.idState[slot] = 2;
  }

  private extendExtents(cx: number, cy: number): void {
    if (this.extentsDirty) {
      this.recomputeExtents();
      return;
    }
    if (cx < this.minCellX) this.minCellX = cx;
    if (cx > this.maxCellX) this.maxCellX = cx;
    if (cy < this.minCellY) this.minCellY = cy;
    if (cy > this.maxCellY) this.maxCellY = cy;
  }

  private onCellsChanged(oldCX: number, oldCY: number, newCX: number, newCY: number): void {
    if (
      oldCX === this.minCellX ||
      oldCX === this.maxCellX ||
      oldCY === this.minCellY ||
      oldCY === this.maxCellY
    ) {
      this.extentsDirty = true;
      this.ensureExtents();
    }
    this.extendExtents(newCX, newCY);
  }

  private ensureExtents(): void {
    if (this.extentsDirty) this.recomputeExtents();
  }

  private recomputeExtents(): void {
    this.extentsDirty = false;
    if (this.count === 0) {
      this.minCellX = 0;
      this.maxCellX = 0;
      this.minCellY = 0;
      this.maxCellY = 0;
      return;
    }
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let cell = 0; cell < this.tableSize; cell++) {
      if (this.bucketState[cell] !== 1 || this.bucketHead[cell] === -1) continue;
      const cx = this.bucketKeyX[cell]!;
      const cy = this.bucketKeyY[cell]!;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
    }
    if (minX === Number.POSITIVE_INFINITY) {
      this.minCellX = 0;
      this.maxCellX = 0;
      this.minCellY = 0;
      this.maxCellY = 0;
      return;
    }
    this.minCellX = minX;
    this.maxCellX = maxX;
    this.minCellY = minY;
    this.maxCellY = maxY;
  }
}

function nextPowerOfTwo(value: number): number {
  let v = 1;
  while (v < value) v <<= 1;
  return v;
}

function cellHash(cx: number, cy: number): number {
  return (Math.imul(cx, 0x9e3779b1) ^ Math.imul(cy, 0x85ebca6b)) >>> 0;
}

function idHash(id: number): number {
  return Math.imul(id | 0, 0x9e3779b1) >>> 0;
}
