/**
 * Шесть боссов этапа 3Б-1 и их атаки: конечные автоматы с таймерами,
 * пулы лужи/змеёнышей/снарядов фиксированной длины и детерминированный Rng.
 *
 * update()/spawn()/update() пулов не выполняют аллокаций: объекты созданы в
 * конструкторах, конфиги Snake переиспользуются. Случайность — только ctx.rng.
 */
import { Pool } from '../core/pool';
import type { Poolable } from '../core/pool';
import { squaredDistanceToSegment } from '../core/collision';
import { Snake } from '../core/snake';
import type { SnakeConfig } from '../core/snake';
import type { Arena } from '../core/arena';
import type { Rng } from '../core/rng';
import type { BodyGrid } from '../core/body-grid';
import type { Actor } from './actor';
import type { LootPool } from './loot';
import { crystalRadius } from './loot';
import { Boss, BOSS_ID_BASE } from './boss';
import type {
  BossBehavior,
  BossContext,
  BossDefinition,
  BossEffectHost,
  BossKind,
} from './boss';

export const BOSS_COUNT = 6;

/* --- Таран --- */
export const IRON_RAM_TELEGRAPH = 1.2;
export const IRON_RAM_DASH_DURATION = 1.6;
export const IRON_RAM_DASH_MULTIPLIER = 3;
export const IRON_RAM_COOLDOWN = 3;

/* --- Гидра --- */
export const HYDRA_PUDDLE_INTERVAL = 1.2;
export const PUDDLE_CAPACITY = 6;
export const PUDDLE_RADIUS = 70;
export const PUDDLE_LIFETIME = 8;
export const PUDDLE_SLOW_FACTOR = 0.7;

/* --- Королева роя --- */
export const QUEEN_SPAWN_INTERVAL = 4;
export const YOUNG_CAPACITY = 4;
export const YOUNG_ID_BASE = 200;
export const YOUNG_THICKNESS = 12;
export const YOUNG_SPEED = 200;
export const YOUNG_TURN_RATE = 3.2;
export const YOUNG_LENGTH = 120;
export const YOUNG_LIFETIME = 12;
export const YOUNG_DROP_CRYSTALS = 2;
export const YOUNG_DROP_COINS = 1;

/* --- Мираж-фантом --- */
export const PHANTOM_JUMP_INTERVAL = 5;
export const PHANTOM_JUMP_DISTANCE = 400;

/* --- Ледяной император --- */
export const EMPEROR_FIRE_INTERVAL = 2.5;
export const PROJECTILE_CAPACITY = 12;
export const PROJECTILE_SPEED = 600;
export const PROJECTILE_LIFETIME = 3;
export const PROJECTILE_RADIUS = 10;
export const PROJECTILE_SLOW_DURATION = 3;
export const PROJECTILE_SLOW_FACTOR = 0.5;

/* --- Неоновый титан --- */
export const TITAN_STAGE_DURATION = 6;
export const TITAN_STAGE_COUNT = 4;
export const TITAN_TELEGRAPH = 0.8;
export const TITAN_DASH_DURATION = 1.2;
export const TITAN_DASH_MULTIPLIER = 2.6;
export const TITAN_PUDDLE_INTERVAL = 1;
export const TITAN_YOUNG_INTERVAL = 2;
export const TITAN_JUMP_INTERVAL = 3;
export const TITAN_JUMP_DISTANCE = 400;

/** Ядовитая лужа: радиус 70 px, жизнь 8 с. */
export class Puddle implements Poolable {
  active = false;
  id = 0;
  x = 0;
  y = 0;
  radius = PUDDLE_RADIUS;
  life = 0;
  bornAt = 0;

  reset(): void {
    this.x = 0;
    this.y = 0;
    this.radius = PUDDLE_RADIUS;
    this.life = 0;
    this.bornAt = 0;
  }
}

/** Пул луж: не более 6 одновременно, новые не перекрывают активные. */
export class PuddlePool {
  readonly pool: Pool<Puddle>;
  readonly capacity = PUDDLE_CAPACITY;

  constructor() {
    this.pool = new Pool<Puddle>(
      PUDDLE_CAPACITY,
      (index) => {
        const puddle = new Puddle();
        puddle.id = index;
        return puddle;
      },
      (puddle) => puddle.reset(),
    );
  }

  get count(): number {
    return this.pool.activeCount;
  }

  getAt(index: number): Puddle {
    return this.pool.getAt(index);
  }

  /**
   * Оставляет лужу в точке (x, y). Перекрывающаяся лужа не создаётся,
   * чтобы не было спама на месте; при заполнении пула возвращает false.
   */
  spawn(x: number, y: number, time: number): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (this.pool.activeCount >= PUDDLE_CAPACITY) return false;
    const minDistanceSq = PUDDLE_RADIUS * PUDDLE_RADIUS * 4;
    for (let i = 0; i < this.pool.capacity; i++) {
      const other = this.pool.getAt(i);
      if (!other.active) continue;
      const dx = other.x - x;
      const dy = other.y - y;
      if (dx * dx + dy * dy < minDistanceSq) return false;
    }
    const puddle = this.pool.acquire();
    if (puddle === null) return false;
    puddle.x = x;
    puddle.y = y;
    puddle.radius = PUDDLE_RADIUS;
    puddle.life = PUDDLE_LIFETIME;
    puddle.bornAt = Number.isFinite(time) ? time : 0;
    return true;
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (let i = 0; i < this.pool.capacity; i++) {
      const puddle = this.pool.getAt(i);
      if (!puddle.active) continue;
      puddle.life -= dt;
      if (puddle.life <= 0) {
        puddle.life = 0;
        this.pool.release(puddle);
      }
    }
  }

  /** true, если точка внутри активной лужи (граница включительно). */
  contains(x: number, y: number): boolean {
    for (let i = 0; i < this.pool.capacity; i++) {
      const puddle = this.pool.getAt(i);
      if (!puddle.active) continue;
      const dx = x - puddle.x;
      const dy = y - puddle.y;
      if (dx * dx + dy * dy <= puddle.radius * puddle.radius) return true;
    }
    return false;
  }

  clear(): void {
    this.pool.releaseAll();
  }
}

/** Змеёныш Королевы Роя: тонкая быстрая змея, живёт до 12 с или до смерти. */
export class YoungSnake implements Poolable {
  active = false;
  id = 0;
  readonly snake: Snake;
  life = 0;
  bornAt = 0;
  private readonly config: SnakeConfig;

  constructor(id: number) {
    this.id = id;
    this.config = {
      x: 0,
      y: 0,
      angle: 0,
      speed: YOUNG_SPEED,
      turnRate: YOUNG_TURN_RATE,
      thickness: YOUNG_THICKNESS,
      startLength: YOUNG_LENGTH,
      maxPathPoints: 512,
    };
    this.snake = new Snake(id, this.config);
  }

  reset(): void {
    this.life = 0;
    this.bornAt = 0;
  }

  spawn(x: number, y: number, angle: number, time: number): void {
    const config = this.config;
    config.x = x;
    config.y = y;
    config.angle = angle;
    this.snake.reset(config);
    this.life = YOUNG_LIFETIME;
    this.bornAt = time;
  }
}

/** Пул змеёнышей (≤4): преследование игрока, смерть с мелким дропом. */
export class YoungSnakePool {
  readonly pool: Pool<YoungSnake>;
  readonly capacity = YOUNG_CAPACITY;
  private readonly point: { x: number; y: number };

  constructor() {
    this.pool = new Pool<YoungSnake>(
      YOUNG_CAPACITY,
      (index) => new YoungSnake(YOUNG_ID_BASE + index),
      (young) => young.reset(),
    );
    this.point = { x: 0, y: 0 };
  }

  get count(): number {
    return this.pool.activeCount;
  }

  getAt(index: number): YoungSnake {
    return this.pool.getAt(index);
  }

  spawn(x: number, y: number, angle: number, time: number): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(angle)) return false;
    if (this.pool.activeCount >= YOUNG_CAPACITY) return false;
    const young = this.pool.acquire();
    if (young === null) return false;
    young.spawn(x, y, angle, Number.isFinite(time) ? time : 0);
    return true;
  }

  /**
   * Преследование игрока и таймер жизни. Змеёныш гибнет по истечении 12 с
   * или коснувшись тела игрока; в обоих случаях оставляет мелкий дроп.
   * Без аллокаций.
   */
  update(
    dt: number,
    time: number,
    player: Actor,
    bodies: BodyGrid,
    loot: LootPool,
    arena: Arena,
    rng: Rng,
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (let i = 0; i < this.pool.capacity; i++) {
      const young = this.pool.getAt(i);
      if (!young.active) continue;
      young.life -= dt;
      let dead = young.life <= 0;
      const snake = young.snake;
      if (!dead && player.alive) {
        snake.speed = YOUNG_SPEED;
        snake.turnRate = YOUNG_TURN_RATE;
        snake.steerTo(
          Math.atan2(player.snake.y - snake.y, player.snake.x - snake.x),
        );
        snake.update(dt);
        if (bodies.hitTest(snake.x, snake.y, snake.headRadius, snake.id) === player.snake.id) {
          dead = true;
        }
      } else if (!dead) {
        snake.update(dt);
      }
      if (!dead) continue;
      this.drop(young, loot, arena, rng, time);
      this.pool.release(young);
    }
  }

  clear(): void {
    this.pool.releaseAll();
  }

  /**
   * Убийство змеёныша по индексу пула (перки/спутники): дроп и освобождение
   * слота. Возвращает true, если змеёныш был жив.
   */
  killAt(index: number, loot: LootPool, arena: Arena, rng: Rng, time: number): boolean {
    if (index < 0 || index >= this.pool.capacity) return false;
    const young = this.pool.getAt(index);
    if (!young.active) return false;
    this.drop(young, loot, arena, rng, time);
    this.pool.release(young);
    return true;
  }

  /** Ближайший активный змеёныш в радиусе (индекс пула или -1). */
  nearestIndex(x: number, y: number, radius: number): number {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(radius) || radius <= 0) {
      return -1;
    }
    const maxSq = radius * radius;
    let best = -1;
    let bestSq = maxSq;
    for (let i = 0; i < this.pool.capacity; i++) {
      const young = this.pool.getAt(i);
      if (!young.active) continue;
      const dx = young.snake.x - x;
      const dy = young.snake.y - y;
      const distSq = dx * dx + dy * dy;
      if (distSq <= bestSq && (best === -1 || distSq < bestSq)) {
        best = i;
        bestSq = distSq;
      }
    }
    return best;
  }

  /** Убивает всех змеёнышей, чья голова в радиусе контакта; возвращает число. */
  killOnContact(
    x: number,
    y: number,
    radius: number,
    loot: LootPool,
    arena: Arena,
    rng: Rng,
    time: number,
  ): number {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(radius) || radius <= 0) {
      return 0;
    }
    let killed = 0;
    for (let i = 0; i < this.pool.capacity; i++) {
      const young = this.pool.getAt(i);
      if (!young.active) continue;
      const dx = young.snake.x - x;
      const dy = young.snake.y - y;
      const sum = radius + young.snake.headRadius;
      if (dx * dx + dy * dy > sum * sum) continue;
      this.drop(young, loot, arena, rng, time);
      this.pool.release(young);
      killed++;
    }
    return killed;
  }

  /** Мелкий дроп: 2 кристалла массы 1 и 1 монета вокруг точки смерти. */
  private drop(young: YoungSnake, loot: LootPool, arena: Arena, rng: Rng, time: number): void {
    const x = young.snake.x;
    const y = young.snake.y;
    for (let i = 0; i < YOUNG_DROP_CRYSTALS; i++) {
      const radius = crystalRadius(1);
      arena.clampInto(
        x + rng.range(-18, 18),
        y + rng.range(-18, 18),
        radius + 4,
        this.point,
      );
      loot.spawnCrystal(this.point.x, this.point.y, 1, 10, time);
    }
    for (let i = 0; i < YOUNG_DROP_COINS; i++) {
      arena.clampInto(x + rng.range(-14, 14), y + rng.range(-14, 14), 12, this.point);
      loot.spawnCoin(this.point.x, this.point.y, time);
    }
  }
}

/** Ледяной снаряд: скорость 600, жизнь 3 с, попадание замедляет на 50%/3 с. */
export class IceProjectile implements Poolable {
  active = false;
  id = 0;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  life = 0;
  radius = PROJECTILE_RADIUS;

  reset(): void {
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.life = 0;
    this.radius = PROJECTILE_RADIUS;
  }
}

/** Пул снарядов (≤12) с шагом без аллокаций. */
export class ProjectilePool {
  readonly pool: Pool<IceProjectile>;
  readonly capacity = PROJECTILE_CAPACITY;

  constructor() {
    this.pool = new Pool<IceProjectile>(
      PROJECTILE_CAPACITY,
      (index) => {
        const projectile = new IceProjectile();
        projectile.id = index;
        return projectile;
      },
      (projectile) => projectile.reset(),
    );
  }

  get count(): number {
    return this.pool.activeCount;
  }

  getAt(index: number): IceProjectile {
    return this.pool.getAt(index);
  }

  spawn(x: number, y: number, angle: number): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(angle)) return false;
    if (this.pool.activeCount >= PROJECTILE_CAPACITY) return false;
    const projectile = this.pool.acquire();
    if (projectile === null) return false;
    projectile.x = x;
    projectile.y = y;
    projectile.vx = Math.cos(angle) * PROJECTILE_SPEED;
    projectile.vy = Math.sin(angle) * PROJECTILE_SPEED;
    projectile.life = PROJECTILE_LIFETIME;
    projectile.radius = PROJECTILE_RADIUS;
    return true;
  }

  /**
   * Движение снаряда, истечение 3 с и swept-попадание в голову игрока:
   * проверяется отрезок «старая позиция → новая позиция», поэтому снаряд,
   * появившийся внутри радиуса попадания, замедляет игрока на первом шаге.
   * Таймер замедления только продлевается (max), двойного наложения нет.
   */
  update(dt: number, time: number, player: Actor): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (let i = 0; i < this.pool.capacity; i++) {
      const projectile = this.pool.getAt(i);
      if (!projectile.active) continue;
      projectile.life -= dt;
      if (projectile.life <= 0) {
        this.pool.release(projectile);
        continue;
      }
      const startX = projectile.x;
      const startY = projectile.y;
      const endX = startX + projectile.vx * dt;
      const endY = startY + projectile.vy * dt;
      projectile.x = endX;
      projectile.y = endY;
      if (!player.alive) continue;
      const sum = player.snake.headRadius + projectile.radius;
      const hitDistanceSq = squaredDistanceToSegment(
        player.snake.x,
        player.snake.y,
        startX,
        startY,
        endX,
        endY,
      );
      if (hitDistanceSq > sum * sum) continue;
      const until = time + PROJECTILE_SLOW_DURATION;
      if (until > player.slowUntil) player.slowUntil = until;
      this.pool.release(projectile);
    }
  }

  clear(): void {
    this.pool.releaseAll();
  }

  /** Сбивает снаряд по индексу пула (орбитальный щит/спутник). */
  destroyAt(index: number): boolean {
    if (index < 0 || index >= this.pool.capacity) return false;
    const projectile = this.pool.getAt(index);
    if (!projectile.active) return false;
    this.pool.release(projectile);
    return true;
  }

  /** Ближайший активный снаряд в радиусе (индекс пула или -1). */
  nearestIndex(x: number, y: number, radius: number): number {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(radius) || radius <= 0) {
      return -1;
    }
    const maxSq = radius * radius;
    let best = -1;
    let bestSq = maxSq;
    for (let i = 0; i < this.pool.capacity; i++) {
      const projectile = this.pool.getAt(i);
      if (!projectile.active) continue;
      const dx = projectile.x - x;
      const dy = projectile.y - y;
      const distSq = dx * dx + dy * dy;
      if (distSq <= bestSq && (best === -1 || distSq < bestSq)) {
        best = i;
        bestSq = distSq;
      }
    }
    return best;
  }

  /** Сбивает все снаряды в радиусе контакта; возвращает число. */
  destroyOnContact(x: number, y: number, radius: number): number {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(radius) || radius <= 0) {
      return 0;
    }
    let destroyed = 0;
    for (let i = 0; i < this.pool.capacity; i++) {
      const projectile = this.pool.getAt(i);
      if (!projectile.active) continue;
      const dx = projectile.x - x;
      const dy = projectile.y - y;
      const sum = radius + projectile.radius;
      if (dx * dx + dy * dy > sum * sum) continue;
      this.pool.release(projectile);
      destroyed++;
    }
    return destroyed;
  }
}

/** Все эффекты атак боссов: лужи, змеёныши и снаряды. */
export class BossEffects implements BossEffectHost {
  readonly puddles: PuddlePool;
  readonly young: YoungSnakePool;
  readonly projectiles: ProjectilePool;

  constructor() {
    this.puddles = new PuddlePool();
    this.young = new YoungSnakePool();
    this.projectiles = new ProjectilePool();
  }

  get youngCount(): number {
    return this.young.count;
  }

  spawnPuddle(x: number, y: number, time: number): boolean {
    return this.puddles.spawn(x, y, time);
  }

  spawnYoung(x: number, y: number, angle: number, time: number): boolean {
    return this.young.spawn(x, y, angle, time);
  }

  spawnProjectile(x: number, y: number, angle: number): boolean {
    return this.projectiles.spawn(x, y, angle);
  }

  hasPuddleAt(x: number, y: number): boolean {
    return this.puddles.contains(x, y);
  }

  update(
    dt: number,
    time: number,
    player: Actor,
    bodies: BodyGrid,
    loot: LootPool,
    arena: Arena,
    rng: Rng,
  ): void {
    this.updateBeforeBodies(dt, time, player);
    this.updateYoung(dt, time, player, bodies, loot, arena, rng);
  }

  /**
   * Часть эффектов, не зависящая от сетки тел текущего шага: лужи и
   * ледяные снаряды. Вызывается до построения `BodyGrid` (как раньше).
   */
  updateBeforeBodies(dt: number, time: number, player: Actor): void {
    this.puddles.update(dt);
    this.projectiles.update(dt, time, player);
  }

  /**
   * Змеёныши: движение и проверка касания тела игрока. Должен вызываться
   * после `BodyGrid.begin()/addSnake()` текущего шага, чтобы коллизия
   * считалась по актуальным позициям тел, а не по прошлой сетке.
   */
  updateYoung(
    dt: number,
    time: number,
    player: Actor,
    bodies: BodyGrid,
    loot: LootPool,
    arena: Arena,
    rng: Rng,
  ): void {
    this.young.update(dt, time, player, bodies, loot, arena, rng);
  }

  clear(): void {
    this.puddles.clear();
    this.young.clear();
    this.projectiles.clear();
  }

  /** Ближайший змеёныш в радиусе (индекс пула или -1). */
  nearestYoungIndex(x: number, y: number, radius: number): number {
    return this.young.nearestIndex(x, y, radius);
  }

  /** Ближайший ледяной снаряд в радиусе (индекс пула или -1). */
  nearestProjectileIndex(x: number, y: number, radius: number): number {
    return this.projectiles.nearestIndex(x, y, radius);
  }

  killYoungAt(index: number, loot: LootPool, arena: Arena, rng: Rng, time: number): boolean {
    return this.young.killAt(index, loot, arena, rng, time);
  }

  destroyProjectileAt(index: number): boolean {
    return this.projectiles.destroyAt(index);
  }

  youngOnContact(
    x: number,
    y: number,
    radius: number,
    loot: LootPool,
    arena: Arena,
    rng: Rng,
    time: number,
  ): number {
    return this.young.killOnContact(x, y, radius, loot, arena, rng, time);
  }

  projectilesOnContact(x: number, y: number, radius: number): number {
    return this.projectiles.destroyOnContact(x, y, radius);
  }
}

/** Угол от головы босса к живому игроку; иначе текущий курс. */
function aimAtPlayer(boss: Boss, ctx: BossContext): number {
  const player = ctx.player;
  if (!player.alive) return boss.snake.angle;
  return Math.atan2(player.snake.y - boss.snake.y, player.snake.x - boss.snake.x);
}

/** Преследование игрока с удержанием внутри арены. */
function chasePlayer(
  boss: Boss,
  ctx: BossContext,
  dt: number,
  speedMultiplier: number,
): void {
  boss.move(aimAtPlayer(boss, ctx), dt, speedMultiplier);
  boss.clampInside(ctx.arena);
}

/** Железный Таран: телеграф 1.2 с, рывок ×3 скорости 1.6 с, кулдаун 3 с. */
class IronRamBehavior implements BossBehavior {
  readonly kind: BossKind = 'iron-ram';
  private state: 'idle' | 'telegraph' | 'charge' | 'recover' = 'idle';
  private timer = 0;
  private aimAngle = 0;

  get behaviorTimer(): number {
    return this.timer;
  }

  get behaviorStage(): number {
    switch (this.state) {
      case 'idle':
        return 0;
      case 'telegraph':
        return 1;
      case 'charge':
        return 2;
      case 'recover':
        return 3;
    }
  }

  get behaviorSubTimer(): number {
    return 0;
  }

  get behaviorSubStage(): number {
    return 0;
  }

  get behaviorAimAngle(): number {
    return this.aimAngle;
  }

  get behaviorAimSet(): boolean {
    return false;
  }

  get behaviorStageBurstDone(): boolean {
    return false;
  }

  reset(boss: Boss): void {
    this.state = 'idle';
    this.timer = IRON_RAM_COOLDOWN;
    this.aimAngle = boss.snake.angle;
    boss.attackKind = 'idle';
    boss.telegraph = 0;
  }

  update(boss: Boss, ctx: BossContext, dt: number): void {
    if (boss.defeated) return;
    const cooldown = IRON_RAM_COOLDOWN * boss.phaseCooldownMultiplier;
    switch (this.state) {
      case 'idle': {
        this.timer += dt;
        chasePlayer(boss, ctx, dt, 1);
        if (this.timer >= cooldown) this.beginTelegraph(boss, ctx);
        break;
      }
      case 'telegraph': {
        this.timer += dt;
        boss.telegraph = this.timer >= IRON_RAM_TELEGRAPH ? 1 : this.timer / IRON_RAM_TELEGRAPH;
        boss.move(this.aimAngle, dt, 0.5);
        boss.clampInside(ctx.arena);
        if (this.timer >= IRON_RAM_TELEGRAPH) {
          this.state = 'charge';
          this.timer = 0;
          boss.attackKind = 'charge';
          boss.telegraph = 0;
        }
        break;
      }
      case 'charge': {
        this.timer += dt;
        boss.attackKind = 'charge';
        boss.telegraph = 0;
        boss.move(this.aimAngle, dt, IRON_RAM_DASH_MULTIPLIER);
        boss.clampInside(ctx.arena);
        if (this.timer >= IRON_RAM_DASH_DURATION) {
          this.state = 'recover';
          this.timer = 0;
          boss.attackKind = 'recover';
        }
        break;
      }
      case 'recover': {
        this.timer += dt;
        boss.attackKind = 'recover';
        boss.telegraph = 0;
        chasePlayer(boss, ctx, dt, 1);
        if (this.timer >= cooldown) this.beginTelegraph(boss, ctx);
        break;
      }
    }
  }

  private beginTelegraph(boss: Boss, ctx: BossContext): void {
    this.state = 'telegraph';
    this.timer = 0;
    this.aimAngle = aimAtPlayer(boss, ctx);
    boss.aimAngle = this.aimAngle;
    boss.attackKind = 'telegraph';
    boss.telegraph = 0;
  }
}

/** Токсичная Гидра: каждые 1.2 с оставляет лужу, игрок в луже замедлен на 30%. */
class ToxicHydraBehavior implements BossBehavior {
  readonly kind: BossKind = 'toxic-hydra';
  private timer = 0;

  get behaviorTimer(): number {
    return this.timer;
  }

  get behaviorStage(): number {
    return 0;
  }

  get behaviorSubTimer(): number {
    return 0;
  }

  get behaviorSubStage(): number {
    return 0;
  }

  get behaviorAimAngle(): number {
    return 0;
  }

  get behaviorAimSet(): boolean {
    return false;
  }

  get behaviorStageBurstDone(): boolean {
    return false;
  }

  reset(boss: Boss): void {
    this.timer = 0;
    boss.attackKind = 'puddle';
    boss.telegraph = 0;
  }

  update(boss: Boss, ctx: BossContext, dt: number): void {
    if (boss.defeated) return;
    this.timer += dt;
    boss.attackKind = 'puddle';
    boss.telegraph = 0;
    chasePlayer(boss, ctx, dt, 1);
    const interval = HYDRA_PUDDLE_INTERVAL * boss.phaseCooldownMultiplier;
    if (this.timer < interval) return;
    this.timer = 0;
    ctx.effects.spawnPuddle(boss.snake.x, boss.snake.y, ctx.time);
  }
}

/** Королева Роя: каждые 4 с заполняет выводок до 4 змеёнышей. */
class SwarmQueenBehavior implements BossBehavior {
  readonly kind: BossKind = 'swarm-queen';
  private timer = 0;

  get behaviorTimer(): number {
    return this.timer;
  }

  get behaviorStage(): number {
    return 0;
  }

  get behaviorSubTimer(): number {
    return 0;
  }

  get behaviorSubStage(): number {
    return 0;
  }

  get behaviorAimAngle(): number {
    return 0;
  }

  get behaviorAimSet(): boolean {
    return false;
  }

  get behaviorStageBurstDone(): boolean {
    return false;
  }

  reset(boss: Boss): void {
    this.timer = 0;
    boss.attackKind = 'swarm';
    boss.telegraph = 0;
  }

  update(boss: Boss, ctx: BossContext, dt: number): void {
    if (boss.defeated) return;
    this.timer += dt;
    boss.attackKind = 'swarm';
    boss.telegraph = 0;
    chasePlayer(boss, ctx, dt, 1);
    if (this.timer < QUEEN_SPAWN_INTERVAL * boss.phaseCooldownMultiplier) return;
    this.timer = 0;
    this.spawnBrood(boss, ctx);
  }

  private spawnBrood(boss: Boss, ctx: BossContext): void {
    const baseAngle = aimAtPlayer(boss, ctx);
    for (let i = 0; i < YOUNG_CAPACITY; i++) {
      if (ctx.effects.youngCount >= YOUNG_CAPACITY) break;
      const offset = (i - (YOUNG_CAPACITY - 1) * 0.5) * 0.25;
      const angle = baseAngle + offset;
      const spawned = ctx.effects.spawnYoung(
        boss.snake.x,
        boss.snake.y,
        angle,
        ctx.time,
      );
      if (!spawned) break;
    }
  }
}

/** Мираж-Фантом: каждые 5 с скачок на 400 px и 0.4 с неуязвимости. */
class MiragePhantomBehavior implements BossBehavior {
  readonly kind: BossKind = 'mirage-phantom';
  private timer = 0;
  private readonly point: { x: number; y: number };

  get behaviorTimer(): number {
    return this.timer;
  }

  get behaviorStage(): number {
    return 0;
  }

  get behaviorSubTimer(): number {
    return 0;
  }

  get behaviorSubStage(): number {
    return 0;
  }

  get behaviorAimAngle(): number {
    return 0;
  }

  get behaviorAimSet(): boolean {
    return false;
  }

  get behaviorStageBurstDone(): boolean {
    return false;
  }

  constructor() {
    this.point = { x: 0, y: 0 };
  }

  reset(boss: Boss): void {
    this.timer = 0;
    boss.attackKind = 'idle';
    boss.telegraph = 0;
  }

  update(boss: Boss, ctx: BossContext, dt: number): void {
    if (boss.defeated) return;
    this.timer += dt;
    if (this.timer >= PHANTOM_JUMP_INTERVAL * boss.phaseCooldownMultiplier) {
      this.timer = 0;
      this.jump(boss, ctx);
      return;
    }
    boss.attackKind = 'idle';
    boss.telegraph = 0;
    chasePlayer(boss, ctx, dt, 1);
  }

  private jump(boss: Boss, ctx: BossContext): void {
    const angle = aimAtPlayer(boss, ctx);
    const targetX = boss.snake.x + Math.cos(angle) * PHANTOM_JUMP_DISTANCE;
    const targetY = boss.snake.y + Math.sin(angle) * PHANTOM_JUMP_DISTANCE;
    ctx.arena.clampInto(targetX, targetY, boss.snake.headRadius + 2, this.point);
    boss.teleportTo(this.point.x, this.point.y, angle);
    boss.markAfterimage(ctx.time);
    boss.attackKind = 'jump';
    boss.telegraph = 0;
  }
}

/** Ледяной Император: каждые 2.5 с бросает замедляющий кристалл. */
class IceEmperorBehavior implements BossBehavior {
  readonly kind: BossKind = 'ice-emperor';
  private timer = 0;

  get behaviorTimer(): number {
    return this.timer;
  }

  get behaviorStage(): number {
    return 0;
  }

  get behaviorSubTimer(): number {
    return 0;
  }

  get behaviorSubStage(): number {
    return 0;
  }

  get behaviorAimAngle(): number {
    return 0;
  }

  get behaviorAimSet(): boolean {
    return false;
  }

  get behaviorStageBurstDone(): boolean {
    return false;
  }

  reset(boss: Boss): void {
    this.timer = 0;
    boss.attackKind = 'projectile';
    boss.telegraph = 0;
  }

  update(boss: Boss, ctx: BossContext, dt: number): void {
    if (boss.defeated) return;
    this.timer += dt;
    boss.attackKind = 'projectile';
    boss.telegraph = 0;
    chasePlayer(boss, ctx, dt, 1);
    if (this.timer < EMPEROR_FIRE_INTERVAL * boss.phaseCooldownMultiplier) return;
    this.timer = 0;
    ctx.effects.spawnProjectile(boss.snake.x, boss.snake.y, aimAtPlayer(boss, ctx));
  }
}

/**
 * Неоновый Титан: цикл стадий по 6 с — рывок → лужи → змеёныши → скачок.
 * Параметры усилены, при defeat поднимается флаг salute.
 */
class NeonTitanBehavior implements BossBehavior {
  readonly kind: BossKind = 'neon-titan';
  private stage = 0;
  private stageTimer = 0;
  private actionTimer = 0;
  private ramState: 'telegraph' | 'charge' | 'coast' = 'telegraph';
  private aimAngle = 0;
  private aimSet = false;
  private stageBurstDone = false;
  private readonly point: { x: number; y: number };

  get behaviorTimer(): number {
    return this.stageTimer;
  }

  get behaviorStage(): number {
    return this.stage;
  }

  get behaviorSubTimer(): number {
    return this.actionTimer;
  }

  get behaviorSubStage(): number {
    switch (this.ramState) {
      case 'telegraph':
        return 0;
      case 'charge':
        return 1;
      case 'coast':
        return 2;
    }
  }

  get behaviorAimAngle(): number {
    return this.aimAngle;
  }

  get behaviorAimSet(): boolean {
    return this.aimSet;
  }

  get behaviorStageBurstDone(): boolean {
    return this.stageBurstDone;
  }

  constructor() {
    this.point = { x: 0, y: 0 };
  }

  reset(boss: Boss): void {
    this.stage = 0;
    this.stageTimer = 0;
    this.actionTimer = 0;
    this.ramState = 'telegraph';
    this.aimAngle = boss.snake.angle;
    this.aimSet = false;
    this.stageBurstDone = false;
    boss.aimAngle = this.aimAngle;
    boss.attackKind = 'telegraph';
    boss.telegraph = 0;
  }

  update(boss: Boss, ctx: BossContext, dt: number): void {
    if (boss.defeated) return;
    this.stageTimer += dt;
    this.actionTimer += dt;
    switch (this.stage) {
      case 0:
        this.updateRam(boss, ctx, dt);
        break;
      case 1:
        this.updatePuddles(boss, ctx, dt);
        break;
      case 2:
        this.updateSwarm(boss, ctx, dt);
        break;
      case 3:
        this.updateJump(boss, ctx, dt);
        break;
    }
    if (this.stageTimer < TITAN_STAGE_DURATION) return;
    this.stage = (this.stage + 1) % TITAN_STAGE_COUNT;
    this.stageTimer = 0;
    this.actionTimer = 0;
    this.stageBurstDone = false;
    if (this.stage === 0) {
      this.ramState = 'telegraph';
      this.aimSet = false;
      boss.attackKind = 'telegraph';
      boss.telegraph = 0;
    }
  }

  private updateRam(boss: Boss, ctx: BossContext, dt: number): void {
    switch (this.ramState) {
      case 'telegraph': {
        if (!this.aimSet) {
          this.aimAngle = aimAtPlayer(boss, ctx);
          this.aimSet = true;
          boss.aimAngle = this.aimAngle;
        }
        boss.attackKind = 'telegraph';
        boss.telegraph =
          this.actionTimer >= TITAN_TELEGRAPH ? 1 : this.actionTimer / TITAN_TELEGRAPH;
        boss.move(this.aimAngle, dt, 0.5);
        if (this.actionTimer >= TITAN_TELEGRAPH) {
          this.ramState = 'charge';
          this.actionTimer = 0;
          boss.telegraph = 1;
          boss.attackKind = 'charge';
        }
        break;
      }
      case 'charge': {
        boss.attackKind = 'charge';
        boss.telegraph = 0;
        boss.move(this.aimAngle, dt, TITAN_DASH_MULTIPLIER);
        if (this.actionTimer >= TITAN_DASH_DURATION) {
          this.ramState = 'coast';
          this.actionTimer = 0;
        }
        break;
      }
      case 'coast': {
        boss.attackKind = 'recover';
        boss.telegraph = 0;
        chasePlayer(boss, ctx, dt, 1);
        break;
      }
    }
    boss.clampInside(ctx.arena);
  }

  private updatePuddles(boss: Boss, ctx: BossContext, dt: number): void {
    boss.attackKind = 'puddle';
    boss.telegraph = 0;
    chasePlayer(boss, ctx, dt, 0.8);
    if (this.actionTimer < TITAN_PUDDLE_INTERVAL * boss.phaseCooldownMultiplier) return;
    this.actionTimer = 0;
    ctx.effects.spawnPuddle(boss.snake.x, boss.snake.y, ctx.time);
  }

  private updateSwarm(boss: Boss, ctx: BossContext, dt: number): void {
    boss.attackKind = 'swarm';
    boss.telegraph = 0;
    chasePlayer(boss, ctx, dt, 0.9);
    if (!this.stageBurstDone) {
      this.stageBurstDone = true;
      this.spawnBrood(boss, ctx);
      return;
    }
    if (this.actionTimer < TITAN_YOUNG_INTERVAL * boss.phaseCooldownMultiplier) return;
    this.actionTimer = 0;
    this.spawnBrood(boss, ctx);
  }

  private updateJump(boss: Boss, ctx: BossContext, dt: number): void {
    boss.attackKind = 'jump';
    boss.telegraph = 0;
    if (!this.stageBurstDone) {
      this.stageBurstDone = true;
      this.performJump(boss, ctx);
      return;
    }
    chasePlayer(boss, ctx, dt, 0.9);
    if (this.actionTimer < TITAN_JUMP_INTERVAL * boss.phaseCooldownMultiplier) return;
    this.actionTimer = 0;
    this.performJump(boss, ctx);
  }

  private spawnBrood(boss: Boss, ctx: BossContext): void {
    const baseAngle = aimAtPlayer(boss, ctx);
    for (let i = 0; i < YOUNG_CAPACITY; i++) {
      if (ctx.effects.youngCount >= YOUNG_CAPACITY) break;
      const angle = baseAngle + (i - (YOUNG_CAPACITY - 1) * 0.5) * 0.25;
      const spawned = ctx.effects.spawnYoung(boss.snake.x, boss.snake.y, angle, ctx.time);
      if (!spawned) break;
    }
  }

  private performJump(boss: Boss, ctx: BossContext): void {
    const angle = aimAtPlayer(boss, ctx);
    const targetX = boss.snake.x + Math.cos(angle) * TITAN_JUMP_DISTANCE;
    const targetY = boss.snake.y + Math.sin(angle) * TITAN_JUMP_DISTANCE;
    ctx.arena.clampInto(targetX, targetY, boss.snake.headRadius + 2, this.point);
    boss.teleportTo(this.point.x, this.point.y, angle);
    boss.markAfterimage(ctx.time);
  }
}

/** Шесть детерминированных определений боссов этапа 3Б-1. */
export const BOSS_DEFINITIONS: readonly BossDefinition[] = [
  {
    kind: 'iron-ram',
    title: 'Железный Таран',
    maxArmor: 3,
    thickness: 54,
    speed: 150,
    turnRate: 1.8,
    startLength: 800,
    phaseSpeed: [1, 1.12, 1.25],
    phaseCooldown: [1, 0.85, 0.7],
    createBehavior: () => new IronRamBehavior(),
  },
  {
    kind: 'toxic-hydra',
    title: 'Токсичная Гидра',
    maxArmor: 4,
    thickness: 58,
    speed: 130,
    turnRate: 2.2,
    startLength: 900,
    phaseSpeed: [1, 1.1, 1.2],
    phaseCooldown: [1, 0.85, 0.7],
    createBehavior: () => new ToxicHydraBehavior(),
  },
  {
    kind: 'swarm-queen',
    title: 'Королева Роя',
    maxArmor: 3,
    thickness: 48,
    speed: 160,
    turnRate: 2.4,
    startLength: 750,
    phaseSpeed: [1, 1.08, 1.18],
    phaseCooldown: [1, 0.85, 0.7],
    createBehavior: () => new SwarmQueenBehavior(),
  },
  {
    kind: 'mirage-phantom',
    title: 'Мираж-Фантом',
    maxArmor: 4,
    thickness: 46,
    speed: 170,
    turnRate: 2.8,
    startLength: 700,
    phaseSpeed: [1, 1.1, 1.22],
    phaseCooldown: [1, 0.85, 0.7],
    createBehavior: () => new MiragePhantomBehavior(),
  },
  {
    kind: 'ice-emperor',
    title: 'Ледяной Император',
    maxArmor: 4,
    thickness: 60,
    speed: 125,
    turnRate: 1.9,
    startLength: 950,
    phaseSpeed: [1, 1.08, 1.16],
    phaseCooldown: [1, 0.85, 0.7],
    createBehavior: () => new IceEmperorBehavior(),
  },
  {
    kind: 'neon-titan',
    title: 'Неоновый Титан',
    maxArmor: 5,
    thickness: 64,
    speed: 190,
    turnRate: 2.6,
    startLength: 1200,
    phaseSpeed: [1, 1.1, 1.2],
    phaseCooldown: [1, 0.85, 0.7],
    createBehavior: () => new NeonTitanBehavior(),
  },
];

/** Фабрика босса по индексу определения: id = 100 + index. */
export function spawnBoss(
  index: number,
  x: number,
  y: number,
  angle: number,
  spawnedAt = 0,
): Boss {
  if (!Number.isInteger(index) || index < 0 || index >= BOSS_COUNT) {
    throw new RangeError(`spawnBoss: индекс ${index} вне диапазона [0, ${BOSS_COUNT})`);
  }
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(angle)) {
    throw new RangeError(
      `spawnBoss: координаты и угол должны быть конечными, получено (${x}, ${y}, ${angle})`,
    );
  }
  const definition = BOSS_DEFINITIONS[index];
  if (definition === undefined) {
    throw new RangeError(`spawnBoss: нет определения босса с индексом ${index}`);
  }
  return new Boss(definition, BOSS_ID_BASE + index, x, y, angle, spawnedAt);
}
