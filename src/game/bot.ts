/**
 * AI-боты этапа 2: четыре архетипа, восприятие через сетки,
 * девять кандидатов направления и детерминированные решения.
 * think() не выполняет аллокаций.
 */
import type { Arena } from '../core/arena';
import type { BodyGrid } from '../core/body-grid';
import type { Actor } from './actor';
import type { LootPool } from './loot';
import { foodChainRelation, levelForLength } from './evolution';

export type BotArchetype = 'hunter' | 'collector' | 'ambusher' | 'survivor';

export const BOT_ARCHETYPES: readonly BotArchetype[] = [
  'hunter',
  'collector',
  'ambusher',
  'survivor',
];

export interface BotContext {
  arena: Arena;
  bodies: BodyGrid;
  loot: LootPool;
  actors: readonly Actor[];
  time: number;
}

const DECISION_MIN = 0.12;
const DECISION_STEP = 0.02;
const LOOT_RADIUS = 600;
const THREAT_RADIUS = 500;
const AMBUSHER_RADIUS = 700;
const PROBE_DISTANCES: readonly number[] = [50, 110, 180];
const CANDIDATE_OFFSETS: readonly number[] = [
  -Math.PI / 2,
  -Math.PI / 3,
  -Math.PI / 6,
  -Math.PI / 12,
  0,
  Math.PI / 12,
  Math.PI / 6,
  Math.PI / 3,
  Math.PI / 2,
];
const LOOT_BUFFER_SIZE = 8;
const OWNER_BUFFER_SIZE = 16;

export function archetypeFor(id: number, seed: number): BotArchetype {
  const hash = (Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(seed >>> 0, 0x85ebca6b)) >>> 0;
  return BOT_ARCHETYPES[hash & 3] as BotArchetype;
}

export class BotBrain {
  readonly archetype: BotArchetype;
  readonly decisionInterval: number;
  lastSteerAngle = 0;
  lastTargetId = -1;
  /** Ближайшая добыча (на ≥2 уровня ниже) в последнем решении, иначе -1. */
  lastPreyId = -1;
  /** Ближайший хищник (на ≥2 уровня выше) в последнем решении, иначе -1. */
  lastPredatorId = -1;

  private cooldown: number;
  private readonly initialCooldown: number;
  private decisionCount = 0;
  private boostTimer = 0;
  private readonly lootBuffer = new Int32Array(LOOT_BUFFER_SIZE);
  private readonly ownerBuffer = new Int32Array(OWNER_BUFFER_SIZE);

  constructor(id: number, seed: number, archetype?: BotArchetype) {
    this.archetype = archetype ?? archetypeFor(id, seed);
    const offset = ((Math.imul(id + 1, 37) + (seed >>> 0)) % 5) * DECISION_STEP;
    this.decisionInterval = DECISION_MIN + offset;
    this.initialCooldown = ((Math.imul(id + 3, 13) + (seed >>> 0)) % 7) * 0.015;
    this.cooldown = this.initialCooldown;
  }

  /** Сброс памяти бота на старте уровня кампании; без аллокаций. */
  reset(): void {
    this.lastSteerAngle = 0;
    this.lastTargetId = -1;
    this.lastPreyId = -1;
    this.lastPredatorId = -1;
    this.decisionCount = 0;
    this.boostTimer = 0;
    this.cooldown = this.initialCooldown;
  }

  think(actor: Actor, ctx: BotContext, dt: number): void {
    if (!actor.alive) {
      actor.boostWanted = false;
      return;
    }
    if (this.boostTimer > 0) {
      this.boostTimer -= dt;
      actor.boostWanted = true;
    } else {
      actor.boostWanted = false;
    }

    this.cooldown -= dt;
    if (this.cooldown > 0) return;
    this.cooldown = this.decisionInterval;
    this.decisionCount++;
    this.decide(actor, ctx);
  }

  private decide(actor: Actor, ctx: BotContext): void {
    const snake = actor.snake;
    const x = snake.x;
    const y = snake.y;
    const selfId = snake.id;
    const selfMass = snake.length;
    const selfLevel = levelForLength(selfMass);

    const lootCount = ctx.loot.grid.queryCircle(x, y, LOOT_RADIUS, this.lootBuffer);
    let hasLoot = false;
    let lootDist = Infinity;
    let lootX = 0;
    let lootY = 0;
    for (let i = 0; i < lootCount; i++) {
      const item = ctx.loot.getItem(this.lootBuffer[i] as number);
      if (!item.active) continue;
      const dx = item.x - x;
      const dy = item.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < lootDist) {
        lootDist = d2;
        lootX = item.x;
        lootY = item.y;
        hasLoot = true;
      }
    }

    let hasThreat = false;
    let threatDist = Infinity;
    let threatX = 0;
    let threatY = 0;
    let threatIsPredator = false;
    let targetId = -1;
    let targetDist = Infinity;
    let targetX = 0;
    let targetY = 0;
    let targetAngle = 0;
    let targetSpeed = 0;
    let largestMass = -1;
    let largestId = -1;
    let largestX = 0;
    let largestY = 0;
    let largestAngle = 0;
    let preyId = -1;
    let preyDist = Infinity;
    let preyX = 0;
    let preyY = 0;
    let preyAngle = 0;
    let preySpeed = 0;
    let predatorId = -1;
    let predatorDist = Infinity;

    const actors = ctx.actors;
    for (let i = 0; i < actors.length; i++) {
      const other = actors[i] as Actor;
      if (!other.alive || other.snake.id === selfId) continue;
      const dx = other.snake.x - x;
      const dy = other.snake.y - y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const otherLevel = levelForLength(other.snake.length);
      const relation = foodChainRelation(selfLevel, otherLevel);
      const isPredator = relation === 'predator';
      const isPrey = relation === 'prey';
      if (isPredator && dist <= THREAT_RADIUS * 1.4) {
        if (!threatIsPredator || dist < threatDist) {
          threatDist = dist;
          threatX = other.snake.x;
          threatY = other.snake.y;
          hasThreat = true;
          threatIsPredator = true;
        }
        if (dist < predatorDist) {
          predatorDist = dist;
          predatorId = other.snake.id;
        }
      } else if (!threatIsPredator && dist <= THREAT_RADIUS && dist < threatDist) {
        threatDist = dist;
        threatX = other.snake.x;
        threatY = other.snake.y;
        hasThreat = true;
      }
      if (isPrey && dist < preyDist) {
        preyId = other.snake.id;
        preyDist = dist;
        preyX = other.snake.x;
        preyY = other.snake.y;
        preyAngle = other.snake.angle;
        preySpeed = other.snake.speed;
      }
      if (
        this.archetype === 'hunter' &&
        !isPredator &&
        (isPrey || other.snake.length < selfMass) &&
        dist <= THREAT_RADIUS &&
        dist < targetDist
      ) {
        targetId = other.snake.id;
        targetDist = dist;
        targetX = other.snake.x;
        targetY = other.snake.y;
        targetAngle = other.snake.angle;
        targetSpeed = other.snake.speed;
      }
      if (
        this.archetype === 'ambusher' &&
        !isPredator &&
        dist <= AMBUSHER_RADIUS &&
        other.snake.length > largestMass
      ) {
        largestMass = other.snake.length;
        largestId = other.snake.id;
        largestX = other.snake.x;
        largestY = other.snake.y;
        largestAngle = other.snake.angle;
      }
    }
    this.lastPreyId = preyId;
    this.lastPredatorId = predatorId;

    // Хищник-хобби: любая змея на ≥2 уровня выше преследует ближайшую добычу.
    if (preyId >= 0 && this.archetype !== 'hunter' && this.archetype !== 'ambusher') {
      targetId = preyId;
      targetDist = preyDist;
      targetX = preyX;
      targetY = preyY;
      targetAngle = preyAngle;
      targetSpeed = preySpeed;
    }

    if (this.archetype === 'ambusher' && largestMass >= 0) {
      targetId = largestId;
      targetX = largestX;
      targetY = largestY;
      targetAngle = largestAngle;
      targetDist = Math.sqrt((largestX - x) * (largestX - x) + (largestY - y) * (largestY - y));
    }

    let targetPointX = 0;
    let targetPointY = 0;
    if (this.archetype === 'hunter' && targetId >= 0) {
      targetPointX = targetX + Math.cos(targetAngle) * targetSpeed * 0.5;
      targetPointY = targetY + Math.sin(targetAngle) * targetSpeed * 0.5;
    } else if (this.archetype === 'ambusher' && largestMass >= 0) {
      targetPointX = largestX + Math.cos(largestAngle) * 120;
      targetPointY = largestY + Math.sin(largestAngle) * 120;
    }

    // Hunter без более слабой цели ведёт себя как survivor.
    const role: BotArchetype =
      this.archetype === 'hunter' && targetId < 0 ? 'survivor' : this.archetype;
    const lootWeight =
      role === 'collector' ? 2.2 : role === 'survivor' ? 0.9 : role === 'ambusher' ? 0.7 : 0.5;

    const probeRadius = snake.headRadius * 1.3;
    const currentAngle = snake.angle;
    let bestScore = -Infinity;
    let bestAngle = currentAngle;
    let anyClear = false;

    for (let c = 0; c < CANDIDATE_OFFSETS.length; c++) {
      const offset = CANDIDATE_OFFSETS[c] as number;
      const desired = currentAngle + offset;
      const cos = Math.cos(desired);
      const sin = Math.sin(desired);
      let score = -Math.abs(offset) * 1.5;
      let blocked = false;

      for (let p = 0; p < PROBE_DISTANCES.length; p++) {
        const distance = PROBE_DISTANCES[p] as number;
        const px = x + cos * distance;
        const py = y + sin * distance;
        const hits = ctx.bodies.hitTestAll(px, py, probeRadius, selfId, this.ownerBuffer);
        if (hits > 0) {
          blocked = true;
          score -= 300 + (180 - distance) * 2 + hits * 40;
        }
        const edge = ctx.arena.distanceToEdge(px, py);
        if (edge < 80) {
          blocked = true;
          score -= 500 + (80 - edge) * 3;
        }
      }

      if (!blocked) anyClear = true;

      if (hasLoot) {
        const lootAngle = Math.atan2(lootY - y, lootX - x);
        const align = Math.cos(wrapDelta(desired, lootAngle));
        score += lootWeight * align * 90 * (1 - Math.sqrt(lootDist) / 1200);
      }

      if (this.archetype === 'hunter' && targetId >= 0) {
        const interceptAngle = Math.atan2(targetPointY - y, targetPointX - x);
        score += Math.cos(wrapDelta(desired, interceptAngle)) * 150;
      } else if (this.archetype === 'ambusher' && largestMass >= 0) {
        const cutAngle = Math.atan2(targetPointY - y, targetPointX - x);
        score += Math.cos(wrapDelta(desired, cutAngle)) * 130;
      }

      if (preyId >= 0 && this.archetype !== 'hunter' && this.archetype !== 'ambusher') {
        const preyAngleTo = Math.atan2(preyY - y, preyX - x);
        score += Math.cos(wrapDelta(desired, preyAngleTo)) * 80 * Math.max(0, 1 - preyDist / 900);
      }

      if (hasThreat) {
        const awayAngle = Math.atan2(y - threatY, x - threatX);
        const flee = Math.cos(wrapDelta(desired, awayAngle));
        if (role === 'survivor' || threatIsPredator) {
          score += flee * (threatIsPredator ? 100 : 70) * Math.max(0, 1 - threatDist / 550);
        }
        if (threatDist < 220) {
          score += flee * (threatIsPredator ? 90 : 60);
        }
      }

      if (offset === 0) score += 3;

      if (score > bestScore) {
        bestScore = score;
        bestAngle = desired;
      }
    }

    this.lastTargetId = targetId;
    if (targetId >= 0 && targetDist < 450 && actor.energy > 60 && (this.decisionCount & 7) === 0) {
      this.boostTimer = 0.3;
      actor.boostWanted = true;
    }

    if (!anyClear) {
      let escapeAngle: number;
      if (hasThreat) {
        escapeAngle = Math.atan2(y - threatY, x - threatX);
      } else {
        escapeAngle = Math.atan2(-y, -x);
      }
      this.lastSteerAngle = escapeAngle;
      snake.steerTo(escapeAngle);
      return;
    }

    this.lastSteerAngle = bestAngle;
    snake.steerTo(bestAngle);
  }
}

/** Кратчайшая разница углов без импорта ядра в горячий цикл. */
function wrapDelta(from: number, to: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta <= -Math.PI) delta += Math.PI * 2;
  return delta;
}
