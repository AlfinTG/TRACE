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
  const [listening, setListening] = useState(false);
  const [levels, setLevels] = useState<number[]>([0.25, 0.45, 0.7, 0.5, 0.85, 0.6, 0.35, 0.55, 0.3]);
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const baseInputRef = useRef('');
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns, busy]);

  function stopAudioMeter() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
  }

  async function startAudioMeter() {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 32;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        const next = Array.from({ length: 9 }, (_, i) => {
          const val = data[i % data.length] || 0;
          return Math.max(0.18, Math.min(1, val / 170));
        });
        setLevels(next);
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Fallback to CSS keyframe fluctuation if mic meter is unavailable
    }
  }

  useEffect(() => {
    return () => {
      stopAudioMeter();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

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

  function toggleVoice() {
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        setListening(false);
      }
      return;
    }

    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setError(
        lang === 'hi'
          ? 'इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है। कृपया Chrome या Edge का उपयोग करें।'
          : 'Voice input is not supported in this browser. Please try Chrome or Edge.'
      );
      return;
    }

    const rec = new SR();
    rec.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    baseInputRef.current = input.trim();
    recognitionRef.current = rec;
    setListening(true);
    setError(null);
    void startAudioMeter();

    rec.onresult = (event: any) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0]?.transcript || '';
      }
      const clean = transcript.trim();
      if (clean) {
        setInput(baseInputRef.current ? `${baseInputRef.current} ${clean}` : clean);
      }
    };

    rec.onerror = (event: any) => {
      const code = event?.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setError(
          lang === 'hi'
            ? 'माइक्रोफ़ोन की अनुमति नहीं मिली। कृपया ब्राउज़र सेटिंग में माइक चालू करें।'
            : 'Microphone access was denied. Please allow microphone permission in your browser.'
        );
      } else if (code === 'no-speech') {
        setError(
          lang === 'hi'
            ? 'कोई आवाज़ सुनाई नहीं दी। कृपया फिर से बोलें।'
            : 'No speech detected. Please try speaking again.'
        );
      } else if (code && code !== 'aborted') {
        setError(
          lang === 'hi'
            ? 'वॉइस इनपुट में समस्या आई। कृपया टाइप करें या दोबारा कोशिश करें।'
            : 'Voice input could not start. Please try again or type your symptom.'
        );
      }
      setListening(false);
      recognitionRef.current = null;
      stopAudioMeter();
    };

    rec.onend = () => {
      setListening(false);
      recognitionRef.current = null;
      stopAudioMeter();
    };

    try {
      rec.start();
    } catch {
      setListening(false);
      recognitionRef.current = null;
      stopAudioMeter();
      setError(
        lang === 'hi'
          ? 'माइक्रोफ़ोन शुरू नहीं हो सका। कृपया दोबारा कोशिश करें।'
          : 'Could not start microphone. Please try again.'
      );
    }
  }

  const chips = [t('chipKnee'), t('chipRash'), t('chipFeverHi'), t('chipChest')];

  return (
    <div className="page assistant-page">
      <PageHead title={t('assistantTitle')} body={t('assistantIntro')} />

      <div className="chat">
        {turns.length > 0 ? (
          <div className="chat-log" ref={logRef} aria-live="polite">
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
        ) : null}

        <ErrorNote message={error} />

        <form className="chat-form" onSubmit={submit}>
          <label className="sr-only" htmlFor="chat-input">
            {t('assistantPlaceholder')}
          </label>
          {listening ? (
            <div className="chat-voice-bar" role="status" aria-live="polite">
              <div className="chat-wave" aria-hidden="true">
                {levels.map((lv, idx) => (
                  <span
                    key={idx}
                    className="chat-wave-bar"
                    style={{ height: `${Math.round(8 + lv * 22)}px`, animationDelay: `${idx * 70}ms` }}
                  />
                ))}
              </div>
              <span className="chat-voice-text">
                {input.trim() ? input : lang === 'hi' ? 'सुन रहा हूँ... बोलिए' : 'Listening... speak your symptom'}
              </span>
            </div>
          ) : (
            <input
              id="chat-input"
              className="input chat-input"
              placeholder={t('assistantPlaceholder')}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={600}
              autoComplete="off"
            />
          )}
          <button
            type="button"
            className={`chat-mic-btn ${listening ? 'is-listening' : ''}`}
            onClick={toggleVoice}
            aria-pressed={listening}
            aria-label={listening ? 'Stop listening' : 'Voice input'}
            title={listening ? 'Stop listening' : 'Voice input'}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
          </button>
          <button type="submit" className="btn btn-primary chat-send-btn" disabled={busy || input.trim().length < 2}>
            {t('send')}
          </button>
        </form>

        <p className="chat-helper-hint">
          {lang === 'hi'
            ? 'बेहतर मिलान के लिए यह भी लिखें कि तकलीफ़ कब से है और आपकी उम्र क्या है।'
            : 'Add how long it has lasted and your age for a better match.'}
        </p>

        <div className="chat-try-block">
          <p className="chat-try-title">{t('tryAsking')}</p>
          <div className="chips">
            {chips.map((chip) => (
              <button type="button" key={chip} className="chip" onClick={() => ask(chip)} disabled={busy}>
                {chip}
              </button>
            ))}
          </div>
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
