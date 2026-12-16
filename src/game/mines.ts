/**
 * Энерго-мины этапа 3Б-1/7А: пул ≤8, спавн каждые 8 с, радиус 40 px, жизнь 20 с.
 *
 * Этап 7А: при живой паре игрок–босс мина появляется ближе к паре — вокруг
 * игрока, босса или их середины в радиусе 300–900 px (кольцо 500–1500 px
 * остаётся fallback-поведением, когда пары нет: игрок мёртв).
 *
 * Мина — оружие против босса: если голова босса в её радиусе, снимается
 * броня (отдельный кулдаун 1 с) и мина исчезает. Игрока мины не убивают,
 * только подсвечиваются пульсом (флаг playerInside / pulse) для UI.
 * update/collideBoss/snapshot не выполняют аллокаций.
 */
import { Pool } from '../core/pool';
import type { Poolable } from '../core/pool';
import type { Arena } from '../core/arena';
import type { Rng } from '../core/rng';
import type { Actor } from './actor';
import type { Boss } from './boss';

export const MINE_CAPACITY = 8;
export const MINE_RADIUS = 40;
export const MINE_LIFETIME = 20;
export const MINE_INTERVAL = 8;
export const MINE_SPAWN_MIN = 500;
export const MINE_SPAWN_MAX = 1500;
/** Радиус спавна вокруг пары игрок–босс (игрок / босс / середина). */
export const MINE_PAIR_RADIUS_MIN = 300;
export const MINE_PAIR_RADIUS_MAX = 900;
export const MINE_PULSE_RATE = 2;

const TAU = Math.PI * 2;

/** Снимок состояния мин для UI. Объект переиспользуется. */
export interface MinesState {
  active: boolean;
  count: number;
  nextIn: number;
  cooldown: number;
  playerInside: number;
}

export class Mine implements Poolable {
  active = false;
  id = 0;
  x = 0;
  y = 0;
  radius = MINE_RADIUS;
  life = 0;
  bornAt = 0;
  /** Визуальный пульс 0..1, пока игрок в радиусе мины. */
  pulse = 0;
  playerInside = false;

  reset(): void {
    this.x = 0;
    this.y = 0;
    this.radius = MINE_RADIUS;
    this.life = 0;
    this.bornAt = 0;
    this.pulse = 0;
    this.playerInside = false;
  }
}

/** Пул энерго-мин фиксированной длины (zero-GC). */
export class MineSystem {
  readonly pool: Pool<Mine>;
  readonly capacity = MINE_CAPACITY;

  private spawnTimerValue = MINE_INTERVAL;
  private hitXValue = 0;
  private hitYValue = 0;
  private readonly point: { x: number; y: number };
  private readonly stateValue: MinesState;

  constructor() {
    this.pool = new Pool<Mine>(
      MINE_CAPACITY,
      (index) => {
        const mine = new Mine();
        mine.id = index;
        return mine;
      },
      (mine) => mine.reset(),
    );
    this.point = { x: 0, y: 0 };
    this.stateValue = {
      active: false,
      count: 0,
      nextIn: 0,
      cooldown: 0,
      playerInside: 0,
    };
  }

  get count(): number {
    return this.pool.activeCount;
  }

  /** Остаток таймера до следующего спавна, секунды (аддитивный геттер). */
  get spawnTimer(): number {
    return this.spawnTimerValue;
  }

  getAt(index: number): Mine {
    return this.pool.getAt(index);
  }

  forEachActive(cb: (mine: Mine) => void): void {
    this.pool.forEachActive(cb);
  }

  /** Координаты мины, которая сняла броню боссу в текущем шаге. */
  get hitX(): number {
    return this.hitXValue;
  }

  get hitY(): number {
    return this.hitYValue;
  }

  /**
   * Таймер спавна, истечение 20 с и пульс игрока. Спавн только при живом
   * боссе: точка в кольце 500–1500 px вокруг головы, клампится в арену.
   */
  update(
    dt: number,
    time: number,
    boss: Boss | null,
    arena: Arena,
    rng: Rng,
    player: Actor,
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const bossActive = boss !== null && boss.alive && !boss.defeated;
    if (bossActive) {
      this.spawnTimerValue -= dt;
      if (this.spawnTimerValue <= 0) {
        this.spawnTimerValue += MINE_INTERVAL;
        this.spawnNearBoss(boss, arena, rng, time, player);
      }
    } else {
      this.spawnTimerValue = MINE_INTERVAL;
    }

    for (let i = 0; i < this.pool.capacity; i++) {
      const mine = this.pool.getAt(i);
      if (!mine.active) continue;
      mine.life -= dt;
      if (mine.life <= 0) {
        mine.life = 0;
        this.pool.release(mine);
        continue;
      }
      const dx = player.snake.x - mine.x;
      const dy = player.snake.y - mine.y;
      const sum = mine.radius + player.snake.headRadius;
      const inside = player.alive && dx * dx + dy * dy <= sum * sum;
      mine.playerInside = inside;
      if (inside) {
        mine.pulse = Math.min(1, mine.pulse + dt * MINE_PULSE_RATE);
      } else {
        mine.pulse = Math.max(0, mine.pulse - dt * MINE_PULSE_RATE);
      }
    }
  }

  /** Ставит мину в точку (тесты, отладка, будущие триггеры кампании). */
  spawnAt(x: number, y: number, time: number): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (this.pool.activeCount >= MINE_CAPACITY) return false;
    const mine = this.pool.acquire();
    if (mine === null) return false;
    mine.x = x;
    mine.y = y;
    mine.radius = MINE_RADIUS;
    mine.life = MINE_LIFETIME;
    mine.bornAt = Number.isFinite(time) ? time : 0;
    mine.pulse = 0;
    mine.playerInside = false;
    return true;
  }

  /**
   * Проверка головы босса по минам. При успехе снимает броню, удаляет мину
   * и запоминает точку удара; при кулдауне мина остаётся до следующего шага.
   */
  collideBoss(boss: Boss, time: number): boolean {
    if (!boss.alive || boss.defeated) return false;
    for (let i = 0; i < this.pool.capacity; i++) {
      const mine = this.pool.getAt(i);
      if (!mine.active) continue;
      const dx = boss.snake.x - mine.x;
      const dy = boss.snake.y - mine.y;
      const sum = mine.radius + boss.snake.headRadius;
      if (dx * dx + dy * dy > sum * sum) continue;
      if (!boss.hitArmor(time, 'mine')) return false;
      this.hitXValue = mine.x;
      this.hitYValue = mine.y;
      this.pool.release(mine);
      return true;
    }
    return false;
  }

  /** Снимок для UI; объект переиспользуется. */
  snapshot(boss: Boss | null): MinesState {
    const value = this.stateValue;
    const active = boss !== null && boss.alive && !boss.defeated;
    value.active = active;
    value.count = this.pool.activeCount;
    value.nextIn = active ? this.spawnTimerValue : 0;
    value.cooldown = boss === null ? 0 : boss.mineCooldown;
    let inside = 0;
    for (let i = 0; i < this.pool.capacity; i++) {
      const mine = this.pool.getAt(i);
      if (mine.active && mine.playerInside) inside++;
    }
    value.playerInside = inside;
    return value;
  }

  clear(): void {
    this.pool.releaseAll();
    this.spawnTimerValue = MINE_INTERVAL;
  }

  /**
   * Спавн мины: при живой паре — кольцо 300–900 px вокруг игрока, босса или
   * их середины (выбор детерминирован через rng); без пары — прежнее кольцо
   * 500–1500 px вокруг босса.
   */
  private spawnNearBoss(
    boss: Boss,
    arena: Arena,
    rng: Rng,
    time: number,
    player: Actor,
  ): boolean {
    if (this.pool.activeCount >= MINE_CAPACITY) return false;
    if (player.alive) {
      const px = player.snake.x;
      const py = player.snake.y;
      const bx = boss.snake.x;
      const by = boss.snake.y;
      for (let attempt = 0; attempt < 6; attempt++) {
        const choice = rng.int(0, 2);
        let anchorX = px;
        let anchorY = py;
        if (choice === 1) {
          anchorX = bx;
          anchorY = by;
        } else if (choice === 2) {
          anchorX = (px + bx) * 0.5;
          anchorY = (py + by) * 0.5;
        }
        const angle = rng.range(0, TAU);
        const distance = rng.range(MINE_PAIR_RADIUS_MIN, MINE_PAIR_RADIUS_MAX);
        const x = anchorX + Math.cos(angle) * distance;
        const y = anchorY + Math.sin(angle) * distance;
        arena.clampInto(x, y, MINE_RADIUS + 4, this.point);
        const dx = this.point.x - anchorX;
        const dy = this.point.y - anchorY;
        const distSq = dx * dx + dy * dy;
        if (distSq < MINE_PAIR_RADIUS_MIN * MINE_PAIR_RADIUS_MIN) continue;
        if (distSq > MINE_PAIR_RADIUS_MAX * MINE_PAIR_RADIUS_MAX) continue;
        return this.spawnAt(this.point.x, this.point.y, time);
      }
    }
    for (let attempt = 0; attempt < 4; attempt++) {
      const angle = rng.range(0, TAU);
      const distance = rng.range(MINE_SPAWN_MIN, MINE_SPAWN_MAX);
      const x = boss.snake.x + Math.cos(angle) * distance;
      const y = boss.snake.y + Math.sin(angle) * distance;
      arena.clampInto(x, y, MINE_RADIUS + 4, this.point);
      const dx = this.point.x - boss.snake.x;
      const dy = this.point.y - boss.snake.y;
      if (dx * dx + dy * dy < MINE_SPAWN_MIN * MINE_SPAWN_MIN) continue;
      return this.spawnAt(this.point.x, this.point.y, time);
    }
    return false;
  }
}
