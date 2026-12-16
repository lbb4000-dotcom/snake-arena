/**
 * Форматирование HUD этапа 4Б: таймеры, броня, жизни, масса и режимы.
 * Чистые функции без DOM, пригодные для unit-тестов.
 */
import type { CampaignPhase } from '../game/campaign';
import type { GameMode } from '../game/world';

export function formatTimer(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${rest < 10 ? '0' : ''}${rest}`;
}

export function formatArmor(armor: number, maxArmor: number): string {
  const max = Number.isFinite(maxArmor) ? Math.max(0, Math.floor(maxArmor)) : 0;
  if (max === 0) return 'Броня —';
  const current = Number.isFinite(armor) ? Math.max(0, Math.min(max, Math.floor(armor))) : 0;
  return `Броня ${current}/${max}`;
}

export function armorSegmentCount(armor: number, maxArmor: number): number {
  const max = Number.isFinite(maxArmor) ? Math.max(0, Math.floor(maxArmor)) : 0;
  if (max === 0) return 0;
  const current = Number.isFinite(armor) ? Math.max(0, Math.min(max, Math.floor(armor))) : 0;
  return current;
}

export function formatLives(lives: number, maxLives = 3): string {
  const max = Number.isFinite(maxLives) ? Math.max(0, Math.floor(maxLives)) : 0;
  const current = Number.isFinite(lives) ? Math.max(0, Math.min(max, Math.floor(lives))) : 0;
  return `Жизни ${current}/${max}`;
}

export function formatMassProgress(progress: number): string {
  const safe = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  return `Масса ${Math.round(safe * 100)}%`;
}

export function formatScore(score: number): string {
  if (!Number.isFinite(score)) return 'Очки 0';
  return `Очки ${Math.round(score)}`;
}

/** Число силы змейки у головы: округлённая длина (масса) в px. */
export function strengthValue(length: number): number {
  if (!Number.isFinite(length) || length <= 0) return 0;
  return Math.round(length);
}

export type StrengthRelation = 'player' | 'stronger' | 'weaker' | 'equal';

/** Сравнение силы змейки с игроком: красный — сильнее, зелёный — слабее. */
export function strengthRelation(
  actorLength: number,
  playerLength: number,
  isPlayer = false,
): StrengthRelation {
  if (isPlayer) return 'player';
  const actor = Number.isFinite(actorLength) ? actorLength : 0;
  const player = Number.isFinite(playerLength) ? playerLength : 0;
  if (actor > player) return 'stronger';
  if (actor < player) return 'weaker';
  return 'equal';
}

export function formatMode(mode: GameMode): string {
  switch (mode) {
    case 'classic':
      return 'Бесконечная арена';
    case 'treasure':
      return 'Охота за сокровищами';
    case 'campaign':
      return 'Кампания';
  }
}

export function formatCampaignPhase(phase: CampaignPhase): string {
  switch (phase) {
    case 'collect':
      return 'Сбор массы';
    case 'siren':
      return 'Сирена';
    case 'boss':
      return 'Бой с боссом';
    case 'victory':
      return 'Победа';
    case 'defeat':
      return 'Поражение';
    case 'complete':
      return 'Кампания пройдена';
  }
}

export function formatBossPhase(phase: number): string {
  if (!Number.isFinite(phase) || phase <= 0) return 'Фаза —';
  return `Фаза ${Math.floor(phase)}`;
}
