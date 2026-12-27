import type { LiveDuelHistoryItem, LiveDuelRoom } from '../lib/api';
import { nanotonsFromApi, formatWalletTimeLabel } from '../lib/tonPayload';
import type { DuelHistoryItem, DuelRoom, DuelRoomStatus, DuelVisibility } from './demoDuel';

export function mapLiveRoom(room: LiveDuelRoom): DuelRoom {
  return {
    id: room.id,
    visibility: room.visibility as DuelVisibility,
    status: mapStatus(room.status),
    invitationToken: room.invitation_token,
    creator: {
      id: room.creator.id,
      displayName: room.creator.display_name,
      stakeNanotons: nanotonsFromApi(room.creator.stake_nanotons),
      confirmed: room.creator.confirmed,
      isSelf: room.creator.is_self,
    },
    opponent: room.opponent
      ? {
          id: room.opponent.id,
          displayName: room.opponent.display_name,
          stakeNanotons: nanotonsFromApi(room.opponent.stake_nanotons),
          confirmed: room.opponent.confirmed,
          isSelf: room.opponent.is_self,
        }
      : null,
    fairness: {
      commitHash: room.fairness?.commit_hash ?? '',
      roundNonce: room.fairness?.round_nonce ?? '',
      rulesVersion: room.fairness?.rules_version ?? '',
      secretSeed: room.fairness?.secret_seed ?? null,
      roll: room.fairness?.roll != null ? Number(room.fairness.roll) : null,
    },
    winnerSide: room.winner_side,
    settledAt: room.settled_at,
    createdAt: room.created_at,
    roundId: room.round_id,
    startParam: room.start_param,
    inviteUrl: room.invite_url ?? null,
  } as DuelRoom & { roundId: string; startParam: string | null; inviteUrl: string | null };
}

export function mapLiveHistory(item: LiveDuelHistoryItem): DuelHistoryItem {
  const outcome = item.outcome === 'win' ? 'win' : 'loss';
  return {
    id: item.id,
    roomId: item.room_id,
    opponentName: item.opponent_name,
    selfStakeNanotons: nanotonsFromApi(item.self_stake_nanotons),
    opponentStakeNanotons: nanotonsFromApi(item.opponent_stake_nanotons),
    bankNanotons: nanotonsFromApi(item.bank_nanotons),
    feeNanotons: nanotonsFromApi(item.fee_nanotons),
    prizeNanotons: nanotonsFromApi(item.prize_nanotons),
    outcome,
    payoutNanotons: nanotonsFromApi(item.payout_nanotons),
    netNanotons: nanotonsFromApi(item.net_nanotons),
    commitHash: item.commit_hash,
    secretSeed: item.secret_seed,
    roll: item.roll != null ? Number(item.roll) : 0,
    createdAt: item.created_at,
    timeLabel: formatWalletTimeLabel(item.created_at),
    roundId: item.round_id,
  } as DuelHistoryItem & { roundId: string };
}

function mapStatus(status: string): DuelRoomStatus {
  if (
    status === 'open' ||
    status === 'waiting' ||
    status === 'confirm' ||
    status === 'locked' ||
    status === 'running' ||
    status === 'settled' ||
    status === 'cancelled'
  ) {
    return status;
  }
  if (status === 'settling') return 'running';
  return 'waiting';
}
