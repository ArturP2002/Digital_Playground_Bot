import type { ReactNode } from 'react';
import { labelRu } from '../lib/labels';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="admin-page-header">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {actions}
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`glass admin-card ${className}`}>{children}</div>;
}

export function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <div className="admin-stat-label">{label}</div>
      <div className="tabular admin-stat-value">{value}</div>
      {hint ? <div className="admin-stat-hint">{hint}</div> : null}
    </Card>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="admin-error">{message}</div>;
}

export function StatusBadge({ value }: { value: string }) {
  const tone =
    ['paid', 'SETTLED', 'confirmed', 'done', 'posted', 'published', 'ACTIVE', 'active', 'closed'].includes(value)
      ? 'badge-ok'
      : ['requires_review', 'restricted', 'failed', 'MANUAL_REVIEW', 'pending_confirm'].includes(value)
        ? 'badge-warn'
        : 'badge-info';
  return <span className={`badge ${tone}`}>{labelRu(value)}</span>;
}
