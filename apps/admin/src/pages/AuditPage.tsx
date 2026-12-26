import { useEffect, useState } from 'react';
import { Card, ErrorBanner, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import { formatDateTime, labelRu } from '../lib/labels';

interface AuditRow {
  id: string;
  admin_email: string | null;
  action: string;
  resource: string;
  resource_id: string | null;
  created_at: string;
}

export default function AuditPage() {
  const [items, setItems] = useState<AuditRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<AuditRow[]>('/admin/audit?limit=50')
      .then((result) => setItems(result.data))
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <div>
      <PageHeader title="Журнал действий" subtitle="Журнал только на добавление: финансовые действия нельзя переписать из интерфейса." />
      <ErrorBanner message={error} />
      <Card>
        <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Время</th>
              <th>Админ</th>
              <th>Действие</th>
              <th>Ресурс</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id}>
                <td>{formatDateTime(row.created_at)}</td>
                <td>{row.admin_email ?? '—'}</td>
                <td>{labelRu(row.action)}</td>
                <td>
                  {labelRu(row.resource)} {row.resource_id ?? ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Card>
    </div>
  );
}
