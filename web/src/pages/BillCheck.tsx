import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHead } from '../components/Shell';
import { ErrorNote, Field } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { billVerdictKey, formatINR, formatPercent, inflateQuoteItem, parseAmount } from '../lib/logic';

type Treatment = { id: string; name: string; name_hi: string };
type Flag = { label: string; amount: number; benchmark_low: number; benchmark_high: number; percent_above: number; message: string; message_hi: string };
type LineChecked = {
  label: string;
  amount: number;
  category: string | null;
  status: string;
  benchmark_low: number | null;
  benchmark_high: number | null;
  benchmark_mid: number | null;
  percent_above: number | null;
  message: string | null;
  message_hi: string | null;
};
type BillResult = {
  verdict: 'fair' | 'high' | 'very_high' | 'low';
  percent_above_mid: number;
  percent_above_high: number;
  quoted_total: number;
  benchmark_low: number;
  benchmark_mid: number;
  benchmark_high: number;
  treatment_name: string;
  treatment_name_hi: string;
  city: string;
  hospital_type: string;
  flags: Flag[];
  flags_count: number;
  lines_checked: LineChecked[];
  line_items_sum: number | null;
  summary: string;
  summary_hi: string;
  disclaimer: string;
  disclaimer_hi: string;
};
type EstimateForExample = { items: { key: string; label: string; mid: number }[]; high: number };

export default function BillCheck() {
  const { t, lang, pick } = useI18n();
  const [params] = useSearchParams();
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [treatmentId, setTreatmentId] = useState(params.get('treatment') || 'knee_replacement');
  const [city, setCity] = useState(params.get('city') === 'bhopal' ? 'bhopal' : 'indore');
  const [hospitalType, setHospitalType] = useState(params.get('type') || 'private');
  const [quoted, setQuoted] = useState('');
  const [lines, setLines] = useState<{ label: string; amount: string }[]>([]);
  const [pasteText, setPasteText] = useState('');
  const [result, setResult] = useState<BillResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [exampleBusy, setExampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ treatments: Treatment[] }>('/treatments')
      .then((data) => setTreatments(data.treatments))
      .catch(() => undefined);
  }, []);

  const treatment = useMemo(() => treatments.find((item) => item.id === treatmentId), [treatments, treatmentId]);

  function updateLine(index: number, patch: Partial<{ label: string; amount: string }>) {
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  function applyPaste() {
    const parsed = pasteText.split('\n').map((row) => {
      const m = row.trim().match(/^(.*?)[\s:,-]+(\d[\d,]*(?:\.\d+)?)\s*$/);
      if (!m) return null;
      return { label: m[1].trim(), amount: m[2] };
    }).filter(Boolean) as { label: string; amount: string }[];
    if (parsed.length) setLines(parsed);
  }

  async function fillExample() {
    setExampleBusy(true);
    setError(null);
    try {
      const est = await api<EstimateForExample>('/estimate', {
        method: 'POST',
        body: { treatment_id: treatmentId, city, hospital_type: hospitalType, room_class: 'semi_private' },
      });
      const mapped = est.items.map((item) => ({ label: item.label, amount: String(inflateQuoteItem(item.key, item.mid)) }));
      const total = mapped.reduce((sum, line) => sum + parseAmount(line.amount), 0);
      setLines(mapped);
      setQuoted(String(total));
      setResult(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setExampleBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const cleanLines = lines
        .map((line) => ({ label: line.label.trim(), amount: parseAmount(line.amount) }))
        .filter((line) => line.label && line.amount > 0);
      const data = await api<BillResult>('/bill-check', {
        method: 'POST',
        body: { treatment_id: treatmentId, city, hospital_type: hospitalType, quoted_total: parseAmount(quoted), lines: cleanLines },
      });
      setResult(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHead title={t('billTitle')} body={t('billBody')} />

      <div className="split">
        <form className="form-panel" onSubmit={submit}>
          <Field label={t('treatment')} htmlFor="bill-treatment">
            <select id="bill-treatment" className="select" value={treatmentId} onChange={(e) => { setTreatmentId(e.target.value); setResult(null); }}>
              {treatments.map((item) => (
                <option key={item.id} value={item.id}>{pick(item.name, item.name_hi)}</option>
              ))}
            </select>
          </Field>
          <div className="form-row">
            <Field label={t('city')} htmlFor="bill-city">
              <select id="bill-city" className="select" value={city} onChange={(e) => setCity(e.target.value)}>
                <option value="indore">{lang === 'hi' ? 'इंदौर' : 'Indore'}</option>
                <option value="bhopal">{lang === 'hi' ? 'भोपाल' : 'Bhopal'}</option>
              </select>
            </Field>
            <Field label={t('hospitalType')} htmlFor="bill-type">
              <select id="bill-type" className="select" value={hospitalType} onChange={(e) => setHospitalType(e.target.value)}>
                <option value="government">{t('type_government')}</option>
                <option value="trust">{t('type_trust')}</option>
                <option value="private">{t('type_private')}</option>
              </select>
            </Field>
          </div>
          <Field label={t('quotedTotal')} htmlFor="bill-total">
            <input id="bill-total" className="input" inputMode="numeric" value={quoted} onChange={(e) => setQuoted(e.target.value)} placeholder="420000" required />
          </Field>

          <div className="lines-head">
            <p className="label">{t('linesLabel')}</p>
            <button type="button" className="btn btn-ghost btn-small" onClick={fillExample} disabled={exampleBusy}>
              {exampleBusy ? t('loading') : t('fillExample')}
            </button>
          </div>
          <Field label={lang === 'hi' ? 'बिल लाइन पेस्ट करें' : 'Paste bill lines'} htmlFor="paste-box">
            <textarea id="paste-box" className="textarea" value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder={lang === 'hi' ? 'हर लाइन: विवरण राशि' : 'One line per item: description amount'} />
          </Field>
          <button type="button" className="btn btn-ghost btn-small" onClick={applyPaste}>{lang === 'hi' ? 'लाइन जोड़ें' : 'Add lines'}</button>

          {lines.map((line, index) => (
            <div className="line-edit" key={index}>
              <label className="sr-only" htmlFor={`line-label-${index}`}>{t('lineLabel')}</label>
              <input id={`line-label-${index}`} className="input" placeholder={t('lineLabel')} value={line.label} onChange={(e) => updateLine(index, { label: e.target.value })} />
              <label className="sr-only" htmlFor={`line-amount-${index}`}>{t('lineAmount')}</label>
              <input id={`line-amount-${index}`} className="input line-amount" inputMode="numeric" placeholder={t('lineAmount')} value={line.amount} onChange={(e) => updateLine(index, { amount: e.target.value })} />
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))} aria-label={t('removeLine')}>
                {t('removeLine')}
              </button>
            </div>
          ))}
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setLines((prev) => [...prev, { label: '', amount: '' }])}>
            {t('addLine')}
          </button>

          <ErrorNote message={error} />
          <button type="submit" className="btn btn-primary btn-big btn-block" disabled={busy || !parseAmount(quoted)}>
            {busy ? t('checking') : t('checkBtn')}
          </button>
          <p className="hint">{t('billTryNote')}</p>
        </form>

        <div className="result-area">
          {!result ? (
            <div className="result-placeholder">
              <p className="placeholder-big">{t('billResultTitle')}</p>
              <p className="page-sub">{t('billTryNote')}</p>
              <details className="how-box">
                <summary>{t('howItWorks')}</summary>
                <p>{t('howItWorksBody')}</p>
              </details>
            </div>
          ) : (
            <div className={`bill-result verdict-${result.verdict}`} aria-live="polite">
              <p className="result-label">{t('billResultTitle')}</p>
              <h2 className="verdict-title">{t(billVerdictKey(result.verdict))}</h2>
              <p className="verdict-number">{result.percent_above_mid > 0 ? '+' : ''}{formatPercent(result.percent_above_mid, 1)}</p>
              <p className="verdict-sub">{t('percentAboveMid')}. {t('benchmarkRange')}: <strong>{formatINR(result.benchmark_low)}</strong> to <strong>{formatINR(result.benchmark_high)}</strong></p>
              <p className="verdict-summary">{pick(result.summary, result.summary_hi)}</p>
              <p className="disclaimer-line">{pick(result.disclaimer, result.disclaimer_hi)}</p>

              <section className="result-section">
                <h2 className="section-h">{t('flagsTitle')} ({result.flags_count})</h2>
                {result.flags.length ? (
                  <ul className="flag-list">
                    {result.flags.map((flag, index) => (
                      <li className="flag-row" key={index}>
                        <div className="flag-head">
                          <strong>{flag.label}</strong>
                          <span className="flag-badge">+{formatPercent(flag.percent_above, 1)}</span>
                        </div>
                        <p className="flag-amount">
                          {formatINR(flag.amount)}. {t('benchmarkRange')}: {formatINR(flag.benchmark_low)} to {formatINR(flag.benchmark_high)}
                        </p>
                        <p>{pick(flag.message, flag.message_hi)}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="notice">{t('noFlags')}</p>
                )}
              </section>

              {result.lines_checked.length ? (
                <section className="result-section">
                  <h2 className="section-h">{t('lineResultsTitle')}</h2>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th scope="col">{t('lineLabel')}</th>
                          <th scope="col">{t('lineAmount')}</th>
                          <th scope="col">{t('benchmarkRange')}</th>
                          <th scope="col">{t('statusCol')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.lines_checked.map((line, index) => (
                          <tr key={index} className={line.status === 'flagged' || line.status === 'above_range' ? 'row-flag' : ''}>
                            <td>{line.label}</td>
                            <td className="num">{formatINR(line.amount)}</td>
                            <td className="num">{line.benchmark_low !== null && line.benchmark_high !== null ? `${formatINR(line.benchmark_low)} to ${formatINR(line.benchmark_high)}` : '-'}</td>
                            <td>
                              {line.status === 'flagged' ? `${t('statusHigh')} +${formatPercent(line.percent_above ?? 0, 0)}` : line.status === 'above_range' ? `${t('statusHigh')} +${formatPercent(line.percent_above ?? 0, 0)}` : line.status === 'below_range' ? `${t('statusLow')}` : line.status === 'ok' ? t('statusNormal') : t('pendingLabel')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : null}

              <div className="result-actions">
                <Link to="/sources" className="btn btn-ghost btn-small">{t('whereFrom')}</Link>
                <Link to={`/estimator?treatment=${treatmentId}&city=${city}&hospital_type=${hospitalType}`} className="btn btn-ghost btn-small">{t('navEstimator')}</Link>
              </div>
            </div>
          )}
          {treatment ? <p className="hint">{t('billTryNote')} {pick(treatment.name, treatment.name_hi)}.</p> : null}
        </div>
      </div>
    </div>
  );
}
