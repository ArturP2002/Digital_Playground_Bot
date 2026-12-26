import { useCallback, useEffect, useState } from 'react';
import type { NotificationDeepLink } from '../data/demoNotifications';
import { setTelegramBackButton, triggerHaptic } from '../lib/telegram';
import { NotificationDetailScreen } from './notifications/NotificationDetailScreen';
import { NotificationsListScreen } from './notifications/NotificationsListScreen';

export type NotificationsSection = 'list' | 'detail';

export interface NotificationsScreenProps {
  onClose: () => void;
  onFollowLink: (link: NotificationDeepLink) => void;
}

/**
 * Роутер экранов 3–4: список уведомлений и детали.
 */
export function NotificationsScreen({
  onClose,
  onFollowLink,
}: NotificationsScreenProps) {
  const [section, setSection] = useState<NotificationsSection>('list');
  const [notificationId, setNotificationId] = useState<string | null>(null);

  const goList = useCallback(() => {
    triggerHaptic('light');
    setSection('list');
    setNotificationId(null);
  }, []);

  useEffect(() => {
    if (section === 'list') {
      return setTelegramBackButton(true, onClose);
    }
    return setTelegramBackButton(true, goList);
  }, [section, onClose, goList]);

  if (section === 'detail' && notificationId) {
    return (
      <NotificationDetailScreen
        notificationId={notificationId}
        onBack={goList}
        onFollowLink={(link) => {
          onFollowLink(link);
        }}
      />
    );
  }

  return (
    <NotificationsListScreen
      onBack={onClose}
      onOpenDetail={(id) => {
        setNotificationId(id);
        setSection('detail');
      }}
    />
  );
}
