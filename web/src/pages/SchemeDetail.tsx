import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ErrorNote, Loading, TrustDisclaimer } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';

type SchemeRule = {
  id: number;
  criterion_key: string;
  criterion_type: string;
  operator: string;
  expected_value: { value?: unknown };
  explanation: string;
  source_reference: string;
};

type DocReq = {
  id: number;
  document_type: string;
  title: string;
  description: string;
  mandatory: boolean;
  applicable_condition: string;
};

type SchemeFull = {
  id: number;
  slug: string;
  name: string;
  description: string;
  authority: string;
  applicable_states: string[];
  category: string;
  beneficiary_categories: string[];
  benefits_summary: string;
  limitations_summary: string;
  verification_instructions: string;
  official_source_url: string;
  official_verification_url: string;
  application_url: string;
  last_verified_at: string;
  rule_version: string;
  rules: SchemeRule[];
  document_requirements: DocReq[];
};

type AssessmentDetail = {
  id: number;
  status: string;
  matched_criteria: string[];
  unmet_criteria: string[];
  missing_information: string[];
  explanation: string;
  evaluated_rule_version: string;
};

export default function SchemeDetail() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const assessmentId = params.get('assessment_id');
  const { t, lang } = useI18n();

  const [scheme, setScheme] = useState<SchemeFull | null>(null);
  const [assessment, setAssessment] = useState<AssessmentDetail | null>(null);
  const [checkedDocs, setCheckedDocs] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    Promise.all([
      api<{ scheme: SchemeFull }>(`/schemes/${slug}`),
      assessmentId ? api<{ assessment: AssessmentDetail }>(`/schemes/assessments/${assessmentId}`).catch(() => null) : Promise.resolve(null),
    ])
      .then(([sData, aData]) => {
        setScheme(sData.scheme);
        if (aData?.assessment) setAssessment(aData.assessment);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Scheme not found.'))
      .finally(() => setLoading(false));
  }, [slug, assessmentId]);

  if (loading) return <div className="page"><Loading label={t('loading')} /></div>;
  if (!scheme) return <div className="page"><ErrorNote message={error || 'Scheme not found.'} /><Link to="/schemes" className="text-link">← Back to SchemeMatch</Link></div>;

  return (
    <div className="page">
      <Link to="/schemes" className="text-link back-link">← Back to SchemeMatch</Link>

      <header className="plan-head" style={{ marginBottom: 18 }}>
        <div>
          <h1 className="page-title">{scheme.name}</h1>
          <p className="page-sub">
            {scheme.authority} • {(scheme.applicable_states || []).join(', ')} • Verified: {scheme.last_verified_at}
          </p>
        </div>
        <span className="tag">Rule {scheme.rule_version}</span>
      </header>

      <div style={{ display: 'grid', gap: 18 }}>
        {assessment ? (
          <section className="tj-card">
            <h2 className="section-h">Your Assessment Outcome: {assessment.status.replace(/_/g, ' ')}</h2>
            <p>{assessment.explanation}</p>
            {assessment.matched_criteria.length > 0 ? (
              <div style={{ marginTop: 10 }}>
                <strong>Matched criteria:</strong>
                <ul>{assessment.matched_criteria.map((c, i) => <li key={i}>{c}</li>)}</ul>
              </div>
            ) : null}
            {assessment.unmet_criteria.length > 0 ? (
              <div style={{ marginTop: 10 }}>
                <strong>Unmet criteria:</strong>
                <ul>{assessment.unmet_criteria.map((c, i) => <li key={i}>{c}</li>)}</ul>
              </div>
            ) : null}
            {assessment.missing_information.length > 0 ? (
              <div style={{ marginTop: 10 }}>
                <strong>Missing information:</strong>
                <ul>{assessment.missing_information.map((c, i) => <li key={i}>{c}</li>)}</ul>
              </div>
            ) : null}
          </section>
        ) : null}

        <section className="tj-card">
          <h2 className="section-h">What this scheme provides</h2>
          <p>{scheme.benefits_summary}</p>
          <p className="hint" style={{ marginTop: 8 }}>{scheme.description}</p>
        </section>

        <section className="tj-card">
          <h2 className="section-h">Who can qualify &amp; limitations</h2>
          <ul>
            {(scheme.beneficiary_categories || []).map((cat, idx) => <li key={idx}>{cat}</li>)}
          </ul>
          <p className="hint" style={{ marginTop: 10 }}>
            <strong>Limitations:</strong> {scheme.limitations_summary}
          </p>

          <details style={{ marginTop: 12 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Detailed eligibility rules (Rule {scheme.rule_version})</summary>
            <ul style={{ marginTop: 10 }}>
              {(scheme.rules || []).map((r) => (
                <li key={r.id}>
                  <strong>[{r.criterion_type}]</strong> {r.explanation} ({r.source_reference})
                </li>
              ))}
            </ul>
          </details>
        </section>

        <section className="tj-card">
          <h2 className="section-h">Document Checklist</h2>
          <p className="hint" style={{ marginBottom: 10 }}>
            Checking off documents here is for your personal preparation only and does not represent official government verification.
          </p>
          <div style={{ display: 'grid', gap: 10 }}>
            {(scheme.document_requirements || []).map((doc) => (
              <label key={doc.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 12, border: '1px solid var(--line)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(checkedDocs[doc.id])}
                  onChange={(e) => setCheckedDocs((prev) => ({ ...prev, [doc.id]: e.target.checked }))}
                />
                <div>
                  <strong>{doc.title}</strong> {doc.mandatory ? <span className="tag" style={{ marginLeft: 6 }}>Required</span> : <span className="tag" style={{ marginLeft: 6 }}>Conditional</span>}
                  <p className="hint" style={{ margin: '4px 0 0' }}>{doc.description} ({doc.applicable_condition})</p>
                </div>
              </label>
            ))}
          </div>
        </section>

        <section className="tj-card">
          <h2 className="section-h">Official Verification &amp; Application</h2>
          <p>{scheme.verification_instructions}</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
            {scheme.official_verification_url ? (
              <a href={scheme.official_verification_url} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-small">
                Open Official Verification Portal
              </a>
            ) : null}
            {scheme.application_url ? (
              <a href={scheme.application_url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-small">
                Official Application / Portal
              </a>
            ) : null}
            {scheme.official_source_url ? (
              <a href={scheme.official_source_url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-small">
                Government Source
              </a>
            ) : null}
          </div>
          <p className="hint" style={{ marginTop: 10 }}>
            Source last verified: {scheme.last_verified_at}
          </p>
        </section>
      </div>

      <TrustDisclaimer lang={lang} />
    </div>
  );
}
