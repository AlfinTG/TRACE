import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { PageHead } from '../components/Shell';
import { ErrorNote } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { confidencePercent } from '../lib/logic';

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
};

type Turn = { id: number; role: 'user' | 'bot'; text?: string; reply?: ChatReply };

let turnId = 0;

export default function Assistant() {
  const { t, lang, pick } = useI18n();
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns, busy]);

  const specialtyLabel = (key: string, hi: string | null, name?: string) => (lang === 'hi' ? hi || name || key : name || key);

  async function ask(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setError(null);
    setBusy(true);
    setTurns((prev) => [...prev, { id: ++turnId, role: 'user', text: message }]);
    setInput('');
    try {
      const reply = await api<ChatReply>('/assistant/chat', { method: 'POST', body: { message, lang, city: 'Indore' } });
      setTurns((prev) => [...prev, { id: ++turnId, role: 'bot', reply }]);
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

  const chips = [t('chipKnee'), t('chipRash'), t('chipFeverHi'), t('chipChest')];

  return (
    <div className="page assistant-page">
      <PageHead title={t('assistantTitle')} body={t('assistantIntro')} />

      <div className="chat">
        <div className="chat-log" ref={logRef} aria-live="polite">
          {turns.length === 0 ? (
            <div className="chat-empty">
              <p className="chat-empty-title">{t('tryAsking')}</p>
              <div className="chips">
                {chips.map((chip) => (
                  <button type="button" key={chip} className="chip" onClick={() => ask(chip)}>
                    {chip}
                  </button>
                ))}
              </div>
              <p className="hint">{t('assistantEmergencyFirst')}</p>
            </div>
          ) : null}

          {turns.map((turn) =>
            turn.role === 'user' ? (
              <div className="bubble bubble-user" key={turn.id}>
                <span className="bubble-label">{t('youSaid')}</span>
                <p>{turn.text}</p>
              </div>
            ) : (
              <BotReply key={turn.id} reply={turn.reply as ChatReply} />
            )
          )}
          {busy ? (
            <div className="bubble bubble-bot bubble-wait" role="status">
              <span className="loading-mark" aria-hidden="true" />
              {t('loading')}
            </div>
          ) : null}
        </div>

        <ErrorNote message={error} />

        <form className="chat-form" onSubmit={submit}>
          <label className="sr-only" htmlFor="chat-input">
            {t('assistantPlaceholder')}
          </label>
          <input
            id="chat-input"
            className="input chat-input"
            placeholder={t('assistantPlaceholder')}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={600}
            autoComplete="off"
          />
          <button type="submit" className="btn btn-primary" disabled={busy || input.trim().length < 2}>
            {t('send')}
          </button>
        </form>
        <div className="chips chips-quick">
          {chips.map((chip) => (
            <button type="button" key={chip} className="chip chip-small" onClick={() => ask(chip)} disabled={busy}>
              {chip}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  function BotReply({ reply }: { reply: ChatReply }) {
    if (reply.emergency) {
      return (
        <div className="bubble bubble-bot bubble-emergency" role="alert">
          <p className="emergency-flag">{t('emergencyCardTitle')}</p>
          <h2 className="emergency-title">{reply.red_flag?.title}</h2>
          <p className="emergency-text">{pick(reply.emergency_message, reply.emergency_message_hi)}</p>
          <p className="emergency-note">{t('emergencyCallNote')}</p>
          <div className="emergency-actions">
            <a className="btn btn-primary" href="tel:108">
              {t('call108')}
            </a>
            <a className="btn btn-ghost" href="tel:112">
              {t('call112')}
            </a>
            <a className="btn btn-ghost" href="tel:14416">
              {t('callTeleManas')}
            </a>
          </div>
          <p className="disclaimer-line">{pick(reply.disclaimer, reply.disclaimer_hi)}</p>
        </div>
      );
    }

    const top = reply.alternates ? confidencePercent(reply.confidence) : 0;
    return (
      <div className="bubble bubble-bot">
        <p className="bubble-label">{t('suggestedSpecialty')}</p>
        <div className="reply-top">
          <h2 className="reply-specialty">{lang === 'hi' ? reply.specialty_hi : specialtyLabel(reply.specialty || '', null)}</h2>
          <span className="reply-confidence">
            {top}% {t('confidence')}
          </span>
        </div>
        <div className="meter" aria-hidden="true">
          <i style={{ width: `${top}%` }} />
        </div>
        <p className="reply-reason">
          <strong>{t('reasonLabel')}: </strong>
          {pick(reply.reason, reply.reason_hi)}
        </p>
        {reply.low_confidence ? <p className="reply-low">{t('lowConfidenceNote')}</p> : null}

        {reply.alternates?.length ? (
          <div className="reply-alts">
            <p className="bubble-label">{t('alternates')}</p>
            {reply.alternates.map((alt) => (
              <div className="alt-row" key={alt.specialty}>
                <span>{lang === 'hi' ? alt.specialty_hi : alt.name}</span>
                <span>{confidencePercent(alt.confidence)}%</span>
              </div>
            ))}
          </div>
        ) : null}

        <div className="reply-actions">
          <Link className="btn btn-ghost btn-small" to={`/hospitals?specialty=${reply.specialty}&city=Indore`}>
            {t('findHospitals')}
          </Link>
          <Link className="btn btn-ghost btn-small" to="/estimator">
            {t('estimateCost')}
          </Link>
        </div>
        <p className="disclaimer-line">{pick(reply.disclaimer, reply.disclaimer_hi)}</p>
      </div>
    );
  }
}
