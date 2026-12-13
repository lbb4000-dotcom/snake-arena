/**
 * Сетка точек тела змей для коллизий.
 * Точки вставляются в SpatialHashGrid без прореживания перебором по расстоянию
 * вдоль тела (шаг thickness * 0.5), владелец хранится рядом.
 * Радиус точки всегда толщина / 2, чтобы коллизия повторяла точную геометрию тела.
 */
import { SpatialHashGrid } from './spatial-hash-grid';
import type { Snake } from './snake';

const DEFAULT_CELL_SIZE = 128;
const DEFAULT_MAX_POINTS = 32768;
const DEFAULT_MAX_OWNERS = 64;
const EPSILON = 1e-6;

export class BodyGrid {
  private readonly grid: SpatialHashGrid;
  private readonly maxPoints: number;
  private readonly maxOwners: number;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly owner: Int32Array;
  private readonly pointRadius: Float32Array;
  private readonly scratch: Int32Array;
  private readonly foundOwners: Int32Array;
  private readonly tempPoint: { x: number; y: number };
  private pointCount: number;
  private foundCount: number;
  private maxThickness: number;

  constructor(cellSize = DEFAULT_CELL_SIZE, maxPoints = DEFAULT_MAX_POINTS, maxOwners = DEFAULT_MAX_OWNERS) {
    if (!Number.isInteger(maxPoints) || maxPoints <= 0) {
      throw new RangeError(`BodyGrid: maxPoints должен быть целым > 0, получено ${maxPoints}`);
    }
    if (!Number.isInteger(maxOwners) || maxOwners <= 0) {
      throw new RangeError(`BodyGrid: maxOwners должен быть целым > 0, получено ${maxOwners}`);
    }
    this.grid = new SpatialHashGrid(cellSize, maxPoints);
    this.maxPoints = maxPoints;
    this.maxOwners = maxOwners;
    this.px = new Float32Array(maxPoints);
    this.py = new Float32Array(maxPoints);
    this.owner = new Int32Array(maxPoints);
    this.pointRadius = new Float32Array(maxPoints);
    this.scratch = new Int32Array(maxPoints);
    this.foundOwners = new Int32Array(maxOwners);
    this.tempPoint = { x: 0, y: 0 };
    this.pointCount = 0;
    this.foundCount = 0;
    this.maxThickness = 0;
  }

  /** Очистка перед кадром. */
  begin(): void {
    this.grid.clear();
    this.pointCount = 0;
    this.foundCount = 0;
    this.maxThickness = 0;
  }

  /**
   * Вставляет точки тела с шагом thickness * 0.5 вдоль длины, включая финальную точку на length.
   * Радиус каждой точки — thickness / 2. При достижении maxPoints вставка прекращается.
   * Возвращает число вставленных точек.
   */
  addSnake(snake: Snake): number {
    let added = 0;
    const thickness = snake.thickness;
    const step = thickness * 0.5;
    const length = snake.length;
    const pointRadius = thickness * 0.5;

    // Голова (d = 0)
    if (this.pointCount < this.maxPoints) {
      this.insertPoint(snake.x, snake.y, snake.id, pointRadius);
      added++;
    }

    // Тело с шагом step
    for (let d = step; d < length; d += step) {
      if (this.pointCount >= this.maxPoints) break;
      if (!snake.getBodyPointAtDistance(d, this.tempPoint)) break;
      this.insertPoint(this.tempPoint.x, this.tempPoint.y, snake.id, pointRadius);
      added++;
    }

    // Финальная точка на length (хвост)
    if (this.pointCount < this.maxPoints && snake.getBodyPointAtDistance(length, this.tempPoint)) {
      const lastX = this.px[this.pointCount - 1] as number;
      const lastY = this.py[this.pointCount - 1] as number;
      if (Math.abs(this.tempPoint.x - lastX) > EPSILON || Math.abs(this.tempPoint.y - lastY) > EPSILON) {
        this.insertPoint(this.tempPoint.x, this.tempPoint.y, snake.id, pointRadius);
        added++;
      }
    }

    return added;
  }

  /** Вставляет одну точку с заданным радиусом. */
  private insertPoint(x: number, y: number, ownerId: number, radius: number): void {
    const index = this.pointCount;
    this.px[index] = x;
    this.py[index] = y;
    this.owner[index] = ownerId;
    this.pointRadius[index] = radius;
    if (radius > this.maxThickness) this.maxThickness = radius;
    this.grid.insert(index, x, y);
    this.pointCount++;
  }

  /** Индексы точек в круге. */
  query(x: number, y: number, radius: number, out: Int32Array): number {
    return this.grid.queryCircle(x, y, radius, out);
  }

  getPointX(index: number): number {
    this.checkIndex(index);
    return this.px[index] as number;
  }

  getPointY(index: number): number {
    this.checkIndex(index);
    return this.py[index] as number;
  }

  getPointOwner(index: number): number {
    this.checkIndex(index);
    return this.owner[index] as number;
  }

  /**
   * Все уникальные владельцы, чьи точки пересекают круг (x, y, radius).
   * Возвращает число записанных id (не больше out.length), без дублей.
   */
  hitTestAll(x: number, y: number, radius: number, excludeOwner: number, out: Int32Array): number {
    if (this.pointCount === 0 || out.length === 0) return 0;
    const searchRadius = radius + this.maxThickness;
    const found = this.grid.queryCircle(x, y, searchRadius, this.scratch);
    let written = 0;
    for (let i = 0; i < found; i++) {
      const point = this.scratch[i] as number;
      const ownerId = this.owner[point] as number;
      if (ownerId === excludeOwner) continue;
      const sum = radius + (this.pointRadius[point] as number);
      const dx = (this.px[point] as number) - x;
      const dy = (this.py[point] as number) - y;
      if (dx * dx + dy * dy > sum * sum) continue;
      let seen = false;
      for (let k = 0; k < written; k++) {
        if (out[k] === ownerId) {
          seen = true;
          break;
        }
      }
      if (seen) continue;
      if (written >= out.length) break;
      out[written++] = ownerId;
    }
    return written;
  }

  /**
   * Проверка попадания головы (x, y, radius) в тело.
   * Возвращает id первого владельца или -1; в out (если задан) пишет уникальные id.
   */
  hitTest(x: number, y: number, radius: number, excludeOwner?: number, out?: Int32Array): number {
    if (this.pointCount === 0) return -1;
    this.foundCount = 0;
    const searchRadius = radius + this.maxThickness;
    const found = this.grid.queryCircle(x, y, searchRadius, this.scratch);
    let firstOwner = -1;
    for (let i = 0; i < found; i++) {
      const point = this.scratch[i] as number;
      const ownerId = this.owner[point] as number;
      if (excludeOwner !== undefined && ownerId === excludeOwner) continue;
      const sum = radius + (this.pointRadius[point] as number);
      const dx = (this.px[point] as number) - x;
      const dy = (this.py[point] as number) - y;
      if (dx * dx + dy * dy > sum * sum) continue;
      if (firstOwner < 0) firstOwner = ownerId;
      let seen = false;
      for (let k = 0; k < this.foundCount; k++) {
        if (this.foundOwners[k] === ownerId) {
          seen = true;
          break;
        }
      }
      if (!seen && this.foundCount < this.maxOwners) {
        this.foundOwners[this.foundCount++] = ownerId;
        if (out !== undefined && this.foundCount <= out.length) {
          out[this.foundCount - 1] = ownerId;
        }
      }
    }
    return firstOwner;
  }

  private checkIndex(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.pointCount) {
      throw new RangeError(`BodyGrid: индекс точки ${index} вне диапазона [0, ${this.pointCount})`);
    }
  }
}
