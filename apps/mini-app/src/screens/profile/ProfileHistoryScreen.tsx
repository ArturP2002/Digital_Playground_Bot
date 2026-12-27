import { useState } from 'react';
import { GlassCard, ScreenHeader } from '../../components/ui';
import { type ProfileHistoryStatus } from '../../data/demoGameHistory';
import { useProfileGameHistory } from '../../data/profileGameHistory';
import type { GameKind } from '../../data/demoProfile';
import { triggerHaptic } from '../../lib/telegram';

export interface ProfileHistoryScreenProps {
  onBack: () => void;
}

type HistoryFilter = 'all' | GameKind;

const GAME_THUMBS: Record<GameKind, string> = {
  rocket: '/assets/home/rocket.webp',
  duel: '/assets/home/duel.webp',
  ball: '/assets/home/ball-wheel.webp',
};

const STATUS_LABEL: Record<ProfileHistoryStatus, string> = {
  win: 'Победа',
  loss: 'Поражение',
  refund: 'Возврат',
  carry: 'Джекпот перенесён',
};

function statusColor(status: ProfileHistoryStatus): string {
  if (status === 'win') return 'text-[#24E5B5]';
  if (status === 'refund' || status === 'carry') return 'text-[#ADB2D5]';
  return 'text-[#FF4D7E]';
}

/**
 * История игр с фильтрами и фактическим net TON с сервера или demo-stores.
 */
export function ProfileHistoryScreen({ onBack }: ProfileHistoryScreenProps) {
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const history = useProfileGameHistory();
  const items = filter === 'all' ? history : history.filter((item) => item.game === filter);

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="История игр" onBack={onBack} />

      <div className="flex gap-2 overflow-x-auto pb-1">
        {(
          [
            ['all', 'Все'],
            ['rocket', 'Ракета'],
            ['duel', 'Дуэль'],
            ['ball', 'С шаром'],
          ] as const
        ).map(([id, label]) => {
          const active = filter === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setFilter(id);
              }}
              className="min-h-[36px] shrink-0 rounded-full px-4 text-[12px] font-bold cursor-pointer"
              style={{
                background: active ? 'var(--dp-gradient-b)' : 'rgba(23, 27, 62, 0.9)',
                border: active
                  ? '1px solid rgba(255, 77, 206, 0.55)'
                  : '1px solid rgba(122, 77, 255, 0.3)',
                color: active ? '#F8F9FF' : '#ADB2D5',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {items.length === 0 ? (
        <GlassCard>
          <p className="text-[13px] font-medium text-[#ADB2D5]">
            Пока нет сыгранных партий. Результат появится здесь после расчёта раунда.
          </p>
        </GlassCard>
      ) : (
        <div className="flex flex-col gap-2.5">
          {items.map((item) => (
            <GlassCard
              key={item.id}
              variant="default"
              padded={false}
              className="flex items-center justify-between gap-3 px-3.5 py-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                <img
                  src={GAME_THUMBS[item.game]}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="h-11 w-11 shrink-0 object-contain"
                />
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-bold text-[#F8F9FF]">{item.title}</p>
                  <p className="mt-0.5 text-[11px] text-[#ADB2D5]">{item.time}</p>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <p className={`dp-tabular text-[14px] font-extrabold ${statusColor(item.status)}`}>
                  {item.net}
                </p>
                <p className="mt-0.5 text-[11px] text-[#ADB2D5]">{STATUS_LABEL[item.status]}</p>
              </div>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
}
