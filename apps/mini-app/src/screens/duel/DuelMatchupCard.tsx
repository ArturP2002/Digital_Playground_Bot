import { GlassCard, PlayerAvatar, StatusBadge } from '../../components/ui';
import { formatChancePercent } from '../../lib/duelMath';
import { formatTonLabel } from '../../lib/nanotons';

export interface DuelMatchupSide {
  name: string;
  stakeNanotons: number;
  chanceHundredths?: number;
  highlight?: 'cyan' | 'magenta';
  badge?: string;
}

export interface DuelMatchupCardProps {
  left: DuelMatchupSide;
  right: DuelMatchupSide | null;
  bankNanotons?: number;
  feeNanotons?: number;
  prizeNanotons?: number;
  statusLabel?: string;
}

/**
 * VS-карточка Дуэли: ставки, шансы (не 50/50 при неравных ставках), банк и 4% комиссия.
 */
export function DuelMatchupCard({
  left,
  right,
  bankNanotons,
  feeNanotons,
  prizeNanotons,
  statusLabel,
}: DuelMatchupCardProps) {
  return (
    <GlassCard
      variant="magenta"
      className="relative overflow-hidden"
      style={{
        background:
          'linear-gradient(145deg, rgba(33, 32, 77, 0.96) 0%, rgba(23, 27, 62, 0.98) 55%, rgba(17, 19, 47, 0.99) 100%)',
      }}
    >
      {statusLabel ? (
        <div className="mb-3 flex justify-center">
          <StatusBadge tone="info" label={statusLabel} />
        </div>
      ) : null}

      <div className="flex items-start justify-between gap-2">
        <MatchSide side={left} align="left" />

        <div className="flex shrink-0 flex-col items-center pt-3">
          <span
            className="text-[18px] font-black tracking-tight text-[#F8F9FF]"
            style={{ textShadow: '0 0 18px rgba(255, 77, 206, 0.65)' }}
          >
            ПРОТИВ
          </span>
        </div>

        {right ? (
          <MatchSide side={right} align="right" />
        ) : (
          <div className="flex w-[42%] flex-col items-center gap-2">
            <div
              className="flex h-16 w-16 items-center justify-center rounded-full border border-dashed border-[#7A4DFF]/50 bg-[#171B3E]/80 text-[22px] font-extrabold text-[#ADB2D5]"
            >
              ?
            </div>
            <p className="text-center text-[12px] font-semibold text-[#ADB2D5]">Ожидание</p>
          </div>
        )}
      </div>

      {bankNanotons !== undefined &&
      feeNanotons !== undefined &&
      prizeNanotons !== undefined ? (
        <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-[#7A4DFF]/25 bg-[#0B0F24]/45 px-2.5 py-3">
          <Stat label="Банк" value={formatTonLabel(bankNanotons)} />
          <Stat label="Комиссия 4%" value={formatTonLabel(feeNanotons)} muted />
          <Stat label="Приз" value={formatTonLabel(prizeNanotons)} accent />
        </div>
      ) : null}
    </GlassCard>
  );
}

function MatchSide({
  side,
  align,
}: {
  side: DuelMatchupSide;
  align: 'left' | 'right';
}) {
  const accent = side.highlight ?? (align === 'left' ? 'cyan' : 'magenta');
  return (
    <div
      className={[
        'flex w-[42%] flex-col gap-2',
        align === 'left' ? 'items-start' : 'items-end',
      ].join(' ')}
    >
      <PlayerAvatar name={side.name} size="xl" />
      <div className={align === 'right' ? 'text-right' : 'text-left'}>
        <p className="truncate text-[13px] font-extrabold text-[#F8F9FF]">{side.name}</p>
        {side.badge ? (
          <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wide text-[#AEE1FF]">
            {side.badge}
          </p>
        ) : null}
        <p
          className="mt-1.5 dp-tabular text-[14px] font-extrabold"
          style={{ color: accent === 'cyan' ? '#00D1FF' : '#FF4DCE' }}
        >
          {formatTonLabel(side.stakeNanotons)}
        </p>
        {side.chanceHundredths !== undefined ? (
          <p className="mt-0.5 text-[11px] font-semibold text-[#ADB2D5]">
            Шанс {formatChancePercent(side.chanceHundredths)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  muted,
  accent,
}: {
  label: string;
  value: string;
  muted?: boolean;
  accent?: boolean;
}) {
  return (
    <div className="min-w-0 text-center">
      <p className="text-[10px] font-semibold text-[#ADB2D5]">{label}</p>
      <p
        className={[
          'mt-0.5 truncate dp-tabular text-[12px] font-extrabold',
          accent ? 'text-[#24E5B5]' : muted ? 'text-[#C7CBE8]' : 'text-[#F8F9FF]',
        ].join(' ')}
      >
        {value}
      </p>
    </div>
  );
}
