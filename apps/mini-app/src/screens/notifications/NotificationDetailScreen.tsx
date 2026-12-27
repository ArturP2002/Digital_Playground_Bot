import { ArrowUpRight, Gamepad2, Gift, Shield, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
} from '../../components/ui';
import {
  type NotificationDeepLink,
  type NotificationKind,
} from '../../data/demoNotifications';
import {
  ensureLiveNotification,
  getAppNotificationById,
  markAppNotificationRead,
  useAppNotifications,
} from '../../data/liveNotifications';
import { triggerHaptic } from '../../lib/telegram';

export interface NotificationDetailScreenProps {
  notificationId: string;
  onBack: () => void;
  onFollowLink: (link: NotificationDeepLink) => void;
}

const KIND_LABEL: Record<NotificationKind, string> = {
  game: 'Игра',
  wallet: 'Баланс',
  gift: 'Подарки',
  system: 'Система',
};

/**
 * Экран 4: детали уведомления + deep link в раздел.
 */
export function NotificationDetailScreen({
  notificationId,
  onBack,
  onFollowLink,
}: NotificationDetailScreenProps) {
  const snapshot = useAppNotifications();
  const item = getAppNotificationById(notificationId, snapshot.items);
  const [detailError, setDetailError] = useState<string | null>(null);

  useEffect(() => {
    const current = getAppNotificationById(notificationId, snapshot.items);
    if (current && !current.read) {
      void markAppNotificationRead(current.id).catch(() => undefined);
    }
  }, [notificationId, snapshot.items]);

  useEffect(() => {
    if (!snapshot.live || item) return;
    let cancelled = false;
    void ensureLiveNotification(notificationId)
      .then(() => {
        if (!cancelled) setDetailError(null);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDetailError(error instanceof Error ? error.message : 'Уведомление не найдено');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [snapshot.live, item, notificationId]);

  if (!item) {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Уведомление" onBack={onBack} />
        <GlassCard>
          <p className="text-[14px] font-semibold text-[#ADB2D5]">
            {detailError ?? (snapshot.live ? 'Загрузка уведомления...' : 'Уведомление не найдено')}
          </p>
        </GlassCard>
      </div>
    );
  }

  const canFollow = item.deepLink.type !== 'none';

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Уведомление" onBack={onBack} />

      <GlassCard
        variant="hero"
        className="flex flex-col gap-3"
        style={{
          background:
            'linear-gradient(150deg, rgba(33,32,77,0.96) 0%, rgba(17,19,47,0.98) 100%)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone="info" label={KIND_LABEL[item.kind]} />
          <StatusBadge
            tone={item.read ? 'success' : 'pending'}
            label={item.read ? 'Прочитано' : 'Новое'}
          />
          {item.metaLabel ? (
            <span className="dp-tabular rounded-full border border-[#00D1FF]/35 bg-[#00D1FF]/12 px-2.5 py-1 text-[11px] font-extrabold text-[#00D1FF]">
              {item.metaLabel}
            </span>
          ) : null}
        </div>

        <h2 className="text-[20px] font-extrabold leading-snug tracking-tight text-[#F8F9FF]">
          {item.title}
        </h2>
        <p className="text-[12px] font-semibold text-[#ADB2D5]">{item.timeLabel}</p>
      </GlassCard>

      <GlassCard>
        <p className="text-[14px] leading-relaxed text-[#F8F9FF]/92">{item.body}</p>
      </GlassCard>

      <GlassCard className="flex items-center gap-3">
        <KindIcon kind={item.kind} />
        <div className="min-w-0">
          <p className="text-[11px] font-semibold text-[#ADB2D5]">Источник</p>
          <p className="text-[13px] font-bold text-[#F8F9FF]">
            {KIND_LABEL[item.kind]} · {snapshot.live ? 'сервер' : 'демо-очередь'}
          </p>
        </div>
      </GlassCard>

      {canFollow ? (
        <PrimaryButton
          fullWidth
          size="lg"
          icon={<ArrowUpRight className="h-4 w-4" />}
          onClick={() => {
            triggerHaptic('light');
            onFollowLink(item.deepLink);
          }}
        >
          {ctaLabel(item.deepLink)}
        </PrimaryButton>
      ) : null}

      <SecondaryButton fullWidth onClick={onBack}>
        К списку
      </SecondaryButton>
    </div>
  );
}

function ctaLabel(link: NotificationDeepLink): string {
  switch (link.type) {
    case 'wallet':
      return 'Открыть баланс';
    case 'gifts':
      return 'Открыть подарки';
    case 'profile':
      return 'Открыть профиль';
    case 'spark':
      return 'Открыть SPARK';
    case 'game':
      if (link.game === 'rocket') return 'К Ракете';
      if (link.game === 'duel') return 'К Дуэли';
      return 'К Игре с шаром';
    default:
      return 'Продолжить';
  }
}

function KindIcon({ kind }: { kind: NotificationKind }) {
  const common =
    'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border';
  if (kind === 'game') {
    return (
      <span className={`${common} border-[#00D1FF]/40 bg-[#00D1FF]/12 text-[#00D1FF]`}>
        <Gamepad2 className="h-5 w-5" />
      </span>
    );
  }
  if (kind === 'wallet') {
    return (
      <span className={`${common} border-[#24E5B5]/40 bg-[#24E5B5]/12 text-[#24E5B5]`}>
        <Wallet className="h-5 w-5" />
      </span>
    );
  }
  if (kind === 'gift') {
    return (
      <span className={`${common} border-[#FF4DCE]/40 bg-[#FF4DCE]/12 text-[#FF4DCE]`}>
        <Gift className="h-5 w-5" />
      </span>
    );
  }
  return (
    <span className={`${common} border-[#7A4DFF]/40 bg-[#7A4DFF]/15 text-[#C4ABFF]`}>
      <Shield className="h-5 w-5" />
    </span>
  );
}
