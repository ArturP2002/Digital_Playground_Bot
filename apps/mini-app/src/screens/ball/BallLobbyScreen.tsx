import { CircleDot, History } from 'lucide-react';
import { useEffect } from 'react';
import { useBallSession } from '../../components/ball/BallProvider';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  StatusBadge,
} from '../../components/ui';
import { formatTonLabel } from '../../lib/nanotons';
import { computeBallPool } from '../../lib/ballMath';
import { triggerHaptic } from '../../lib/telegram';

export interface BallLobbyScreenProps {
  onBack: () => void;
  onStart: () => void;
  onOpenHistory: () => void;
  onResumeBetting: () => void;
  onResumeSpin: () => void;
}

/**
 * Экран 21: лобби — jackpot, правила комиссии, вход в выбор секторов.
 */
export function BallLobbyScreen({
  onBack,
  onStart,
  onOpenHistory,
  onResumeBetting,
  onResumeSpin,
}: BallLobbyScreenProps) {
  const ball = useBallSession();
  const refreshBall = ball.refresh;

  useEffect(() => {
    void refreshBall();
  }, [refreshBall]);

  const round = ball.round;
  const jackpot = ball.jackpotNanotons;
  const selfIn =
    round?.players.some((p) => p.isSelf) &&
    round &&
    (round.status === 'open' ||
      round.status === 'locked' ||
      round.status === 'running');

  const preview =
    round && round.newBetsNanotons > 0
      ? computeBallPool(round.jackpotInNanotons, round.newBetsNanotons)
      : computeBallPool(jackpot, 0);

  const resume = () => {
    if (!round || !selfIn) return;
    triggerHaptic('light');
    if (round.status === 'running') {
      onResumeSpin();
      return;
    }
    onResumeBetting();
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader
        title="Игра с шаром"
        onBack={onBack}
        action={
          <button
            type="button"
            aria-label="История игры с шаром"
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

      <GlassCard variant="cyan" className="!py-3">
        <div className="flex items-center gap-3">
          <span
            className="flex h-11 w-11 items-center justify-center rounded-2xl"
            style={{
              background: 'linear-gradient(120deg, #00D1FF, #7A4DFF)',
              boxShadow: '0 0 16px -2px rgba(0, 209, 255, 0.55)',
            }}
          >
            <CircleDot className="h-5 w-5 text-[#F8F9FF]" />
          </span>
          <div className="min-w-0">
            <p className="text-[14px] font-extrabold text-[#F8F9FF]">
              6 секторов · накопительный банк
            </p>
            <p className="mt-0.5 text-[12px] leading-snug text-[#ADB2D5]">
              Комиссия 4% только с новых ставок раунда. На переносимый джекпот
              повторно не начисляется.
            </p>
          </div>
        </div>
      </GlassCard>

      <GlassCard>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12px] font-semibold text-[#ADB2D5]">Джекпот</p>
          <StatusBadge
            tone={round?.status === 'open' ? 'info' : 'pending'}
            label={
              round?.status === 'running'
                ? 'Вращение'
                : round?.status === 'open'
                  ? 'Приём ставок'
                  : 'Сбор'
            }
          />
        </div>
        <p className="mt-2 dp-tabular text-[28px] font-black text-[#00D1FF]">
          {formatTonLabel(jackpot)}
        </p>
        <p className="mt-1 text-[12px] text-[#ADB2D5]">
          Если никто не угадал сектор — весь приз переносится в следующий
          раунд.
        </p>
        {preview.newBetsNanotons > 0 ? (
          <p className="mt-2 text-[12px] text-[#C7CBE8]">
            Новые ставки {formatTonLabel(preview.newBetsNanotons)} · комиссия ≈{' '}
            {formatTonLabel(preview.feeNanotons)} · приз ≈{' '}
            {formatTonLabel(preview.prizeNanotons)}
          </p>
        ) : null}
        <p className="mt-1 text-[12px] text-[#ADB2D5]">
          Игроков {round?.players.length ?? 0} / мин. {ball.minPlayers}
        </p>
      </GlassCard>

      <GlassCard className="!py-3">
        <p className="text-[12px] leading-snug text-[#ADB2D5]">
          Шар движется по <span className="font-bold text-[#AEE1FF]">внешней</span>{' '}
          круговой дорожке. Исход определяется заранее (проверка честности); анимация
          ему соответствует.
        </p>
      </GlassCard>

      {ball.error ? (
        <p className="text-[13px] font-semibold text-[#FF4D7E]" role="alert">
          {ball.error}
        </p>
      ) : null}

      {selfIn ? (
        <PrimaryButton fullWidth size="lg" onClick={resume}>
          {round?.status === 'running' ? 'К вращению' : 'Продолжить раунд'}
        </PrimaryButton>
      ) : (
        <PrimaryButton
          fullWidth
          size="lg"
          disabled={round !== null && round.status !== 'open'}
          onClick={() => {
            triggerHaptic('medium');
            onStart();
          }}
        >
          Выбрать сектора
        </PrimaryButton>
      )}
    </div>
  );
}
