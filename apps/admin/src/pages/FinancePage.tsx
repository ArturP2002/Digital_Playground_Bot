import { useEffect, useState } from 'react';
import { Card, ErrorBanner, PageHeader, StatCard, StatusBadge } from '../components/ui';
import { api, formatNano } from '../lib/api';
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

export default function FinancePage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [ops, setOps] = useState<Op[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.get<Summary>('/admin/finance/ton'), api.get<Op[]>('/admin/finance/ton/operations?limit=50')])
      .then(([sum, list]) => {
        setSummary(sum.data);
        setOps(list.data);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <div>
      <PageHeader title="Финансы и операции" subtitle="Сводка TON в целых нанотоннах. Живой журнал проводок появится на следующих этапах." />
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
                <tr key={op.id}>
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
    </div>
  );
}
