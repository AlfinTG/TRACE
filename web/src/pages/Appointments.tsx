import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorNote, Loading } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { useAuth, useHealthcareContext } from '../state';

type FamilyMember = { id: number; full_name: string; relation: string; consent_granted?: boolean };
type HospitalOption = { id: number; name: string; city: string; area: string };
type AppointmentItem = {
  id: number;
  family_member_id: number | null;
  family_member_name: string;
  hospital_id: number | null;
  hospital_name: string;
  doctor_name: string;
  specialty: string;
  preferred_date: string;
  preferred_time: string;
  appointment_type: string;
  status: string;
  booking_mode: string;
  preparation_questions: string[];
  notes: string;
  external_contact: string;
  reminders: { id: number; remind_at: string; status: string; message: string }[];
};

function makeIdempotencyKey() {
  return `appt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export default function Appointments() {
  const { user, loading: authLoading } = useAuth();
  const { healthcareContext } = useHealthcareContext();
  const [params] = useSearchParams();
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [integrationNote, setIntegrationNote] = useState('');

  const [form, setForm] = useState({
    family_member_id: healthcareContext.selected_family_member_id ? String(healthcareContext.selected_family_member_id) : '',
    hospital_id: params.get('hospital_id') || (healthcareContext.selected_hospital_id ? String(healthcareContext.selected_hospital_id) : ''),
    doctor_name: healthcareContext.selected_doctor || '',
    specialty: params.get('specialty') || healthcareContext.specialty || 'cardiology',
    preferred_date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
    preferred_time: '10:30',
    appointment_type: 'in_person',
    notes: healthcareContext.user_objective ? `Context: ${healthcareContext.user_objective}` : '',
  });
  const [idempKey, setIdempKey] = useState(makeIdempotencyKey);
  const [rescheduleId, setRescheduleId] = useState<number | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('11:00');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function loadAll() {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      const [apptsRes, famRes, hospRes] = await Promise.all([
        api<{ appointments: AppointmentItem[]; integration_note: string }>('/appointments'),
        api<{ members: FamilyMember[] }>('/profile/family'),
        api<{ items: HospitalOption[] }>('/hospitals?limit=25'),
      ]);
      setAppointments(apptsRes.appointments || []);
      setIntegrationNote(apptsRes.integration_note || '');
      setMembers(famRes.members || []);
      setHospitals(hospRes.items || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load appointments.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (user) void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function handleRequest(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      await api('/appointments', {
        method: 'POST',
        body: {
          family_member_id: form.family_member_id ? Number(form.family_member_id) : null,
          hospital_id: form.hospital_id ? Number(form.hospital_id) : null,
          doctor_name: form.doctor_name.trim() || 'Consulting Specialist',
          specialty: form.specialty,
          preferred_date: form.preferred_date,
          preferred_time: form.preferred_time,
          appointment_type: form.appointment_type,
          notes: form.notes.trim(),
          idempotency_key: idempKey,
        },
      });
      setIdempKey(makeIdempotencyKey());
      setForm((p) => ({ ...p, doctor_name: '', notes: '' }));
      setStatusMsg('Appointment request saved with reminder & pre-visit checklist.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save appointment request.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(id: number) {
    if (!window.confirm('Cancel this appointment request?')) return;
    try {
      await api(`/appointments/${id}/cancel`, { method: 'POST' });
      setStatusMsg('Appointment cancelled.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Cancel failed.');
    }
  }

  async function handleRescheduleSave(id: number) {
    if (!rescheduleDate) return;
    try {
      await api(`/appointments/${id}`, {
        method: 'PATCH',
        body: { preferred_date: rescheduleDate, preferred_time: rescheduleTime },
      });
      setRescheduleId(null);
      setStatusMsg('Appointment rescheduled.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Reschedule failed.');
    }
  }

  if (authLoading) return <div className="page"><Loading label="Loading appointments..." /></div>;

  if (!user) {
    return (
      <div className="page">
        <div className="tj-card" style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
          <h1 style={{ margin: 0 }}>Appointments</h1>
          <p className="muted" style={{ margin: 0 }}>Sign in to manage appointments, reminders, and consultation checklists for yourself and your family.</p>
          <Link to="/login?next=/appointments" className="btn btn-primary btn-small">Sign in</Link>
        </div>
      </div>
    );
  }

  const upcoming = appointments.filter((a) => a.status !== 'cancelled' && a.status !== 'completed');
  const past = appointments.filter((a) => a.status === 'cancelled' || a.status === 'completed');

  return (
    <div className="page" style={{ display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: '0 0 6px' }}>Appointments</h1>
          <p className="page-sub" style={{ margin: 0 }}>
            Request appointments, set reminders, and prepare questions for your doctor visit.
          </p>
        </div>
        <Link to="/records" className="btn btn-ghost btn-small">Health Records</Link>
      </div>

      {integrationNote && (
        <div className="tj-card" style={{ background: 'var(--accent-soft)', padding: '12px 18px' }}>
          {integrationNote}
        </div>
      )}

      <ErrorNote message={error} />
      {statusMsg && <p className="ok-note" role="status" style={{ margin: 0 }}>{statusMsg}</p>}

      <form className="tj-card" style={{ display: 'grid', gap: 16 }} onSubmit={handleRequest}>
        <h2 className="section-h" style={{ margin: 0 }}>Request an Appointment</h2>
        <div className="two-col" style={{ gap: 16, rowGap: 14 }}>
          <select className="select" value={form.family_member_id} onChange={(e) => setForm((p) => ({ ...p, family_member_id: e.target.value }))}>
            <option value="">For: Self ({user.name})</option>
            {members.filter((m) => m.consent_granted !== false).map((m) => (
              <option key={m.id} value={m.id}>For: {m.full_name} ({m.relation})</option>
            ))}
          </select>
          <select className="select" value={form.hospital_id} onChange={(e) => setForm((p) => ({ ...p, hospital_id: e.target.value }))}>
            <option value="">Select hospital (optional)</option>
            {hospitals.map((h) => (
              <option key={h.id} value={h.id}>{h.name} ({h.city})</option>
            ))}
          </select>
          <select className="select" value={form.specialty} onChange={(e) => setForm((p) => ({ ...p, specialty: e.target.value }))}>
            <option value="cardiology">Cardiology</option>
            <option value="orthopedics">Orthopedics</option>
            <option value="general_medicine">General Medicine</option>
            <option value="neurology">Neurology</option>
            <option value="ophthalmology">Ophthalmology</option>
            <option value="gynecology">Gynecology</option>
            <option value="pediatrics">Pediatrics</option>
          </select>
          <input
            type="text"
            className="input"
            placeholder="Doctor name (optional)"
            value={form.doctor_name}
            onChange={(e) => setForm((p) => ({ ...p, doctor_name: e.target.value }))}
          />
          <input
            type="date"
            className="input"
            value={form.preferred_date}
            onChange={(e) => setForm((p) => ({ ...p, preferred_date: e.target.value }))}
            required
          />
          <input
            type="time"
            className="input"
            value={form.preferred_time}
            onChange={(e) => setForm((p) => ({ ...p, preferred_time: e.target.value }))}
          />
        </div>
        <input
          type="text"
          className="input"
          placeholder="Visit notes (optional)"
          value={form.notes}
          onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
        />
        <button type="submit" className="btn btn-primary" disabled={busy}>Submit Appointment Request</button>
      </form>

      <div className="tj-card" style={{ display: 'grid', gap: 12 }}>
        <h2 className="section-h" style={{ margin: 0 }}>Upcoming &amp; Requested ({upcoming.length})</h2>
        {upcoming.length === 0 ? (
          <p className="empty-note" style={{ margin: 0 }}>No upcoming appointments yet.</p>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {upcoming.map((a) => (
              <div key={a.id} style={{ padding: 14, borderRadius: 12, background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <strong>{a.doctor_name}</strong> • {a.hospital_name}{' '}
                    <span className="chip">{a.status.replace(/_/g, ' ')}</span>
                    <div className="muted" style={{ fontSize: '0.84rem', marginTop: 3 }}>
                      Patient: {a.family_member_name} • {a.preferred_date} at {a.preferred_time} ({a.specialty})
                    </div>
                    {a.external_contact && <div className="muted" style={{ fontSize: '0.8rem' }}>Location: {a.external_contact}</div>}
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={() => {
                        setRescheduleId(a.id);
                        setRescheduleDate(a.preferred_date);
                        setRescheduleTime(a.preferred_time);
                      }}
                    >
                      Reschedule
                    </button>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => void handleCancel(a.id)}>
                      Cancel
                    </button>
                  </div>
                </div>

                {rescheduleId === a.id && (
                  <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <input type="date" className="input" style={{ width: 'auto' }} value={rescheduleDate} onChange={(e) => setRescheduleDate(e.target.value)} />
                    <input type="time" className="input" style={{ width: 'auto' }} value={rescheduleTime} onChange={(e) => setRescheduleTime(e.target.value)} />
                    <button type="button" className="btn btn-primary btn-small" onClick={() => void handleRescheduleSave(a.id)}>Confirm</button>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setRescheduleId(null)}>Close</button>
                  </div>
                )}

                {a.preparation_questions?.length > 0 && (
                  <div style={{ marginTop: 8, fontSize: '0.84rem' }}>
                    <strong>Questions to ask:</strong> {a.preparation_questions.join(' • ')}
                  </div>
                )}
                {a.reminders?.length > 0 && (
                  <div className="muted" style={{ marginTop: 4, fontSize: '0.8rem' }}>
                    Reminder: {a.reminders[0].remind_at} ({a.reminders[0].status})
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {past.length > 0 && (
        <div className="tj-card" style={{ display: 'grid', gap: 8 }}>
          <h2 className="section-h" style={{ margin: 0 }}>Previous / Cancelled ({past.length})</h2>
          {past.map((a) => (
            <div key={a.id} className="muted" style={{ fontSize: '0.86rem' }}>
              {a.preferred_date} — {a.doctor_name} at {a.hospital_name} ({a.family_member_name}) [{a.status}]
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
