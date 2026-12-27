import { useEffect, useState } from 'react';
import { Card, ErrorBanner, PageHeader, StatusBadge } from '../components/ui';
import { api, can, formatNano } from '../lib/api';
import { useAuth } from '../lib/auth';
import { labelRu } from '../lib/labels';

interface Overview {
  can_assign_winner: boolean;
  games: Array<{ game: string; rounds: number; settled: number; open: number }>;
  maintenance: Array<{ game: string; enabled: boolean; stop_new_rounds: boolean; reason: string | null }>;
}

interface RoundRow {
  id: string;
  game: string;
  public_code: string;
  status: string;
  players_count: number;
  pot_nanotons: string;
  fee_bps_snapshot: number;
  outcome_summary: string | null;
}

export default function GamesPage() {
  const { profile } = useAuth();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [rounds, setRounds] = useState<RoundRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);

  async function load() {
    const [ov, list] = await Promise.all([
      api.get<Overview>('/admin/games'),
      api.get<RoundRow[]>('/admin/games/rounds?limit=50'),
    ]);
    setOverview(ov.data);
    setRounds(list.data);
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  async function toggle(game: string, enabled: boolean) {
    const reason = window.prompt('Причина изменения режима обслуживания') ?? '';
    if (reason.trim().length < 3) return;
    await api.post(`/admin/games/${game}/maintenance`, {
      enabled,
      stop_new_rounds: enabled,
      reason,
    });
    await load();
  }

  return (
    <div>
      <PageHeader
        title="Игровые раунды"
        subtitle="Живые дуэли, Ракета и Игра с шаром. Исход раунда нельзя назначить вручную."
      />
      <ErrorBanner message={error} />
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {overview?.games.map((game) => {
          const maint = overview.maintenance.find((item) => item.game === game.game);
          return (
            <Card key={game.game}>
              <div className="text-sm font-bold">{labelRu(game.game)}</div>
              <div className="mt-2 text-xs text-[var(--dp-text-muted)]">
                Раунды {game.rounds} · завершено {game.settled} · открыто {game.open}
              </div>
              <div className="mt-2">
                <StatusBadge value={maint?.enabled ? 'maintenance' : 'online'} />
              </div>
              {can(profile, 'games.maintenance') ? (
                <button
                  className="btn-ghost mt-3"
                  type="button"
                  onClick={() => void toggle(game.game, !maint?.enabled).catch((err: Error) => setError(err.message))}
                >
                  {maint?.enabled ? 'Снять обслуживание' : 'Остановить новые раунды'}
                </button>
              ) : null}
            </Card>
          );
        })}
      </div>
      <Card>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Код</th>
                <th>Игра</th>
                <th>Статус</th>
                <th>Игроки</th>
                <th>Банк</th>
                <th>Комиссия</th>
                <th>Исход</th>
              </tr>
            </thead>
            <tbody>
              {rounds.map((round) => (
                <tr
                  key={round.id}
                  onClick={() => {
                    api
                      .get<Record<string, unknown>>(`/admin/games/rounds/${round.id}`)
                      .then((result) => setDetail(result.data))
                      .catch((err: Error) => setError(err.message));
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <td>{round.public_code}</td>
                  <td>{labelRu(round.game)}</td>
                  <td>
                    <StatusBadge value={round.status} />
                  </td>
                  <td className="tabular">{round.players_count}</td>
                  <td className="tabular">{formatNano(round.pot_nanotons)}</td>
                  <td className="tabular">{(round.fee_bps_snapshot / 100).toLocaleString('ru-RU')}%</td>
                  <td>{round.outcome_summary ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {detail ? (
        <Card className="mt-4">
          <div className="mb-2 text-sm font-bold">Расследование раунда</div>
          <p className="mb-2 text-xs text-[var(--dp-text-muted)]">
            Победителя назначить нельзя. Ниже ставки, расчёт и связанные проводки ledger.
          </p>
          <pre className="overflow-auto text-xs">{JSON.stringify(detail, null, 2)}</pre>
        </Card>
      ) : null}
    </div>
  );
}
