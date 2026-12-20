import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHead, SignInPrompt } from '../components/Shell';
import { ErrorNote, Field, Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { clampPercent, formatINR } from '../lib/logic';
import { useAuth } from '../state';

type Plan = {
  id: number;
  title: string;
  patient_relation: string;
  treatment_name: string;
  treatment_name_hi: string;
  city: string;
  facility_name: string;
  target_date: string | null;
  totals: { budget: number; planned: number; spent: number; remaining: number; spent_percent: number; items_done: number; items_total: number };
};
type Treatment = { id: string; name: string; name_hi: string };
type Facility = { id: number; name: string; city: string };

function isoPlus(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function Plans() {
  const { t, pick } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [title, setTitle] = useState('');
  const [relation, setRelation] = useState('Self');
  const [treatmentId, setTreatmentId] = useState('knee_replacement');
  const [city, setCity] = useState('indore');
  const [facilityId, setFacilityId] = useState('');
  const [targetDate, setTargetDate] = useState(isoPlus(14));
  const [budget, setBudget] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    Promise.all([api<{ plans: Plan[] }>('/plans'), api<{ treatments: Treatment[] }>('/treatments'), api<{ items: Facility[] }>('/hospitals')])
      .then(([planData, treatData, facData]) => {
        setPlans(planData.plans);
        setTreatments(treatData.treatments);
        setFacilities(facData.items);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
        setLoading(false);
      });
  }, [user]);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await api<Plan>('/plans', {
        method: 'POST',
        body: {
          title,
          patient_relation: relation,
          treatment_id: treatmentId,
          city,
          facility_id: facilityId ? Number(facilityId) : null,
          target_date: targetDate || null,
          budget: budget ? Number(budget) : null,
          notes,
        },
      });
      navigate(`/plans/${data.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (authLoading) return <div className="page"><Loading label={t('loading')} /></div>;
  if (!user) return <div className="page"><PageHead title={t('plansTitle')} /><SignInPrompt message={t('signInToPlan')} next="/plans" /></div>;

  return (
    <div className="page">
      <PageHead title={t('plansTitle')} body={t('plansBody')} />
      <div className="split plans-split">
        <form className="form-panel plans-form" onSubmit={create}>
          <h2 className="section-h">{t('newPlan')}</h2>
          <Field label={t('planTitleLabel')} htmlFor="plan-title">
            <input id="plan-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('planTitlePlaceholder')} required minLength={2} maxLength={160} />
          </Field>
          <div className="form-row">
            <Field label={t('relationLabel')} htmlFor="plan-relation">
              <select id="plan-relation" className="select" value={relation} onChange={(e) => setRelation(e.target.value)}>
                {['Self', 'Father', 'Mother', 'Spouse', 'Child', 'Other family'].map((value, index) => (
                  <option key={value} value={value}>{t(['relationSelf', 'relationFather', 'relationMother', 'relationSpouse', 'relationChild', 'relationOther'][index])}</option>
                ))}
              </select>
            </Field>
            <Field label={t('treatment')} htmlFor="plan-treatment">
              <select id="plan-treatment" className="select" value={treatmentId} onChange={(e) => setTreatmentId(e.target.value)}>
                {treatments.map((item) => (
                  <option key={item.id} value={item.id}>{pick(item.name, item.name_hi)}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="form-row">
            <Field label={t('city')} htmlFor="plan-city">
              <select id="plan-city" className="select" value={city} onChange={(e) => { setCity(e.target.value); setFacilityId(''); }}>
                <option value="indore">Indore</option>
                <option value="bhopal">Bhopal</option>
              </select>
            </Field>
            <Field label={t('facilityOptional')} htmlFor="plan-facility">
              <select id="plan-facility" className="select" value={facilityId} onChange={(e) => setFacilityId(e.target.value)}>
                <option value="">{t('noFacility')}</option>
                {facilities.filter((f) => f.city.toLowerCase() === city).map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="form-row">
            <Field label={t('targetDate')} htmlFor="plan-date">
              <input id="plan-date" type="date" className="input" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
            </Field>
            <Field label={t('budgetOptional')} htmlFor="plan-budget">
              <input id="plan-budget" className="input" inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d]/g, ''))} placeholder="Auto from estimate" />
            </Field>
          </div>
          <Field label={t('notesLabel')} htmlFor="plan-notes">
            <textarea id="plan-notes" className="textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          </Field>
          <ErrorNote message={error} />
          <button type="submit" className="btn btn-primary btn-big btn-block" disabled={busy}>
            {busy ? t('creating') : t('createPlan')}
          </button>
          <p className="hint">{t('planDisclaimer')}</p>
        </form>

        <div className="plans-list">
          {loading ? <Loading label={t('loading')} /> : null}
          {!loading && !plans.length ? <p className="empty-note">{t('plansEmpty')}</p> : null}
          {plans.map((plan) => (
            <article className="plan-card" key={plan.id}>
              <div className="plan-card-top">
                <div>
                  <h3><Link to={`/plans/${plan.id}`}>{plan.title}</Link></h3>
                  <p className="hospital-meta">
                    {plan.patient_relation}, {pick(plan.treatment_name, plan.treatment_name_hi)}
                    {plan.facility_name ? `, ${plan.facility_name}` : ''}
                  </p>
                </div>
                <span className="badge">{plan.totals.items_done}/{plan.totals.items_total} {t('doneLabel')}</span>
              </div>
              <dl className="plan-facts">
                <div><dt>{t('planBudget')}</dt><dd>{formatINR(plan.totals.budget)}</dd></div>
                <div><dt>{t('planSpent')}</dt><dd>{formatINR(plan.totals.spent)}</dd></div>
                <div><dt>{t('planRemaining')}</dt><dd>{formatINR(plan.totals.remaining)}</dd></div>
              </dl>
              <div className="progress" aria-hidden="true"><i style={{ width: `${clampPercent(plan.totals.spent_percent)}%` }} /></div>
              <div className="plan-card-foot">
                <span className="hint">{plan.target_date ? `${t('targetDate')}: ${plan.target_date}` : ''}</span>
                <Link to={`/plans/${plan.id}`} className="btn btn-primary btn-small">{t('openPlan')}</Link>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
