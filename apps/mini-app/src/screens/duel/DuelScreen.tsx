import { useCallback, useEffect, useState } from 'react';
import { useDuelSession } from '../../components/duel/DuelProvider';
import { demoSettleActiveMatchIfNeeded, type DuelHistoryItem, type DuelVisibility } from '../../data/demoDuel';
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
  initialInvite?: string | null;
}

/**
 * Nested-роутер Дуэли (экраны 13–20) + Telegram BackButton.
 */
export function DuelScreen({ onExit, initialInvite = null }: DuelScreenProps) {
  const duel = useDuelSession();
  const [section, setSection] = useState<DuelSection>('lobby');
  const [joinRoomId, setJoinRoomId] = useState<string | null>(null);
  const [inviteToken, setInviteToken] = useState<string | null>(initialInvite);
  const [lastResult, setLastResult] = useState<DuelHistoryItem | null>(null);

  const activeRoom = duel.activeRoom;

  const goLobby = useCallback(() => {
    triggerHaptic('light');
    duel.setActive(null);
    setJoinRoomId(null);
    setInviteToken(null);
    setLastResult(null);
    setSection('lobby');
  }, [duel]);

  const cancelActive = useCallback(() => {
    const room = activeRoom;
    void (async () => {
      if (
        room &&
        room.status !== 'settled' &&
        room.status !== 'cancelled' &&
        room.status !== 'running' &&
        room.status !== 'locked'
      ) {
        try {
          await duel.cancel(room.id);
        } catch {
          // Timeout or the other player may have already closed the room.
        }
      }
      goLobby();
    })();
  }, [activeRoom, duel, goLobby]);

  const handleBack = useCallback(() => {
    if (section === 'lobby') {
      onExit();
      return;
    }
    if (section === 'play') {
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
    if (section === 'private' || section === 'waiting' || section === 'confirm') {
      cancelActive();
      return;
    }
    setSection('lobby');
  }, [section, onExit, goLobby, cancelActive]);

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

  useEffect(() => {
    if (!initialInvite) return;
    let cancelled = false;
    void duel
      .loadInvite(initialInvite)
      .then((room) => {
        if (cancelled) return;
        if (room.creator.isSelf) {
          duel.setActive(room.id);
          setSection(room.visibility === 'private' && !room.opponent ? 'private' : 'waiting');
          return;
        }
        if (room.opponent?.isSelf) {
          duel.setActive(room.id);
          setSection(room.status === 'confirm' ? 'confirm' : room.status === 'running' || room.status === 'locked' ? 'play' : 'waiting');
          return;
        }
        setInviteToken(initialInvite);
        setJoinRoomId(room.id);
        setSection('join');
      })
      .catch(() => {
        if (!cancelled) setSection('lobby');
      });
    return () => {
      cancelled = true;
    };
  }, [duel, initialInvite]);

  useEffect(() => {
    if (!activeRoom) return;
    if (
      activeRoom.status === 'cancelled' &&
      (section === 'waiting' || section === 'private' || section === 'confirm' || section === 'play')
    ) {
      goLobby();
      return;
    }
    if ((section === 'waiting' || section === 'private') && activeRoom.opponent) {
      setSection('confirm');
    }
    if (section === 'confirm' && (activeRoom.status === 'running' || activeRoom.status === 'locked')) {
      setSection('play');
    }
  }, [activeRoom, section, goLobby]);

  useEffect(() => {
    return () => {
      if (!duel.live) demoSettleActiveMatchIfNeeded();
    };
  }, [duel.live]);

  const openRoomSection = (room: NonNullable<typeof activeRoom>) => {
    triggerHaptic('light');
    if (room.status === 'cancelled') {
      goLobby();
      return;
    }
    if (room.status === 'confirm') {
      setSection('confirm');
      return;
    }
    if (room.visibility === 'private' && (room.status === 'waiting' || room.status === 'open') && !room.opponent) {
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
      const hist = duel.history.find((h) => h.roomId === room.id);
      if (hist) {
        setLastResult(hist);
        setSection('result');
        return;
      }
    }
    setSection('lobby');
  };

  const resumeRoom = (roomId: string) => {
    duel.setActive(roomId);
    const room = [...duel.myRooms, ...duel.publicRooms, activeRoom].find((item) => item?.id === roomId);
    if (!room) {
      void duel.loadRoom(roomId).then(openRoomSection).catch(() => undefined);
      return;
    }
    openRoomSection(room);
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
        invitationToken={inviteToken}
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
        onBack={cancelActive}
        onContinueWaiting={() => setSection('waiting')}
        onCancel={cancelActive}
      />
    );
  }

  if (section === 'waiting' && activeRoom) {
    return (
      <DuelWaitingScreen
        room={activeRoom}
        onBack={cancelActive}
        onOpponentJoined={() => setSection('confirm')}
        onCancel={cancelActive}
      />
    );
  }

  if (section === 'confirm' && activeRoom) {
    return (
      <DuelConfirmScreen
        room={activeRoom}
        onBack={cancelActive}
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
          duel.setActive(null);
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
        setInviteToken(null);
        setSection('join');
      }}
      onOpenHistory={() => setSection('history')}
      onResumeRoom={resumeRoom}
    />
  );
}
