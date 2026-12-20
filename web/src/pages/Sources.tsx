import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHead } from '../components/Shell';
import { Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatPercent } from '../lib/logic';

type Source = { id: string; title: string; publisher: string; year: number; url: string; used_for: string; note?: string };
type SourcesData = {
  synthetic_data_disclosure: string;
  sources: Source[];
  city_factors: Record<string, number>;
  hospital_type_factors: Record<string, number>;
  room_class_factors: Record<string, number>;
  adjustment_note: string;
};
type Card = {
  triage: { model: string; rows: number; test_accuracy: number; macro_f1: number; classes: string[] };
  cost: { model: string; rows: number; mae: number; r2: number; mape_percent: number; features: string[]; range_method: string };
  data: { note: string };
};

export default function Sources() {
  const { t, pick } = useI18n();
  const [data, setData] = useState<SourcesData | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    Promise.all([api<SourcesData>('/sources'), api<Card>('/model-card')])
      .then(([sources, modelCard]) => {
        setData(sources);
        setCard(modelCard);
      })
      .catch(() => setError(true));
  }, []);

  if (error) return <div className="page"><p className="error-note" role="alert">{t('error')}</p></div>;
  if (!data || !card) return <div className="page"><Loading label={t('loading')} /></div>;

  const roomLabels: Record<string, string> = { general: t('room_general'), semi_private: t('room_semi_private'), private: t('room_private'), icu: t('room_icu') };

  return (
    <div className="page sources-page">
      <PageHead title={t('sourcesTitle')} body={t('sourcesBody')} />

      <section className="disclosure">
        <h2 className="section-h">{t('disclosureTitle')}</h2>
        <p>{data.synthetic_data_disclosure}</p>
      </section>

      <section className="sources-section">
        <h2 className="section-h">{t('sourcesListTitle')}</h2>
        <ol className="source-list">
          {data.sources.map((src) => (
            <li key={src.id} className="source-row">
              <div className="source-head">
                <h2>{src.title}</h2>
                <span className="badge">{src.year}</span>
              </div>
              <p className="hospital-meta">{src.publisher}</p>
              <p>{src.used_for}</p>
              {src.note ? <p className="hint">{src.note}</p> : null}
              <a className="text-link" href={src.url} target="_blank" rel="noreferrer noopener">
                {t('viewSource')}
              </a>
            </li>
          ))}
        </ol>
      </section>

      <section className="sources-section">
        <h2 className="section-h">{t('factorsTitle')}</h2>
        <div className="factor-grid">
          <div>
            <h3 className="factor-title">{t('factorCity')}</h3>
            <ul className="factor-list">
              {Object.entries(data.city_factors).map(([key, value]) => (
                <li key={key}><span>{key === 'Indore' ? (pick('Indore', 'इंदौर')) : pick('Bhopal', 'भोपाल')}</span><strong>×{value.toFixed(2)}</strong></li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="factor-title">{t('factorHospital')}</h3>
            <ul className="factor-list">
              {Object.entries(data.hospital_type_factors).map(([key, value]) => (
                <li key={key}><span>{t(`type_${key}`)}</span><strong>×{value.toFixed(2)}</strong></li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="factor-title">{t('factorRoom')}</h3>
            <ul className="factor-list">
              {Object.entries(data.room_class_factors).map(([key, value]) => (
                <li key={key}><span>{roomLabels[key] || key}</span><strong>×{value.toFixed(2)}</strong></li>
              ))}
            </ul>
          </div>
        </div>
        <p className="hint">{data.adjustment_note}</p>
        <p className="hint">{t('anchorNote')}</p>
      </section>

      <section className="sources-section">
        <h2 className="section-h">{t('modelSummaryTitle')}</h2>
        <div className="model-summary">
          <div>
            <h3>{t('triageModelTitle')}</h3>
            <p>{card.triage.model}</p>
            <p className="hint">
              {card.triage.rows} rows, {card.triage.classes.length} classes. {t('accuracyLabel')}: {formatPercent(card.triage.test_accuracy * 100, 1)}, {t('macroF1')}: {card.triage.macro_f1.toFixed(3)}.
            </p>
          </div>
          <div>
            <h3>{t('costModelTitle')}</h3>
            <p>{card.cost.model}</p>
            <p className="hint">
              {card.cost.rows} rows. {t('maeLabel')}: ₹{card.cost.mae.toLocaleString('en-IN')}, {t('r2Label')}: {card.cost.r2.toFixed(3)}, {t('mapeLabel')}: {formatPercent(card.cost.mape_percent, 1)}.
            </p>
          </div>
        </div>
        <Link to="/model-card" className="btn btn-ghost">
          {t('openModelCard')}
        </Link>
      </section>
    </div>
  );
}
