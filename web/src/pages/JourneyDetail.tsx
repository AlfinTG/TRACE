import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { SignInPrompt } from '../components/Shell';
import { ErrorNote, Field, Loading, TrustDisclaimer } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { clampPercent, formatINR } from '../lib/logic';
import { useAuth } from '../state';

type Milestone = {
  id: number;
  title: string;
  description: string;
  category: string;
  scheduled_date: string | null;
  completed_at: string | null;
  status: string;
  notes: string;
};

type Appointment = {
  id: number;
  doctor_name: string;
  hospital_name: string;
  appointment_date: string;
  appointment_time: string;
  appointment_type: string;
  notes: string;
  status: string;
};

type Expense = {
  id: number;
  milestone_id: number | null;
  title: string;
  category: string;
  amount: number;
  expense_date: string;
  description: string;
};

type ExpenseSummary = {
  total_actual: number;
  count: number;
  by_category: { category: string; amount: number }[];
  estimate: { treatment_slug: string; city: string; low: number; mid: number; high: number; disclaimer: string } | null;
  difference_from_mid: number | null;
};

type JourneyDoc = {
  id: number;
  milestone_id: number | null;
  title: string;
  document_type: string;
  document_reference: string;
  file_name: string;
  file_size: number;
  is_uploaded_file: boolean;
  created_at: string | null;
};

type Journey = {
  id: number;
  title: string;
  condition: string;
  treatment_slug: string;
  hospital_id: number | null;
  hospital_name: string;
  doctor_name: string;
  care_plan_id: number | null;
  description: string;
  start_date: string | null;
  expected_end_date: string | null;
  status: string;
  progress_percent: number;
  milestones_completed: number;
  milestones_total: number;
  milestones: Milestone[];
  appointments: Appointment[];
  expenses: Expense[];
  expense_summary: ExpenseSummary;
  documents: JourneyDoc[];
};

const MILESTONE_CATEGORIES = [
  ['initial_consultation', 'Initial consultation'],
  ['diagnostic_tests', 'Diagnostic tests'],
  ['blood_tests_scans', 'Blood tests & scans'],
  ['specialist_consultation', 'Specialist consultation'],
  ['treatment_procedure', 'Treatment procedure'],
  ['hospital_admission', 'Hospital admission'],
  ['surgery', 'Surgery'],
  ['medication', 'Medication'],
  ['follow_up_consultation', 'Follow-up consultation'],
  ['recovery_rehab', 'Recovery & rehabilitation'],
];

const EXPENSE_CATEGORIES = [
  ['consultation_fees', 'Consultation fees'],
  ['diagnostic_tests', 'Diagnostic tests'],
  ['medicines', 'Medicines'],
  ['hospitalisation', 'Hospitalisation'],
  ['surgery_procedures', 'Surgery / procedures'],
  ['medical_equipment', 'Medical equipment'],
  ['follow_up_consultations', 'Follow-up consultations'],
  ['other', 'Other expenses'],
];

const EXPENSE_PRESETS = [
  'Doctor Consultation Fee',
  'Blood & Lab Tests',
  'MRI / CT / X-Ray Scan',
  'Pharmacy & Medicines',
  'Hospital Admission & Room',
  'Procedure / Surgery Charge',
  'Follow-up Visit',
];

const APPOINTMENT_TYPES = [
  'Initial Consultation',
  'Diagnostic Review',
  'Pre-op Assessment',
  'Procedure / Surgery',
  'Follow-up Consultation',
];

const DOC_TYPES = [
  ['prescription', 'Prescription'],
  ['blood_test_report', 'Blood test report'],
  ['mri_ct_scan', 'MRI / CT scan report'],
  ['xray_report', 'X-ray report'],
  ['discharge_summary', 'Discharge summary'],
  ['medical_bill', 'Medical bill'],
  ['doctor_recommendation', 'Doctor recommendation'],
  ['other', 'Other'],
];

const DOC_PRESETS = [
  'Doctor Prescription',
  'CBC Blood Test Report',
  'MRI / CT Scan Report',
  'Hospital Discharge Summary',
  'Itemized Hospital Bill',
];

export default function JourneyDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const { user, loading: authLoading } = useAuth();

  const [journey, setJourney] = useState<Journey | null>(null);
  const [hospitalDoctors, setHospitalDoctors] = useState<{ role: string; specialty: string }[]>([]);
  const [tab, setTab] = useState<'overview' | 'timeline' | 'appointments' | 'documents' | 'expenses'>('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Milestone form (selectable options)
  const [msCategory, setMsCategory] = useState('initial_consultation');
  const [msTitleChoice, setMsTitleChoice] = useState('Initial consultation');
  const [msTitle, setMsTitle] = useState('Initial consultation');
  const [msDate, setMsDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [msDesc, setMsDesc] = useState('');

  // Appointment form (selectable options)
  const [apDoctorChoice, setApDoctorChoice] = useState('');
  const [apDoctor, setApDoctor] = useState('');
  const [apHospital, setApHospital] = useState('');
  const [apDate, setApDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [apTime, setApTime] = useState('10:30 AM');
  const [apType, setApType] = useState(APPOINTMENT_TYPES[0]);
  const [apNotes, setApNotes] = useState('');

  // Expense form (selectable options)
  const [exTitleChoice, setExTitleChoice] = useState(EXPENSE_PRESETS[0]);
  const [exTitle, setExTitle] = useState(EXPENSE_PRESETS[0]);
  const [exCategory, setExCategory] = useState('consultation_fees');
  const [exAmount, setExAmount] = useState('1000');
  const [exDate, setExDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [exMilestoneId, setExMilestoneId] = useState('');
  const [exDesc, setExDesc] = useState('');

  // Document form (selectable options)
  const [docTitleChoice, setDocTitleChoice] = useState(DOC_PRESETS[0]);
  const [docTitle, setDocTitle] = useState(DOC_PRESETS[0]);
  const [docType, setDocType] = useState('prescription');
  const [docMilestoneId, setDocMilestoneId] = useState('');
  const [docRef, setDocRef] = useState('report:trace-sample');

  async function loadJourney() {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api<Journey>(`/journeys/${id}`);
      setJourney(data);
      setApHospital((prev) => prev || data.hospital_name || '');
      if (data.hospital_id) {
        api<{ facility: { doctors?: { role: string; specialty: string }[] } }>(`/hospitals/${data.hospital_id}`)
          .then((res) => {
            const docs = res.facility?.doctors || [];
            setHospitalDoctors(docs);
            const defaultDoc = data.doctor_name || docs[0]?.role || 'Consulting Specialist';
            setApDoctor((prev) => prev || defaultDoc);
            setApDoctorChoice((prev) => prev || defaultDoc);
          })
          .catch(() => {
            const fallback = data.doctor_name || 'Consulting Specialist';
            setApDoctor((prev) => prev || fallback);
            setApDoctorChoice((prev) => prev || fallback);
          });
      } else {
        const fallback = data.doctor_name || 'Consulting Specialist';
        setApDoctor((prev) => prev || fallback);
        setApDoctorChoice((prev) => prev || fallback);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (user && id) void loadJourney();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, id]);

  async function mutate(path: string, method: string, body?: unknown, msg?: string) {
    if (!id) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api(`/journeys/${id}${path}`, { method, body });
      await loadJourney();
      if (msg) setMessage(msg);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function addMilestone(e: FormEvent) {
    e.preventDefault();
    await mutate('/milestones', 'POST', { title: msTitle, category: msCategory, scheduled_date: msDate || null, description: msDesc }, 'Milestone added.');
    setMsDesc('');
  }

  async function addAppointment(e: FormEvent) {
    e.preventDefault();
    await mutate('/appointments', 'POST', { doctor_name: apDoctor, hospital_name: apHospital, appointment_date: apDate, appointment_time: apTime, appointment_type: apType, notes: apNotes }, 'Appointment scheduled.');
    setApNotes('');
  }

  async function addExpense(e: FormEvent) {
    e.preventDefault();
    await mutate('/expenses', 'POST', { title: exTitle, category: exCategory, amount: Number(exAmount || 0), expense_date: exDate, milestone_id: exMilestoneId ? Number(exMilestoneId) : null, description: exDesc }, 'Expense recorded.');
    setExDesc('');
  }

  async function linkDocument(e: FormEvent) {
    e.preventDefault();
    await mutate('/documents', 'POST', { title: docTitle, document_type: docType, milestone_id: docMilestoneId ? Number(docMilestoneId) : null, document_reference: docRef }, 'Document linked.');
  }

  function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !id) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : btoa(result);
      await mutate('/documents/upload', 'POST', {
        title: docTitle.trim() || file.name,
        document_type: docType,
        milestone_id: docMilestoneId ? Number(docMilestoneId) : null,
        file_name: file.name,
        mime_type: file.type || 'application/octet-stream',
        content_base64: base64,
      }, 'Document uploaded securely.');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  async function deleteJourney() {
    if (!id || !window.confirm(lang === 'hi' ? 'क्या आप वाकई यह उपचार यात्रा हटाना चाहते हैं?' : 'Delete this treatment journey permanently?')) return;
    setBusy(true);
    try {
      await api(`/journeys/${id}`, { method: 'DELETE' });
      navigate('/journeys');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete journey.');
      setBusy(false);
    }
  }

  if (authLoading || loading) return <div className="page"><Loading label={t('loading')} /></div>;
  if (!user) return <div className="page"><SignInPrompt message={lang === 'hi' ? 'उपचार यात्रा देखने के लिए साइन इन करें।' : 'Sign in to view this treatment journey.'} next={`/journeys/${id}`} /></div>;
  if (!journey) return <div className="page"><ErrorNote message={error || 'Journey not found.'} /><Link to="/journeys" className="text-link">Back to journeys</Link></div>;

  const upcomingMs = journey.milestones.filter((m) => m.status === 'upcoming' || m.status === 'in_progress');
  const completedMs = journey.milestones.filter((m) => m.status === 'completed');
  const upcomingAppts = journey.appointments.filter((a) => a.status === 'scheduled' || a.status === 'rescheduled');

  return (
    <div className="page">
      <Link to="/journeys" className="text-link back-link">
        {lang === 'hi' ? '← सभी उपचार यात्राएँ' : '← Back to Treatment Journeys'}
      </Link>

      <header className="plan-head">
        <div>
          <h1 className="page-title" style={{ textTransform: 'capitalize' }}>{journey.title}</h1>
          <p className="page-sub">
            {journey.condition ? `${journey.condition.replace(/_/g, ' ')} • ` : ''}
            {journey.hospital_name || 'No hospital'}
            {journey.doctor_name ? ` • ${journey.doctor_name}` : ''}
            {journey.start_date ? ` • Start: ${journey.start_date}` : ''}
          </p>
        </div>
        <div className="tj-head-actions">
          <select
            aria-label="Journey status"
            className="select"
            value={journey.status}
            disabled={busy}
            onChange={(e) => void mutate('/status', 'PATCH', { status: e.target.value }, 'Status updated.')}
          >
            <option value="planned">Planned</option>
            <option value="ongoing">Ongoing</option>
            <option value="completed">Completed</option>
            <option value="paused">Paused</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <button type="button" className="btn btn-ghost btn-small btn-danger-ghost" onClick={deleteJourney} disabled={busy}>
            {lang === 'hi' ? 'यात्रा हटाएँ' : 'Delete'}
          </button>
        </div>
      </header>

      <ErrorNote message={error} />
      {message ? <p className="ok-note" role="status">{message}</p> : null}

      <div className="tj-tabs">
        {(['overview', 'timeline', 'appointments', 'documents', 'expenses'] as const).map((k) => (
          <button
            key={k}
            type="button"
            className={`btn btn-small ${tab === k ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setTab(k)}
          >
            {k.charAt(0).toUpperCase() + k.slice(1)}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <div style={{ display: 'grid', gap: 18 }}>
          <section className="tj-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong>Progress ({journey.milestones_completed}/{journey.milestones_total} milestones)</strong>
              <strong>{journey.progress_percent}%</strong>
            </div>
            <div className="meter-track" style={{ height: 10 }}>
              <div className="meter-fill" style={{ width: `${clampPercent(journey.progress_percent)}%` }} />
            </div>
            {journey.description ? <p className="hint" style={{ marginTop: 12 }}>{journey.description}</p> : null}
          </section>

          <div className="tj-stat-grid">
            <div className="tj-stat-card"><p className="stat-num">{upcomingMs.length}</p><p className="stat-label">Upcoming milestones</p></div>
            <div className="tj-stat-card"><p className="stat-num">{completedMs.length}</p><p className="stat-label">Completed milestones</p></div>
            <div className="tj-stat-card"><p className="stat-num">{upcomingAppts.length}</p><p className="stat-label">Upcoming appointments</p></div>
            <div className="tj-stat-card"><p className="stat-num">{formatINR(journey.expense_summary.total_actual)}</p><p className="stat-label">Total expenses</p></div>
          </div>

          {journey.expense_summary.estimate ? (
            <section className="tj-card">
              <h2 className="section-h">Indicative Estimate vs Actual Spending</h2>
              <p>
                Indicative range ({journey.expense_summary.estimate.city}):{' '}
                <strong>{formatINR(journey.expense_summary.estimate.low)} – {formatINR(journey.expense_summary.estimate.high)}</strong>{' '}
                (mid {formatINR(journey.expense_summary.estimate.mid)}) • Actual spent: <strong>{formatINR(journey.expense_summary.total_actual)}</strong>
              </p>
              <p className="hint">{journey.expense_summary.estimate.disclaimer}</p>
            </section>
          ) : null}
        </div>
      ) : null}

      {tab === 'timeline' ? (
        <div className="split plans-split">
          <form className="form-panel" onSubmit={addMilestone}>
            <h2 className="section-h">Add Milestone</h2>
            <Field label="Category" htmlFor="ms-cat">
              <select
                id="ms-cat"
                className="select"
                value={msCategory}
                onChange={(e) => {
                  const val = e.target.value;
                  setMsCategory(val);
                  const found = MILESTONE_CATEGORIES.find(([k]) => k === val);
                  if (found && msTitleChoice !== '__custom__') {
                    setMsTitleChoice(found[1]);
                    setMsTitle(found[1]);
                  }
                }}
              >
                {MILESTONE_CATEGORIES.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
              </select>
            </Field>
            <Field label="Milestone title" htmlFor="ms-title-sel">
              <select
                id="ms-title-sel"
                className="select"
                value={msTitleChoice}
                onChange={(e) => {
                  const v = e.target.value;
                  setMsTitleChoice(v);
                  if (v !== '__custom__') setMsTitle(v);
                }}
              >
                {MILESTONE_CATEGORIES.map(([, lbl]) => <option key={lbl} value={lbl}>{lbl}</option>)}
                <option value="__custom__">Custom title...</option>
              </select>
            </Field>
            {msTitleChoice === '__custom__' ? (
              <Field label="Custom title" htmlFor="ms-title">
                <input id="ms-title" className="input" value={msTitle} onChange={(e) => setMsTitle(e.target.value)} required minLength={2} />
              </Field>
            ) : null}
            <Field label="Scheduled date" htmlFor="ms-date">
              <input id="ms-date" type="date" className="input" value={msDate} onChange={(e) => setMsDate(e.target.value)} />
            </Field>
            <Field label="Notes (optional)" htmlFor="ms-desc">
              <textarea id="ms-desc" className="textarea" rows={2} value={msDesc} onChange={(e) => setMsDesc(e.target.value)} />
            </Field>
            <button type="submit" className="btn btn-primary" disabled={busy}>Add milestone</button>
          </form>

          <section style={{ display: 'grid', gap: 12 }}>
            <h2 className="section-h">Treatment Timeline ({journey.milestones.length})</h2>
            {journey.milestones.length === 0 ? <p className="empty-note">No milestones yet.</p> : null}
            {journey.milestones.map((m) => (
              <div key={m.id} className="tj-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong>{m.title}</strong>
                    <p className="hint" style={{ margin: '2px 0' }}>{m.category.replace(/_/g, ' ')} {m.scheduled_date ? `• ${m.scheduled_date}` : ''}</p>
                    {m.description ? <p style={{ margin: '6px 0 0', fontSize: '0.9rem' }}>{m.description}</p> : null}
                  </div>
                  <span className="tag">{m.status}</span>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                  {m.status !== 'completed' ? (
                    <button type="button" className="btn btn-primary btn-small" onClick={() => void mutate(`/milestones/${m.id}/complete`, 'POST')}>Mark completed</button>
                  ) : null}
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => void mutate(`/milestones/${m.id}`, 'PATCH', { status: 'skipped' })}>Skip</button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => void mutate(`/milestones/${m.id}`, 'PATCH', { status: 'cancelled' })}>Cancel</button>
                  <button type="button" className="btn btn-ghost btn-small btn-danger-ghost" onClick={() => void mutate(`/milestones/${m.id}`, 'DELETE')}>Delete</button>
                </div>
              </div>
            ))}
          </section>
        </div>
      ) : null}

      {tab === 'appointments' ? (
        <div className="split plans-split">
          <form className="form-panel" onSubmit={addAppointment}>
            <h2 className="section-h">Add Appointment</h2>
            <Field label="Doctor" htmlFor="ap-doc-sel">
              <select
                id="ap-doc-sel"
                className="select"
                value={apDoctorChoice}
                onChange={(e) => {
                  const v = e.target.value;
                  setApDoctorChoice(v);
                  if (v !== '__custom__') setApDoctor(v);
                }}
              >
                {journey.doctor_name ? <option value={journey.doctor_name}>{journey.doctor_name}</option> : null}
                {hospitalDoctors.map((d, i) => (
                  <option key={i} value={d.role}>{d.role} ({d.specialty.replace(/_/g, ' ')})</option>
                ))}
                <option value="Consulting Specialist">Consulting Specialist</option>
                <option value="__custom__">Other doctor name...</option>
              </select>
            </Field>
            {apDoctorChoice === '__custom__' ? (
              <Field label="Custom doctor name" htmlFor="ap-doc">
                <input id="ap-doc" className="input" value={apDoctor} onChange={(e) => setApDoctor(e.target.value)} required minLength={2} />
              </Field>
            ) : null}
            <Field label="Hospital / clinic" htmlFor="ap-hosp">
              <input id="ap-hosp" className="input" value={apHospital} onChange={(e) => setApHospital(e.target.value)} />
            </Field>
            <div className="form-row">
              <Field label="Date" htmlFor="ap-date">
                <input id="ap-date" type="date" className="input" value={apDate} onChange={(e) => setApDate(e.target.value)} required />
              </Field>
              <Field label="Time slot" htmlFor="ap-time">
                <select id="ap-time" className="select" value={apTime} onChange={(e) => setApTime(e.target.value)}>
                  {['09:00 AM', '10:30 AM', '12:00 PM', '03:00 PM', '05:30 PM'].map((slot) => (
                    <option key={slot} value={slot}>{slot}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Appointment type" htmlFor="ap-type">
              <select id="ap-type" className="select" value={apType} onChange={(e) => setApType(e.target.value)}>
                {APPOINTMENT_TYPES.map((tOpt) => <option key={tOpt} value={tOpt}>{tOpt}</option>)}
              </select>
            </Field>
            <Field label="Notes (optional)" htmlFor="ap-notes">
              <textarea id="ap-notes" className="textarea" rows={2} value={apNotes} onChange={(e) => setApNotes(e.target.value)} />
            </Field>
            <button type="submit" className="btn btn-primary" disabled={busy}>Schedule appointment</button>
          </form>

          <section style={{ display: 'grid', gap: 12 }}>
            <h2 className="section-h">Appointments ({journey.appointments.length})</h2>
            {journey.appointments.length === 0 ? <p className="empty-note">No appointments scheduled.</p> : null}
            {journey.appointments.map((a) => (
              <div key={a.id} className="tj-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong>{a.doctor_name}</strong> ({a.appointment_type})
                    <p className="hint" style={{ margin: '2px 0' }}>{a.hospital_name || 'Clinic'} • {a.appointment_date} {a.appointment_time}</p>
                    {a.notes ? <p style={{ margin: '6px 0 0', fontSize: '0.9rem' }}>{a.notes}</p> : null}
                  </div>
                  <span className="tag">{a.status}</span>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                  <button type="button" className="btn btn-primary btn-small" onClick={() => void mutate(`/appointments/${a.id}`, 'PATCH', { status: 'completed' })}>Completed</button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => void mutate(`/appointments/${a.id}`, 'PATCH', { status: 'rescheduled' })}>Reschedule</button>
                  <button type="button" className="btn btn-ghost btn-small btn-danger-ghost" onClick={() => void mutate(`/appointments/${a.id}`, 'DELETE')}>Cancel</button>
                </div>
              </div>
            ))}
          </section>
        </div>
      ) : null}

      {tab === 'documents' ? (
        <div className="split plans-split">
          <div className="form-panel" style={{ display: 'grid', gap: 12 }}>
            <h2 className="section-h">Medical Documents</h2>
            <Field label="Document title" htmlFor="doc-title-sel">
              <select
                id="doc-title-sel"
                className="select"
                value={docTitleChoice}
                onChange={(e) => {
                  const v = e.target.value;
                  setDocTitleChoice(v);
                  if (v !== '__custom__') setDocTitle(v);
                }}
              >
                {DOC_PRESETS.map((d) => <option key={d} value={d}>{d}</option>)}
                <option value="__custom__">Custom document title...</option>
              </select>
            </Field>
            {docTitleChoice === '__custom__' ? (
              <Field label="Custom title" htmlFor="doc-title">
                <input id="doc-title" className="input" value={docTitle} onChange={(e) => setDocTitle(e.target.value)} />
              </Field>
            ) : null}
            <Field label="Document type" htmlFor="doc-type">
              <select id="doc-type" className="select" value={docType} onChange={(e) => setDocType(e.target.value)}>
                {DOC_TYPES.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
              </select>
            </Field>
            <Field label="Milestone (optional)" htmlFor="doc-ms">
              <select id="doc-ms" className="select" value={docMilestoneId} onChange={(e) => setDocMilestoneId(e.target.value)}>
                <option value="">None</option>
                {journey.milestones.map((m) => <option key={m.id} value={String(m.id)}>{m.title}</option>)}
              </select>
            </Field>
            <div>
              <label className="btn btn-primary" style={{ display: 'inline-block', cursor: 'pointer' }}>
                Upload Private File (.pdf, .txt, .csv, .jpg, .png)
                <input type="file" accept=".txt,.csv,.json,.pdf,.png,.jpg,.jpeg" onChange={handleFileUpload} style={{ display: 'none' }} />
              </label>
            </div>
            <form onSubmit={linkDocument} style={{ display: 'grid', gap: 10, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
              <Field label="Or associate existing report reference" htmlFor="doc-ref">
                <select id="doc-ref" className="select" value={docRef} onChange={(e) => setDocRef(e.target.value)}>
                  <option value="report:cbc-sample">CBC Blood Report Reference</option>
                  <option value="report:lipid-sample">Lipid / Sugar Report Reference</option>
                  <option value="report:prescription-rx">Prescription Record</option>
                </select>
              </Field>
              <button type="submit" className="btn btn-ghost btn-small" disabled={busy}>Associate reference</button>
            </form>
          </div>

          <section style={{ display: 'grid', gap: 12 }}>
            <h2 className="section-h">Associated Documents ({journey.documents.length})</h2>
            {journey.documents.length === 0 ? <p className="empty-note">No documents attached yet.</p> : null}
            {journey.documents.map((d) => (
              <div key={d.id} className="tj-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <strong>{d.title}</strong>
                  <p className="hint" style={{ margin: '2px 0' }}>{d.document_type.replace(/_/g, ' ')} {d.file_name ? `• ${d.file_name}` : `• ${d.document_reference}`}</p>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {d.is_uploaded_file ? (
                    <a href={`/api/journeys/${journey.id}/documents/${d.id}/download`} className="btn btn-ghost btn-small" download>Download</a>
                  ) : null}
                  <button type="button" className="btn btn-ghost btn-small btn-danger-ghost" onClick={() => void mutate(`/documents/${d.id}`, 'DELETE')}>Remove</button>
                </div>
              </div>
            ))}
          </section>
        </div>
      ) : null}

      {tab === 'expenses' ? (
        <div className="split plans-split">
          <form className="form-panel" onSubmit={addExpense}>
            <h2 className="section-h">Add Expense</h2>
            <Field label="Expense item" htmlFor="ex-title-sel">
              <select
                id="ex-title-sel"
                className="select"
                value={exTitleChoice}
                onChange={(e) => {
                  const v = e.target.value;
                  setExTitleChoice(v);
                  if (v !== '__custom__') setExTitle(v);
                }}
              >
                {EXPENSE_PRESETS.map((p) => <option key={p} value={p}>{p}</option>)}
                <option value="__custom__">Custom expense...</option>
              </select>
            </Field>
            {exTitleChoice === '__custom__' ? (
              <Field label="Custom expense title" htmlFor="ex-title">
                <input id="ex-title" className="input" value={exTitle} onChange={(e) => setExTitle(e.target.value)} required />
              </Field>
            ) : null}
            <div className="form-row">
              <Field label="Category" htmlFor="ex-cat">
                <select id="ex-cat" className="select" value={exCategory} onChange={(e) => setExCategory(e.target.value)}>
                  {EXPENSE_CATEGORIES.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                </select>
              </Field>
              <Field label="Amount (INR)" htmlFor="ex-amt">
                <input id="ex-amt" className="input" inputMode="numeric" value={exAmount} onChange={(e) => setExAmount(e.target.value.replace(/[^\d]/g, ''))} required />
              </Field>
            </div>
            <div className="form-row">
              <Field label="Date" htmlFor="ex-date">
                <input id="ex-date" type="date" className="input" value={exDate} onChange={(e) => setExDate(e.target.value)} required />
              </Field>
              <Field label="Milestone (optional)" htmlFor="ex-ms">
                <select id="ex-ms" className="select" value={exMilestoneId} onChange={(e) => setExMilestoneId(e.target.value)}>
                  <option value="">None</option>
                  {journey.milestones.map((m) => <option key={m.id} value={String(m.id)}>{m.title}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Description (optional)" htmlFor="ex-desc">
              <input id="ex-desc" className="input" value={exDesc} onChange={(e) => setExDesc(e.target.value)} />
            </Field>
            <button type="submit" className="btn btn-primary" disabled={busy}>Add expense</button>
          </form>

          <section style={{ display: 'grid', gap: 14 }}>
            <div className="tj-card">
              <h2 className="section-h">Expense Summary: {formatINR(journey.expense_summary.total_actual)}</h2>
              {journey.expense_summary.by_category.length ? (
                <ul className="admin-bars" style={{ marginTop: 10 }}>
                  {journey.expense_summary.by_category.map((row) => (
                    <li key={row.category}>
                      <span className="admin-bar-label">{row.category.replace(/_/g, ' ')}</span>
                      <div className="admin-bar"><i style={{ width: `${Math.round((row.amount / Math.max(1, journey.expense_summary.total_actual)) * 100)}%` }} /></div>
                      <strong>{formatINR(row.amount)}</strong>
                    </li>
                  ))}
                </ul>
              ) : <p className="empty-note">No expenses recorded yet.</p>}
            </div>

            <div className="tj-card">
              <h2 className="section-h">Expense History ({journey.expenses.length})</h2>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Title</th><th>Category</th><th>Date</th><th>Amount</th><th></th></tr></thead>
                  <tbody>
                    {journey.expenses.map((ex) => (
                      <tr key={ex.id}>
                        <td>{ex.title}</td>
                        <td>{ex.category.replace(/_/g, ' ')}</td>
                        <td>{ex.expense_date}</td>
                        <td className="num">{formatINR(ex.amount)}</td>
                        <td>
                          <button type="button" className="btn btn-ghost btn-small btn-danger-ghost" onClick={() => void mutate(`/expenses/${ex.id}`, 'DELETE')}>Delete</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      ) : null}

      <TrustDisclaimer lang={lang} />
    </div>
  );
}
