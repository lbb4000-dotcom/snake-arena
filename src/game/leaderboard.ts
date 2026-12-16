/**
 * Топ-5: в classic/campaign — по массе (длине), затем по очкам, затем по id;
 * в treasure (режим на время) — по очкам, затем по массе, затем по id.
 * Буфер фиксированный; update не выполняет аллокаций.
 */
import type { Actor } from './actor';

export const LEADERBOARD_SIZE = 5;

export class Leaderboard {
  private readonly ids = new Int32Array(LEADERBOARD_SIZE);
  private readonly masses = new Float64Array(LEADERBOARD_SIZE);
  private readonly scores = new Float64Array(LEADERBOARD_SIZE);
  private countValue = 0;
  private playerRankValue = 0;
  private crownIdValue = -1;

  get count(): number {
    return this.countValue;
  }

  get playerRank(): number {
    return this.playerRankValue;
  }

  get crownId(): number {
    return this.crownIdValue;
  }

  getId(index: number): number {
    this.checkIndex(index);
    return this.ids[index] as number;
  }

  getMass(index: number): number {
    this.checkIndex(index);
    return this.masses[index] as number;
  }

  getScore(index: number): number {
    this.checkIndex(index);
    return this.scores[index] as number;
  }

  update(actors: readonly Actor[], player: Actor, byScore = false): void {
    this.countValue = 0;
    for (let i = 0; i < actors.length; i++) {
      const actor = actors[i] as Actor;
      if (actor.alive) this.insert(actor, byScore);
    }
    this.crownIdValue = this.countValue > 0 ? (this.ids[0] as number) : -1;

    if (!player.alive) {
      this.playerRankValue = 0;
      return;
    }
    let better = 0;
    const playerId = player.snake.id;
    const playerMass = player.snake.length;
    const playerScore = player.score;
    for (let i = 0; i < actors.length; i++) {
      const actor = actors[i] as Actor;
      if (!actor.alive || actor.snake.id === playerId) continue;
      if (
        isBetter(
          actor.snake.length,
          actor.score,
          actor.snake.id,
          playerMass,
          playerScore,
          playerId,
          byScore,
        )
      ) {
        better++;
      }
    }
    this.playerRankValue = better + 1;
  }

  private insert(actor: Actor, byScore: boolean): void {
    const id = actor.snake.id;
    const mass = actor.snake.length;
    const score = actor.score;
    if (this.countValue < LEADERBOARD_SIZE) {
      let pos = this.countValue;
      while (pos > 0 && this.betterThanPrevious(pos - 1, mass, score, id, byScore)) {
        this.ids[pos] = this.ids[pos - 1] as number;
        this.masses[pos] = this.masses[pos - 1] as number;
        this.scores[pos] = this.scores[pos - 1] as number;
        pos--;
      }
      this.ids[pos] = id;
      this.masses[pos] = mass;
      this.scores[pos] = score;
      this.countValue++;
      return;
    }

    const last = LEADERBOARD_SIZE - 1;
    if (
      !isBetter(
        mass,
        score,
        id,
        this.masses[last] as number,
        this.scores[last] as number,
        this.ids[last] as number,
        byScore,
      )
    ) {
      return;
    }
    let pos = last;
    while (pos > 0 && this.betterThanPrevious(pos - 1, mass, score, id, byScore)) {
      this.ids[pos] = this.ids[pos - 1] as number;
      this.masses[pos] = this.masses[pos - 1] as number;
      this.scores[pos] = this.scores[pos - 1] as number;
      pos--;
    }
    this.ids[pos] = id;
    this.masses[pos] = mass;
    this.scores[pos] = score;
  }

  private betterThanPrevious(
    index: number,
    mass: number,
    score: number,
    id: number,
    byScore: boolean,
  ): boolean {
    return isBetter(
      mass,
      score,
      id,
      this.masses[index] as number,
      this.scores[index] as number,
      this.ids[index] as number,
      byScore,
    );
  }

  private checkIndex(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.countValue) {
      throw new RangeError(
        `Leaderboard: индекс ${index} вне диапазона [0, ${this.countValue})`,
      );
    }
  }
}

function isBetter(
  aMass: number,
  aScore: number,
  aId: number,
  bMass: number,
  bScore: number,
  bId: number,
  byScore: boolean,
): boolean {
  if (byScore) {
    if (aScore !== bScore) return aScore > bScore;
    if (aMass !== bMass) return aMass > bMass;
    return aId < bId;
  }
  if (aMass !== bMass) return aMass > bMass;
  if (aScore !== bScore) return aScore > bScore;
  return aId < bId;
}
