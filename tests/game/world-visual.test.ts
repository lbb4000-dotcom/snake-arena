import { describe, expect, it } from 'vitest';
import { World } from '../../src/game';

function placePlayer(world: World, x = 0, y = 0, angle = 0): void {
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
  player.invulnUntil = 99999;
}

function stepFor(world: World, seconds: number): void {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) world.step(1 / 60);
}

describe('World.bossVisualState', () => {
  it('без босса снимок пустой и переиспользуемый', () => {
    const world = new World({ seed: 101, botCount: 0, lootTarget: 0 });
    const first = world.bossVisualState;
    const second = world.bossVisualState;
    expect(first).toBe(second);
    expect(first.active).toBe(false);
    expect(first.kind).toBe('');
    expect(first.defeated).toBe(false);
  });

  it('Таран: активен, броня 3/3, телеграф и зафиксированный угол', () => {
    const world = new World({ seed: 102, botCount: 0, lootTarget: 0 });
    placePlayer(world);
    world.spawnBoss(0, 500, 0, Math.PI);
    stepFor(world, 0.5);
    const visual = world.bossVisualState;
    expect(visual.active).toBe(true);
    expect(visual.kind).toBe('iron-ram');
    expect(visual.armor).toBe(3);
    expect(visual.maxArmor).toBe(3);
    expect(visual.phase).toBe(1);
    expect(visual.attackKind).toBe('telegraph');
    expect(visual.telegraph).toBeGreaterThan(0.2);
    expect(visual.telegraph).toBeLessThanOrEqual(1);
    expect(Math.abs(visual.aimAngle - Math.PI)).toBeLessThan(0.05);
    expect(visual.length).toBeGreaterThan(0);
    expect(Number.isFinite(visual.x)).toBe(true);
  });

  it('Фантом: afterimage и неуязвимость после скачка', () => {
    const world = new World({ seed: 103, botCount: 0, lootTarget: 0 });
    placePlayer(world);
    world.spawnBoss(3, 700, 0, Math.PI);
    stepFor(world, 5.05);
    const visual = world.bossVisualState;
    expect(visual.kind).toBe('mirage-phantom');
    expect(visual.afterimage).toBe(true);
  });
});

describe('World.bossEffectsVisualState', () => {
  it('лужи Гидры: счётчик совпадает с пулом, возраст и радиус конечны', () => {
    const world = new World({ seed: 201, botCount: 0, lootTarget: 0 });
    placePlayer(world);
    world.spawnBoss(1, 600, 0, Math.PI);
    stepFor(world, 2.5);
    const visual = world.bossEffectsVisualState;
    expect(world.bossEffects.puddles.count).toBeGreaterThan(0);
    expect(visual.puddleCount).toBe(world.bossEffects.puddles.count);
    expect(visual.puddles[0]?.radius).toBe(70);
    for (let i = 0; i < visual.puddleCount; i++) {
      const puddle = visual.puddles[i];
      expect(puddle).toBeDefined();
      expect(Number.isFinite(puddle?.x)).toBe(true);
      expect(Number.isFinite(puddle?.y)).toBe(true);
      expect(puddle?.age).toBeGreaterThanOrEqual(0);
    }
    expect(world.bossEffectsVisualState).toBe(visual);
    expect(world.bossEffectsVisualState.puddles).toBe(visual.puddles);
  });

  it('снаряды Императора: счётчик, координаты и угол', () => {
    const world = new World({ seed: 202, botCount: 0, lootTarget: 0 });
    placePlayer(world);
    world.spawnBoss(4, 900, 0, Math.PI);
    stepFor(world, 2.7);
    const visual = world.bossEffectsVisualState;
    expect(world.bossEffects.projectiles.count).toBeGreaterThan(0);
    expect(visual.projectileCount).toBe(world.bossEffects.projectiles.count);
    for (let i = 0; i < visual.projectileCount; i++) {
      const projectile = visual.projectiles[i];
      expect(projectile).toBeDefined();
      expect(Number.isFinite(projectile?.x)).toBe(true);
      expect(Number.isFinite(projectile?.y)).toBe(true);
      expect(Number.isFinite(projectile?.angle)).toBe(true);
    }
  });

  it('змеёныши Королевы: счётчик, толщина и alive', () => {
    const world = new World({ seed: 203, botCount: 0, lootTarget: 0 });
    placePlayer(world);
    world.spawnBoss(2, 800, 0, Math.PI);
    stepFor(world, 4.2);
    const visual = world.bossEffectsVisualState;
    expect(world.bossEffects.young.count).toBeGreaterThan(0);
    expect(visual.youngCount).toBe(world.bossEffects.young.count);
    for (let i = 0; i < visual.youngCount; i++) {
      const young = visual.young[i];
      expect(young).toBeDefined();
      expect(young?.alive).toBe(true);
      expect(young?.thickness).toBe(12);
      expect(Number.isFinite(young?.angle)).toBe(true);
    }
  });

  it('мины: счётчик, радиус и пульс', () => {
    const world = new World({ seed: 204, botCount: 0, lootTarget: 0 });
    placePlayer(world);
    world.spawnBoss(0, 600, 0, Math.PI);
    world.mines.spawnAt(220, 0, 0);
    stepFor(world, 0.2);
    const visual = world.bossEffectsVisualState;
    expect(visual.mineCount).toBe(1);
    expect(visual.mineCount).toBe(world.mines.count);
    expect(visual.mines[0]?.radius).toBe(40);
    expect(visual.mines[0]?.pulse).toBeGreaterThanOrEqual(0);
    expect(visual.mines[0]?.pulse).toBeLessThanOrEqual(1);
  });
});

describe('World.eventVisualState', () => {
  it('сундук: координаты, прогресс и заголовок баннера', () => {
    const world = new World({ seed: 301, botCount: 2, lootTarget: 20 });
    placePlayer(world);
    world.startEvent('chest');
    const initial = world.eventVisualState;
    expect(initial.activeKind).toBe('chest');
    expect(initial.bannerKind).toBe('chest');
    expect(initial.bannerTimer).toBe(3.5);
    expect(initial.bannerTitle.length).toBeGreaterThan(0);
    expect(initial.chestActive).toBe(true);
    const chestX = initial.chestX;
    const chestY = initial.chestY;
    for (let i = 0; i < 60; i++) {
      placePlayer(world, chestX - 20, chestY, 0);
      if (world.perks.awaitingChoice) world.choosePerk(0);
      world.step(1 / 60);
    }
    const visual = world.eventVisualState;
    expect(visual.chestProgress).toBeGreaterThan(0.3);
    expect(visual.chestX).toBeCloseTo(chestX, 5);
    expect(visual.chestY).toBeCloseTo(chestY, 5);
  });

  it('охота: цель, id и координаты маркера', () => {
    const world = new World({ seed: 302, botCount: 4, lootTarget: 20 });
    placePlayer(world);
    world.startEvent('bounty');
    stepFor(world, 0.1);
    const visual = world.eventVisualState;
    expect(visual.activeKind).toBe('bounty');
    expect(visual.bountyActive).toBe(true);
    expect(visual.bountyId).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(visual.bountyX)).toBe(true);
    expect(Number.isFinite(visual.bountyY)).toBe(true);
  });

  it('сжатие: активный радиус, цель и прогресс', () => {
    const world = new World({ seed: 303, mode: 'treasure', botCount: 0, lootTarget: 0 });
    placePlayer(world);
    const startRadius = world.arena.radius;
    world.startEvent('compression');
    stepFor(world, 1);
    const visual = world.eventVisualState;
    expect(visual.compressionActive).toBe(true);
    expect(visual.compressionRadius).toBeCloseTo(world.arena.radius, 5);
    expect(visual.compressionRadius).toBeLessThan(startRadius);
    expect(visual.compressionTargetRadius).toBeLessThan(startRadius);
    expect(visual.compressionProgress).toBeGreaterThan(0);
    expect(visual.compressionProgress).toBeLessThanOrEqual(1);
  });

  it('флаг радара лута берётся из эффекта игрока', () => {
    const world = new World({ seed: 304, botCount: 0, lootTarget: 10 });
    expect(world.eventVisualState.lootRadar).toBe(false);
    world.player.effects.apply('radar');
    expect(world.eventVisualState.lootRadar).toBe(true);
  });
});

describe('World.hudState', () => {
  it('classic/treasure/campaign: режим, таймер, уровень, жизни', () => {
    const classic = new World({ seed: 401, botCount: 0, lootTarget: 0 });
    expect(classic.hudState.mode).toBe('classic');
    expect(classic.hudState.timeLeft).toBe(0);
    expect(classic.hudState.campaignLevel).toBe(0);
    expect(classic.hudState.lives).toBe(0);

    const treasure = new World({ seed: 402, mode: 'treasure', botCount: 0, lootTarget: 0 });
    expect(treasure.hudState.mode).toBe('treasure');
    expect(treasure.hudState.timeLeft).toBe(180);

    const campaign = new World({ seed: 403, mode: 'campaign', campaignLevel: 2 });
    expect(campaign.hudState.mode).toBe('campaign');
    expect(campaign.hudState.campaignLevel).toBe(2);
    expect(campaign.hudState.campaignPhase).toBe('collect');
    expect(campaign.hudState.lives).toBe(3);
    expect(campaign.hudState.bossActive).toBe(false);
  });

  it('броня и фаза босса попадают в HUD', () => {
    const world = new World({ seed: 404, botCount: 0, lootTarget: 0 });
    placePlayer(world);
    world.spawnBoss(5, 600, 0, Math.PI);
    stepFor(world, 0.1);
    const hud = world.hudState;
    expect(hud.bossActive).toBe(true);
    expect(hud.bossArmor).toBe(5);
    expect(hud.bossMaxArmor).toBe(5);
    expect(hud.bossPhase).toBe(1);
    expect(hud.bossTitle).toBe('Неоновый Титан');
  });
});
