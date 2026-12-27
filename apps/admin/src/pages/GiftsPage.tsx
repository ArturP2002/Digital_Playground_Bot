import { useEffect, useState } from 'react';
import { Card, ErrorBanner, PageHeader, StatusBadge } from '../components/ui';
import { api, formatNano } from '../lib/api';
import { labelRu } from '../lib/labels';

interface GiftRow {
  id: string;
  telegram_unique_id: string;
  title: string;
  owner_display_name: string | null;
  custody_status: string;
  listing_status: string;
  price_nanotons: string | null;
}

export default function GiftsPage() {
  const [items, setItems] = useState<GiftRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    api
      .get<GiftRow[]>('/admin/gifts?limit=50')
      .then((result) => setItems(result.data))
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <div>
      <PageHeader title="Подарки и модерация" subtitle="Каждый подарок учитывается по уникальному идентификатору, без склейки одинаковых экземпляров." />
      <ErrorBanner message={error} />
      <Card>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Уникальный идентификатор</th>
                <th>Название</th>
                <th>Владелец</th>
                <th>Хранение</th>
                <th>Витрина</th>
                <th>Цена</th>
              </tr>
            </thead>
            <tbody>
              {items.map((gift) => (
                <tr
                  key={gift.telegram_unique_id}
                  onClick={() => {
                    api
                      .get<Record<string, unknown>>(`/admin/gifts/${gift.id}`)
                      .then((result) => setDetail(result.data))
                      .catch((err: Error) => setError(err.message));
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <td>{gift.telegram_unique_id}</td>
                  <td>{gift.title}</td>
                  <td>{gift.owner_display_name ?? '—'}</td>
                  <td>
                    <StatusBadge value={gift.custody_status} />
                  </td>
                  <td>{labelRu(gift.listing_status)}</td>
                  <td className="tabular">{formatNano(gift.price_nanotons)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {detail ? (
        <Card className="mt-4">
          <div className="mb-2 text-sm font-bold">Статусы custody</div>
          <p className="mb-2 text-xs text-[var(--dp-text-muted)]">
            Успешный Telegram transfer админка не имитирует. Недоступный API оставляет MANUAL_REVIEW. Сверяйте unique ID, отправителя и факт custody; заявку нельзя закрыть фейковым успехом.
          </p>
          <pre className="overflow-auto text-xs">{JSON.stringify(detail, null, 2)}</pre>
        </Card>
      ) : null}
    </div>
  );
}
