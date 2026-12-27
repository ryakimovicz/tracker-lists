import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Monitor, Move, Crown, Trash2 } from 'lucide-react';
import { BackgroundSelectorModal } from './BackgroundSelectorModal';
import { ConfirmModal } from './ConfirmModal';

interface GuideBackgroundPickerProps {
  backgroundUrl: string | null;
  onChange: (url: string | null) => void;
  onReposition?: () => void;
  onOpenModal?: () => void;
  currentUser: any;
  language: string;
  compact?: boolean;
  variant?: 'default' | 'card';
  hidePremiumBadge?: boolean;
}

export const GuideBackgroundPicker: React.FC<GuideBackgroundPickerProps> = ({
  backgroundUrl,
  onChange,
  onReposition,
  onOpenModal,
  language,
  compact = false,
  variant = 'default',
  hidePremiumBadge = false,
}) => {
  const [localOpen, setLocalOpen] = useState(false);
  const [showConfirmRemove, setShowConfirmRemove] = useState(false);
  const pushedHistoryRef = useRef(false);
  const isOpen = !onOpenModal && localOpen;

  const handleTriggerOpen = () => {
    if (onOpenModal) {
      onOpenModal();
      return;
    }
    if (!localOpen) {
      window.history.pushState({ ...(window.history.state || {}), guideBgPickerOpen: true }, '');
      pushedHistoryRef.current = true;
      setLocalOpen(true);
    }
  };

  const handleCloseModal = () => {
    if (!localOpen) return;
    setLocalOpen(false);
    if (pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      window.history.back();
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onPopState = () => {
      if (window.history.state?.guideBgPickerOpen) return;
      pushedHistoryRef.current = false;
      setLocalOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isOpen]);

  const modalPortal = onOpenModal
    ? null
    : createPortal(
        <BackgroundSelectorModal
          isOpen={isOpen}
          onClose={handleCloseModal}
          currentBackgroundUrl={backgroundUrl}
          onBackgroundUpdated={(newUrl) => onChange(newUrl)}
          mode="guide"
        />,
        document.body
      );

  if (compact) {
    return (
      <div
        className="guide-bg-picker-group"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          height: '38px',
          borderRadius: '10px',
          border: '1px solid var(--border-color)',
          background: 'var(--bg-tertiary)',
          overflow: 'hidden',
        }}
      >
        <button
          type="button"
          onClick={handleTriggerOpen}
          className="guide-bg-picker-btn"
          title={backgroundUrl
            ? (language === 'es' ? 'Cambiar fondo de la guía' : 'Change guide background')
            : (language === 'es' ? 'Elegir fondo de la guía' : 'Choose guide background')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem',
            height: '100%',
            padding: '0 0.85rem',
            fontSize: '0.82rem',
            fontWeight: 600,
            color: 'var(--text-primary)',
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
          }}
        >
          <Monitor size={15} color="#10b981" />
          <span>{language === 'es' ? 'Fondo' : 'Background'}</span>
          <span title="Pathd Premium" style={{ fontSize: '0.62rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.12rem 0.32rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center' }}>
            <Crown size={12} />
          </span>
        </button>
        {backgroundUrl && onReposition && (
          <button
            type="button"
            onClick={onReposition}
            className="guide-bg-picker-btn"
            title={language === 'es' ? 'Encuadrar fondo' : 'Reposition background'}
            aria-label={language === 'es' ? 'Encuadrar fondo' : 'Reposition background'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              width: '36px',
              flexShrink: 0,
              padding: 0,
              color: '#10b981',
              background: 'transparent',
              border: 'none',
              borderLeft: '1px solid var(--border-color)',
              cursor: 'pointer',
            }}
          >
            <Move size={15} />
          </button>
        )}
        {backgroundUrl && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="guide-bg-picker-delete-btn"
            title={language === 'es' ? 'Quitar fondo' : 'Remove background'}
            aria-label={language === 'es' ? 'Quitar fondo' : 'Remove background'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              width: '36px',
              flexShrink: 0,
              padding: 0,
              color: '#ef4444',
              background: 'transparent',
              border: 'none',
              borderLeft: '1px solid var(--border-color)',
              cursor: 'pointer',
            }}
          >
            <Trash2 size={15} />
          </button>
        )}
        {modalPortal}
      </div>
    );
  }

  if (variant === 'card') {
    return (
      <>
        <div
          role="button"
          tabIndex={0}
          onClick={handleTriggerOpen}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleTriggerOpen(); }}
          className={`create-guide-picker-card create-guide-picker-card-bg${backgroundUrl ? ' has-image' : ''}`}
          style={{
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          {backgroundUrl ? (
            <div className="create-guide-bg-media" style={{ width: '100%', height: '100%', position: 'relative' }}>
              <img
                src={backgroundUrl}
                alt=""
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                  pointerEvents: 'none',
                }}
              />
            </div>
          ) : (
            <div className="guide-bg-card-body" style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.4rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Monitor size={17} color="#10b981" />
                <span style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {language === 'es' ? 'Fondo' : 'Background'}
                </span>
                {!hidePremiumBadge && (
                  <span style={{ fontSize: '0.65rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.12rem 0.4rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                    <Crown size={13} />
                    PREMIUM
                  </span>
                )}
              </div>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 400, textAlign: 'center' }}>
                {language === 'es' ? 'Opcional · Puedes cambiarlo en cualquier momento' : 'Optional · You can change it anytime'}
              </span>
            </div>
          )}
          {backgroundUrl && (
            <div
              className="guide-bg-actions-bar"
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                top: '0.6rem',
                right: '0.6rem',
                zIndex: 2,
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
              }}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleTriggerOpen();
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '0.35rem 0.7rem',
                  borderRadius: '8px',
                  border: '1px solid rgba(255, 255, 255, 0.22)',
                  background: 'rgba(15, 23, 42, 0.78)',
                  backdropFilter: 'blur(6px)',
                  color: '#ffffff',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Monitor size={13} />
                <span>{language === 'es' ? 'Cambiar' : 'Change'}</span>
              </button>
              {onReposition && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onReposition();
                  }}
                  title={language === 'es' ? 'Encuadrar fondo' : 'Reposition background'}
                  aria-label={language === 'es' ? 'Encuadrar fondo' : 'Reposition background'}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.35rem 0.7rem',
                    borderRadius: '8px',
                    border: '1px solid rgba(255, 255, 255, 0.22)',
                    background: 'rgba(15, 23, 42, 0.78)',
                    backdropFilter: 'blur(6px)',
                    color: '#ffffff',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <Move size={13} />
                  <span>{language === 'es' ? 'Encuadrar' : 'Reposition'}</span>
                </button>
              )}
              <button
                type="button"
                className="is-delete"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowConfirmRemove(true);
                }}
                title={language === 'es' ? 'Quitar fondo' : 'Remove background'}
                aria-label={language === 'es' ? 'Quitar fondo' : 'Remove background'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '30px',
                  height: '30px',
                  borderRadius: '8px',
                  border: '1px solid rgba(239, 68, 68, 0.45)',
                  background: 'rgba(15, 23, 42, 0.78)',
                  backdropFilter: 'blur(6px)',
                  color: '#ef4444',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          )}
        </div>
        {modalPortal}
        <ConfirmModal
          isOpen={showConfirmRemove}
          type="danger"
          title={language === 'es' ? 'Quitar fondo' : 'Remove background'}
          message={
            language === 'es'
              ? '¿Seguro que quieres quitar el fondo de la guía? Se perderá el encuadre actual.'
              : 'Are you sure you want to remove the guide background? The current framing will be lost.'
          }
          confirmText={language === 'es' ? 'Quitar' : 'Remove'}
          cancelText={language === 'es' ? 'Cancelar' : 'Cancel'}
          onConfirm={() => {
            setShowConfirmRemove(false);
            onChange(null);
          }}
          onClose={() => setShowConfirmRemove(false)}
        />
      </>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-start' }}>
      <label style={{ fontSize: '0.9rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
        <Monitor size={15} color="#10b981" /> {language === 'es' ? 'Fondo' : 'Background'}
        <span style={{ fontSize: '0.65rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.15rem 0.45rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
          <Crown size={13} />
          PREMIUM
        </span>
      </label>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <button
          type="button"
          onClick={handleTriggerOpen}
          className="btn-secondary"
          style={{ fontSize: '0.82rem', padding: '0.35rem 0.85rem' }}
        >
          {backgroundUrl
            ? (language === 'es' ? 'Cambiar' : 'Change')
            : (language === 'es' ? 'Elegir fondo' : 'Choose background')}
        </button>
        {backgroundUrl && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="btn-secondary"
            title={language === 'es' ? 'Quitar fondo' : 'Remove background'}
            aria-label={language === 'es' ? 'Quitar fondo' : 'Remove background'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '32px',
              height: '32px',
              padding: 0,
              color: '#ef4444',
              borderColor: 'rgba(239, 68, 68, 0.3)',
            }}
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>

      {modalPortal}
    </div>
  );
};
