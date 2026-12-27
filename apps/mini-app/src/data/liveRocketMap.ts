import type { LiveRocketHistoryItem, LiveRocketRound } from '../lib/api';
import { formatWalletTimeLabel, nanotonsFromApi } from '../lib/tonPayload';
import type { RocketHistoryItem, RocketRound, RocketRoundStatus } from './demoRocket';

export function mapLiveRocketRound(round: LiveRocketRound): RocketRound {
  return {
    id: round.id,
    status: mapRocketStatus(round.status),
    players: round.players.map((player) => ({
      id: player.id,
      displayName: player.display_name,
      stakeNanotons: nanotonsFromApi(player.stake_nanotons),
      isSelf: player.is_self,
      cashoutMultiplierMilli: player.cashout_multiplier_milli
        ? Number(player.cashout_multiplier_milli)
        : null,
      cashoutAtElapsedMs: player.cashout_elapsed_ms,
      payoutNanotons: player.payout_nanotons ? nanotonsFromApi(player.payout_nanotons) : null,
    })),
    fairness: {
      commitHash: round.fairness.commit_hash,
      roundNonce: round.fairness.round_nonce,
      rulesVersion: round.fairness.rules_version,
      secretSeed: round.fairness.secret_seed,
      crashElapsedMs: round.fairness.crash_elapsed_ms,
      crashMultiplierMilli: round.fairness.crash_multiplier_milli
        ? Number(round.fairness.crash_multiplier_milli)
        : null,
    },
    bankNanotons: nanotonsFromApi(round.bank_nanotons),
    runningStartedAtMs: round.running_at ? Date.parse(round.running_at) : null,
    elapsedMs: round.elapsed_ms,
    multiplierMilli: round.multiplier_milli ? Number(round.multiplier_milli) : null,
    serverTimestampMs: round.server_timestamp ? Date.parse(round.server_timestamp) : null,
    settledAt: round.settled_at,
    createdAt: round.created_at,
  };
}

export function mapLiveRocketHistory(item: LiveRocketHistoryItem): RocketHistoryItem {
  const outcome = item.outcome === 'refund' ? 'refund' : item.outcome === 'win' ? 'win' : 'loss';
  return {
    id: item.id,
    roundId: item.round_id,
    selfStakeNanotons: nanotonsFromApi(item.self_stake_nanotons),
    bankNanotons: nanotonsFromApi(item.bank_nanotons),
    feeNanotons: nanotonsFromApi(item.fee_nanotons),
    prizeNanotons: nanotonsFromApi(item.prize_nanotons),
    crashMultiplierMilli: item.crash_multiplier_milli ? Number(item.crash_multiplier_milli) : null,
    cashedOut: item.cashed_out,
    cashoutMultiplierMilli: item.cashout_multiplier_milli ? Number(item.cashout_multiplier_milli) : null,
    payoutNanotons: nanotonsFromApi(item.payout_nanotons),
    netNanotons: nanotonsFromApi(item.net_nanotons),
    outcome,
    playersCount: item.players_count,
    cashoutsCount: item.cashouts_count,
    commitHash: item.commit_hash,
    secretSeed: item.secret_seed,
    crashElapsedMs: item.crash_elapsed_ms,
    createdAt: item.created_at,
    timeLabel: formatWalletTimeLabel(item.created_at),
  };
}

function mapRocketStatus(status: string): RocketRoundStatus {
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
