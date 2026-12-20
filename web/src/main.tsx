import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/archivo';
import '@fontsource/noto-sans-devanagari/400.css';
import '@fontsource/noto-sans-devanagari/500.css';
import '@fontsource/noto-sans-devanagari/600.css';
import '@fontsource/noto-sans-devanagari/700.css';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import './fixes.css';
import App from './App';
import { LangProvider } from './i18n';
import { AuthProvider, ThemeProvider } from './state';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <LangProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </LangProvider>
      </ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* The app still works without the service worker. */
    });
  });
}

// Gentle, slightly slower smooth wheel scrolling (respects reduced motion and nested scrollers)
if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let targetY = window.scrollY;
  let currentY = window.scrollY;
  let rafId: number | null = null;

  const step = () => {
    currentY += (targetY - currentY) * 0.12;
    if (Math.abs(targetY - currentY) < 0.5) {
      window.scrollTo({ top: targetY, behavior: 'auto' });
      rafId = null;
      return;
    }
    window.scrollTo({ top: currentY, behavior: 'auto' });
    rafId = requestAnimationFrame(step);
  };

  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || Math.abs(e.deltaY) === 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('.chat-log, .leaflet-container, select, textarea, [data-native-scroll]')) return;
      e.preventDefault();
      if (rafId === null) {
        currentY = window.scrollY;
        targetY = window.scrollY;
      }
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      targetY = Math.max(0, Math.min(maxScroll, targetY + e.deltaY * 0.62));
      if (rafId === null) rafId = requestAnimationFrame(step);
    },
    { passive: false }
  );
}
