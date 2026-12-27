import { useCallback, useEffect, useState } from 'react';
import { useBallSession } from '../../components/ball/BallProvider';
import {
  demoClearSettledBallRound,
  demoEnsureOpenBallRound,
  getSelfBallPlayer,
  type BallHistoryItem,
  type BallRound,
} from '../../data/demoBall';
import { setTelegramBackButton, triggerHaptic } from '../../lib/telegram';
import { BallBettingScreen } from './BallBettingScreen';
import { BallHistoryScreen } from './BallHistoryScreen';
import { BallLobbyScreen } from './BallLobbyScreen';
import { BallResultScreen } from './BallResultScreen';
import { BallSectorsScreen } from './BallSectorsScreen';
import { BallSpinScreen } from './BallSpinScreen';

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
  const ball = useBallSession();
  const [section, setSection] = useState<BallSection>('lobby');
  const [lastResult, setLastResult] = useState<BallHistoryItem | null>(null);
  const [playRound, setPlayRound] = useState<BallRound | null>(ball.round);

  const round = playRound ?? ball.round;

  useEffect(() => {
    if (!ball.live) demoEnsureOpenBallRound();
  }, [ball.live]);

  useEffect(() => {
    if (section === 'lobby' || section === 'history') {
      setPlayRound(null);
      return;
    }
    if (section === 'result') {
      return;
    }
    if (ball.round && (!playRound || ball.round.id === playRound.id)) {
      setPlayRound(ball.round);
    }
  }, [ball.round, playRound, section]);

  const loadBallRound = ball.loadRound;
  const playRoundId = playRound?.id ?? null;
  const playRoundStatus = playRound?.status ?? null;
  useEffect(() => {
    if (!playRoundId || !ball.live) return;
    if (section !== 'betting' && section !== 'spin') return;
    if (ball.round?.id === playRoundId) return;
    if (playRoundStatus === 'settled' || playRoundStatus === 'cancelled') return;
    let cancelled = false;
    const pull = () => {
      void loadBallRound(playRoundId)
        .then((next) => {
          if (!cancelled) setPlayRound(next);
        })
        .catch(() => undefined);
    };
    pull();
    const timer = window.setInterval(pull, 400);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [ball.live, ball.round?.id, loadBallRound, playRoundId, playRoundStatus, section]);

  const refreshBall = ball.refresh;
  const goLobby = useCallback(() => {
    triggerHaptic('light');
    if (!ball.live) {
      demoClearSettledBallRound();
      demoEnsureOpenBallRound();
    } else {
      void refreshBall(true);
    }
    setLastResult(null);
    setPlayRound(null);
    setSection('lobby');
  }, [ball.live, refreshBall]);

  const handleBack = useCallback(() => {
    if (section === 'lobby') {
      onExit();
      return;
    }
    if (section === 'spin') {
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

  useEffect(() => {
    const current = ball.round;
    if (!current) return;
    const self = getSelfBallPlayer(current);
    if (!self) return;
    if (current.status === 'running') {
      setPlayRound(current);
      setSection('spin');
      return;
    }
    if (current.status === 'locked' || current.status === 'open') {
      setPlayRound(current);
      setSection('betting');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только при монтировании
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
