import type { LiveBallHistoryItem, LiveBallRound } from '../lib/api';
import type { BallSector } from '../lib/ballMath';
import { formatWalletTimeLabel, nanotonsFromApi } from '../lib/tonPayload';
import type { BallHistoryItem, BallRound, BallRoundStatus } from './demoBall';

export function mapLiveBallRound(round: LiveBallRound): BallRound {
  return {
    id: round.id,
    status: mapBallStatus(round.status),
    players: round.players.map((player) => ({
      id: player.id,
      displayName: player.display_name,
      isSelf: player.is_self,
      sectors: player.sectors.filter(isSector),
      stakePerSectorNanotons: nanotonsFromApi(player.stake_per_sector_nanotons),
      totalStakeNanotons: nanotonsFromApi(player.total_stake_nanotons),
      payoutNanotons: player.payout_nanotons ? nanotonsFromApi(player.payout_nanotons) : null,
    })),
    fairness: {
      commitHash: round.fairness.commit_hash,
      roundNonce: round.fairness.round_nonce,
      rulesVersion: round.fairness.rules_version,
      secretSeed: round.fairness.secret_seed,
      winningSector: isSector(round.fairness.winning_sector) ? round.fairness.winning_sector : null,
    },
    jackpotInNanotons: nanotonsFromApi(round.jackpot_in_nanotons),
    newBetsNanotons: nanotonsFromApi(round.new_bets_nanotons),
    jackpotOutNanotons: round.jackpot_out_nanotons ? nanotonsFromApi(round.jackpot_out_nanotons) : null,
    feeNanotons: round.fee_nanotons ? nanotonsFromApi(round.fee_nanotons) : null,
    prizeNanotons: round.prize_nanotons ? nanotonsFromApi(round.prize_nanotons) : null,
    settledAt: round.settled_at,
    createdAt: round.created_at,
  };
}

export function mapLiveBallHistory(item: LiveBallHistoryItem): BallHistoryItem {
  const outcome =
    item.outcome === 'carry'
      ? 'carry'
      : item.outcome === 'win'
        ? 'win'
        : item.outcome === 'refund'
          ? 'refund'
          : 'loss';
  return {
    id: item.id,
    roundId: item.round_id,
    selfSectors: item.self_sectors.filter(isSector),
    selfStakeNanotons: nanotonsFromApi(item.self_stake_nanotons),
    winningSector: isSector(item.winning_sector) ? item.winning_sector : null,
    jackpotInNanotons: nanotonsFromApi(item.jackpot_in_nanotons),
    newBetsNanotons: nanotonsFromApi(item.new_bets_nanotons),
    feeNanotons: nanotonsFromApi(item.fee_nanotons),
    prizeNanotons: nanotonsFromApi(item.prize_nanotons),
    jackpotOutNanotons: nanotonsFromApi(item.jackpot_out_nanotons),
    payoutNanotons: nanotonsFromApi(item.payout_nanotons),
    netNanotons: nanotonsFromApi(item.net_nanotons),
    outcome,
    playersCount: item.players_count,
    commitHash: item.commit_hash,
    secretSeed: item.secret_seed,
    createdAt: item.created_at,
    timeLabel: formatWalletTimeLabel(item.created_at),
  };
}

function mapBallStatus(status: string): BallRoundStatus {
  if (
    status === 'open' ||
    status === 'locked' ||
    status === 'running' ||
    status === 'settling' ||
    status === 'settled' ||
    status === 'cancelled'
  ) {
    return status;
  }
  return 'open';
}

function isSector(value: number | null | undefined): value is BallSector {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5 || value === 6;
}
