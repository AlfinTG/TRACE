import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ThemeToggle } from '../components/Shell';
import { ErrorNote } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { useAuth, type User } from '../state';

const DEMO = {
  patient: { email: 'patient@trace.demo', password: 'TracePatient#2026' },
  admin: { email: 'admin@trace.demo', password: 'TraceAdmin#2026' },
};

const AUTH_COPY = {
  en: {
    tagline: 'Know the cost before you go.',
    heading_signin: 'Welcome back.',
    heading_signup: 'Create your account.',
    subtitle: 'Your healthcare journey starts with clarity.',
    tab_signin: 'Sign In',
    tab_signup: 'Create Account',
    label_identifier: 'Email or mobile number',
    placeholder_identifier: 'name@example.com or +91 98765 43210',
    label_password: 'Password',
    placeholder_password: 'Enter your password',
    forgot_password: 'Forgot password?',
    forgot_notice: 'Password reset is not available in this prototype. Use your email or one of the demo accounts below.',
    remember_me: 'Remember me on this device',
    btn_signin: 'Sign In',
    label_fullname: 'Full name',
    placeholder_fullname: 'Aarav Sharma',
    label_mobile: 'Mobile number',
    placeholder_mobile: '+91 98765 43210',
    label_email: 'Email address',
    placeholder_email: 'name@example.com',
    placeholder_new_password: 'Minimum 8 characters',
    label_confirm: 'Confirm password',
    placeholder_confirm: 'Re-enter your password',
    terms_consent: 'I agree to the TRACE Terms of Service and Privacy Policy.',
    btn_signup: 'Create Account',
    show_password: 'Show password',
    hide_password: 'Hide password',
    err_identifier: 'Please enter your email or mobile number.',
    err_password_req: 'Please enter your password.',
    err_name: 'Please enter your full name (at least 2 characters).',
    err_mobile: 'Please enter a valid mobile number.',
    err_email: 'Please enter a valid email address.',
    err_password_len: 'Password must be at least 8 characters.',
    err_confirm: 'Passwords do not match.',
    err_terms: 'Please agree to the Terms of Service and Privacy Policy.',
    err_server_unreachable: 'Cannot reach the backend server on port 8000. Start the FastAPI server and try again.',
    footer_org: 'Treatment Rate And Cost Estimator',
    link_privacy: 'Privacy',
    link_terms: 'Terms',
    panel_headline: 'Healthcare costs should never be a surprise.',
    panel_body:
      'TRACE helps Indian families understand treatment costs, discover appropriate specialists, and compare indicative hospital expenses before stepping into a clinic.',
    preview_procedure_label: 'Sample treatment estimate',
    preview_procedure: 'Total Knee Replacement',
    preview_location: 'Indore · Twin Sharing',
    preview_range_label: 'Indicative expense range',
    preview_line_1: 'Surgeon & OT charges',
    preview_line_2: 'Implant & consumables',
    preview_line_3: 'Hospital stay & physiotherapy',
    preview_disclaimer: 'Illustrative estimate based on synthetic sample data. Not a hospital quotation.',
  },
  hi: {
    tagline: 'जाने से पहले खर्च जानें।',
    heading_signin: 'वापसी पर स्वागत है।',
    heading_signup: 'अपना खाता बनाएं।',
    subtitle: 'आपकी स्वास्थ्य यात्रा स्पष्टता से शुरू होती है।',
    tab_signin: 'साइन इन',
    tab_signup: 'खाता बनाएं',
    label_identifier: 'ईमेल या मोबाइल नंबर',
    placeholder_identifier: 'name@example.com या +91 98765 43210',
    label_password: 'पासवर्ड',
    placeholder_password: 'अपना पासवर्ड दर्ज करें',
    forgot_password: 'पासवर्ड भूल गए?',
    forgot_notice: 'इस प्रोटोटाइप में पासवर्ड रीसेट उपलब्ध नहीं है। अपना ईमेल या नीचे दिए गए डेमो खातों का उपयोग करें।',
    remember_me: 'इस डिवाइस पर मुझे याद रखें',
    btn_signin: 'साइन इन करें',
    label_fullname: 'पूरा नाम',
    placeholder_fullname: 'आरव शर्मा',
    label_mobile: 'मोबाइल नंबर',
    placeholder_mobile: '+91 98765 43210',
    label_email: 'ईमेल पता',
    placeholder_email: 'name@example.com',
    placeholder_new_password: 'कम से कम 8 अक्षर',
    label_confirm: 'पासवर्ड की पुष्टि करें',
    placeholder_confirm: 'पासवर्ड दोबारा दर्ज करें',
    terms_consent: 'मैं TRACE की सेवा शर्तों और गोपनीयता नीति से सहमत हूँ।',
    btn_signup: 'खाता बनाएं',
    show_password: 'पासवर्ड दिखाएं',
    hide_password: 'पासवर्ड छिपाएं',
    err_identifier: 'कृपया अपना ईमेल या मोबाइल नंबर दर्ज करें।',
    err_password_req: 'कृपया अपना पासवर्ड दर्ज करें।',
    err_name: 'कृपया अपना पूरा नाम दर्ज करें (कम से कम 2 अक्षर)।',
    err_mobile: 'कृपया एक मान्य मोबाइल नंबर दर्ज करें।',
    err_email: 'कृपया एक मान्य ईमेल पता दर्ज करें।',
    err_password_len: 'पासवर्ड कम से कम 8 अक्षरों का होना चाहिए।',
    err_confirm: 'पासवर्ड मेल नहीं खाते।',
    err_terms: 'कृपया सेवा की शर्तों और गोपनीयता नीति से सहमत हों।',
    err_server_unreachable: 'पोर्ट 8000 पर बैकएंड सर्वर से संपर्क नहीं हो सका। कृपया FastAPI सर्वर चालू करें और दोबारा प्रयास करें।',
    footer_org: 'उपचार दर और लागत अनुमानक',
    link_privacy: 'गोपनीयता',
    link_terms: 'शर्तें',
    panel_headline: 'इलाज का खर्च कभी अचानक चौंकाने वाला नहीं होना चाहिए।',
    panel_body:
      'TRACE भारतीय परिवारों को क्लिनिक जाने से पहले इलाज का खर्च समझने, सही विशेषज्ञ खोजने और सांकेतिक अस्पताल खर्च की तुलना करने में मदद करता है।',
    preview_procedure_label: 'नमूना उपचार अनुमान',
    preview_procedure: 'टोटल नी रिप्लेसमेंट',
    preview_location: 'इंदौर · ट्विन शेयरिंग',
    preview_range_label: 'सांकेतिक खर्च सीमा',
    preview_line_1: 'सर्जन और ओटी शुल्क',
    preview_line_2: 'इम्प्लांट और उपभोग्य सामग्री',
    preview_line_3: 'अस्पताल ठहराव और फिजियोथेरेपी',
    preview_disclaimer: 'सिंथेटिक नमूना डेटा पर आधारित सांकेतिक अनुमान। यह अस्पताल का कोटेशन नहीं है।',
  },
} as const;

function EyeIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
      <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
      <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
      <path d="m2 2 20 20" />
    </svg>
  ) : (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const { lang, setLang, t } = useI18n();
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') || '';

  const [activeMode, setActiveMode] = useState<'login' | 'signup'>(mode);
  const [identifier, setIdentifier] = useState('');
  const [signinPassword, setSigninPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);

  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);

  const [showSigninPw, setShowSigninPw] = useState(false);
  const [showSignupPw, setShowSignupPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNote, setInfoNote] = useState<string | null>(null);

  useEffect(() => {
    setActiveMode(mode);
    setError(null);
    setInfoNote(null);
  }, [mode]);

  const copy = AUTH_COPY[lang];

  function go(user: User) {
    setUser(user);
    if (next && next.startsWith('/')) navigate(next);
    else navigate(user.role === 'admin' ? '/admin' : '/assistant');
  }

  function switchMode(target: 'login' | 'signup') {
    setActiveMode(target);
    setError(null);
    setInfoNote(null);
    navigate(`${target === 'login' ? '/login' : '/signup'}${next ? `?next=${encodeURIComponent(next)}` : ''}`, { replace: true });
  }

  function formatAuthError(err: unknown, fallback: string): string {
    if (err instanceof ApiError) {
      if (err.status >= 500 && err.message === 'Something went wrong. Please try again.') {
        return copy.err_server_unreachable;
      }
      return err.message;
    }
    return fallback;
  }

  async function submitLogin(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfoNote(null);

    const trimmedId = identifier.trim();
    if (!trimmedId) {
      setError(copy.err_identifier);
      return;
    }
    if (!signinPassword) {
      setError(copy.err_password_req);
      return;
    }

    setBusy(true);
    try {
      const data = await api<{ user: User }>('/auth/login', {
        method: 'POST',
        body: { email: trimmedId, password: signinPassword },
      });
      go(data.user);
    } catch (err) {
      setError(formatAuthError(err, 'Something went wrong. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function submitSignup(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfoNote(null);

    if (name.trim().length < 2) {
      setError(copy.err_name);
      return;
    }
    if (mobile.trim().length < 7) {
      setError(copy.err_mobile);
      return;
    }
    if (!email.trim().includes('@')) {
      setError(copy.err_email);
      return;
    }
    if (signupPassword.length < 8) {
      setError(copy.err_password_len);
      return;
    }
    if (signupPassword !== confirmPassword) {
      setError(copy.err_confirm);
      return;
    }
    if (!termsAccepted) {
      setError(copy.err_terms);
      return;
    }

    setBusy(true);
    try {
      const data = await api<{ user: User }>('/auth/register', {
        method: 'POST',
        body: { name: name.trim(), email: email.trim(), password: signupPassword },
      });
      go(data.user);
    } catch (err) {
      setError(formatAuthError(err, 'Something went wrong. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function demoLogin(kind: 'patient' | 'admin') {
    setBusy(true);
    setError(null);
    setInfoNote(null);
    try {
      const data = await api<{ user: User }>('/auth/login', { method: 'POST', body: DEMO[kind] });
      go(data.user);
    } catch (err) {
      setError(formatAuthError(err, 'Demo sign-in failed. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  const isLogin = activeMode === 'login';

  return (
    <div className="auth-stitch">
      <div className="auth-stitch-left">
        <header className="auth-stitch-header">
          <Link to="/" className="auth-stitch-brand">
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
              <rect x="2" y="2" width="24" height="24" rx="6" stroke="currentColor" strokeWidth="2" />
              <path d="M8 10H20M14 10V20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="19" cy="18" r="2.2" fill="#4D8DFF" />
            </svg>
            <div className="auth-stitch-brand-text">
              <strong>TRACE</strong>
              <span>{copy.tagline}</span>
            </div>
          </Link>

          <div className="auth-stitch-controls">
            <div role="group" aria-label="Language" className="auth-stitch-lang">
              <button type="button" aria-pressed={lang === 'en'} className={lang === 'en' ? 'is-active' : ''} onClick={() => setLang('en')}>
                EN
              </button>
              <button type="button" aria-pressed={lang === 'hi'} className={lang === 'hi' ? 'is-active' : ''} onClick={() => setLang('hi')}>
                हिंदी
              </button>
            </div>
            <ThemeToggle />
          </div>
        </header>

        <main className="auth-stitch-main">
          <div className="auth-stitch-heading">
            <h1>{isLogin ? copy.heading_signin : copy.heading_signup}</h1>
            <p>{copy.subtitle}</p>
          </div>

          <div role="tablist" aria-label="Authentication mode" className="auth-stitch-tabs">
            <button
              type="button"
              role="tab"
              id="tab-signin"
              aria-selected={isLogin}
              aria-controls="panel-signin"
              className={isLogin ? 'is-active' : ''}
              onClick={() => switchMode('login')}
            >
              {copy.tab_signin}
            </button>
            <button
              type="button"
              role="tab"
              id="tab-signup"
              aria-selected={!isLogin}
              aria-controls="panel-signup"
              className={!isLogin ? 'is-active' : ''}
              onClick={() => switchMode('signup')}
            >
              {copy.tab_signup}
            </button>
          </div>

          {infoNote ? (
            <div role="status" aria-live="polite" className="auth-stitch-info">
              {infoNote}
            </div>
          ) : null}

          <ErrorNote message={error} />

          {isLogin ? (
            <form id="panel-signin" role="tabpanel" aria-labelledby="tab-signin" className="auth-stitch-form" onSubmit={submitLogin} noValidate>
              <div className="auth-stitch-field">
                <label htmlFor="signin-identifier">{copy.label_identifier}</label>
                <input
                  id="signin-identifier"
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  placeholder={copy.placeholder_identifier}
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    if (error) setError(null);
                  }}
                  required
                />
              </div>

              <div className="auth-stitch-field">
                <div className="auth-stitch-label-row">
                  <label htmlFor="signin-password">{copy.label_password}</label>
                  <button
                    type="button"
                    className="auth-stitch-forgot"
                    onClick={() => setInfoNote(copy.forgot_notice)}
                  >
                    {copy.forgot_password}
                  </button>
                </div>
                <div className="auth-stitch-pw-wrap">
                  <input
                    id="signin-password"
                    name="password"
                    type={showSigninPw ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder={copy.placeholder_password}
                    value={signinPassword}
                    onChange={(e) => {
                      setSigninPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    required
                  />
                  <button
                    type="button"
                    className="auth-stitch-eye"
                    aria-label={showSigninPw ? copy.hide_password : copy.show_password}
                    aria-pressed={showSigninPw}
                    onClick={() => setShowSigninPw((v) => !v)}
                  >
                    <EyeIcon visible={showSigninPw} />
                  </button>
                </div>
              </div>

              <label className="auth-stitch-check">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span>{copy.remember_me}</span>
              </label>

              <button type="submit" className="auth-stitch-submit" disabled={busy}>
                {busy ? t('loading') : copy.btn_signin}
              </button>
            </form>
          ) : (
            <form id="panel-signup" role="tabpanel" aria-labelledby="tab-signup" className="auth-stitch-form" onSubmit={submitSignup} noValidate>
              <div className="auth-stitch-field">
                <label htmlFor="signup-name">{copy.label_fullname}</label>
                <input
                  id="signup-name"
                  name="fullname"
                  type="text"
                  autoComplete="name"
                  placeholder={copy.placeholder_fullname}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  minLength={2}
                />
              </div>

              <div className="auth-stitch-row">
                <div className="auth-stitch-field">
                  <label htmlFor="signup-mobile">{copy.label_mobile}</label>
                  <input
                    id="signup-mobile"
                    name="mobile"
                    type="tel"
                    autoComplete="tel"
                    placeholder={copy.placeholder_mobile}
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    required
                  />
                </div>
                <div className="auth-stitch-field">
                  <label htmlFor="signup-email">{copy.label_email}</label>
                  <input
                    id="signup-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder={copy.placeholder_email}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="auth-stitch-field">
                <label htmlFor="signup-password">{copy.label_password}</label>
                <div className="auth-stitch-pw-wrap">
                  <input
                    id="signup-password"
                    name="password"
                    type={showSignupPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder={copy.placeholder_new_password}
                    value={signupPassword}
                    onChange={(e) => setSignupPassword(e.target.value)}
                    required
                    minLength={8}
                  />
                  <button
                    type="button"
                    className="auth-stitch-eye"
                    aria-label={showSignupPw ? copy.hide_password : copy.show_password}
                    aria-pressed={showSignupPw}
                    onClick={() => setShowSignupPw((v) => !v)}
                  >
                    <EyeIcon visible={showSignupPw} />
                  </button>
                </div>
              </div>

              <div className="auth-stitch-field">
                <label htmlFor="signup-confirm">{copy.label_confirm}</label>
                <div className="auth-stitch-pw-wrap">
                  <input
                    id="signup-confirm"
                    name="confirm_password"
                    type={showConfirmPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder={copy.placeholder_confirm}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="auth-stitch-eye"
                    aria-label={showConfirmPw ? copy.hide_password : copy.show_password}
                    aria-pressed={showConfirmPw}
                    onClick={() => setShowConfirmPw((v) => !v)}
                  >
                    <EyeIcon visible={showConfirmPw} />
                  </button>
                </div>
              </div>

              <label className="auth-stitch-check auth-stitch-check-top">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  required
                />
                <span>{copy.terms_consent}</span>
              </label>

              <button type="submit" className="auth-stitch-submit" disabled={busy}>
                {busy ? t('loading') : copy.btn_signup}
              </button>
            </form>
          )}

          <div className="auth-stitch-demo">
            <p className="auth-stitch-demo-title">{t('demoNote')}</p>
            <div className="auth-stitch-demo-actions">
              <button type="button" className="auth-stitch-demo-btn" disabled={busy} onClick={() => demoLogin('patient')}>
                {t('demoPatient')}
              </button>
              <button type="button" className="auth-stitch-demo-btn" disabled={busy} onClick={() => demoLogin('admin')}>
                {t('demoAdmin')}
              </button>
            </div>
            <p className="auth-stitch-demo-hint">patient@trace.demo / admin@trace.demo</p>
          </div>
        </main>

        <footer className="auth-stitch-footer">
          <span>{copy.footer_org}</span>
          <div className="auth-stitch-footer-links">
            <Link to="/sources">{copy.link_privacy}</Link>
            <Link to="/model-card">{copy.link_terms}</Link>
          </div>
        </footer>
      </div>

      <aside aria-label="About TRACE" className="auth-stitch-right">
        <svg className="auth-stitch-grid-bg" viewBox="0 0 600 900" fill="none" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" y1="180" x2="600" y2="180" stroke="currentColor" strokeWidth="1" />
          <line x1="0" y1="540" x2="600" y2="540" stroke="currentColor" strokeWidth="1" />
          <line x1="180" y1="0" x2="180" y2="900" stroke="currentColor" strokeWidth="1" />
          <line x1="480" y1="0" x2="480" y2="900" stroke="currentColor" strokeWidth="1" />
          <circle cx="480" cy="180" r="96" stroke="currentColor" strokeWidth="1" />
        </svg>

        <div className="auth-stitch-story">
          <span className="auth-stitch-story-mark">TRACE</span>
          <h2>{copy.panel_headline}</h2>
          <p>{copy.panel_body}</p>
        </div>

        <div className="auth-stitch-preview">
          <div className="auth-stitch-preview-head">
            <div>
              <span className="auth-stitch-preview-kicker">{copy.preview_procedure_label}</span>
              <p className="auth-stitch-preview-title">{copy.preview_procedure}</p>
            </div>
            <span className="auth-stitch-preview-loc">{copy.preview_location}</span>
          </div>

          <div className="auth-stitch-preview-range">
            <span>{copy.preview_range_label}</span>
            <p>₹1,20,000 – ₹2,40,000</p>
          </div>

          <div className="auth-stitch-preview-lines">
            <div>
              <span>{copy.preview_line_1}</span>
              <strong>₹42,000 – ₹82,000</strong>
            </div>
            <div>
              <span>{copy.preview_line_2}</span>
              <strong>₹46,000 – ₹88,000</strong>
            </div>
            <div>
              <span>{copy.preview_line_3}</span>
              <strong>₹32,000 – ₹70,000</strong>
            </div>
          </div>

          <p className="auth-stitch-preview-foot">{copy.preview_disclaimer}</p>
        </div>

        <p className="auth-stitch-story-foot">{copy.tagline}</p>
      </aside>
    </div>
  );
}
