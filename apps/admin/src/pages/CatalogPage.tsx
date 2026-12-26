import { useEffect, useState, type FormEvent } from 'react';
import { Card, ErrorBanner, PageHeader, StatusBadge } from '../components/ui';
import { api } from '../lib/api';
import { labelRu } from '../lib/labels';

interface Pack {
  id: string;
  sku: string;
  title: string;
  spk_amount: number;
  stars_price: number;
  status: string;
}

interface Cosmetic {
  id: string;
  slug: string;
  title: string;
  slot: string;
  price_spk: number;
  status: string;
}

export default function CatalogPage() {
  const [packages, setPackages] = useState<Pack[]>([]);
  const [cosmetics, setCosmetics] = useState<Cosmetic[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sku, setSku] = useState('');
  const [title, setTitle] = useState('');
  const [spkAmount, setSpkAmount] = useState('100');
  const [starsPrice, setStarsPrice] = useState('50');

  async function load() {
    const [packRes, cosmeticRes] = await Promise.all([
      api.get<Pack[]>('/admin/spk/packages'),
      api.get<Cosmetic[]>('/admin/cosmetics'),
    ]);
    setPackages(packRes.data);
    setCosmetics(cosmeticRes.data);
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  async function createPackage(event: FormEvent) {
    event.preventDefault();
    await api.post(
      '/admin/spk/packages',
      { sku, title, spk_amount: Number(spkAmount), stars_price: Number(starsPrice) },
      true,
    );
    setSku('');
    setTitle('');
    await load();
  }

  async function setPackStatus(id: string, status: string) {
    await api.post(`/admin/spk/packages/${id}/status`, { status });
    await load();
  }

  async function setCosmeticStatus(id: string, status: string) {
    await api.post(`/admin/cosmetics/${id}/status`, { status });
    await load();
  }

  return (
    <div>
      <PageHeader
        title="Пакеты и косметика"
        subtitle="Создание, публикация и архив. Уже созданные заказы Stars хранят снимок цены."
      />
      <ErrorBanner message={error} />
      <Card className="mb-4">
        <form className="admin-form-grid admin-form-grid-5" onSubmit={(event) => void createPackage(event).catch((err: Error) => setError(err.message))}>
          <input className="input" placeholder="Артикул" value={sku} onChange={(e) => setSku(e.target.value)} />
          <input className="input" placeholder="Название" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input className="input" placeholder="Количество SPARK" value={spkAmount} onChange={(e) => setSpkAmount(e.target.value)} />
          <input className="input" placeholder="Цена в Stars" value={starsPrice} onChange={(e) => setStarsPrice(e.target.value)} />
          <button className="btn-primary" type="submit">
            Черновик пакета
          </button>
        </form>
      </Card>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <div className="mb-2 text-sm font-bold">Пакеты</div>
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Артикул</th>
                <th>SPARK / XTR</th>
                <th>Статус</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {packages.map((pack) => (
                <tr key={pack.id}>
                  <td>
                    {pack.title}
                    <div className="text-xs text-[var(--dp-text-muted)]">{pack.sku}</div>
                  </td>
                  <td className="tabular">
                    {pack.spk_amount} / {pack.stars_price}
                  </td>
                  <td>
                    <StatusBadge value={pack.status} />
                  </td>
                  <td>
                    <div className="admin-actions">
                      <button className="btn-ghost" type="button" onClick={() => void setPackStatus(pack.id, 'published').catch((err: Error) => setError(err.message))}>
                        Опубликовать
                      </button>
                      <button className="btn-ghost" type="button" onClick={() => void setPackStatus(pack.id, 'archived').catch((err: Error) => setError(err.message))}>
                        Архив
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Card>
        <Card>
          <div className="mb-2 text-sm font-bold">Косметика</div>
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Предмет</th>
                <th>SPARK</th>
                <th>Статус</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {cosmetics.map((item) => (
                <tr key={item.id}>
                  <td>
                    {item.title}
                    <div className="text-xs text-[var(--dp-text-muted)]">
                      {labelRu(item.slot)} · {item.slug}
                    </div>
                  </td>
                  <td className="tabular">{item.price_spk}</td>
                  <td>
                    <StatusBadge value={item.status} />
                  </td>
                  <td>
                    <button className="btn-ghost" type="button" onClick={() => void setCosmeticStatus(item.id, item.status === 'published' ? 'archived' : 'published').catch((err: Error) => setError(err.message))}>
                      {item.status === 'published' ? 'Архив' : 'Опубликовать'}
                    </button>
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
