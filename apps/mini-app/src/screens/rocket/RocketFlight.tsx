import { useEffect, useId, useRef, useState } from 'react';
import {
  formatMultiplierMilli,
  multiplierAtElapsedMs,
  type MultiplierMilli,
} from '../../lib/rocketMath';
import './RocketFlight.css';

export type RocketFlightPhase = 'waiting' | 'running' | 'crashed';

export interface RocketFlightProps {
  roundId: string;
  phase: RocketFlightPhase;
  /** Unix ms старта RUNNING (общий для всех клиентов). */
  startAtMs?: number | null;
  /** Серверный elapsed на момент снимка. */
  elapsedMs?: number | null;
  /** Локальное время получения серверного elapsed. */
  elapsedReceivedAtMs?: number | null;
  /** Заморозка после краша (ms от старта). */
  crashElapsedMs?: number | null;
  /**
   * Отображаемый коэффициент веса (milli). Если не передан —
   * считается из elapsed той же формулой, что и демо-математика.
   */
  multiplierMilli?: MultiplierMilli;
  /** Игрок уже зафиксировался — визуальный акцент, полёт продолжается. */
  cashedOut?: boolean;
}

const WIDTH = 360;
const HEIGHT = 245;
/** Ассет смотрит вверх-вправо (~45°); выравниваем нос с осью +X до поворота по касательной. */
const SPRITE_NOSE_OFFSET_DEG = 45;
/** Покачивание ±2° в полёте. */
const WOBBLE_DEG = 2;

function positionAt(seconds: number): { x: number; y: number } {
  const progress = 1 - Math.exp(-seconds / 11);
  const x = 26 + 300 * progress;
  const y = 215 - 188 * Math.pow(progress, 1.48);
  return { x, y };
}

function buildTrail(seconds: number, pointCount = 48): string {
  if (seconds <= 0) {
    const p = positionAt(0);
    return `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
  }
  const points: string[] = [];
  for (let i = 0; i <= pointCount; i += 1) {
    const t = (seconds * i) / pointCount;
    const { x, y } = positionAt(t);
    points.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return points.join(' ');
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Визуализация полёта Ракеты: кривая, след, пламя, вспышка.
 * Не считает выплаты — только UI. m(t) = коэффициент веса, не гарантированный выигрыш.
 */
export function RocketFlight({
  roundId,
  phase,
  startAtMs = null,
  elapsedMs = null,
  elapsedReceivedAtMs = null,
  crashElapsedMs = null,
  multiplierMilli,
  cashedOut = false,
}: RocketFlightProps) {
  const gradId = useId().replace(/:/g, '');
  const glowId = `${gradId}-glow`;
  const trailGradId = `${gradId}-trail`;

  const [elapsedSec, setElapsedSec] = useState(0);
  const reducedRef = useRef(prefersReducedMotion());

  useEffect(() => {
    reducedRef.current = prefersReducedMotion();
  }, []);

  useEffect(() => {
    if (phase === 'waiting') {
      setElapsedSec(0);
      return;
    }

    if (phase === 'crashed') {
      const frozenMs =
        crashElapsedMs ??
        elapsedMs ??
        (startAtMs != null ? Math.max(0, Date.now() - startAtMs) : 0);
      setElapsedSec(frozenMs / 1000);
      return;
    }

    if (phase !== 'running') return;
    if (elapsedMs == null && startAtMs == null) return;

    let frameId = 0;
    let active = true;
    const tick = () => {
      if (!active) return;
      const rawMs =
        elapsedMs != null
          ? elapsedMs + Math.max(0, Date.now() - (elapsedReceivedAtMs ?? Date.now()))
          : Math.max(0, Date.now() - (startAtMs ?? Date.now()));
      const ms = crashElapsedMs != null ? Math.min(rawMs, crashElapsedMs) : rawMs;
      setElapsedSec(ms / 1000);
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => {
      active = false;
      cancelAnimationFrame(frameId);
    };
  }, [phase, startAtMs, elapsedMs, elapsedReceivedAtMs, crashElapsedMs, roundId]);

  const displayMilli: MultiplierMilli =
    multiplierMilli ??
    multiplierAtElapsedMs(
      phase === 'crashed' && crashElapsedMs != null
        ? crashElapsedMs
        : Math.floor(elapsedSec * 1000),
    );

  const { x, y } = positionAt(elapsedSec);
  const next = positionAt(elapsedSec + 0.02);
  const tangentDeg = (Math.atan2(next.y - y, next.x - x) * 180) / Math.PI;
  const wobble =
    phase === 'running' && !reducedRef.current
      ? Math.sin(elapsedSec * 6.2) * WOBBLE_DEG
      : 0;
  const angle = tangentDeg + SPRITE_NOSE_OFFSET_DEG + wobble;
  const trail = buildTrail(elapsedSec, reducedRef.current ? 24 : 48);

  const headerLabel =
    phase === 'waiting'
      ? 'Ожидание раунда'
      : phase === 'running'
        ? 'Ракета в полёте'
        : 'Раунд завершён';

  const statusClass =
    phase === 'running'
      ? cashedOut
        ? 'rocket-flight__status is-cashed'
        : 'rocket-flight__status is-live'
      : 'rocket-flight__status';

  const statusLabel =
    phase === 'running' ? (cashedOut ? 'ФИКС' : 'В ПОЛЁТЕ') : 'БАНК';

  const counterHint =
    phase === 'running'
      ? cashedOut
        ? 'Фиксация принята · полёт продолжается'
        : 'Текущий коэффициент веса'
      : phase === 'crashed'
        ? 'Множитель остановки'
        : 'Старт с ×1.00';

  const footerHint =
    phase === 'running'
      ? cashedOut
        ? 'Ждём остановку ракеты и расчёт банка'
        : 'Зафиксируй результат до остановки'
      : phase === 'crashed'
        ? 'Ожидай итоговый расчёт банка'
        : 'Ожидаем начало полёта';

  const rootClass = [
    'rocket-flight',
    `rocket-flight--${phase}`,
    cashedOut && phase === 'running' ? 'rocket-flight--cashed-out' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={rootClass} data-round={roundId}>
      <div className="rocket-flight__header">
        <span>{headerLabel}</span>
        <span className={statusClass}>{statusLabel}</span>
      </div>

      <div className="rocket-flight__counter">
        <strong className="dp-tabular">{formatMultiplierMilli(displayMilli)}</strong>
        <span>{counterHint}</span>
      </div>

      <svg
        className="rocket-flight__chart"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label="Анимация полёта Ракеты"
      >
        <defs>
          <linearGradient id={trailGradId} x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#00D1FF" />
            <stop offset="55%" stopColor="#7A4DFF" />
            <stop offset="100%" stopColor="#FF4DCE" />
          </linearGradient>
          {!reducedRef.current ? (
            <filter id={glowId} x="-100%" y="-100%" width="300%" height="300%">
              <feGaussianBlur stdDeviation="5" />
            </filter>
          ) : null}
        </defs>

        {[40, 85, 130, 175, 220].map((line) => (
          <line
            key={line}
            x1={10}
            x2={350}
            y1={line}
            y2={line}
            stroke="#7078A6"
            strokeOpacity={0.16}
            strokeDasharray="4 7"
          />
        ))}

        {elapsedSec > 0.02 ? (
          <>
            {!reducedRef.current ? (
              <polyline
                points={trail}
                fill="none"
                stroke="#8655FF"
                strokeWidth={11}
                opacity={0.32}
                filter={`url(#${glowId})`}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}
            <polyline
              points={trail}
              fill="none"
              stroke={`url(#${trailGradId})`}
              strokeWidth={3.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        ) : null}

        <g transform={`translate(${x} ${y}) rotate(${angle})`}>
          {/* Пламя/дым уже в webp — без отдельного SVG-огонька сбоку */}
          <image
            href="/assets/games/rocket-flight.webp"
            x={-36}
            y={-36}
            width={72}
            height={72}
            className={
              phase === 'running'
                ? 'rocket-flight__sprite rocket-flight__sprite--thrust'
                : 'rocket-flight__sprite'
            }
          />

          {phase === 'crashed' ? (
            <>
              <circle
                className="rocket-explosion"
                r={24}
                fill="none"
                stroke="#FF5D9E"
                strokeWidth={5}
              />
              <circle
                className="rocket-explosion"
                r={16}
                fill="none"
                stroke="#00D1FF"
                strokeWidth={3}
                style={{ animationDelay: '40ms' }}
              />
            </>
          ) : null}
        </g>
      </svg>

      <div className="rocket-flight__footer">
        <span>{footerHint}</span>
      </div>
    </div>
  );
}
