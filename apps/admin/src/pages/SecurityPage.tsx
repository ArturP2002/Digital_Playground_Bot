import { useEffect, useState } from 'react';
import { Card, ErrorBanner, PageHeader, StatusBadge } from '../components/ui';
import { api, can } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime, labelsRu } from '../lib/labels';

interface SessionRow {
  id: string;
  created_at: string;
  last_seen_at: string;
  ip: string | null;
  active: boolean;
}

interface LoginRow {
  id: string;
  email: string;
  success: boolean;
  ip: string | null;
  created_at: string;
}

interface AdminRow {
  id: string;
  email: string;
  roles: string[];
  totp_enabled: boolean;
  disabled_at: string | null;
}

export default function SecurityPage() {
  const { profile } = useAuth();
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [logins, setLogins] = useState<LoginRow[]>([]);
  const [admins, setAdmins] = useState<AdminRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const sessionRes = await api.get<SessionRow[]>('/admin/auth/sessions');
    setSessions(sessionRes.data);
    if (can(profile, 'audit.read') || can(profile, 'admin.manage')) {
      const loginRes = await api.get<LoginRow[]>('/admin/security/login-log');
      setLogins(loginRes.data);
    }
    if (can(profile, 'admin.manage')) {
      const adminRes = await api.get<AdminRow[]>('/admin/admins');
      setAdmins(adminRes.data);
    }
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, [profile]);

  async function revoke(id: string) {
    await api.post(`/admin/auth/sessions/${id}/revoke`);
    await load();
  }

  return (
    <div>
      <PageHeader title="Безопасность" subtitle="Сессии, тайм-аут бездействия, журнал входов и администраторы." />
      <ErrorBanner message={error} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <div className="mb-2 text-sm font-bold">Мои сессии</div>
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Создана</th>
                <th>IP-адрес</th>
                <th>Статус</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id}>
                  <td>{formatDateTime(session.created_at)}</td>
                  <td>{session.ip ?? '—'}</td>
                  <td>
                    <StatusBadge value={session.active ? 'active' : 'revoked'} />
                  </td>
                  <td>
                    {session.active ? (
                      <button className="btn-ghost" type="button" onClick={() => void revoke(session.id).catch((err: Error) => setError(err.message))}>
                        Отозвать
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Card>
        <Card>
          <div className="mb-2 text-sm font-bold">Журнал входов</div>
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Почта</th>
                <th>Результат</th>
                <th>IP-адрес</th>
              </tr>
            </thead>
            <tbody>
              {logins.map((row) => (
                <tr key={row.id}>
                  <td>{row.email}</td>
                  <td>
                    <StatusBadge value={row.success ? 'success' : 'failed'} />
                  </td>
                  <td>{row.ip ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Card>
      </div>
      {admins.length > 0 ? (
        <Card className="mt-4">
          <div className="mb-2 text-sm font-bold">Администраторы</div>
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Почта</th>
                <th>Роли</th>
                <th>Двухфакторная проверка</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {admins.map((admin) => (
                <tr key={admin.id}>
                  <td>{admin.email}</td>
                  <td>{labelsRu(admin.roles)}</td>
                  <td>{admin.totp_enabled ? 'включена' : 'нет'}</td>
                  <td>{admin.disabled_at ? 'отключён' : 'активен'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
