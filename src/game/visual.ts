/**
 * Read-only визуальные снимки World (этап 4Б). Объекты и массивы создаются
 * один раз, геттеры World перезаполняют их без аллокаций. Слой чистый:
 * без DOM, таймеров и Math.random — рендерер только читает поля.
 */
import type { BossAttackKind, BossKind } from './boss';
import type { EventKind } from './events';
import type { CampaignPhase } from './campaign';
import type { GameMode } from './world';
import { IMPACT_POPUP_CAPACITY } from './impact';

/** Снимок босса для рендера: тело, телеграф, броня и шлейф фантома. */
export interface BossVisualState {
  active: boolean;
  kind: BossKind | '';
  x: number;
  y: number;
  angle: number;
  length: number;
  armor: number;
  maxArmor: number;
  phase: number;
  attackKind: BossAttackKind;
  telegraph: number;
  aimAngle: number;
  afterimage: boolean;
  invulnUntil: number;
  defeated: boolean;
  /** Остаток оглушения после снятия брони, секунды. */
  stun: number;
  /** Остаток 1.2-сек финальной серии взрывов (0 — не идёт). */
  defeatTimer: number;
  /** Прошедшее время финальной серии, секунды. */
  defeatElapsed: number;
  /** Число уже сработавших взрывов серии. */
  defeatBursts: number;
}

/** Ядовитая лужа Гидры/Титана. */
export interface PuddleVisual {
  x: number;
  y: number;
  radius: number;
  age: number;
}

/** Ледяной снаряд Императора (угол — направление полёта). */
export interface ProjectileVisual {
  x: number;
  y: number;
  angle: number;
}

/** Змеёныш Королевы Роя/Титана. */
export interface YoungVisual {
  x: number;
  y: number;
  angle: number;
  thickness: number;
  alive: boolean;
}

/** Энерго-мина. */
export interface MineVisual {
  x: number;
  y: number;
  radius: number;
  pulse: number;
}

/** Снимок поведенческих пулов боссов (лужи, снаряды, змеёныши, мины). */
export interface BossEffectsVisualState {
  puddleCount: number;
  puddles: PuddleVisual[];
  projectileCount: number;
  projectiles: ProjectileVisual[];
  youngCount: number;
  young: YoungVisual[];
  mineCount: number;
  mines: MineVisual[];
}

/** Снимок событий, сундука, охоты, сжатия и радара лута. */
export interface EventVisualState {
  activeKind: EventKind | null;
  bannerKind: EventKind | null;
  bannerTimer: number;
  bannerTitle: string;
  bannerSubtitle: string;
  markerX: number;
  markerY: number;
  markerKind: EventKind | '';
  compressionActive: boolean;
  compressionRadius: number;
  compressionTargetRadius: number;
  compressionProgress: number;
  chestActive: boolean;
  chestX: number;
  chestY: number;
  chestProgress: number;
  chestWrapped: boolean;
  bountyActive: boolean;
  bountyId: number;
  bountyX: number;
  bountyY: number;
  lootRadar: boolean;
}

/** Снимок HUD: режим, блиц, кампания и броня босса. */
export interface HudState {
  mode: GameMode;
  timeLeft: number;
  campaignLevel: number;
  campaignPhase: CampaignPhase;
  massProgress: number;
  lives: number;
  sirenTimer: number;
  bossActive: boolean;
  bossArmor: number;
  bossMaxArmor: number;
  bossPhase: number;
  bossDefeated: boolean;
  bossTitle: string;
}

function createPuddleVisual(): PuddleVisual {
  return { x: 0, y: 0, radius: 0, age: 0 };
}

function createProjectileVisual(): ProjectileVisual {
  return { x: 0, y: 0, angle: 0 };
}

function createYoungVisual(): YoungVisual {
  return { x: 0, y: 0, angle: 0, thickness: 0, alive: false };
}

function createMineVisual(): MineVisual {
  return { x: 0, y: 0, radius: 0, pulse: 0 };
}

export function createBossVisualState(): BossVisualState {
  return {
    active: false,
    kind: '',
    x: 0,
    y: 0,
    angle: 0,
    length: 0,
    armor: 0,
    maxArmor: 0,
    phase: 0,
    attackKind: 'idle',
    telegraph: 0,
    aimAngle: 0,
    afterimage: false,
    invulnUntil: 0,
    defeated: false,
    stun: 0,
    defeatTimer: 0,
    defeatElapsed: 0,
    defeatBursts: 0,
  };
}

export function createBossEffectsVisualState(): BossEffectsVisualState {
  const puddles: PuddleVisual[] = new Array<PuddleVisual>(6);
  for (let i = 0; i < puddles.length; i++) puddles[i] = createPuddleVisual();
  const projectiles: ProjectileVisual[] = new Array<ProjectileVisual>(12);
  for (let i = 0; i < projectiles.length; i++) projectiles[i] = createProjectileVisual();
  const young: YoungVisual[] = new Array<YoungVisual>(4);
  for (let i = 0; i < young.length; i++) young[i] = createYoungVisual();
  const mines: MineVisual[] = new Array<MineVisual>(8);
  for (let i = 0; i < mines.length; i++) mines[i] = createMineVisual();
  return {
    puddleCount: 0,
    puddles,
    projectileCount: 0,
    projectiles,
    youngCount: 0,
    young,
    mineCount: 0,
    mines,
  };
}

export function createEventVisualState(): EventVisualState {
  return {
    activeKind: null,
    bannerKind: null,
    bannerTimer: 0,
    bannerTitle: '',
    bannerSubtitle: '',
    markerX: 0,
    markerY: 0,
    markerKind: '',
    compressionActive: false,
    compressionRadius: 0,
    compressionTargetRadius: 0,
    compressionProgress: 0,
    chestActive: false,
    chestX: 0,
    chestY: 0,
    chestProgress: 0,
    chestWrapped: false,
    bountyActive: false,
    bountyId: -1,
    bountyX: 0,
    bountyY: 0,
    lootRadar: false,
  };
}

export function createHudState(): HudState {
  return {
    mode: 'classic',
    timeLeft: 0,
    campaignLevel: 0,
    campaignPhase: 'collect',
    massProgress: 0,
    lives: 0,
    sirenTimer: 0,
    bossActive: false,
    bossArmor: 0,
    bossMaxArmor: 0,
    bossPhase: 0,
    bossDefeated: false,
    bossTitle: '',
  };
}

/** Всплывающий боевой текст (мировые координаты). */
export interface ImpactPopupVisual {
  code: number;
  x: number;
  y: number;
  age: number;
  life: number;
}

/** Снимок боевого импакта этапа 7А (объект и пул переиспользуются). */
export interface ImpactVisualState {
  popupCount: number;
  popups: ImpactPopupVisual[];
  bossImpactSerial: number;
  bossImpactTime: number;
  levelLossFlashTimer: number;
  levelLossFlashSerial: number;
  /** Сколько кристаллов уронила последняя потеря уровня (8–10). */
  levelLossDropCount: number;
}

export function createImpactVisualState(): ImpactVisualState {
  const popups: ImpactPopupVisual[] = new Array<ImpactPopupVisual>(IMPACT_POPUP_CAPACITY);
  for (let i = 0; i < popups.length; i++) {
    popups[i] = { code: 0, x: 0, y: 0, age: 0, life: 0 };
  }
  return {
    popupCount: 0,
    popups,
    bossImpactSerial: 0,
    bossImpactTime: 0,
    levelLossFlashTimer: 0,
    levelLossFlashSerial: 0,
    levelLossDropCount: 0,
  };
}
