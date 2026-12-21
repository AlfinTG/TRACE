import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';
import { ErrorNote } from './ui';

type QuestionItem = {
  id: number;
  question_id: string;
  category: string;
  intent: string;
  sub_intent: string;
  question_text: string;
  language: string;
  variations: string[];
  follow_up_strategy: string;
  capability: string;
  enabled: boolean;
};

type VersionItem = { version_number: number; note: string; entry_count: number; created_at: string | null };
type ImportItem = { id: number; filename: string; file_format: string; added_count: number; skipped_duplicates: number; error_count: number; created_at: string | null };
type TelemetryItem = { query: string; surface: string; matched_question_id: string | null; matched_intent: string; similarity_score: number; was_recognized: boolean; count: number };

export default function AdminQuestionLibrary() {
  const [items, setItems] = useState<QuestionItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [intents, setIntents] = useState<string[]>([]);
  const [total, setTotal] = useState(0);

  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [intent, setIntent] = useState('');
  const [language, setLanguage] = useState('');

  const [versions, setVersions] = useState<VersionItem[]>([]);
  const [imports, setImports] = useState<ImportItem[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryItem[]>([]);
  const [unrecognized, setUnrecognized] = useState<{ query: string; surface: string; count: number; score: number }[]>([]);

  const [testQuery, setTestQuery] = useState('');
  const [testResult, setTestResult] = useState<{
    recognized: boolean;
    confidence: number;
    intent: string;
    category: string;
    capability: string;
    follow_up_strategy: string;
    honest_gap_note?: string | null;
    matches: { question_id: string; question_text: string; score: number }[];
  } | null>(null);

  const [preview, setPreview] = useState<{
    filename: string;
    file_format: string;
    valid: Record<string, unknown>[];
    duplicates: { question_text: string; reason: string }[];
    errors: string[];
  } | null>(null);

  const [newForm, setNewForm] = useState({
    category: 'General healthcare navigation',
    intent: 'navigation',
    question_text: '',
    language: 'en',
    variationsText: '',
    follow_up_strategy: '',
    capability: 'guided_navigation',
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function loadAll() {
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (category) params.set('category', category);
      if (intent) params.set('intent', intent);
      if (language) params.set('language', language);
      const [lib, ver, tel] = await Promise.all([
        api<{ items: QuestionItem[]; total: number; categories: string[]; intents: string[] }>(`/admin/question-library?${params.toString()}`),
        api<{ versions: VersionItem[]; imports: ImportItem[] }>('/admin/question-library/versions'),
        api<{ top_queries: TelemetryItem[]; unrecognized: { query: string; surface: string; count: number; score: number }[] }>('/admin/question-library/telemetry'),
      ]);
      setItems(lib.items);
      setTotal(lib.total);
      setCategories(lib.categories);
      setIntents(lib.intents);
      setVersions(ver.versions);
      setImports(ver.imports);
      setTelemetry(tel.top_queries);
      setUnrecognized(tel.unrecognized);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load Question Intelligence library.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, intent, language]);

  async function handleToggle(item: QuestionItem) {
    try {
      const updated = await api<QuestionItem>(`/admin/question-library/${item.id}`, {
        method: 'PATCH',
        body: { enabled: !item.enabled },
      });
      setItems((prev) => prev.map((x) => (x.id === item.id ? updated : x)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update entry.');
    }
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!newForm.question_text.trim()) return;
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const variations = newForm.variationsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      await api('/admin/question-library', {
        method: 'POST',
        body: {
          category: newForm.category,
          intent: newForm.intent,
          question_text: newForm.question_text.trim(),
          language: newForm.language,
          variations,
          follow_up_strategy: newForm.follow_up_strategy.trim(),
          capability: newForm.capability,
        },
      });
      setNewForm((p) => ({ ...p, question_text: '', variationsText: '', follow_up_strategy: '' }));
      setStatusMsg('Question entry added and versioned.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add question.');
    } finally {
      setBusy(false);
    }
  }

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/admin/question-library/upload-preview', {
        method: 'POST',
        body: fd,
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Upload preview failed');
      setPreview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse uploaded library.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function handleCommitImport() {
    if (!preview || preview.valid.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ added: number; version: number }>('/admin/question-library/upload-commit', {
        method: 'POST',
        body: {
          filename: preview.filename,
          file_format: preview.file_format,
          entries: preview.valid,
          skipped_duplicates: preview.duplicates.length,
          error_count: preview.errors.length,
        },
      });
      setStatusMsg(`Imported ${res.added} questions (Library v${res.version}).`);
      setPreview(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Import commit failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRollback(versionNumber: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ rolled_back_to: number; new_version: number }>(`/admin/question-library/rollback/${versionNumber}`, {
        method: 'POST',
      });
      setStatusMsg(`Rolled back to v${res.rolled_back_to} (saved as v${res.new_version}).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Rollback failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTestAI(e: FormEvent) {
    e.preventDefault();
    if (!testQuery.trim()) return;
    setError(null);
    try {
      const res = await api<typeof testResult>('/admin/question-library/test', {
        method: 'POST',
        body: { query: testQuery.trim() },
      });
      setTestResult(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Test failed.');
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <ErrorNote message={error} />
      {statusMsg && <p className="ok-note">{statusMsg}</p>}

      <div className="admin-grid-2">
        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2 className="admin-panel-title">Upload Question Library (CSV / Excel / JSON / PDF)</h2>
          </div>
          <p className="hint" style={{ marginTop: 0 }}>
            Preview extracted entries, duplicate checks, and validation errors before importing.
          </p>
          <input type="file" accept=".csv,.xlsx,.xls,.json,.pdf" onChange={handleFileSelect} disabled={busy} />
          {preview && (
            <div style={{ marginTop: '12px', padding: '12px', borderRadius: '10px', background: 'var(--bg-soft, #f4f7f5)' }}>
              <strong>{preview.filename}</strong> — Valid: {preview.valid.length} • Duplicates skipped: {preview.duplicates.length} • Errors: {preview.errors.length}
              {preview.valid.length > 0 && (
                <div style={{ marginTop: '8px', display: 'flex', gap: '8px' }}>
                  <button type="button" className="btn btn-primary btn-small" onClick={() => void handleCommitImport()} disabled={busy}>
                    Import {preview.valid.length} Valid Questions
                  </button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => setPreview(null)}>
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2 className="admin-panel-title">Test Question Against Semantic AI</h2>
          </div>
          <form onSubmit={handleTestAI} style={{ display: 'flex', gap: '8px' }}>
            <input
              type="text"
              className="input"
              value={testQuery}
              onChange={(e) => setTestQuery(e.target.value)}
              placeholder="Try English, Hindi, Hinglish, or typos..."
              style={{ flex: 1 }}
            />
            <button type="submit" className="btn btn-primary btn-small">Test</button>
          </form>
          {testResult && (
            <div style={{ marginTop: '10px', fontSize: '0.88rem' }}>
              <div>
                <strong>Intent:</strong> {testResult.intent} ({testResult.category}) • <strong>Score:</strong> {testResult.confidence} •{' '}
                <strong>{testResult.recognized ? 'Recognized' : 'Unrecognized'}</strong>
              </div>
              <div className="muted">Capability: {testResult.capability}</div>
              {testResult.honest_gap_note && <div className="muted">{testResult.honest_gap_note}</div>}
              {testResult.matches.slice(0, 2).map((m) => (
                <div key={m.question_id} style={{ marginTop: '4px' }}>
                  <code>{m.question_id}</code> ({m.score}): {m.question_text}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Question Intelligence Catalogue ({items.length} / {total})</h2>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
          <input
            type="text"
            className="input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search question or ID..."
            style={{ minWidth: '200px', flex: 1 }}
          />
          <button type="button" className="btn btn-ghost btn-small" onClick={() => void loadAll()}>Search</button>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All 14 categories</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select className="select" value={intent} onChange={(e) => setIntent(e.target.value)}>
            <option value="">All intents</option>
            {intents.map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
          <select className="select" value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="">All languages</option>
            <option value="en">English</option>
            <option value="hinglish">Hinglish</option>
            <option value="hi">Hindi</option>
          </select>
        </div>

        <div style={{ maxHeight: '360px', overflowY: 'auto' }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Question</th>
                <th>Category</th>
                <th>Intent</th>
                <th>Capability</th>
                <th>Lang</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {items.slice(0, 80).map((it) => (
                <tr key={it.id} style={{ opacity: it.enabled ? 1 : 0.55 }}>
                  <td><code>{it.question_id}</code></td>
                  <td>{it.question_text}</td>
                  <td>{it.category}</td>
                  <td>{it.intent}</td>
                  <td><code>{it.capability}</code></td>
                  <td>{it.language}</td>
                  <td>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => void handleToggle(it)}>
                      {it.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="admin-grid-2">
        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2 className="admin-panel-title">Add Question Entry</h2>
          </div>
          <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <input
              type="text"
              className="input"
              placeholder="Example question..."
              value={newForm.question_text}
              onChange={(e) => setNewForm((p) => ({ ...p, question_text: e.target.value }))}
              required
            />
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                className="input"
                placeholder="Category"
                value={newForm.category}
                onChange={(e) => setNewForm((p) => ({ ...p, category: e.target.value }))}
                style={{ flex: 1 }}
              />
              <input
                type="text"
                className="input"
                placeholder="Intent"
                value={newForm.intent}
                onChange={(e) => setNewForm((p) => ({ ...p, intent: e.target.value }))}
                style={{ width: '130px' }}
              />
              <select className="select" value={newForm.language} onChange={(e) => setNewForm((p) => ({ ...p, language: e.target.value }))}>
                <option value="en">EN</option>
                <option value="hinglish">Hinglish</option>
                <option value="hi">HI</option>
              </select>
            </div>
            <textarea
              rows={2}
              className="input"
              placeholder="Optional Hindi/Hinglish/English variations (one per line)"
              value={newForm.variationsText}
              onChange={(e) => setNewForm((p) => ({ ...p, variationsText: e.target.value }))}
            />
            <button type="submit" className="btn btn-primary btn-small" disabled={busy}>Add &amp; Version</button>
          </form>
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2 className="admin-panel-title">Library Versions &amp; Telemetry</h2>
          </div>
          <div style={{ fontSize: '0.86rem', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {versions.slice(0, 5).map((v) => (
              <div key={v.version_number} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span><strong>v{v.version_number}</strong> ({v.entry_count} entries) — {v.note}</span>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => void handleRollback(v.version_number)}>
                  Rollback
                </button>
              </div>
            ))}
            {imports.length > 0 && (
              <div className="muted" style={{ marginTop: '6px' }}>
                Last import: {imports[0].filename} (+{imports[0].added_count}, {imports[0].skipped_duplicates} dupes)
              </div>
            )}
            <hr style={{ width: '100%', border: 'none', borderTop: '1px solid var(--line)' }} />
            <strong>Top Queries ({telemetry.length}) &amp; Unrecognized ({unrecognized.length})</strong>
            {telemetry.slice(0, 5).map((t, idx) => (
              <div key={idx} className="muted">
                {t.count}× "{t.query}" → {t.matched_intent} ({t.similarity_score}) [{t.surface}]
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
