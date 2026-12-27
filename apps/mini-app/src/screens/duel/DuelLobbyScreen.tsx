import { History, Plus, Swords } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  GlassCard,
  PlayerAvatar,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
} from '../../components/ui';
import { useDuelSession } from '../../components/duel/DuelProvider';
import { formatTonLabel } from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface DuelLobbyScreenProps {
  onBack: () => void;
  onCreate: () => void;
  onJoin: (roomId: string) => void;
  onOpenHistory: () => void;
  onResumeRoom: (roomId: string) => void;
}

type LobbyTab = 'public' | 'mine';

/**
 * Экран 13: лобби Дуэли — публичные комнаты / мои, создание.
 */
export function DuelLobbyScreen({
  onBack,
  onCreate,
  onJoin,
  onOpenHistory,
  onResumeRoom,
}: DuelLobbyScreenProps) {
  const duel = useDuelSession();
  const [tab, setTab] = useState<LobbyTab>('public');
  const publicRooms = useMemo(() => duel.publicRooms, [duel.publicRooms]);
  const myRooms = useMemo(() => duel.myRooms, [duel.myRooms]);

  useEffect(() => {
    void duel.refresh();
  }, [duel.refresh]);

  useEffect(() => {
    if (!duel.live) return;
    const timer = window.setInterval(() => {
      void duel.refresh({ quiet: true });
    }, 6000);
    return () => window.clearInterval(timer);
  }, [duel.live, duel.refresh]);

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader
        title="Дуэль"
        onBack={onBack}
        action={
          <button
            type="button"
            aria-label="История дуэлей"
            onClick={() => {
              triggerHaptic('light');
              onOpenHistory();
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[#7A4DFF]/35 bg-[#171B3E]/90 text-[#F8F9FF] transition-transform active:scale-95 cursor-pointer"
          >
            <History className="h-5 w-5" />
          </button>
        }
      />

      <GlassCard variant="purple" className="!py-3">
        <div className="flex items-center gap-3">
          <span
            className="flex h-11 w-11 items-center justify-center rounded-2xl"
            style={{
              background: 'var(--dp-gradient-b)',
              boxShadow: '0 0 16px -2px rgba(255, 77, 206, 0.55)',
            }}
          >
            <Swords className="h-5 w-5 text-[#F8F9FF]" />
          </span>
          <div className="min-w-0">
            <p className="text-[14px] font-extrabold text-[#F8F9FF]">1 исход · игрок против игрока</p>
            <p className="mt-0.5 text-[12px] leading-snug text-[#ADB2D5]">
              Шансы пропорциональны ставкам. Комиссия 4% с банка.
            </p>
          </div>
        </div>
      </GlassCard>

      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[#7A4DFF]/30 bg-[#171B3E]/80 p-1">
        {(
          [
            ['public', 'Публичные'],
            ['mine', 'Мои'],
          ] as const
        ).map(([id, label]) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setTab(id);
              }}
              className={[
                'h-10 rounded-xl text-[13px] font-bold transition-all cursor-pointer',
                active
                  ? 'bg-[#7A4DFF]/35 text-[#F8F9FF]'
                  : 'text-[#ADB2D5] hover:text-[#F8F9FF]',
              ].join(' ')}
            >
              {label}
            </button>
          );
        })}
      </div>

      {tab === 'public' ? (
        <div className="flex flex-col gap-2.5">
          {publicRooms.length === 0 ? (
            <Empty hint="Пока нет открытых комнат — создайте свою." />
          ) : (
            publicRooms.map((room) => (
              <GlassCard key={room.id} className="!p-3.5">
                <div className="flex items-center gap-3">
                  <PlayerAvatar name={room.creator.displayName} size="lg" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-extrabold text-[#F8F9FF]">
                      {room.creator.displayName}
                    </p>
                    <p className="mt-0.5 dp-tabular text-[12px] font-semibold text-[#FF4DCE]">
                      {formatTonLabel(room.creator.stakeNanotons)}
                    </p>
                  </div>
                  <SecondaryButton
                    size="md"
                    className="!h-10 !px-4 !text-[13px]"
                    onClick={() => onJoin(room.id)}
                  >
                    Войти
                  </SecondaryButton>
                </div>
              </GlassCard>
            ))
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {myRooms.length === 0 ? (
            <Empty hint="У вас нет активных дуэлей." />
          ) : (
            myRooms.map((room) => {
              const selfStake = room.creator.isSelf
                ? room.creator.stakeNanotons
                : (room.opponent?.stakeNanotons ?? room.creator.stakeNanotons);
              return (
              <GlassCard key={room.id} className="!p-3.5">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-[14px] font-extrabold text-[#F8F9FF]">
                        {room.creator.isSelf
                          ? room.visibility === 'private'
                            ? 'Приватная'
                            : 'Публичная'
                          : `против ${room.creator.displayName}`}
                      </p>
                      <StatusBadge
                        tone={room.status === 'confirm' ? 'pending' : 'info'}
                        label={
                          room.status === 'confirm'
                            ? 'Подтверждение'
                            : room.status === 'waiting'
                              ? 'Ожидание'
                              : 'Открыта'
                        }
                      />
                    </div>
                    <p className="mt-1 dp-tabular text-[12px] font-semibold text-[#AEE1FF]">
                      Ваша ставка {formatTonLabel(selfStake)}
                    </p>
                  </div>
                  <SecondaryButton
                    size="md"
                    className="!h-10 !px-4 !text-[13px]"
                    onClick={() => onResumeRoom(room.id)}
                  >
                    Открыть
                  </SecondaryButton>
                </div>
              </GlassCard>
              );
            })
          )}
        </div>
      )}

      <div className="sticky bottom-0 pt-2">
        <PrimaryButton fullWidth size="lg" icon={<Plus className="h-5 w-5" />} onClick={onCreate}>
          Создать дуэль
        </PrimaryButton>
      </div>
    </div>
  );
}

function Empty({ hint }: { hint: string }) {
  return (
    <GlassCard className="text-center !py-8">
      <p className="text-[13px] font-medium text-[#ADB2D5]">{hint}</p>
    </GlassCard>
  );
}
