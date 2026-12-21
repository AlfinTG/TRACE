import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import {
  INTENT_OPTIONS,
  type ChatReply,
  type EstimateResult,
  type HospitalPreview,
  type IntentType,
  type ReportResult,
} from '../lib/assistantFlow';
import { confidencePercent, formatINR } from '../lib/logic';

export type BotState =
  | 'idle'
  | 'greeting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'responding'
  | 'error'
  | 'completed';

export function HealthcareBot({
  state = 'idle',
  size = 'lg',
  mouthOpen = 0,
}: {
  state?: BotState;
  size?: 'sm' | 'lg';
  mouthOpen?: number;
}) {
  const px = size === 'lg' ? 112 : 42;
  const clampedMouth = Math.max(0, Math.min(1, mouthOpen));
  const isSpeaking = state === 'speaking';
  const isListening = state === 'listening';
  const isThinking = state === 'thinking';
  const isError = state === 'error';

  return (
    <div className={`ga-bot ga-bot--${size} ga-bot--${state}`} aria-hidden="true">
      <span className="ga-bot-halo" />
      <svg width={px} height={px} viewBox="0 0 120 120" fill="none" className="ga-bot-svg">
        <defs>
          <radialGradient id="botBadgeBg" cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#E6F0EA" />
            <stop offset="100%" stopColor="#9EC1B4" />
          </radialGradient>
        </defs>

        {/* Circular badge */}
        <circle cx="60" cy="64" r="44" fill="url(#botBadgeBg)" stroke="#D5E4DC" strokeWidth="2.5" />

        {/* Doctor coat & stethoscope */}
        <path
          d="M27 98C30 83 41 77 60 77C79 77 90 83 93 98C85 104 73 108 60 108C47 108 35 104 27 98Z"
          fill="#FFFFFF"
        />
        <path d="M47 78L60 95L73 78" fill="#5D8A7B" />
        <path d="M47 78L53 91L60 85L67 91L73 78" fill="#F1F6F1" />
        {/* Stethoscope */}
        <path d="M44 78C40 85 40 93 43 97" stroke="#153D35" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M76 78C80 84 80 90 78 94" stroke="#153D35" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="78" cy="96" r="4" fill="#F1F6F1" stroke="#153D35" strokeWidth="2.2" />
        {/* Coral medical cross on coat */}
        <path d="M68 94H74M71 91V97" stroke="#F47763" strokeWidth="2.6" strokeLinecap="round" />

        {/* Antenna */}
        <path d="M60 22V32" stroke="#153D35" strokeWidth="2.6" strokeLinecap="round" />
        <circle
          cx="60"
          cy="18"
          r={isListening ? 6.5 : 5.5}
          fill={isError ? '#E05A47' : '#F47763'}
        />

        {/* Ear cups */}
        <rect x="21" y="47" width="8" height="16" rx="4" fill="#FFFFFF" />
        <rect x="91" y="47" width="8" height="16" rx="4" fill="#FFFFFF" />

        {/* Head & visor */}
        <rect x="27" y="31" width="66" height="47" rx="22" fill="#FFFFFF" />
        <rect x="34" y="38" width="52" height="33" rx="15" fill="#153D35" />

        {/* Eyes by state */}
        {isListening ? (
          <g>
            <circle cx="47.5" cy="51" r="3.4" fill="#FFFFFF" />
            <circle cx="72.5" cy="51" r="3.4" fill="#FFFFFF" />
          </g>
        ) : isThinking ? (
          <g>
            <circle cx="48" cy="51" r="2.2" fill="#D5E4DC" />
            <circle cx="60" cy="51" r="2.2" fill="#FFFFFF" />
            <circle cx="72" cy="51" r="2.2" fill="#F47763" />
          </g>
        ) : isError ? (
          <g>
            <path d="M43 53L51 49" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
            <path d="M77 53L69 49" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
          </g>
        ) : (
          <g className="ga-bot-eyes">
            <path d="M43 52C44.5 48.5 50 48.5 51.5 52" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" />
            <path d="M68.5 52C70 48.5 75.5 48.5 77 52" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" />
          </g>
        )}

        {/* Mouth: speech-synced oval when speaking, gentle reassuring curve on error, friendly smile otherwise */}
        {isSpeaking ? (
          <ellipse
            cx="60"
            cy="61"
            rx={4.5 + clampedMouth * 1.5}
            ry={1.6 + clampedMouth * 4.2}
            fill="#FFFFFF"
            style={{ transition: 'ry 75ms ease-out, rx 75ms ease-out' }}
          />
        ) : isError ? (
          <path d="M55 62C57 59.5 63 59.5 65 62" stroke="#F47763" strokeWidth="2.5" strokeLinecap="round" />
        ) : (
          <path d="M55 59C57 62 63 62 65 59" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
        )}

        {/* Floating speech bubble with coral cross */}
        <path
          d="M84 28C84 24.686 86.686 22 90 22H106C109.314 22 112 24.686 112 28V39C112 42.314 109.314 45 106 45H95L90 49V45C86.686 45 84 42.314 84 39V28Z"
          fill="#FFFFFF"
          stroke="#D5E4DC"
          strokeWidth="1.2"
        />
        <path d="M93.5 33.5H102.5M98 29V38" stroke="#F47763" strokeWidth="3.2" strokeLinecap="round" />
      </svg>
      {state === 'completed' ? <span className="ga-bot-check">✓</span> : null}
      {state === 'error' ? <span className="ga-bot-err">!</span> : null}
    </div>
  );
}

export function WelcomeCard({
  lang,
  disabled,
  onSelectIntent,
  botState = 'greeting',
  mouthOpen = 0,
  welcomeText,
  autoplayBlocked = false,
  onEnableSound,
  onSkipWelcome,
}: {
  lang: string;
  disabled: boolean;
  onSelectIntent: (intent: IntentType) => void;
  botState?: BotState;
  mouthOpen?: number;
  welcomeText?: string | null;
  autoplayBlocked?: boolean;
  onEnableSound?: () => void;
  onSkipWelcome?: () => void;
}) {
  return (
    <div className="ga-welcome-hero">
      <div className="ga-mascot-stage ga-stagger ga-stagger-1">
        <HealthcareBot state={botState} size="lg" mouthOpen={mouthOpen} />
        {welcomeText ? (
          <div className="ga-head-bubble" role="status" aria-live="polite">
            <p>{welcomeText}</p>
          </div>
        ) : null}
      </div>

      <h1 className="ga-welcome-heading ga-stagger ga-stagger-2">
        {lang === 'hi' ? 'नमस्ते! मैं TRACE हूँ।' : "Hello! I'm TRACE."}
      </h1>

      <p className="ga-welcome-intro ga-stagger ga-stagger-3">
        {lang === 'hi'
          ? 'आपका स्वास्थ्य साथी। मुझे बताएं क्या हो रहा है, और मैं अगला सही कदम तय करने में मदद करूँगा।'
          : "Your healthcare companion. Tell me what's happening, and I'll help you figure out the next step."}
      </p>

      <div className="ga-clouds-wrap" style={{ marginBottom: '10px' }}>
        {[
          { en: 'Need help finding a hospital?', hi: 'अस्पताल खोजने में मदद चाहिए?', intent: 'hospitals' as IntentType },
          { en: 'Want to understand your medical report?', hi: 'अपनी मेडिकल रिपोर्ट समझनी है?', intent: 'report' as IntentType },
          { en: 'Looking for treatment costs?', hi: 'इलाज का खर्च जानना चाहते हैं?', intent: 'cost' as IntentType },
          { en: 'Not sure where to start? I can help.', hi: 'कहाँ से शुरू करें समझ नहीं आ रहा?', intent: 'health' as IntentType },
        ].map((cloud, idx) => (
          <button
            key={cloud.en}
            type="button"
            className="ga-cloud"
            style={{ animationDelay: `${260 + idx * 75}ms, ${idx * 350}ms` }}
            disabled={disabled}
            onClick={() => onSelectIntent(cloud.intent)}
          >
            {lang === 'hi' ? cloud.hi : cloud.en}
          </button>
        ))}
      </div>

      <p className="ga-welcome-question ga-stagger ga-stagger-4">
        {lang === 'hi' ? 'या नीचे से एक विकल्प चुनें:' : 'Or choose a guided option below:'}
      </p>

      <div className="ga-intent-grid">
        {INTENT_OPTIONS.map((opt, idx) => (
          <button
            key={opt.id}
            type="button"
            className="ga-intent-btn ga-stagger-opt"
            style={{ animationDelay: `${380 + idx * 65}ms` }}
            onClick={() => onSelectIntent(opt.id)}
            disabled={disabled}
          >
            <span className="ga-intent-num">0{idx + 1}</span>
            <span className="ga-intent-copy">
              <strong>{lang === 'hi' ? opt.labelHi : opt.label}</strong>
              <small>{lang === 'hi' ? opt.descHi : opt.desc}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function TriageResultCard({
  reply,
  hospitals,
  city,
  lang,
  t,
  pick,
  onEstimateForSpecialty,
  onNegativeFeedback,
}: {
  reply: ChatReply;
  hospitals?: HospitalPreview[];
  city: string;
  lang: string;
  t: (k: string) => string;
  pick: (a?: string | null, b?: string | null) => string;
  onEstimateForSpecialty?: () => void;
  onNegativeFeedback?: () => void;
}) {
  if (reply.emergency) {
    return (
      <div className="bubble bubble-bot bubble-emergency" role="alert">
        <p className="emergency-flag">{t('emergencyCardTitle')}</p>
        <h2 className="emergency-title">{lang === 'hi' ? reply.red_flag?.title_hi || reply.red_flag?.title : reply.red_flag?.title}</h2>
        <p className="emergency-text">{pick(reply.emergency_message, reply.emergency_message_hi)}</p>
        <p className="emergency-note">{t('emergencyCallNote')}</p>
        {reply.nearby_emergency_facilities?.length ? (
          <div className="ga-mini-list" style={{ marginBottom: 14 }}>
            {reply.nearby_emergency_facilities.map((h) => (
              <Link key={h.id} to={`/hospitals/${h.id}`} className="ga-mini-item">
                <div>
                  <strong>{h.name}</strong>
                  <small>{h.area}, {h.city} • {t(`type_${h.type}`)}</small>
                </div>
              </Link>
            ))}
          </div>
        ) : null}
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
  const specialtyTitle = lang === 'hi' ? reply.specialty_hi : reply.specialty?.replace(/_/g, ' ');

  return (
    <div className="bubble bubble-bot">
      <p className="bubble-label">{t('suggestedSpecialty')}</p>
      <div className="reply-top">
        <h2 className="reply-specialty" style={{ textTransform: 'capitalize' }}>
          {specialtyTitle}
        </h2>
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
      {reply.source_citation ? (
        <p className="hint" style={{ margin: '8px 0 0' }}>
          {lang === 'hi' ? 'संदर्भ नमूना मूल्य' : 'Sample reference'}:{' '}
          <strong>{reply.source_citation.treatment_name}</strong>{' '}
          {reply.source_citation.sample_price ? `(${formatINR(reply.source_citation.sample_price)})` : ''}{' '}
          • {reply.source_citation.hospital_name} — {reply.source_citation.basis} (
          {reply.source_citation.is_verified_quote
            ? lang === 'hi'
              ? 'सत्यापित'
              : 'Verified'
            : lang === 'hi'
              ? 'असत्यापित नमूना अनुमान'
              : 'Sample estimate, not a verified quote'}
          )
        </p>
      ) : null}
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

      {hospitals && hospitals.length > 0 ? (
        <div className="ga-mini-hospitals">
          <p className="bubble-label">
            {lang === 'hi' ? `${city} में उपलब्ध अस्पताल` : `Matching hospitals in ${city}`}
          </p>
          <div className="ga-mini-list">
            {hospitals.slice(0, 3).map((h) => (
              <Link key={h.id} to={`/hospitals/${h.id}`} className="ga-mini-item">
                <div>
                  <strong>{h.name}</strong>
                  <small>
                    {h.area} • {t(`type_${h.type}`)} • {t(`band_${h.price_band}`)}
                  </small>
                </div>
                {h.emergency ? <span className="badge badge-lime">{t('sv_emergency')}</span> : null}
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      <div className="reply-actions">
        <Link className="btn btn-primary btn-small" to={`/hospitals?specialty=${reply.specialty}&city=${city}`}>
          {t('findHospitals')}
        </Link>
        <Link className="btn btn-ghost btn-small" to={`/compare?city=${city}`}>
          {t('navCompare')}
        </Link>
        {onEstimateForSpecialty ? (
          <button type="button" className="btn btn-ghost btn-small" onClick={onEstimateForSpecialty}>
            {t('estimateCost')}
          </button>
        ) : (
          <Link className="btn btn-ghost btn-small" to={`/estimator?city=${city.toLowerCase()}`}>
            {t('estimateCost')}
          </Link>
        )}
        <Link className="btn btn-ghost btn-small" to={`/plans?city=${city.toLowerCase()}`}>
          {lang === 'hi' ? 'केयर प्लान बनाएँ' : 'Build Care Plan'}
        </Link>
        <Link
          className="btn btn-ghost btn-small"
          to={`/journeys?condition=${encodeURIComponent(reply.specialty || '')}&title=${encodeURIComponent(
            reply.specialty ? `${reply.specialty.replace(/_/g, ' ')} care journey` : 'Treatment journey'
          )}${hospitals && hospitals[0] ? `&hospital_id=${hospitals[0].id}` : ''}`}
        >
          {lang === 'hi' ? 'उपचार यात्रा शुरू करें' : 'Start Journey'}
        </Link>
      </div>
      <FeedbackWidget query={reply.query} logId={reply.log_id} lang={lang} onNegativeFeedback={onNegativeFeedback} />
      <p className="disclaimer-line">{pick(reply.disclaimer, reply.disclaimer_hi)}</p>
    </div>
  );
}

export function HospitalListCard({
  items,
  city,
  specialty,
  lang,
  t,
}: {
  items: HospitalPreview[];
  city: string;
  specialty: string;
  lang: string;
  t: (k: string) => string;
}) {
  const qs = `?city=${city}${specialty ? `&specialty=${specialty}` : ''}`;
  return (
    <div className="bubble bubble-bot">
      <p className="bubble-label">
        {lang === 'hi' ? `${city} में अस्पताल (${items.length})` : `Hospitals in ${city} (${items.length} found)`}
      </p>
      {items.length ? (
        <div className="ga-mini-list">
          {items.slice(0, 4).map((h) => (
            <Link key={h.id} to={`/hospitals/${h.id}${qs}`} className="ga-mini-item">
              <div>
                <strong>{h.name}</strong>
                <small>
                  {h.area} • {t(`type_${h.type}`)} • {t(`band_${h.price_band}`)}
                </small>
              </div>
              {h.emergency ? <span className="badge badge-lime">{t('sv_emergency')}</span> : null}
            </Link>
          ))}
        </div>
      ) : (
        <p className="hint">{t('noHospitals')}</p>
      )}
      <div className="reply-actions" style={{ marginTop: 14 }}>
        <Link className="btn btn-primary btn-small" to={`/hospitals${qs}`}>
          {t('findHospitals')}
        </Link>
        <Link className="btn btn-ghost btn-small" to={`/compare?city=${encodeURIComponent(city.toLowerCase())}${specialty ? `&specialty=${encodeURIComponent(specialty)}` : ''}`}>
          {t('navCompare')}
        </Link>
      </div>
    </div>
  );
}

export function CostResultCard({
  estimate,
  lang,
  t,
  pick,
}: {
  estimate: EstimateResult;
  lang: string;
  t: (k: string) => string;
  pick: (a?: string | null, b?: string | null) => string;
}) {
  return (
    <div className="bubble bubble-bot">
      <p className="bubble-label">{t('navEstimator')}</p>
      <div className="reply-top">
        <h2 className="reply-specialty">{pick(estimate.treatment_name, estimate.treatment_name_hi)}</h2>
        <span className="reply-confidence">{formatINR(estimate.mid)}</span>
      </div>
      <p className="reply-reason">
        {estimate.city} • {pick(estimate.hospital_type, estimate.hospital_type_hi)} •{' '}
        {lang === 'hi' ? 'अनुमानित दायरा' : 'Estimated range'}:{' '}
        <strong>
          {formatINR(estimate.low)} – {formatINR(estimate.high)}
        </strong>
      </p>
      <div className="reply-actions">
        <Link
          className="btn btn-primary btn-small"
          to={`/estimator?treatment=${estimate.treatment_id}&city=${estimate.city.toLowerCase()}&hospital_type=${estimate.hospital_type}`}
        >
          {lang === 'hi' ? 'पूरा विवरण देखें' : 'View full breakdown'}
        </Link>
        <Link
          className="btn btn-ghost btn-small"
          to={`/hospitals?city=${encodeURIComponent(estimate.city)}&treatment=${encodeURIComponent(estimate.treatment_id)}&hospital_type=${encodeURIComponent(estimate.hospital_type)}`}
        >
          {t('findHospitals')}
        </Link>
        <Link
          className="btn btn-ghost btn-small"
          to={`/journeys?treatment=${encodeURIComponent(estimate.treatment_id)}&title=${encodeURIComponent(
            `${estimate.treatment_name} (${estimate.city})`
          )}`}
        >
          {lang === 'hi' ? 'उपचार यात्रा शुरू करें' : 'Start Journey'}
        </Link>
      </div>
      <p className="disclaimer-line">{pick(estimate.disclaimer, estimate.disclaimer_hi)}</p>
    </div>
  );
}

export function ReportResultCard({
  report,
  lang,
  t,
  pick,
}: {
  report: ReportResult;
  lang: string;
  t: (k: string) => string;
  pick: (a?: string | null, b?: string | null) => string;
}) {
  return (
    <div className="bubble bubble-bot">
      <p className="bubble-label">{t('navReports')}</p>
      <p className="report-count" style={{ margin: '4px 0 8px' }}>
        <strong>{report.total_count}</strong> {t('valuesFound')}, <strong>{report.abnormal_count}</strong> {t('outsideRange')}
        {report.critical_count ? ` (${report.critical_count} urgent)` : ''}
      </p>
      <p className="reply-reason">{pick(report.summary, report.summary_hi)}</p>
      <div className="reply-actions">
        <Link className="btn btn-primary btn-small" to="/reports">
          {lang === 'hi' ? 'पूरा रिपोर्ट रीडर खोलें' : 'Open full Report Reader'}
        </Link>
      </div>
      <p className="disclaimer-line">{pick(report.disclaimer, report.disclaimer_hi)}</p>
    </div>
  );
}

function FeedbackWidget({ query, logId, lang, onNegativeFeedback }: { query: string; logId?: number; lang: string; onNegativeFeedback?: () => void }) {
  const [vote, setVote] = useState<'up' | 'down' | null>(null);
  const [comment, setComment] = useState('');
  const [showComment, setShowComment] = useState(false);
  const [sent, setSent] = useState(false);
  const [authPrompt, setAuthPrompt] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submitFeedback(selectedVote: 'up' | 'down', withComment = false) {
    setVote(selectedVote);
    setErr(null);
    setAuthPrompt(false);
    try {
      await api('/assistant/feedback', {
        method: 'POST',
        body: {
          triage_log_id: logId,
          question: query,
          vote: selectedVote,
          comment: withComment ? comment.trim() : '',
          model_version: 'triage_v2',
        },
      });
      setSent(true);
      if (withComment || selectedVote === 'up') setShowComment(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setAuthPrompt(true);
      } else {
        setErr(e instanceof ApiError ? e.message : 'Could not save feedback.');
      }
    }
  }

  return (
    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span className="hint" style={{ margin: 0, fontSize: '0.82rem' }}>
          {lang === 'hi' ? 'क्या यह मददगार था?' : 'Was this helpful?'}
        </span>
        <button
          type="button"
          className={`btn btn-small ${vote === 'up' ? 'btn-primary' : 'btn-ghost'}`}
          aria-pressed={vote === 'up'}
          onClick={() => void submitFeedback('up')}
        >
          👍 {lang === 'hi' ? 'हाँ' : 'Yes'}
        </button>
        <button
          type="button"
          className={`btn btn-small ${vote === 'down' ? 'btn-primary' : 'btn-ghost'}`}
          aria-pressed={vote === 'down'}
          onClick={() => {
            setVote('down');
            setShowComment(true);
            void submitFeedback('down');
            onNegativeFeedback?.();
          }}
        >
          👎 {lang === 'hi' ? 'नहीं' : 'No'}
        </button>
        {sent ? (
          <span className="hint" style={{ margin: 0, fontSize: '0.82rem' }}>
            {lang === 'hi' ? 'प्रतिक्रिया सहेजी गई।' : 'Feedback saved.'}
          </span>
        ) : null}
      </div>
      {showComment ? (
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input
            className="input"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={lang === 'hi' ? 'वैकल्पिक टिप्पणी...' : 'Optional comment...'}
            aria-label={lang === 'hi' ? 'वैकल्पिक टिप्पणी' : 'Optional comment'}
          />
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={() => void submitFeedback(vote || 'down', true)}
          >
            {lang === 'hi' ? 'भेजें' : 'Send'}
          </button>
        </div>
      ) : null}
      {authPrompt ? (
        <p className="hint" style={{ marginTop: 6 }}>
          {lang === 'hi' ? 'प्रतिक्रिया सहेजने के लिए कृपया साइन इन करें।' : 'Please sign in to save feedback.'}{' '}
          <Link to="/login?next=/assistant">{lang === 'hi' ? 'साइन इन' : 'Sign in'}</Link>
        </p>
      ) : null}
      {err ? <p className="error-note" style={{ marginTop: 6 }}>{err}</p> : null}
    </div>
  );
}
