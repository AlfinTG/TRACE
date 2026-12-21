import { useEffect, useState, type ReactNode } from 'react';
import { formatINR } from '../lib/logic';

export function CountUp({ value, duration = 900, prefix = '' }: { value: number; duration?: number; prefix?: string }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (value <= 0) {
      setDisplay(0);
      return;
    }
    const reduce = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setDisplay(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(value * eased));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span>{prefix}{formatINR(display)}</span>;
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="loading-note" role="status" aria-live="polite">
      <span className="loading-mark" aria-hidden="true" />
      {label}
    </div>
  );
}

export function ErrorNote({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p className="error-note" role="alert">
      {message}
    </p>
  );
}

export function Notice({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'pearl' }) {
  return <div className={`notice ${tone === 'pearl' ? 'notice-pearl' : ''}`}>{children}</div>;
}

export function Field({ label, htmlFor, children, hint }: { label: string; htmlFor: string; children: ReactNode; hint?: string }) {
  return (
    <div className="field">
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

export function Specs({ left, right }: { left: string; right: string }) {
  return (
    <>
      <span className="spec spec-tr">{left}</span>
      <span className="spec spec-bl">{right}</span>
    </>
  );
}

export function DisclaimerLine({ children }: { children: ReactNode }) {
  return <p className="disclaimer-line">{children}</p>;
}

export function TrustDisclaimer({ lang = 'en', lastUpdated = '20 December 2026' }: { lang?: string; lastUpdated?: string }) {
  return (
    <div className="disclaimer-line" role="note">
      {lang === 'hi'
        ? `यह जानकारी केवल सामान्य मार्गदर्शन है, पेशेवर चिकित्सा सलाह का विकल्प नहीं। लागत अनुमान संकेतात्मक हैं और वास्तविक अस्पताल बिल अलग हो सकते हैं। अद्यतन: ${lastUpdated}`
        : `Healthcare information is not a substitute for professional medical advice. Cost estimates are indicative and actual hospital charges may differ. Updated: ${lastUpdated}.`}
    </div>
  );
}
