import { Bell, Globe, Smartphone, UserRound, Volume2 } from 'lucide-react';
import { useState } from 'react';
import { GlassCard, ScreenHeader } from '../../components/ui';
import { triggerHaptic } from '../../lib/telegram';

export interface ProfileSettingsScreenProps {
  displayName: string;
  onDisplayNameChange: (next: string) => void;
  onBack: () => void;
}

/**
 * Настройки профиля: демо-ник, звук, вибрация, уведомления, язык.
 */
export function ProfileSettingsScreen({
  displayName,
  onDisplayNameChange,
  onBack,
}: ProfileSettingsScreenProps) {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [vibrationEnabled, setVibrationEnabled] = useState(true);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [draftName, setDraftName] = useState(displayName);

  const toggle = (setter: React.Dispatch<React.SetStateAction<boolean>>) => {
    triggerHaptic('selection');
    setter((prev) => !prev);
  };

  const saveName = () => {
    const next = draftName.trim();
    if (!next) return;
    triggerHaptic('light');
    onDisplayNameChange(next);
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Настройки" onBack={onBack} />

      <GlassCard variant="default" className="flex flex-col gap-3">
        <label className="flex items-center gap-2 text-[13px] font-semibold text-[#AEE1FF]">
          <UserRound className="h-4 w-4" />
          Отображаемое имя
        </label>
        <div className="flex gap-2">
          <input
            value={draftName}
            onChange={(event) => setDraftName(event.target.value)}
            maxLength={24}
            className="h-11 min-w-0 flex-1 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F] px-3 text-[14px] text-[#F8F9FF] outline-none"
          />
          <button
            type="button"
            onClick={saveName}
            className="h-11 shrink-0 rounded-2xl px-4 text-[13px] font-bold text-[#F8F9FF] cursor-pointer"
            style={{ background: 'var(--dp-gradient-b)' }}
          >
            Сохранить
          </button>
        </div>
        <p className="text-[11px] text-[#ADB2D5]">
          В демо имя сохраняется только в текущей сессии мини-приложения.
        </p>
      </GlassCard>

      <GlassCard variant="default" padded={false} className="divide-y divide-[#7A4DFF]/15">
        {[
          {
            label: 'Уведомления',
            icon: Bell,
            value: notificationsEnabled,
            onToggle: () => toggle(setNotificationsEnabled),
          },
          {
            label: 'Звук в играх',
            icon: Volume2,
            value: soundEnabled,
            onToggle: () => toggle(setSoundEnabled),
          },
          {
            label: 'Вибрация',
            icon: Smartphone,
            value: vibrationEnabled,
            onToggle: () => toggle(setVibrationEnabled),
          },
        ].map((row) => {
          const Icon = row.icon;
          return (
            <button
              key={row.label}
              type="button"
              onClick={row.onToggle}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left cursor-pointer"
            >
              <span className="flex items-center gap-3 text-[14px] font-semibold text-[#F8F9FF]">
                <Icon className="h-5 w-5 text-[#AEE1FF]" />
                {row.label}
              </span>
              <span
                className={`flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${
                  row.value ? 'bg-[#7A4DFF]' : 'bg-[#21204D]'
                }`}
              >
                <span
                  className={`h-5 w-5 rounded-full bg-[#F8F9FF] transition-transform ${
                    row.value ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>
          );
        })}

        <div className="flex items-center justify-between px-4 py-3.5">
          <span className="flex items-center gap-3 text-[14px] font-semibold text-[#F8F9FF]">
            <Globe className="h-5 w-5 text-[#AEE1FF]" />
            Язык
          </span>
          <span className="rounded-full border border-[#00D1FF]/35 bg-[#171B3E] px-3 py-1 text-[12px] font-bold text-[#AEE1FF]">
            Русский
          </span>
        </div>
      </GlassCard>
    </div>
  );
}
