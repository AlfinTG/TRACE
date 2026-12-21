import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import MapView from '../components/MapView';
import { PageHead } from '../components/Shell';
import { ErrorNote, Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, queryString } from '../lib/api';
import { formatINR } from '../lib/logic';
import { useHealthcareContext } from '../state';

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

export function FacilityCardView({
  item,
  t,
  lang,
  pick,
  treatmentLabel,
  detailQuery,
  selected,
  onSelect,
}: {
  item: FacilityCard;
  t: (k: string) => string;
  lang: string;
  pick: (a?: string | null, b?: string | null) => string;
  treatmentLabel?: string;
  detailQuery?: string;
  selected?: boolean;
  onSelect?: (id: number) => void;
}) {
  return (
    <article
      className="hospital-card"
      style={selected ? { borderColor: 'var(--lime)', boxShadow: '0 0 0 1px var(--lime)' } : undefined}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a, button')) return;
        onSelect?.(item.id);
      }}
    >
      <div className="hospital-top">
        <div>
          <h3 className="hospital-name">
            <Link to={`/hospitals/${item.id}${detailQuery || ''}`}>{item.name}</Link>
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
        <Link to={`/hospitals/${item.id}${detailQuery || ''}`} className="btn btn-ghost btn-small">
          {t('openDetails')}
        </Link>
      </div>
    </article>
  );
}

export default function Hospitals() {
  const { t, lang, pick } = useI18n();
  const { healthcareContext, updateHealthcareContext } = useHealthcareContext();
  const [params, setParams] = useSearchParams();
  const rawCity = (params.get('city') || healthcareContext.city || '').toLowerCase();
  const initialCity = rawCity === 'bhopal' ? 'Bhopal' : 'Indore';
  const initialBand = params.get('band') || (params.get('hospital_type') === 'government' ? 'budget' : '');
  const [city, setCity] = useState<string>(initialCity);
  const [specialty, setSpecialty] = useState(params.get('specialty') || healthcareContext.specialty || '');
  const [area, setArea] = useState(initialCity === 'Bhopal' ? 'bhopal-mp-nagar' : 'indore-vijay-nagar');
  const [maxDistance, setMaxDistance] = useState('');
  const [band, setBand] = useState(initialBand);
  const [service, setService] = useState('');
  const [emergency, setEmergency] = useState(false);
  const [treatmentId, setTreatmentId] = useState(params.get('treatment') || healthcareContext.treatment || '');
  const [areas, setAreas] = useState<Area[]>([]);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [items, setItems] = useState<FacilityCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [userFiltered, setUserFiltered] = useState(() => Boolean(params.get('specialty') || params.get('city')));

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
    const fromCityRaw = (params.get('city') || '').toLowerCase();
    const fromCity = fromCityRaw === 'bhopal' ? 'Bhopal' : fromCityRaw === 'indore' ? 'Indore' : null;
    if (fromCity && fromCity !== city) {
      setCity(fromCity);
      setArea(fromCity === 'Bhopal' ? 'bhopal-mp-nagar' : 'indore-vijay-nagar');
    }
    const fromTreatment = params.get('treatment');
    if (fromTreatment && fromTreatment !== treatmentId) setTreatmentId(fromTreatment);
    const fromBand = params.get('band') || (params.get('hospital_type') === 'government' ? 'budget' : '');
    if (fromBand && fromBand !== band) setBand(fromBand);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const cityAreas = useMemo(() => areas.filter((a) => city === 'all' || a.city === city), [areas, city]);

  const hasActiveFilters = Boolean(specialty || maxDistance || band || service || emergency || treatmentId);
  const shouldShowResults = userFiltered || hasActiveFilters;

  useEffect(() => {
    if (!shouldShowResults) {
      setItems([]);
      setLoading(false);
      setError(null);
      return;
    }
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
  }, [shouldShowResults, city, specialty, area, maxDistance, band, service, emergency, treatmentId, retryTick]);

  function clearFilters() {
    setSpecialty('');
    setMaxDistance('');
    setBand('');
    setService('');
    setEmergency(false);
    setTreatmentId('');
    setSelectedId(null);
    setUserFiltered(false);
    if (params.has('specialty') || params.has('city')) {
      const url = new URLSearchParams(params);
      url.delete('specialty');
      url.delete('city');
      setParams(url, { replace: true });
    }
  }

  function changeCity(next: string) {
    setUserFiltered(true);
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
            <select id="h-area" className="select" value={area} onChange={(e) => { setUserFiltered(true); setArea(e.target.value); }} disabled={city === 'all'}>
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
            {hasActiveFilters ? (
              <button type="button" className="btn btn-ghost btn-small" onClick={clearFilters}>
                Clear filters
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {error ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <ErrorNote message={error} />
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setRetryTick((n) => n + 1)}>
            Retry
          </button>
        </div>
      ) : null}

      <div className="discover-grid">
        <div className="map-col">
          <MapView
            items={mapItems}
            emptyLabel={shouldShowResults ? t('noHospitals') : 'Select a filter above to view matching facilities.'}
            failLabel={t('mapTilesFail')}
            noteLabel={t('mapNote')}
            height={city === 'all' ? 360 : 430}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
        </div>
        <div className="list-col">
          <div className="list-head">
            <strong>{items.length}</strong> {t('hospitalsCount')}
            {loading ? <Loading label={t('loading')} /> : null}
          </div>
          {!shouldShowResults ? (
            <p className="empty-note">Select a filter above to view matching facilities.</p>
          ) : !loading && !items.length ? (
            <div className="empty-note">
              <span>{t('noHospitals')}</span>
              {hasActiveFilters ? (
                <button type="button" className="btn btn-ghost btn-small" style={{ marginLeft: 12 }} onClick={clearFilters}>
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="hospital-list">
            {items.map((item) => {
              const dq = queryString({
                city: item.city,
                specialty,
                treatment: treatmentId,
              });
              return (
                <FacilityCardView
                  key={item.id}
                  item={item}
                  t={t}
                  lang={lang}
                  pick={pick}
                  treatmentLabel={treatmentLabel}
                  detailQuery={dq}
                  selected={selectedId === item.id}
                  onSelect={(hid) => {
                    setSelectedId(hid);
                    updateHealthcareContext({
                      selected_hospital_id: hid,
                      selected_hospital_name: item.name,
                      city: item.city,
                      ...(specialty ? { specialty } : {}),
                      ...(treatmentId ? { treatment: treatmentId } : {}),
                      workflow_stage: 'hospital_selected',
                    });
                  }}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
