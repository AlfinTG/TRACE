import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import MapView from '../components/MapView';
import { PageHead } from '../components/Shell';
import { ErrorNote, Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, queryString } from '../lib/api';
import { formatINR } from '../lib/logic';
import type { Area, FacilityCard } from './Hospitals';

export default function Emergency() {
  const { t, lang, pick } = useI18n();
  const [params] = useSearchParams();
  const city = params.get('city') === 'Bhopal' ? 'Bhopal' : 'Indore';
  const [areas, setAreas] = useState<Area[]>([]);
  const [area, setArea] = useState(city === 'Bhopal' ? 'bhopal-mp-nagar' : 'indore-vijay-nagar');
  const [items, setItems] = useState<FacilityCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ areas: Area[] }>('/areas')
      .then((data) => setAreas(data.areas.filter((a) => a.city === city)))
      .catch(() => undefined);
  }, [city]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<{ items: FacilityCard[] }>(`/hospitals${queryString({ city, emergency: 'true', area })}`)
      .then((data) => {
        if (!alive) return;
        setItems(data.items);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err?.message || 'Something went wrong. Please try again.');
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [city, area]);

  const mapItems = useMemo(
    () => items.map((item) => ({ id: item.id, name: item.name, lat: item.lat, lon: item.lon, emergency: true, city: item.city })),
    [items]
  );

  return (
    <div className="page emergency-page">
      <PageHead title={t('emergencyTitle')} body={t('emergencyBody')} />
      <div className="emergency-banner">
        <div>
          <h2>{t('emergencyCallNote')}</h2>
          <p className="hint">{t('mapNote')}</p>
        </div>
        <div className="emergency-actions">
          <a href="tel:108" className="btn btn-primary btn-big">
            {t('call108')}
          </a>
          <a href="tel:112" className="btn btn-ghost">
            {t('call112')}
          </a>
        </div>
      </div>

      <div className="filters emergency-filters">
        <div className="field">
          <label className="label" htmlFor="em-area">{t('areaLabel')}</label>
          <select id="em-area" className="select" value={area} onChange={(e) => setArea(e.target.value)}>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>{pick(a.name, a.name_hi)}</option>
            ))}
          </select>
        </div>
        <p className="hint">
          {city === 'Indore' ? (lang === 'hi' ? 'इंदौर' : 'Indore') : lang === 'hi' ? 'भोपाल' : 'Bhopal'}. {t('closestEmergency')}.
        </p>
      </div>

      <ErrorNote message={error} />
      <div className="discover-grid">
        <div className="map-col">
          <MapView items={mapItems} emptyLabel={t('noHospitals')} failLabel={t('mapTilesFail')} noteLabel={t('mapNote')} height={380} />
        </div>
        <div className="list-col">
          {loading ? <Loading label={t('loading')} /> : null}
          <ol className="emergency-list">
            {items.map((item) => (
              <li key={item.id} className="emergency-row">
                <div>
                  <h3>
                    <Link to={`/hospitals/${item.id}`}>{item.name}</Link>
                  </h3>
                  <p>
                    {item.area}, {city === 'Indore' ? (lang === 'hi' ? 'इंदौर' : 'Indore') : lang === 'hi' ? 'भोपाल' : 'Bhopal'}
                    {item.distance_km !== null ? `, ${item.distance_km} km` : ''}, {t(`type_${item.type}`)}
                  </p>
                </div>
                <div className="emergency-row-actions">
                  {item.sample_price ? <span className="hint">{formatINR(item.sample_price)}</span> : null}
                  <a href="tel:108" className="btn btn-primary btn-small">
                    {t('call108Short')}
                  </a>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
