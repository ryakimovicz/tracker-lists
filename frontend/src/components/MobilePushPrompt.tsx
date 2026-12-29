import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import {
  getCurrentDeviceSubscription,
  getNotificationPermission,
  isIOSNonStandalone,
  isPushSupported,
  subscribeDeviceToPush,
} from '../utils/pushNotifications';

const DISMISS_KEY = 'pathd_push_prompt_dismissed_at';
const DISMISS_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
const HIDDEN_PATHS = new Set([
  '/settings',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
]);

export const MobilePushPrompt: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const { language } = useTranslation();
  const location = useLocation();
  const isEs = language === 'es';

  const [visible, setVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const touchStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !user) {
      setVisible(false);
      return;
    }
    if (typeof window === 'undefined' || window.innerWidth > 768) return;
    if (HIDDEN_PATHS.has(location.pathname)) {
      setVisible(false);
      return;
    }

    if (!isPushSupported() || isIOSNonStandalone()) return;
    if (getNotificationPermission() !== 'default') return;

    try {
      const raw = localStorage.getItem(DISMISS_KEY);
      if (raw === 'never') return;
      const dismissedAt = Number(raw || '0');
      if (dismissedAt && Date.now() - dismissedAt < DISMISS_DAYS_MS) return;
    } catch {
      // ignore storage errors
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const sub = await getCurrentDeviceSubscription();
        if (!cancelled && !sub && getNotificationPermission() === 'default') {
          setVisible(true);
        }
      } catch {
        // ignore errors
      }
    }, 4000);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isAuthenticated, user, location.pathname]);

  useEffect(() => {
    if (!visible) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [visible]);

  const handleDismiss = () => {
    setVisible(false);
    setDragOffset(0);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
  };

  const handleDismissForever = () => {
    setVisible(false);
    setDragOffset(0);
    try {
      localStorage.setItem(DISMISS_KEY, 'never');
    } catch {
      // ignore storage errors
    }
  };

  const handleEnable = async () => {
    setSubmitting(true);
    try {
      await subscribeDeviceToPush();
      setVisible(false);
      setDragOffset(0);
    } catch {
      handleDismiss();
    } finally {
      setSubmitting(false);
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null) return;
    const delta = e.touches[0].clientY - touchStartYRef.current;
    if (delta > 0) {
      setDragOffset(delta);
    }
  };

  const handleTouchEnd = () => {
    if (dragOffset > 60) {
      handleDismiss();
    } else {
      setDragOffset(0);
    }
    touchStartYRef.current = null;
  };

  if (!visible) return null;

  return (
    <div
      onClick={handleDismiss}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10045,
        background: 'rgba(0, 0, 0, 0.58)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        touchAction: 'none',
        overscrollBehavior: 'contain',
      }}
    >
      <div
        role="dialog"
        aria-label={isEs ? 'Activar notificaciones' : 'Enable notifications'}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          width: '100%',
          background: 'var(--bg-primary)',
          borderTop: '1px solid var(--border-color)',
          borderRadius: '20px 20px 0 0',
          padding: '0.65rem 1.25rem calc(1.25rem + env(safe-area-inset-bottom, 0px))',
          boxShadow: '0 -12px 36px rgba(0, 0, 0, 0.5)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '0.9rem',
          transform: `translateY(${dragOffset}px)`,
          transition: touchStartYRef.current === null ? 'transform 0.2s ease' : 'none',
          boxSizing: 'border-box',
          touchAction: 'none',
          overscrollBehavior: 'contain',
        }}
      >
        {/* Drag handle */}
        <div
          style={{
            width: '40px',
            height: '4px',
            borderRadius: '999px',
            background: 'rgba(255, 255, 255, 0.22)',
            marginBottom: '0.15rem',
          }}
        />

        {/* Icon */}
        <div
          style={{
            width: '50px',
            height: '50px',
            borderRadius: '14px',
            background: 'color-mix(in srgb, var(--accent-primary) 16%, transparent)',
            border: '1px solid color-mix(in srgb, var(--accent-primary) 38%, transparent)',
            color: 'var(--accent-primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Bell size={24} />
        </div>

        {/* Copy */}
        <div style={{ textAlign: 'center', maxWidth: '320px' }}>
          <div style={{ fontSize: '1.08rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.25 }}>
            {isEs ? '¿Activar notificaciones?' : 'Enable notifications?'}
          </div>
          <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.45, marginTop: '0.35rem' }}>
            {isEs
              ? 'Entérate al instante de nuevos episodios, estrenos y actividad social.'
              : 'Get instant alerts for new episodes, releases, and social activity.'}
          </div>
        </div>

        {/* Full-width stacked actions */}
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0.55rem', marginTop: '0.15rem' }}>
          <button
            type="button"
            className="btn-primary"
            disabled={submitting}
            onClick={handleEnable}
            style={{
              width: '100%',
              minHeight: '46px',
              borderRadius: '12px',
              fontSize: '0.94rem',
              fontWeight: 700,
              justifyContent: 'center',
            }}
          >
            {submitting ? (isEs ? 'Activando...' : 'Enabling...') : (isEs ? 'Activar' : 'Enable')}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={submitting}
            onClick={handleDismiss}
            style={{
              width: '100%',
              minHeight: '46px',
              borderRadius: '12px',
              fontSize: '0.92rem',
              fontWeight: 600,
              justifyContent: 'center',
            }}
          >
            {isEs ? 'Más tarde' : 'Later'}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleDismissForever}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              fontSize: '0.82rem',
              padding: '0.45rem 0',
              cursor: 'pointer',
              alignSelf: 'center',
              textDecoration: 'underline',
            }}
          >
            {isEs ? 'No volver a mostrar' : "Don't show again"}
          </button>
        </div>
      </div>
    </div>
  );
};
