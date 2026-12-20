import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import MapView from '../components/MapView';
import { PageHead } from '../components/Shell';
import { ErrorNote, Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, queryString } from '../lib/api';
import { formatINR } from '../lib/logic';

export type Area = { id: string; city: string; name: string; name_hi: string; lat: number; lon: number };
export type FacilityCard = {
  id: number;
  name: string;
  kind: string;
  city: string;
  area: string;
  address: string;
  lat: number;
  lon: number;
  type: string;
  price_band: string;
  price_index: number;
  emergency: boolean;
  specialties: string[];
  services: string[];
  description: string;
  distance_km: number | null;
  sample_price?: number | null;
};
type Treatment = { id: string; name: string; name_hi: string };

const SPECIALTIES = ['general_medicine', 'cardiology', 'orthopedics', 'dermatology', 'pediatrics', 'gynecology', 'neurology', 'ent', 'ophthalmology', 'gastroenterology', 'pulmonology', 'psychiatry'];
const SERVICES = ['emergency', 'icu', 'ambulance', 'blood_bank', 'dialysis', 'imaging', 'pharmacy', 'lab', 'day_care', 'maternity', 'nicu', 'physiotherapy', 'cath_lab', 'vaccination', 'home_collection'];
const DISTANCES = [3, 5, 10, 20];

export function FacilityCardView({ item, t, lang, pick, treatmentLabel }: { item: FacilityCard; t: (k: string) => string; lang: string; pick: (a?: string | null, b?: string | null) => string; treatmentLabel?: string }) {
  return (
    <article className="hospital-card">
      <div className="hospital-top">
        <div>
          <h3 className="hospital-name">
            <Link to={`/hospitals/${item.id}`}>{item.name}</Link>
          </h3>
          <p className="hospital-meta">
            {t(`facKind_${item.kind}`)}, {t(`type_${item.type}`)}, {t(`band_${item.price_band}`)}
          </p>
        </div>
        {item.emergency ? <span className="badge badge-lime">{t('sv_emergency')}</span> : null}
      </div>
      <p className="hospital-loc">
        {item.area}, {item.city === 'Indore' ? (lang === 'hi' ? 'इंदौर' : 'Indore') : lang === 'hi' ? 'भोपाल' : 'Bhopal'}
        {item.distance_km !== null && item.distance_km !== undefined ? `, ${item.distance_km} km` : ''}
      </p>
      <p className="hospital-desc">{item.description}</p>
      <div className="chip-row">
        {item.specialties.slice(0, 4).map((sp) => (
          <span className="tag" key={sp}>
            {t(`sp_${sp}`)}
          </span>
        ))}
        {item.specialties.length > 4 ? <span className="tag tag-more">+{item.specialties.length - 4}</span> : null}
      </div>
      <div className="hospital-foot">
        {item.sample_price ? (
          <p className="hospital-price">
            <span>{t('samplePriceFor')} {treatmentLabel || ''}</span>
            <strong>{formatINR(item.sample_price)}</strong>
          </p>
        ) : (
          <span />
        )}
        <Link to={`/hospitals/${item.id}`} className="btn btn-ghost btn-small">
          {t('openDetails')}
        </Link>
      </div>
    </article>
  );
}

export default function Hospitals() {
  const { t, lang, pick } = useI18n();
  const [params, setParams] = useSearchParams();
  const initialCity = params.get('city') === 'Bhopal' ? 'Bhopal' : 'Indore';
  const [city, setCity] = useState<string>(initialCity);
  const [specialty, setSpecialty] = useState(params.get('specialty') || '');
  const [area, setArea] = useState(initialCity === 'Bhopal' ? 'bhopal-mp-nagar' : 'indore-vijay-nagar');
  const [maxDistance, setMaxDistance] = useState('');
  const [band, setBand] = useState('');
  const [service, setService] = useState('');
  const [emergency, setEmergency] = useState(false);
  const [treatmentId, setTreatmentId] = useState('');
  const [areas, setAreas] = useState<Area[]>([]);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [items, setItems] = useState<FacilityCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ areas: Area[] }>('/areas')
      .then((data) => setAreas(data.areas))
      .catch(() => undefined);
    api<{ treatments: Treatment[] }>('/treatments')
      .then((data) => setTreatments(data.treatments))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const fromUrl = params.get('specialty');
    if (fromUrl !== null && fromUrl !== specialty) setSpecialty(fromUrl);
    const fromCity = params.get('city');
    if (fromCity && (fromCity === 'Indore' || fromCity === 'Bhopal') && fromCity !== city) {
      setCity(fromCity);
      setArea(fromCity === 'Bhopal' ? 'bhopal-mp-nagar' : 'indore-vijay-nagar');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const cityAreas = useMemo(() => areas.filter((a) => city === 'all' || a.city === city), [areas, city]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    const qs = queryString({
      city: city === 'all' ? '' : city,
      specialty,
      area: city === 'all' ? '' : area,
      max_distance_km: city === 'all' ? '' : maxDistance,
      band,
      service,
      emergency: emergency ? 'true' : '',
      treatment_id: treatmentId,
    });
    api<{ items: FacilityCard[] }>(`/hospitals${qs}`)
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
  }, [city, specialty, area, maxDistance, band, service, emergency, treatmentId]);

  function changeCity(next: string) {
    setCity(next);
    const first = areas.find((a) => next === 'all' || a.city === next);
    setArea(first && next !== 'all' ? first.id : '');
    if (next !== 'all') {
      const url = new URLSearchParams(params);
      url.set('city', next);
      setParams(url, { replace: true });
    }
  }

  const treatmentLabel = useMemo(() => {
    const found = treatments.find((item) => item.id === treatmentId);
    return found ? pick(found.name, found.name_hi) : '';
  }, [treatments, treatmentId, pick]);

  const mapItems = useMemo(
    () => items.map((item) => ({ id: item.id, name: item.name, lat: item.lat, lon: item.lon, emergency: item.emergency, city: item.city })),
    [items]
  );

  return (
    <div className="page">
      <PageHead title={t('hospitalsTitle')} body={t('hospitalsBody')} />

      <div className="filters">
        <div className="filter-grid">
          <div className="field">
            <label className="label" htmlFor="h-city">{t('city')}</label>
            <select id="h-city" className="select" value={city} onChange={(e) => changeCity(e.target.value)}>
              <option value="Indore">{lang === 'hi' ? 'इंदौर' : 'Indore'}</option>
              <option value="Bhopal">{lang === 'hi' ? 'भोपाल' : 'Bhopal'}</option>
              <option value="all">{t('allCities')}</option>
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="h-specialty">{t('specialtiesTitle')}</label>
            <select id="h-specialty" className="select" value={specialty} onChange={(e) => setSpecialty(e.target.value)}>
              <option value="">{t('allSpecialties')}</option>
              {SPECIALTIES.map((sp) => (
                <option key={sp} value={sp}>{t(`sp_${sp}`)}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="h-area">{t('areaLabel')}</label>
            <select id="h-area" className="select" value={area} onChange={(e) => setArea(e.target.value)} disabled={city === 'all'}>
              <option value="">{t('allAreas')}</option>
              {cityAreas.map((a) => (
                <option key={a.id} value={a.id}>{pick(a.name, a.name_hi)}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="h-dist">{t('distanceLabel')}</label>
            <select id="h-dist" className="select" value={maxDistance} onChange={(e) => setMaxDistance(e.target.value)} disabled={city === 'all'}>
              <option value="">{t('anyDistance')}</option>
              {DISTANCES.map((km) => (
                <option key={km} value={km}>{t('distanceWithin')} {km} km</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="h-band">{t('costBandLabel')}</label>
            <select id="h-band" className="select" value={band} onChange={(e) => setBand(e.target.value)}>
              <option value="">{t('allBands')}</option>
              <option value="budget">{t('band_budget')}</option>
              <option value="standard">{t('band_standard')}</option>
              <option value="premium">{t('band_premium')}</option>
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="h-service">{t('servicesTitle')}</label>
            <select id="h-service" className="select" value={service} onChange={(e) => setService(e.target.value)}>
              <option value="">{t('anyService')}</option>
              {SERVICES.map((sv) => (
                <option key={sv} value={sv}>{t(`sv_${sv}`)}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="h-treatment">{t('samplePriceFor')}</label>
            <select id="h-treatment" className="select" value={treatmentId} onChange={(e) => setTreatmentId(e.target.value)}>
              <option value="">{t('anyTreatment')}</option>
              {treatments.map((item) => (
                <option key={item.id} value={item.id}>{pick(item.name, item.name_hi)}</option>
              ))}
            </select>
          </div>
          <div className="field field-check">
            <label className="check-row" htmlFor="h-emergency">
              <input id="h-emergency" type="checkbox" checked={emergency} onChange={(e) => setEmergency(e.target.checked)} />
              <span>{t('emergencyOnly')}</span>
            </label>
            <Link to={`/emergency${city !== 'all' ? `?city=${city}` : ''}`} className="text-link emergency-link">
              {t('emergencyTitle')}
            </Link>
          </div>
        </div>
      </div>

      <ErrorNote message={error} />

      <div className="discover-grid">
        <div className="map-col">
          <MapView
            items={mapItems}
            emptyLabel={t('noHospitals')}
            failLabel={t('mapTilesFail')}
            noteLabel={t('mapNote')}
            height={city === 'all' ? 360 : 430}
          />
        </div>
        <div className="list-col">
          <div className="list-head">
            <strong>{items.length}</strong> {t('hospitalsCount')}
            {loading ? <Loading label={t('loading')} /> : null}
          </div>
          {!loading && !items.length ? <p className="empty-note">{t('noHospitals')}</p> : null}
          <div className="hospital-list">
            {items.map((item) => (
              <FacilityCardView key={item.id} item={item} t={t} lang={lang} pick={pick} treatmentLabel={treatmentLabel} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
