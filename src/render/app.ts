/**
 * Сборка браузерного приложения этапа 5Б: splash → главное меню с вкладками
 * («Игра», «Гараж», «Настройки», «Создатель проекта») → игра; мультитач
 * (джойстик / «тык и полёт» + BOOST), пауза, автопауза, рестарт текущего
 * режима, вкладка Создателя и слот OTA. Query-параметры:
 * ?mode=classic|treasure|campaign, ?quality=auto|econom|ultra, ?season=none|newyear|spring,
 * ?santa=now, ?boxes=now, ?skin=<id>, ?food=crystals|neon|fruits,
 * ?ui=menu|creator|pause|garage|settings|none, ?touch=joystick|follow,
 * ?demo=boss|hydra|campaign|event|touch, ?skipSplash=1, ?splash=hold.
 */
import { World } from '../game';
import type { GameMode, SignalVisitor, WorldOptions } from '../game';
import { isCampaignLevelUnlocked } from '../game/progression';
import type { FoodSet } from '../game/loot';
import { getSkin } from '../game/skins';
import { buy, effectsFromSave } from '../game/upgrades';
import { ACTIVE_SEASONS, setActiveSeason } from '../seasons/config';
import type { ActiveSeason } from '../seasons/config';
import { loadSave, persistSave } from '../save/local-store';
import { selectFood } from '../save/food';
import { selectSkin, unlockSkin } from '../save/skins';
import {
  setControlMode,
  setMute,
  setQuality,
  setShowFps,
  setVibration,
  setVolume,
} from '../save/settings';
import { SaveSession } from '../save/session';
import { claimStarChest, claimTrophyReward, selectCompanion } from '../save/progression';
import {
  buyChest,
  equipItem,
  equipmentLoadoutFromSave,
  mergeItems,
  openChestToken,
  unequipSlot,
  upgradeItem,
} from '../save/equipment';
import type { ChestKind, EquipmentSlot } from '../game/equipment';
import {
  CHEST_PITY_LIMIT,
  RARITY_TITLES,
  SLOT_TITLES,
  equipmentKey,
  equipmentStatSummary,
  parseEquipmentKey,
  rollChestItem,
  rollChestRarity,
} from '../game/equipment';
import { Rng } from '../core/rng';
import type { SaveChangeReason } from '../save/session';
import { cloneSave } from '../save/storage';
import type { ControlMode, QualitySetting, SaveData } from '../save/schema';
import { AudioEngine, SIGNAL_SOUND, Haptics, SIGNAL_HAPTIC, campaignVictorySound } from '../audio';
import { GarageHudButton, GarageOverlay, createGarageShowcaseSave } from '../ui/garage';
import {
  SettingsHudButton,
  SettingsOverlay,
  createSettingsShowcaseSave,
} from '../ui/settings';
import { MenuOverlay, createMenuShowcaseSave } from '../ui/menu';
import type { MenuGameMode } from '../ui/menu';
import { PauseOverlay, PauseHudButton } from '../ui/pause';
import { BlitzResultsOverlay, blitzSummaryDelta } from '../ui/blitz-results';
import { CampaignDefeatOverlay } from '../ui/campaign-defeat';
import { PerkChoiceOverlay } from '../ui/perks';
import { ProgressionOverlay } from '../ui/progression';
import type { ProgressionTab } from '../ui/progression';
import { HeaderInfoOverlay } from '../ui/header-info';
import type { HeaderInfoSection } from '../ui/header-info';
import { HowToPlayOverlay } from '../ui/how-to-play';
import { ProgressHud } from '../ui/progress-hud';
import { ContractEventCursor } from '../ui/contract-events';
import { buildRunProgressExtras } from '../save/run-progress';
import { BoostButton } from '../ui/controls';
import {
  ScreenState,
  isModalOpen,
  resolvePauseKeyAction,
  shouldAutoPauseOnHidden,
} from '../ui/pause-state';
import type { ModalState, PlayScreen } from '../ui/pause-state';
import type { MenuTabId } from '../ui/menu-state';
import { UpdateService } from '../updater/service';
import { UpdatesController } from '../ui/updates';
import type { UpdatesDebugSnapshot } from '../ui/updates';
import { SplashOverlay } from '../ui/splash';
import { PointerRouter } from '../input/pointer-router';
import { TouchInput } from '../input/touch';
import { APP_VERSION } from '../version';
import { SpriteAtlas } from './atlas';
import { Camera } from './camera';
import type { CameraPoint } from './camera';
import { BasicInput } from './input-basic';
import { GameLoop } from './loop';
import type { FrameStats } from './loop';
import { AutoFpsGovernor, initialQualityIndex } from './quality';
import type { QualityPreset } from './quality';
import { Renderer } from './renderer';
import type { BannerSafeArea } from './banner-layout';
import { BRAND_SUBTITLE, BRAND_TITLE, EMBLEM_512_URL } from './brand';
import { BackButtonController, hasRunResults, resolveBackScreen } from '../native/back-button';
import { DebugInvulnerability } from './debug-invuln';
import { attachNativeHaptics } from '../native/haptics';

export { APP_VERSION } from '../version';
export const DEFAULT_SEED = 20261214;
/** Этап 7В: фиксированный seed сундуков только при `?e2e=1` (детерминизм E2E). */
export const E2E_CHEST_SEED = 20261216;
const PERK_IDS_BY_INDEX: readonly string[] = [
  'fire-trail',
  'shock-aura',
  'quantum-vacuum',
  'armor-tail',
  'energy-vampire',
  'orbital-shield',
];

export type DemoMode = 'none' | 'boss' | 'hydra' | 'campaign' | 'event' | 'touch';
export type UiMode = 'none' | 'garage' | 'settings' | 'menu' | 'creator' | 'pause';

export interface AppHandle {
  readonly world: World;
  readonly renderer: Renderer;
  readonly loop: GameLoop;
  readonly input: TouchInput;
  readonly router: PointerRouter;
  readonly camera: Camera;
  readonly garage: GarageOverlay;
  readonly settings: SettingsOverlay;
  readonly menu: MenuOverlay;
  readonly pause: PauseOverlay;
  readonly perkChoice: PerkChoiceOverlay;
  readonly progression: ProgressionOverlay;
  readonly progressHud: ProgressHud;
  readonly headerInfo: HeaderInfoOverlay;
  readonly howToPlay: HowToPlayOverlay;
  readonly screen: ScreenState;
  readonly audio: AudioEngine;
  readonly haptics: Haptics;
  readonly splash: SplashOverlay | null;
  getSave(): SaveData;
  destroy(): void;
}

export type DebugPhase = 'menu' | 'game' | 'pause';

export interface DebugPlayerState {
  x: number;
  y: number;
  angle: number;
  length: number;
  score: number;
}

export interface DebugAutoFpsState {
  qualityIndex: number;
  renderScale: number;
  averageFrameMs: number;
  sampleElapsedMs: number;
}

export interface DebugUpdateSlotState {
  present: boolean;
  visible: boolean;
  buttonText: string;
  status: string;
  version: string;
}

export interface DebugUpdatesApi {
  simulate(manifest?: unknown): boolean;
  setStatus(kind: string, payload?: unknown): boolean;
  status(): UpdatesDebugSnapshot;
  check(): void;
}

export interface DebugBossState {
  kind: string;
  armor: number;
  maxArmor: number;
  defeated: boolean;
  x: number;
  y: number;
}

export interface DebugCampaignState {
  active: boolean;
  level: number;
  phase: string;
  mass: number;
  targetMass: number;
  lives: number;
  boss: DebugBossState | null;
  complete: boolean;
  levelCoins: number;
}

export interface DebugResultState {
  score: number;
  mass: number;
  rank: number;
  kills: number;
  chests: number;
  killScore: number;
  chestScore: number;
  lootScore: number;
  timePlayed: number;
  maxLevel: number;
  contracts: number;
  coins: number;
  xp: number;
  trophies: number;
}

export interface DebugJoystickState {
  active: boolean;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
  angle: number;
  strength: number;
}

export interface DebugFollowIndicatorState {
  active: boolean;
  x: number;
  y: number;
  angle: number;
  remaining: number;
  progress: number;
}

export interface DebugStressState {
  enabled: boolean;
  worldTime: number;
  renderScale: number;
  averageFrameMs: number;
  sampleElapsedMs: number;
  actors: number;
  aliveActors: number;
  loot: number;
  lootCapacity: number;
  lootTarget: number;
  bossKind: string;
  bossActive: boolean;
  bossArmor: number;
  bossLength: number;
  playerLength: number;
  playerX: number;
  playerY: number;
  playerAlive: boolean;
  playerShield: number;
  magnetActive: boolean;
  frenzyActive: boolean;
  boostActive: boolean;
}

export interface DebugState {
  mode: GameMode;
  paused: boolean;
  phase: DebugPhase;
  tab: MenuTabId;
  touchMode: ControlMode;
  player: DebugPlayerState;
  boostActive: boolean;
  steer: boolean;
  steerAngle: number | null;
  coins: number;
  save: SaveData;
  runId: string | null;
  renderScale: number;
  autoFps: DebugAutoFpsState;
  frameStats: FrameStats | null;
  menuOpen: boolean;
  garageOpen: boolean;
  settingsOpen: boolean;
  creatorOpen: boolean;
  updateSlot: DebugUpdateSlotState;
  worldTime: number;
  timeLeft: number;
  finished: boolean;
  result: DebugResultState;
  resultsOpen: boolean;
  defeatOpen: boolean;
  campaign: DebugCampaignState;
  coinsCollected: number;
  crystalsCollected: number;
  activePointers: number;
  joystick: DebugJoystickState;
  followIndicator: DebugFollowIndicatorState;
  boostInput: boolean;
  pauseOpen: boolean;
  /** Этап 7Б: выбор перка, контракт и спутник. */
  perkOpen: boolean;
  perkOffer: string[];
  contract: { title: string; progress: number; target: number; completed: number };
  companionId: string;
  /** Этап 7В: окна «Как играть» и подробностей шапки меню, экран сундука. */
  howToPlayOpen: boolean;
  headerInfoOpen: boolean;
  headerInfoSection: string;
  chestRevealOpen: boolean;
}

/** E2E-предсказание дропа сундука при заданном seed/pity (без изменения сохранения). */
export interface DebugChestOutcome {
  kind: ChestKind;
  rarityIndex: number;
  rarity: string;
  rarityTitle: string;
  itemId: string;
  itemTitle: string;
  slotTitle: string;
  itemSymbol: string;
  itemKey: string;
  level: number;
  guaranteed: boolean;
  pityBefore: number;
  pityAfter: number;
  statSummary: string;
}

/** Отладочный API E2E: выставляется только при `?e2e=1`. */
export interface SnakeArenaDebug {
  state(): DebugState;
  stress(): DebugStressState;
  resetQuality(): void;
  stopLoop(): void;
  /** E2E: остановить rAF-цикл без разрушения; advance продолжает работать. */
  freeze(): void;
  /** E2E: возобновить rAF-цикл после freeze(). */
  unfreeze(): void;
  /** E2E-флаг: игрок не погибает (только ?e2e=1, обычный геймплей не меняется). */
  setPlayerInvulnerable(enabled: boolean): void;
  advance(seconds: number): number;
  spawnCoinsAhead(count: number, distanceStep?: number): number;
  spawnCrystalsAhead(count: number, distanceStep?: number): number;
  /** E2E: завершить текущий забег смертью игрока (только ?e2e=1). */
  killPlayer(): boolean;
  setTouchMode(mode: ControlMode): void;
  openTab(tab: MenuTabId): void;
  openPause(): boolean;
  openGarage(): boolean;
  /** E2E/отладка 7Б: выбрать перк в слоте 0..2 (по умолчанию 0). */
  choosePerk(slot?: number): boolean;
  /** E2E/отладка 7Б: открыть окно прогресса (rank|pilot|stars). */
  openProgress(tab?: string): boolean;
  closeProgress(): void;
  /** E2E/отладка 7В: выдать предмет в инвентарь (только ?e2e=1). */
  grantItem(key: string, count?: number): boolean;
  /** E2E/отладка 7В: зафиксировать seed сундуков (по умолчанию E2E_CHEST_SEED). */
  setChestSeed(seed?: number): void;
  /** E2E/отладка 7В: предсказать дроп сундука при pity и seed без изменения сохранения. */
  chestOutcome(kind: string, pity?: number, seed?: number): DebugChestOutcome | null;
  /** E2E/отладка 7В: точная строка ТТХ варианта (equipmentStatSummary). */
  statSummary(itemId: string, rarityIndex: number, level: number): string;
  updates: DebugUpdatesApi;
}

declare global {
  interface Window {
    __snakeArenaSplashDone?: boolean;
    __snakeArenaDebug?: SnakeArenaDebug;
  }
}

function queryValue(search: string, key: string): string | null {
  return new URLSearchParams(search).get(key);
}

function resolvePreset(search: string): QualityPreset | null {
  const value = queryValue(search, 'quality');
  if (value === 'econom' || value === 'ultra' || value === 'auto') return value;
  return null;
}

function resolveSeason(search: string): ActiveSeason {
  const value = queryValue(search, 'season');
  if (value !== null && (ACTIVE_SEASONS as readonly string[]).includes(value)) {
    return value as ActiveSeason;
  }
  return 'none';
}

function resolveSkin(search: string): string | null {
  const value = queryValue(search, 'skin');
  if (value === null || value === '') return null;
  try {
    getSkin(value);
    return value;
  } catch {
    return null;
  }
}

function resolveFoodSet(search: string): FoodSet | null {
  const value = queryValue(search, 'food');
  if (value === 'crystals' || value === 'neon' || value === 'fruits') return value;
  return null;
}

function resolveTouchMode(search: string): ControlMode | null {
  const value = queryValue(search, 'touch');
  if (value === 'joystick' || value === 'follow') return value;
  return null;
}

function resolveDemo(search: string): DemoMode {
  const value = queryValue(search, 'demo');
  if (
    value === 'boss' ||
    value === 'hydra' ||
    value === 'campaign' ||
    value === 'event' ||
    value === 'touch'
  ) {
    return value;
  }
  return 'none';
}

function resolveUi(search: string): UiMode {
  const value = queryValue(search, 'ui');
  if (
    value === 'garage' ||
    value === 'settings' ||
    value === 'menu' ||
    value === 'creator' ||
    value === 'pause'
  ) {
    return value;
  }
  return 'none';
}

function resolveMode(search: string): GameMode {
  const value = queryValue(search, 'mode');
  if (value === 'treasure' || value === 'blitz') return 'treasure';
  if (value === 'campaign') return 'campaign';
  return 'classic';
}

function resolveSantaNow(search: string): boolean {
  return queryValue(search, 'santa') === 'now';
}

function resolveBoxesNow(search: string): boolean {
  return queryValue(search, 'boxes') === 'now';
}

function markSplashDone(): void {
  window.__snakeArenaSplashDone = true;
  document.documentElement.dataset.splashDone = '1';
}

function nextFrame(): Promise<void> {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
}

function placePlayer(world: World, x: number, y: number, angle: number): void {
  const player = world.player;
  player.snake.reset({
    x,
    y,
    angle,
    speed: player.baseSpeed,
    turnRate: player.baseTurnRate,
    thickness: player.snake.thickness,
    startLength: player.snake.length,
  });
  player.alive = true;
  player.respawnIn = 0;
  player.invulnUntil = 99999;
}

function stepFor(world: World, seconds: number): void {
  const steps = Math.max(1, Math.round(seconds * 60));
  for (let i = 0; i < steps; i++) {
    if (world.perks.awaitingChoice) world.choosePerk(0);
    world.step(1 / 60);
  }
}

/** Стресс-режим 5В-2 (`?e2e=1&stress=1`): цель лута и активный босс. */
export const STRESS_LOOT_TARGET = 700;
export const STRESS_BOSS_INDEX = 5;
export const STRESS_CIRCLE_RADIUS = 420;
export const STRESS_CIRCLE_RATE = 0.65;
const STRESS_BOSS_RETRY_SECONDS = 5;

/** Реальная экипировка стресс-игрока: магнит, щит, лихорадка и босс. */
function applyStressSetup(world: World): void {
  const player = world.player;
  player.effects.apply('magnet');
  player.shieldCharges = 1;
  world.startEvent('frenzy');
  world.spawnBoss(STRESS_BOSS_INDEX);
}

/** Детерминированная подготовка демо-сцены; возвращает true для заморозки. */
function setupDemo(world: World, demo: DemoMode): boolean {
  if (demo === 'boss') {
    placePlayer(world, 0, 0, 0);
    world.spawnBoss(0, 430, -40, Math.PI);
    world.player.invulnUntil = 99999;
    world.bossEffects.spawnPuddle(-300, -200, 0);
    world.bossEffects.spawnPuddle(-180, 250, 0);
    world.mines.spawnAt(250, 230, 0);
    world.mines.spawnAt(-330, 70, 0);
    stepFor(world, 0.3);
    return true;
  }
  if (demo === 'hydra') {
    placePlayer(world, 0, 0, 0);
    const angle = Math.atan2(0 - -300, 0 - 1000);
    world.spawnBoss(1, 1000, -300, angle);
    world.player.invulnUntil = 99999;
    stepFor(world, 6);
    return true;
  }
  if (demo === 'campaign') {
    placePlayer(world, 0, 0, 0);
    world.player.snake.grow(200);
    world.player.invulnUntil = 99999;
    stepFor(world, 0.5);
    return true;
  }
  if (demo === 'event') {
    placePlayer(world, 0, 0, 0);
    world.startEvent('chest');
    const chest = world.chestState;
    const chestX = chest.x;
    const chestY = chest.y;
    for (let i = 0; i < 66; i++) {
      placePlayer(world, chestX - 24, chestY, 0);
      world.step(1 / 60);
    }
    return true;
  }
  if (demo === 'touch') {
    placePlayer(world, 0, 0, 0);
    world.player.invulnUntil = 99999;
    stepFor(world, 0.5);
    return true;
  }
  return false;
}

/**
 * Читает CSS env(safe-area-inset-*) через одноразовый скрытый зонд: canvas
 * рисует HUD сам и не наследует padding корня, поэтому отступы передаются в
 * раскладку баннера явно.
 */
function readSafeAreaInsets(): BannerSafeArea {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
    'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) ' +
    'env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';
  const host = document.body ?? document.documentElement;
  host.append(probe);
  const style = getComputedStyle(probe);
  const read = (value: string): number => {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };
  const insets: BannerSafeArea = {
    top: read(style.paddingTop),
    right: read(style.paddingRight),
    bottom: read(style.paddingBottom),
    left: read(style.paddingLeft),
  };
  probe.remove();
  return insets;
}

export async function startApp(root: HTMLElement): Promise<AppHandle> {
  root.replaceChildren();
  root.classList.add('game-root');

  const canvas = document.createElement('canvas');
  canvas.className = 'game-canvas';
  canvas.setAttribute('aria-label', 'Игровая арена Snake Arena');

  const brand = document.createElement('div');
  brand.className = 'brand-mark';
  const emblem = document.createElement('img');
  emblem.src = EMBLEM_512_URL;
  emblem.width = 38;
  emblem.height = 38;
  emblem.alt = 'Эмблема Snake Arena';
  emblem.decoding = 'async';
  const brandText = document.createElement('div');
  brandText.className = 'brand-text';
  const brandTitle = document.createElement('strong');
  brandTitle.textContent = BRAND_TITLE;
  const brandSubtitle = document.createElement('span');
  brandSubtitle.textContent = BRAND_SUBTITLE;
  brandText.append(brandTitle, brandSubtitle);
  brand.append(emblem, brandText);

  const hint = document.createElement('div');
  hint.className = 'controls-hint';
  hint.textContent = 'WASD / стрелки · мышь · Пробел — буст · касания — джойстик / тык и полёт';

  root.append(canvas, brand, hint);

  const search = window.location.search;
  const e2eEnabled = queryValue(search, 'e2e') === '1';
  const stressEnabled = e2eEnabled && queryValue(search, 'stress') === '1';
  const skipSplash = queryValue(search, 'skipSplash') === '1';
  const holdSplash = queryValue(search, 'splash') === 'hold';
  let splash: SplashOverlay | null = null;
  if (skipSplash) {
    markSplashDone();
  } else {
    splash = new SplashOverlay(root, { hold: holdSplash, onFinished: markSplashDone });
  }

  try {
    splash?.setStep(0);
    await nextFrame();

    const season = resolveSeason(search);
    setActiveSeason(season);
    const demo = resolveDemo(search);
    const uiMode = resolveUi(search);
    const rawUi = queryValue(search, 'ui');
    const touchQuery = resolveTouchMode(search);
    const santaNow = resolveSantaNow(search);
    const boxesNow = resolveBoxesNow(search);
    const isShowcaseUi = uiMode === 'garage' || uiMode === 'settings';
    const isMenuShowcase = uiMode === 'menu' || uiMode === 'creator';

    let saveData: SaveData;
    if (uiMode === 'garage') saveData = createGarageShowcaseSave();
    else if (uiMode === 'settings') saveData = createSettingsShowcaseSave();
    else if (isMenuShowcase) saveData = createMenuShowcaseSave();
    else saveData = loadSave();
    if (touchQuery !== null) saveData = setControlMode(saveData, touchQuery);

    const presetQuery = resolvePreset(search);
    const preset: QualityPreset = presetQuery ?? saveData.settings.quality;
    const skinQuery = resolveSkin(search);
    const foodQuery = resolveFoodSet(search);
    const skinId = skinQuery ?? saveData.selectedSkin;
    if (foodQuery !== null) {
      const nextFood = selectFood(saveData, foodQuery);
      if (nextFood !== null) saveData = nextFood;
    }
    let currentFoodSet: FoodSet = foodQuery ?? saveData.selectedFood;
    const mode: GameMode = demo === 'campaign' ? 'campaign' : resolveMode(search);

    const legacyDirect =
      demo !== 'none' ||
      uiMode === 'garage' ||
      uiMode === 'settings' ||
      uiMode === 'pause' ||
      rawUi === 'none' ||
      queryValue(search, 'mode') !== null ||
      queryValue(search, 'season') !== null ||
      queryValue(search, 'skin') !== null ||
      queryValue(search, 'food') !== null ||
      santaNow ||
      boxesNow ||
      touchQuery !== null;
    const startInMenu = isMenuShowcase || (rawUi === null && !legacyDirect);
    const initialScreen: PlayScreen = startInMenu
      ? 'menu'
      : uiMode === 'pause'
        ? 'paused'
        : 'playing';
    const initialMenuTab: MenuTabId = uiMode === 'creator' ? 'creator' : 'game';
    const preserveSave = uiMode === 'none' && touchQuery === null;

    const governor = new AutoFpsGovernor(
      initialQualityIndex(preset),
      preset === 'econom' ? initialQualityIndex(preset) : 0,
    );
    const initialUpgrades = effectsFromSave(saveData);
    const worldOptions: WorldOptions = {
      seed: DEFAULT_SEED,
      mode,
      botCount: 15,
      lootTarget: stressEnabled ? STRESS_LOOT_TARGET : 520,
      foodSet: currentFoodSet,
      startLength: initialUpgrades.startLength,
      speedScale: initialUpgrades.speedScale,
      magnetScale: initialUpgrades.magnetScale,
      effectScale: initialUpgrades.effectScale,
      companion: saveData.activeCompanion,
      equipment: equipmentLoadoutFromSave(saveData),
    };
    if (mode === 'campaign') {
      worldOptions.campaignLevel = demo === 'campaign' ? 2 : saveData.campaign.level;
    }

    splash?.setStep(1);
    await nextFrame();

    const atlas = new SpriteAtlas(currentFoodSet);

    splash?.setStep(2);
    await nextFrame();

    let world = new World(worldOptions);
    if (stressEnabled) applyStressSetup(world);
    let worldSeedOffset = 1;
    const camera = new Camera();
    const renderer = new Renderer({
      canvas,
      world,
      atlas,
      camera,
      governor,
      playerSkinId: skinId,
      preset,
      santaNow,
      boxesNow,
      safeArea: readSafeAreaInsets(),
    });
    renderer.setShowFps(saveData.debugHud === true);
    const frozen = setupDemo(world, demo) || isShowcaseUi;
    const screen = new ScreenState(initialScreen);

    const router = new PointerRouter();
    router.setViewport(window.innerWidth || 1, window.innerHeight || 1);
    const initialControlMode: ControlMode = saveData.settings.controlMode;
    router.setMode(initialControlMode);
    let currentControlMode: ControlMode = initialControlMode;

    const boostButton = new BoostButton(root);
    const touchInput = new TouchInput({ canvas, boostButton: boostButton.element }, router);
    touchInput.attach();
    touchInput.setViewport(window.innerWidth || 1, window.innerHeight || 1);
    const basicInput = new BasicInput();
    basicInput.attach(canvas);
    renderer.setInputSource(router);
    renderer.setFollowCamera(currentControlMode === 'follow');

    const audio = new AudioEngine({
      volume: saveData.settings.volume,
      muted: saveData.settings.mute,
    });
    const haptics = new Haptics({ enabled: saveData.settings.vibration });
    void attachNativeHaptics(haptics);
    const unlockAudio = (): void => {
      audio.unlock();
    };
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });

    let garage!: GarageOverlay;
    let settings!: SettingsOverlay;
    let menu!: MenuOverlay;
    let pause!: PauseOverlay;
    let results!: BlitzResultsOverlay;
    let defeatOverlay!: CampaignDefeatOverlay;
    let perkChoice!: PerkChoiceOverlay;
    let progression!: ProgressionOverlay;
    let progressHud!: ProgressHud;
    let headerInfo!: HeaderInfoOverlay;
    let howToPlay!: HowToPlayOverlay;
    let session!: SaveSession;
    let lastDeathMass = -1;
    let blitzNewRecord = false;
    let runStartCoins = 0;
    let runStartXp = 0;
    let runStartTrophies = 0;
    const lastBlitzGains = { coins: 0, xp: 0, trophies: 0, recorded: false };
    const chestRng = new Rng(
      e2eEnabled ? E2E_CHEST_SEED : (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0,
    );
    let debugCoinSignals = 0;
    let debugCrystalSignals = 0;
    const contractEvents = new ContractEventCursor();
    let progressHudTimer = 0;
    const debugInvulnerability = new DebugInvulnerability();
    let destroyed = false;

    const updateService = new UpdateService();
    const updatesController = new UpdatesController({
      service: updateService,
      currentVersion: APP_VERSION,
      // minNativeVersion сравнивается с версией нативного APK (current().native),
      // а не веб-бандла; в браузере/при ошибке — fallback APP_VERSION.
      nativeVersion: await updateService.nativeVersion(),
    });

    const garageHud = new GarageHudButton(root, () => garage.toggle());
    const settingsHud = new SettingsHudButton(root, () => settings.toggle());
    const pauseHud = new PauseHudButton(root, () => pauseGame());

    const syncAudioPause = (): void => {
      const suspended =
        screen.current === 'paused' ||
        (screen.current === 'playing' && (garage.isOpen || settings.isOpen));
      audio.setPaused(suspended);
    };

    const applyControlMode = (nextMode: ControlMode): void => {
      if (nextMode !== 'joystick' && nextMode !== 'follow') return;
      if (nextMode === currentControlMode) return;
      currentControlMode = nextMode;
      touchInput.setMode(nextMode);
      renderer.setFollowCamera(nextMode === 'follow');
      root.dataset.controlMode = nextMode;
    };
    root.dataset.controlMode = currentControlMode;

    const resetActiveInput = (): void => {
      touchInput.reset();
      basicInput.reset();
      world.setPlayerBoost(false);
      boostButton.setActive(false);
    };

    const controlsAllowed = (): boolean => {
      if (screen.current !== 'playing') return false;
      if (isShowcaseUi) return false;
      if (frozen && demo !== 'touch') return false;
      return true;
    };

    const currentModal = (): ModalState => ({
      resultsOpen: results?.isOpen === true,
      defeatOpen: defeatOverlay !== undefined && defeatOverlay.isOpen,
      perkOpen: perkChoice !== undefined && perkChoice.isOpen,
      helpOpen: howToPlay !== undefined && howToPlay.isOpen,
      chestRevealOpen: garage !== undefined && garage.chestRevealOpen,
    });

    const updateChrome = (): void => {
      root.dataset.screen = screen.current;
      const modal = currentModal();
      const resultsOpen = modal.resultsOpen || modal.defeatOpen;
      root.dataset.results = resultsOpen ? '1' : '0';
      root.dataset.perk = perkChoice.isOpen ? '1' : '0';
      root.dataset.help = howToPlay !== undefined && howToPlay.isOpen ? '1' : '0';
      const allowed = controlsAllowed() && !isModalOpen(modal);
      pauseHud.setVisible(allowed);
      boostButton.setVisible(allowed);
      if (!allowed) boostButton.setActive(false);
    };

    const handleSaveChange = (next: SaveData, reason: SaveChangeReason): void => {
      saveData = next;
      applyControlMode(next.settings.controlMode);
      if (reason === 'coin') {
        garageHud.setCoins(next.coins);
        garage.setCoins(next.coins);
        menu.setCoins(next.coins);
        return;
      }
      garage.setData(next);
      settings.setData(next);
      menu.setData(next);
      pause.setData(next);
      if (progression !== undefined) progression.setData(next);
      if (headerInfo !== undefined) headerInfo.setData(next);
      if (progressHud !== undefined) progressHud.update(world.contractState, next);
      garageHud.setCoins(next.coins);
    };

    const applySettings = (next: SaveData): void => {
      session.commit(next);
      audio.setMuted(next.settings.mute);
      audio.setVolume(next.settings.volume);
      haptics.setEnabled(next.settings.vibration);
      renderer.setShowFps(next.debugHud === true);
    };

    const applyShowFps = (enabled: boolean): void => {
      const next = setShowFps(session.data, enabled);
      session.commit(next);
      renderer.setShowFps(next.debugHud === true);
    };

    const applyQuality = (quality: QualitySetting): void => {
      renderer.setPreset(quality);
      loop.setPreset(quality);
    };

    const selectFoodFromUi = (food: FoodSet): void => {
      const next = selectFood(session.data, food);
      if (next === null) return;
      session.commit(next);
      currentFoodSet = food;
      world.setFoodSet(food);
      atlas.rebuild(food);
    };

    const selectSkinFromUi = (id: string): void => {
      const next = selectSkin(session.data, id);
      if (next === null) return;
      session.commit(next);
      renderer.setPlayerSkin(id);
    };

    const commitEquipment = (next: SaveData | null): void => {
      if (next === null) return;
      session.commit(next);
      world.setEquipment(equipmentLoadoutFromSave(next));
    };

    const revealChest = (outcome: ReturnType<typeof buyChest>): void => {
      if (outcome === null) return;
      session.commit(outcome.save);
      garage.showChestReveal(outcome.result);
      audio.play(outcome.result.rarityIndex >= 2 ? 'fanfare' : 'chest');
      progressHud.update(world.contractState, outcome.save);
    };

    garage = new GarageOverlay(root, {
      onBuyUpgrade: (id) => {
        const next = buy(session.data, id);
        if (next === null) return;
        session.commit(next);
        world.applyUpgradeEffects(effectsFromSave(next));
      },
      onUnlockSkin: (id) => {
        const next = unlockSkin(session.data, id);
        if (next === null) return;
        session.commit(next);
      },
      onSelectSkin: (id) => {
        selectSkinFromUi(id);
      },
      onSelectFood: (food) => {
        selectFoodFromUi(food);
      },
      onSelectCompanion: (id) => {
        const next = selectCompanion(session.data, id);
        if (next === null) return;
        session.commit(next);
        world.setCompanion(next.activeCompanion);
      },
      onEquipItem: (key) => {
        commitEquipment(equipItem(session.data, key));
      },
      onUnequipSlot: (slot: EquipmentSlot) => {
        commitEquipment(unequipSlot(session.data, slot));
      },
      onUpgradeItem: (key) => {
        commitEquipment(upgradeItem(session.data, key));
      },
      onMergeItems: (key) => {
        commitEquipment(mergeItems(session.data, key));
      },
      onBuyChest: (kind) => {
        revealChest(buyChest(session.data, kind, chestRng));
      },
      onOpenChestToken: (kind) => {
        revealChest(openChestToken(session.data, kind, chestRng));
      },
      onOpen: () => {
        settings.close();
        world.setPlayerBoost(false);
        touchInput.reset();
        basicInput.reset();
        garageHud.setOpen(true);
        audio.play('ui-click');
        syncAudioPause();
      },
      onClose: () => {
        garageHud.setOpen(false);
        syncAudioPause();
      },
    });

    settings = new SettingsOverlay(root, {
      onSetMute: (mute) => applySettings(setMute(session.data, mute)),
      onSetVolume: (volume) => applySettings(setVolume(session.data, volume)),
      onSetVibration: (enabled) => applySettings(setVibration(session.data, enabled)),
      onSetQuality: (quality) => {
        const next = setQuality(session.data, quality);
        session.commit(next);
        applyQuality(next.settings.quality);
      },
      onSetControlMode: (controlMode) => {
        const next = setControlMode(session.data, controlMode);
        session.commit(next);
      },
      onSetShowFps: (enabled) => {
        applyShowFps(enabled);
      },
      onSelectFood: (food) => {
        selectFoodFromUi(food);
      },
      updates: updatesController,
      onUiClick: () => audio.play('ui-click'),
      onOpen: () => {
        garage.close();
        world.setPlayerBoost(false);
        touchInput.reset();
        basicInput.reset();
        settingsHud.setOpen(true);
        syncAudioPause();
      },
      onClose: () => {
        settingsHud.setOpen(false);
        syncAudioPause();
      },
    });

    menu = new MenuOverlay(root, {
      onPlay: (playMode: MenuGameMode) => {
        startMode(playMode);
      },
      onOpenGarage: () => {
        garage.open();
      },
      onOpenSettings: () => {
        settings.open();
      },
      onSelectSkin: (id) => {
        selectSkinFromUi(id);
      },
      onSelectFood: (food) => {
        selectFoodFromUi(food);
      },
      onOpenProgress: () => {
        progression.open('rank');
      },
      onOpenHeaderInfo: (section: HeaderInfoSection) => {
        headerInfo.setData(session.data);
        headerInfo.open(section);
        menu.setHeaderExpanded(section);
      },
      onOpenHelp: () => {
        howToPlay.open();
      },
      updates: updatesController,
      onUiClick: () => audio.play('ui-click'),
    });

    pause = new PauseOverlay(root, {
      onResume: () => {
        resumeGame();
      },
      onRestart: () => {
        restartCurrentMode();
      },
      onGoMenu: () => {
        goToMenu();
      },
      onOpenSettings: () => {
        settings.open();
      },
      onOpenGarage: () => {
        garage.open();
      },
      onOpenHelp: () => {
        howToPlay.open();
      },
      onSetControlMode: (controlMode) => {
        const next = setControlMode(session.data, controlMode);
        session.commit(next);
      },
      onSetShowFps: (enabled) => {
        applyShowFps(enabled);
      },
      onUiClick: () => audio.play('ui-click'),
    });

    results = new BlitzResultsOverlay(root, {
      onRestart: () => {
        restartCurrentMode();
      },
      onGoGarage: () => {
        results.close();
        goToMenu();
        garage.open();
      },
      onGoMenu: () => {
        goToMenu();
      },
      onUiClick: () => audio.play('ui-click'),
    });

    defeatOverlay = new CampaignDefeatOverlay(root, {
      onRestart: () => {
        restartCurrentMode();
      },
      onGoGarage: () => {
        defeatOverlay.close();
        goToMenu();
        garage.open();
      },
      onGoMenu: () => {
        goToMenu();
      },
      onUiClick: () => audio.play('ui-click'),
    });

    perkChoice = new PerkChoiceOverlay(root, {
      onChoose: (slot) => {
        const chosen = world.choosePerk(slot);
        if (chosen < 0) return;
        perkChoice.hide();
        updateChrome();
      },
      onUiClick: () => audio.play('ui-click'),
    });

    progression = new ProgressionOverlay(root, {
      onClaimStarChest: (threshold) => {
        const next = claimStarChest(session.data, threshold);
        if (next === null) return;
        session.commit(next);
        progressHud.showToast('Звёздный сундук получен!');
      },
      onClaimTrophyReward: (threshold) => {
        const next = claimTrophyReward(session.data, threshold);
        if (next === null) return;
        session.commit(next);
        progressHud.showToast('Награда Дороги Кубков получена!');
      },
      onPlayCampaignLevel: (level) => {
        if (!isCampaignLevelUnlocked(session.data.campaign.level, level)) return;
        progression.close();
        startMode('campaign', level);
      },
      onUiClick: () => audio.play('ui-click'),
      onOpen: () => {
        garage.close();
        settings.close();
        world.setPlayerBoost(false);
        touchInput.reset();
        basicInput.reset();
        syncAudioPause();
      },
      onClose: () => {
        syncAudioPause();
      },
    });

    headerInfo = new HeaderInfoOverlay(root, {
      onUiClick: () => audio.play('ui-click'),
      onOpen: () => {
        menu.setHeaderExpanded(headerInfo.section);
      },
      onClose: () => {
        menu.setHeaderExpanded(null);
      },
    });

    howToPlay = new HowToPlayOverlay(root, {
      onUiClick: () => audio.play('ui-click'),
      onOpen: () => {
        world.setPlayerBoost(false);
        touchInput.reset();
        basicInput.reset();
        updateChrome();
      },
      onClose: () => {
        updateChrome();
      },
    });

    progressHud = new ProgressHud(root);

    session = new SaveSession({
      data: saveData,
      write: preserveSave ? (data) => persistSave(data) : () => false,
      now: () => Date.now(),
      onChange: handleSaveChange,
    });
    saveData = session.data;
    garage.setData(saveData);
    settings.setData(saveData);
    menu.setData(saveData);
    pause.setData(saveData);
    progression.setData(saveData);
    headerInfo.setData(saveData);
    progressHud.update(world.contractState, saveData);
    garageHud.setCoins(saveData.coins);

    const openBlitzResults = (): void => {
      if (results.isOpen) return;
      const result = world.result;
      const gains = blitzSummaryDelta(lastBlitzGains);
      resetActiveInput();
      results.open({
        score: result.score,
        mass: result.mass,
        rank: result.rank,
        kills: result.kills,
        chests: result.chests,
        killScore: result.killScore,
        chestScore: result.chestScore,
        lootScore: result.lootScore,
        timePlayed: result.timePlayed,
        bestScore: session.data.best.blitzScore,
        newRecord: blitzNewRecord,
        standings: world.blitzStandings,
        maxLevel: world.result.maxLevel,
        contracts: world.result.contracts,
        coins: gains.coins,
        xp: gains.xp,
        trophyDelta: gains.trophyDelta,
      });
      updateChrome();
    };

    /** Счётчики прогрессии 7Б из World для RunFinishInput (вызывается только на финише). */
    const progressExtras = (includeStars: boolean) =>
      buildRunProgressExtras(
        world.runStats,
        world.contractState,
        includeStars
          ? {
              levelIndex: world.campaignLevel,
              livesLeft: world.lives,
              levelTime: world.campaignLevelTime,
              stageStars: world.campaignStars,
            }
          : null,
      );

    /** Ранг для итогов: живой ранг, а после смерти — зафиксированный при смерти. */
    const runRank = (): number => {
      const rank = world.leaderboard.playerRank;
      return rank > 0 ? rank : world.rankAtDeath;
    };

    const completeRunSummary = (): void => {
      if (session.activeRunId === null) return;
      const player = world.player;
      const runMode = world.mode;
      if (runMode === 'treasure') {
        const finished = world.finished;
        session.finishRun({
          mode: 'treasure',
          score: finished ? world.result.score : player.score,
          mass: finished ? world.result.mass : player.mass,
          campaignLevel: 0,
          campaignComplete: false,
          coinsEarned: 0,
          rank: finished ? world.result.rank : runRank(),
          ...progressExtras(false),
        });
        return;
      }
      if (runMode === 'campaign') {
        session.finishRun({
          mode: 'campaign',
          score: player.score,
          mass: player.mass,
          campaignLevel: world.campaignLevel,
          campaignComplete: world.campaignComplete,
          coinsEarned: 0,
          ...progressExtras(world.campaignPhase === 'victory' || world.campaignPhase === 'complete'),
        });
        return;
      }
      const deathMass = lastDeathMass >= 0 ? lastDeathMass : player.mass;
      session.finishRun({
        mode: 'classic',
        score: player.score,
        mass: deathMass,
        campaignLevel: 0,
        campaignComplete: false,
        coinsEarned: 0,
        rank: runRank(),
        ...progressExtras(false),
      });
    };

    const createFreshWorld = (targetMode: GameMode, campaignLevel: number | null): World => {
      const data = session.data;
      const upgrades = effectsFromSave(data);
      const options: WorldOptions = {
        seed: DEFAULT_SEED + worldSeedOffset,
        mode: targetMode,
        botCount: 15,
        lootTarget: stressEnabled ? STRESS_LOOT_TARGET : 520,
        foodSet: currentFoodSet,
        startLength: upgrades.startLength,
        speedScale: upgrades.speedScale,
        magnetScale: upgrades.magnetScale,
        effectScale: upgrades.effectScale,
        companion: data.activeCompanion,
        equipment: equipmentLoadoutFromSave(data),
      };
      if (targetMode === 'campaign') {
        options.campaignLevel = campaignLevel ?? data.campaign.level;
      }
      worldSeedOffset++;
      const created = new World(options);
      if (stressEnabled) applyStressSetup(created);
      return created;
    };

    const beginRunTracked = (): void => {
      if (session.activeRunId !== null) return;
      session.beginRun();
      runStartCoins = session.data.coins;
      runStartXp = session.data.xp;
      runStartTrophies = session.data.trophies;
      lastBlitzGains.coins = 0;
      lastBlitzGains.xp = 0;
      lastBlitzGains.trophies = 0;
      lastBlitzGains.recorded = false;
    };

    const startMode = (targetMode: GameMode, campaignLevelOverride?: number): void => {
      completeRunSummary();
      resetActiveInput();
      results.close();
      defeatOverlay.close();
      perkChoice.hide();
      headerInfo.close();
      howToPlay.close();
      blitzNewRecord = false;
      menu.close();
      pause.close();
      garage.close();
      settings.close();
      const campaignLevel =
        targetMode === 'campaign'
          ? campaignLevelOverride ?? session.data.campaign.level
          : null;
      world = createFreshWorld(targetMode, campaignLevel);
      contractEvents.reset(world.contracts.resetCount);
      camera.snapTo(world.player.snake.x, world.player.snake.y);
      lastDeathMass = -1;
      screen.startPlaying();
      beginRunTracked();
      audio.setPaused(false);
      progressHud.update(world.contractState, session.data);
      updateChrome();
    };

    const pauseGame = (): void => {
      // Экран поражения Кампании — такой же модальный экран, как итоги Blitz:
      // пауза поверх него не открывается (Esc/P/visibility/кнопка HUD).
      if (isModalOpen(currentModal())) return;
      if (!screen.requestPause()) return;
      resetActiveInput();
      audio.setPaused(true);
      pause.setData(session.data);
      pause.open();
      updateChrome();
    };

    const resumeGame = (): void => {
      if (!screen.resume()) return;
      pause.close();
      resetActiveInput();
      syncAudioPause();
      updateChrome();
    };

    const restartCurrentMode = (): void => {
      const targetMode = world.mode;
      const campaignLevel = targetMode === 'campaign' ? Math.max(1, world.campaignLevel) : null;
      completeRunSummary();
      resetActiveInput();
      results.close();
      defeatOverlay.close();
      perkChoice.hide();
      headerInfo.close();
      howToPlay.close();
      blitzNewRecord = false;
      pause.close();
      menu.close();
      garage.close();
      settings.close();
      world = createFreshWorld(targetMode, campaignLevel);
      contractEvents.reset(world.contracts.resetCount);
      camera.snapTo(world.player.snake.x, world.player.snake.y);
      lastDeathMass = -1;
      screen.startPlaying();
      beginRunTracked();
      audio.setPaused(false);
      updateChrome();
    };

    const goToMenu = (): void => {
      completeRunSummary();
      resetActiveInput();
      results.close();
      defeatOverlay.close();
      perkChoice.hide();
      progression.close();
      headerInfo.close();
      howToPlay.close();
      blitzNewRecord = false;
      pause.close();
      garage.close();
      settings.close();
      audio.setPaused(false);
      screen.openMenu();
      menu.setData(session.data);
      menu.open('game');
      lastDeathMass = -1;
      updateChrome();
    };


    const backController = new BackButtonController(
      () => ({
        screen: resolveBackScreen(screen.current, hasRunResults(world)),
        menuOpen: menu.isOpen,
        menuTab: menu.activeTab,
        overlayOpen:
          garage.isOpen ||
          garage.chestRevealOpen ||
          settings.isOpen ||
          progression.isOpen ||
          headerInfo.isOpen ||
          howToPlay.isOpen,
      }),
      (action) => {
        if (perkChoice.isOpen) return;
        switch (action) {
          case 'pause':
            if (!frozen && !isShowcaseUi && screen.playing) pauseGame();
            break;
          case 'closeOverlay':
            if (garage.chestRevealOpen) {
              garage.closeChestReveal();
              break;
            }
            if (howToPlay.isOpen) howToPlay.close();
            if (headerInfo.isOpen) headerInfo.close();
            if (progression.isOpen) progression.close();
            if (garage.isOpen) garage.close();
            if (settings.isOpen) settings.close();
            break;
          case 'showMenu':
            goToMenu();
            break;
          case 'gameTab':
            if (progression.isOpen) progression.close();
            if (garage.isOpen) garage.close();
            if (settings.isOpen) settings.close();
            menu.showTab('game');
            break;
        }
      },
    );
    void backController.attach();

    const onSignal: SignalVisitor = (kind, _x, _y, value) => {
      if (kind === 'victory' && world.mode === 'campaign') {
        // Промежуточные победы 1..5 — обычная тема victory; финальная — только после 6-го.
        if (world.campaignPhase !== 'complete') {
          audio.play(campaignVictorySound(value), { value });
        }
      } else {
        audio.play(SIGNAL_SOUND[kind], { value });
      }
      const haptic = SIGNAL_HAPTIC[kind];
      if (haptic !== undefined) haptics.vibrate(haptic);
      if (kind === 'death') lastDeathMass = value;
      if (e2eEnabled) {
        if (kind === 'coin') debugCoinSignals++;
        else if (kind === 'crystal') debugCrystalSignals++;
      }
      session.handleSignal(kind);
    };

    const updateRunLifecycle = (): void => {
      const player = world.player;
      const runMode = world.mode;
      if (runMode === 'treasure') {
        if (world.finished) {
          if (session.activeRunId !== null) {
            const result = world.result;
            const previousBest = session.data.best.blitzScore;
            const finishedSave = session.finishRun({
              mode: 'treasure',
              score: result.score,
              mass: result.mass,
              campaignLevel: 0,
              campaignComplete: false,
              coinsEarned: 0,
              rank: result.rank,
              ...progressExtras(false),
            });
            if (finishedSave !== null) {
              lastBlitzGains.coins = finishedSave.coins - runStartCoins;
              lastBlitzGains.xp = finishedSave.xp - runStartXp;
              lastBlitzGains.trophies = finishedSave.trophies - runStartTrophies;
              lastBlitzGains.recorded = true;
            }
            blitzNewRecord = result.score > previousBest && result.score > 0;
          }
          openBlitzResults();
          return;
        }
        if (session.activeRunId === null && player.alive) beginRunTracked();
        return;
      }
      if (runMode === 'campaign') {
        const phase = world.campaignPhase;
        if (phase === 'victory') {
          if (session.activeRunId !== null) {
            const level = world.campaignLevel;
            const complete = world.campaignComplete;
            const reached = complete ? 6 : Math.min(6, level + 1);
            session.finishRun({
              mode: 'campaign',
              score: player.score,
              mass: player.mass,
              campaignLevel: reached,
              campaignComplete: complete,
              coinsEarned: world.levelCoins,
              ...progressExtras(true),
            });
          }
          return;
        }
        if (phase === 'defeat') {
          if (session.activeRunId !== null) {
            session.finishRun({
              mode: 'campaign',
              score: player.score,
              mass: player.mass,
              campaignLevel: world.campaignLevel,
              campaignComplete: false,
              coinsEarned: 0,
              ...progressExtras(false),
            });
          }
          if (!defeatOverlay.isOpen) {
            resetActiveInput();
            defeatOverlay.open({
              level: world.campaignLevel,
              score: player.score,
              kills: player.kills,
            });
            updateChrome();
          }
          return;
        }
        if (phase === 'complete') {
          if (session.activeRunId !== null) {
            session.finishRun({
              mode: 'campaign',
              score: player.score,
              mass: player.mass,
              campaignLevel: 6,
              campaignComplete: true,
              coinsEarned: world.levelCoins,
              ...progressExtras(true),
            });
          }
          return;
        }
        if (session.activeRunId === null) beginRunTracked();
        return;
      }
      if (player.alive) {
        if (session.activeRunId === null) beginRunTracked();
        return;
      }
      if (session.activeRunId !== null) {
        const deathMass = lastDeathMass >= 0 ? lastDeathMass : player.mass;
        lastDeathMass = -1;
        session.finishRun({
          mode: 'classic',
          score: player.score,
          mass: deathMass,
          campaignLevel: 0,
          campaignComplete: false,
          coinsEarned: 0,
          rank: runRank(),
          ...progressExtras(false),
        });
      }
    };

    const flushRunForPageHide = (): void => {
      completeRunSummary();
      session.flush();
    };

    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') {
        session.flush();
        if (
          shouldAutoPauseOnHidden({
            screen: screen.current,
            modal: currentModal(),
            frozen,
            showcase: isShowcaseUi,
          })
        ) {
          if (garage.isOpen) garage.close();
          if (settings.isOpen) settings.close();
          pauseGame();
        }
      }
    };
    const onPageHide = (): void => {
      flushRunForPageHide();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);

    const onAppKeyDown = (event: KeyboardEvent): void => {
      if (event.repeat || event.defaultPrevented) return;
      if (event.code === 'Escape') {
        if (howToPlay.isOpen) {
          event.preventDefault();
          audio.play('ui-click');
          howToPlay.close();
          return;
        }
        if (headerInfo.isOpen) {
          event.preventDefault();
          audio.play('ui-click');
          headerInfo.close();
          return;
        }
        if (garage.chestRevealOpen) {
          event.preventDefault();
          audio.play('ui-click');
          garage.closeChestReveal();
          return;
        }
      }
      if (howToPlay.isOpen || headerInfo.isOpen) return;
      if (event.code === 'Escape' || event.code === 'KeyP') {
        const action = resolvePauseKeyAction({
          screen: screen.current,
          modal: currentModal(),
          garageOpen: garage.isOpen,
          settingsOpen: settings.isOpen,
        });
        if (action === 'pause') {
          if (frozen || isShowcaseUi) return;
          event.preventDefault();
          pauseGame();
        } else if (action === 'resume') {
          event.preventDefault();
          resumeGame();
        }
      }
    };
    window.addEventListener('keydown', onAppKeyDown);

    const screenPoint: CameraPoint = { x: 0, y: 0 };
    camera.snapTo(world.player.snake.x, world.player.snake.y);
    camera.setViewport(window.innerWidth || 1, window.innerHeight || 1);

    const maintainStress = (target: World): void => {
      const stressPlayer = target.player;
      stressPlayer.effects.apply('magnet');
      stressPlayer.shieldCharges = 1;
      if (!target.isFrenzyActive) target.startEvent('frenzy');
      const boss = target.boss;
      if (
        (boss === null || boss.defeated) &&
        (boss === null || target.time - boss.spawnedAt >= STRESS_BOSS_RETRY_SECONDS)
      ) {
        target.spawnBoss(STRESS_BOSS_INDEX);
      }
    };

    /** Фанфара и тост при выполнении контракта (событие мира, не сигнал). */
    const checkContractEvents = (): void => {
      const contract = world.contractState;
      const delta = contractEvents.poll(contract.completedSerial, world.contracts.resetCount);
      if (delta <= 0) return;
      audio.play('fanfare');
      progressHud.showToast(
        `Контракт выполнен! +${contract.lastRewardCoins} монет · ` +
          `+${contract.lastRewardTrophies} кубков · +${contract.lastRewardXp} XP`,
      );
      progressHud.update(contract, session.data);
    };

    /** Мягкая пауза перка: 3 карточки поверх мира; в stress-режиме автовыбор. */
    const syncPerkOverlay = (): void => {
      if (world.perks.awaitingChoice) {
        if (stressEnabled) {
          world.choosePerk(0);
          return;
        }
        if (!perkChoice.isOpen) {
          resetActiveInput();
          world.setPlayerBoost(false);
          boostButton.setActive(false);
          perkChoice.show(
            world.perks.offerThreshold,
            world.perks.offerA,
            world.perks.offerB,
            world.perks.offerC,
          );
          updateChrome();
        }
        return;
      }
      if (perkChoice.isOpen) {
        perkChoice.hide();
        updateChrome();
      }
    };

    const updateSimulation = (dt: number): void => {
      touchInput.update(dt);
      session.tick();
      const overlayOpen = garage.isOpen || settings.isOpen || howToPlay.isOpen;
      if (frozen || !screen.playing || overlayOpen) {
        if (!screen.playing || overlayOpen) {
          world.setPlayerBoost(false);
          boostButton.setActive(false);
        }
        world.signals.clear();
        return;
      }
      updateRunLifecycle();
      if (stressEnabled) maintainStress(world);
      const player = world.player;
      debugInvulnerability.apply(world.time, player, player.alive);
      if (player.alive) {
        camera.worldToScreen(player.snake.x, player.snake.y, screenPoint);
        const fallback = player.snake.angle;
        let angle: number;
        if (stressEnabled) {
          const orbit = world.time * STRESS_CIRCLE_RATE;
          const targetX = Math.cos(orbit) * STRESS_CIRCLE_RADIUS;
          const targetY = Math.sin(orbit) * STRESS_CIRCLE_RADIUS;
          const dx = targetX - player.snake.x;
          const dy = targetY - player.snake.y;
          angle =
            dx * dx + dy * dy < 1e-6
              ? fallback + Math.PI * 0.5
              : Math.atan2(dy, dx);
        } else if (basicInput.hasKeyboard) {
          angle = basicInput.resolveAngle(fallback, screenPoint.x, screenPoint.y);
        } else if (router.steering) {
          angle = router.resolveAngle(fallback);
        } else {
          angle = basicInput.resolveAngle(fallback, screenPoint.x, screenPoint.y);
        }
        world.setPlayerSteer(angle);
        const boosting = stressEnabled || basicInput.boost || router.boost;
        world.setPlayerBoost(boosting);
        boostButton.setActive(boosting);
      } else {
        world.setPlayerBoost(false);
        boostButton.setActive(false);
      }
      world.step(dt);
      world.signals.drain(onSignal);
      updateRunLifecycle();
      checkContractEvents();
      syncPerkOverlay();
      session.tick();
    };

    const loop: GameLoop = new GameLoop(
      {
        update: (dt) => {
          updateSimulation(dt);
        },
        render: (dt, totalTime) => {
          renderer.render(world, dt, totalTime);
          progressHudTimer += dt;
          if (progressHudTimer >= 0.25) {
            progressHudTimer = 0;
            progressHud.update(world.contractState, session.data);
          }
        },
        resize: (width, height, dpr) => {
          renderer.resize(width, height, dpr, governor.renderScale);
          renderer.setSafeArea(readSafeAreaInsets());
          touchInput.setViewport(width, height);
        },
        renderScale: () => governor.renderScale,
        pushFrame: (frameMs) => {
          governor.pushFrame(frameMs);
        },
      },
      preset,
    );
    loop.start();

    if (startInMenu) {
      menu.open(initialMenuTab);
    } else if (uiMode === 'pause') {
      pause.open();
    } else if (uiMode === 'garage') {
      garage.open();
    } else if (uiMode === 'settings') {
      settings.open();
    }
    updateChrome();

    const readUpdateSlot = (): DebugUpdateSlotState => {
      const slots = Array.from(document.querySelectorAll<HTMLElement>('.updates-slot'));
      let visibleSlot: HTMLElement | null = null;
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i] as HTMLElement;
        if (slot.offsetParent !== null) {
          visibleSlot = slot;
          break;
        }
      }
      const target = visibleSlot ?? slots[0] ?? null;
      if (target === null) {
        return { present: false, visible: false, buttonText: '', status: '', version: '' };
      }
      const button = target.querySelector<HTMLButtonElement>('.updates-slot-button');
      const status = target.querySelector<HTMLElement>('.updates-slot-status');
      const version = target.querySelector<HTMLElement>('.updates-slot-version');
      return {
        present: true,
        visible: target.offsetParent !== null,
        buttonText: button?.textContent?.trim() ?? '',
        status: status?.textContent?.trim() ?? '',
        version: version?.textContent?.trim() ?? '',
      };
    };

    const spawnLootLine = (
      kind: 'coin' | 'crystal',
      count: number,
      distanceStep: number | undefined,
    ): number => {
      if (!Number.isFinite(count) || count <= 0) return 0;
      const step =
        distanceStep !== undefined && Number.isFinite(distanceStep) && distanceStep > 0
          ? distanceStep
          : 0.5;
      const player = world.player;
      const startX = player.snake.x;
      const startY = player.snake.y;
      const angle = player.snake.angle;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const total = Math.min(Math.floor(count), world.loot.capacity);
      world.loot.clear();
      let spawned = 0;
      for (let i = 0; i < total; i++) {
        const distance = 24 + i * step;
        const x = startX + cos * distance;
        const y = startY + sin * distance;
        if (!world.arena.isInside(x, y, 16)) break;
        const item =
          kind === 'coin'
            ? world.loot.spawnCoin(x, y, world.time)
            : world.loot.spawnCrystal(x, y, 4, 40, world.time);
        if (item === null) break;
        spawned++;
      }
      return spawned;
    };

    const debugSnapshot = (): DebugState => {
      const player = world.player;
      const phase: DebugPhase =
        screen.current === 'menu' ? 'menu' : screen.current === 'paused' ? 'pause' : 'game';
      const inputAllowed = screen.playing && !garage.isOpen && !settings.isOpen;
      const boostInput = router.boost || basicInput.boost;
      const steerAngle = router.steering ? router.resolveAngle(player.snake.angle) : null;
      const boss = world.boss;
      const finiteAngle = Number.isFinite(steerAngle) ? steerAngle : null;
      const stats = window.__snakeArenaStats;
      return {
        mode: world.mode,
        paused: screen.paused,
        phase,
        tab: menu.activeTab,
        touchMode: currentControlMode,
        player: {
          x: player.snake.x,
          y: player.snake.y,
          angle: player.snake.angle,
          length: player.snake.length,
          score: player.score,
        },
        boostActive: inputAllowed && boostInput,
        steer: router.steering,
        steerAngle: finiteAngle,
        coins: session.data.coins,
        save: cloneSave(session.data),
        runId: session.activeRunId,
        renderScale: governor.renderScale,
        autoFps: {
          qualityIndex: governor.qualityIndex,
          renderScale: governor.renderScale,
          averageFrameMs: governor.averageFrameMs,
          sampleElapsedMs: governor.sampleElapsedMs,
        },
        frameStats: stats === undefined ? null : { ...stats },
        menuOpen: menu.isOpen,
        garageOpen: garage.isOpen,
        settingsOpen: settings.isOpen,
        creatorOpen: menu.isOpen && menu.activeTab === 'creator',
        updateSlot: readUpdateSlot(),
        worldTime: world.time,
        timeLeft: world.timeLeft,
        finished: world.finished,
        result: {
          score: world.result.score,
          mass: world.result.mass,
          rank: world.result.rank,
          kills: world.result.kills,
          chests: world.result.chests,
          killScore: world.result.killScore,
          chestScore: world.result.chestScore,
          lootScore: world.result.lootScore,
          timePlayed: world.result.timePlayed,
          maxLevel: world.result.maxLevel,
          contracts: world.result.contracts,
          coins: world.result.coins,
          xp: world.result.xp,
          trophies: world.result.trophies,
        },
        resultsOpen: isModalOpen(currentModal()),
        defeatOpen: defeatOverlay.isOpen,
        campaign: {
          active: world.mode === 'campaign',
          level: world.mode === 'campaign' ? world.campaignLevel : 0,
          phase: world.mode === 'campaign' ? world.campaignPhase : 'none',
          mass: player.snake.length,
          targetMass: world.mode === 'campaign' ? world.campaignState.targetMass : 0,
          lives: world.mode === 'campaign' ? world.lives : 0,
          boss:
            boss !== null && world.mode === 'campaign'
              ? {
                  kind: boss.kind,
                  armor: boss.armor,
                  maxArmor: boss.maxArmor,
                  defeated: boss.defeated,
                  x: boss.snake.x,
                  y: boss.snake.y,
                }
              : null,
          complete: world.mode === 'campaign' ? world.campaignComplete : false,
          levelCoins: world.mode === 'campaign' ? world.levelCoins : 0,
        },
        coinsCollected: debugCoinSignals,
        crystalsCollected: debugCrystalSignals,
        activePointers: router.activePointers,
        joystick: {
          active: router.joystick.active,
          originX: router.joystick.originX,
          originY: router.joystick.originY,
          knobX: router.joystick.knobX,
          knobY: router.joystick.knobY,
          angle: router.joystick.angle,
          strength: router.joystick.strength,
        },
        followIndicator: {
          active: router.followIndicator.active,
          x: router.followIndicator.x,
          y: router.followIndicator.y,
          angle: router.followIndicator.angle,
          remaining: router.followIndicator.remaining,
          progress: router.followIndicator.progress,
        },
        boostInput,
        pauseOpen: pause.isOpen,
        perkOpen: perkChoice.isOpen,
        perkOffer: [
          world.perks.offerA >= 0 ? PERK_IDS_BY_INDEX[world.perks.offerA] ?? '' : '',
          world.perks.offerB >= 0 ? PERK_IDS_BY_INDEX[world.perks.offerB] ?? '' : '',
          world.perks.offerC >= 0 ? PERK_IDS_BY_INDEX[world.perks.offerC] ?? '' : '',
        ],
        contract: {
          title: world.contractState.title,
          progress: world.contractState.progress,
          target: world.contractState.target,
          completed: world.contractState.completedCount,
        },
        companionId: world.companionId,
        howToPlayOpen: howToPlay.isOpen,
        headerInfoOpen: headerInfo.isOpen,
        headerInfoSection: headerInfo.isOpen ? headerInfo.section : '',
        chestRevealOpen: garage.chestRevealOpen,
      };
    };

    let debugApi: SnakeArenaDebug | null = null;
    if (e2eEnabled) {
      const api: SnakeArenaDebug = {
        state: debugSnapshot,
        stress: (): DebugStressState => {
          const boss = world.boss;
          return {
            enabled: stressEnabled,
            worldTime: world.time,
            renderScale: governor.renderScale,
            averageFrameMs: governor.averageFrameMs,
            sampleElapsedMs: governor.sampleElapsedMs,
            actors: world.actors.length,
            aliveActors: world.aliveCount,
            loot: world.loot.activeCount,
            lootCapacity: world.loot.capacity,
            lootTarget: world.lootTarget,
            bossKind: boss === null ? '' : boss.kind,
            bossActive: boss !== null && boss.alive && !boss.defeated,
            bossArmor: boss === null ? 0 : boss.armor,
            bossLength: boss === null ? 0 : boss.snake.length,
            playerLength: world.player.snake.length,
            playerX: world.player.snake.x,
            playerY: world.player.snake.y,
            playerAlive: world.player.alive,
            playerShield: world.player.shieldCharges,
            magnetActive: world.player.effects.magnet,
            frenzyActive: world.isFrenzyActive,
            boostActive: world.player.boostActive,
          };
        },
        resetQuality: (): void => {
          governor.reset();
        },
        stopLoop: (): void => {
          loop.stop();
        },
        freeze: (): void => {
          if (!destroyed) loop.stop();
        },
        unfreeze: (): void => {
          if (!destroyed) loop.start();
        },
        setPlayerInvulnerable: (enabled: boolean): void => {
          debugInvulnerability.setEnabled(enabled === true, world.player);
        },
        advance: (seconds: number): number => {
          if (!Number.isFinite(seconds) || seconds <= 0) return 0;
          const steps = Math.round(seconds * 60);
          for (let i = 0; i < steps; i++) updateSimulation(1 / 60);
          return steps;
        },
        spawnCoinsAhead: (count: number, distanceStep?: number): number =>
          spawnLootLine('coin', count, distanceStep),
        spawnCrystalsAhead: (count: number, distanceStep?: number): number =>
          spawnLootLine('crystal', count, distanceStep),
        killPlayer: (): boolean => {
          if (!world.player.alive) return false;
          world.killActor(world.player);
          return true;
        },
        setTouchMode: (mode: ControlMode): void => {
          if (mode !== 'joystick' && mode !== 'follow') return;
          session.commit(setControlMode(session.data, mode));
        },
        openTab: (tab: MenuTabId): void => {
          if (tab !== 'game' && tab !== 'garage' && tab !== 'settings' && tab !== 'creator') return;
          if (!menu.isOpen) {
            if (screen.current !== 'menu') return;
            menu.open(tab);
          } else {
            menu.showTab(tab);
          }
          if (tab === 'garage') garage.open();
          else if (tab === 'settings') settings.open();
        },
        openPause: (): boolean => {
          pauseGame();
          return pause.isOpen;
        },
        openGarage: (): boolean => {
          garage.open();
          return garage.isOpen;
        },
        choosePerk: (slot?: number): boolean => {
          const index = world.choosePerk(slot ?? 0);
          if (index < 0) return false;
          perkChoice.hide();
          updateChrome();
          return true;
        },
        openProgress: (tab?: string): boolean => {
          if (tab !== 'rank' && tab !== 'pilot' && tab !== 'stars') {
            progression.open('rank');
          } else {
            progression.open(tab as ProgressionTab);
          }
          return progression.isOpen;
        },
        closeProgress: (): void => {
          progression.close();
        },
        grantItem: (key: string, count?: number): boolean => {
          const amount = count === undefined ? 1 : Math.max(1, Math.trunc(count));
          const next = cloneSave(session.data);
          if (parseEquipmentKey(key) === null) return false;
          const items = next.inventory.items;
          items[key] = Math.min(1_000_000_000, (items[key] ?? 0) + amount);
          session.commit(next);
          return true;
        },
        setChestSeed: (seed?: number): void => {
          const next = seed !== undefined && Number.isFinite(seed) ? seed >>> 0 : E2E_CHEST_SEED;
          chestRng.reset(next);
        },
        chestOutcome: (kind: string, pity?: number, seed?: number): DebugChestOutcome | null => {
          if (kind !== 'common' && kind !== 'golden') return null;
          const nextSeed =
            seed !== undefined && Number.isFinite(seed) ? seed >>> 0 : E2E_CHEST_SEED;
          const rng = new Rng(nextSeed);
          const pityValue =
            pity !== undefined && Number.isFinite(pity)
              ? Math.max(0, Math.min(CHEST_PITY_LIMIT, Math.trunc(pity)))
              : 0;
          const rarityRoll = rollChestRarity(kind, pityValue, rng);
          const item = rollChestItem(rarityRoll.rarityIndex, rng);
          return {
            kind,
            rarityIndex: rarityRoll.rarityIndex,
            rarity: rarityRoll.rarity,
            rarityTitle: RARITY_TITLES[rarityRoll.rarity],
            itemId: item.id,
            itemTitle: item.title,
            slotTitle: SLOT_TITLES[item.slot],
            itemSymbol: item.symbol,
            itemKey: equipmentKey(item.id, rarityRoll.rarityIndex, 1),
            level: 1,
            guaranteed: rarityRoll.guaranteed,
            pityBefore: pityValue,
            pityAfter: rarityRoll.nextPity,
            statSummary: equipmentStatSummary(item.id, rarityRoll.rarityIndex, 1),
          };
        },
        statSummary: (itemId: string, rarityIndex: number, level: number): string =>
          equipmentStatSummary(itemId, rarityIndex, level),
        updates: {
          simulate: (manifest?: unknown): boolean => updatesController.simulate(manifest),
          setStatus: (kind: string, payload?: unknown): boolean =>
            updatesController.setStatus(kind, payload),
          status: (): UpdatesDebugSnapshot => updatesController.snapshot(),
          check: (): void => {
            void updatesController.check().catch(() => undefined);
          },
        },
      };
      debugApi = api;
      window.__snakeArenaDebug = api;
    }

    if (demo === 'touch') {
      const width = window.innerWidth || 844;
      const height = window.innerHeight || 390;
      const originX = Math.max(232, Math.round(width * 0.27));
      const originY = Math.round(height * 0.72);
      if (currentControlMode === 'joystick') {
        router.pointerDown({
          pointerId: 9001,
          x: originX,
          y: originY,
          pointerType: 'touch',
          target: 'field',
        });
        router.pointerMove({ pointerId: 9001, x: originX + 42, y: originY - 18 });
      } else {
        router.pointerDown({
          pointerId: 9001,
          x: width * 0.62,
          y: height * 0.42,
          pointerType: 'touch',
          target: 'field',
        });
      }
    }

    splash?.markReady();

    const notifyReadyAndCheck = (): void => {
      try {
        void updateService.notifyAppReady().catch(() => false);
      } catch {
        // notifyAppReady не должен ломать запуск
      }
      try {
        void updatesController.check().catch(() => undefined);
      } catch {
        // тихая проверка обновлений не должна ломать запуск
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (!destroyed) notifyReadyAndCheck();
      });
    } else if (!destroyed) {
      notifyReadyAndCheck();
    }

    console.info(
      `[snake-arena] ${APP_VERSION} · ${mode} · demo=${demo} · ui=${uiMode} · ` +
        `screen=${screen.current} · touch=${currentControlMode} · ` +
        `actors=${world.actors.length} · loot=${world.loot.activeCount} · skin=${skinId} · ` +
        `food=${currentFoodSet} · coins=${saveData.coins} · ` +
        `upgrades=${saveData.upgrades.startLength}/${saveData.upgrades.speed}/` +
        `${saveData.upgrades.magnet}/${saveData.upgrades.effects} · season=${season} · ` +
        `preset=${preset} · audio=${saveData.settings.mute ? 'mute' : 'on'} · ` +
        `splash=${skipSplash ? 'skip' : holdSplash ? 'hold' : 'auto'}` +
        `${frozen ? ' · frozen' : ''}`,
    );

    return {
      get world(): World {
        return world;
      },
      renderer,
      loop,
      input: touchInput,
      router,
      camera,
      garage,
      settings,
      menu,
      pause,
      perkChoice,
      progression,
      progressHud,
      headerInfo,
      howToPlay,
      screen,
      audio,
      haptics,
      splash,
      getSave: () => session.data,
      destroy: () => {
        destroyed = true;
        backController.detach();
        if (debugApi !== null && window.__snakeArenaDebug === debugApi) {
          delete window.__snakeArenaDebug;
        }
        flushRunForPageHide();
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('pagehide', onPageHide);
        window.removeEventListener('keydown', onAppKeyDown);
        loop.destroy();
        touchInput.detach();
        basicInput.detach();
        pause.destroy();
        results.destroy();
        defeatOverlay.destroy();
        perkChoice.destroy();
        progression.destroy();
        progressHud.destroy();
        headerInfo.destroy();
        howToPlay.destroy();
        menu.destroy();
        garage.destroy();
        settings.destroy();
        garageHud.destroy();
        settingsHud.destroy();
        pauseHud.destroy();
        boostButton.destroy();
        splash?.destroy();
        audio.dispose();
        window.removeEventListener('pointerdown', unlockAudio);
        window.removeEventListener('keydown', unlockAudio);
        brand.remove();
        hint.remove();
        canvas.remove();
      },
    };
  } catch (error) {
    splash?.destroy();
    throw error;
  }
}
