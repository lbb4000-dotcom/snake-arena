/**
 * Сборка браузерного приложения этапа 4А: canvas, World (classic, 15 ботов,
 * 520 лута), ввод, камера, атлас, рендерер и фиксированный цикл.
 */
import { World } from '../game';
import { DEFAULT_SKIN_ID } from '../game/skins';
import { SpriteAtlas } from './atlas';
import { Camera } from './camera';
import type { CameraPoint } from './camera';
import { BasicInput } from './input-basic';
import { GameLoop } from './loop';
import { AutoFpsGovernor, initialQualityIndex } from './quality';
import type { QualityPreset } from './quality';
import { Renderer } from './renderer';
import { BRAND_SUBTITLE, BRAND_TITLE, EMBLEM_512_URL } from './brand';

export const APP_VERSION = '0.4.0';
export const DEFAULT_SEED = 20261214;

export interface AppHandle {
  readonly world: World;
  readonly renderer: Renderer;
  readonly loop: GameLoop;
  readonly input: BasicInput;
  readonly camera: Camera;
  destroy(): void;
}

function resolvePreset(search: string): QualityPreset {
  const value = new URLSearchParams(search).get('quality');
  if (value === 'econom' || value === 'ultra' || value === 'auto') return value;
  return 'auto';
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

  const preset = resolvePreset(window.location.search);
  const governor = new AutoFpsGovernor(
    initialQualityIndex(preset),
    preset === 'econom' ? initialQualityIndex(preset) : 0,
  );
  const world = new World({
    seed: DEFAULT_SEED,
    mode: 'classic',
    botCount: 15,
    lootTarget: 520,
  });
  const camera = new Camera();
  const atlas = new SpriteAtlas(world.foodSet);
  const renderer = new Renderer({
    canvas,
    world,
    atlas,
    camera,
    governor,
    playerSkinId: DEFAULT_SKIN_ID,
  });
  const input = new BasicInput();
  input.attach(canvas);

  const screenPoint: CameraPoint = { x: 0, y: 0 };
  camera.snapTo(world.player.snake.x, world.player.snake.y);
  camera.setViewport(window.innerWidth || 1, window.innerHeight || 1);

  const loop = new GameLoop(
    {
      update: (dt) => {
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

  console.info(
    `[snake-arena] ${APP_VERSION} · classic · actors=${world.actors.length} · loot=${world.loot.activeCount} · ` +
      `skin=${DEFAULT_SKIN_ID} · preset=${preset}`,
  );

  return {
    world,
    renderer,
    loop,
    input,
    camera,
    destroy: () => {
      loop.destroy();
      input.detach();
      brand.remove();
      hint.remove();
      canvas.remove();
    },
  };
}
