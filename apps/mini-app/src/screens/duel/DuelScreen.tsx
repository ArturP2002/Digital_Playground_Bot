import { useCallback, useEffect, useState } from 'react';
import {
  demoCancelDuel,
  demoClearActiveDuel,
  demoSetActiveDuelRoom,
  demoSettleActiveMatchIfNeeded,
  getActiveDuelRoom,
  useDemoDuel,
  type DuelHistoryItem,
  type DuelVisibility,
} from '../../data/demoDuel';
import { setTelegramBackButton, triggerHaptic } from '../../lib/telegram';
import { DuelConfirmScreen } from './DuelConfirmScreen';
import { DuelCreateScreen } from './DuelCreateScreen';
import { DuelHistoryScreen } from './DuelHistoryScreen';
import { DuelJoinScreen } from './DuelJoinScreen';
import { DuelLobbyScreen } from './DuelLobbyScreen';
import { DuelPlayScreen } from './DuelPlayScreen';
import { DuelPrivateRoomScreen } from './DuelPrivateRoomScreen';
import { DuelResultScreen } from './DuelResultScreen';
import { DuelWaitingScreen } from './DuelWaitingScreen';

export type DuelSection =
  | 'lobby'
  | 'create'
  | 'private'
  | 'waiting'
  | 'join'
  | 'confirm'
  | 'play'
  | 'result'
  | 'history';

export interface DuelScreenProps {
  onExit: () => void;
}

/**
 * Nested-роутер Дуэли (экраны 13–20) + Telegram BackButton.
 */
export function DuelScreen({ onExit }: DuelScreenProps) {
  const duel = useDemoDuel();
  const [section, setSection] = useState<DuelSection>('lobby');
  const [joinRoomId, setJoinRoomId] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<DuelHistoryItem | null>(null);

  const activeRoom = getActiveDuelRoom(duel);

  const goLobby = useCallback(() => {
    triggerHaptic('light');
    demoClearActiveDuel();
    setJoinRoomId(null);
    setLastResult(null);
    setSection('lobby');
  }, []);

  const handleBack = useCallback(() => {
    if (section === 'lobby') {
      onExit();
      return;
    }
    if (section === 'play') {
      // Во время матча назад блокируем уходом в лобби без settle — матч сам завершится.
      return;
    }
    if (section === 'result') {
      goLobby();
      return;
    }
    if (section === 'history' || section === 'create' || section === 'join') {
      setSection('lobby');
      return;
    }
    if (
      section === 'private' ||
      section === 'waiting' ||
      section === 'confirm'
    ) {
      goLobby();
      return;
    }
    setSection('lobby');
  }, [section, onExit, goLobby]);

  useEffect(() => {
    if (section === 'lobby') {
      return setTelegramBackButton(true, () => {
        triggerHaptic('light');
        onExit();
      });
    }
    if (section === 'play') {
      return setTelegramBackButton(false);
    }
    return setTelegramBackButton(true, handleBack);
  }, [section, onExit, handleBack]);

  // Если матч уже settled (например после visibilitychange), перейти к результату.
  useEffect(() => {
    if (section !== 'play' || !activeRoom || activeRoom.status !== 'settled') return;
    if (lastResult?.roomId === activeRoom.id) {
      setSection('result');
      return;
    }
    const hist = duel.history.find((h) => h.roomId === activeRoom.id);
    if (hist) {
      setLastResult(hist);
      setSection('result');
    }
  }, [section, activeRoom, lastResult, duel.history]);

  // Уход с вкладки / размонтирование DuelScreen mid-match → settle, не оставлять locked.
  // На StrictMode-remount в лобби активной running-комнаты ещё нет — no-op.
  useEffect(() => {
    return () => {
      demoSettleActiveMatchIfNeeded();
    };
  }, []);

  const cancelActive = () => {
    if (activeRoom && activeRoom.status !== 'settled' && activeRoom.status !== 'cancelled') {
      demoCancelDuel(activeRoom.id);
    }
    goLobby();
  };

  const resumeRoom = (roomId: string) => {
    demoSetActiveDuelRoom(roomId);
    const room = duel.rooms.find((r) => r.id === roomId);
    if (!room) return;
    triggerHaptic('light');
    if (room.status === 'confirm') {
      setSection('confirm');
      return;
    }
    if (room.visibility === 'private' && room.status === 'waiting' && !room.opponent) {
      setSection('private');
      return;
    }
    if (room.status === 'waiting' || room.status === 'open') {
      setSection('waiting');
      return;
    }
    if (room.status === 'running' || room.status === 'locked') {
      setSection('play');
      return;
    }
    if (room.status === 'settled') {
      const hist = duel.history.find((h) => h.roomId === roomId);
      if (hist) {
        setLastResult(hist);
        setSection('result');
      } else {
        setSection('lobby');
      }
    }
  };

  if (section === 'create') {
    return (
      <DuelCreateScreen
        onBack={() => setSection('lobby')}
        onCreated={(_roomId, visibility: DuelVisibility) => {
          setSection(visibility === 'private' ? 'private' : 'waiting');
        }}
      />
    );
  }

  if (section === 'join' && joinRoomId) {
    return (
      <DuelJoinScreen
        roomId={joinRoomId}
        onBack={() => {
          setJoinRoomId(null);
          setSection('lobby');
        }}
        onJoined={() => setSection('confirm')}
      />
    );
  }

  if (section === 'private' && activeRoom) {
    return (
      <DuelPrivateRoomScreen
        room={activeRoom}
        onBack={goLobby}
        onContinueWaiting={() => setSection('waiting')}
        onCancel={cancelActive}
      />
    );
  }

  if (section === 'waiting' && activeRoom) {
    return (
      <DuelWaitingScreen
        room={activeRoom}
        onBack={goLobby}
        onOpponentJoined={() => setSection('confirm')}
        onCancel={cancelActive}
      />
    );
  }

  if (section === 'confirm' && activeRoom) {
    return (
      <DuelConfirmScreen
        room={activeRoom}
        onBack={goLobby}
        onConfirmed={() => setSection('play')}
        onCancel={cancelActive}
      />
    );
  }

  if (section === 'play' && activeRoom) {
    return (
      <DuelPlayScreen
        room={activeRoom}
        onSettled={(item) => {
          setLastResult(item);
          setSection('result');
        }}
      />
    );
  }

  if (section === 'result' && lastResult) {
    return (
      <DuelResultScreen
        room={activeRoom}
        historyItem={lastResult}
        onNewDuel={() => {
          demoClearActiveDuel();
          setLastResult(null);
          setSection('create');
        }}
        onOpenHistory={() => {
          setSection('history');
        }}
        onBackToLobby={goLobby}
      />
    );
  }

  if (section === 'history') {
    return (
      <DuelHistoryScreen
        onBack={() => setSection(lastResult ? 'result' : 'lobby')}
        initialFairnessRoomId={null}
      />
    );
  }

  return (
    <DuelLobbyScreen
      onBack={onExit}
      onCreate={() => setSection('create')}
      onJoin={(roomId) => {
        setJoinRoomId(roomId);
        setSection('join');
      }}
      onOpenHistory={() => setSection('history')}
      onResumeRoom={resumeRoom}
    />
  );
}
