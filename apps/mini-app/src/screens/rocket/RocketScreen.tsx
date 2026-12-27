import { useCallback, useEffect, useState } from 'react';
import { useRocketSession } from '../../components/rocket/RocketProvider';
import { getSelfRocketPlayer, type RocketHistoryItem } from '../../data/demoRocket';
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

/**
 * Nested-роутер Ракеты (экраны 6–12) + Telegram BackButton.
 */
export function RocketScreen({ onExit }: RocketScreenProps) {
  const rocket = useRocketSession();
  const [section, setSection] = useState<RocketSection>('lobby');
  const [lastResult, setLastResult] = useState<RocketHistoryItem | null>(null);
  const [playRound, setPlayRound] = useState(rocket.round);

  const round = playRound ?? rocket.round;

  useEffect(() => {
    if (section === 'lobby' || section === 'history') {
      setPlayRound(null);
      return;
    }
    if (section === 'result') {
      return;
    }
    if (rocket.round && (!playRound || rocket.round.id === playRound.id)) {
      setPlayRound(rocket.round);
    }
  }, [playRound, rocket.round, section]);

  const loadRocketRound = rocket.loadRound;
  const playRoundId = playRound?.id ?? null;
  const playRoundStatus = playRound?.status ?? null;
  useEffect(() => {
    if (!playRoundId || !rocket.live) return;
    if (section !== 'waiting' && section !== 'active' && section !== 'accepted') return;
    if (rocket.round?.id === playRoundId) return;
    if (playRoundStatus === 'settled' || playRoundStatus === 'cancelled') return;
    let cancelled = false;
    const pull = () => {
      void loadRocketRound(playRoundId)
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
  }, [loadRocketRound, playRoundId, playRoundStatus, rocket.live, rocket.round?.id, section]);

  const refreshRocket = rocket.refresh;
  const goLobby = useCallback(() => {
    triggerHaptic('light');
    setLastResult(null);
    setPlayRound(null);
    setSection('lobby');
    void refreshRocket(true);
  }, [refreshRocket]);

  const handleBack = useCallback(() => {
    if (section === 'lobby') {
      onExit();
      return;
    }
    if (section === 'active') {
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

  useEffect(() => {
    const current = rocket.round;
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
