import { useEffect, useState } from 'react';
import './SplashScreen.css';

export interface SplashScreenProps {
  /** Текущий прогресс загрузки от 0 до 100 */
  progress: number;
  /** Флаг полной готовности приложения к переходу на главный экран */
  ready: boolean;
  /** Текст текущего этапа инициализации */
  statusText?: string;
  /** Колбэк после завершения плавного исчезновения */
  onComplete: () => void;
}

const ASSET_BASE = '/assets/splash/';

const ORBIT_OBJECTS = [
  {
    name: 'rocket',
    file: 'splash-rocket.webp',
    className: 'splash-rocket',
  },
  {
    name: 'diamond',
    file: 'splash-diamond.webp',
    className: 'splash-diamond',
  },
  {
    name: 'controller',
    file: 'splash-controller.webp',
    className: 'splash-controller',
  },
  {
    name: 'ton',
    file: 'splash-ton.webp',
    className: 'splash-ton',
  },
  {
    name: 'heart',
    file: 'splash-heart.webp',
    className: 'splash-heart',
  },
] as const;

/**
 * Полноэкранный 2.5D-экран загрузки Digital Playground.
 * Все 6 3D-объектов и неоновые орбиты анимируются независимо через GPU-ускоренный CSS.
 */
export function SplashScreen({
  progress,
  ready,
  statusText,
  onComplete,
}: SplashScreenProps) {
  const [leaving, setLeaving] = useState(false);

  const percent = Math.max(0, Math.min(100, Math.round(progress)));

  useEffect(() => {
    if (ready && percent === 100) {
      setLeaving(true);
    }
  }, [ready, percent]);

  // Страховочный таймер на случай prefers-reduced-motion или прерванного transitionend
  useEffect(() => {
    if (!leaving) return;
    const fallbackTimer = window.setTimeout(() => {
      onComplete();
    }, 460);
    return () => window.clearTimeout(fallbackTimer);
  }, [leaving, onComplete]);

  const handleTransitionEnd = (event: React.TransitionEvent<HTMLElement>) => {
    if (
      leaving &&
      event.target === event.currentTarget &&
      event.propertyName === 'opacity'
    ) {
      onComplete();
    }
  };

  return (
    <main
      className={`splash-screen ${leaving ? 'splash-screen--leaving' : ''}`}
      onTransitionEnd={handleTransitionEnd}
      aria-label="Загрузка Gaming & Gifts"
    >
      <div className="splash-aura" />

      <div className="splash-brand">
        <span className="splash-brand-icon" aria-hidden="true">
          ✦
        </span>
        GAMING &amp; GIFTS
      </div>

      <div className="splash-center">
        <div className="splash-scene" aria-hidden="true">
          <div className="splash-orbit splash-orbit-outer" />
          <div className="splash-orbit splash-orbit-inner" />

          <div className="splash-gift-wrap">
            <img
              className="splash-gift"
              src={`${ASSET_BASE}splash-gift.webp`}
              alt=""
              draggable={false}
              decoding="async"
            />
          </div>

          {ORBIT_OBJECTS.map((item) => (
            <img
              key={item.name}
              className={`splash-object ${item.className}`}
              src={`${ASSET_BASE}${item.file}`}
              alt=""
              draggable={false}
              decoding="async"
            />
          ))}

          <span className="splash-particle particle-a" />
          <span className="splash-particle particle-b" />
          <span className="splash-particle particle-c" />
          <span className="splash-particle particle-d" />
          <span className="splash-particle particle-e" />
          <span className="splash-particle particle-f" />
        </div>

        <div className="splash-copy">
          <h1>
            Digital <span>Playground</span>
          </h1>
          <p>Неоновая арена игр, TON и подарков Telegram</p>
        </div>
      </div>

      <div className="splash-bottom">
        <div className="splash-progress-info">
          <span>{statusText ?? (ready ? 'Всё готово!' : 'Подготовка арены...')}</span>
          <strong className="dp-tabular">{percent}%</strong>
        </div>

        <div
          className="splash-progress-track"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Загрузка приложения"
        >
          <div
            className="splash-progress-fill"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    </main>
  );
}
