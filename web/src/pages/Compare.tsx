import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHead } from '../components/Shell';
import { ErrorNote, Field, Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, queryString, ApiError } from '../lib/api';
import { allowedRoomClasses, formatINR, formatPercent, resolveRoomClass } from '../lib/logic';
import { downloadSummaryCardPng } from '../lib/shareVisual';
import { useAuth, useHealthcareContext } from '../state';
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
  const { user } = useAuth();
  const { healthcareContext } = useHealthcareContext();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const shareToken = params.get('share');
  const activeSpecialty = params.get('specialty') || (!params.get('treatment') ? healthcareContext.specialty : '') || '';
  const initialCityLower = (params.get('city') || healthcareContext.city || 'indore').toLowerCase();
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [treatmentId, setTreatmentId] = useState(params.get('treatment') || healthcareContext.treatment || '');
  const [city, setCity] = useState(initialCityLower === 'bhopal' ? 'Bhopal' : 'Indore');
  const [roomClass, setRoomClass] = useState(params.get('room') || 'semi_private');
  const [areaId, setAreaId] = useState(initialCityLower === 'bhopal' ? 'bhopal-mp-nagar' : 'indore-vijay-nagar');
  const [priority, setPriority] = useState('lowest_cost');
  const [facilities, setFacilities] = useState<FacilityCard[]>([]);
  const [selected, setSelected] = useState<number[]>(() => {
    const hid = Number(params.get('hospital_id') || healthcareContext.selected_hospital_id || 0);
    return hid ? [hid] : [];
  });
  const [savedIds, setSavedIds] = useState<number[]>([]);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [result, setResult] = useState<CompareResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingFacilities, setLoadingFacilities] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ treatments: Treatment[] }>('/treatments')
      .then((data) => {
        setTreatments(data.treatments);
        if (!params.get('treatment') && data.treatments?.length) {
          const specMatch = activeSpecialty ? data.treatments.find((tr) => tr.specialty === activeSpecialty) : undefined;
          const prevTr = healthcareContext.treatment ? data.treatments.find((tr) => tr.id === healthcareContext.treatment) : undefined;
          const chosen = (prevTr && (!activeSpecialty || prevTr.specialty === activeSpecialty)) ? prevTr : (specMatch || data.treatments[0]);
          setTreatmentId(chosen.id);
        }
      })
      .catch(() => undefined);
    api<{ areas: Area[] }>('/areas')
      .then((data) => setAreas(data.areas))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!user) {
      setSavedIds([]);
      return;
    }
    api<{ facility_ids: number[] }>('/shortlist')
      .then((d) => setSavedIds(d.facility_ids || []))
      .catch(() => undefined);
  }, [user]);

  useEffect(() => {
    if (!shareToken) return;
    setBusy(true);
    setError(null);
    api<CompareResult>(`/shared/compare/${encodeURIComponent(shareToken)}`)
      .then((data) => {
        setResult(data);
        setTreatmentId(data.treatment.id);
        setCity(data.city);
        setPriority(data.priority);
        setBusy(false);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Shared comparison not found.');
        setBusy(false);
      });
  }, [shareToken]);

  async function toggleSaveHospital(facilityId: number) {
    if (!user) {
      navigate('/login?next=/compare');
      return;
    }
    const isSaved = savedIds.includes(facilityId);
    if (isSaved) {
      await api(`/shortlist/${facilityId}`, { method: 'DELETE' });
      setSavedIds((prev) => prev.filter((id) => id !== facilityId));
    } else {
      await api('/shortlist', { method: 'POST', body: { facility_id: facilityId } });
      setSavedIds((prev) => [...prev, facilityId]);
    }
  }

  async function createShareLink() {
    if (!result) return;
    try {
      const data = await api<{ token: string; share_path: string }>('/shared/compare', {
        method: 'POST',
        body: {
          treatment_id: result.treatment.id,
          hospital_ids: result.results.map((r) => r.facility.id),
          priority: result.priority,
          city: result.city.toLowerCase(),
          room_class: result.results[0]?.estimate.room_class || 'semi_private',
        },
      });
      const full = `${window.location.origin}${data.share_path}`;
      setShareUrl(full);
      navigator.clipboard?.writeText(full).then(() => {
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 2500);
      }).catch(() => undefined);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create share link.');
    }
  }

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

  // Pre-select three sensible hospitals: keep selected hospital + those with the treatment specialty.
  useEffect(() => {
    if (!treatment || !facilities.length) return;
    setSelected((prev) => {
      if (prev.length >= 2) return prev;
      const specToMatch = activeSpecialty || treatment.specialty;
      const matched = facilities.filter((f) => f.specialties.includes(specToMatch));
      const pool = matched.length >= 2 ? matched : facilities;
      const combined = [...prev];
      for (const f of pool) {
        if (combined.length >= 3) break;
        if (!combined.includes(f.id)) combined.push(f.id);
      }
      return combined;
    });
  }, [facilities, treatment, activeSpecialty]);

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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <h2 className="section-h" style={{ margin: 0 }}>{t('weightsTitle')}</h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-ghost btn-small" onClick={createShareLink}>
                  {shareCopied ? (lang === 'hi' ? 'लिंक कॉपी हुआ' : 'Link copied!') : (lang === 'hi' ? 'तुलना साझा करें' : 'Share comparison')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() =>
                    downloadSummaryCardPng({
                      title: treatment ? pick(treatment.name, treatment.name_hi) : 'Hospital Comparison',
                      subtitle: `${city} • ${result.results.length} hospitals`,
                      rows: result.results.map((r) => ({
                        label: `${r.facility.name} (${r.facility.area})`,
                        value: `${formatINR(r.estimate.low)} – ${formatINR(r.estimate.high)} (mid ${formatINR(r.estimate.mid)})`,
                      })),
                      disclaimer: 'Indicative comparison card. No personal profile data included.',
                      filename: `trace-compare-${city.toLowerCase()}.png`,
                    })
                  }
                >
                  {lang === 'hi' ? 'कार्ड डाउनलोड (PNG)' : 'Download Card (1080×1350)'}
                </button>
                {shareUrl ? <span className="hint" style={{ fontSize: 12 }}>{shareUrl}</span> : null}
              </div>
            </div>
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
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Link to={`/hospitals/${row.facility.id}`} className="btn btn-ghost btn-small">
                    {t('viewFacility')}
                  </Link>
                  <button
                    type="button"
                    className={`btn btn-small ${savedIds.includes(row.facility.id) ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => void toggleSaveHospital(row.facility.id)}
                  >
                    {savedIds.includes(row.facility.id) ? (lang === 'hi' ? 'सहेजा गया' : 'Saved') : (lang === 'hi' ? 'सहेजें' : 'Save')}
                  </button>
                </div>
              </article>
            ))}
          </div>
          <p className="disclaimer-line">{result.estimate_disclaimer} {t('indicative')}</p>
        </section>
      ) : null}
    </div>
  );
}
