import { useEffect, useState } from 'react';
import { Card, ErrorBanner, PageHeader, StatCard, StatusBadge } from '../components/ui';
import { api, can, formatNano } from '../lib/api';
import { useAuth } from '../lib/auth';
import { labelRu } from '../lib/labels';

interface Summary {
  deposits_nanotons: string;
  withdrawals_nanotons: string;
  fees_nanotons: string;
  pending_withdrawals: number;
}

interface Op {
  id: string;
  kind: string;
  amount_nanotons: string;
  status: string;
  reference: string;
  user_display_name: string | null;
}

interface Unmatched {
  id: string;
  tx_hash: string;
  amount_nanotons: string;
  comment: string | null;
  from_address: string | null;
  status: string;
  reason: string | null;
  bounced: boolean;
  matched_user_id: string | null;
}

export default function FinancePage() {
  const { profile } = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [ops, setOps] = useState<Op[]>([]);
  const [unmatched, setUnmatched] = useState<Unmatched[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [creditUserId, setCreditUserId] = useState('');
  const [reason, setReason] = useState('ручная сверка входящего TON');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = unmatched.find((row) => row.id === selectedId) ?? unmatched[0] ?? null;

  async function reload() {
    const [sum, list, review] = await Promise.all([
      api.get<Summary>('/admin/finance/ton'),
      api.get<Op[]>('/admin/finance/ton/operations?limit=50'),
      api.get<Unmatched[]>('/admin/finance/ton/unmatched'),
    ]);
    setSummary(sum.data);
    setOps(list.data);
    setUnmatched(review.data);
    setSelectedId((current) => review.data.find((row) => row.id === current)?.id ?? review.data[0]?.id ?? null);
  }

  useEffect(() => {
    reload().catch((err: Error) => setError(err.message));
  }, []);

  return (
    <div>
      <PageHeader title="Финансы и операции" subtitle="Живые пополнения и выводы TON из ledger. Суммы в целых нанотоннах." />
      <ErrorBanner message={error} />
      {summary ? (
        <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
          <StatCard label="Пополнения" value={formatNano(summary.deposits_nanotons)} />
          <StatCard label="Выводы" value={formatNano(summary.withdrawals_nanotons)} />
          <StatCard label="Комиссии" value={formatNano(summary.fees_nanotons)} />
          <StatCard label="Выводы в ожидании" value={String(summary.pending_withdrawals)} />
        </div>
      ) : null}
      <Card>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Тип</th>
                <th>Сумма</th>
                <th>Статус</th>
                <th>Пользователь</th>
                <th>Основание</th>
              </tr>
            </thead>
            <tbody>
              {ops.map((op) => (
                <tr
                  key={op.id}
                  onClick={() => {
                    api
                      .get<Record<string, unknown>>(`/admin/finance/ton/operations/${op.id}`)
                      .then((result) => setDetail(result.data))
                      .catch((err: Error) => setError(err.message));
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <td>{labelRu(op.kind)}</td>
                  <td className="tabular">{formatNano(op.amount_nanotons)}</td>
                  <td>
                    <StatusBadge value={op.status} />
                  </td>
                  <td>{op.user_display_name ?? '—'}</td>
                  <td>{op.reference}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card className="mt-4">
        <div className="mb-2 text-sm font-bold">Несопоставленные входящие TON</div>
        <p className="mb-3 text-xs text-[var(--dp-text-muted)]">
          Повторный платёж по тому же memo, перевод без memo и расхождение суммы не зачисляются автоматически.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Сумма</th>
                <th>Статус</th>
                <th>Причина</th>
                <th>Memo</th>
                <th>Tx</th>
              </tr>
            </thead>
            <tbody>
              {unmatched.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => setSelectedId(row.id)}
                  style={{ cursor: 'pointer', outline: selected?.id === row.id ? '1px solid var(--dp-accent)' : undefined }}
                >
                  <td className="tabular">{formatNano(row.amount_nanotons)}</td>
                  <td>
                    <StatusBadge value={row.status} />
                  </td>
                  <td>{row.reason ?? '—'}</td>
                  <td>{row.comment ?? '—'}</td>
                  <td>{row.tx_hash}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {can(profile, 'finance.write') && selected ? (
          <div className="mt-3 grid gap-2">
            <p className="text-xs text-[var(--dp-text-muted)]">Выбрана заявка {selected.tx_hash}</p>
            <input
              className="rounded border px-2 py-1 text-sm"
              placeholder="user_id для ручного зачисления"
              value={creditUserId}
              onChange={(event) => setCreditUserId(event.target.value)}
            />
            <input
              className="rounded border px-2 py-1 text-sm"
              placeholder="Причина"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded bg-[var(--dp-accent)] px-3 py-1 text-sm text-white"
                disabled={selected.bounced}
                onClick={() => {
                  const userId = creditUserId || selected.matched_user_id;
                  if (!userId) {
                    setError('Укажите user_id для ручного зачисления.');
                    return;
                  }
                  api
                    .post(`/admin/finance/ton/unmatched/${selected.id}/credit`, {
                      user_id: userId,
                      reason,
                      confirm: true,
                    }, true)
                    .then(() => reload())
                    .catch((err: Error) => setError(err.message));
                }}
              >
                Зачислить выбранную заявку
              </button>
              <button
                type="button"
                className="rounded border px-3 py-1 text-sm"
                onClick={() => {
                  api
                    .post(`/admin/finance/ton/unmatched/${selected.id}/refund-mark`, {
                      reason,
                      confirm: true,
                    }, true)
                    .then(() => reload())
                    .catch((err: Error) => setError(err.message));
                }}
              >
                Пометить к возврату
              </button>
            </div>
          </div>
        ) : null}
      </Card>
      {detail ? (
        <Card className="mt-4">
          <div className="mb-2 text-sm font-bold">Связанные проводки</div>
          <p className="mb-2 text-xs text-[var(--dp-text-muted)]">Ручной paid по депозиту поставить нельзя.</p>
          <pre className="overflow-auto text-xs">{JSON.stringify(detail, null, 2)}</pre>
        </Card>
      ) : null}
    </div>
  );
}
