/**
 * Энергия буста и перегрузка. Состояние хранится прямо в Actor,
 * функции ниже работают с ним без аллокаций.
 */
export const BOOST_MAX_ENERGY = 100;
export const BOOST_START_ENERGY = 100;
export const BOOST_DRAIN_PER_SEC = 40;
export const BOOST_REGEN_PER_SEC = 15;
export const BOOST_SPEED_MULTIPLIER = 1.75;
export const BOOST_TURBO_MULTIPLIER = 1.6;
export const BOOST_MIN_START = 5;
export const BOOST_OVERLOAD_INTERVAL = 0.6;
export const BOOST_OVERLOAD_LENGTH_COST = 4;
export const BOOST_MIN_LENGTH = 120;

export interface BoostState {
  energy: number;
  boostActive: boolean;
  boostWanted: boolean;
  overloadTimer: number;
  pendingOverload: number;
}

/**
 * Обновляет энергию и флаг активного буста.
 * Турбо-зелье не тратит энергию и не запускает перегрузку; при нём
 * восстановление энергии 15/с работает, только если игрок не удерживает буст.
 * При удержании буста на нуле каждые 0.6 с копится pendingOverload,
 * который World превращает в сброс кристалла с хвоста.
 */
export function updateBoostState(
  state: BoostState,
  dt: number,
  turboActive: boolean,
  drainScale = 1,
  regenScale = 1,
): void {
  if (!Number.isFinite(dt) || dt <= 0) return;
  const drain = Number.isFinite(drainScale) && drainScale > 0 ? drainScale : 1;
  const regen = Number.isFinite(regenScale) && regenScale > 0 ? regenScale : 1;
  const regenPerSec = BOOST_REGEN_PER_SEC * regen;
  if (turboActive) {
    state.boostActive = false;
    state.overloadTimer = 0;
    if (!state.boostWanted && state.energy < BOOST_MAX_ENERGY) {
      state.energy = Math.min(BOOST_MAX_ENERGY, state.energy + regenPerSec * dt);
    }
    return;
  }

  if (!state.boostWanted) {
    state.boostActive = false;
    state.overloadTimer = 0;
    if (state.energy < BOOST_MAX_ENERGY) {
      state.energy = Math.min(BOOST_MAX_ENERGY, state.energy + regenPerSec * dt);
    }
    return;
  }

  if (!state.boostActive && state.energy >= BOOST_MIN_START) {
    state.boostActive = true;
  }

  if (state.boostActive) {
    state.energy -= BOOST_DRAIN_PER_SEC * drain * dt;
    if (state.energy <= 0) {
      state.energy = 0;
      state.boostActive = false;
    }
  }

  if (!state.boostActive && state.energy <= 0) {
    state.overloadTimer += dt;
    while (state.overloadTimer >= BOOST_OVERLOAD_INTERVAL) {
      state.overloadTimer -= BOOST_OVERLOAD_INTERVAL;
      state.pendingOverload++;
    }
  } else if (state.energy > 0) {
    state.overloadTimer = 0;
    if (!state.boostActive && state.energy < BOOST_MIN_START) {
      state.energy = Math.min(BOOST_MIN_START, state.energy + regenPerSec * dt);
    }
  }
}

/** Восстановление энергии без удержания буста (для тестов и UI-подсказок). */
export function regenerateBoost(state: BoostState, dt: number, regenScale = 1): void {
  if (!Number.isFinite(dt) || dt <= 0) return;
  if (state.boostActive) return;
  const regen = Number.isFinite(regenScale) && regenScale > 0 ? regenScale : 1;
  state.energy = Math.min(BOOST_MAX_ENERGY, state.energy + BOOST_REGEN_PER_SEC * regen * dt);
}
