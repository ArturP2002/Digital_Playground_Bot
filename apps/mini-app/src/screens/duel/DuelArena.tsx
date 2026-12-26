import { useEffect, useState } from 'react';
import './DuelArena.css';

export type DuelArenaPhase = 'waiting' | 'countdown' | 'revealing' | 'finished';
export type DuelArenaWinner = 'blue' | 'pink';

export interface DuelArenaProps {
  phase: DuelArenaPhase;
  /** Остаток до reveal по серверному/демо-таймеру (мс). Только визуализация. */
  serverTimeLeftMs: number;
  /** Победитель только после серверного settle — анимация не выбирает исход. */
  winner: DuelArenaWinner | null;
  blueName?: string;
  pinkName?: string;
}

/**
 * Neon Clash: два бойца, энергетический луч, VS, раскрытие победителя.
 * Исход определяется только backend/demo settle (шансы ∝ ставкам), не JS-анимацией.
 */
export function DuelArena({
  phase,
  serverTimeLeftMs,
  winner,
  blueName = 'Игрок 1',
  pinkName = 'Игрок 2',
}: DuelArenaProps) {
  const [remaining, setRemaining] = useState(Math.max(0, serverTimeLeftMs));

  useEffect(() => {
    setRemaining(Math.max(0, serverTimeLeftMs));
    if (phase !== 'countdown') return;

    const started = performance.now();
    const baseline = Math.max(0, serverTimeLeftMs);
    const interval = window.setInterval(() => {
      const elapsed = performance.now() - started;
      setRemaining(Math.max(0, baseline - elapsed));
    }, 100);

    return () => window.clearInterval(interval);
  }, [phase, serverTimeLeftMs]);

  const seconds = Math.ceil(remaining / 1000);
  const isIntense = phase === 'countdown' && seconds <= 3;
  const canReveal =
    (phase === 'revealing' || phase === 'finished') && winner !== null;

  const statusLabel =
    phase === 'waiting'
      ? 'Ожидание соперника'
      : phase === 'countdown'
        ? 'Дуэль началась · 1 исход'
        : phase === 'revealing'
          ? 'Результат дуэли'
          : 'Матч завершён';

  const timerLabel =
    phase === 'waiting'
      ? 'ПРОТИВ'
      : phase === 'countdown'
        ? `00:${String(Math.max(0, seconds)).padStart(2, '0')}`
        : canReveal
          ? 'ПОБЕДИТЕЛЬ!'
          : 'Ожидаем результат';

  const hint =
    phase === 'countdown'
      ? isIntense
        ? 'Последние секунды · исход считает сервер'
        : 'Шансы пропорциональны ставкам · не 50/50 при неравных'
      : phase === 'revealing' || phase === 'finished'
        ? 'Анимация только раскрывает серверный исход'
        : 'Ждём второго игрока';

  return (
    <div
      className={[
        'duel-arena',
        `duel-arena--${phase}`,
        isIntense ? 'duel-arena--intense' : '',
        canReveal ? `duel-arena--winner-${winner}` : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="duel-arena__status">{statusLabel}</div>
      <div className="duel-arena__timer dp-tabular">{timerLabel}</div>

      <div className="duel-arena__scene">
        <div className="duel-arena__glow duel-arena__glow--blue" aria-hidden="true" />
        <div className="duel-arena__glow duel-arena__glow--pink" aria-hidden="true" />

        <div className="duel-arena__fighter duel-arena__fighter--blue">
          <img
            src="/assets/duel/duel-blue.webp"
            alt=""
            draggable={false}
            decoding="async"
          />
        </div>
        <div className="duel-arena__fighter duel-arena__fighter--pink">
          <img
            src="/assets/duel/duel-pink.webp"
            alt=""
            draggable={false}
            decoding="async"
          />
        </div>

        {phase !== 'waiting' ? (
          <div className="duel-arena__energy" aria-hidden="true" />
        ) : null}

        <div className="duel-arena__vs" aria-hidden="true">
          ПРОТИВ
        </div>

        {canReveal ? <div className="duel-arena__flash" aria-hidden="true" /> : null}

        <div className="duel-arena__names">
          <span title={blueName}>{blueName}</span>
          <span title={pinkName}>{pinkName}</span>
        </div>
      </div>

      <p className="duel-arena__hint">{hint}</p>
    </div>
  );
}
