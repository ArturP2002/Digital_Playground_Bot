import { useEffect, useId, useRef, useState } from 'react';
import { BALL_SECTORS, type BallSector } from '../../lib/ballMath';
import './BallGameWheel.css';

export type BallGamePhase = 'betting' | 'spinning' | 'resolved';

export interface BallGameWheelProps {
  roundId: string;
  phase: BallGamePhase;
  /** Выигрышный сектор только после серверного reveal — анимация к нему подводит. */
  winningSector?: BallSector | null;
  /** Сектора ставки игрока (подсветка до/во время спина). */
  highlightedSectors?: BallSector[];
  /** Сразу финальный кадр без докрутки (повторный вход в settled). */
  instantReveal?: boolean;
  onRevealComplete?: () => void;
}

const CX = 170;
const CY = 170;
const WHEEL_RADIUS = 123;
/** Внешняя круговая дорожка шара (явно снаружи колеса). */
const BALL_ORBIT = 143;
const FINISH_MS = 2800;

const COLORS: Record<BallSector, string> = {
  1: '#7A4DFF',
  2: '#00C9F0',
  3: '#FF4DCE',
  4: '#E5A94F',
  5: '#4E9BF6',
  6: '#B26CFA',
};

type Angles = { wheel: number; ball: number };

const rad = (deg: number) => (deg * Math.PI) / 180;

function sectorPath(index: number): string {
  const start = -90 + index * 60;
  const end = start + 60;
  const x1 = CX + WHEEL_RADIUS * Math.cos(rad(start));
  const y1 = CY + WHEEL_RADIUS * Math.sin(rad(start));
  const x2 = CX + WHEEL_RADIUS * Math.cos(rad(end));
  const y2 = CY + WHEEL_RADIUS * Math.sin(rad(end));
  return `M ${CX} ${CY} L ${x1} ${y1} A ${WHEEL_RADIUS} ${WHEEL_RADIUS} 0 0 1 ${x2} ${y2} Z`;
}

function easeOutQuint(t: number) {
  return 1 - (1 - t) ** 5;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Neon Gravity: колесо по часовой, шар по внешней дорожке против часовой.
 * Исход задаёт сервер/демо; анимация только визуально сходится к сектору.
 */
export function BallGameWheel({
  roundId,
  phase,
  winningSector = null,
  highlightedSectors = [],
  instantReveal = false,
  onRevealComplete,
}: BallGameWheelProps) {
  const uid = useId().replace(/:/g, '');
  const [angles, setAngles] = useState<Angles>({ wheel: 0, ball: -90 });
  const [revealed, setRevealed] = useState(false);
  const [showFlash, setShowFlash] = useState(false);
  const anglesRef = useRef<Angles>({ wheel: 0, ball: -90 });
  const callbackRef = useRef(onRevealComplete);
  const reducedRef = useRef(prefersReducedMotion());

  useEffect(() => {
    callbackRef.current = onRevealComplete;
  }, [onRevealComplete]);

  useEffect(() => {
    reducedRef.current = prefersReducedMotion();
    const initial = { wheel: 0, ball: -90 };
    anglesRef.current = initial;
    setAngles(initial);
    setRevealed(false);
    setShowFlash(false);
  }, [roundId]);

  useEffect(() => {
    if (phase === 'betting') return;

    let raf = 0;
    let cancelled = false;
    const start = performance.now();
    const initial = { ...anglesRef.current };

    if (phase === 'spinning') {
      if (reducedRef.current) return;

      const animate = (now: number) => {
        if (cancelled) return;
        const seconds = (now - start) / 1000;
        // Колесо CW (+), шар CCW (−) — художественные скорости, не RNG исхода.
        const next = {
          wheel: initial.wheel + seconds * 240,
          ball: initial.ball - seconds * 430,
        };
        anglesRef.current = next;
        setAngles(next);
        raf = requestAnimationFrame(animate);
      };
      raf = requestAnimationFrame(animate);
    }

    if (
      phase === 'resolved' &&
      winningSector != null &&
      Number.isInteger(winningSector) &&
      winningSector >= 1 &&
      winningSector <= 6
    ) {
      setRevealed(false);
      setShowFlash(false);

      // Центр сектора i в исходном колесе (i = 0…5 → сектор 1…6).
      const centerAngle = -90 + (winningSector - 0.5) * 60;
      // В финале шар сверху (−90°); колесо подводит сектор под шар.
      const targetBallPosition = -90;
      const baseWheel = targetBallPosition - centerAngle;
      const wheelTurns = Math.ceil((initial.wheel + 720 - baseWheel) / 360);
      const targetWheel = baseWheel + wheelTurns * 360;
      const ballTurns = Math.ceil((targetBallPosition - initial.ball + 1080) / 360);
      const targetBall = targetBallPosition - ballTurns * 360;

      if (reducedRef.current || instantReveal) {
        const next = { wheel: targetWheel, ball: targetBallPosition };
        anglesRef.current = next;
        setAngles(next);
        setRevealed(true);
        setShowFlash(!instantReveal);
        if (!instantReveal) callbackRef.current?.();
        return;
      }

      const animateFinish = (now: number) => {
        if (cancelled) return;
        const t = Math.min(1, (now - start) / FINISH_MS);
        const eased = easeOutQuint(t);
        const next = {
          wheel: initial.wheel + (targetWheel - initial.wheel) * eased,
          ball: initial.ball + (targetBall - initial.ball) * eased,
        };
        anglesRef.current = next;
        setAngles(next);
        if (t < 1) {
          raf = requestAnimationFrame(animateFinish);
        } else {
          setRevealed(true);
          setShowFlash(true);
          callbackRef.current?.();
        }
      };
      raf = requestAnimationFrame(animateFinish);
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [roundId, phase, winningSector, instantReveal]);

  const bx = CX + BALL_ORBIT * Math.cos(rad(angles.ball));
  const by = CY + BALL_ORBIT * Math.sin(rad(angles.ball));

  // Короткий шлейф шара (против направления движения).
  const trailPoints: string[] = [];
  if (phase === 'spinning' || (phase === 'resolved' && !revealed)) {
    for (let i = 1; i <= 8; i += 1) {
      const a = angles.ball + i * 7;
      const tx = CX + BALL_ORBIT * Math.cos(rad(a));
      const ty = CY + BALL_ORBIT * Math.sin(rad(a));
      trailPoints.push(`${tx.toFixed(1)},${ty.toFixed(1)}`);
    }
  }

  const statusLabel =
    phase === 'betting'
      ? 'Принимаем ставки'
      : phase === 'spinning'
        ? 'Шар в движении'
        : revealed
          ? `Выпал сектор ${winningSector}`
          : 'Шар замедляется';

  return (
    <div className={`ball-arena ball-arena--${phase}`}>
      <div className="ball-arena__status">{statusLabel}</div>

      <svg
        className="ball-arena__svg"
        viewBox="0 0 340 340"
        role="img"
        aria-label="Колесо с шестью секторами и шаром на внешней дорожке"
      >
        <defs>
          <radialGradient id={`${uid}-bg`}>
            <stop stopColor="#7A4DFF" stopOpacity={0.3} />
            <stop offset="1" stopColor="#7A4DFF" stopOpacity={0} />
          </radialGradient>
          <radialGradient id={`${uid}-sphere`} cx="30%" cy="25%">
            <stop stopColor="#FFFFFF" />
            <stop offset="0.4" stopColor="#C5FCFF" />
            <stop offset="1" stopColor="#00A7EC" />
          </radialGradient>
          <linearGradient id={`${uid}-track`}>
            <stop stopColor="#00D1FF" />
            <stop offset="0.5" stopColor="#7A4DFF" />
            <stop offset="1" stopColor="#FF4DCE" />
          </linearGradient>
          <filter id={`${uid}-blur`} x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
        </defs>

        <circle cx={CX} cy={CY} r={165} fill={`url(#${uid}-bg)`} />

        {/* Явная внешняя дорожка шара */}
        <circle
          cx={CX}
          cy={CY}
          r={BALL_ORBIT}
          fill="none"
          stroke="#3B2E79"
          strokeWidth={18}
        />
        <circle
          cx={CX}
          cy={CY}
          r={BALL_ORBIT}
          fill="none"
          stroke={`url(#${uid}-track)`}
          strokeWidth={2.5}
          opacity={0.85}
        />

        <g transform={`rotate(${angles.wheel} ${CX} ${CY})`}>
          {BALL_SECTORS.map((sector, i) => {
            const angle = -60 + i * 60;
            const tx = CX + 78 * Math.cos(rad(angle));
            const ty = CY + 78 * Math.sin(rad(angle));
            const isWinner = revealed && winningSector === sector;
            const isBet = highlightedSectors.includes(sector);
            return (
              <g key={sector}>
                <path
                  d={sectorPath(i)}
                  fill={COLORS[sector]}
                  stroke={isBet && !revealed ? '#F8F9FF' : '#241B50'}
                  strokeWidth={isBet && !revealed ? 3.5 : 3}
                  opacity={revealed && !isWinner ? 0.48 : 1}
                />
                <text
                  x={tx}
                  y={ty + 7}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize={22}
                  fontWeight={800}
                  style={{ fontFamily: 'Manrope, sans-serif' }}
                >
                  {sector}
                </text>
                {isWinner ? (
                  <path
                    d={sectorPath(i)}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth={5}
                    className="ball-winning-sector"
                  />
                ) : null}
              </g>
            );
          })}
        </g>

        <circle
          cx={CX}
          cy={CY}
          r={31}
          fill="#181435"
          stroke="#D1A8FF"
          strokeWidth={4}
        />
        <text
          x={CX}
          y={CY + 5}
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize={12}
          fontWeight={900}
          style={{ fontFamily: 'Manrope, sans-serif' }}
        >
          ШАР
        </text>

        {trailPoints.length > 0 ? (
          <polyline
            className="ball-trail"
            points={trailPoints.join(' ')}
            fill="none"
            stroke="#00D1FF"
            strokeWidth={4}
            strokeLinecap="round"
            opacity={0.45}
          />
        ) : null}

        <circle
          cx={bx}
          cy={by}
          r={23}
          fill="#00D1FF"
          opacity={0.55}
          filter={`url(#${uid}-blur)`}
        />
        <circle
          cx={bx}
          cy={by}
          r={12}
          fill={`url(#${uid}-sphere)`}
          stroke="#FFFFFF"
          strokeWidth={2}
        />

        {revealed ? (
          <>
            <line
              x1={CX}
              y1={CY}
              x2={bx}
              y2={by}
              stroke="#FFFFFF"
              strokeWidth={2}
              strokeDasharray="5 7"
              opacity={0.8}
            />
            <circle
              cx={bx}
              cy={by}
              r={24}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={3}
              className="ball-impact"
            />
          </>
        ) : null}
      </svg>

      {showFlash ? <div className="ball-arena__flash" aria-hidden="true" /> : null}

      {revealed && winningSector != null ? (
        <div className="ball-arena__result">
          <span>Выигрышный сектор</span>
          <strong className="dp-tabular">{winningSector}</strong>
        </div>
      ) : null}

      <p className="ball-arena__hint">
        Шар на внешней круговой дорожке. Исход зафиксирован до старта; анимация
        только приводит к нему.
      </p>
    </div>
  );
}
