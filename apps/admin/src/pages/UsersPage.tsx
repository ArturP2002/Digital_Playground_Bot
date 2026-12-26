import { useEffect, useState } from 'react';
import { Card, ErrorBanner, PageHeader, StatusBadge } from '../components/ui';
import { api, can } from '../lib/api';
import { useAuth } from '../lib/auth';

interface UserRow {
  id: string;
  telegram_id: number;
  username: string | null;
  display_name: string;
  status: string;
  spk_balance: number;
}

export default function UsersPage() {
  const { profile } = useAuth();
  const [q, setQ] = useState('');
  const [items, setItems] = useState<UserRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function load(query = q) {
    const result = await api.get<UserRow[]>(`/admin/users?limit=50${query ? `&q=${encodeURIComponent(query)}` : ''}`);
    setItems(result.data);
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  async function restrict(user: UserRow) {
    const reason = user.status === 'restricted' ? undefined : (window.prompt('Причина ограничения') ?? '');
    if (user.status !== 'restricted' && (reason ?? '').trim().length < 3) return;
    await api.patch(`/admin/users/${user.id}`, {
      status: user.status === 'restricted' ? 'active' : 'restricted',
      reason,
    });
    await load();
  }

  return (
    <div>
      <PageHeader title="Пользователи" subtitle="Поиск по имени, имени пользователя и идентификатору Telegram." />
      <ErrorBanner message={error} />
      <Card>
        <div className="admin-toolbar">
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск" />
          <button className="btn-ghost" type="button" onClick={() => void load().catch((err: Error) => setError(err.message))}>
            Найти
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Игрок</th>
                <th>Идентификатор Telegram</th>
                <th>SPARK</th>
                <th>Статус</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((user) => (
                <tr key={user.id}>
                  <td>
                    {user.display_name}
                    <div className="text-xs text-[var(--dp-text-muted)]">{user.username ? `@${user.username}` : user.id}</div>
                  </td>
                  <td className="tabular">{user.telegram_id}</td>
                  <td className="tabular">{user.spk_balance}</td>
                  <td>
                    <StatusBadge value={user.status} />
                  </td>
                  <td>
                    {can(profile, 'users.write') ? (
                      <button className="btn-ghost" type="button" onClick={() => void restrict(user).catch((err: Error) => setError(err.message))}>
                        {user.status === 'restricted' ? 'Снять ограничение' : 'Ограничить'}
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
