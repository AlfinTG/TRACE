import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { PageHead } from '../components/Shell';
import { ErrorNote } from '../components/ui';
import { api, ApiError, queryString, uploadDocumentFile } from '../lib/api';
import { useAuth } from '../state';

type FamilyMemberItem = {
  id: number;
  full_name: string;
  relation: string;
};

type ExtractedField = {
  id: number;
  field_key: string;
  field_label: string;
  original_text: string;
  normalized_value: string;
  unit: string;
  page_number: number;
  source_span: string;
  confidence: number;
  extraction_method: string;
  validation_status: string;
};

type DocPage = {
  page: number;
  method: string;
  text: string;
};

export type MedicalDocumentItem = {
  id: number;
  title: string;
  original_filename: string;
  mime_type: string;
  file_size: number;
  page_count: number;
  category: string;
  category_label: string;
  category_confidence: number;
  category_confirmed: boolean;
  processing_status: string;
  processing_error: string;
  document_date: string;
  provider_name: string;
  patient_name_extracted: string;
  family_member_id: number | null;
  patient_confirmed: boolean;
  source_channel: string;
  signed_file_url: string;
  summary: string;
  warnings: string[];
  overall_confidence: number;
  created_at: string | null;
  structured_data?: Record<string, any>;
  pages?: DocPage[];
  fields?: ExtractedField[];
  next_actions?: { label: string; route: string }[];
};

const CATEGORIES = [
  { id: 'lab_report', label: 'Laboratory report' },
  { id: 'prescription', label: 'Prescription' },
  { id: 'hospital_bill', label: 'Hospital bill' },
  { id: 'discharge_summary', label: 'Discharge summary' },
  { id: 'consultation_note', label: 'Doctor consultation note' },
  { id: 'insurance_document', label: 'Insurance document' },
  { id: 'medical_certificate', label: 'Medical certificate' },
  { id: 'imaging_report', label: 'Imaging report' },
  { id: 'other', label: 'Other medical document' },
];

export default function DocumentIntelligence() {
  const { user } = useAuth();
  const [docs, setDocs] = useState<MedicalDocumentItem[]>([]);
  const [selected, setSelected] = useState<MedicalDocumentItem | null>(null);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberItem[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [familyFilter, setFamilyFilter] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [premiumBlocked, setPremiumBlocked] = useState(false);

  // Upload state
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [selectedFileName, setSelectedFileName] = useState('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadFamilyId, setUploadFamilyId] = useState('');
  const [consent, setConsent] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  // Detail state
  const [activePageNum, setActivePageNum] = useState(1);
  const [showPreview, setShowPreview] = useState(false);
  const [qaInput, setQaInput] = useState('');
  const [qaBusy, setQaBusy] = useState(false);
  const [qaResult, setQaResult] = useState<{
    answer: string;
    citations: { page: number; snippet: string }[];
    disclaimer: string;
  } | null>(null);

  // Comparison state
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [compareBusy, setCompareBusy] = useState(false);
  const [compareResult, setCompareResult] = useState<any>(null);

  // Delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  async function loadDocuments(selectId?: number) {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const qs = queryString({
        category: categoryFilter || undefined,
        family_member_id: familyFilter || undefined,
        q: searchQ.trim() || undefined,
      });
      const res = await api<{ documents: MedicalDocumentItem[] }>(`/documents${qs}`);
      setPremiumBlocked(false);
      setDocs(res.documents || []);
      const targetId = selectId ?? selected?.id;
      if (targetId) {
        const detail = await api<{ document: MedicalDocumentItem }>(`/documents/${targetId}`);
        setSelected(detail.document);
        setActivePageNum(1);
      } else if (res.documents?.length) {
        const detail = await api<{ document: MedicalDocumentItem }>(`/documents/${res.documents[0].id}`);
        setSelected(detail.document);
        setActivePageNum(1);
      } else {
        setSelected(null);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setPremiumBlocked(true);
      } else {
        setError(err instanceof ApiError ? err.message : 'Could not load documents.');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!user) return;
    api<{ family_members?: FamilyMemberItem[] }>('/profile')
      .then((p) => setFamilyMembers(p.family_members || []))
      .catch(() => undefined);
  }, [user?.id]);

  useEffect(() => {
    if (user) void loadDocuments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, categoryFilter, familyFilter]);

  async function openDocument(docId: number) {
    setQaResult(null);
    setShowPreview(false);
    try {
      const res = await api<{ document: MedicalDocumentItem }>(`/documents/${docId}`);
      setSelected(res.document);
      setActivePageNum(1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load document details.');
    }
  }

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file || uploading) return;
    setUploading(true);
    setUploadPct(10);
    setUploadNotice(null);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', uploadTitle.trim());
      if (uploadFamilyId) fd.append('family_member_id', uploadFamilyId);
      fd.append('source_channel', 'library');
      fd.append('consent_granted', consent ? 'true' : 'false');

      const res = await uploadDocumentFile<{ duplicate: boolean; document: MedicalDocumentItem }>(fd, (pct) =>
        setUploadPct(pct),
      );
      setUploadTitle('');
      setSelectedFileName('');
      if (fileRef.current) fileRef.current.value = '';
      setUploadNotice(
        res.duplicate
          ? 'This exact document is already in your library. Opened the existing record.'
          : 'Document encrypted, processed, and added to your Document Library.',
      );
      await loadDocuments(res.document.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      setUploadPct(0);
    }
  }

  async function handleConfirmCategory(docId: number, cat: string) {
    try {
      const res = await api<{ document: MedicalDocumentItem }>(`/documents/${docId}`, {
        method: 'PATCH',
        body: { category: cat, confirm_category: true },
      });
      setSelected(res.document);
      await loadDocuments(docId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update category.');
    }
  }

  async function handleConfirmFamily(docId: number, famIdStr: string) {
    try {
      const res = await api<{ document: MedicalDocumentItem }>(`/documents/${docId}`, {
        method: 'PATCH',
        body: { family_member_id: famIdStr ? Number(famIdStr) : 0, confirm_patient: true },
      });
      setSelected(res.document);
      await loadDocuments(docId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update patient association.');
    }
  }

  async function handleRetry(docId: number) {
    try {
      const res = await api<{ document: MedicalDocumentItem }>(`/documents/${docId}/retry`, { method: 'POST' });
      setSelected(res.document);
      await loadDocuments(docId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Retry failed.');
    }
  }

  async function handleAsk(e: FormEvent) {
    e.preventDefault();
    if (!selected || qaInput.trim().length < 2 || qaBusy) return;
    setQaBusy(true);
    setError(null);
    try {
      const res = await api<{ answer: string; citations: { page: number; snippet: string }[]; disclaimer: string }>(
        `/documents/${selected.id}/ask`,
        { method: 'POST', body: { question: qaInput.trim() } },
      );
      setQaResult(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not answer question.');
    } finally {
      setQaBusy(false);
    }
  }

  async function handleCompare() {
    if (!compareA || !compareB || compareA === compareB || compareBusy) return;
    setCompareBusy(true);
    setError(null);
    try {
      const res = await api('/documents/compare', {
        method: 'POST',
        body: { first_document_id: Number(compareA), second_document_id: Number(compareB) },
      });
      setCompareResult(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Comparison failed.');
    } finally {
      setCompareBusy(false);
    }
  }

  async function handleDelete(docId: number) {
    try {
      await api(`/documents/${docId}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setSelected(null);
      await loadDocuments();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Delete failed.');
    }
  }

  if (!user) {
    return (
      <div className="page">
        <PageHead
          title="Document Intelligence"
          body="Upload lab reports, hospital bills, prescriptions, and discharge summaries into your encrypted TRACE Document Library."
        />
        <div className="tj-card" style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
          <p style={{ margin: 0 }}>Sign in to upload and inspect your private healthcare documents.</p>
          <Link to="/login?next=/documents" className="btn btn-primary btn-small">
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  if (premiumBlocked) {
    return (
      <div className="page">
        <PageHead
          title="Document Intelligence"
          body="Universal Healthcare Document Intelligence is included with TRACE Premium."
        />
        <div className="tj-card" style={{ display: 'grid', gap: 12 }}>
          <p style={{ margin: 0 }}>
            Your current account is on the free tier. Free{' '}
            <Link to="/reports">Report Reader</Link> and <Link to="/bill-check">Bill Check</Link> remain fully available.
          </p>
        </div>
      </div>
    );
  }

  const activePage = selected?.pages?.find((p) => p.page === activePageNum) || selected?.pages?.[0];

  return (
    <div className="page" style={{ display: 'grid', gap: 20 }}>
      <PageHead
        title="Document Intelligence"
        body="Encrypted private Document Library shared with TRACE Assistant. Extract structured findings, verify values against source pages, and compare reports."
      />

      <ErrorNote message={error} />
      {uploadNotice && (
        <div className="tj-card" style={{ padding: '12px 18px', background: 'var(--accent-soft)' }}>
          {uploadNotice}
        </div>
      )}

      {/* Upload & Filter Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <form className="tj-card" style={{ display: 'grid', gap: 12 }} onSubmit={handleUpload}>
          <strong style={{ fontSize: '1rem', color: 'var(--ink)' }}>Upload healthcare document</strong>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            hidden
            onChange={(e) => setSelectedFileName(e.target.files?.[0]?.name || '')}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '12px 14px',
              borderRadius: 12,
              border: '1.5px dashed var(--line)',
              background: 'var(--bg)',
              color: 'var(--ink)',
              cursor: 'pointer',
              textAlign: 'left',
              fontSize: '0.88rem',
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {selectedFileName || 'Choose PDF, JPG, or PNG (max 10 MB)'}
            </span>
            <span className="btn btn-ghost btn-small" style={{ pointerEvents: 'none', flexShrink: 0 }}>
              Browse
            </span>
          </button>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
            <input
              className="input"
              placeholder="Document title (optional)"
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              maxLength={160}
            />
            <select
              className="select"
              value={uploadFamilyId}
              onChange={(e) => setUploadFamilyId(e.target.value)}
              aria-label="Patient or family member"
            >
              <option value="">Self ({user.name})</option>
              {familyMembers.map((fm) => (
                <option key={fm.id} value={fm.id}>
                  {fm.full_name} ({fm.relation})
                </option>
              ))}
            </select>
          </div>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: '0.83rem', color: 'var(--muted)', lineHeight: 1.45 }}>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              style={{ marginTop: 3, accentColor: 'var(--ink)' }}
            />
            <span>I consent to encrypted private storage and automated extraction (never used for model training).</span>
          </label>
          {uploading && (
            <div style={{ height: 6, background: 'var(--line)', borderRadius: 999, overflow: 'hidden' }}>
              <div style={{ width: `${uploadPct}%`, height: '100%', background: 'var(--accent)', transition: 'width 200ms' }} />
            </div>
          )}
          <button type="submit" className="btn btn-primary" disabled={uploading || !consent || !selectedFileName}>
            {uploading ? `Uploading & extracting (${uploadPct}%)...` : 'Upload & Analyze'}
          </button>
        </form>

        <div className="tj-card" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          <strong style={{ fontSize: '1rem', color: 'var(--ink)' }}>Search & Filter Library</strong>
          <form
            style={{ display: 'flex', gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              void loadDocuments();
            }}
          >
            <input
              className="input"
              placeholder="Search title, hospital, or summary..."
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
            />
            <button type="submit" className="btn btn-ghost btn-small">
              Search
            </button>
          </form>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
            <select
              className="select"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
            >
              <option value="">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={familyFilter}
              onChange={(e) => setFamilyFilter(e.target.value)}
              aria-label="Filter by family member"
            >
              <option value="">All patients</option>
              {familyMembers.map((fm) => (
                <option key={fm.id} value={fm.id}>
                  {fm.full_name} ({fm.relation})
                </option>
              ))}
            </select>
          </div>
          {docs.length >= 2 && (
            <div style={{ display: 'grid', gap: 8, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
              <strong style={{ fontSize: '0.86rem' }}>Compare two reports</strong>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <select className="select" style={{ flex: 1, minWidth: 140 }} value={compareA} onChange={(e) => setCompareA(e.target.value)}>
                  <option value="">Earlier document...</option>
                  {docs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
                <select className="select" style={{ flex: 1, minWidth: 140 }} value={compareB} onChange={(e) => setCompareB(e.target.value)}>
                  <option value="">Latest document...</option>
                  {docs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn-primary btn-small" disabled={compareBusy || !compareA || !compareB || compareA === compareB} onClick={() => void handleCompare()}>
                  Compare
                </button>
              </div>
              {compareResult && (
                <div className="ga-msg-in" style={{ padding: 10, borderRadius: 10, background: 'var(--bg)', border: '1px solid var(--line)', fontSize: '0.84rem' }}>
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>{compareResult.summary}</div>
                  {compareResult.comparisons?.map((row: any, i: number) => (
                    <div key={i} className="muted" style={{ fontSize: '0.8rem' }}>
                      {row.field_label}: {row.first_value} → {row.second_value}
                      {row.delta !== null ? ` (Δ ${row.delta > 0 ? '+' : ''}${row.delta} ${row.unit || ''})` : ''}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Library List + Inspector */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, alignItems: 'start' }}>
        <div className="tj-card" style={{ display: 'grid', gap: 10 }}>
          <strong style={{ fontSize: '0.96rem', color: 'var(--ink)' }}>Documents ({docs.length})</strong>
          {loading ? (
            <p className="muted" style={{ margin: 0 }}>Loading documents...</p>
          ) : docs.length === 0 ? (
            <p className="empty-note" style={{ margin: 0 }}>No documents uploaded yet.</p>
          ) : (
            docs.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => void openDocument(d.id)}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 12,
                  border: `1px solid ${selected?.id === d.id ? 'var(--accent)' : 'var(--line)'}`,
                  background: selected?.id === d.id ? 'var(--accent-soft)' : 'var(--bg)',
                  cursor: 'pointer',
                  display: 'grid',
                  gap: 4,
                  transition: 'border-color 150ms, background 150ms',
                }}
              >
                <div style={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--ink)' }}>{d.title}</div>
                <div className="muted" style={{ fontSize: '0.76rem' }}>
                  {d.category_label} • {d.processing_status.replace(/_/g, ' ')}
                </div>
                {d.document_date && (
                  <div className="muted" style={{ fontSize: '0.74rem' }}>
                    Date: {d.document_date}
                  </div>
                )}
              </button>
            ))
          )}
        </div>

        <div className="tj-card ga-msg-in" style={{ display: 'grid', gap: 16 }}>
          {!selected ? (
            <p className="empty-note" style={{ margin: 0 }}>
              Select a document on the left or upload a new PDF/image to inspect extracted values and ask questions.
            </p>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <h2 className="section-h" style={{ margin: '0 0 4px' }}>{selected.title}</h2>
                  <div className="muted" style={{ fontSize: '0.84rem' }}>
                    {selected.category_label} ({Math.round(selected.category_confidence * 100)}% confidence)
                    {selected.document_date ? ` • ${selected.document_date}` : ''}
                    {selected.provider_name ? ` • ${selected.provider_name}` : ''}
                    {` • Status: ${selected.processing_status.replace(/_/g, ' ')}`}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => setShowPreview((v) => !v)}>
                    {showPreview ? 'Hide original' : 'Preview original'}
                  </button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => void handleRetry(selected.id)}>
                    Re-process
                  </button>
                  {confirmDeleteId === selected.id ? (
                    <>
                      <button type="button" className="btn btn-primary btn-small" onClick={() => void handleDelete(selected.id)}>
                        Confirm delete
                      </button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmDeleteId(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmDeleteId(selected.id)}>
                      Delete
                    </button>
                  )}
                </div>
              </div>

              {selected.warnings && selected.warnings.length > 0 && (
                <div style={{ padding: '10px 12px', borderRadius: 12, background: 'var(--accent-soft)', border: '1px solid var(--accent)', fontSize: '0.84rem' }}>
                  <strong>Needs verification:</strong>
                  <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                    {selected.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Category & Family confirmation */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                <div>
                  <label className="muted" style={{ fontSize: '0.78rem', display: 'block', marginBottom: 4 }}>
                    Document category {selected.category_confirmed ? '(Confirmed)' : '(Please confirm)'}
                  </label>
                  <select
                    className="select"
                    value={selected.category}
                    onChange={(e) => void handleConfirmCategory(selected.id, e.target.value)}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="muted" style={{ fontSize: '0.78rem', display: 'block', marginBottom: 4 }}>
                    Patient association {selected.patient_confirmed ? '(Confirmed)' : '(Confirm patient)'}
                  </label>
                  <select
                    className="select"
                    value={selected.family_member_id ? String(selected.family_member_id) : ''}
                    onChange={(e) => void handleConfirmFamily(selected.id, e.target.value)}
                  >
                    <option value="">Self ({user.name})</option>
                    {familyMembers.map((fm) => (
                      <option key={fm.id} value={fm.id}>
                        {fm.full_name} ({fm.relation})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selected.summary && (
                <div style={{ padding: '12px 14px', borderRadius: 12, background: 'var(--bg)', border: '1px solid var(--line)' }}>
                  <div style={{ fontWeight: 600, fontSize: '0.88rem', marginBottom: 4 }}>Summary</div>
                  <div style={{ fontSize: '0.86rem', lineHeight: 1.5 }}>{selected.summary}</div>
                </div>
              )}

              {showPreview && (
                <div style={{ borderRadius: 12, overflow: 'hidden', border: '1px solid var(--line)', background: 'var(--bg)' }}>
                  {selected.mime_type === 'application/pdf' ? (
                    <iframe
                      title={selected.title}
                      src={selected.signed_file_url}
                      style={{ width: '100%', height: 380, border: 0 }}
                    />
                  ) : (
                    <img
                      src={selected.signed_file_url}
                      alt={selected.title}
                      style={{ maxWidth: '100%', maxHeight: 380, display: 'block', margin: '0 auto' }}
                    />
                  )}
                </div>
              )}

              {/* Extracted Fields */}
              <div>
                <strong style={{ fontSize: '0.92rem' }}>
                  Extracted information ({selected.fields?.length || 0} fields • {Math.round(selected.overall_confidence * 100)}% avg confidence)
                </strong>
                {!selected.fields || selected.fields.length === 0 ? (
                  <p className="muted" style={{ fontSize: '0.84rem' }}>No structured fields extracted.</p>
                ) : (
                  <div style={{ overflowX: 'auto', marginTop: 8 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                      <thead>
                        <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--line)' }}>
                          <th style={{ padding: '6px 8px' }}>Field</th>
                          <th style={{ padding: '6px 8px' }}>Original text</th>
                          <th style={{ padding: '6px 8px' }}>Normalized</th>
                          <th style={{ padding: '6px 8px' }}>Source</th>
                          <th style={{ padding: '6px 8px' }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.fields.map((f) => (
                          <tr key={f.id} style={{ borderBottom: '1px solid var(--line)' }}>
                            <td style={{ padding: '6px 8px', fontWeight: 600 }}>{f.field_label}</td>
                            <td style={{ padding: '6px 8px' }}>{f.original_text}</td>
                            <td style={{ padding: '6px 8px' }}>
                              {f.normalized_value ? `${f.normalized_value}${f.unit ? ' ' + f.unit : ''}` : '—'}
                            </td>
                            <td style={{ padding: '6px 8px' }}>
                              <button
                                type="button"
                                className="btn btn-ghost btn-small"
                                onClick={() => setActivePageNum(f.page_number)}
                              >
                                Page {f.page_number} ({f.extraction_method})
                              </button>
                            </td>
                            <td style={{ padding: '6px 8px' }}>{f.validation_status.replace(/_/g, ' ')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Source Page Text */}
              {selected.pages && selected.pages.length > 0 && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.88rem' }}>Source page text</strong>
                    {selected.pages.map((p) => (
                      <button
                        key={p.page}
                        type="button"
                        className={`chip ${activePageNum === p.page ? 'chip-active' : ''}`}
                        onClick={() => setActivePageNum(p.page)}
                      >
                        Page {p.page}
                      </button>
                    ))}
                  </div>
                  <pre
                    style={{
                      margin: 0,
                      padding: 12,
                      borderRadius: 10,
                      background: 'var(--bg)',
                      border: '1px solid var(--line)',
                      fontSize: '0.8rem',
                      whiteSpace: 'pre-wrap',
                      maxHeight: 180,
                      overflowY: 'auto',
                    }}
                  >
                    {activePage?.text || 'No text extracted on this page.'}
                  </pre>
                </div>
              )}

              {/* Document Q&A */}
              <div style={{ paddingTop: 8, borderTop: '1px solid var(--line)', display: 'grid', gap: 8 }}>
                <strong style={{ fontSize: '0.9rem' }}>Ask about this document</strong>
                <form style={{ display: 'flex', gap: 8 }} onSubmit={handleAsk}>
                  <input
                    className="input"
                    value={qaInput}
                    onChange={(e) => setQaInput(e.target.value)}
                    placeholder="e.g. Explain this report in simple language, or What questions should I ask my doctor?"
                    minLength={2}
                  />
                  <button type="submit" className="btn btn-primary btn-small" disabled={qaBusy || qaInput.trim().length < 2}>
                    {qaBusy ? 'Checking...' : 'Ask'}
                  </button>
                </form>
                {qaResult && (
                  <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg)', border: '1px solid var(--line)', fontSize: '0.85rem' }}>
                    <div style={{ whiteSpace: 'pre-line', lineHeight: 1.5 }}>{qaResult.answer}</div>
                    <div className="muted" style={{ fontSize: '0.76rem', marginTop: 6 }}>{qaResult.disclaimer}</div>
                  </div>
                )}
              </div>

              {/* Next Actions */}
              {selected.next_actions && selected.next_actions.length > 0 && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {selected.next_actions.map((act) => (
                    <Link key={act.route} to={act.route} className="btn btn-ghost btn-small">
                      {act.label}
                    </Link>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
