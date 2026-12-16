import { beforeEach, describe, expect, it, vi } from 'vitest';
import { World } from '../../src/game/world';
import {
  BackButtonController,
  hasRunResults,
  resolveBackScreen,
} from '../../src/native/back-button';
import type { BackAction, BackScreen, BackState } from '../../src/native/back-button';

type BackListener = () => void | Promise<void>;

const nativeMocks = vi.hoisted(() => ({
  listener: null as BackListener | null,
  remove: vi.fn(async () => undefined),
  minimizeApp: vi.fn(async () => undefined),
  exitApp: vi.fn(async () => undefined),
  addListener: vi.fn(),
}));

nativeMocks.addListener.mockImplementation(
  async (_event: string, listener: BackListener) => {
    nativeMocks.listener = listener;
    return { remove: nativeMocks.remove };
  },
);

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
}));

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: nativeMocks.addListener,
    minimizeApp: nativeMocks.minimizeApp,
    exitApp: nativeMocks.exitApp,
  },
}));

const DT = 1 / 60;

function freshWorld(mode: 'classic' | 'treasure' | 'campaign'): World {
  return new World({
    seed: 701,
    mode,
    botCount: 0,
    lootTarget: 0,
    arenaRadius: 60000,
  });
}

function finishedTreasure(): World {
  const world = new World({
    seed: 701,
    botCount: 0,
    lootTarget: 0,
    arenaRadius: 60000,
    mode: 'treasure',
  });
  let steps = 0;
  while (!world.finished && steps < 4000) {
    world.step(0.05);
    steps++;
  }
  expect(world.finished).toBe(true);
  return world;
}

function campaignVictory(): World {
  const world = new World({
    seed: 104,
    mode: 'campaign',
    campaignLevel: 1,
    botCount: 6,
  });
  const target = world.campaignState.targetMass;
  const missing = target - world.player.snake.length;
  if (missing > 0) world.player.snake.grow(missing + 20);

  let steps = 0;
  while (world.campaignPhase !== 'siren' && steps < 30) {
    world.step(DT);
    steps++;
  }
  expect(world.campaignPhase).toBe('siren');

  steps = 0;
  while (world.campaignPhase !== 'boss' && steps < 400) {
    world.step(DT);
    steps++;
  }
  expect(world.campaignPhase).toBe('boss');

  const boss = world.boss;
  if (boss === null) throw new Error('босс кампании не появился');
  boss.armor = 1;
  boss.contactCooldown = 0;
  boss.mineCooldown = 0;
  boss.invulnUntil = 0;
  expect(boss.hitArmor(world.time, 'contact')).toBe(true);
  world.step(DT);
  // Этап 7А: до победы идёт 1.2-сек серия взрывов вдоль тела босса.
  expect(world.campaignPhase).toBe('boss');
  let guard = 0;
  while (world.campaignPhase !== 'victory' && guard < 120) {
    world.step(DT);
    guard++;
  }
  expect(world.campaignPhase).toBe('victory');
  return world;
}

/** Повторяет вычисление состояния для контроллера в app.ts. */
function backState(
  world: World,
  screen: BackScreen,
  overrides: Partial<BackState> = {},
): BackState {
  return {
    screen: resolveBackScreen(screen, hasRunResults(world)),
    menuOpen: false,
    menuTab: 'game',
    overlayOpen: false,
    ...overrides,
  };
}

async function pressBack(
  world: World,
  screen: BackScreen = 'playing',
  overrides: Partial<BackState> = {},
): Promise<BackAction[]> {
  const actions: BackAction[] = [];
  const controller = new BackButtonController(
    () => backState(world, screen, overrides),
    (action) => {
      actions.push(action);
    },
  );
  await controller.attach();
  const listener = nativeMocks.listener;
  expect(listener).not.toBeNull();
  listener?.();
  await Promise.resolve();
  controller.detach();
  return actions;
}

beforeEach(() => {
  nativeMocks.listener = null;
  nativeMocks.remove.mockClear();
  nativeMocks.minimizeApp.mockClear();
  nativeMocks.exitApp.mockClear();
  nativeMocks.addListener.mockClear();
});

describe('BackButtonController + реальный World: результаты ведут в меню (B-1)', () => {
  it('Blitz завершён (world.finished): Back → showMenu, пауза не открывается', async () => {
    const world = finishedTreasure();
    expect(world.mode).toBe('treasure');
    expect(world.finished).toBe(true);
    expect(hasRunResults(world)).toBe(true);

    const actions = await pressBack(world);
    expect(actions).toEqual(['showMenu']);
    expect(nativeMocks.addListener).toHaveBeenCalledWith('backButton', expect.any(Function));
    expect(nativeMocks.remove).toHaveBeenCalledTimes(1);
  });

  it('Blitz до финиша: Back по-прежнему → pause', async () => {
    const world = freshWorld('treasure');
    expect(world.finished).toBe(false);
    const actions = await pressBack(world);
    expect(actions).toEqual(['pause']);
  });

  it('кампания victory: Back → showMenu, а не pause', async () => {
    const world = campaignVictory();
    expect(world.mode).toBe('campaign');
    expect(world.campaignPhase).toBe('victory');
    expect(hasRunResults(world)).toBe(true);

    const actions = await pressBack(world);
    expect(actions).toEqual(['showMenu']);
  });

  it('кампания collect: Back → pause', async () => {
    const world = freshWorld('campaign');
    expect(world.campaignPhase).toBe('collect');
    const actions = await pressBack(world);
    expect(actions).toEqual(['pause']);
  });

  it('classic: Back → pause даже при finished=true (результатов нет)', async () => {
    const world = freshWorld('classic');
    const actions = await pressBack(world);
    expect(actions).toEqual(['pause']);
  });

  it('результаты с открытым оверлеем: сначала закрывается оверлей', async () => {
    const world = finishedTreasure();
    const actions = await pressBack(world, 'playing', { overlayOpen: true });
    expect(actions).toEqual(['closeOverlay']);
  });
});
