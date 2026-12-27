import { useCallback, useEffect, useRef, useState } from 'react';
import { pushDemoNotification } from '../data/demoNotifications';
import { getStoredSessionToken } from '../lib/api';
import { refreshLiveNotifications } from '../data/liveNotifications';
import type { CosmeticItem, SpkPackage, StarsOrder } from '../lib/api';
import { formatSpk } from '../lib/sparkFormat';
import { setTelegramBackButton, triggerHaptic } from '../lib/telegram';
import { SparkConfirmScreen } from './spark/SparkConfirmScreen';
import { SparkHistoryScreen } from './spark/SparkHistoryScreen';
import { SparkHomeScreen } from './spark/SparkHomeScreen';
import { SparkInsufficientScreen, SparkPurchaseConfirmScreen } from './spark/SparkPurchaseConfirmScreen';
import { SparkInventoryScreen, SparkAppliedScreen } from './spark/SparkInventoryScreen';
import { SparkItemScreen } from './spark/SparkItemScreen';
import { SparkPackagesScreen } from './spark/SparkPackagesScreen';
import { SparkFailedScreen, SparkSuccessScreen } from './spark/SparkResultScreens';
import { SparkShopScreen } from './spark/SparkShopScreen';
import { SparkWaitingScreen } from './spark/SparkWaitingScreen';

type SparkRoute =
  | { name: 'home' }
  | { name: 'packages' }
  | { name: 'confirm'; pack: SpkPackage }
  | { name: 'waiting'; orderId: string }
  | { name: 'success'; spkAmount: number }
  | { name: 'failed'; message: string }
  | { name: 'history' }
  | { name: 'shop' }
  | { name: 'item'; itemId: string }
  | { name: 'purchase'; item: CosmeticItem }
  | { name: 'insufficient'; item: CosmeticItem; balance: number }
  | { name: 'inventory' }
  | { name: 'applied'; title: string };

export interface SparkScreenProps {
  onClose: () => void;
  displayName?: string;
  photoUrl?: string;
}

/**
 * Nested-роутер SPARK / Stars / магазин / инвентарь. 6-й вкладки нет.
 */
export function SparkScreen({ onClose, displayName = 'Вы', photoUrl }: SparkScreenProps) {
  const [stack, setStack] = useState<SparkRoute[]>([{ name: 'home' }]);
  const current = stack[stack.length - 1] ?? { name: 'home' as const };
  const previous = stack[stack.length - 2];
  const stackRef = useRef(stack);
  const waitingBackRef = useRef<(() => void) | null>(null);
  stackRef.current = stack;

  const goBack = useCallback(() => {
    triggerHaptic('light');
    if (stackRef.current.length <= 1) {
      onClose();
      return;
    }
    setStack((prev) => (prev.length <= 1 ? prev : prev.slice(0, -1)));
  }, [onClose]);

  const registerWaitingBack = useCallback((handler: () => void) => {
    waitingBackRef.current = handler;
    return () => {
      if (waitingBackRef.current === handler) {
        waitingBackRef.current = null;
      }
    };
  }, []);

  const push = (route: SparkRoute) => {
    setStack((prev) => [...prev, route]);
  };

  const replaceTop = useCallback((route: SparkRoute) => {
    setStack((prev) => [...prev.slice(0, -1), route]);
  }, []);

  const handlePaid = useCallback(
    (order: StarsOrder) => {
      if (getStoredSessionToken()) {
        void refreshLiveNotifications().catch(() => undefined);
      } else {
        pushDemoNotification({
          id: `n-spark-${order.id}`,
          kind: 'system',
          title: 'SPARK начислены',
          preview: `${formatSpk(order.spk_amount, { withSign: true })} после оплаты Stars`,
          body: `Оплата ${order.stars_price} Stars подтверждена сервером. На баланс зачислено ${formatSpk(order.spk_amount)}. SPARK покупается только за Telegram Stars и тратится на косметику.`,
          deepLink: { type: 'spark' },
          metaLabel: formatSpk(order.spk_amount, { withSign: true }),
        });
      }
      replaceTop({ name: 'success', spkAmount: order.spk_amount });
    },
    [replaceTop],
  );

  const handleFailed = useCallback(
    (message: string) => replaceTop({ name: 'failed', message }),
    [replaceTop],
  );

  const resetTo = (route: SparkRoute) => {
    if (route.name === 'home') {
      setStack([{ name: 'home' }]);
      return;
    }
    setStack([{ name: 'home' }, route]);
  };

  useEffect(() => {
    if (current.name === 'home') {
      return setTelegramBackButton(true, onClose);
    }
    if (current.name === 'waiting') {
      return setTelegramBackButton(true, () => {
        if (waitingBackRef.current) {
          waitingBackRef.current();
          return;
        }
        goBack();
      });
    }
    return setTelegramBackButton(true, goBack);
  }, [current.name, goBack, onClose]);

  if (current.name === 'packages') {
    return (
      <SparkPackagesScreen
        onBack={goBack}
        onSelectPackage={(pack) => push({ name: 'confirm', pack })}
      />
    );
  }
  if (current.name === 'confirm') {
    return (
      <SparkConfirmScreen
        pack={current.pack}
        onBack={goBack}
        onOrderCreated={(orderId) => replaceTop({ name: 'waiting', orderId })}
      />
    );
  }
  if (current.name === 'waiting') {
    return (
      <SparkWaitingScreen
        orderId={current.orderId}
        onBack={goBack}
        onPaid={handlePaid}
        onFailed={handleFailed}
        onRegisterBack={registerWaitingBack}
      />
    );
  }
  if (current.name === 'success') {
    return <SparkSuccessScreen spkAmount={current.spkAmount} onDone={() => resetTo({ name: 'home' })} />;
  }
  if (current.name === 'failed') {
    return (
      <SparkFailedScreen
        message={current.message}
        onRetry={() => resetTo({ name: 'packages' })}
        onDone={() => resetTo({ name: 'home' })}
      />
    );
  }
  if (current.name === 'history') {
    return <SparkHistoryScreen onBack={goBack} />;
  }
  if (current.name === 'shop') {
    return (
      <SparkShopScreen
        onBack={goBack}
        onOpenItem={(itemId) => push({ name: 'item', itemId })}
      />
    );
  }
  if (current.name === 'item') {
    return (
      <SparkItemScreen
        itemId={current.itemId}
        backLabel={previous?.name === 'inventory' ? 'Назад в инвентарь' : 'Назад в магазин'}
        displayName={displayName}
        photoUrl={photoUrl}
        onBack={goBack}
        onBuy={(item) => push({ name: 'purchase', item })}
        onApplied={(title) => push({ name: 'applied', title })}
      />
    );
  }
  if (current.name === 'purchase') {
    return (
      <SparkPurchaseConfirmScreen
        item={current.item}
        displayName={displayName}
        photoUrl={photoUrl}
        onBack={goBack}
        onPurchased={(item) => {
          if (getStoredSessionToken()) {
            void refreshLiveNotifications().catch(() => undefined);
          } else {
            pushDemoNotification({
              id: `n-spk-item-${item.id}`,
              kind: 'system',
              title: 'Улучшение куплено',
              preview: `${item.title} · ${formatSpk(item.price_spk)}`,
              body: `Предмет «${item.title}» добавлен в инвентарь SPARK. Его можно применить в профиле. Покупка списывает только SPARK, без TON.`,
              deepLink: { type: 'spark' },
              metaLabel: formatSpk(item.price_spk),
            });
          }
          setStack([{ name: 'home' }, { name: 'inventory' }, { name: 'item', itemId: item.id }]);
        }}
        onInsufficient={(item, balance) => replaceTop({ name: 'insufficient', item, balance })}
      />
    );
  }
  if (current.name === 'insufficient') {
    return (
      <SparkInsufficientScreen
        item={current.item}
        balance={current.balance}
        onBack={goBack}
        onBuyPackages={() => push({ name: 'packages' })}
      />
    );
  }
  if (current.name === 'inventory') {
    return (
      <SparkInventoryScreen
        displayName={displayName}
        photoUrl={photoUrl}
        onBack={goBack}
        onOpenShop={() => push({ name: 'shop' })}
        onOpenItem={(itemId) => push({ name: 'item', itemId })}
        onApplied={(title) => push({ name: 'applied', title })}
      />
    );
  }
  if (current.name === 'applied') {
    return (
      <SparkAppliedScreen
        title={current.title}
        displayName={displayName}
        photoUrl={photoUrl}
        onDone={goBack}
      />
    );
  }

  return (
    <SparkHomeScreen
      onBack={onClose}
      onBuy={() => push({ name: 'packages' })}
      onShop={() => push({ name: 'shop' })}
      onInventory={() => push({ name: 'inventory' })}
      onHistory={() => push({ name: 'history' })}
    />
  );
}
