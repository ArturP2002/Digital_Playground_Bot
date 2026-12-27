import { CheckCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  GlassCard,
  NotificationRow,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
} from '../../components/ui';
import { type NotificationFilter } from '../../data/demoNotifications';
import {
  listAppNotifications,
  markAllAppNotificationsRead,
  refreshLiveNotifications,
  useAppNotifications,
} from '../../data/liveNotifications';
import { triggerHaptic } from '../../lib/telegram';

export interface NotificationsListScreenProps {
  onBack: () => void;
  onOpenDetail: (id: string) => void;
}

const FILTERS: Array<{ id: NotificationFilter; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'unread', label: 'Непрочит.' },
  { id: 'game', label: 'Игры' },
  { id: 'wallet', label: 'Баланс' },
  { id: 'gift', label: 'Подарки' },
  { id: 'system', label: 'Система' },
];

/**
 * Экран 3: центр уведомлений — список с фильтрами.
 */
export function NotificationsListScreen({
  onBack,
  onOpenDetail,
}: NotificationsListScreenProps) {
  const snapshot = useAppNotifications();
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const items = useMemo(
    () => listAppNotifications(filter, snapshot.items),
    [filter, snapshot],
  );
  const unread = snapshot.unread;

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-3.5 px-4 pt-3 pb-4">
      <ScreenHeader
        title="Уведомления"
        onBack={onBack}
        action={
          unread > 0 ? (
            <button
              type="button"
              aria-label="Отметить все прочитанными"
              onClick={() => {
                triggerHaptic('light');
                void markAllAppNotificationsRead();
              }}
              className="flex h-11 items-center gap-1.5 rounded-full border border-[#7A4DFF]/35 bg-[#171B3E]/90 px-3 text-[12px] font-bold text-[#AEE1FF] cursor-pointer active:scale-95"
            >
              <CheckCheck className="h-4 w-4" />
              Все
            </button>
          ) : null
        }
      />

      <p className="text-[12px] font-medium text-[#ADB2D5]">
        {snapshot.error
          ? snapshot.error
          : unread > 0
            ? `Непрочитанных: ${unread}`
            : snapshot.live
              ? 'Все уведомления прочитаны'
              : 'Все уведомления прочитаны · демо'}
      </p>

      {snapshot.error ? (
        <SecondaryButton
          fullWidth
          onClick={() => {
            triggerHaptic('light');
            void refreshLiveNotifications().catch(() => undefined);
          }}
        >
          Повторить загрузку
        </SecondaryButton>
      ) : null}

      <div className="flex gap-2 overflow-x-auto pb-3">
        {FILTERS.map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setFilter(item.id);
              }}
              className={[
                'inline-flex min-h-9 shrink-0 items-center rounded-full border px-3 text-[12px] font-bold cursor-pointer',
                active
                  ? 'border-[#7A4DFF] bg-[#7A4DFF]/25 text-[#F8F9FF]'
                  : 'border-[#7A4DFF]/30 bg-[#171B3E]/80 text-[#ADB2D5]',
              ].join(' ')}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {snapshot.error && items.length === 0 ? null : items.length === 0 ? (
        <GlassCard className="mt-1 flex flex-col items-center gap-3 py-10 text-center">
          <p className="text-[15px] font-extrabold text-[#F8F9FF]">Пусто</p>
          <p className="max-w-[240px] text-[12px] leading-relaxed text-[#ADB2D5]">
            Нет уведомлений в этом фильтре. Сбросьте фильтр или дождитесь новых
            событий раундов и кошелька.
          </p>
          <SecondaryButton
            fullWidth
            onClick={() => {
              triggerHaptic('light');
              setFilter('all');
            }}
          >
            Показать все
          </SecondaryButton>
        </GlassCard>
      ) : (
        <GlassCard padded={false} className="mt-1 divide-y divide-[#7A4DFF]/15">
          {items.map((item) => (
            <NotificationRow
              key={item.id}
              item={item}
              onClick={() => {
                triggerHaptic('light');
                onOpenDetail(item.id);
              }}
            />
          ))}
        </GlassCard>
      )}

      {unread > 0 ? (
        <PrimaryButton
          fullWidth
          onClick={() => {
            triggerHaptic('light');
            void markAllAppNotificationsRead();
          }}
        >
          Отметить все прочитанными
        </PrimaryButton>
      ) : null}
    </div>
  );
}
