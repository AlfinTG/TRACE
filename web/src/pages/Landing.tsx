import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ThemeToggle } from '../components/Shell';
import { useI18n } from '../i18n';
import { useAuth } from '../state';

type CityKey = 'indore' | 'bengaluru' | 'mumbai' | 'delhi';
type WardKey = 'general' | 'sharing' | 'private';

type EstimateRow = {
  total: string;
  surgeon: string;
  implant: string;
  ward: string;
  physio: string;
};

const ESTIMATES: Record<CityKey, Record<WardKey, EstimateRow>> = {
  indore: {
    general: { total: '₹95,000 – ₹1,75,000', surgeon: '₹32,000 – ₹60,000', implant: '₹42,000 – ₹72,000', ward: '₹13,000 – ₹27,000', physio: '₹8,000 – ₹16,000' },
    sharing: { total: '₹1,20,000 – ₹2,40,000', surgeon: '₹42,000 – ₹82,000', implant: '₹46,000 – ₹88,000', ward: '₹22,000 – ₹48,000', physio: '₹10,000 – ₹22,000' },
    private: { total: '₹1,65,000 – ₹2,95,000', surgeon: '₹56,000 – ₹98,000', implant: '₹54,000 – ₹98,000', ward: '₹40,000 – ₹72,000', physio: '₹15,000 – ₹27,000' },
  },
  bengaluru: {
    general: { total: '₹1,35,000 – ₹2,05,000', surgeon: '₹48,000 – ₹72,000', implant: '₹52,000 – ₹82,000', ward: '₹23,000 – ₹33,000', physio: '₹12,000 – ₹18,000' },
    sharing: { total: '₹1,75,000 – ₹2,65,000', surgeon: '₹64,000 – ₹96,000', implant: '₹58,000 – ₹92,000', ward: '₹38,000 – ₹55,000', physio: '₹15,000 – ₹22,000' },
    private: { total: '₹2,25,000 – ₹3,35,000', surgeon: '₹82,000 – ₹1,18,000', implant: '₹66,000 – ₹1,04,000', ward: '₹58,000 – ₹85,000', physio: '₹19,000 – ₹28,000' },
  },
  mumbai: {
    general: { total: '₹1,50,000 – ₹2,25,000', surgeon: '₹54,000 – ₹80,000', implant: '₹56,000 – ₹86,000', ward: '₹26,000 – ₹39,000', physio: '₹14,000 – ₹20,000' },
    sharing: { total: '₹1,95,000 – ₹2,95,000', surgeon: '₹72,000 – ₹1,08,000', implant: '₹64,000 – ₹98,000', ward: '₹42,000 – ₹64,000', physio: '₹17,000 – ₹25,000' },
    private: { total: '₹2,55,000 – ₹3,75,000', surgeon: '₹92,000 – ₹1,32,000', implant: '₹72,000 – ₹1,12,000', ward: '₹68,000 – ₹99,000', physio: '₹23,000 – ₹32,000' },
  },
  delhi: {
    general: { total: '₹1,40,000 – ₹2,15,000', surgeon: '₹50,000 – ₹76,000', implant: '₹54,000 – ₹84,000', ward: '₹24,000 – ₹36,000', physio: '₹12,000 – ₹19,000' },
    sharing: { total: '₹1,85,000 – ₹2,80,000', surgeon: '₹68,000 – ₹1,02,000', implant: '₹60,000 – ₹94,000', ward: '₹40,000 – ₹60,000', physio: '₹17,000 – ₹24,000' },
    private: { total: '₹2,40,000 – ₹3,55,000', surgeon: '₹86,000 – ₹1,24,000', implant: '₹68,000 – ₹1,08,000', ward: '₹64,000 – ₹93,000', physio: '₹22,000 – ₹30,000' },
  },
};

const LANDING_COPY = {
  en: {
    tagline: 'Know the cost before you go.',
    nav_estimator: 'Cost Estimator',
    nav_hospitals: 'Hospital Comparison',
    nav_billcheck: 'Bill Check',
    sign_in: 'Sign in',
    open_app: 'Open TRACE',
    eyebrow: 'Treatment Rate And Cost Estimator',
    hero_headline: 'Healthcare costs should never be a surprise.',
    hero_body:
      'Understand treatment costs before visiting a hospital. Discover the right specialist, compare indicative hospital expenses and make informed healthcare decisions with TRACE.',
    cta_primary: 'Estimate treatment cost',
    procedure_label: 'Procedure',
    sample_procedure: 'Total Knee Replacement',
    sample_tag: 'Sample estimate',
    city_label: 'Location',
    room_label: 'Room category',
    ward_general: 'General',
    ward_sharing: 'Twin Sharing',
    ward_private: 'Private',
    estimated_range: 'Estimated treatment expense',
    line_surgeon: 'Surgeon and operation theatre charges',
    line_implant: 'Implant and consumables',
    line_ward: 'Hospital stay and nursing',
    line_physio: 'Physiotherapy and other associated expenses',
    synthetic_notice: 'Illustrative estimate based on synthetic sample data. Not a hospital quotation.',
    trust_headline: 'Understand the cost. Compare your options. Check your hospital bill.',
    trust_1: 'No hospital registration required to explore estimates.',
    trust_2: 'Indicative estimates based on reference rate schedules and sample data.',
    trust_3: 'Bill Check helps review hospital quotations.',
    cap_1_title: 'Symptom Guidance',
    cap_1_body:
      'Describe symptoms in English or Hindi to discover an appropriate specialist and receive relevant guidance. Emergency warning signs must always prioritize urgent medical care.',
    cap_2_title: 'Hospital Comparison',
    cap_2_body: 'Compare indicative treatment expenses across sample public, trust and private facilities.',
    cap_3_title: 'Bill Check',
    cap_3_body:
      'Review hospital quotations and identify line items that may need clarification against available reference benchmarks.',
    footer_privacy: 'Privacy',
    footer_terms: 'Terms',
    footer_disclaimer_link: 'Disclaimer',
    footer_disclaimer:
      'Disclaimer: TRACE provides indicative cost estimates based on reference rate schedules and synthetic sample data, and does not replace professional medical advice or official hospital quotations.',
  },
  hi: {
    tagline: 'जाने से पहले खर्च जानें।',
    nav_estimator: 'खर्च अनुमानक',
    nav_hospitals: 'अस्पताल तुलना',
    nav_billcheck: 'बिल जांच',
    sign_in: 'साइन इन',
    open_app: 'TRACE खोलें',
    eyebrow: 'उपचार दर और लागत अनुमानक',
    hero_headline: 'इलाज का खर्च कभी अचानक चौंकाने वाला नहीं होना चाहिए।',
    hero_body:
      'अस्पताल जाने से पहले इलाज का खर्च समझें। सही विशेषज्ञ खोजें, सांकेतिक अस्पताल खर्च की तुलना करें और TRACE के साथ सोच-समझकर निर्णय लें।',
    cta_primary: 'इलाज का खर्च जानें',
    procedure_label: 'प्रक्रिया',
    sample_procedure: 'टोटल नी रिप्लेसमेंट',
    sample_tag: 'नमूना अनुमान',
    city_label: 'स्थान',
    room_label: 'कमरे की श्रेणी',
    ward_general: 'जनरल',
    ward_sharing: 'ट्विन शेयरिंग',
    ward_private: 'प्राइवेट',
    estimated_range: 'अनुमानित उपचार खर्च',
    line_surgeon: 'सर्जन और ऑपरेशन थिएटर शुल्क',
    line_implant: 'इम्प्लांट और उपभोग्य सामग्री',
    line_ward: 'अस्पताल में ठहराव और नर्सिंग',
    line_physio: 'फिजियोथेरेपी और अन्य संबंधित खर्च',
    synthetic_notice: 'सिंथेटिक नमूना डेटा पर आधारित सांकेतिक अनुमान। यह अस्पताल का कोटेशन नहीं है।',
    trust_headline: 'खर्च समझें। विकल्पों की तुलना करें। अपने अस्पताल बिल की जांच करें।',
    trust_1: 'अनुमान देखने के लिए किसी अस्पताल पंजीकरण की आवश्यकता नहीं है।',
    trust_2: 'संदर्भ दर अनुसूचियों और नमूना डेटा पर आधारित सांकेतिक अनुमान।',
    trust_3: 'बिल जांच अस्पताल के कोटेशन की समीक्षा करने में मदद करती है।',
    cap_1_title: 'लक्षण मार्गदर्शन',
    cap_1_body:
      'सही विशेषज्ञ खोजने और प्रासंगिक मार्गदर्शन पाने के लिए अंग्रेजी या हिंदी में लक्षण बताएं। आपातकालीन चेतावनी संकेतों में हमेशा तुरंत चिकित्सा सहायता को प्राथमिकता दें।',
    cap_2_title: 'अस्पताल तुलना',
    cap_2_body: 'सरकारी, ट्रस्ट और निजी अस्पतालों के नमूना विकल्पों में सांकेतिक उपचार खर्च की तुलना करें।',
    cap_3_title: 'बिल जांच',
    cap_3_body:
      'अस्पताल के कोटेशन की समीक्षा करें और उपलब्ध संदर्भ मानकों के आधार पर स्पष्टीकरण योग्य मदों की पहचान करें।',
    footer_privacy: 'गोपनीयता',
    footer_terms: 'नियम',
    footer_disclaimer_link: 'अस्वीकरण',
    footer_disclaimer:
      'अस्वीकरण: TRACE संदर्भ दर अनुसूचियों और सिंथेटिक नमूना डेटा पर आधारित सांकेतिक खर्च अनुमान प्रदान करता है, और यह पेशेवर चिकित्सा सलाह या आधिकारिक अस्पताल कोटेशन का विकल्प नहीं है।',
  },
} as const;

export default function Landing() {
  const { lang, setLang } = useI18n();
  const { user } = useAuth();
  const [city, setCity] = useState<CityKey>('indore');
  const [ward, setWard] = useState<WardKey>('sharing');

  const copy = LANDING_COPY[lang];
  const estimate = ESTIMATES[city][ward];

  return (
    <div className="landing-page">
      <header className="landing-header">
        <div className="landing-container landing-header-inner">
          <Link to="/" className="landing-brand">
            <span className="landing-wordmark">TRACE</span>
            <span className="landing-tagline">{copy.tagline}</span>
          </Link>

          <nav aria-label="Primary" className="landing-nav">
            <Link to="/estimator" className="landing-nav-link">
              {copy.nav_estimator}
            </Link>
            <Link to="/compare" className="landing-nav-link">
              {copy.nav_hospitals}
            </Link>
            <Link to="/bill-check" className="landing-nav-link">
              {copy.nav_billcheck}
            </Link>
          </nav>

          <div className="landing-actions">
            <div role="group" aria-label="Language" className="landing-lang">
              <button
                type="button"
                aria-pressed={lang === 'en'}
                className={lang === 'en' ? 'is-active' : ''}
                onClick={() => setLang('en')}
              >
                English
              </button>
              <button
                type="button"
                aria-pressed={lang === 'hi'}
                className={lang === 'hi' ? 'is-active' : ''}
                onClick={() => setLang('hi')}
              >
                हिन्दी
              </button>
            </div>

            <ThemeToggle />

            <Link to={user ? '/assistant' : '/login'} className="landing-btn-secondary">
              {user ? copy.open_app : copy.sign_in}
            </Link>
          </div>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-container landing-hero">
          <div className="landing-hero-grid">
            <div className="landing-hero-copy">
              <p className="landing-eyebrow">{copy.eyebrow}</p>
              <h1 className="landing-h1">{copy.hero_headline}</h1>
              <p className="landing-lead">{copy.hero_body}</p>
              <div className="landing-cta-wrap">
                <Link to="/estimator" className="landing-btn-primary">
                  {copy.cta_primary}
                </Link>
              </div>
            </div>

            <div id="estimator" className="landing-hero-card-col">
              <article aria-label="Medical cost estimator preview" className="landing-estimator-card">
                <header className="landing-card-head">
                  <div>
                    <span className="landing-card-kicker">{copy.procedure_label}</span>
                    <h2 className="landing-card-title">{copy.sample_procedure}</h2>
                  </div>
                  <span className="landing-card-kicker">{copy.sample_tag}</span>
                </header>

                <div className="landing-card-controls">
                  <div className="landing-control-group">
                    <label htmlFor="landing-city-select" className="landing-control-label">
                      {copy.city_label}
                    </label>
                    <select
                      id="landing-city-select"
                      className="landing-select"
                      value={city}
                      onChange={(e) => setCity(e.target.value as CityKey)}
                    >
                      <option value="indore">Indore</option>
                      <option value="bengaluru">Bengaluru</option>
                      <option value="mumbai">Mumbai</option>
                      <option value="delhi">Delhi NCR</option>
                    </select>
                  </div>

                  <div className="landing-control-group">
                    <span className="landing-control-label">{copy.room_label}</span>
                    <div role="group" aria-label={copy.room_label} className="landing-ward-group">
                      <button
                        type="button"
                        aria-pressed={ward === 'general'}
                        className={`landing-ward-btn ${ward === 'general' ? 'is-active' : ''}`}
                        onClick={() => setWard('general')}
                      >
                        {copy.ward_general}
                      </button>
                      <button
                        type="button"
                        aria-pressed={ward === 'sharing'}
                        className={`landing-ward-btn ${ward === 'sharing' ? 'is-active' : ''}`}
                        onClick={() => setWard('sharing')}
                      >
                        {copy.ward_sharing}
                      </button>
                      <button
                        type="button"
                        aria-pressed={ward === 'private'}
                        className={`landing-ward-btn ${ward === 'private' ? 'is-active' : ''}`}
                        onClick={() => setWard('private')}
                      >
                        {copy.ward_private}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="landing-card-total">
                  <span className="landing-card-kicker">{copy.estimated_range}</span>
                  <p className="landing-total-value">{estimate.total}</p>
                </div>

                <div className="landing-card-breakdown">
                  <div className="landing-break-row">
                    <span>{copy.line_surgeon}</span>
                    <strong>{estimate.surgeon}</strong>
                  </div>
                  <div className="landing-break-row">
                    <span>{copy.line_implant}</span>
                    <strong>{estimate.implant}</strong>
                  </div>
                  <div className="landing-break-row">
                    <span>{copy.line_ward}</span>
                    <strong>{estimate.ward}</strong>
                  </div>
                  <div className="landing-break-row">
                    <span>{copy.line_physio}</span>
                    <strong>{estimate.physio}</strong>
                  </div>
                </div>

                <footer className="landing-card-foot">
                  <p>{copy.synthetic_notice}</p>
                </footer>
              </article>
            </div>
          </div>
        </section>

        <section className="landing-section-band">
          <div className="landing-container landing-trust-grid">
            <div className="landing-trust-head">
              <h2 className="landing-h2">{copy.trust_headline}</h2>
            </div>
            <ul className="landing-trust-list">
              <li>
                <p>{copy.trust_1}</p>
              </li>
              <li>
                <p>{copy.trust_2}</p>
              </li>
              <li>
                <p>{copy.trust_3}</p>
              </li>
            </ul>
          </div>
        </section>

        <section id="capabilities" className="landing-section-band">
          <div className="landing-container landing-cap-grid">
            <div className="landing-cap-col">
              <h2 className="landing-h3">{copy.cap_1_title}</h2>
              <p>{copy.cap_1_body}</p>
            </div>
            <div className="landing-cap-col">
              <h2 className="landing-h3">{copy.cap_2_title}</h2>
              <p>{copy.cap_2_body}</p>
            </div>
            <div className="landing-cap-col">
              <h2 className="landing-h3">{copy.cap_3_title}</h2>
              <p>{copy.cap_3_body}</p>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container landing-footer-inner">
          <div className="landing-footer-top">
            <div className="landing-footer-brand">
              <span className="landing-wordmark">TRACE</span>
              <span>{copy.eyebrow}</span>
              <span>{copy.tagline}</span>
            </div>
            <nav aria-label="Footer" className="landing-footer-links">
              <Link to="/sources">{copy.footer_privacy}</Link>
              <Link to="/model-card">{copy.footer_terms}</Link>
              <a href="#disclaimer">{copy.footer_disclaimer_link}</a>
            </nav>
          </div>
          <p id="disclaimer" className="landing-footer-disclaimer">
            {copy.footer_disclaimer}
          </p>
        </div>
      </footer>
    </div>
  );
}
