import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHead } from '../components/Shell';
import { ErrorNote, Field, Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, queryString, ApiError } from '../lib/api';
import { allowedRoomClasses, formatINR, formatPercent, resolveRoomClass } from '../lib/logic';
import type { Area, FacilityCard } from './Hospitals';

type Treatment = { id: string; name: string; name_hi: string; specialty: string; icu_allowed: boolean };
type CompareRow = {
  rank: number;
  score: number;
  facility: FacilityCard;
  estimate: { low: number; mid: number; high: number; confidence: string; price_index: number; room_class: string };
  distance_km: number;
  area: { id: string; name: string; name_hi: string };
  specialty_match: boolean;
  emergency: boolean;
  match_score: number;
  score_breakdown: { cost: number; distance: number; match: number; weighted_cost: number; weighted_distance: number; weighted_match: number };
  why_en: string[];
  why_hi: string[];
};
type CompareResult = {
  treatment: { id: string; name: string; name_hi: string; specialty_name: string; specialty_hi: string };
  city: string;
  area: { id: string; name: string; name_hi: string };
  priority: string;
  priority_label: string;
  priority_label_hi: string;
  weights: { cost: number; distance: number; match: number };
  weights_note: string;
  distance_note: string;
  results: CompareRow[];
  estimate_disclaimer: string;
};

const PRIORITIES = [
  { id: 'lowest_cost', labelKey: 'priorityLowestCost' },
  { id: 'nearest', labelKey: 'priorityNearest' },
  { id: 'best_match', labelKey: 'priorityBestMatch' },
];

export default function Compare() {
  const { t, lang, pick } = useI18n();
  const [params] = useSearchParams();
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [treatmentId, setTreatmentId] = useState(params.get('treatment') || 'knee_replacement');
  const [city, setCity] = useState(params.get('city') === 'bhopal' ? 'Bhopal' : 'Indore');
  const [roomClass, setRoomClass] = useState(params.get('room') || 'semi_private');
  const [areaId, setAreaId] = useState(params.get('city') === 'bhopal' ? 'bhopal-mp-nagar' : 'indore-vijay-nagar');
  const [priority, setPriority] = useState('lowest_cost');
  const [facilities, setFacilities] = useState<FacilityCard[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [result, setResult] = useState<CompareResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shortlist, setShortlist] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('trace_shortlist') || '[]'); } catch { return []; }
  });
  const [loadingFacilities, setLoadingFacilities] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ treatments: Treatment[] }>('/treatments')
      .then((data) => setTreatments(data.treatments))
      .catch(() => undefined);
    api<{ areas: Area[] }>('/areas')
      .then((data) => setAreas(data.areas))
      .catch(() => undefined);
  }, []);

  const treatment = useMemo(() => treatments.find((item) => item.id === treatmentId), [treatments, treatmentId]);
  const rooms = allowedRoomClasses(Boolean(treatment?.icu_allowed));

  useEffect(() => {
    if (treatment && !rooms.includes(roomClass)) setRoomClass('general');
  }, [treatment, rooms, roomClass]);

  useEffect(() => {
    const cityAreas = areas.filter((a) => a.city === city);
    if (cityAreas.length && !cityAreas.some((a) => a.id === areaId)) setAreaId(cityAreas[0].id);
  }, [areas, city, areaId]);

  useEffect(() => {
    let alive = true;
    setLoadingFacilities(true);
    api<{ items: FacilityCard[] }>(`/hospitals${queryString({ city, area: areaId || '' })}`)
      .then((data) => {
        if (!alive) return;
        setFacilities(data.items);
        setLoadingFacilities(false);
      })
      .catch(() => {
        if (!alive) return;
        setFacilities([]);
        setLoadingFacilities(false);
      });
    return () => {
      alive = false;
    };
  }, [city, areaId]);

  useEffect(() => {
    setSelected((prev) => prev.filter((id) => facilities.some((f) => f.id === id)));
  }, [facilities]);

  // Pre-select three sensible hospitals: those with the treatment specialty first.
  useEffect(() => {
    if (!treatment || !facilities.length) return;
    setSelected((prev) => {
      if (prev.length >= 2) return prev;
      const matched = facilities.filter((f) => f.specialties.includes(treatment.specialty));
      const pool = matched.length >= 2 ? matched : facilities;
      return pool.slice(0, 3).map((f) => f.id);
    });
  }, [facilities, treatment]);

  function toggle(id: number) {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return prev;
      return [...prev, id];
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (selected.length < 2) {
      setError(t('needTwo'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const data = await api<CompareResult>('/compare', {
        method: 'POST',
        body: {
          treatment_id: treatmentId,
          hospital_ids: selected,
          priority,
          city: city.toLowerCase(),
          room_class: resolveRoomClass(roomClass, Boolean(treatment?.icu_allowed)),
          area_id: areaId,
        },
      });
      setResult(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const cityAreas = areas.filter((a) => a.city === city);

  return (
    <div className="page">
      <PageHead title={t('compareTitle')} body={t('compareBody')} />

      <form className="compare-controls" onSubmit={submit}>
        <div className="compare-fields">
          <Field label={t('treatment')} htmlFor="cmp-treatment">
            <select id="cmp-treatment" className="select" value={treatmentId} onChange={(e) => { setTreatmentId(e.target.value); setResult(null); }}>
              {treatments.map((item) => (
                <option key={item.id} value={item.id}>{pick(item.name, item.name_hi)}</option>
              ))}
            </select>
          </Field>
          <Field label={t('city')} htmlFor="cmp-city">
            <select id="cmp-city" className="select" value={city} onChange={(e) => { setCity(e.target.value); setSelected([]); setResult(null); }}>
              <option value="Indore">{lang === 'hi' ? 'इंदौर' : 'Indore'}</option>
              <option value="Bhopal">{lang === 'hi' ? 'भोपाल' : 'Bhopal'}</option>
            </select>
          </Field>
          <Field label={t('roomClass')} htmlFor="cmp-room">
            <select id="cmp-room" className="select" value={rooms.includes(roomClass) ? roomClass : 'general'} onChange={(e) => setRoomClass(e.target.value)}>
              {rooms.map((room) => (
                <option key={room} value={room}>{t(`room_${room}`)}</option>
              ))}
            </select>
          </Field>
          <Field label={t('areaLabel')} htmlFor="cmp-area">
            <select id="cmp-area" className="select" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              {cityAreas.map((a) => (
                <option key={a.id} value={a.id}>{pick(a.name, a.name_hi)}</option>
              ))}
            </select>
          </Field>
        </div>

        <fieldset className="priority-group">
          <legend className="label">{t('priorityLabel')}</legend>
          <div className="segmented">
            {PRIORITIES.map((p) => (
              <label key={p.id} className={`segment ${priority === p.id ? 'segment-active' : ''}`}>
                <input type="radio" name="priority" value={p.id} checked={priority === p.id} onChange={() => setPriority(p.id)} />
                <span>{t(p.labelKey)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="picker">
          <div className="picker-head">
            <p className="label">{t('pickHospitals')}</p>
            <span className="hint">{selected.length} {t('selected')}. {t('pickHint')}</span>
          </div>
          {loadingFacilities ? <Loading label={t('loading')} /> : null}
          <div className="picker-grid">
            {facilities.map((f) => {
              const checked = selected.includes(f.id);
              const disabled = !checked && selected.length >= 3;
              const matches = treatment ? f.specialties.includes(treatment.specialty) : false;
              return (
                <label key={f.id} className={`pick-item ${checked ? 'pick-checked' : ''} ${disabled ? 'pick-disabled' : ''}`}>
                  <input type="checkbox" checked={checked} disabled={disabled} onChange={() => toggle(f.id)} />
                  <span className="pick-main">
                    <strong>{f.name}</strong>
                    <small>
                      {t(`type_${f.type}`)}, {t(`band_${f.price_band}`)}
                      {f.distance_km !== null ? `, ${f.distance_km} km` : ''}
                      {matches ? `, ${t(`sp_${treatment!.specialty}`)}` : ''}
                    </small>
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        <ErrorNote message={error} />
        <button type="submit" className="btn btn-primary btn-big" disabled={busy || selected.length < 2}>
          {busy ? t('comparing') : t('compareBtn')}
        </button>
      </form>

      {result ? (
        <section className="compare-results" aria-live="polite">
          <div className="weights-panel">
            <h2 className="section-h">{t('weightsTitle')}</h2>
            <div className="weights-row">
              <div className="weight">
                <span>{t('weightsCost')}</span>
                <strong>{formatPercent(result.weights.cost * 100, 0)}</strong>
                <div className="meter"><i style={{ width: `${result.weights.cost * 100}%` }} /></div>
              </div>
              <div className="weight">
                <span>{t('weightsDistance')}</span>
                <strong>{formatPercent(result.weights.distance * 100, 0)}</strong>
                <div className="meter"><i style={{ width: `${result.weights.distance * 100}%` }} /></div>
              </div>
              <div className="weight">
                <span>{t('weightsMatch')}</span>
                <strong>{formatPercent(result.weights.match * 100, 0)}</strong>
                <div className="meter"><i style={{ width: `${result.weights.match * 100}%` }} /></div>
              </div>
            </div>
            <p className="hint">{pick(result.weights_note, null)} {pick(result.distance_note, null)}</p>
            <p className="hint">{t('compareEstimateNote')}</p>
          </div>

          <div className="compare-grid">
            {result.results.map((row) => (
              <article key={row.facility.id} className={`rank-card ${row.rank === 1 ? 'rank-first' : ''}`}>
                <div className="rank-top">
                  <span className="rank-num">#{row.rank}</span>
                  <div>
                    <h3 className="rank-name">
                      <Link to={`/hospitals/${row.facility.id}`}>{row.facility.name}</Link>
                    </h3>
                    <p className="hospital-meta">{row.facility.area}, {result.city === 'Indore' ? (lang === 'hi' ? 'इंदौर' : 'Indore') : lang === 'hi' ? 'भोपाल' : 'Bhopal'}</p>
                  </div>
                </div>
                <div className="rank-score">
                  <span>{t('scoreLabel')}</span>
                  <strong>{row.score}<small>/100</small></strong>
                </div>
                <p className="rank-total-label">{t('estimatedTotalLabel')}</p>
                <p className="rank-total">{formatINR(row.estimate.mid)}</p>
                <p className="rank-range">{formatINR(row.estimate.low)} to {formatINR(row.estimate.high)}</p>
                <dl className="rank-facts">
                  <div><dt>{t('distanceLabel')}</dt><dd>{row.distance_km} km</dd></div>
                  <div><dt>{t('confidenceLabel')}</dt><dd>{t(`confidence${row.estimate.confidence.charAt(0).toUpperCase()}${row.estimate.confidence.slice(1)}` as string)}</dd></div>
                  <div><dt>{t('sv_emergency')}</dt><dd>{row.emergency ? t('yes') : t('no')}</dd></div>
                  <div><dt>{t('weightsMatch')}</dt><dd>{row.specialty_match ? t(`sp_${result.treatment.specialty_name}` as string) : '-'}</dd></div>
                </dl>
                <div className="score-parts">
                  <span>{t('weightsCost')}: {row.score_breakdown.cost}</span>
                  <span>{t('weightsDistance')}: {row.score_breakdown.distance}</span>
                  <span>{t('weightsMatch')}: {row.score_breakdown.match}</span>
                </div>
                <h4 className="why-title">{t('whyOne')}</h4>
                <ul className="why-list">
                  {(lang === 'hi' ? row.why_hi : row.why_en).map((reason, index) => (
                    <li key={index}>{reason}</li>
                  ))}
                </ul>
                <Link to={`/hospitals/${row.facility.id}`} className="btn btn-ghost btn-small">
                  {t('viewFacility')}
                </Link>
              </article>
            ))}
          </div>
          <div className="compare-actions">
            <button type="button" className="btn btn-ghost btn-small" onClick={() => {
              const key = `${result.treatment.id}|${result.city}|${result.results.map((r) => r.facility.id).join(',')}`;
              setShortlist((prev) => (prev.includes(key) ? prev : [...prev, key]));
              try { localStorage.setItem('trace_shortlist', JSON.stringify(shortlist.includes(key) ? shortlist : [...shortlist, key])); } catch { /* ignore */ }
            }}>{t('saveToShortlist') || 'Save to shortlist'}</button>
            <button type="button" className="btn btn-ghost btn-small" onClick={async () => {
              try {
                const r = await api<{ token: string; url: string }>('/shortlist', { method: 'POST', body: { result } });
                const url = `${window.location.origin}${r.url}`;
                navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500);
              } catch { /* ignore */ }
            }}>{copied ? 'Copied' : (t('shareLink') || 'Share link')}</button>
          </div>
          {shortlist.length ? (
            <p className="hint">Shortlist: {shortlist.length} saved</p>
          ) : null}
          <p className="disclaimer-line">{result.estimate_disclaimer} {t('indicative')}</p>
        </section>
      ) : null}
    </div>
  );
}