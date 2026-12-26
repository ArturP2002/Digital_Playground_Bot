import { useCallback, useEffect, useState } from 'react';
import {
  demoClearSettledRocketRound,
  demoEnsureOpenRocketRound,
  demoSettleActiveRocketIfNeeded,
  getCurrentRocketRound,
  getSelfRocketPlayer,
  useDemoRocket,
  type RocketHistoryItem,
} from '../../data/demoRocket';
import { setTelegramBackButton, triggerHaptic } from '../../lib/telegram';
import { RocketAcceptedScreen } from './RocketAcceptedScreen';
import { RocketActiveScreen } from './RocketActiveScreen';
import { RocketHistoryScreen } from './RocketHistoryScreen';
import { RocketLobbyScreen } from './RocketLobbyScreen';
import { RocketResultScreen } from './RocketResultScreen';
import { RocketWaitingScreen } from './RocketWaitingScreen';

export type RocketSection =
  | 'lobby'
  | 'accepted'
  | 'waiting'
  | 'active'
  | 'result'
  | 'history';

export interface RocketScreenProps {
  onExit: () => void;
}

/** Счётчик монтирований — отличить StrictMode remount от реального unmount. */
let rocketUnmountGen = 0;

/**
 * Nested-роутер Ракеты (экраны 6–12) + Telegram BackButton.
 */
export function RocketScreen({ onExit }: RocketScreenProps) {
  const rocket = useDemoRocket();
  const [section, setSection] = useState<RocketSection>('lobby');
  const [lastResult, setLastResult] = useState<RocketHistoryItem | null>(null);

  const round = getCurrentRocketRound(rocket);

  useEffect(() => {
    demoEnsureOpenRocketRound();
  }, []);

  const goLobby = useCallback(() => {
    triggerHaptic('light');
    demoClearSettledRocketRound();
    demoEnsureOpenRocketRound();
    setLastResult(null);
    setSection('lobby');
  }, []);

  const handleBack = useCallback(() => {
    if (section === 'lobby') {
      onExit();
      return;
    }
    if (section === 'active') {
      // Во время полёта назад не уходим — ждём краш / settle.
      return;
    }
    if (section === 'result') {
      goLobby();
      return;
    }
    if (section === 'history') {
      setSection(lastResult ? 'result' : 'lobby');
      return;
    }
    if (section === 'accepted' || section === 'waiting') {
      goLobby();
      return;
    }
    setSection('lobby');
  }, [section, onExit, goLobby, lastResult]);

  useEffect(() => {
    if (section === 'lobby') {
      return setTelegramBackButton(true, () => {
        triggerHaptic('light');
        onExit();
      });
    }
    if (section === 'active') {
      return setTelegramBackButton(false);
    }
    return setTelegramBackButton(true, handleBack);
  }, [section, onExit, handleBack]);

  // Однократный resume при входе в поток, если уже в активном раунде.
  useEffect(() => {
    const current = getCurrentRocketRound();
    if (!current) return;
    const self = getSelfRocketPlayer(current);
    if (!self) return;
    if (current.status === 'running') {
      setSection('active');
      return;
    }
    if (current.status === 'locked' || current.status === 'open') {
      setSection('waiting');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только при монтировании
  }, []);

  // Уход с вкладки / размонтирование mid-flight → settle, не оставлять locked.
  // Microtask + generation: StrictMode remount не должен досрочно крашить раунд.
  useEffect(() => {
    rocketUnmountGen += 1;
    const gen = rocketUnmountGen;
    return () => {
      queueMicrotask(() => {
        if (rocketUnmountGen === gen) {
          demoSettleActiveRocketIfNeeded();
        }
      });
    };
  }, []);

  if (section === 'accepted' && round) {
    return (
      <RocketAcceptedScreen
        round={round}
        onContinue={() => setSection('waiting')}
        onBack={goLobby}
      />
    );
  }

  if (section === 'waiting' && round) {
    return (
      <RocketWaitingScreen
        round={round}
        onBack={goLobby}
        onReadyToFly={() => setSection('active')}
        onCancel={goLobby}
      />
    );
  }

  if (section === 'active' && round) {
    return (
      <RocketActiveScreen
        round={round}
        onSettled={(item) => {
          setLastResult(item);
          setSection('result');
        }}
      />
    );
  }

  if (section === 'result' && lastResult) {
    return (
      <RocketResultScreen
        round={round}
        historyItem={lastResult}
        onNewRound={() => {
          goLobby();
        }}
        onOpenHistory={() => setSection('history')}
        onBackToLobby={goLobby}
      />
    );
  }

  if (section === 'history') {
    return (
      <RocketHistoryScreen
        onBack={() => setSection(lastResult ? 'result' : 'lobby')}
      />
    );
  }

  return (
    <RocketLobbyScreen
      onBack={onExit}
      onStakePlaced={() => setSection('accepted')}
      onOpenHistory={() => setSection('history')}
      onResumeWaiting={() => setSection('waiting')}
      onResumeActive={() => setSection('active')}
    />
  );
}
