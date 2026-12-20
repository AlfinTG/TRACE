import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHead } from '../components/Shell';
import { CountUp, ErrorNote, Field } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { allowedRoomClasses, formatINR, resolveRoomClass } from '../lib/logic';

type Treatment = { id: string; name: string; name_hi: string; category: string; icu_allowed: boolean; anchor_short: string };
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
  const [params] = useSearchParams();
  const [treatments, setTreatments] = useState<Treatment[]>(FALLBACK_TREATMENTS);
  const [treatmentId, setTreatmentId] = useState(params.get('treatment') || 'knee_replacement');
  const [city, setCity] = useState(params.get('city') || 'indore');
  const [hospitalType, setHospitalType] = useState(params.get('hospital_type') || 'private');
  const [roomClass, setRoomClass] = useState(params.get('room_class') || 'semi_private');
  const [result, setResult] = useState<Estimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payMode, setPayMode] = useState<'self' | 'insurance' | 'scheme'>('self');
  const [coverPercent, setCoverPercent] = useState('80');
  const didInit = useRef(false);

  useEffect(() => {
    api<{ treatments: Treatment[] }>('/treatments')
      .then((data) => {
        if (data.treatments?.length) setTreatments(data.treatments);
      })
      .catch(() => undefined);
  }, []);

  const selected = useMemo(() => treatments.find((item) => item.id === treatmentId) || treatments[0], [treatments, treatmentId]);
  const rooms = allowedRoomClasses(Boolean(selected?.icu_allowed));

  useEffect(() => {
    if (selected && !rooms.includes(roomClass)) setRoomClass('general');
  }, [selected, rooms, roomClass]);

  useEffect(() => {
    const treatment = params.get('treatment');
    if (treatment && treatment !== treatmentId) setTreatmentId(treatment);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  useEffect(() => {
    if (didInit.current) return;
    didInit.current = true;
    if (params.get('treatment')) runEstimate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

      <div className="split">
        <form className="form-panel" onSubmit={runEstimate}>
          <Field label={t('treatment')} htmlFor="treatment">
            <select id="treatment" className="select" value={treatmentId} onChange={(e) => setTreatmentId(e.target.value)}>
              {treatments.map((item) => (
                <option key={item.id} value={item.id}>
                  {pick(item.name, item.name_hi)}
                </option>
              ))}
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
              <div className="est-band" role="img" aria-label={`Low ${formatINR(result.low)}, mid ${formatINR(result.mid)}, high ${formatINR(result.high)}`}>
                <div className="est-band-track" />
                <div className="est-band-mid" style={{ left: `${Math.max(0, Math.min(100, ((result.mid - result.low) / Math.max(1, result.high - result.low)) * 100))}%` }} />
              </div>
              <div className="result-meta">
                <span className="badge">
                  {t('confidenceLabel')}: {t(confidenceKey)}
                </span>
                <span className="result-context">
                  {pick(result.treatment_name, result.treatment_name_hi)}, {result.city === 'Indore' ? (lang === 'hi' ? 'इंदौर' : 'Indore') : lang === 'hi' ? 'भोपाल' : 'Bhopal'}, {t(`type_${result.hospital_type}`)}
                </span>
              </div>
              <ul className="driver-list">
                <li>{lang === 'hi' ? `शहर: ${result.city === 'Indore' ? 'इंदौर' : 'भोपाल'}` : `City: ${result.city}`}</li>
                <li>{lang === 'hi' ? `अस्पताल: ${t(`type_${result.hospital_type}`)}` : `Hospital type: ${t(`type_${result.hospital_type}`)}`}</li>
                <li>{lang === 'hi' ? `कमरा: ${t(roomKey(result.room_class))}` : `Room type: ${t(roomKey(result.room_class))}`}</li>
              </ul>
              <div className="pay-box">
                <label className="label" htmlFor="pay-mode">{lang === 'hi' ? 'भुगतान' : 'Payment'}</label>
                <select id="pay-mode" className="select" value={payMode} onChange={(e) => setPayMode(e.target.value as 'self' | 'insurance' | 'scheme')}>
                  <option value="self">{lang === 'hi' ? 'स्वयं भुगतान' : 'Self pay'}</option>
                  <option value="insurance">{lang === 'hi' ? 'बीमा कवर' : 'Insurance covered'}</option>
                  <option value="scheme">{lang === 'hi' ? 'योजना कवर' : 'Scheme covered'}</option>
                </select>
                {payMode !== 'self' ? (
                  <Field label={lang === 'hi' ? 'कवर प्रतिशत' : 'Covered percent'} htmlFor="cover-pct">
                    <input id="cover-pct" className="input" inputMode="numeric" value={coverPercent} onChange={(e) => setCoverPercent(e.target.value.replace(/[^\d]/g, ''))} />
                  </Field>
                ) : null}
                <div className="pay-summary">
                  <span>{lang === 'hi' ? 'कुल' : 'Total'}: {formatINR(result.mid)}</span>
                  {payMode !== 'self' ? <span>{lang === 'hi' ? 'कवर' : 'Covered'}: {formatINR(Math.round(result.mid * (Number(coverPercent) || 0) / 100))}</span> : null}
                  <strong>{lang === 'hi' ? 'आपका हिस्सा' : 'Your share'}: {formatINR(payMode === 'self' ? result.mid : Math.round(result.mid * (1 - (Number(coverPercent) || 0) / 100)))}</strong>
                </div>
              </div>
              <p className="hint">{pick(result.confidence_note, result.confidence_note_hi)}</p>
              {result.room_class_coerced ? <p className="notice">{t('roomIcuCoerced')}</p> : null}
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
                <Link className="btn btn-primary" to={`/plans?treatment=${result.treatment_id}&city=${result.city.toLowerCase()}&room=${result.room_class}`}>
                  {lang === 'hi' ? 'केयर प्लान बनाएँ' : 'Build a care plan'}
                </Link>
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
