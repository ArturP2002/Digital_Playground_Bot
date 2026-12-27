import { Copy, Link2 } from 'lucide-react';
import { useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
} from '../../components/ui';
import { useDuelSession } from '../../components/duel/DuelProvider';
import { type DuelRoom } from '../../data/demoDuel';
import { formatTonLabel } from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface DuelPrivateRoomScreenProps {
  room: DuelRoom;
  onBack: () => void;
  onContinueWaiting: () => void;
  onCancel: () => void;
}

/**
 * Экран 15: приватная комната — invitation token, переход к ожиданию.
 */
export function DuelPrivateRoomScreen({
  room,
  onBack,
  onContinueWaiting,
  onCancel,
}: DuelPrivateRoomScreenProps) {
  const duel = useDuelSession();
  const liveRoom = duel.activeRoom?.id === room.id ? duel.activeRoom : room;
  const [copied, setCopied] = useState(false);
  const token = liveRoom.inviteUrl ?? liveRoom.startParam ?? liveRoom.invitationToken ?? '—';


  const copyToken = async () => {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
      triggerHaptic('light');
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Приватная комната" onBack={onBack} />

      <GlassCard variant="magenta">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-semibold text-[#ADB2D5]">Ваша ставка</p>
          <StatusBadge tone="pending" label="Ожидание соперника" />
        </div>
        <p className="mt-2 dp-tabular text-[26px] font-extrabold text-[#F8F9FF]">
          {formatTonLabel(liveRoom.creator.stakeNanotons)}
        </p>
        <p className="mt-2 text-[12px] leading-snug text-[#C7CBE8]">
          Ставка зарезервирована. Соперник входит только по защищённому приглашению.
        </p>
      </GlassCard>

      <GlassCard variant="purple">
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-[#AEE1FF]" />
          <p className="text-[13px] font-bold text-[#F8F9FF]">Приглашение</p>
        </div>
        <p className="mt-3 break-all rounded-2xl border border-[#7A4DFF]/35 bg-[#0B0F24]/65 px-3 py-3 font-mono text-[15px] font-bold tracking-wide text-[#00D1FF]">
          {token}
        </p>
        <SecondaryButton
          fullWidth
          className="mt-3"
          icon={<Copy className="h-4 w-4" />}
          onClick={() => void copyToken()}
        >
          {copied ? 'Скопировано' : liveRoom.inviteUrl ? 'Скопировать ссылку' : 'Скопировать код'}
        </SecondaryButton>
      </GlassCard>

      <PrimaryButton fullWidth size="lg" onClick={onContinueWaiting}>
        Ждать соперника
      </PrimaryButton>
      <SecondaryButton fullWidth onClick={onCancel}>
        Отменить дуэль
      </SecondaryButton>
    </div>
  );
}
