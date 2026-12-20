import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHead } from '../components/Shell';
import { Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatINR, formatPercent } from '../lib/logic';

type Card = {
  triage: {
    model: string;
    rows: number;
    train_rows: number;
    test_rows: number;
    test_accuracy: number;
    macro_f1: number;
    classes: string[];
    class_names: Record<string, string>;
    class_names_hi?: Record<string, string>;
    per_class: Record<string, { precision: number; recall: number; f1: number; support: number }>;
    confusion_matrix: number[][];
    sample_cases: { input: string; expected_specialty: string; predicted_specialty: string; confidence: number; correct: boolean; note: string }[];
    low_confidence_threshold: number;
    safety_rule_count: number;
    safety_note: string;
    trained_at: string;
  };
  cost: {
    model: string;
    rows: number;
    train_rows: number;
    test_rows: number;
    mae: number;
    rmse: number;
    r2: number;
    mape_percent: number;
    features: string[];
    range_low_q: number;
    range_high_q: number;
    range_method: string;
    group_cv_mae?: number;
    group_cv_rmse?: number;
    group_cv_r2?: number;
    group_cv_mape_percent?: number;
    held_out?: boolean;
    per_treatment_mae: Record<string, number>;
    test_data_note: string;
    trained_at: string;
  };
  data: { note: string; disclosure: string; dataset_hash?: string; anchors: { id: string; title: string; publisher: string; year: number; url: string }[] };
  disclaimer: string;
};

export default function ModelCard() {
  const { t, pick } = useI18n();
  const [card, setCard] = useState<Card | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    api<Card>('/model-card')
      .then(setCard)
      .catch(() => setError(true));
  }, []);

  if (error) return <div className="page"><p className="error-note" role="alert">{t('error')}</p></div>;
  if (!card) return <div className="page"><Loading label={t('loading')} /></div>;
  const triage = card.triage;
  const cost = card.cost;
  const classLabel = (key: string) => (t(`sp_${key}`) !== `sp_${key}` ? t(`sp_${key}`) : triage.class_names?.[key] || key);

  return (
    <div className="page model-card-page">
      <PageHead title={t('mcTitle')} body={t('mcBody')} />

      <section className="mc-section">
        <h2 className="section-h">{t('triageModelTitle')}</h2>
        <p className="mc-model">{triage.model}</p>
        <div className="mc-stats">
          <div><span>{t('accuracyLabel')}</span><strong>{formatPercent(triage.test_accuracy * 100, 1)}</strong></div>
          <div><span>{t('macroF1')}</span><strong>{triage.macro_f1.toFixed(3)}</strong></div>
          <div><span>{t('rowsLabel')}</span><strong>{triage.rows}</strong></div>
          <div><span>{t('trainRows')}</span><strong>{triage.train_rows}</strong></div>
          <div><span>{t('testRows')}</span><strong>{triage.test_rows}</strong></div>
          <div><span>{t('classesLabel')}</span><strong>{triage.classes.length}</strong></div>
        </div>
        <p className="hint">{t('safetyNoteLabel')}: {triage.safety_note}</p>
        <p className="hint">{t('trainedAt')}: {triage.trained_at}. {t('confidenceLabel')} {"<"} {triage.low_confidence_threshold} → general medicine.</p>

        <h3 className="mc-sub">{t('perClassTitle')}</h3>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t('specialtiesTitle')}</th>
                <th scope="col">{t('precision')}</th>
                <th scope="col">{t('recall')}</th>
                <th scope="col">{t('f1')}</th>
                <th scope="col">{t('support')}</th>
              </tr>
            </thead>
            <tbody>
              {triage.classes.map((key) => {
                const row = triage.per_class[key];
                return (
                  <tr key={key}>
                    <td>{classLabel(key)}</td>
                    <td className="num">{row ? row.precision.toFixed(3) : '-'}</td>
                    <td className="num">{row ? row.recall.toFixed(3) : '-'}</td>
                    <td className="num">{row ? row.f1.toFixed(3) : '-'}</td>
                    <td className="num">{row ? row.support : '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <h3 className="mc-sub">{t('sampleCasesTitle')}</h3>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t('caseInput')}</th>
                <th scope="col">{t('caseExpected')}</th>
                <th scope="col">{t('casePredicted')}</th>
                <th scope="col">{t('caseConfidence')}</th>
                <th scope="col">{t('caseCorrect')}</th>
              </tr>
            </thead>
            <tbody>
              {triage.sample_cases.map((row, index) => (
                <tr key={index}>
                  <td>{row.input}</td>
                  <td>{classLabel(row.expected_specialty)}</td>
                  <td>{classLabel(row.predicted_specialty)}</td>
                  <td className="num">{formatPercent(row.confidence * 100, 1)}</td>
                  <td>{row.correct ? t('yes') : t('no')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 className="mc-sub">{t('confusionTitle')}</h3>
        <div className="table-wrap">
          <table className="table confusion">
            <thead>
              <tr>
                <th scope="col">{t('caseExpected')}</th>
                {triage.classes.map((key) => (
                  <th scope="col" key={key} title={classLabel(key)}>{classLabel(key).slice(0, 3)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {triage.classes.map((key, rowIndex) => (
                <tr key={key}>
                  <th scope="row">{classLabel(key)}</th>
                  {triage.classes.map((colKey, colIndex) => {
                    const value = triage.confusion_matrix[rowIndex]?.[colIndex] ?? 0;
                    return (
                      <td key={colKey} className={value ? 'conf-hit' : 'conf-zero'}>{value}</td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mc-section">
        <h2 className="section-h">{t('costModelTitle')}</h2>
        <p className="mc-model">{cost.model}</p>
        <div className="mc-stats">
          <div><span>{t('maeLabel')}</span><strong>{formatINR(cost.mae)}</strong></div>
          <div><span>{t('rmseLabel')}</span><strong>{formatINR(cost.rmse)}</strong></div>
          <div><span>{t('r2Label')}</span><strong>{cost.r2.toFixed(4)}</strong></div>
          <div><span>{t('mapeLabel')}</span><strong>{formatPercent(cost.mape_percent, 2)}</strong></div>
          <div><span>{t('rowsLabel')}</span><strong>{cost.rows}</strong></div>
          <div><span>{t('trainRows')} / {t('testRows')}</span><strong>{cost.train_rows} / {cost.test_rows}</strong></div>
        </div>
        <p className="hint">{t('featuresLabel')}: {cost.features.join(', ')}</p>
        <p className="hint">{t('rangeMethodLabel')}: {cost.range_method}</p>
        <p className="hint">{t('testDataNote')}: {cost.test_data_note}</p>
        <p className="hint">{pick('Held-out group split (train on 80% of groups, test on the rest):', 'हेल्ड-आउट समूह विभाजन (80% समूहों पर प्रशिक्षण, बाकी पर परीक्षण):')} MAE {formatINR(cost.group_cv_mae ?? 0)}, RMSE {formatINR(cost.group_cv_rmse ?? 0)}, R² {(cost.group_cv_r2 ?? 0).toFixed(4)}, MAPE {formatPercent(cost.group_cv_mape_percent ?? 0, 2)}. {cost.held_out ? pick('Marked as held out.', 'हेल्ड-आउट के रूप में चिह्नित।') : ''}</p>
        <p className="hint">{t('trainedAt')}: {cost.trained_at}.</p>

        <h3 className="mc-sub">{t('perTreatmentMae')}</h3>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t('treatment')}</th>
                <th scope="col">{t('maeLabel')}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(cost.per_treatment_mae || {}).map(([slug, value]) => (
                <tr key={slug}>
                  <td>{slug}</td>
                  <td className="num">{formatINR(value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mc-section">
        <h2 className="section-h">{pick('Limits', 'सीमाएँ')}</h2>
        <ul className="anchor-list">
          <li>{pick('Sample data only. All prices and reports are synthetic.', 'केवल नमूना डेटा। सभी दाम और रिपोर्ट सिंथेटिक हैं।')}</li>
          <li>{pick('No insurance negotiation. Your insurer may pay less or more.', 'कोई बीमा बातचीत नहीं। आपका बीमा कम या ज़्यादा दे सकता है।')}</li>
          <li>{pick('Not a quote. Estimates are indicative, not hospital quotes or bills.', 'कोटेशन नहीं। अनुमान संकेतात्मक हैं, अस्पताल का कोटेशन या बिल नहीं।')}</li>
        </ul>
        {card.data.dataset_hash ? <p className="hint">{pick('Dataset hash', 'डेटासेट हैश')}: {card.data.dataset_hash}</p> : null}
      </section>

      <section className="mc-section">
        <h2 className="section-h">{t('dataAnchors')}</h2>
        <p>{card.data.disclosure}</p>
        <ul className="anchor-list">
          {card.data.anchors.map((anchor) => (
            <li key={anchor.id}>
              <a className="text-link" href={anchor.url} target="_blank" rel="noreferrer noopener">{anchor.title}</a>
              <span className="hint"> {anchor.publisher}, {anchor.year}</span>
            </li>
          ))}
        </ul>
        <p className="disclaimer-line">{card.disclaimer}</p>
        <Link to="/sources" className="btn btn-ghost btn-small">{t('navSources')}</Link>
      </section>
    </div>
  );
}