import { GlassCard, PrimaryButton, SecondaryButton } from '../../components/ui';

export function SparkLoading({ label = 'Загрузка SPARK...' }: { label?: string }) {
  return (
    <GlassCard variant="default" className="py-8 text-center">
      <p className="text-[14px] font-bold text-[#F8F9FF]">{label}</p>
      <p className="mt-1.5 text-[12px] text-[#ADB2D5]">Данные приходят с сервера.</p>
    </GlassCard>
  );
}

export function SparkError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <GlassCard variant="default" className="py-8 text-center">
      <p className="text-[14px] font-bold text-[#F8F9FF]">Не удалось загрузить</p>
      <p className="mt-1.5 text-[12px] text-[#ADB2D5]">{message}</p>
      <div className="mx-auto mt-4 max-w-[220px]">
        <PrimaryButton fullWidth onClick={onRetry}>
          Повторить
        </PrimaryButton>
      </div>
    </GlassCard>
  );
}

export function SparkAuthRequired({ onRetry }: { onRetry: () => void }) {
  return (
    <GlassCard variant="default" className="py-8 text-center">
      <p className="text-[14px] font-bold text-[#F8F9FF]">Нужен вход через Telegram</p>
      <p className="mt-1.5 text-[12px] leading-snug text-[#ADB2D5]">
        Баланс SPARK, пакеты Stars и магазин улучшений доступны только после серверной сессии.
      </p>
      <div className="mx-auto mt-4 max-w-[220px]">
        <SecondaryButton fullWidth onClick={onRetry}>
          Обновить
        </SecondaryButton>
      </div>
    </GlassCard>
  );
}
