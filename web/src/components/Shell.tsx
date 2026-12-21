import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import Footer from './Footer';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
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
        fill="#D5E4DC"
      />
      <path
        d="M18 25.5C18 25.5 10 20.6 10 15.1C10 12.6 12 10.7 14.3 10.7C15.9 10.7 17.2 11.6 18 12.8C18.8 11.6 20.1 10.7 21.7 10.7C24 10.7 26 12.6 26 15.1C26 20.6 18 25.5 18 25.5Z"
        stroke="#153D35"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10.8 16.4H14.2L15.7 13.8L17.6 19.2L19.4 15.2L20.6 16.4H25.2"
        stroke="#153D35"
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
  { to: '/journeys', key: 'navJourneys' },
  { to: '/plans', key: 'navPlans' },
];

const deckLinks = [
  { to: '/records', key: 'navRecords' },
  { to: '/appointments', key: 'navAppointments' },
  { to: '/documents', key: 'navDocuments' },
  { to: '/schemes', key: 'navSchemes' },
  { to: '/compare', key: 'navCompare' },
  { to: '/bill-check', key: 'navBillCheck' },
  { to: '/reports', key: 'navReports' },
  { to: '/emergency', key: 'navEmergency' },
  { to: '/profile', key: 'navProfile' },
  { to: '/sources', key: 'navSources' },
  { to: '/model-card', key: 'navModelCard' },
];

export function AppHeader() {
  const { t, lang } = useI18n();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [deckOpen, setDeckOpen] = useState(false);
  const deckRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDeckOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setDeckOpen(false);
      }
    }
    function onClickOutside(e: MouseEvent) {
      if (deckRef.current && !deckRef.current.contains(e.target as Node)) {
        setDeckOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onClickOutside);
    };
  }, []);

  const isDeckActive = deckLinks.some((d) => location.pathname.startsWith(d.to));

  return (
    <>
      <header className="topbar">
        <Brand />
        <nav className="topnav" aria-label="Main">
          {desktopLinks.map((link) => (
            <NavLink key={link.to} to={link.to} className={({ isActive }) => `navlink ${isActive ? 'navlink-active' : ''}`}>
              {t(link.key)}
            </NavLink>
          ))}
          <div className="nav-deck-wrap" ref={deckRef}>
            <button
              type="button"
              className={`navlink nav-deck-trigger ${isDeckActive || deckOpen ? 'navlink-active' : ''}`}
              aria-expanded={deckOpen}
              aria-haspopup="menu"
              onClick={() => setDeckOpen((v) => !v)}
            >
              <span>{t('more')}</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
            {deckOpen ? (
              <div className="nav-deck-panel" role="menu" aria-label={t('more')}>
                {deckLinks.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    role="menuitem"
                    className={({ isActive }) => `nav-deck-item ${isActive ? 'is-active' : ''}`}
                    onClick={() => setDeckOpen(false)}
                  >
                    {t(item.key)}
                  </NavLink>
                ))}
                {user?.role === 'staff' || user?.role === 'admin' ? (
                  <NavLink
                    to="/provider"
                    role="menuitem"
                    className={({ isActive }) => `nav-deck-item ${isActive ? 'is-active' : ''}`}
                    onClick={() => setDeckOpen(false)}
                  >
                    Provider
                  </NavLink>
                ) : null}
                {user?.role === 'admin' ? (
                  <NavLink
                    to="/admin"
                    role="menuitem"
                    className={({ isActive }) => `nav-deck-item ${isActive ? 'is-active' : ''}`}
                    onClick={() => setDeckOpen(false)}
                  >
                    {t('admin')}
                  </NavLink>
                ) : null}
              </div>
            ) : null}
          </div>
        </nav>
        <div className="top-actions">
          <button
            type="button"
            className="theme-toggle"
            onClick={() => setSearchOpen(true)}
            aria-label={lang === 'hi' ? 'खोजें (Ctrl+K)' : 'Search (Ctrl+K)'}
            title={lang === 'hi' ? 'खोजें (Ctrl+K)' : 'Search (Ctrl+K)'}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          </button>
          <LangToggle />
          <ThemeToggle />
          {user ? (
            <>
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
      {searchOpen ? <GlobalSearchModal onClose={() => setSearchOpen(false)} /> : null}
    </>
  );
}

type SearchEntry = {
  id: string;
  label: string;
  sub: string;
  to: string;
  kind: 'page' | 'hospital' | 'treatment';
};

function GlobalSearchModal({ onClose }: { onClose: () => void }) {
  const { lang, pick, t } = useI18n();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [hospitals, setHospitals] = useState<{ id: number; name: string; city: string; area: string }[]>([]);
  const [treatments, setTreatments] = useState<{ id: string; name: string; name_hi?: string; specialty?: string }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    Promise.all([
      api<{ items: { id: number; name: string; city: string; area: string }[] }>('/hospitals').catch(() => ({ items: [] })),
      api<{ treatments: { id: string; name: string; name_hi?: string; specialty?: string }[] }>('/treatments').catch(() => ({ treatments: [] })),
    ]).then(([hRes, tRes]) => {
      setHospitals(hRes.items || []);
      setTreatments(tRes.treatments || []);
    });
  }, []);

  const allEntries = useMemo<SearchEntry[]>(() => {
    const pages: SearchEntry[] = [
      { id: 'p-assistant', label: t('navAssistant'), sub: lang === 'hi' ? 'पेज' : 'Page', to: '/assistant', kind: 'page' },
      { id: 'p-estimator', label: t('navEstimator'), sub: lang === 'hi' ? 'पेज' : 'Page', to: '/estimator', kind: 'page' },
      { id: 'p-hospitals', label: t('navHospitals'), sub: lang === 'hi' ? 'पेज' : 'Page', to: '/hospitals', kind: 'page' },
      { id: 'p-compare', label: t('navCompare'), sub: lang === 'hi' ? 'पेज' : 'Page', to: '/compare', kind: 'page' },
      { id: 'p-bill', label: t('navBillCheck'), sub: lang === 'hi' ? 'पेज' : 'Page', to: '/bill-check', kind: 'page' },
      { id: 'p-plans', label: t('navPlans'), sub: lang === 'hi' ? 'पेज' : 'Page', to: '/plans', kind: 'page' },
      { id: 'p-journeys', label: t('navJourneys'), sub: lang === 'hi' ? 'पेज' : 'Page', to: '/journeys', kind: 'page' },
      { id: 'p-schemes', label: t('navSchemes'), sub: lang === 'hi' ? 'पेज' : 'Page', to: '/schemes', kind: 'page' },
      { id: 'p-reports', label: t('navReports'), sub: lang === 'hi' ? 'पेज' : 'Page', to: '/reports', kind: 'page' },
      { id: 'p-emergency', label: t('navEmergency'), sub: lang === 'hi' ? 'पेज' : 'Page', to: '/emergency', kind: 'page' },
      { id: 'p-profile', label: t('navProfile'), sub: lang === 'hi' ? 'पेज' : 'Page', to: '/profile', kind: 'page' },
      { id: 'p-model', label: t('navModelCard'), sub: lang === 'hi' ? 'पेज' : 'Page', to: '/model-card', kind: 'page' },
    ];
    const hEntries: SearchEntry[] = hospitals.map((h) => ({
      id: `h-${h.id}`,
      label: h.name,
      sub: `${h.area}, ${h.city}`,
      to: `/hospitals/${h.id}`,
      kind: 'hospital',
    }));
    const tEntries: SearchEntry[] = treatments.map((tr) => ({
      id: `t-${tr.id}`,
      label: pick(tr.name, tr.name_hi),
      sub: lang === 'hi' ? 'इलाज अनुमान' : 'Estimate cost',
      to: `/estimator?treatment=${tr.id}`,
      kind: 'treatment',
    }));
    return [...pages, ...tEntries, ...hEntries];
  }, [hospitals, treatments, t, pick, lang]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allEntries.slice(0, 8);
    return allEntries.filter((e) => e.label.toLowerCase().includes(q) || e.sub.toLowerCase().includes(q)).slice(0, 10);
  }, [allEntries, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && results[activeIdx]) {
      e.preventDefault();
      navigate(results[activeIdx].to);
      onClose();
    }
  }

  return (
    <div className="search-backdrop" onClick={onClose} role="presentation">
      <div
        className="search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={lang === 'hi' ? 'तुरंत खोजें' : 'Instant Search'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="search-header">
          <svg className="search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            ref={inputRef}
            className="search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={lang === 'hi' ? 'अस्पताल, इलाज या पेज खोजें...' : 'Search hospitals, treatments, or pages...'}
            aria-label={lang === 'hi' ? 'खोजें' : 'Search'}
          />
          <button type="button" className="search-esc" onClick={onClose}>
            {lang === 'hi' ? 'बंद' : 'Esc'}
          </button>
        </div>
        <div className="search-body">
          {results.length ? (
            <ul className="search-list">
              {results.map((item, idx) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`search-item ${idx === activeIdx ? 'is-active' : ''}`}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => {
                      navigate(item.to);
                      onClose();
                    }}
                  >
                    <span className="search-item-label">{item.label}</span>
                    <span className="search-badge">{item.sub}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="search-empty">
              <p className="empty-note">
                {lang === 'hi' ? 'कोई परिणाम नहीं मिला। इनमें से एक आज़माएँ:' : 'No results found. Try one of these:'}
              </p>
              <div className="chip-row" style={{ marginTop: 10 }}>
                <button type="button" className="chip" onClick={() => setQuery('Knee')}>Knee replacement</button>
                <button type="button" className="chip" onClick={() => setQuery('Indore')}>Indore</button>
                <button type="button" className="chip" onClick={() => setQuery('Emergency')}>Emergency</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  const [offline, setOffline] = useState(() => (typeof navigator !== 'undefined' ? !navigator.onLine : false));
  const location = useLocation();

  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = () => setOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  const moreLinks = [
    { to: '/records', key: 'navRecords' },
    { to: '/appointments', key: 'navAppointments' },
    { to: '/compare', key: 'navCompare' },
    { to: '/schemes', key: 'navSchemes' },
    { to: '/bill-check', key: 'navBillCheck' },
    { to: '/journeys', key: 'navJourneys' },
    { to: '/reports', key: 'navReports' },
    { to: '/emergency', key: 'navEmergency' },
    { to: '/profile', key: 'navProfile' },
    { to: '/sources', key: 'navSources' },
    { to: '/model-card', key: 'navModelCard' },
  ];

  return (
    <div className="app-shell">
      <AppHeader />
      {offline ? (
        <div role="status" className="notice" style={{ borderRadius: 0, textAlign: 'center', padding: '8px 16px' }}>
          {lang === 'hi'
            ? 'आप ऑफ़लाइन हैं — कैश्ड अस्पताल सूची उपलब्ध है।'
            : 'You are offline — cached hospital browsing remains available.'}
        </div>
      ) : null}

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
              {user?.role === 'staff' || user?.role === 'admin' ? (
                <Link to="/provider" className="more-link">
                  Provider Agent
                </Link>
              ) : null}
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
