import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useAuth, type User } from '../state';
import './Landing.css';

const HERO_IMAGE = '/images/hero-doctor.jpg';

export default function Landing() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const [modalOpen, setModalOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const openBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!modalOpen) return;
    document.body.style.overflow = 'hidden';
    emailRef.current?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setModalOpen(false);
        openBtnRef.current?.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [modalOpen]);

  function closeModal() {
    setModalOpen(false);
    setError(null);
    openBtnRef.current?.focus();
  }

  async function handleSignIn(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ user: User }>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setUser(data.user);
      setModalOpen(false);
      navigate(data.user.role === 'admin' ? '/admin' : '/plans');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign in failed. Please check your credentials.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoSignIn() {
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ user: User }>('/auth/login', {
        method: 'POST',
        body: { email: 'patient@trace.demo', password: 'TracePatient#2026' },
      });
      setUser(data.user);
      setModalOpen(false);
      navigate('/plans');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Demo sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lp-root">
      <div className="lp-page-bg" aria-hidden="true" />
      <div className="lp-page-grid" aria-hidden="true" />

      <div id="top" className="lp-shell">
        <header className="lp-header">
          <a href="#top" className="lp-brand" aria-label="TRACE home">
            <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
              <path
                d="M4 13C4 8.02944 8.02944 4 13 4C16.2 4 19.0096 5.67081 20.6011 8.19127"
                stroke="#FFFFFF"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d="M22 13C22 17.9706 17.9706 22 13 22C9.79997 22 6.99036 20.3292 5.39889 17.8087"
                stroke="#8FA6B3"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path d="M9.5 13H16.5" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="19.5" cy="13" r="2.25" fill="#B9F52B" />
            </svg>
            <span className="lp-brand-name">TRACE</span>
          </a>
        </header>

        <main className="lp-main">
          <div className="lp-grid">
            <section className="lp-left">
              <div className="lp-titles">
                <h1 className="lp-h1 lp-rise lp-rise-1">
                  Your care{' '}
                  <span className="lp-underline-word">
                    plans
                    <span className="lp-underline-bar" aria-hidden="true" />
                  </span>
                  .
                </h1>
                <h2 className="lp-h2 lp-rise lp-rise-2">Healthcare decisions, made simpler.</h2>
              </div>

              <p className="lp-lead lp-rise lp-rise-3">
                Sign in to create, manage and keep track of your personalized healthcare plans.
              </p>

              <div className="lp-actions lp-rise lp-rise-4">
                {user ? (
                  <Link to="/plans" className="lp-cta-btn">
                    <span>Open care plans</span>
                    <span className="material-symbols-outlined lp-cta-arrow" aria-hidden="true">
                      arrow_forward
                    </span>
                  </Link>
                ) : (
                  <button
                    ref={openBtnRef}
                    id="open-signin-btn"
                    type="button"
                    aria-haspopup="dialog"
                    aria-controls="signin-modal"
                    className="lp-cta-btn"
                    onClick={() => setModalOpen(true)}
                  >
                    <span>Sign in</span>
                    <span className="material-symbols-outlined lp-cta-arrow" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                )}

                <span className="lp-trust">
                  <span className="material-symbols-outlined lp-trust-icon" aria-hidden="true">
                    verified_user
                  </span>
                  Your healthcare journey, organized in one place.
                </span>
              </div>
            </section>

            <section className="lp-right lp-rise lp-rise-3" aria-label="What you can do with TRACE">
              <div className="lp-panel">
                <div className="lp-hero-image-wrap">
                  <img
                    src={HERO_IMAGE}
                    alt="Healthcare specialist ready to guide your personalized care plan"
                    referrerPolicy="no-referrer"
                    width={800}
                    height={240}
                    className="lp-hero-img"
                  />
                </div>

                <div className="lp-step-list">
                  <article className="lp-step-card">
                    <div className="lp-step-icon-box lp-step-icon-box--primary">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        medical_services
                      </span>
                    </div>
                    <div className="lp-step-body">
                      <h3 className="lp-step-title">Find the right specialist.</h3>
                      <p className="lp-step-desc">
                        Match with verified, in-network doctors tailored to your diagnosis.
                      </p>
                    </div>
                    <span className="lp-step-num lp-step-num--primary" aria-hidden="true">
                      01
                    </span>
                  </article>

                  <article className="lp-step-card">
                    <div className="lp-step-icon-box">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        receipt_long
                      </span>
                    </div>
                    <div className="lp-step-body">
                      <h3 className="lp-step-title">Understand treatment costs.</h3>
                      <p className="lp-step-desc">
                        Review clear out-of-pocket estimates and coverage before you book.
                      </p>
                    </div>
                    <span className="lp-step-num" aria-hidden="true">
                      02
                    </span>
                  </article>

                  <article className="lp-step-card">
                    <div className="lp-step-icon-box">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        calendar_today
                      </span>
                    </div>
                    <div className="lp-step-body">
                      <h3 className="lp-step-title">Organize your care journey.</h3>
                      <p className="lp-step-desc">
                        Keep referrals, appointments, and follow-ups in one calm timeline.
                      </p>
                    </div>
                    <span className="lp-step-num" aria-hidden="true">
                      03
                    </span>
                  </article>
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>

      {modalOpen && (
        <div
          id="signin-modal"
          className="lp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="signin-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div className="lp-modal-card">
            <div className="lp-modal-head">
              <div>
                <h2 id="signin-modal-title" className="lp-modal-title">
                  Sign in to TRACE
                </h2>
                <p className="lp-modal-sub">
                  Access your personalized care plans and coverage details.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close sign in dialog"
                className="lp-modal-close"
                onClick={closeModal}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <form className="lp-modal-form" onSubmit={handleSignIn}>
              <div className="lp-field">
                <label htmlFor="signin-email" className="lp-label">
                  Email address
                </label>
                <div className="lp-input-wrap">
                  <span className="material-symbols-outlined lp-input-icon" aria-hidden="true">
                    mail
                  </span>
                  <input
                    ref={emailRef}
                    id="signin-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="lp-input"
                  />
                </div>
              </div>

              <div className="lp-field">
                <label htmlFor="signin-password" className="lp-label">
                  Password
                </label>
                <div className="lp-input-wrap">
                  <span className="material-symbols-outlined lp-input-icon" aria-hidden="true">
                    lock
                  </span>
                  <input
                    id="signin-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="lp-input"
                  />
                </div>
              </div>

              {error && <p className="lp-error">{error}</p>}

              <button type="submit" disabled={busy} className="lp-cta-btn" style={{ width: '100%' }}>
                <span>{busy ? 'Signing in...' : 'Continue'}</span>
              </button>

              <div className="lp-demo-row">
                <button type="button" className="lp-link-btn" onClick={handleDemoSignIn} disabled={busy}>
                  Use demo patient account
                </button>
                <Link to="/signup" className="lp-link-btn">
                  Create account
                </Link>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
