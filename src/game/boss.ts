/**
 * Boss — каркас боссов кампании (этап 3Б-1): змея-босс на Snake, броня,
 * фазы, кулдауны урона, отскок, телепорт и снимок состояния для UI.
 *
 * Модуль не использует DOM, таймеры и Math.random: вся случайность приходит
 * через BossContext.rng. tick/move/bounceBack/teleportTo не выполняют аллокаций.
 * Кампания, уровни, сирена и жизни реализованы на этапе 3Б-2 в campaign.ts;
 * resetForSpawn переиспользует предсозданного босса на новом уровне.
 */
import { Snake } from '../core/snake';
import type { SnakeConfig } from '../core/snake';
import type { Arena } from '../core/arena';
import type { Rng } from '../core/rng';
import type { Actor } from './actor';
import type { LootPool } from './loot';

export type BossKind =
  | 'iron-ram'
  | 'toxic-hydra'
  | 'swarm-queen'
  | 'mirage-phantom'
  | 'ice-emperor'
  | 'neon-titan';

export type BossAttackKind =
  | 'idle'
  | 'telegraph'
  | 'charge'
  | 'recover'
  | 'puddle'
  | 'swarm'
  | 'jump'
  | 'projectile'
  | 'salute';

export type BossDamageSource = 'contact' | 'mine';

/** Боссы используют id >= 100, чтобы не пересекаться с акторами 0..N. */
export const BOSS_ID_BASE = 100;
export const BOSS_MIN_ARMOR = 3;
export const BOSS_MAX_ARMOR = 5;
export const BOSS_MIN_THICKNESS = 46;
export const BOSS_MAX_THICKNESS = 64;
export const BOSS_MIN_SPEED = 120;
export const BOSS_MAX_SPEED = 190;
export const BOSS_MIN_TURN_RATE = 1.6;
export const BOSS_MAX_TURN_RATE = 2.8;

/** Глобальный кулдаун контакта «голова босса — тело игрока», секунды. */
export const BOSS_CONTACT_COOLDOWN = 2;
/** Отдельный кулдаун урона боссу от энерго-мин, секунды. */
export const BOSS_MINE_COOLDOWN = 1;
/** Отскок босса назад по истории после снятия брони, px. */
export const BOSS_CONTACT_BOUNCE = 60;
/** Награда за снятое бронеделение: 12 кристаллов и 8 монет в точке удара. */
export const BOSS_CONTACT_CRYSTALS = 12;
export const BOSS_CONTACT_COINS = 8;
export const BOSS_CONTACT_CRYSTAL_MASS = 2;
/** Взрыв при defeat: суммарная масса кристаллов 120 и 40 монет. */
export const BOSS_EXPLOSION_MASS = 120;
export const BOSS_EXPLOSION_COINS = 40;
export const BOSS_EXPLOSION_CRYSTAL_MASS = 4;
/** Неуязвимость и визуальный шлейф после фазового скачка фантома, секунды. */
export const BOSS_AFTERIMAGE_DURATION = 0.4;
/** Оглушение после снятия брони: контактный урон босса отключён, секунды. */
export const BOSS_STUN_DURATION = 1.8;
/** Задержка перехода к победе после снятия последней брони (серия взрывов). */
export const BOSS_DEFEAT_DURATION = 1.2;
/** Число взрывов вдоль тела босса за финальную серию. */
export const BOSS_DEFEAT_BURSTS = 8;
export const BOSS_DEFEAT_INTERVAL = BOSS_DEFEAT_DURATION / BOSS_DEFEAT_BURSTS;

const PHASE_SECOND_THRESHOLD = 2 / 3;
const PHASE_THIRD_THRESHOLD = 1 / 3;
const COOLDOWN_EPSILON = 1e-9;

/** Снимок состояния босса для UI. Объект переиспользуется. */
export interface BossState {
  active: boolean;
  id: number;
  kind: BossKind | '';
  armor: number;
  maxArmor: number;
  phase: number;
  attack: BossAttackKind;
  telegraph: number;
  x: number;
  y: number;
  angle: number;
  defeated: boolean;
  /** Остаток оглушения после снятия брони, секунды. */
  stun: number;
  /** Остаток финальной серии взрывов (0 — серия не идёт). */
  defeatTimer: number;
}

/** Пустой снимок до появления босса; создаётся один раз при инициализации. */
export function createBossState(): BossState {
  return {
    active: false,
    id: -1,
    kind: '',
    armor: 0,
    maxArmor: 0,
    phase: 0,
    attack: 'idle',
    telegraph: 0,
    x: 0,
    y: 0,
    angle: 0,
    defeated: false,
    stun: 0,
    defeatTimer: 0,
  };
}

/**
 * Хост эффектов атаки: лужи, змеёныши и ледяные снаряды. Реализуется
 * BossEffects в bosses.ts; каркас Boss о пулах ничего не знает.
 */
export interface BossEffectHost {
  readonly youngCount: number;
  spawnPuddle(x: number, y: number, time: number): boolean;
  spawnYoung(x: number, y: number, angle: number, time: number): boolean;
  spawnProjectile(x: number, y: number, angle: number): boolean;
}

/** Контекст атаки: арена, Rng, игрок, лут и пулы эффектов. */
export interface BossContext {
  readonly arena: Arena;
  readonly rng: Rng;
  readonly player: Actor;
  readonly loot: LootPool;
  readonly effects: BossEffectHost;
  time: number;
}

/** Конечный автомат атаки конкретного босса; update не аллоцирует. */
export interface BossBehavior {
  readonly kind: BossKind;
  /** Основной таймер текущего состояния/стадии, секунды (для stateHash). */
  readonly behaviorTimer: number;
  /** Числовой код стадии/состояния (для stateHash); 0 — одна стадия. */
  readonly behaviorStage: number;
  /** Дополнительный таймер под-атаки (Титан), иначе 0. */
  readonly behaviorSubTimer: number;
  /** Код под-состояния (Титан: 0 телеграф, 1 рывок, 2 торможение), иначе 0. */
  readonly behaviorSubStage: number;
  /** Внутренний зафиксированный угол прицела поведения (для stateHash). */
  readonly behaviorAimAngle: number;
  /** Флаг «угол прицела зафиксирован» (Титан; у остальных false). */
  readonly behaviorAimSet: boolean;
  /** Флаг одноразового выброса стадии (Титан; у остальных false). */
  readonly behaviorStageBurstDone: boolean;
  reset(boss: Boss): void;
  update(boss: Boss, ctx: BossContext, dt: number): void;
}

/** Детерминированное определение босса и фабрика его автомата атаки. */
export interface BossDefinition {
  kind: BossKind;
  title: string;
  maxArmor: number;
  thickness: number;
  speed: number;
  turnRate: number;
  startLength: number;
  /** Множители скорости по фазам 1..3 (индекс phase - 1). */
  phaseSpeed: readonly number[];
  /** Множители интервалов атак по фазам 1..3 (меньше — агрессивнее). */
  phaseCooldown: readonly number[];
  createBehavior(): BossBehavior;
}

export class Boss {
  readonly definition: BossDefinition;
  readonly snake: Snake;
  readonly maxArmor: number;
  readonly baseSpeed: number;
  readonly behavior: BossBehavior;

  armor: number;
  phase = 1;
  alive = true;
  defeated = false;
  attackKind: BossAttackKind = 'idle';
  /** Прогресс телеграфа 0..1 (таран и рывок Титана), иначе 0. */
  telegraph = 0;
  /** Зафиксированное направление телеграфа/рывка. */
  aimAngle = 0;
  spawnedAt = 0;

  contactCooldown = 0;
  mineCooldown = 0;
  invulnUntil = 0;
  afterimageTimer = 0;
  /** Оглушение: пока > 0, контактный урон головой/телом отключён. */
  stun = 0;
  /** Остаток 1.2-сек финальной серии взрывов после снятия последней брони. */
  defeatTimer = 0;
  defeatElapsed = 0;
  /** Сколько взрывов серии уже сработало (0..BOSS_DEFEAT_BURSTS). */
  defeatBursts = 0;
  /** Предрассчитанные точки взрывов вдоль тела на момент поражения. */
  readonly defeatX = new Float32Array(BOSS_DEFEAT_BURSTS);
  readonly defeatY = new Float32Array(BOSS_DEFEAT_BURSTS);
  readonly defeatDistance = new Float32Array(BOSS_DEFEAT_BURSTS);

  victoryBurst = false;
  salute = false;

  private readonly resetConfig: SnakeConfig;
  private readonly point: { x: number; y: number };
  private readonly stateValue: BossState;

  constructor(
    definition: BossDefinition,
    id: number,
    x: number,
    y: number,
    angle: number,
    spawnedAt = 0,
  ) {
    if (!Number.isInteger(id) || id < BOSS_ID_BASE) {
      throw new RangeError(`Boss: id должен быть целым >= ${BOSS_ID_BASE}, получено ${id}`);
    }
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(angle)) {
      throw new RangeError(
        `Boss: координаты и угол должны быть конечными, получено (${x}, ${y}, ${angle})`,
      );
    }
    if (
      !Number.isInteger(definition.maxArmor) ||
      definition.maxArmor < BOSS_MIN_ARMOR ||
      definition.maxArmor > BOSS_MAX_ARMOR
    ) {
      throw new RangeError(`Boss: maxArmor должен быть целым в [3, 5], получено ${definition.maxArmor}`);
    }
    if (definition.thickness < BOSS_MIN_THICKNESS || definition.thickness > BOSS_MAX_THICKNESS) {
      throw new RangeError(
        `Boss: thickness должен быть в [46, 64], получено ${definition.thickness}`,
      );
    }
    if (definition.speed < BOSS_MIN_SPEED || definition.speed > BOSS_MAX_SPEED) {
      throw new RangeError(`Boss: speed должен быть в [120, 190], получено ${definition.speed}`);
    }
    if (definition.turnRate < BOSS_MIN_TURN_RATE || definition.turnRate > BOSS_MAX_TURN_RATE) {
      throw new RangeError(
        `Boss: turnRate должен быть в [1.6, 2.8], получено ${definition.turnRate}`,
      );
    }

    this.definition = definition;
    this.maxArmor = definition.maxArmor;
    this.armor = definition.maxArmor;
    this.baseSpeed = definition.speed;
    this.spawnedAt = Number.isFinite(spawnedAt) && spawnedAt > 0 ? spawnedAt : 0;
    this.snake = new Snake(id, {
      x,
      y,
      angle,
      speed: definition.speed,
      turnRate: definition.turnRate,
      thickness: definition.thickness,
      startLength: definition.startLength,
    });
    this.resetConfig = {
      x: 0,
      y: 0,
      angle: 0,
      speed: definition.speed,
      turnRate: definition.turnRate,
      thickness: definition.thickness,
      startLength: definition.startLength,
    };
    this.point = { x: 0, y: 0 };
    this.stateValue = createBossState();
    this.behavior = definition.createBehavior();
    this.behavior.reset(this);
  }

  get id(): number {
    return this.snake.id;
  }

  /**
   * Повторная инициализация предсозданного босса для нового уровня кампании:
   * броня, фаза, таймеры, поведение и тело возвращаются к стартовым значениям.
   * Рендер/анимации сбрасываются, объект и буферы Snake переиспользуются.
   */
  resetForSpawn(x: number, y: number, angle: number, spawnedAt = 0): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(angle)) {
      throw new RangeError(
        `Boss.resetForSpawn: координаты и угол должны быть конечными, получено (${x}, ${y}, ${angle})`,
      );
    }
    this.armor = this.maxArmor;
    this.phase = 1;
    this.alive = true;
    this.defeated = false;
    this.attackKind = 'idle';
    this.telegraph = 0;
    this.aimAngle = 0;
    this.spawnedAt = Number.isFinite(spawnedAt) && spawnedAt > 0 ? spawnedAt : 0;
    this.contactCooldown = 0;
    this.mineCooldown = 0;
    this.invulnUntil = 0;
    this.afterimageTimer = 0;
    this.stun = 0;
    this.defeatTimer = 0;
    this.defeatElapsed = 0;
    this.defeatBursts = 0;
    this.defeatX.fill(0);
    this.defeatY.fill(0);
    this.defeatDistance.fill(0);
    this.victoryBurst = false;
    this.salute = false;

    const config = this.resetConfig;
    config.x = x;
    config.y = y;
    config.angle = angle;
    config.speed = this.definition.speed;
    config.turnRate = this.definition.turnRate;
    config.thickness = this.definition.thickness;
    config.startLength = this.definition.startLength;
    this.snake.reset(config);
    this.behavior.reset(this);
  }

  get kind(): BossKind {
    return this.definition.kind;
  }

  get x(): number {
    return this.snake.x;
  }

  get y(): number {
    return this.snake.y;
  }

  get angle(): number {
    return this.snake.angle;
  }

  get headRadius(): number {
    return this.snake.headRadius;
  }

  /** Визуальный флаг фазового скачка (0.4 с после прыжка). */
  get afterimage(): boolean {
    return this.afterimageTimer > 0;
  }

  /** Внутренний таймер поведения (аддитивный геттер для stateHash). */
  get behaviorTimer(): number {
    return this.behavior.behaviorTimer;
  }

  /** Числовой код стадии/состояния поведения (для stateHash). */
  get behaviorStage(): number {
    return this.behavior.behaviorStage;
  }

  /** Дополнительный таймер под-атаки поведения (для stateHash). */
  get behaviorSubTimer(): number {
    return this.behavior.behaviorSubTimer;
  }

  /** Код под-состояния поведения (для stateHash). */
  get behaviorSubStage(): number {
    return this.behavior.behaviorSubStage;
  }

  /** Внутренний угол прицела поведения (для stateHash). */
  get behaviorAimAngle(): number {
    return this.behavior.behaviorAimAngle;
  }

  /** Зафиксирован ли внутренний угол прицела (Титан, для stateHash). */
  get behaviorAimSet(): boolean {
    return this.behavior.behaviorAimSet;
  }

  /** Одноразовый выброс стадии уже выполнен (Титан, для stateHash). */
  get behaviorStageBurstDone(): boolean {
    return this.behavior.behaviorStageBurstDone;
  }

  get phaseSpeedMultiplier(): number {
    return this.definition.phaseSpeed[this.phase - 1] ?? 1;
  }

  get phaseCooldownMultiplier(): number {
    return this.definition.phaseCooldown[this.phase - 1] ?? 1;
  }

  /** Снимок для UI; объект переиспользуется. */
  get state(): BossState {
    const value = this.stateValue;
    value.active = this.alive && !this.defeated;
    value.id = this.snake.id;
    value.kind = this.definition.kind;
    value.armor = this.armor;
    value.maxArmor = this.maxArmor;
    value.phase = this.phase;
    value.attack = this.attackKind;
    value.telegraph = this.telegraph;
    value.x = this.snake.x;
    value.y = this.snake.y;
    value.angle = this.snake.angle;
    value.defeated = this.defeated;
    value.stun = this.stun;
    value.defeatTimer = this.defeatTimer;
    return value;
  }

  /** Таймеры брони, неуязвимости и шлейфа. Вызывается один раз за шаг. */
  tick(dt: number, time: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.contactCooldown > 0) {
      this.contactCooldown = this.contactCooldown > dt ? this.contactCooldown - dt : 0;
    }
    if (this.mineCooldown > 0) {
      this.mineCooldown = this.mineCooldown > dt ? this.mineCooldown - dt : 0;
    }
    if (this.afterimageTimer > 0) {
      this.afterimageTimer = this.afterimageTimer > dt ? this.afterimageTimer - dt : 0;
    }
    if (this.stun > 0) {
      this.stun = this.stun > dt ? this.stun - dt : 0;
    }
    if (this.defeatTimer > 0) {
      this.defeatTimer = this.defeatTimer > dt ? this.defeatTimer - dt : 0;
      if (this.defeatTimer <= COOLDOWN_EPSILON) this.defeatTimer = 0;
      this.defeatElapsed = BOSS_DEFEAT_DURATION - this.defeatTimer;
      while (this.defeatBursts < BOSS_DEFEAT_BURSTS) {
        const nextAt = this.defeatBursts * BOSS_DEFEAT_INTERVAL;
        if (this.defeatElapsed + COOLDOWN_EPSILON >= nextAt) this.defeatBursts++;
        else break;
      }
      if (this.defeatTimer <= 0) {
        this.defeatTimer = 0;
        this.defeatElapsed = BOSS_DEFEAT_DURATION;
        this.defeatBursts = BOSS_DEFEAT_BURSTS;
      }
    }
    if (time < this.invulnUntil - COOLDOWN_EPSILON) return;
    this.invulnUntil = 0;
  }

  isVulnerable(time: number): boolean {
    return this.alive && !this.defeated && time >= this.invulnUntil - COOLDOWN_EPSILON;
  }

  /**
   * Снимает бронеделение с учётом кулдауна источника.
   * Возвращает true, только если броня реально уменьшилась.
   */
  hitArmor(time: number, source: BossDamageSource): boolean {
    if (!this.isVulnerable(time)) return false;
    if (source === 'contact') {
      if (this.contactCooldown > COOLDOWN_EPSILON) return false;
      this.contactCooldown = BOSS_CONTACT_COOLDOWN;
    } else {
      if (this.mineCooldown > COOLDOWN_EPSILON) return false;
      this.mineCooldown = BOSS_MINE_COOLDOWN;
    }
    this.armor = this.armor > 0 ? this.armor - 1 : 0;
    this.updatePhase();
    if (this.armor === 0) {
      this.defeated = true;
      this.alive = false;
      this.victoryBurst = true;
      this.attackKind = 'salute';
      this.stun = 0;
      this.beginDefeatSequence();
      if (this.definition.kind === 'neon-titan') this.salute = true;
    } else {
      // Снятие брони оглушает босса: контактный урон отключён, игрок собирает лут.
      this.stun = BOSS_STUN_DURATION;
    }
    return true;
  }

  /** Шаг движения с учётом фазового множителя скорости. */
  move(steerAngle: number, dt: number, speedMultiplier = 1): void {
    if (!this.alive || this.defeated) return;
    if (!Number.isFinite(dt) || dt <= 0) return;
    const multiplier = Number.isFinite(speedMultiplier) && speedMultiplier > 0 ? speedMultiplier : 1;
    this.snake.speed = this.baseSpeed * this.phaseSpeedMultiplier * multiplier;
    this.snake.turnRate = this.definition.turnRate;
    this.snake.steerTo(steerAngle);
    this.snake.update(dt);
  }

  /** Удерживает голову босса внутри арены; при выходе пересобирает тело. */
  clampInside(arena: Arena): void {
    const margin = this.snake.headRadius + 2;
    if (arena.isInside(this.snake.x, this.snake.y, margin)) return;
    arena.clampInto(this.snake.x, this.snake.y, margin, this.point);
    this.resetAt(this.point.x, this.point.y, this.snake.angle);
  }

  /** Отскок на distance px назад по истории; скорость/длина сохраняются. */
  bounceBack(distance = BOSS_CONTACT_BOUNCE): void {
    if (!Number.isFinite(distance) || distance <= 0) return;
    const snake = this.snake;
    if (!snake.getBodyPointAtDistance(distance, this.point)) {
      this.point.x = snake.x - Math.cos(snake.angle) * distance;
      this.point.y = snake.y - Math.sin(snake.angle) * distance;
    }
    this.resetAt(this.point.x, this.point.y, snake.angle);
  }

  /** Телепорт (фазовый скачок) с пересборкой тела по истории. */
  teleportTo(x: number, y: number, angle: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(angle)) return;
    this.resetAt(x, y, angle);
  }

  /** Шлейф после скачка и 0.4 с неуязвимости к урону. */
  markAfterimage(time: number, duration = BOSS_AFTERIMAGE_DURATION): void {
    if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0) return;
    this.afterimageTimer = duration;
    const until = time + duration;
    if (until > this.invulnUntil) this.invulnUntil = until;
  }

  /** Фиксирует точки серии взрывов вдоль тела на момент поражения. */
  private beginDefeatSequence(): void {
    this.defeatTimer = BOSS_DEFEAT_DURATION;
    this.defeatElapsed = 0;
    // Первый взрыв — в момент снятия последней брони, далее каждые 0.15 с.
    this.defeatBursts = 1;
    const snake = this.snake;
    const length = snake.length;
    const count = BOSS_DEFEAT_BURSTS;
    for (let i = 0; i < count; i++) {
      const distance = count > 1 ? (length * i) / (count - 1) : 0;
      this.defeatDistance[i] = distance;
      if (snake.getBodyPointAtDistance(distance, this.point)) {
        this.defeatX[i] = this.point.x;
        this.defeatY[i] = this.point.y;
      } else {
        this.defeatX[i] = snake.x - Math.cos(snake.angle) * distance;
        this.defeatY[i] = snake.y - Math.sin(snake.angle) * distance;
      }
    }
  }

  private updatePhase(): void {
    const ratio = this.maxArmor > 0 ? this.armor / this.maxArmor : 0;
    let phase = 1;
    if (ratio <= PHASE_SECOND_THRESHOLD + COOLDOWN_EPSILON) phase = 2;
    if (ratio <= PHASE_THIRD_THRESHOLD + COOLDOWN_EPSILON) phase = 3;
    this.phase = phase;
  }

  private resetAt(x: number, y: number, angle: number): void {
    const config = this.resetConfig;
    config.x = x;
    config.y = y;
    config.angle = angle;
    config.speed = this.snake.speed;
    config.turnRate = this.snake.turnRate;
    config.thickness = this.snake.thickness;
    config.startLength = this.snake.length;
    this.snake.reset(config);
  }
}

/** Числовой код вида босса для stateHash. */
export function bossKindCode(kind: BossKind): number {
  switch (kind) {
    case 'iron-ram':
      return 1;
    case 'toxic-hydra':
      return 2;
    case 'swarm-queen':
      return 3;
    case 'mirage-phantom':
      return 4;
    case 'ice-emperor':
      return 5;
    case 'neon-titan':
      return 6;
  }
}

/** Числовой код атаки для stateHash. */
export function bossAttackCode(attack: BossAttackKind): number {
  switch (attack) {
    case 'idle':
      return 0;
    case 'telegraph':
      return 1;
    case 'charge':
      return 2;
    case 'recover':
      return 3;
    case 'puddle':
      return 4;
    case 'swarm':
      return 5;
    case 'jump':
      return 6;
    case 'projectile':
      return 7;
    case 'salute':
      return 8;
  }
}
