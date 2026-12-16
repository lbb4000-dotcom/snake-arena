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
  CHEST_PITY_LIMIT,
  clampRarityIndex,
  equipmentItemById,
  equipmentKey,
  equipmentStatSummary,
  equipmentStats,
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
