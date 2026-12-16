/**
 * Арсенал этапа 7В: 4 слота × 12 предметов × 4 редкости (48 вариантов).
 *
 * Модуль чистый: без DOM, таймеров и Math.random; случайность сундуков идёт
 * только через переданный `Rng`. Здесь описаны каталог, формулы ТТХ,
 * ключи инвентаря (`item:rarity:level`), слияние 3→1, прокачка 1–5,
 * сундуки и pity, а также `EquipmentState` — состояние эффектов в шаге World
 * (фиксированные массивы, без аллокаций в шаге).
 */
import type { Rng } from '../core/rng';

export type EquipmentSlot = 'weapon' | 'armor' | 'tail' | 'core';
export const EQUIPMENT_SLOTS: readonly EquipmentSlot[] = ['weapon', 'armor', 'tail', 'core'];
export const EQUIPMENT_SLOT_COUNT = 4;

export const SLOT_TITLES: Readonly<Record<EquipmentSlot, string>> = {
  weapon: 'Оружие носа',
  armor: 'Броня корпуса',
  tail: 'Хвостовой реактор',
  core: 'Квантовое ядро',
};

export type EquipmentRarity = 'common' | 'rare' | 'epic' | 'legendary';
export const EQUIPMENT_RARITIES: readonly EquipmentRarity[] = [
  'common',
  'rare',
  'epic',
  'legendary',
];
export const EQUIPMENT_RARITY_COUNT = 4;

export const RARITY_TITLES: Readonly<Record<EquipmentRarity, string>> = {
  common: 'Обычный',
  rare: 'Редкий',
  epic: 'Эпик',
  legendary: 'Легенда',
};

export const RARITY_COLORS: Readonly<Record<EquipmentRarity, string>> = {
  common: '#9fb4c9',
  rare: '#35d8ff',
  epic: '#b46cff',
  legendary: '#ffc83d',
};

/** Множители ТТХ по редкости: Обычный ×1.0, Редкий ×1.3, Эпик ×1.7, Легенда ×2.2. */
export const RARITY_SCALES: readonly number[] = [1, 1.3, 1.7, 2.2];

export const ITEM_LEVEL_MIN = 1;
export const ITEM_LEVEL_MAX = 5;
/** Прирост ТТХ за уровень предмета: +15% за ступень (Ур. 5 = ×1.60). */
export const ITEM_LEVEL_STEP = 0.15;
/** Цены прокачки: 1→2, 2→3, 3→4, 4→5. */
export const ITEM_LEVEL_UP_COSTS: readonly number[] = [60, 120, 220, 360];
export const MERGE_COPIES_REQUIRED = 3;

export type EquipmentItemId =
  | 'plasma-fangs'
  | 'cryo-sting'
  | 'quantum-blade'
  | 'carbon-scales'
  | 'ankylo-shell'
  | 'titan-aegis'
  | 'raptor-overdrive'
  | 'vortex-turbine'
  | 'supernova-reactor'
  | 'greed-core'
  | 'magnet-core'
  | 'metatron-heart';

export interface EquipmentItemDefinition {
  readonly id: EquipmentItemId;
  readonly index: number;
  readonly slot: EquipmentSlot;
  readonly slotIndex: number;
  readonly title: string;
  readonly description: string;
  readonly mechanic: string;
  readonly color: string;
  readonly symbol: string;
  /** true для 4 легендарных реликвий (Витрина Мечты). */
  readonly relic: boolean;
  /** Путь получения реликвии (для Витрины Мечты); '' у обычных предметов. */
  readonly relicPath: string;
}

export const EQUIPMENT_ITEM_COUNT = 12;
/** 12 предметов × 4 редкости = 48 вариантов. */
export const EQUIPMENT_VARIANT_COUNT = EQUIPMENT_ITEM_COUNT * EQUIPMENT_RARITY_COUNT;

export const EQUIPMENT_ITEMS: readonly EquipmentItemDefinition[] = [
  {
    id: 'plasma-fangs',
    index: 0,
    slot: 'weapon',
    slotIndex: 0,
    title: 'Плазменные Клыки',
    description: 'Плазменный удар головой по площади: подрезает и замедляет мелких врагов, сбивает снаряды и миньонов.',
    mechanic: 'Каждые 0.5/√масштаб с — урон длине ботов рядом с головой, замедление, сбивание снарядов и змеёнышей.',
    color: '#35d8ff',
    symbol: '⚔',
    relic: false,
    relicPath: '',
  },
  {
    id: 'cryo-sting',
    index: 1,
    slot: 'weapon',
    slotIndex: 0,
    title: 'Крио-Жало',
    description: 'Ледяная аура вокруг головы: попавшие в неё боты надолго замедляются.',
    mechanic: 'Боты в радиусе головы получают slowUntil = время + длительность замедления (×0.5 скорости).',
    color: '#7fe6ff',
    symbol: '❄',
    relic: false,
    relicPath: '',
  },
  {
    id: 'quantum-blade',
    index: 2,
    slot: 'weapon',
    slotIndex: 0,
    title: 'Квантовый Клинок Всевластия',
    description: 'Энергомеч перед головой при бусте рубит ледяные снаряды и миньонов. На Легенде снижает порог пожирания в лоб с +2 до +1 уровня.',
    mechanic: 'При бусте клинок рубит снаряды/миньонов; Легенда: player.level ≥ bot.level + 1 съедает врага.',
    color: '#ffc83d',
    symbol: '✦',
    relic: true,
    relicPath: 'Золотой сундук (легендарный пул: Клинок/Сердце; гарантия на 5-м золотом)',
  },
  {
    id: 'carbon-scales',
    index: 3,
    slot: 'armor',
    slotIndex: 1,
    title: 'Карбон-Чешуя',
    description: 'Углепластиковая броня снижает потерю хвоста при столкновениях и продлевает защитную неуязвимость.',
    mechanic: 'Подрезка хвоста ×(1 − снижение урона); неуязвимость щита/подрезки ×(1 + защита).',
    color: '#8aa4b8',
    symbol: '⬢',
    relic: false,
    relicPath: '',
  },
  {
    id: 'ankylo-shell',
    index: 4,
    slot: 'armor',
    slotIndex: 1,
    title: 'Анкило-Панцирь',
    description: 'Раз в N секунд автоматически восстанавливает энергетический щит, если его нет.',
    mechanic: 'Таймер 18/масштаб с → shieldCharges = 1 (только при отсутствии щита).',
    color: '#c9a45c',
    symbol: '⛨',
    relic: false,
    relicPath: '',
  },
  {
    id: 'titan-aegis',
    index: 5,
    slot: 'armor',
    slotIndex: 1,
    title: 'Эгида Титана',
    description: 'Легендарная реликвия: +1 жизнь в Кампании (3+1) и волна отбрасывания врагов при потере жизни или щита.',
    mechanic: 'extraLives = 1 на Легенде; при потере щита/жизни — волна: отбрасывает ботов, босса и миньонов в пределах арены.',
    color: '#ffc83d',
    symbol: '✹',
    relic: true,
    relicPath: 'Звёздный сундук 16★ (Кампания)',
  },
  {
    id: 'raptor-overdrive',
    index: 6,
    slot: 'tail',
    slotIndex: 2,
    title: 'Форсаж Раптора',
    description: 'Ускоряет змею и буст и снижает расход энергии буста.',
    mechanic: 'Базовая скорость ×(1 + бонус), скорость буста ×(1 + бонус буста), расход энергии ×(1 − снижение).',
    color: '#ff8a3d',
    symbol: '➤',
    relic: false,
    relicPath: '',
  },
  {
    id: 'vortex-turbine',
    index: 7,
    slot: 'tail',
    slotIndex: 2,
    title: 'Вихрь-Турбина',
    description: 'Хвостовой вихрь притягивает лут к хвосту и периодически ранит врагов и миньонов рядом с хвостом.',
    mechanic: 'Притяжение лута вокруг хвоста (радиус/скорость); каждые 0.8/√масштаб с — урон и замедление ботов у хвоста.',
    color: '#4fe0c0',
    symbol: '◎',
    relic: false,
    relicPath: '',
  },
  {
    id: 'supernova-reactor',
    index: 8,
    slot: 'tail',
    slotIndex: 2,
    title: 'Реактор «Сверхновая»',
    description: 'Легендарная реликвия: при бусте каждые ~0.6 с сбрасывает за хвостом мини-мины (пул ≤8, жизнь 4 с), наносящие урон миньонам, ботам и боссу.',
    mechanic: 'При бусте мини-мина за хвостом; взрыв с кулдауном 0.8 с, не чаще одного срабатывания за шаг; клэмп в арену.',
    color: '#ffc83d',
    symbol: '✸',
    relic: true,
    relicPath: 'Дорога Кубков: 1500 кубков (Легенда Арены)',
  },
  {
    id: 'greed-core',
    index: 9,
    slot: 'core',
    slotIndex: 3,
    title: 'Ядро Алчности',
    description: 'Увеличивает число монет: часть монет с лута дублируется, а дроп с убийств щедрее.',
    mechanic: 'Накопитель coinBonus: каждая монета добавляет долю к накопителю, при 1.0 — +1 монета; дроп монет ×(1 + бонус).',
    color: '#ffd24a',
    symbol: '◈',
    relic: false,
    relicPath: '',
  },
  {
    id: 'magnet-core',
    index: 10,
    slot: 'core',
    slotIndex: 3,
    title: 'Ядро Магнита',
    description: 'Увеличивает радиус зелья магнита и даёт слабый постоянный пассивный магнит вокруг головы.',
    mechanic: 'Активный магнит: +magnetBonus к радиусу; пассивно тянет лут в радиусе passiveRadius со скоростью passiveSpeed.',
    color: '#b46cff',
    symbol: '◎',
    relic: false,
    relicPath: '',
  },
  {
    id: 'metatron-heart',
    index: 11,
    slot: 'core',
    slotIndex: 3,
    title: 'Сердце Метатрона',
    description: 'Легендарная реликвия: ускоряет зарядку (регенерация энергии, шоковая аура, таймеры экипировки) и периодически выпускает ударную волну по врагам и снарядам.',
    mechanic: 'chargeRate = 1 + бонус; energyRegen ×(1 + бонус); волна с кулдауном 4/√масштаб с по ботам, миньонам, снарядам и броне босса.',
    color: '#ffc83d',
    symbol: '❂',
    relic: true,
    relicPath: 'Золотой сундук (легендарный пул: Клинок/Сердце; гарантия на 5-м золотом)',
  },
];

const ITEM_BY_ID: ReadonlyMap<string, EquipmentItemDefinition> = new Map(
  EQUIPMENT_ITEMS.map((item) => [item.id, item]),
);

export function equipmentItemById(id: string): EquipmentItemDefinition | null {
  return ITEM_BY_ID.get(id) ?? null;
}

export function equipmentItemAt(index: number): EquipmentItemDefinition | null {
  return EQUIPMENT_ITEMS[index] ?? null;
}

export function isEquipmentSlot(value: unknown): value is EquipmentSlot {
  return value === 'weapon' || value === 'armor' || value === 'tail' || value === 'core';
}

export function clampItemLevel(level: number): number {
  if (!Number.isFinite(level)) return ITEM_LEVEL_MIN;
  const rounded = Math.trunc(level);
  if (rounded < ITEM_LEVEL_MIN) return ITEM_LEVEL_MIN;
  if (rounded > ITEM_LEVEL_MAX) return ITEM_LEVEL_MAX;
  return rounded;
}

export function clampRarityIndex(index: number): number {
  if (!Number.isFinite(index)) return 0;
  const rounded = Math.trunc(index);
  if (rounded < 0) return 0;
  if (rounded >= EQUIPMENT_RARITY_COUNT) return EQUIPMENT_RARITY_COUNT - 1;
  return rounded;
}

/** Цена прокачки с уровня 1..4; null на максимуме (Ур. 5). */
export function itemUpgradeCost(level: number): number | null {
  const clamped = clampItemLevel(level);
  if (clamped >= ITEM_LEVEL_MAX) return null;
  return ITEM_LEVEL_UP_COSTS[clamped - 1] ?? null;
}

/** Множитель ТТХ варианта: редкость × уровень. */
export function variantScale(rarityIndex: number, level: number): number {
  const rarity = clampRarityIndex(rarityIndex);
  const lvl = clampItemLevel(level);
  return (RARITY_SCALES[rarity] as number) * (1 + ITEM_LEVEL_STEP * (lvl - 1));
}

/** Все числовые ТТХ варианта (нули для неотносящихся к предмету механик). */
export interface EquipmentStats {
  readonly fangsDamage: number;
  readonly fangsRadius: number;
  readonly fangsInterval: number;
  readonly cryoRadius: number;
  readonly cryoSlowDuration: number;
  readonly bladeLength: number;
  readonly bladeRadius: number;
  /** Порог разницы уровней для пожирания: 2 обычно и 1 у Легендарного Клинка. */
  readonly eatGap: number;
  readonly damageReduction: number;
  readonly protection: number;
  readonly autoShieldInterval: number;
  readonly extraLives: number;
  readonly shockwaveRadius: number;
  readonly shockwavePush: number;
  readonly speedBonus: number;
  readonly boostSpeedBonus: number;
  readonly boostDrainReduction: number;
  readonly vortexRadius: number;
  readonly vortexPull: number;
  readonly vortexDamage: number;
  readonly vortexInterval: number;
  readonly supernovaInterval: number;
  readonly supernovaRadius: number;
  readonly supernovaDamage: number;
  readonly supernovaMineLife: number;
  readonly coinBonus: number;
  readonly magnetBonus: number;
  readonly passiveRadius: number;
  readonly passiveSpeed: number;
  readonly energyRegenBonus: number;
  readonly chargeRateBonus: number;
  readonly heartWaveRadius: number;
  readonly heartWaveCooldown: number;
  readonly heartWaveDamage: number;
}

function emptyStats(): EquipmentStats {
  return {
    fangsDamage: 0,
    fangsRadius: 0,
    fangsInterval: 0,
    cryoRadius: 0,
    cryoSlowDuration: 0,
    bladeLength: 0,
    bladeRadius: 0,
    eatGap: 2,
    damageReduction: 0,
    protection: 0,
    autoShieldInterval: 0,
    extraLives: 0,
    shockwaveRadius: 0,
    shockwavePush: 0,
    speedBonus: 0,
    boostSpeedBonus: 0,
    boostDrainReduction: 0,
    vortexRadius: 0,
    vortexPull: 0,
    vortexDamage: 0,
    vortexInterval: 0,
    supernovaInterval: 0,
    supernovaRadius: 0,
    supernovaDamage: 0,
    supernovaMineLife: 0,
    coinBonus: 0,
    magnetBonus: 0,
    passiveRadius: 0,
    passiveSpeed: 0,
    energyRegenBonus: 0,
    chargeRateBonus: 0,
    heartWaveRadius: 0,
    heartWaveCooldown: 0,
    heartWaveDamage: 0,
  };
}

/**
 * ТТХ конкретного варианта. Формулы (scale = RARITY_SCALES[r] × (1 + 0.15×(ур−1))):
 *  - Плазменные Клыки: урон 18×scale px длины бота, радиус 26×scale, интервал 0.5/√scale с;
 *  - Крио-Жало: радиус 34×scale, замедление 1.5×scale с;
 *  - Квантовый Клинок: длина 52×scale, радиус 20×scale; eatGap = 1 только на Легенде;
 *  - Карбон-Чешуя: снижение подрезки min(0.6, 0.12×scale), защита min(0.5, 0.15×scale);
 *  - Анкило-Панцирь: авто-щит 18/scale с;
 *  - Эгида Титана: +1 жизнь только на Легенде, волна 260×scale px, отброс 180×scale px;
 *  - Форсаж Раптора: скорость min(0.15, 0.02×scale), буст min(0.4, 0.08×scale),
 *    снижение расхода min(0.5, 0.06×scale);
 *  - Вихрь-Турбина: радиус 110×scale, скорость притяжения 320×scale, урон 10×scale,
 *    интервал 0.8/√scale с;
 *  - Реактор «Сверхновая»: интервал 0.6 с, радиус 44×scale, урон 22×scale, жизнь мины 4 с;
 *  - Ядро Алчности: бонус монет 0.10×scale (доля);
 *  - Ядро Магнита: +120×scale к активному магниту, пассивный радиус 70×scale,
 *    скорость 260×scale;
 *  - Сердце Метатрона: реген энергии 0.15×scale, зарядка 0.15×scale (множитель 1+бонус),
 *    волна 150×scale px, кулдаун 4/√scale с, урон 16×scale px.
 */
export function equipmentStats(
  itemId: EquipmentItemId | string,
  rarityIndex: number,
  level: number,
): EquipmentStats {
  const item = equipmentItemById(itemId);
  if (item === null) return emptyStats();
  const rarity = clampRarityIndex(rarityIndex);
  const lvl = clampItemLevel(level);
  const scale = (RARITY_SCALES[rarity] as number) * (1 + ITEM_LEVEL_STEP * (lvl - 1));
  const stats = emptyStats();
  switch (item.id) {
    case 'plasma-fangs':
      return {
        ...stats,
        fangsDamage: 18 * scale,
        fangsRadius: 26 * scale,
        fangsInterval: 0.5 / Math.sqrt(scale),
      };
    case 'cryo-sting':
      return {
        ...stats,
        cryoRadius: 34 * scale,
        cryoSlowDuration: 1.5 * scale,
      };
    case 'quantum-blade':
      return {
        ...stats,
        bladeLength: 52 * scale,
        bladeRadius: 20 * scale,
        eatGap: rarity === 3 ? 1 : 2,
      };
    case 'carbon-scales':
      return {
        ...stats,
        damageReduction: Math.min(0.6, 0.12 * scale),
        protection: Math.min(0.5, 0.15 * scale),
      };
    case 'ankylo-shell':
      return { ...stats, autoShieldInterval: 18 / scale };
    case 'titan-aegis':
      return {
        ...stats,
        extraLives: rarity === 3 ? 1 : 0,
        shockwaveRadius: 260 * scale,
        shockwavePush: 180 * scale,
      };
    case 'raptor-overdrive':
      return {
        ...stats,
        speedBonus: Math.min(0.15, 0.02 * scale),
        boostSpeedBonus: Math.min(0.4, 0.08 * scale),
        boostDrainReduction: Math.min(0.5, 0.06 * scale),
      };
    case 'vortex-turbine':
      return {
        ...stats,
        vortexRadius: 110 * scale,
        vortexPull: 320 * scale,
        vortexDamage: 10 * scale,
        vortexInterval: 0.8 / Math.sqrt(scale),
      };
    case 'supernova-reactor':
      return {
        ...stats,
        supernovaInterval: SUPERNOVA_MINE_INTERVAL,
        supernovaRadius: 44 * scale,
        supernovaDamage: 22 * scale,
        supernovaMineLife: SUPERNOVA_MINE_LIFE,
      };
    case 'greed-core':
      return { ...stats, coinBonus: 0.1 * scale };
    case 'magnet-core':
      return {
        ...stats,
        magnetBonus: 120 * scale,
        passiveRadius: 70 * scale,
        passiveSpeed: 260 * scale,
      };
    case 'metatron-heart':
      return {
        ...stats,
        energyRegenBonus: 0.15 * scale,
        chargeRateBonus: 0.15 * scale,
        heartWaveRadius: 150 * scale,
        heartWaveCooldown: 4 / Math.sqrt(scale),
        heartWaveDamage: 16 * scale,
      };
  }
}

/** Короткая строка ключевых ТТХ для карточек гаража. */
export function equipmentStatSummary(
  itemId: EquipmentItemId | string,
  rarityIndex: number,
  level: number,
): string {
  const stats = equipmentStats(itemId, rarityIndex, level);
  const item = equipmentItemById(itemId);
  if (item === null) return '';
  const fmt = (value: number, digits = 1): string => value.toFixed(digits);
  switch (item.id) {
    case 'plasma-fangs':
      return `Урон ${fmt(stats.fangsDamage, 0)} px · радиус ${fmt(stats.fangsRadius, 0)} px · каждые ${fmt(stats.fangsInterval, 2)} с`;
    case 'cryo-sting':
      return `Радиус ${fmt(stats.cryoRadius, 0)} px · замедление ${fmt(stats.cryoSlowDuration, 1)} с`;
    case 'quantum-blade':
      return `Клинок ${fmt(stats.bladeLength, 0)} px · радиус ${fmt(stats.bladeRadius, 0)} px · порог ${stats.eatGap === 1 ? '+1 уровень' : '+2 уровня'}`;
    case 'carbon-scales':
      return `−${Math.round(stats.damageReduction * 100)}% подрезки · +${Math.round(stats.protection * 100)}% защиты`;
    case 'ankylo-shell':
      return `Авто-щит каждые ${fmt(stats.autoShieldInterval, 1)} с`;
    case 'titan-aegis':
      return `Жизни +${stats.extraLives} · волна ${fmt(stats.shockwaveRadius, 0)} px · отброс ${fmt(stats.shockwavePush, 0)} px`;
    case 'raptor-overdrive':
      return `Скорость +${Math.round(stats.speedBonus * 100)}% · буст +${Math.round(stats.boostSpeedBonus * 100)}% · расход −${Math.round(stats.boostDrainReduction * 100)}%`;
    case 'vortex-turbine':
      return `Радиус ${fmt(stats.vortexRadius, 0)} px · тяга ${fmt(stats.vortexPull, 0)} px/с · урон ${fmt(stats.vortexDamage, 0)} px`;
    case 'supernova-reactor':
      return `Мины каждые ${fmt(stats.supernovaInterval, 1)} с · радиус ${fmt(stats.supernovaRadius, 0)} px · урон ${fmt(stats.supernovaDamage, 0)} px`;
    case 'greed-core':
      return `Монеты +${Math.round(stats.coinBonus * 100)}%`;
    case 'magnet-core':
      return `Магнит +${fmt(stats.magnetBonus, 0)} px · пассивный ${fmt(stats.passiveRadius, 0)} px`;
    case 'metatron-heart':
      return `Зарядка +${Math.round(stats.chargeRateBonus * 100)}% · волна ${fmt(stats.heartWaveRadius, 0)} px · кулдаун ${fmt(stats.heartWaveCooldown, 1)} с`;
  }
}

/* --- Сундуки и pity --- */

export type ChestKind = 'common' | 'golden';
export const CHEST_KINDS: readonly ChestKind[] = ['common', 'golden'];
export const CHEST_PRICES: Readonly<Record<ChestKind, number>> = {
  common: 120,
  golden: 320,
};
export const CHEST_PITY_LIMIT = 4;
export const CHEST_PITY_GUARANTEE_EVERY = CHEST_PITY_LIMIT + 1;

export interface ChestRarityWeights {
  readonly common: number;
  readonly rare: number;
  readonly epic: number;
  readonly legendary: number;
}

/** Веса редкостей Обычного сундука (без pity). */
export const COMMON_CHEST_WEIGHTS: ChestRarityWeights = {
  common: 70,
  rare: 23,
  epic: 6,
  legendary: 1,
};
/** Веса редкостей Золотого сундука. */
export const GOLDEN_CHEST_WEIGHTS: ChestRarityWeights = {
  common: 35,
  rare: 40,
  epic: 20,
  legendary: 5,
};
/** Гарантированный 5-й Золотой сундук: только Эпик или Легенда. */
export const GOLDEN_PITY_WEIGHTS: ChestRarityWeights = {
  common: 0,
  rare: 0,
  epic: 80,
  legendary: 20,
};
/** Шанс дополнительно открыть спутника из сундука (если есть закрытые). */
export const CHEST_COMPANION_CHANCE: Readonly<Record<ChestKind, number>> = {
  common: 0.08,
  golden: 0.2,
};
/** Легендарный пул сундуков: Клинок и Сердце (Эгида — 16★, Сверхновая — 1500 кубков). */
export const GOLDEN_LEGENDARY_POOL: readonly EquipmentItemId[] = [
  'quantum-blade',
  'metatron-heart',
];

export interface ChestRarityRoll {
  readonly rarityIndex: number;
  readonly rarity: EquipmentRarity;
  readonly nextPity: number;
  readonly guaranteed: boolean;
}

function rollWeighted(weights: ChestRarityWeights, rng: Rng): number {
  const total =
    weights.common + weights.rare + weights.epic + weights.legendary;
  let roll = rng.next() * total;
  if (roll < weights.common) return 0;
  roll -= weights.common;
  if (roll < weights.rare) return 1;
  roll -= weights.rare;
  if (roll < weights.epic) return 2;
  return 3;
}

/**
 * Редкость из сундука с учётом pity:
 *  - golden: если chestPity ≥ 4 (5-й золотой) — гарантия Эпик/Легенда и
 *    счётчик сбрасывается в 0; иначе +1 к счётчику (0..4);
 *  - common: свои веса, счётчик не меняется.
 */
export function rollChestRarity(kind: ChestKind, pity: number, rng: Rng): ChestRarityRoll {
  const value = Number.isFinite(pity) ? Math.max(0, Math.min(CHEST_PITY_LIMIT, Math.trunc(pity))) : 0;
  if (kind === 'golden') {
    if (value >= CHEST_PITY_LIMIT) {
      const rarityIndex = rollWeighted(GOLDEN_PITY_WEIGHTS, rng);
      return {
        rarityIndex,
        rarity: EQUIPMENT_RARITIES[rarityIndex] as EquipmentRarity,
        nextPity: 0,
        guaranteed: true,
      };
    }
    const rarityIndex = rollWeighted(GOLDEN_CHEST_WEIGHTS, rng);
    return {
      rarityIndex,
      rarity: EQUIPMENT_RARITIES[rarityIndex] as EquipmentRarity,
      nextPity: Math.min(CHEST_PITY_LIMIT, value + 1),
      guaranteed: false,
    };
  }
  const rarityIndex = rollWeighted(COMMON_CHEST_WEIGHTS, rng);
  return {
    rarityIndex,
    rarity: EQUIPMENT_RARITIES[rarityIndex] as EquipmentRarity,
    nextPity: value,
    guaranteed: false,
  };
}

/** Случайный предмет для выпавшей редкости (Легенда — пул Клинок/Сердце). */
export function rollChestItem(rarityIndex: number, rng: Rng): EquipmentItemDefinition {
  const rarity = clampRarityIndex(rarityIndex);
  if (rarity === 3) {
    const id = GOLDEN_LEGENDARY_POOL[rng.int(0, GOLDEN_LEGENDARY_POOL.length - 1)] as EquipmentItemId;
    return equipmentItemById(id) as EquipmentItemDefinition;
  }
  return EQUIPMENT_ITEMS[rng.int(0, EQUIPMENT_ITEMS.length - 1)] as EquipmentItemDefinition;
}

/* --- Ключи инвентаря/экипировки: `item:rarity:level` --- */

export interface EquipmentKeyInfo {
  readonly key: string;
  readonly itemIndex: number;
  readonly itemId: EquipmentItemId;
  readonly item: EquipmentItemDefinition;
  readonly slot: EquipmentSlot;
  readonly slotIndex: number;
  readonly rarityIndex: number;
  readonly rarity: EquipmentRarity;
  readonly level: number;
}

/** Канонический ключ варианта; '' при некорректных id/редкости/уровне. */
export function equipmentKey(itemId: string, rarityIndex: number, level: number): string {
  const item = equipmentItemById(itemId);
  if (item === null) return '';
  if (!Number.isFinite(rarityIndex) || !Number.isFinite(level)) return '';
  const rarity = Math.trunc(rarityIndex);
  const lvl = Math.trunc(level);
  if (rarity < 0 || rarity >= EQUIPMENT_RARITY_COUNT) return '';
  if (lvl < ITEM_LEVEL_MIN || lvl > ITEM_LEVEL_MAX) return '';
  return `${item.id}:${EQUIPMENT_RARITIES[rarity] as EquipmentRarity}:${lvl}`;
}

/** Разбор ключа `item:rarity:level`; null для чужих/старых ключей. */
export function parseEquipmentKey(key: string): EquipmentKeyInfo | null {
  if (typeof key !== 'string') return null;
  const parts = key.split(':');
  if (parts.length !== 3) return null;
  const id = parts[0] as string;
  const rarityName = parts[1] as string;
  const levelText = parts[2] as string;
  const item = equipmentItemById(id);
  if (item === null) return null;
  const rarityIndex = EQUIPMENT_RARITIES.indexOf(rarityName as EquipmentRarity);
  if (rarityIndex < 0) return null;
  if (!/^[1-5]$/.test(levelText)) return null;
  const level = Number.parseInt(levelText, 10);
  const canonical = equipmentKey(id, rarityIndex, level);
  if (canonical !== key) return null;
  return {
    key: canonical,
    itemIndex: item.index,
    itemId: item.id,
    item,
    slot: item.slot,
    slotIndex: item.slotIndex,
    rarityIndex,
    rarity: EQUIPMENT_RARITIES[rarityIndex] as EquipmentRarity,
    level,
  };
}

/** true для Легендарной версии 4 реликвий (Витрина Мечты). */
export function isLegendaryRelic(itemId: string, rarityIndex: number): boolean {
  const item = equipmentItemById(itemId);
  return item !== null && item.relic && clampRarityIndex(rarityIndex) === 3;
}

/** Ключ легендарной реликвии (например, `titan-aegis:legendary:1`). */
export function relicKey(itemId: EquipmentItemId): string {
  return equipmentKey(itemId, 3, 1);
}

/**
 * true, если в инвентаре есть Легендарная версия реликвии любого уровня
 * (`itemId:legendary:1..5`): Витрина Мечты считает реликвию полученной и после
 * прокачки/слияния Легенды.
 */
export function hasLegendaryRelicInInventory(
  inventoryItems: Readonly<Record<string, number>>,
  itemId: string,
): boolean {
  const item = equipmentItemById(itemId);
  if (item === null || !item.relic) return false;
  const keys = Object.keys(inventoryItems);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i] as string;
    const info = parseEquipmentKey(key);
    if (info === null) continue;
    if (info.itemId !== itemId) continue;
    if (info.rarityIndex !== 3) continue;
    const count = inventoryItems[key];
    if (count === undefined || !Number.isFinite(count) || count <= 0) continue;
    return true;
  }
  return false;
}

export interface EquipmentLoadout {
  weapon: EquipmentKeyInfo | null;
  armor: EquipmentKeyInfo | null;
  tail: EquipmentKeyInfo | null;
  core: EquipmentKeyInfo | null;
}

export function createEmptyLoadout(): EquipmentLoadout {
  return { weapon: null, armor: null, tail: null, core: null };
}

/**
 * Собирает экипировку из сохранения: слот валиден, если ключ канонический,
 * предмет относится к этому слоту и лежит в инвентаре (количество > 0).
 * Старые v3-заготовки с произвольными ключами игнорируются.
 */
export function resolveEquipment(
  inventoryItems: Readonly<Record<string, number>>,
  equippedSlots: Readonly<Record<string, string>>,
): EquipmentLoadout {
  const loadout = createEmptyLoadout();
  for (let i = 0; i < EQUIPMENT_SLOTS.length; i++) {
    const slot = EQUIPMENT_SLOTS[i] as EquipmentSlot;
    const raw = equippedSlots[slot];
    if (typeof raw !== 'string') continue;
    const info = parseEquipmentKey(raw);
    if (info === null || info.slot !== slot) continue;
    const count = inventoryItems[info.key];
    if (count === undefined || !Number.isFinite(count) || count <= 0) continue;
    loadout[slot] = info;
  }
  return loadout;
}

/* --- Константы механик --- */

export const SUPERNOVA_MINE_POOL = 8;
export const SUPERNOVA_MINE_INTERVAL = 0.6;
export const SUPERNOVA_MINE_LIFE = 4;
export const SUPERNOVA_MINE_COOLDOWN = 0.8;
export const FANGS_SLOW_DURATION = 0.8;
export const VORTEX_SLOW_DURATION = 0.8;
export const HEART_WAVE_SLOW_DURATION = 1;
export const EQUIPMENT_SHIELD_FLASH = 0.6;
export const SHOCKWAVE_FLASH_DURATION = 0.45;
/** Минимальная длина бота, до которой укорачивают урон экипировки. */
export const EQUIPMENT_MIN_BOT_LENGTH = 120;

/* --- Состояние экипировки в шаге World (zero-GC) --- */

export interface EquipmentVisualState {
  activeCount: number;
  weaponIcon: number;
  armorIcon: number;
  tailIcon: number;
  coreIcon: number;
  bladeActive: boolean;
  bladeLength: number;
  bladeRadius: number;
  autoShieldFlash: number;
  shockwaveSerial: number;
  shockwaveTimer: number;
  shockwaveDuration: number;
  shockwaveX: number;
  shockwaveY: number;
  shockwaveRadius: number;
  mineCount: number;
  mineRadius: number;
  readonly mineX: Float32Array;
  readonly mineY: Float32Array;
  readonly mineLife: Float32Array;
  readonly mineMaxLife: Float32Array;
}

export function createEquipmentVisualState(): EquipmentVisualState {
  return {
    activeCount: 0,
    weaponIcon: -1,
    armorIcon: -1,
    tailIcon: -1,
    coreIcon: -1,
    bladeActive: false,
    bladeLength: 0,
    bladeRadius: 0,
    autoShieldFlash: 0,
    shockwaveSerial: 0,
    shockwaveTimer: 0,
    shockwaveDuration: SHOCKWAVE_FLASH_DURATION,
    shockwaveX: 0,
    shockwaveY: 0,
    shockwaveRadius: 0,
    mineCount: 0,
    mineRadius: 0,
    mineX: new Float32Array(SUPERNOVA_MINE_POOL),
    mineY: new Float32Array(SUPERNOVA_MINE_POOL),
    mineLife: new Float32Array(SUPERNOVA_MINE_POOL),
    mineMaxLife: new Float32Array(SUPERNOVA_MINE_POOL),
  };
}

/**
 * Рантайм-состояние экипировки игрока: по одному предмету на слот,
 * агрегированные ТТХ, таймеры механик и пул мини-мин «Сверхновой».
 */
export class EquipmentState {
  readonly has = new Uint8Array(EQUIPMENT_SLOT_COUNT);
  readonly itemIndex = new Int8Array(EQUIPMENT_SLOT_COUNT);
  readonly rarityIndex = new Int8Array(EQUIPMENT_SLOT_COUNT);
  readonly level = new Int8Array(EQUIPMENT_SLOT_COUNT);
  readonly slotStats: (EquipmentStats | null)[] = [null, null, null, null];

  fangsActive = false;
  fangsDamage = 0;
  fangsRadius = 0;
  fangsInterval = 0;
  fangsTimer = 0;

  cryoActive = false;
  cryoRadius = 0;
  cryoSlowDuration = 0;

  bladePresent = false;
  bladeLength = 0;
  bladeRadius = 0;
  bladeActive = false;
  eatGap = 2;

  carbonActive = false;
  damageReduction = 0;
  protection = 0;

  ankyloActive = false;
  autoShieldInterval = 0;
  autoShieldTimer = 0;
  autoShieldFlash = 0;

  aegisActive = false;
  extraLives = 0;
  shockwaveRadius = 0;
  shockwavePush = 0;
  shockwaveVisualRadius = 0;
  shockwaveTimer = 0;
  shockwaveSerial = 0;
  shockwaveX = 0;
  shockwaveY = 0;

  raptorActive = false;
  speedBonus = 0;
  boostSpeedBonus = 0;
  boostDrainReduction = 0;

  vortexActive = false;
  vortexRadius = 0;
  vortexPull = 0;
  vortexDamage = 0;
  vortexInterval = 0;
  vortexTimer = 0;

  supernovaActive = false;
  supernovaInterval = 0;
  supernovaRadius = 0;
  supernovaDamage = 0;
  supernovaMineLife = 0;
  supernovaTimer = 0;

  greedActive = false;
  coinBonus = 0;
  coinAccumulator = 0;

  magnetActive = false;
  magnetBonus = 0;
  passiveRadius = 0;
  passiveSpeed = 0;

  heartActive = false;
  energyRegenBonus = 0;
  chargeRateBonus = 0;
  chargeRate = 1;
  heartWaveRadius = 0;
  heartWaveCooldown = 0;
  heartWaveDamage = 0;
  heartTimer = 0;

  activeCount = 0;

  readonly mineActive = new Uint8Array(SUPERNOVA_MINE_POOL);
  readonly mineX = new Float32Array(SUPERNOVA_MINE_POOL);
  readonly mineY = new Float32Array(SUPERNOVA_MINE_POOL);
  readonly mineLife = new Float32Array(SUPERNOVA_MINE_POOL);
  readonly mineCooldown = new Float32Array(SUPERNOVA_MINE_POOL);
  /** Курсор кругового поиска слота мины (входит в World.stateHash). */
  mineCursor = 0;

  constructor() {
    for (let i = 0; i < EQUIPMENT_SLOT_COUNT; i++) {
      this.itemIndex[i] = -1;
      this.rarityIndex[i] = -1;
      this.level[i] = 0;
    }
  }

  get mineCount(): number {
    let count = 0;
    for (let i = 0; i < SUPERNOVA_MINE_POOL; i++) if (this.mineActive[i] === 1) count++;
    return count;
  }

  /** Применяет загрузку (или пустую): пересчитывает все агрегаты и чистит таймеры. */
  setLoadout(loadout: EquipmentLoadout | null): void {
    this.resetDerived();
    this.resetTransient();
    for (let i = 0; i < EQUIPMENT_SLOT_COUNT; i++) {
      this.has[i] = 0;
      this.itemIndex[i] = -1;
      this.rarityIndex[i] = -1;
      this.level[i] = 0;
      this.slotStats[i] = null;
    }
    if (loadout === null) return;
    for (let i = 0; i < EQUIPMENT_SLOTS.length; i++) {
      const slot = EQUIPMENT_SLOTS[i] as EquipmentSlot;
      const info = loadout[slot];
      if (info === null || info === undefined) continue;
      if (info.slot !== slot) continue;
      const slotIndex = info.slotIndex;
      const rarity = clampRarityIndex(info.rarityIndex);
      const lvl = clampItemLevel(info.level);
      const stats = equipmentStats(info.itemId, rarity, lvl);
      this.has[slotIndex] = 1;
      this.itemIndex[slotIndex] = info.itemIndex;
      this.rarityIndex[slotIndex] = rarity;
      this.level[slotIndex] = lvl;
      this.slotStats[slotIndex] = stats;
      this.applyStats(stats, info.itemId, rarity);
    }
  }

  /** Сброс таймеров/мини-мин (новый забег/уровень), ТТХ сохраняются. */
  resetTransient(): void {
    this.fangsTimer = 0;
    this.autoShieldTimer = 0;
    this.autoShieldFlash = 0;
    this.supernovaTimer = 0;
    this.heartTimer = 0;
    this.vortexTimer = 0;
    this.coinAccumulator = 0;
    this.shockwaveTimer = 0;
    this.bladeActive = false;
    this.clearMines();
  }

  clearMines(): void {
    for (let i = 0; i < SUPERNOVA_MINE_POOL; i++) {
      this.mineActive[i] = 0;
      this.mineX[i] = 0;
      this.mineY[i] = 0;
      this.mineLife[i] = 0;
      this.mineCooldown[i] = 0;
    }
    this.mineCursor = 0;
  }

  spawnMine(x: number, y: number, life: number): number {
    for (let attempt = 0; attempt < SUPERNOVA_MINE_POOL; attempt++) {
      const index = (this.mineCursor + attempt) % SUPERNOVA_MINE_POOL;
      if (this.mineActive[index] === 1) continue;
      this.mineActive[index] = 1;
      this.mineX[index] = x;
      this.mineY[index] = y;
      this.mineLife[index] = life;
      this.mineCooldown[index] = 0;
      this.mineCursor = (index + 1) % SUPERNOVA_MINE_POOL;
      return index;
    }
    return -1;
  }

  releaseMine(index: number): void {
    if (index < 0 || index >= SUPERNOVA_MINE_POOL) return;
    this.mineActive[index] = 0;
    this.mineLife[index] = 0;
    this.mineCooldown[index] = 0;
  }

  /** true, если надет Легендарный Квантовый Клинок (порог пожирания +1). */
  hasLegendaryRelic(itemId: EquipmentItemId): boolean {
    const item = equipmentItemById(itemId);
    if (item === null) return false;
    const idx = item.slotIndex;
    return (
      this.has[idx] === 1 &&
      this.itemIndex[idx] === item.index &&
      this.rarityIndex[idx] === 3
    );
  }

  private resetDerived(): void {
    this.fangsActive = false;
    this.fangsDamage = 0;
    this.fangsRadius = 0;
    this.fangsInterval = 0;
    this.cryoActive = false;
    this.cryoRadius = 0;
    this.cryoSlowDuration = 0;
    this.bladePresent = false;
    this.bladeLength = 0;
    this.bladeRadius = 0;
    this.bladeActive = false;
    this.eatGap = 2;
    this.carbonActive = false;
    this.damageReduction = 0;
    this.protection = 0;
    this.ankyloActive = false;
    this.autoShieldInterval = 0;
    this.aegisActive = false;
    this.extraLives = 0;
    this.shockwaveRadius = 0;
    this.shockwavePush = 0;
    this.raptorActive = false;
    this.speedBonus = 0;
    this.boostSpeedBonus = 0;
    this.boostDrainReduction = 0;
    this.vortexActive = false;
    this.vortexRadius = 0;
    this.vortexPull = 0;
    this.vortexDamage = 0;
    this.vortexInterval = 0;
    this.supernovaActive = false;
    this.supernovaInterval = 0;
    this.supernovaRadius = 0;
    this.supernovaDamage = 0;
    this.supernovaMineLife = 0;
    this.greedActive = false;
    this.coinBonus = 0;
    this.magnetActive = false;
    this.magnetBonus = 0;
    this.passiveRadius = 0;
    this.passiveSpeed = 0;
    this.heartActive = false;
    this.energyRegenBonus = 0;
    this.chargeRateBonus = 0;
    this.chargeRate = 1;
    this.heartWaveRadius = 0;
    this.heartWaveCooldown = 0;
    this.heartWaveDamage = 0;
    this.activeCount = 0;
  }

  private applyStats(stats: EquipmentStats, itemId: EquipmentItemId, rarity: number): void {
    this.activeCount++;
    switch (itemId) {
      case 'plasma-fangs':
        this.fangsActive = true;
        this.fangsDamage += stats.fangsDamage;
        this.fangsRadius += stats.fangsRadius;
        this.fangsInterval = stats.fangsInterval;
        break;
      case 'cryo-sting':
        this.cryoActive = true;
        this.cryoRadius += stats.cryoRadius;
        this.cryoSlowDuration += stats.cryoSlowDuration;
        break;
      case 'quantum-blade':
        this.bladePresent = true;
        this.bladeLength = stats.bladeLength;
        this.bladeRadius = stats.bladeRadius;
        if (rarity === 3) this.eatGap = 1;
        break;
      case 'carbon-scales':
        this.carbonActive = true;
        this.damageReduction = Math.min(0.6, this.damageReduction + stats.damageReduction);
        this.protection = Math.min(0.5, this.protection + stats.protection);
        break;
      case 'ankylo-shell':
        this.ankyloActive = true;
        this.autoShieldInterval = stats.autoShieldInterval;
        break;
      case 'titan-aegis':
        this.aegisActive = true;
        if (rarity === 3) this.extraLives = 1;
        this.shockwaveRadius = stats.shockwaveRadius;
        this.shockwavePush = stats.shockwavePush;
        break;
      case 'raptor-overdrive':
        this.raptorActive = true;
        this.speedBonus = Math.min(0.15, this.speedBonus + stats.speedBonus);
        this.boostSpeedBonus = Math.min(0.4, this.boostSpeedBonus + stats.boostSpeedBonus);
        this.boostDrainReduction = Math.min(0.5, this.boostDrainReduction + stats.boostDrainReduction);
        break;
      case 'vortex-turbine':
        this.vortexActive = true;
        this.vortexRadius += stats.vortexRadius;
        this.vortexPull += stats.vortexPull;
        this.vortexDamage += stats.vortexDamage;
        this.vortexInterval = stats.vortexInterval;
        break;
      case 'supernova-reactor':
        this.supernovaActive = true;
        this.supernovaInterval = stats.supernovaInterval;
        this.supernovaRadius = stats.supernovaRadius;
        this.supernovaDamage = stats.supernovaDamage;
        this.supernovaMineLife = stats.supernovaMineLife;
        break;
      case 'greed-core':
        this.greedActive = true;
        this.coinBonus = stats.coinBonus;
        break;
      case 'magnet-core':
        this.magnetActive = true;
        this.magnetBonus = stats.magnetBonus;
        this.passiveRadius = stats.passiveRadius;
        this.passiveSpeed = stats.passiveSpeed;
        break;
      case 'metatron-heart':
        this.heartActive = true;
        this.energyRegenBonus = stats.energyRegenBonus;
        this.chargeRateBonus = stats.chargeRateBonus;
        this.chargeRate = 1 + stats.chargeRateBonus;
        this.heartWaveRadius = stats.heartWaveRadius;
        this.heartWaveCooldown = stats.heartWaveCooldown;
        this.heartWaveDamage = stats.heartWaveDamage;
        break;
    }
  }
}
