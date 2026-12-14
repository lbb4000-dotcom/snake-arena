/**
 * Адаптер `localStorage` — единственный модуль сохранений, который трогает
 * `window.localStorage`. В node/SSR и при запрете хранилища (SecurityError,
 * приватный режим) чтение возвращает дефолты, запись возвращает false,
 * приложение не падает.
 */
import { parseSave, serializeSave } from './storage';
import { SAVE_STORAGE_KEY } from './schema';
import type { SaveData } from './schema';
import { createDefaultSave } from './defaults';

export const STORAGE_KEY = SAVE_STORAGE_KEY;

/** Минимальный интерфейс Web Storage (для тестов и фолбэка). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null;
    const storage = window.localStorage;
    return storage ?? null;
  } catch {
    return null;
  }
}

/** Есть ли доступное хранилище в текущем окружении. */
export function hasLocalStorage(): StorageLike | null {
  return resolveStorage();
}

/** Чтение сохранения; отсутствие/битые данные → безопасные дефолты. */
export function loadSave(storage: StorageLike | null = resolveStorage()): SaveData {
  if (storage === null) return createDefaultSave();
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return createDefaultSave();
  }
  return parseSave(raw);
}

/** Запись сохранения; возвращает true при успешной записи. */
export function persistSave(
  data: SaveData,
  storage: StorageLike | null = resolveStorage(),
): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(STORAGE_KEY, serializeSave(data));
    return true;
  } catch {
    return false;
  }
}

/** Удаление сохранения (сброс прогресса). */
export function clearSave(storage: StorageLike | null = resolveStorage()): boolean {
  if (storage === null) return false;
  try {
    storage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
