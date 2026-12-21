import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHead } from '../components/Shell';
import { CountUp, ErrorNote, Field } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { allowedRoomClasses, formatINR, resolveRoomClass } from '../lib/logic';
import { useHealthcareContext } from '../state';

type Treatment = { id: string; name: string; name_hi: string; category: string; specialty?: string; icu_allowed: boolean; anchor_short: string };
type EstimateItem = { key: string; label: string; label_hi: string; mid: number; low: number; high: number; source: string; share_percent: number };
type Estimate = {
  treatment_id: string;
  treatment_name: string;
  treatment_name_hi: string;
  city: string;
  hospital_type: string;
  hospital_type_hi: string;
  room_class: string;
  room_class_hi: string;
  room_class_coerced: boolean;
  room_note: string | null;
  mid: number;
  low: number;
  high: number;
  confidence: 'high' | 'medium' | 'low';
  confidence_note: string;
  confidence_note_hi: string;
  items: EstimateItem[];
  anchor_short: string;
  anchor_detail: string;
  extra_costs: { en: string; hi: string }[];
  disclaimer: string;
  disclaimer_hi: string;
  nights: number;
};

const FALLBACK_TREATMENTS: Treatment[] = [
  { id: 'knee_replacement', name: 'Knee replacement', name_hi: 'घुटने का प्रत्यारोपण', category: 'surgery', icu_allowed: true, anchor_short: '' },
];

export default function Estimator() {
  const { t, lang, pick } = useI18n();
  const { healthcareContext, updateHealthcareContext } = useHealthcareContext();
  const [params] = useSearchParams();
  const activeSpecialty = params.get('specialty') || (!params.get('treatment') ? healthcareContext.specialty : '') || '';
  const urlTreatment = params.get('treatment') || healthcareContext.treatment || '';
  const [treatments, setTreatments] = useState<Treatment[]>(FALLBACK_TREATMENTS);
  const [treatmentId, setTreatmentId] = useState(urlTreatment || '');
  const [city, setCity] = useState((params.get('city') || healthcareContext.city || 'indore').toLowerCase());
  const [hospitalType, setHospitalType] = useState(params.get('hospital_type') || 'private');
  const [roomClass, setRoomClass] = useState(params.get('room_class') || 'semi_private');
  const [coverageMode, setCoverageMode] = useState<'self_pay' | 'insurance' | 'scheme'>('self_pay');
  const [coveragePct, setCoveragePct] = useState<number>(0);
  const [result, setResult] = useState<Estimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const specialtyMatches = useMemo(() => {
    if (!activeSpecialty) return [];
    return treatments.filter((tr) => tr.specialty === activeSpecialty);
  }, [treatments, activeSpecialty]);

  const otherTreatments = useMemo(() => {
    if (!activeSpecialty || specialtyMatches.length === 0) return treatments;
    const ids = new Set(specialtyMatches.map((m) => m.id));
    return treatments.filter((tr) => !ids.has(tr.id));
  }, [treatments, activeSpecialty, specialtyMatches]);

  useEffect(() => {
    api<{ treatments: Treatment[] }>('/treatments')
      .then((data) => {
        if (data.treatments?.length) {
          setTreatments(data.treatments);
          // Auto-pick matching treatment from specialty context instead of falling back to knee_replacement
          if (!params.get('treatment')) {
            const matchedBySpec = activeSpecialty
              ? data.treatments.find((tr) => tr.specialty === activeSpecialty)
              : undefined;
            const resolvedId = (urlTreatment && data.treatments.some((tr) => tr.id === urlTreatment) && (!activeSpecialty || data.treatments.find((tr) => tr.id === urlTreatment)?.specialty === activeSpecialty))
              ? urlTreatment
              : matchedBySpec?.id || data.treatments[0].id;
            setTreatmentId(resolvedId);
            if (activeSpecialty || healthcareContext.selected_hospital_id || params.get('hospital_id')) {
              const targetCity = (params.get('city') || healthcareContext.city || 'indore').toLowerCase();
              const targetType = params.get('hospital_type') || hospitalType;
              setBusy(true);
              api<Estimate>('/estimate', {
                method: 'POST',
                body: { treatment_id: resolvedId, city: targetCity, hospital_type: targetType, room_class: roomClass },
              })
                .then((estData) => {
                  setResult(estData);
                  updateHealthcareContext({ treatment: resolvedId, city: targetCity === 'bhopal' ? 'Bhopal' : 'Indore', workflow_stage: 'cost_estimated' });
                })
                .catch(() => undefined)
                .finally(() => setBusy(false));
            }
          }
        }
      })
      .catch(() => undefined);
    if (!params.get('city') && !healthcareContext.city) {
      api<{ consent: boolean; profile: { city?: string } | null }>('/profile')
        .then((p) => {
          if (p.consent && p.profile?.city) setCity(p.profile.city.toLowerCase());
        })
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = useMemo(() => treatments.find((item) => item.id === treatmentId) || treatments[0], [treatments, treatmentId]);
  const rooms = allowedRoomClasses(Boolean(selected?.icu_allowed));

  useEffect(() => {
    if (selected && !rooms.includes(roomClass)) setRoomClass('general');
  }, [selected, rooms, roomClass]);

  useEffect(() => {
    const treatment = params.get('treatment');
    const c = params.get('city');
    const ht = params.get('hospital_type');
    if (treatment && treatment !== treatmentId) setTreatmentId(treatment);
    if (c && c !== city) setCity(c);
    if (ht && ht !== hospitalType) setHospitalType(ht);
    if (treatment || c || ht) {
      const targetT = treatment || treatmentId;
      const targetC = c || city;
      const targetH = ht || hospitalType;
      setBusy(true);
      api<Estimate>('/estimate', {
        method: 'POST',
        body: { treatment_id: targetT, city: targetC, hospital_type: targetH, room_class: resolveRoomClass(roomClass, Boolean(selected?.icu_allowed)) },
      })
        .then((data) => setResult(data))
        .catch(() => undefined)
        .finally(() => setBusy(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  async function runEstimate(event?: FormEvent) {
    event?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await api<Estimate>('/estimate', {
        method: 'POST',
        body: { treatment_id: treatmentId, city, hospital_type: hospitalType, room_class: resolveRoomClass(roomClass, Boolean(selected?.icu_allowed)) },
      });
      setResult(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const confidenceKey = result ? (result.confidence === 'high' ? 'confidenceHigh' : result.confidence === 'medium' ? 'confidenceMedium' : 'confidenceLow') : 'confidenceMedium';
  const roomKey = (value: string) => `room_${value}`;

  return (
    <div className="page">
      <PageHead title={t('estimatorTitle')} body={t('estimatorBody')} />

      {(activeSpecialty || healthcareContext.selected_hospital_name || selected) && (
        <div className="tj-card" style={{ marginBottom: 16, padding: '10px 16px', background: 'var(--accent-soft)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontSize: '0.88rem' }}>
            <strong>Preserved context:</strong>{' '}
            {[
              activeSpecialty && t(`sp_${activeSpecialty}`),
              selected && pick(selected.name, selected.name_hi),
              healthcareContext.selected_hospital_name,
              city === 'bhopal' ? 'Bhopal' : 'Indore',
            ]
              .filter(Boolean)
              .join(' • ')}
          </span>
        </div>
      )}

      <div className="split">
        <form className="form-panel" onSubmit={runEstimate}>
          <Field label={t('treatment')} htmlFor="treatment">
            <select
              id="treatment"
              className="select"
              value={treatmentId}
              onChange={(e) => {
                setTreatmentId(e.target.value);
                updateHealthcareContext({ treatment: e.target.value });
              }}
            >
              {specialtyMatches.length > 0 ? (
                <>
                  <optgroup label={`${t(`sp_${activeSpecialty}`)} procedures`}>
                    {specialtyMatches.map((item) => (
                      <option key={item.id} value={item.id}>
                        {pick(item.name, item.name_hi)}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="All other TRACE treatments">
                    {otherTreatments.map((item) => (
                      <option key={item.id} value={item.id}>
                        {pick(item.name, item.name_hi)}
                      </option>
                    ))}
                  </optgroup>
                </>
              ) : (
                treatments.map((item) => (
                  <option key={item.id} value={item.id}>
                    {pick(item.name, item.name_hi)}
                  </option>
                ))
              )}
            </select>
          </Field>
          <div className="form-row">
            <Field label={t('city')} htmlFor="est-city">
              <select id="est-city" className="select" value={city} onChange={(e) => setCity(e.target.value)}>
                <option value="indore">{lang === 'hi' ? 'इंदौर' : 'Indore'}</option>
                <option value="bhopal">{lang === 'hi' ? 'भोपाल' : 'Bhopal'}</option>
              </select>
            </Field>
            <Field label={t('hospitalType')} htmlFor="est-type">
              <select id="est-type" className="select" value={hospitalType} onChange={(e) => setHospitalType(e.target.value)}>
                <option value="government">{t('type_government')}</option>
                <option value="trust">{t('type_trust')}</option>
                <option value="private">{t('type_private')}</option>
              </select>
            </Field>
          </div>
          <Field label={t('roomClass')} htmlFor="est-room" hint={selected?.icu_allowed ? undefined : t('roomIcuNote')}>
            <select id="est-room" className="select" value={rooms.includes(roomClass) ? roomClass : 'general'} onChange={(e) => setRoomClass(e.target.value)}>
              {rooms.map((room) => (
                <option key={room} value={room}>
                  {t(roomKey(room))}
                </option>
              ))}
            </select>
          </Field>
          <div className="form-row">
            <Field label={lang === 'hi' ? 'भुगतान प्रकार' : 'Payment / coverage'} htmlFor="est-cov-mode">
              <select
                id="est-cov-mode"
                className="select"
                value={coverageMode}
                onChange={(e) => {
                  const next = e.target.value as 'self_pay' | 'insurance' | 'scheme';
                  setCoverageMode(next);
                  setCoveragePct(next === 'self_pay' ? 0 : next === 'insurance' ? 70 : 80);
                }}
              >
                <option value="self_pay">{lang === 'hi' ? 'स्वयं भुगतान (Self-pay)' : 'Self-pay'}</option>
                <option value="insurance">{lang === 'hi' ? 'स्वास्थ्य बीमा (%)' : 'Health insurance (%)'}</option>
                <option value="scheme">{lang === 'hi' ? 'सरकारी योजना (%)' : 'Government scheme (%)'}</option>
              </select>
            </Field>
            <Field label={lang === 'hi' ? 'कवरेज प्रतिशत (%)' : 'Coverage (%)'} htmlFor="est-cov-pct">
              <input
                id="est-cov-pct"
                type="number"
                min={0}
                max={100}
                className="input"
                value={coverageMode === 'self_pay' ? 0 : coveragePct}
                disabled={coverageMode === 'self_pay'}
                onChange={(e) => {
                  const val = Math.max(0, Math.min(100, Number(e.target.value || 0)));
                  setCoveragePct(val);
                }}
              />
            </Field>
          </div>
          <ErrorNote message={error} />
          <button type="submit" className="btn btn-primary btn-big btn-block" disabled={busy}>
            {busy ? t('estimating') : t('estimateBtn')}
          </button>
          <p className="hint">{t('modelNote')}</p>
        </form>

        <div className="result-area">
          {!result ? (
            <div className="result-placeholder">
              <p className="placeholder-big">{t('estimatedTotal')}</p>
              <p className="placeholder-num">₹</p>
              <p className="page-sub">{t('estimatorBody')}</p>
            </div>
          ) : (
            <div className="result">
              <p className="result-label">{t('estimatedTotal')}</p>
              <p className="result-number" aria-live="polite">
                <CountUp value={result.mid} />
              </p>
              <p className="result-range">
                {t('rangeLabel')}: <strong>{formatINR(result.low)}</strong> to <strong>{formatINR(result.high)}</strong>
              </p>
              <div className="result-meta">
                <span className="badge">
                  {t('confidenceLabel')}: {t(confidenceKey)}
                </span>
                <span className="result-context">
                  {pick(result.treatment_name, result.treatment_name_hi)}, {result.city === 'Indore' ? (lang === 'hi' ? 'इंदौर' : 'Indore') : lang === 'hi' ? 'भोपाल' : 'Bhopal'}, {t(`type_${result.hospital_type}`)}
                </span>
              </div>
              <p className="hint">{pick(result.confidence_note, result.confidence_note_hi)}</p>
              {result.room_class_coerced ? <p className="notice">{t('roomIcuCoerced')}</p> : null}
              {(() => {
                const pct = coverageMode === 'self_pay' ? 0 : Math.max(0, Math.min(100, coveragePct));
                const covered = Math.round((result.mid * pct) / 100);
                const patientShare = Math.max(0, result.mid - covered);
                return (
                  <div className="stat-row" style={{ marginTop: 14, marginBottom: 8 }}>
                    <div className="stat">
                      <span>{lang === 'hi' ? 'कुल अनुमानित खर्च' : 'Estimated total'}</span>
                      <strong>{formatINR(result.mid)}</strong>
                    </div>
                    <div className="stat">
                      <span>{lang === 'hi' ? `कवर राशि (${pct}%)` : `Covered amount (${pct}%)`}</span>
                      <strong>{formatINR(covered)}</strong>
                    </div>
                    <div className="stat stat-key">
                      <span>{lang === 'hi' ? 'मरीज़ का हिस्सा' : 'Patient share'}</span>
                      <strong>{formatINR(patientShare)}</strong>
                    </div>
                  </div>
                );
              })()}
              <p className="hint">
                {lang === 'hi'
                  ? 'यह कवरेज केवल उदाहरण के लिए है। वास्तविक पात्रता आपकी पॉलिसी या योजना के नियमों पर निर्भर करती है।'
                  : 'Illustrative coverage assumption only; actual coverage depends on your policy or scheme entitlement.'}
              </p>
              <p className="disclaimer-line">{pick(result.disclaimer, result.disclaimer_hi)}</p>

              <section className="result-section">
                <h2 className="section-h">{t('itemizedTitle')}</h2>
                <ul className="items">
                  {result.items.map((item) => (
                    <li className="item-row" key={item.key}>
                      <div className="item-head">
                        <span className="item-name">{pick(item.label, item.label_hi)}</span>
                        <span className="item-range">
                          {formatINR(item.low)} to {formatINR(item.high)}
                        </span>
                      </div>
                      <div className="item-bar" aria-hidden="true">
                        <i style={{ width: `${Math.min(100, item.share_percent)}%` }} />
                      </div>
                      <details className="item-source">
                        <summary>{t('sourceLabel')}</summary>
                        <p>{item.source}</p>
                      </details>
                    </li>
                  ))}
                </ul>
              </section>

              {result.extra_costs?.length ? (
                <section className="result-section">
                  <h2 className="section-h">{t('extraCostsTitle')}</h2>
                  <ul className="extra-list">
                    {result.extra_costs.map((cost, index) => (
                      <li key={index}>{pick(cost.en, cost.hi)}</li>
                    ))}
                  </ul>
                </section>
              ) : null}

              <section className="result-section anchor-box">
                <h2 className="section-h">{t('publicAnchor')}</h2>
                <p>{result.anchor_short}</p>
                <p className="hint">{result.anchor_detail}</p>
                <Link to="/sources" className="text-link">
                  {t('whereFrom')}
                </Link>
              </section>

              <div className="result-actions">
                <Link className="btn btn-ghost" to={`/compare?treatment=${result.treatment_id}&city=${result.city.toLowerCase()}&room=${result.room_class}`}>
                  {t('compareCta')}
                </Link>
                <Link className="btn btn-ghost" to={`/bill-check?treatment=${result.treatment_id}&city=${result.city.toLowerCase()}&type=${result.hospital_type}`}>
                  {t('billCheckCta')}
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
