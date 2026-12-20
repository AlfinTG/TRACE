import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import MapView from '../components/MapView';
import { ErrorNote, Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { formatINR } from '../lib/logic';

type Doctor = { role: string; specialty: string; availability: string; fee: number };
type Price = { id: number; treatment_id: string; treatment_name: string; treatment_name_hi: string; price: number; basis: string };
type Facility = {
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
  doctors: Doctor[];
  prices: Price[];
};

export default function HospitalDetail() {
  const { t, lang, pick } = useI18n();
  const { id } = useParams();
  const [facility, setFacility] = useState<Facility | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<{ facility: Facility }>(`/hospitals/${id}`)
      .then((data) => {
        if (!alive) return;
        setFacility(data.facility);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err instanceof ApiError && err.status === 404 ? 'Hospital not found.' : 'Something went wrong. Please try again.');
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id]);

  if (loading) return <div className="page"><Loading label={t('loading')} /></div>;
  if (!facility) return <div className="page"><ErrorNote message={error || t('error')} /><Link to="/hospitals" className="text-link">{t('backToHospitals')}</Link></div>;

  return (
    <div className="page facility-page">
      <Link to="/hospitals" className="text-link back-link">
        {t('backToHospitals')}
      </Link>
      <header className="facility-head">
        <h1 className="page-title">{facility.name}</h1>
        <p className="page-sub">
          {t(`facKind_${facility.kind}`)}, {t(`type_${facility.type}`)}, {t(`band_${facility.price_band}`)}, {facility.area}, {facility.city === 'Indore' ? (lang === 'hi' ? 'इंदौर' : 'Indore') : lang === 'hi' ? 'भोपाल' : 'Bhopal'}
        </p>
        <p className="hint">{t('sampleListingNote')}</p>
        <div className="facility-actions">
          {facility.emergency ? (
            <a href="tel:108" className="btn btn-primary btn-small">
              {t('call108Short')}
            </a>
          ) : null}
          <Link to={`/estimator?city=${facility.city.toLowerCase()}&hospital_type=${facility.type}`} className="btn btn-ghost btn-small">
            {t('estimateCost')}
          </Link>
          <Link to={`/compare?treatment=knee_replacement&city=${facility.city.toLowerCase()}`} className="btn btn-ghost btn-small">
            {t('navCompare')}
          </Link>
        </div>
      </header>

      <div className="facility-grid">
        <div className="facility-main">
          <section className="fact-section">
            <h2 className="section-h">{t('addressLabel')}</h2>
            <p>{facility.address}</p>
            <p className="facility-emergency">{facility.emergency ? t('emergencyYes') : t('emergencyNo')}</p>
            <p>{facility.description}</p>
          </section>

          <section className="fact-section">
            <h2 className="section-h">{t('specialtiesTitle')}</h2>
            <div className="chip-row">
              {facility.specialties.map((sp) => (
                <span className="tag" key={sp}>{t(`sp_${sp}`)}</span>
              ))}
            </div>
          </section>

          <section className="fact-section">
            <h2 className="section-h">{t('servicesTitle')}</h2>
            <div className="chip-row">
              {facility.services.map((sv) => (
                <span className="tag" key={sv}>{t(`sv_${sv}`)}</span>
              ))}
            </div>
          </section>

          <section className="fact-section">
            <h2 className="section-h">{t('doctorsTitle')}</h2>
            <p className="hint">{t('doctorNote')}</p>
            <ul className="doctor-list">
              {facility.doctors.map((doc, index) => (
                <li key={index} className="doctor-row">
                  <div>
                    <strong>{doc.role}</strong>
                    <p>{t(`sp_${doc.specialty}`)}</p>
                  </div>
                  <div className="doctor-meta">
                    <span>{t('availability')}: {doc.availability}</span>
                    <span>{t('doctorFee')}: {formatINR(doc.fee)}</span>
                  </div>
                </li>
              ))}
              {!facility.doctors.length ? <li className="empty-note">{t('noneYet')}</li> : null}
            </ul>
          </section>

          <section className="fact-section">
            <h2 className="section-h">{t('samplePricesTitle')}</h2>
            <p className="hint">{t('priceNote')}</p>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">{t('treatment')}</th>
                    <th scope="col">{t('sampleData')}</th>
                  </tr>
                </thead>
                <tbody>
                  {facility.prices.map((price) => (
                    <tr key={price.id}>
                      <td>{pick(price.treatment_name, price.treatment_name_hi)}</td>
                      <td className="num">{formatINR(price.price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <aside className="facility-side">
          <MapView
            items={[{ id: facility.id, name: facility.name, lat: facility.lat, lon: facility.lon, emergency: facility.emergency, city: facility.city }]}
            emptyLabel={t('noHospitals')}
            failLabel={t('mapTilesFail')}
            noteLabel={t('mapNote')}
            height={300}
          />
        </aside>
      </div>
    </div>
  );
}
