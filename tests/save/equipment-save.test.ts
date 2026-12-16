import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import {
  canMergeItems,
  claimStarChest,
  claimTrophyReward,
  cloneSave,
  createDefaultSave,
  equipItem,
  equipmentLoadoutFromSave,
  equippedSlotCount,
  itemLevelUpPrice,
  mergeItems,
  openChestToken,
  parseSave,
  serializeSave,
  unequipSlot,
  upgradeItem,
  buyChest,
} from '../../src/save';
import type { SaveData } from '../../src/save';
import { SLOT_TITLES, equipmentItemById, equipmentKey } from '../../src/game/equipment';

function withInventory(
  items: Record<string, number>,
  slots: Record<string, string> = {},
  coins = 0,
): SaveData {
  const base = createDefaultSave();
  return {
    ...base,
    coins,
    inventory: { items },
    equipped: { slots },
  };
}

describe('Инвентарь и экипировка 7В: чистые операции сохранения', () => {
  it('equipItem надевает предмет своего слота только при наличии в инвентаре', () => {
    const data = withInventory(
      { 'plasma-fangs:rare:2': 1, 'titan-aegis:legendary:1': 1 },
      {},
    );
    const before = JSON.stringify(data);
    expect(equipItem(data, 'plasma-fangs:rare:2')).not.toBeNull();
    const next = equipItem(data, 'plasma-fangs:rare:2');
    if (next === null) return;
    expect(next.equipped.slots.weapon).toBe('plasma-fangs:rare:2');
    expect(next.inventory.items['plasma-fangs:rare:2']).toBe(1);
    expect(JSON.stringify(data)).toBe(before);
    expect(equipItem(data, 'quantum-blade:legendary:1')).toBeNull();
    expect(equipItem(data, 'nose-plasma-fangs')).toBeNull();
    const armor = equipItem(next, 'titan-aegis:legendary:1');
    expect(armor?.equipped.slots.armor).toBe('titan-aegis:legendary:1');
    expect(armor?.equipped.slots.weapon).toBe('plasma-fangs:rare:2');
    expect(equippedSlotCount(armor as SaveData)).toBe(2);
    const loadout = equipmentLoadoutFromSave(armor as SaveData);
    expect(loadout.weapon?.itemId).toBe('plasma-fangs');
    expect(loadout.armor?.itemId).toBe('titan-aegis');
    expect(loadout.tail).toBeNull();
    const removed = unequipSlot(armor as SaveData, 'weapon');
    expect(removed?.equipped.slots.weapon).toBeUndefined();
    expect(removed?.equipped.slots.armor).toBe('titan-aegis:legendary:1');
    expect(unequipSlot(removed as SaveData, 'weapon')).toBeNull();
  });

  it('прокачка 1–5: списывает монеты, переносит копию, обновляет equipped, на максимуме отказ', () => {
    const key1 = 'carbon-scales:common:1';
    let save = withInventory({ [key1]: 2 }, { armor: key1 }, 500);
    expect(itemLevelUpPrice(key1)).toBe(60);
    const before = JSON.stringify(save);
    const upgraded = upgradeItem(save, key1);
    expect(upgraded).not.toBeNull();
    if (upgraded === null) return;
    expect(JSON.stringify(save)).toBe(before);
    expect(upgraded.coins).toBe(440);
    expect(upgraded.inventory.items[key1]).toBe(1);
    expect(upgraded.inventory.items['carbon-scales:common:2']).toBe(1);
    expect(upgraded.equipped.slots.armor).toBe('carbon-scales:common:2');

    save = upgraded;
    const key2 = 'carbon-scales:common:2';
    const second = upgradeItem(save, key2);
    expect(second?.coins).toBe(440 - 120);
    expect(second?.inventory.items[key1]).toBe(1);
    expect(second?.inventory.items['carbon-scales:common:3']).toBe(1);
    expect(second?.equipped.slots.armor).toBe('carbon-scales:common:3');

    // Нехватка монет и максимум.
    const poor = withInventory({ 'greed-core:epic:4': 1 }, { core: 'greed-core:epic:4' }, 10);
    expect(upgradeItem(poor, 'greed-core:epic:4')).toBeNull();
    const maxed = withInventory({ 'greed-core:epic:5': 1 }, {}, 9999);
    expect(itemLevelUpPrice('greed-core:epic:5')).toBeNull();
    expect(upgradeItem(maxed, 'greed-core:epic:5')).toBeNull();
    expect(upgradeItem(save, 'nope')).toBeNull();
  });

  it('слияние 3→1: повышает редкость, сохраняет уровень, обновляет equipped, не трогает Легенду', () => {
    const key = 'plasma-fangs:common:2';
    const save = withInventory({ [key]: 4 }, { weapon: key }, 0);
    const before = JSON.stringify(save);
    expect(canMergeItems(save, key)).toBe(true);
    expect(canMergeItems(save, 'plasma-fangs:common:5')).toBe(false);
    const merged = mergeItems(save, key);
    expect(merged).not.toBeNull();
    if (merged === null) return;
    expect(JSON.stringify(save)).toBe(before);
    expect(merged.inventory.items[key]).toBe(1);
    expect(merged.inventory.items['plasma-fangs:rare:2']).toBe(1);
    expect(merged.equipped.slots.weapon).toBe('plasma-fangs:rare:2');
    expect(merged.coins).toBe(0);

    // Ровно 3 копии: ключ исчезает, слот переезжает.
    const exact = withInventory({ [key]: 3 }, { weapon: key });
    const exactMerged = mergeItems(exact, key);
    expect(exactMerged?.inventory.items[key]).toBeUndefined();
    expect(exactMerged?.inventory.items['plasma-fangs:rare:2']).toBe(1);
    expect(exactMerged?.equipped.slots.weapon).toBe('plasma-fangs:rare:2');

    // Меньше 3 — отказ; Легенда не сливается; вход не изменён.
    const two = withInventory({ [key]: 2 }, {});
    expect(mergeItems(two, key)).toBeNull();
    const legendary = withInventory({ 'quantum-blade:legendary:1': 3 }, { weapon: 'quantum-blade:legendary:1' });
    expect(canMergeItems(legendary, 'quantum-blade:legendary:1')).toBe(false);
    expect(mergeItems(legendary, 'quantum-blade:legendary:1')).toBeNull();
    expect(legendary.inventory.items['quantum-blade:legendary:1']).toBe(3);

    // Слияние нескольких ступеней и накопление копий одного результата.
    const chainKey = 'greed-core:common:1';
    let chain = withInventory({ [chainKey]: 3 }, {});
    chain = mergeItems(chain, chainKey) as SaveData;
    expect(chain.inventory.items['greed-core:rare:1']).toBe(1);
    chain = {
      ...chain,
      inventory: { items: { ...chain.inventory.items, 'greed-core:rare:1': 3 } },
    };
    const next = mergeItems(chain, 'greed-core:rare:1');
    expect(next?.inventory.items['greed-core:rare:1']).toBeUndefined();
    expect(next?.inventory.items['greed-core:epic:1']).toBe(1);
  });

  it('надетый предмет не теряется при слиянии копий и не ломает другие слоты', () => {
    const weapon = 'cryo-sting:rare:3';
    const armor = 'titan-aegis:legendary:1';
    const save = withInventory({ [weapon]: 3, [armor]: 1 }, { weapon, armor });
    const merged = mergeItems(save, weapon);
    expect(merged?.equipped.slots.weapon).toBe('cryo-sting:epic:3');
    expect(merged?.equipped.slots.armor).toBe(armor);
    expect(merged?.inventory.items[weapon]).toBeUndefined();
    expect(merged?.inventory.items['cryo-sting:epic:3']).toBe(1);
  });
});

describe('Квантовые сундуки 7В: покупка, токены, pity и награды', () => {
  it('buyChest: Обычный 120 и Золотой 320, списание монет, выдача предмета и счётчик pity', () => {
    let save: SaveData = { ...createDefaultSave(), coins: 1000 };
    const rng = new Rng(4242);
    const before = JSON.stringify(save);
    const common = buyChest(save, 'common', rng);
    expect(common).not.toBeNull();
    if (common === null) return;
    expect(JSON.stringify(save)).toBe(before);
    expect(common.result.kind).toBe('common');
    expect(common.result.spentCoins).toBe(120);
    expect(common.result.source).toBe('coins');
    expect(common.save.coins).toBe(880);
    expect(common.save.chestPity).toBe(0);
    expect(common.result.pityAfter).toBe(0);
    expect(common.save.inventory.items[common.result.itemKey]).toBe(1);
    expect(common.result.itemKey).toMatch(/^[a-z-]+:(common|rare|epic|legendary):1$/);
    expect(common.result.statSummary.length).toBeGreaterThan(4);
    const commonItem = equipmentItemById(common.result.itemId);
    expect(commonItem).not.toBeNull();
    expect(common.result.slotTitle).toBe(SLOT_TITLES[commonItem?.slot ?? 'weapon']);
    expect(common.result.slotTitle).not.toBe(common.result.itemTitle);

    const golden = buyChest(common.save, 'golden', rng);
    expect(golden).not.toBeNull();
    if (golden === null) return;
    expect(golden.result.spentCoins).toBe(320);
    expect(golden.save.coins).toBe(560);
    expect(golden.save.chestPity).toBe(1);
    expect(golden.result.guaranteed).toBe(false);
    expect(golden.save.inventory.items[golden.result.itemKey]).toBeGreaterThanOrEqual(1);

    expect(buyChest(createDefaultSave(), 'common', rng)).toBeNull();
    expect(buyChest(common.save, 'unknown', rng)).toBeNull();
    const poor: SaveData = { ...createDefaultSave(), coins: 319 };
    expect(buyChest(poor, 'golden', rng)).toBeNull();
  });

  it('chest_pity: 5-й Золотой сундук гарантирует Эпик/Легенду и сбрасывает счётчик', () => {
    let save: SaveData = { ...createDefaultSave(), coins: 3200, chestPity: 3 };
    const rng = new Rng(777);
    const fourth = buyChest(save, 'golden', rng);
    expect(fourth).not.toBeNull();
    if (fourth === null) return;
    expect(fourth.result.guaranteed).toBe(false);
    expect(fourth.save.chestPity).toBe(4);
    save = fourth.save;
    const fifth = buyChest(save, 'golden', rng);
    expect(fifth).not.toBeNull();
    if (fifth === null) return;
    expect(fifth.result.guaranteed).toBe(true);
    expect(fifth.result.rarityIndex).toBeGreaterThanOrEqual(2);
    expect(fifth.result.pityBefore).toBe(4);
    expect(fifth.result.pityAfter).toBe(0);
    expect(fifth.save.chestPity).toBe(0);
    const sixth = buyChest(fifth.save, 'golden', rng);
    expect(sixth?.result.guaranteed).toBe(false);
    expect(sixth?.save.chestPity).toBe(1);
  });

  it('openChestToken открывает токены из 7Б (уровни Пилота/звёзды/Кубки) без списания монет', () => {
    const base = createDefaultSave();
    const save: SaveData = {
      ...base,
      coins: 50,
      chests: { common: 2, golden: 1 },
    };
    const rng = new Rng(31337);
    const openedCommon = openChestToken(save, 'common', rng);
    expect(openedCommon).not.toBeNull();
    if (openedCommon === null) return;
    expect(openedCommon.save.coins).toBe(50);
    expect(openedCommon.save.chests).toEqual({ common: 1, golden: 1 });
    expect(openedCommon.result.source).toBe('token');
    expect(openedCommon.result.spentCoins).toBe(0);
    expect(Object.values(openedCommon.save.inventory.items).reduce((a, b) => a + b, 0)).toBe(1);

    const openedGolden = openChestToken(openedCommon.save, 'golden', rng);
    expect(openedGolden?.save.chests).toEqual({ common: 1, golden: 0 });
    expect(openedGolden?.save.chestPity).toBe(1);
    expect(openedGolden?.save.coins).toBe(50);
    if (openedGolden === null) return;
    expect(openChestToken(openedGolden.save, 'golden', rng)).toBeNull();
    expect(openChestToken(save, 'bad', rng)).toBeNull();
  });

  it('slotTitle — точное название слота (4 слота), а не название предмета', () => {
    const expected: Record<string, string> = {
      weapon: 'Оружие носа',
      armor: 'Броня корпуса',
      tail: 'Хвостовой реактор',
      core: 'Квантовое ядро',
    };
    let save: SaveData = { ...createDefaultSave(), coins: 100000 };
    const rng = new Rng(20261216);
    const seen = new Map<string, string>();
    for (let i = 0; i < 400 && seen.size < 4; i++) {
      const outcome = buyChest(save, 'common', rng);
      expect(outcome).not.toBeNull();
      if (outcome === null) break;
      save = outcome.save;
      const item = equipmentItemById(outcome.result.itemId);
      expect(item).not.toBeNull();
      if (item === null) continue;
      expect(outcome.result.slotTitle).toBe(expected[item.slot]);
      expect(outcome.result.slotTitle).toBe(SLOT_TITLES[item.slot]);
      expect(outcome.result.slotTitle).not.toBe(outcome.result.itemTitle);
      expect(outcome.result.slotTitle).not.toBe(outcome.result.itemId);
      seen.set(item.slot, outcome.result.slotTitle);
    }
    expect(seen.size).toBe(4);
    expect(seen.get('weapon')).toBe('Оружие носа');
    expect(seen.get('armor')).toBe('Броня корпуса');
    expect(seen.get('tail')).toBe('Хвостовой реактор');
    expect(seen.get('core')).toBe('Квантовое ядро');
  });

  it('16★ и Дорога Кубков 1500 реально выдают Эгиду Титана и Реактор «Сверхновая»', () => {
    const sixteen: SaveData = {
      ...createDefaultSave(),
      stageStars: [3, 3, 3, 3, 3, 1],
    };
    const claimedStar = claimStarChest(sixteen, 16);
    expect(claimedStar).not.toBeNull();
    if (claimedStar === null) return;
    const aegisKey = equipmentKey('titan-aegis', 3, 1);
    expect(aegisKey).toBe('titan-aegis:legendary:1');
    expect(claimedStar.inventory.items[aegisKey]).toBe(1);
    const starLoadout = equipmentLoadoutFromSave({
      ...claimedStar,
      equipped: { slots: { armor: aegisKey } },
    });
    expect(starLoadout.armor?.itemId).toBe('titan-aegis');
    expect(starLoadout.armor?.rarity).toBe('legendary');

    const legend: SaveData = { ...createDefaultSave(), trophies: 1500 };
    const claimedTrophy = claimTrophyReward(legend, 1500);
    expect(claimedTrophy).not.toBeNull();
    if (claimedTrophy === null) return;
    const reactorKey = equipmentKey('supernova-reactor', 3, 1);
    expect(reactorKey).toBe('supernova-reactor:legendary:1');
    expect(claimedTrophy.inventory.items[reactorKey]).toBe(1);

    // Остальные ступени не выдают реликвии.
    const six = claimStarChest({ ...createDefaultSave(), stageStars: [3, 3, 0, 0, 0, 0] }, 6);
    expect(six?.inventory.items).toEqual({});
    const lowTrophy = claimTrophyReward({ ...createDefaultSave(), trophies: 1500 }, 100);
    expect(lowTrophy?.inventory.items).toEqual({});
  });

  it('v3-совместимость: старые заготовки inventory/equipped сохраняются и игнорируются экипировкой', () => {
    const v3 = {
      version: 3,
      coins: 777,
      inventory: { items: { nose: 2, core: 1, 'plasma-fangs:rare:2': 3 } },
      equipped: { slots: { nose: 'nose-plasma-fangs', core: 'core-greed', weapon: 'plasma-fangs:rare:2' } },
      chestPity: 3,
    };
    const parsed = parseSave(JSON.stringify(v3));
    expect(parsed.coins).toBe(777);
    expect(parsed.inventory.items).toEqual({ nose: 2, core: 1, 'plasma-fangs:rare:2': 3 });
    expect(parsed.equipped.slots).toEqual({
      nose: 'nose-plasma-fangs',
      core: 'core-greed',
      weapon: 'plasma-fangs:rare:2',
    });
    expect(parsed.chestPity).toBe(3);
    const loadout = equipmentLoadoutFromSave(parsed);
    expect(loadout.weapon?.key).toBe('plasma-fangs:rare:2');
    expect(loadout.core).toBeNull();
    expect(loadout.armor).toBeNull();

    const cloned = cloneSave(parsed);
    expect(cloned).toEqual(parsed);
    expect(cloned.inventory.items).not.toBe(parsed.inventory.items);
    expect(cloned.equipped.slots).not.toBe(parsed.equipped.slots);
    expect(parseSave(serializeSave(parsed))).toEqual(parsed);

    // v2 → v3 без потери монет/скинов/рекордов, новые поля — дефолты.
    const v2 = parseSave(
      JSON.stringify({
        version: 2,
        coins: 1234,
        unlockedSkins: ['common-emerald', 'legend-artem', 'legend-gold'],
        selectedSkin: 'legend-gold',
        best: { classicMass: 999, blitzScore: 5000, campaignLevel: 4 },
        inventory: { items: { junk: 1 } },
        equipped: { slots: { core: 'junk' } },
      }),
    );
    expect(v2.version).toBe(3);
    expect(v2.coins).toBe(1234);
    expect(v2.selectedSkin).toBe('legend-gold');
    expect(v2.best.campaignLevel).toBe(4);
    expect(v2.inventory.items).toEqual({ junk: 1 });
    expect(v2.equipped.slots).toEqual({ core: 'junk' });
    expect(equipmentLoadoutFromSave(v2).core).toBeNull();
    expect(parseSave('{"version":3,"inventory":')).toEqual(createDefaultSave());
    expect(parseSave(null).inventory).toEqual({ items: {} });
  });
});
