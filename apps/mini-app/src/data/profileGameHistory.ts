import { useMemo } from 'react';
import { useBallSession } from '../components/ball/BallProvider';
import { useDuelSession } from '../components/duel/DuelProvider';
import { useRocketSession } from '../components/rocket/RocketProvider';
import { formatTonLabel } from '../lib/nanotons';
import type { BallHistoryItem } from './demoBall';
import type { DuelHistoryItem } from './demoDuel';
import {
  useDemoGameHistory,
  type ProfileHistoryItem,
  type ProfileHistoryStatus,
} from './demoGameHistory';
import type { GameKind } from './demoProfile';
import type { RocketHistoryItem } from './demoRocket';

const GAME_TITLES: Record<GameKind, string> = {
  rocket: 'Ракета',
  duel: 'Дуэль',
  ball: 'Игра с шаром',
};

function rocketStatus(item: RocketHistoryItem): ProfileHistoryStatus {
  if (item.outcome === 'refund') return 'refund';
  return item.outcome;
}

function ballStatus(item: BallHistoryItem): ProfileHistoryStatus {
  if (item.outcome === 'carry') return 'carry';
  if (item.outcome === 'refund') return 'refund';
  return item.outcome;
}

function fromRocket(item: RocketHistoryItem): ProfileHistoryItem {
  return {
    id: item.id,
    game: 'rocket',
    title: GAME_TITLES.rocket,
    time: item.timeLabel,
    createdAt: item.createdAt,
    status: rocketStatus(item),
    net: formatTonLabel(item.netNanotons, { withSign: true }),
  };
}

function fromDuel(item: DuelHistoryItem): ProfileHistoryItem {
  return {
    id: item.id,
    game: 'duel',
    title: GAME_TITLES.duel,
    time: item.timeLabel,
    createdAt: item.createdAt,
    status: item.outcome,
    net: formatTonLabel(item.netNanotons, { withSign: true }),
  };
}

function fromBall(item: BallHistoryItem): ProfileHistoryItem {
  return {
    id: item.id,
    game: 'ball',
    title: GAME_TITLES.ball,
    time: item.timeLabel,
    createdAt: item.createdAt,
    status: ballStatus(item),
    net: formatTonLabel(item.netNanotons, { withSign: true }),
  };
}

/**
 * История профиля: в Telegram после сессии читает серверные исходы,
 * в локальном браузере без initData остаётся demo-store.
 */
export function useProfileGameHistory(): ProfileHistoryItem[] {
  const demo = useDemoGameHistory();
  const rocket = useRocketSession();
  const ball = useBallSession();
  const duel = useDuelSession();
  const live = rocket.live || ball.live || duel.live;

  return useMemo(() => {
    if (!live) return demo;
    const items = [
      ...(rocket.live ? rocket.history.map(fromRocket) : demo.filter((row) => row.game === 'rocket')),
      ...(duel.live ? duel.history.map(fromDuel) : demo.filter((row) => row.game === 'duel')),
      ...(ball.live ? ball.history.map(fromBall) : demo.filter((row) => row.game === 'ball')),
    ];
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return items;
  }, [ball.history, ball.live, demo, duel.history, duel.live, live, rocket.history, rocket.live]);
}
