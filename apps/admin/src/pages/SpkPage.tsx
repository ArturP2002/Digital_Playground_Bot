import { useEffect, useState, type FormEvent } from 'react';
import { Card, ErrorBanner, PageHeader, StatusBadge } from '../components/ui';
import { api, can, createIdempotencyKey } from '../lib/api';
import { useAuth } from '../lib/auth';
import { labelRu } from '../lib/labels';

interface WalletRow {
  user_id: string;
  display_name: string;
  telegram_id: number;
  balance: number;
}

interface Adjustment {
  id: string;
  user_display_name: string;
  direction: string;
  amount: number;
  reason: string;
  status: string;
  confirm_required: boolean;
  admin_email: string;
}

export default function SpkPage() {
  const { profile } = useAuth();
  const [wallets, setWallets] = useState<WalletRow[]>([]);
  const [adjustments, setAdjustments] = useState<Adjustment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState('');
  const [direction, setDirection] = useState<'credit' | 'debit'>('credit');
  const [amount, setAmount] = useState('100');
  const [reason, setReason] = useState('');
  const [adjustKey, setAdjustKey] = useState<string | null>(null);

  async function load() {
    const [walletRes, adjRes] = await Promise.all([
      api.get<WalletRow[]>('/admin/spk/wallets?limit=50'),
      api.get<Adjustment[]>('/admin/spk/adjustments?limit=50'),
    ]);
    setWallets(walletRes.data);
    setAdjustments(adjRes.data);
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!window.confirm(`Подтвердить ${labelRu(direction).toLowerCase()} ${amount} SPARK?`)) return;
    const key = adjustKey ?? createIdempotencyKey();
    setAdjustKey(key);
    const result = await api.post<{ needs_second_confirm?: boolean; status: string }>(
      '/admin/spk/adjustments',
      { user_id: userId, direction, amount: Number(amount), reason, confirm: true },
      true,
      key,
    );
    setAdjustKey(null);
    if (result.data.needs_second_confirm) {
      window.alert('Сумма выше порога: нужно второе подтверждение другим администратором.');
    }
    await load();
  }

  async function confirmAdj(id: string) {
    await api.post(`/admin/spk/adjustments/${id}/confirm`, { confirm: true }, true);
    await load();
  }

  return (
    <div>
      <PageHeader title="SPARK" subtitle="Балансы, история корректировок и компенсационные начисления или списания." />
      <ErrorBanner message={error} />
      {can(profile, 'spk.adjust') ? (
        <Card className="mb-4">
          <form className="admin-form-grid admin-form-grid-5" onSubmit={(event) => void submit(event).catch((err: Error) => setError(err.message))}>
            <input className="input" placeholder="Идентификатор пользователя" value={userId} onChange={(e) => { setUserId(e.target.value); setAdjustKey(null); }} />
            <select className="input" value={direction} onChange={(e) => { setDirection(e.target.value as 'credit' | 'debit'); setAdjustKey(null); }}>
              <option value="credit">Начисление</option>
              <option value="debit">Списание</option>
            </select>
            <input className="input" placeholder="Сумма SPARK" value={amount} onChange={(e) => { setAmount(e.target.value); setAdjustKey(null); }} />
            <input className="input" placeholder="Причина" value={reason} onChange={(e) => { setReason(e.target.value); setAdjustKey(null); }} />
            <button className="btn-primary" type="submit">
              Провести
            </button>
          </form>
        </Card>
      ) : null}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <div className="mb-2 text-sm font-bold">Кошельки</div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Игрок</th>
                  <th>SPARK</th>
                  <th>Идентификатор</th>
                </tr>
              </thead>
              <tbody>
                {wallets.map((wallet) => (
                  <tr key={wallet.user_id}>
                    <td>{wallet.display_name}</td>
                    <td className="tabular">{wallet.balance}</td>
                    <td>
                      <button className="text-[var(--dp-cyan)]" type="button" onClick={() => { setUserId(wallet.user_id); setAdjustKey(null); }}>
                        выбрать
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card>
          <div className="mb-2 text-sm font-bold">Корректировки</div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Игрок</th>
                  <th>Сумма</th>
                  <th>Статус</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {adjustments.map((item) => (
                  <tr key={item.id}>
                    <td>
                      {item.user_display_name}
                      <div className="text-xs text-[var(--dp-text-muted)]">
                        {/[А-Яа-яЁё]/.test(item.reason) ? item.reason : 'Служебная корректировка'}
                      </div>
                    </td>
                    <td className="tabular">
                      {labelRu(item.direction)} {item.amount}
                    </td>
                    <td>
                      <StatusBadge value={item.status} />
                    </td>
                    <td>
                      {item.status === 'pending_confirm' && can(profile, 'spk.adjust') ? (
                        <button className="btn-ghost" type="button" onClick={() => void confirmAdj(item.id).catch((err: Error) => setError(err.message))}>
                          {item.confirm_required ? '2-е подтверждение' : 'Провести'}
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
    </div>
  );
}
