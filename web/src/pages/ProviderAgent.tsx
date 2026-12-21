import { useEffect, useState, type FormEvent } from 'react';
import { AgentTaskPanel, type AgentTaskItem } from '../components/AgentTaskPanel';
import { PageHead, SignInPrompt } from '../components/Shell';
import { ErrorNote, Loading, TrustDisclaimer } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../state';

type ProviderOverview = {
  organization: { id: number; name: string; city: string } | null;
  enquiries_count: number;
  pending_enquiries: number;
  enquiries: {
    id: number;
    patient_name: string;
    category: string;
    summary: string;
    status: string;
    draft_reply: string;
    created_at: string | null;
  }[];
};

export default function ProviderAgent() {
  const { t, lang } = useI18n();
  const { user, loading: authLoading } = useAuth();

  const [overview, setOverview] = useState<ProviderOverview | null>(null);
  const [tasks, setTasks] = useState<AgentTaskItem[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isProvider = user && (user.role === 'staff' || user.role === 'admin');

  async function loadAll() {
    if (!isProvider) return;
    setLoading(true);
    setError(null);
    try {
      const [ov, tk] = await Promise.all([
        api<ProviderOverview>('/agent/provider/overview'),
        api<{ tasks: AgentTaskItem[] }>('/agent/tasks?surface=provider'),
      ]);
      setOverview(ov);
      setTasks(tk.tasks || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load provider workspace.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (isProvider) void loadAll();
    else setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role]);

  async function sendTask(message: string) {
    if (!message.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ session_id: number; task: AgentTaskItem }>('/agent/message', {
        method: 'POST',
        body: { session_id: sessionId, surface: 'provider', message: message.trim() },
      });
      setSessionId(res.session_id);
      setPrompt('');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not run provider agent.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await sendTask(prompt);
  }

  async function act(path: string) {
    setBusy(true);
    setError(null);
    try {
      await api(path, { method: 'POST' });
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  if (authLoading || loading) return <div className="page"><Loading label={t('loading')} /></div>;
  if (!user) return <div className="page"><PageHead title="TRACE Provider Agent" /><SignInPrompt message="Sign in with a staff or admin account to access the Provider Agent." next="/provider" /></div>;
  if (!isProvider) {
    return (
      <div className="page">
        <PageHead title="TRACE Provider Agent" />
        <ErrorNote message="Staff or admin role is required to access organization workflows." />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHead
        title="TRACE Provider Agent"
        body={
          overview?.organization
            ? `${overview.organization.name} (${overview.organization.city}) — Approval-first enquiry & workflow coordination.`
            : 'Organization-isolated workflow automation for hospitals and clinics.'
        }
      />

      <ErrorNote message={error} />

      <div className="tj-stat-grid" style={{ marginBottom: 20 }}>
        <div className="tj-stat-card"><p className="stat-num">{overview?.enquiries_count ?? 0}</p><p className="stat-label">Total enquiries</p></div>
        <div className="tj-stat-card"><p className="stat-num">{overview?.pending_enquiries ?? 0}</p><p className="stat-label">Pending enquiries</p></div>
        <div className="tj-stat-card"><p className="stat-num">{tasks.length}</p><p className="stat-label">Agent workflows</p></div>
        <div className="tj-stat-card"><p className="stat-num">{overview?.organization?.city || '—'}</p><p className="stat-label">Organization city</p></div>
      </div>

      <section className="tj-card" style={{ marginBottom: 20 }}>
        <h2 className="section-h">Coordinate Provider Workflow</h2>
        <div className="chip-row" style={{ marginBottom: 12 }}>
          <button type="button" className="chip" disabled={busy} onClick={() => void sendTask('Review pending enquiries')}>
            Review pending enquiries
          </button>
          <button type="button" className="chip" disabled={busy} onClick={() => void sendTask('Draft a reply for the next pending enquiry')}>
            Draft reply for pending enquiry
          </button>
        </div>
        <form className="chat-form" onSubmit={handleSubmit}>
          <input
            className="input chat-input"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask Provider Agent (e.g., Draft reply for pending enquiry)..."
            minLength={2}
          />
          <button type="submit" className="btn btn-primary" disabled={busy || prompt.trim().length < 2}>
            {busy ? t('loading') : 'Run Agent'}
          </button>
        </form>
      </section>

      <div className="split plans-split">
        <section style={{ display: 'grid', gap: 12 }}>
          <h2 className="section-h">Organization Enquiries ({overview?.enquiries.length ?? 0})</h2>
          {(overview?.enquiries || []).map((eq) => (
            <div key={eq.id} className="tj-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <strong>{eq.patient_name}</strong>
                <span className="tag">{eq.status}</span>
              </div>
              <p className="hint" style={{ margin: '4px 0' }}>{eq.category.replace(/_/g, ' ')}</p>
              <p style={{ margin: '6px 0 0', fontSize: '0.92rem' }}>{eq.summary}</p>
              {eq.draft_reply ? (
                <p className="hint" style={{ margin: '8px 0 0', padding: '8px 10px', borderRadius: 10, background: 'var(--bg)' }}>
                  <strong>Saved draft:</strong> {eq.draft_reply}
                </p>
              ) : null}
            </div>
          ))}
        </section>

        <section style={{ display: 'grid', gap: 12 }}>
          <h2 className="section-h">Agent Tasks &amp; Approvals ({tasks.length})</h2>
          {tasks.length === 0 ? <p className="empty-note">No provider agent tasks yet.</p> : null}
          {tasks.map((task) => (
            <AgentTaskPanel
              key={task.id}
              task={task}
              busy={busy}
              onApprove={(aid) => void act(`/agent/approvals/${aid}/approve`)}
              onReject={(aid) => void act(`/agent/approvals/${aid}/reject`)}
              onCancel={(tid) => void act(`/agent/tasks/${tid}/cancel`)}
              onRetry={(tid) => void act(`/agent/tasks/${tid}/retry`)}
            />
          ))}
        </section>
      </div>

      <TrustDisclaimer lang={lang} />
    </div>
  );
}
