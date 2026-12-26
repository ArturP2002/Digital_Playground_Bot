import { useEffect, useState } from 'react';
import { Card, ErrorBanner, PageHeader } from '../components/ui';
import { api, can } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatSettingValue, labelRu } from '../lib/labels';

interface Setting {
  key: string;
  value: unknown;
  version: number;
  updated_at: string;
}

export default function SettingsPage() {
  const { profile } = useAuth();
  const [items, setItems] = useState<Setting[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const result = await api.get<Setting[]>('/admin/settings');
    setItems(result.data);
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  async function edit(item: Setting) {
    const raw = window.prompt(
      `Новое значение для «${labelRu(item.key)}». Сейчас: ${formatSettingValue(item.value)}. Служебные поля значения оставьте как есть.`,
      JSON.stringify(item.value),
    );
    if (raw == null) return;
    const reason = window.prompt('Причина изменения') ?? '';
    if (reason.trim().length < 3) return;
    let value: unknown = raw;
    try {
      value = JSON.parse(raw);
    } catch {
      value = raw;
    }
    await api.put(`/admin/settings/${item.key}`, { value, reason });
    await load();
  }

  return (
    <div>
      <PageHeader
        title="Настройки и журналы честности"
        subtitle="Новые комиссии получают новую версию и не переписывают снимок старых раундов."
      />
      <ErrorBanner message={error} />
      <Card>
        <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Ключ</th>
              <th>Версия</th>
              <th>Значение</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.key}>
                <td>
                  {labelRu(item.key)}
                  <div className="text-xs text-[var(--dp-text-muted)]">{item.key}</div>
                </td>
                <td className="tabular">{item.version}</td>
                <td className="max-w-xl truncate">{formatSettingValue(item.value)}</td>
                <td>
                  {can(profile, 'settings.write') ? (
                    <button className="btn-ghost" type="button" onClick={() => void edit(item).catch((err: Error) => setError(err.message))}>
                      Изменить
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
