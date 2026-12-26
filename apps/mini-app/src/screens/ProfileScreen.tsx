import { useCallback, useEffect, useState } from 'react';
import type { NavTabId } from '../components/ui';
import {
  setTelegramBackButton,
  triggerHaptic,
  type NormalizedTelegramUser,
} from '../lib/telegram';
import { ProfileAchievementsScreen } from './profile/ProfileAchievementsScreen';
import { ProfileHistoryScreen } from './profile/ProfileHistoryScreen';
import { ProfileLeaderboardScreen } from './profile/ProfileLeaderboardScreen';
import { ProfileRootScreen, type ProfileSection } from './profile/ProfileRootScreen';
import { ProfileSettingsScreen } from './profile/ProfileSettingsScreen';
import { ProfileStatsScreen } from './profile/ProfileStatsScreen';

export interface ProfileScreenProps {
  user: NormalizedTelegramUser | null;
  onNavigateTab: (tab: NavTabId) => void;
  /** Прямой вход в инвентарь Gifts (экран 37). */
  onOpenGiftsInventory?: () => void;
  /** Вход в SPARK / магазин улучшений. */
  onOpenSpark?: () => void;
  onOpenAdmin?: () => void;
}

/**
 * Роутер вкладки «Профиль»: корень и внутренние разделы.
 * При уходе с вкладки компонент размонтируется, поэтому раздел сбрасывается.
 */
export function ProfileScreen({
  user,
  onNavigateTab,
  onOpenGiftsInventory,
  onOpenSpark,
  onOpenAdmin,
}: ProfileScreenProps) {
  const [section, setSection] = useState<ProfileSection>('root');
  const [displayName, setDisplayName] = useState(user?.displayName ?? 'Игрок #1024');

  useEffect(() => {
    if (user?.displayName) {
      setDisplayName(user.displayName);
    }
  }, [user?.displayName]);

  const goRoot = useCallback(() => {
    triggerHaptic('light');
    setSection('root');
  }, []);

  const openSection = (next: ProfileSection) => {
    triggerHaptic('light');
    setSection(next);
  };

  useEffect(() => {
    if (section === 'root') {
      return setTelegramBackButton(false);
    }
    return setTelegramBackButton(true, goRoot);
  }, [section, goRoot]);

  if (section === 'stats') {
    return <ProfileStatsScreen onBack={goRoot} />;
  }
  if (section === 'history') {
    return <ProfileHistoryScreen onBack={goRoot} />;
  }
  if (section === 'achievements') {
    return <ProfileAchievementsScreen onBack={goRoot} />;
  }
  if (section === 'leaderboard') {
    return (
      <ProfileLeaderboardScreen user={user} displayName={displayName} onBack={goRoot} />
    );
  }
  if (section === 'settings') {
    return (
      <ProfileSettingsScreen
        displayName={displayName}
        onDisplayNameChange={setDisplayName}
        onBack={goRoot}
      />
    );
  }

  return (
    <ProfileRootScreen
      user={user}
      displayName={displayName}
      onOpenSection={openSection}
      onOpenGifts={() => {
        if (onOpenGiftsInventory) {
          onOpenGiftsInventory();
          return;
        }
        onNavigateTab('gifts');
      }}
      onOpenSpark={onOpenSpark}
      onOpenAdmin={onOpenAdmin}
    />
  );
}
