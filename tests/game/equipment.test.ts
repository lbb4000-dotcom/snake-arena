import { describe, expect, it } from 'vitest';
import {
  CHEST_PRICES,
  COMMON_CHEST_WEIGHTS,
  EQUIPMENT_ITEMS,
  EQUIPMENT_ITEM_COUNT,
  EQUIPMENT_RARITIES,
  EQUIPMENT_RARITY_COUNT,
  EQUIPMENT_SLOTS,
  EQUIPMENT_VARIANT_COUNT,
  EquipmentState,
  GOLDEN_CHEST_WEIGHTS,
  GOLDEN_LEGENDARY_POOL,
  GOLDEN_PITY_WEIGHTS,
  ITEM_LEVEL_MAX,
  ITEM_LEVEL_UP_COSTS,
  MERGE_COPIES_REQUIRED,
  RARITY_SCALES,
  RARITY_TITLES,
  SLOT_TITLES,
  CHEST_PITY_LIMIT,
  clampRarityIndex,
  equipmentItemById,
  equipmentKey,
  equipmentStatSummary,
  equipmentStats,
  hasLegendaryRelicInInventory,
  isLegendaryRelic,
  itemUpgradeCost,
  parseEquipmentKey,
  relicKey,
  resolveEquipment,
  rollChestItem,
  rollChestRarity,
  variantScale,
} from '../../src/game/equipment';
import { Rng } from '../../src/core/rng';
import type { EquipmentStats } from '../../src/game/equipment';

function loadout(slots: Record<string, string>) {
  const inventory: Record<string, number> = {};
  for (const key of Object.values(slots)) inventory[key] = 1;
  return resolveEquipment(inventory, slots);
}

describe('Каталог экипировки: 4 слота × 12 предметов × 4 редкости', () => {
  it('ровно 4 слота, 12 предметов и 48 вариантов', () => {
    expect(EQUIPMENT_SLOTS).toEqual(['weapon', 'armor', 'tail', 'core']);
    expect(EQUIPMENT_ITEM_COUNT).toBe(12);
    expect(EQUIPMENT_ITEMS).toHaveLength(12);
    expect(EQUIPMENT_RARITY_COUNT).toBe(4);
    expect(EQUIPMENT_RARITIES).toEqual(['common', 'rare', 'epic', 'legendary']);
    expect(EQUIPMENT_VARIANT_COUNT).toBe(48);
    expect(RARITY_TITLES).toEqual({
      common: 'Обычный',
      rare: 'Редкий',
      epic: 'Эпик',
      legendary: 'Легенда',
    });
    expect(SLOT_TITLES).toEqual({
      weapon: 'Оружие носа',
      armor: 'Броня корпуса',
      tail: 'Хвостовой реактор',
      core: 'Квантовое ядро',
    });
    for (let slot = 0; slot < 4; slot++) {
      const items = EQUIPMENT_ITEMS.filter((item) => item.slotIndex === slot);
      expect(items).toHaveLength(3);
      expect(items.every((item) => item.slot === EQUIPMENT_SLOTS[slot])).toBe(true);
    }
  });

  it('названия предметов и 4 легендарные реликвии соответствуют спецификации', () => {
    const byId = new Map(EQUIPMENT_ITEMS.map((item) => [item.id, item]));
    expect(byId.get('plasma-fangs')?.title).toBe('Плазменные Клыки');
    expect(byId.get('cryo-sting')?.title).toBe('Крио-Жало');
    expect(byId.get('quantum-blade')?.title).toBe('Квантовый Клинок Всевластия');
    expect(byId.get('carbon-scales')?.title).toBe('Карбон-Чешуя');
    expect(byId.get('ankylo-shell')?.title).toBe('Анкило-Панцирь');
    expect(byId.get('titan-aegis')?.title).toBe('Эгида Титана');
    expect(byId.get('raptor-overdrive')?.title).toBe('Форсаж Раптора');
    expect(byId.get('vortex-turbine')?.title).toBe('Вихрь-Турбина');
    expect(byId.get('supernova-reactor')?.title).toBe('Реактор «Сверхновая»');
    expect(byId.get('greed-core')?.title).toBe('Ядро Алчности');
    expect(byId.get('magnet-core')?.title).toBe('Ядро Магнита');
    expect(byId.get('metatron-heart')?.title).toBe('Сердце Метатрона');
    const relics = EQUIPMENT_ITEMS.filter((item) => item.relic);
    expect(relics.map((item) => item.id)).toEqual([
      'quantum-blade',
      'titan-aegis',
      'supernova-reactor',
      'metatron-heart',
    ]);
    expect(relics.every((item) => item.relicPath.length > 0)).toBe(true);
    expect(relics.find((item) => item.id === 'titan-aegis')?.relicPath).toContain('16★');
    expect(relics.find((item) => item.id === 'supernova-reactor')?.relicPath).toContain('1500');
    expect(relics.find((item) => item.id === 'quantum-blade')?.relicPath).toContain('Золотой сундук');
    expect(relics.find((item) => item.id === 'metatron-heart')?.relicPath).toContain('Золотой сундук');
    expect(isLegendaryRelic('titan-aegis', 3)).toBe(true);
    expect(isLegendaryRelic('titan-aegis', 2)).toBe(false);
    expect(isLegendaryRelic('plasma-fangs', 3)).toBe(false);
    expect(relicKey('titan-aegis')).toBe('titan-aegis:legendary:1');
  });

  it('все 48 вариантов имеют уникальные ключи, редкость и статистические ТТХ', () => {
    const keys = new Set<string>();
    let variants = 0;
    for (const item of EQUIPMENT_ITEMS) {
      for (let rarity = 0; rarity < 4; rarity++) {
        for (let level = 1; level <= 5; level++) {
          const key = equipmentKey(item.id, rarity, level);
          expect(key).not.toBe('');
          keys.add(key);
          const info = parseEquipmentKey(key);
          expect(info).not.toBeNull();
          expect(info?.itemId).toBe(item.id);
          expect(info?.rarityIndex).toBe(rarity);
          expect(info?.level).toBe(level);
          expect(info?.slot).toBe(item.slot);
          if (level === 1) variants++;
          const stats = equipmentStats(item.id, rarity, level);
          const values = Object.values(stats).filter((value) => value > 0);
          expect(values.length, `${key} без ТТХ`).toBeGreaterThan(0);
          expect(equipmentStatSummary(item.id, rarity, level).length).toBeGreaterThan(4);
        }
      }
    }
    expect(variants).toBe(48);
    expect(keys.size).toBe(48 * 5);
  });

  it('ТТХ и строки единиц точны для всех 48 вариантов (12 предметов × 4 редкости, Ур. 1)', () => {
    interface ExpectedSpec {
      readonly stats: Partial<Record<keyof EquipmentStats, number>>;
      readonly summary: string;
      readonly units: readonly string[];
    }
    const expectedFor = (itemId: string, rarity: number, scale: number): ExpectedSpec => {
      switch (itemId) {
        case 'plasma-fangs': {
          const fangsDamage = 18 * scale;
          const fangsRadius = 26 * scale;
          const fangsInterval = 0.5 / Math.sqrt(scale);
          return {
            stats: { fangsDamage, fangsRadius, fangsInterval },
            summary: `Урон ${fangsDamage.toFixed(0)} px · радиус ${fangsRadius.toFixed(0)} px · каждые ${fangsInterval.toFixed(2)} с`,
            units: ['Урон', 'px', 'радиус', 'каждые', ' с'],
          };
        }
        case 'cryo-sting': {
          const cryoRadius = 34 * scale;
          const cryoSlowDuration = 1.5 * scale;
          return {
            stats: { cryoRadius, cryoSlowDuration },
            summary: `Радиус ${cryoRadius.toFixed(0)} px · замедление ${cryoSlowDuration.toFixed(1)} с`,
            units: ['Радиус', 'px', 'замедление', ' с'],
          };
        }
        case 'quantum-blade': {
          const bladeLength = 52 * scale;
          const bladeRadius = 20 * scale;
          const eatGap = rarity === 3 ? 1 : 2;
          return {
            stats: { bladeLength, bladeRadius, eatGap },
            summary: `Клинок ${bladeLength.toFixed(0)} px · радиус ${bladeRadius.toFixed(0)} px · порог ${eatGap === 1 ? '+1 уровень' : '+2 уровня'}`,
            units: ['Клинок', 'px', 'радиус', 'порог', eatGap === 1 ? '+1 уровень' : '+2 уровня'],
          };
        }
        case 'carbon-scales': {
          const damageReduction = Math.min(0.6, 0.12 * scale);
          const protection = Math.min(0.5, 0.15 * scale);
          return {
            stats: { damageReduction, protection },
            summary: `−${Math.round(damageReduction * 100)}% подрезки · +${Math.round(protection * 100)}% защиты`,
            units: ['подрезки', '%', 'защиты', '%'],
          };
        }
        case 'ankylo-shell': {
          const autoShieldInterval = 18 / scale;
          return {
            stats: { autoShieldInterval },
            summary: `Авто-щит каждые ${autoShieldInterval.toFixed(1)} с`,
            units: ['Авто-щит', 'каждые', ' с'],
          };
        }
        case 'titan-aegis': {
          const extraLives = rarity === 3 ? 1 : 0;
          const shockwaveRadius = 260 * scale;
          const shockwavePush = 180 * scale;
          return {
            stats: { extraLives, shockwaveRadius, shockwavePush },
            summary: `Жизни +${extraLives} · волна ${shockwaveRadius.toFixed(0)} px · отброс ${shockwavePush.toFixed(0)} px`,
            units: ['Жизни', 'волна', 'px', 'отброс', 'px'],
          };
        }
        case 'raptor-overdrive': {
          const speedBonus = Math.min(0.15, 0.02 * scale);
          const boostSpeedBonus = Math.min(0.4, 0.08 * scale);
          const boostDrainReduction = Math.min(0.5, 0.06 * scale);
          return {
            stats: { speedBonus, boostSpeedBonus, boostDrainReduction },
            summary: `Скорость +${Math.round(speedBonus * 100)}% · буст +${Math.round(boostSpeedBonus * 100)}% · расход −${Math.round(boostDrainReduction * 100)}%`,
            units: ['Скорость', '%', 'буст', '%', 'расход', '%'],
          };
        }
        case 'vortex-turbine': {
          const vortexRadius = 110 * scale;
          const vortexPull = 320 * scale;
          const vortexDamage = 10 * scale;
          const vortexInterval = 0.8 / Math.sqrt(scale);
          return {
            stats: { vortexRadius, vortexPull, vortexDamage, vortexInterval },
            summary: `Радиус ${vortexRadius.toFixed(0)} px · тяга ${vortexPull.toFixed(0)} px/с · урон ${vortexDamage.toFixed(0)} px`,
            units: ['Радиус', 'px', 'тяга', 'px/с', 'урон'],
          };
        }
        case 'supernova-reactor': {
          const supernovaRadius = 44 * scale;
          const supernovaDamage = 22 * scale;
          return {
            stats: {
              supernovaInterval: 0.6,
              supernovaRadius,
              supernovaDamage,
              supernovaMineLife: 4,
            },
            summary: `Мины каждые 0.6 с · радиус ${supernovaRadius.toFixed(0)} px · урон ${supernovaDamage.toFixed(0)} px`,
            units: ['Мины', 'каждые', ' с', 'px', 'урон'],
          };
        }
        case 'greed-core': {
          const coinBonus = 0.1 * scale;
          return {
            stats: { coinBonus },
            summary: `Монеты +${Math.round(coinBonus * 100)}%`,
            units: ['Монеты', '%'],
          };
        }
        case 'magnet-core': {
          const magnetBonus = 120 * scale;
          const passiveRadius = 70 * scale;
          const passiveSpeed = 260 * scale;
          return {
            stats: { magnetBonus, passiveRadius, passiveSpeed },
            summary: `Магнит +${magnetBonus.toFixed(0)} px · пассивный ${passiveRadius.toFixed(0)} px`,
            units: ['Магнит', 'px', 'пассивный', 'px'],
          };
        }
        default: {
          const energyRegenBonus = 0.15 * scale;
          const chargeRateBonus = 0.15 * scale;
          const heartWaveRadius = 150 * scale;
          const heartWaveCooldown = 4 / Math.sqrt(scale);
          const heartWaveDamage = 16 * scale;
          return {
            stats: {
              energyRegenBonus,
              chargeRateBonus,
              heartWaveRadius,
              heartWaveCooldown,
              heartWaveDamage,
            },
            summary: `Зарядка +${Math.round(chargeRateBonus * 100)}% · волна ${heartWaveRadius.toFixed(0)} px · кулдаун ${heartWaveCooldown.toFixed(1)} с`,
            units: ['Зарядка', '%', 'волна', 'px', 'кулдаун', ' с'],
          };
        }
      }
    };

    let checked = 0;
    for (const item of EQUIPMENT_ITEMS) {
      for (let rarity = 0; rarity < EQUIPMENT_RARITY_COUNT; rarity++) {
        const scale = RARITY_SCALES[rarity] as number;
        const expected = expectedFor(item.id, rarity, scale);
        const actual = equipmentStats(item.id, rarity, 1);
        for (const field of Object.keys(actual) as (keyof EquipmentStats)[]) {
          const value = expected.stats[field];
          if (value === undefined) {
            expect(actual[field], `${item.id}:${rarity}:${field}`).toBe(field === 'eatGap' ? 2 : 0);
          } else {
            expect(actual[field], `${item.id}:${rarity}:${field}`).toBeCloseTo(value, 9);
          }
        }
        const summary = equipmentStatSummary(item.id, rarity, 1);
        expect(summary, `${item.id}:${rarity} summary`).toBe(expected.summary);
        for (const unit of expected.units) {
          expect(summary, `${item.id}:${rarity} unit ${unit}`).toContain(unit);
        }
        expect(summary).not.toMatch(/NaN|undefined|Infinity/);
        checked++;
      }
    }
    expect(checked).toBe(48);

    // Контрольные литеральные строки для всех 12 предметов (Обычный и Легенда Ур. 1).
    const literalCommon: Record<string, string> = {
      'plasma-fangs': 'Урон 18 px · радиус 26 px · каждые 0.50 с',
      'cryo-sting': 'Радиус 34 px · замедление 1.5 с',
      'quantum-blade': 'Клинок 52 px · радиус 20 px · порог +2 уровня',
      'carbon-scales': '−12% подрезки · +15% защиты',
      'ankylo-shell': 'Авто-щит каждые 18.0 с',
      'titan-aegis': 'Жизни +0 · волна 260 px · отброс 180 px',
      'raptor-overdrive': 'Скорость +2% · буст +8% · расход −6%',
      'vortex-turbine': 'Радиус 110 px · тяга 320 px/с · урон 10 px',
      'supernova-reactor': 'Мины каждые 0.6 с · радиус 44 px · урон 22 px',
      'greed-core': 'Монеты +10%',
      'magnet-core': 'Магнит +120 px · пассивный 70 px',
      'metatron-heart': 'Зарядка +15% · волна 150 px · кулдаун 4.0 с',
    };
    const literalLegendary: Record<string, string> = {
      'plasma-fangs': 'Урон 40 px · радиус 57 px · каждые 0.34 с',
      'cryo-sting': 'Радиус 75 px · замедление 3.3 с',
      'quantum-blade': 'Клинок 114 px · радиус 44 px · порог +1 уровень',
      'carbon-scales': '−26% подрезки · +33% защиты',
      'ankylo-shell': 'Авто-щит каждые 8.2 с',
      'titan-aegis': 'Жизни +1 · волна 572 px · отброс 396 px',
      'raptor-overdrive': 'Скорость +4% · буст +18% · расход −13%',
      'vortex-turbine': 'Радиус 242 px · тяга 704 px/с · урон 22 px',
      'supernova-reactor': 'Мины каждые 0.6 с · радиус 97 px · урон 48 px',
      'greed-core': 'Монеты +22%',
      'magnet-core': 'Магнит +264 px · пассивный 154 px',
      'metatron-heart': 'Зарядка +33% · волна 330 px · кулдаун 2.7 с',
    };
    for (const item of EQUIPMENT_ITEMS) {
      expect(equipmentStatSummary(item.id, 0, 1)).toBe(literalCommon[item.id]);
      expect(equipmentStatSummary(item.id, 3, 1)).toBe(literalLegendary[item.id]);
    }
  });

  it('ТТХ монотонны по редкости и уровню для всех предметов, кэпы и флаги Легенды соблюдены', () => {
    const upFields: Readonly<Record<string, readonly (keyof EquipmentStats)[]>> = {
      'plasma-fangs': ['fangsDamage', 'fangsRadius'],
      'cryo-sting': ['cryoRadius', 'cryoSlowDuration'],
      'quantum-blade': ['bladeLength', 'bladeRadius'],
      'carbon-scales': ['damageReduction', 'protection'],
      'titan-aegis': ['shockwaveRadius', 'shockwavePush'],
      'raptor-overdrive': ['speedBonus', 'boostSpeedBonus', 'boostDrainReduction'],
      'vortex-turbine': ['vortexRadius', 'vortexPull', 'vortexDamage'],
      'supernova-reactor': ['supernovaRadius', 'supernovaDamage'],
      'greed-core': ['coinBonus'],
      'magnet-core': ['magnetBonus', 'passiveRadius', 'passiveSpeed'],
      'metatron-heart': ['energyRegenBonus', 'chargeRateBonus', 'heartWaveRadius', 'heartWaveDamage'],
    };
    const downFields: Readonly<Record<string, readonly (keyof EquipmentStats)[]>> = {
      'plasma-fangs': ['fangsInterval'],
      'ankylo-shell': ['autoShieldInterval'],
      'vortex-turbine': ['vortexInterval'],
      'metatron-heart': ['heartWaveCooldown'],
    };
    for (const item of EQUIPMENT_ITEMS) {
      const ups = upFields[item.id] ?? [];
      const downs = downFields[item.id] ?? [];
      // Монотонность по редкости (Ур. 1): рост/падение и строгое улучшение 0→3.
      for (const field of ups) {
        for (let rarity = 0; rarity < 3; rarity++) {
          expect(
            equipmentStats(item.id, rarity + 1, 1)[field],
            `${item.id} ${field} rarity ${rarity}->${rarity + 1}`,
          ).toBeGreaterThanOrEqual(equipmentStats(item.id, rarity, 1)[field]);
        }
        expect(equipmentStats(item.id, 3, 1)[field]).toBeGreaterThan(
          equipmentStats(item.id, 0, 1)[field],
        );
      }
      for (const field of downs) {
        for (let rarity = 0; rarity < 3; rarity++) {
          expect(
            equipmentStats(item.id, rarity + 1, 1)[field],
            `${item.id} ${field} rarity ${rarity}->${rarity + 1}`,
          ).toBeLessThanOrEqual(equipmentStats(item.id, rarity, 1)[field]);
        }
        expect(equipmentStats(item.id, 3, 1)[field]).toBeLessThan(
          equipmentStats(item.id, 0, 1)[field],
        );
      }
      // Монотонность по уровню (Обычный 1→5; Легенда 1→5).
      for (const rarity of [0, 3]) {
        for (const field of ups) {
          for (let level = 1; level < 5; level++) {
            expect(
              equipmentStats(item.id, rarity, level + 1)[field],
              `${item.id} ${field} lvl ${level}->${level + 1}`,
            ).toBeGreaterThanOrEqual(equipmentStats(item.id, rarity, level)[field]);
          }
          expect(equipmentStats(item.id, rarity, 5)[field]).toBeGreaterThan(
            equipmentStats(item.id, rarity, 1)[field],
          );
        }
        for (const field of downs) {
          for (let level = 1; level < 5; level++) {
            expect(
              equipmentStats(item.id, rarity, level + 1)[field],
              `${item.id} ${field} lvl ${level}->${level + 1}`,
            ).toBeLessThanOrEqual(equipmentStats(item.id, rarity, level)[field]);
          }
          expect(equipmentStats(item.id, rarity, 5)[field]).toBeLessThan(
            equipmentStats(item.id, rarity, 1)[field],
          );
        }
      }
    }
    // Кэпы и константы.
    expect(equipmentStats('carbon-scales', 3, 5).damageReduction).toBeLessThanOrEqual(0.6);
    expect(equipmentStats('carbon-scales', 3, 5).protection).toBeLessThanOrEqual(0.5);
    expect(equipmentStats('raptor-overdrive', 3, 5).speedBonus).toBeLessThanOrEqual(0.15);
    expect(equipmentStats('raptor-overdrive', 3, 5).boostSpeedBonus).toBeLessThanOrEqual(0.4);
    expect(equipmentStats('raptor-overdrive', 3, 5).boostDrainReduction).toBeLessThanOrEqual(0.5);
    for (let rarity = 0; rarity < 4; rarity++) {
      expect(equipmentStats('supernova-reactor', rarity, 1).supernovaInterval).toBeCloseTo(0.6, 10);
      expect(equipmentStats('supernova-reactor', rarity, 1).supernovaMineLife).toBe(4);
      expect(equipmentStats('quantum-blade', rarity, 1).eatGap).toBe(rarity === 3 ? 1 : 2);
      expect(equipmentStats('titan-aegis', rarity, 1).extraLives).toBe(rarity === 3 ? 1 : 0);
    }
  });

  it('ТТХ растут с редкостью и уровнем; порог Клинка и Эгида зависят от Легенды', () => {
    expect(RARITY_SCALES).toEqual([1, 1.3, 1.7, 2.2]);
    expect(variantScale(0, 1)).toBeCloseTo(1, 10);
    expect(variantScale(3, 5)).toBeCloseTo(2.2 * 1.6, 10);
    const fangsCommon = equipmentStats('plasma-fangs', 0, 1);
    const fangsLegend = equipmentStats('plasma-fangs', 3, 5);
    expect(fangsLegend.fangsDamage).toBeGreaterThan(fangsCommon.fangsDamage);
    expect(fangsLegend.fangsRadius).toBeGreaterThan(fangsCommon.fangsRadius);
    expect(fangsLegend.fangsInterval).toBeLessThan(fangsCommon.fangsInterval);

    const bladeCommon = equipmentStats('quantum-blade', 0, 1);
    const bladeEpic = equipmentStats('quantum-blade', 2, 5);
    const bladeLegend = equipmentStats('quantum-blade', 3, 1);
    expect(bladeCommon.eatGap).toBe(2);
    expect(bladeEpic.eatGap).toBe(2);
    expect(bladeLegend.eatGap).toBe(1);
    expect(bladeLegend.bladeLength).toBeCloseTo(52 * 2.2, 6);
    expect(bladeLegend.bladeRadius).toBeCloseTo(20 * 2.2, 6);

    expect(equipmentStats('titan-aegis', 2, 5).extraLives).toBe(0);
    expect(equipmentStats('titan-aegis', 3, 1).extraLives).toBe(1);
    expect(equipmentStats('titan-aegis', 3, 1).shockwaveRadius).toBeGreaterThan(0);
    expect(equipmentStats('titan-aegis', 3, 1).shockwavePush).toBeGreaterThan(0);

    expect(equipmentStats('carbon-scales', 3, 5).damageReduction).toBeLessThanOrEqual(0.6);
    expect(equipmentStats('raptor-overdrive', 3, 5).boostSpeedBonus).toBeLessThanOrEqual(0.4);
    expect(equipmentStats('supernova-reactor', 3, 1).supernovaInterval).toBeCloseTo(0.6, 10);
    expect(equipmentStats('supernova-reactor', 3, 1).supernovaMineLife).toBe(4);
    expect(equipmentStats('metatron-heart', 3, 1).heartWaveCooldown).toBeCloseTo(4 / Math.sqrt(2.2), 6);
    expect(equipmentStats('greed-core', 0, 1).coinBonus).toBeCloseTo(0.1, 10);
    expect(equipmentStats('magnet-core', 0, 1).magnetBonus).toBeCloseTo(120, 6);

    expect(equipmentStats('unknown', 0, 1).fangsDamage).toBe(0);
    expect(equipmentStats('plasma-fangs', -3, 99).fangsDamage).toBe(equipmentStats('plasma-fangs', 0, 5).fangsDamage);
  });

  it('ключи: неверные форматы и старые v3-заготовки отклоняются', () => {
    expect(parseEquipmentKey('nose-plasma-fangs')).toBeNull();
    expect(parseEquipmentKey('plasma-fangs:common:01')).toBeNull();
    expect(parseEquipmentKey('plasma-fangs:common:6')).toBeNull();
    expect(parseEquipmentKey('plasma-fangs:mythic:1')).toBeNull();
    expect(parseEquipmentKey('')).toBeNull();
    expect(equipmentKey('plasma-fangs', 4, 1)).toBe('');
    expect(equipmentKey('plasma-fangs', 0, 0)).toBe('');
    expect(equipmentKey('nope', 0, 1)).toBe('');
    expect(clampRarityIndex(9)).toBe(3);
    expect(clampRarityIndex(-2)).toBe(0);
    expect(ITEM_LEVEL_UP_COSTS).toEqual([60, 120, 220, 360]);
    expect(itemUpgradeCost(1)).toBe(60);
    expect(itemUpgradeCost(4)).toBe(360);
    expect(itemUpgradeCost(5)).toBeNull();
    expect(MERGE_COPIES_REQUIRED).toBe(3);
    expect(ITEM_LEVEL_MAX).toBe(5);
  });

  it('hasLegendaryRelicInInventory: любая Легендарная версия реликвии любого уровня', () => {
    expect(hasLegendaryRelicInInventory({}, 'quantum-blade')).toBe(false);
    expect(hasLegendaryRelicInInventory({ 'quantum-blade:epic:5': 1 }, 'quantum-blade')).toBe(false);
    expect(hasLegendaryRelicInInventory({ 'quantum-blade:legendary:1': 1 }, 'quantum-blade')).toBe(true);
    expect(hasLegendaryRelicInInventory({ 'quantum-blade:legendary:2': 1 }, 'quantum-blade')).toBe(true);
    expect(hasLegendaryRelicInInventory({ 'quantum-blade:legendary:5': 2 }, 'quantum-blade')).toBe(true);
    expect(hasLegendaryRelicInInventory({ 'quantum-blade:legendary:2': 0 }, 'quantum-blade')).toBe(false);
    expect(hasLegendaryRelicInInventory({ 'quantum-blade:legendary:3': 1 }, 'metatron-heart')).toBe(false);
    // Не-реликвия не считается реликвией.
    expect(hasLegendaryRelicInInventory({ 'plasma-fangs:legendary:1': 1 }, 'plasma-fangs')).toBe(false);
    expect(hasLegendaryRelicInInventory({ 'titan-aegis:legendary:4': 1 }, 'titan-aegis')).toBe(true);
    expect(hasLegendaryRelicInInventory({ 'titan-aegis:legendary:4': 1 }, 'supernova-reactor')).toBe(false);
  });

  it('resolveEquipment: валидные ключи, слот и наличие в инвентаре; заготовки игнорируются', () => {
    const resolved = resolveEquipment(
      {
        'plasma-fangs:rare:2': 1,
        'titan-aegis:legendary:1': 1,
        'quantum-blade:epic:3': 0,
        nose: 2,
      },
      {
        weapon: 'plasma-fangs:rare:2',
        armor: 'titan-aegis:legendary:1',
        tail: 'quantum-blade:epic:3',
        core: 'plasma-fangs:rare:2',
      },
    );
    expect(resolved.weapon?.itemId).toBe('plasma-fangs');
    expect(resolved.weapon?.rarity).toBe('rare');
    expect(resolved.weapon?.level).toBe(2);
    expect(resolved.armor?.itemId).toBe('titan-aegis');
    expect(resolved.tail).toBeNull();
    expect(resolved.core).toBeNull();
    const legacy = resolveEquipment(
      { nose: 2, core: 1 },
      { nose: 'nose-plasma-fangs', core: 'core-greed' },
    );
    expect(legacy.weapon).toBeNull();
    expect(legacy.core).toBeNull();
    const wrongSlot = resolveEquipment(
      { 'plasma-fangs:common:1': 1 },
      { armor: 'plasma-fangs:common:1' },
    );
    expect(wrongSlot.armor).toBeNull();
  });

  it('EquipmentState применяет лоадаут, агрегирует ТТХ и сбрасывает транзиент', () => {
    const state = new EquipmentState();
    expect(state.activeCount).toBe(0);
    expect(state.eatGap).toBe(2);
    state.setLoadout(
      loadout({
        weapon: 'quantum-blade:legendary:1',
        armor: 'titan-aegis:legendary:1',
        tail: 'supernova-reactor:legendary:1',
        core: 'metatron-heart:legendary:1',
      }),
    );
    expect(state.activeCount).toBe(4);
    expect(state.eatGap).toBe(1);
    expect(state.extraLives).toBe(1);
    expect(state.bladePresent).toBe(true);
    expect(state.supernovaActive).toBe(true);
    expect(state.heartActive).toBe(true);
    expect(state.chargeRate).toBeCloseTo(1 + 0.15 * 2.2, 10);
    expect(state.energyRegenBonus).toBeCloseTo(0.15 * 2.2, 10);
    expect(state.hasLegendaryRelic('quantum-blade')).toBe(true);
    expect(state.hasLegendaryRelic('metatron-heart')).toBe(true);
    expect(state.spawnMine(10, 20, 4)).toBe(0);
    expect(state.mineCount).toBe(1);
    state.resetTransient();
    expect(state.mineCount).toBe(0);
    expect(state.activeCount).toBe(4);
    state.setLoadout(null);
    expect(state.activeCount).toBe(0);
    expect(state.eatGap).toBe(2);
    expect(state.extraLives).toBe(0);
    expect(state.chargeRate).toBe(1);
  });
});

describe('Сундуки: цены, веса и pity Золотого сундука', () => {
  it('цены и веса редкостей соответствуют спецификации', () => {
    expect(CHEST_PRICES).toEqual({ common: 120, golden: 320 });
    expect(COMMON_CHEST_WEIGHTS).toEqual({ common: 70, rare: 23, epic: 6, legendary: 1 });
    expect(GOLDEN_CHEST_WEIGHTS).toEqual({ common: 35, rare: 40, epic: 20, legendary: 5 });
    expect(GOLDEN_PITY_WEIGHTS).toEqual({ common: 0, rare: 0, epic: 80, legendary: 20 });
    expect(CHEST_PITY_LIMIT).toBe(4);
    expect(GOLDEN_LEGENDARY_POOL).toEqual(['quantum-blade', 'metatron-heart']);
  });

  it('обычный сундук не меняет pity; золотой копит 0..4 и 5-й гарантирует Эпик/Легенду', () => {
    const rng = new Rng(12345);
    let pity = 0;
    for (let i = 0; i < 20; i++) {
      const roll = rollChestRarity('common', pity, rng);
      expect(roll.guaranteed).toBe(false);
      expect(roll.nextPity).toBe(pity);
      expect(roll.rarityIndex).toBeGreaterThanOrEqual(0);
      expect(roll.rarityIndex).toBeLessThanOrEqual(3);
    }
    for (let open = 1; open <= 4; open++) {
      const roll = rollChestRarity('golden', pity, rng);
      expect(roll.guaranteed).toBe(false);
      expect(roll.nextPity).toBe(open);
      pity = roll.nextPity;
    }
    expect(pity).toBe(4);
    const fifth = rollChestRarity('golden', 4, rng);
    expect(fifth.guaranteed).toBe(true);
    expect(fifth.rarityIndex).toBeGreaterThanOrEqual(2);
    expect(fifth.nextPity).toBe(0);
  });

  it('гарантия на 5-м золотом срабатывает при любом сиде (только Эпик/Легенда)', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const roll = rollChestRarity('golden', 4, new Rng(seed));
      expect(roll.guaranteed).toBe(true);
      expect([2, 3]).toContain(roll.rarityIndex);
      expect(roll.nextPity).toBe(0);
    }
  });

  it('легендарный дроп сундука — только Клинок или Сердце; прочие редкости — среди 12 предметов', () => {
    const rng = new Rng(99);
    for (let i = 0; i < 40; i++) {
      const legendary = rollChestItem(3, rng);
      expect(['quantum-blade', 'metatron-heart']).toContain(legendary.id);
      const epic = rollChestItem(2, rng);
      expect(EQUIPMENT_ITEMS).toContain(epic);
      expect(epic.slotIndex).toBeGreaterThanOrEqual(0);
    }
    expect(equipmentItemById('metatron-heart')?.slot).toBe('core');
  });
});
