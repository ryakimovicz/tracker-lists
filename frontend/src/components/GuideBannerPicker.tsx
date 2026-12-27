import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Image as ImageIcon, Move, Crown, Trash2, Check, RotateCcw, X } from 'lucide-react';
import { BannerSelectorModal } from './BannerSelectorModal';
import { RepositionableBanner } from './RepositionableBanner';
import { ConfirmModal } from './ConfirmModal';

interface GuideBannerPickerProps {
  bannerUrl: string | null;
  onChange: (url: string | null, itemType?: string | null) => void;
  currentUser: any;
  language: string;
  variant?: 'default' | 'cover';
  bannerPosition?: string | null;
  onPositionChange?: (position: string) => void;
  isRepositioning?: boolean;
  onToggleReposition?: () => void;
  accentColor?: string;
  showLabel?: boolean;
  hidePremiumBadge?: boolean;
}

export const GuideBannerPicker: React.FC<GuideBannerPickerProps> = ({
  bannerUrl,
  onChange,
  language,
  variant = 'default',
  bannerPosition,
  onPositionChange,
  isRepositioning = false,
  onToggleReposition,
  accentColor,
  showLabel = false,
  hidePremiumBadge = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [localRepositioning, setLocalRepositioning] = useState(false);
  const [showConfirmRemove, setShowConfirmRemove] = useState(false);
  const pushedHistoryRef = useRef(false);
  const initialBannerPosRef = useRef<string>('50% 50%');

  const openModal = () => {
    if (!isOpen) {
      window.history.pushState({ ...(window.history.state || {}), guideBannerPickerOpen: true }, '');
      pushedHistoryRef.current = true;
      setIsOpen(true);
    }
  };

  const closeModal = () => {
    if (!isOpen) return;
    setIsOpen(false);
    if (pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      window.history.back();
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onPopState = () => {
      if (window.history.state?.guideBannerPickerOpen) return;
      pushedHistoryRef.current = false;
      setIsOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isOpen]);

  const activeRepositioning = onToggleReposition ? isRepositioning : localRepositioning;
  const toggleReposition = () => {
    if (!activeRepositioning) {
      initialBannerPosRef.current = bannerPosition || '50% 50%';
    }
    if (onToggleReposition) {
      onToggleReposition();
    } else {
      setLocalRepositioning((prev) => !prev);
    }
  };
  const finishReposition = () => {
    if (onToggleReposition) {
      if (isRepositioning) onToggleReposition();
    } else {
      setLocalRepositioning(false);
    }
  };

  const confirmRemoveModal = (
    <ConfirmModal
      isOpen={showConfirmRemove}
      type="danger"
      title={language === 'es' ? 'Quitar portada' : 'Remove cover'}
      message={
        language === 'es'
          ? '¿Seguro que quieres quitar la portada de la guía? Se perderá el encuadre actual.'
          : 'Are you sure you want to remove the guide cover? The current framing will be lost.'
      }
      confirmText={language === 'es' ? 'Quitar' : 'Remove'}
      cancelText={language === 'es' ? 'Cancelar' : 'Cancel'}
      onConfirm={() => {
        setShowConfirmRemove(false);
        finishReposition();
        onChange(null, null);
      }}
      onClose={() => setShowConfirmRemove(false)}
    />
  );

  if (variant === 'cover') {
    return (
      <div style={{ width: '100%' }}>
        {bannerUrl ? (
          <div
            className="create-guide-cover-slot has-image"
            onClick={() => { if (!activeRepositioning) openModal(); }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (!activeRepositioning && (e.key === 'Enter' || e.key === ' ')) openModal(); }}
          >
            <div className="create-guide-cover-media" style={{ width: '100%', height: '100%', position: 'relative' }}>
              <RepositionableBanner
                src={bannerUrl}
                alt="Guide banner"
                position={bannerPosition}
                isRepositioning={activeRepositioning}
                onChangePosition={(pos) => onPositionChange?.(pos)}
                onDone={finishReposition}
                onCancel={() => {
                  onPositionChange?.(initialBannerPosRef.current);
                  finishReposition();
                }}
                hideOverlayControls
                language={language}
                accentColor={accentColor || '#8b5cf6'}
                style={{ width: '100%', height: '100%' }}
              />
            </div>
            {activeRepositioning && (
              <div
                className="guide-cover-actions-bar is-repositioning"
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  bottom: '0.6rem',
                  right: '0.6rem',
                  display: 'flex',
                  gap: '0.4rem',
                  zIndex: 2,
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    onPositionChange?.(initialBannerPosRef.current);
                    finishReposition();
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.35rem',
                    padding: '0.35rem 0.7rem',
                    borderRadius: '8px',
                    border: '1px solid rgba(255, 255, 255, 0.22)',
                    background: 'rgba(15, 23, 42, 0.85)',
                    backdropFilter: 'blur(6px)',
                    color: '#f1f5f9',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <X size={13} />
                  {language === 'es' ? 'Cancelar' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => onPositionChange?.('50% 50%')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.35rem',
                    padding: '0.35rem 0.7rem',
                    borderRadius: '8px',
                    border: '1px solid rgba(255, 255, 255, 0.22)',
                    background: 'rgba(15, 23, 42, 0.85)',
                    backdropFilter: 'blur(6px)',
                    color: '#f1f5f9',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <RotateCcw size={13} />
                  {language === 'es' ? 'Centrar' : 'Reset'}
                </button>
                <button
                  type="button"
                  className="is-primary"
                  onClick={finishReposition}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.35rem',
                    padding: '0.35rem 0.8rem',
                    borderRadius: '8px',
                    border: '1px solid rgba(255, 255, 255, 0.22)',
                    background: accentColor || '#8b5cf6',
                    color: '#ffffff',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <Check size={13} />
                  {language === 'es' ? 'Listo' : 'Done'}
                </button>
              </div>
            )}
            {!activeRepositioning && (
              <div
                className="guide-cover-actions-bar"
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  top: '0.6rem',
                  right: '0.6rem',
                  display: 'flex',
                  gap: '0.4rem',
                  zIndex: 2,
                }}
              >
                <button
                  type="button"
                  onClick={() => openModal()}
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
                  <ImageIcon size={13} />
                  {language === 'es' ? 'Cambiar' : 'Change'}
                </button>
                {onPositionChange && (
                  <button
                    type="button"
                    onClick={toggleReposition}
                    aria-label={language === 'es' ? 'Reposicionar portada' : 'Reposition cover'}
                    title={language === 'es' ? 'Reposicionar portada' : 'Reposition cover'}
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
                    {language === 'es' ? 'Encuadrar' : 'Reposition'}
                  </button>
                )}
                <button
                  type="button"
                  className="is-delete"
                  onClick={() => setShowConfirmRemove(true)}
                  aria-label={language === 'es' ? 'Quitar portada' : 'Remove cover'}
                  title={language === 'es' ? 'Quitar portada' : 'Remove cover'}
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
        ) : (
          <button
            type="button"
            className="create-guide-cover-slot"
            onClick={() => openModal()}
          >
            <ImageIcon size={24} style={{ color: '#8b5cf6', opacity: 0.95 }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <span style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {language === 'es' ? 'Portada' : 'Cover'}
              </span>
              {!hidePremiumBadge && (
                <span style={{ fontSize: '0.65rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.15rem 0.4rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                  <Crown size={13} />
                  PREMIUM
                </span>
              )}
            </div>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {language === 'es' ? 'Opcional · Puedes cambiarla en cualquier momento' : 'Optional · You can change it anytime'}
            </span>
          </button>
        )}

        {createPortal(
          <BannerSelectorModal
            isOpen={isOpen}
            onClose={() => closeModal()}
            currentBannerUrl={bannerUrl}
            onBannerUpdated={(newUrl) => onChange(newUrl, null)}
            mode="guide"
          />,
          document.body
        )}
        {confirmRemoveModal}
      </div>
    );
  }

  return (
    <div className="guide-banner-picker-wrapper" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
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
          onClick={() => openModal()}
          className="guide-bg-picker-btn"
          title={bannerUrl
            ? (language === 'es' ? 'Cambiar portada' : 'Change cover')
            : (language === 'es' ? 'Elegir portada' : 'Choose cover')}
          aria-label={bannerUrl
            ? (language === 'es' ? 'Cambiar portada' : 'Change cover')
            : (language === 'es' ? 'Elegir portada' : 'Choose cover')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.4rem',
            height: '100%',
            padding: '0 0.75rem',
            color: 'var(--text-primary)',
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
          }}
        >
          <ImageIcon size={showLabel ? 15 : 17} color="#8b5cf6" />
          {showLabel && (
            <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>
              {language === 'es' ? 'Portada' : 'Cover'}
            </span>
          )}
          <span title="Pathd Premium" style={{ fontSize: '0.62rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.12rem 0.32rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center' }}>
            <Crown size={12} />
          </span>
        </button>
        {bannerUrl && onToggleReposition && (
          <button
            type="button"
            onClick={toggleReposition}
            className="guide-bg-picker-btn"
            title={activeRepositioning
              ? (language === 'es' ? 'Terminar encuadre' : 'Finish repositioning')
              : (language === 'es' ? 'Reposicionar portada' : 'Reposition cover')}
            aria-label={activeRepositioning
              ? (language === 'es' ? 'Terminar encuadre' : 'Finish repositioning')
              : (language === 'es' ? 'Reposicionar portada' : 'Reposition cover')}
            aria-pressed={activeRepositioning}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '38px',
              flexShrink: 0,
              height: '100%',
              padding: 0,
              color: activeRepositioning ? '#ffffff' : 'var(--text-primary)',
              background: activeRepositioning ? (accentColor || '#8b5cf6') : 'transparent',
              border: 'none',
              borderLeft: '1px solid var(--border-color)',
              cursor: 'pointer',
            }}
          >
            <Move size={16} />
          </button>
        )}
        {bannerUrl && (
          <button
            type="button"
            onClick={() => onChange(null, null)}
            className="guide-bg-picker-delete-btn"
            title={language === 'es' ? 'Quitar portada' : 'Remove cover'}
            aria-label={language === 'es' ? 'Quitar portada' : 'Remove cover'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '38px',
              flexShrink: 0,
              height: '100%',
              padding: 0,
              color: '#ef4444',
              background: 'transparent',
              border: 'none',
              borderLeft: '1px solid var(--border-color)',
              cursor: 'pointer',
            }}
          >
            <Trash2 size={17} />
          </button>
        )}
      </div>

      {createPortal(
        <BannerSelectorModal
          isOpen={isOpen}
          onClose={() => closeModal()}
          currentBannerUrl={bannerUrl}
          onBannerUpdated={(newUrl) => onChange(newUrl, null)}
          mode="guide"
        />,
        document.body
      )}
    </div>
  );
};
