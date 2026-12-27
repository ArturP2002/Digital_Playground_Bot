import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { ApiException } from '../common/api';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { gameRounds } from '../db/schema';
import { DuelService } from './duel.service';
import { verifyCommit } from './fairness';
import { rocketMultiplierAtElapsedMs } from './round-clock';
import { BALL_RULES_TITLE, ROCKET_RULES_TITLE } from './round.constants';
import { nanotonsToString } from '../ton/nanotons';

@Injectable()
export class RoundFairnessService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(DuelService) private readonly duels: DuelService,
  ) {}

  async fairness(userId: string, roundId: string) {
    const [round] = await this.db.select().from(gameRounds).where(eq(gameRounds.id, roundId)).limit(1);
    if (!round) throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
    if (round.game === 'duel') {
      return this.duels.fairness(userId, roundId);
    }
    const revealed = round.status === 'settled';
    const crashMs = round.crashElapsedMs;
    return {
      round_id: round.id,
      public_code: round.publicCode,
      game: round.game,
      status: round.status,
      commit_hash: round.commitHash,
      round_nonce: round.roundNonce,
      rules_version: round.rulesVersion,
      rules_title: round.game === 'rocket' ? ROCKET_RULES_TITLE : BALL_RULES_TITLE,
      fee_bps_snapshot: round.feeBpsSnapshot,
      secret_seed: revealed ? round.secretSeed : null,
      roll: revealed && round.roll != null ? round.roll.toString() : null,
      pot_nanotons: nanotonsToString(round.potNanotons),
      fee_nanotons: nanotonsToString(round.feeNanotons),
      prize_nanotons: nanotonsToString(round.prizeNanotons),
      crash_elapsed_ms: revealed && round.game === 'rocket' ? crashMs : null,
      crash_multiplier_milli:
        revealed && round.game === 'rocket' && crashMs != null
          ? rocketMultiplierAtElapsedMs(crashMs).toString()
          : null,
      winning_sector: revealed && round.game === 'ball' ? round.winningSector : null,
      outcome: revealed ? round.outcome : {},
      verified:
        revealed &&
        verifyCommit(round.secretSeed, round.roundNonce, round.rulesVersion, round.commitHash),
    };
  }
}
