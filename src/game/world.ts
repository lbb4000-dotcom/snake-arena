/**
 * World — игровой слой поверх ядра: шаг симуляции, коллизии,
 * поедание лута, смерти, респавн, крио и пополнение запасов.
 * step() и stateHash() детерминированы; step() без аллокаций.
 */
import { Rng } from '../core/rng';
import { Arena } from '../core/arena';
import { BodyGrid } from '../core/body-grid';
import { wrapAngle } from '../core/math';
import { circleArenaOverlap } from '../core/collision';
import { Actor, RESPAWN_DELAY } from './actor';
import { LootPool, crystalRadius } from './loot';
import type { FoodSet } from './loot';
import { DropSystem } from './drop';
import { MagnetSystem } from './magnet';
import { Leaderboard } from './leaderboard';
import { BotBrain } from './bot';
import type { BotContext } from './bot';
import { POTION_COUNT, potionKindAt } from './potions';
import type { LootItem } from './loot';
import {
  BOOST_MIN_LENGTH,
  BOOST_OVERLOAD_LENGTH_COST,
} from './boost';

export type GameMode = 'classic';

export interface WorldOptions {
  seed: number;
  arenaRadius?: number;
  botCount?: number;
  lootTarget?: number;
  foodSet?: FoodSet;
  mode?: GameMode;
}

export const DEFAULT_ARENA_RADIUS = 2800;
export const DEFAULT_BOT_COUNT = 15;
export const DEFAULT_LOOT_TARGET = 520;
const MAX_STEP_DT = 0.05;
const LOOT_REFILL_PER_SEC = 40;
const LEADERBOARD_INTERVAL = 0.25;
const SPACING_MARGIN = 260;
const EAT_RANGE = 16;
const CRYO_RADIUS = 450;

export class World {
  readonly arena: Arena;
  readonly player: Actor;
  readonly actors: readonly Actor[];
  readonly loot: LootPool;
  readonly leaderboard: Leaderboard;
  readonly rng: Rng;
  readonly bodies: BodyGrid;
  readonly mode: GameMode;
  readonly foodSet: FoodSet;
  readonly lootTarget: number;

  private timeValue = 0;
  private playerSteer = 0;
  private playerBoost = false;
  private leaderboardTimer = 0;
  private ambientBudget = 0;
  private deadCount = 0;

  private readonly dropSystem: DropSystem;
  private readonly magnetSystem: MagnetSystem;
  private readonly botContext: BotContext;
  private readonly spawnPoint: { x: number; y: number };
  private readonly clampPoint: { x: number; y: number };
  private readonly bouncePoint: { x: number; y: number };
  private readonly tailPoint: { x: number; y: number };
  private readonly deadIndices: Int32Array;
  private readonly deadKillers: Int32Array;
  private readonly eatBuffer: Int32Array;
  private readonly ownerBuffer: Int32Array;
  private readonly hashFloat: Float64Array;
  private readonly hashBits: Uint32Array;

  constructor(options: WorldOptions) {
    const botCount = options.botCount ?? DEFAULT_BOT_COUNT;
    if (!Number.isInteger(botCount) || botCount < 0) {
      throw new RangeError(`World: botCount должен быть целым >= 0, получено ${botCount}`);
    }
    const lootTarget = options.lootTarget ?? DEFAULT_LOOT_TARGET;
    if (!Number.isInteger(lootTarget) || lootTarget < 0) {
      throw new RangeError(`World: lootTarget должен быть целым >= 0, получено ${lootTarget}`);
    }
    const arenaRadius = options.arenaRadius ?? DEFAULT_ARENA_RADIUS;
    const mode = options.mode ?? 'classic';
    if (mode !== 'classic') {
      throw new RangeError(`World: режим "${String(mode)}" не поддерживается на этапе 2`);
    }

    this.mode = mode;
    this.foodSet = options.foodSet ?? 'crystals';
    this.lootTarget = Math.min(900, lootTarget);
    this.rng = new Rng(options.seed);
    this.arena = new Arena(arenaRadius);
    this.bodies = new BodyGrid(128, 32768, 64);
    this.loot = new LootPool(this.foodSet, 900);
    this.leaderboard = new Leaderboard();

    this.spawnPoint = { x: 0, y: 0 };
    this.clampPoint = { x: 0, y: 0 };
    this.bouncePoint = { x: 0, y: 0 };
    this.tailPoint = { x: 0, y: 0 };

    const count = botCount + 1;
    const actors = new Array<Actor>(count);
    this.actors = actors;
    this.deadIndices = new Int32Array(count);
    this.deadKillers = new Int32Array(count);
    this.eatBuffer = new Int32Array(64);
    this.ownerBuffer = new Int32Array(64);
    this.hashFloat = new Float64Array(1);
    this.hashBits = new Uint32Array(this.hashFloat.buffer);

    const player = this.createActor(0, true);
    actors[0] = player;
    this.player = player;
    this.playerSteer = player.snake.angle;
    for (let id = 1; id < count; id++) {
      const bot = this.createActor(id, false);
      bot.brain = new BotBrain(id, options.seed);
      actors[id] = bot;
    }

    this.dropSystem = new DropSystem();
    this.magnetSystem = new MagnetSystem();
    this.botContext = {
      arena: this.arena,
      bodies: this.bodies,
      loot: this.loot,
      actors,
      time: 0,
    };

    this.spawnLoot(this.lootTarget);
    this.leaderboard.update(actors, player);
  }

  get time(): number {
    return this.timeValue;
  }

  get aliveCount(): number {
    let count = 0;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (actor.alive) count++;
    }
    return count;
  }

  step(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const h = dt > MAX_STEP_DT ? MAX_STEP_DT : dt;
    this.timeValue += h;
    this.leaderboardTimer += h;

    const player = this.player;
    if (player.alive) {
      player.snake.steerTo(this.playerSteer);
      player.boostWanted = this.playerBoost;
    }

    this.botContext.time = this.timeValue;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (actor.brain !== null) actor.brain.think(actor, this.botContext, h);
    }

    for (let i = 0; i < this.actors.length; i++) {
      (this.actors[i] as Actor).update(h, this.timeValue);
    }
    for (let i = 0; i < this.actors.length; i++) {
      this.applyOverload(this.actors[i] as Actor);
    }

    this.bodies.begin();
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (actor.alive) this.bodies.addSnake(actor.snake);
    }

    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (actor.alive) this.eatLoot(actor);
    }
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (actor.alive) this.magnetSystem.apply(actor, this.loot, h);
    }

    this.deadCount = 0;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (actor.alive) this.checkCollisions(actor, i);
    }
    for (let d = 0; d < this.deadCount; d++) {
      const victim = this.actors[this.deadIndices[d] as number] as Actor;
      const killerIndex = this.deadKillers[d] as number;
      if (killerIndex >= 0) {
        this.killActor(victim, this.actors[killerIndex]);
      } else {
        this.killActor(victim);
      }
    }

    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (!actor.alive && actor.respawnIn <= 0) this.respawnActor(actor, i);
    }

    if (this.leaderboardTimer >= LEADERBOARD_INTERVAL) {
      this.leaderboardTimer %= LEADERBOARD_INTERVAL;
      this.leaderboard.update(this.actors, this.player);
    }

    this.refillLoot(h);
  }

  setPlayerSteer(angleRad: number): void {
    if (!Number.isFinite(angleRad)) return;
    this.playerSteer = wrapAngle(angleRad);
  }

  setPlayerBoost(active: boolean): void {
    this.playerBoost = active;
  }

  spawnLoot(count: number): void {
    if (!Number.isFinite(count) || count <= 0) return;
    const limit = Math.floor(count);
    for (let i = 0; i < limit; i++) {
      if (this.loot.activeCount >= this.loot.capacity) return;
      if (this.loot.spawnRandom(this.rng, this.arena, this.timeValue) === null) return;
    }
  }

  /** Детерминированный хэш позиций, длин, эффектов, буста, убийств, лута и Rng. */
  stateHash(): number {
    let hash = 0x811c9dc5;
    const actors = this.actors;
    for (let i = 0; i < actors.length; i++) {
      const actor = actors[i] as Actor;
      hash = this.mix(hash, actor.alive ? 1 : 0);
      hash = this.mix(hash, actor.snake.x);
      hash = this.mix(hash, actor.snake.y);
      hash = this.mix(hash, actor.snake.angle);
      hash = this.mix(hash, actor.snake.length);
      hash = this.mix(hash, actor.snake.speed);
      hash = this.mix(hash, actor.snake.turnRate);
      hash = this.mix(hash, actor.score);
      hash = this.mix(hash, actor.kills);
      hash = this.mix(hash, actor.energy);
      hash = this.mix(hash, actor.respawnIn);
      hash = this.mix(hash, actor.shieldCharges);
      hash = this.mix(hash, actor.invulnUntil);
      hash = this.mix(hash, actor.slowUntil);
      hash = this.mix(hash, actor.boostActive ? 1 : 0);
      hash = this.mix(hash, actor.boostWanted ? 1 : 0);
      hash = this.mix(hash, actor.overloadTimer);
      hash = this.mix(hash, actor.pendingOverload);
      for (let k = 0; k < POTION_COUNT; k++) {
        hash = this.mix(hash, actor.effects.timers[k] as number);
      }
    }
    const loot = this.loot;
    for (let i = 0; i < loot.capacity; i++) {
      const item = loot.pool.getAt(i);
      if (!item.active) continue;
      hash = this.mix(hash, item.id + 1);
      hash = this.mix(hash, item.kindCode());
      hash = this.mix(hash, item.x);
      hash = this.mix(hash, item.y);
      hash = this.mix(hash, item.mass);
      hash = this.mix(hash, item.score);
      hash = this.mix(hash, item.variant);
    }
    hash = this.mix(hash, this.rng.state);
    return hash >>> 0;
  }

  /** Публичное поедание лута (для тестов и последующих событий). */
  consumeLoot(actor: Actor, item: LootItem): void {
    if (!actor.alive || !item.active) return;
    if (item.kind === 'crystal') {
      const mult = actor.effects.massMultiplier;
      actor.snake.grow(item.mass * 5 * mult);
      actor.score += item.score * mult;
    } else if (item.kind === 'coin') {
      actor.score += item.score * actor.effects.massMultiplier;
    } else if (item.kind === 'potion') {
      actor.effects.apply(potionKindAt(item.variant));
    } else if (item.kind === 'shield') {
      actor.shieldCharges = 1;
    } else if (item.kind === 'cryo') {
      if (actor.isPlayer) this.applyCryo();
    }
    this.loot.remove(item);
  }

  /** Убийство: дроп, очки убийцы, респавн через RESPAWN_DELAY. */
  killActor(actor: Actor, killer?: Actor): void {
    if (!actor.alive) return;
    const mass = actor.mass;
    actor.alive = false;
    actor.respawnIn = RESPAWN_DELAY;
    actor.boostActive = false;
    actor.boostWanted = false;
    actor.energy = 0;
    actor.shieldCharges = 0;
    actor.invulnUntil = 0;
    actor.slowUntil = 0;
    actor.pendingOverload = 0;
    actor.overloadTimer = 0;
    actor.dropDone = false;
    this.dropSystem.drop(actor, this.loot, this.arena, this.rng, this.timeValue);
    if (killer !== undefined && killer !== actor && killer.alive) {
      killer.score += 50 + Math.floor(mass / 10);
      killer.kills++;
    }
  }

  private createActor(id: number, isPlayer: boolean): Actor {
    const angle = this.findSpawnPoint(id);
    return new Actor({
      id,
      isPlayer,
      x: this.spawnPoint.x,
      y: this.spawnPoint.y,
      angle,
    });
  }

  private findSpawnPoint(forIndex: number): number {
    const arena = this.arena;
    const rng = this.rng;
    for (let attempt = 0; attempt < 12; attempt++) {
      arena.randomPointInto(rng, this.spawnPoint, 0.12);
      arena.clampInto(this.spawnPoint.x, this.spawnPoint.y, SPACING_MARGIN, this.clampPoint);
      this.spawnPoint.x = this.clampPoint.x;
      this.spawnPoint.y = this.clampPoint.y;
      let ok = true;
      for (let i = 0; i < forIndex; i++) {
        const other = this.actors[i];
        if (other === undefined || !other.alive) continue;
        const dx = other.snake.x - this.spawnPoint.x;
        const dy = other.snake.y - this.spawnPoint.y;
        if (dx * dx + dy * dy < 300 * 300) {
          ok = false;
          break;
        }
      }
      if (ok) {
        return Math.atan2(-this.spawnPoint.y, -this.spawnPoint.x) + rng.range(-0.5, 0.5);
      }
    }
    return Math.atan2(-this.spawnPoint.y, -this.spawnPoint.x) + rng.range(-0.5, 0.5);
  }

  /**
   * Перегрузка буста: −4 px длины (не ниже 120) и кристалл вне радиуса подбора.
   * Точка сброса берётся с хвоста; при короткой или оборванной истории пути —
   * позади головы с боковым смещением. Координаты конечные, точка внутри арены.
   * Без аллокаций.
   */
  private applyOverload(actor: Actor): void {
    while (actor.pendingOverload > 0 && actor.alive) {
      actor.pendingOverload--;
      if (actor.snake.length <= BOOST_MIN_LENGTH) continue;
      const cost = Math.min(BOOST_OVERLOAD_LENGTH_COST, actor.snake.length - BOOST_MIN_LENGTH);
      actor.snake.shrink(cost);

      const snake = actor.snake;
      const radius = crystalRadius(1);
      const pickup = snake.headRadius + radius;
      let dropX: number;
      let dropY: number;
      if (snake.getBodyPointAtDistance(snake.length, this.tailPoint)) {
        dropX = this.tailPoint.x;
        dropY = this.tailPoint.y;
      } else {
        // Хвост вне истории пути: точка заведомо дальше радиуса подбора,
        // боковое смещение уводит её с оси тела.
        const cos = Math.cos(snake.angle);
        const sin = Math.sin(snake.angle);
        const side = this.rng.chance(0.5) ? 1 : -1;
        const back = pickup + 8;
        const lateral = radius + 2;
        dropX = snake.x - cos * back - sin * side * lateral;
        dropY = snake.y - sin * back + cos * side * lateral;
      }

      this.arena.clampInto(dropX, dropY, radius + 2, this.clampPoint);

      // Прижатие к границе могло приблизить точку к голове: выносим её
      // к центру арены на безопасное расстояние, не создавая аллокаций.
      const dx = this.clampPoint.x - snake.x;
      const dy = this.clampPoint.y - snake.y;
      if (dx * dx + dy * dy <= pickup * pickup) {
        let dirX = -snake.x;
        let dirY = -snake.y;
        let dirLength = Math.sqrt(dirX * dirX + dirY * dirY);
        if (dirLength < 1e-6) {
          dirX = -Math.cos(snake.angle);
          dirY = -Math.sin(snake.angle);
          dirLength = 1;
        }
        const safe = pickup + 2;
        this.clampPoint.x = snake.x + (dirX / dirLength) * safe;
        this.clampPoint.y = snake.y + (dirY / dirLength) * safe;
        this.arena.clampInto(this.clampPoint.x, this.clampPoint.y, radius + 2, this.clampPoint);
      }

      this.loot.spawnCrystal(this.clampPoint.x, this.clampPoint.y, 1, 10, this.timeValue);
    }
  }

  private eatLoot(actor: Actor): void {
    const snake = actor.snake;
    const found = this.loot.grid.queryCircle(
      snake.x,
      snake.y,
      snake.headRadius + EAT_RANGE,
      this.eatBuffer,
    );
    for (let i = 0; i < found; i++) {
      const item = this.loot.getItem(this.eatBuffer[i] as number);
      if (!item.active) continue;
      const dx = item.x - snake.x;
      const dy = item.y - snake.y;
      const radius = snake.headRadius + item.radius;
      if (dx * dx + dy * dy <= radius * radius) this.consumeLoot(actor, item);
    }
  }

  /** Крио-волна всегда центрируется на игроке и не замедляет его. */
  private applyCryo(): void {
    if (!this.player.alive) return;
    const until = this.timeValue + 5;
    const sx = this.player.snake.x;
    const sy = this.player.snake.y;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (!actor.alive || actor.isPlayer) continue;
      const dx = actor.snake.x - sx;
      const dy = actor.snake.y - sy;
      if (dx * dx + dy * dy <= CRYO_RADIUS * CRYO_RADIUS && until > actor.slowUntil) {
        actor.slowUntil = until;
      }
    }
  }

  private checkCollisions(actor: Actor, index: number): void {
    if (this.timeValue < actor.invulnUntil) return;
    const snake = actor.snake;
    if (circleArenaOverlap(this.arena, snake.x, snake.y, snake.headRadius)) {
      this.handleLethal(actor, index, -1);
      return;
    }
    const hits = this.bodies.hitTestAll(
      snake.x,
      snake.y,
      snake.headRadius,
      actor.snake.id,
      this.ownerBuffer,
    );
    if (hits > 0) {
      const ownerId = this.ownerBuffer[0] as number;
      if (ownerId >= 0 && ownerId < this.actors.length) {
        this.handleLethal(actor, index, ownerId);
      }
    }
  }

  private handleLethal(actor: Actor, index: number, killerIndex: number): void {
    if (this.timeValue < actor.invulnUntil) return;
    if (actor.shieldCharges > 0) {
      actor.shieldCharges = 0;
      actor.invulnUntil = this.timeValue + 1.5;
      this.bounce(actor);
      return;
    }
    this.deadIndices[this.deadCount] = index;
    this.deadKillers[this.deadCount] = killerIndex;
    this.deadCount++;
  }

  private bounce(actor: Actor): void {
    const snake = actor.snake;
    let backX: number;
    let backY: number;
    if (!snake.getBodyPointAtDistance(30, this.bouncePoint)) {
      backX = snake.x - Math.cos(snake.angle) * 30;
      backY = snake.y - Math.sin(snake.angle) * 30;
    } else {
      backX = this.bouncePoint.x;
      backY = this.bouncePoint.y;
    }
    this.arena.clampInto(backX, backY, snake.headRadius + 4, this.clampPoint);
    const toCenter = Math.atan2(-this.clampPoint.y, -this.clampPoint.x);
    const angle = toCenter + this.rng.range(-0.6, 0.6);
    snake.reset({
      x: this.clampPoint.x,
      y: this.clampPoint.y,
      angle,
      speed: snake.speed,
      turnRate: snake.turnRate,
      thickness: snake.thickness,
      startLength: snake.length,
    });
  }

  private respawnActor(actor: Actor, index: number): void {
    const angle = this.findSpawnPoint(index);
    actor.respawnAt(this.spawnPoint.x, this.spawnPoint.y, angle, this.timeValue);
    if (actor.isPlayer) this.playerSteer = angle;
  }

  private refillLoot(dt: number): void {
    if (this.loot.activeCount >= this.lootTarget) {
      this.ambientBudget = 0;
      return;
    }
    this.ambientBudget = Math.min(1, this.ambientBudget + LOOT_REFILL_PER_SEC * dt);
    while (this.ambientBudget >= 1) {
      if (this.loot.spawnRandom(this.rng, this.arena, this.timeValue) === null) {
        this.ambientBudget = 0;
        return;
      }
      this.ambientBudget -= 1;
      if (this.loot.activeCount >= this.lootTarget) {
        this.ambientBudget = 0;
        return;
      }
    }
  }

  private mix(hash: number, value: number): number {
    this.hashFloat[0] = value;
    let h = hash;
    h = Math.imul(h ^ (this.hashBits[0] as number), 0x01000193) >>> 0;
    h = Math.imul(h ^ (this.hashBits[1] as number), 0x01000193) >>> 0;
    return h;
  }
}