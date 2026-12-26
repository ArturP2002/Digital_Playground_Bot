import { useEffect, useRef, useState } from 'react';
import {
  BALL_SECTORS,
  sectorCenterDegrees,
  type BallSector,
} from '../../lib/ballMath';
import { SECTOR_COLORS } from '../../components/ui/SectorChip';

export interface BallWheelProps {
  /** Исход заранее (сервер/демо); анимация останавливается на нём. */
  targetSector: BallSector | null;
  spinning: boolean;
  /** Вызов по завершении анимации остановки. */
  onSpinComplete?: () => void;
  /** Подсветка выбранных секторов игрока. */
  highlightedSectors?: BallSector[];
  className?: string;
}

const SIZE = 280;
const CX = SIZE / 2;
const CY = SIZE / 2;
/** Радиус колеса (секторы). */
const WHEEL_R = 98;
/** Центр внешней дорожки шара (явно снаружи колеса). */
const TRACK_R = 118;
const BALL_R = 9;
const TRACK_STROKE = 14;

const SECTOR_FILLS: Record<BallSector, string> = {
  1: 'rgba(122, 77, 255, 0.85)',
  2: 'rgba(0, 209, 255, 0.8)',
  3: 'rgba(255, 77, 206, 0.8)',
  4: 'rgba(36, 229, 181, 0.8)',
  5: 'rgba(174, 225, 255, 0.75)',
  6: 'rgba(184, 77, 255, 0.85)',
};

function polar(cx: number, cy: number, r: number, deg: number) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function sectorPath(sector: BallSector): string {
  const start = (sector - 1) * 60;
  const end = start + 60;
  const p0 = polar(CX, CY, WHEEL_R, start);
  const p1 = polar(CX, CY, WHEEL_R, end);
  return [
    `M ${CX} ${CY}`,
    `L ${p0.x} ${p0.y}`,
    `A ${WHEEL_R} ${WHEEL_R} 0 0 1 ${p1.x} ${p1.y}`,
    'Z',
  ].join(' ');
}

/**
 * Колесо 6 секторов + шар по явной внешней круговой дорожке.
 * Исход задаётся заранее; анимация только визуально к нему сходится.
 */
export function BallWheel({
  targetSector,
  spinning,
  onSpinComplete,
  highlightedSectors = [],
  className = '',
}: BallWheelProps) {
  const [ballAngle, setBallAngle] = useState(0);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onSpinComplete);
  onCompleteRef.current = onSpinComplete;
  const rafRef = useRef<number | null>(null);
  /** Колесо не вращаем: угол шара = угол сектора в той же системе координат. */
  const ballAngleRef = useRef(0);

  useEffect(() => {
    completedRef.current = false;
  }, [targetSector, spinning]);

  useEffect(() => {
    if (!spinning || targetSector === null) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const targetAngle = sectorCenterDegrees(targetSector);
    // Несколько полных оборотов + финальный угол центра сектора.
    const extraTurns = 4;
    const startBall = ballAngleRef.current % 360;
    const finalBall = startBall + extraTurns * 360 + ((targetAngle - startBall + 360) % 360);

    if (reduceMotion) {
      ballAngleRef.current = targetAngle;
      setBallAngle(targetAngle);
      if (!completedRef.current) {
        completedRef.current = true;
        onCompleteRef.current?.();
      }
      return;
    }

    const durationMs = 4200;
    const start = performance.now();
    const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const e = easeOutCubic(t);
      const angle = startBall + (finalBall - startBall) * e;
      ballAngleRef.current = angle;
      setBallAngle(angle);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        ballAngleRef.current = finalBall;
        setBallAngle(finalBall);
        if (!completedRef.current) {
          completedRef.current = true;
          onCompleteRef.current?.();
        }
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [spinning, targetSector]);

  const ballPos = polar(CX, CY, TRACK_R, ballAngle);

  return (
    <div
      className={['relative mx-auto select-none', className].filter(Boolean).join(' ')}
      style={{ width: SIZE, height: SIZE }}
      aria-hidden="true"
    >
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
        {/* Явная внешняя дорожка шара */}
        <circle
          cx={CX}
          cy={CY}
          r={TRACK_R}
          fill="none"
          stroke="rgba(0, 209, 255, 0.22)"
          strokeWidth={TRACK_STROKE}
        />
        <circle
          cx={CX}
          cy={CY}
          r={TRACK_R}
          fill="none"
          stroke="rgba(122, 77, 255, 0.45)"
          strokeWidth={2}
          strokeDasharray="4 6"
        />
        <circle
          cx={CX}
          cy={CY}
          r={TRACK_R + TRACK_STROKE / 2 - 1}
          fill="none"
          stroke="rgba(174, 225, 255, 0.35)"
          strokeWidth={1.5}
        />
        <circle
          cx={CX}
          cy={CY}
          r={TRACK_R - TRACK_STROKE / 2 + 1}
          fill="none"
          stroke="rgba(174, 225, 255, 0.25)"
          strokeWidth={1.5}
        />

        <g>
          {BALL_SECTORS.map((sector) => {
            const hi = highlightedSectors.includes(sector);
            return (
              <path
                key={sector}
                d={sectorPath(sector)}
                fill={SECTOR_FILLS[sector]}
                stroke={hi ? '#F8F9FF' : 'rgba(11, 15, 36, 0.65)'}
                strokeWidth={hi ? 2.5 : 1.5}
                opacity={hi ? 1 : 0.92}
              />
            );
          })}
          {BALL_SECTORS.map((sector) => {
            const mid = sectorCenterDegrees(sector);
            const label = polar(CX, CY, WHEEL_R * 0.62, mid);
            return (
              <text
                key={`lbl-${sector}`}
                x={label.x}
                y={label.y}
                textAnchor="middle"
                dominantBaseline="middle"
                fill="#F8F9FF"
                fontSize="18"
                fontWeight="800"
                style={{ fontFamily: 'Manrope, sans-serif' }}
              >
                {sector}
              </text>
            );
          })}
          <circle cx={CX} cy={CY} r={22} fill="#11132F" stroke="#7A4DFF" strokeWidth={2} />
          <circle cx={CX} cy={CY} r={8} fill="#00D1FF" opacity={0.9} />
        </g>

        {/* Шар на внешней дорожке */}
        <circle
          cx={ballPos.x}
          cy={ballPos.y}
          r={BALL_R + 3}
          fill="rgba(0, 209, 255, 0.35)"
        />
        <circle
          cx={ballPos.x}
          cy={ballPos.y}
          r={BALL_R}
          fill="url(#ballGradient)"
          stroke="#F8F9FF"
          strokeWidth={1.5}
        />
        <defs>
          <radialGradient id="ballGradient" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#E8FBFF" />
            <stop offset="45%" stopColor="#27E2FF" />
            <stop offset="100%" stopColor="#0077AA" />
          </radialGradient>
        </defs>
      </svg>

      {targetSector !== null && !spinning ? (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-1 text-center text-[11px] font-bold"
          style={{ color: SECTOR_COLORS[targetSector] }}
        >
          Сектор {targetSector}
        </div>
      ) : null}
    </div>
  );
}
