/**
 * Чистые операции над настройками сохранения (этап 4C2): mute, громкость,
 * вибрация и пресет качества. Вход `SaveData` не мутируется; возвращается
 * новая копия с обновлённым вложенным `settings`.
 */
import { cloneSave } from './storage';
import { isControlMode, isQualitySetting } from './schema';
import type { ControlMode, QualitySetting, SaveData } from './schema';

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function setMute(data: SaveData, mute: boolean): SaveData {
  const next = cloneSave(data);
  next.settings.mute = Boolean(mute);
  return next;
}

export function setVolume(data: SaveData, volume: number): SaveData {
  const next = cloneSave(data);
  next.settings.volume = clampVolume(volume);
  return next;
}

export function setVibration(data: SaveData, enabled: boolean): SaveData {
  const next = cloneSave(data);
  next.settings.vibration = Boolean(enabled);
  return next;
}

/** Неизвестный пресет игнорируется: возвращается копия с прежним значением. */
export function setQuality(data: SaveData, quality: QualitySetting): SaveData {
  const next = cloneSave(data);
  if (isQualitySetting(quality)) next.settings.quality = quality;
  return next;
}

/** Режим управления: допустимые значения сохраняются, неизвестные игнорируются. */
export function setControlMode(data: SaveData, mode: ControlMode): SaveData {
  const next = cloneSave(data);
  if (isControlMode(mode)) next.settings.controlMode = mode;
  return next;
}

/** Тумблер FPS-счётчика (этап 7А): по умолчанию скрыт, значение персистентно. */
export function setShowFps(data: SaveData, enabled: boolean): SaveData {
  const next = cloneSave(data);
  next.settings.showFps = Boolean(enabled);
  return next;
}
