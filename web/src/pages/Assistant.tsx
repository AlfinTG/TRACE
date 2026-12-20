import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { LangToggle, ThemeToggle } from '../components/Shell';
import { ErrorNote } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';

type Alternate = { specialty: string; specialty_hi: string; name: string; confidence: number };

type ChatReply = {
  query: string;
  language: string;
  emergency: boolean;
  emergency_message: string | null;
  emergency_message_hi: string | null;
  red_flag: { id: string; title: string; matched: string } | null;
  specialty: string | null;
  specialty_hi: string | null;
  confidence: number;
  alternates: Alternate[];
  reason: string;
  reason_hi: string;
  low_confidence: boolean;
  disclaimer: string;
  disclaimer_hi: string;
  suggested_links?: {
    specialty: string;
    hospitals: string;
    estimator: string;
  } | null;
};

type Turn = { id: number; role: 'user' | 'bot'; text?: string; reply?: ChatReply; time: string };

let turnId = 0;

function getTime() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function Icon({ name }: { name: string }) {
  const common = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (name) {
    case 'home':
      return (
        <svg {...common} strokeWidth={1.9}>
          <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
      );
    case 'assistant':
      return (
        <svg {...common} strokeWidth={2.1}>
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      );
    case 'estimator':
      return (
        <svg {...common} strokeWidth={1.9}>
          <rect x="4" y="2" width="16" height="20" rx="2" />
          <line x1="8" y1="6" x2="16" y2="6" />
          <line x1="8" y1="10" x2="16" y2="10" />
          <line x1="8" y1="14" x2="12" y2="14" />
        </svg>
      );
    case 'hospitals':
      return (
        <svg {...common} strokeWidth={1.9}>
          <path d="M12 6v4" />
          <path d="M14 14h-4" />
          <path d="M14 18h-4" />
          <path d="M14 8h-4" />
          <path d="M18 12h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2" />
          <path d="M18 22V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v18" />
        </svg>
      );
    case 'profile':
      return (
        <svg {...common} strokeWidth={1.9}>
          <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      );
    default:
      return null;
  }
}

export default function Assistant() {
  const { lang, t, pick } = useI18n();
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showEmergency, setShowEmergency] = useState(false);
  const threadRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    threadRef.current?.parentElement?.scrollTo({ top: threadRef.current.parentElement.scrollHeight, behavior: 'smooth' });
  }, [turns, busy]);

  async function ask(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setError(null);
    setBusy(true);
    setTurns((prev) => [...prev, { id: ++turnId, role: 'user', text: message, time: getTime() }]);
    setInput('');
    setShowEmergency(false);

    try {
      const reply = await api<ChatReply>('/assistant/chat', { method: 'POST', body: { message, lang, city: 'Indore' } });
      setTurns((prev) => [...prev, { id: ++turnId, role: 'bot', reply, time: getTime() }]);
      if (reply.emergency) {
        setShowEmergency(true);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(input);
  }

  const chips = [
    { key: 'as_chip_knee', value: 'knee' },
    { key: 'as_chip_chest', value: 'chest' },
    { key: 'as_chip_fever', value: 'fever' },
    { key: 'as_chip_back', value: 'back' },
    { key: 'as_chip_headache', value: 'headache' },
    { key: 'as_chip_joint', value: 'joint' },
  ];

  return (
    <div className="assistant-stitch">
      {/* HEADER */}
      <header className="as-header">
        <div className="as-header-inner">
          <div className="as-brand-wrap" style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <Link to="/" className="as-brand">
              <svg className="as-brand-logo" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                <rect x="2" y="2" width="24" height="24" rx="6" stroke="currentColor" strokeWidth="2" />
                <path d="M8 10H20M14 10V20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                <circle cx="19" cy="18" r="2.2" fill="#4D8DFF" />
              </svg>
              <div className="as-brand-text">
                <strong>TRACE</strong>
                <span>{t('as_tagline')}</span>
              </div>
            </Link>
            <span className="as-indicator" aria-hidden="true"></span>
            <span className="as-page-tag">{t('as_page_indicator')}</span>
          </div>

          <nav className="as-nav" aria-label="Primary">
            <NavLink to="/" className={({ isActive }) => (isActive ? 'is-active' : '')}>{t('navHome')}</NavLink>
            <NavLink to="/assistant" className={({ isActive }) => (isActive ? 'is-active' : '')}>{t('navAssistant')}</NavLink>
            <NavLink to="/estimator" className={({ isActive }) => (isActive ? 'is-active' : '')}>{t('navEstimator')}</NavLink>
            <NavLink to="/hospitals" className={({ isActive }) => (isActive ? 'is-active' : '')}>{t('navHospitals')}</NavLink>
            <NavLink to="/profile" className={({ isActive }) => (isActive ? 'is-active' : '')}>{t('navProfile')}</NavLink>
          </nav>

          <div className="as-controls">
            <LangToggle />
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="as-main">
        {/* WELCOME */}
        <section className="as-welcome">
          <h1>{t('as_welcome_heading')}</h1>
          <p>{t('as_welcome_body')}</p>
        </section>

        {/* SUGGESTIONS */}
        <section className="as-suggestions" aria-labelledby="suggestions-title">
          <div className="as-suggestions-head">
            <h2 id="suggestions-title" className="as-suggestions-title">{t('as_suggestions_title')}</h2>
            <button type="button" className="as-emergency-preview" onClick={() => setShowEmergency(true)}>
              {t('as_preview_emergency_btn')}
            </button>
          </div>
          <div className="as-chips" role="group" aria-label="Symptom samples">
            {chips.map((chip) => (
              <button
                key={chip.value}
                type="button"
                className="as-chip"
                onClick={() => ask(t(chip.key))}
                disabled={busy}
              >
                {t(chip.key)}
              </button>
            ))}
          </div>
        </section>

        {/* EMERGENCY BANNER */}
        {showEmergency && (
          <section className="as-emergency-banner" role="alert" aria-live="assertive">
            <div className="as-emergency-head">
              <div className="as-emergency-icon-wrap">
                <svg className="as-emergency-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 9v4" />
                  <path d="M12 17h.01" />
                  <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                </svg>
                <div className="as-emergency-titles">
                  <span className="as-emergency-kicker">{t('as_emergency_kicker')}</span>
                  <h2 className="as-emergency-title">{t('as_emergency_title')}</h2>
                </div>
              </div>
              <button type="button" className="as-emergency-close" aria-label={t('close')} onClick={() => setShowEmergency(false)}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
            <p className="as-emergency-body">{t('as_emergency_body')}</p>
            <div className="as-emergency-btns">
              <a href="tel:108" className="as-emergency-btn-call">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92Z" />
                </svg>
                <span>{t('as_emergency_cta_call')}</span>
              </a>
              <Link to="/hospitals?filter=emergency" className="as-emergency-btn-er">
                {t('as_emergency_cta_er')}
              </Link>
            </div>
          </section>
        )}

        {/* CHAT INTERFACE */}
        <section className="as-chat" aria-label="Health Assistant Conversation">
          <div className="as-chat-thread" ref={threadRef}>
            {turns.length === 0 ? (
              <div className="as-chat-empty">
                <p className="as-chat-empty-title">{t('as_empty_title')}</p>
                <p className="as-chat-empty-body">{t('as_empty_body')}</p>
              </div>
            ) : null}

            {turns.map((turn) => (
              <div key={turn.id} className={turn.role === 'user' ? 'as-bubble-user-wrap' : 'as-bubble-bot-wrap'}>
                {turn.role === 'user' ? (
                  <div className="as-bubble-user">
                    <p>{turn.text}</p>
                  </div>
                ) : (
                  <BotReply reply={turn.reply!} />
                )}
                <span className="as-timestamp">{turn.time}</span>
              </div>
            ))}

            {busy && (
              <div className="as-typing">
                <span className="as-typing-dots">
                  <span className="as-typing-dot"></span>
                  <span className="as-typing-dot"></span>
                  <span className="as-typing-dot"></span>
                </span>
                <span className="as-typing-text">{t('as_typing_label')}</span>
              </div>
            )}
            <ErrorNote message={error} />
          </div>

          {/* DESKTOP INPUT */}
          <div className="as-input-area">
            <form className="as-chat-form" onSubmit={submit}>
              <button type="button" className="as-btn-attach" aria-label="Attach report">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                </svg>
              </button>
              <input
                type="text"
                className="as-chat-input"
                placeholder={t('as_input_placeholder')}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                maxLength={600}
                autoComplete="off"
              />
              <button type="submit" className="as-btn-send" disabled={busy || input.trim().length < 2}>
                <span>{t('send')}</span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m22 2-7 20-4-9-9-4Z" />
                  <path d="M22 2 11 13" />
                </svg>
              </button>
            </form>
          </div>
        </section>
      </main>

      {/* MOBILE COMPOSER */}
      <div className="as-mobile-composer">
        <form className="as-chat-form" onSubmit={submit}>
          <button type="button" className="as-btn-attach" aria-label="Attach report">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
          </button>
          <input
            type="text"
            className="as-chat-input"
            placeholder={t('as_input_placeholder')}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={600}
            autoComplete="off"
          />
          <button type="submit" className="as-btn-send-mob" disabled={busy || input.trim().length < 2}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m22 2-7 20-4-9-9-4Z" />
              <path d="M22 2 11 13" />
            </svg>
          </button>
        </form>
      </div>

      {/* MOBILE DOCK */}
      <nav className="as-dock" aria-label="Mobile Navigation">
        <NavLink to="/" className={({ isActive }) => `as-dock-item ${isActive ? 'is-active' : ''}`}>
          <Icon name="home" />
          <span>{t('navHome')}</span>
        </NavLink>
        <NavLink to="/assistant" className={({ isActive }) => `as-dock-item ${isActive ? 'is-active' : ''}`}>
          <Icon name="assistant" />
          <span>{t('navAssistant')}</span>
        </NavLink>
        <NavLink to="/estimator" className={({ isActive }) => `as-dock-item ${isActive ? 'is-active' : ''}`}>
          <Icon name="estimator" />
          <span>{t('navEstimator')}</span>
        </NavLink>
        <NavLink to="/hospitals" className={({ isActive }) => `as-dock-item ${isActive ? 'is-active' : ''}`}>
          <Icon name="hospitals" />
          <span>{t('navHospitals')}</span>
        </NavLink>
        <NavLink to="/profile" className={({ isActive }) => `as-dock-item ${isActive ? 'is-active' : ''}`}>
          <Icon name="profile" />
          <span>{t('navProfile')}</span>
        </NavLink>
      </nav>
    </div>
  );

  function BotReply({ reply }: { reply: ChatReply }) {
    return (
      <div className="as-bubble-bot">
        <div className="as-bot-header">
          <span className="as-bot-label">{t('as_assistant_label')}</span>
          <span className="as-bot-disclaimer">{t('as_guidance_disclaimer_short')}</span>
        </div>

        <p className="as-bot-explanation">{pick(reply.reason, reply.reason_hi)}</p>

        <div className="as-bot-grid">
          <div className="as-grid-item">
            <span className="as-grid-label">{t('as_label_specialty')}</span>
            <p className="as-grid-value-title">{lang === 'hi' ? reply.specialty_hi : reply.specialty}</p>
          </div>
          <div className="as-grid-item">
            <span className="as-grid-label">{t('as_label_next_step')}</span>
            <p className="as-grid-value-body">
              {reply.emergency
                ? (lang === 'hi' ? reply.emergency_message_hi : reply.emergency_message)
                : (lang === 'hi' ? 'चिकित्सक से परामर्श लें।' : 'Book a consultation with a specialist.')}
            </p>
          </div>
        </div>

        {!reply.emergency && (
          <div className="as-bot-actions">
            <Link to={reply.suggested_links?.estimator || '/estimator'} className="as-btn-action-primary">
              {t('as_btn_explore_costs')}
            </Link>
            <Link to={reply.suggested_links?.hospitals || '/hospitals'} className="as-btn-action-secondary">
              {t('as_btn_find_hospitals')}
            </Link>
          </div>
        )}

        <p className="disclaimer-line" style={{ marginTop: '0', fontSize: '11px', border: '0' }}>
          {pick(reply.disclaimer, reply.disclaimer_hi)}
        </p>
      </div>
    );
  }
}
