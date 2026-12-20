import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import Footer from './Footer';
import { useI18n } from '../i18n';
import { useAuth, useTheme } from '../state';

export function ThemeToggle() {
  const { lang } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const label =
    lang === 'hi'
      ? isDark
        ? 'लाइट मोड पर स्विच करें'
        : 'डार्क मोड पर स्विच करें'
      : isDark
        ? 'Switch to light mode'
        : 'Switch to dark mode';

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggleTheme}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
    >
      {isDark ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      )}
    </button>
  );
}

export function LangToggle() {
  const { lang, setLang } = useI18n();
  return (
    <div className="lang-toggle" role="group" aria-label="Language">
      <button type="button" className={lang === 'en' ? 'lang-active' : ''} aria-pressed={lang === 'en'} onClick={() => setLang('en')}>
        EN
      </button>
      <span aria-hidden="true">|</span>
      <button type="button" className={lang === 'hi' ? 'lang-active' : ''} aria-pressed={lang === 'hi'} onClick={() => setLang('hi')}>
        हिंदी
      </button>
    </div>
  );
}

export function TraceLogo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <path
        d="M3 16C3 8.8203 8.8203 3 16 3H20C27.1797 3 33 8.8203 33 16V20C33 27.1797 27.1797 33 20 33H6.5C4.567 33 3 31.433 3 29.5V16Z"
        fill="#D6E8D0"
      />
      <path
        d="M18 25.5C18 25.5 10 20.6 10 15.1C10 12.6 12 10.7 14.3 10.7C15.9 10.7 17.2 11.6 18 12.8C18.8 11.6 20.1 10.7 21.7 10.7C24 10.7 26 12.6 26 15.1C26 20.6 18 25.5 18 25.5Z"
        stroke="#0D3045"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10.8 16.4H14.2L15.7 13.8L17.6 19.2L19.4 15.2L20.6 16.4H25.2"
        stroke="#0D3045"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Brand() {
  return (
    <Link to="/" className="brand" aria-label="TRACE home">
      <span className="brand-mark" style={{ background: 'transparent', boxShadow: 'none', paddingTop: 0, width: 36, height: 36 }} aria-hidden="true">
        <TraceLogo size={34} />
      </span>
      <span className="brand-text">
        <strong>TRACE</strong>
        <small>Know the cost before you go.</small>
      </span>
    </Link>
  );
}

function Icon({ name }: { name: string }) {
  const common = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (name) {
    case 'assistant':
      return (
        <svg {...common}>
          <path d="M4 5.5h16v10.5H9l-4.5 3.5V5.5z" />
          <path d="M8.5 10.5h7" />
        </svg>
      );
    case 'cost':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M8.5 8.5l3.5 4 3.5-4M12 12.5V17M9 13.5h6M9 15.5h6" />
        </svg>
      );
    case 'hospital':
      return (
        <svg {...common}>
          <path d="M12 21s6.5-5.3 6.5-10.3A6.5 6.5 0 105.5 10.7C5.5 15.7 12 21 12 21z" />
          <path d="M12 7.5v5M9.5 10h5" />
        </svg>
      );
    case 'plan':
      return (
        <svg {...common}>
          <rect x="4" y="5.5" width="16" height="14" rx="3" />
          <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M8.5 14h3M8.5 16.8h6" />
        </svg>
      );
    case 'more':
      return (
        <svg {...common}>
          <circle cx="6" cy="12" r="1.2" fill="currentColor" />
          <circle cx="12" cy="12" r="1.2" fill="currentColor" />
          <circle cx="18" cy="12" r="1.2" fill="currentColor" />
        </svg>
      );
    default:
      return null;
  }
}

const desktopLinks = [
  { to: '/assistant', key: 'navAssistant' },
  { to: '/estimator', key: 'navEstimator' },
  { to: '/hospitals', key: 'navHospitals' },
  { to: '/compare', key: 'navCompare' },
  { to: '/bill-check', key: 'navBillCheck' },
  { to: '/plans', key: 'navPlans' },
  { to: '/reports', key: 'navReports' },
];

export function AppHeader() {
  const { t } = useI18n();
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="topbar">
      <Brand />
      <nav className="topnav" aria-label="Main">
        {desktopLinks.map((link) => (
          <NavLink key={link.to} to={link.to} className={({ isActive }) => `navlink ${isActive ? 'navlink-active' : ''}`}>
            {t(link.key)}
          </NavLink>
        ))}
      </nav>
      <div className="top-actions">
        <LangToggle />
        <ThemeToggle />
        {user ? (
          <>
            {user.role === 'admin' ? (
              <Link to="/admin" className="navlink navlink-admin">
                {t('admin')}
              </Link>
            ) : null}
            <span className="user-chip" title={user.email}>
              {user.name}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={async () => {
                await logout();
                navigate('/');
              }}
            >
              {t('signOut')}
            </button>
          </>
        ) : (
          <Link to="/login" className="btn btn-primary btn-small">
            {t('signIn')}
          </Link>
        )}
      </div>
    </header>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  const moreLinks = [
    { to: '/compare', key: 'navCompare' },
    { to: '/bill-check', key: 'navBillCheck' },
    { to: '/reports', key: 'navReports' },
    { to: '/emergency', key: 'navEmergency' },
    { to: '/profile', key: 'navProfile' },
    { to: '/sources', key: 'navSources' },
    { to: '/model-card', key: 'navModelCard' },
  ];

  return (
    <div className="app-shell">
      <AppHeader />

      <main className="app-main">{children}</main>

      <Footer />

      <nav className="dock" aria-label="Mobile main tabs">
        <NavLink to="/assistant" className={({ isActive }) => `dock-item ${isActive ? 'dock-active' : ''}`}>
          <Icon name="assistant" />
          <span>{t('navAssistant')}</span>
        </NavLink>
        <NavLink to="/estimator" className={({ isActive }) => `dock-item ${isActive ? 'dock-active' : ''}`}>
          <Icon name="cost" />
          <span>{t('navEstimator')}</span>
        </NavLink>
        <NavLink to="/hospitals" className={({ isActive }) => `dock-item ${isActive ? 'dock-active' : ''}`}>
          <Icon name="hospital" />
          <span>{t('navHospitals')}</span>
        </NavLink>
        <NavLink to="/plans" className={({ isActive }) => `dock-item ${isActive ? 'dock-active' : ''}`}>
          <Icon name="plan" />
          <span>{t('navPlans')}</span>
        </NavLink>
        <button type="button" className={`dock-item ${moreOpen ? 'dock-active' : ''}`} aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
          <Icon name="more" />
          <span>{t('more')}</span>
        </button>
      </nav>

      {moreOpen ? (
        <div className="more-backdrop" onClick={() => setMoreOpen(false)}>
          <div className="more-sheet" role="dialog" aria-label={t('more')} onClick={(event) => event.stopPropagation()}>
            <p className="more-title">{t('more')}</p>
            <div className="more-grid">
              {moreLinks.map((link) => (
                <Link key={link.to} to={link.to} className="more-link">
                  {t(link.key)}
                </Link>
              ))}
              {user?.role === 'admin' ? (
                <Link to="/admin" className="more-link">
                  {t('admin')}
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function PageHead({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <header className="page-head">
      <h1 className="page-title">{title}</h1>
      {body ? <p className="page-sub">{body}</p> : null}
      {children}
    </header>
  );
}

export function SignInPrompt({ message, next }: { message: string; next: string }) {
  const { t } = useI18n();
  return (
    <div className="panel signin-prompt">
      <p>{message}</p>
      <Link to={`/login?next=${encodeURIComponent(next)}`} className="btn btn-primary">
        {t('signIn')}
      </Link>
    </div>
  );
}
