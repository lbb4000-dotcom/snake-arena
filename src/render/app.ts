/**
 * Сборка браузерного приложения этапа 4C1: canvas, World, ввод, камера,
 * атлас, рендерер, сохранения и гараж. Query-параметры:
 * ?quality=auto|econom|ultra, ?season=none|newyear|spring,
 * ?skin=<id скина>, ?food=crystals|neon|fruits, ?ui=garage,
 * ?demo=boss|hydra|campaign|event — детерминированные демо-сцены.
 */
import { World } from '../game';
import type { GameMode, WorldOptions } from '../game';
import type { FoodSet } from '../game/loot';
import { getSkin } from '../game/skins';
import { buy, effectsFromSave } from '../game/upgrades';
import { ACTIVE_SEASONS, setActiveSeason } from '../seasons/config';
import type { ActiveSeason } from '../seasons/config';
import { loadSave, persistSave } from '../save/local-store';
import { selectFood } from '../save/food';
import { selectSkin, unlockSkin } from '../save/skins';
import type { SaveData } from '../save/schema';
import { GarageHudButton, GarageOverlay, createGarageShowcaseSave } from '../ui/garage';
import { SpriteAtlas } from './atlas';
import { Camera } from './camera';
import type { CameraPoint } from './camera';
import { BasicInput } from './input-basic';
import { GameLoop } from './loop';
import { AutoFpsGovernor, initialQualityIndex } from './quality';
import type { QualityPreset } from './quality';
import { Renderer } from './renderer';
import { BRAND_SUBTITLE, BRAND_TITLE, EMBLEM_512_URL } from './brand';

export const APP_VERSION = '0.4.2';
export const DEFAULT_SEED = 20261214;

export type DemoMode = 'none' | 'boss' | 'hydra' | 'campaign' | 'event';
export type UiMode = 'none' | 'garage';

export interface AppHandle {
  readonly world: World;
  readonly renderer: Renderer;
  readonly loop: GameLoop;
  readonly input: BasicInput;
  readonly camera: Camera;
  readonly garage: GarageOverlay;
  getSave(): SaveData;
  destroy(): void;
}

function queryValue(search: string, key: string): string | null {
  return new URLSearchParams(search).get(key);
}

function resolvePreset(search: string): QualityPreset {
  const value = queryValue(search, 'quality');
  if (value === 'econom' || value === 'ultra' || value === 'auto') return value;
  return 'auto';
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

function resolveDemo(search: string): DemoMode {
  const value = queryValue(search, 'demo');
  if (value === 'boss' || value === 'hydra' || value === 'campaign' || value === 'event') {
    return value;
  }
  return 'none';
}

function resolveUi(search: string): UiMode {
  return queryValue(search, 'ui') === 'garage' ? 'garage' : 'none';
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
  for (let i = 0; i < steps; i++) world.step(1 / 60);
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
  return false;
}

export function startApp(root: HTMLElement): AppHandle {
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
  hint.textContent = 'WASD / стрелки · мышь · Пробел — буст';

  root.append(canvas, brand, hint);

  const search = window.location.search;
  const preset = resolvePreset(search);
  const season = resolveSeason(search);
  setActiveSeason(season);
  const demo = resolveDemo(search);
  const uiMode = resolveUi(search);
  const isShowcase = uiMode === 'garage';
  let saveData: SaveData = isShowcase ? createGarageShowcaseSave() : loadSave();
  const preserveSave = !isShowcase;
  const skinQuery = resolveSkin(search);
  const foodQuery = resolveFoodSet(search);
  const skinId = skinQuery ?? saveData.selectedSkin;
  const foodSet: FoodSet = foodQuery ?? saveData.selectedFood;
  const mode: GameMode = demo === 'campaign' ? 'campaign' : 'classic';
  const upgrades = effectsFromSave(saveData);

  const governor = new AutoFpsGovernor(
    initialQualityIndex(preset),
    preset === 'econom' ? initialQualityIndex(preset) : 0,
  );
  const worldOptions: WorldOptions = {
    seed: DEFAULT_SEED,
    mode,
    botCount: 15,
    lootTarget: 520,
    foodSet,
    startLength: upgrades.startLength,
    speedScale: upgrades.speedScale,
    magnetScale: upgrades.magnetScale,
    effectScale: upgrades.effectScale,
  };
  if (mode === 'campaign') worldOptions.campaignLevel = 2;
  const world = new World(worldOptions);

  const camera = new Camera();
  const atlas = new SpriteAtlas(world.foodSet);
  const renderer = new Renderer({
    canvas,
    world,
    atlas,
    camera,
    governor,
    playerSkinId: skinId,
    preset,
  });
  const frozen = setupDemo(world, demo) || isShowcase;
  const input = new BasicInput();
  input.attach(canvas);

  const hudButton = new GarageHudButton(root, () => garage.toggle());
  let garage: GarageOverlay;
  const saveNow = (next: SaveData): void => {
    saveData = next;
    if (preserveSave) persistSave(next);
    garage.setData(next);
    hudButton.setCoins(next.coins);
  };
  garage = new GarageOverlay(root, {
    onBuyUpgrade: (id) => {
      const next = buy(saveData, id);
      if (next === null) return;
      saveNow(next);
      world.applyUpgradeEffects(effectsFromSave(next));
    },
    onUnlockSkin: (id) => {
      const next = unlockSkin(saveData, id);
      if (next === null) return;
      saveNow(next);
    },
    onSelectSkin: (id) => {
      const next = selectSkin(saveData, id);
      if (next === null) return;
      saveNow(next);
      renderer.setPlayerSkin(id);
    },
    onSelectFood: (food) => {
      const next = selectFood(saveData, food);
      if (next === null) return;
      saveNow(next);
      world.setFoodSet(food);
      atlas.rebuild(food);
    },
    onOpen: () => {
      world.setPlayerBoost(false);
      hudButton.setOpen(true);
    },
    onClose: () => {
      hudButton.setOpen(false);
    },
  });
  garage.setData(saveData);
  hudButton.setCoins(saveData.coins);

  const screenPoint: CameraPoint = { x: 0, y: 0 };
  camera.snapTo(world.player.snake.x, world.player.snake.y);
  camera.setViewport(window.innerWidth || 1, window.innerHeight || 1);

  const loop = new GameLoop(
    {
      update: (dt) => {
        if (frozen || garage.isOpen) {
          if (garage.isOpen) world.setPlayerBoost(false);
          return;
        }
        const player = world.player;
        if (player.alive) {
          camera.worldToScreen(player.snake.x, player.snake.y, screenPoint);
          const angle = input.resolveAngle(player.snake.angle, screenPoint.x, screenPoint.y);
          world.setPlayerSteer(angle);
          world.setPlayerBoost(input.boost);
        } else {
          world.setPlayerBoost(false);
        }
        world.step(dt);
      },
      render: (dt, totalTime) => {
        renderer.render(world, dt, totalTime);
      },
      resize: (width, height, dpr) => {
        renderer.resize(width, height, dpr, governor.renderScale);
      },
      renderScale: () => governor.renderScale,
      pushFrame: (frameMs) => {
        governor.pushFrame(frameMs);
      },
    },
    preset,
  );
  loop.start();
  if (isShowcase) garage.open();

  console.info(
    `[snake-arena] ${APP_VERSION} · ${mode} · demo=${demo} · ui=${uiMode} · ` +
      `actors=${world.actors.length} · loot=${world.loot.activeCount} · skin=${skinId} · ` +
      `food=${foodSet} · coins=${saveData.coins} · ` +
      `upgrades=${saveData.upgrades.startLength}/${saveData.upgrades.speed}/` +
      `${saveData.upgrades.magnet}/${saveData.upgrades.effects} · season=${season} · ` +
      `preset=${preset}${frozen ? ' · frozen' : ''}`,
  );

  return {
    world,
    renderer,
    loop,
    input,
    camera,
    garage,
    getSave: () => saveData,
    destroy: () => {
      loop.destroy();
      input.detach();
      garage.destroy();
      hudButton.destroy();
      brand.remove();
      hint.remove();
      canvas.remove();
    },
  };
}
