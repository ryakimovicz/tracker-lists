import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Palette, Crown, Check, X } from 'lucide-react';
import { PROFILE_THEME_COLORS, findProfileThemeColor } from '../utils/profileThemes';
import { canCustomizeColor } from '../utils/planPermissions';
import { useTheme } from '../context/ThemeContext';

interface GuideAccentColorPickerProps {
  accentColor: string | null;
  onChange: (colorId: string | null) => void;
  currentUser: any;
  language: string;
  compact?: boolean;
  variant?: 'default' | 'card';
  onRequirePro?: () => void;
  hidePremiumBadge?: boolean;
}

export const GuideAccentColorPicker: React.FC<GuideAccentColorPickerProps> = ({
  accentColor,
  onChange,
  currentUser,
  language,
  compact = false,
  variant = 'default',
  onRequirePro,
  hidePremiumBadge = false,
}) => {
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';
  const [isOpen, setIsOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const pushedHistoryRef = useRef<boolean>(false);

  const closePicker = () => {
    setIsOpen(false);
    if (pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      if (window.history.state?.guideColorPicker) {
        window.history.back();
      }
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    if (!pushedHistoryRef.current) {
      const nextState = { ...(window.history.state || {}), guideColorPicker: true };
      window.history.pushState(nextState, '');
      pushedHistoryRef.current = true;
    }

    const handlePopState = () => {
      if (window.history.state?.guideColorPicker) return;
      pushedHistoryRef.current = false;
      setIsOpen(false);
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isOpen]);

  const isPro = canCustomizeColor(currentUser);
  const effectiveColorId = accentColor || 'turquoise';
  const selectedTheme = findProfileThemeColor(effectiveColorId);
  const selectedHex = selectedTheme
    ? (isLight ? selectedTheme.light.accent : selectedTheme.dark.accent)
    : null;

  const updatePopoverPosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popoverWidth = 272;
    const margin = 12;
    const maxLeft = Math.max(margin, window.innerWidth - popoverWidth - margin);
    const left = Math.min(Math.max(margin, rect.left), maxLeft);
    const top = rect.bottom + 8;
    setPopoverPos({ top, left });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePopoverPosition();

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      closePicker();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePicker();
    };
    const handleReposition = () => updatePopoverPosition();

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen]);

  const handlePickColor = (colorId: string | null) => {
    if (!isPro) {
      if (pushedHistoryRef.current && window.history.state?.guideColorPicker) {
        const { guideColorPicker: _removed, ...restState } = window.history.state as Record<string, unknown>;
        window.history.replaceState(restState, '');
      }
      pushedHistoryRef.current = false;
      setIsOpen(false);
      onRequirePro?.();
      return;
    }
    onChange(colorId);
    closePicker();
  };

  const renderPopover = () => {
    if (!isOpen) return null;
    const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;

    const swatchesGrid = (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: isMobile ? '0.65rem' : '0.45rem', justifyItems: 'center' }}>
        {PROFILE_THEME_COLORS.map((c) => {
          const swatch = isLight ? c.light.accent : c.dark.accent;
          const isSelected = effectiveColorId === c.id;
          return (
            <button
              key={c.id}
              type="button"
              className="color-swatch-btn"
              title={language === 'es' ? c.name.es : c.name.en}
              onClick={() => handlePickColor(c.id)}
              style={{
                width: isMobile ? '38px' : '32px',
                height: isMobile ? '38px' : '32px',
                borderRadius: '50%',
                background: swatch,
                border: isSelected ? '2.5px solid var(--text-primary)' : '1px solid rgba(255,255,255,0.2)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                boxShadow: isSelected ? `0 0 10px ${swatch}` : 'none',
                transition: 'transform 0.15s ease'
              }}
            >
              {isSelected && <Check size={isMobile ? 16 : 14} color={isLight ? '#fff' : '#0f172a'} strokeWidth={3} />}
            </button>
          );
        })}
      </div>
    );

    if (isMobile) {
      return createPortal(
        <div
          onClick={closePicker}
          style={{
            position: 'fixed',
            top: 'calc(56px + env(safe-area-inset-top, 0px))',
            bottom: 'calc(60px + env(safe-area-inset-bottom, 0px))',
            left: 0,
            right: 0,
            zIndex: 960,
            background: 'rgba(0, 0, 0, 0.6)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
            boxSizing: 'border-box',
          }}
        >
          <div
            ref={popoverRef}
            className="guide-color-picker-popover"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '340px',
              padding: '1.1rem',
              borderRadius: '16px',
              background: isLight ? '#ffffff' : '#121826',
              border: '1px solid var(--border-color)',
              boxShadow: '0 16px 40px rgba(0, 0, 0, 0.45)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.9rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <Palette size={16} />
                {language === 'es' ? 'Color de guía' : 'Guide color'}
              </span>
              <button
                type="button"
                onClick={closePicker}
                aria-label={language === 'es' ? 'Cerrar' : 'Close'}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  padding: '0.25rem',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <X size={18} />
              </button>
            </div>
            {swatchesGrid}
          </div>
        </div>,
        document.body
      );
    }

    return createPortal(
      <div
        ref={popoverRef}
        className="guide-color-picker-popover"
        style={{
          position: 'fixed',
          top: `${popoverPos.top}px`,
          left: `${popoverPos.left}px`,
          zIndex: 3500,
          width: '272px',
          padding: '0.85rem',
          borderRadius: '12px',
          background: isLight ? 'rgba(255, 255, 255, 0.98)' : 'rgba(15, 23, 42, 0.98)',
          border: '1px solid var(--border-color)',
          boxShadow: '0 14px 36px rgba(0, 0, 0, 0.45)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.65rem'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <Palette size={14} />
            {language === 'es' ? 'Color de guía' : 'Guide color'}
          </span>
        </div>

        {swatchesGrid}
      </div>,
      document.body
    );
  };

  if (compact) {
    return (
      <div style={{ display: 'inline-flex', alignItems: 'center' }}>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => (isOpen ? closePicker() : setIsOpen(true))}
          className="btn-secondary"
          title={language === 'es' ? 'Color de guía' : 'Guide color'}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem',
            height: '38px',
            padding: '0.4rem 0.85rem',
            fontSize: '0.82rem'
          }}
        >
          {selectedHex ? (
            <span
              style={{
                width: '13px',
                height: '13px',
                borderRadius: '50%',
                background: selectedHex,
                border: '1px solid rgba(255,255,255,0.35)',
                flexShrink: 0
              }}
            />
          ) : (
            <Palette size={15} />
          )}
          <span>{language === 'es' ? 'Color' : 'Color'}</span>
          <span title="Pathd Premium" style={{ fontSize: '0.62rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.12rem 0.32rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center' }}>
            <Crown size={12} />
          </span>
        </button>
        {renderPopover()}
      </div>
    );
  }

  if (variant === 'card') {
    return (
      <>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => (isOpen ? closePicker() : setIsOpen(true))}
          className="create-guide-picker-card create-guide-picker-card-color"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', justifyContent: 'center' }}>
            <Palette size={17} style={{ color: selectedHex || 'var(--accent-primary)' }} />
            <span style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {language === 'es' ? 'Color' : 'Color'}
            </span>
            {!hidePremiumBadge && (
              <span style={{ fontSize: '0.65rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.12rem 0.4rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                <Crown size={13} />
                PREMIUM
              </span>
            )}
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            {selectedHex && (
              <span
                style={{
                  width: '13px',
                  height: '13px',
                  borderRadius: '50%',
                  background: selectedHex,
                  border: '1px solid rgba(255,255,255,0.35)',
                  flexShrink: 0,
                }}
              />
            )}
            <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              {selectedTheme
                ? (language === 'es' ? selectedTheme.name.es : selectedTheme.name.en)
                : (language === 'es' ? 'Turquesa Caribe' : 'Caribbean Turquoise')}
            </span>
          </div>
        </button>
        {renderPopover()}
      </>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-start' }}>
      <label style={{ fontSize: '0.9rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
        <Palette size={15} /> {language === 'es' ? 'Color' : 'Color'}
        <span style={{ fontSize: '0.65rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.15rem 0.45rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
          <Crown size={13} />
          PREMIUM
        </span>
      </label>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => (isOpen ? closePicker() : setIsOpen(true))}
          className="btn-secondary"
          style={{
            fontSize: '0.82rem',
            padding: '0.35rem 0.85rem',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem'
          }}
        >
          {selectedHex && (
            <span
              style={{
                width: '12px',
                height: '12px',
                borderRadius: '50%',
                background: selectedHex,
                border: '1px solid rgba(255,255,255,0.35)',
                flexShrink: 0
              }}
            />
          )}
          {selectedTheme
            ? (language === 'es' ? selectedTheme.name.es : selectedTheme.name.en)
            : (language === 'es' ? 'Turquesa Caribe' : 'Caribbean Turquoise')}
        </button>
      </div>

      {renderPopover()}
    </div>
  );
};
