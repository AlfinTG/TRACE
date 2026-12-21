import React from 'react';
import { Link } from 'react-router-dom';

export type AgentCard =
  | {
      type: 'hospitals';
      city: string;
      hospitals: {
        id: number;
        name: string;
        area: string;
        city: string;
        type: string;
        price_band: string;
      }[];
    }
  | {
      type: 'estimate';
      treatment_name: string;
      city: string;
      low: number;
      mid: number;
      high: number;
      disclaimer: string;
    }
  | {
      type: 'schemes';
      evaluated: number;
      results: {
        slug: string;
        name: string;
        status: string;
        explanation: string;
      }[];
    }
  | {
      type: 'bill_check';
      verdict: string;
      quoted_total: number;
      benchmark_low: number;
      benchmark_high: number;
      summary: string;
    }
  | {
      type: 'report';
      total_count: number;
      abnormal_count: number;
      summary: string;
      disclaimer: string;
    }
  | { type: 'created_record'; title: string; link: string }
  | {
      type: 'approval';
      approval_id: number;
      prompt: string;
      detail: string;
      status: string;
    }
  | { type: 'emergency'; message: string }
  | {
      type: 'phr_summary';
      profile_name: string;
      relation: string;
      documents: { id: number; title: string; category: string; document_date?: string }[];
      history: { id: number; entry_type: string; title: string }[];
      appointments: { id: number; doctor_name: string; hospital_name: string; preferred_date: string; status: string }[];
    }
  | {
      type: 'blood_banks';
      city: string;
      blood_group?: string | null;
      component?: string;
      donor_count?: number;
      blood_banks: {
        id: number;
        name: string;
        address: string;
        phone: string;
        operating_hours: string;
        directions_url: string;
        verification_status: string;
        units_note: string;
        distance_km?: number | null;
      }[];
      safety_note?: string;
    }
  | {
      type: 'blood_requests';
      requests: { id: number; blood_group: string; component: string; city: string; status: string; hospital_name: string }[];
    }
  | {
      type: 'document_qa';
      document_id?: number | null;
      document_title?: string | null;
      answer: string;
      citations: { document_id: number; title: string; page: number; snippet: string }[];
      disclaimer: string;
    }
  | {
      type: 'document_compare';
      first_document: { id: number; title: string; document_date: string };
      second_document: { id: number; title: string; document_date: string };
      comparisons: {
        field_label: string;
        first_value: string;
        first_page: number;
        second_value: string;
        second_page: number;
        delta: number | null;
        unit: string;
      }[];
      summary: string;
      disclaimer: string;
    }
  | {
      type: 'triage';
      specialty_label: string;
      guidance: string;
      emergency?: boolean;
    }
  | {
      type: 'comparison';
      city: string;
      treatment_name: string;
      rows: {
        hospital_id: number;
        hospital_name: string;
        price_band: string;
        low: number;
        mid: number;
        high: number;
      }[];
    };

export type AgentChatMessage = {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  cards: AgentCard[];
  quick_replies: string[];
  created_at: string | null;
};

interface Props {
  cards: AgentCard[];
  busy?: boolean;
  onApprove: (approvalId: number) => void;
  onReject: (approvalId: number) => void;
}

const cardStyle: React.CSSProperties = {
  background: 'var(--surface)',
  border: '1px solid var(--line)',
  borderRadius: '14px',
  padding: '12px 14px',
  marginTop: '10px',
  minWidth: 0,
  overflowWrap: 'anywhere',
};

const formatInr = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value || 0);

const schemeStatusLabel = (status: string) => {
  switch (status) {
    case 'POTENTIAL_MATCH':
      return 'Potential match';
    case 'MORE_INFORMATION_REQUIRED':
      return 'More info needed';
    case 'CRITERIA_NOT_MATCHED':
      return 'Criteria not matched';
    case 'OFFICIAL_VERIFICATION_REQUIRED':
      return 'Official check needed';
    default:
      return status.replace(/_/g, ' ');
  }
};

export const AgentChatCards: React.FC<Props> = ({
  cards,
  busy = false,
  onApprove,
  onReject,
}) => {
  if (!cards || cards.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
      {cards.map((card, idx) => {
        if (card.type === 'emergency') {
          return (
            <div
              key={idx}
              style={{
                ...cardStyle,
                borderColor: '#d9534f',
                background: 'rgba(217, 83, 79, 0.08)',
              }}
            >
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#c9302c', marginBottom: '4px' }}>
                Urgent Care Guidance
              </div>
              <div style={{ fontSize: '0.88rem', lineHeight: 1.5 }}>{card.message}</div>
              <div style={{ marginTop: '8px' }}>
                <Link to="/emergency" className="btn btn-ghost btn-small">
                  Open Emergency Guidance
                </Link>
              </div>
            </div>
          );
        }

        if (card.type === 'hospitals') {
          return (
            <div key={idx} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.9rem', color: 'var(--ink)' }}>
                  Hospitals {card.city ? `in ${card.city}` : ''}
                </strong>
                <Link
                  to={card.city ? `/hospitals?city=${encodeURIComponent(card.city)}` : '/hospitals'}
                  style={{ fontSize: '0.8rem', color: 'var(--ink)', textDecoration: 'underline' }}
                >
                  View all &amp; compare
                </Link>
              </div>
              {card.hospitals.length === 0 ? (
                <div className="muted" style={{ fontSize: '0.85rem' }}>
                  No matching facilities found for this filter.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {card.hospitals.map((h) => (
                    <Link
                      key={h.id}
                      to={`/hospitals/${h.id}?city=${encodeURIComponent(h.city || card.city || '')}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '8px 10px',
                        borderRadius: '10px',
                        background: 'var(--bg)',
                        border: '1px solid var(--line)',
                        textDecoration: 'none',
                        color: 'var(--ink)',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{h.name}</div>
                        <div className="muted" style={{ fontSize: '0.78rem' }}>
                          {[h.area, h.city, h.type].filter(Boolean).join(' • ')}
                        </div>
                      </div>
                      {h.price_band && (
                        <span
                          style={{
                            fontSize: '0.75rem',
                            padding: '3px 9px',
                            borderRadius: '999px',
                            background: 'var(--surface)',
                            border: '1px solid var(--line)',
                            textTransform: 'capitalize',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {h.price_band}
                        </span>
                      )}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          );
        }

        if (card.type === 'estimate') {
          return (
            <div key={idx} style={cardStyle}>
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--ink)', marginBottom: '6px' }}>
                Indicative Cost Range — {card.treatment_name}
                {card.city ? ` (${card.city})` : ''}
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: '8px',
                  marginBottom: '8px',
                }}
              >
                <div style={{ background: 'var(--bg)', padding: '8px', borderRadius: '10px', textAlign: 'center' }}>
                  <div className="muted" style={{ fontSize: '0.72rem' }}>Low</div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{formatInr(card.low)}</div>
                </div>
                <div style={{ background: 'var(--accent-soft)', padding: '8px', borderRadius: '10px', textAlign: 'center' }}>
                  <div className="muted" style={{ fontSize: '0.72rem' }}>Typical</div>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{formatInr(card.mid)}</div>
                </div>
                <div style={{ background: 'var(--bg)', padding: '8px', borderRadius: '10px', textAlign: 'center' }}>
                  <div className="muted" style={{ fontSize: '0.72rem' }}>High</div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{formatInr(card.high)}</div>
                </div>
              </div>
              <div className="muted" style={{ fontSize: '0.78rem', lineHeight: 1.4 }}>
                {card.disclaimer}
              </div>
            </div>
          );
        }

        if (card.type === 'schemes') {
          return (
            <div key={idx} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ fontSize: '0.9rem', color: 'var(--ink)' }}>
                  Government Healthcare Schemes ({card.evaluated} checked)
                </strong>
                <Link to="/schemes" style={{ fontSize: '0.8rem', color: 'var(--ink)', textDecoration: 'underline' }}>
                  Open SchemeMatch
                </Link>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {card.results.map((s) => (
                  <Link
                    key={s.slug}
                    to={`/schemes/${s.slug}`}
                    style={{
                      display: 'block',
                      padding: '8px 10px',
                      borderRadius: '10px',
                      background: 'var(--bg)',
                      border: '1px solid var(--line)',
                      textDecoration: 'none',
                      color: 'var(--ink)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600, fontSize: '0.86rem' }}>{s.name}</span>
                      <span
                        style={{
                          fontSize: '0.74rem',
                          padding: '2px 8px',
                          borderRadius: '999px',
                          background: 'var(--surface)',
                          border: '1px solid var(--line)',
                        }}
                      >
                        {schemeStatusLabel(s.status)}
                      </span>
                    </div>
                    {s.explanation && (
                      <div className="muted" style={{ fontSize: '0.78rem', marginTop: '4px', lineHeight: 1.4 }}>
                        {s.explanation}
                      </div>
                    )}
                  </Link>
                ))}
              </div>
            </div>
          );
        }

        if (card.type === 'bill_check') {
          return (
            <div key={idx} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.9rem', color: 'var(--ink)' }}>Bill Benchmark Review</strong>
                <span
                  style={{
                    fontSize: '0.75rem',
                    padding: '2px 9px',
                    borderRadius: '999px',
                    background: 'var(--accent-soft)',
                    color: 'var(--ink)',
                    fontWeight: 600,
                    textTransform: 'capitalize',
                  }}
                >
                  {card.verdict.replace(/_/g, ' ')}
                </span>
              </div>
              <div style={{ fontSize: '0.85rem', marginBottom: '6px' }}>
                Quoted: <strong>{formatInr(card.quoted_total)}</strong> • Benchmark:{' '}
                <strong>
                  {formatInr(card.benchmark_low)} – {formatInr(card.benchmark_high)}
                </strong>
              </div>
              <div className="muted" style={{ fontSize: '0.82rem', lineHeight: 1.45 }}>
                {card.summary}
              </div>
            </div>
          );
        }

        if (card.type === 'report') {
          return (
            <div key={idx} style={cardStyle}>
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--ink)', marginBottom: '4px' }}>
                Medical Report Summary
              </div>
              <div style={{ fontSize: '0.84rem', marginBottom: '6px' }}>
                {card.total_count} values reviewed • {card.abnormal_count} outside standard reference range
              </div>
              <div style={{ fontSize: '0.84rem', lineHeight: 1.5, marginBottom: '6px' }}>{card.summary}</div>
              <div className="muted" style={{ fontSize: '0.76rem' }}>{card.disclaimer}</div>
            </div>
          );
        }

        if (card.type === 'created_record') {
          return (
            <div
              key={idx}
              style={{
                ...cardStyle,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
                background: 'var(--bg)',
              }}
            >
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--ink)' }}>{card.title}</div>
                <div className="muted" style={{ fontSize: '0.78rem' }}>Saved to your TRACE account</div>
              </div>
              <Link to={card.link} className="btn btn-primary btn-small">
                Open
              </Link>
            </div>
          );
        }

        if (card.type === 'approval') {
          const isPending = card.status === 'PENDING';
          const isApproved = card.status === 'APPROVED';
          return (
            <div
              key={idx}
              style={{
                ...cardStyle,
                borderColor: isPending ? 'var(--accent)' : 'var(--line)',
                background: isPending ? 'var(--accent-soft)' : 'var(--bg)',
              }}
            >
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--ink)', marginBottom: '4px' }}>
                {isPending ? `Would you like me to proceed with: ${card.prompt}?` : card.prompt}
              </div>
              {card.detail && (
                <div className="muted" style={{ fontSize: '0.82rem', lineHeight: 1.45, marginBottom: '10px' }}>
                  {card.detail}
                </div>
              )}
              {isPending ? (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-small"
                    disabled={busy}
                    onClick={() => onApprove(card.approval_id)}
                  >
                    {busy ? 'Saving...' : 'Approve & Save'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    disabled={busy}
                    onClick={() => onReject(card.approval_id)}
                  >
                    Not now
                  </button>
                </div>
              ) : (
                <div
                  style={{
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    color: isApproved ? 'var(--ink)' : 'var(--muted)',
                  }}
                >
                  {isApproved ? 'Approved and saved' : 'Declined'}
                </div>
              )}
            </div>
          );
        }

        if (card.type === 'document_qa') {
          return (
            <div key={idx} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.9rem', color: 'var(--ink)' }}>
                  {card.document_title || 'Document Intelligence'}
                </strong>
                <Link to="/documents" style={{ fontSize: '0.8rem', color: 'var(--ink)', textDecoration: 'underline' }}>
                  Open Document Library
                </Link>
              </div>
              {card.citations && card.citations.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '6px' }}>
                  {card.citations.map((c, cIdx) => (
                    <div key={cIdx} style={{ fontSize: '0.78rem', padding: '6px 8px', borderRadius: '8px', background: 'var(--bg)', border: '1px solid var(--line)' }}>
                      <strong>Page {c.page}:</strong> {c.snippet}
                    </div>
                  ))}
                </div>
              )}
              <div className="muted" style={{ fontSize: '0.75rem' }}>{card.disclaimer}</div>
            </div>
          );
        }

        if (card.type === 'document_compare') {
          return (
            <div key={idx} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.9rem', color: 'var(--ink)' }}>
                  Document Comparison
                </strong>
                <Link to="/documents" style={{ fontSize: '0.8rem', color: 'var(--ink)', textDecoration: 'underline' }}>
                  Open Document Library
                </Link>
              </div>
              <div className="muted" style={{ fontSize: '0.8rem', marginBottom: '8px' }}>
                {card.first_document.title} vs {card.second_document.title}
              </div>
              {card.comparisons.length > 0 && (
                <div style={{ display: 'grid', gap: '6px', marginBottom: '8px' }}>
                  {card.comparisons.map((row, rIdx) => (
                    <div key={rIdx} style={{ padding: '7px 10px', borderRadius: '8px', background: 'var(--bg)', border: '1px solid var(--line)', fontSize: '0.82rem' }}>
                      <div style={{ fontWeight: 600 }}>{row.field_label}</div>
                      <div className="muted" style={{ fontSize: '0.78rem' }}>
                        Earlier (p.{row.first_page}): {row.first_value} → Latest (p.{row.second_page}): {row.second_value}
                        {row.delta !== null ? ` (Δ ${row.delta > 0 ? '+' : ''}${row.delta}${row.unit ? ' ' + row.unit : ''})` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="muted" style={{ fontSize: '0.75rem' }}>{card.disclaimer}</div>
            </div>
          );
        }

        if (card.type === 'triage') {
          return (
            <div key={idx} style={cardStyle}>
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--ink)', marginBottom: '4px' }}>
                Suggested Specialty: {card.specialty_label}
              </div>
              <div className="muted" style={{ fontSize: '0.82rem', lineHeight: 1.45 }}>
                {card.guidance}
              </div>
            </div>
          );
        }

        if (card.type === 'comparison') {
          return (
            <div key={idx} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.9rem', color: 'var(--ink)' }}>
                  Hospital Comparison — {card.treatment_name} ({card.city})
                </strong>
                <Link to="/compare" style={{ fontSize: '0.8rem', color: 'var(--ink)', textDecoration: 'underline' }}>
                  Open Compare
                </Link>
              </div>
              <div style={{ display: 'grid', gap: '6px' }}>
                {card.rows.map((r) => (
                  <Link
                    key={r.hospital_id}
                    to={`/hospitals/${r.hospital_id}?city=${encodeURIComponent(card.city || '')}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '8px 10px',
                      borderRadius: '10px',
                      background: 'var(--bg)',
                      border: '1px solid var(--line)',
                      textDecoration: 'none',
                      color: 'var(--ink)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>{r.hospital_name}</div>
                      <div className="muted" style={{ fontSize: '0.76rem', textTransform: 'capitalize' }}>
                        {r.price_band} band
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', fontSize: '0.82rem', fontWeight: 700 }}>
                      {formatInr(r.low)} – {formatInr(r.high)}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          );
        }

        if (card.type === 'phr_summary') {
          const docs = (card.documents || []) as { id: number; title: string; category: string; document_date?: string }[];
          const hist = (card.history || []) as { id: number; entry_type: string; title: string }[];
          const appts = (card.appointments || []) as { id: number; doctor_name: string; hospital_name: string; preferred_date: string; status: string }[];
          return (
            <div key={idx} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.9rem' }}>
                  Health Records — {card.profile_name} ({card.relation})
                </strong>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <Link to="/records" style={{ fontSize: '0.8rem', color: 'var(--ink)', textDecoration: 'underline' }}>
                    Open Health Records
                  </Link>
                  <Link to="/appointments" style={{ fontSize: '0.8rem', color: 'var(--ink)', textDecoration: 'underline' }}>
                    Appointments
                  </Link>
                </div>
              </div>
              <div className="muted" style={{ fontSize: '0.82rem' }}>
                Documents: {docs.length} • History items: {hist.length} • Appointments: {appts.length}
              </div>
              {docs.slice(0, 3).map((d) => (
                <div key={d.id} style={{ fontSize: '0.82rem', marginTop: '4px' }}>
                  • {d.title} ({d.category}{d.document_date ? ` • ${d.document_date}` : ''})
                </div>
              ))}
              {appts.slice(0, 2).map((a) => (
                <div key={a.id} style={{ fontSize: '0.82rem', marginTop: '4px' }}>
                  • {a.doctor_name} at {a.hospital_name} on {a.preferred_date} ({a.status})
                </div>
              ))}
            </div>
          );
        }

        if (card.type === 'blood_banks') {
          return (
            <div key={idx} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.9rem' }}>
                  Blood Banks — {card.city}{card.blood_group ? ` (${card.blood_group})` : ''}
                </strong>
                {typeof card.donor_count === 'number' && card.donor_count > 0 && (
                  <span className="muted" style={{ fontSize: '0.78rem' }}>
                    {card.donor_count} consented donor(s) in {card.city}
                  </span>
                )}
              </div>
              <div style={{ display: 'grid', gap: '6px' }}>
                {card.blood_banks.map((b) => (
                  <div key={b.id} style={{ padding: '8px 10px', borderRadius: '10px', background: 'var(--bg)', border: '1px solid var(--line)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.85rem' }}>{b.name}</strong>
                      <span className="muted" style={{ fontSize: '0.74rem' }}>{b.verification_status.replace(/_/g, ' ')}</span>
                    </div>
                    <div className="muted" style={{ fontSize: '0.78rem' }}>{b.address} • {b.phone}</div>
                    <div style={{ display: 'flex', gap: '8px', marginTop: '4px', fontSize: '0.78rem' }}>
                      <a href={`tel:${b.phone}`}>Call</a>
                      <a href={b.directions_url} target="_blank" rel="noopener noreferrer">Directions</a>
                    </div>
                  </div>
                ))}
              </div>
              {card.safety_note && <div className="muted" style={{ fontSize: '0.75rem', marginTop: '6px' }}>{card.safety_note}</div>}
            </div>
          );
        }

        if (card.type === 'blood_requests') {
          return (
            <div key={idx} style={cardStyle}>
              <strong style={{ fontSize: '0.9rem' }}>Your Blood Requests ({card.requests.length})</strong>
              {card.requests.map((r) => (
                <div key={r.id} style={{ fontSize: '0.82rem', marginTop: '4px' }}>
                  • #{r.id} {r.blood_group} ({r.component}) in {r.city} — <strong>{r.status.replace(/_/g, ' ')}</strong>
                </div>
              ))}
            </div>
          );
        }

        return null;
      })}
    </div>
  );
};
