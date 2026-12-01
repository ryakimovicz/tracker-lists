import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { Image as ImageIcon, Star, Trash2 } from 'lucide-react';
import { BannerSelectorModal } from './BannerSelectorModal';

interface GuideBannerPickerProps {
  bannerUrl: string | null;
  onChange: (url: string | null, itemType?: string | null) => void;
  currentUser: any;
  language: string;
  variant?: 'default' | 'cover';
}

export const GuideBannerPicker: React.FC<GuideBannerPickerProps> = ({
  bannerUrl,
  onChange,
  language,
  variant = 'default',
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [isOpen, setIsOpen] = useState(() => searchParams.get('cover') === '1');

  useEffect(() => {
    const hasCoverParam = searchParams.get('cover') === '1';
    if (isOpen && !hasCoverParam) {
      const next = new URLSearchParams(searchParams);
      next.set('cover', '1');
      setSearchParams(next);
    } else if (!isOpen && hasCoverParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('cover');
      setSearchParams(next, { replace: true });
    }
  }, [isOpen]);

  useEffect(() => {
    if (searchParams.get('cover') !== '1' && isOpen) {
      setIsOpen(false);
    }
  }, [searchParams]);

  if (variant === 'cover') {
    return (
      <div style={{ width: '100%' }}>
        {bannerUrl ? (
          <div
            className="create-guide-cover-slot has-image"
            onClick={() => setIsOpen(true)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setIsOpen(true); }}
          >
            <img src={bannerUrl} alt="Guide banner" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            <div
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
                onClick={() => setIsOpen(true)}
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
              <button
                type="button"
                onClick={() => onChange(null, null)}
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
          </div>
        ) : (
          <button
            type="button"
            className="create-guide-cover-slot"
            onClick={() => setIsOpen(true)}
          >
            <ImageIcon size={24} style={{ color: '#8b5cf6', opacity: 0.95 }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <span style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {language === 'es' ? 'Portada' : 'Cover'}
              </span>
              <span style={{ fontSize: '0.65rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.15rem 0.35rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center' }}>
                <Star size={10} fill="#f59e0b" />
              </span>
            </div>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {language === 'es' ? 'Opcional · Puedes cambiarla en cualquier momento' : 'Optional · You can change it anytime'}
            </span>
          </button>
        )}

        {createPortal(
          <BannerSelectorModal
            isOpen={isOpen}
            onClose={() => setIsOpen(false)}
            currentBannerUrl={bannerUrl}
            onBannerUpdated={(newUrl) => onChange(newUrl, null)}
            mode="guide"
          />,
          document.body
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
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
          <ImageIcon size={17} color="#8b5cf6" />
          <span style={{ fontSize: '0.62rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.1rem 0.3rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center' }}>
            <Star size={9} fill="#f59e0b" />
          </span>
        </button>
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
          onClose={() => setIsOpen(false)}
          currentBannerUrl={bannerUrl}
          onBannerUpdated={(newUrl) => onChange(newUrl, null)}
          mode="guide"
        />,
        document.body
      )}
    </div>
  );
};
