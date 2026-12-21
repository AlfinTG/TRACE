import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './lib/api';

export type User = {
  id: number;
  name: string;
  email: string;
  role: 'patient' | 'staff' | 'admin';
  subscription_tier?: string;
  organization_id?: number | null;
  auth_session_id?: string | null;
  is_first_login?: boolean;
};
export type Theme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'trace-theme';
const AUTH_HINT_KEY = 'trace-signed-in';

function hasAuthHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AUTH_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* ignore storage errors */
  }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

type ThemeValue = {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(getInitialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#102B26' : '#F1F6F1');
    }
  }, [theme]);

  const setTheme = useCallback((next: Theme) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      /* ignore storage errors */
    }
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  const value = useMemo<ThemeValue>(() => ({ theme, setTheme, toggleTheme }), [theme, setTheme, toggleTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}

type AuthValue = {
  user: User | null;
  loading: boolean;
  welcomePending: boolean;
  markWelcomeDone: () => void;
  setUser: (user: User | null) => void;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(() => hasAuthHint());
  const [welcomedSid, setWelcomedSid] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem('trace_welcomed_auth_sid');
    } catch {
      return null;
    }
  });

  const markWelcomeDone = useCallback(() => {
    const sid = user?.auth_session_id ? String(user.auth_session_id) : null;
    if (!sid) return;
    try {
      window.localStorage.setItem('trace_welcomed_auth_sid', sid);
    } catch {
      /* ignore storage errors */
    }
    setWelcomedSid(sid);
  }, [user?.auth_session_id]);

  const welcomePending = Boolean(
    user?.auth_session_id && welcomedSid !== String(user.auth_session_id)
  );

  const setUser = useCallback((next: User | null) => {
    try {
      if (next) window.localStorage.setItem(AUTH_HINT_KEY, '1');
      else window.localStorage.removeItem(AUTH_HINT_KEY);
    } catch {
      /* ignore storage errors */
    }
    setUserState(next);
  }, []);

  const refresh = useCallback(async () => {
    if (!hasAuthHint()) {
      setUserState(null);
      setLoading(false);
      return;
    }
    try {
      const data = await api<{ user: User }>('/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [setUser]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      /* clear local state anyway */
    }
    try {
      window.sessionStorage.removeItem('trace_guided_assistant_v1');
      window.localStorage.removeItem('trace_welcomed_auth_sid');
    } catch {
      /* ignore storage errors */
    }
    setWelcomedSid(null);
    setUser(null);
  }, [setUser]);

  const value = useMemo<AuthValue>(
    () => ({ user, loading, welcomePending, markWelcomeDone, setUser, refresh, logout }),
    [user, loading, welcomePending, markWelcomeDone, setUser, refresh, logout]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
