/**
 * Сводная история игр для Профиля: живые demo-stores Ракеты, Дуэли и Шара.
 */

import { useSyncExternalStore } from 'react';
import { formatTonLabel } from '../lib/nanotons';
import { getDemoBallSnapshot, subscribeDemoBall, type BallHistoryItem } from './demoBall';
import { getDemoDuelSnapshot, subscribeDemoDuel, type DuelHistoryItem } from './demoDuel';
import type { DemoHistoryItem, GameKind } from './demoProfile';
import {
  getDemoRocketSnapshot,
  subscribeDemoRocket,
  type RocketHistoryItem,
} from './demoRocket';

export type ProfileHistoryStatus = DemoHistoryItem['status'] | 'refund' | 'carry';

export interface ProfileHistoryItem {
  id: string;
  game: GameKind;
  title: string;
  time: string;
  createdAt: string;
  status: ProfileHistoryStatus;
  net: string;
}

const GAME_TITLES: Record<GameKind, string> = {
  rocket: 'Ракета',
  duel: 'Дуэль',
  ball: 'Игра с шаром',
};

let cached: ProfileHistoryItem[] = [];
let lastRocket: RocketHistoryItem[] | null = null;
let lastDuel: DuelHistoryItem[] | null = null;
let lastBall: BallHistoryItem[] | null = null;

function rocketStatus(item: RocketHistoryItem): ProfileHistoryStatus {
  if (item.outcome === 'refund') return 'refund';
  return item.outcome;
}

function ballStatus(item: BallHistoryItem): ProfileHistoryStatus {
  if (item.outcome === 'carry') return 'carry';
  if (item.outcome === 'refund') return 'refund';
  return item.outcome;
}

function rebuildHistory(): ProfileHistoryItem[] {
  const rocket = getDemoRocketSnapshot().history;
  const duel = getDemoDuelSnapshot().history;
  const ball = getDemoBallSnapshot().history;
  if (rocket === lastRocket && duel === lastDuel && ball === lastBall) {
    return cached;
  }

  const items: ProfileHistoryItem[] = [
    ...rocket.map((item) => ({
      id: item.id,
      game: 'rocket' as const,
      title: GAME_TITLES.rocket,
      time: item.timeLabel,
      createdAt: item.createdAt,
      status: rocketStatus(item),
      net: formatTonLabel(item.netNanotons, { withSign: true }),
    })),
    ...duel.map((item) => ({
      id: item.id,
      game: 'duel' as const,
      title: GAME_TITLES.duel,
      time: item.timeLabel,
      createdAt: item.createdAt,
      status: item.outcome,
      net: formatTonLabel(item.netNanotons, { withSign: true }),
    })),
    ...ball.map((item) => ({
      id: item.id,
      game: 'ball' as const,
      title: GAME_TITLES.ball,
      time: item.timeLabel,
      createdAt: item.createdAt,
      status: ballStatus(item),
      net: formatTonLabel(item.netNanotons, { withSign: true }),
    })),
  ];

  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  lastRocket = rocket;
  lastDuel = duel;
  lastBall = ball;
  cached = items;
  return cached;
}

export function getDemoGameHistorySnapshot(): ProfileHistoryItem[] {
  return rebuildHistory();
}

export function subscribeDemoGameHistory(listener: () => void): () => void {
  const unsubRocket = subscribeDemoRocket(listener);
  const unsubDuel = subscribeDemoDuel(listener);
  const unsubBall = subscribeDemoBall(listener);
  return () => {
    unsubRocket();
    unsubDuel();
    unsubBall();
  };
}

export function useDemoGameHistory(): ProfileHistoryItem[] {
  return useSyncExternalStore(
    subscribeDemoGameHistory,
    getDemoGameHistorySnapshot,
    getDemoGameHistorySnapshot,
  );
}
