import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LangToggle } from '../components/Shell';
import { api } from '../lib/api';
import { useI18n } from '../i18n';
import { useAuth } from '../state';

type Estimate = {
  low: number;
  mid: number;
  high: number;
  treatment_name: string;
  city: string;
};

const fmt = (n: number) => '₹' + n.toLocaleString('en-IN');

export default function Landing() {
  const { pick } = useI18n();
  const { user } = useAuth();
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api<Estimate>('/estimate', {
      method: 'POST',
      body: {
        treatment_id: 'knee_replacement',
        city: 'indore',
        hospital_type: 'private',
        room_class: 'semi_private',
      },
    })
      .then((data) => {
        if (!cancelled) setEstimate(data);
      })
      .catch(() => {
        if (!cancelled) setEstimate(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="landing">
      <header className="landing-header">
        <Link to="/" className="landing-brand" aria-label="TRACE home">
          <span className="landing-brand-mark" aria-hidden="true">
            T
          </span>
          <span className="landing-brand-text">
            <strong>trace</strong>
            <small>{pick('Know the cost before you go.', 'जानें खर्च, फिर जाएँ।')}</small>
          </span>
        </Link>
        <div className="landing-header-actions">
          <LangToggle />
          {user ? (
            <Link to="/profile" className="landing-signin">
              {user.name || pick('Account', 'खाता')}
            </Link>
          ) : (
            <Link to="/login" className="landing-signin">
              {pick('Sign in', 'साइन इन')}
            </Link>
          )}
          <Link to="/estimator" className="btn btn-primary btn-small">
            {pick('Estimate my cost', 'मेरा खर्च जानें')}
          </Link>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <h1 className="landing-headline">
            {pick('Know the price before the surgery.', 'ऑपरेशन से पहले कीमत जानें।')}
          </h1>
          <p className="landing-proof">
            {pick(
              '315 real price rows across 21 hospitals in Indore and Bhopal.',
              'इंदौर और भोपाल के 21 अस्पतालों के 315 असली दाम।'
            )}
          </p>
          <div className="landing-actions">
            <Link to="/estimator" className="btn btn-primary">
              {pick('Estimate my cost', 'मेरा खर्च जानें')}
            </Link>
            <Link to="/sources" className="landing-secondary">
              {pick('See how it works', 'देखें कैसे काम करता है')}
            </Link>
          </div>
        </section>

        <section className="landing-preview" aria-label={pick('Live estimate preview', 'लाइव अनुमान')}>
          <div className="landing-preview-card">
            <p className="landing-preview-label">
              {pick('Sample estimate', 'नमूना अनुमान')}
            </p>
            <h2 className="landing-preview-title">
              {estimate?.treatment_name ?? pick('Knee replacement', 'घुटना बदलना')}
            </h2>
            <p className="landing-preview-sub">
              {estimate?.city ?? 'Indore'} · {pick('private hospital', 'प्राइवेट अस्पताल')} · {pick('semi-private room', 'सेमी-प्राइवेट कमरा')}
            </p>
            {loading ? (
              <p className="landing-preview-loading">{pick('Loading…', 'लोड हो रहा है…')}</p>
            ) : estimate ? (
              <div className="landing-band">
                <div className="landing-band-row">
                  <span>{pick('Low', 'कम')}</span>
                  <strong>{fmt(estimate.low)}</strong>
                </div>
                <div className="landing-band-row landing-band-mid">
                  <span>{pick('Mid', 'मध्य')}</span>
                  <strong>{fmt(estimate.mid)}</strong>
                </div>
                <div className="landing-band-row">
                  <span>{pick('High', 'ज़्यादा')}</span>
                  <strong>{fmt(estimate.high)}</strong>
                </div>
              </div>
            ) : (
              <p className="landing-preview-loading">{pick('Could not load preview.', 'प्रीव्यू लोड नहीं हुआ।')}</p>
            )}
            <p className="landing-preview-note">
              {pick(
                'Indicative synthetic sample estimate. Not a hospital quote.',
                'संकेतात्मक नमूना अनुमान। अस्पताल का कोटेशन नहीं।'
              )}
            </p>
          </div>
        </section>

        <section className="landing-includes">
          <h2>{pick('What the number covers', 'यह रकम क्या शामिल करती है')}</h2>
          <p>
            {pick(
              'Hospital charges, doctor fees, diagnostics, medicines and consumables for the chosen treatment, city, hospital type and room class.',
              'चुने गए उपचार, शहर, अस्पताल के प्रकार और कमरे के लिए अस्पताल शुल्क, डॉक्टर फीस, जांच, दवाइयाँ और उपभोग्य।'
            )}
          </p>
          <p>
            {pick(
              'It does not include travel, food, time off work, or anything your insurer negotiates. It is not a quote.',
              'इसमें यात्रा, खाना, काम छोड़ना, या बीमा द्वारा तय रकम शामिल नहीं है। यह कोटेशन नहीं है।'
            )}
          </p>
        </section>

        <section className="landing-privacy">
          <h2>{pick('Privacy and disclaimer', 'गोपनीयता और अस्वीकरण')}</h2>
          <p>
            {pick(
              'Prices are synthetic sample data anchored to public Indian rate lists. Estimates are indicative, not hospital quotes or bills. We do not store your medical records. This is not medical advice.',
              'दाम सार्वजनिक भारतीय दर सूचियों पर आधारित नमूना डेटा हैं। अनुमान संकेतात्मक हैं, अस्पताल का कोटेशन या बिल नहीं। हम आपके मेडिकल रिकॉर्ड नहीं रखते। यह चिकित्सा सलाह नहीं है।'
            )}
          </p>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-links">
          <Link to="/sources">{pick('Terms', 'शर्तें')}</Link>
          <Link to="/sources">{pick('Privacy', 'गोपनीयता')}</Link>
          <Link to="/model-card">{pick('Model card', 'मॉडल कार्ड')}</Link>
          <Link to="/sources">{pick('Accessibility', 'सुलभता')}</Link>
        </div>
        <p className="landing-footer-note">TRACE · Indore, Bhopal</p>
      </footer>
    </div>
  );
}