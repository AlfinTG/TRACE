import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { clampPercent, formatINR, reminderLabel } from '../lib/logic';
import { useAuth } from '../state';

type PlanItem = { id: number; kind: string; title: string; planned_amount: number; due_date: string | null; done: boolean };
type Expense = { id: number; title: string; category: string; amount: number; spent_on: string | null; note: string };
type Reminder = { item_id: number; title: string; kind: string; due_date: string; days_away: number; overdue: boolean; planned_amount: number };
type Plan = {
  id: number;
  title: string;
  patient_relation: string;
  treatment_id: string;
  treatment_name: string;
  treatment_name_hi: string;
  city: string;
  facility_id: number | null;
  facility_name: string;
  target_date: string | null;
  budget: number;
  notes: string;
  items: PlanItem[];
  expenses: Expense[];
  reminders: Reminder[];
  totals: { budget: number; planned: number; spent: number; remaining: number; spent_percent: number; planned_percent: number; items_done: number; items_total: number };
  disclaimer: string;
};

const ITEM_KINDS = ['consultation', 'test', 'procedure', 'follow_up', 'other'];
const CATEGORIES = ['consultation', 'test', 'procedure', 'room', 'medicines', 'follow_up', 'other'];
const KIND_KEYS: Record<string, string> = {
  consultation: 'kindConsultation',
  test: 'kindTest',
  procedure: 'kindProcedure',
  follow_up: 'kindFollowUp',
  other: 'kindOther',
};
const CAT_KEYS: Record<string, string> = {
  consultation: 'cat_consultation',
  test: 'cat_test',
  procedure: 'cat_procedure',
  room: 'cat_room',
  medicines: 'cat_medicines',
  follow_up: 'cat_follow_up',
  other: 'cat_other',
};

const DOC_CHECKLIST = [
  'ID proof',
  'Previous reports',
  'Insurance card',
  'Prescription list',
];
const DOC_CHECKLIST_HI = [
  'पहचान पत्र',
  'पिछली रिपोर्ट',
  'बीमा कार्ड',
  'दवा सूची',
];
const QUESTIONS = [
  'What is the expected total cost?',
  'How many days in hospital?',
  'What are the risks?',
  'When can I return to work?',
];
const QUESTIONS_HI = [
  'कुल खर्च कितना होगा?',
  'अस्पताल में कितने दिन?',
  'क्या जोखिम हैं?',
  'काम पर कब लौट सकता हूँ?',
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function PlanDetail() {
  const { t, lang } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const { id } = useParams();
  const navigate = useNavigate();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [itemKind, setItemKind] = useState('test');
  const [itemTitle, setItemTitle] = useState('');
  const [itemAmount, setItemAmount] = useState('');
  const [itemDue, setItemDue] = useState('');
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState('consultation');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(todayIso());
  const [budgetEdit, setBudgetEdit] = useState('');

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    api<Plan>(`/plans/${id}`)
      .then((data) => {
        setPlan(data);
        setBudgetEdit(String(data.budget));
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof ApiError && err.status === 404 ? t('planNotFound') : err instanceof ApiError ? err.message : t('error'));
        setLoading(false);
      });
  }, [user, id, t]);

  async function act(path: string, method: string, body?: unknown, successMessage?: string) {
    setError(null);
    setMessage(null);
    try {
      const data = await api<Plan>(`/plans/${id}${path}`, { method, body });
      setPlan(data);
      if (successMessage) setMessage(successMessage);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    }
  }

  async function addItem(event: FormEvent) {
    event.preventDefault();
    await act('/items', 'POST', { kind: itemKind, title: itemTitle, planned_amount: Number(itemAmount || 0), due_date: itemDue || null });
    setItemTitle('');
    setItemAmount('');
    setItemDue('');
  }

  async function addExpense(event: FormEvent) {
    event.preventDefault();
    await act('/expenses', 'POST', { title: expTitle, category: expCategory, amount: Number(expAmount || 0), spent_on: expDate || null });
    setExpTitle('');
    setExpAmount('');
  }

  async function saveBudget(event: FormEvent) {
    event.preventDefault();
    await act('', 'PATCH', { budget: Number(budgetEdit || 0) }, t('budgetSaved'));
  }

  async function removePlan() {
    if (!window.confirm(t('confirmDelete'))) return;
    try {
      await api(`/plans/${id}`, { method: 'DELETE' });
      navigate('/plans');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    }
  }

  if (authLoading || loading) return <div className="page"><Loading label={t('loading')} /></div>;
  if (!user) return <div className="page"><p className="empty-note">{t('signInToPlan')}</p><Link to={`/login?next=/plans/${id}`} className="btn btn-primary">{t('signIn')}</Link></div>;
  if (!plan) return <div className="page"><p className="error-note" role="alert">{error || t('planNotFound')}</p><Link to="/plans" className="text-link">{t('backToPlans')}</Link></div>;

  const totals = plan.totals;
  const over = totals.remaining < 0;
  const docList = lang === 'hi' ? DOC_CHECKLIST_HI : DOC_CHECKLIST;
  const qList = lang === 'hi' ? QUESTIONS_HI : QUESTIONS;

  return (
    <div className="page plan-page">
      <Link to="/plans" className="text-link back-link">{t('backToPlans')}</Link>
      <header className="plan-head">
        <div>
          <h1 className="page-title">{plan.title}</h1>
          <p className="page-sub">
            {plan.patient_relation}, {lang === 'hi' ? plan.treatment_name_hi : plan.treatment_name}
            {plan.facility_name ? `, ${plan.facility_name}` : ''}, {plan.city === 'Indore' ? (lang === 'hi' ? 'इंदौर' : 'Indore') : lang === 'hi' ? 'भोपाल' : 'Bhopal'}
            {plan.target_date ? `, ${t('targetDate')}: ${plan.target_date}` : ''}
          </p>
        </div>
        <div className="plan-head-actions">
          <button type="button" className="btn btn-ghost btn-small" onClick={() => window.print()}>{lang === 'hi' ? 'प्रिंट' : 'Print'}</button>
          <a href={`/api/plans/${plan.id}/calendar.ics`} className="btn btn-ghost btn-small" download>{t('downloadCalendar')}</a>
          <button type="button" className="btn btn-ghost btn-small btn-danger-ghost" onClick={removePlan}>{t('deletePlan')}</button>
        </div>
      </header>

      {error ? <p className="error-note" role="alert">{error}</p> : null}
      {message ? <p className="ok-note" role="status">{message}</p> : null}

      <section className="print-sheet" aria-label="Print sheet">
        <p><strong>TRACE</strong> {new Date().toLocaleDateString()}</p>
        <p className="hint">{t('planDisclaimer')} {plan.disclaimer}</p>
      </section>

      <section className="doc-checklist">
        <h2 className="section-h">{lang === 'hi' ? 'लाने के दस्तावेज़' : 'Documents to bring'}</h2>
        <ul>
          {docList.map((d, i) => <li key={i}>{d}</li>)}
        </ul>
      </section>

      <section className="questions-box">
        <h2 className="section-h">{lang === 'hi' ? 'डॉक्टर से पूछें' : 'Questions to ask the doctor'}</h2>
        <ul>
          {qList.map((q, i) => <li key={i}>{q}</li>)}
        </ul>
      </section>

      <section className="stat-row" aria-label="Plan budget summary">
        <div className="stat">
          <span>{t('planBudget')}</span>
          <strong>{formatINR(totals.budget)}</strong>
        </div>
        <div className="stat">
          <span>{t('planPlanned')}</span>
          <strong>{formatINR(totals.planned)}</strong>
        </div>
        <div className="stat">
          <span>{t('planSpent')}</span>
          <strong>{formatINR(totals.spent)}</strong>
        </div>
        <div className="stat stat-key">
          <span>{t('planRemaining')}</span>
          <strong>{formatINR(totals.remaining)}</strong>
        </div>
      </section>

      <section className="plan-bars">
        <div className="plan-bar-row">
          <div className="plan-bar-head">
            <span>{t('plannedVsBudget')}</span>
            <strong>{totals.planned_percent}%</strong>
          </div>
          <div className="progress"><i style={{ width: `${clampPercent(totals.planned_percent)}%` }} /></div>
        </div>
        <div className="plan-bar-row">
          <div className="plan-bar-head">
            <span>{t('spentVsBudget')}</span>
            <strong>{totals.spent_percent}%</strong>
          </div>
          <div className={`progress ${over ? 'progress-over' : ''}`}><i style={{ width: `${clampPercent(totals.spent_percent)}%` }} /></div>
        </div>
        <form className="budget-edit" onSubmit={saveBudget}>
          <label className="label" htmlFor="budget-edit">{t('planBudget')} (₹)</label>
          <input id="budget-edit" className="input" inputMode="numeric" value={budgetEdit} onChange={(e) => setBudgetEdit(e.target.value.replace(/[^\d]/g, ''))} />
          <button type="submit" className="btn btn-ghost btn-small">{t('editBudget')}</button>
        </form>
      </section>

      <div className="plan-grid">
        <section className="plan-section">
          <h2 className="section-h">{t('remindersTitle')}</h2>
          {plan.reminders.length ? (
            <ul className="reminder-list">
              {plan.reminders.map((reminder) => {
                const state = reminderLabel(reminder.days_away);
                return (
                  <li key={reminder.item_id} className={`reminder ${state === 'overdue' ? 'reminder-overdue' : ''}`}>
                    <div>
                      <strong>{reminder.title}</strong>
                      <p>{reminder.due_date}, {t(KIND_KEYS[reminder.kind] || 'kindOther')}</p>
                    </div>
                    <span className="reminder-when">
                      {state === 'overdue' ? t('overdue') : state === 'today' ? t('dueToday') : `${reminder.days_away} ${t('dueIn')}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="empty-note">{t('noReminders')}</p>
          )}
        </section>

        <section className="plan-section">
          <h2 className="section-h">{t('itemsTitle')}</h2>
          <ul className="plan-items">
            {plan.items.map((item) => (
              <li key={item.id} className={`plan-item ${item.done ? 'item-done' : ''}`}>
                <label className="check-row">
                  <input type="checkbox" checked={item.done} onChange={(e) => act(`/items/${item.id}`, 'PATCH', { done: e.target.checked })} />
                  <span className="plan-item-main">
                    <strong>{item.title}</strong>
                    <small>{t(KIND_KEYS[item.kind] || 'kindOther')}{item.due_date ? `, ${item.due_date}` : ''}{item.done ? `, ${t('doneLabel')}` : ''}</small>
                  </span>
                </label>
                <span className="plan-item-amount">{formatINR(item.planned_amount)}</span>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => act(`/items/${item.id}`, 'DELETE')} aria-label={`${t('remove')}: ${item.title}`}>{t('remove')}</button>
              </li>
            ))}
          </ul>

          <form className="inline-form" onSubmit={addItem}>
            <p className="label">{t('addItem')}</p>
            <div className="inline-grid">
              <select className="select" aria-label={t('itemKind')} value={itemKind} onChange={(e) => setItemKind(e.target.value)}>
                {ITEM_KINDS.map((kind) => (
                  <option key={kind} value={kind}>{t(KIND_KEYS[kind])}</option>
                ))}
              </select>
              <input className="input" aria-label={t('itemTitle')} placeholder={t('itemTitle')} value={itemTitle} onChange={(e) => setItemTitle(e.target.value)} required />
              <input className="input" aria-label={t('itemAmount')} inputMode="numeric" placeholder={t('itemAmount')} value={itemAmount} onChange={(e) => setItemAmount(e.target.value.replace(/[^\d]/g, ''))} />
              <input className="input" type="date" aria-label={t('itemDue')} value={itemDue} onChange={(e) => setItemDue(e.target.value)} />
            </div>
            <button type="submit" className="btn btn-ghost btn-small">{t('add')}</button>
          </form>
        </section>

        <section className="plan-section">
          <h2 className="section-h">{t('expensesTitle')}</h2>
          {plan.expenses.length ? (
            <ul className="plan-items">
              {plan.expenses.map((expense) => (
                <li key={expense.id} className="plan-item">
                  <span className="plan-item-main">
                    <strong>{expense.title}</strong>
                    <small>{t(CAT_KEYS[expense.category] || 'cat_other')}{expense.spent_on ? `, ${expense.spent_on}` : ''}</small>
                  </span>
                  <span className="plan-item-amount">{formatINR(expense.amount)}</span>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => act(`/expenses/${expense.id}`, 'DELETE')} aria-label={`${t('remove')}: ${expense.title}`}>{t('remove')}</button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-note">{t('noExpenses')}</p>
          )}

          <form className="inline-form" onSubmit={addExpense}>
            <p className="label">{t('addExpense')}</p>
            <div className="inline-grid">
              <input className="input" aria-label={t('expenseTitle')} placeholder={t('expenseTitle')} value={expTitle} onChange={(e) => setExpTitle(e.target.value)} required />
              <select className="select" aria-label={t('categoryLabel')} value={expCategory} onChange={(e) => setExpCategory(e.target.value)}>
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>{t(CAT_KEYS[category])}</option>
                ))}
              </select>
              <input className="input" aria-label={t('expenseAmount')} inputMode="numeric" placeholder={t('expenseAmount')} value={expAmount} onChange={(e) => setExpAmount(e.target.value.replace(/[^\d]/g, ''))} required />
              <input className="input" type="date" aria-label={t('expenseDate')} value={expDate} onChange={(e) => setExpDate(e.target.value)} />
            </div>
            <button type="submit" className="btn btn-primary btn-small">{t('add')}</button>
          </form>
        </section>
      </div>

      {plan.notes ? <p className="plan-notes">{plan.notes}</p> : null}
      <p className="disclaimer-line">{t('planDisclaimer')} {plan.disclaimer}</p>
    </div>
  );
}
