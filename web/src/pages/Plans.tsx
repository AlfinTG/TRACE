import { useEffect, useState, type FormEvent } from 'react';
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
    blood_group: string;
    allergies: string;
    conditions: string;
    emergency_contact: string;
    updated_at: string | null;
  } | null;
};

const EMPTY = { full_name: '', age: '', sex: '', blood_group: '', allergies: '', conditions: '', emergency_contact: '' };

export default function Profile() {
  const { t } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(true);
  const [consent, setConsent] = useState(false);
  const [form, setForm] = useState({ ...EMPTY });
  const [busy, setBusy] = useState(false);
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
            blood_group: data.profile.blood_group || '',
            allergies: data.profile.allergies || '',
            conditions: data.profile.conditions || '',
            emergency_contact: data.profile.emergency_contact || '',
          });
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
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
          blood_group: form.blood_group,
          allergies: form.allergies,
          conditions: form.conditions,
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
