import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ThemeToggle, TraceLogo } from '../components/Shell';
import { api, ApiError } from '../lib/api';
import { useI18n } from '../i18n';
import { useAuth, type User } from '../state';
import './Landing.css';

const HERO_IMAGE = '/images/hero-doctor.jpg';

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
    open_app: 'Open Assistant',
    eyebrow: 'Treatment Rate And Cost Estimator',
    hero_headline: 'Healthcare costs should never be a surprise.',
    hero_body:
      'Understand treatment costs before visiting a hospital. Discover the right specialist, compare indicative hospital expenses and make informed healthcare decisions with TRACE.',
    cta_primary: 'Estimate treatment cost',
    h1_prefix: 'Your care',
    h1_word: 'plans',
    hero_sub: 'Healthcare decisions, made simpler.',
    hero_lead: 'Sign in to create, manage and keep track of your personalized healthcare plans.',
    trust_line: 'Your healthcare journey, organized in one place.',
    step_1_title: 'Find the right specialist.',
    step_1_desc: 'Match with verified, in-network doctors tailored to your diagnosis.',
    step_2_title: 'Understand treatment costs.',
    step_2_desc: 'Review clear out-of-pocket estimates and coverage before you book.',
    step_3_title: 'Organize your care journey.',
    step_3_desc: 'Keep referrals, appointments, and follow-ups in one calm timeline.',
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
    modal_title: 'Sign in to TRACE',
    modal_sub: 'Access your personalized care plans and coverage details.',
    close_dialog: 'Close sign in dialog',
    email_label: 'Email address',
    password_label: 'Password',
    email_placeholder: 'name@example.com',
    password_placeholder: 'Enter your password',
    continue_btn: 'Continue',
    signing_in: 'Signing in...',
    demo_sign_in: 'Use demo patient account',
    create_account: 'Create account',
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
    h1_prefix: 'आपकी',
    h1_word: 'इलाज योजनाएँ',
    hero_sub: 'स्वास्थ्य निर्णय, और आसान।',
    hero_lead: 'अपनी व्यक्तिगत स्वास्थ्य योजनाएँ बनाने, संभालने और ट्रैक करने के लिए साइन इन करें।',
    trust_line: 'आपकी स्वास्थ्य यात्रा, एक ही जगह व्यवस्थित।',
    step_1_title: 'सही विशेषज्ञ खोजें।',
    step_1_desc: 'आपके निदान के अनुसार सत्यापित, इन-नेटवर्क डॉक्टरों से मिलान।',
    step_2_title: 'इलाज का खर्च समझें।',
    step_2_desc: 'बुक करने से पहले स्पष्ट अनुमानित खर्च और कवरेज देखें।',
    step_3_title: 'अपनी देखभाल यात्रा व्यवस्थित करें।',
    step_3_desc: 'रेफरल, अपॉइंटमेंट और फॉलो-अप एक शांत समयरेखा में रखें।',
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
    modal_title: 'TRACE में साइन इन करें',
    modal_sub: 'अपनी व्यक्तिगत देखभाल योजनाएँ और कवरेज विवरण देखें।',
    close_dialog: 'साइन इन डायलॉग बंद करें',
    email_label: 'ईमेल पता',
    password_label: 'पासवर्ड',
    email_placeholder: 'name@example.com',
    password_placeholder: 'अपना पासवर्ड दर्ज करें',
    continue_btn: 'आगे बढ़ें',
    signing_in: 'साइन इन हो रहा है...',
    demo_sign_in: 'डेमो मरीज़ खाता उपयोग करें',
    create_account: 'खाता बनाएं',
    footer_privacy: 'गोपनीयता',
    footer_terms: 'नियम',
    footer_disclaimer_link: 'अस्वीकरण',
    footer_disclaimer:
      'अस्वीकरण: TRACE संदर्भ दर अनुसूचियों और सिंथेटिक नमूना डेटा पर आधारित सांकेतिक खर्च अनुमान प्रदान करता है, और यह पेशेवर चिकित्सा सलाह या आधिकारिक अस्पताल कोटेशन का विकल्प नहीं है।',
  },
} as const;

export default function Landing() {
  const { lang, setLang } = useI18n();
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const [modalOpen, setModalOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [city, setCity] = useState<CityKey>('indore');
  const [ward, setWard] = useState<WardKey>('sharing');
  const emailRef = useRef<HTMLInputElement>(null);
  const openBtnRef = useRef<HTMLButtonElement>(null);

  const copy = LANDING_COPY[lang];
  const estimate = ESTIMATES[city][ward];

  useEffect(() => {
    if (!modalOpen) return;
    document.body.style.overflow = 'hidden';
    emailRef.current?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setModalOpen(false);
        openBtnRef.current?.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [modalOpen]);

  function closeModal() {
    setModalOpen(false);
    setError(null);
    openBtnRef.current?.focus();
  }

  async function handleSignIn(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ user: User }>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setUser(data.user);
      setModalOpen(false);
      navigate(data.user.role === 'admin' ? '/admin' : '/assistant');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign in failed. Please check your credentials.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoSignIn() {
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ user: User }>('/auth/login', {
        method: 'POST',
        body: { email: 'patient@trace.demo', password: 'TracePatient#2026' },
      });
      setUser(data.user);
      setModalOpen(false);
      navigate('/assistant');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Demo sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lp-root">
      <div className="lp-page-bg" aria-hidden="true" />
      <div className="lp-page-grid" aria-hidden="true" />

      <div id="top" className="lp-shell">
        <header className="lp-header">
          <a href="#top" className="lp-brand" aria-label="TRACE home">
            <TraceLogo size={32} />
            <span className="lp-brand-name">TRACE</span>
            <span className="lp-brand-tagline">{copy.tagline}</span>
          </a>

          <div className="lp-header-actions">
            <nav aria-label="Primary" className="lp-header-nav">
              <Link to="/estimator" className="lp-nav-link">
                {copy.nav_estimator}
              </Link>
              <Link to="/compare" className="lp-nav-link">
                {copy.nav_hospitals}
              </Link>
              <Link to="/bill-check" className="lp-nav-link">
                {copy.nav_billcheck}
              </Link>
            </nav>

            <div role="group" aria-label="Language" className="lp-lang">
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
          </div>
        </header>

        <main className="lp-main">
          <div className="lp-grid">
            <section className="lp-left">
              <div className="lp-titles">
                <p className="lp-eyebrow">{copy.eyebrow}</p>
                <h1 className="lp-h1 lp-rise lp-rise-1">
                  {copy.h1_prefix}{' '}
                  <span className="lp-underline-word">
                    {copy.h1_word}
                    <span className="lp-underline-bar" aria-hidden="true" />
                  </span>
                  .
                </h1>
                <h2 className="lp-h2 lp-rise lp-rise-2">{copy.hero_sub}</h2>
              </div>

              <p className="lp-lead lp-rise lp-rise-3">{copy.hero_lead}</p>

              <div className="lp-actions lp-rise lp-rise-4">
                <div className="lp-action-row">
                  {user ? (
                    <Link to="/assistant" className="lp-cta-btn">
                      <span>{copy.open_app}</span>
                    </Link>
                  ) : (
                    <button
                      ref={openBtnRef}
                      id="open-signin-btn"
                      type="button"
                      aria-haspopup="dialog"
                      aria-controls="signin-modal"
                      className="lp-cta-btn"
                      onClick={() => setModalOpen(true)}
                    >
                      <span>{copy.sign_in}</span>
                    </button>
                  )}

                  <Link to="/estimator" className="lp-cta-btn lp-cta-btn--ghost">
                    <span>{copy.cta_primary}</span>
                  </Link>
                </div>

                <span className="lp-trust">
                  <span className="material-symbols-outlined lp-trust-icon" aria-hidden="true">
                    verified_user
                  </span>
                  {copy.trust_line}
                </span>
              </div>
            </section>

            <section className="lp-right lp-rise lp-rise-3" aria-label="What you can do with TRACE">
              <div className="lp-panel">
                <div className="lp-hero-image-wrap">
                  <img
                    src={HERO_IMAGE}
                    alt="Healthcare specialist ready to guide your personalized care plan"
                    referrerPolicy="no-referrer"
                    width={800}
                    height={240}
                    className="lp-hero-img"
                  />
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

                <div className="lp-step-list">
                  <article className="lp-step-card">
                    <div className="lp-step-icon-box lp-step-icon-box--primary">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        medical_services
                      </span>
                    </div>
                    <div className="lp-step-body">
                      <h3 className="lp-step-title">{copy.step_1_title}</h3>
                      <p className="lp-step-desc">{copy.step_1_desc}</p>
                    </div>
                    <span className="lp-step-num lp-step-num--primary" aria-hidden="true">
                      01
                    </span>
                  </article>

                  <article className="lp-step-card">
                    <div className="lp-step-icon-box">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        receipt_long
                      </span>
                    </div>
                    <div className="lp-step-body">
                      <h3 className="lp-step-title">{copy.step_2_title}</h3>
                      <p className="lp-step-desc">{copy.step_2_desc}</p>
                    </div>
                    <span className="lp-step-num" aria-hidden="true">
                      02
                    </span>
                  </article>

                  <article className="lp-step-card">
                    <div className="lp-step-icon-box">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        calendar_today
                      </span>
                    </div>
                    <div className="lp-step-body">
                      <h3 className="lp-step-title">{copy.step_3_title}</h3>
                      <p className="lp-step-desc">{copy.step_3_desc}</p>
                    </div>
                    <span className="lp-step-num" aria-hidden="true">
                      03
                    </span>
                  </article>
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>

      {modalOpen && (
        <div
          id="signin-modal"
          className="lp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="signin-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div className="lp-modal-card">
            <div className="lp-modal-head">
              <div>
                <h2 id="signin-modal-title" className="lp-modal-title">
                  {copy.modal_title}
                </h2>
                <p className="lp-modal-sub">{copy.modal_sub}</p>
              </div>
              <button
                type="button"
                aria-label={copy.close_dialog}
                className="lp-modal-close"
                onClick={closeModal}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <form className="lp-modal-form" onSubmit={handleSignIn}>
              <div className="lp-field">
                <label htmlFor="signin-email" className="lp-label">
                  {copy.email_label}
                </label>
                <div className="lp-input-wrap">
                  <span className="material-symbols-outlined lp-input-icon" aria-hidden="true">
                    mail
                  </span>
                  <input
                    ref={emailRef}
                    id="signin-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder={copy.email_placeholder}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="lp-input"
                  />
                </div>
              </div>

              <div className="lp-field">
                <label htmlFor="signin-password" className="lp-label">
                  {copy.password_label}
                </label>
                <div className="lp-input-wrap">
                  <span className="material-symbols-outlined lp-input-icon" aria-hidden="true">
                    lock
                  </span>
                  <input
                    id="signin-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    placeholder={copy.password_placeholder}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="lp-input"
                  />
                </div>
              </div>

              {error && <p className="lp-error">{error}</p>}

              <button type="submit" disabled={busy} className="lp-cta-btn" style={{ width: '100%' }}>
                <span>{busy ? copy.signing_in : copy.continue_btn}</span>
              </button>

              <div className="lp-demo-row">
                <button type="button" className="lp-link-btn" onClick={handleDemoSignIn} disabled={busy}>
                  {copy.demo_sign_in}
                </button>
                <Link to="/signup" className="lp-link-btn">
                  {copy.create_account}
                </Link>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
