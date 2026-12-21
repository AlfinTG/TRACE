import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHead, SignInPrompt } from '../components/Shell';
import { ErrorNote, Field, Loading, TrustDisclaimer } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { clampPercent, formatINR } from '../lib/logic';
import { useAuth, useHealthcareContext } from '../state';

type JourneyCard = {
  id: number;
  title: string;
  condition: string;
  treatment_slug: string;
  hospital_id: number | null;
  hospital_name: string;
  doctor_name: string;
  status: string;
  start_date: string | null;
  expected_end_date: string | null;
  progress_percent: number;
  milestones_completed: number;
  milestones_total: number;
  next_milestone: { id: number; title: string; scheduled_date: string | null } | null;
  upcoming_appointments_count: number;
  total_expenses: number;
};

type Facility = { id: number; name: string; city: string; specialties?: string[] };
type DoctorOption = { role: string; specialty: string; availability: string; fee: number };
type Treatment = { id: string; name: string; name_hi: string; specialty?: string };
type CarePlanSummary = { id: number; title: string; treatment_id?: string; facility_id?: number | null };

const STATUS_LABELS: Record<string, { en: string; hi: string }> = {
  planned: { en: 'Planned', hi: 'योजनाबद्ध' },
  ongoing: { en: 'Ongoing', hi: 'जारी' },
  completed: { en: 'Completed', hi: 'पूर्ण' },
  paused: { en: 'Paused', hi: 'रोका गया' },
  cancelled: { en: 'Cancelled', hi: 'रद्द' },
};

const CONDITION_OPTIONS = [
  'Orthopedics / Joint & Bone',
  'Cardiology / Heart Care',
  'Ophthalmology / Eye Care',
  'General Medicine / Fever & Infection',
  'Neurology / Brain & Nerve',
  'Dermatology / Skin Care',
  'ENT / Ear, Nose & Throat',
  'Gynecology & Obstetrics',
  'Pediatrics',
  'Gastroenterology / Digestive',
  'Urology',
  'Dental Care',
];

const TITLE_PRESETS = [
  'Knee replacement treatment journey',
  'Cataract surgery & follow-up',
  'Cardiac consultation & diagnostics',
  'MRI / Diagnostic evaluation',
  'General specialist consultation',
];

export default function Journeys() {
  const { t, lang, pick } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const { healthcareContext } = useHealthcareContext();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [journeys, setJourneys] = useState<JourneyCard[]>([]);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [plans, setPlans] = useState<CarePlanSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const activeSpecialty = params.get('specialty') || healthcareContext.specialty || '';
  const initialTreatment = params.get('treatment') || healthcareContext.treatment || '';
  const initialHospital = params.get('hospital_id') || (healthcareContext.selected_hospital_id ? String(healthcareContext.selected_hospital_id) : '');
  const initialTitle = params.get('title') || (activeSpecialty ? `${activeSpecialty.replace(/_/g, ' ')} care journey${healthcareContext.selected_hospital_name ? ` at ${healthcareContext.selected_hospital_name}` : ''}` : '');
  const initialCondition = params.get('condition') || healthcareContext.condition || activeSpecialty || '';

  const [titleChoice, setTitleChoice] = useState(initialTitle ? '__custom__' : TITLE_PRESETS[0]);
  const [title, setTitle] = useState(initialTitle || TITLE_PRESETS[0]);
  const [conditionChoice, setConditionChoice] = useState(initialCondition ? '__custom__' : CONDITION_OPTIONS[0]);
  const [condition, setCondition] = useState(initialCondition || CONDITION_OPTIONS[0]);
  const [treatmentSlug, setTreatmentSlug] = useState(initialTreatment);
  const [hospitalId, setHospitalId] = useState(initialHospital);
  const [doctorChoice, setDoctorChoice] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [carePlanId, setCarePlanId] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expectedEndDate, setExpectedEndDate] = useState('');
  const [status, setStatus] = useState('planned');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    Promise.all([
      api<{ journeys: JourneyCard[] }>('/journeys'),
      api<{ items: Facility[] }>('/hospitals'),
      api<{ treatments: Treatment[] }>('/treatments'),
      api<{ plans: CarePlanSummary[] }>('/plans').catch(() => ({ plans: [] })),
    ])
      .then(([jData, hData, tData, pData]) => {
        setJourneys(jData.journeys || []);
        setFacilities(hData.items || []);
        setTreatments(tData.treatments || []);
        setPlans(pData.plans || []);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
        setLoading(false);
      });
  }, [user]);

  useEffect(() => {
    if (!hospitalId) {
      setDoctors([]);
      setDoctorChoice('');
      setDoctorName('');
      return;
    }
    api<{ facility: { doctors?: DoctorOption[] } }>(`/hospitals/${hospitalId}`)
      .then((res) => {
        const docs = res.facility?.doctors || [];
        setDoctors(docs);
        const preferredDoc = activeSpecialty ? docs.find((d) => d.specialty === activeSpecialty) : docs[0];
        const chosenDoc = preferredDoc || docs[0];
        if (chosenDoc) {
          setDoctorChoice(chosenDoc.role);
          setDoctorName(chosenDoc.role);
        } else {
          setDoctorChoice('__custom__');
        }
      })
      .catch(() => setDoctors([]));
  }, [hospitalId]);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const selectedFac = facilities.find((f) => String(f.id) === hospitalId);
      const created = await api<JourneyCard>('/journeys', {
        method: 'POST',
        body: {
          title,
          condition,
          treatment_slug: treatmentSlug,
          hospital_id: hospitalId ? Number(hospitalId) : null,
          hospital_name: selectedFac ? selectedFac.name : '',
          doctor_name: doctorName,
          care_plan_id: carePlanId ? Number(carePlanId) : null,
          start_date: startDate || null,
          expected_end_date: expectedEndDate || null,
          status,
          description,
        },
      });
      navigate(`/journeys/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (authLoading) return <div className="page"><Loading label={t('loading')} /></div>;
  if (!user) {
    return (
      <div className="page">
        <PageHead
          title={t('navJourneys')}
          body={
            lang === 'hi'
              ? 'परामर्श से लेकर रिकवरी तक अपने उपचार के चरण, अपॉइंटमेंट, दस्तावेज़ और खर्च ट्रैक करें।'
              : 'Track your treatment milestones, appointments, medical documents, and expenses from consultation to recovery.'
          }
        />
        <SignInPrompt
          message={lang === 'hi' ? 'उपचार यात्रा देखने और बनाने के लिए साइन इन करें।' : 'Sign in to create and manage your treatment journeys.'}
          next="/journeys"
        />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHead
        title={t('navJourneys')}
        body={
          lang === 'hi'
            ? 'परामर्श, जांच, उपचार, अपॉइंटमेंट, दस्तावेज़ और वास्तविक खर्च को एक ही जगह संभालें।'
            : 'Manage consultations, diagnostics, procedures, appointments, documents, and actual expenses in one place.'
        }
      />

      <div className="split plans-split">
        <form className="form-panel plans-form" onSubmit={create}>
          <h2 className="section-h">{lang === 'hi' ? 'नई उपचार यात्रा शुरू करें' : 'Create Treatment Journey'}</h2>

          <Field label={lang === 'hi' ? 'उपचार शीर्षक चुनें' : 'Treatment title'} htmlFor="j-title-select">
            <select
              id="j-title-select"
              className="select"
              value={titleChoice}
              onChange={(e) => {
                const v = e.target.value;
                setTitleChoice(v);
                if (v !== '__custom__') setTitle(v);
              }}
            >
              {TITLE_PRESETS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
              <option value="__custom__">{lang === 'hi' ? 'अन्य (स्वयं लिखें)...' : 'Custom title...'}</option>
            </select>
          </Field>

          {titleChoice === '__custom__' ? (
            <Field label={lang === 'hi' ? 'कस्टम शीर्षक' : 'Custom title'} htmlFor="j-title">
              <input
                id="j-title"
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={lang === 'hi' ? 'उदा. दाएँ घुटने का उपचार' : 'e.g. Right knee replacement'}
                required
                minLength={2}
                maxLength={160}
              />
            </Field>
          ) : null}

          <div className="form-row">
            <Field label={lang === 'hi' ? 'स्वास्थ्य स्थिति / विभाग' : 'Condition / specialty'} htmlFor="j-condition-sel">
              <select
                id="j-condition-sel"
                className="select"
                value={conditionChoice}
                onChange={(e) => {
                  const v = e.target.value;
                  setConditionChoice(v);
                  if (v !== '__custom__') setCondition(v);
                }}
              >
                {CONDITION_OPTIONS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
                <option value="__custom__">{lang === 'hi' ? 'अन्य...' : 'Other / Custom...'}</option>
              </select>
            </Field>
            <Field label={lang === 'hi' ? 'संबंधित अनुमान इलाज' : 'Reference treatment'} htmlFor="j-slug">
              <select
                id="j-slug"
                className="select"
                value={treatmentSlug}
                onChange={(e) => {
                  const slug = e.target.value;
                  setTreatmentSlug(slug);
                  const found = treatments.find((x) => x.id === slug);
                  if (found && titleChoice !== '__custom__') {
                    setTitle(`${found.name} journey`);
                    setTitleChoice('__custom__');
                  }
                }}
              >
                <option value="">{lang === 'hi' ? 'कोई नहीं' : 'None'}</option>
                {treatments.map((item) => (
                  <option key={item.id} value={item.id}>{pick(item.name, item.name_hi)}</option>
                ))}
              </select>
            </Field>
          </div>

          {conditionChoice === '__custom__' ? (
            <Field label={lang === 'hi' ? 'कस्टम स्थिति' : 'Custom condition'} htmlFor="j-condition">
              <input
                id="j-condition"
                className="input"
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
                maxLength={120}
              />
            </Field>
          ) : null}

          <div className="form-row">
            <Field label={lang === 'hi' ? 'अस्पताल' : 'Hospital'} htmlFor="j-hospital">
              <select id="j-hospital" className="select" value={hospitalId} onChange={(e) => setHospitalId(e.target.value)}>
                <option value="">{lang === 'hi' ? 'अस्पताल चुनें (वैकल्पिक)' : 'Select hospital (optional)'}</option>
                {facilities.map((f) => (
                  <option key={f.id} value={String(f.id)}>{f.name} ({f.city})</option>
                ))}
              </select>
            </Field>

            <Field label={lang === 'hi' ? 'डॉक्टर चुनें' : 'Doctor'} htmlFor="j-doctor-sel">
              <select
                id="j-doctor-sel"
                className="select"
                value={doctorChoice}
                onChange={(e) => {
                  const v = e.target.value;
                  setDoctorChoice(v);
                  if (v !== '__custom__') setDoctorName(v);
                }}
              >
                <option value="">{lang === 'hi' ? 'डॉक्टर चुनें (वैकल्पिक)' : 'Select doctor (optional)'}</option>
                {doctors.map((d, idx) => (
                  <option key={idx} value={d.role}>
                    {d.role} ({d.specialty.replace(/_/g, ' ')})
                  </option>
                ))}
                <option value="__custom__">{lang === 'hi' ? 'अन्य डॉक्टर का नाम लिखें...' : 'Other doctor name...'}</option>
              </select>
            </Field>
          </div>

          {doctorChoice === '__custom__' ? (
            <Field label={lang === 'hi' ? 'डॉक्टर का नाम' : 'Doctor name'} htmlFor="j-doctor">
              <input
                id="j-doctor"
                className="input"
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                placeholder={lang === 'hi' ? 'उदा. डॉ. शर्मा' : 'e.g. Dr. Sharma'}
                maxLength={120}
              />
            </Field>
          ) : null}

          <div className="form-row">
            <Field label={lang === 'hi' ? 'आरंभ तिथि' : 'Start date'} htmlFor="j-start">
              <input id="j-start" type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </Field>
            <Field label={lang === 'hi' ? 'अपेक्षित समाप्ति तिथि' : 'Expected completion'} htmlFor="j-end">
              <input id="j-end" type="date" className="input" value={expectedEndDate} onChange={(e) => setExpectedEndDate(e.target.value)} />
            </Field>
          </div>

          <div className="form-row">
            <Field label={lang === 'hi' ? 'स्थिति' : 'Status'} htmlFor="j-status">
              <select id="j-status" className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
                {Object.entries(STATUS_LABELS).map(([val, lbl]) => (
                  <option key={val} value={val}>{lang === 'hi' ? lbl.hi : lbl.en}</option>
                ))}
              </select>
            </Field>
            <Field label={lang === 'hi' ? 'केयर प्लान जोड़ें (वैकल्पिक)' : 'Link care plan (optional)'} htmlFor="j-plan">
              <select id="j-plan" className="select" value={carePlanId} onChange={(e) => setCarePlanId(e.target.value)}>
                <option value="">{lang === 'hi' ? 'कोई नहीं' : 'None'}</option>
                {plans.map((p) => (
                  <option key={p.id} value={String(p.id)}>{p.title}</option>
                ))}
              </select>
            </Field>
          </div>

          <Field label={lang === 'hi' ? 'विवरण (वैकल्पिक)' : 'Description (optional)'} htmlFor="j-desc">
            <textarea
              id="j-desc"
              className="textarea"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={lang === 'hi' ? 'उपचार या लक्षण से जुड़े मुख्य नोट्स...' : 'Optional notes about diagnosis or doctor advice...'}
              maxLength={2000}
            />
          </Field>

          <ErrorNote message={error} />
          <button type="submit" className="btn btn-primary btn-big" disabled={busy}>
            {busy ? t('loading') : (lang === 'hi' ? 'उपचार यात्रा बनाएँ' : 'Create Journey')}
          </button>
        </form>

        <section className="plans-list-col" aria-live="polite">
          <h2 className="section-h">
            {lang === 'hi' ? 'आपकी उपचार यात्राएँ' : 'Your Treatment Journeys'} ({journeys.length})
          </h2>
          {loading ? <Loading label={t('loading')} /> : null}
          {!loading && journeys.length === 0 ? (
            <p className="empty-note">
              {lang === 'hi'
                ? 'अभी कोई उपचार यात्रा नहीं है। बाईं ओर फ़ॉर्म से अपनी पहली यात्रा शुरू करें।'
                : 'No treatment journeys yet. Select options on the left to create your first journey.'}
            </p>
          ) : null}

          <div style={{ display: 'grid', gap: 14 }}>
            {journeys.map((j) => {
              const st = STATUS_LABELS[j.status] || { en: j.status, hi: j.status };
              return (
                <Link key={j.id} to={`/journeys/${j.id}`} className="tj-card" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <strong style={{ fontSize: '1.08rem' }}>{j.title}</strong>
                      <p className="hint" style={{ margin: '4px 0 0' }}>
                        {j.hospital_name || (lang === 'hi' ? 'अस्पताल चयनित नहीं' : 'No hospital selected')}
                        {j.doctor_name ? ` • ${j.doctor_name}` : ''}
                        {j.start_date ? ` • ${j.start_date}` : ''}
                      </p>
                    </div>
                    <span className="tag">{lang === 'hi' ? st.hi : st.en}</span>
                  </div>

                  <div style={{ marginTop: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: 4 }}>
                      <span>{lang === 'hi' ? 'प्रगति' : 'Progress'}: {j.milestones_completed}/{j.milestones_total}</span>
                      <strong>{j.progress_percent}%</strong>
                    </div>
                    <div className="meter-track" style={{ height: 7 }}>
                      <div className="meter-fill" style={{ width: `${clampPercent(j.progress_percent)}%` }} />
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginTop: 12, fontSize: '0.86rem' }}>
                    <span>
                      {j.next_milestone
                        ? `${lang === 'hi' ? 'अगला चरण' : 'Next'}: ${j.next_milestone.title}${j.next_milestone.scheduled_date ? ` (${j.next_milestone.scheduled_date})` : ''}`
                        : (lang === 'hi' ? 'कोई आगामी चरण नहीं' : 'No upcoming milestone')}
                    </span>
                    <strong>{lang === 'hi' ? 'कुल खर्च' : 'Spent'}: {formatINR(j.total_expenses)}</strong>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </div>

      <TrustDisclaimer lang={lang} />
    </div>
  );
}
