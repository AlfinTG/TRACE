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
const HC_CTX_KEY = 'trace_healthcare_context_v1';

export type ProvenanceKind = 'user_provided' | 'system_retrieved' | 'inferred' | 'needs_confirmation';

export type HealthcareContextState = {
  conversation_id?: number | null;
  task_id?: number | null;
  user_objective: string;
  intent: string;
  sub_intent: string;
  city: string;
  locality: string;
  specialty: string;
  condition: string;
  treatment: string;
  procedure: string;
  selected_hospital_id: number | null;
  selected_hospital_name: string;
  selected_doctor: string;
  selected_diagnostic_centre: string;
  selected_family_member_id: number | null;
  budget: number | null;
  insurance_information: string;
  previously_provided_answers: Record<string, unknown>;
  pending_information: string[];
  workflow_stage: string;
  provenance: Record<string, ProvenanceKind>;
  task_history: Record<string, unknown>[];
};

const EMPTY_HC_CONTEXT: HealthcareContextState = {
  conversation_id: null,
  task_id: null,
  user_objective: '',
  intent: '',
  sub_intent: '',
  city: '',
  locality: '',
  specialty: '',
  condition: '',
  treatment: '',
  procedure: '',
  selected_hospital_id: null,
  selected_hospital_name: '',
  selected_doctor: '',
  selected_diagnostic_centre: '',
  selected_family_member_id: null,
  budget: null,
  insurance_information: '',
  previously_provided_answers: {},
  pending_information: [],
  workflow_stage: 'idle',
  provenance: {},
  task_history: [],
};

function loadLocalHealthcareContext(): HealthcareContextState {
  if (typeof window === 'undefined') return EMPTY_HC_CONTEXT;
  try {
    const raw = window.localStorage.getItem(HC_CTX_KEY);
    if (raw) return { ...EMPTY_HC_CONTEXT, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return EMPTY_HC_CONTEXT;
}

function saveLocalHealthcareContext(ctx: HealthcareContextState) {
  try {
    window.localStorage.setItem(HC_CTX_KEY, JSON.stringify(ctx));
  } catch {
    /* ignore */
  }
}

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
  healthcareContext: HealthcareContextState;
  updateHealthcareContext: (patch: Partial<HealthcareContextState>, opts?: { switchTask?: boolean }) => void;
  resetHealthcareContext: () => void;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(() => hasAuthHint());
  const [healthcareContext, setHealthcareContext] = useState<HealthcareContextState>(loadLocalHealthcareContext);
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

  useEffect(() => {
    if (!user) return;
    api<{ context: HealthcareContextState }>('/context')
      .then((res) => {
        if (res?.context) {
          setHealthcareContext((prev) => {
            const merged = { ...EMPTY_HC_CONTEXT, ...prev, ...res.context };
            saveLocalHealthcareContext(merged);
            return merged;
          });
        }
      })
      .catch(() => undefined);
  }, [user]);

  const updateHealthcareContext = useCallback(
    (patch: Partial<HealthcareContextState>, opts?: { switchTask?: boolean }) => {
      setHealthcareContext((prev) => {
        const base = opts?.switchTask
          ? {
              ...EMPTY_HC_CONTEXT,
              city: patch.city !== undefined ? patch.city : prev.city,
              selected_family_member_id: prev.selected_family_member_id,
              task_history: prev.user_objective || prev.specialty || prev.treatment
                ? [
                    ...(prev.task_history || []).slice(-9),
                    {
                      user_objective: prev.user_objective,
                      intent: prev.intent,
                      city: prev.city,
                      specialty: prev.specialty,
                      treatment: prev.treatment,
                      selected_hospital_id: prev.selected_hospital_id,
                      selected_hospital_name: prev.selected_hospital_name,
                    },
                  ]
                : prev.task_history,
            }
          : prev;
        const next: HealthcareContextState = {
          ...base,
          ...patch,
          provenance: { ...base.provenance, ...(patch.provenance || {}) },
          previously_provided_answers: {
            ...base.previously_provided_answers,
            ...(patch.previously_provided_answers || {}),
          },
        };
        saveLocalHealthcareContext(next);
        return next;
      });
      if (user) {
        void api('/context', {
          method: 'PUT',
          body: { ...patch, switch_task: Boolean(opts?.switchTask) },
        }).catch(() => undefined);
      }
    },
    [user]
  );

  const resetHealthcareContext = useCallback(() => {
    setHealthcareContext((prev) => {
      const next = {
        ...EMPTY_HC_CONTEXT,
        task_history: prev.user_objective
          ? [...(prev.task_history || []).slice(-9), { user_objective: prev.user_objective, specialty: prev.specialty, city: prev.city }]
          : prev.task_history,
      };
      saveLocalHealthcareContext(next);
      return next;
    });
    if (user) {
      void api('/context/reset', { method: 'POST' }).catch(() => undefined);
    }
  }, [user]);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      /* clear local state anyway */
    }
    try {
      window.sessionStorage.removeItem('trace_guided_assistant_v1');
      window.localStorage.removeItem('trace_welcomed_auth_sid');
      window.localStorage.removeItem(HC_CTX_KEY);
    } catch {
      /* ignore storage errors */
    }
    setHealthcareContext(EMPTY_HC_CONTEXT);
    setWelcomedSid(null);
    setUser(null);
  }, [setUser]);

  const value = useMemo<AuthValue>(
    () => ({
      user,
      loading,
      welcomePending,
      markWelcomeDone,
      setUser,
      refresh,
      logout,
      healthcareContext,
      updateHealthcareContext,
      resetHealthcareContext,
    }),
    [user, loading, welcomePending, markWelcomeDone, setUser, refresh, logout, healthcareContext, updateHealthcareContext, resetHealthcareContext]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function useHealthcareContext() {
  const { healthcareContext, updateHealthcareContext, resetHealthcareContext } = useAuth();
  return { healthcareContext, updateHealthcareContext, resetHealthcareContext };
}
