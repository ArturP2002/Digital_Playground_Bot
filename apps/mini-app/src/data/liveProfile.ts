import { useEffect, useState } from 'react';
import {
  fetchProfileLeaderboard,
  fetchProfileStats,
  getStoredSessionToken,
  type LiveLeaderboard,
  type LiveProfileStats,
} from '../lib/api';
import { formatNanotons } from '../lib/nanotons';
import { nanotonsFromApi } from '../lib/tonPayload';
import {
  DEMO_ACHIEVEMENTS,
  DEMO_ACTIVITY_7,
  DEMO_ACTIVITY_30,
  DEMO_CURRENT_PLAYER_POINTS,
  DEMO_LEADERBOARD,
  DEMO_PROFILE,
  type DemoAchievement,
  type LeaderboardPeriod,
} from './demoProfile';

export interface ProfileStatsView {
  live: boolean;
  rank: number;
  wins: number;
  losses: number;
  gamesPlayed: number;
  winRatePercent: number;
  bestWinStreak: number;
  currentWinStreak: number;
  gamesToday: number;
  personalVolumeTon: string;
  bestPersonalWinTon: string;
  maxPersonalStakeTon: string;
  activity7: number[];
  activity30: number[];
}

export interface LeaderboardView {
  live: boolean;
  leaders: Array<{ rank: number; name: string; wins: number; points: number }>;
  me: { rank: number; wins: number; points: number };
}

function demoStats(): ProfileStatsView {
  return {
    live: false,
    rank: DEMO_PROFILE.rank,
    wins: DEMO_PROFILE.wins,
    losses: DEMO_PROFILE.losses,
    gamesPlayed: DEMO_PROFILE.gamesPlayed,
    winRatePercent: DEMO_PROFILE.winRatePercent,
    bestWinStreak: DEMO_PROFILE.bestWinStreak,
    currentWinStreak: 5,
    gamesToday: 8,
    personalVolumeTon: DEMO_PROFILE.personalVolumeTon,
    bestPersonalWinTon: DEMO_PROFILE.bestPersonalWinTon,
    maxPersonalStakeTon: DEMO_PROFILE.maxPersonalStakeTon,
    activity7: [...DEMO_ACTIVITY_7],
    activity30: [...DEMO_ACTIVITY_30],
  };
}

function fromLiveStats(stats: LiveProfileStats): ProfileStatsView {
  return {
    live: true,
    rank: stats.rank,
    wins: stats.wins,
    losses: stats.losses,
    gamesPlayed: stats.games_played,
    winRatePercent: stats.win_rate_percent,
    bestWinStreak: stats.best_win_streak,
    currentWinStreak: stats.current_win_streak,
    gamesToday: stats.games_today,
    personalVolumeTon: formatNanotons(nanotonsFromApi(stats.personal_volume_nanotons)),
    bestPersonalWinTon: formatNanotons(nanotonsFromApi(stats.best_personal_win_nanotons)),
    maxPersonalStakeTon: formatNanotons(nanotonsFromApi(stats.max_personal_stake_nanotons)),
    activity7: stats.activity_7,
    activity30: stats.activity_30,
  };
}

export function useProfileStats(): ProfileStatsView {
  const [stats, setStats] = useState<ProfileStatsView>(() =>
    getStoredSessionToken()
      ? {
          ...demoStats(),
          live: true,
          rank: 0,
          wins: 0,
          losses: 0,
          gamesPlayed: 0,
          winRatePercent: 0,
          bestWinStreak: 0,
          currentWinStreak: 0,
          gamesToday: 0,
          personalVolumeTon: '0.00',
          bestPersonalWinTon: '0.00',
          maxPersonalStakeTon: '0.00',
          activity7: [0, 0, 0, 0, 0, 0, 0],
          activity30: Array.from({ length: 30 }, () => 0),
        }
      : demoStats(),
  );

  useEffect(() => {
    if (!getStoredSessionToken()) {
      setStats(demoStats());
      return;
    }
    let cancelled = false;
    void fetchProfileStats()
      .then((live) => {
        if (!cancelled) setStats(fromLiveStats(live));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return stats;
}

export function useProfileLeaderboard(period: LeaderboardPeriod): LeaderboardView {
  const [view, setView] = useState<LeaderboardView>(() =>
    getStoredSessionToken()
      ? { live: true, leaders: [], me: { rank: 0, wins: 0, points: 0 } }
      : { live: false, leaders: DEMO_LEADERBOARD[period], me: DEMO_CURRENT_PLAYER_POINTS[period] },
  );

  useEffect(() => {
    if (!getStoredSessionToken()) {
      setView({ live: false, leaders: DEMO_LEADERBOARD[period], me: DEMO_CURRENT_PLAYER_POINTS[period] });
      return;
    }
    let cancelled = false;
    void fetchProfileLeaderboard(period)
      .then((live: LiveLeaderboard) => {
        if (!cancelled) setView({ live: true, leaders: live.items, me: live.me });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [period]);

  return view;
}

export function achievementsFromStats(stats: ProfileStatsView, duelWins: number, rocketStreak: number): DemoAchievement[] {
  if (!stats.live) return DEMO_ACHIEVEMENTS;
  return [
    {
      id: 'duel-master',
      title: 'Мастер дуэлей',
      description: 'Выиграй 50 дуэлей',
      progressLabel: `${Math.min(duelWins, 50)} / 50`,
      progress: Math.min(1, duelWins / 50),
      unlocked: duelWins >= 50,
      badgeSrc: '/assets/profile/badge-master.webp',
    },
    {
      id: 'rocket-winner',
      title: 'Серийный победитель',
      description: 'Выиграй 5 партий Ракеты подряд',
      progressLabel: `${Math.min(rocketStreak, 5)} / 5`,
      progress: Math.min(1, rocketStreak / 5),
      unlocked: rocketStreak >= 5,
      badgeSrc: '/assets/profile/badge-rocket.webp',
    },
    {
      id: 'game-lover',
      title: 'Сотня матчей',
      description: 'Сыграй 100 матчей',
      progressLabel: `${Math.min(stats.gamesPlayed, 100)} / 100`,
      progress: Math.min(1, stats.gamesPlayed / 100),
      unlocked: stats.gamesPlayed >= 100,
      badgeSrc: '/assets/profile/badge-heart.webp',
    },
    {
      id: 'leader',
      title: 'Легенда рейтинга',
      description: 'Войдите в десятку лучших',
      progressLabel: stats.rank > 0 && stats.rank <= 10 ? 'в десятке' : 'вне десятки',
      progress: stats.rank > 0 && stats.rank <= 10 ? 1 : Math.max(0.05, 10 / Math.max(stats.rank, 10)),
      unlocked: stats.rank > 0 && stats.rank <= 10,
      badgeSrc: '/assets/profile/profile-trophy.webp',
    },
  ];
}
