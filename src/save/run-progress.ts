/**
 * Сборка полей прогресса 7Б для `SaveSession.finishRun` из счётчиков World.
 * Чистая функция без DOM и мутаций; вызывается только на завершении забега.
 */
import type { ContractState } from '../game/contracts';
import type { RunStats } from '../game/world';
import { runXpFor } from '../game/progression';

export interface CampaignLevelSummaryInput {
  readonly levelIndex: number;
  readonly livesLeft: number;
  readonly levelTime: number;
  readonly stageStars: number;
}

export interface RunProgressExtras {
  xp: number;
  distance: number;
  timePlayed: number;
  top5Reached: boolean;
  kingReached: boolean;
  contracts: number;
  contractCoins: number;
  contractTrophies: number;
  contractXp: number;
  campaignLevelIndex?: number;
  livesLeft?: number;
  levelTime?: number;
  stageStars?: number;
}

export function buildRunProgressExtras(
  stats: Readonly<RunStats>,
  contract: Readonly<ContractState>,
  campaign: CampaignLevelSummaryInput | null = null,
): RunProgressExtras {
  const extras: RunProgressExtras = {
    xp: runXpFor({
      crystals: stats.crystals,
      kills: stats.kills,
      bosses: stats.bosses,
      distance: stats.distance,
    }),
    distance: stats.distance,
    timePlayed: stats.aliveTime,
    top5Reached: stats.top5Reached,
    kingReached: stats.kingReached,
    contracts: contract.completedCount,
    contractCoins: contract.awardedCoins,
    contractTrophies: contract.awardedTrophies,
    contractXp: contract.awardedXp,
  };
  if (campaign !== null) {
    extras.campaignLevelIndex = campaign.levelIndex;
    extras.livesLeft = campaign.livesLeft;
    extras.levelTime = campaign.levelTime;
    extras.stageStars = campaign.stageStars;
  }
  return extras;
}
