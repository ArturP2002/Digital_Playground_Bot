import { useState } from 'react';
import { GlassCard, ScreenHeader } from '../../components/ui';
import {
  DEMO_ACTIVITY_7,
  DEMO_ACTIVITY_30,
  DEMO_PROFILE,
} from '../../data/demoProfile';
import { triggerHaptic } from '../../lib/telegram';

export interface ProfileStatsScreenProps {
  onBack: () => void;
}

type StatsPeriod = '7' | '30';

/**
 * Расширенная статистика игрока. Все суммы — личные, не общий банк игр.
 */
export function ProfileStatsScreen({ onBack }: ProfileStatsScreenProps) {
  const [period, setPeriod] = useState<StatsPeriod>('7');
  const bars = period === '7' ? DEMO_ACTIVITY_7 : DEMO_ACTIVITY_30;
  const maxValue = Math.max(...bars, 1);

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Моя статистика" onBack={onBack} />

      <div className="flex justify-center">
        <img
          src="/assets/profile/profile-trophy.webp"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="h-[92px] w-auto object-contain"
          style={{ filter: 'drop-shadow(0 10px 22px rgba(255, 201, 74, 0.35))' }}
        />
      </div>

      <div className="flex justify-center gap-2">
        {(
          [
            ['7', '7 дней'],
            ['30', '30 дней'],
          ] as const
        ).map(([id, label]) => {
          const active = period === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setPeriod(id);
              }}
              className="min-h-[36px] rounded-full px-4 text-[12px] font-bold cursor-pointer"
              style={{
                background: active ? 'var(--dp-gradient-b)' : 'rgba(23, 27, 62, 0.9)',
                border: active
                  ? '1px solid rgba(255, 77, 206, 0.55)'
                  : '1px solid rgba(122, 77, 255, 0.3)',
                color: active ? '#F8F9FF' : '#ADB2D5',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      <GlassCard variant="purple" className="grid grid-cols-3 divide-x divide-[#7A4DFF]/25 text-center">
        <div className="px-2">
          <p className="dp-tabular text-[22px] font-extrabold text-[#24E5B5]">{DEMO_PROFILE.wins}</p>
          <p className="mt-0.5 text-[11px] text-[#ADB2D5]">Побед</p>
        </div>
        <div className="px-2">
          <p className="dp-tabular text-[22px] font-extrabold text-[#FF4D7E]">{DEMO_PROFILE.losses}</p>
          <p className="mt-0.5 text-[11px] text-[#ADB2D5]">Поражений</p>
        </div>
        <div className="px-2">
          <p className="dp-tabular text-[22px] font-extrabold text-[#00D1FF]">
            {DEMO_PROFILE.winRatePercent}%
          </p>
          <p className="mt-0.5 text-[11px] text-[#ADB2D5]">Процент побед</p>
        </div>
      </GlassCard>

      <GlassCard variant="default" className="flex flex-col gap-3">
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-[#ADB2D5]">Сыграно игр</span>
          <span className="dp-tabular font-bold text-[#F8F9FF]">{DEMO_PROFILE.gamesPlayed}</span>
        </div>
        <div className="h-px bg-[#7A4DFF]/15" />
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-[#ADB2D5]">Лучшая серия побед</span>
          <span className="dp-tabular font-bold text-[#24E5B5]">{DEMO_PROFILE.bestWinStreak}</span>
        </div>
        <div className="h-px bg-[#7A4DFF]/15" />
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-[#ADB2D5]">Личный оборот ставок</span>
          <span className="dp-tabular font-bold text-[#AEE1FF]">
            {DEMO_PROFILE.personalVolumeTon} TON
          </span>
        </div>
        <div className="h-px bg-[#7A4DFF]/15" />
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-[#ADB2D5]">Лучший личный выигрыш</span>
          <span className="dp-tabular font-bold text-[#24E5B5]">
            {DEMO_PROFILE.bestPersonalWinTon} TON
          </span>
        </div>
        <div className="h-px bg-[#7A4DFF]/15" />
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-[#ADB2D5]">Макс. личная ставка</span>
          <span className="dp-tabular font-bold text-[#AEE1FF]">
            {DEMO_PROFILE.maxPersonalStakeTon} TON
          </span>
        </div>
      </GlassCard>

      <GlassCard variant="cyan">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-extrabold text-[#F8F9FF]">Активность</h2>
          <span className="text-[11px] font-semibold text-[#AEE1FF]">
            Матчи за {period} дней
          </span>
        </div>
        <div className="mt-4 flex h-28 items-end justify-between gap-1 overflow-x-auto">
          {bars.map((value, idx) => (
            <div
              key={`${period}-${idx}`}
              className="flex h-full min-w-[6px] flex-1 flex-col items-center justify-end gap-1.5"
            >
              <div
                className="w-full rounded-t-lg"
                style={{
                  height: `${Math.max(12, (value / maxValue) * 100)}%`,
                  background:
                    idx === bars.length - 1
                      ? 'var(--dp-gradient-a)'
                      : 'linear-gradient(180deg, rgba(122,77,255,0.85) 0%, rgba(23,27,62,0.5) 100%)',
                }}
              />
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}
