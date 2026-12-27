import { useEffect, useState } from 'react';
import { Card, ErrorBanner, PageHeader, StatCard } from '../components/ui';
import { api } from '../lib/api';
import { labelRu } from '../lib/labels';

interface Dashboard {
  users_total: number;
  spk_circulation: number;
  stars_paid_orders: number;
  stars_revenue_xtr: number;
  spk_sold: number;
  open_tickets: number;
  stars_requires_review: number;
  game_rounds_read_model: number;
  gifts_read_model: number;
  games: Array<{ game: string; maintenance: { enabled: boolean; stop_new_rounds: boolean } }>;
  signups_by_day: Array<{ day: string; count: number }>;
}

interface OpsErrors {
  outbox: Array<{ id: string; status: string; last_error: string | null }>;
  payment_events: Array<{ id: string; event_type: string }>;
  deposits_requires_review: Array<{ id: string; memo: string }>;
  gifts_manual_review: Array<{ id: string; telegram_unique_id: string }>;
  stars_requires_review: Array<{ id: string }>;
  ledger_reconcile?: Array<{ id: string; mismatch_count: number }>;
}

export default function DashboardPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [ops, setOps] = useState<OpsErrors | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.get<Dashboard>('/admin/dashboard'), api.get<OpsErrors>('/admin/ops/errors')])
      .then(([dashboard, errors]) => {
        setData(dashboard.data);
        setOps(errors.data);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  const maxSignup = Math.max(1, ...(data?.signups_by_day.map((row) => row.count) ?? [1]));

  return (
    <div>
      <PageHeader title="Общая сводка" subtitle="Живые SPARK и Stars, а также сводки по играм, TON и подаркам." />
      <ErrorBanner message={error} />
      {data ? (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Пользователи" value={data.users_total.toLocaleString('ru-RU')} />
            <StatCard label="SPARK в обращении" value={data.spk_circulation.toLocaleString('ru-RU')} />
            <StatCard label="Выручка Stars" value={`${data.stars_revenue_xtr.toLocaleString('ru-RU')} XTR`} hint={`${data.stars_paid_orders} оплаченных заказов`} />
            <StatCard label="Открытые обращения" value={data.open_tickets.toLocaleString('ru-RU')} hint={`На проверке: ${data.stars_requires_review}`} />
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <div className="mb-3 text-sm font-bold">Регистрации пользователей</div>
              <div className="flex h-40 items-end gap-2">
                {data.signups_by_day.length === 0 ? (
                  <div className="text-sm text-[var(--dp-text-muted)]">Пока нет данных</div>
                ) : (
                  data.signups_by_day.map((row) => (
                    <div key={row.day} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                      <div
                        className="w-full min-h-[8px] rounded-t-md bg-[linear-gradient(180deg,#00d1ff,#7a4dff)]"
                        style={{ height: `${Math.max(8, (row.count / maxSignup) * 100)}%` }}
                      />
                      <div className="text-[10px] text-[var(--dp-text-muted)]">{row.day.slice(5)}</div>
                    </div>
                  ))
                )}
              </div>
            </Card>
            <Card>
              <div className="mb-3 text-sm font-bold">Игры</div>
              <div className="space-y-2 text-sm">
                {data.games.map((game) => (
                  <div key={game.game} className="flex items-center justify-between">
                    <span>{labelRu(game.game)}</span>
                    <span className={game.maintenance.enabled ? 'text-[var(--dp-danger)]' : 'text-[var(--dp-success)]'}>
                      {game.maintenance.enabled ? 'обслуживание' : 'работает'}
                    </span>
                  </div>
                ))}
                <div className="pt-2 text-xs text-[var(--dp-text-muted)]">
                  Сводка раундов: {data.game_rounds_read_model}. Подарки: {data.gifts_read_model}. Назначить победителя нельзя.
                </div>
              </div>
            </Card>
          </div>
          {ops ? (
            <Card className="mt-4">
              <div className="mb-3 text-sm font-bold">Ошибки workers и проверки</div>
              <div className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-6">
                <div>Outbox: {ops.outbox.length}</div>
                <div>Stars events: {ops.payment_events.length}</div>
                <div>TON review: {ops.deposits_requires_review.length}</div>
                <div>Gifts review: {ops.gifts_manual_review.length}</div>
                <div>Stars review: {ops.stars_requires_review.length}</div>
                <div>Ledger: {ops.ledger_reconcile?.length ?? 0}</div>
              </div>
              {ops.outbox[0] ? (
                <div className="mt-2 text-xs text-[var(--dp-text-muted)]">
                  Последняя ошибка outbox: {ops.outbox[0].status} · {ops.outbox[0].last_error ?? '—'}
                </div>
              ) : null}
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
