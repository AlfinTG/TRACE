import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHead, SignInPrompt } from '../components/Shell';
import { ErrorNote, Field, Loading, TrustDisclaimer } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../state';

type SchemeSummary = {
  id: number;
  slug: string;
  name: string;
  description: string;
  authority: string;
  applicable_states: string[];
  category: string;
  benefits_summary: string;
  official_source_url: string;
  last_verified_at: string;
  rule_version: string;
};

type Assessment = {
  id: number;
  scheme_slug: string;
  scheme_name: string;
  benefits_summary: string;
  official_verification_url: string;
  application_url: string;
  family_member_id: number | null;
  status: string;
  matched_criteria: string[];
  unmet_criteria: string[];
  missing_information: string[];
  explanation: string;
  evaluated_rule_version: string;
  source_verification_note: string;
  assessed_at: string | null;
};

type EvalResponse = {
  summary: {
    total_evaluated: number;
    potential_or_verification: number;
    more_info_required: number;
    criteria_not_matched: number;
  };
  assessments: Assessment[];
};

type FamilyMember = {
  id: number;
  full_name: string;
  relation: string;
  age: number | null;
  city: string;
};

const STATUS_BADGES: Record<string, { label: string; labelHi: string }> = {
  POTENTIAL_MATCH: { label: 'Potential match', labelHi: 'संभावित पात्रता' },
  OFFICIAL_VERIFICATION_REQUIRED: { label: 'Official verification pending', labelHi: 'आधिकारिक सत्यापन आवश्यक' },
  MORE_INFORMATION_REQUIRED: { label: 'More information needed', labelHi: 'अधिक जानकारी आवश्यक' },
  CRITERIA_NOT_MATCHED: { label: 'Criteria not matched', labelHi: 'मानदंड मेल नहीं खाते' },
  VERIFIED: { label: 'Verified', labelHi: 'सत्यापित' },
};

const STATES = ['Madhya Pradesh', 'Maharashtra', 'Delhi', 'Uttar Pradesh', 'Rajasthan', 'Karnataka', 'Other India'];

const RATION_OPTIONS = [
  { value: '', label: 'Prefer not to say / Skip' },
  { value: 'secc_eligible', label: 'SECC 2011 / Ayushman Listed Household' },
  { value: 'bpl', label: 'BPL (Below Poverty Line) Ration Card' },
  { value: 'aay', label: 'AAY (Antyodaya Anna Yojana) Card' },
  { value: 'nfsa_priority', label: 'NFSA Priority Household Card' },
  { value: 'apl_none', label: 'APL / No Ration Card' },
];

const OCCUPATION_OPTIONS = [
  { value: '', label: 'Prefer not to say / Skip' },
  { value: 'unorganised_worker', label: 'Unorganised Worker' },
  { value: 'construction_worker', label: 'Construction Worker' },
  { value: 'sambal_worker', label: 'MP Sambal Registered Worker' },
  { value: 'agriculture_labour', label: 'Agricultural Labourer' },
  { value: 'salaried_govt', label: 'Salaried / Government Employee' },
  { value: 'self_employed', label: 'Self-Employed / Other' },
];

export default function SchemeMatch() {
  const { t, lang } = useI18n();
  const { user, loading: authLoading } = useAuth();

  const [view, setView] = useState<'check' | 'catalogue' | 'history'>('check');
  const [schemes, setSchemes] = useState<SchemeSummary[]>([]);
  const [history, setHistory] = useState<Assessment[]>([]);
  const [family, setFamily] = useState<FamilyMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step-based questionnaire (1 question/group per step)
  const [step, setStep] = useState(1);
  const totalSteps = 4;
  const [familyMemberId, setFamilyMemberId] = useState<string>('');
  const [stateRes, setStateRes] = useState('Madhya Pradesh');
  const [age, setAge] = useState('35');
  const [familySize, setFamilySize] = useState('4');
  const [rationCard, setRationCard] = useState('');
  const [occupation, setOccupation] = useState('');
  const [isPregnant, setIsPregnant] = useState(false);
  const [criticalIllness, setCriticalIllness] = useState(false);
  const [result, setResult] = useState<EvalResponse | null>(null);

  useEffect(() => {
    setLoading(true);
    api<{ schemes: SchemeSummary[] }>('/schemes')
      .then((d) => setSchemes(d.schemes || []))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    api<{ members: FamilyMember[] }>('/profile/family')
      .then((d) => setFamily(d.members || []))
      .catch(() => undefined);
    api<{ assessments: Assessment[] }>('/schemes/assessments/history')
      .then((d) => setHistory(d.assessments || []))
      .catch(() => undefined);
  }, [user]);

  async function runEvaluation() {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      const payload = {
        family_member_id: familyMemberId ? Number(familyMemberId) : null,
        answers: {
          state: stateRes || null,
          age: age ? Number(age) : null,
          family_size: familySize ? Number(familySize) : null,
          ration_card_category: rationCard || null,
          occupation_category: occupation || null,
          is_pregnant_or_lactating: isPregnant,
          critical_illness: criticalIllness,
        },
      };
      const res = await api<EvalResponse>('/schemes/assessments/evaluate', { method: 'POST', body: payload });
      setResult(res);
      const hist = await api<{ assessments: Assessment[] }>('/schemes/assessments/history').catch(() => ({ assessments: [] }));
      setHistory(hist.assessments || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  function statusLabel(status: string) {
    const b = STATUS_BADGES[status];
    if (!b) return status;
    return lang === 'hi' ? b.labelHi : b.label;
  }

  return (
    <div className="page">
      <PageHead
        title={lang === 'hi' ? 'TRACE SchemeMatch — सरकारी स्वास्थ्य योजनाएँ' : 'TRACE SchemeMatch'}
        body={
          lang === 'hi'
            ? 'भारत और मध्य प्रदेश की सरकारी स्वास्थ्य योजनाओं की संभावित पात्रता जांचें। यह आधिकारिक सरकारी स्वीकृति नहीं है।'
            : 'Discover Indian government healthcare schemes you may qualify for, check required documents, and find official verification portals. Potential matches are not official approval.'
        }
      />

      <div className="tj-tabs">
        <button type="button" className={`btn btn-small ${view === 'check' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setView('check')}>
          {lang === 'hi' ? 'पात्रता जांच' : 'Eligibility Check'}
        </button>
        <button type="button" className={`btn btn-small ${view === 'catalogue' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setView('catalogue')}>
          {lang === 'hi' ? 'योजना सूची' : `Scheme Catalogue (${schemes.length})`}
        </button>
        <button type="button" className={`btn btn-small ${view === 'history' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setView('history')}>
          {lang === 'hi' ? 'पिछली जांच' : `Assessment History (${history.length})`}
        </button>
      </div>

      {view === 'check' ? (
        authLoading ? (
          <Loading label={t('loading')} />
        ) : !user ? (
          <SignInPrompt
            message={
              lang === 'hi'
                ? 'पात्रता जांच चलाने और परिणाम सहेजने के लिए कृपया साइन इन करें। आप ऊपर "योजना सूची" बिना साइन इन के भी देख सकते हैं।'
                : 'Sign in to run a saved eligibility assessment. You can also browse the Scheme Catalogue above without signing in.'
            }
            next="/schemes"
          />
        ) : (
          <div style={{ display: 'grid', gap: 20 }}>
            {!result ? (
              <section className="tj-card" style={{ maxWidth: 680 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <span className="tag">Step {step} of {totalSteps}</span>
                  <span className="hint" style={{ margin: 0 }}>No Aadhaar required</span>
                </div>
                <div className="meter-track" style={{ height: 7, marginBottom: 18 }}>
                  <div className="meter-fill" style={{ width: `${Math.round((step / totalSteps) * 100)}%` }} />
                </div>

                {step === 1 ? (
                  <div style={{ display: 'grid', gap: 14 }}>
                    <h2 className="section-h">Who is this check for &amp; which state?</h2>
                    {family.length > 0 ? (
                      <Field label="Profile" htmlFor="sm-member">
                        <select
                          id="sm-member"
                          className="select"
                          value={familyMemberId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setFamilyMemberId(val);
                            const found = family.find((m) => String(m.id) === val);
                            if (found?.age) setAge(String(found.age));
                          }}
                        >
                          <option value="">Self (Primary account)</option>
                          {family.map((m) => (
                            <option key={m.id} value={String(m.id)}>{m.full_name} ({m.relation})</option>
                          ))}
                        </select>
                      </Field>
                    ) : null}
                    <Field label="State of residence" htmlFor="sm-state">
                      <select id="sm-state" className="select" value={stateRes} onChange={(e) => setStateRes(e.target.value)}>
                        {STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </Field>
                    <p className="hint">Why we ask: Some schemes like MP Niramayam apply specifically to Madhya Pradesh residents.</p>
                  </div>
                ) : null}

                {step === 2 ? (
                  <div style={{ display: 'grid', gap: 14 }}>
                    <h2 className="section-h">Age &amp; household size</h2>
                    <div className="form-row">
                      <Field label="Age (years)" htmlFor="sm-age">
                        <input id="sm-age" className="input" inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value.replace(/[^\d]/g, ''))} />
                      </Field>
                      <Field label="Family size" htmlFor="sm-fsize">
                        <input id="sm-fsize" className="input" inputMode="numeric" value={familySize} onChange={(e) => setFamilySize(e.target.value.replace(/[^\d]/g, ''))} />
                      </Field>
                    </div>
                    <p className="hint">Why we ask: Ayushman Vaya Vandana covers all senior citizens aged 70+ regardless of income.</p>
                  </div>
                ) : null}

                {step === 3 ? (
                  <div style={{ display: 'grid', gap: 14 }}>
                    <h2 className="section-h">Ration card &amp; occupation category</h2>
                    <Field label="Ration card / SECC category (optional)" htmlFor="sm-ration">
                      <select id="sm-ration" className="select" value={rationCard} onChange={(e) => setRationCard(e.target.value)}>
                        {RATION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </Field>
                    <Field label="Occupation / worker category (optional)" htmlFor="sm-occ">
                      <select id="sm-occ" className="select" value={occupation} onChange={(e) => setOccupation(e.target.value)}>
                        {OCCUPATION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </Field>
                    <p className="hint">Why we ask: PM-JAY, MP Niramayam, and RAN check SECC, BPL/AAY, or Sambal categories. You can skip if unsure.</p>
                  </div>
                ) : null}

                {step === 4 ? (
                  <div style={{ display: 'grid', gap: 14 }}>
                    <h2 className="section-h">Specific care context (optional)</h2>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                      <input type="checkbox" checked={isPregnant} onChange={(e) => setIsPregnant(e.target.checked)} />
                      <span>Currently pregnant / seeking institutional delivery care (Janani Suraksha Yojana)</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                      <input type="checkbox" checked={criticalIllness} onChange={(e) => setCriticalIllness(e.target.checked)} />
                      <span>Major life-threatening illness treated at a government hospital (Rashtriya Arogya Nidhi)</span>
                    </label>
                    <p className="hint">We do not ask for detailed medical records here.</p>
                  </div>
                ) : null}

                <ErrorNote message={error} />
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 18 }}>
                  <button type="button" className="btn btn-ghost" disabled={step === 1 || busy} onClick={() => setStep((s) => Math.max(1, s - 1))}>
                    Back
                  </button>
                  {step < totalSteps ? (
                    <button type="button" className="btn btn-primary" onClick={() => setStep((s) => Math.min(totalSteps, s + 1))}>
                      Next
                    </button>
                  ) : (
                    <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void runEvaluation()}>
                      {busy ? t('loading') : 'Evaluate Eligibility'}
                    </button>
                  )}
                </div>
              </section>
            ) : (
              <div style={{ display: 'grid', gap: 18 }}>
                <div className="tj-stat-grid">
                  <div className="tj-stat-card"><p className="stat-num">{result.summary.total_evaluated}</p><p className="stat-label">Schemes evaluated</p></div>
                  <div className="tj-stat-card"><p className="stat-num">{result.summary.potential_or_verification}</p><p className="stat-label">Potential matches / verify</p></div>
                  <div className="tj-stat-card"><p className="stat-num">{result.summary.more_info_required}</p><p className="stat-label">More information needed</p></div>
                  <div className="tj-stat-card"><p className="stat-num">{result.summary.criteria_not_matched}</p><p className="stat-label">Criteria not matched</p></div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <h2 className="section-h" style={{ margin: 0 }}>Eligibility Assessment Results</h2>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => { setResult(null); setStep(1); }}>
                    Run New Assessment
                  </button>
                </div>

                <div style={{ display: 'grid', gap: 14 }}>
                  {result.assessments.map((a) => (
                    <article key={a.id} className="tj-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                        <div>
                          <strong style={{ fontSize: '1.08rem' }}>{a.scheme_name}</strong>
                          <p className="hint" style={{ margin: '4px 0 0' }}>{a.benefits_summary}</p>
                        </div>
                        <span className="tag">{statusLabel(a.status)}</span>
                      </div>
                      <p style={{ margin: '10px 0 12px', fontSize: '0.94rem' }}>{a.explanation}</p>
                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        <Link to={`/schemes/${a.scheme_slug}?assessment_id=${a.id}`} className="btn btn-primary btn-small">
                          View Details &amp; Checklist
                        </Link>
                        {a.official_verification_url ? (
                          <a href={a.official_verification_url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-small">
                            Official Verification Portal
                          </a>
                        ) : null}
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      ) : null}

      {view === 'catalogue' ? (
        loading ? (
          <Loading label={t('loading')} />
        ) : (
          <div style={{ display: 'grid', gap: 14 }}>
            {schemes.map((s) => (
              <article key={s.id} className="tj-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: '1.08rem' }}>{s.name}</strong>
                    <p className="hint" style={{ margin: '4px 0' }}>{s.authority} • {(s.applicable_states || []).join(', ')}</p>
                  </div>
                  <span className="tag">{s.rule_version}</span>
                </div>
                <p style={{ margin: '8px 0 12px', fontSize: '0.94rem' }}>{s.benefits_summary || s.description}</p>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <Link to={`/schemes/${s.slug}`} className="btn btn-primary btn-small">View Scheme Details</Link>
                  {s.official_source_url ? (
                    <a href={s.official_source_url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-small">Official Source</a>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )
      ) : null}

      {view === 'history' ? (
        !user ? (
          <SignInPrompt message="Sign in to view your saved SchemeMatch assessment history." next="/schemes" />
        ) : history.length === 0 ? (
          <p className="empty-note">No saved assessments yet. Complete the Eligibility Check to evaluate schemes.</p>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {history.map((a) => (
              <div key={a.id} className="tj-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <strong>{a.scheme_name}</strong>
                  <p className="hint" style={{ margin: '2px 0' }}>{statusLabel(a.status)} • Rule {a.evaluated_rule_version} • {a.assessed_at?.slice(0, 10)}</p>
                </div>
                <Link to={`/schemes/${a.scheme_slug}?assessment_id=${a.id}`} className="btn btn-ghost btn-small">Open Result</Link>
              </div>
            ))}
          </div>
        )
      ) : null}

      <TrustDisclaimer lang={lang} />
    </div>
  );
}
