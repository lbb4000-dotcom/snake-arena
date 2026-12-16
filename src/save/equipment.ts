/**
 * Чистые операции этапа 7В над сохранением: инвентарь вариантов
 * (`item:rarity:level`), экипировка по 4 слотам, прокачка 1–5, слияние 3→1
 * и Квантовые сундуки с pity. Вход не мутируется; при отказе — `null`.
 */
import type { Rng } from '../core/rng';
import {
  CHEST_COMPANION_CHANCE,
  CHEST_KINDS,
  CHEST_PRICES,
  EQUIPMENT_SLOT_COUNT,
  EQUIPMENT_SLOTS,
  MERGE_COPIES_REQUIRED,
  SLOT_TITLES,
  clampRarityIndex,
  createEmptyLoadout,
  equipmentKey,
  equipmentStatSummary,
  itemUpgradeCost,
  parseEquipmentKey,
  resolveEquipment,
  rollChestItem,
  rollChestRarity,
} from '../game/equipment';
import type {
  ChestKind,
  EquipmentItemId,
  EquipmentLoadout,
  EquipmentRarity,
  EquipmentSlot,
} from '../game/equipment';
import { COMPANION_DEFINITIONS, companionById } from '../game/companions';
import { cloneSave } from './storage';
import { MAX_STAT_VALUE } from './schema';
import type { SaveData } from './schema';

export const MAX_INVENTORY_KEYS_PER_SAVE = 512;

/** Загрузка экипировки из сохранения (валидирует ключи и наличие в инвентаре). */
export function equipmentLoadoutFromSave(data: SaveData): EquipmentLoadout {
  return resolveEquipment(data.inventory.items, data.equipped.slots);
}

/** Добавляет предметы в инвентарь (in-place, для наград и сундуков). */
export function addItemInPlace(next: SaveData, key: string, count: number): boolean {
  const info = parseEquipmentKey(key);
  if (info === null) return false;
  const amount = Number.isFinite(count) ? Math.trunc(count) : 0;
  if (amount <= 0) return false;
  const items = next.inventory.items;
  if (!(key in items) && Object.keys(items).length >= MAX_INVENTORY_KEYS_PER_SAVE) return false;
  const current = items[key] ?? 0;
  items[key] = Math.min(MAX_STAT_VALUE, current + amount);
  return true;
}

/** Надеть предмет из инвентаря в его слот. */
export function equipItem(data: SaveData, key: string): SaveData | null {
  const info = parseEquipmentKey(key);
  if (info === null) return null;
  const count = data.inventory.items[key] ?? 0;
  if (count <= 0) return null;
  if (data.equipped.slots[info.slot] === key) return cloneSave(data);
  const next = cloneSave(data);
  next.equipped.slots[info.slot] = key;
  return next;
}

/** Снять предмет со слота; null, если слот пуст. */
export function unequipSlot(data: SaveData, slot: EquipmentSlot): SaveData | null {
  if (!EQUIPMENT_SLOTS.includes(slot)) return null;
  if (data.equipped.slots[slot] === undefined) return null;
  const next = cloneSave(data);
  delete next.equipped.slots[slot];
  return next;
}

/** Цена следующего уровня предмета или null на максимуме/для чужого ключа. */
export function itemLevelUpPrice(key: string): number | null {
  const info = parseEquipmentKey(key);
  if (info === null) return null;
  return itemUpgradeCost(info.level);
}

/**
 * Прокачка предмета на 1 уровень (1..5): списывает монеты, переносит
 * копию в ключ следующего уровня; надетый предмет остаётся надетым.
 */
export function upgradeItem(data: SaveData, key: string): SaveData | null {
  const info = parseEquipmentKey(key);
  if (info === null) return null;
  const price = itemUpgradeCost(info.level);
  if (price === null) return null;
  const count = data.inventory.items[key] ?? 0;
  if (count <= 0) return null;
  if (data.coins < price) return null;
  const nextKey = equipmentKey(info.itemId, info.rarityIndex, info.level + 1);
  if (nextKey === '') return null;
  const next = cloneSave(data);
  const items = next.inventory.items;
  if (count === 1) delete items[key];
  else items[key] = count - 1;
  items[nextKey] = Math.min(MAX_STAT_VALUE, (items[nextKey] ?? 0) + 1);
  if (!(nextKey in data.inventory.items)) {
    // Ключ новый: лимит ключей не должен превысить допустимый.
    if (Object.keys(items).length > MAX_INVENTORY_KEYS_PER_SAVE) return null;
  }
  next.coins = Math.max(0, data.coins - price);
  if (next.equipped.slots[info.slot] === key) next.equipped.slots[info.slot] = nextKey;
  return next;
}

/** true, если возможно слияние 3→1 (не Легенда и в инвентаре ≥3 копий). */
export function canMergeItems(data: SaveData, key: string): boolean {
  const info = parseEquipmentKey(key);
  if (info === null) return false;
  if (info.rarityIndex >= 3) return false;
  return (data.inventory.items[key] ?? 0) >= MERGE_COPIES_REQUIRED;
}

/**
 * Слияние 3→1: 3 копии предмета одной редкости → 1 копия следующей
 * редкости с тем же уровнем. Надетый предмет переезжает в новый ключ.
 * Легенду сливать нельзя; операция атомарна.
 */
export function mergeItems(data: SaveData, key: string): SaveData | null {
  const info = parseEquipmentKey(key);
  if (info === null) return null;
  if (info.rarityIndex >= 3) return null;
  const count = data.inventory.items[key] ?? 0;
  if (count < MERGE_COPIES_REQUIRED) return null;
  const nextKey = equipmentKey(info.itemId, info.rarityIndex + 1, info.level);
  if (nextKey === '') return null;
  const next = cloneSave(data);
  const items = next.inventory.items;
  const remaining = count - MERGE_COPIES_REQUIRED;
  if (remaining <= 0) delete items[key];
  else items[key] = remaining;
  items[nextKey] = Math.min(MAX_STAT_VALUE, (items[nextKey] ?? 0) + 1);
  if (!(nextKey in data.inventory.items)) {
    if (Object.keys(items).length > MAX_INVENTORY_KEYS_PER_SAVE) return null;
  }
  if (next.equipped.slots[info.slot] === key) next.equipped.slots[info.slot] = nextKey;
  return next;
}

/* --- Квантовые сундуки --- */

export interface ChestOpenResult {
  readonly kind: ChestKind;
  readonly rarityIndex: number;
  readonly rarity: EquipmentRarity;
  readonly itemIndex: number;
  readonly itemId: EquipmentItemId;
  readonly itemTitle: string;
  readonly itemColor: string;
  readonly itemSymbol: string;
  readonly slotTitle: string;
  readonly itemKey: string;
  readonly level: number;
  readonly guaranteed: boolean;
  readonly companionId: string;
  readonly companionTitle: string;
  readonly pityBefore: number;
  readonly pityAfter: number;
  readonly source: 'coins' | 'token';
  readonly spentCoins: number;
  readonly statSummary: string;
}

export interface ChestOpenOutcome {
  readonly save: SaveData;
  readonly result: ChestOpenResult;
}

function isChestKind(value: string): value is ChestKind {
  return (CHEST_KINDS as readonly string[]).includes(value);
}

function rollChestForSave(
  data: SaveData,
  kind: ChestKind,
  rng: Rng,
  source: 'coins' | 'token',
  spentCoins: number,
): ChestOpenOutcome {
  const next = cloneSave(data);
  const pityBefore = next.chestPity;
  const rarityRoll = rollChestRarity(kind, pityBefore, rng);
  const item = rollChestItem(rarityRoll.rarityIndex, rng);
  const itemKey = equipmentKey(item.id, rarityRoll.rarityIndex, 1);
  addItemInPlace(next, itemKey, 1);
  next.chestPity = rarityRoll.nextPity;
  if (spentCoins > 0) next.coins = Math.max(0, next.coins - spentCoins);

  let companionId = '';
  let companionTitle = '';
  const locked: number[] = [];
  for (let i = 0; i < COMPANION_DEFINITIONS.length; i++) {
    const def = COMPANION_DEFINITIONS[i];
    if (def === undefined) continue;
    if (!next.unlockedCompanions.includes(def.id)) locked.push(i);
  }
  if (locked.length > 0 && rng.chance(CHEST_COMPANION_CHANCE[kind])) {
    const pickIndex = locked[rng.int(0, locked.length - 1)] as number;
    const picked = COMPANION_DEFINITIONS[pickIndex];
    if (picked !== undefined) {
      next.unlockedCompanions.push(picked.id);
      companionId = picked.id;
      companionTitle = picked.title;
    }
  }
  const companion = companionById(companionId);
  const result: ChestOpenResult = {
    kind,
    rarityIndex: rarityRoll.rarityIndex,
    rarity: rarityRoll.rarity,
    itemIndex: item.index,
    itemId: item.id,
    itemTitle: item.title,
    itemColor: item.color,
    itemSymbol: item.symbol,
    slotTitle: SLOT_TITLES[item.slot],
    itemKey,
    level: 1,
    guaranteed: rarityRoll.guaranteed,
    companionId,
    companionTitle: companion === null ? companionTitle : companion.title,
    pityBefore,
    pityAfter: next.chestPity,
    source,
    spentCoins,
    statSummary: equipmentStatSummary(item.id, rarityRoll.rarityIndex, 1),
  };
  return { save: next, result };
}

/** Купить сундук за монеты и сразу открыть (Обычный 120, Золотой 320). */
export function buyChest(data: SaveData, kind: string, rng: Rng): ChestOpenOutcome | null {
  if (!isChestKind(kind)) return null;
  const price = CHEST_PRICES[kind];
  if (data.coins < price) return null;
  return rollChestForSave(data, kind, rng, 'coins', price);
}

/** Открыть токен сундука из 7Б (уровни Пилота, звёзды, Дорога Кубков). */
export function openChestToken(data: SaveData, kind: string, rng: Rng): ChestOpenOutcome | null {
  if (!isChestKind(kind)) return null;
  const tokens = kind === 'common' ? data.chests.common : data.chests.golden;
  if (tokens <= 0) return null;
  const next = cloneSave(data);
  if (kind === 'common') next.chests.common = Math.max(0, tokens - 1);
  else next.chests.golden = Math.max(0, tokens - 1);
  const outcome = rollChestForSave(next, kind, rng, 'token', 0);
  return outcome;
}

/** Сколько слотов реально занято (для UI/тестов). */
export function equippedSlotCount(data: SaveData): number {
  let count = 0;
  for (let i = 0; i < EQUIPMENT_SLOT_COUNT; i++) {
    const slot = EQUIPMENT_SLOTS[i] as EquipmentSlot;
    const value = data.equipped.slots[slot];
    if (typeof value === 'string' && parseEquipmentKey(value) !== null) count++;
  }
  return count;
}

/** Кламп редкости для UI-хелперов. */
export function clampedRarity(rarityIndex: number): number {
  return clampRarityIndex(rarityIndex);
}

/** Создаёт пустую загрузку (реэкспорт для тестов/UI). */
export function emptyEquipmentLoadout(): EquipmentLoadout {
  return createEmptyLoadout();
}

export type { ChestKind, EquipmentSlot };
