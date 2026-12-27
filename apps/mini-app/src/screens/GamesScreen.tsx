import { ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { TonBalancePill, VisualAsset, type NavTabId } from '../components/ui';
import { setTelegramBackButton, triggerHaptic } from '../lib/telegram';
import { BallScreen } from './ball/BallScreen';
import { DuelScreen } from './duel/DuelScreen';
import { RocketScreen } from './rocket/RocketScreen';

export type GamesFlow = 'catalog' | 'duel' | 'rocket' | 'ball';

export interface GamesScreenProps {
  onNavigateTab: (tab: NavTabId) => void;
  /** Стартовый поток (например, вход с Главной в Дуэль / Ракету). */
  initialFlow?: GamesFlow;
  onFlowChange?: (flow: GamesFlow) => void;
  duelInvite?: string | null;
}

/**
 * Каталог игр (вкладка «Игры») + nested-потоки (Ракета 6–12, Дуэль 13–20, Шар 21–28).
 */
export function GamesScreen({
  onNavigateTab,
  initialFlow = 'catalog',
  onFlowChange,
  duelInvite = null,
}: GamesScreenProps) {
  const [flow, setFlow] = useState<GamesFlow>(initialFlow);

  useEffect(() => {
    setFlow(initialFlow);
  }, [initialFlow]);

  const setGamesFlow = useCallback(
    (next: GamesFlow) => {
      setFlow(next);
      onFlowChange?.(next);
    },
    [onFlowChange],
  );

  const exitGameFlow = useCallback(() => {
    triggerHaptic('light');
    setGamesFlow('catalog');
  }, [setGamesFlow]);

  useEffect(() => {
    if (flow !== 'catalog') {
      // BackButton управляет RocketScreen / DuelScreen / BallScreen.
      return;
    }
    return setTelegramBackButton(false);
  }, [flow]);

  if (flow === 'rocket') {
    return <RocketScreen onExit={exitGameFlow} />;
  }

  if (flow === 'duel') {
    return <DuelScreen onExit={exitGameFlow} initialInvite={duelInvite} />;
  }

  if (flow === 'ball') {
    return <BallScreen onExit={exitGameFlow} />;
  }

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src="/assets/games/games-controller.webp"
            alt=""
            aria-hidden="true"
            draggable={false}
            className="h-11 w-11 shrink-0 object-contain"
            style={{ filter: 'drop-shadow(0 0 12px rgba(122, 77, 255, 0.55))' }}
          />
          <h1 className="text-[26px] font-extrabold leading-none tracking-tight text-[#F8F9FF]">
            Игры
          </h1>
        </div>

        <TonBalancePill onClick={() => onNavigateTab('wallet')} />
      </header>

      <p className="-mt-1 max-w-[280px] text-[13px] font-medium leading-snug text-[#C7CBE8]">
        Выбирай игру, делай ставку и выигрывай в играх между игроками
      </p>

      <article className="game-card game-card--rocket catalog-game-card flex flex-col justify-between p-4">
        <VisualAsset src="/assets/home/rocket.webp" className="catalog-rocket-asset" />

        <div className="card-content max-w-[58%]">
          <h2 className="text-[24px] font-extrabold leading-tight tracking-tight text-[#F8F9FF]">
            Ракета
          </h2>
          <p className="mt-1 text-[13px] font-semibold text-[#C9D2F5]">Общий банк · между игроками</p>
          <p className="mt-2 text-[12px] leading-snug text-[#ADB2D5]">
            Зафиксируй результат до остановки ракеты и раздели банк с игроками.
          </p>
        </div>

        <div className="card-content mt-4">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              setGamesFlow('rocket');
            }}
            className="inline-flex h-10 items-center gap-1 rounded-full px-5 text-[14px] font-bold text-[#F8F9FF] transition-transform duration-200 active:scale-95 cursor-pointer"
            style={{
              background: 'linear-gradient(120deg, #7A4DFF 0%, #B84DFF 100%)',
              boxShadow: '0 8px 20px -4px rgba(122, 77, 255, 0.65)',
            }}
          >
            <span>Играть</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </article>

      <article className="game-card game-card--duel catalog-game-card flex flex-col justify-between p-4">
        <VisualAsset src="/assets/home/duel.webp" className="catalog-duel-asset" />

        <div className="card-content max-w-[52%]">
          <h2 className="text-[24px] font-extrabold leading-tight tracking-tight text-[#F8F9FF]">
            Дуэль
          </h2>
          <p className="mt-1 text-[13px] font-semibold text-[#E5C9F5]">Игрок против игрока</p>
          <p className="mt-2 text-[12px] leading-snug text-[#C7B5D9]">
            Публичная или приватная комната. Один исход, шансы пропорциональны ставкам.
          </p>
        </div>

        <div className="card-content mt-4">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              setGamesFlow('duel');
            }}
            className="inline-flex h-10 items-center gap-1 rounded-full px-5 text-[14px] font-bold text-[#F8F9FF] transition-transform duration-200 active:scale-95 cursor-pointer"
            style={{
              background: 'var(--dp-gradient-b)',
              boxShadow: '0 8px 20px -4px rgba(255, 77, 206, 0.65)',
            }}
          >
            <span>Играть</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </article>

      <article className="game-card game-card--ball catalog-game-card flex flex-col justify-between p-4">
        <VisualAsset src="/assets/home/ball-wheel.webp" className="catalog-ball-asset" />

        <div className="card-content max-w-[56%]">
          <h2 className="text-[24px] font-extrabold leading-tight tracking-tight text-[#F8F9FF]">
            Игра с шаром
          </h2>
          <p className="mt-1 text-[13px] font-semibold text-[#C9D2F5]">
            6 секторов · накопительный банк
          </p>
          <p className="mt-2 text-[12px] leading-snug text-[#ADB2D5]">
            Сделай ставку на один или несколько секторов и забери часть банка.
          </p>
        </div>

        <div className="card-content mt-4">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              setGamesFlow('ball');
            }}
            className="inline-flex h-10 items-center gap-1 rounded-full px-5 text-[14px] font-bold text-[#0B0F24] transition-transform duration-200 active:scale-95 cursor-pointer"
            style={{
              background: 'linear-gradient(120deg, #27E2FF 0%, #6A8BFF 100%)',
              boxShadow: '0 8px 20px -4px rgba(0, 209, 255, 0.6)',
            }}
          >
            <span>Играть</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </article>
    </div>
  );
}
