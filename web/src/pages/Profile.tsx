import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { PageHead, SignInPrompt } from '../components/Shell';
import { ErrorNote, Field, Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../state';

type ProfileData = {
  exists: boolean;
  consent: boolean;
  profile: {
    full_name: string;
    age: number | null;
    sex: string;
    city: string;
    phone: string;
    blood_group: string;
    allergies: string;
    conditions: string;
    insurance_provider: string;
    policy_type: string;
    emergency_contact: string;
    updated_at: string | null;
  } | null;
};

const EMPTY = {
  full_name: '',
  age: '',
  sex: '',
  city: 'Indore',
  phone: '',
  blood_group: '',
  allergies: '',
  conditions: '',
  insurance_provider: '',
  policy_type: '',
  emergency_contact: '',
};

export default function Profile() {
  const { t, lang } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(true);
  const [consent, setConsent] = useState(false);
  const [form, setForm] = useState({ ...EMPTY });
  const [busy, setBusy] = useState(false);
  const [shortlist, setShortlist] = useState<{ id: number; name: string; city: string; area: string; type: string }[]>([]);
  const [family, setFamily] = useState<{ id: number; full_name: string; relation: string; age: number | null; sex: string; city: string; conditions: string }[]>([]);
  const [activeMemberId, setActiveMemberId] = useState<string>(() => localStorage.getItem('trace_active_member') || 'self');
  const [memberForm, setMemberForm] = useState({ full_name: '', relation: 'parent', age: '', city: 'Indore', conditions: '' });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    api<ProfileData>('/profile')
      .then((data) => {
        setConsent(Boolean(data.consent));
        if (data.profile) {
          setForm({
            full_name: data.profile.full_name || '',
            age: data.profile.age !== null && data.profile.age !== undefined ? String(data.profile.age) : '',
            sex: data.profile.sex || '',
            city: data.profile.city || 'Indore',
            phone: data.profile.phone || '',
            blood_group: data.profile.blood_group || '',
            allergies: data.profile.allergies || '',
            conditions: data.profile.conditions || '',
            insurance_provider: data.profile.insurance_provider || '',
            policy_type: data.profile.policy_type || '',
            emergency_contact: data.profile.emergency_contact || '',
          });
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
    api<{ items: { id: number; name: string; city: string; area: string; type: string }[] }>('/shortlist')
      .then((d) => setShortlist(d.items || []))
      .catch(() => undefined);
    api<{ members: { id: number; full_name: string; relation: string; age: number | null; sex: string; city: string; conditions: string }[] }>('/profile/family')
      .then((d) => setFamily(d.members || []))
      .catch(() => undefined);
  }, [user]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const data = await api<ProfileData>('/profile', {
        method: 'PUT',
        body: {
          consent,
          full_name: form.full_name,
          age: form.age ? Number(form.age) : null,
          sex: form.sex,
          city: form.city,
          phone: form.phone,
          blood_group: form.blood_group,
          allergies: form.allergies,
          conditions: form.conditions,
          insurance_provider: form.insurance_provider,
          policy_type: form.policy_type,
          emergency_contact: form.emergency_contact,
        },
      });
      setConsent(Boolean(data.consent));
      if (!data.consent) setForm({ ...EMPTY });
      setMessage(data.consent ? t('profileSaved') : t('consentOffNote'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function erase() {
    if (!window.confirm(t('confirmDeleteProfile'))) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api('/profile', { method: 'DELETE' });
      setConsent(false);
      setForm({ ...EMPTY });
      setMessage(t('profileDeleted'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (authLoading || (user && loading)) return <div className="page"><Loading label={t('loading')} /></div>;
  if (!user) return <div className="page"><PageHead title={t('profileTitle')} body={t('profileBody')} /><SignInPrompt message={t('signInToProfile')} next="/profile" /></div>;

  return (
    <div className="page profile-page">
      <PageHead title={t('profileTitle')} body={t('profileBody')} />

      <form className="form-panel profile-form" onSubmit={save}>
        <div className={`consent-box ${consent ? 'consent-on' : ''}`}>
          <label className="switch-row" htmlFor="consent">
            <input id="consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span className="switch" aria-hidden="true"><i /></span>
            <span className="switch-text">{t('consentLabel')}</span>
          </label>
          <p className="hint">{t('consentHelp')}</p>
        </div>

        <div className="form-row">
          <Field label={t('fullName')} htmlFor="pf-name">
            <input id="pf-name" className="input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} disabled={!consent} maxLength={120} />
          </Field>
          <Field label={t('age')} htmlFor="pf-age">
            <input id="pf-age" className="input" inputMode="numeric" value={form.age} onChange={(e) => setForm({ ...form, age: e.target.value.replace(/[^\d]/g, '') })} disabled={!consent} />
          </Field>
        </div>
        <div className="form-row">
          <Field label={t('sex')} htmlFor="pf-sex">
            <select id="pf-sex" className="select" value={form.sex} onChange={(e) => setForm({ ...form, sex: e.target.value })} disabled={!consent}>
              <option value="">-</option>
              <option value="female">{t('sexFemale')}</option>
              <option value="male">{t('sexMale')}</option>
              <option value="other">{t('sexOther')}</option>
            </select>
          </Field>
          <Field label={t('bloodGroup')} htmlFor="pf-blood">
            <select id="pf-blood" className="select" value={form.blood_group} onChange={(e) => setForm({ ...form, blood_group: e.target.value })} disabled={!consent}>
              <option value="">-</option>
              {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((group) => (
                <option key={group} value={group}>{group}</option>
              ))}
            </select>
          </Field>
        </div>
        <div className="form-row">
          <Field label={t('city')} htmlFor="pf-city">
            <select id="pf-city" className="select" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} disabled={!consent}>
              <option value="Indore">{lang === 'hi' ? 'इंदौर' : 'Indore'}</option>
              <option value="Bhopal">{lang === 'hi' ? 'भोपाल' : 'Bhopal'}</option>
            </select>
          </Field>
          <Field label={lang === 'hi' ? 'फ़ोन नंबर' : 'Phone number'} htmlFor="pf-phone">
            <input id="pf-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} disabled={!consent} maxLength={30} />
          </Field>
        </div>
        <div className="form-row">
          <Field label={lang === 'hi' ? 'बीमा प्रदाता' : 'Insurance provider'} htmlFor="pf-insurance">
            <input id="pf-insurance" className="input" value={form.insurance_provider} onChange={(e) => setForm({ ...form, insurance_provider: e.target.value })} disabled={!consent} maxLength={120} placeholder={lang === 'hi' ? 'उदा. स्टार हेल्थ / आयुष्मान' : 'e.g. Star Health / PM-JAY'} />
          </Field>
          <Field label={lang === 'hi' ? 'पॉलिसी प्रकार' : 'Policy type'} htmlFor="pf-policy">
            <select id="pf-policy" className="select" value={form.policy_type} onChange={(e) => setForm({ ...form, policy_type: e.target.value })} disabled={!consent}>
              <option value="">-</option>
              <option value="self_pay">{lang === 'hi' ? 'स्वयं भुगतान (Self-pay)' : 'Self-pay'}</option>
              <option value="private_insurance">{lang === 'hi' ? 'निजी स्वास्थ्य बीमा' : 'Private health insurance'}</option>
              <option value="pmjay">{lang === 'hi' ? 'आयुष्मान भारत (PM-JAY)' : 'Ayushman Bharat (PM-JAY)'}</option>
              <option value="cghs">{lang === 'hi' ? 'सीजीएचएस (CGHS)' : 'CGHS / Govt scheme'}</option>
            </select>
          </Field>
        </div>
        <Field label={t('allergies')} htmlFor="pf-allergies">
          <input id="pf-allergies" className="input" value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} disabled={!consent} maxLength={300} />
        </Field>
        <Field label={t('conditions')} htmlFor="pf-conditions">
          <input id="pf-conditions" className="input" value={form.conditions} onChange={(e) => setForm({ ...form, conditions: e.target.value })} disabled={!consent} maxLength={300} />
        </Field>
        <Field label={t('emergencyContact')} htmlFor="pf-contact">
          <input id="pf-contact" className="input" value={form.emergency_contact} onChange={(e) => setForm({ ...form, emergency_contact: e.target.value })} disabled={!consent} maxLength={120} />
        </Field>

        {!consent ? <p className="notice">{t('consentOffNote')}</p> : null}
        <ErrorNote message={error} />
        {message ? <p className="ok-note" role="status">{message}</p> : null}

        <div className="profile-actions">
          <button type="submit" className="btn btn-primary btn-big" disabled={busy}>
            {busy ? t('loading') : t('saveProfile')}
          </button>
        </div>
      </form>

      <section className="form-panel" style={{ marginTop: 24 }}>
        <h2 className="section-h">{lang === 'hi' ? 'सहेजे गए अस्पताल' : 'Saved hospitals'} ({shortlist.length})</h2>
        {shortlist.length === 0 ? (
          <p className="hint">{lang === 'hi' ? 'अभी कोई अस्पताल सहेजा नहीं गया है। अस्पताल या तुलना पृष्ठ से सहेजें।' : 'No saved hospitals yet. Save hospitals from Hospital Details or Compare.'}</p>
        ) : (
          <div className="ga-mini-list">
            {shortlist.map((h) => (
              <div key={h.id} className="ga-mini-item">
                <Link to={`/hospitals/${h.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                  <strong>{h.name}</strong>
                  <small>{h.area}, {h.city} • {t(`type_${h.type}`)}</small>
                </Link>
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={async () => {
                    await api(`/shortlist/${h.id}`, { method: 'DELETE' });
                    setShortlist((prev) => prev.filter((item) => item.id !== h.id));
                  }}
                >
                  {lang === 'hi' ? 'हटाएँ' : 'Remove'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="form-panel" style={{ marginTop: 24 }}>
        <h2 className="section-h">{lang === 'hi' ? 'परिवार प्रोफ़ाइल' : 'Family profiles'} ({family.length})</h2>
        <p className="hint" style={{ marginBottom: 12 }}>
          {lang === 'hi'
            ? 'अपने परिवार के सदस्यों की प्रोफ़ाइल जोड़ें और सक्रिय प्रोफ़ाइल चुनें।'
            : 'Add dependent profiles and choose who is currently active for planning.'}
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          <button
            type="button"
            className={`btn btn-small ${activeMemberId === 'self' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => {
              setActiveMemberId('self');
              localStorage.setItem('trace_active_member', 'self');
            }}
          >
            {lang === 'hi' ? 'स्वयं (मुख्य)' : 'Self (Primary)'}
          </button>
          {family.map((m: any) => (
            <div key={m.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className={`btn btn-small ${activeMemberId === String(m.id) ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => {
                  setActiveMemberId(String(m.id));
                  localStorage.setItem('trace_active_member', String(m.id));
                }}
              >
                {m.full_name} ({m.relation}){m.is_minor ? ' • Minor' : ''}{m.consent_granted === false ? ' • Revoked' : ''}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={async () => {
                  const action = m.consent_granted === false ? 'consent' : 'revoke';
                  const res = await api<{ member: any }>(`/profile/family/${m.id}/${action}`, { method: 'POST' });
                  setFamily((prev) => prev.map((item) => (item.id === m.id ? res.member : item)));
                }}
              >
                {m.consent_granted === false ? 'Grant Consent' : 'Revoke'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                aria-label={`Remove ${m.full_name}`}
                onClick={async () => {
                  await api(`/profile/family/${m.id}`, { method: 'DELETE' });
                  setFamily((prev) => prev.filter((item) => item.id !== m.id));
                  if (activeMemberId === String(m.id)) {
                    setActiveMemberId('self');
                    localStorage.setItem('trace_active_member', 'self');
                  }
                }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <div className="profile-grid">
          <Field label={lang === 'hi' ? 'सदस्य का नाम' : 'Member name'} htmlFor="fm-name">
            <input id="fm-name" className="input" value={memberForm.full_name} onChange={(e) => setMemberForm({ ...memberForm, full_name: e.target.value })} placeholder={lang === 'hi' ? 'पूरा नाम' : 'Full name'} />
          </Field>
          <Field label={lang === 'hi' ? 'संबंध' : 'Relation'} htmlFor="fm-rel">
            <select id="fm-rel" className="select" value={memberForm.relation} onChange={(e) => setMemberForm({ ...memberForm, relation: e.target.value })}>
              <option value="parent">{lang === 'hi' ? 'माता-पिता' : 'Parent'}</option>
              <option value="spouse">{lang === 'hi' ? 'जीवनसाथी' : 'Spouse'}</option>
              <option value="child">{lang === 'hi' ? 'बच्चा' : 'Child'}</option>
              <option value="dependent">{lang === 'hi' ? 'अन्य आश्रित' : 'Dependent'}</option>
            </select>
          </Field>
          <Field label={t('age')} htmlFor="fm-age">
            <input id="fm-age" className="input" inputMode="numeric" value={memberForm.age} onChange={(e) => setMemberForm({ ...memberForm, age: e.target.value.replace(/[^\d]/g, '') })} />
          </Field>
          <Field label={t('city')} htmlFor="fm-city">
            <select id="fm-city" className="select" value={memberForm.city} onChange={(e) => setMemberForm({ ...memberForm, city: e.target.value })}>
              <option value="Indore">Indore</option>
              <option value="Bhopal">Bhopal</option>
            </select>
          </Field>
        </div>
        <div style={{ marginTop: 10 }}>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            disabled={!memberForm.full_name.trim()}
            onClick={async () => {
              const res = await api<{ member: { id: number; full_name: string; relation: string; age: number | null; sex: string; city: string; conditions: string } }>('/profile/family', {
                method: 'POST',
                body: {
                  full_name: memberForm.full_name.trim(),
                  relation: memberForm.relation,
                  age: memberForm.age ? Number(memberForm.age) : null,
                  city: memberForm.city,
                  conditions: memberForm.conditions.trim(),
                },
              });
              setFamily((prev) => [...prev, res.member]);
              setMemberForm({ full_name: '', relation: 'parent', age: '', city: 'Indore', conditions: '' });
            }}
          >
            {lang === 'hi' ? 'परिवार सदस्य जोड़ें' : 'Add family member'}
          </button>
        </div>
      </section>

      <section className="danger-zone">
        <h2 className="section-h">{t('deleteProfile')}</h2>
        <p className="hint">{t('deleteProfileHelp')}</p>
        <button type="button" className="btn btn-ghost btn-danger-ghost" onClick={erase} disabled={busy}>
          {t('deleteProfile')}
        </button>
        <p className="hint">{t('privacyNote')}</p>
      </section>
    </div>
  );
}
