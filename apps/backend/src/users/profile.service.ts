import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { gameRounds, roundSettlements, users } from '../db/schema';
import { nanotonsToString } from '../ton/nanotons';

export type LeaderboardPeriod = 'day' | 'week' | 'month' | 'all';

const POINTS_PER_WIN = 10;

@Injectable()
export class ProfileService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async stats(userId: string) {
    const rows = await this.db
      .select({
        settlement: roundSettlements,
        game: gameRounds.game,
      })
      .from(roundSettlements)
      .innerJoin(gameRounds, eq(gameRounds.id, roundSettlements.roundId))
      .where(eq(roundSettlements.userId, userId))
      .orderBy(roundSettlements.createdAt);

    let wins = 0;
    let losses = 0;
    let gamesPlayed = 0;
    let bestWinStreak = 0;
    let currentStreak = 0;
    let volume = 0n;
    let bestWin = 0n;
    let maxStake = 0n;
    const now = Date.now();
    const activity7 = Array.from({ length: 7 }, () => 0);
    const activity30 = Array.from({ length: 30 }, () => 0);
    let gamesToday = 0;

    for (const row of rows) {
      gamesPlayed += 1;
      volume += row.settlement.stakeNanotons;
      if (row.settlement.stakeNanotons > maxStake) maxStake = row.settlement.stakeNanotons;
      const net = row.settlement.payoutNanotons - row.settlement.stakeNanotons;
      if (row.settlement.outcome === 'win') {
        wins += 1;
        currentStreak += 1;
        if (currentStreak > bestWinStreak) bestWinStreak = currentStreak;
        if (net > bestWin) bestWin = net;
      } else if (row.settlement.outcome === 'loss') {
        losses += 1;
        currentStreak = 0;
      } else {
        currentStreak = 0;
      }

      const ageMs = now - row.settlement.createdAt.getTime();
      const dayIndex = Math.floor(ageMs / 86_400_000);
      if (dayIndex >= 0 && dayIndex < 7) activity7[6 - dayIndex] += 1;
      if (dayIndex >= 0 && dayIndex < 30) activity30[29 - dayIndex] += 1;
      if (dayIndex === 0) gamesToday += 1;
    }

    const decided = wins + losses;
    const leaderboard = await this.leaderboard(userId, 'all');

    return {
      rank: leaderboard.me.rank,
      wins,
      losses,
      games_played: gamesPlayed,
      win_rate_percent: decided === 0 ? 0 : Math.round((wins * 100) / decided),
      best_win_streak: bestWinStreak,
      current_win_streak: currentStreak,
      games_today: gamesToday,
      personal_volume_nanotons: nanotonsToString(volume),
      best_personal_win_nanotons: nanotonsToString(bestWin),
      max_personal_stake_nanotons: nanotonsToString(maxStake),
      activity_7: activity7,
      activity_30: activity30,
    };
  }

  async history(userId: string) {
    const rows = await this.db
      .select({
        settlement: roundSettlements,
        game: gameRounds.game,
      })
      .from(roundSettlements)
      .innerJoin(gameRounds, eq(gameRounds.id, roundSettlements.roundId))
      .where(eq(roundSettlements.userId, userId))
      .orderBy(desc(roundSettlements.createdAt), desc(roundSettlements.id))
      .limit(50);

    return {
      items: rows.map((row) => ({
        id: row.settlement.id,
        round_id: row.settlement.roundId,
        game: row.game,
        outcome: row.settlement.outcome,
        stake_nanotons: nanotonsToString(row.settlement.stakeNanotons),
        payout_nanotons: nanotonsToString(row.settlement.payoutNanotons),
        net_nanotons: nanotonsToString(row.settlement.payoutNanotons - row.settlement.stakeNanotons),
        created_at: row.settlement.createdAt.toISOString(),
      })),
    };
  }

  async leaderboard(userId: string, periodRaw: unknown) {
    const period = parsePeriod(periodRaw);
    const since = periodStart(period);
    const conditions = [eq(roundSettlements.outcome, 'win')];
    if (since) conditions.push(gte(roundSettlements.createdAt, since));

    const rows = await this.db
      .select({
        userId: roundSettlements.userId,
        displayName: users.displayName,
        wins: sql<number>`count(*)`,
      })
      .from(roundSettlements)
      .innerJoin(users, eq(users.id, roundSettlements.userId))
      .where(and(...conditions))
      .groupBy(roundSettlements.userId, users.displayName)
      .orderBy(sql`count(*) desc`, users.displayName);

    const ranked = rows.map((row, index) => ({
      rank: index + 1,
      user_id: row.userId,
      name: row.displayName,
      wins: Number(row.wins),
      points: Number(row.wins) * POINTS_PER_WIN,
    }));
    const mine = ranked.find((row) => row.user_id === userId);
    return {
      period,
      items: ranked.slice(0, 50).map(({ user_id: _userId, ...item }) => item),
      me: mine
        ? { rank: mine.rank, wins: mine.wins, points: mine.points }
        : { rank: ranked.length + 1, wins: 0, points: 0 },
    };
  }
}

function parsePeriod(value: unknown): LeaderboardPeriod {
  if (value === 'day' || value === 'week' || value === 'month' || value === 'all') return value;
  return 'week';
}

function periodStart(period: LeaderboardPeriod): Date | null {
  if (period === 'all') return null;
  const now = Date.now();
  if (period === 'day') return new Date(now - 86_400_000);
  if (period === 'week') return new Date(now - 7 * 86_400_000);
  return new Date(now - 30 * 86_400_000);
}
