import { useEffect, useState } from 'react';
import { Card, ErrorBanner, PageHeader, StatusBadge } from '../components/ui';
import { api, can, createIdempotencyKey } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime, labelRu } from '../lib/labels';

interface OrderRow {
  id: string;
  user_display_name: string;
  spk_amount: number;
  stars_price: number;
  status: string;
}

interface OrderDetail extends OrderRow {
  events: Array<{ id: string; event_type: string; created_at: string }>;
}

export default function StarsPage() {
  const { profile } = useAuth();
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refundKey, setRefundKey] = useState<string | null>(null);

  async function load() {
    const result = await api.get<OrderRow[]>('/admin/stars/orders?limit=50');
    setOrders(result.data);
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  async function open(id: string) {
    const result = await api.get<OrderDetail>(`/admin/stars/orders/${id}`);
    setDetail(result.data);
    setRefundKey(null);
  }

  async function refund(id: string) {
    const reason = window.prompt('Причина возврата') ?? '';
    if (reason.trim().length < 3) return;
    if (!window.confirm('Выполнить возврат Stars? Статус «оплачен» вручную не выставляется.')) return;
    const key = refundKey ?? createIdempotencyKey();
    setRefundKey(key);
    const result = await api.post<{ requires_review: boolean; order: { status: string } }>(
      `/admin/stars/orders/${id}/refund`,
      { reason, confirm: true },
      true,
      key,
    );
    setRefundKey(null);
    if (result.data.requires_review) {
      window.alert('SPARK уже потрачены: заказ переведён на проверку, баланс не уходит в минус.');
    }
    await load();
    await open(id);
  }

  return (
    <div>
      <PageHeader title="Stars" subtitle="Платежи, события оплаты и возвраты. Ручная отметка оплаты с автоначислением запрещена." />
      <ErrorBanner message={error} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Игрок</th>
                <th>SPARK / XTR</th>
                <th>Статус</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id}>
                  <td>{order.user_display_name}</td>
                  <td className="tabular">
                    {order.spk_amount} / {order.stars_price}
                  </td>
                  <td>
                    <StatusBadge value={order.status} />
                  </td>
                  <td>
                    <button className="btn-ghost" type="button" onClick={() => void open(order.id).catch((err: Error) => setError(err.message))}>
                      Детали
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Card>
        <Card>
          {detail ? (
            <>
              <div className="text-sm font-bold">Заказ {detail.id}</div>
              <div className="mt-2">
                <StatusBadge value={detail.status} />
              </div>
              {can(profile, 'stars.refund') && (detail.status === 'paid' || detail.status === 'requires_review') ? (
                <button className="btn-primary mt-3" type="button" onClick={() => void refund(detail.id).catch((err: Error) => setError(err.message))}>
                  Вернуть Stars
                </button>
              ) : null}
              <div className="mt-4 text-sm font-bold">События оплаты</div>
              <ul className="mt-2 space-y-1 text-xs text-[var(--dp-text-muted)]">
                {detail.events.map((event) => (
                  <li key={event.id}>
                    {formatDateTime(event.created_at)} · {labelRu(event.event_type)}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="text-sm text-[var(--dp-text-muted)]">Выберите заказ, чтобы увидеть события оплаты.</div>
          )}
        </Card>
      </div>
    </div>
  );
}
