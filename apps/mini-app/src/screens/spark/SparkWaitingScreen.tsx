import { useCallback, useEffect, useRef, useState } from 'react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton } from '../../components/ui';
import { useSpark } from '../../components/spark/SparkProvider';
import {
  cancelStarsOrder,
  createIdempotencyKey,
  fetchStarsOrder,
  type StarsOrder,
} from '../../lib/api';
import { formatSpk, formatStars, sparkErrorMessage } from '../../lib/sparkFormat';
import { openTelegramInvoice } from '../../lib/telegram';
import { SparkError, SparkLoading } from './SparkStatus';

const TERMINAL_FAIL = new Set(['cancelled', 'expired', 'failed', 'refunded']);

export interface SparkWaitingScreenProps {
  orderId: string;
  onBack: () => void;
  onPaid: (order: StarsOrder) => void;
  onFailed: (message: string) => void;
  onRegisterBack: (handler: () => void) => () => void;
}

function invoiceStatusText(status: string): string {
  if (status === 'cancelled') {
    return 'Окно оплаты закрыто. Заказ ещё ожидает оплату Stars: можно открыть оплату снова или отменить заказ.';
  }
  if (status === 'unavailable') {
    return 'Откройте мини-приложение в Telegram, чтобы оплатить Stars. Статус заказа проверяется на сервере.';
  }
  if (status === 'paid' || status === 'pending') {
    return 'Оплата отправлена. Ждём подтверждение сервера...';
  }
  return 'Не удалось открыть оплату. Проверяем заказ на сервере...';
}

/**
 * Ожидание invoice и серверного подтверждения. Callback openInvoice не начисляет SPK.
 */
export function SparkWaitingScreen({
  orderId,
  onBack,
  onPaid,
  onFailed,
  onRegisterBack,
}: SparkWaitingScreenProps) {
  const { refresh } = useSpark();
  const [order, setOrder] = useState<StarsOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState('Готовим оплату Stars...');
  const [cancelling, setCancelling] = useState(false);
  const openedRef = useRef(false);
  const invoiceBusyRef = useRef(false);
  const finishedRef = useRef(false);
  const cancellingRef = useRef(false);
  const mountedRef = useRef(true);
  const cancelKey = useRef(createIdempotencyKey());

  const finishPaid = useCallback(
    async (next: StarsOrder) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      await refresh();
      if (mountedRef.current) onPaid(next);
    },
    [onPaid, refresh],
  );

  const finishFailed = useCallback(
    (message: string) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      if (mountedRef.current) onFailed(message);
    },
    [onFailed],
  );

  const openInvoice = useCallback(async (invoiceUrl: string) => {
    if (invoiceBusyRef.current || finishedRef.current) return;
    invoiceBusyRef.current = true;
    openedRef.current = true;
    setStatusText('Ожидаем оплату Telegram Stars...');
    try {
      const invoiceStatus = await openTelegramInvoice(invoiceUrl);
      if (!mountedRef.current || finishedRef.current) return;
      setStatusText(invoiceStatusText(invoiceStatus));
    } finally {
      invoiceBusyRef.current = false;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    const poll = async () => {
      try {
        const next = await fetchStarsOrder(orderId);
        if (cancelled) return;
        setOrder(next);
        setError(null);

        if (next.status === 'paid') {
          await finishPaid(next);
          return;
        }
        if (TERMINAL_FAIL.has(next.status) || next.status === 'requires_review') {
          finishFailed(
            next.status === 'requires_review'
              ? 'Платёж требует проверки. SPARK пока не начислены.'
              : 'Оплата не завершена. SPARK не начислены.',
          );
          return;
        }

        if (!next.invoice_url) {
          setStatusText('Сервер готовит счёт на оплату...');
        } else if (!openedRef.current) {
          void openInvoice(next.invoice_url);
        }
      } catch (err) {
        if (!cancelled) setError(sparkErrorMessage(err, 'Не удалось проверить заказ.'));
      }

      if (!cancelled && !finishedRef.current) {
        timer = window.setTimeout(() => {
          void poll();
        }, 2000);
      }
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [finishFailed, finishPaid, openInvoice, orderId]);

  const cancel = useCallback(async () => {
    if (cancellingRef.current || finishedRef.current) return;
    cancellingRef.current = true;
    setCancelling(true);
    try {
      const next = await cancelStarsOrder(orderId, cancelKey.current);
      if (next.status === 'paid') {
        await finishPaid(next);
        return;
      }
      if (mountedRef.current) onBack();
    } catch (err) {
      try {
        const current = await fetchStarsOrder(orderId);
        if (current.status === 'paid') {
          await finishPaid(current);
          return;
        }
        if (TERMINAL_FAIL.has(current.status) || current.status === 'requires_review') {
          finishFailed(
            current.status === 'requires_review'
              ? 'Платёж требует проверки. SPARK пока не начислены.'
              : 'Оплата не завершена. SPARK не начислены.',
          );
          return;
        }
      } catch {
        // Оставляем пользователя на экране ожидания, если заказ ещё можно оплатить.
      }
      if (mountedRef.current) {
        setError(
          sparkErrorMessage(err, 'Не удалось отменить заказ.'),
        );
      }
      cancellingRef.current = false;
      if (mountedRef.current) setCancelling(false);
    }
  }, [finishFailed, finishPaid, onBack, orderId]);

  useEffect(() => onRegisterBack(() => void cancel()), [cancel, onRegisterBack]);

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Ожидание оплаты" onBack={() => void cancel()} />

      {!order && !error ? <SparkLoading label="Загрузка заказа..." /> : null}
      {error && !order ? (
        <SparkError
          message={error}
          onRetry={() => {
            setError(null);
            window.location.reload();
          }}
        />
      ) : null}

      {order ? (
        <GlassCard variant="hero" className="text-center">
          <img
            src="/assets/spark/spk-coin.svg?v=2"
            alt=""
            className="mx-auto h-20 w-20 object-contain"
          />
          <p className="mt-3 text-[18px] font-extrabold text-[#F8F9FF]">
            {formatSpk(order.spk_amount)}
          </p>
          <p className="mt-1 text-[13px] font-semibold text-[#FFD66B]">
            {formatStars(order.stars_price)}
          </p>
          <p className="mt-3 text-[12px] font-semibold leading-snug text-[#AEE1FF]">{statusText}</p>
          <p className="mt-3 text-[12px] leading-snug text-[#ADB2D5]">
            Начисление SPARK произойдёт только после подтверждения оплаты на сервере. Открытие окна оплаты баланс не меняет.
          </p>
        </GlassCard>
      ) : null}

      {error && order ? (
        <GlassCard>
          <p className="text-[13px] text-[#FF4D7E]">{error}</p>
        </GlassCard>
      ) : null}

      {order?.invoice_url ? (
        <PrimaryButton
          fullWidth
          disabled={cancelling}
          onClick={() => {
            void openInvoice(order.invoice_url!);
          }}
        >
          Открыть оплату Stars
        </PrimaryButton>
      ) : null}

      <SecondaryButton fullWidth disabled={cancelling} onClick={() => void cancel()}>
        {cancelling ? 'Отменяем заказ...' : 'Отменить заказ'}
      </SecondaryButton>
    </div>
  );
}
