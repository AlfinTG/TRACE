import { useEffect, useState, type FormEvent } from 'react';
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
  total_count: number;
  summary: string;
  summary_hi: string;
  disclaimer: string;
  disclaimer_hi: string;
};

export default function Reports() {
  const { t, pick } = useI18n();
  const [samples, setSamples] = useState<SampleReport[]>([]);
  const [text, setText] = useState('');
  const [result, setResult] = useState<ReportResult | null>(null);
  const [activeSample, setActiveSample] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    void summarize(sample.text);
  }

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
        <button type="submit" className="btn btn-primary btn-big" disabled={busy || text.trim().length < 5}>
          {busy ? t('reading') : t('readReport')}
        </button>
      </form>

      {busy && !result ? <Loading label={t('reading')} /> : null}

      {result ? (
        <section className="report-result" aria-live="polite">
          <div className="report-summary">
            <h2 className="section-h">{t('resultsTitle')}</h2>
            <p className="report-count">
              <strong>{result.total_count}</strong> {t('valuesFound')}, <strong>{result.abnormal_count}</strong> {t('outsideRange')}
            </p>
            <p>{pick(result.summary, result.summary_hi)}</p>
            <p className="disclaimer-line">{pick(result.disclaimer, result.disclaimer_hi)}</p>
          </div>
          <ul className="report-values">
            {result.values.map((row) => (
              <li key={row.id} className={`report-value status-${row.status}`}>
                <div className="report-value-head">
                  <div>
                    <strong>{pick(row.name, row.name_hi)}</strong>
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
