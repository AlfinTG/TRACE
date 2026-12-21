import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ErrorNote, Loading } from '../components/ui';
import { api, ApiError, uploadDocumentFile } from '../lib/api';
import { useAuth } from '../state';

type FamilyMember = {
  id: number;
  full_name: string;
  relation: string;
  age: number | null;
  conditions: string;
  blood_group?: string;
  allergies?: string;
  is_minor?: boolean;
  consent_granted?: boolean;
};

type PhrDoc = {
  id: number;
  title: string;
  original_filename: string;
  category: string;
  document_date: string;
  hospital_name: string;
  doctor_name: string;
  summary: string;
  processing_status: string;
  family_member_id: number | null;
};

type HistoryEntry = {
  id: number;
  family_member_id: number | null;
  document_id: number | null;
  entry_type: string;
  title: string;
  detail: string;
  recorded_date: string;
  provider_name: string;
  source_type: string;
  verified_by_user: boolean;
};

const SOURCE_LABELS: Record<string, string> = {
  user_entered: 'User entered',
  ai_extracted: 'AI extracted (verify)',
  clinician_confirmed: 'Clinician confirmed',
};

export default function HealthRecords() {
  const { user, loading: authLoading } = useAuth();
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [selectedScope, setSelectedScope] = useState<string>('self');
  const [searchQ, setSearchQ] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [profileSummary, setProfileSummary] = useState<{
    full_name: string;
    relation: string;
    age: number | null;
    blood_group: string;
    allergies: string;
    conditions: string;
    is_minor: boolean;
  } | null>(null);
  const [documents, setDocuments] = useState<PhrDoc[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [accessLogs, setAccessLogs] = useState<{ id: number; action: string; detail: string; created_at: string | null }[]>([]);

  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadConsent, setUploadConsent] = useState(true);

  const [histForm, setHistForm] = useState({
    entry_type: 'condition',
    title: '',
    detail: '',
    recorded_date: '',
    provider_name: '',
    source_type: 'user_entered',
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function loadFamily() {
    if (!user) return;
    try {
      const res = await api<{ members: FamilyMember[] }>('/profile/family');
      setMembers(res.members || []);
    } catch {
      // ignore
    }
  }

  async function loadRecords(scope = selectedScope) {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams({ family_member_id: scope });
      if (searchQ.trim()) params.set('q', searchQ.trim());
      if (categoryFilter) params.set('category', categoryFilter);
      const data = await api<{
        profile_summary: typeof profileSummary;
        documents: PhrDoc[];
        history: HistoryEntry[];
        access_logs: typeof accessLogs;
      }>(`/phr/records?${params.toString()}`);
      setProfileSummary(data.profile_summary);
      setDocuments(data.documents || []);
      setHistory(data.history || []);
      setAccessLogs(data.access_logs || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load health records.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (user) {
      void loadFamily();
      void loadRecords(selectedScope);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, selectedScope, categoryFilter]);

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!uploadFile) return;
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      if (uploadTitle.trim()) fd.append('title', uploadTitle.trim());
      if (selectedScope !== 'self' && selectedScope !== 'all') fd.append('family_member_id', selectedScope);
      fd.append('consent_granted', String(uploadConsent));
      await uploadDocumentFile(fd);
      setUploadFile(null);
      setUploadTitle('');
      setStatusMsg('Document uploaded, encrypted, and extracted.');
      await loadRecords(selectedScope);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddHistory(e: FormEvent) {
    e.preventDefault();
    if (!histForm.title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const famId = selectedScope !== 'self' && selectedScope !== 'all' ? Number(selectedScope) : null;
      await api('/phr/history', {
        method: 'POST',
        body: {
          ...histForm,
          family_member_id: famId,
          title: histForm.title.trim(),
          detail: histForm.detail.trim(),
        },
      });
      setHistForm((p) => ({ ...p, title: '', detail: '', recorded_date: '', provider_name: '' }));
      setStatusMsg('Medical history entry saved.');
      await loadRecords(selectedScope);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save history entry.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteHistory(id: number) {
    try {
      await api(`/phr/history/${id}`, { method: 'DELETE' });
      setHistory((prev) => prev.filter((h) => h.id !== id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete entry.');
    }
  }

  async function handleDeleteDoc(id: number) {
    try {
      await api(`/documents/${id}`, { method: 'DELETE' });
      setDocuments((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete document.');
    }
  }

  if (authLoading) return <div className="page"><Loading label="Loading health records..." /></div>;

  if (!user) {
    return (
      <div className="page">
        <div className="tj-card" style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
          <h1 style={{ margin: 0 }}>Personal Health Records</h1>
          <p className="muted" style={{ margin: 0 }}>Sign in to securely store medical reports, prescriptions, bills, and family health history.</p>
          <Link to="/login?next=/records" className="btn btn-primary btn-small">Sign in</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page" style={{ display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: '0 0 6px' }}>Personal Health Records</h1>
          <p className="page-sub" style={{ margin: 0 }}>
            Manage your documents, medical history, and consented family profiles in one secure place.
          </p>
        </div>
        <Link to="/appointments" className="btn btn-ghost btn-small">Appointments</Link>
      </div>

      {/* Family Profile Switcher */}
      <div className="tj-card" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <span className="muted" style={{ fontSize: '0.86rem', fontWeight: 600 }}>Profile:</span>
          <button
            type="button"
            className={`chip ${selectedScope === 'self' ? 'chip-active' : ''}`}
            onClick={() => setSelectedScope('self')}
          >
            Self ({user.name})
          </button>
          {members.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`chip ${selectedScope === String(m.id) ? 'chip-active' : ''}`}
              onClick={() => setSelectedScope(String(m.id))}
            >
              {m.full_name} ({m.relation})
              {m.is_minor ? ' • Minor' : ''}
              {m.consent_granted === false ? ' • Revoked' : ''}
            </button>
          ))}
        </div>
        <Link to="/profile" className="btn btn-ghost btn-small">Manage Family &amp; Consent</Link>
      </div>

      <ErrorNote message={error} />
      {statusMsg && <p className="ok-note" role="status" style={{ margin: 0 }}>{statusMsg}</p>}

      {profileSummary && (
        <div className="tj-card" style={{ background: 'var(--accent-soft)' }}>
          <strong style={{ fontSize: '1rem' }}>
            {profileSummary.full_name} ({profileSummary.relation})
            {profileSummary.is_minor ? ' — Minor / Guardian Protected' : ''}
          </strong>
          <div className="muted" style={{ fontSize: '0.88rem', marginTop: 4 }}>
            Age: {profileSummary.age ?? '—'} • Blood group: {profileSummary.blood_group || '—'} • Allergies: {profileSummary.allergies || 'None listed'} • Conditions: {profileSummary.conditions || 'None listed'}
          </div>
        </div>
      )}

      <div className="two-col" style={{ gap: 16 }}>
        {/* Upload Document */}
        <form className="tj-card" style={{ display: 'grid', gap: 12, alignContent: 'start' }} onSubmit={handleUpload}>
          <div>
            <h2 className="section-h" style={{ margin: '0 0 4px' }}>Upload Healthcare Document</h2>
            <p className="hint" style={{ margin: 0 }}>Supports PDF, JPG, JPEG, PNG. Stored encrypted with private access.</p>
          </div>
          <label className="input" style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
            <span className="btn btn-ghost btn-small" style={{ pointerEvents: 'none', flexShrink: 0 }}>Choose file</span>
            <span className="muted" style={{ fontSize: '0.86rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {uploadFile ? uploadFile.name : 'No file chosen'}
            </span>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={(e: ChangeEvent<HTMLInputElement>) => setUploadFile(e.target.files?.[0] || null)}
              style={{ display: 'none' }}
              required
            />
          </label>
          <input
            type="text"
            className="input"
            placeholder="Document title (optional)"
            value={uploadTitle}
            onChange={(e) => setUploadTitle(e.target.value)}
          />
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.84rem' }}>
            <input type="checkbox" checked={uploadConsent} onChange={(e) => setUploadConsent(e.target.checked)} />
            I consent to encrypted private storage and extraction.
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy || !uploadFile}>
            {busy ? 'Uploading...' : 'Upload to Health Records'}
          </button>
        </form>

        {/* Add Structured Medical History */}
        <form className="tj-card" style={{ display: 'grid', gap: 12, alignContent: 'start' }} onSubmit={handleAddHistory}>
          <h2 className="section-h" style={{ margin: 0 }}>Add Medical History Entry</h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <select className="select" value={histForm.entry_type} onChange={(e) => setHistForm((p) => ({ ...p, entry_type: e.target.value }))}>
              <option value="condition">Known Condition</option>
              <option value="allergy">Allergy</option>
              <option value="diagnosis">Doctor Diagnosis</option>
              <option value="prescription">Prescription</option>
              <option value="procedure">Previous Procedure</option>
              <option value="hospitalisation">Hospitalisation</option>
              <option value="test_result">Test Result</option>
              <option value="follow_up">Doctor Follow-up</option>
            </select>
            <select className="select" value={histForm.source_type} onChange={(e) => setHistForm((p) => ({ ...p, source_type: e.target.value }))}>
              <option value="user_entered">User entered</option>
              <option value="clinician_confirmed">Clinician confirmed</option>
            </select>
          </div>
          <input
            type="text"
            className="input"
            placeholder="Title (e.g. Hypertension, Penicillin allergy)"
            value={histForm.title}
            onChange={(e) => setHistForm((p) => ({ ...p, title: e.target.value }))}
            required
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <input
              type="date"
              className="input"
              value={histForm.recorded_date}
              onChange={(e) => setHistForm((p) => ({ ...p, recorded_date: e.target.value }))}
            />
            <input
              type="text"
              className="input"
              placeholder="Doctor / Hospital (optional)"
              value={histForm.provider_name}
              onChange={(e) => setHistForm((p) => ({ ...p, provider_name: e.target.value }))}
            />
          </div>
          <textarea
            rows={2}
            className="input"
            placeholder="Notes or details..."
            value={histForm.detail}
            onChange={(e) => setHistForm((p) => ({ ...p, detail: e.target.value }))}
          />
          <button type="submit" className="btn btn-primary" disabled={busy}>Save History Entry</button>
        </form>
      </div>

      {/* Stored Documents */}
      <div className="tj-card" style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 className="section-h" style={{ margin: 0 }}>Stored Documents ({documents.length})</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              className="input"
              style={{ width: 200 }}
              placeholder="Search documents..."
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
            />
            <button type="button" className="btn btn-ghost btn-small" onClick={() => void loadRecords(selectedScope)}>Search</button>
            <select className="select" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="">All types</option>
              <option value="lab_report">Lab report</option>
              <option value="prescription">Prescription</option>
              <option value="hospital_bill">Hospital bill</option>
              <option value="discharge_summary">Discharge summary</option>
              <option value="insurance_document">Insurance document</option>
              <option value="imaging_report">Imaging report</option>
            </select>
          </div>
        </div>
        {documents.length === 0 ? (
          <p className="empty-note" style={{ margin: 0 }}>No documents uploaded for this profile yet.</p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {documents.map((doc) => (
              <div key={doc.id} style={{ padding: 12, borderRadius: 12, background: 'var(--bg)', border: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <strong>{doc.title}</strong> <span className="chip">{doc.category}</span>
                  <div className="muted" style={{ fontSize: '0.82rem', marginTop: 3 }}>
                    {doc.document_date || 'Date n/a'} {doc.hospital_name ? `• ${doc.hospital_name}` : ''} • {doc.processing_status}
                  </div>
                  {doc.summary && <div style={{ fontSize: '0.84rem', marginTop: 4 }}>{doc.summary}</div>}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <a href={`/api/documents/${doc.id}/file`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-small">
                    Download
                  </a>
                  <Link to="/documents" className="btn btn-ghost btn-small">Inspect</Link>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => void handleDeleteDoc(doc.id)}>
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Medical History Timeline */}
      <div className="tj-card" style={{ display: 'grid', gap: 12 }}>
        <h2 className="section-h" style={{ margin: 0 }}>Structured Medical History ({history.length})</h2>
        {history.length === 0 ? (
          <p className="empty-note" style={{ margin: 0 }}>No medical history entries recorded for this profile yet.</p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {history.map((h) => (
              <div key={h.id} style={{ padding: 12, borderRadius: 12, background: 'var(--bg)', border: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div>
                  <strong>{h.title}</strong> <span className="chip">{h.entry_type}</span>{' '}
                  <span className="chip">{SOURCE_LABELS[h.source_type] || h.source_type}</span>
                  <div className="muted" style={{ fontSize: '0.82rem', marginTop: 3 }}>
                    {h.recorded_date || 'Date not specified'} {h.provider_name ? `• ${h.provider_name}` : ''}
                  </div>
                  {h.detail && <p style={{ margin: '6px 0 0', fontSize: '0.86rem' }}>{h.detail}</p>}
                </div>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => void handleDeleteHistory(h.id)}>Delete</button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Access Logs */}
      {accessLogs.length > 0 && (
        <div className="tj-card">
          <h3 style={{ margin: '0 0 8px', fontSize: '0.95rem' }}>Recent Access &amp; Audit Activity</h3>
          <div className="muted" style={{ fontSize: '0.82rem', display: 'grid', gap: 4 }}>
            {accessLogs.slice(0, 6).map((l) => (
              <div key={l.id}>{l.action} ({l.detail}) — {l.created_at}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
