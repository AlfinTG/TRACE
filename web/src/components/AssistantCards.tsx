import { Link } from 'react-router-dom';
import {
  INTENT_OPTIONS,
  type ChatReply,
  type EstimateResult,
  type HospitalPreview,
  type IntentType,
  type ReportResult,
} from '../lib/assistantFlow';
import { confidencePercent, formatINR } from '../lib/logic';

export type BotState = 'idle' | 'greeting' | 'listening' | 'thinking' | 'responding' | 'completed';

export function HealthcareBot({
  state = 'idle',
  size = 'lg',
}: {
  state?: BotState;
  size?: 'sm' | 'lg';
}) {
  const px = size === 'lg' ? 84 : 38;
  return (
    <div className={`ga-bot ga-bot--${size} ga-bot--${state}`} aria-hidden="true">
      <span className="ga-bot-halo" />
      <svg width={px} height={px} viewBox="0 0 84 84" fill="none" className="ga-bot-svg">
        <defs>
          <linearGradient id="botBody" x1="16" y1="12" x2="68" y2="74" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#164A68" />
            <stop offset="100%" stopColor="#092436" />
          </linearGradient>
        </defs>
        <circle cx="42" cy="42" r="36" fill="url(#botBody)" stroke="#2B5B78" strokeWidth="1.5" />
        <rect x="21" y="28" width="42" height="26" rx="13" fill="#071B29" stroke="#366E8F" strokeWidth="1.4" />
        <circle cx="33.5" cy="41" r="3.4" fill="#B9F52B" className="ga-bot-eye" />
        <circle cx="50.5" cy="41" r="3.4" fill="#B9F52B" className="ga-bot-eye" />
        <path
          d="M36 47.5C37.8 49.3 46.2 49.3 48 47.5"
          stroke="#8FA6B3"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <rect x="38.5" y="16" width="7" height="7" rx="3.5" fill="#B9F52B" />
        <path d="M42 19.5V28" stroke="#366E8F" strokeWidth="1.6" />
      </svg>
      {state === 'completed' ? <span className="ga-bot-check">✓</span> : null}
    </div>
  );
}

export function WelcomeCard({
  lang,
  disabled,
  onSelectIntent,
}: {
  lang: string;
  disabled: boolean;
  onSelectIntent: (intent: IntentType) => void;
}) {
  return (
    <div className="ga-welcome-hero">
      <div className="ga-stagger ga-stagger-1">
        <HealthcareBot state="greeting" size="lg" />
      </div>

      <h1 className="ga-welcome-heading ga-stagger ga-stagger-2">
        {lang === 'hi' ? 'नमस्ते! TRACE में आपका स्वागत है।' : 'Hello! Welcome to TRACE.'}
      </h1>

      <p className="ga-welcome-intro ga-stagger ga-stagger-3">
        {lang === 'hi'
          ? 'मैं आपकी स्वास्थ्य यात्रा को आसान बनाने में मदद करने के लिए यहाँ हूँ, चाहे कोई स्वास्थ्य समस्या हो, डॉक्टर खोजना हो, खर्च का अनुमान लगाना हो या मेडिकल रिपोर्ट समझनी हो।'
          : "I'm here to help you navigate your healthcare journey. Whether you're experiencing a health concern, looking for a doctor, exploring treatment costs, or trying to understand a medical report."}
      </p>

      <p className="ga-welcome-question ga-stagger ga-stagger-4">
        {lang === 'hi' ? 'आज मैं आपकी क्या मदद कर सकता हूँ?' : 'How can I help you today?'}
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
}: {
  reply: ChatReply;
  hospitals?: HospitalPreview[];
  city: string;
  lang: string;
  t: (k: string) => string;
  pick: (a?: string | null, b?: string | null) => string;
  onEstimateForSpecialty?: () => void;
}) {
  if (reply.emergency) {
    return (
      <div className="bubble bubble-bot bubble-emergency" role="alert">
        <p className="emergency-flag">{t('emergencyCardTitle')}</p>
        <h2 className="emergency-title">{lang === 'hi' ? reply.red_flag?.title_hi || reply.red_flag?.title : reply.red_flag?.title}</h2>
        <p className="emergency-text">{pick(reply.emergency_message, reply.emergency_message_hi)}</p>
        <p className="emergency-note">{t('emergencyCallNote')}</p>
        {reply.red_flags && reply.red_flags.length > 0 ? (
          <ul className="red-flag-list">
            {reply.red_flags.map((flag) => (
              <li key={flag.id}>{lang === 'hi' ? flag.title_hi || flag.title : flag.title}</li>
            ))}
          </ul>
        ) : null}
        <p className="sources-line">{pick('Sources:', 'स्रोत:')} {(reply.sources && reply.sources.length ? reply.sources.join(', ') : pick('none named', 'कोई नामित नहीं'))}</p>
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
      </div>
      <p className="sources-line">{pick('Sources:', 'स्रोत:')} {(reply.sources && reply.sources.length ? reply.sources.join(', ') : pick('none named', 'कोई नामित नहीं'))}</p>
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
      ) : (
        <p className="hint">{t('noHospitals')}</p>
      )}
      <div className="reply-actions" style={{ marginTop: 14 }}>
        <Link className="btn btn-primary btn-small" to={`/hospitals${qs}`}>
          {t('findHospitals')}
        </Link>
        <Link className="btn btn-ghost btn-small" to={`/compare?city=${city}`}>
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
        <Link className="btn btn-ghost btn-small" to={`/hospitals?city=${estimate.city}`}>
          {t('findHospitals')}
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
