import { CheckCircle2, XCircle } from 'lucide-react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton } from '../../components/ui';
import { formatSpk } from '../../lib/sparkFormat';

export function SparkSuccessScreen({
  spkAmount,
  onDone,
}: {
  spkAmount: number;
  onDone: () => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Готово" onBack={onDone} />
      <GlassCard variant="hero" className="flex flex-col items-center py-8 text-center">
        <CheckCircle2 className="h-12 w-12 text-[#24E5B5]" />
        <h2 className="mt-3 text-[22px] font-extrabold text-[#F8F9FF]">SPARK начислены!</h2>
        <p className="dp-tabular mt-2 text-[20px] font-extrabold text-[#AEE1FF]">
          +{formatSpk(spkAmount)}
        </p>
        <p className="mt-2 text-[12px] text-[#ADB2D5]">
          Баланс обновлён по данным сервера.
        </p>
      </GlassCard>
      <PrimaryButton fullWidth onClick={onDone}>
        Отлично
      </PrimaryButton>
    </div>
  );
}

export function SparkFailedScreen({
  message,
  onRetry,
  onDone,
}: {
  message: string;
  onRetry: () => void;
  onDone: () => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Оплата не прошла" onBack={onDone} />
      <GlassCard variant="hero" className="flex flex-col items-center py-8 text-center">
        <XCircle className="h-12 w-12 text-[#FF4D7E]" />
        <h2 className="mt-3 text-[20px] font-extrabold text-[#F8F9FF]">SPARK не начислены</h2>
        <p className="mt-2 text-[13px] leading-snug text-[#ADB2D5]">{message}</p>
      </GlassCard>
      <PrimaryButton fullWidth onClick={onRetry}>
        Выбрать пакет снова
      </PrimaryButton>
      <SecondaryButton fullWidth onClick={onDone}>
        К SPARK
      </SecondaryButton>
    </div>
  );
}
