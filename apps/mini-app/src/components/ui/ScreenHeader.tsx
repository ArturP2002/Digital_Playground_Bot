import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';

export interface ScreenHeaderProps {
  title: string;
  /** Показывать кнопку «Назад». На корневых вкладках не используется. */
  onBack?: () => void;
  action?: ReactNode;
}

/**
 * Внутренний заголовок экрана: назад / заголовок / контекстная кнопка.
 */
export function ScreenHeader({ title, onBack, action }: ScreenHeaderProps) {
  return (
    <header className="flex min-h-[44px] items-center gap-3">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          aria-label="Назад"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#7A4DFF]/35 bg-[#171B3E]/90 text-[#F8F9FF] transition-transform duration-200 active:scale-95 cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
      ) : null}

      <h1 className="min-w-0 flex-1 truncate text-[21px] font-extrabold tracking-tight text-[#F8F9FF]">
        {title}
      </h1>

      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}
