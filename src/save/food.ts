/**
 * Выбор набора еды в гараже. Чистые функции без DOM: набор сохраняется
 * в `SaveData.selectedFood`, `World.setFoodSet` применяет его к новому луту.
 */
import { FOOD_SET_IDS, isFoodSetId } from './schema';
import type { FoodSetId, SaveData } from './schema';

export function selectFood(data: SaveData, food: string): SaveData | null {
  if (!isFoodSetId(food)) return null;
  if (data.selectedFood === food) return data;
  return {
    version: data.version,
    coins: data.coins,
    unlockedSkins: [...data.unlockedSkins],
    selectedSkin: data.selectedSkin,
    selectedFood: food as FoodSetId,
    upgrades: { ...data.upgrades },
    best: { ...data.best },
    settings: { ...data.settings },
    campaign: { ...data.campaign },
    updatedAt: data.updatedAt,
  };
}

export function foodSetIds(): readonly FoodSetId[] {
  return FOOD_SET_IDS;
}
