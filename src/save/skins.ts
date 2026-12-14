/**
 * Каталог скинов для гаража: цены по рангам, проверка открытия, покупка
 * и выбор. Все функции чистые — возвращают новый `SaveData` либо `null`
 * при отказе (неизвестный скин, уже открыт, не хватает монет).
 */
import { ARTEM_SKIN_ID, DEFAULT_SKIN_ID, SKINS } from '../game/skins';
import type { SkinRank } from '../game/skins';
import type { SaveData } from './schema';

export const SKIN_PRICE_BY_RANK: Readonly<Record<SkinRank, number>> = {
  Common: 300,
  Rare: 600,
  Epic: 1200,
  Legend: 2000,
  VIP: 3500,
};

/** Скины, открытые со старта (не продаются). */
export const FREE_SKINS: readonly string[] = [DEFAULT_SKIN_ID, ARTEM_SKIN_ID];

const SKIN_BY_ID: ReadonlyMap<string, (typeof SKINS)[number]> = new Map(
  SKINS.map((skin) => [skin.id, skin]),
);

export function isKnownSkin(id: string): boolean {
  return SKIN_BY_ID.has(id);
}

export function isFreeSkin(id: string): boolean {
  return FREE_SKINS.includes(id);
}

/** Цена скина по рангу; 0 для бесплатных. */
export function skinPrice(id: string): number {
  const skin = SKIN_BY_ID.get(id);
  if (skin === undefined) return 0;
  if (isFreeSkin(id)) return 0;
  return SKIN_PRICE_BY_RANK[skin.rank];
}

export function isSkinUnlocked(data: SaveData, id: string): boolean {
  return data.unlockedSkins.includes(id);
}

/** Можно ли купить скин: известен, не открыт и хватает монет. */
export function canUnlockSkin(data: SaveData, id: string): boolean {
  if (!isKnownSkin(id) || isSkinUnlocked(data, id)) return false;
  return data.coins >= skinPrice(id);
}

/**
 * Покупка скина: списывает монеты и добавляет id в `unlockedSkins`.
 * Повторная покупка, неизвестный скин и нехватка монет → `null`.
 * Вход не мутируется.
 */
export function unlockSkin(data: SaveData, id: string): SaveData | null {
  if (!canUnlockSkin(data, id)) return null;
  const price = skinPrice(id);
  return {
    version: data.version,
    coins: data.coins - price,
    unlockedSkins: [...data.unlockedSkins, id],
    selectedSkin: data.selectedSkin,
    selectedFood: data.selectedFood,
    upgrades: { ...data.upgrades },
    best: { ...data.best },
    settings: { ...data.settings },
    campaign: { ...data.campaign },
    updatedAt: data.updatedAt,
  };
}

/** Выбор скина: только открытый и известный; иначе `null`. */
export function selectSkin(data: SaveData, id: string): SaveData | null {
  if (!isKnownSkin(id) || !isSkinUnlocked(data, id)) return null;
  if (data.selectedSkin === id) return data;
  return {
    version: data.version,
    coins: data.coins,
    unlockedSkins: [...data.unlockedSkins],
    selectedSkin: id,
    selectedFood: data.selectedFood,
    upgrades: { ...data.upgrades },
    best: { ...data.best },
    settings: { ...data.settings },
    campaign: { ...data.campaign },
    updatedAt: data.updatedAt,
  };
}

/** Порядок скинов в витрине гаража (как в каталоге `SKINS`). */
export function garageSkinIds(): readonly string[] {
  return SKINS.map((skin) => skin.id);
}
