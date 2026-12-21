import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { ErrorNote } from './ui';

type BankItem = {
  id: number;
  name: string;
  city: string;
  area: string;
  pin_code: string;
  phone: string;
  operating_hours: string;
  verification_status: string;
  source_name: string;
  is_active: boolean;
  last_verified_at: string | null;
};

type ReqItem = {
  id: number;
  blood_group: string;
  component: string;
  city: string;
  urgency: string;
  status: string;
  created_at: string | null;
};

type AbuseItem = {
  id: number;
  target_type: string;
  target_id: number;
  reason: string;
  status: string;
  created_at: string | null;
};

export default function AdminBloodBanks() {
  const [banks, setBanks] = useState<BankItem[]>([]);
  const [requests, setRequests] = useState<ReqItem[]>([]);
  const [donorStats, setDonorStats] = useState<{ total_donors: number; consented_donors: number; phone_verified: number } | null>(null);
  const [abuses, setAbuses] = useState<AbuseItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function loadAll() {
    setError(null);
    try {
      const data = await api<{
        blood_banks: BankItem[];
        blood_requests: ReqItem[];
        donor_stats: typeof donorStats;
        abuse_reports: AbuseItem[];
      }>('/admin/blood/overview');
      setBanks(data.blood_banks || []);
      setRequests(data.blood_requests || []);
      setDonorStats(data.donor_stats);
      setAbuses(data.abuse_reports || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load blood bank oversight.');
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function updateStatus(bankId: number, verification_status: string) {
    try {
      await api(`/admin/blood/banks/${bankId}`, { method: 'PATCH', body: { verification_status } });
      setMsg(`Updated blood bank #${bankId} status to ${verification_status}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed.');
    }
  }

  async function resolveAbuse(repId: number) {
    try {
      await api(`/admin/blood/abuse/${repId}`, { method: 'PATCH', body: { status: 'resolved' } });
      setMsg(`Resolved abuse report #${repId}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update abuse report.');
    }
  }

  return (
    <div style={{ display: 'grid', gap: '16px' }}>
      <ErrorNote message={error} />
      {msg && <p className="ok-note">{msg}</p>}

      {donorStats && (
        <div className="admin-panel" style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
          <div><strong>{banks.length}</strong> Indexed Blood Banks</div>
          <div><strong>{requests.length}</strong> Blood Requests</div>
          <div><strong>{donorStats.consented_donors}</strong> / {donorStats.total_donors} Consented Donors ({donorStats.phone_verified} phone verified)</div>
          <div><strong>{abuses.filter((a) => a.status === 'open').length}</strong> Open Abuse Reports</div>
        </div>
      )}

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Blood Banks &amp; Availability Verification ({banks.length})</h2>
        </div>
        <div className="table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>City</th>
                <th>Phone</th>
                <th>Verification Status</th>
                <th>Verify</th>
              </tr>
            </thead>
            <tbody>
              {banks.map((b) => (
                <tr key={b.id}>
                  <td>{b.name}</td>
                  <td>{b.city} ({b.pin_code})</td>
                  <td>{b.phone}</td>
                  <td><code>{b.verification_status}</code></td>
                  <td>
                    <select
                      className="select"
                      value={b.verification_status}
                      onChange={(e) => void updateStatus(b.id, e.target.value)}
                    >
                      <option value="requires_confirmation">requires_confirmation</option>
                      <option value="recently_updated">recently_updated</option>
                      <option value="live_verified">live_verified</option>
                      <option value="unavailable">unavailable</option>
                      <option value="unknown">unknown</option>
                    </select>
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
            <h2 className="admin-panel-title">Recent Blood Requests ({requests.length})</h2>
          </div>
          {requests.length === 0 ? (
            <p className="empty-note">No blood requests yet.</p>
          ) : (
            <div style={{ display: 'grid', gap: 6, fontSize: '0.86rem' }}>
              {requests.map((r) => (
                <div key={r.id}>
                  #{r.id} <strong>{r.blood_group}</strong> ({r.component}) in {r.city} — {r.urgency} [{r.status}]
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2 className="admin-panel-title">Abuse &amp; Consent Reports ({abuses.length})</h2>
          </div>
          {abuses.length === 0 ? (
            <p className="empty-note">No abuse reports.</p>
          ) : (
            <div style={{ display: 'grid', gap: 8, fontSize: '0.86rem' }}>
              {abuses.map((a) => (
                <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span>#{a.id} {a.target_type}:{a.target_id} — {a.reason} [{a.status}]</span>
                  {a.status !== 'resolved' && (
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => void resolveAbuse(a.id)}>Resolve</button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
