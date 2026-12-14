/**
 * Пул лута: кристаллы, монеты, зелья, щит и крио-волна.
 * Предметы предсозданы, сетка SpatialHashGrid(64, 1024) обновляется
 * при спавне, поедании и притяжении магнитом.
 */
import { Pool } from '../core/pool';
import type { Poolable } from '../core/pool';
import { SpatialHashGrid } from '../core/spatial-hash-grid';
import type { Rng } from '../core/rng';
import type { Arena } from '../core/arena';
import { POTION_KINDS } from './potions';

export type LootKind = 'crystal' | 'coin' | 'potion' | 'shield' | 'cryo';
export type FoodSet = 'crystals' | 'neon' | 'fruits';

export const LOOT_CAPACITY = 900;
export const LOOT_GRID_CELL_SIZE = 64;
export const LOOT_GRID_CAPACITY = 1024;

export class LootItem implements Poolable {
  active = false;
  id = 0;
  kind: LootKind = 'crystal';
  variant = 0;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  mass = 0;
  score = 0;
  radius = 0;
  bornAt = 0;

  reset(): void {
    this.kind = 'crystal';
    this.variant = 0;
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.mass = 0;
    this.score = 0;
    this.radius = 0;
    this.bornAt = 0;
  }

  kindCode(): number {
    switch (this.kind) {
      case 'crystal':
        return 0;
      case 'coin':
        return 1;
      case 'potion':
        return 2;
      case 'shield':
        return 3;
      case 'cryo':
        return 4;
    }
  }
}

const CRYSTAL_RADII: readonly number[] = [6, 9, 13];

export function crystalRadius(mass: number): number {
  if (mass <= 1) return CRYSTAL_RADII[0] as number;
  if (mass <= 2) return CRYSTAL_RADII[1] as number;
  return CRYSTAL_RADII[2] as number;
}

export class LootPool {
  readonly pool: Pool<LootItem>;
  readonly grid: SpatialHashGrid;
  readonly capacity: number;

  private foodSetValue: FoodSet;
  private readonly spawnPoint: { x: number; y: number };
  private readonly clampPoint: { x: number; y: number };

  constructor(foodSet: FoodSet = 'crystals', capacity = LOOT_CAPACITY) {
    if (!Number.isInteger(capacity) || capacity <= 0 || capacity > LOOT_GRID_CAPACITY) {
      throw new RangeError(
        `LootPool: capacity должна быть целым в [1, ${LOOT_GRID_CAPACITY}], получено ${capacity}`,
      );
    }
    this.foodSetValue = foodSet;
    this.capacity = capacity;
    this.pool = new Pool<LootItem>(
      capacity,
      (index) => {
        const item = new LootItem();
        item.id = index;
        return item;
      },
      (item) => item.reset(),
    );
    this.grid = new SpatialHashGrid(LOOT_GRID_CELL_SIZE, LOOT_GRID_CAPACITY);
    this.spawnPoint = { x: 0, y: 0 };
    this.clampPoint = { x: 0, y: 0 };
  }

  get activeCount(): number {
    return this.pool.activeCount;
  }

  get foodSet(): FoodSet {
    return this.foodSetValue;
  }

  /** Набор еды: влияет на варианты новых предметов; рендер берёт спрайт по текущему набору. */
  setFoodSet(foodSet: FoodSet): void {
    this.foodSetValue = foodSet;
  }

  getItem(id: number): LootItem {
    return this.pool.getAt(id);
  }

  forEachActive(cb: (item: LootItem) => void): void {
    this.pool.forEachActive(cb);
  }

  /** Случайный предмет в мире по весам этапа 2. */
  spawnRandom(rng: Rng, arena: Arena, time: number): LootItem | null {
    if (this.pool.activeCount >= this.capacity) return null;
    const roll = rng.next();
    let kind: LootKind;
    let mass = 0;
    let score = 0;
    let radius: number;
    let variant = 0;

    if (roll < 0.7) {
      kind = 'crystal';
      const massRoll = rng.next();
      mass = massRoll < 0.5 ? 1 : massRoll < 0.85 ? 2 : 4;
      score = mass * 10;
      radius = crystalRadius(mass);
      variant = this.crystalVariant(rng);
    } else if (roll < 0.85) {
      kind = 'coin';
      score = 25;
      radius = 9;
    } else if (roll < 0.93) {
      kind = 'potion';
      radius = 10;
      variant = rng.int(0, POTION_KINDS.length - 1);
    } else if (roll < 0.97) {
      kind = 'shield';
      radius = 12;
    } else {
      kind = 'cryo';
      radius = 12;
    }

    arena.randomPointInto(rng, this.spawnPoint, 0.04);
    arena.clampInto(this.spawnPoint.x, this.spawnPoint.y, radius + 6, this.clampPoint);
    return this.spawn(kind, variant, this.clampPoint.x, this.clampPoint.y, mass, score, radius, time);
  }

  spawnCrystal(
    x: number,
    y: number,
    mass: number,
    score: number,
    time: number,
    variant = 0,
  ): LootItem | null {
    return this.spawn('crystal', variant, x, y, mass, score, crystalRadius(mass), time);
  }

  spawnCoin(x: number, y: number, time: number): LootItem | null {
    return this.spawn('coin', 0, x, y, 0, 25, 9, time);
  }

  spawnPotion(x: number, y: number, variant: number, time: number): LootItem | null {
    return this.spawn('potion', variant, x, y, 0, 0, 10, time);
  }

  spawnShield(x: number, y: number, time: number): LootItem | null {
    return this.spawn('shield', 0, x, y, 0, 0, 12, time);
  }

  spawnCryo(x: number, y: number, time: number): LootItem | null {
    return this.spawn('cryo', 0, x, y, 0, 0, 12, time);
  }

  remove(item: LootItem): void {
    if (!item.active) return;
    this.grid.remove(item.id);
    this.pool.release(item);
  }

  /** Обновляет позицию предмета в сетке (после магнита или ручного переноса). */
  updateGrid(item: LootItem): void {
    if (!item.active) return;
    this.grid.insert(item.id, item.x, item.y);
  }

  clear(): void {
    this.pool.releaseAll();
    this.grid.clear();
  }

  private spawn(
    kind: LootKind,
    variant: number,
    x: number,
    y: number,
    mass: number,
    score: number,
    radius: number,
    time: number,
  ): LootItem | null {
    if (this.pool.activeCount >= this.capacity) return null;
    const item = this.pool.acquire();
    if (item === null) return null;
    item.kind = kind;
    item.variant = variant;
    item.x = x;
    item.y = y;
    item.vx = 0;
    item.vy = 0;
    item.mass = mass;
    item.score = score;
    item.radius = radius;
    item.bornAt = time;
    this.grid.insert(item.id, x, y);
    return item;
  }

  private crystalVariant(rng: Rng): number {
    if (this.foodSetValue === 'neon') return rng.int(0, 2);
    if (this.foodSetValue === 'fruits') return rng.int(0, 4);
    return rng.int(0, 3);
  }
}
