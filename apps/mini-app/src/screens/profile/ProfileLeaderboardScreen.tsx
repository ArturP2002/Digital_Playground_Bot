import { useState } from 'react';
import { GlassCard, PlayerAvatar, ScreenHeader } from '../../components/ui';
import { type LeaderboardPeriod } from '../../data/demoProfile';
import { useProfileLeaderboard } from '../../data/liveProfile';
import { triggerHaptic, type NormalizedTelegramUser } from '../../lib/telegram';

export interface ProfileLeaderboardScreenProps {
  user: NormalizedTelegramUser | null;
  displayName: string;
  onBack: () => void;
}

function formatWins(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} победа`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} победы`;
  return `${count} побед`;
}

const PERIODS: Array<[LeaderboardPeriod, string]> = [
  ['day', 'День'],
  ['week', 'Неделя'],
  ['month', 'Месяц'],
  ['all', 'Всё время'],
];

/**
 * Таблица лидеров. Критерий одинаковый для всех: очки за победы.
 */
export function ProfileLeaderboardScreen({
  user,
  displayName,
  onBack,
}: ProfileLeaderboardScreenProps) {
  const [period, setPeriod] = useState<LeaderboardPeriod>('week');
  const board = useProfileLeaderboard(period);
  const leaders = board.leaders;
  const podium = leaders.slice(0, 3);
  const rest = leaders.slice(3);
  const me = board.me;
  const podiumOrder = [podium[1], podium[0], podium[2]].filter(Boolean);

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Рейтинг игроков" onBack={onBack} />

      <p className="text-[12px] leading-snug text-[#ADB2D5]">
        Рейтинг считается по очкам за победы и одинаков для всех игроков.
      </p>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {PERIODS.map(([id, label]) => {
          const active = period === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setPeriod(id);
              }}
              className="min-h-[36px] shrink-0 rounded-full px-3.5 text-[12px] font-bold cursor-pointer"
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

      {leaders.length === 0 ? (
        <GlassCard variant="default">
          <p className="text-center text-[13px] text-[#ADB2D5]">Пока нет побед за выбранный период.</p>
        </GlassCard>
      ) : (
      <GlassCard variant="hero" className="px-3 py-4">
        <div className="flex items-end justify-between gap-2">
          {podiumOrder.map((player) => {
            const isFirst = player.rank === 1;
            return (
              <div
                key={player.rank}
                className={`flex flex-1 flex-col items-center ${isFirst ? '-mt-2' : 'mt-4'}`}
              >
                <PlayerAvatar name={player.name} size={isFirst ? 'lg' : 'md'} />
                <p className="mt-2 max-w-full truncate text-[12px] font-bold text-[#F8F9FF]">
                  {player.name}
                </p>
                <p className="dp-tabular text-[11px] text-[#AEE1FF]">{player.points} очк.</p>
                <span
                  className="mt-2 flex h-8 w-8 items-center justify-center rounded-full text-[13px] font-extrabold"
                  style={{
                    background: isFirst
                      ? 'linear-gradient(145deg, #FFD66B, #FF8A3D)'
                      : player.rank === 2
                        ? 'linear-gradient(145deg, #D7DCF5, #8E97C4)'
                        : 'linear-gradient(145deg, #FFB27A, #C46A3A)',
                    color: '#0B0F24',
                  }}
                >
                  {player.rank}
                </span>
              </div>
            );
          })}
        </div>
      </GlassCard>
      )}

      <div className="flex flex-col gap-2.5">
        {rest.map((player) => (
          <GlassCard
            key={`${period}-${player.rank}`}
            variant="default"
            padded={false}
            className="flex items-center justify-between px-4 py-3"
          >
            <div className="flex items-center gap-3">
              <span className="dp-tabular w-7 text-center text-[14px] font-extrabold text-[#FFD66B]">
                #{player.rank}
              </span>
              <PlayerAvatar name={player.name} size="sm" />
              <div>
                <p className="text-[14px] font-bold text-[#F8F9FF]">{player.name}</p>
                <p className="text-[11px] text-[#ADB2D5]">{formatWins(player.wins)}</p>
              </div>
            </div>
            <span className="dp-tabular text-[13px] font-bold text-[#AEE1FF]">
              {player.points} очк.
            </span>
          </GlassCard>
        ))}
      </div>

      <GlassCard
        variant="magenta"
        padded={false}
        className="flex items-center justify-between px-4 py-3"
      >
        <div className="flex items-center gap-3">
          <span className="dp-tabular w-7 text-center text-[14px] font-extrabold text-[#FF4DCE]">
            {me.rank > 0 ? `#${me.rank}` : '—'}
          </span>
          <PlayerAvatar name={displayName} photoUrl={user?.photoUrl} size="sm" />
          <div>
            <p className="text-[14px] font-bold text-[#F8F9FF]">{displayName} (Вы)</p>
            <p className="text-[11px] text-[#D3C7E8]">{formatWins(me.wins)}</p>
          </div>
        </div>
        <span className="dp-tabular text-[13px] font-bold text-[#F8F9FF]">{me.points} очк.</span>
      </GlassCard>
    </div>
  );
}
