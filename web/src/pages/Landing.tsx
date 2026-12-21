import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Footer from '../components/Footer';
import { api } from '../lib/api';
import { formatINR } from '../lib/logic';
import { useAuth } from '../state';
import './Landing.css';

type FacilityItem = {
  id: number;
  name: string;
  city: string;
  area: string;
  type: string;
  price_band: string;
  lat: number;
  lon: number;
  specialties: string[];
};

type EstimatePreview = {
  low: number;
  mid: number;
  high: number;
  confidence: string;
};

type StatsPreview = {
  counts?: {
    facilities?: number;
    treatments?: number;
    price_entries?: number;
  };
};

const TREATMENT_OPTIONS = [
  { id: 'knee_replacement', label: 'Knee replacement' },
  { id: 'cataract_surgery', label: 'Cataract surgery' },
  { id: 'mri_knee', label: 'MRI knee' },
];

const CITY_OPTIONS = ['Indore', 'Bhopal'] as const;

const DESKTOP_THREAD_PATH =
  'M 600 40 C 780 280, 960 440, 880 760 C 800 1080, 260 1240, 320 1580 C 380 1920, 940 2060, 870 2380 C 800 2700, 260 2860, 340 3180 C 420 3500, 720 3740, 600 4120';

const MILESTONES = [
  { id: 'assistant', threshold: 0.14, x: 880, y: 760 },
  { id: 'estimator', threshold: 0.34, x: 320, y: 1580 },
  { id: 'hospitals', threshold: 0.54, x: 870, y: 2380 },
  { id: 'compare', threshold: 0.72, x: 340, y: 3180 },
  { id: 'cta', threshold: 0.92, x: 600, y: 4120 },
];

export default function Landing() {
  const { user } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);

  // Real TRACE data states
  const [stats, setStats] = useState<StatsPreview | null>(null);
  const [hospitals, setHospitals] = useState<FacilityItem[]>([]);
  const [selectedHospIdx, setSelectedHospIdx] = useState(0);

  // Interactive Cost Estimator preview state (real /api/estimate)
  const [estTreatment, setEstTreatment] = useState('cataract_surgery');
  const [estCity, setEstCity] = useState<(typeof CITY_OPTIONS)[number]>('Indore');
  const [estimate, setEstimate] = useState<EstimatePreview | null>(null);

  const journeyRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const [pathLength, setPathLength] = useState(5200);

  // Fetch real stats & hospitals on mount
  useEffect(() => {
    api<StatsPreview>('/stats').then(setStats).catch(() => undefined);
    api<{ items: FacilityItem[] }>('/hospitals')
      .then((d) => setHospitals((d.items || []).slice(0, 6)))
      .catch(() => undefined);
  }, []);

  // Fetch real estimate whenever preview selection changes
  useEffect(() => {
    let alive = true;
    api<EstimatePreview>('/estimate', {
      method: 'POST',
      body: {
        treatment_id: estTreatment,
        city: estCity,
        hospital_type: 'private',
        room_class: 'semi_private',
      },
    })
      .then((res) => {
        if (alive) setEstimate(res);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [estTreatment, estCity]);

  // Measure SVG thread length
  useEffect(() => {
    if (pathRef.current) {
      setPathLength(pathRef.current.getTotalLength());
    }
  }, []);

  // Single shared scroll-progress + parallax controller
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;

    const update = () => {
      raf = 0;
      const y = window.scrollY;
      setScrolled(y > 36);

      if (journeyRef.current) {
        const rect = journeyRef.current.getBoundingClientRect();
        const total = Math.max(1, journeyRef.current.offsetHeight - window.innerHeight);
        const raw = Math.min(1, Math.max(0, -rect.top / total));
        setScrollProgress(reduced ? 1 : raw);
      }

      if (!reduced && heroRef.current) {
        const heroH = heroRef.current.offsetHeight || 800;
        const p = Math.min(1, Math.max(0, y / heroH));
        heroRef.current.style.setProperty('--hero-bg-y', `${(p * 36).toFixed(1)}px`);
        heroRef.current.style.setProperty('--hero-dash-y', `${(-p * 28).toFixed(1)}px`);
      }
    };

    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  // Scroll-triggered reveals via IntersectionObserver
  useEffect(() => {
    const nodes = Array.from(document.querySelectorAll('.lp-reveal'));
    if (!nodes.length) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      nodes.forEach((n) => n.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.14, rootMargin: '0px 0px -40px 0px' }
    );

    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  const displayedHospitals = useMemo(() => hospitals.slice(0, 3), [hospitals]);
  const dashOffset = Math.max(0, pathLength * (1 - scrollProgress));

  const facilitiesCount = stats?.counts?.facilities ?? 21;
  const treatmentsCount = stats?.counts?.treatments ?? 15;
  const pricesCount = stats?.counts?.price_entries ?? 315;

  const mapPins = [
    { top: '28%', left: '38%' },
    { top: '52%', left: '66%' },
    { top: '74%', left: '44%' },
  ];

  return (
    <div className="lp-root" id="top">
      {/* Floating Navigation */}
      <div className="lp-nav-wrap">
        <nav className={`lp-nav ${scrolled ? 'lp-nav-scrolled' : ''}`} aria-label="Primary navigation">
          <a href="#top" className="lp-brand">
            <span className="lp-brand-mark" aria-hidden="true">T</span>
            <span>TRACE</span>
          </a>

          <div className="lp-nav-links">
            <a href="#top" className="lp-nav-link">Home</a>
            <a href="#assistant" className="lp-nav-link">Features</a>
            <a href="#estimator" className="lp-nav-link">How it works</a>
            <Link to="/hospitals" className="lp-nav-link">Hospitals</Link>
          </div>

          <div className="lp-nav-actions">
            {user ? (
              <Link to={user.role === 'admin' ? '/admin' : '/assistant'} className="lp-btn-pill-light">
                Open App
              </Link>
            ) : (
              <>
                <Link to="/login" className="lp-btn-ghost-light">Sign in</Link>
                <Link to="/signup" className="lp-btn-pill-light">Create account</Link>
              </>
            )}
            <button
              type="button"
              className="lp-mobile-toggle"
              aria-expanded={mobileOpen}
              aria-label="Toggle navigation menu"
              onClick={() => setMobileOpen((v) => !v)}
            >
              {mobileOpen ? 'Close' : 'Menu'}
            </button>
          </div>
        </nav>

        {mobileOpen ? (
          <div className="lp-mobile-drawer">
            <a href="#top" onClick={() => setMobileOpen(false)}>Home</a>
            <a href="#assistant" onClick={() => setMobileOpen(false)}>Features</a>
            <a href="#estimator" onClick={() => setMobileOpen(false)}>How it works</a>
            <Link to="/hospitals" onClick={() => setMobileOpen(false)}>Hospitals</Link>
            {user ? (
              <Link to={user.role === 'admin' ? '/admin' : '/assistant'} onClick={() => setMobileOpen(false)}>
                Open App
              </Link>
            ) : (
              <>
                <Link to="/login" onClick={() => setMobileOpen(false)}>Sign in</Link>
                <Link to="/signup" onClick={() => setMobileOpen(false)}>Create account</Link>
              </>
            )}
          </div>
        ) : null}
      </div>

      {/* Continuous Scroll Journey Container */}
      <div className="lp-journey" ref={journeyRef}>
        {/* Continuous Animated SVG Thread */}
        <div className="lp-thread-layer" aria-hidden="true">
          <svg className="lp-thread-svg" viewBox="0 0 1200 4200" preserveAspectRatio="none">
            <path className="lp-thread-base" d={DESKTOP_THREAD_PATH} />
            <path
              ref={pathRef}
              className="lp-thread-active"
              d={DESKTOP_THREAD_PATH}
              strokeDasharray={pathLength}
              strokeDashoffset={dashOffset}
            />
            {MILESTONES.map((m) => (
              <circle
                key={m.id}
                cx={m.x}
                cy={m.y}
                r={scrollProgress >= m.threshold ? 8 : 5}
                className={`lp-milestone-dot ${scrollProgress >= m.threshold ? 'is-active' : ''}`}
              />
            ))}
          </svg>
        </div>

        {/* HERO SECTION */}
        <header className="lp-hero" ref={heroRef}>
          <div className="lp-hero-bg-photo" aria-hidden="true" />
          <div className="lp-hero-inner">
            <span className="lp-pill">Healthcare cost transparency</span>
            <h1 className="lp-serif lp-hero-title">Healthcare decisions deserve clarity.</h1>
            <p className="lp-hero-sub">
              Understand treatment costs, compare hospitals and make informed healthcare decisions with TRACE.
            </p>
            <div className="lp-hero-ctas">
              <a href="#assistant" className="lp-btn-coral">Explore TRACE</a>
              <Link to={user ? '/assistant' : '/login'} className="lp-btn-ghost-light">
                {user ? 'Open Assistant' : 'Sign in'}
              </Link>
            </div>

            {/* Faithful TRACE Dashboard Preview */}
            <div className="lp-hero-dash-wrap">
              <div className="lp-hero-glow" aria-hidden="true" />
              <div className="lp-dash-frame">
                <div className="lp-dash-chrome">
                  <span className="lp-dot" style={{ background: '#FF6B57' }} />
                  <span className="lp-dot" style={{ background: '#E5B84B' }} />
                  <span className="lp-dot" style={{ background: '#3F8E6E' }} />
                  <span className="lp-dash-pill">TRACE</span>
                </div>
                <div className="lp-dash-body">
                  <aside className="lp-dash-sidebar" aria-hidden="true">
                    <div className="lp-dash-nav-item is-active">Overview</div>
                    <div className="lp-dash-nav-item">TRACE Assistant</div>
                    <div className="lp-dash-nav-item">Cost Estimator</div>
                    <div className="lp-dash-nav-item">Hospitals</div>
                    <div className="lp-dash-nav-item">Compare</div>
                    <div className="lp-dash-nav-item">Care Plans</div>
                  </aside>
                  <div className="lp-dash-main">
                    <p className="lp-dash-kicker">Indore &amp; Bhopal • Live Platform Data</p>
                    <h2 className="lp-serif lp-dash-heading">Your care, in clear numbers.</h2>
                    <div className="lp-dash-cards">
                      <div className="lp-dash-stat">
                        <strong>{facilitiesCount}</strong>
                        <span>Hospitals &amp; clinics indexed</span>
                      </div>
                      <div className="lp-dash-stat">
                        <strong>{treatmentsCount}</strong>
                        <span>Treatments with cost bands</span>
                      </div>
                      <div className="lp-dash-stat">
                        <strong>{pricesCount}</strong>
                        <span>Reference price entries</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* SECTION 1 — TRACE ASSISTANT */}
        <section className="lp-section lp-section-mint" id="assistant">
          <div className="lp-container lp-split">
            <div className="lp-copy lp-reveal">
              <p className="lp-eyebrow">01 TRACE Assistant</p>
              <h2 className="lp-serif lp-h2">Healthcare questions deserve clear answers.</h2>
              <p className="lp-lead">
                Ask questions in English or Hindi about symptoms, treatment costs, or hospital choices. TRACE checks for emergency red flags first and guides you to the right care tool with transparent sources.
              </p>
              <Link to="/assistant" className="lp-btn-pine">Open Assistant</Link>
            </div>

            <div className="lp-stage lp-reveal">
              <div className="lp-card">
                <div className="lp-card-head">
                  <div>
                    <div className="lp-card-head-title">TRACE Assistant</div>
                    <div className="lp-card-head-sub">Bilingual EN / HI • Emergency screening first</div>
                  </div>
                </div>
                <div className="lp-card-body">
                  <div className="lp-chat-stack">
                    <div className="lp-msg lp-msg-user">
                      I have knee pain while walking in Indore. What should I check?
                    </div>
                    <div className="lp-msg lp-msg-bot">
                      <strong>Suggested specialty: Orthopedics</strong>
                      <p style={{ margin: '6px 0 0' }}>
                        No emergency red flags detected. You can estimate knee MRI or knee replacement costs in Indore and compare nearby hospitals side by side.
                      </p>
                      <div className="lp-source-chips">
                        <span className="lp-chip-tag">See Hospitals</span>
                        <span className="lp-chip-tag">Estimate Cost</span>
                        <span className="lp-chip-tag">Build Care Plan</span>
                      </div>
                    </div>
                  </div>
                  <p className="lp-note-caption">
                    Guidance only — TRACE never provides a medical diagnosis.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2 — COST ESTIMATOR */}
        <section className="lp-section lp-section-soft" id="estimator">
          <div className="lp-container lp-split lp-split-reverse">
            <div className="lp-copy lp-reveal">
              <p className="lp-eyebrow">02 Cost Estimator</p>
              <h2 className="lp-serif lp-h2">Understand treatment costs before making decisions.</h2>
              <p className="lp-lead">
                Select a procedure and city to see an indicative cost range powered by TRACE&apos;s trained cost model, along with the main drivers such as hospital tier and room class.
              </p>
              <Link to={`/estimator?treatment=${estTreatment}&city=${estCity.toLowerCase()}`} className="lp-btn-pine">
                Open Cost Estimator
              </Link>
            </div>

            <div className="lp-stage lp-reveal">
              <div className="lp-card">
                <div className="lp-card-head">
                  <div>
                    <div className="lp-card-head-title">Cost Estimator</div>
                    <div className="lp-card-head-sub">Indicative range — not a final hospital bill</div>
                  </div>
                </div>
                <div className="lp-card-body">
                  <p className="lp-dash-kicker" style={{ marginBottom: 8 }}>Treatment</p>
                  <div className="lp-chip-group">
                    {TREATMENT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`lp-choice-btn ${estTreatment === opt.id ? 'is-active' : ''}`}
                        onClick={() => setEstTreatment(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <p className="lp-dash-kicker" style={{ marginBottom: 8 }}>City</p>
                  <div className="lp-chip-group">
                    {CITY_OPTIONS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`lp-choice-btn is-coral ${estCity === c ? 'is-active' : ''}`}
                        onClick={() => setEstCity(c)}
                      >
                        {c}
                      </button>
                    ))}
                  </div>

                  <div className="lp-range-box">
                    <p className="lp-dash-kicker">Indicative Private Semi-Private Range</p>
                    <p className="lp-serif lp-range-amount">
                      {estimate ? `${formatINR(estimate.low)} – ${formatINR(estimate.high)}` : 'Loading estimate...'}
                    </p>
                    <div className="lp-range-bar" aria-hidden="true">
                      <div className="lp-range-fill" style={{ width: estCity === 'Indore' ? '62%' : '56%' }} />
                    </div>
                    <ul className="lp-driver-list">
                      <li>✓ City factor ({estCity})</li>
                      <li>✓ Hospital tier (Private / Trust / Government)</li>
                      <li>✓ Room category (General / Semi-private / Private)</li>
                    </ul>
                  </div>
                  <p className="lp-note-caption">
                    Live TRACE API estimate. Actual bills vary by clinical complexity and hospital.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3 — HOSPITAL DISCOVERY */}
        <section className="lp-section lp-section-mint" id="hospitals">
          <div className="lp-container lp-split">
            <div className="lp-copy lp-reveal">
              <p className="lp-eyebrow">03 Hospital Discovery</p>
              <h2 className="lp-serif lp-h2">Find hospitals with more confidence.</h2>
              <p className="lp-lead">
                Browse real indexed facilities across Indore and Bhopal by specialty, locality distance, emergency availability, and cost band with interactive Leaflet maps.
              </p>
              <Link to="/hospitals" className="lp-btn-pine">Explore Hospitals</Link>
            </div>

            <div className="lp-stage lp-reveal">
              <div className="lp-card">
                <div className="lp-card-head">
                  <div>
                    <div className="lp-card-head-title">Hospitals in TRACE</div>
                    <div className="lp-card-head-sub">Real indexed facilities in Indore &amp; Bhopal</div>
                  </div>
                </div>
                <div className="lp-hosp-grid">
                  <div className="lp-hosp-list">
                    {displayedHospitals.length ? (
                      displayedHospitals.map((h, i) => (
                        <button
                          key={h.id}
                          type="button"
                          className={`lp-hosp-row ${selectedHospIdx === i ? 'is-selected' : ''}`}
                          onClick={() => setSelectedHospIdx(i)}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <span className="lp-hosp-idx">{i + 1}</span>
                            <div>
                              <strong style={{ display: 'block', fontSize: '0.92rem' }}>{h.name}</strong>
                              <small style={{ color: 'var(--lp-muted)' }}>
                                {h.area}, {h.city} • {h.type}
                              </small>
                            </div>
                          </div>
                          <span className="lp-chip-tag">{h.price_band}</span>
                        </button>
                      ))
                    ) : (
                      <div className="lp-card-body">Loading hospitals...</div>
                    )}
                  </div>
                  <div className="lp-map-preview" aria-label="Hospital map preview">
                    {displayedHospitals.map((h, i) => (
                      <span
                        key={h.id}
                        className={`lp-map-pin ${selectedHospIdx === i ? 'is-selected' : ''}`}
                        style={mapPins[i % mapPins.length]}
                        title={`${h.name} (${h.city})`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4 — HOSPITAL COMPARISON */}
        <section className="lp-section lp-section-soft" id="compare">
          <div className="lp-container lp-split lp-split-reverse">
            <div className="lp-copy lp-reveal">
              <p className="lp-eyebrow">04 Hospital Comparison</p>
              <h2 className="lp-serif lp-h2">Compare your options more clearly.</h2>
              <p className="lp-lead">
                Put up to three hospitals side by side for any treatment, weigh cost against distance and specialty fit, and share a read-only comparison link with family.
              </p>
              <Link to="/compare" className="lp-btn-pine">Compare Hospitals</Link>
            </div>

            <div className="lp-stage lp-reveal">
              <div className="lp-card">
                <div className="lp-card-head">
                  <div>
                    <div className="lp-card-head-title">Side-by-side Comparison</div>
                    <div className="lp-card-head-sub">Real facilities &amp; indicative cost bands</div>
                  </div>
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table className="lp-compare-table">
                    <thead>
                      <tr>
                        <th>Facility</th>
                        <th>City</th>
                        <th>Type</th>
                        <th>Cost Band</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedHospitals.map((h, idx) => (
                        <tr key={h.id} className={idx === 1 ? 'is-highlight' : ''}>
                          <td><strong>{h.name}</strong></td>
                          <td>{h.city}</td>
                          <td style={{ textTransform: 'capitalize' }}>{h.type}</td>
                          <td style={{ textTransform: 'capitalize' }}>{h.price_band}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 5 — OTHER REAL TRACE FEATURES */}
        <section className="lp-section lp-section-dark" id="more-features">
          <div className="lp-container">
            <div className="lp-reveal" style={{ textAlign: 'center', maxWidth: 680, margin: '0 auto' }}>
              <p className="lp-eyebrow">Also inside TRACE</p>
              <h2 className="lp-serif lp-h2" style={{ color: '#FFFFFF' }}>
                Everything you need for the full care journey.
              </h2>
              <p className="lp-lead" style={{ margin: '0 auto' }}>
                Every tool below is live in TRACE and ready to use without leaving the platform.
              </p>
            </div>

            <div className="lp-tools-grid lp-reveal">
              <Link to="/plans" className="lp-tool-card">
                <div>
                  <h3>Care Plans</h3>
                  <p>Track budget, hospital checklist, doctor questions, and export A4 PDF summaries.</p>
                </div>
                <span style={{ color: '#FF6B57', fontWeight: 600, fontSize: '0.86rem' }}>Open Care Plans →</span>
              </Link>

              <Link to="/reports" className="lp-tool-card">
                <div>
                  <h3>Report Reader</h3>
                  <p>Paste lab reports to extract values, reference ranges, and plain-language explanations.</p>
                </div>
                <span style={{ color: '#FF6B57', fontWeight: 600, fontSize: '0.86rem' }}>Open Report Reader →</span>
              </Link>

              <Link to="/bill-check" className="lp-tool-card">
                <div>
                  <h3>Bill Checker</h3>
                  <p>Compare hospital bill line items against city reference benchmarks and spot high charges.</p>
                </div>
                <span style={{ color: '#FF6B57', fontWeight: 600, fontSize: '0.86rem' }}>Open Bill Checker →</span>
              </Link>

              <Link to="/emergency" className="lp-tool-card">
                <div>
                  <h3>Emergency Guide</h3>
                  <p>Instant access to 112 / 108 numbers and nearest emergency-capable hospitals.</p>
                </div>
                <span style={{ color: '#FF6B57', fontWeight: 600, fontSize: '0.86rem' }}>Open Emergency →</span>
              </Link>
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="lp-final-cta">
          <div className="lp-container lp-reveal">
            <p className="lp-eyebrow">Ready to begin</p>
            <h2 className="lp-serif lp-final-title">Make your next healthcare decision with clarity.</h2>
            <p className="lp-final-sub">
              Create an account to save hospitals and care plans, or sign in to continue with TRACE.
            </p>
            <div className="lp-hero-ctas">
              {user ? (
                <Link to={user.role === 'admin' ? '/admin' : '/assistant'} className="lp-btn-coral">
                  Open TRACE Assistant
                </Link>
              ) : (
                <>
                  <Link to="/signup" className="lp-btn-coral">Create account</Link>
                  <Link to="/login" className="lp-btn-pine">Sign in</Link>
                </>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Unchanged TRACE Footer */}
      <Footer />
    </div>
  );
}
