import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getToken, setToken, type AdminProfile } from './api';

interface AuthState {
  profile: AdminProfile | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  completeTotp: (challenge: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
}

export type LoginResult =
  | { status: 'authenticated' }
  | { status: 'totp_required'; challenge_token: string }
  | { status: 'totp_setup_required'; challenge_token: string; secret: string; otpauth_url: string };

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<AdminProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .get<AdminProfile>('/admin/auth/me')
      .then((result) => setProfile(result.data))
      .catch(() => {
        setToken(null);
        setProfile(null);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const onUnauthorized = () => setProfile(null);
    window.addEventListener('dp-admin-unauthorized', onUnauthorized);
    return () => window.removeEventListener('dp-admin-unauthorized', onUnauthorized);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      profile,
      loading,
      async login(email, password) {
        const result = await api.post<LoginResult & { token?: string; admin?: AdminProfile }>('/admin/auth/login', {
          email,
          password,
        });
        if (result.data.status === 'authenticated' && result.data.token && result.data.admin) {
          setToken(result.data.token);
          setProfile(result.data.admin);
        }
        return result.data;
      },
      async completeTotp(challenge, code) {
        const result = await api.post<{ token: string; admin: AdminProfile }>('/admin/auth/totp', {
          challenge_token: challenge,
          code,
        });
        setToken(result.data.token);
        setProfile(result.data.admin);
      },
      async logout() {
        try {
          await api.post('/admin/auth/logout');
        } catch {
          // session may already be idle-expired
        }
        setToken(null);
        setProfile(null);
      },
    }),
    [profile, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('Не найден провайдер авторизации');
  return ctx;
}
