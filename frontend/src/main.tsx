import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import * as Sentry from '@sentry/react'

const sentryDsn = import.meta.env.VITE_SENTRY_DSN;
if (sentryDsn && import.meta.env.PROD) {
  Sentry.init({
    dsn: sentryDsn,
    environment: import.meta.env.MODE,
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({
        maskAllText: false,
        blockAllMedia: false,
      }),
    ],
    tracesSampleRate: import.meta.env.PROD ? 0.1 : 1.0,
    replaysSessionSampleRate: 0.1,
    replaysOnErrorSampleRate: 1.0,
  });
}

// Prevent any modal backdrop from closing when a pointer drag starts inside the modal
// and is released outside on the overlay (while still allowing direct backdrop clicks).
if (typeof document !== 'undefined') {
  let lastPointerDownTarget: EventTarget | null = null;
  document.addEventListener(
    'pointerdown',
    (e) => {
      lastPointerDownTarget = e.target;
    },
    true
  );
  document.addEventListener(
    'mousedown',
    (e) => {
      lastPointerDownTarget = e.target;
    },
    true
  );
  document.addEventListener(
    'click',
    (e) => {
      const downTarget = lastPointerDownTarget;
      lastPointerDownTarget = null;
      if (!e.isTrusted || !(e.target instanceof HTMLElement) || !downTarget || downTarget === e.target) {
        return;
      }
      const el = e.target;
      const isKnownOverlay =
        el.classList.contains('confirm-modal-overlay') ||
        el.classList.contains('content-modal-overlay') ||
        el.classList.contains('report-modal-overlay') ||
        el.classList.contains('modal-overlay');
      let isFullScreenFixed = false;
      if (!isKnownOverlay) {
        const cs = window.getComputedStyle(el);
        isFullScreenFixed =
          cs.position === 'fixed' &&
          el.clientWidth >= window.innerWidth * 0.8 &&
          el.clientHeight >= window.innerHeight * 0.8;
      }
      if ((isKnownOverlay || isFullScreenFixed) && downTarget instanceof Node && el.contains(downTarget)) {
        e.stopPropagation();
        e.preventDefault();
      }
    },
    true
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Register lightweight Service Worker for PWA installability
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('ServiceWorker registration error:', err);
    });
  });
}

