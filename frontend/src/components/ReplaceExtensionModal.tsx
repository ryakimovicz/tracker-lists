import React, { useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { Crown, RefreshCw, X, Loader2 } from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';

interface ReplaceExtensionModalProps {
  isOpen: boolean;
  activeTitle: string;
  targetTitle: string;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirmReplace: () => void;
  onViewPremium: () => void;
}

export const ReplaceExtensionModal: React.FC<ReplaceExtensionModalProps> = ({
  isOpen,
  activeTitle,
  targetTitle,
  isSubmitting = false,
  onClose,
  onConfirmReplace,
  onViewPremium,
}) => {
  const { language } = useTranslation();
  const isEs = language === 'es';
  const pushedHistoryRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Lock background page scroll while modal is open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  // History back-button + Escape close without changing the URL
  useEffect(() => {
    if (!isOpen) {
      if (pushedHistoryRef.current && window.history.state?.replaceExtModal) {
        pushedHistoryRef.current = false;
        window.history.back();
      }
      return;
    }

    if (!pushedHistoryRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), replaceExtModal: true },
        '',
        window.location.href
      );
      pushedHistoryRef.current = true;
    }

    const handlePopState = () => {
      if (pushedHistoryRef.current && !window.history.state?.replaceExtModal) {
        pushedHistoryRef.current = false;
        onCloseRef.current();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (pushedHistoryRef.current && window.history.state?.replaceExtModal) {
          pushedHistoryRef.current = false;
          window.history.back();
        }
        onCloseRef.current();
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleClose = () => {
    if (isSubmitting) return;
    if (pushedHistoryRef.current && window.history.state?.replaceExtModal) {
      pushedHistoryRef.current = false;
      window.history.back();
    }
    onClose();
  };

  const handlePremiumClick = () => {
    if (isSubmitting) return;
    if (pushedHistoryRef.current && window.history.state?.replaceExtModal) {
      pushedHistoryRef.current = false;
      window.history.back();
    }
    onClose();
    window.setTimeout(() => {
      onViewPremium();
    }, 30);
  };

  if (!isOpen) return null;

  const modalNode = (
    <div
      className="content-modal-overlay create-guide-confirm-modal-overlay"
      onClick={handleClose}
      style={{
        background: 'rgba(6, 9, 16, 0.72)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        zIndex: 10050,
      }}
    >
      <div
        className="create-guide-confirm-modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 420,
          background: 'var(--bg-card-solid, #121826)',
          borderRadius: 16,
          border: '1px solid var(--border-color)',
          boxShadow: '0 22px 48px rgba(0, 0, 0, 0.55)',
          padding: '1.25rem 1.3rem',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.95rem',
        }}
      >
        <button
          type="button"
          onClick={handleClose}
          disabled={isSubmitting}
          aria-label={isEs ? 'Cerrar' : 'Close'}
          style={{
            position: 'absolute',
            top: '0.85rem',
            right: '0.85rem',
            background: 'transparent',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            padding: '0.2rem',
            display: 'inline-flex',
          }}
        >
          <X size={18} />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', paddingRight: '1.5rem' }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: 'color-mix(in srgb, var(--accent-primary) 16%, transparent)',
              color: 'var(--accent-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <RefreshCw size={17} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {isEs ? '¿Reemplazar extensión activa?' : 'Replace active extension?'}
            </h3>
            <p style={{ margin: '0.15rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {isEs
                ? 'Tu plan permite 1 extensión activa por guía.'
                : 'Your plan allows 1 active extension per guide.'}
            </p>
          </div>
        </div>

        {/* Compact visual swap summary */}
        <div
          style={{
            background: 'var(--bg-primary)',
            border: '1px solid var(--border-color)',
            borderRadius: 12,
            padding: '0.75rem 0.9rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {isEs ? 'Activa' : 'Active'}
            </span>
            <span
              style={{
                fontSize: '0.86rem',
                fontWeight: 600,
                color: 'var(--text-secondary)',
                textDecoration: 'line-through',
                opacity: 0.85,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {activeTitle}
            </span>
          </div>
          <div style={{ height: 1, background: 'var(--border-color)', opacity: 0.6 }} />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--accent-primary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {isEs ? 'Nueva' : 'New'}
            </span>
            <span
              style={{
                fontSize: '0.88rem',
                fontWeight: 700,
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {targetTitle}
            </span>
          </div>
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={handleClose}
              disabled={isSubmitting}
              style={{ flex: 1, padding: '0.58rem 0.85rem', fontSize: '0.84rem' }}
            >
              {isEs ? 'Cancelar' : 'Cancel'}
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={onConfirmReplace}
              disabled={isSubmitting}
              style={{
                flex: 1,
                padding: '0.58rem 0.85rem',
                fontSize: '0.84rem',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.4rem',
              }}
            >
              {isSubmitting ? <Loader2 size={14} className="spin" /> : null}
              <span>{isEs ? 'Reemplazar' : 'Replace'}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={handlePremiumClick}
            disabled={isSubmitting}
            style={{
              width: '100%',
              padding: '0.52rem 0.85rem',
              borderRadius: 10,
              border: '1px solid rgba(245, 158, 11, 0.35)',
              background: 'rgba(245, 158, 11, 0.1)',
              color: '#f59e0b',
              fontSize: '0.8rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.4rem',
            }}
          >
            <Crown size={14} />
            <span>{isEs ? 'Usar varias a la vez con Premium' : 'Use multiple at once with Premium'}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return ReactDOM.createPortal(modalNode, document.body);
};
