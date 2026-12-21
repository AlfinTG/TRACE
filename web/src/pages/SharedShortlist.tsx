import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { formatINR } from '../lib/logic';

type Row = {
  rank: number;
  score: number;
  facility: { id: number; name: string; area: string };
  estimate: { low: number; mid: number; high: number };
};

type Data = {
  treatment: { name: string; name_hi: string };
  city: string;
  results: Row[];
};

export default function SharedShortlist() {
  const { t, lang } = useI18n();
  const { token } = useParams();
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) { setLoading(false); return; }
    api<{ data: Data }>(`/shortlist/${token}`)
      .then((d) => { setData(d.data as Data); setLoading(false); })
      .catch((e) => { setError(e instanceof ApiError ? e.message : t('sharedNotFound')); setLoading(false); });
  }, [token, t]);

  if (loading) return <div className="page"><Loading label={t('loading')} /></div>;
  if (!data) return <div className="page"><p className="error-note" role="alert">{error || t('sharedNotFound')}</p></div>;

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">{t('sharedTitle')}</h1>
        <p className="page-sub">{t('sharedBody')}</p>
      </header>
      <article className="panel">
        <h2 className="section-h">{lang === 'hi' ? data.treatment?.name_hi : data.treatment?.name} · {data.city}</h2>
        <ul>
          {(data.results || []).map((r, i) => (
            <li key={i}>{r.facility?.name} — {formatINR(r.estimate?.mid)}</li>
          ))}
        </ul>
        <p className="disclaimer-line">{t('indicative')}</p>
      </article>
    </div>
  );
}
