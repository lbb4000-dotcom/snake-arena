/**
 * Выбор набора еды в гараже. Чистые функции без DOM: набор сохраняется
 * в `SaveData.selectedFood`, `World.setFoodSet` применяет его к новому луту.
 */
import { FOOD_SET_IDS, isFoodSetId } from './schema';
import { cloneSave } from './storage';
import type { FoodSetId, SaveData } from './schema';

export function selectFood(data: SaveData, food: string): SaveData | null {
  if (!isFoodSetId(food)) return null;
  if (data.selectedFood === food) return data;
  const next = cloneSave(data);
  next.selectedFood = food as FoodSetId;
  return next;
}

export function foodSetIds(): readonly FoodSetId[] {
  return FOOD_SET_IDS;
}
