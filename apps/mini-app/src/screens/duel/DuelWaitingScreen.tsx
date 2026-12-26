import { useEffect, useRef, useState } from 'react';
import {
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
} from '../../components/ui';
import {
  demoBotJoinAsOpponent,
  type DuelRoom,
} from '../../data/demoDuel';
import { formatTonLabel } from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';
import { DuelMatchupCard } from './DuelMatchupCard';

export interface DuelWaitingScreenProps {
  room: DuelRoom;
  onBack: () => void;
  onOpponentJoined: () => void;
  onCancel: () => void;
}

const AUTO_JOIN_MS = 2800;

/**
 * Экран 16: ожидание соперника. В демо через ~2.8 с входит бот.
 */
export function DuelWaitingScreen({
  room,
  onBack,
  onOpponentJoined,
  onCancel,
}: DuelWaitingScreenProps) {
  const [seconds, setSeconds] = useState(Math.ceil(AUTO_JOIN_MS / 1000));
  const joinedRef = useRef(false);
  const onJoinedRef = useRef(onOpponentJoined);
  onJoinedRef.current = onOpponentJoined;

  useEffect(() => {
    if (room.opponent) {
      onJoinedRef.current();
      return;
    }

    const tick = window.setInterval(() => {
      setSeconds((s) => Math.max(0, s - 1));
    }, 1000);

    const timer = window.setTimeout(() => {
      if (joinedRef.current) return;
      joinedRef.current = true;
      const result = demoBotJoinAsOpponent(room.id);
      if (result.ok) {
        triggerHaptic('medium');
        onJoinedRef.current();
      }
    }, AUTO_JOIN_MS);

    return () => {
      window.clearInterval(tick);
      window.clearTimeout(timer);
    };
  }, [room.id, room.opponent]);

  const forceJoin = () => {
    if (joinedRef.current || room.opponent) return;
    joinedRef.current = true;
    const result = demoBotJoinAsOpponent(room.id);
    if (result.ok) {
      triggerHaptic('medium');
      onJoinedRef.current();
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Ожидание" onBack={onBack} />

      <div className="flex justify-center">
        <StatusBadge tone="pending" label={`До ${seconds || 0} с · демо-соперник`} />
      </div>

      <DuelMatchupCard
        left={{
          name: room.creator.displayName,
          stakeNanotons: room.creator.stakeNanotons,
          highlight: 'cyan',
          badge: room.creator.isSelf ? 'Вы' : undefined,
        }}
        right={null}
        statusLabel="Ищем соперника"
      />

      <p className="text-center text-[12px] leading-snug text-[#ADB2D5]">
        Ваша ставка {formatTonLabel(room.creator.stakeNanotons)} зарезервирована. При отмене —
        полный возврат без комиссии.
      </p>

      <PrimaryButton fullWidth onClick={forceJoin}>
        Найти соперника сейчас
      </PrimaryButton>
      <SecondaryButton fullWidth onClick={onCancel}>
        Отменить дуэль
      </SecondaryButton>
    </div>
  );
}
