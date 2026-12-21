import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Brand, LangToggle } from '../components/Shell';
import { ErrorNote } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { useAuth, type User } from '../state';

const DEMO = {
  patient: { email: 'patient@trace.demo', password: 'TracePatient#2026' },
  admin: { email: 'admin@trace.demo', password: 'TraceAdmin#2026' },
};

export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const { t } = useI18n();
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') || '';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function go(user: User, forceAdmin = false) {
    setUser(user);
    if (forceAdmin && user.role === 'admin') {
      navigate('/admin');
      return;
    }
    if (next && next.startsWith('/')) navigate(next);
    else navigate('/assistant');
  }

  function unlockSpeechAudio() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.resume?.();
      } catch {
        // ignore
      }
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    unlockSpeechAudio();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') {
        const data = await api<{ user: User }>('/auth/login', { method: 'POST', body: { email, password } });
        go(data.user);
      } else {
        const data = await api<{ user: User }>('/auth/register', { method: 'POST', body: { name, email, password } });
        go(data.user);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function demoLogin(kind: 'patient' | 'admin') {
    unlockSpeechAudio();
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ user: User }>('/auth/login', { method: 'POST', body: DEMO[kind] });
      if (kind === 'admin') {
        sessionStorage.setItem('trace_demo_admin_unlocked', '1');
        go(data.user, true);
      } else {
        sessionStorage.removeItem('trace_demo_admin_unlocked');
        go(data.user);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Demo sign-in failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <header className="landing-bar">
        <Brand />
        <div className="landing-bar-right">
          <LangToggle />
        </div>
      </header>
      <main className="auth-main">
        <div className="auth-intro">
          <h1 className="auth-title">{mode === 'login' ? t('loginTitle') : t('signupTitle')}</h1>
          <p className="page-sub">{mode === 'login' ? t('loginBody') : t('signupBody')}</p>
          <div className="demo-box">
            <p className="demo-title">{t('demoNote')}</p>
            <div className="demo-actions">
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => demoLogin('patient')}>
                {t('demoPatient')}
              </button>
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => demoLogin('admin')}>
                {t('demoAdmin')}
              </button>
            </div>
            <p className="hint">patient@trace.demo / admin@trace.demo</p>
          </div>
        </div>
        <form className="auth-form" onSubmit={submit}>
          {mode === 'signup' ? (
            <div className="field">
              <label className="label" htmlFor="name">
                {t('fullName')}
              </label>
              <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} autoComplete="name" />
            </div>
          ) : null}
          <div className="field">
            <label className="label" htmlFor="email">
              {t('email')}
            </label>
            <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </div>
          <div className="field">
            <label className="label" htmlFor="password">
              {t('password')}
            </label>
            <input
              id="password"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === 'signup' ? 8 : 1}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
            {mode === 'signup' ? <p className="hint">{t('signupBody')}</p> : null}
          </div>
          <ErrorNote message={error} />
          <button type="submit" className="btn btn-primary btn-big btn-block" disabled={busy}>
            {busy ? t('loading') : mode === 'login' ? t('loginBtn') : t('signupBtn')}
          </button>
          <p className="auth-switch">
            {mode === 'login' ? t('noAccount') : t('haveAccount')}{' '}
            <Link to={`${mode === 'login' ? '/signup' : '/login'}${next ? `?next=${encodeURIComponent(next)}` : ''}`}>
              {mode === 'login' ? t('signUp') : t('loginBtn')}
            </Link>
          </p>
        </form>
      </main>
    </div>
  );
}
