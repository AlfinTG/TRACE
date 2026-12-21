import { Link } from 'react-router-dom';

export type AgentStep = {
  id: number;
  step_order: number;
  description: string;
  tool_name: string;
  parameters: Record<string, unknown>;
  depends_on_step_id?: number | null;
  expected_output?: string;
  requires_approval: boolean;
  status: string;
  result_summary: Record<string, any> | null;
  error_detail: string;
};

export type AgentApprovalItem = {
  id: number;
  task_id: number;
  step_id: number;
  action_name: string;
  action_summary: string;
  parameters: Record<string, unknown>;
  status: string;
};

export type AgentTaskItem = {
  id: number;
  session_id: number;
  objective: string;
  intent: string;
  status: string;
  final_response: string;
  completed_steps?: number;
  total_steps?: number;
  steps: AgentStep[];
  approvals: AgentApprovalItem[];
  created_at: string | null;
};

function formatStatus(status: string): string {
  const map: Record<string, string> = {
    CREATED: 'Created',
    PLANNING: 'Planning',
    PENDING: 'Pending',
    EXECUTING: 'In Progress',
    AWAITING_APPROVAL: 'Awaiting Approval',
    COMPLETED: 'Completed',
    PARTIALLY_COMPLETED: 'Partially Completed',
    FAILED: 'Failed',
    CANCELLED: 'Cancelled',
    APPROVED: 'Approved',
    REJECTED: 'Rejected',
    EXPIRED: 'Expired',
  };
  return map[status] || status;
}

export function AgentTaskPanel({
  task,
  busy,
  onApprove,
  onReject,
  onCancel,
  onRetry,
}: {
  task: AgentTaskItem;
  busy: boolean;
  onApprove: (approvalId: number) => void;
  onReject: (approvalId: number) => void;
  onCancel: (taskId: number) => void;
  onRetry: (taskId: number) => void;
}) {
  const pendingApprovals = task.approvals.filter((a) => a.status === 'PENDING');
  const hasFailedRead = task.steps.some((s) => s.status === 'FAILED' && !s.requires_approval);
  const totalSteps = task.total_steps ?? task.steps.length;
  const completedSteps = task.completed_steps ?? task.steps.filter((s) => s.status === 'COMPLETED').length;
  const pct = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : task.status === 'COMPLETED' ? 100 : 0;

  return (
    <div className="tj-card" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <span className="tag">Agent Task #{task.id} • {task.intent.replace(/_/g, ' ')}</span>
          <p style={{ margin: '8px 0 2px', fontWeight: 600 }}>{task.objective}</p>
          <p className="hint" style={{ margin: 0 }}>{task.final_response}</p>
        </div>
        <span className="tag">{formatStatus(task.status)}</span>
      </div>

      {totalSteps > 0 ? (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', marginBottom: 4 }}>
            <span className="hint" style={{ margin: 0 }}>Progress: {completedSteps}/{totalSteps} steps</span>
            <strong>{pct}%</strong>
          </div>
          <div className="meter-track" style={{ height: 6 }}>
            <div className="meter-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      ) : null}

      {task.steps.length > 0 ? (
        <div style={{ display: 'grid', gap: 8 }}>
          {task.steps.map((s) => (
            <div key={s.id} style={{ padding: '10px 12px', borderRadius: 12, border: '1px solid var(--line)', background: 'var(--bg)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.9rem' }}>
                  {s.step_order}. {s.description}
                </strong>
                <span className="tag">{formatStatus(s.status)}</span>
              </div>
              <p className="hint" style={{ margin: '4px 0 0', fontSize: '0.8rem' }}>
                Tool: <code>{s.tool_name}</code>
                {s.depends_on_step_id ? ` • Depends on step #${s.step_order - 1}` : ''}
                {s.expected_output ? ` • Expected: ${s.expected_output}` : ''}
              </p>
              {s.error_detail ? <p className="error-note" style={{ margin: '6px 0 0' }}>{s.error_detail}</p> : null}
              {s.status === 'COMPLETED' && s.result_summary?.link ? (
                <div style={{ marginTop: 8 }}>
                  <Link to={String(s.result_summary.link)} className="btn btn-primary btn-small">
                    Open Created Record
                  </Link>
                </div>
              ) : null}
              {s.status === 'COMPLETED' && s.result_summary && !s.result_summary.link ? (
                <p className="hint" style={{ margin: '6px 0 0', fontSize: '0.84rem' }}>
                  {s.result_summary.summary
                    ? String(s.result_summary.summary)
                    : s.result_summary.mid
                      ? `Indicative estimate: ₹${s.result_summary.low} – ₹${s.result_summary.high} (${s.result_summary.city})`
                      : s.result_summary.count !== undefined
                        ? `Found ${s.result_summary.count} record(s).`
                        : s.result_summary.evaluated !== undefined
                          ? `Evaluated ${s.result_summary.evaluated} schemes.`
                          : 'Completed.'}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {pendingApprovals.length > 0 ? (
        <div style={{ display: 'grid', gap: 10 }}>
          {pendingApprovals.map((ap) => (
            <div key={ap.id} style={{ padding: 14, borderRadius: 14, border: '1px solid var(--accent)', background: 'var(--accent-soft)' }}>
              <p style={{ margin: '0 0 6px', fontWeight: 700, fontSize: '0.92rem' }}>
                Approval required: {ap.action_summary}
              </p>
              <p className="hint" style={{ margin: '0 0 10px', fontSize: '0.84rem' }}>
                Action: <code>{ap.action_name}</code> — Nothing is saved or modified until you approve.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => onApprove(ap.id)}>
                  Approve &amp; Execute
                </button>
                <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => onReject(ap.id)}>
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {['CREATED', 'PLANNING', 'AWAITING_APPROVAL', 'PARTIALLY_COMPLETED'].includes(task.status) ? (
          <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => onCancel(task.id)}>
            Cancel Workflow
          </button>
        ) : null}
        {hasFailedRead ? (
          <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => onRetry(task.id)}>
            Retry Failed Step
          </button>
        ) : null}
      </div>
    </div>
  );
}
