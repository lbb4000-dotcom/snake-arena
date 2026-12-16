/**
 * Взрыв тела при смерти: кристаллы вдоль тела, монеты и редкое зелье.
 * Дроп выполняется один раз (флаг dropDone), позиции зажимаются в арену.
 */
import type { Actor } from './actor';
import type { LootPool } from './loot';
import { crystalRadius } from './loot';
import type { Arena } from '../core/arena';
import type { Rng } from '../core/rng';
import { POTION_KINDS } from './potions';

export const DROP_MIN_BUDGET = 10;
export const DROP_MAX_BUDGET = 250;
export const DROP_POTION_CHANCE = 0.12;
export const DROP_CRYSTAL_SCORE_FACTOR = 12;

export class DropSystem {
  lastBudget = 0;
  lastCrystals = 0;
  lastCoins = 0;
  lastPotion = false;

  private readonly point: { x: number; y: number };
  private readonly clamped: { x: number; y: number };

  constructor() {
    this.point = { x: 0, y: 0 };
    this.clamped = { x: 0, y: 0 };
  }

  /**
   * Раскладывает лут мёртвого актора; повторный вызов ничего не делает.
   * `coinMultiplier` (перк «Бронебойный хвост») масштабирует число монет.
   */
  drop(
    actor: Actor,
    loot: LootPool,
    arena: Arena,
    rng: Rng,
    time: number,
    coinMultiplier = 1,
  ): void {
    this.lastCrystals = 0;
    this.lastCoins = 0;
    this.lastPotion = false;
    this.lastBudget = 0;
    if (actor.dropDone) return;
    actor.dropDone = true;

    const length = actor.snake.length;
    const budget = Math.min(
      DROP_MAX_BUDGET,
      Math.max(DROP_MIN_BUDGET, Math.floor(length / 8)),
    );
    this.lastBudget = budget;
    const step = actor.snake.thickness * 1.5;

    let remaining = budget;
    let crystalIndex = 0;
    while (remaining > 0 && crystalIndex < DROP_MAX_BUDGET) {
      const mass = remaining >= 4 ? 4 : remaining;
      remaining -= mass;
      const distance = Math.min(length, crystalIndex * step);
      this.bodyPoint(actor, distance, rng, 6);
      const itemRadius = crystalRadius(mass);
      arena.clampInto(this.point.x, this.point.y, itemRadius + 4, this.clamped);
      const item = loot.spawnCrystal(
        this.clamped.x,
        this.clamped.y,
        mass,
        mass * DROP_CRYSTAL_SCORE_FACTOR,
        time,
      );
      if (item === null) break;
      this.lastCrystals++;
      crystalIndex++;
    }

    const baseCoins = Math.floor(budget * 0.35);
    const scaled = Number.isFinite(coinMultiplier) && coinMultiplier > 1
      ? Math.ceil(baseCoins * coinMultiplier)
      : baseCoins;
    const coins = Math.min(DROP_MAX_BUDGET, scaled);
    for (let i = 0; i < coins; i++) {
      const distance = coins > 1 ? (length * i) / (coins - 1) : 0;
      this.bodyPoint(actor, distance, rng, 20);
      arena.clampInto(this.point.x, this.point.y, 12, this.clamped);
      const coin = loot.spawnCoin(this.clamped.x, this.clamped.y, time);
      if (coin === null) break;
      this.lastCoins++;
    }

    if (rng.chance(DROP_POTION_CHANCE)) {
      const distance = rng.range(0, length);
      this.bodyPoint(actor, distance, rng, 20);
      arena.clampInto(this.point.x, this.point.y, 13, this.clamped);
      const variant = rng.int(0, POTION_KINDS.length - 1);
      this.lastPotion = loot.spawnPotion(this.clamped.x, this.clamped.y, variant, time) !== null;
    }
  }

  private bodyPoint(actor: Actor, distance: number, rng: Rng, jitter: number): void {
    const snake = actor.snake;
    if (!snake.getBodyPointAtDistance(distance, this.point)) {
      this.point.x = snake.x - Math.cos(snake.angle) * distance;
      this.point.y = snake.y - Math.sin(snake.angle) * distance;
    }
    this.point.x += rng.range(-jitter, jitter);
    this.point.y += rng.range(-jitter, jitter);
  }
}
