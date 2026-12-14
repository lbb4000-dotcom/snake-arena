/**
 * Сборка браузерного приложения этапа 4C2: splash → реальная инициализация
 * (мир, атлас, рендерер, аудио, UI) → игровой цикл. Query-параметры:
 * ?mode=classic|treasure|campaign, ?quality=auto|econom|ultra, ?season=none|newyear|spring,
 * ?santa=now, ?boxes=now, ?skin=<id скина>, ?food=crystals|neon|fruits,
 * ?ui=garage|settings, ?demo=boss|hydra|campaign|event,
 * ?skipSplash=1, ?splash=hold.
 */
import { World } from '../game';
import type { GameMode, SignalVisitor, WorldOptions } from '../game';
import type { FoodSet } from '../game/loot';
import { getSkin } from '../game/skins';
import { buy, effectsFromSave } from '../game/upgrades';
import { ACTIVE_SEASONS, setActiveSeason } from '../seasons/config';
import type { ActiveSeason } from '../seasons/config';
import { loadSave, persistSave } from '../save/local-store';
import { selectFood } from '../save/food';
import { selectSkin, unlockSkin } from '../save/skins';
import { setMute, setQuality, setVibration, setVolume } from '../save/settings';
import { SaveSession } from '../save/session';
import type { SaveChangeReason } from '../save/session';
import type { QualitySetting, SaveData } from '../save/schema';
import { AudioEngine, SIGNAL_SOUND, Haptics, SIGNAL_HAPTIC } from '../audio';
import { GarageHudButton, GarageOverlay, createGarageShowcaseSave } from '../ui/garage';
import {
  SettingsHudButton,
  SettingsOverlay,
  createSettingsShowcaseSave,
} from '../ui/settings';
import { SplashOverlay } from '../ui/splash';
import { SpriteAtlas } from './atlas';
import { Camera } from './camera';
import type { CameraPoint } from './camera';
import { BasicInput } from './input-basic';
import { GameLoop } from './loop';
import { AutoFpsGovernor, initialQualityIndex } from './quality';
import type { QualityPreset } from './quality';
import { Renderer } from './renderer';
import { BRAND_SUBTITLE, BRAND_TITLE, EMBLEM_512_URL } from './brand';

export const APP_VERSION = '0.4.3';
export const DEFAULT_SEED = 20261214;

export type DemoMode = 'none' | 'boss' | 'hydra' | 'campaign' | 'event';
export type UiMode = 'none' | 'garage' | 'settings';

export interface AppHandle {
  readonly world: World;
  readonly renderer: Renderer;
  readonly loop: GameLoop;
  readonly input: BasicInput;
  readonly camera: Camera;
  readonly garage: GarageOverlay;
  readonly settings: SettingsOverlay;
  readonly audio: AudioEngine;
  readonly haptics: Haptics;
  readonly splash: SplashOverlay | null;
  getSave(): SaveData;
  destroy(): void;
}

declare global {
  interface Window {
    __snakeArenaSplashDone?: boolean;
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

function resolveDemo(search: string): DemoMode {
  const value = queryValue(search, 'demo');
  if (value === 'boss' || value === 'hydra' || value === 'campaign' || value === 'event') {
    return value;
  }
  return 'none';
}

function resolveUi(search: string): UiMode {
  const value = queryValue(search, 'ui');
  if (value === 'garage' || value === 'settings') return value;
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
  hint.textContent = 'WASD / стрелки · мышь · Пробел — буст';

  root.append(canvas, brand, hint);

  const search = window.location.search;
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
    const isShowcase = uiMode !== 'none';
    let saveData: SaveData;
    if (uiMode === 'garage') saveData = createGarageShowcaseSave();
    else if (uiMode === 'settings') saveData = createSettingsShowcaseSave();
    else saveData = loadSave();
    const preserveSave = !isShowcase;
    const presetQuery = resolvePreset(search);
    const preset: QualityPreset = presetQuery ?? saveData.settings.quality;
    const skinQuery = resolveSkin(search);
    const foodQuery = resolveFoodSet(search);
    const skinId = skinQuery ?? saveData.selectedSkin;
    const foodSet: FoodSet = foodQuery ?? saveData.selectedFood;
    const mode: GameMode = demo === 'campaign' ? 'campaign' : resolveMode(search);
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
    if (mode === 'campaign') {
      worldOptions.campaignLevel = demo === 'campaign' ? 2 : saveData.campaign.level;
    }

    splash?.setStep(1);
    await nextFrame();

    const atlas = new SpriteAtlas(foodSet);

    splash?.setStep(2);
    await nextFrame();

    const world = new World(worldOptions);
    const camera = new Camera();
    const santaNow = resolveSantaNow(search);
    const boxesNow = resolveBoxesNow(search);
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
    });
    const frozen = setupDemo(world, demo) || isShowcase;
    const input = new BasicInput();
    input.attach(canvas);

    const audio = new AudioEngine({
      volume: saveData.settings.volume,
      muted: saveData.settings.mute,
    });
    const haptics = new Haptics({ enabled: saveData.settings.vibration });
    const unlockAudio = (): void => {
      audio.unlock();
    };
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });

    const garageHud = new GarageHudButton(root, () => garage.toggle());
    const settingsHud = new SettingsHudButton(root, () => settings.toggle());
    let garage: GarageOverlay;
    let settings: SettingsOverlay;
    let session!: SaveSession;
    const now = (): number => Date.now();
    const handleSaveChange = (next: SaveData, reason: SaveChangeReason): void => {
      saveData = next;
      if (reason === 'coin') {
        garageHud.setCoins(next.coins);
        garage.setCoins(next.coins);
        return;
      }
      garage.setData(next);
      settings.setData(next);
      garageHud.setCoins(next.coins);
    };
    const applySettings = (next: SaveData): void => {
      session.commit(next);
      audio.setMuted(next.settings.mute);
      audio.setVolume(next.settings.volume);
      haptics.setEnabled(next.settings.vibration);
    };
    const applyQuality = (quality: QualitySetting): void => {
      renderer.setPreset(quality);
      loop.setPreset(quality);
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
        const next = selectSkin(session.data, id);
        if (next === null) return;
        session.commit(next);
        renderer.setPlayerSkin(id);
      },
      onSelectFood: (food) => {
        const next = selectFood(session.data, food);
        if (next === null) return;
        session.commit(next);
        world.setFoodSet(food);
        atlas.rebuild(food);
      },
      onOpen: () => {
        settings.close();
        world.setPlayerBoost(false);
        garageHud.setOpen(true);
        audio.play('ui-click');
      },
      onClose: () => {
        garageHud.setOpen(false);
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
      onSelectFood: (food) => {
        const next = selectFood(session.data, food);
        if (next === null) return;
        session.commit(next);
        world.setFoodSet(food);
        atlas.rebuild(food);
      },
      onUiClick: () => audio.play('ui-click'),
      onOpen: () => {
        garage.close();
        world.setPlayerBoost(false);
        settingsHud.setOpen(true);
      },
      onClose: () => {
        settingsHud.setOpen(false);
      },
    });

    session = new SaveSession({
      data: saveData,
      write: preserveSave ? (data) => persistSave(data) : () => false,
      now,
      onChange: handleSaveChange,
    });
    saveData = session.data;
    garage.setData(saveData);
    settings.setData(saveData);
    garageHud.setCoins(saveData.coins);

    let lastDeathMass = -1;
    const onSignal: SignalVisitor = (kind, _x, _y, value) => {
      audio.play(SIGNAL_SOUND[kind], { value });
      const haptic = SIGNAL_HAPTIC[kind];
      if (haptic !== undefined) haptics.vibrate(haptic);
      if (kind === 'death') lastDeathMass = value;
      session.handleSignal(kind);
    };

    const updateRunLifecycle = (): void => {
      const player = world.player;
      if (mode === 'treasure') {
        if (world.finished) {
          if (session.activeRunId !== null) {
            const result = world.result;
            session.finishRun({
              mode: 'treasure',
              score: result.score,
              mass: result.mass,
              campaignLevel: 0,
              campaignComplete: false,
              coinsEarned: 0,
            });
          }
          return;
        }
        if (session.activeRunId === null && player.alive) session.beginRun();
        return;
      }
      if (mode === 'campaign') {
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
            });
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
            });
          }
          return;
        }
        if (session.activeRunId === null) session.beginRun();
        return;
      }
      if (player.alive) {
        if (session.activeRunId === null) session.beginRun();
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
        });
      }
    };

    const flushRunForPageHide = (): void => {
      if (session.activeRunId === null) return;
      const player = world.player;
      if (mode === 'treasure') {
        const finished = world.finished;
        session.finishRun({
          mode: 'treasure',
          score: finished ? world.result.score : player.score,
          mass: finished ? world.result.mass : player.mass,
          campaignLevel: 0,
          campaignComplete: false,
          coinsEarned: 0,
        });
        return;
      }
      if (mode === 'campaign') {
        session.finishRun({
          mode: 'campaign',
          score: player.score,
          mass: player.mass,
          campaignLevel: world.campaignLevel,
          campaignComplete: world.campaignComplete,
          coinsEarned: 0,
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
      });
    };

    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') session.flush();
    };
    const onPageHide = (): void => {
      flushRunForPageHide();
      session.flush();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);

    const screenPoint: CameraPoint = { x: 0, y: 0 };
    camera.snapTo(world.player.snake.x, world.player.snake.y);
    camera.setViewport(window.innerWidth || 1, window.innerHeight || 1);

    const loop = new GameLoop(
      {
        update: (dt) => {
          session.tick();
          if (frozen || garage.isOpen || settings.isOpen) {
            if (garage.isOpen || settings.isOpen) world.setPlayerBoost(false);
            world.signals.clear();
            return;
          }
          updateRunLifecycle();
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
          world.signals.drain(onSignal);
          updateRunLifecycle();
          session.tick();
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
    if (uiMode === 'garage') garage.open();
    else if (uiMode === 'settings') settings.open();
    splash?.markReady();

    console.info(
      `[snake-arena] ${APP_VERSION} · ${mode} · demo=${demo} · ui=${uiMode} · ` +
        `actors=${world.actors.length} · loot=${world.loot.activeCount} · skin=${skinId} · ` +
        `food=${foodSet} · coins=${saveData.coins} · ` +
        `upgrades=${saveData.upgrades.startLength}/${saveData.upgrades.speed}/` +
        `${saveData.upgrades.magnet}/${saveData.upgrades.effects} · season=${season} · ` +
        `preset=${preset} · audio=${saveData.settings.mute ? 'mute' : 'on'} · ` +
        `splash=${skipSplash ? 'skip' : holdSplash ? 'hold' : 'auto'}` +
        `${frozen ? ' · frozen' : ''}`,
    );

    return {
      world,
      renderer,
      loop,
      input,
      camera,
      garage,
      settings,
      audio,
      haptics,
      splash,
      getSave: () => session.data,
      destroy: () => {
        flushRunForPageHide();
        session.flush();
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('pagehide', onPageHide);
        loop.destroy();
        input.detach();
        garage.destroy();
        settings.destroy();
        garageHud.destroy();
        settingsHud.destroy();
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
