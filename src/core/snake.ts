/**
 * Змейка фиксированного шага: поворот ограничен turnRate, тело строится
 * по истории пути головы. update не выполняет аллокаций.
 */
import { approachAngle, wrapAngle } from './math';
import { PathHistory } from './path-history';

export interface SnakeConfig {
  x: number;
  y: number;
  angle: number;
  speed?: number;
  turnRate?: number;
  thickness?: number;
  startLength?: number;
  maxPathPoints?: number;
}

const DEFAULT_SPEED = 160;
const DEFAULT_TURN_RATE = 3.2;
const DEFAULT_THICKNESS = 22;
const DEFAULT_START_LENGTH = 240;
const DEFAULT_MAX_PATH_POINTS = 4096;
const MAX_SEGMENTS = 512;

export class Snake {
  readonly id: number;
  private posX: number;
  private posY: number;
  private heading: number;
  private target: number;
  private speedValue: number;
  private turnRateValue: number;
  private thicknessValue: number;
  private lengthValue: number;
  private readonly path: PathHistory;

  constructor(id: number, config: SnakeConfig) {
    if (!Number.isInteger(id) || id < 0) {
      throw new RangeError(`Snake: id должен быть целым >= 0, получено ${id}`);
    }
    this.id = id;
    this.posX = config.x;
    this.posY = config.y;
    this.heading = wrapAngle(config.angle);
    this.target = this.heading;
    this.speedValue = DEFAULT_SPEED;
    this.turnRateValue = DEFAULT_TURN_RATE;
    this.thicknessValue = DEFAULT_THICKNESS;
    this.lengthValue = DEFAULT_START_LENGTH;
    this.path = new PathHistory(
      config.maxPathPoints ?? DEFAULT_MAX_PATH_POINTS,
      2,
    );
    this.reset(config);
  }

  get x(): number {
    return this.posX;
  }

  get y(): number {
    return this.posY;
  }

  get angle(): number {
    return this.heading;
  }

  get speed(): number {
    return this.speedValue;
  }

  set speed(v: number) {
    if (!Number.isFinite(v) || v < 0) {
      throw new RangeError(`Snake.speed: скорость должна быть >= 0, получено ${v}`);
    }
    this.speedValue = v;
  }

  get turnRate(): number {
    return this.turnRateValue;
  }

  set turnRate(v: number) {
    if (!Number.isFinite(v) || v < 0) {
      throw new RangeError(`Snake.turnRate: скорость поворота должна быть >= 0, получено ${v}`);
    }
    this.turnRateValue = v;
  }

  get thickness(): number {
    return this.thicknessValue;
  }

  set thickness(v: number) {
    if (!Number.isFinite(v) || v <= 0) {
      throw new RangeError(`Snake.thickness: толщина должна быть > 0, получено ${v}`);
    }
    this.thicknessValue = v;
  }

  /** Длина тела в пикселях. */
  get length(): number {
    return this.lengthValue;
  }

  get headRadius(): number {
    return this.thicknessValue * 0.5;
  }

  /** Число сегментов для рендера (ограничено сверху). */
  get segmentCount(): number {
    const spacing = this.thicknessValue * 0.6;
    const raw = Math.floor(this.lengthValue / spacing) + 1;
    return Math.min(MAX_SEGMENTS, Math.max(1, raw));
  }

  /** Задаёт желаемое направление; поворот ограничен turnRate в update. */
  steerTo(targetAngle: number): void {
    this.target = wrapAngle(targetAngle);
  }

  /** Шаг симуляции: dt в секундах. */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.heading = approachAngle(this.heading, this.target, this.turnRateValue * dt);
    const step = this.speedValue * dt;
    if (step > 0) {
      this.posX += Math.cos(this.heading) * step;
      this.posY += Math.sin(this.heading) * step;
      this.path.push(this.posX, this.posY);
    }
  }

  /** Увеличивает длину (хвост растёт, голова не смещается). */
  grow(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.lengthValue += amount;
  }

  /** Уменьшает длину (перегрузка буста), не ниже нуля. */
  shrink(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.lengthValue = Math.max(0, this.lengthValue - amount);
  }

  /**
   * Точка тела: 0 — голова, шаг thickness * 0.6.
   * false, если точка выходит за длину или историю.
   */
  getBodyPoint(index: number, out: { x: number; y: number }): boolean {
    if (!Number.isInteger(index) || index < 0) return false;
    if (index === 0) {
      out.x = this.posX;
      out.y = this.posY;
      return true;
    }
    const distanceBack = index * this.thicknessValue * 0.6;
    if (distanceBack > this.lengthValue) return false;
    return this.path.pointAt(distanceBack, out);
  }

  /**
   * Точка тела на расстоянии distanceBack от головы вдоль истории пути.
   * 0 — голова; false, если расстояние больше длины или истории.
   */
  getBodyPointAtDistance(distanceBack: number, out: { x: number; y: number }): boolean {
    if (!Number.isFinite(distanceBack) || distanceBack < 0) return false;
    if (distanceBack > this.lengthValue) return false;
    if (distanceBack === 0) {
      out.x = this.posX;
      out.y = this.posY;
      return true;
    }
    return this.path.pointAt(distanceBack, out);
  }

  /** Респавн без аллокаций: переиспользует историю и буферы. */
  reset(config: SnakeConfig): void {
    if (!Number.isFinite(config.x)) {
      throw new RangeError(`Snake.reset: x должен быть конечным числом, получено ${String(config.x)}`);
    }
    if (!Number.isFinite(config.y)) {
      throw new RangeError(`Snake.reset: y должен быть конечным числом, получено ${String(config.y)}`);
    }
    if (!Number.isFinite(config.angle)) {
      throw new RangeError(`Snake.reset: angle должен быть конечным числом, получено ${String(config.angle)}`);
    }
    const startLength = config.startLength ?? DEFAULT_START_LENGTH;
    if (!Number.isFinite(startLength) || startLength < 0) {
      throw new RangeError(
        `Snake.reset: startLength должен быть конечным числом >= 0, получено ${String(startLength)}`,
      );
    }
    this.posX = config.x;
    this.posY = config.y;
    this.heading = wrapAngle(config.angle);
    this.target = this.heading;
    this.speedValue = config.speed ?? DEFAULT_SPEED;
    this.turnRateValue = config.turnRate ?? DEFAULT_TURN_RATE;
    this.thicknessValue = config.thickness ?? DEFAULT_THICKNESS;
    this.lengthValue = startLength;
    if (!Number.isFinite(this.speedValue) || this.speedValue < 0) this.speedValue = DEFAULT_SPEED;
    if (!Number.isFinite(this.turnRateValue) || this.turnRateValue < 0) {
      this.turnRateValue = DEFAULT_TURN_RATE;
    }
    if (!Number.isFinite(this.thicknessValue) || this.thicknessValue <= 0) {
      this.thicknessValue = DEFAULT_THICKNESS;
    }

    const tailDistance = this.lengthValue;
    const tailX = this.posX - Math.cos(this.heading) * tailDistance;
    const tailY = this.posY - Math.sin(this.heading) * tailDistance;
    this.path.clear(tailX, tailY);
    if (tailDistance > 0) this.path.push(this.posX, this.posY);
  }
}
