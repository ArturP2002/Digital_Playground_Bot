import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { ErrorBanner } from '../components/ui';
import { useAuth, type LoginResult } from '../lib/auth';
import { useAdminEmbed } from '../lib/embed';

export default function LoginPage() {
  const { profile, login, completeTotp } = useAuth();
  const embed = useAdminEmbed();
  const [email, setEmail] = useState('superadmin@digital-playground.local');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<Extract<LoginResult, { status: 'totp_required' | 'totp_setup_required' }> | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (profile) return <Navigate to="/" replace />;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (challenge) {
        await completeTotp(challenge.challenge_token, code);
        return;
      }
      const result = await login(email, password);
      if (result.status !== 'authenticated') {
        setChallenge(result);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`admin-login ${embed.embedded ? 'admin-login-embed' : ''}`}>
      <form onSubmit={onSubmit} className="admin-login-card glass">
        <div className="admin-login-head">
          <div className="admin-login-brand">
            <div className="text-sm font-semibold text-[var(--dp-cyan)]">Digital Playground</div>
            {embed.embedded && embed.onClose ? (
              <button className="btn-ghost admin-login-close" onClick={embed.onClose} type="button">
                Закрыть
              </button>
            ) : null}
          </div>
          <h1>{challenge ? 'Подтверждение входа' : 'Админ-панель'}</h1>
          <p>
            {challenge
              ? 'Введите одноразовый код из приложения-аутентификатора.'
              : 'Серверные сессии, права доступа и одноразовый код для финансового и супер-админа.'}
          </p>
        </div>
        <ErrorBanner message={error} />
        {!challenge ? (
          <>
            <label className="admin-field">
              Почта
              <input className="input" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="admin-field">
              Пароль
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </>
        ) : (
          <>
            {challenge.status === 'totp_setup_required' ? (
              <div className="admin-totp-setup">
                <div className="font-semibold">Подключите приложение-аутентификатор</div>
                <p>Добавьте секрет в приложение и введите 6-значный код.</p>
                <div className="tabular admin-totp-secret">{challenge.secret}</div>
              </div>
            ) : null}
            <label className="admin-field">
              Код подтверждения
              <input
                className="input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
              />
            </label>
          </>
        )}
        <button className="btn-primary w-full" disabled={busy} type="submit">
          {challenge ? 'Подтвердить вход' : 'Войти'}
        </button>
      </form>
    </div>
  );
}
