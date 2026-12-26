/**
 * Демо-данные профиля и каталога игр для показа Mini App без backend.
 * Баланс TON — в `demoWallet` (целочисленные nanotons).
 */

export const DEMO_PROFILE = {
  rank: 24,
  wins: 28,
  losses: 11,
  gamesPlayed: 39,
  winRatePercent: 72,
  bestWinStreak: 8,
  maxPersonalStakeTon: '5.00',
  personalVolumeTon: '48.00',
  bestPersonalWinTon: '12.40',
  isVipCosmetic: true,
} as const;

export type GameKind = 'rocket' | 'duel' | 'ball';

export interface DemoHistoryItem {
  id: string;
  game: GameKind;
  title: string;
  time: string;
  status: 'win' | 'loss';
  net: string;
}

export const DEMO_HISTORY: DemoHistoryItem[] = [
  {
    id: 'h1',
    game: 'rocket',
    title: 'Ракета',
    time: 'Сегодня, 12:30',
    status: 'win',
    net: '+3.40 TON',
  },
  {
    id: 'h2',
    game: 'duel',
    title: 'Дуэль',
    time: 'Сегодня, 11:47',
    status: 'loss',
    net: '−1.00 TON',
  },
  {
    id: 'h3',
    game: 'ball',
    title: 'Игра с шаром',
    time: 'Вчера, 22:15',
    status: 'win',
    net: '+5.80 TON',
  },
  {
    id: 'h4',
    game: 'rocket',
    title: 'Ракета',
    time: 'Вчера, 21:03',
    status: 'win',
    net: '+2.40 TON',
  },
  {
    id: 'h5',
    game: 'duel',
    title: 'Дуэль',
    time: 'Вчера, 20:11',
    status: 'loss',
    net: '−0.50 TON',
  },
];

export type LeaderboardPeriod = 'day' | 'week' | 'month' | 'all';

export interface DemoLeader {
  rank: number;
  name: string;
  wins: number;
  points: number;
}

const LEADERS_ALL: DemoLeader[] = [
  { rank: 1, name: 'CryptoFox', wins: 142, points: 1420 },
  { rank: 2, name: 'Player_3491', wins: 118, points: 1180 },
  { rank: 3, name: 'AlexWin', wins: 104, points: 1040 },
  { rank: 4, name: 'MoonCat', wins: 91, points: 910 },
  { rank: 5, name: 'NeonWolf', wins: 76, points: 760 },
  { rank: 6, name: 'SuperGame', wins: 70, points: 700 },
];

/**
 * Демо-таблица лидеров. Критерий одинаковый для всех периодов: очки за победы.
 */
export const DEMO_LEADERBOARD: Record<LeaderboardPeriod, DemoLeader[]> = {
  day: [
    { rank: 1, name: 'MoonCat', wins: 6, points: 60 },
    { rank: 2, name: 'CryptoFox', wins: 5, points: 50 },
    { rank: 3, name: 'NeonWolf', wins: 4, points: 40 },
    { rank: 4, name: 'AlexWin', wins: 3, points: 30 },
    { rank: 5, name: 'Player_3491', wins: 2, points: 20 },
  ],
  week: [
    { rank: 1, name: 'CryptoFox', wins: 28, points: 280 },
    { rank: 2, name: 'AlexWin', wins: 24, points: 240 },
    { rank: 3, name: 'Player_3491', wins: 21, points: 210 },
    { rank: 4, name: 'MoonCat', wins: 18, points: 180 },
    { rank: 5, name: 'SuperGame', wins: 14, points: 140 },
  ],
  month: [
    { rank: 1, name: 'Player_3491', wins: 64, points: 640 },
    { rank: 2, name: 'CryptoFox', wins: 59, points: 590 },
    { rank: 3, name: 'AlexWin', wins: 51, points: 510 },
    { rank: 4, name: 'NeonWolf', wins: 44, points: 440 },
    { rank: 5, name: 'MoonCat', wins: 39, points: 390 },
  ],
  all: LEADERS_ALL,
};

export const DEMO_CURRENT_PLAYER_POINTS: Record<LeaderboardPeriod, { rank: number; wins: number; points: number }> =
  {
    day: { rank: 12, wins: 2, points: 20 },
    week: { rank: 9, wins: 8, points: 80 },
    month: { rank: 18, wins: 16, points: 160 },
    all: { rank: 24, wins: 28, points: 280 },
  };

export interface DemoAchievement {
  id: string;
  title: string;
  description: string;
  progressLabel: string;
  progress: number;
  unlocked: boolean;
  badgeSrc: string;
}

export const DEMO_ACHIEVEMENTS: DemoAchievement[] = [
  {
    id: 'duel-master',
    title: 'Мастер дуэлей',
    description: 'Выиграй 50 дуэлей',
    progressLabel: '28 / 50',
    progress: 0.56,
    unlocked: true,
    badgeSrc: '/assets/profile/badge-master.webp',
  },
  {
    id: 'rocket-winner',
    title: 'Серийный победитель',
    description: 'Выиграй 5 партий Ракеты подряд',
    progressLabel: '5 / 5',
    progress: 1,
    unlocked: true,
    badgeSrc: '/assets/profile/badge-rocket.webp',
  },
  {
    id: 'game-lover',
    title: 'Сотня матчей',
    description: 'Сыграй 100 матчей',
    progressLabel: '39 / 100',
    progress: 0.39,
    unlocked: false,
    badgeSrc: '/assets/profile/badge-heart.webp',
  },
  {
    id: 'leader',
    title: 'Легенда рейтинга',
    description: 'Войдите в десятку лучших',
    progressLabel: 'вне десятки',
    progress: 0.4,
    unlocked: false,
    badgeSrc: '/assets/profile/profile-trophy.webp',
  },
];

export const DEMO_ACTIVITY_7 = [4, 7, 3, 8, 5, 9, 6];
export const DEMO_ACTIVITY_30 = [
  3, 5, 2, 6, 4, 8, 7, 5, 4, 6, 9, 3, 5, 7, 8, 4, 6, 5, 7, 9, 4, 3, 6, 8, 5, 7, 4, 6, 8, 5,
];

export const GAME_TITLES: Record<GameKind, string> = {
  rocket: 'Ракета',
  duel: 'Дуэль',
  ball: 'Игра с шаром',
};
