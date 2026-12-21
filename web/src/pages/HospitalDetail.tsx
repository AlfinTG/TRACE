import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import MapView from '../components/MapView';
import { ErrorNote, Loading } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { formatINR } from '../lib/logic';
import { useAuth, useHealthcareContext } from '../state';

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
  const { user } = useAuth();
  const { healthcareContext, updateHealthcareContext } = useHealthcareContext();
  const navigate = useNavigate();
  const { id } = useParams();
  const [params] = useSearchParams();
  const activeSpecialty = params.get('specialty') || healthcareContext.specialty || '';
  const activeTreatment = params.get('treatment') || healthcareContext.treatment || '';
  const activeCondition = healthcareContext.condition || '';
  const [facility, setFacility] = useState<Facility | null>(null);
  const [saved, setSaved] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<{ facility: Facility }>(`/hospitals/${id}`)
      .then((data) => {
        if (!alive) return;
        setFacility(data.facility);
        updateHealthcareContext({
          selected_hospital_id: data.facility.id,
          selected_hospital_name: data.facility.name,
          city: data.facility.city,
          ...(params.get('specialty') ? { specialty: params.get('specialty') || '' } : {}),
          ...(params.get('treatment') ? { treatment: params.get('treatment') || '' } : {}),
          workflow_stage: 'hospital_detail',
          provenance: { selected_hospital_name: 'system_retrieved' },
        });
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

  useEffect(() => {
    if (!user || !id) {
      setSaved(false);
      return;
    }
    api<{ facility_ids: number[] }>('/shortlist')
      .then((d) => setSaved(d.facility_ids.includes(Number(id))))
      .catch(() => undefined);
  }, [user, id]);

  async function toggleSave() {
    if (!facility) return;
    if (!user) {
      navigate(`/login?next=/hospitals/${facility.id}`);
      return;
    }
    setSaveBusy(true);
    try {
      if (saved) {
        await api(`/shortlist/${facility.id}`, { method: 'DELETE' });
        setSaved(false);
      } else {
        await api('/shortlist', { method: 'POST', body: { facility_id: facility.id } });
        setSaved(true);
      }
    } finally {
      setSaveBusy(false);
    }
  }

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
        {(activeSpecialty || activeTreatment) && (
          <p className="hint" style={{ fontWeight: 600, color: 'var(--ink)' }}>
            Continuing context: {[activeSpecialty && t(`sp_${activeSpecialty}`), activeTreatment && activeTreatment.replace(/_/g, ' '), facility.city].filter(Boolean).join(' • ')}
          </p>
        )}
        <div className="facility-actions">
          {facility.emergency ? (
            <a href="tel:108" className="btn btn-primary btn-small">
              {t('call108Short')}
            </a>
          ) : null}
          <Link
            to={`/estimator?city=${encodeURIComponent(facility.city.toLowerCase())}&hospital_type=${encodeURIComponent(facility.type)}&hospital_id=${facility.id}${activeSpecialty ? `&specialty=${encodeURIComponent(activeSpecialty)}` : ''}${activeTreatment ? `&treatment=${encodeURIComponent(activeTreatment)}` : ''}`}
            className="btn btn-ghost btn-small"
          >
            {t('estimateCost')}
          </Link>
          <Link
            to={`/compare?city=${encodeURIComponent(facility.city.toLowerCase())}&hospital_id=${facility.id}${activeSpecialty ? `&specialty=${encodeURIComponent(activeSpecialty)}` : ''}${activeTreatment ? `&treatment=${encodeURIComponent(activeTreatment)}` : ''}`}
            className="btn btn-ghost btn-small"
          >
            {t('navCompare')}
          </Link>
          <Link
            to={`/journeys?hospital_id=${facility.id}&city=${encodeURIComponent(facility.city)}${activeSpecialty ? `&specialty=${encodeURIComponent(activeSpecialty)}` : ''}${activeTreatment ? `&treatment=${encodeURIComponent(activeTreatment)}` : ''}&title=${encodeURIComponent(`${activeTreatment ? activeTreatment.replace(/_/g, ' ') : (activeSpecialty || activeCondition || 'Treatment')} care at ${facility.name}`)}`}
            className="btn btn-ghost btn-small"
          >
            {lang === 'hi' ? 'उपचार यात्रा शुरू करें' : 'Start Treatment Journey'}
          </Link>
          <button type="button" className={`btn btn-small ${saved ? 'btn-primary' : 'btn-ghost'}`} onClick={toggleSave} disabled={saveBusy}>
            {saved ? (lang === 'hi' ? 'सहेजा गया' : 'Saved') : (lang === 'hi' ? 'अस्पताल सहेजें' : 'Save hospital')}
          </button>
        </div>
      </header>

      <div className="facility-grid">
        <div className="facility-main">
          <section className="fact-section">
            <h2 className="section-h">{t('addressLabel')}</h2>
            <p>{facility.address}</p>
            <p className="facility-emergency">{facility.emergency ? t('emergencyYes') : t('emergencyNo')}</p>
            <p>{facility.description}</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
              <a
                className="btn btn-primary btn-small"
                href={`https://www.google.com/maps/search/?api=1&query=${facility.lat},${facility.lon}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {lang === 'hi' ? 'दिशा-निर्देश खोलें' : 'Open directions'}
              </a>
            </div>
            <p className="hint" style={{ marginTop: 8 }}>
              {lang === 'hi'
                ? 'नोट: संचालन समय, बीमा और बेड उपलब्धता संबंधित अस्पताल से सीधे सत्यापित करें — बिना सत्यापन वाला सैंपल डेटा।'
                : 'Note: Verify operating hours, insurance acceptance, and bed availability directly with the facility (sample/unverified directory info).'}
            </p>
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
            {facility.prices.length >= 2 ? (
              <p className="hint" style={{ marginBottom: 8 }}>
                {lang === 'hi' ? 'सबसे किफ़ायती उपलब्ध विकल्प: ' : 'Comparatively affordable options: '}
                {[...facility.prices]
                  .sort((a, b) => a.price - b.price)
                  .slice(0, 2)
                  .map((p) => `${pick(p.treatment_name, p.treatment_name_hi)} (${formatINR(p.price)})`)
                  .join(' · ')}
              </p>
            ) : null}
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
