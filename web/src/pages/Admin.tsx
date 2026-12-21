import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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

export default function Admin() {
  const { t, pick } = useI18n();
  const { user, loading: authLoading, logout } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'facilities' | 'treatments' | 'prices' | 'users' | 'feedback'>('facilities');
  const [stats, setStats] = useState<Stats | null>(null);
  const [facilities, setFacilities] = useState<AdminFacility[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });
  const [priceForm, setPriceForm] = useState({ treatment_id: 'general_consultation', price: '', basis: t('priceDefaultBasis') });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [treatments, setTreatments] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [feedback, setFeedback] = useState<any>(null);
  const [audit, setAudit] = useState<any>(null);
  const [auditOffset, setAuditOffset] = useState(0);

  const isAdmin = user?.role === 'admin';

  async function loadAll() {
    if (!isAdmin) return;
    setBusy(true);
    setError(null);
    try {
      const [statsData, facData, treatData, usersData, fbData, auditData] = await Promise.all([
        api<Stats>('/admin/stats'),
        api<{ facilities: AdminFacility[] }>('/admin/facilities'),
        api<{ items: any[] }>('/admin/treatments'),
        api<{ items: any[] }>('/admin/users'),
        api<any>('/admin/feedback'),
        api<any>('/admin/audit?limit=100&offset=0'),
      ]);
      setStats(statsData);
      setFacilities(facData.facilities);
      setTreatments(treatData.items || []);
      setUsers(usersData.items || []);
      setFeedback(fbData);
      setAudit(auditData);
      setAuditOffset(0);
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
          {(['facilities', 'treatments', 'prices', 'users', 'feedback'] as const).map((key) => (
            <button key={key} type="button" className={`admin-tab ${tab === key ? 'admin-tab-active' : ''}`} onClick={() => setTab(key)}>
              {key.charAt(0).toUpperCase() + key.slice(1)}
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

        {tab === 'treatments' ? (
          <section>
            <h2 className="section-h">Treatments ({treatments.length})</h2>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">ID</th>
                    <th scope="col">Name</th>
                    <th scope="col">Category</th>
                    <th scope="col">Specialty</th>
                    <th scope="col">ICU</th>
                  </tr>
                </thead>
                <tbody>
                  {treatments.map((t) => (
                    <tr key={t.id}>
                      <td>{t.id}</td>
                      <td>{t.name}</td>
                      <td>{t.category}</td>
                      <td>{t.specialty}</td>
                      <td>{t.icu_allowed ? 'yes' : 'no'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {tab === 'prices' ? (
          <section>
            <h2 className="section-h">All price entries</h2>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Facility</th>
                    <th scope="col">Treatment</th>
                    <th scope="col">Price</th>
                    <th scope="col">Basis</th>
                  </tr>
                </thead>
                <tbody>
                  {facilities.flatMap((f) =>
                    (f.prices || []).map((p: any) => (
                      <tr key={p.id}>
                        <td>{f.name}</td>
                        <td>{p.treatment_id}</td>
                        <td className="num">{formatINR(p.price)}</td>
                        <td>{p.basis}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {tab === 'users' ? (
          <section>
            <p className="hint">Total users: {users.length}</p>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Email</th>
                    <th scope="col">Role</th>
                    <th scope="col">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u: any) => (
                    <tr key={u.id}>
                      <td>{u.name}</td>
                      <td>{u.email}</td>
                      <td>
                        <select
                          className="select"
                          value={u.role}
                          onChange={async (e) => {
                            await api(`/admin/users/${u.id}`, { method: 'PUT', body: { role: e.target.value } });
                            const data = await api<{ items: any[] }>('/admin/users');
                            setUsers(data.items || []);
                            const a = await api<any>('/admin/audit?limit=100&offset=0');
                            setAudit(a);
                          }}
                        >
                          <option value="patient">patient</option>
                          <option value="staff">staff</option>
                          <option value="admin">admin</option>
                        </select>
                      </td>
                      <td>{u.created_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {tab === 'feedback' ? (
          <section>
            <div className="admin-stats">
              <div className="admin-stat"><strong>{feedback?.up ?? 0}</strong><span>Thumbs up</span></div>
              <div className="admin-stat"><strong>{feedback?.down ?? 0}</strong><span>Thumbs down</span></div>
              <div className="admin-stat"><strong>{feedback?.count ?? 0}</strong><span>Total</span></div>
            </div>
            <h2 className="section-h">By model version</h2>
            <ul className="admin-bars">
              {Object.entries(
                (feedback?.items || []).reduce((acc: any, item: any) => {
                  acc[item.model_version] = acc[item.model_version] || { up: 0, down: 0 };
                  if (item.rating === 'up') acc[item.model_version].up++;
                  else acc[item.model_version].down++;
                  return acc;
                }, {})
              ).map(([ver, counts]: any) => (
                <li key={ver}>
                  <span className="admin-bar-label">{ver}</span>
                  <strong>up {counts.up} / down {counts.down}</strong>
                </li>
              ))}
            </ul>
            <h2 className="section-h">Last 20 replies</h2>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Rating</th>
                    <th scope="col">Model version</th>
                    <th scope="col">Reply hash</th>
                    <th scope="col">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {(feedback?.items || []).slice(-20).reverse().map((f: any) => (
                    <tr key={f.id}>
                      <td>{f.rating}</td>
                      <td>{f.model_version}</td>
                      <td className="num">{f.reply_text_hash?.slice(0, 12)}</td>
                      <td>{f.created_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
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
        <section className="admin-audit">
          <h2 className="section-h">Audit log ({audit?.total ?? audit?.count ?? 0})</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">User</th>
                  <th scope="col">Time</th>
                  <th scope="col">Table</th>
                  <th scope="col">Field</th>
                  <th scope="col">Old</th>
                  <th scope="col">New</th>
                </tr>
              </thead>
              <tbody>
                {(audit?.items || []).map((a: any) => (
                  <tr key={a.id}>
                    <td>{a.actor_email}</td>
                    <td>{a.created_at}</td>
                    <td>{a.table}</td>
                    <td>{a.field}</td>
                    <td>{a.old_value}</td>
                    <td>{a.new_value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(audit?.items?.length || 0) < (audit?.total || 0) ? (
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={async () => {
                const next = auditOffset + 100;
                const data = await api<any>(`/admin/audit?limit=100&offset=${next}`);
                setAudit({ ...data, items: [...(audit?.items || []), ...(data.items || [])] });
                setAuditOffset(next);
              }}
            >
              Load more
            </button>
          ) : null}
        </section>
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
