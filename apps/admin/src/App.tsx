import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import AdminLayout from './components/AdminLayout';
import { can } from './lib/api';
import { AuthProvider, useAuth } from './lib/auth';
import { AdminEmbedProvider, type AdminEmbedValue } from './lib/embed';
import AuditPage from './pages/AuditPage';
import CatalogPage from './pages/CatalogPage';
import DashboardPage from './pages/DashboardPage';
import FinancePage from './pages/FinancePage';
import GamesPage from './pages/GamesPage';
import GiftsPage from './pages/GiftsPage';
import LoginPage from './pages/LoginPage';
import SecurityPage from './pages/SecurityPage';
import SettingsPage from './pages/SettingsPage';
import SpkPage from './pages/SpkPage';
import StarsPage from './pages/StarsPage';
import SupportPage from './pages/SupportPage';
import UsersPage from './pages/UsersPage';

function Guard() {
  const { profile, loading } = useAuth();
  if (loading) return <div className="p-8 text-sm text-[var(--dp-text-muted)]">Загрузка сессии…</div>;
  if (!profile) return <Navigate to="/login" replace />;
  return <AdminLayout />;
}

function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const { profile } = useAuth();
  if (!can(profile, permission) && !(permission === 'settings.read' && can(profile, 'settings.write'))) {
    return <Navigate to="/" replace />;
  }
  return children;
}

export default function App({ embed }: { embed?: AdminEmbedValue }) {
  return (
    <AdminEmbedProvider value={embed ?? { embedded: false }}>
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<Guard />}>
          <Route path="/" element={<RequirePermission permission="dashboard.read"><DashboardPage /></RequirePermission>} />
          <Route path="/users" element={<RequirePermission permission="users.read"><UsersPage /></RequirePermission>} />
          <Route path="/games" element={<RequirePermission permission="games.read"><GamesPage /></RequirePermission>} />
          <Route path="/finance" element={<RequirePermission permission="finance.read"><FinancePage /></RequirePermission>} />
          <Route path="/gifts" element={<RequirePermission permission="gifts.read"><GiftsPage /></RequirePermission>} />
          <Route path="/spk" element={<RequirePermission permission="spk.read"><SpkPage /></RequirePermission>} />
          <Route path="/stars" element={<RequirePermission permission="stars.read"><StarsPage /></RequirePermission>} />
          <Route path="/support" element={<RequirePermission permission="support.read"><SupportPage /></RequirePermission>} />
          <Route path="/settings" element={<RequirePermission permission="settings.read"><SettingsPage /></RequirePermission>} />
          <Route path="/audit" element={<RequirePermission permission="audit.read"><AuditPage /></RequirePermission>} />
          <Route path="/security" element={<RequirePermission permission="dashboard.read"><SecurityPage /></RequirePermission>} />
          <Route path="/catalog" element={<RequirePermission permission="spk.catalog"><CatalogPage /></RequirePermission>} />
        </Route>
      </Routes>
    </AuthProvider>
    </AdminEmbedProvider>
  );
}
