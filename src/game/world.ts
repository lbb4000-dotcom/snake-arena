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
  BOOST_MAX_ENERGY,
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
import { EVOLUTION_BASE_THICKNESS, FOOD_CHAIN_LEVEL_GAP, lengthAfterLevelLoss } from './evolution';
import { ImpactPopupPool, LEVEL_LOSS_FLASH_DURATION } from './impact';
import {
  ARMOR_TAIL_COIN_MULTIPLIER,
  ARMOR_TAIL_ENERGY_BONUS,
  FIRE_TRAIL_INTERVAL,
  FIRE_TRAIL_POOL,
  FIRE_TRAIL_RADIUS,
  FIRE_TRAIL_SLOW_DURATION,
  ORBITAL_SHIELD_HIT_RADIUS,
  ORBITAL_SHIELD_ORBIT_BONUS,
  ORBITAL_SHIELD_SPEED,
  PERK_OFFER_LEVELS,
  PerkState,
  QUANTUM_VACUUM_RADIUS_BONUS,
  QUANTUM_VACUUM_SPEED,
  SHOCK_AURA_FLASH,
  SHOCK_AURA_INTERVAL,
  SHOCK_AURA_RADIUS,
  createPerkVisualState,
} from './perks';
import type { PerkVisualState } from './perks';
import { ContractTracker } from './contracts';
import type { ContractState } from './contracts';
import {
  COLLECTOR_INTERVAL,
  COLLECTOR_MAX_ITEMS,
  COLLECTOR_RADIUS,
  COMPANION_FOLLOW_BACK,
  COMPANION_FOLLOW_LERP,
  COMPANION_FOLLOW_SIDE,
  DEFENDER_INTERVAL,
  DEFENDER_RADIUS,
  DEFENDER_SHIELD_TIME,
  HUNTER_INTERVAL,
  HUNTER_RADIUS,
  companionById,
  companionIndexById,
  createCompanionVisualState,
} from './companions';
import type { CompanionDefinition, CompanionVisualState } from './companions';
import {
  TROPHY_MIN_TIME,
  TROPHY_TOP5_MAX_RANK,
  runXpFor,
  starsForCampaignResult,
  trophyDeltaForRun,
} from './progression';
import {
  EQUIPMENT_MIN_BOT_LENGTH,
  EQUIPMENT_SHIELD_FLASH,
  EquipmentState,
  FANGS_SLOW_DURATION,
  HEART_WAVE_SLOW_DURATION,
  SHOCKWAVE_FLASH_DURATION,
  SUPERNOVA_MINE_COOLDOWN,
  SUPERNOVA_MINE_POOL,
  VORTEX_SLOW_DURATION,
  createEquipmentVisualState,
} from './equipment';
import type { EquipmentLoadout, EquipmentVisualState } from './equipment';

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
  /** Активный спутник (id из `COMPANION_DEFINITIONS`); по умолчанию без спутника. */
  companion?: string;
  /** Этап 7В: экипировка игрока (4 слота); по умолчанию пусто. */
  equipment?: EquipmentLoadout | null;
}

/** Счётчики текущего забега для прогрессии 7Б (объект переиспользуется). */
export interface RunStats {
  crystals: number;
  coins: number;
  potions: number;
  chests: number;
  kills: number;
  bosses: number;
  bossArmorHits: number;
  distance: number;
  boostTime: number;
  aliveTime: number;
  maxLevel: number;
  top5Reached: boolean;
  kingReached: boolean;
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
  /** Этап 7В: максимальный уровень эволюции за забег. */
  maxLevel: number;
  /** Этап 7В: выполненные контракты. */
  contracts: number;
  /** Этап 7В: собранные монеты (сигналы `coin`). */
  coins: number;
  /** Этап 7В: базовый XP забега (без множителей сохранения). */
  xp: number;
  /** Этап 7В: базовая дельта кубков (контракты + ранг/Топ-5/смерть). */
  trophies: number;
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
    maxLevel: 0,
    contracts: 0,
    coins: 0,
    xp: 0,
    trophies: 0,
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
  private readonly pushConfig: SnakeConfig;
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

  /** Этап 7Б: перки игрока, контракты, спутник и счётчики забега. */
  readonly perks = new PerkState();
  readonly contracts = new ContractTracker();
  private readonly runStatsValue: RunStats = {
    crystals: 0,
    coins: 0,
    potions: 0,
    chests: 0,
    kills: 0,
    bosses: 0,
    bossArmorHits: 0,
    distance: 0,
    boostTime: 0,
    aliveTime: 0,
    maxLevel: 1,
    top5Reached: false,
    kingReached: false,
  };
  private readonly perkVisualValue: PerkVisualState = createPerkVisualState();
  private companionDef: CompanionDefinition | null = null;
  private companionX = 0;
  private companionY = 0;
  private companionTimer = 0;
  private companionShieldFlash = 0;
  private readonly companionVisualValue: CompanionVisualState = createCompanionVisualState();
  /** Этап 7В: экипировка игрока и её визуальный снимок (zero-GC). */
  private readonly equipmentState = new EquipmentState();
  private readonly equipmentVisualValue: EquipmentVisualState = createEquipmentVisualState();
  private prevHeadX = 0;
  private prevHeadY = 0;
  private lastPlayerChests = 0;
  private campaignLevelTimeValue = 0;
  private campaignStarsValue = 0;
  /** Последний ранг игрока, когда он был жив (для кубков при ранней смерти). */
  private lastAliveRankValue = 0;
  /** Ранг игрока в момент смерти; сбрасывается при респавне/новом забеге. */
  private rankAtDeathValue = 0;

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
    this.pushConfig = {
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
    this.prevHeadX = player.snake.x;
    this.prevHeadY = player.snake.y;
    this.setCompanion(options.companion ?? '');

    this.dropSystem = new DropSystem();
    this.magnetSystem = new MagnetSystem();
    this.magnetSystem.configure(this.upgradeState.magnetScale);
    this.equipmentState.setLoadout(options.equipment ?? null);
    this.applyPlayerStats();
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
      this.lastAliveRankValue = this.leaderboard.playerRank;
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
    this.applyPlayerStats();
  }

  /** Этап 7В: доступ к состоянию экипировки (для тестов и отладки). */
  get equipment(): EquipmentState {
    return this.equipmentState;
  }

  /**
   * Применяет статы игрока из апгрейдов и экипировки (скорость, длина,
   * неуязвимость, буст, регенерация). Вызывается при старте, покупке
   * апгрейда и смене экипировки.
   */
  private applyPlayerStats(): void {
    const player = this.player;
    const up = this.upgradeState;
    const eq = this.equipmentState;
    player.baseSpeed = ACTOR_DEFAULT_SPEED * up.speedScale * (1 + eq.speedBonus);
    player.startLength = up.startLength;
    player.invulnScale = up.effectScale * (1 + eq.protection);
    player.effects.durationScale = up.effectScale;
    player.boostSpeedScale = 1 + eq.boostSpeedBonus;
    player.boostDrainScale = Math.max(0.25, 1 - eq.boostDrainReduction);
    player.energyRegenScale = 1 + eq.energyRegenBonus;
    this.magnetSystem.configure(up.magnetScale);
  }

  /** Этап 7В: смена экипировки в рантайме (гараж). */
  setEquipment(loadout: EquipmentLoadout | null): void {
    this.equipmentState.setLoadout(loadout);
    this.applyPlayerStats();
    if (this.campaign !== null) this.campaign.setExtraLives(this.equipmentState.extraLives);
  }

  /** Снимок визуала экипировки (объект переиспользуется, без аллокаций). */
  get equipmentVisualState(): EquipmentVisualState {
    const eq = this.equipmentState;
    const v = this.equipmentVisualValue;
    v.activeCount = eq.activeCount;
    v.weaponIcon = eq.has[0] === 1 ? (eq.itemIndex[0] as number) * 4 + (eq.rarityIndex[0] as number) : -1;
    v.armorIcon = eq.has[1] === 1 ? (eq.itemIndex[1] as number) * 4 + (eq.rarityIndex[1] as number) : -1;
    v.tailIcon = eq.has[2] === 1 ? (eq.itemIndex[2] as number) * 4 + (eq.rarityIndex[2] as number) : -1;
    v.coreIcon = eq.has[3] === 1 ? (eq.itemIndex[3] as number) * 4 + (eq.rarityIndex[3] as number) : -1;
    v.bladeActive = eq.bladeActive;
    v.bladeLength = eq.bladeLength;
    v.bladeRadius = eq.bladeRadius;
    v.autoShieldFlash = eq.autoShieldFlash;
    v.shockwaveSerial = eq.shockwaveSerial;
    v.shockwaveTimer = eq.shockwaveTimer;
    v.shockwaveDuration = SHOCKWAVE_FLASH_DURATION;
    v.shockwaveX = eq.shockwaveX;
    v.shockwaveY = eq.shockwaveY;
    v.shockwaveRadius = eq.shockwaveVisualRadius;
    v.mineRadius = eq.supernovaRadius;
    let count = 0;
    for (let i = 0; i < SUPERNOVA_MINE_POOL; i++) {
      if (eq.mineActive[i] !== 1) continue;
      v.mineX[count] = eq.mineX[i] as number;
      v.mineY[count] = eq.mineY[i] as number;
      v.mineLife[count] = eq.mineLife[i] as number;
      v.mineMaxLife[count] = eq.supernovaMineLife;
      count++;
    }
    v.mineCount = count;
    return v;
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

  /** Снимок перков и их визуала (объект переиспользуется, zero-GC). */
  get perkVisualState(): PerkVisualState {
    const value = this.perkVisualValue;
    const perks = this.perks;
    const player = this.player;
    const snake = player.snake;
    value.ownedMask = perks.ownedMask;
    value.levelMask = perks.levelMask;
    let count = 0;
    for (let i = 0; i < FIRE_TRAIL_POOL; i++) {
      if (!perks.isSparkActive(i)) continue;
      const out = value.sparks[count];
      if (out === undefined) break;
      out.x = perks.sparkXAt(i);
      out.y = perks.sparkYAt(i);
      out.age = perks.sparkAgeAt(i);
      count++;
    }
    value.sparkCount = count;
    const hasShield = perks.hasId('orbital-shield') && player.alive;
    value.shieldActive = hasShield;
    if (hasShield) {
      const orbit = snake.headRadius + ORBITAL_SHIELD_ORBIT_BONUS;
      value.shieldX = snake.x + Math.cos(perks.shieldAngle) * orbit;
      value.shieldY = snake.y + Math.sin(perks.shieldAngle) * orbit;
      value.shieldRadius = ORBITAL_SHIELD_HIT_RADIUS;
    } else {
      value.shieldX = 0;
      value.shieldY = 0;
      value.shieldRadius = 0;
    }
    value.shockFlash = perks.shockFlash;
    value.shockX = perks.shockX;
    value.shockY = perks.shockY;
    value.shockSerial = perks.shockSerial;
    value.shockTimerRatio = Math.min(1, perks.shockTimer / SHOCK_AURA_INTERVAL);
    value.awaitingChoice = perks.awaitingChoice;
    return value;
  }

  /** Снимок активного контракта для HUD (объект переиспользуется). */
  get contractState(): ContractState {
    return this.contracts.state;
  }

  /** Снимок спутника для рендера (объект переиспользуется). */
  get companionVisualState(): CompanionVisualState {
    const value = this.companionVisualValue;
    const def = this.companionDef;
    if (def === null) {
      value.active = false;
      value.id = '';
      value.index = -1;
      value.role = '';
      value.x = 0;
      value.y = 0;
      value.shieldFlash = 0;
      value.pulse = 0;
      return value;
    }
    value.active = this.player.alive;
    value.id = def.id;
    value.index = def.index;
    value.role = def.role;
    value.x = this.companionX;
    value.y = this.companionY;
    value.shieldFlash = this.companionShieldFlash;
    value.pulse = this.companionTimer;
    return value;
  }

  /** Счётчики текущего забега (объект живой, только чтение для приложения). */
  get runStats(): RunStats {
    return this.runStatsValue;
  }

  /** Звёзды за пройденный уровень Кампании (0, пока победы нет). */
  get campaignStars(): number {
    return this.campaignStarsValue;
  }

  /** Время текущего уровня Кампании от старта, секунды. */
  get campaignLevelTime(): number {
    return this.campaignLevelTimeValue;
  }

  /** Ранг игрока в момент смерти (0 — не умирал или сброшен при респавне). */
  get rankAtDeath(): number {
    return this.rankAtDeathValue;
  }

  /** id активного спутника или '' (без спутника). */
  get companionId(): string {
    return this.companionDef === null ? '' : this.companionDef.id;
  }

  /** Выбор перка в слоте 0..2 предложения; возвращает индекс выданного перка или -1. */
  choosePerk(slot: number): number {
    return this.perks.choose(slot);
  }

  /**
   * Проверка порогов перков вне шага (тесты/отладка): при первом достижении
   * Ур. 3/5/7 создаёт предложение 1 из 3 и возвращает true; время не двигает.
   */
  pollPerkOffer(): boolean {
    return this.maybeOfferPerk();
  }

  /** Установка активного спутника ('' — без спутника; неизвестный id игнорируется). */
  setCompanion(id: string): void {
    const def = companionById(id);
    this.companionDef = def;
    this.companionTimer = 0;
    this.companionShieldFlash = 0;
    if (def === null) return;
    const snake = this.player.snake;
    const cos = Math.cos(snake.angle);
    const sin = Math.sin(snake.angle);
    this.companionX = snake.x - cos * COMPANION_FOLLOW_BACK - sin * COMPANION_FOLLOW_SIDE;
    this.companionY = snake.y - sin * COMPANION_FOLLOW_BACK + cos * COMPANION_FOLLOW_SIDE;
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
    if (this.campaign === null) {
      this.campaign = new Campaign(data.index);
      this.campaign.setExtraLives(this.equipmentState.extraLives);
    } else {
      this.campaign.setExtraLives(this.equipmentState.extraLives);
      this.campaign.startCampaign(data.index);
    }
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
    campaign.setExtraLives(this.equipmentState.extraLives);
    this.equipmentState.resetTransient();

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
    this.campaignLevelTimeValue = 0;
    this.campaignStarsValue = 0;
    this.contracts.reset();
    this.resetRunStats();
    this.rankAtDeathValue = 0;
    this.lastAliveRankValue = this.leaderboard.playerRank;
    this.perks.clearTransient();
    this.lastPlayerChests = this.player.chests;
    this.prevHeadX = this.player.snake.x;
    this.prevHeadY = this.player.snake.y;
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
    this.lastPlayerChests = 0;
    this.prevHeadX = player.snake.x;
    this.prevHeadY = player.snake.y;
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
    this.campaignStarsValue = starsForCampaignResult(
      true,
      campaign.lives,
      this.campaignLevelTimeValue,
    );
    campaign.beginVictory();
    this.signals.push('victory', this.player.snake.x, this.player.snake.y, campaign.level);
  }

  /** Смерть игрока в кампании: в бою теряется жизнь, в collect — нет. */
  private handleCampaignPlayerDeath(): void {
    const campaign = this.campaign;
    if (campaign === null) return;
    if (campaign.phase !== 'boss') return;
    const eq = this.equipmentState;
    if (eq.aegisActive) {
      this.triggerShockwave(
        this.player.snake.x,
        this.player.snake.y,
        eq.shockwaveRadius,
        eq.shockwavePush,
      );
    }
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
    this.prevHeadX = player.snake.x;
    this.prevHeadY = player.snake.y;
    this.rankAtDeathValue = 0;
    this.lastAliveRankValue = 0;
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
    // Мягкая пауза выбора перка: мир и время стоят до выбора карточки.
    if (this.perks.awaitingChoice) return;
    // Первое достижение Ур. 3/5/7 за забег: предложение 1 из 3 и стоп шага.
    if (this.maybeOfferPerk()) return;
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
      this.campaignLevelTimeValue += h;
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

    // 7.5. Перки игрока, экипировка, спутник и счётчики забега (zero-GC).
    this.updatePlayerPerks(h);
    this.updateEquipment(h);
    this.updateCompanion(h);
    this.updateRunStats(h);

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
    if (this.player.alive && this.perks.hasId('quantum-vacuum')) {
      this.magnetSystem.applyPassive(
        this.player,
        this.loot,
        h,
        QUANTUM_VACUUM_RADIUS_BONUS,
        QUANTUM_VACUUM_SPEED,
      );
    }
    // Этап 7В: Ядро Магнита — усиление активного магнита и пассивный магнит.
    if (this.player.alive && this.equipmentState.magnetActive) {
      const eq = this.equipmentState;
      if (this.player.effects.magnet) {
        this.magnetSystem.applyPassive(
          this.player,
          this.loot,
          h,
          eq.magnetBonus,
          this.magnetSystem.maxSpeed,
        );
      } else if (eq.passiveRadius > 0) {
        this.magnetSystem.applyPull(
          this.player.snake.x,
          this.player.snake.y,
          this.loot,
          h,
          eq.passiveRadius * this.player.reachScale,
          eq.passiveSpeed,
        );
      }
    }

    // 10. Сундуки: удержание и награда после магнита (в кампании — только collect).
    if (campaignCollect) this.eventDirector.updateChest(h, this.timeValue);
    if (this.player.chests > this.lastPlayerChests) {
      const opened = this.player.chests - this.lastPlayerChests;
      this.lastPlayerChests = this.player.chests;
      this.runStatsValue.chests += opened;
      this.contracts.onChest(opened);
    }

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
      this.updateRankProgress();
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
      hash = this.mix(hash, campaign.extraLives);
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

    // Этап 7Б: перки, маска выдачи, пул искр, контракты, спутник и счётчики.
    const perks = this.perks;
    hash = this.mix(hash, perks.levelMask);
    hash = this.mix(hash, perks.ownedMask);
    hash = this.mix(hash, perks.offerA + 1);
    hash = this.mix(hash, perks.offerB + 1);
    hash = this.mix(hash, perks.offerC + 1);
    hash = this.mix(hash, perks.offerThreshold);
    hash = this.mix(hash, perks.fireTrailTimer);
    hash = this.mix(hash, perks.shockTimer);
    hash = this.mix(hash, perks.shieldAngle);
    hash = this.mix(hash, perks.shockSerial);
    hash = this.mix(hash, perks.shockFlash);
    for (let i = 0; i < FIRE_TRAIL_POOL; i++) {
      if (!perks.isSparkActive(i)) continue;
      hash = this.mix(hash, 1);
      hash = this.mix(hash, perks.sparkXAt(i));
      hash = this.mix(hash, perks.sparkYAt(i));
      hash = this.mix(hash, perks.sparkAgeAt(i));
    }
    hash = this.mix(hash, this.contracts.index);
    hash = this.mix(hash, this.contracts.progress);
    hash = this.mix(hash, this.contracts.completedCount);
    hash = this.mix(hash, this.contracts.completedSerial);
    hash = this.mix(hash, this.contracts.awardedCoins);
    hash = this.mix(hash, this.contracts.awardedTrophies);
    hash = this.mix(hash, this.contracts.awardedXp);
    hash = this.mix(hash, companionIndexById(this.companionId));
    hash = this.mix(hash, this.companionX);
    hash = this.mix(hash, this.companionY);
    hash = this.mix(hash, this.companionTimer);
    hash = this.mix(hash, this.companionShieldFlash);
    const runStats = this.runStatsValue;
    hash = this.mix(hash, runStats.crystals);
    hash = this.mix(hash, runStats.coins);
    hash = this.mix(hash, runStats.potions);
    hash = this.mix(hash, runStats.chests);
    hash = this.mix(hash, runStats.kills);
    hash = this.mix(hash, runStats.bosses);
    hash = this.mix(hash, runStats.bossArmorHits);
    hash = this.mix(hash, runStats.distance);
    hash = this.mix(hash, runStats.boostTime);
    hash = this.mix(hash, runStats.aliveTime);
    hash = this.mix(hash, runStats.maxLevel);
    hash = this.mix(hash, runStats.top5Reached ? 1 : 0);
    hash = this.mix(hash, runStats.kingReached ? 1 : 0);
    hash = this.mix(hash, this.campaignLevelTimeValue);
    hash = this.mix(hash, this.campaignStarsValue);
    const equipment = this.equipmentState;
    for (let i = 0; i < 4; i++) {
      hash = this.mix(hash, equipment.has[i] as number);
      hash = this.mix(hash, equipment.itemIndex[i] as number);
      hash = this.mix(hash, equipment.rarityIndex[i] as number);
      hash = this.mix(hash, equipment.level[i] as number);
    }
    hash = this.mix(hash, equipment.fangsTimer);
    hash = this.mix(hash, equipment.autoShieldTimer);
    hash = this.mix(hash, equipment.autoShieldFlash);
    hash = this.mix(hash, equipment.supernovaTimer);
    hash = this.mix(hash, equipment.heartTimer);
    hash = this.mix(hash, equipment.vortexTimer);
    hash = this.mix(hash, equipment.coinAccumulator);
    hash = this.mix(hash, equipment.shockwaveTimer);
    hash = this.mix(hash, equipment.shockwaveSerial);
    hash = this.mix(hash, equipment.bladeActive ? 1 : 0);
    hash = this.mix(hash, equipment.mineCursor);
    for (let i = 0; i < SUPERNOVA_MINE_POOL; i++) {
      if (equipment.mineActive[i] !== 1) continue;
      hash = this.mix(hash, i + 1);
      hash = this.mix(hash, equipment.mineX[i] as number);
      hash = this.mix(hash, equipment.mineY[i] as number);
      hash = this.mix(hash, equipment.mineLife[i] as number);
      hash = this.mix(hash, equipment.mineCooldown[i] as number);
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
        this.runStatsValue.crystals++;
        this.contracts.onCrystal(1);
      } else if (item.kind === 'coin') {
        this.signals.push('coin', item.x, item.y, item.score);
        this.runStatsValue.coins++;
        this.contracts.onCoin(1);
        const eq = this.equipmentState;
        if (eq.greedActive && eq.coinBonus > 0) {
          eq.coinAccumulator += eq.coinBonus;
          while (eq.coinAccumulator >= 1 - 1e-9) {
            eq.coinAccumulator = Math.max(0, eq.coinAccumulator - 1);
            this.signals.push('coin', item.x, item.y, item.score);
            this.runStatsValue.coins++;
            this.contracts.onCoin(1);
          }
        }
      } else if (item.kind === 'potion') {
        this.signals.push('potion', item.x, item.y, item.variant);
        this.runStatsValue.potions++;
        this.contracts.onPotion(1);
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
    if (actor.isPlayer) {
      const liveRank = this.leaderboard.playerRank;
      const deathRank = liveRank > 0 ? liveRank : this.lastAliveRankValue;
      this.rankAtDeathValue = deathRank > 0 ? deathRank : 0;
    }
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
    const playerKiller = killer !== undefined && killer !== actor && killer.alive && killer.isPlayer;
    const perkCoinMultiplier =
      playerKiller && this.perks.hasId('armor-tail') ? ARMOR_TAIL_COIN_MULTIPLIER : 1;
    const greedMultiplier =
      playerKiller && this.equipmentState.greedActive ? 1 + this.equipmentState.coinBonus : 1;
    const coinMultiplier = perkCoinMultiplier * greedMultiplier;
    this.dropSystem.drop(actor, this.loot, this.arena, this.rng, this.timeValue, coinMultiplier);
    if (actor.isPlayer) this.signals.push('death', deathX, deathY, mass);
    if (killer !== undefined && killer !== actor && killer.alive) {
      const multiplier = bountyTarget && killer.isPlayer ? BOUNTY_MULTIPLIER : 1;
      const points = (50 + Math.floor(mass / 10)) * multiplier;
      killer.score += points;
      killer.kills++;
      killer.killScore += points;
      if (killer.isPlayer) {
        this.signals.push('kill', deathX, deathY, mass);
        this.runStatsValue.kills++;
        this.contracts.onKill(1);
        if (this.perks.hasId('energy-vampire')) killer.energy = BOOST_MAX_ENERGY;
        if (this.perks.hasId('armor-tail')) {
          killer.energy = Math.min(BOOST_MAX_ENERGY, killer.energy + ARMOR_TAIL_ENERGY_BONUS);
        }
      }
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
    const stats = this.runStatsValue;
    const contractTotal = this.contracts.completedCount;
    result.maxLevel = stats.maxLevel;
    result.contracts = contractTotal;
    result.coins = stats.coins;
    result.xp =
      runXpFor({
        crystals: stats.crystals,
        kills: stats.kills,
        bosses: stats.bosses,
        distance: stats.distance,
      }) + this.contracts.awardedXp;
    result.trophies =
      this.contracts.awardedTrophies +
      trophyDeltaForRun({
        mode: 'treasure',
        timePlayed: TREASURE_DURATION,
        rank: result.rank,
        top5Reached: stats.top5Reached,
        kingReached: stats.kingReached,
      });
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
        if (actor.level >= other.level + this.eatGapFor(actor)) {
          this.handleLethal(other, ownerId, index);
          return;
        }
        if (other.level >= actor.level + this.eatGapFor(other)) {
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
    const gapActor = this.eatGapFor(actor);
    const gapOther = this.eatGapFor(other);
    if (levelDiff >= gapActor) {
      this.handleLethal(other, otherIndex, index);
      return;
    }
    if (levelDiff <= -gapOther) {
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
      if (actor.isPlayer) this.triggerAegisOnShieldBreak(actor);
      this.bounce(actor);
      return;
    }
    const length = actor.snake.length;
    if (length > TAIL_CUT_MIN_LENGTH) {
      // Этап 7В: Карбон-Чешуя снижает потерю хвоста при столкновениях.
      const reduction =
        actor.isPlayer && this.equipmentState.carbonActive
          ? this.equipmentState.damageReduction
          : 0;
      const cut = Math.max(TAIL_CUT_MIN_CUT * (1 - reduction), length * TAIL_CUT_FRACTION * (1 - reduction));
      const remaining = Math.max(TAIL_CUT_MIN_LENGTH, length - cut);
      if (remaining < length) {
        actor.snake.shrink(length - remaining);
        actor.syncEvolution();
      }
    }
    actor.invulnUntil = this.timeValue + TAIL_CUT_INVULN * actor.invulnScale;
    this.bounce(actor);
  }

  /** Первое достижение Ур. 3/5/7 за забег: детерминированное предложение 1 из 3. */
  private maybeOfferPerk(): boolean {
    const player = this.player;
    if (!player.alive) return false;
    const level = player.level;
    if (level < (PERK_OFFER_LEVELS[0] as number)) return false;
    for (let i = 0; i < PERK_OFFER_LEVELS.length; i++) {
      const threshold = PERK_OFFER_LEVELS[i] as number;
      if (level < threshold) break;
      if ((this.perks.levelMask & (1 << i)) !== 0) continue;
      if (this.perks.rollOffer(this.rng, threshold)) return true;
    }
    return false;
  }

  /** Эффекты шести перков игрока: искры, шоковая аура, орбитальный щит. */
  private updatePlayerPerks(dt: number): void {
    const perks = this.perks;
    const player = this.player;
    if (perks.shockFlash > 0) {
      perks.shockFlash = perks.shockFlash > dt ? perks.shockFlash - dt : 0;
    }
    perks.updateSparks(dt);
    if (!player.alive) return;
    const snake = player.snake;
    const time = this.timeValue;

    // 1. Огненный след: искры за хвостом каждые 0.3 с.
    if (perks.hasId('fire-trail')) {
      perks.fireTrailTimer += dt;
      while (perks.fireTrailTimer >= FIRE_TRAIL_INTERVAL) {
        perks.fireTrailTimer -= FIRE_TRAIL_INTERVAL;
        if (snake.getBodyPointAtDistance(snake.length, this.tailPoint)) {
          perks.spawnSpark(this.tailPoint.x, this.tailPoint.y);
        } else {
          const back = snake.headRadius + 8;
          perks.spawnSpark(
            snake.x - Math.cos(snake.angle) * back,
            snake.y - Math.sin(snake.angle) * back,
          );
        }
      }
      for (let i = 0; i < FIRE_TRAIL_POOL; i++) {
        if (!perks.isSparkActive(i)) continue;
        const sx = perks.sparkXAt(i);
        const sy = perks.sparkYAt(i);
        for (let a = 1; a < this.actors.length; a++) {
          const bot = this.actors[a] as Actor;
          if (!bot.alive) continue;
          if (bot.level > player.level) continue;
          const dx = bot.snake.x - sx;
          const dy = bot.snake.y - sy;
          const reach = FIRE_TRAIL_RADIUS + bot.snake.headRadius;
          if (dx * dx + dy * dy > reach * reach) continue;
          const until = time + FIRE_TRAIL_SLOW_DURATION;
          if (until > bot.slowUntil) bot.slowUntil = until;
        }
        this.bossEffects.youngOnContact(
          sx,
          sy,
          FIRE_TRAIL_RADIUS,
          this.loot,
          this.arena,
          this.rng,
          time,
        );
      }
    }

    // 2. Шоковая аура: раз в 3 с молния по ближайшему змеёнышу в радиусе 220.
    if (perks.hasId('shock-aura')) {
      if (perks.shockTimer < SHOCK_AURA_INTERVAL) {
        perks.shockTimer = Math.min(
          SHOCK_AURA_INTERVAL,
          perks.shockTimer + dt * this.equipmentState.chargeRate,
        );
      }
      if (perks.shockTimer >= SHOCK_AURA_INTERVAL) {
        const index = this.bossEffects.nearestYoungIndex(
          snake.x,
          snake.y,
          SHOCK_AURA_RADIUS,
        );
        if (index >= 0) {
          const young = this.bossEffects.young.pool.getAt(index);
          const tx = young.snake.x;
          const ty = young.snake.y;
          if (
            this.bossEffects.killYoungAt(
              index,
              this.loot,
              this.arena,
              this.rng,
              time,
            )
          ) {
            // Заряд потрачен только при реальной цели.
            perks.shockTimer = 0;
            perks.shockSerial++;
            perks.shockFlash = SHOCK_AURA_FLASH;
            perks.shockX = tx;
            perks.shockY = ty;
          }
        }
      }
    }

    // 6. Орбитальный щит: шар на орбите headRadius + 30.
    if (perks.hasId('orbital-shield')) {
      perks.shieldAngle = wrapAngle(perks.shieldAngle + ORBITAL_SHIELD_SPEED * dt);
      const orbit = snake.headRadius + ORBITAL_SHIELD_ORBIT_BONUS;
      const bx = snake.x + Math.cos(perks.shieldAngle) * orbit;
      const by = snake.y + Math.sin(perks.shieldAngle) * orbit;
      this.bossEffects.projectilesOnContact(bx, by, ORBITAL_SHIELD_HIT_RADIUS);
      this.bossEffects.youngOnContact(
        bx,
        by,
        ORBITAL_SHIELD_HIT_RADIUS,
        this.loot,
        this.arena,
        this.rng,
        time,
      );
    }
  }

  /** Порог разницы уровней для пожирания: у игрока с Легендарным Клинком +1. */
  private eatGapFor(actor: Actor): number {
    if (actor.isPlayer) return this.equipmentState.eatGap;
    return FOOD_CHAIN_LEVEL_GAP;
  }

  /** Укорачивает бота уроном экипировки (не ниже EQUIPMENT_MIN_BOT_LENGTH). */
  private shrinkBot(bot: Actor, amount: number): boolean {
    if (!Number.isFinite(amount) || amount <= 0) return false;
    const length = bot.snake.length;
    if (length <= EQUIPMENT_MIN_BOT_LENGTH) return false;
    const next = Math.max(EQUIPMENT_MIN_BOT_LENGTH, length - amount);
    if (next >= length) return false;
    bot.snake.shrink(length - next);
    bot.syncEvolution();
    return true;
  }

  /**
   * Эффекты экипировки игрока за шаг: авто-щит Анкило, плазменные клыки,
   * крио-жало, квантовый клинок при бусте, вихрь-турбина, мини-мины
   * «Сверхновой» и ударная волна Сердца Метатрона. Без аллокаций.
   */
  private updateEquipment(dt: number): void {
    const eq = this.equipmentState;
    if (eq.shockwaveTimer > 0) {
      eq.shockwaveTimer = eq.shockwaveTimer > dt ? eq.shockwaveTimer - dt : 0;
    }
    if (eq.autoShieldFlash > 0) {
      eq.autoShieldFlash = eq.autoShieldFlash > dt ? eq.autoShieldFlash - dt : 0;
    }
    this.updateSupernovaMines(dt);
    const player = this.player;
    if (!player.alive) {
      eq.bladeActive = false;
      return;
    }
    const snake = player.snake;
    const time = this.timeValue;
    const charge = eq.chargeRate;
    eq.bladeActive = false;

    // 1. Анкило-Панцирь: периодический авто-щит, если щита нет.
    if (eq.ankyloActive && eq.autoShieldInterval > 0) {
      if (player.shieldCharges === 0) {
        eq.autoShieldTimer += dt * charge;
        if (eq.autoShieldTimer >= eq.autoShieldInterval) {
          eq.autoShieldTimer = 0;
          player.shieldCharges = 1;
          eq.autoShieldFlash = EQUIPMENT_SHIELD_FLASH;
        }
      } else if (eq.autoShieldTimer > eq.autoShieldInterval) {
        eq.autoShieldTimer = eq.autoShieldInterval;
      }
    }

    // 2. Плазменные Клыки: урон и замедление мелких ботов, сбивание снарядов/миньонов.
    if (eq.fangsActive && eq.fangsInterval > 0) {
      eq.fangsTimer += dt * charge;
      while (eq.fangsTimer >= eq.fangsInterval) {
        eq.fangsTimer -= eq.fangsInterval;
        const reach = snake.headRadius + eq.fangsRadius;
        for (let i = 1; i < this.actors.length; i++) {
          const bot = this.actors[i] as Actor;
          if (!bot.alive) continue;
          if (bot.level > player.level + 1) continue;
          const dx = bot.snake.x - snake.x;
          const dy = bot.snake.y - snake.y;
          const r = reach + bot.snake.headRadius;
          if (dx * dx + dy * dy > r * r) continue;
          this.shrinkBot(bot, eq.fangsDamage);
          const until = time + FANGS_SLOW_DURATION;
          if (until > bot.slowUntil) bot.slowUntil = until;
        }
        this.bossEffects.projectilesOnContact(snake.x, snake.y, reach);
        this.bossEffects.youngOnContact(
          snake.x,
          snake.y,
          reach,
          this.loot,
          this.arena,
          this.rng,
          time,
        );
      }
    }

    // 3. Крио-Жало: замедление ботов в радиусе головы.
    if (eq.cryoActive) {
      const reach = snake.headRadius + eq.cryoRadius;
      const until = time + eq.cryoSlowDuration;
      for (let i = 1; i < this.actors.length; i++) {
        const bot = this.actors[i] as Actor;
        if (!bot.alive) continue;
        const dx = bot.snake.x - snake.x;
        const dy = bot.snake.y - snake.y;
        const r = reach + bot.snake.headRadius;
        if (dx * dx + dy * dy <= r * r && until > bot.slowUntil) bot.slowUntil = until;
      }
    }

    // 4. Квантовый Клинок Всевластия: энергомеч при бусте рубит снаряды и миньонов.
    if (eq.bladePresent && (player.boostActive || player.freeBoost)) {
      eq.bladeActive = true;
      const cos = Math.cos(snake.angle);
      const sin = Math.sin(snake.angle);
      const start = snake.headRadius * 0.5;
      const steps = 4;
      for (let s = 0; s <= steps; s++) {
        const d = start + (eq.bladeLength * s) / steps;
        const bx = snake.x + cos * d;
        const by = snake.y + sin * d;
        this.bossEffects.projectilesOnContact(bx, by, eq.bladeRadius);
        this.bossEffects.youngOnContact(
          bx,
          by,
          eq.bladeRadius,
          this.loot,
          this.arena,
          this.rng,
          time,
        );
      }
    }

    // 5. Вихрь-Турбина: притяжение лута к хвосту и периодический урон.
    if (eq.vortexActive) {
      let tailX: number;
      let tailY: number;
      if (snake.getBodyPointAtDistance(snake.length, this.tailPoint)) {
        tailX = this.tailPoint.x;
        tailY = this.tailPoint.y;
      } else {
        const back = snake.headRadius + 12;
        tailX = snake.x - Math.cos(snake.angle) * back;
        tailY = snake.y - Math.sin(snake.angle) * back;
      }
      this.magnetSystem.applyPull(tailX, tailY, this.loot, dt, eq.vortexRadius, eq.vortexPull);
      eq.vortexTimer += dt * charge;
      while (eq.vortexTimer >= eq.vortexInterval && eq.vortexInterval > 0) {
        eq.vortexTimer -= eq.vortexInterval;
        const slowUntil = time + VORTEX_SLOW_DURATION;
        for (let i = 1; i < this.actors.length; i++) {
          const bot = this.actors[i] as Actor;
          if (!bot.alive) continue;
          const dx = bot.snake.x - tailX;
          const dy = bot.snake.y - tailY;
          const sum = eq.vortexRadius + bot.snake.headRadius;
          if (dx * dx + dy * dy > sum * sum) continue;
          this.shrinkBot(bot, eq.vortexDamage);
          if (slowUntil > bot.slowUntil) bot.slowUntil = slowUntil;
        }
        this.bossEffects.youngOnContact(
          tailX,
          tailY,
          eq.vortexRadius,
          this.loot,
          this.arena,
          this.rng,
          time,
        );
      }
    }

    // 6. Реактор «Сверхновая»: при бусте периодически роняет мини-мины за хвостом.
    if (eq.supernovaActive && (player.boostActive || player.freeBoost)) {
      eq.supernovaTimer += dt * charge;
      const interval = eq.supernovaInterval > 0 ? eq.supernovaInterval : 0.6;
      let guard = 0;
      while (eq.supernovaTimer >= interval && guard < 8) {
        eq.supernovaTimer -= interval;
        guard++;
        this.spawnSupernovaMine();
      }
      if (eq.supernovaTimer > interval) eq.supernovaTimer = interval;
    } else if (eq.supernovaTimer > 0) {
      eq.supernovaTimer = 0;
    }

    // 7. Сердце Метатрона: ударная волна по врагам/снарядам с кулдауном.
    if (eq.heartActive && eq.heartWaveCooldown > 0) {
      if (eq.heartTimer < eq.heartWaveCooldown) {
        eq.heartTimer = Math.min(eq.heartWaveCooldown, eq.heartTimer + dt * charge);
      }
      if (eq.heartTimer >= eq.heartWaveCooldown) {
        if (this.heartWaveHasTargets(snake.x, snake.y, eq.heartWaveRadius)) {
          this.applyHeartWave(snake.x, snake.y);
          eq.heartTimer = 0;
        }
      }
    }
  }

  /** Мини-мина «Сверхновой» за хвостом (клэмп в арену, пул ≤8). */
  private spawnSupernovaMine(): void {
    const eq = this.equipmentState;
    if (eq.mineCount >= SUPERNOVA_MINE_POOL) return;
    const snake = this.player.snake;
    let x: number;
    let y: number;
    if (snake.getBodyPointAtDistance(snake.length, this.tailPoint)) {
      x = this.tailPoint.x;
      y = this.tailPoint.y;
    } else {
      const back = snake.headRadius + 12;
      x = snake.x - Math.cos(snake.angle) * back;
      y = snake.y - Math.sin(snake.angle) * back;
    }
    this.arena.clampInto(x, y, eq.supernovaRadius + 4, this.clampPoint);
    eq.spawnMine(this.clampPoint.x, this.clampPoint.y, eq.supernovaMineLife);
  }

  /**
   * Жизнь и срабатывание мини-мин: истечение срока, кулдаун 0.8 с на мину,
   * урон ботам/миньонам и броне босса. Не чаще одного срабатывания за шаг.
   */
  private updateSupernovaMines(dt: number): void {
    const eq = this.equipmentState;
    for (let i = 0; i < SUPERNOVA_MINE_POOL; i++) {
      if (eq.mineActive[i] !== 1) continue;
      const life = (eq.mineLife[i] as number) - dt;
      if (life <= 0) {
        eq.releaseMine(i);
        continue;
      }
      eq.mineLife[i] = life;
      let cooldown = (eq.mineCooldown[i] as number) - dt;
      if (cooldown > 0) {
        eq.mineCooldown[i] = cooldown;
        continue;
      }
      eq.mineCooldown[i] = 0;
      const mx = eq.mineX[i] as number;
      const my = eq.mineY[i] as number;
      const radius = eq.supernovaRadius;
      let triggered = false;
      const slowUntil = this.timeValue + VORTEX_SLOW_DURATION;
      for (let a = 1; a < this.actors.length; a++) {
        const bot = this.actors[a] as Actor;
        if (!bot.alive) continue;
        const dx = bot.snake.x - mx;
        const dy = bot.snake.y - my;
        const sum = radius + bot.snake.headRadius;
        if (dx * dx + dy * dy > sum * sum) continue;
        this.shrinkBot(bot, eq.supernovaDamage);
        if (slowUntil > bot.slowUntil) bot.slowUntil = slowUntil;
        triggered = true;
      }
      if (
        this.bossEffects.youngOnContact(mx, my, radius, this.loot, this.arena, this.rng, this.timeValue) > 0
      ) {
        triggered = true;
      }
      const boss = this.bossValue;
      if (boss !== null && boss.alive && !boss.defeated) {
        const dx = boss.snake.x - mx;
        const dy = boss.snake.y - my;
        const sum = radius + boss.snake.headRadius;
        if (dx * dx + dy * dy <= sum * sum && boss.hitArmor(this.timeValue, 'mine')) {
          this.applyBossArmorHit(boss, mx, my);
          triggered = true;
        }
      }
      if (triggered) eq.mineCooldown[i] = SUPERNOVA_MINE_COOLDOWN;
    }
  }

  private heartWaveHasTargets(x: number, y: number, radius: number): boolean {
    for (let i = 1; i < this.actors.length; i++) {
      const bot = this.actors[i] as Actor;
      if (!bot.alive) continue;
      const dx = bot.snake.x - x;
      const dy = bot.snake.y - y;
      const sum = radius + bot.snake.headRadius;
      if (dx * dx + dy * dy <= sum * sum) return true;
    }
    const boss = this.bossValue;
    if (boss !== null && boss.alive && !boss.defeated) {
      const dx = boss.snake.x - x;
      const dy = boss.snake.y - y;
      const sum = radius + boss.snake.headRadius;
      if (dx * dx + dy * dy <= sum * sum) return true;
    }
    if (this.bossEffects.nearestYoungIndex(x, y, radius) >= 0) return true;
    if (this.bossEffects.nearestProjectileIndex(x, y, radius) >= 0) return true;
    return false;
  }

  /** Ударная волна Сердца Метатрона: боты, миньоны, снаряды и броня босса. */
  private applyHeartWave(x: number, y: number): void {
    const eq = this.equipmentState;
    const radius = eq.heartWaveRadius;
    const slowUntil = this.timeValue + HEART_WAVE_SLOW_DURATION;
    for (let i = 1; i < this.actors.length; i++) {
      const bot = this.actors[i] as Actor;
      if (!bot.alive) continue;
      const dx = bot.snake.x - x;
      const dy = bot.snake.y - y;
      const sum = radius + bot.snake.headRadius;
      if (dx * dx + dy * dy > sum * sum) continue;
      this.shrinkBot(bot, eq.heartWaveDamage);
      if (slowUntil > bot.slowUntil) bot.slowUntil = slowUntil;
    }
    this.bossEffects.projectilesOnContact(x, y, radius);
    this.bossEffects.youngOnContact(x, y, radius, this.loot, this.arena, this.rng, this.timeValue);
    const boss = this.bossValue;
    if (boss !== null && boss.alive && !boss.defeated) {
      const dx = boss.snake.x - x;
      const dy = boss.snake.y - y;
      const sum = radius + boss.snake.headRadius;
      if (dx * dx + dy * dy <= sum * sum && boss.hitArmor(this.timeValue, 'mine')) {
        this.applyBossArmorHit(boss, x, y);
      }
    }
    this.triggerShockwaveVisual(x, y, radius);
  }

  private triggerAegisOnShieldBreak(actor: Actor): void {
    const eq = this.equipmentState;
    if (!eq.aegisActive) return;
    this.triggerShockwave(actor.snake.x, actor.snake.y, eq.shockwaveRadius, eq.shockwavePush);
  }

  /** Волна отброса Эгиды: боты, миньоны и босс отлетают, не покидая арену. */
  private triggerShockwave(x: number, y: number, radius: number, push: number): void {
    if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(push) || push <= 0) return;
    for (let i = 1; i < this.actors.length; i++) {
      const bot = this.actors[i] as Actor;
      if (!bot.alive) continue;
      const dx = bot.snake.x - x;
      const dy = bot.snake.y - y;
      const sum = radius + bot.snake.headRadius;
      if (dx * dx + dy * dy > sum * sum) continue;
      this.pushSnakeAway(bot.snake, x, y, push);
    }
    const youngPool = this.bossEffects.young.pool;
    for (let i = 0; i < youngPool.capacity; i++) {
      const young = youngPool.getAt(i);
      if (!young.active) continue;
      const dx = young.snake.x - x;
      const dy = young.snake.y - y;
      const sum = radius + young.snake.headRadius;
      if (dx * dx + dy * dy > sum * sum) continue;
      this.pushSnakeAway(young.snake, x, y, push);
    }
    const boss = this.bossValue;
    if (boss !== null && boss.alive && !boss.defeated) {
      const dx = boss.snake.x - x;
      const dy = boss.snake.y - y;
      const sum = radius + boss.snake.headRadius;
      if (dx * dx + dy * dy <= sum * sum) {
        const dist = Math.sqrt(dx * dx + dy * dy);
        let nx: number;
        let ny: number;
        if (dist < 1e-6) {
          nx = Math.cos(boss.snake.angle);
          ny = Math.sin(boss.snake.angle);
        } else {
          nx = dx / dist;
          ny = dy / dist;
        }
        this.arena.clampInto(
          boss.snake.x + nx * push,
          boss.snake.y + ny * push,
          boss.snake.headRadius + 4,
          this.clampPoint,
        );
        boss.teleportTo(this.clampPoint.x, this.clampPoint.y, boss.snake.angle);
      }
    }
    this.triggerShockwaveVisual(x, y, radius);
  }

  private pushSnakeAway(snake: Actor['snake'], fromX: number, fromY: number, distance: number): void {
    let dx = snake.x - fromX;
    let dy = snake.y - fromY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 1e-6) {
      dx = Math.cos(snake.angle);
      dy = Math.sin(snake.angle);
    } else {
      dx /= dist;
      dy /= dist;
    }
    this.arena.clampInto(
      snake.x + dx * distance,
      snake.y + dy * distance,
      snake.headRadius + 4,
      this.clampPoint,
    );
    const config = this.pushConfig;
    config.x = this.clampPoint.x;
    config.y = this.clampPoint.y;
    config.angle = snake.angle;
    config.speed = snake.speed;
    config.turnRate = snake.turnRate;
    config.thickness = snake.thickness;
    config.startLength = snake.length;
    snake.reset(config);
  }

  private triggerShockwaveVisual(x: number, y: number, radius: number): void {
    const eq = this.equipmentState;
    eq.shockwaveTimer = SHOCKWAVE_FLASH_DURATION;
    eq.shockwaveX = x;
    eq.shockwaveY = y;
    eq.shockwaveVisualRadius = radius;
    eq.shockwaveSerial++;
  }

  /** Спутник: сглаженное следование за головой и роль (сборщик/защитник/охотник). */
  private updateCompanion(dt: number): void {
    if (this.companionShieldFlash > 0) {
      this.companionShieldFlash =
        this.companionShieldFlash > dt ? this.companionShieldFlash - dt : 0;
    }
    const def = this.companionDef;
    const player = this.player;
    if (def === null || !player.alive) return;
    const snake = player.snake;
    const cos = Math.cos(snake.angle);
    const sin = Math.sin(snake.angle);
    const targetX = snake.x - cos * COMPANION_FOLLOW_BACK - sin * COMPANION_FOLLOW_SIDE;
    const targetY = snake.y - sin * COMPANION_FOLLOW_BACK + cos * COMPANION_FOLLOW_SIDE;
    const k = Math.min(1, dt * COMPANION_FOLLOW_LERP);
    this.companionX += (targetX - this.companionX) * k;
    this.companionY += (targetY - this.companionY) * k;
    this.companionTimer += dt;
    if (def.role === 'collector') {
      if (this.companionTimer >= COLLECTOR_INTERVAL) {
        this.companionTimer = 0;
        this.companionCollect();
      }
    } else if (def.role === 'defender') {
      if (this.companionTimer >= DEFENDER_INTERVAL) {
        this.companionTimer = 0;
        this.companionDefend();
      }
    } else if (this.companionTimer >= HUNTER_INTERVAL) {
      if (this.companionHunt()) this.companionTimer = 0;
      else this.companionTimer = HUNTER_INTERVAL;
    }
  }

  /** Сборщик: до 3 ближайших монет/кристаллов в радиусе 150 отдаёт игроку. */
  private companionCollect(): void {
    const player = this.player;
    const loot = this.loot;
    let collected = 0;
    while (collected < COLLECTOR_MAX_ITEMS) {
      let bestId = -1;
      let bestSq = COLLECTOR_RADIUS * COLLECTOR_RADIUS;
      for (let i = 0; i < loot.capacity; i++) {
        const item = loot.getItem(i);
        if (!item.active) continue;
        if (item.kind !== 'coin' && item.kind !== 'crystal') continue;
        const dx = item.x - this.companionX;
        const dy = item.y - this.companionY;
        const distSq = dx * dx + dy * dy;
        if (distSq <= bestSq && (bestId === -1 || distSq < bestSq)) {
          bestId = item.id;
          bestSq = distSq;
        }
      }
      if (bestId < 0) break;
      const item = loot.getItem(bestId);
      if (!item.active) break;
      this.consumeLoot(player, item);
      collected++;
    }
  }

  /** Защитник: ближайший снаряд/миньон в радиусе 220, иначе мини-щит 1.5 с. */
  private companionDefend(): void {
    const player = this.player;
    const pIndex = this.bossEffects.nearestProjectileIndex(
      this.companionX,
      this.companionY,
      DEFENDER_RADIUS,
    );
    const yIndex = this.bossEffects.nearestYoungIndex(
      this.companionX,
      this.companionY,
      DEFENDER_RADIUS,
    );
    let pDist = Number.POSITIVE_INFINITY;
    let yDist = Number.POSITIVE_INFINITY;
    if (pIndex >= 0) {
      const projectile = this.bossEffects.projectiles.pool.getAt(pIndex);
      if (projectile.active) {
        const dx = projectile.x - this.companionX;
        const dy = projectile.y - this.companionY;
        pDist = dx * dx + dy * dy;
      }
    }
    if (yIndex >= 0) {
      const young = this.bossEffects.young.pool.getAt(yIndex);
      if (young.active) {
        const dx = young.snake.x - this.companionX;
        const dy = young.snake.y - this.companionY;
        yDist = dx * dx + dy * dy;
      }
    }
    if (pIndex >= 0 && pDist <= yDist) {
      if (this.bossEffects.destroyProjectileAt(pIndex)) {
        this.companionShieldFlash = 0.4;
        return;
      }
    }
    if (yIndex >= 0) {
      if (
        this.bossEffects.killYoungAt(
          yIndex,
          this.loot,
          this.arena,
          this.rng,
          this.timeValue,
        )
      ) {
        this.companionShieldFlash = 0.4;
        return;
      }
    }
    const until = this.timeValue + DEFENDER_SHIELD_TIME;
    if (until > player.invulnUntil) player.invulnUntil = until;
    this.companionShieldFlash = DEFENDER_SHIELD_TIME;
  }

  /** Охотник: ближайший змеёныш в радиусе 200; без цели заряд сохраняется. */
  private companionHunt(): boolean {
    const index = this.bossEffects.nearestYoungIndex(
      this.companionX,
      this.companionY,
      HUNTER_RADIUS,
    );
    if (index < 0) return false;
    return this.bossEffects.killYoungAt(
      index,
      this.loot,
      this.arena,
      this.rng,
      this.timeValue,
    );
  }

  /** Непрерывные счётчики забега и контракты (время, дистанция, буст, уровень). */
  private updateRunStats(dt: number): void {
    const player = this.player;
    const stats = this.runStatsValue;
    if (player.alive) {
      stats.aliveTime += dt;
      const dx = player.snake.x - this.prevHeadX;
      const dy = player.snake.y - this.prevHeadY;
      const moved = Math.sqrt(dx * dx + dy * dy);
      if (moved > 0 && moved < 300) {
        stats.distance += moved;
        this.contracts.onDistance(moved);
      }
      this.contracts.onSurvive(dt);
      if (player.boostActive || player.freeBoost) {
        stats.boostTime += dt;
        this.contracts.onBoost(dt);
      }
      const level = player.level;
      if (level > stats.maxLevel) stats.maxLevel = level;
      this.contracts.onLevel(level);
    }
    this.prevHeadX = player.snake.x;
    this.prevHeadY = player.snake.y;
  }

  /** Флаги Топ-5/Короля Арены (после ≥30 с) и контракт «Войди в Топ-5». */
  private updateRankProgress(): void {
    const player = this.player;
    if (!player.alive) return;
    const rank = this.leaderboard.playerRank;
    if (rank > 0) this.lastAliveRankValue = rank;
    const inTop5 = rank >= 1 && rank <= TROPHY_TOP5_MAX_RANK;
    if (inTop5 && this.runStatsValue.aliveTime >= TROPHY_MIN_TIME) {
      this.runStatsValue.top5Reached = true;
      if (rank === 1) this.runStatsValue.kingReached = true;
    }
    this.contracts.onTop5(inTop5);
  }

  /** Снятие брони босса: контракт, счётчик и +40 энергии «Бронебойного хвоста». */
  private onBossArmorHit(): void {
    this.runStatsValue.bossArmorHits++;
    this.contracts.onBossArmor(1);
    const player = this.player;
    if (this.perks.hasId('armor-tail') && player.alive) {
      player.energy = Math.min(BOOST_MAX_ENERGY, player.energy + ARMOR_TAIL_ENERGY_BONUS);
    }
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
    this.runStatsValue.bosses++;
    this.contracts.onBossDefeated(1);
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
      this.onBossArmorHit();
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
    this.applyBossArmorHit(boss, this.mines.hitX, this.mines.hitY);
  }

  /** Общий эффект снятия брони босса миной (энерго-мина или мини-мина 7В). */
  private applyBossArmorHit(boss: Boss, hitX: number, hitY: number): void {
    this.signals.push('boss-hit', hitX, hitY, boss.armor);
    this.registerBossImpact('boss-armor-mine', hitX, hitY);
    this.onBossArmorHit();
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
      if (actor.isPlayer) this.triggerAegisOnShieldBreak(actor);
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
    if (actor.isPlayer) {
      this.playerSteer = angle;
      if (this.mode === 'classic') {
        this.resetRunState();
      } else {
        this.prevHeadX = actor.snake.x;
        this.prevHeadY = actor.snake.y;
        this.lastPlayerChests = actor.chests;
      }
      this.rankAtDeathValue = 0;
      this.lastAliveRankValue = 0;
    }
  }

  /** Сброс счётчиков текущего забега (новый забег/уровень Кампании). */
  private resetRunStats(): void {
    const stats = this.runStatsValue;
    stats.crystals = 0;
    stats.coins = 0;
    stats.potions = 0;
    stats.chests = 0;
    stats.kills = 0;
    stats.bosses = 0;
    stats.bossArmorHits = 0;
    stats.distance = 0;
    stats.boostTime = 0;
    stats.aliveTime = 0;
    stats.maxLevel = 1;
    stats.top5Reached = false;
    stats.kingReached = false;
  }

  /**
   * Новый забег classic: респавн после смерти начинает отдельный забег,
   * поэтому сбрасываются перки/контракты/счётчики. В Blitz (treasure)
   * смерть и респавн остаются в рамках одного 180-секундного забега.
   */
  private resetRunState(): void {
    this.perks.reset();
    this.contracts.reset();
    this.equipmentState.resetTransient();
    this.resetRunStats();
    this.rankAtDeathValue = 0;
    this.lastAliveRankValue = 0;
    this.prevHeadX = this.player.snake.x;
    this.prevHeadY = this.player.snake.y;
    this.lastPlayerChests = this.player.chests;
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
