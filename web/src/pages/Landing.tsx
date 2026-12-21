import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { HealthcareBot } from '../components/AssistantCards';
import Footer from '../components/Footer';
import MapView from '../components/MapView';
import { TraceLogo } from '../components/Shell';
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

type ThreadGeometry = {
  width: number;
  height: number;
  d: string;
  milestones: { id: string; x: number; y: number }[];
};

export default function Landing() {
  const { user } = useAuth();
  const appLink = (path: string) => (user ? path : `/login?next=${encodeURIComponent(path)}`);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);

  // Real TRACE data states
  const [stats, setStats] = useState<StatsPreview | null>(null);
  const [hospitals, setHospitals] = useState<FacilityItem[]>([]);
  const [selectedHospIdx, setSelectedHospIdx] = useState(0);
  const [dashTab, setDashTab] = useState<'overview' | 'assistant' | 'estimator' | 'hospitals' | 'compare' | 'plans' | 'schemes'>('overview');

  // Interactive Cost Estimator preview state (real /api/estimate)
  const [estTreatment, setEstTreatment] = useState('cataract_surgery');
  const [estCity, setEstCity] = useState<(typeof CITY_OPTIONS)[number]>('Indore');
  const [estimate, setEstimate] = useState<EstimatePreview | null>(null);

  const journeyRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const dashRef = useRef<HTMLDivElement>(null);
  const assistantRef = useRef<HTMLElement>(null);
  const estimatorRef = useRef<HTMLElement>(null);
  const hospitalsRef = useRef<HTMLElement>(null);
  const compareRef = useRef<HTMLElement>(null);
  const moreRef = useRef<HTMLElement>(null);
  const ctaRef = useRef<HTMLElement>(null);
  const pathRef = useRef<SVGPathElement>(null);

  const [pathLength, setPathLength] = useState(4000);
  const [tipPos, setTipPos] = useState<{ x: number; y: number } | null>(null);
  const [threadGeom, setThreadGeom] = useState<ThreadGeometry>({
    width: 1200,
    height: 4200,
    d: 'M 600 60 L 600 4100',
    milestones: [],
  });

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

  // Measure real section coordinates to build the continuous hero-to-end thread
  useEffect(() => {
    const computeGeometry = () => {
      const journey = journeyRef.current;
      if (!journey) return;
      const jRect = journey.getBoundingClientRect();
      const w = Math.max(320, journey.clientWidth);
      const h = Math.max(800, journey.scrollHeight);

      const relY = (el: HTMLElement | null, offset = 0.5) => {
        if (!el) return h * 0.5;
        const r = el.getBoundingClientRect();
        return r.top - jRect.top + r.height * offset;
      };

      const heroStartY = 86;
      const dashY = relY(dashRef.current, 0.15);
      const y1 = relY(assistantRef.current, 0.42);
      const y2 = relY(estimatorRef.current, 0.45);
      const y3 = relY(hospitalsRef.current, 0.45);
      const y4 = relY(compareRef.current, 0.45);
      const y5 = relY(moreRef.current, 0.28);
      const yEnd = relY(ctaRef.current, 0.20);

      const cx = w * 0.5;
      const leftSweep = Math.max(24, w * 0.11);
      const rightSweep = Math.min(w - 24, w * 0.89);

      const pts = [
        { id: 'hero', x: w * 0.18, y: heroStartY + 140 },
        { id: 'dash', x: cx, y: dashY },
        { id: 'assistant', x: rightSweep, y: y1 },
        { id: 'estimator', x: leftSweep, y: y2 },
        { id: 'hospitals', x: rightSweep, y: y3 },
        { id: 'compare', x: leftSweep, y: y4 },
        { id: 'more', x: rightSweep * 0.92, y: y5 },
        { id: 'cta', x: cx, y: yEnd },
      ];

      const segments: string[] = [`M ${cx.toFixed(1)} ${heroStartY.toFixed(1)}`];
      segments.push(
        `C ${(cx * 0.45).toFixed(1)} ${(heroStartY + 20).toFixed(1)}, ${(w * 0.08).toFixed(1)} ${(heroStartY + 110).toFixed(1)}, ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
      );
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const dy = (b.y - a.y) * 0.5;
        segments.push(
          `C ${a.x.toFixed(1)} ${(a.y + dy).toFixed(1)}, ${b.x.toFixed(1)} ${(b.y - dy).toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`
        );
      }

      setThreadGeom({ width: w, height: h, d: segments.join(' '), milestones: pts });
    };

    computeGeometry();
    const ro = new ResizeObserver(() => computeGeometry());
    if (journeyRef.current) ro.observe(journeyRef.current);
    window.addEventListener('resize', computeGeometry, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', computeGeometry);
    };
  }, [hospitals.length]);

  // Measure SVG thread length whenever geometry updates
  useEffect(() => {
    if (pathRef.current) {
      const len = pathRef.current.getTotalLength();
      if (len > 0) setPathLength(len);
    }
  }, [threadGeom.d]);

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
        const raw = Math.min(1, Math.max(0.06, (-rect.top + window.innerHeight * 0.25) / (total + window.innerHeight * 0.25)));
        const prog = reduced ? 1 : raw;
        setScrollProgress(prog);

        if (pathRef.current) {
          const len = pathRef.current.getTotalLength();
          if (len > 0) {
            const pt = pathRef.current.getPointAtLength(Math.min(len, Math.max(0, len * prog)));
            setTipPos({ x: pt.x, y: pt.y });
          }
        }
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
  }, [threadGeom.d]);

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
  const selectedHospitalId = displayedHospitals[selectedHospIdx]?.id ?? null;
  const dashOffset = Math.max(0, pathLength * (1 - scrollProgress));

  const facilitiesCount = stats?.counts?.facilities ?? 21;
  const treatmentsCount = stats?.counts?.treatments ?? 15;
  const pricesCount = stats?.counts?.price_entries ?? 315;

  return (
    <div className="lp-root" id="top">
      {/* Floating Navigation */}
      <div className="lp-nav-wrap">
        <nav className={`lp-nav ${scrolled ? 'lp-nav-scrolled' : ''}`} aria-label="Primary navigation">
          <a href="#top" className="lp-brand">
            <TraceLogo size={32} />
            <span>TRACE</span>
          </a>

          <div className="lp-nav-links">
            <a href="#top" className="lp-nav-link">Home</a>
            <a href="#assistant" className="lp-nav-link">Features</a>
            <a href="#estimator" className="lp-nav-link">How it works</a>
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
          <svg
            className="lp-thread-svg"
            viewBox={`0 0 ${threadGeom.width} ${threadGeom.height}`}
            preserveAspectRatio="none"
          >
            <path className="lp-thread-base" d={threadGeom.d} />
            <path
              ref={pathRef}
              className="lp-thread-active"
              d={threadGeom.d}
              strokeDasharray={pathLength}
              strokeDashoffset={dashOffset}
            />
            {threadGeom.milestones.map((m) => {
              const reached = tipPos ? tipPos.y >= m.y - 20 : false;
              return (
                <circle
                  key={m.id}
                  cx={m.x}
                  cy={m.y}
                  r={reached ? 7 : 4.5}
                  className={`lp-milestone-dot ${reached ? 'is-active' : ''}`}
                />
              );
            })}
            {tipPos ? (
              <g>
                <circle cx={tipPos.x} cy={tipPos.y} r={14} className="lp-thread-tip-halo" />
                <circle cx={tipPos.x} cy={tipPos.y} r={5.5} className="lp-thread-tip" />
              </g>
            ) : null}
          </svg>
        </div>

        {/* HERO SECTION */}
        <header className="lp-hero" ref={heroRef}>
          <div className="lp-hero-bg-photo" aria-hidden="true" />
          <div className="lp-hero-inner">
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
            <div className="lp-hero-dash-wrap" ref={dashRef}>
              <div className="lp-hero-glow" aria-hidden="true" />
              <div className="lp-dash-frame">
                <div className="lp-dash-chrome">
                  <span className="lp-dot" style={{ background: '#FF6B57' }} />
                  <span className="lp-dot" style={{ background: '#E5B84B' }} />
                  <span className="lp-dot" style={{ background: '#3F8E6E' }} />
                  <span className="lp-dash-pill">TRACE</span>
                </div>
                <div className="lp-dash-body">
                  <aside className="lp-dash-sidebar" aria-label="TRACE workspace preview">
                    {(
                      [
                        { id: 'overview', label: 'Overview' },
                        { id: 'assistant', label: 'TRACE Assistant' },
                        { id: 'estimator', label: 'Cost Estimator' },
                        { id: 'hospitals', label: 'Hospitals' },
                        { id: 'compare', label: 'Compare' },
                        { id: 'plans', label: 'Care Plans' },
                        { id: 'schemes', label: 'Scheme Matching' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        className={`lp-dash-nav-item ${dashTab === tab.id ? 'is-active' : ''}`}
                        onClick={() => setDashTab(tab.id)}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </aside>
                  <div className="lp-dash-main">
                    {dashTab === 'overview' && (
                      <>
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
                      </>
                    )}

                    {dashTab === 'assistant' && (
                      <>
                        <p className="lp-dash-kicker">Bilingual EN / HI • Emergency Screening First</p>
                        <h2 className="lp-serif lp-dash-heading">Guided care &amp; AI coordination.</h2>
                        <p style={{ margin: '0 0 16px', fontSize: '0.9rem', color: 'var(--lp-muted)', lineHeight: 1.55 }}>
                          Ask about symptoms, upload medical reports or bills, check government schemes, and get guided to the right specialty without diagnostic claims.
                        </p>
                        <Link to={appLink('/assistant')} className="lp-btn-pine">
                          Open TRACE Assistant
                        </Link>
                      </>
                    )}

                    {dashTab === 'estimator' && (
                      <>
                        <p className="lp-dash-kicker">Indicative ML Cost Range • {estCity}</p>
                        <h2 className="lp-serif lp-dash-heading">Cataract Surgery (Semi-private)</h2>
                        <div className="lp-dash-cards" style={{ marginBottom: 16 }}>
                          <div className="lp-dash-stat">
                            <strong>₹{estimate ? estimate.low.toLocaleString('en-IN') : '—'}</strong>
                            <span>Low estimate</span>
                          </div>
                          <div className="lp-dash-stat">
                            <strong>₹{estimate ? estimate.mid.toLocaleString('en-IN') : '—'}</strong>
                            <span>Typical range</span>
                          </div>
                          <div className="lp-dash-stat">
                            <strong>₹{estimate ? estimate.high.toLocaleString('en-IN') : '—'}</strong>
                            <span>High estimate</span>
                          </div>
                        </div>
                        <Link to={appLink('/estimator')} className="lp-btn-pine">
                          Open Cost Estimator
                        </Link>
                      </>
                    )}

                    {dashTab === 'hospitals' && (
                      <>
                        <p className="lp-dash-kicker">Verified Listings • Indore &amp; Bhopal</p>
                        <h2 className="lp-serif lp-dash-heading">Explore indexed hospitals.</h2>
                        <div className="lp-dash-cards" style={{ marginBottom: 16 }}>
                          {hospitals.slice(0, 3).map((h) => (
                            <Link key={h.id} to={appLink(`/hospitals/${h.id}`)} className="lp-dash-stat" style={{ textDecoration: 'none' }}>
                              <strong style={{ fontSize: '0.98rem' }}>{h.name}</strong>
                              <span>{h.area}, {h.city} • {h.price_band}</span>
                            </Link>
                          ))}
                        </div>
                        <Link to={appLink('/hospitals')} className="lp-btn-pine">
                          Browse All {facilitiesCount} Hospitals
                        </Link>
                      </>
                    )}

                    {dashTab === 'compare' && (
                      <>
                        <p className="lp-dash-kicker">Side-by-Side Comparison</p>
                        <h2 className="lp-serif lp-dash-heading">Compare facilities &amp; bands.</h2>
                        <div className="lp-dash-cards" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', marginBottom: 16 }}>
                          {hospitals.slice(0, 2).map((h) => (
                            <div key={h.id} className="lp-dash-stat">
                              <strong style={{ fontSize: '0.98rem' }}>{h.name}</strong>
                              <span>{h.type} • {h.price_band} band • {h.city}</span>
                            </div>
                          ))}
                        </div>
                        <Link to={appLink('/compare')} className="lp-btn-pine">
                          Compare Hospitals
                        </Link>
                      </>
                    )}

                    {dashTab === 'plans' && (
                      <>
                        <p className="lp-dash-kicker">Persistent Care Plans &amp; Journeys</p>
                        <h2 className="lp-serif lp-dash-heading">Track budgets &amp; milestones.</h2>
                        <p style={{ margin: '0 0 16px', fontSize: '0.9rem', color: 'var(--lp-muted)', lineHeight: 1.55 }}>
                          Save treatment budgets, doctor questions, document checklists, and A4 printable care plans for yourself or family members.
                        </p>
                        <Link to={appLink('/plans')} className="lp-btn-pine">
                          Open Care Plans
                        </Link>
                      </>
                    )}

                    {dashTab === 'schemes' && (
                      <>
                        <p className="lp-dash-kicker">Central &amp; Madhya Pradesh Schemes</p>
                        <h2 className="lp-serif lp-dash-heading">Check government healthcare schemes.</h2>
                        <p style={{ margin: '0 0 16px', fontSize: '0.9rem', color: 'var(--lp-muted)', lineHeight: 1.55 }}>
                          Explore Ayushman Bharat PM-JAY and Madhya Pradesh healthcare schemes, check deterministic eligibility criteria, required documents, and official verification portals.
                        </p>
                        <Link to={appLink('/schemes')} className="lp-btn-pine">
                          Open SchemeMatch
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* SECTION 1 — TRACE ASSISTANT */}
        <section className="lp-section lp-section-mint" id="assistant" ref={assistantRef}>
          <div className="lp-container lp-split">
            <div className="lp-copy lp-reveal">
              <p className="lp-eyebrow">01 TRACE Assistant</p>
              <h2 className="lp-serif lp-h2">Healthcare questions deserve clear answers.</h2>
              <p className="lp-lead">
                Ask questions in English or Hindi about symptoms, treatment costs, or hospital choices. TRACE checks for emergency red flags first and guides you to the right care tool with transparent sources.
              </p>
              <Link to={appLink('/assistant')} className="lp-btn-pine">Open Assistant</Link>
            </div>

            <div className="lp-stage lp-reveal">
              <div className="lp-card">
                <div className="lp-card-head" style={{ justifyContent: 'flex-start', gap: 12 }}>
                  <HealthcareBot state="idle" size="sm" />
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
        <section className="lp-section lp-section-soft" id="estimator" ref={estimatorRef}>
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
        <section className="lp-section lp-section-mint" id="hospitals" ref={hospitalsRef}>
          <div className="lp-hosp-bg-photo" aria-hidden="true" />
          <div className="lp-container lp-split">
            <div className="lp-copy lp-reveal">
              <p className="lp-eyebrow">03 Hospital Discovery</p>
              <h2 className="lp-serif lp-h2">Find hospitals with more confidence.</h2>
              <p className="lp-lead">
                Browse real indexed facilities across Indore and Bhopal by specialty, locality distance, emergency availability, and cost band with interactive Leaflet maps.
              </p>
              <Link to={appLink('/hospitals')} className="lp-btn-pine">Explore Hospitals</Link>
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
                  <div className="lp-hosp-map">
                    <MapView
                      items={displayedHospitals.map((h) => ({
                        id: h.id,
                        name: h.name,
                        lat: h.lat,
                        lon: h.lon,
                        city: h.city,
                      }))}
                      height={270}
                      emptyLabel="Loading map..."
                      failLabel="Map tiles unavailable offline."
                      noteLabel="OpenStreetMap • Real facility coordinates"
                      selectedId={selectedHospitalId}
                      onSelect={(id) => {
                        const idx = displayedHospitals.findIndex((x) => x.id === id);
                        if (idx >= 0) setSelectedHospIdx(idx);
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4 — HOSPITAL COMPARISON */}
        <section className="lp-section lp-section-soft" id="compare" ref={compareRef}>
          <div className="lp-container lp-split lp-split-reverse">
            <div className="lp-copy lp-reveal">
              <p className="lp-eyebrow">04 Hospital Comparison</p>
              <h2 className="lp-serif lp-h2">Compare your options more clearly.</h2>
              <p className="lp-lead">
                Put up to three hospitals side by side for any treatment, weigh cost against distance and specialty fit, and share a read-only comparison link with family.
              </p>
              <Link to={appLink('/compare')} className="lp-btn-pine">Compare Hospitals</Link>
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
        <section className="lp-section lp-section-dark" id="more-features" ref={moreRef}>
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
              <Link to={appLink('/plans')} className="lp-tool-card">
                <div>
                  <h3>Care Plans</h3>
                  <p>Track budget, hospital checklist, doctor questions, and export A4 PDF summaries.</p>
                </div>
                <span style={{ color: '#FF6B57', fontWeight: 600, fontSize: '0.86rem' }}>Open Care Plans →</span>
              </Link>

              <Link to={appLink('/reports')} className="lp-tool-card">
                <div>
                  <h3>Report Reader</h3>
                  <p>Paste lab reports to extract values, reference ranges, and plain-language explanations.</p>
                </div>
                <span style={{ color: '#FF6B57', fontWeight: 600, fontSize: '0.86rem' }}>Open Report Reader →</span>
              </Link>

              <Link to={appLink('/bill-check')} className="lp-tool-card">
                <div>
                  <h3>Bill Checker</h3>
                  <p>Compare hospital bill line items against city reference benchmarks and spot high charges.</p>
                </div>
                <span style={{ color: '#FF6B57', fontWeight: 600, fontSize: '0.86rem' }}>Open Bill Checker →</span>
              </Link>

              <Link to={appLink('/schemes')} className="lp-tool-card">
                <div>
                  <h3>SchemeMatch</h3>
                  <p>Discover eligible central &amp; Madhya Pradesh government healthcare schemes, required documents, and official verification links.</p>
                </div>
                <span style={{ color: '#FF6B57', fontWeight: 600, fontSize: '0.86rem' }}>Open SchemeMatch →</span>
              </Link>
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="lp-final-cta" ref={ctaRef}>
          <div className="lp-final-bg-photo" aria-hidden="true" />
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
