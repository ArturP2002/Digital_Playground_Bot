import { useCallback, useEffect, useState } from 'react';
import {
  demoClearSettledBallRound,
  demoEnsureOpenBallRound,
  demoSettleActiveBallIfNeeded,
  getCurrentBallRound,
  getSelfBallPlayer,
  useDemoBall,
  type BallHistoryItem,
} from '../../data/demoBall';
import { setTelegramBackButton, triggerHaptic } from '../../lib/telegram';
import { BallBettingScreen } from './BallBettingScreen';
import { BallHistoryScreen } from './BallHistoryScreen';
import { BallLobbyScreen } from './BallLobbyScreen';
import { BallResultScreen } from './BallResultScreen';
import { BallSectorsScreen } from './BallSectorsScreen';
import { BallSpinScreen } from './BallSpinScreen';

/** Счётчик монтирований — отличить StrictMode remount от реального unmount. */
let ballUnmountGen = 0;

export type BallSection =
  | 'lobby'
  | 'sectors'
  | 'betting'
  | 'spin'
  | 'result'
  | 'history';

export interface BallScreenProps {
  onExit: () => void;
}

/**
 * Nested-роутер «Игры с шаром» (экраны 21–28) + Telegram BackButton.
 */
export function BallScreen({ onExit }: BallScreenProps) {
  const ball = useDemoBall();
  const [section, setSection] = useState<BallSection>('lobby');
  const [lastResult, setLastResult] = useState<BallHistoryItem | null>(null);

  const round = getCurrentBallRound(ball);

  useEffect(() => {
    demoEnsureOpenBallRound();
  }, []);

  const goLobby = useCallback(() => {
    triggerHaptic('light');
    demoClearSettledBallRound();
    demoEnsureOpenBallRound();
    setLastResult(null);
    setSection('lobby');
  }, []);

  const handleBack = useCallback(() => {
    if (section === 'lobby') {
      onExit();
      return;
    }
    if (section === 'spin') {
      // Во время вращения назад не уходим.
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
    if (section === 'sectors' || section === 'betting') {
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
    if (section === 'spin') {
      return setTelegramBackButton(false);
    }
    return setTelegramBackButton(true, handleBack);
  }, [section, onExit, handleBack]);

  // Resume при входе, если уже в активном раунде.
  useEffect(() => {
    const current = getCurrentBallRound();
    if (!current) return;
    const self = getSelfBallPlayer(current);
    if (!self) return;
    if (current.status === 'running') {
      setSection('spin');
      return;
    }
    if (current.status === 'locked' || current.status === 'open') {
      setSection('betting');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только при монтировании
  }, []);

  // Уход с вкладки mid-spin → settle, не оставлять locked.
  useEffect(() => {
    ballUnmountGen += 1;
    const gen = ballUnmountGen;
    return () => {
      queueMicrotask(() => {
        if (ballUnmountGen === gen) {
          demoSettleActiveBallIfNeeded();
        }
      });
    };
  }, []);

  if (section === 'sectors') {
    return (
      <BallSectorsScreen
        onBack={goLobby}
        onStakePlaced={() => setSection('betting')}
      />
    );
  }

  if (section === 'betting' && round) {
    return (
      <BallBettingScreen
        round={round}
        onBack={goLobby}
        onReadyToSpin={() => setSection('spin')}
        onCancel={goLobby}
      />
    );
  }

  if (section === 'spin' && round) {
    return (
      <BallSpinScreen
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
      <BallResultScreen
        round={round}
        historyItem={lastResult}
        onNewRound={goLobby}
        onOpenHistory={() => setSection('history')}
        onBackToLobby={goLobby}
      />
    );
  }

  if (section === 'history') {
    return (
      <BallHistoryScreen
        onBack={() => setSection(lastResult ? 'result' : 'lobby')}
      />
    );
  }

  return (
    <BallLobbyScreen
      onBack={onExit}
      onStart={() => setSection('sectors')}
      onOpenHistory={() => setSection('history')}
      onResumeBetting={() => setSection('betting')}
      onResumeSpin={() => setSection('spin')}
    />
  );
}
