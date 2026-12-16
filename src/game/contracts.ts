/**
 * Контракты этапа 7Б: 12 типов заданий, один активный контракт, детермини-
 * рованная цепочка «выполнен → следующий», награды монетами, кубками и XP.
 *
 * Модуль чистый: без DOM и таймеров. `ContractTracker` обновляется событиями
 * мира без аллокаций; снимок `ContractState` переиспользуется.
 */

export type ContractKind =
  | 'crystals'
  | 'coins'
  | 'kills'
  | 'chests'
  | 'boss-armor'
  | 'survive'
  | 'level'
  | 'potions'
  | 'boost'
  | 'top5'
  | 'bosses'
  | 'distance';

export interface ContractDefinition {
  readonly id: string;
  readonly kind: ContractKind;
  readonly title: string;
  readonly target: number;
  /** Единица измерения для HUD: «шт», «с», «ур.», «px». */
  readonly unit: string;
  readonly rewardCoins: number;
  readonly rewardTrophies: number;
  readonly rewardXp: number;
}

export const CONTRACT_COUNT = 12;

/**
 * Детерминированный порядок контрактов забега. Первый контракт — 20
 * кристаллов: он не завершается случайно в коротких сценариях старта.
 */
export const CONTRACTS: readonly ContractDefinition[] = [
  {
    id: 'crystals-20',
    kind: 'crystals',
    title: 'Собери 20 кристаллов',
    target: 20,
    unit: 'шт',
    rewardCoins: 60,
    rewardTrophies: 2,
    rewardXp: 40,
  },
  {
    id: 'coins-40',
    kind: 'coins',
    title: 'Собери 40 монет',
    target: 40,
    unit: 'шт',
    rewardCoins: 80,
    rewardTrophies: 3,
    rewardXp: 50,
  },
  {
    id: 'kills-3',
    kind: 'kills',
    title: 'Победи 3 врагов',
    target: 3,
    unit: 'шт',
    rewardCoins: 100,
    rewardTrophies: 5,
    rewardXp: 60,
  },
  {
    id: 'chests-2',
    kind: 'chests',
    title: 'Открой 2 сундука',
    target: 2,
    unit: 'шт',
    rewardCoins: 120,
    rewardTrophies: 5,
    rewardXp: 80,
  },
  {
    id: 'boss-armor-3',
    kind: 'boss-armor',
    title: 'Сбей 3 брони босса',
    target: 3,
    unit: 'шт',
    rewardCoins: 150,
    rewardTrophies: 8,
    rewardXp: 100,
  },
  {
    id: 'survive-45',
    kind: 'survive',
    title: 'Проживи 45 секунд',
    target: 45,
    unit: 'с',
    rewardCoins: 80,
    rewardTrophies: 3,
    rewardXp: 60,
  },
  {
    id: 'level-4',
    kind: 'level',
    title: 'Достигни Ур. 4',
    target: 4,
    unit: 'ур.',
    rewardCoins: 90,
    rewardTrophies: 3,
    rewardXp: 60,
  },
  {
    id: 'potions-2',
    kind: 'potions',
    title: 'Подбери 2 зелья',
    target: 2,
    unit: 'шт',
    rewardCoins: 90,
    rewardTrophies: 4,
    rewardXp: 70,
  },
  {
    id: 'boost-12',
    kind: 'boost',
    title: 'Бустись 12 секунд',
    target: 12,
    unit: 'с',
    rewardCoins: 80,
    rewardTrophies: 3,
    rewardXp: 60,
  },
  {
    id: 'top5-1',
    kind: 'top5',
    title: 'Войди в Топ-5',
    target: 1,
    unit: 'раз',
    rewardCoins: 120,
    rewardTrophies: 6,
    rewardXp: 100,
  },
  {
    id: 'bosses-1',
    kind: 'bosses',
    title: 'Победи босса',
    target: 1,
    unit: 'шт',
    rewardCoins: 200,
    rewardTrophies: 10,
    rewardXp: 150,
  },
  {
    id: 'distance-3000',
    kind: 'distance',
    title: 'Проплыви 3000 px',
    target: 3000,
    unit: 'px',
    rewardCoins: 70,
    rewardTrophies: 3,
    rewardXp: 50,
  },
];

/** Снимок активного контракта для HUD (объект переиспользуется). */
export interface ContractState {
  index: number;
  id: string;
  kind: ContractKind;
  title: string;
  progress: number;
  target: number;
  unit: string;
  ratio: number;
  completedCount: number;
  /** Серийный номер последнего выполнения (растёт при каждом завершении). */
  completedSerial: number;
  lastCompletedId: string;
  lastRewardCoins: number;
  lastRewardTrophies: number;
  lastRewardXp: number;
  awardedCoins: number;
  awardedTrophies: number;
  awardedXp: number;
}

export function createContractState(): ContractState {
  const first = CONTRACTS[0] as ContractDefinition;
  return {
    index: 0,
    id: first.id,
    kind: first.kind,
    title: first.title,
    progress: 0,
    target: first.target,
    unit: first.unit,
    ratio: 0,
    completedCount: 0,
    completedSerial: 0,
    lastCompletedId: '',
    lastRewardCoins: 0,
    lastRewardTrophies: 0,
    lastRewardXp: 0,
    awardedCoins: 0,
    awardedTrophies: 0,
    awardedXp: 0,
  };
}

/**
 * Трекер контрактов забега. Все методы не аллоцируют: обновляют поля и
 * текущий индекс в массиве `CONTRACTS`.
 */
export class ContractTracker {
  private indexValue = 0;
  private progressValue = 0;
  private completedCountValue = 0;
  private completedSerialValue = 0;
  private resetCountValue = 0;
  private awardedCoinsValue = 0;
  private awardedTrophiesValue = 0;
  private awardedXpValue = 0;
  private lastCompletedIdValue = '';
  private lastRewardCoinsValue = 0;
  private lastRewardTrophiesValue = 0;
  private lastRewardXpValue = 0;
  private readonly stateValue = createContractState();

  get index(): number {
    return this.indexValue;
  }

  get progress(): number {
    return this.progressValue;
  }

  get completedCount(): number {
    return this.completedCountValue;
  }

  get completedSerial(): number {
    return this.completedSerialValue;
  }

  /** Счётчик сбросов трекера: позволяет UI отличить новый забег от дельты. */
  get resetCount(): number {
    return this.resetCountValue;
  }

  get awardedCoins(): number {
    return this.awardedCoinsValue;
  }

  get awardedTrophies(): number {
    return this.awardedTrophiesValue;
  }

  get awardedXp(): number {
    return this.awardedXpValue;
  }

  get definition(): ContractDefinition {
    return CONTRACTS[this.indexValue] as ContractDefinition;
  }

  get state(): ContractState {
    const value = this.stateValue;
    const def = this.definition;
    value.index = this.indexValue;
    value.id = def.id;
    value.kind = def.kind;
    value.title = def.title;
    value.progress = this.progressValue;
    value.target = def.target;
    value.unit = def.unit;
    value.ratio = def.target > 0 ? Math.min(1, this.progressValue / def.target) : 0;
    value.completedCount = this.completedCountValue;
    value.completedSerial = this.completedSerialValue;
    value.lastCompletedId = this.lastCompletedIdValue;
    value.lastRewardCoins = this.lastRewardCoinsValue;
    value.lastRewardTrophies = this.lastRewardTrophiesValue;
    value.lastRewardXp = this.lastRewardXpValue;
    value.awardedCoins = this.awardedCoinsValue;
    value.awardedTrophies = this.awardedTrophiesValue;
    value.awardedXp = this.awardedXpValue;
    return value;
  }

  /** Сброс на первый контракт (новый забег). */
  reset(): void {
    this.resetCountValue++;
    this.indexValue = 0;
    this.progressValue = 0;
    this.completedCountValue = 0;
    this.completedSerialValue = 0;
    this.awardedCoinsValue = 0;
    this.awardedTrophiesValue = 0;
    this.awardedXpValue = 0;
    this.lastCompletedIdValue = '';
    this.lastRewardCoinsValue = 0;
    this.lastRewardTrophiesValue = 0;
    this.lastRewardXpValue = 0;
  }

  /** Прибавляет прогресс контракту текущего вида (если вид совпал). */
  addProgress(kind: ContractKind, amount: number): boolean {
    if (!Number.isFinite(amount) || amount <= 0) return false;
    const def = this.definition;
    if (def.kind !== kind) return false;
    this.progressValue = Math.min(def.target, this.progressValue + amount);
    return this.checkCompletion();
  }

  /** Устанавливает прогресс не ниже значения (уровень/Топ-5). */
  setProgressAtLeast(kind: ContractKind, value: number): boolean {
    if (!Number.isFinite(value) || value <= 0) return false;
    const def = this.definition;
    if (def.kind !== kind) return false;
    if (value > this.progressValue) {
      this.progressValue = Math.min(def.target, value);
    }
    return this.checkCompletion();
  }

  onCrystal(count = 1): boolean {
    return this.addProgress('crystals', count);
  }

  onCoin(count = 1): boolean {
    return this.addProgress('coins', count);
  }

  onKill(count = 1): boolean {
    return this.addProgress('kills', count);
  }

  onChest(count = 1): boolean {
    return this.addProgress('chests', count);
  }

  onBossArmor(count = 1): boolean {
    return this.addProgress('boss-armor', count);
  }

  onPotion(count = 1): boolean {
    return this.addProgress('potions', count);
  }

  onBossDefeated(count = 1): boolean {
    return this.addProgress('bosses', count);
  }

  onLevel(level: number): boolean {
    return this.setProgressAtLeast('level', level);
  }

  onTop5(reached: boolean): boolean {
    return reached ? this.setProgressAtLeast('top5', 1) : false;
  }

  onSurvive(dt: number): boolean {
    return this.addProgress('survive', dt);
  }

  onBoost(dt: number): boolean {
    return this.addProgress('boost', dt);
  }

  onDistance(distance: number): boolean {
    return this.addProgress('distance', distance);
  }

  /** Вызывается после роста прогресса: завершение и переход к следующему. */
  private checkCompletion(): boolean {
    const def = this.definition;
    if (this.progressValue < def.target) return false;
    this.completedCountValue++;
    this.completedSerialValue++;
    this.awardedCoinsValue += def.rewardCoins;
    this.awardedTrophiesValue += def.rewardTrophies;
    this.awardedXpValue += def.rewardXp;
    this.lastCompletedIdValue = def.id;
    this.lastRewardCoinsValue = def.rewardCoins;
    this.lastRewardTrophiesValue = def.rewardTrophies;
    this.lastRewardXpValue = def.rewardXp;
    this.indexValue = (this.indexValue + 1) % CONTRACTS.length;
    this.progressValue = 0;
    return true;
  }
}
