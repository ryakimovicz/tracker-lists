import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { apiClient } from '../api/client';
import { useTranslation } from '../context/LanguageContext';

interface DegradedService {
  category: string;
  label_es: string;
  label_en: string;
  since: string;
}

const DISMISS_KEY = 'pathd_service_status_dismissed';

export const ServiceStatusBanner: React.FC = () => {
  const { language } = useTranslation();
  const isEs = language === 'es';
  const [degraded, setDegraded] = useState<DegradedService[]>([]);
  const [dismissedSig, setDismissedSig] = useState<string>(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    let active = true;
    const fetchStatus = async () => {
      try {
        const res = await apiClient.get('/search/service-status');
        if (active && Array.isArray(res.data?.degraded)) {
          setDegraded(res.data.degraded);
        }
      } catch {
        // Silent fail — never disturb the user on polling error
      }
    };
    fetchStatus();
    const timer = window.setInterval(fetchStatus, 5 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const effectiveDegraded: DegradedService[] = degraded;

  if (!effectiveDegraded.length) return null;

  const signature = effectiveDegraded
    .map((d) => `${d.category}:${d.since}`)
    .sort()
    .join('|');

  if (dismissedSig === signature) return null;

  const labels = effectiveDegraded.map((d) => (isEs ? d.label_es : d.label_en)).join(', ');

  const handleDismiss = () => {
    setDismissedSig(signature);
    try {
      sessionStorage.setItem(DISMISS_KEY, signature);
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div className="service-status-banner-wrap">
      <div
        role="status"
        style={{
          pointerEvents: 'auto',
          width: 'max-content',
          maxWidth: 'min(560px, calc(100vw - 2rem))',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.65rem',
          padding: '0.65rem 0.9rem',
          borderRadius: '12px',
          background: 'rgba(28, 22, 12, 0.94)',
          border: '1px solid rgba(245, 158, 11, 0.45)',
          boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
          backdropFilter: 'blur(12px)',
          color: '#fef3c7',
          fontSize: '0.82rem',
          lineHeight: 1.35,
          boxSizing: 'border-box',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
          <AlertTriangle size={16} color="#f59e0b" style={{ flexShrink: 0 }} />
          <span>
            {isEs
              ? `Servicios con demoras temporales: ${labels}. Ya estamos monitoreándolo.`
              : `Services experiencing temporary delays: ${labels}. We are monitoring it.`}
          </span>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label={isEs ? 'Cerrar aviso' : 'Dismiss notice'}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'rgba(254, 243, 199, 0.7)',
            cursor: 'pointer',
            padding: '0.2rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
};
