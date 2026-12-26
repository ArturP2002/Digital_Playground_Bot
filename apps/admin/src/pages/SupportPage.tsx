import { useEffect, useState } from 'react';
import { Card, ErrorBanner, PageHeader, StatusBadge } from '../components/ui';
import { api, can } from '../lib/api';
import { useAuth } from '../lib/auth';

interface Ticket {
  id: string;
  subject: string;
  body: string;
  status: string;
  user_display_name: string | null;
  order_id: string | null;
}

export default function SupportPage() {
  const { profile } = useAuth();
  const [items, setItems] = useState<Ticket[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const result = await api.get<Ticket[]>('/admin/support/tickets?limit=50');
    setItems(result.data);
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  async function setStatus(id: string, status: string) {
    await api.patch(`/admin/support/tickets/${id}`, { status });
    await load();
  }

  return (
    <div>
      <PageHeader title="Поддержка" subtitle="Обращения связаны с пользователем, заказом и платежом Stars." />
      <ErrorBanner message={error} />
      <Card>
        <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Тема</th>
              <th>Пользователь</th>
              <th>Заказ</th>
              <th>Статус</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.map((ticket) => (
              <tr key={ticket.id}>
                <td>
                  {ticket.subject}
                  <div className="max-w-md truncate text-xs text-[var(--dp-text-muted)]">{ticket.body}</div>
                </td>
                <td>{ticket.user_display_name ?? '—'}</td>
                <td>{ticket.order_id ?? '—'}</td>
                <td>
                  <StatusBadge value={ticket.status} />
                </td>
                <td>
                  {can(profile, 'support.write') ? (
                    <button className="btn-ghost" type="button" onClick={() => void setStatus(ticket.id, ticket.status === 'closed' ? 'open' : 'closed').catch((err: Error) => setError(err.message))}>
                      {ticket.status === 'closed' ? 'Открыть' : 'Закрыть'}
                    </button>
                  ) : null}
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
