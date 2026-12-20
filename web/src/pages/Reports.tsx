import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { PageHead } from '../components/Shell';
import { ErrorNote, Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';

type SampleReport = { id: string; title: string; title_hi: string; text: string };
type ValueRow = {
  id: string;
  name: string;
  name_hi: string;
  value: number;
  value_text: string;
  unit: string;
  status: 'low' | 'normal' | 'high';
  critical?: boolean;
  reference_low: number;
  reference_high: number;
  reference_text: string;
  reference_text_hi: string;
  explanation: string;
  explanation_hi: string;
};
type ReportResult = {
  values: ValueRow[];
  abnormal_count: number;
  critical_count?: number;
  total_count: number;
  summary: string;
  summary_hi: string;
  disclaimer: string;
  disclaimer_hi: string;
};

export default function Reports() {
  const { t, lang, pick } = useI18n();
  const [samples, setSamples] = useState<SampleReport[]>([]);
  const [text, setText] = useState('');
  const [result, setResult] = useState<ReportResult | null>(null);
  const [activeSample, setActiveSample] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'abnormal' | 'critical'>('all');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    api<{ samples: SampleReport[] }>('/reports/samples')
      .then((data) => setSamples(data.samples))
      .catch(() => undefined);
  }, []);

  async function summarize(reportText: string) {
    setBusy(true);
    setError(null);
    try {
      const data = await api<ReportResult>('/reports/summarize', { method: 'POST', body: { text: reportText } });
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void summarize(text);
  }

  function loadSample(sample: SampleReport) {
    setText(sample.text);
    setActiveSample(sample.id);
    setFilterMode('all');
    void summarize(sample.text);
  }

  function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '').trim();
      if (!content) {
        setError(lang === 'hi' ? 'चयनित फ़ाइल खाली है।' : 'The selected file is empty.');
        return;
      }
      setText(content);
      setActiveSample(null);
      setFilterMode('all');
      void summarize(content);
    };
    reader.readAsText(file);
    event.target.value = '';
  }

  function copySummary() {
    if (!result) return;
    const lines = [
      pick(result.summary, result.summary_hi),
      ...result.values.map((v) => `- ${pick(v.name, v.name_hi)}: ${v.value_text} ${v.unit} (${v.status.toUpperCase()})`),
    ];
    navigator.clipboard?.writeText(lines.join('\n')).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => undefined);
  }

  const visibleValues = result
    ? result.values.filter((row) => {
        if (filterMode === 'abnormal') return row.status !== 'normal';
        if (filterMode === 'critical') return Boolean(row.critical);
        return true;
      })
    : [];

  return (
    <div className="page">
      <PageHead title={t('reportsTitle')} body={t('reportsBody')} />

      <div className="sample-row">
        <span className="label">{t('sampleReports')}</span>
        <div className="chips">
          {samples.map((sample, index) => (
            <button type="button" key={sample.id} className={`chip ${activeSample === sample.id ? 'chip-active' : ''}`} onClick={() => loadSample(sample)} disabled={busy}>
              {index === 0 ? t('sampleReport1') : index === 1 ? t('sampleReport2') : pick(sample.title, sample.title_hi)}
            </button>
          ))}
        </div>
        <p className="hint">{t('reportSyntheticNote')}</p>
      </div>

      <form className="report-form" onSubmit={submit}>
        <label className="label" htmlFor="report-text">{t('pasteLabel')}</label>
        <textarea
          id="report-text"
          className="textarea report-textarea"
          rows={9}
          value={text}
          onChange={(e) => { setText(e.target.value); setActiveSample(null); }}
          placeholder={t('pastePlaceholder')}
          required
        />
        <ErrorNote message={error} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <button type="submit" className="btn btn-primary btn-big" disabled={busy || text.trim().length < 5}>
            {busy ? t('reading') : t('readReport')}
          </button>
          <input ref={fileRef} type="file" accept=".txt,.csv,text/plain" hidden onChange={handleFileUpload} />
          <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()} disabled={busy}>
            {lang === 'hi' ? 'फ़ाइल अपलोड (.txt/.csv)' : 'Upload .txt / .csv'}
          </button>
          {text ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setText('');
                setResult(null);
                setError(null);
                setActiveSample(null);
              }}
              disabled={busy}
            >
              {lang === 'hi' ? 'साफ़ करें' : 'Clear'}
            </button>
          ) : null}
        </div>
      </form>

      {busy && !result ? <Loading label={t('reading')} /> : null}

      {result ? (
        <section className="report-result" aria-live="polite">
          <div className="report-summary">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <h2 className="section-h" style={{ margin: 0 }}>{t('resultsTitle')}</h2>
              <button type="button" className="btn btn-ghost btn-small" onClick={copySummary}>
                {copied ? (lang === 'hi' ? 'कॉपी हो गया' : 'Copied!') : (lang === 'hi' ? 'सारांश कॉपी करें' : 'Copy summary')}
              </button>
            </div>
            <p className="report-count">
              <strong>{result.total_count}</strong> {t('valuesFound')}, <strong>{result.abnormal_count}</strong> {t('outsideRange')}
              {result.critical_count ? ` (${result.critical_count} urgent)` : ''}
            </p>
            <p>{pick(result.summary, result.summary_hi)}</p>
            <div className="chips" style={{ marginTop: 12 }}>
              <button type="button" className={`chip chip-small ${filterMode === 'all' ? 'chip-active' : ''}`} onClick={() => setFilterMode('all')}>
                {lang === 'hi' ? 'सभी' : 'All'} ({result.values.length})
              </button>
              <button type="button" className={`chip chip-small ${filterMode === 'abnormal' ? 'chip-active' : ''}`} onClick={() => setFilterMode('abnormal')}>
                {lang === 'hi' ? 'रेंज से बाहर' : 'Outside range'} ({result.abnormal_count})
              </button>
              {(result.critical_count || 0) > 0 ? (
                <button type="button" className={`chip chip-small ${filterMode === 'critical' ? 'chip-active' : ''}`} onClick={() => setFilterMode('critical')}>
                  {lang === 'hi' ? 'अति गंभीर' : 'Urgent'} ({result.critical_count})
                </button>
              ) : null}
            </div>
            <p className="disclaimer-line">{pick(result.disclaimer, result.disclaimer_hi)}</p>
          </div>
          <ul className="report-values">
            {visibleValues.map((row) => (
              <li key={row.id} className={`report-value status-${row.status}`}>
                <div className="report-value-head">
                  <div>
                    <strong>{pick(row.name, row.name_hi)}</strong>
                    {row.critical ? (
                      <span className="badge badge-lime" style={{ marginLeft: 8, background: 'rgba(255, 137, 125, 0.2)', color: '#ff897d', border: '1px solid rgba(255, 137, 125, 0.5)' }}>
                        {lang === 'hi' ? 'तुरंत ध्यान दें' : 'Urgent'}
                      </span>
                    ) : null}
                    <p className="report-ref">{t('referenceCol')}: {pick(row.reference_text, row.reference_text_hi)}</p>
                  </div>
                  <div className="report-value-num">
                    <strong>{row.value_text} <small>{row.unit}</small></strong>
                    <span className={`status-badge status-badge-${row.status}`}>
                      {row.status === 'high' ? t('statusHigh') : row.status === 'low' ? t('statusLow') : t('statusNormal')}
                    </span>
                  </div>
                </div>
                <p className="report-explain">{pick(row.explanation, row.explanation_hi)}</p>
              </li>
            ))}
          </ul>
          <p className="disclaimer-line">{t('reportDisclaimer')}</p>
        </section>
      ) : null}
    </div>
  );
}
