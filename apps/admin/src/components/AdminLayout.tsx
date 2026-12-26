import {
  ClipboardList,
  Gamepad2,
  Gift,
  LayoutDashboard,
  LifeBuoy,
  Settings,
  Shield,
  Sparkles,
  Star,
  Users,
  Wallet,
  ScrollText,
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { can } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAdminEmbed } from '../lib/embed';
import { labelsRu } from '../lib/labels';

const NAV = [
  { to: '/', label: 'Общая сводка', icon: LayoutDashboard, permission: 'dashboard.read' },
  { to: '/users', label: 'Пользователи', icon: Users, permission: 'users.read' },
  { to: '/games', label: 'Игровые раунды', icon: Gamepad2, permission: 'games.read' },
  { to: '/finance', label: 'Финансы и TON', icon: Wallet, permission: 'finance.read' },
  { to: '/gifts', label: 'Подарки и модерация', icon: Gift, permission: 'gifts.read' },
  { to: '/spk', label: 'SPARK', icon: Sparkles, permission: 'spk.read' },
  { to: '/stars', label: 'Stars', icon: Star, permission: 'stars.read' },
  { to: '/support', label: 'Поддержка', icon: LifeBuoy, permission: 'support.read' },
  { to: '/settings', label: 'Настройки', icon: Settings, permission: 'settings.read' },
  { to: '/audit', label: 'Журнал действий', icon: ScrollText, permission: 'audit.read' },
  { to: '/security', label: 'Безопасность', icon: Shield, permission: 'dashboard.read' },
  { to: '/catalog', label: 'Каталог SPARK', icon: ClipboardList, permission: 'spk.catalog' },
];

export default function AdminLayout() {
  const { profile, logout } = useAuth();
  const embed = useAdminEmbed();
  const items = NAV.filter(
    (item) => can(profile, item.permission) || (item.to === '/settings' && can(profile, 'settings.write')),
  );

  return (
    <div className={`admin-shell ${embed.embedded ? 'admin-shell-embed' : ''}`}>
      <aside className="admin-shell-aside">
        <div className="admin-shell-brand">
          <div className="admin-shell-kicker">Digital Playground</div>
          <div className="admin-shell-title-row">
            <div className="admin-shell-title">Админ-панель</div>
            {embed.embedded && embed.onClose ? (
              <button className="btn-ghost admin-shell-close" onClick={embed.onClose} type="button">
                Закрыть
              </button>
            ) : null}
          </div>
        </div>
        <nav className="admin-shell-nav">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => `admin-shell-link${isActive ? ' is-active' : ''}`}
              >
                <Icon size={16} />
                {item.label}
              </NavLink>
            );
          })}
        </nav>
        <div className="admin-shell-account">
          <div className="admin-shell-account-meta">
            <div className="admin-shell-email">{profile?.email}</div>
            <div className="admin-shell-role">{labelsRu(profile?.roles ?? [])}</div>
          </div>
          <div className="admin-shell-account-actions">
            <button className="btn-ghost" onClick={() => void logout()} type="button">
              Выйти
            </button>
            {embed.embedded && embed.onClose ? (
              <button className="btn-ghost admin-shell-close-desktop" onClick={embed.onClose} type="button">
                В Mini App
              </button>
            ) : null}
          </div>
        </div>
      </aside>
      <main className="admin-shell-main">
        <Outlet />
      </main>
    </div>
  );
}
