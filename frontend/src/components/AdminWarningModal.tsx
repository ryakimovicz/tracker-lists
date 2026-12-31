import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { apiClient } from '../api/client';

interface WarningModalState {
  message: string;
  date?: string | null;
  isAuto: boolean;
}

export const AdminWarningModal: React.FC = () => {
  const { user, refreshProfile } = useAuth();
  const { language } = useTranslation();
  const isEs = language === 'es';
  const [modal, setModal] = useState<WarningModalState | null>(null);

  useEffect(() => {
    if (user?.admin_warning && !user?.admin_warning_seen_at) {
      setModal({
        message: user.admin_warning,
        date: user.admin_warning_at || null,
        isAuto: true,
      });
    }
  }, [user?.admin_warning, user?.admin_warning_at, user?.admin_warning_seen_at]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string; date?: string }>).detail || {};
      const msg = (detail.message || user?.admin_warning || '').trim();
      if (!msg) return;
      setModal({
        message: msg,
        date: detail.date || user?.admin_warning_at || null,
        isAuto: false,
      });
    };
    window.addEventListener('open-admin-warning-modal', onOpen);
    return () => window.removeEventListener('open-admin-warning-modal', onOpen);
  }, [user?.admin_warning, user?.admin_warning_at]);

  const handleClose = async () => {
    const shouldAck = Boolean(user?.admin_warning && !user?.admin_warning_seen_at);
    setModal(null);
    if (shouldAck) {
      try {
        await apiClient.post('/users/me/acknowledge-warning');
        await refreshProfile();
      } catch {
        // Non-blocking
      }
    }
  };

  useEffect(() => {
    if (!modal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal]);

  if (!modal) return null;

  const formattedDate = modal.date
    ? (() => {
        try {
          return new Date(modal.date).toLocaleString(isEs ? 'es-ES' : 'en-US', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          });
        } catch {
          return null;
        }
      })()
    : null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10050,
        background: 'var(--modal-backdrop-bg, rgba(0, 0, 0, 0.72))',
        backdropFilter: 'blur(var(--modal-backdrop-blur, 6px))',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
      onClick={handleClose}
    >
      <div
        className="glass-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '440px',
          borderRadius: '16px',
          padding: '1.35rem',
          border: '1px solid rgba(239, 68, 68, 0.4)',
          background: 'var(--bg-card-solid, #121826)',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.55)',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', color: '#ef4444', fontWeight: 800, fontSize: '1.05rem' }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: '10px',
                background: 'rgba(239, 68, 68, 0.14)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={18} />
            </div>
            <span>{isEs ? 'Aviso de moderación' : 'Moderation Warning'}</span>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={isEs ? 'Cerrar' : 'Close'}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              padding: '0.25rem',
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div
          style={{
            padding: '0.9rem 1rem',
            borderRadius: '10px',
            background: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.22)',
            color: 'var(--text-primary)',
            fontSize: '0.92rem',
            lineHeight: 1.5,
            whiteSpace: 'pre-wrap',
          }}
        >
          {modal.message}
        </div>

        {formattedDate && (
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {formattedDate}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={handleClose}
            className="btn-primary"
            style={{
              padding: '0.55rem 1.25rem',
              borderRadius: '10px',
              fontSize: '0.88rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {isEs ? 'Entendido' : 'Understood'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
