import { useEffect } from 'react';
import { MemoryRouter } from 'react-router-dom';
import AdminApp from '../../../admin/src/App';
import { setMiniAppAdminGate } from '../../../admin/src/lib/api';
import { getStoredSessionToken } from '../lib/api';
import { setTelegramBackButton } from '../lib/telegram';

export function AdminMiniAppScreen({ onClose }: { onClose: () => void }) {
  setMiniAppAdminGate(getStoredSessionToken());

  useEffect(() => {
    return () => setMiniAppAdminGate(null);
  }, []);

  useEffect(() => setTelegramBackButton(true, onClose), [onClose]);

  return (
    <div className="admin-embed">
      <MemoryRouter>
        <AdminApp embed={{ embedded: true, onClose }} />
      </MemoryRouter>
    </div>
  );
}
