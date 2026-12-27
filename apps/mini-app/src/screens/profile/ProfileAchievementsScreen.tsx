import { Lock } from 'lucide-react';
import { useDuelSession } from '../../components/duel/DuelProvider';
import { useRocketSession } from '../../components/rocket/RocketProvider';
import { GlassCard, ScreenHeader } from '../../components/ui';
import { achievementsFromStats, useProfileStats } from '../../data/liveProfile';

export interface ProfileAchievementsScreenProps {
  onBack: () => void;
}

function rocketWinStreak(history: Array<{ outcome: string }>): number {
  let best = 0;
  let current = 0;
  for (const item of [...history].reverse()) {
    if (item.outcome === 'win') {
      current += 1;
      if (current > best) best = current;
    } else {
      current = 0;
    }
  }
  return best;
}

/**
 * Достижения: прогресс, открытые и закрытые бейджи без обещания TON-бонусов.
 */
export function ProfileAchievementsScreen({ onBack }: ProfileAchievementsScreenProps) {
  const stats = useProfileStats();
  const duel = useDuelSession();
  const rocket = useRocketSession();
  const duelWins = duel.live ? duel.history.filter((item) => item.outcome === 'win').length : stats.wins;
  const rocketStreak = rocket.live ? rocketWinStreak(rocket.history) : stats.bestWinStreak;
  const items = achievementsFromStats(stats, duelWins, rocketStreak);

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Достижения" onBack={onBack} />

      <div className="flex gap-2">
        {(['Достижения', 'Значки'] as const).map((label, idx) => (
          <span
            key={label}
            className="min-h-[36px] rounded-full px-4 py-2 text-[12px] font-bold"
            style={{
              background: idx === 0 ? 'var(--dp-gradient-b)' : 'rgba(23, 27, 62, 0.9)',
              border:
                idx === 0
                  ? '1px solid rgba(255, 77, 206, 0.55)'
                  : '1px solid rgba(122, 77, 255, 0.3)',
              color: idx === 0 ? '#F8F9FF' : '#ADB2D5',
            }}
          >
            {label}
          </span>
        ))}
      </div>

      <div className="flex flex-col gap-2.5">
        {items.map((item) => (
          <GlassCard
            key={item.id}
            variant={item.unlocked ? 'purple' : 'default'}
            padded={false}
            className="flex items-center gap-3 px-3.5 py-3"
          >
            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
              <img
                src={item.badgeSrc}
                alt=""
                aria-hidden="true"
                draggable={false}
                className={`h-14 w-14 object-contain ${item.unlocked ? '' : 'opacity-40 grayscale'}`}
              />
              {!item.unlocked && (
                <span className="absolute inset-0 flex items-center justify-center">
                  <Lock className="h-4 w-4 text-[#F8F9FF]" />
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className="text-[14px] font-bold text-[#F8F9FF]">{item.title}</p>
                <span className="dp-tabular shrink-0 text-[11px] font-bold text-[#AEE1FF]">
                  {item.progressLabel}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#ADB2D5]">{item.description}</p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#21204D]">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.round(item.progress * 100)}%`,
                    background: item.unlocked ? 'var(--dp-gradient-a)' : 'rgba(122, 77, 255, 0.45)',
                  }}
                />
              </div>
            </div>
          </GlassCard>
        ))}
      </div>
    </div>
  );
}
