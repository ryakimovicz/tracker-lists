import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { Monitor, Move, Star, Trash2 } from 'lucide-react';
import { BackgroundSelectorModal } from './BackgroundSelectorModal';

interface GuideBackgroundPickerProps {
  backgroundUrl: string | null;
  onChange: (url: string | null) => void;
  onReposition?: () => void;
  currentUser: any;
  language: string;
  compact?: boolean;
  variant?: 'default' | 'card';
}

export const GuideBackgroundPicker: React.FC<GuideBackgroundPickerProps> = ({
  backgroundUrl,
  onChange,
  onReposition,
  language,
  compact = false,
  variant = 'default',
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [isOpen, setIsOpen] = useState(() => searchParams.get('bg') === '1');

  useEffect(() => {
    const hasBgParam = searchParams.get('bg') === '1';
    if (isOpen && !hasBgParam) {
      const next = new URLSearchParams(searchParams);
      next.set('bg', '1');
      setSearchParams(next);
    } else if (!isOpen && hasBgParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('bg');
      setSearchParams(next, { replace: true });
    }
  }, [isOpen]);

  useEffect(() => {
    if (searchParams.get('bg') !== '1' && isOpen) {
      setIsOpen(false);
    }
  }, [searchParams]);

  const modalPortal = createPortal(
    <BackgroundSelectorModal
      isOpen={isOpen}
      onClose={() => setIsOpen(false)}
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
          onClick={() => setIsOpen(true)}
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
          <span style={{ fontSize: '0.62rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.1rem 0.3rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center' }}>
            <Star size={9} fill="#f59e0b" />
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
          onClick={() => setIsOpen(true)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setIsOpen(true); }}
          className="create-guide-picker-card create-guide-picker-card-bg"
          style={{
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          {backgroundUrl && (
            <>
              <img
                src={backgroundUrl}
                alt=""
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  opacity: 0.22,
                  pointerEvents: 'none',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  top: '0.5rem',
                  right: '0.5rem',
                  zIndex: 2,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                }}
              >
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
                      justifyContent: 'center',
                      width: '28px',
                      height: '28px',
                      borderRadius: '8px',
                      border: '1px solid rgba(16, 185, 129, 0.45)',
                      background: 'rgba(15, 23, 42, 0.78)',
                      color: '#10b981',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    <Move size={13} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(null);
                  }}
                  title={language === 'es' ? 'Quitar fondo' : 'Remove background'}
                  aria-label={language === 'es' ? 'Quitar fondo' : 'Remove background'}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '28px',
                    height: '28px',
                    borderRadius: '8px',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    background: 'rgba(15, 23, 42, 0.72)',
                    color: '#ef4444',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </>
          )}
          <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Monitor size={17} color="#10b981" />
              <span style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {language === 'es' ? 'Fondo' : 'Background'}
              </span>
              <span style={{ fontSize: '0.65rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.12rem 0.35rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center' }}>
                <Star size={10} fill="#f59e0b" />
              </span>
            </div>
            <span style={{ fontSize: '0.8rem', color: backgroundUrl ? '#10b981' : 'var(--text-muted)', fontWeight: backgroundUrl ? 600 : 400 }}>
              {backgroundUrl
                ? (language === 'es' ? 'Fondo elegido · Cambiar' : 'Selected · Change')
                : (language === 'es' ? '(Opcional)' : '(Optional)')}
            </span>
          </div>
        </div>
        {modalPortal}
      </>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-start' }}>
      <label style={{ fontSize: '0.9rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
        <Monitor size={15} color="#10b981" /> {language === 'es' ? 'Fondo' : 'Background'}
        <span style={{ fontSize: '0.65rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.15rem 0.35rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center' }}>
          <Star size={10} fill="#f59e0b" />
        </span>
      </label>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <button
          type="button"
          onClick={() => setIsOpen(true)}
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
