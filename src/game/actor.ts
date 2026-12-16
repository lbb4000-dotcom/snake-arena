/**
 * Actor — геймплейная обёртка над Snake: очки, энергия, эффекты,
 * щит, неуязвимость и состояние респавна.
 */
import { Snake } from '../core/snake';
import { PotionState } from './potions';
import { BOOST_SPEED_MULTIPLIER, BOOST_START_ENERGY, BOOST_TURBO_MULTIPLIER, updateBoostState } from './boost';
import type { BotBrain } from './bot';
import {
  EVOLUTION_BASE_THICKNESS,
  levelForLength,
  reachScaleForLevel,
  thicknessForLevel,
} from './evolution';

export const ACTOR_START_LENGTH = 240;
export const ACTOR_DEFAULT_SPEED = 160;
export const ACTOR_DEFAULT_TURN_RATE = 3.2;
export const ACTOR_DEFAULT_THICKNESS = 22;
export const RESPAWN_DELAY = 2.5;

export interface ActorConfig {
  id: number;
  isPlayer: boolean;
  x: number;
  y: number;
  angle: number;
  speed?: number;
  turnRate?: number;
  thickness?: number;
  startLength?: number;
  skinId?: number;
  /** Множитель длительности зелий и щита (апгрейд `effects`). */
  effectScale?: number;
}

export class Actor {
  readonly snake: Snake;
  readonly isPlayer: boolean;
  readonly skinId: number;
  /** Стартовая длина при респавне (апгрейд `startLength`). */
  startLength: number;
  /** Множитель неуязвимости щита (апгрейд `effects`). */
  invulnScale: number;
  /** Этап 7В: множитель скорости буста (Форсаж Раптора), по умолчанию 1. */
  boostSpeedScale = 1;
  /** Этап 7В: множитель расхода энергии буста, по умолчанию 1. */
  boostDrainScale = 1;
  /** Этап 7В: множитель регенерации энергии (Сердце Метатрона), по умолчанию 1. */
  energyRegenScale = 1;
  /** Базовая скорость; `World` пересчитывает её при покупке апгрейда. */
  baseSpeed: number;
  readonly baseTurnRate: number;

  score = 0;
  kills = 0;
  /** Взятые сюрпризы-сундуки (только игрок). */
  chests = 0;
  /** Очки, начисленные за побеждённых врагов. */
  killScore = 0;
  /** Очки, начисленные за взятые сюрпризы-сундуки. */
  chestScore = 0;
  energy = BOOST_START_ENERGY;
  alive = true;
  respawnIn = 0;
  shieldCharges = 0;
  boostActive = false;
  boostWanted = false;
  overloadTimer = 0;
  pendingOverload = 0;
  invulnUntil = 0;
  slowUntil = 0;
  /** Множитель скорости от среды (ядовитая лужа босса): 0.7 или 1. */
  terrainSlow = 1;
  dropDone = false;
  freeBoost = false;
  effects: PotionState;
  brain: BotBrain | null = null;

  constructor(config: ActorConfig) {
    this.snake = new Snake(config.id, {
      x: config.x,
      y: config.y,
      angle: config.angle,
      speed: config.speed ?? ACTOR_DEFAULT_SPEED,
      turnRate: config.turnRate ?? ACTOR_DEFAULT_TURN_RATE,
      thickness: config.thickness ?? ACTOR_DEFAULT_THICKNESS,
      startLength: config.startLength ?? ACTOR_START_LENGTH,
    });
    this.isPlayer = config.isPlayer;
    this.skinId = config.skinId ?? 0;
    this.startLength = config.startLength ?? ACTOR_START_LENGTH;
    this.invulnScale =
      config.effectScale !== undefined && Number.isFinite(config.effectScale) && config.effectScale > 0
        ? config.effectScale
        : 1;
    this.baseSpeed = this.snake.speed;
    this.baseTurnRate = this.snake.turnRate;
    this.effects = new PotionState(this.invulnScale);
    this.syncEvolution();
  }

  get mass(): number {
    return this.snake.length;
  }

  get headRadius(): number {
    return this.snake.headRadius;
  }

  /** Уровень эволюции 1..10 по текущей длине (пересчитывается детерминированно). */
  get level(): number {
    return levelForLength(this.snake.length);
  }

  /** Множитель радиуса подбора/магнита относительно Ур. 1 (1.0 → 2.588). */
  get reachScale(): number {
    return reachScaleForLevel(this.level);
  }

  /**
   * Приводит толщину змеи к уровню эволюции: базовая толщина 22 px ×
   * множитель 0.85..2.20. Не трогает baseSpeed, baseTurnRate и апгрейды.
   * Возвращает true, если толщина изменилась.
   */
  syncEvolution(): boolean {
    const target = thicknessForLevel(this.level);
    if (this.snake.thickness === target) return false;
    this.snake.thickness = target;
    return true;
  }

  /** Эффекты, энергия, скорость и движение змеи за шаг. */
  update(dt: number, time: number): void {
    if (!this.alive) {
      if (this.respawnIn > 0) {
        this.respawnIn = Math.max(0, this.respawnIn - dt);
      }
      return;
    }
    this.effects.update(dt);
    this.syncEvolution();
    const slow = (time < this.slowUntil ? 0.5 : 1) * this.terrainSlow;
    if (this.freeBoost) {
      // Безумная лихорадка: буст бесплатный, энергия не тратится, перегрузка не копится.
      this.boostActive = true;
      this.overloadTimer = 0;
      const turbo = this.effects.turbo ? BOOST_TURBO_MULTIPLIER : 1;
      this.snake.speed =
        this.baseSpeed * BOOST_SPEED_MULTIPLIER * this.boostSpeedScale * turbo * slow;
      this.snake.turnRate = this.baseTurnRate * (this.effects.maneuver ? 2 : 1);
      this.snake.update(dt);
      return;
    }
    updateBoostState(
      this,
      dt,
      this.effects.turbo,
      this.boostDrainScale,
      this.energyRegenScale,
    );

    const boost = this.boostActive ? BOOST_SPEED_MULTIPLIER * this.boostSpeedScale : 1;
    const turbo = this.effects.turbo ? BOOST_TURBO_MULTIPLIER : 1;
    this.snake.speed = this.baseSpeed * boost * turbo * slow;
    this.snake.turnRate = this.baseTurnRate * (this.effects.maneuver ? 2 : 1);
    this.snake.update(dt);
  }

  /** Полный респавн: очки, эффекты и таймеры сбрасываются; 1.5 с неуязвимости. */
  respawnAt(x: number, y: number, angle: number, time = 0): void {
    this.snake.reset({
      x,
      y,
      angle,
      speed: this.baseSpeed,
      turnRate: this.baseTurnRate,
      thickness: EVOLUTION_BASE_THICKNESS,
      startLength: this.startLength,
    });
    this.syncEvolution();
    this.score = 0;
    this.kills = 0;
    this.chests = 0;
    this.killScore = 0;
    this.chestScore = 0;
    this.energy = BOOST_START_ENERGY;
    this.alive = true;
    this.respawnIn = 0;
    this.shieldCharges = 0;
    this.freeBoost = false;
    this.boostActive = false;
    this.boostWanted = false;
    this.overloadTimer = 0;
    this.pendingOverload = 0;
    this.invulnUntil = (Number.isFinite(time) ? time : 0) + 1.5;
    this.slowUntil = 0;
    this.terrainSlow = 1;
    this.dropDone = false;
    this.effects.clear();
  }
}
