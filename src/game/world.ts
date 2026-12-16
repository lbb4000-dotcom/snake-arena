/**
 * World — игровой слой поверх ядра: шаг симуляции, коллизии,
 * поедание лута, смерти, респавн, крио, события, режимы (classic/treasure/
 * campaign), боссы, мины и пополнение запасов.
 * step() и stateHash() детерминированы; step() без аллокаций.
 */
import { Rng } from '../core/rng';
import { Arena } from '../core/arena';
import { BodyGrid } from '../core/body-grid';
import { wrapAngle } from '../core/math';
import { circleArenaOverlap } from '../core/collision';
import type { SnakeConfig } from '../core/snake';
import { Actor, ACTOR_DEFAULT_SPEED, ACTOR_START_LENGTH, RESPAWN_DELAY } from './actor';
import { LootPool, LOOT_CAPACITY, crystalRadius } from './loot';
import type { FoodSet, LootItem } from './loot';
import { DropSystem } from './drop';
import { MagnetSystem } from './magnet';
import { Leaderboard } from './leaderboard';
import { BotBrain } from './bot';
import type { BotContext } from './bot';
import { POTION_COUNT, potionKindAt } from './potions';
import {
  BOOST_MIN_LENGTH,
  BOOST_OVERLOAD_LENGTH_COST,
  BOOST_START_ENERGY,
} from './boost';
import { COMPRESSION_DURATION, EventDirector, TREASURE_DURATION } from './events';
import type { ChestState, EventKind, EventState } from './events';
import { BOUNTY_MULTIPLIER } from './events';
import {
  BOSS_CONTACT_BOUNCE,
  BOSS_CONTACT_COINS,
  BOSS_CONTACT_CRYSTALS,
  BOSS_CONTACT_CRYSTAL_MASS,
  BOSS_EXPLOSION_COINS,
  BOSS_EXPLOSION_CRYSTAL_MASS,
  BOSS_EXPLOSION_MASS,
  bossAttackCode,
  bossKindCode,
  createBossState,
} from './boss';
import type { Boss, BossContext, BossState } from './boss';
import { BOSS_COUNT, BossEffects, PUDDLE_SLOW_FACTOR, spawnBoss as createBoss } from './bosses';
import { MineSystem } from './mines';
import type { MinesState } from './mines';
import { SignalBuffer, SIGNAL_CAPACITY } from './signals';
import {
  CAMPAIGN_BOSS_ENTRY_INVULN,
  CAMPAIGN_BOSS_SPAWN_DISTANCE,
  CAMPAIGN_LEVEL_COUNT,
  CAMPAIGN_LEVEL_START_INVULN,
  CAMPAIGN_MAX_BOTS,
  CAMPAIGN_RESPAWN_INVULN,
  CAMPAIGN_SCORE_REWARD,
  CAMPAIGN_SIREN_DURATION,
  CAMPAIGN_TRANSITION_BOSS,
  CAMPAIGN_TRANSITION_SIREN,
  CAMPAIGN_TRANSITION_VICTORY_END,
  Campaign,
  campaignLevelData,
  campaignPhaseCode,
  createCampaignState,
} from './campaign';
import type { CampaignPhase, CampaignState } from './campaign';
import {
  createBossEffectsVisualState,
  createBossVisualState,
  createEventVisualState,
  createHudState,
  createImpactVisualState,
} from './visual';
import type {
  BossEffectsVisualState,
  BossVisualState,
  EventVisualState,
  HudState,
  ImpactVisualState,
} from './visual';
import { EVOLUTION_BASE_THICKNESS, lengthAfterLevelLoss } from './evolution';
import { ImpactPopupPool, LEVEL_LOSS_FLASH_DURATION } from './impact';

export type GameMode = 'classic' | 'treasure' | 'campaign';

export interface WorldOptions {
  seed: number;
  arenaRadius?: number;
  botCount?: number;
  lootTarget?: number;
  foodSet?: FoodSet;
  mode?: GameMode;
  /** Стартовый уровень кампании 1..6; по умолчанию 1. */
  campaignLevel?: number;
  /** Стартовая длина игрока в px (апгрейд `startLength`); по умолчанию 240. */
  startLength?: number;
  /** Множитель базовой скорости игрока (апгрейд `speed`); по умолчанию 1. */
  speedScale?: number;
  /** Множитель радиуса/скорости магнита (апгрейд `magnet`); по умолчанию 1. */
  magnetScale?: number;
  /** Множитель длительности зелий/щита (апгрейд `effects`); по умолчанию 1. */
  effectScale?: number;
}

/** Применяемые к миру эффекты гаража (см. `src/game/upgrades.ts`). */
export interface WorldUpgradeEffects {
  startLength: number;
  speedScale: number;
  magnetScale: number;
  effectScale: number;
}

interface WorldUpgradeState {
  startLength: number;
  speedScale: number;
  magnetScale: number;
  effectScale: number;
}

function sanitizeScale(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : 1;
}

function sanitizeStartLength(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : ACTOR_START_LENGTH;
}

export const DEFAULT_ARENA_RADIUS = 2800;
export const DEFAULT_BOT_COUNT = 15;
export const DEFAULT_LOOT_TARGET = 520;
/** Запас BodyGrid в World: 16 акторов, босс и змеёныши без переполнения. */
export const BODY_GRID_MAX_POINTS = 49152;
export const BODY_GRID_MAX_OWNERS = 80;
const MAX_STEP_DT = 0.05;
const LOOT_REFILL_PER_SEC = 40;
const LEADERBOARD_INTERVAL = 0.25;
const SPACING_MARGIN = 260;
const EAT_RANGE = 16;
const CRYO_RADIUS = 450;
const TREASURE_LOOT_MULTIPLIER = 2;
const BOSS_SPAWN_FRACTION = 0.72;
const BOSS_DROP_JITTER = 24;
const BOSS_COIN_JITTER = 18;
const BOSS_EXPLOSION_JITTER = 240;
const BOSS_EXPLOSION_COIN_JITTER = 280;
const LEVEL_LOSS_CRYSTALS_MIN = 8;
const LEVEL_LOSS_CRYSTALS_MAX = 10;
const LEVEL_LOSS_CRYSTAL_MASS = 2;
const LEVEL_LOSS_DROP_RADIUS_MIN = 70;
const LEVEL_LOSS_DROP_RADIUS_MAX = 150;
const TAU = Math.PI * 2;

export interface TreasureResult {
  score: number;
  mass: number;
  rank: number;
  kills: number;
  /** Взятые сюрпризы-сундуки. */
  chests: number;
  /** Очки за побеждённых врагов. */
  killScore: number;
  /** Очки за взятые сюрпризы. */
  chestScore: number;
  /** Очки за лут и прочие награды. */
  lootScore: number;
  /** Длительность забега на время, секунды. */
  timePlayed: number;
}

/** Строка таблицы лидеров Blitz (сортировка по очкам). */
export interface BlitzStanding {
  id: number;
  isPlayer: boolean;
  score: number;
  mass: number;
  kills: number;
  chests: number;
  rank: number;
}

/** Параметры подрезки хвоста при столкновении (не насмерть). */
export const TAIL_CUT_FRACTION = 0.25;
export const TAIL_CUT_MIN_CUT = 30;
export const TAIL_CUT_MIN_LENGTH = 60;
export const TAIL_CUT_INVULN = 1;
export const HEAD_ON_TIE_BOTH_DIE = true;

export class World {
  readonly arena: Arena;
  readonly player: Actor;
  readonly loot: LootPool;
  readonly leaderboard: Leaderboard;
  readonly rng: Rng;
  readonly bodies: BodyGrid;
  readonly mode: GameMode;
  /** Сигналы игровых событий для звука/вибрации (аддитивно, zero-GC). */
  readonly signals: SignalBuffer;

  private foodSetValue: FoodSet;
  private readonly upgradeState: WorldUpgradeState = {
    startLength: ACTOR_START_LENGTH,
    speedScale: 1,
    magnetScale: 1,
    effectScale: 1,
  };

  private timeValue = 0;
  private playerSteer = 0;
  private playerBoost = false;
  private leaderboardTimer = 0;
  private ambientBudget = 0;
  private deadCount = 0;
  private finishedValue = false;
  private treasureTimeLeft = 0;
  private lootTargetValue: number;
  private readonly treasureResult: TreasureResult = {
    score: 0,
    mass: 0,
    rank: 0,
    kills: 0,
    chests: 0,
    killScore: 0,
    chestScore: 0,
    lootScore: 0,
    timePlayed: 0,
  };
  private readonly blitzStandingsValue: BlitzStanding[] = [];

  /** Предсозданные акторы: первые 1 + botCount видны, остальные ждут уровня. */
  private readonly allActors: readonly Actor[];
  /** Видимый срез allActors; длина меняется на фазах кампании (zero-GC). */
  private readonly actorsValue: Actor[];

  private readonly dropSystem: DropSystem;
  private readonly magnetSystem: MagnetSystem;
  private readonly botContext: BotContext;
  private readonly spawnPoint: { x: number; y: number };
  private readonly clampPoint: { x: number; y: number };
  private readonly bouncePoint: { x: number; y: number };
  private readonly tailPoint: { x: number; y: number };
  private readonly bounceConfig: SnakeConfig;
  private readonly levelConfig: SnakeConfig;
  private readonly deadIndices: Int32Array;
  private readonly deadKillers: Int32Array;
  private readonly eatBuffer: Int32Array;
  private readonly ownerBuffer: Int32Array;
  private readonly hashFloat: Float64Array;
  private readonly hashBits: Uint32Array;

  private readonly eventDirector: EventDirector;

  private bossValue: Boss | null = null;
  private bossDefeatedValue = false;
  /** Эффекты атак боссов; публично для UI/тестов и диагностики. */
  readonly bossEffects: BossEffects;
  /** Пул энерго-мин; публично для UI/тестов и кампании. */
  readonly mines: MineSystem;
  private readonly bossContext: BossContext;
  private readonly bossStateValue: BossState;
  private readonly bossVisualValue: BossVisualState;
  private readonly bossEffectsVisualValue: BossEffectsVisualState;
  private readonly eventVisualValue: EventVisualState;
  private readonly hudValue: HudState;
  private readonly bossDropPoint: { x: number; y: number };

  /** Пул всплывающих боевых текстов (этап 7А, zero-GC). */
  private readonly impactPopups = new ImpactPopupPool();
  private readonly impactVisualValue: ImpactVisualState;
  private bossImpactSerialValue = 0;
  private bossImpactTimeValue = 0;
  private levelLossFlashTimerValue = 0;
  private levelLossFlashSerialValue = 0;
  private levelLossDropCountValue = 0;

  /** Кампания 3Б-2; null в classic/treasure. */
  private campaign: Campaign | null = null;
  /** Шесть предсозданных боссов: без аллокаций в шаге кампании. */
  private readonly campaignBosses: readonly Boss[];
  private readonly emptyCampaignState: CampaignState;
  private levelStartScore = 0;
  private levelStartKills = 0;

  constructor(options: WorldOptions) {
    const mode = options.mode ?? 'classic';
    if (mode !== 'classic' && mode !== 'treasure' && mode !== 'campaign') {
      throw new RangeError(`World: режим "${String(mode)}" не поддерживается`);
    }
    const campaignData =
      mode === 'campaign' ? campaignLevelData(options.campaignLevel ?? 1) : null;
    const botCount =
      campaignData === null ? options.botCount ?? DEFAULT_BOT_COUNT : campaignData.botCount;
    if (!Number.isInteger(botCount) || botCount < 0) {
      throw new RangeError(`World: botCount должен быть целым >= 0, получено ${botCount}`);
    }
    const lootTarget =
      campaignData === null ? options.lootTarget ?? DEFAULT_LOOT_TARGET : campaignData.lootTarget;
    if (!Number.isInteger(lootTarget) || lootTarget < 0) {
      throw new RangeError(`World: lootTarget должен быть целым >= 0, получено ${lootTarget}`);
    }
    const arenaRadius =
      campaignData === null ? options.arenaRadius ?? DEFAULT_ARENA_RADIUS : campaignData.arenaRadius;

    this.mode = mode;
    this.foodSetValue = options.foodSet ?? 'crystals';
    this.upgradeState.startLength = sanitizeStartLength(options.startLength);
    this.upgradeState.speedScale = sanitizeScale(options.speedScale);
    this.upgradeState.magnetScale = sanitizeScale(options.magnetScale);
    this.upgradeState.effectScale = sanitizeScale(options.effectScale);
    this.lootTargetValue =
      mode === 'treasure'
        ? Math.min(LOOT_CAPACITY, lootTarget * TREASURE_LOOT_MULTIPLIER)
        : lootTarget;
    this.rng = new Rng(options.seed);
    this.arena = new Arena(arenaRadius);
    this.bodies = new BodyGrid(128, BODY_GRID_MAX_POINTS, BODY_GRID_MAX_OWNERS);
    this.loot = new LootPool(this.foodSetValue, LOOT_CAPACITY);
    this.leaderboard = new Leaderboard();
    this.signals = new SignalBuffer(SIGNAL_CAPACITY);
    if (mode === 'treasure') this.treasureTimeLeft = TREASURE_DURATION;

    this.spawnPoint = { x: 0, y: 0 };
    this.clampPoint = { x: 0, y: 0 };
    this.bouncePoint = { x: 0, y: 0 };
    this.tailPoint = { x: 0, y: 0 };
    this.bounceConfig = {
      x: 0,
      y: 0,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: 0,
      startLength: 0,
    };
    this.levelConfig = {
      x: 0,
      y: 0,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: 0,
      startLength: 0,
    };

    const maxBotCount = mode === 'campaign' ? Math.max(CAMPAIGN_MAX_BOTS, botCount) : botCount;
    const actorCount = maxBotCount + 1;
    const visibleCount = botCount + 1;
    const visible = new Array<Actor>(visibleCount);
    this.actorsValue = visible;
    this.deadIndices = new Int32Array(actorCount);
    this.deadKillers = new Int32Array(actorCount);
    this.eatBuffer = new Int32Array(64);
    this.ownerBuffer = new Int32Array(64);
    this.hashFloat = new Float64Array(1);
    this.hashBits = new Uint32Array(this.hashFloat.buffer);

    const allActors = new Array<Actor>(actorCount);
    this.allActors = allActors;
    for (let id = 0; id < actorCount; id++) {
      const actor = this.createActor(id, id === 0);
      if (id > 0) actor.brain = new BotBrain(id, options.seed);
      allActors[id] = actor;
      if (id < visibleCount) visible[id] = actor;
    }
    const player = allActors[0] as Actor;
    this.player = player;
    this.playerSteer = player.snake.angle;

    this.dropSystem = new DropSystem();
    this.magnetSystem = new MagnetSystem();
    this.magnetSystem.configure(this.upgradeState.magnetScale);
    this.botContext = {
      arena: this.arena,
      bodies: this.bodies,
      loot: this.loot,
      actors: visible,
      time: 0,
    };

    this.eventDirector = new EventDirector(
      this.rng,
      this.arena,
      visible,
      this.player,
      this.loot,
      mode === 'treasure' ? 'treasure' : 'classic',
      this.signals,
    );

    this.bossEffects = new BossEffects();
    this.mines = new MineSystem();
    this.bossContext = {
      arena: this.arena,
      rng: this.rng,
      player: this.player,
      loot: this.loot,
      effects: this.bossEffects,
      time: 0,
    };
    this.bossStateValue = createBossState();
    this.bossVisualValue = createBossVisualState();
    this.bossEffectsVisualValue = createBossEffectsVisualState();
    this.eventVisualValue = createEventVisualState();
    this.hudValue = createHudState();
    this.impactVisualValue = createImpactVisualState();
    this.bossDropPoint = { x: 0, y: 0 };
    this.emptyCampaignState = createCampaignState();

    const bosses = new Array<Boss>(mode === 'campaign' ? BOSS_COUNT : 0);
    if (mode === 'campaign') {
      for (let index = 0; index < BOSS_COUNT; index++) {
        bosses[index] = createBoss(index, 0, 0, 0, 0);
      }
    }
    this.campaignBosses = bosses;

    if (mode === 'campaign') {
      this.startCampaign(campaignData === null ? 1 : campaignData.index);
    } else {
      this.spawnLoot(this.lootTargetValue);
      this.leaderboard.update(this.actorsValue, player, mode === 'treasure');
    }
  }

  /** Видимые акторы текущего уровня (геттер вместо изменяемого массива). */
  get actors(): readonly Actor[] {
    return this.actorsValue;
  }

  /** Текущий набор еды; влияет на новые предметы лута. */
  get foodSet(): FoodSet {
    return this.foodSetValue;
  }

  /** Смена набора еды из гаража: новые предметы используют новый вид. */
  setFoodSet(foodSet: FoodSet): void {
    this.foodSetValue = foodSet;
    this.loot.setFoodSet(foodSet);
  }

  /**
   * Применение эффектов гаража: скорость и стартовая длина игрока, масштаб
   * магнита, длительность зелий/щита. Текущая длина не меняется — апгрейд
   * действует на старт и последующие респавны.
   */
  applyUpgradeEffects(effects: WorldUpgradeEffects): void {
    this.upgradeState.startLength = sanitizeStartLength(effects.startLength);
    this.upgradeState.speedScale = sanitizeScale(effects.speedScale);
    this.upgradeState.magnetScale = sanitizeScale(effects.magnetScale);
    this.upgradeState.effectScale = sanitizeScale(effects.effectScale);
    const player = this.player;
    player.baseSpeed = ACTOR_DEFAULT_SPEED * this.upgradeState.speedScale;
    player.startLength = this.upgradeState.startLength;
    player.invulnScale = this.upgradeState.effectScale;
    player.effects.durationScale = this.upgradeState.effectScale;
    this.magnetSystem.configure(this.upgradeState.magnetScale);
  }

  /** Снимок текущих эффектов гаража (для UI/тестов). */
  get upgradeEffects(): WorldUpgradeEffects {
    return {
      startLength: this.upgradeState.startLength,
      speedScale: this.upgradeState.speedScale,
      magnetScale: this.upgradeState.magnetScale,
      effectScale: this.upgradeState.effectScale,
    };
  }

  /** Цель живого лута; в кампании меняется вместе с уровнем. */
  get lootTarget(): number {
    return this.lootTargetValue;
  }

  get time(): number {
    return this.timeValue;
  }

  /** Остаток блиц-таймера; 0 в classic (таймера нет). */
  get timeLeft(): number {
    return this.treasureTimeLeft;
  }

  /** Мир завершён (только режим treasure; classic бесконечен). */
  get finished(): boolean {
    return this.finishedValue;
  }

  /** Итог блиц-режима; в classic содержит нули. */
  get result(): TreasureResult {
    return this.treasureResult;
  }

  /** Таблица лидеров Blitz (заполняется при завершении времени). */
  get blitzStandings(): readonly BlitzStanding[] {
    return this.blitzStandingsValue;
  }

  get eventState(): EventState {
    return this.eventDirector.eventState;
  }

  get chestState(): ChestState {
    return this.eventDirector.chestState;
  }

  /** Текущий босс или null; после поражения объект остаётся для взрыва/UI. */
  get boss(): Boss | null {
    return this.bossValue;
  }

  /** Снимок босса для UI (объект переиспользуется). */
  get bossState(): BossState {
    const boss = this.bossValue;
    return boss === null ? this.bossStateValue : boss.state;
  }

  /**
   * Расширенный снимок босса для рендера (объект переиспользуется):
   * тело, телеграф, зафиксированный угол, броня, фаза и шлейф фантома.
   */
  get bossVisualState(): BossVisualState {
    const value = this.bossVisualValue;
    const boss = this.bossValue;
    if (boss === null) {
      value.active = false;
      value.kind = '';
      value.x = 0;
      value.y = 0;
      value.angle = 0;
      value.length = 0;
      value.armor = 0;
      value.maxArmor = 0;
      value.phase = 0;
      value.attackKind = 'idle';
      value.telegraph = 0;
      value.aimAngle = 0;
      value.afterimage = false;
      value.invulnUntil = 0;
      value.defeated = false;
      value.stun = 0;
      value.defeatTimer = 0;
      value.defeatElapsed = 0;
      value.defeatBursts = 0;
      return value;
    }
    value.active = boss.alive && !boss.defeated;
    value.kind = boss.kind;
    value.x = boss.snake.x;
    value.y = boss.snake.y;
    value.angle = boss.snake.angle;
    value.length = boss.snake.length;
    value.armor = boss.armor;
    value.maxArmor = boss.maxArmor;
    value.phase = boss.phase;
    value.attackKind = boss.attackKind;
    value.telegraph = boss.telegraph;
    value.aimAngle = boss.aimAngle;
    value.afterimage = boss.afterimage;
    value.invulnUntil = boss.invulnUntil;
    value.defeated = boss.defeated;
    value.stun = boss.stun;
    value.defeatTimer = boss.defeatTimer;
    value.defeatElapsed = boss.defeatElapsed;
    value.defeatBursts = boss.defeatBursts;
    return value;
  }

  /** Снимок пулов лужи/снарядов/змеёнышей/мин (объект переиспользуется). */
  get bossEffectsVisualState(): BossEffectsVisualState {
    const value = this.bossEffectsVisualValue;
    const effects = this.bossEffects;
    const time = this.timeValue;

    let puddleCount = 0;
    for (let i = 0; i < effects.puddles.pool.capacity; i++) {
      const puddle = effects.puddles.pool.getAt(i);
      if (!puddle.active) continue;
      const out = value.puddles[puddleCount];
      if (out === undefined) break;
      out.x = puddle.x;
      out.y = puddle.y;
      out.radius = puddle.radius;
      out.age = Math.max(0, time - puddle.bornAt);
      puddleCount++;
    }
    value.puddleCount = puddleCount;

    let projectileCount = 0;
    for (let i = 0; i < effects.projectiles.pool.capacity; i++) {
      const projectile = effects.projectiles.pool.getAt(i);
      if (!projectile.active) continue;
      const out = value.projectiles[projectileCount];
      if (out === undefined) break;
      out.x = projectile.x;
      out.y = projectile.y;
      out.angle = Math.atan2(projectile.vy, projectile.vx);
      projectileCount++;
    }
    value.projectileCount = projectileCount;

    let youngCount = 0;
    for (let i = 0; i < effects.young.pool.capacity; i++) {
      const young = effects.young.pool.getAt(i);
      if (!young.active) continue;
      const out = value.young[youngCount];
      if (out === undefined) break;
      out.x = young.snake.x;
      out.y = young.snake.y;
      out.angle = young.snake.angle;
      out.thickness = young.snake.thickness;
      out.alive = true;
      youngCount++;
    }
    value.youngCount = youngCount;

    let mineCount = 0;
    for (let i = 0; i < this.mines.pool.capacity; i++) {
      const mine = this.mines.pool.getAt(i);
      if (!mine.active) continue;
      const out = value.mines[mineCount];
      if (out === undefined) break;
      out.x = mine.x;
      out.y = mine.y;
      out.radius = mine.radius;
      out.pulse = mine.pulse;
      mineCount++;
    }
    value.mineCount = mineCount;
    return value;
  }

  /** Снимок событий, меток, сундука, сжатия и радара лута. */
  get eventVisualState(): EventVisualState {
    const value = this.eventVisualValue;
    const events = this.eventDirector;
    const chest = events.chestState;
    const compressionActive = events.isCompressionActive();
    const bountyActive = events.isBountyActive();

    value.activeKind = events.activeKind;
    value.bannerKind = events.bannerKind;
    value.bannerTimer = events.bannerTimer;
    value.bannerTitle = events.bannerTitle;
    value.bannerSubtitle = events.bannerSubtitle;
    value.markerX = events.markerX;
    value.markerY = events.markerY;
    value.markerKind = events.markerKind;
    value.compressionActive = compressionActive;
    value.compressionRadius = compressionActive ? this.arena.radius : 0;
    value.compressionTargetRadius = compressionActive
      ? events.compressionTargetRadiusValue
      : 0;
    value.compressionProgress = compressionActive
      ? Math.min(1, events.compressionTimer / COMPRESSION_DURATION)
      : 0;
    value.chestActive = chest.active;
    value.chestX = chest.x;
    value.chestY = chest.y;
    value.chestProgress = chest.progress;
    value.chestWrapped = chest.wrapped;
    value.bountyActive = bountyActive;
    value.bountyId = bountyActive ? events.getBountyTargetId() : -1;
    value.bountyX = bountyActive ? events.markerX : 0;
    value.bountyY = bountyActive ? events.markerY : 0;
    value.lootRadar = this.player.effects.lootRadar;
    return value;
  }

  /** Снимок для HUD: режим, блиц, кампания, жизни и броня босса. */
  get hudState(): HudState {
    const value = this.hudValue;
    const boss = this.bossValue;
    value.mode = this.mode;
    value.timeLeft = this.treasureTimeLeft;
    value.campaignLevel = this.campaignLevel;
    value.campaignPhase = this.campaignPhase;
    value.massProgress = this.massProgress;
    value.lives = this.lives;
    value.sirenTimer = this.sirenTimer;
    value.bossActive = boss !== null && boss.alive && !boss.defeated;
    value.bossArmor = boss === null ? 0 : boss.armor;
    value.bossMaxArmor = boss === null ? 0 : boss.maxArmor;
    value.bossPhase = boss === null ? 0 : boss.phase;
    value.bossDefeated = this.bossDefeatedValue;
    value.bossTitle = boss === null ? '' : boss.definition.title;
    return value;
  }

  /** Снимок боевого импакта и вспышки потери уровня (объект переиспользуется). */
  get impactVisualState(): ImpactVisualState {
    const value = this.impactVisualValue;
    let count = 0;
    const pool = this.impactPopups;
    for (let i = 0; i < pool.capacity; i++) {
      if (!pool.isActive(i)) continue;
      const out = value.popups[count];
      if (out === undefined) break;
      out.code = pool.getCode(i);
      out.x = pool.getX(i);
      out.y = pool.getY(i);
      out.age = pool.getAge(i);
      out.life = pool.getLife(i);
      count++;
    }
    value.popupCount = count;
    value.bossImpactSerial = this.bossImpactSerialValue;
    value.bossImpactTime = this.bossImpactTimeValue;
    value.levelLossFlashTimer = this.levelLossFlashTimerValue;
    value.levelLossFlashSerial = this.levelLossFlashSerialValue;
    value.levelLossDropCount = this.levelLossDropCountValue;
    return value;
  }

  /** Снимок энерго-мин для UI (объект переиспользуется). */
  get minesState(): MinesState {
    return this.mines.snapshot(this.bossValue);
  }

  /** Был ли текущий босс побеждён (сбрасывается при новом спавне). */
  get bossDefeated(): boolean {
    return this.bossDefeatedValue;
  }

  get bountyTargetId(): number {
    return this.eventDirector.getBountyTargetId();
  }

  get isBountyActive(): boolean {
    return this.eventDirector.isBountyActive();
  }

  get isCompressionActive(): boolean {
    return this.eventDirector.isCompressionActive();
  }

  get aliveCount(): number {
    let count = 0;
    for (let i = 0; i < this.actorsValue.length; i++) {
      const actor = this.actorsValue[i] as Actor;
      if (actor.alive) count++;
    }
    return count;
  }

  /** Снимок кампании для UI; в classic/treasure — пустой объект. */
  get campaignState(): CampaignState {
    const campaign = this.campaign;
    return campaign === null ? this.emptyCampaignState : campaign.state;
  }

  /** Номер уровня 1..6; 0 вне кампании. */
  get campaignLevel(): number {
    return this.campaign === null ? 0 : this.campaign.level;
  }

  get campaignPhase(): CampaignPhase {
    return this.campaign === null ? 'collect' : this.campaign.phase;
  }

  /** Прогресс набора массы 0..1: вне кампании 0, после collect в кампании 1. */
  get massProgress(): number {
    return this.campaign === null ? 0 : this.campaign.massProgress;
  }

  get lives(): number {
    return this.campaign === null ? 0 : this.campaign.lives;
  }

  get sirenTimer(): number {
    return this.campaign === null ? 0 : this.campaign.sirenTimer;
  }

  get victoryTimer(): number {
    return this.campaign === null ? 0 : this.campaign.victoryTimer;
  }

  get levelCoins(): number {
    return this.campaign === null ? 0 : this.campaign.levelCoins;
  }

  get campaignCoins(): number {
    return this.campaign === null ? 0 : this.campaign.campaignCoins;
  }

  get campaignComplete(): boolean {
    return this.campaign === null ? false : this.campaign.campaignComplete;
  }

  get campaignLevelComplete(): boolean {
    return this.campaign === null ? false : this.campaign.levelComplete;
  }

  get campaignFanfare(): boolean {
    return this.campaign === null ? false : this.campaign.fanfare;
  }

  /** Индекс босса текущего уровня (0..5); -1 вне кампании. */
  get bossIndex(): number {
    return this.campaign === null ? -1 : this.campaign.bossIndex;
  }

  /** Название босса текущего уровня; пустая строка вне кампании. */
  get campaignBossTitle(): string {
    return this.campaign === null ? '' : this.campaign.levelData.bossTitle;
  }

  /**
   * Немедленный запуск события (тесты, отладка). В кампании доступен только
   * в фазе collect; штатное расписание по-прежнему идёт через взвешенный
   * выбор в rng.
   */
  startEvent(kind: EventKind): void {
    if (this.finishedValue) return;
    if (this.mode === 'campaign' && this.campaignPhase !== 'collect') return;
    this.eventDirector.startEvent(kind, this.timeValue);
  }

  /**
   * Старт кампании с указанного уровня 1..6: сбрасывает монеты кампании,
   * очки игрока и загружает уровень (арена, лут, боты, события).
   */
  startCampaign(level = 1): void {
    if (this.mode !== 'campaign') {
      throw new RangeError(
        'World.startCampaign: метод доступен только в режиме "campaign"',
      );
    }
    const data = campaignLevelData(level);
    if (this.campaign === null) this.campaign = new Campaign(data.index);
    else this.campaign.startCampaign(data.index);
    this.player.score = 0;
    this.player.kills = 0;
    this.player.chests = 0;
    this.player.killScore = 0;
    this.player.chestScore = 0;
    this.applyCampaignLevel();
  }

  /**
   * Полный сброс текущего уровня после поражения (или по кнопке «Заново»):
   * collect, 3 жизни, акторы/лут/события/босс заново, счёт уровня — как в его начале.
   */
  restartLevel(): void {
    if (this.mode !== 'campaign' || this.campaign === null) {
      throw new RangeError(
        'World.restartLevel: метод доступен только в режиме "campaign"',
      );
    }
    this.campaign.restartLevel();
    this.player.score = this.levelStartScore;
    this.player.kills = this.levelStartKills;
    this.applyCampaignLevel();
  }

  /**
   * Загрузка уровня кампании на уже существующих объектах: радиус арены,
   * цель лута, видимые акторы, босс, события и лидерборд. Вызывается из
   * конструктора, startCampaign, restartLevel и перехода victory → уровень.
   */
  private applyCampaignLevel(): void {
    const campaign = this.campaign;
    if (campaign === null) return;
    const data = campaign.levelData;
    this.arena.radius = data.arenaRadius;
    this.lootTargetValue = data.lootTarget;

    const count = data.botCount + 1;
    const actors = this.actorsValue;
    if (actors.length !== count) actors.length = count;
    for (let i = 0; i < count; i++) {
      const actor = this.allActors[i];
      if (actor === undefined) {
        throw new RangeError(
          `World.applyCampaignLevel: нет предсозданного актора ${i} для уровня ${data.index}`,
        );
      }
      actors[i] = actor;
    }
    for (let i = count; i < this.allActors.length; i++) {
      const hidden = this.allActors[i];
      if (hidden === undefined || hidden.isPlayer) continue;
      hidden.alive = false;
      hidden.respawnIn = 0;
      hidden.freeBoost = false;
      hidden.boostActive = false;
      hidden.boostWanted = false;
    }

    this.resetCampaignPlayer();
    for (let i = 1; i < count; i++) {
      const bot = actors[i] as Actor;
      const angle = this.findSpawnPoint(i);
      this.resetCampaignBot(bot, this.spawnPoint.x, this.spawnPoint.y, angle);
    }

    this.bossValue = null;
    this.bossDefeatedValue = false;
    this.bossEffects.clear();
    this.mines.clear();
    this.impactPopups.clear();
    this.levelLossFlashTimerValue = 0;
    this.levelLossDropCountValue = 0;

    this.loot.clear();
    this.spawnLoot(data.lootTarget);

    this.eventDirector.reset(this.timeValue);
    this.leaderboard.update(actors, this.player);
    this.playerSteer = this.player.snake.angle;
    this.playerBoost = false;
    campaign.updateMass(this.player.snake.length);
    this.levelStartScore = this.player.score;
    this.levelStartKills = this.player.kills;
  }

  /** Игрок на старте уровня: центр, стартовая длина, 1.5 с неуязвимости. */
  private resetCampaignPlayer(): void {
    const player = this.player;
    const config = this.levelConfig;
    config.x = 0;
    config.y = 0;
    config.angle = 0;
    config.speed = player.baseSpeed;
    config.turnRate = player.baseTurnRate;
    config.thickness = EVOLUTION_BASE_THICKNESS;
    config.startLength = player.startLength;
    player.snake.reset(config);
    player.syncEvolution();
    player.alive = true;
    player.respawnIn = 0;
    player.shieldCharges = 0;
    player.freeBoost = false;
    player.boostActive = false;
    player.boostWanted = false;
    player.overloadTimer = 0;
    player.pendingOverload = 0;
    player.invulnUntil = this.timeValue + CAMPAIGN_LEVEL_START_INVULN;
    player.slowUntil = 0;
    player.terrainSlow = 1;
    player.dropDone = false;
    player.chests = 0;
    player.killScore = 0;
    player.chestScore = 0;
    player.energy = BOOST_START_ENERGY;
    player.effects.clear();
  }

  /** Бот на старте уровня: без аллокаций, очки и эффекты сброшены. */
  private resetCampaignBot(bot: Actor, x: number, y: number, angle: number): void {
    const config = this.levelConfig;
    config.x = x;
    config.y = y;
    config.angle = angle;
    config.speed = bot.baseSpeed;
    config.turnRate = bot.baseTurnRate;
    config.thickness = EVOLUTION_BASE_THICKNESS;
    config.startLength = ACTOR_START_LENGTH;
    bot.snake.reset(config);
    bot.syncEvolution();
    bot.score = 0;
    bot.kills = 0;
    bot.chests = 0;
    bot.killScore = 0;
    bot.chestScore = 0;
    bot.alive = true;
    bot.respawnIn = 0;
    bot.shieldCharges = 0;
    bot.freeBoost = false;
    bot.boostActive = false;
    bot.boostWanted = false;
    bot.overloadTimer = 0;
    bot.pendingOverload = 0;
    bot.invulnUntil = this.timeValue + CAMPAIGN_LEVEL_START_INVULN;
    bot.slowUntil = 0;
    bot.terrainSlow = 1;
    bot.dropDone = false;
    bot.energy = BOOST_START_ENERGY;
    bot.effects.clear();
    if (bot.brain !== null) bot.brain.reset();
  }

  /** Обновление фаз кампании до событий и босса.
   * Возвращает true, если шаг нужно завершить: вход босса замирает на один
   * кадр, чтобы точка появления оставалась ровно в 1800 px от игрока.
   */
  private updateCampaign(dt: number): boolean {
    const campaign = this.campaign;
    if (campaign === null) return false;
    const transition = campaign.tick(dt, this.player.snake.length, this.player.alive);
    if (transition === CAMPAIGN_TRANSITION_SIREN) {
      this.hideCampaignBots();
      this.eventDirector.reset(this.timeValue);
      const until = this.timeValue + CAMPAIGN_SIREN_DURATION;
      if (until > this.player.invulnUntil) this.player.invulnUntil = until;
      this.signals.push(
        'siren',
        this.player.snake.x,
        this.player.snake.y,
        campaign.level,
      );
      return false;
    }
    if (transition === CAMPAIGN_TRANSITION_BOSS) {
      this.spawnCampaignBoss();
      return true;
    }
    if (transition === CAMPAIGN_TRANSITION_VICTORY_END) {
      if (campaign.level < CAMPAIGN_LEVEL_COUNT) {
        campaign.startLevel(campaign.level + 1);
        this.applyCampaignLevel();
      } else {
        campaign.beginComplete();
        this.signals.push(
          'victory',
          this.player.snake.x,
          this.player.snake.y,
          campaign.level,
        );
      }
    }
    return false;
  }

  /** Боты «рассеиваются» на сирене: видимый срез сокращается до игрока. */
  private hideCampaignBots(): void {
    const actors = this.actorsValue;
    for (let i = 1; i < actors.length; i++) {
      const bot = actors[i] as Actor;
      bot.alive = false;
      bot.respawnIn = 0;
      bot.freeBoost = false;
      bot.boostActive = false;
      bot.boostWanted = false;
    }
    actors.length = 1;
  }

  /**
   * Босс уровня в 1800 px от игрока по направлению к центру арены.
   * Использует предсозданный объект Boss — в шаге нет аллокаций.
   */
  private spawnCampaignBoss(): void {
    const campaign = this.campaign;
    if (campaign === null) return;
    const player = this.player;
    const px = player.snake.x;
    const py = player.snake.y;
    let dirX = -px;
    let dirY = -py;
    let distance = Math.sqrt(dirX * dirX + dirY * dirY);
    if (distance < 1e-6) {
      const angle = player.snake.angle + Math.PI;
      dirX = Math.cos(angle);
      dirY = Math.sin(angle);
      distance = 1;
    }
    const spawnX = px + (dirX / distance) * CAMPAIGN_BOSS_SPAWN_DISTANCE;
    const spawnY = py + (dirY / distance) * CAMPAIGN_BOSS_SPAWN_DISTANCE;
    const spawnAngle = Math.atan2(py - spawnY, px - spawnX);
    const boss = this.campaignBosses[campaign.bossIndex];
    if (boss === undefined) {
      throw new RangeError(
        `World.spawnCampaignBoss: нет босса с индексом ${campaign.bossIndex}`,
      );
    }
    boss.resetForSpawn(spawnX, spawnY, spawnAngle, this.timeValue);
    this.bossValue = boss;
    this.bossDefeatedValue = false;
    this.bossEffects.clear();
    this.mines.clear();
    this.bossContext.time = this.timeValue;
    const until = this.timeValue + CAMPAIGN_BOSS_ENTRY_INVULN;
    if (until > player.invulnUntil) player.invulnUntil = until;
  }

  /** Победа над боссом → victory, награда и фанфара в том же шаге. */
  private updateCampaignVictory(): void {
    const campaign = this.campaign;
    if (campaign === null || campaign.phase !== 'boss') return;
    if (!this.bossDefeatedValue) return;
    const boss = this.bossValue;
    // 1.2-сек серия взрывов вдоль тела босса до перехода к победе.
    if (boss !== null && boss.defeatTimer > 0) return;
    this.player.score += CAMPAIGN_SCORE_REWARD;
    campaign.beginVictory();
    this.signals.push('victory', this.player.snake.x, this.player.snake.y, campaign.level);
  }

  /** Смерть игрока в кампании: в бою теряется жизнь, в collect — нет. */
  private handleCampaignPlayerDeath(): void {
    const campaign = this.campaign;
    if (campaign === null) return;
    if (campaign.phase !== 'boss') return;
    const lives = campaign.loseLife();
    if (lives <= 0) {
      this.player.respawnIn = 0;
      this.signals.push(
        'defeat',
        this.player.snake.x,
        this.player.snake.y,
        campaign.level,
      );
      return;
    }
    // Этап 7А: смерть с оставшимися жизнями отнимает ровно один уровень
    // эволюции (минимум Ур. 1), роняет 8–10 кристаллов и даёт вспышку.
    const reducedLength = lengthAfterLevelLoss(this.player.snake.length);
    this.levelLossFlashTimerValue = LEVEL_LOSS_FLASH_DURATION;
    this.levelLossFlashSerialValue++;
    this.dropLevelLossCrystals();
    this.respawnCampaignPlayer(CAMPAIGN_RESPAWN_INVULN, reducedLength);
  }

  /** 8–10 кристаллов рядом с точкой возрождения (центр арены). */
  private dropLevelLossCrystals(): void {
    const count = this.rng.int(LEVEL_LOSS_CRYSTALS_MIN, LEVEL_LOSS_CRYSTALS_MAX);
    this.levelLossDropCountValue = count;
    const radius = crystalRadius(LEVEL_LOSS_CRYSTAL_MASS);
    for (let i = 0; i < count; i++) {
      const angle = this.rng.range(0, TAU);
      const distance = this.rng.range(LEVEL_LOSS_DROP_RADIUS_MIN, LEVEL_LOSS_DROP_RADIUS_MAX);
      const x = Math.cos(angle) * distance;
      const y = Math.sin(angle) * distance;
      this.arena.clampInto(x, y, radius + 4, this.bossDropPoint);
      this.loot.spawnCrystal(
        this.bossDropPoint.x,
        this.bossDropPoint.y,
        LEVEL_LOSS_CRYSTAL_MASS,
        LEVEL_LOSS_CRYSTAL_MASS * 10,
        this.timeValue,
      );
    }
  }

  /** Немедленный респавн в центре: очки/убийства сохраняются, броня босса тоже. */
  private respawnCampaignPlayer(invuln: number, startLength = this.player.startLength): void {
    const player = this.player;
    const boss = this.bossValue;
    const config = this.levelConfig;
    config.x = 0;
    config.y = 0;
    // Игрок смотрит на босса из точки респавна, а не от него.
    config.angle =
      boss === null
        ? 0
        : Math.atan2(boss.snake.y - config.y, boss.snake.x - config.x);
    config.speed = player.baseSpeed;
    config.turnRate = player.baseTurnRate;
    config.thickness = EVOLUTION_BASE_THICKNESS;
    config.startLength = startLength;
    player.snake.reset(config);
    player.syncEvolution();
    player.alive = true;
    player.respawnIn = 0;
    player.shieldCharges = 0;
    player.freeBoost = false;
    player.boostActive = false;
    player.boostWanted = false;
    player.overloadTimer = 0;
    player.pendingOverload = 0;
    player.invulnUntil = this.timeValue + invuln;
    player.slowUntil = 0;
    player.terrainSlow = 1;
    player.dropDone = false;
    player.energy = BOOST_START_ENERGY;
    player.effects.clear();
    this.playerSteer = config.angle;
  }

  /**
   * Призыв босса по индексу определения (0..5). Без координат босс появляется
   * с противоположной от игрока стороны арены лицом к нему. Явные x/y/angle
   * нужны тестам и отладке; кампания использует предсозданных боссов и
   * `resetForSpawn`. Предыдущие эффекты и мины очищаются.
   */
  spawnBoss(index: number, x?: number, y?: number, angle?: number): Boss {
    const player = this.player;
    let spawnX: number;
    let spawnY: number;
    if (x !== undefined || y !== undefined) {
      if (x === undefined || y === undefined) {
        throw new RangeError('World.spawnBoss: нужны обе координаты x и y');
      }
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new RangeError(
          `World.spawnBoss: координаты должны быть конечными, получено (${x}, ${y})`,
        );
      }
      spawnX = x;
      spawnY = y;
    } else {
      const playerAngle = player.alive ? Math.atan2(player.snake.y, player.snake.x) : 0;
      const direction = playerAngle + Math.PI;
      const distance = this.arena.radius * BOSS_SPAWN_FRACTION;
      spawnX = Math.cos(direction) * distance;
      spawnY = Math.sin(direction) * distance;
    }

    let spawnAngle: number;
    if (angle !== undefined) {
      if (!Number.isFinite(angle)) {
        throw new RangeError(`World.spawnBoss: угол должен быть конечным, получено ${angle}`);
      }
      spawnAngle = angle;
    } else {
      spawnAngle = player.alive
        ? Math.atan2(player.snake.y - spawnY, player.snake.x - spawnX)
        : Math.atan2(-spawnY, -spawnX);
    }

    const boss = createBoss(index, spawnX, spawnY, spawnAngle, this.timeValue);
    boss.clampInside(this.arena);
    this.bossValue = boss;
    this.bossDefeatedValue = false;
    this.bossEffects.clear();
    this.mines.clear();
    this.bossContext.time = this.timeValue;
    return boss;
  }

  step(dt: number): void {
    if (this.finishedValue) return;
    if (!Number.isFinite(dt) || dt <= 0) return;
    const h = dt > MAX_STEP_DT ? MAX_STEP_DT : dt;
    this.timeValue += h;
    if (this.levelLossFlashTimerValue > 0) {
      this.levelLossFlashTimerValue =
        this.levelLossFlashTimerValue > h ? this.levelLossFlashTimerValue - h : 0;
    }
    this.impactPopups.update(h);

    // 1. Кампания: таймеры фаз и переходы до событий и босса.
    if (this.mode === 'campaign') {
      const frozen = this.updateCampaign(h);
      const phase = this.campaign === null ? 'collect' : this.campaign.phase;
      if (frozen || phase === 'victory' || phase === 'defeat' || phase === 'complete') {
        return;
      }
    }

    // 2. Таймер режима treasure: по нулю мир замирает и доступен result.
    if (this.mode === 'treasure') {
      this.treasureTimeLeft = Math.max(0, this.treasureTimeLeft - h);
      if (this.treasureTimeLeft <= 0) {
        this.finishTreasure();
        return;
      }
    }

    // 3. События: в кампании работают только в фазе collect.
    const campaignCollect = this.mode !== 'campaign' || this.campaignPhase === 'collect';
    if (campaignCollect) this.eventDirector.step(h, this.timeValue);

    // 4. Ввод игрока (стир и буст применяются до мозгов ботов).
    const player = this.player;
    if (player.alive) {
      player.snake.steerTo(this.playerSteer);
      player.boostWanted = this.playerBoost;
    }

    // 5. Мозги ботов.
    this.botContext.time = this.timeValue;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (actor.brain !== null) actor.brain.think(actor, this.botContext, h);
    }

    // 6. Акторы: лихорадка включает бесплатный буст без траты энергии.
    const frenzy = this.eventDirector.isFrenzyActive();
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      actor.freeBoost = frenzy;
      actor.update(h, this.timeValue);
    }
    for (let i = 0; i < this.actors.length; i++) {
      this.applyOverload(this.actors[i] as Actor);
    }

    // 7. Босс: атаки, пулы эффектов, мины и замедление игрока лужей.
    this.updateBoss(h);

    // 8. Тела: сетка точек для коллизий (акторы и живой босс).
    this.bodies.begin();
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (actor.alive) this.bodies.addSnake(actor.snake);
    }
    const boss = this.bossValue;
    if (boss !== null && boss.alive) this.bodies.addSnake(boss.snake);

    // 8.5. Змеёныши: движение и коллизия по актуальной сетке текущего шага.
    if (boss !== null) {
      this.bossEffects.updateYoung(
        h,
        this.timeValue,
        this.player,
        this.bodies,
        this.loot,
        this.arena,
        this.rng,
      );
    }

    // 9. Поедание и магнит.
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (actor.alive) this.eatLoot(actor);
    }
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (actor.alive) this.magnetSystem.apply(actor, this.loot, h);
    }

    // 10. Сундуки: удержание и награда после магнита (в кампании — только collect).
    if (campaignCollect) this.eventDirector.updateChest(h, this.timeValue);

    // 11. Коллизии игроков и ботов с телами (включая тело босса).
    this.deadCount = 0;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (actor.alive) this.checkCollisions(actor, i);
    }

    // 12. Голова босса против тела игрока: броня, отскок и дроп.
    this.checkBossContact();

    // 13. Энерго-мины против головы босса (отдельный кулдаун 1 с).
    this.checkBossMines();

    // 14. Смерти, дроп и респавн.
    for (let d = 0; d < this.deadCount; d++) {
      const victim = this.actors[this.deadIndices[d] as number] as Actor;
      const killerIndex = this.deadKillers[d] as number;
      if (killerIndex >= 0) {
        this.killActor(victim, this.actors[killerIndex] as Actor);
      } else {
        this.killActor(victim);
      }
    }

    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (actor.alive || actor.respawnIn > 0) continue;
      const phase = this.campaignPhase;
      if (
        this.mode === 'campaign' &&
        actor.isPlayer &&
        (phase === 'defeat' || phase === 'complete')
      ) {
        continue;
      }
      this.respawnActor(actor, i);
    }

    // 14.5. Победа над боссом кампании: victory, награда и фанфара.
    this.updateCampaignVictory();

    // 15. Лидерборд раз в 0.25 с.
    this.leaderboardTimer += h;
    if (this.leaderboardTimer >= LEADERBOARD_INTERVAL) {
      this.leaderboardTimer %= LEADERBOARD_INTERVAL;
      this.leaderboard.update(this.actors, this.player, this.mode === 'treasure');
    }

    // 16. Пополнение лута (×2 в treasure и во время лихорадки).
    this.refillLoot(h);
  }

  setPlayerSteer(angleRad: number): void {
    if (!Number.isFinite(angleRad)) return;
    this.playerSteer = wrapAngle(angleRad);
  }

  setPlayerBoost(active: boolean): void {
    this.playerBoost = active;
  }

  /** Флаг безумной лихорадки: во время него все акторы бустят без траты энергии. */
  get isFrenzyActive(): boolean {
    return this.eventDirector.isFrenzyActive();
  }

  spawnLoot(count: number): void {
    if (!Number.isFinite(count) || count <= 0) return;
    const limit = Math.floor(count);
    for (let i = 0; i < limit; i++) {
      if (this.loot.activeCount >= this.loot.capacity) return;
      if (this.loot.spawnRandom(this.rng, this.arena, this.timeValue) === null) return;
    }
  }

  /**
   * Детерминированный хэш позиций, длин, эффектов, буста, убийств, лута,
   * Rng, событий, сундука, режима, кампании, босса и итога блица.
   */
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
      hash = this.mix(hash, actor.level);
      hash = this.mix(hash, actor.snake.thickness);
      hash = this.mix(hash, actor.snake.speed);
      hash = this.mix(hash, actor.snake.turnRate);
      hash = this.mix(hash, actor.baseSpeed);
      hash = this.mix(hash, actor.startLength);
      hash = this.mix(hash, actor.invulnScale);
      hash = this.mix(hash, actor.effects.durationScale);
      hash = this.mix(hash, actor.score);
      hash = this.mix(hash, actor.kills);
      hash = this.mix(hash, actor.chests);
      hash = this.mix(hash, actor.killScore);
      hash = this.mix(hash, actor.chestScore);
      hash = this.mix(hash, actor.energy);
      hash = this.mix(hash, actor.respawnIn);
      hash = this.mix(hash, actor.shieldCharges);
      hash = this.mix(hash, actor.invulnUntil);
      hash = this.mix(hash, actor.slowUntil);
      hash = this.mix(hash, actor.terrainSlow);
      hash = this.mix(hash, actor.boostActive ? 1 : 0);
      hash = this.mix(hash, actor.boostWanted ? 1 : 0);
      hash = this.mix(hash, actor.freeBoost ? 1 : 0);
      hash = this.mix(hash, actor.overloadTimer);
      hash = this.mix(hash, actor.pendingOverload);
      for (let k = 0; k < POTION_COUNT; k++) {
        hash = this.mix(hash, actor.effects.timers[k] as number);
      }
    }
    hash = this.mix(hash, this.upgradeState.startLength);
    hash = this.mix(hash, this.upgradeState.speedScale);
    hash = this.mix(hash, this.upgradeState.magnetScale);
    hash = this.mix(hash, this.upgradeState.effectScale);
    hash = this.mix(hash, this.magnetSystem.radius);
    hash = this.mix(hash, this.magnetSystem.maxSpeed);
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
    hash = this.mix(hash, this.timeValue);
    hash = this.mix(hash, this.arena.radius);
    hash = this.mix(hash, this.treasureTimeLeft);
    hash = this.mix(hash, this.finishedValue ? 1 : 0);
    hash = this.mix(hash, this.mode === 'treasure' ? 2 : this.mode === 'campaign' ? 3 : 1);
    hash = this.mix(hash, this.treasureResult.score);
    hash = this.mix(hash, this.treasureResult.mass);
    hash = this.mix(hash, this.treasureResult.rank);
    hash = this.mix(hash, this.treasureResult.kills);
    hash = this.mix(hash, this.treasureResult.chests);
    hash = this.mix(hash, this.treasureResult.killScore);
    hash = this.mix(hash, this.treasureResult.chestScore);
    hash = this.mix(hash, this.treasureResult.lootScore);
    hash = this.mix(hash, this.treasureResult.timePlayed);
    hash = this.mix(hash, this.leaderboard.playerRank);

    const events = this.eventDirector;
    hash = this.mixEventKind(hash, events.activeKind);
    hash = this.mixEventKind(hash, events.lastKind);
    hash = this.mixEventKind(hash, events.bannerKind);
    hash = this.mix(hash, events.bannerTimer);
    hash = this.mix(hash, events.eventTimerValue);
    hash = this.mix(hash, events.nextEventAt);
    hash = this.mixEventKind(hash, events.markerKind);
    hash = this.mix(hash, events.markerX);
    hash = this.mix(hash, events.markerY);
    hash = this.mix(hash, events.isChestActive() ? 1 : 0);
    hash = this.mix(hash, events.chestX);
    hash = this.mix(hash, events.chestY);
    hash = this.mix(hash, events.chestProgress);
    hash = this.mix(hash, events.chestTimer);
    hash = this.mix(hash, events.isChestWrapped() ? 1 : 0);
    hash = this.mix(hash, events.isBountyActive() ? 1 : 0);
    hash = this.mix(hash, events.getBountyTargetId());
    hash = this.mix(hash, events.isFrenzyActive() ? 1 : 0);
    hash = this.mix(hash, events.frenzyTimer);
    hash = this.mix(hash, events.isCompressionActive() ? 1 : 0);
    hash = this.mix(hash, events.compressionTimer);
    hash = this.mix(hash, events.compressionStartRadiusValue);
    hash = this.mix(hash, events.compressionTargetRadiusValue);

    const campaign = this.campaign;
    if (campaign === null) {
      hash = this.mix(hash, 0);
    } else {
      hash = this.mix(hash, 1);
      hash = this.mix(hash, campaign.level);
      hash = this.mix(hash, campaignPhaseCode(campaign.phase));
      hash = this.mix(hash, campaign.lives);
      hash = this.mix(hash, campaign.massProgress);
      hash = this.mix(hash, campaign.sirenTimer);
      hash = this.mix(hash, campaign.victoryTimer);
      hash = this.mix(hash, campaign.levelCoins);
      hash = this.mix(hash, campaign.campaignCoins);
      hash = this.mix(hash, campaign.levelComplete ? 1 : 0);
      hash = this.mix(hash, campaign.campaignComplete ? 1 : 0);
      hash = this.mix(hash, campaign.fanfare ? 1 : 0);
      hash = this.mix(hash, campaign.bossIndex);
      hash = this.mix(hash, campaign.botCount);
      hash = this.mix(hash, campaign.bannerTimer);
      hash = this.mix(hash, this.levelStartScore);
      hash = this.mix(hash, this.levelStartKills);
    }

    hash = this.mix(hash, this.bossDefeatedValue ? 1 : 0);
    const boss = this.bossValue;
    if (boss === null) {
      hash = this.mix(hash, 0);
    } else {
      hash = this.mix(hash, 1);
      hash = this.mix(hash, boss.id);
      hash = this.mix(hash, bossKindCode(boss.kind));
      hash = this.mix(hash, boss.armor);
      hash = this.mix(hash, boss.maxArmor);
      hash = this.mix(hash, boss.phase);
      hash = this.mix(hash, bossAttackCode(boss.attackKind));
      hash = this.mix(hash, boss.telegraph);
      hash = this.mix(hash, boss.aimAngle);
      hash = this.mix(hash, boss.behaviorTimer);
      hash = this.mix(hash, boss.behaviorStage);
      hash = this.mix(hash, boss.behaviorSubTimer);
      hash = this.mix(hash, boss.behaviorSubStage);
      hash = this.mix(hash, boss.behaviorAimAngle);
      hash = this.mix(hash, boss.behaviorAimSet ? 1 : 0);
      hash = this.mix(hash, boss.behaviorStageBurstDone ? 1 : 0);
      hash = this.mix(hash, boss.snake.x);
      hash = this.mix(hash, boss.snake.y);
      hash = this.mix(hash, boss.snake.angle);
      hash = this.mix(hash, boss.snake.length);
      hash = this.mix(hash, boss.snake.speed);
      hash = this.mix(hash, boss.alive ? 1 : 0);
      hash = this.mix(hash, boss.defeated ? 1 : 0);
      hash = this.mix(hash, boss.spawnedAt);
      hash = this.mix(hash, boss.contactCooldown);
      hash = this.mix(hash, boss.mineCooldown);
      hash = this.mix(hash, boss.invulnUntil);
      hash = this.mix(hash, boss.afterimageTimer);
      hash = this.mix(hash, boss.stun);
      hash = this.mix(hash, boss.defeatTimer);
      hash = this.mix(hash, boss.defeatElapsed);
      hash = this.mix(hash, boss.defeatBursts);
      hash = this.mix(hash, boss.victoryBurst ? 1 : 0);
      hash = this.mix(hash, boss.salute ? 1 : 0);
    }

    const puddlePool = this.bossEffects.puddles.pool;
    for (let i = 0; i < puddlePool.capacity; i++) {
      const puddle = puddlePool.getAt(i);
      if (!puddle.active) continue;
      hash = this.mix(hash, puddle.id + 1);
      hash = this.mix(hash, puddle.x);
      hash = this.mix(hash, puddle.y);
      hash = this.mix(hash, puddle.life);
    }
    const youngPool = this.bossEffects.young.pool;
    for (let i = 0; i < youngPool.capacity; i++) {
      const young = youngPool.getAt(i);
      if (!young.active) continue;
      hash = this.mix(hash, young.id + 1);
      hash = this.mix(hash, young.snake.x);
      hash = this.mix(hash, young.snake.y);
      hash = this.mix(hash, young.snake.angle);
      hash = this.mix(hash, young.snake.length);
      hash = this.mix(hash, young.life);
    }
    const projectilePool = this.bossEffects.projectiles.pool;
    for (let i = 0; i < projectilePool.capacity; i++) {
      const projectile = projectilePool.getAt(i);
      if (!projectile.active) continue;
      hash = this.mix(hash, projectile.id + 1);
      hash = this.mix(hash, projectile.x);
      hash = this.mix(hash, projectile.y);
      hash = this.mix(hash, projectile.vx);
      hash = this.mix(hash, projectile.vy);
      hash = this.mix(hash, projectile.life);
    }
    const minePool = this.mines.pool;
    hash = this.mix(hash, this.mines.spawnTimer);
    for (let i = 0; i < minePool.capacity; i++) {
      const mine = minePool.getAt(i);
      if (!mine.active) continue;
      hash = this.mix(hash, mine.id + 1);
      hash = this.mix(hash, mine.x);
      hash = this.mix(hash, mine.y);
      hash = this.mix(hash, mine.life);
      hash = this.mix(hash, mine.pulse);
      hash = this.mix(hash, mine.playerInside ? 1 : 0);
    }
    hash = this.mix(hash, this.bossImpactSerialValue);
    hash = this.mix(hash, this.bossImpactTimeValue);
    hash = this.mix(hash, this.levelLossFlashTimerValue);
    hash = this.mix(hash, this.levelLossFlashSerialValue);
    hash = this.mix(hash, this.levelLossDropCountValue);
    for (let i = 0; i < this.impactPopups.capacity; i++) {
      if (!this.impactPopups.isActive(i)) continue;
      hash = this.mix(hash, this.impactPopups.getCode(i));
      hash = this.mix(hash, this.impactPopups.getX(i));
      hash = this.mix(hash, this.impactPopups.getY(i));
      hash = this.mix(hash, this.impactPopups.getAge(i));
    }
    return hash >>> 0;
  }

  /** Публичное поедание лута (для тестов и последующих событий). */
  consumeLoot(actor: Actor, item: LootItem): void {
    if (!actor.alive || !item.active) return;
    if (item.kind === 'crystal') {
      const mult = actor.effects.massMultiplier;
      actor.snake.grow(item.mass * 5 * mult);
      actor.syncEvolution();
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
    if (actor.isPlayer) {
      if (item.kind === 'crystal') {
        this.signals.push('crystal', item.x, item.y, item.mass);
      } else if (item.kind === 'coin') {
        this.signals.push('coin', item.x, item.y, item.score);
      } else if (item.kind === 'potion') {
        this.signals.push('potion', item.x, item.y, item.variant);
      } else if (item.kind === 'shield') {
        this.signals.push('shield', item.x, item.y, 1);
      } else {
        this.signals.push('cryo', item.x, item.y, 1);
      }
    }
    this.loot.remove(item);
  }

  /**
   * Убийство: дроп, очки убийцы, завершение охоты за головой и респавн
   * через RESPAWN_DELAY. За убийство цели охоты игрок получает ×3.
   */
  killActor(actor: Actor, killer?: Actor): void {
    if (!actor.alive) return;
    const mass = actor.mass;
    const deathX = actor.snake.x;
    const deathY = actor.snake.y;
    const bountyTarget =
      this.eventDirector.isBountyActive() &&
      actor.snake.id === this.eventDirector.getBountyTargetId();
    actor.alive = false;
    actor.respawnIn = RESPAWN_DELAY;
    actor.freeBoost = false;
    actor.boostActive = false;
    actor.boostWanted = false;
    actor.energy = 0;
    actor.shieldCharges = 0;
    actor.invulnUntil = 0;
    actor.slowUntil = 0;
    actor.terrainSlow = 1;
    actor.pendingOverload = 0;
    actor.overloadTimer = 0;
    actor.dropDone = false;
    this.dropSystem.drop(actor, this.loot, this.arena, this.rng, this.timeValue);
    if (actor.isPlayer) this.signals.push('death', deathX, deathY, mass);
    if (killer !== undefined && killer !== actor && killer.alive) {
      const multiplier = bountyTarget && killer.isPlayer ? BOUNTY_MULTIPLIER : 1;
      const points = (50 + Math.floor(mass / 10)) * multiplier;
      killer.score += points;
      killer.kills++;
      killer.killScore += points;
      if (killer.isPlayer) this.signals.push('kill', deathX, deathY, mass);
    }
    if (bountyTarget) this.eventDirector.cancelBounty();
    if (this.mode === 'campaign' && actor.isPlayer) this.handleCampaignPlayerDeath();
  }

  private finishTreasure(): void {
    this.finishedValue = true;
    this.treasureTimeLeft = 0;
    this.leaderboard.update(this.actors, this.player, true);
    const player = this.player;
    const result = this.treasureResult;
    const score = player.score;
    result.score = score;
    result.mass = player.snake.length;
    result.kills = player.kills;
    result.chests = player.chests;
    result.killScore = player.killScore;
    result.chestScore = player.chestScore;
    result.lootScore = Math.max(0, score - player.killScore - player.chestScore);
    result.timePlayed = TREASURE_DURATION;
    this.fillBlitzStandings();
    result.rank = this.leaderboard.playerRank;
    for (let i = 0; i < this.blitzStandingsValue.length; i++) {
      const entry = this.blitzStandingsValue[i] as BlitzStanding;
      if (entry.isPlayer) {
        result.rank = entry.rank;
        break;
      }
    }
    this.signals.push('victory', player.snake.x, player.snake.y, score);
  }

  /** Снимок таблицы лидеров Blitz: все видимые змеи по очкам, затем по массе. */
  private fillBlitzStandings(): void {
    const standings = this.blitzStandingsValue;
    standings.length = 0;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      standings.push({
        id: actor.snake.id,
        isPlayer: actor.isPlayer,
        score: actor.score,
        mass: actor.snake.length,
        kills: actor.kills,
        chests: actor.chests,
        rank: 0,
      });
    }
    standings.sort((a, b) => {
      if (a.score !== b.score) return b.score - a.score;
      if (a.mass !== b.mass) return b.mass - a.mass;
      return a.id - b.id;
    });
    for (let i = 0; i < standings.length; i++) {
      (standings[i] as BlitzStanding).rank = i + 1;
    }
  }

  private createActor(id: number, isPlayer: boolean): Actor {
    const angle = this.findSpawnPoint(id);
    if (isPlayer) {
      return new Actor({
        id,
        isPlayer,
        x: this.spawnPoint.x,
        y: this.spawnPoint.y,
        angle,
        speed: ACTOR_DEFAULT_SPEED * this.upgradeState.speedScale,
        startLength: this.upgradeState.startLength,
        effectScale: this.upgradeState.effectScale,
      });
    }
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
      actor.syncEvolution();

      const snake = actor.snake;
      const radius = crystalRadius(1);
      const pickup = snake.headRadius + radius;
      let dropX: number;
      let dropY: number;
      if (snake.getBodyPointAtDistance(snake.length, this.tailPoint)) {
        dropX = this.tailPoint.x;
        dropY = this.tailPoint.y;
      } else {
        const cos = Math.cos(snake.angle);
        const sin = Math.sin(snake.angle);
        const side = this.rng.chance(0.5) ? 1 : -1;
        const back = pickup + 8;
        const lateral = radius + 2;
        dropX = snake.x - cos * back - sin * side * lateral;
        dropY = snake.y - sin * back + cos * side * lateral;
      }

      this.arena.clampInto(dropX, dropY, radius + 2, this.clampPoint);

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
      // Удар о границу арены не убивает: отбрасываем и укорачиваем хвост.
      this.handleTailCut(actor);
      return;
    }
    const hits = this.bodies.hitTestAll(
      snake.x,
      snake.y,
      snake.headRadius,
      actor.snake.id,
      this.ownerBuffer,
    );
    if (hits === 0) return;

    // 1. Лоб в лоб со змеёй: при разнице уровней ≥2 меньший съедается,
    //    при близких уровнях побеждает более крупная, слабая погибает.
    for (let h = 0; h < hits; h++) {
      const ownerId = this.ownerBuffer[h] as number;
      if (ownerId < 0 || ownerId >= this.actors.length) continue;
      const other = this.actors[ownerId] as Actor;
      if (!other.alive) continue;
      if (this.headsCollide(actor, other)) {
        this.handleHeadOn(actor, index, ownerId);
        return;
      }
    }

    // 2. Тело другой змеи: разница уровней ≥2 — поедание, иначе подрезка
    //    хвоста слабейшей (сильная остаётся целой).
    for (let h = 0; h < hits; h++) {
      const ownerId = this.ownerBuffer[h] as number;
      if (ownerId >= 0 && ownerId < this.actors.length) {
        const other = this.actors[ownerId] as Actor;
        if (!other.alive) continue;
        if (actor.level >= other.level + 2) {
          this.handleLethal(other, ownerId, index);
          return;
        }
        if (other.level >= actor.level + 2) {
          this.handleLethal(actor, index, ownerId);
          return;
        }
        if (snake.length > other.snake.length) {
          this.handleTailCut(other);
        } else {
          this.handleTailCut(actor);
        }
        return;
      }
    }

    // 3. Тело босса (id >= 100) смертельно, но оглушённый босс не наносит вреда.
    const boss = this.bossValue;
    if (boss !== null && boss.stun > 0) {
      let hasLethalOwner = false;
      for (let h = 0; h < hits; h++) {
        const ownerId = this.ownerBuffer[h] as number;
        if (ownerId === boss.snake.id) continue;
        hasLethalOwner = true;
        break;
      }
      if (!hasLethalOwner) return;
    }
    this.handleLethal(actor, index, -1);
  }

  /** Головы двух змей пересекаются (лобовое столкновение). */
  private headsCollide(a: Actor, b: Actor): boolean {
    const dx = a.snake.x - b.snake.x;
    const dy = a.snake.y - b.snake.y;
    const radius = a.snake.headRadius + b.snake.headRadius;
    return dx * dx + dy * dy <= radius * radius;
  }

  /**
   * Лобовое столкновение двух змей. Этап 7А: если одна змея на ≥2 уровня
   * выше, меньшая съедается без урона для большой (добыча достаётся хищнику).
   * При разнице <2 — прежние правила: крупнее выигрывает, при равной длине
   * гибнут обе.
   */
  private handleHeadOn(actor: Actor, index: number, otherIndex: number): void {
    const other = this.actors[otherIndex] as Actor;
    const levelDiff = actor.level - other.level;
    if (levelDiff >= 2) {
      this.handleLethal(other, otherIndex, index);
      return;
    }
    if (levelDiff <= -2) {
      this.handleLethal(actor, index, otherIndex);
      return;
    }
    const actorLength = actor.snake.length;
    const otherLength = other.snake.length;
    if (actorLength < otherLength) {
      this.handleLethal(actor, index, otherIndex);
    } else if (actorLength === otherLength) {
      this.handleLethal(actor, index, HEAD_ON_TIE_BOTH_DIE ? -1 : otherIndex);
    }
  }

  /**
   * Столкновение без гибели (стена или подрезка тела): щит расходуется и
   * отбрасывает, иначе укорачивается хвост, змея отбрасывается и получает
   * короткую неуязвимость, чтобы не терять хвост каждый кадр.
   */
  private handleTailCut(actor: Actor): void {
    if (this.timeValue < actor.invulnUntil) return;
    if (actor.shieldCharges > 0) {
      actor.shieldCharges = 0;
      actor.invulnUntil = this.timeValue + 1.5 * actor.invulnScale;
      this.bounce(actor);
      return;
    }
    const length = actor.snake.length;
    if (length > TAIL_CUT_MIN_LENGTH) {
      const cut = Math.max(TAIL_CUT_MIN_CUT, length * TAIL_CUT_FRACTION);
      const remaining = Math.max(TAIL_CUT_MIN_LENGTH, length - cut);
      if (remaining < length) {
        actor.snake.shrink(length - remaining);
        actor.syncEvolution();
      }
    }
    actor.invulnUntil = this.timeValue + TAIL_CUT_INVULN * actor.invulnScale;
    this.bounce(actor);
  }

  /** Шаг босса: таймеры, автомат атаки, эффекты, мины и замедление лужей. */
  private updateBoss(dt: number): void {
    const boss = this.bossValue;
    if (boss === null) return;
    boss.tick(dt, this.timeValue);
    const active = boss.alive && !boss.defeated;
    if (active) {
      this.bossContext.time = this.timeValue;
      boss.behavior.update(boss, this.bossContext, dt);
    }
    this.bossEffects.updateBeforeBodies(dt, this.timeValue, this.player);
    this.mines.update(dt, this.timeValue, active ? boss : null, this.arena, this.rng, this.player);
    const player = this.player;
    player.terrainSlow =
      player.alive && this.bossEffects.hasPuddleAt(player.snake.x, player.snake.y)
        ? PUDDLE_SLOW_FACTOR
        : 1;
    if (boss.defeated) this.markBossDefeated(boss.snake.x, boss.snake.y);
  }

  /** Единая точка сигнала о поражении босса (без повторных срабатываний). */
  private markBossDefeated(x: number, y: number): void {
    if (this.bossDefeatedValue) return;
    this.bossDefeatedValue = true;
    const boss = this.bossValue;
    this.signals.push('boss-defeated', x, y, boss === null ? 0 : boss.maxArmor);
  }

  /**
   * Голова босса против тела игрока: при готовности контактного кулдауна
   * снимает броню, роняет 12 кристаллов и 8 монет и отбрасывает босса на 60 px.
   */
  private checkBossContact(): void {
    const boss = this.bossValue;
    if (boss === null || !boss.alive || boss.defeated) return;
    // Оглушённый босс не наносит контактного урона головой/телом.
    if (boss.stun > 0) return;
    const player = this.player;
    if (!player.alive) return;
    const hits = this.bodies.hitTestAll(
      boss.snake.x,
      boss.snake.y,
      boss.snake.headRadius,
      boss.snake.id,
      this.ownerBuffer,
    );
    for (let i = 0; i < hits; i++) {
      if ((this.ownerBuffer[i] as number) !== player.snake.id) continue;
      const hitX = boss.snake.x;
      const hitY = boss.snake.y;
      if (!boss.hitArmor(this.timeValue, 'contact')) break;
      this.signals.push('boss-hit', hitX, hitY, boss.armor);
      this.registerBossImpact('boss-armor-contact', hitX, hitY);
      this.dropBossArmorReward(hitX, hitY);
      if (boss.defeated) {
        this.markBossDefeated(hitX, hitY);
        this.dropBossExplosion(hitX, hitY);
      } else {
        boss.bounceBack(BOSS_CONTACT_BOUNCE);
      }
      break;
    }
  }

  /** Энерго-мина в радиусе головы босса: броня, награда, отскок. */
  private checkBossMines(): void {
    const boss = this.bossValue;
    if (boss === null || !boss.alive || boss.defeated) return;
    if (!this.mines.collideBoss(boss, this.timeValue)) return;
    const hitX = this.mines.hitX;
    const hitY = this.mines.hitY;
    this.signals.push('boss-hit', hitX, hitY, boss.armor);
    this.registerBossImpact('boss-armor-mine', hitX, hitY);
    this.dropBossArmorReward(hitX, hitY);
    if (boss.defeated) {
      this.markBossDefeated(hitX, hitY);
      this.dropBossExplosion(hitX, hitY);
    } else {
      boss.bounceBack(BOSS_CONTACT_BOUNCE);
    }
  }

  /** Регистрирует импакт снятия брони: серия тряски и всплывающий текст. */
  private registerBossImpact(kind: 'boss-armor-mine' | 'boss-armor-contact', x: number, y: number): void {
    this.bossImpactSerialValue++;
    this.bossImpactTimeValue = this.timeValue;
    this.impactPopups.push(kind, x, y);
  }

  /** 12 кристаллов массы 2 и 8 монет вокруг точки удара по броне. */
  private dropBossArmorReward(x: number, y: number): void {
    for (let i = 0; i < BOSS_CONTACT_CRYSTALS; i++) {
      const radius = crystalRadius(BOSS_CONTACT_CRYSTAL_MASS);
      this.arena.clampInto(
        x + this.rng.range(-BOSS_DROP_JITTER, BOSS_DROP_JITTER),
        y + this.rng.range(-BOSS_DROP_JITTER, BOSS_DROP_JITTER),
        radius + 4,
        this.bossDropPoint,
      );
      this.loot.spawnCrystal(
        this.bossDropPoint.x,
        this.bossDropPoint.y,
        BOSS_CONTACT_CRYSTAL_MASS,
        BOSS_CONTACT_CRYSTAL_MASS * 10,
        this.timeValue,
      );
    }
    for (let i = 0; i < BOSS_CONTACT_COINS; i++) {
      this.arena.clampInto(
        x + this.rng.range(-BOSS_COIN_JITTER, BOSS_COIN_JITTER),
        y + this.rng.range(-BOSS_COIN_JITTER, BOSS_COIN_JITTER),
        12,
        this.bossDropPoint,
      );
      this.loot.spawnCoin(this.bossDropPoint.x, this.bossDropPoint.y, this.timeValue);
    }
  }

  /** Взрыв-дроп defeat: суммарно 120 массы кристаллов и 40 монет. */
  private dropBossExplosion(x: number, y: number): void {
    const crystalCount = Math.ceil(BOSS_EXPLOSION_MASS / BOSS_EXPLOSION_CRYSTAL_MASS);
    for (let i = 0; i < crystalCount; i++) {
      const angle = this.rng.range(0, TAU);
      const distance = this.rng.range(30, BOSS_EXPLOSION_JITTER);
      const radius = crystalRadius(BOSS_EXPLOSION_CRYSTAL_MASS);
      this.arena.clampInto(
        x + Math.cos(angle) * distance,
        y + Math.sin(angle) * distance,
        radius + 4,
        this.bossDropPoint,
      );
      this.loot.spawnCrystal(
        this.bossDropPoint.x,
        this.bossDropPoint.y,
        BOSS_EXPLOSION_CRYSTAL_MASS,
        BOSS_EXPLOSION_CRYSTAL_MASS * 10,
        this.timeValue,
      );
    }
    for (let i = 0; i < BOSS_EXPLOSION_COINS; i++) {
      const angle = this.rng.range(0, TAU);
      const distance = this.rng.range(20, BOSS_EXPLOSION_COIN_JITTER);
      this.arena.clampInto(
        x + Math.cos(angle) * distance,
        y + Math.sin(angle) * distance,
        12,
        this.bossDropPoint,
      );
      this.loot.spawnCoin(this.bossDropPoint.x, this.bossDropPoint.y, this.timeValue);
    }
  }

  private handleLethal(actor: Actor, index: number, killerIndex: number): void {
    if (this.timeValue < actor.invulnUntil) return;
    if (actor.shieldCharges > 0) {
      actor.shieldCharges = 0;
      actor.invulnUntil = this.timeValue + 1.5 * actor.invulnScale;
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
    const config = this.bounceConfig;
    config.x = this.clampPoint.x;
    config.y = this.clampPoint.y;
    config.angle = angle;
    config.speed = snake.speed;
    config.turnRate = snake.turnRate;
    config.thickness = snake.thickness;
    config.startLength = snake.length;
    snake.reset(config);
  }

  private respawnActor(actor: Actor, index: number): void {
    const angle = this.findSpawnPoint(index);
    if (this.mode === 'campaign' && actor.isPlayer) {
      // Обычный респавн без потери жизни, но очки кампании сохраняются.
      const score = actor.score;
      const kills = actor.kills;
      actor.respawnAt(this.spawnPoint.x, this.spawnPoint.y, angle, this.timeValue);
      actor.score = score;
      actor.kills = kills;
    } else {
      actor.respawnAt(this.spawnPoint.x, this.spawnPoint.y, angle, this.timeValue);
    }
    if (actor.isPlayer) this.playerSteer = angle;
  }

  private refillLoot(dt: number): void {
    const target = this.lootTarget;
    if (this.loot.activeCount >= target) {
      this.ambientBudget = 0;
      return;
    }
    const modeMultiplier = this.mode === 'treasure' ? 2 : 1;
    const frenzyMultiplier = this.eventDirector.isFrenzyActive() ? 2 : 1;
    const rate = LOOT_REFILL_PER_SEC * modeMultiplier * frenzyMultiplier;
    this.ambientBudget += rate * dt;
    while (this.ambientBudget >= 1) {
      if (this.loot.spawnRandom(this.rng, this.arena, this.timeValue) === null) {
        this.ambientBudget = 0;
        return;
      }
      this.ambientBudget -= 1;
      if (this.loot.activeCount >= target) {
        this.ambientBudget = 0;
        return;
      }
    }
  }

  private mixEventKind(hash: number, kind: EventKind | '' | null): number {
    if (kind === 'meteor') return this.mix(hash, 1);
    if (kind === 'chest') return this.mix(hash, 2);
    if (kind === 'bounty') return this.mix(hash, 3);
    if (kind === 'frenzy') return this.mix(hash, 4);
    if (kind === 'compression') return this.mix(hash, 5);
    return this.mix(hash, 0);
  }

  private mix(hash: number, value: number): number {
    this.hashFloat[0] = value;
    let h = hash;
    h = Math.imul(h ^ (this.hashBits[0] as number), 0x01000193) >>> 0;
    h = Math.imul(h ^ (this.hashBits[1] as number), 0x01000193) >>> 0;
    return h;
  }
}
