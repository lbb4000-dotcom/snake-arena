/**
 * Чистая машина ввода этапа 5Б: PointerRouter без DOM, таймеров и аллокаций
 * в кадре. Строгий учёт по pointerId; роли:
 *  - `steer` — джойстик (режим `joystick`) или указатель «тык и полёт» (`follow`);
 *  - `boost` — кнопка BOOST, второй палец на поле или двойной тап (краткий буст);
 *  - `ui` — HUD/пауза/меню: запоминается, но не влияет на управление.
 * Константы и визуальные снимки — для рендерера (система координат CSS-пикселей).
 */
export type ControlMode = 'joystick' | 'follow';
export type PointerTarget = 'field' | 'boost' | 'ui';
export type PointerRole = 'steer' | 'boost' | 'ui';

/** Мёртвая зона джойстика/курсора от центра экрана, px. */
export const JOYSTICK_DEAD_ZONE = 6;
/** Радиус отклонения стика, px. */
export const JOYSTICK_RADIUS = 56;
/** Мёртвая зона «тык и полёт» относительно центра экрана, px. */
export const FOLLOW_DEAD_ZONE = 6;
/** Время индикатора тапа в режиме follow, секунды. */
export const FOLLOW_TAP_INDICATOR_SECONDS = 0.35;
/** Окно двойного тапа, секунды. */
export const DOUBLE_TAP_WINDOW = 0.3;
/** Максимальное расстояние между тапами двойного тапа, px. */
export const DOUBLE_TAP_DISTANCE = 48;
/** Длительность краткого буста от двойного тапа, секунды. */
export const DOUBLE_TAP_BOOST_SECONDS = 0.2;
/** Максимум одновременно отслеживаемых указателей. */
export const MAX_POINTERS = 12;

export interface PointerInput {
  pointerId: number;
  x: number;
  y: number;
  pointerType: string;
  target: PointerTarget;
}

export interface PointerMoveInput {
  pointerId: number;
  x: number;
  y: number;
}

export interface JoystickVisualState {
  active: boolean;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
  angle: number;
  strength: number;
}

export interface FollowIndicatorVisualState {
  active: boolean;
  x: number;
  y: number;
  angle: number;
  remaining: number;
  /** Доля оставшегося времени 0..1. */
  progress: number;
}

/** Источник визуального состояния ввода для рендерера (без аллокаций). */
export interface InputVisualSource {
  readonly joystick: JoystickVisualState;
  readonly followIndicator: FollowIndicatorVisualState;
}

interface PointerRecord {
  active: boolean;
  id: number;
  role: PointerRole;
  target: PointerTarget;
  pointerType: string;
  x: number;
  y: number;
}

function isFiniteNumber(value: number): boolean {
  return typeof value === 'number' && Number.isFinite(value);
}

function isTouchLike(pointerType: string): boolean {
  return pointerType === 'touch' || pointerType === 'pen';
}

function isControlMode(value: unknown): value is ControlMode {
  return value === 'joystick' || value === 'follow';
}

function isPointerTarget(value: unknown): value is PointerTarget {
  return value === 'field' || value === 'boost' || value === 'ui';
}

export class PointerRouter implements InputVisualSource {
  private modeValue: ControlMode = 'joystick';
  private readonly records: PointerRecord[] = [];
  private centerX = 0.5;
  private centerY = 0.5;
  private steeringValue = false;
  private steerAngle = 0;
  private followCourseAngle = 0;
  private hasFollowCourse = false;
  private indicatorTimer = 0;
  private clock = 0;
  private doubleTapTimer = 0;
  private hasLastTap = false;
  private lastTapTime = 0;
  private lastTapX = 0;
  private lastTapY = 0;

  private readonly joystickState: JoystickVisualState = {
    active: false,
    originX: 0,
    originY: 0,
    knobX: 0,
    knobY: 0,
    angle: 0,
    strength: 0,
  };

  private readonly followState: FollowIndicatorVisualState = {
    active: false,
    x: 0,
    y: 0,
    angle: 0,
    remaining: 0,
    progress: 0,
  };

  constructor(mode: ControlMode = 'joystick') {
    this.modeValue = isControlMode(mode) ? mode : 'joystick';
    for (let i = 0; i < MAX_POINTERS; i++) {
      this.records.push({
        active: false,
        id: -1,
        role: 'ui',
        target: 'ui',
        pointerType: '',
        x: 0,
        y: 0,
      });
    }
  }

  get mode(): ControlMode {
    return this.modeValue;
  }

  /** Ведёт ли ввод управление сейчас (для follow — пока задан курс). */
  get steering(): boolean {
    if (this.modeValue === 'joystick') return this.steeringValue;
    return this.hasFollowCourse;
  }

  /** Активен ли буст: удержание boost-указателя или краткий двойной тап. */
  get boost(): boolean {
    if (this.doubleTapTimer > 0) return true;
    for (let i = 0; i < this.records.length; i++) {
      const record = this.records[i] as PointerRecord;
      if (record.active && record.role === 'boost') return true;
    }
    return false;
  }

  get joystick(): JoystickVisualState {
    return this.joystickState;
  }

  get followIndicator(): FollowIndicatorVisualState {
    return this.followState;
  }

  get activePointers(): number {
    let count = 0;
    for (let i = 0; i < this.records.length; i++) {
      if ((this.records[i] as PointerRecord).active) count++;
    }
    return count;
  }

  getPointerRole(pointerId: number): PointerRole | null {
    const record = this.findRecord(pointerId);
    return record === null ? null : record.role;
  }

  setViewport(width: number, height: number): void {
    if (!isFiniteNumber(width) || !isFiniteNumber(height) || width <= 0 || height <= 0) return;
    this.centerX = width * 0.5;
    this.centerY = height * 0.5;
  }

  /** Смена режима на лету очищает активные указатели и визуальные состояния. */
  setMode(mode: ControlMode): void {
    if (!isControlMode(mode)) return;
    if (mode === this.modeValue) return;
    this.modeValue = mode;
    this.resetPointers();
  }

  /** Сброс всех указателей (blur окна, пауза, смена оверлея). */
  blur(): void {
    this.resetPointers();
  }

  pointerDown(input: PointerInput): void {
    if (
      !isFiniteNumber(input.pointerId) ||
      !isFiniteNumber(input.x) ||
      !isFiniteNumber(input.y) ||
      !isPointerTarget(input.target)
    ) {
      return;
    }
    const existing = this.findRecord(input.pointerId);
    if (existing !== null) {
      this.releaseRecord(existing);
    }

    if (input.target === 'ui') {
      this.register(input, 'ui', 'ui');
      return;
    }
    if (input.target === 'boost') {
      this.register(input, 'boost', 'boost');
      return;
    }

    // Поле: мышь остаётся за BasicInput (ПК), касания/перо — за маршрутизатором.
    if (!isTouchLike(input.pointerType)) return;

    const steer = this.findRole('steer');
    if (steer !== null) {
      // Второй палец на игровом поле во время активного управления — буст.
      this.detectDoubleTap(input.x, input.y, false);
      this.register(input, 'boost', 'boost');
      return;
    }

    const record = this.register(input, 'steer', 'field');
    if (record === null) return;

    if (this.modeValue === 'joystick') {
      this.joystickState.active = true;
      this.joystickState.originX = input.x;
      this.joystickState.originY = input.y;
      this.joystickState.knobX = input.x;
      this.joystickState.knobY = input.y;
      this.joystickState.strength = 0;
      this.steeringValue = false;
    } else {
      this.updateFollowCourse(input.x, input.y, true);
    }
    this.detectDoubleTap(input.x, input.y, true);
  }

  pointerMove(input: PointerMoveInput): void {
    if (!isFiniteNumber(input.pointerId) || !isFiniteNumber(input.x) || !isFiniteNumber(input.y)) {
      return;
    }
    const record = this.findRecord(input.pointerId);
    if (record === null) return;
    record.x = input.x;
    record.y = input.y;
    if (record.role !== 'steer') return;

    if (this.modeValue === 'joystick') {
      const dx = input.x - this.joystickState.originX;
      const dy = input.y - this.joystickState.originY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > JOYSTICK_DEAD_ZONE) {
        const angle = Math.atan2(dy, dx);
        this.steerAngle = angle;
        this.steeringValue = true;
        this.joystickState.angle = angle;
        this.joystickState.strength = Math.min(1, dist / JOYSTICK_RADIUS);
      } else {
        this.steeringValue = false;
        this.joystickState.strength = 0;
      }
      if (dist > 0) {
        const clamped = Math.min(dist, JOYSTICK_RADIUS) / dist;
        this.joystickState.knobX = this.joystickState.originX + dx * clamped;
        this.joystickState.knobY = this.joystickState.originY + dy * clamped;
      } else {
        this.joystickState.knobX = this.joystickState.originX;
        this.joystickState.knobY = this.joystickState.originY;
      }
      return;
    }

    this.updateFollowCourse(input.x, input.y, true);
  }

  pointerUp(pointerId: number): void {
    this.releaseById(pointerId);
  }

  pointerCancel(pointerId: number): void {
    this.releaseById(pointerId);
  }

  lostPointerCapture(pointerId: number): void {
    this.releaseById(pointerId);
  }

  /** Продвижение таймеров индикатора и краткого буста. */
  update(dt: number): void {
    if (!isFiniteNumber(dt) || dt <= 0) return;
    this.clock += dt;
    if (this.indicatorTimer > 0) {
      this.indicatorTimer = Math.max(0, this.indicatorTimer - dt);
      this.syncFollowIndicator();
    }
    if (this.doubleTapTimer > 0) {
      this.doubleTapTimer = Math.max(0, this.doubleTapTimer - dt);
    }
  }

  /** Курс с учётом fallback (текущий угол змеи), без аллокаций. */
  resolveAngle(fallback: number): number {
    if (this.modeValue === 'joystick') {
      if (this.steeringValue) return this.steerAngle;
      return fallback;
    }
    return this.hasFollowCourse ? this.followCourseAngle : fallback;
  }

  private findRecord(pointerId: number): PointerRecord | null {
    for (let i = 0; i < this.records.length; i++) {
      const record = this.records[i] as PointerRecord;
      if (record.active && record.id === pointerId) return record;
    }
    return null;
  }

  private findRole(role: PointerRole): PointerRecord | null {
    for (let i = 0; i < this.records.length; i++) {
      const record = this.records[i] as PointerRecord;
      if (record.active && record.role === role) return record;
    }
    return null;
  }

  private register(
    input: PointerInput,
    role: PointerRole,
    target: PointerTarget,
  ): PointerRecord | null {
    for (let i = 0; i < this.records.length; i++) {
      const record = this.records[i] as PointerRecord;
      if (record.active) continue;
      record.active = true;
      record.id = input.pointerId;
      record.role = role;
      record.target = target;
      record.pointerType = input.pointerType;
      record.x = input.x;
      record.y = input.y;
      return record;
    }
    return null;
  }

  private releaseById(pointerId: number): void {
    if (!isFiniteNumber(pointerId)) return;
    const record = this.findRecord(pointerId);
    if (record === null) return;
    this.releaseRecord(record);
  }

  private releaseRecord(record: PointerRecord): void {
    if (!record.active) return;
    const role = record.role;
    record.active = false;
    record.id = -1;
    record.role = 'ui';
    record.target = 'ui';
    if (role !== 'steer') return;
    if (this.modeValue === 'joystick') {
      this.steeringValue = false;
      this.joystickState.active = false;
      this.joystickState.strength = 0;
    }
    // follow: заданный курс сохраняется после отпускания указателя.
  }

  private resetPointers(): void {
    for (let i = 0; i < this.records.length; i++) {
      const record = this.records[i] as PointerRecord;
      record.active = false;
      record.id = -1;
      record.role = 'ui';
      record.target = 'ui';
    }
    this.steeringValue = false;
    this.joystickState.active = false;
    this.joystickState.strength = 0;
    this.joystickState.knobX = this.joystickState.originX;
    this.joystickState.knobY = this.joystickState.originY;
    this.hasFollowCourse = false;
    this.followCourseAngle = 0;
    this.steerAngle = 0;
    this.indicatorTimer = 0;
    this.syncFollowIndicator();
    this.doubleTapTimer = 0;
    this.hasLastTap = false;
  }

  private updateFollowCourse(x: number, y: number, refreshIndicator: boolean): void {
    const dx = x - this.centerX;
    const dy = y - this.centerY;
    if (dx * dx + dy * dy > FOLLOW_DEAD_ZONE * FOLLOW_DEAD_ZONE) {
      this.followCourseAngle = Math.atan2(dy, dx);
      this.steerAngle = this.followCourseAngle;
      this.hasFollowCourse = true;
    }
    if (refreshIndicator) {
      this.indicatorTimer = FOLLOW_TAP_INDICATOR_SECONDS;
      this.followState.x = x;
      this.followState.y = y;
      this.followState.angle = this.followCourseAngle;
      this.syncFollowIndicator();
    }
  }

  private syncFollowIndicator(): void {
    this.followState.active = this.indicatorTimer > 0;
    this.followState.remaining = this.indicatorTimer;
    this.followState.progress =
      this.indicatorTimer > 0 ? this.indicatorTimer / FOLLOW_TAP_INDICATOR_SECONDS : 0;
  }

  private detectDoubleTap(x: number, y: number, allow: boolean): void {
    if (!allow) {
      this.hasLastTap = false;
      return;
    }
    const dx = x - this.lastTapX;
    const dy = y - this.lastTapY;
    const close = dx * dx + dy * dy <= DOUBLE_TAP_DISTANCE * DOUBLE_TAP_DISTANCE;
    const inTime = this.hasLastTap && this.clock - this.lastTapTime <= DOUBLE_TAP_WINDOW;
    if (inTime && close) {
      this.doubleTapTimer = DOUBLE_TAP_BOOST_SECONDS;
      this.hasLastTap = false;
      return;
    }
    this.hasLastTap = true;
    this.lastTapTime = this.clock;
    this.lastTapX = x;
    this.lastTapY = y;
  }
}
