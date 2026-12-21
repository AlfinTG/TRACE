import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AdminBloodBanks from '../components/AdminBloodBanks';
import AdminQuestionLibrary from '../components/AdminQuestionLibrary';
import { Brand, LangToggle } from '../components/Shell';
import { ErrorNote, Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { formatINR } from '../lib/logic';
import { useAuth } from '../state';

type Stats = {
  counts: Record<string, number>;
  facilities_by_city: { city: string; count: number }[];
  demand_by_specialty: { specialty: string; label: string; label_hi: string; count: number }[];
  demand_by_city: { city: string; count: number }[];
  estimates_by_treatment: { treatment_id: string; count: number }[];
  bill_check_verdicts: { verdict: string; count: number }[];
  recent_queries: { id: number; query: string; top_specialty: string; confidence: number; emergency: boolean; city: string; language: string; created_at: string }[];
  models: { triage: Record<string, any>; cost: Record<string, any> };
  data_sources: { id: string; title: string; publisher: string; year: number; url: string }[];
  synthetic_disclosure: string;
  choices: { cities: string[]; kinds: string[]; types: string[]; bands: string[]; specialties: string[]; services: string[]; treatments: string[] };
};
type PriceEntry = { id: number; treatment_id: string; price: number; basis: string };
type AdminFacility = {
  id: number;
  name: string;
  kind: string;
  city: string;
  area: string;
  address: string;
  lat: number;
  lon: number;
  type: string;
  price_band: string;
  price_index: number;
  emergency: boolean;
  specialties: string[];
  services: string[];
  description: string;
  prices: PriceEntry[];
};

const emptyForm = {
  name: '',
  kind: 'hospital',
  city: 'Indore',
  area: '',
  address: '',
  lat: '22.75',
  lon: '75.89',
  type: 'private',
  price_band: 'standard',
  price_index: '1.0',
  emergency: false,
  specialties: [] as string[],
  services: [] as string[],
  description: '',
};

function StatIcon({ kind }: { kind: string }) {
  const props = { width: 17, height: 17, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (kind) {
    case 'facilities':
      return <svg {...props}><path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9v.01M9 12v.01M9 15v.01M9 18v.01" /></svg>;
    case 'price_entries':
      return <svg {...props}><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M8 11h8M8 15h5" /></svg>;
    case 'estimates':
      return <svg {...props}><ellipse cx="12" cy="7" rx="7" ry="3" /><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" /></svg>;
    case 'bill_checks':
      return <svg {...props}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><path d="M9 15l2 2 4-4" /></svg>;
    case 'triage_queries':
      return <svg {...props}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><path d="M8 10h.01M12 10h.01M16 10h.01" /></svg>;
    case 'emergency_flags':
      return <svg {...props}><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" /><line x1="4" y1="22" x2="4" y2="15" /></svg>;
    case 'care_plans':
      return <svg {...props}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" /></svg>;
    default:
      return <svg {...props}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
  }
}

export default function Admin() {
  const { t, pick, lang } = useI18n();
  const { user, loading: authLoading, logout } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'overview' | 'facilities' | 'treatments' | 'users' | 'feedback' | 'analytics' | 'audit' | 'demand' | 'models' | 'questions' | 'blood'>('overview');
  const [stats, setStats] = useState<Stats | null>(null);
  const [facilities, setFacilities] = useState<AdminFacility[]>([]);
  const [treatments, setTreatments] = useState<{ id: string; name: string; name_hi?: string; specialty?: string }[]>([]);
  const [usersList, setUsersList] = useState<{ id: number; name: string; email: string; role: string; created_at: string }[]>([]);
  const [feedbackList, setFeedbackList] = useState<{ id: number; question: string; vote: string; comment: string; model_version: string; created_at: string }[]>([]);
  const [analytics, setAnalytics] = useState<{
    popular_treatments?: { treatment_id: string; count: number }[];
    popular_cities?: { city: string; count: number }[];
    negative_feedback_count?: number;
    average_estimate_band_width?: number;
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<{ id: number; admin_email?: string; operation: string; table_name: string; record_id: string; previous_value?: string; new_value?: string; created_at: string }[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });
  const [priceForm, setPriceForm] = useState({ treatment_id: 'general_consultation', price: '', basis: t('priceDefaultBasis') });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const isAdmin = user?.role === 'admin' && sessionStorage.getItem('trace_demo_admin_unlocked') === '1';

  async function loadAll() {
    if (!isAdmin) return;
    setBusy(true);
    setError(null);
    try {
      const [statsData, facData, trData, uData, fbData, anData, auData] = await Promise.all([
        api<Stats>('/admin/stats'),
        api<{ facilities: AdminFacility[] }>('/admin/facilities'),
        api<{ treatments: { id: string; name: string; name_hi?: string; specialty?: string }[] }>('/admin/treatments').catch(() => ({ treatments: [] })),
        api<{ users: { id: number; name: string; email: string; role: string; created_at: string }[] }>('/admin/users').catch(() => ({ users: [] })),
        api<{ feedback: { id: number; question: string; vote: string; comment: string; model_version: string; created_at: string }[] }>('/admin/feedback').catch(() => ({ feedback: [] })),
        api<any>('/admin/analytics').catch(() => null),
        api<{ logs: { id: number; admin_email?: string; operation: string; table_name: string; record_id: string; previous_value?: string; new_value?: string; created_at: string }[] }>('/admin/audit-logs').catch(() => ({ logs: [] })),
      ]);
      setStats(statsData);
      setFacilities(facData.facilities);
      setTreatments(trData.treatments || []);
      setUsersList(uData.users || []);
      setFeedbackList(fbData.feedback || []);
      setAnalytics(anData);
      setAuditLogs(auData.logs || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (isAdmin) void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const selected = useMemo(() => facilities.find((f) => f.id === selectedId) || null, [facilities, selectedId]);

  function editFacility(facility: AdminFacility) {
    setSelectedId(facility.id);
    setCreating(false);
    setMessage(null);
    setError(null);
    setForm({
      name: facility.name,
      kind: facility.kind,
      city: facility.city,
      area: facility.area,
      address: facility.address,
      lat: String(facility.lat),
      lon: String(facility.lon),
      type: facility.type,
      price_band: facility.price_band,
      price_index: String(facility.price_index),
      emergency: facility.emergency,
      specialties: facility.specialties,
      services: facility.services,
      description: facility.description,
    });
    setPriceForm({ treatment_id: stats?.choices.treatments[0] || 'general_consultation', price: '', basis: t('priceDefaultBasis') });
  }

  function newFacility() {
    setSelectedId(null);
    setCreating(true);
    setMessage(null);
    setError(null);
    setForm({ ...emptyForm });
  }

  function toggleList(field: 'specialties' | 'services', value: string) {
    setForm((prev) => ({ ...prev, [field]: prev[field].includes(value) ? prev[field].filter((v) => v !== value) : [...prev[field], value] }));
  }

  async function saveFacility(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const body = {
      name: form.name,
      kind: form.kind,
      city: form.city,
      area: form.area,
      address: form.address,
      lat: Number(form.lat),
      lon: Number(form.lon),
      type: form.type,
      price_band: form.price_band,
      price_index: Number(form.price_index),
      emergency: form.emergency,
      specialties: form.specialties,
      services: form.services,
      description: form.description,
    };
    try {
      if (creating) {
        const data = await api<{ facility: AdminFacility }>('/admin/facilities', { method: 'POST', body });
        setSelectedId(data.facility.id);
        setCreating(false);
        setMessage(t('facCreated'));
      } else if (selectedId) {
        await api(`/admin/facilities/${selectedId}`, { method: 'PUT', body });
        setMessage(t('facUpdated'));
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteFacility() {
    if (!selectedId || !window.confirm(t('confirmDeleteFacility'))) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/facilities/${selectedId}`, { method: 'DELETE' });
      setSelectedId(null);
      setCreating(false);
      setForm({ ...emptyForm });
      setMessage(t('facDeleted'));
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function savePrice(event: FormEvent) {
    event.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api(`/admin/facilities/${selectedId}/prices`, {
        method: 'POST',
        body: { treatment_id: priceForm.treatment_id, price: Number(priceForm.price), basis: priceForm.basis || t('priceDefaultBasis') },
      });
      await loadAll();
      setMessage(t('priceSaved'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function deletePrice(priceId: number) {
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/prices/${priceId}`, { method: 'DELETE' });
      await loadAll();
      setMessage(t('priceSaved'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (authLoading) return <div className="admin-shell"><Loading label={t('loading')} /></div>;

  if (!isAdmin) {
    return (
      <div className="admin-shell">
        <header className="admin-top">
          <Brand />
          <LangToggle />
        </header>
        <main className="admin-denied">
          <h1>{t('adminTitle')}</h1>
          <p>{t('accessDeniedAdmin')}</p>
          <Link to="/login?next=/admin" className="btn btn-primary">{t('signIn')}</Link>
        </main>
      </div>
    );
  }

  return (
    <div className="admin-shell">
      <header className="admin-top">
        <Brand />
        <nav className="admin-tabs" aria-label="Admin sections">
          {(
            [
              ['overview', t('adminOverview')],
              ['facilities', t('adminFacilities')],
              ['treatments', lang === 'hi' ? 'इलाज' : 'Treatments'],
              ['users', lang === 'hi' ? 'उपयोगकर्ता' : 'Users'],
              ['feedback', lang === 'hi' ? 'प्रतिक्रिया' : 'Feedback'],
              ['analytics', lang === 'hi' ? 'एनालिटिक्स' : 'Analytics'],
              ['audit', lang === 'hi' ? 'ऑडिट लॉग' : 'Audit Log'],
              ['demand', t('adminDemand')],
              ['models', t('adminModels')],
              ['questions', lang === 'hi' ? 'प्रश्न लाइब्रेरी' : 'Question Intelligence'],
              ['blood', lang === 'hi' ? 'ब्लड बैंक' : 'Blood Banks'],
            ] as const
          ).map(([key, label]) => (
            <button key={key} type="button" className={`admin-tab ${tab === key ? 'admin-tab-active' : ''}`} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </nav>
        <div className="top-actions">
          <LangToggle />
          <span className="user-chip">{user?.name}</span>
          <Link to="/assistant" className="btn btn-ghost btn-small">{t('adminBack')}</Link>
          <button type="button" className="btn btn-ghost btn-small" onClick={async () => { await logout(); navigate('/'); }}>{t('signOut')}</button>
        </div>
      </header>

      <main className="admin-main">
        <div className="admin-headline">
          <div>
            <h1 className="admin-h1">{t('adminTitle')}</h1>
            <p className="page-sub">{t('adminSubtitle')}</p>
          </div>
          {busy ? <Loading label={t('loading')} /> : null}
        </div>
        <ErrorNote message={error} />
        {message ? <p className="ok-note" role="status">{message}</p> : null}

        {!stats ? <Loading label={t('loading')} /> : null}

        {stats && tab === 'overview' ? (
          <>
            <p className="hint" style={{ margin: '0 0 4px' }}>{t('overviewNote')}</p>
            <section className="admin-stats">
              {[
                ['facilities', 'statFacilitiesLabel'],
                ['price_entries', 'statPrices'],
                ['estimates', 'statEstimates'],
                ['bill_checks', 'statBillChecks'],
                ['triage_queries', 'statQueries'],
                ['emergency_flags', 'statEmergency'],
                ['care_plans', 'statPlans'],
                ['users', 'statUsers'],
              ].map(([key, label]) => (
                <div className="admin-stat" key={key}>
                  <div className="admin-stat-top">
                    <strong>{stats.counts[key] ?? 0}</strong>
                    <span className="admin-stat-icon">
                      <StatIcon kind={key} />
                    </span>
                  </div>
                  <span>{t(label)}</span>
                </div>
              ))}
            </section>
            <div className="admin-two">
              <section className="admin-card">
                <div className="admin-card-head">
                  <h2 className="admin-card-title">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" /></svg>
                    <span>{t('facilitiesByCity')}</span>
                  </h2>
                  <button type="button" className="admin-card-action" onClick={() => setTab('facilities')}>
                    View all →
                  </button>
                </div>
                <Lists items={stats.facilities_by_city.map((row) => ({ label: row.city, count: row.count }))} none={t('noneYet')} />
              </section>
              <section className="admin-card">
                <div className="admin-card-head">
                  <h2 className="admin-card-title">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></svg>
                    <span>{t('billVerdicts')}</span>
                  </h2>
                  <button type="button" className="admin-card-action" onClick={() => setTab('analytics')}>
                    View details →
                  </button>
                </div>
                <Lists items={stats.bill_check_verdicts.map((row) => ({ label: row.verdict, count: row.count }))} none={t('noneYet')} />
              </section>
            </div>
            <section className="admin-card">
              <div className="admin-card-head">
                <h2 className="admin-card-title">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
                  <span>{t('demandBySpecialty')}</span>
                </h2>
              </div>
              <Lists items={stats.demand_by_specialty.map((row) => ({ label: pick(row.label, row.label_hi), count: row.count }))} none={t('noneYet')} />
            </section>
          </>
        ) : null}

        {stats && tab === 'demand' ? (
          <div className="admin-two">
            <section>
              <h2 className="section-h">{t('demandBySpecialty')}</h2>
              <Lists items={stats.demand_by_specialty.map((row) => ({ label: pick(row.label, row.label_hi), count: row.count }))} none={t('noneYet')} />
            </section>
            <div>
              <section>
                <h2 className="section-h">{t('demandByCity')}</h2>
                <Lists items={stats.demand_by_city.map((row) => ({ label: row.city, count: row.count }))} none={t('noneYet')} />
              </section>
              <section>
                <h2 className="section-h">{t('estimatesByTreatment')}</h2>
                <Lists items={stats.estimates_by_treatment.map((row) => ({ label: row.treatment_id, count: row.count }))} none={t('noneYet')} />
              </section>
              <section>
                <h2 className="section-h">{t('billVerdicts')}</h2>
                <Lists items={stats.bill_check_verdicts.map((row) => ({ label: row.verdict, count: row.count }))} none={t('noneYet')} />
              </section>
            </div>
            <section className="admin-recent">
              <h2 className="section-h">{t('recentQueries')}</h2>
              {stats.recent_queries.length ? (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">{t('reasonLabel')}</th>
                        <th scope="col">{t('suggestedSpecialty')}</th>
                        <th scope="col">{t('city')}</th>
                        <th scope="col">{t('confidenceLabel')}</th>
                        <th scope="col">{t('statEmergency')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.recent_queries.map((row) => (
                        <tr key={row.id}>
                          <td>{row.query}</td>
                          <td>{row.top_specialty === 'emergency' ? t('emergencyTitle') : t(`sp_${row.top_specialty}`)}</td>
                          <td>{row.city}</td>
                          <td className="num">{Math.round(row.confidence * 100)}%</td>
                          <td>{row.emergency ? t('yes') : t('no')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="empty-note">{t('noneYet')}</p>
              )}
            </section>
          </div>
        ) : null}

        {stats && tab === 'models' ? (
          <div className="admin-two">
            <section className="mc-section">
              <h2 className="section-h">{t('triageModelTitle')}</h2>
              <p className="hint">{stats.models.triage.model}</p>
              <div className="mc-stats">
                <div><span>{t('accuracyLabel')}</span><strong>{Math.round(stats.models.triage.test_accuracy * 1000) / 10}%</strong></div>
                <div><span>{t('macroF1')}</span><strong>{stats.models.triage.macro_f1}</strong></div>
                <div><span>{t('rowsLabel')}</span><strong>{stats.models.triage.rows}</strong></div>
              </div>
              <p className="hint">{t('trainedAt')}: {stats.models.triage.trained_at}</p>
            </section>
            <section className="mc-section">
              <h2 className="section-h">{t('costModelTitle')}</h2>
              <p className="hint">{stats.models.cost.model}</p>
              <div className="mc-stats">
                <div><span>{t('maeLabel')}</span><strong>{formatINR(stats.models.cost.mae)}</strong></div>
                <div><span>{t('r2Label')}</span><strong>{stats.models.cost.r2}</strong></div>
                <div><span>{t('rowsLabel')}</span><strong>{stats.models.cost.rows}</strong></div>
              </div>
              <p className="hint">{t('trainedAt')}: {stats.models.cost.trained_at}</p>
            </section>
            <section className="admin-recent">
              <h2 className="section-h">{t('sourceList')}</h2>
              <p>{stats.synthetic_disclosure}</p>
              <ul className="anchor-list">
                {stats.data_sources.map((src) => (
                  <li key={src.id}>
                    <a className="text-link" href={src.url} target="_blank" rel="noreferrer noopener">{src.title}</a>
                    <span className="hint"> {src.publisher}, {src.year}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : null}

        {stats && tab === 'facilities' ? (
          <div className="admin-fac-grid">
            <section className="admin-fac-list">
              <div className="picker-head">
                <h2 className="section-h">{t('facilityList')} ({facilities.length})</h2>
                <button type="button" className="btn btn-primary btn-small" onClick={newFacility}>{t('newFacility')}</button>
              </div>
              <ul>
                {facilities.map((facility) => (
                  <li key={facility.id}>
                    <button type="button" className={`admin-fac-item ${selectedId === facility.id ? 'admin-fac-active' : ''}`} onClick={() => editFacility(facility)}>
                      <strong>{facility.name}</strong>
                      <small>{facility.city}, {t(`type_${facility.type}`)}, {facility.emergency ? t('sv_emergency') : t('band_' + facility.price_band)}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <div className="admin-fac-editor">
              {!selected && !creating ? <p className="empty-note">{t('noFacilitySelected')}</p> : null}
              {selected || creating ? (
                <>
                  <form className="form-panel" onSubmit={saveFacility}>
                    <h2 className="section-h">{creating ? t('newFacility') : t('editFacility')}</h2>
                    <div className="form-row">
                      <div className="field">
                        <label className="label" htmlFor="af-name">{t('facName')}</label>
                        <input id="af-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} />
                      </div>
                      <div className="field">
                        <label className="label" htmlFor="af-kind">{t('facKind')}</label>
                        <select id="af-kind" className="select" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                          {stats.choices.kinds.map((kind) => (
                            <option key={kind} value={kind}>{t(`facKind_${kind}`)}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="form-row">
                      <div className="field">
                        <label className="label" htmlFor="af-city">{t('facCityField')}</label>
                        <select id="af-city" className="select" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })}>
                          {stats.choices.cities.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <label className="label" htmlFor="af-area">{t('facArea')}</label>
                        <input id="af-area" className="input" value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} required />
                      </div>
                    </div>
                    <div className="field">
                      <label className="label" htmlFor="af-address">{t('facAddress')}</label>
                      <input id="af-address" className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} required />
                    </div>
                    <div className="form-row form-row-4">
                      <div className="field">
                        <label className="label" htmlFor="af-lat">{t('facLat')}</label>
                        <input id="af-lat" className="input" value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} required />
                      </div>
                      <div className="field">
                        <label className="label" htmlFor="af-lon">{t('facLon')}</label>
                        <input id="af-lon" className="input" value={form.lon} onChange={(e) => setForm({ ...form, lon: e.target.value })} required />
                      </div>
                      <div className="field">
                        <label className="label" htmlFor="af-type">{t('facType')}</label>
                        <select id="af-type" className="select" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                          {stats.choices.types.map((type) => (
                            <option key={type} value={type}>{t(`type_${type}`)}</option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <label className="label" htmlFor="af-band">{t('facBand')}</label>
                        <select id="af-band" className="select" value={form.price_band} onChange={(e) => setForm({ ...form, price_band: e.target.value })}>
                          {stats.choices.bands.map((band) => (
                            <option key={band} value={band}>{t(`band_${band}`)}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="form-row">
                      <div className="field">
                        <label className="label" htmlFor="af-index">{t('facPriceIndex')}</label>
                        <input id="af-index" className="input" value={form.price_index} onChange={(e) => setForm({ ...form, price_index: e.target.value })} required />
                      </div>
                      <div className="field field-check">
                        <label className="check-row" htmlFor="af-emergency">
                          <input id="af-emergency" type="checkbox" checked={form.emergency} onChange={(e) => setForm({ ...form, emergency: e.target.checked })} />
                          <span>{t('facEmergency')}</span>
                        </label>
                      </div>
                    </div>
                    <div className="field">
                      <label className="label" htmlFor="af-desc">{t('facDescription')}</label>
                      <textarea id="af-desc" className="textarea" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                    </div>
                    <fieldset className="check-grid">
                      <legend className="label">{t('facSpecialties')}</legend>
                      {stats.choices.specialties.map((sp) => (
                        <label key={sp} className="check-row">
                          <input type="checkbox" checked={form.specialties.includes(sp)} onChange={() => toggleList('specialties', sp)} />
                          <span>{t(`sp_${sp}`)}</span>
                        </label>
                      ))}
                    </fieldset>
                    <fieldset className="check-grid">
                      <legend className="label">{t('facServices')}</legend>
                      {stats.choices.services.map((sv) => (
                        <label key={sv} className="check-row">
                          <input type="checkbox" checked={form.services.includes(sv)} onChange={() => toggleList('services', sv)} />
                          <span>{t(`sv_${sv}`)}</span>
                        </label>
                      ))}
                    </fieldset>
                    <p className="hint">{t('facDoctorsNote')}</p>
                    <div className="result-actions">
                      <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? t('loading') : t('facSave')}</button>
                      {selected ? (
                        <button type="button" className="btn btn-ghost btn-danger-ghost" onClick={deleteFacility} disabled={busy}>{t('deleteFacility')}</button>
                      ) : null}
                    </div>
                  </form>

                  {selected ? (
                    <div className="form-panel price-panel">
                      <h2 className="section-h">{t('pricesTitle')}</h2>
                      <form className="inline-form" onSubmit={savePrice}>
                        <p className="label">{t('addPrice')}</p>
                        <div className="inline-grid inline-grid-price">
                          <select className="select" aria-label={t('treatment')} value={priceForm.treatment_id} onChange={(e) => setPriceForm({ ...priceForm, treatment_id: e.target.value })}>
                            {stats.choices.treatments.map((slug) => (
                              <option key={slug} value={slug}>{slug}</option>
                            ))}
                          </select>
                          <input className="input" aria-label={t('priceValue')} inputMode="numeric" placeholder={t('priceValue')} value={priceForm.price} onChange={(e) => setPriceForm({ ...priceForm, price: e.target.value.replace(/[^\d]/g, '') })} required />
                          <input className="input" aria-label={t('priceBasis')} placeholder={t('priceBasis')} value={priceForm.basis} onChange={(e) => setPriceForm({ ...priceForm, basis: e.target.value })} />
                        </div>
                        <button type="submit" className="btn btn-primary btn-small" disabled={busy}>{t('addPrice')}</button>
                      </form>
                      <div className="table-wrap">
                        <table className="table">
                          <thead>
                            <tr>
                              <th scope="col">{t('treatment')}</th>
                              <th scope="col">{t('priceValue')}</th>
                              <th scope="col">{t('priceBasis')}</th>
                              <th scope="col">{t('edit')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selected.prices.map((price) => (
                              <tr key={price.id}>
                                <td>{price.treatment_id}</td>
                                <td className="num">{formatINR(price.price)}</td>
                                <td>{price.basis}</td>
                                <td>
                                  <div className="price-actions">
                                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setPriceForm({ treatment_id: price.treatment_id, price: String(price.price), basis: price.basis })}>{t('edit')}</button>
                                    <button type="button" className="btn btn-ghost btn-small btn-danger-ghost" onClick={() => deletePrice(price.id)}>{t('remove')}</button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        ) : null}

        {tab === 'treatments' ? (
          <section className="panel" style={{ padding: 18 }}>
            <h2 className="section-h">{lang === 'hi' ? 'इलाज सूची' : 'Treatments'} ({treatments.length})</h2>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>ID</th><th>{t('treatment')}</th><th>Specialty</th></tr></thead>
                <tbody>
                  {treatments.map((tr) => (
                    <tr key={tr.id}><td>{tr.id}</td><td>{pick(tr.name, tr.name_hi)}</td><td>{tr.specialty || '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {tab === 'users' ? (
          <section className="panel" style={{ padding: 18 }}>
            <h2 className="section-h">{lang === 'hi' ? 'पंजीकृत उपयोगकर्ता' : 'Users'} ({usersList.length})</h2>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>ID</th><th>Name</th><th>Email</th><th>Role</th></tr></thead>
                <tbody>
                  {usersList.map((u) => (
                    <tr key={u.id}><td>{u.id}</td><td>{u.name}</td><td>{u.email}</td><td>{u.role}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {tab === 'feedback' ? (
          <section className="panel" style={{ padding: 18 }}>
            <h2 className="section-h">{lang === 'hi' ? 'सहायक प्रतिक्रिया' : 'Assistant Feedback'} ({feedbackList.length})</h2>
            {feedbackList.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Vote</th><th>Question</th><th>Comment</th><th>Model</th></tr></thead>
                  <tbody>
                    {feedbackList.map((fb) => (
                      <tr key={fb.id}><td>{fb.vote}</td><td>{fb.question}</td><td>{fb.comment || '—'}</td><td>{fb.model_version}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="empty-note">{t('noneYet')}</p>}
          </section>
        ) : null}

        {tab === 'analytics' ? (
          <section className="panel" style={{ padding: 18 }}>
            <h2 className="section-h">{lang === 'hi' ? 'प्लेटफ़ॉर्म एनालिटिक्स' : 'Platform Analytics'}</h2>
            <div className="admin-stats" style={{ marginBottom: 16 }}>
              <div className="admin-stat"><p className="admin-stat-num">{analytics?.negative_feedback_count ?? 0}</p><p className="admin-stat-label">Negative feedback</p></div>
              <div className="admin-stat"><p className="admin-stat-num">{formatINR(analytics?.average_estimate_band_width ?? 0)}</p><p className="admin-stat-label">Avg estimate band width</p></div>
            </div>
            <div className="admin-grid">
              <div>
                <h3 className="section-h">Popular treatments</h3>
                <Lists items={(analytics?.popular_treatments || []).map((x) => ({ label: x.treatment_id, count: x.count }))} none={t('noneYet')} />
              </div>
              <div>
                <h3 className="section-h">Popular cities</h3>
                <Lists items={(analytics?.popular_cities || []).map((x) => ({ label: x.city, count: x.count }))} none={t('noneYet')} />
              </div>
            </div>
          </section>
        ) : null}

        {tab === 'audit' ? (
          <section className="panel" style={{ padding: 18 }}>
            <h2 className="section-h">{lang === 'hi' ? 'प्रशासनिक ऑडिट लॉग' : 'Admin Audit Log'} ({auditLogs.length})</h2>
            {auditLogs.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Time</th><th>Admin</th><th>Operation</th><th>Table</th><th>Record</th></tr></thead>
                  <tbody>
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td>{log.created_at}</td>
                        <td>{log.admin_email || '—'}</td>
                        <td>{log.operation}</td>
                        <td>{log.table_name}</td>
                        <td>{log.record_id}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="empty-note">{t('noneYet')}</p>}
          </section>
        ) : null}

        {tab === 'questions' ? <AdminQuestionLibrary /> : null}

        {tab === 'blood' ? <AdminBloodBanks /> : null}
      </main>
    </div>
  );
}

function Lists({ items, none }: { items: { label: string; count: number }[]; none: string }) {
  const max = Math.max(1, ...items.map((item) => item.count));
  if (!items.length) return <p className="empty-note">{none}</p>;
  return (
    <ul className="admin-bars">
      {items.map((item) => (
        <li key={item.label}>
          <span className="admin-bar-label">{item.label}</span>
          <div className="admin-bar"><i style={{ width: `${(item.count / max) * 100}%` }} /></div>
          <strong>{item.count}</strong>
        </li>
      ))}
    </ul>
  );
}
