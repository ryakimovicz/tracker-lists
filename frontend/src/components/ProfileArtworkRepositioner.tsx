import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Eye, EyeOff, Monitor, Move, RotateCcw, Smartphone, X } from 'lucide-react';

const parsePosition = (pos?: string | null): { x: number; y: number } => {
  if (!pos || typeof pos !== 'string') return { x: 50, y: 50 };
  const parts = pos.trim().split(/\s+/);
  const parsePart = (raw: string | undefined, fallback: number): number => {
    if (!raw) return fallback;
    const lower = raw.toLowerCase();
    if (lower === 'left' || lower === 'top') return 0;
    if (lower === 'center') return 50;
    if (lower === 'right' || lower === 'bottom') return 100;
    const num = parseFloat(raw.replace('%', ''));
    if (Number.isNaN(num)) return fallback;
    return Math.max(0, Math.min(100, num));
  };
  return {
    x: parsePart(parts[0], 50),
    y: parsePart(parts[1], 50),
  };
};

const formatPosition = (x: number, y: number): string => {
  const rx = Math.round(Math.max(0, Math.min(100, x)) * 10) / 10;
  const ry = Math.round(Math.max(0, Math.min(100, y)) * 10) / 10;
  return `${rx}% ${ry}%`;
};

const useImageNaturalSize = (src?: string | null) => {
  const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  useEffect(() => {
    if (!src) {
      sizeRef.current = { width: 0, height: 0 };
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) {
        sizeRef.current = { width: img.naturalWidth, height: img.naturalHeight };
      }
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);
  return sizeRef;
};

interface ProfileBannerRepositionOverlayProps {
  imageUrl: string;
  initialPosition?: string | null;
  targetBgRef: React.RefObject<HTMLDivElement | null>;
  previewDevice: 'desktop' | 'mobile';
  onPreviewDeviceChange: (device: 'desktop' | 'mobile') => void;
  language: string;
  accentColor?: string;
  isSaving?: boolean;
  onSave: (position: string) => void;
  onCancel: () => void;
}

export const ProfileBannerRepositionOverlay: React.FC<ProfileBannerRepositionOverlayProps> = ({
  imageUrl,
  initialPosition,
  targetBgRef,
  previewDevice,
  onPreviewDeviceChange,
  language,
  accentColor = '#8b5cf6',
  isSaving = false,
  onSave,
  onCancel,
}) => {
  const isEs = language === 'es';
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const naturalSizeRef = useImageNaturalSize(imageUrl);
  const initialParsed = parsePosition(initialPosition);
  const initialFormatted = formatPosition(initialParsed.x, initialParsed.y);
  const livePosRef = useRef<string>(initialFormatted);
  const [committedPos, setCommittedPos] = useState<string>(initialFormatted);
  const [isDragging, setIsDragging] = useState(false);
  const [showGuides, setShowGuides] = useState(true);

  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPosX: number;
    startPosY: number;
    overflowX: number;
    overflowY: number;
  } | null>(null);

  const parsedCurrent = parsePosition(committedPos);
  const isCentered = Math.abs(parsedCurrent.x - 50) < 0.2 && Math.abs(parsedCurrent.y - 50) < 0.2;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (targetBgRef.current) {
          targetBgRef.current.style.backgroundPosition = initialFormatted;
        }
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [initialFormatted, onCancel, targetBgRef]);

  const applyPosition = (pos: string) => {
    livePosRef.current = pos;
    if (targetBgRef.current) {
      targetBgRef.current.style.backgroundPosition = pos;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const container = overlayRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const cw = Math.max(1, rect.width);
    const ch = Math.max(1, rect.height);
    const { width: nw, height: nh } = naturalSizeRef.current;

    let overflowX = cw;
    let overflowY = ch;
    if (nw > 0 && nh > 0) {
      const scale = Math.max(cw / nw, ch / nh);
      overflowX = Math.max(0, nw * scale - cw);
      overflowY = Math.max(0, nh * scale - ch);
    }

    const current = parsePosition(livePosRef.current);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPosX: current.x,
      startPosY: current.y,
      overflowX,
      overflowY,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setIsDragging(true);
    e.preventDefault();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;

    const dx = e.clientX - state.startClientX;
    const dy = e.clientY - state.startClientY;
    const sensitivity = 1.4;

    const nextX =
      state.overflowX > 1
        ? state.startPosX - (dx / state.overflowX) * 100 * sensitivity
        : state.startPosX;
    const nextY =
      state.overflowY > 1
        ? state.startPosY - (dy / state.overflowY) * 100 * sensitivity
        : state.startPosY;

    applyPosition(formatPosition(nextX, nextY));
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    setIsDragging(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    setCommittedPos(livePosRef.current);
  };

  return (
    <div
      ref={overlayRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 25,
        touchAction: 'none',
        userSelect: 'none',
        cursor: isDragging ? 'grabbing' : 'grab',
        borderRadius: 'inherit',
        boxShadow: `inset 0 0 0 2px ${accentColor}`,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '0.75rem',
      }}
    >
      {/* Safe-Zone Device Guides */}
      {showGuides && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            overflow: 'hidden',
            borderRadius: 'inherit',
          }}
        >
          {/* Outer frame label */}
          <div
            style={{
              position: 'absolute',
              inset: '6px',
              border: '1.5px dashed rgba(255, 255, 255, 0.45)',
              borderRadius: '14px',
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: '6px',
                left: '10px',
                fontSize: '0.68rem',
                fontWeight: 700,
                letterSpacing: '0.03em',
                color: '#f8fafc',
                background: 'rgba(15, 23, 42, 0.72)',
                padding: '0.15rem 0.45rem',
                borderRadius: '6px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
              }}
            >
              {previewDevice === 'desktop' ? <Monitor size={11} /> : <Smartphone size={11} />}
              {previewDevice === 'desktop' ? 'Desktop' : (isEs ? 'Móvil' : 'Mobile')}
            </span>
          </div>

          {/* Inner Mobile safe-zone box when viewing in Desktop width */}
          {previewDevice === 'desktop' && (
            <div
              style={{
                position: 'absolute',
                top: '6px',
                bottom: '6px',
                left: '50%',
                transform: 'translateX(-50%)',
                width: 'min(390px, 46%)',
                border: `2px dashed ${accentColor}`,
                borderRadius: '12px',
                background: 'rgba(139, 92, 246, 0.06)',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  top: '6px',
                  right: '8px',
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  color: '#ffffff',
                  background: accentColor,
                  padding: '0.15rem 0.45rem',
                  borderRadius: '6px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                }}
              >
                <Smartphone size={11} />
                {isEs ? 'Zona móvil' : 'Mobile zone'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Top instruction pill */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          pointerEvents: 'none',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.4rem',
          padding: '0.35rem 0.8rem',
          borderRadius: '999px',
          background: 'rgba(15, 23, 42, 0.84)',
          border: '1px solid rgba(255, 255, 255, 0.2)',
          backdropFilter: 'blur(6px)',
          color: '#f8fafc',
          fontSize: '0.8rem',
          fontWeight: 600,
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.35)',
        }}
      >
        <Move size={14} />
        <span>{isEs ? 'Arrastra para encuadrar la portada' : 'Drag to reposition banner'}</span>
      </div>

      {/* Bottom controls */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexWrap: 'wrap',
          gap: '0.5rem',
        }}
      >
        {/* Desktop / Mobile preview switch */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            borderRadius: '10px',
            overflow: 'hidden',
            border: '1px solid rgba(255, 255, 255, 0.22)',
            background: 'rgba(15, 23, 42, 0.88)',
            backdropFilter: 'blur(6px)',
          }}
        >
          <button
            type="button"
            onClick={() => onPreviewDeviceChange('desktop')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              minHeight: '38px',
              padding: '0.45rem 0.75rem',
              border: 'none',
              background: previewDevice === 'desktop' ? accentColor : 'transparent',
              color: '#ffffff',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Monitor size={14} />
            Desktop
          </button>
          <button
            type="button"
            onClick={() => onPreviewDeviceChange('mobile')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              minHeight: '38px',
              padding: '0.45rem 0.75rem',
              border: 'none',
              borderLeft: '1px solid rgba(255, 255, 255, 0.16)',
              background: previewDevice === 'mobile' ? accentColor : 'transparent',
              color: '#ffffff',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Smartphone size={14} />
            {isEs ? 'Móvil' : 'Mobile'}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowGuides((v) => !v)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
            minHeight: '38px',
            padding: '0.45rem 0.85rem',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.22)',
            background: 'rgba(15, 23, 42, 0.88)',
            backdropFilter: 'blur(6px)',
            color: '#f1f5f9',
            fontSize: '0.84rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {showGuides ? <EyeOff size={15} /> : <Eye size={15} />}
          {isEs ? 'Guías' : 'Guides'}
        </button>

        {!isCentered && (
          <button
            type="button"
            onClick={() => {
              applyPosition('50% 50%');
              setCommittedPos('50% 50%');
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.35rem',
              minHeight: '38px',
              padding: '0.45rem 0.95rem',
              borderRadius: '10px',
              border: '1px solid rgba(255, 255, 255, 0.22)',
              background: 'rgba(15, 23, 42, 0.88)',
              backdropFilter: 'blur(6px)',
              color: '#f1f5f9',
              fontSize: '0.86rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={15} />
            {isEs ? 'Centrar' : 'Reset'}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            applyPosition(initialFormatted);
            onCancel();
          }}
          disabled={isSaving}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
            minHeight: '38px',
            padding: '0.45rem 0.95rem',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.22)',
            background: 'rgba(15, 23, 42, 0.88)',
            backdropFilter: 'blur(6px)',
            color: '#cbd5e1',
            fontSize: '0.86rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <X size={15} />
          {isEs ? 'Cancelar' : 'Cancel'}
        </button>

        <button
          type="button"
          onClick={() => onSave(livePosRef.current)}
          disabled={isSaving}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.4rem',
            minHeight: '38px',
            padding: '0.45rem 1.15rem',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.25)',
            background: accentColor,
            color: '#ffffff',
            fontSize: '0.88rem',
            fontWeight: 700,
            cursor: isSaving ? 'wait' : 'pointer',
            boxShadow: '0 4px 14px rgba(0, 0, 0, 0.4)',
          }}
        >
          <Check size={16} />
          {isSaving ? (isEs ? 'Guardando...' : 'Saving...') : (isEs ? 'Listo' : 'Done')}
        </button>
      </div>
    </div>
  );
};

interface ProfileBackgroundRepositionModalProps {
  isOpen: boolean;
  imageUrl: string;
  initialPosition?: string | null;
  language: string;
  isLight: boolean;
  accentColor?: string;
  isSaving?: boolean;
  onSave: (position: string) => void;
  onClose: () => void;
}

export const ProfileBackgroundRepositionModal: React.FC<ProfileBackgroundRepositionModalProps> = ({
  isOpen,
  imageUrl,
  initialPosition,
  language,
  isLight,
  accentColor = '#8b5cf6',
  isSaving = false,
  onSave,
  onClose,
}) => {
  const isEs = language === 'es';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bgLayerRef = useRef<HTMLDivElement | null>(null);
  const naturalSizeRef = useImageNaturalSize(isOpen ? imageUrl : null);

  const initialParsed = parsePosition(initialPosition);
  const initialFormatted = formatPosition(initialParsed.x, initialParsed.y);
  const livePosRef = useRef<string>(initialFormatted);
  const [committedPos, setCommittedPos] = useState<string>(initialFormatted);
  const [isDragging, setIsDragging] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [isPortraitViewport, setIsPortraitViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );

  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPosX: number;
    startPosY: number;
    overflowX: number;
    overflowY: number;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    livePosRef.current = initialFormatted;
    setCommittedPos(initialFormatted);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleResize = () => {
      setIsPortraitViewport(window.innerHeight > window.innerWidth);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, initialFormatted, onClose]);

  if (!isOpen) return null;

  const parsedCurrent = parsePosition(committedPos);
  const isCentered = Math.abs(parsedCurrent.x - 50) < 0.2 && Math.abs(parsedCurrent.y - 50) < 0.2;

  const applyPosition = (pos: string) => {
    livePosRef.current = pos;
    if (bgLayerRef.current) {
      bgLayerRef.current.style.backgroundPosition = pos;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const container = containerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const cw = Math.max(1, rect.width);
    const ch = Math.max(1, rect.height);
    const { width: nw, height: nh } = naturalSizeRef.current;

    let overflowX = cw;
    let overflowY = ch;
    if (nw > 0 && nh > 0) {
      const scale = Math.max(cw / nw, ch / nh);
      overflowX = Math.max(0, nw * scale - cw);
      overflowY = Math.max(0, nh * scale - ch);
    }

    const current = parsePosition(livePosRef.current);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPosX: current.x,
      startPosY: current.y,
      overflowX,
      overflowY,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setIsDragging(true);
    e.preventDefault();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;

    const dx = e.clientX - state.startClientX;
    const dy = e.clientY - state.startClientY;
    const sensitivity = 1.4;

    const nextX =
      state.overflowX > 1
        ? state.startPosX - (dx / state.overflowX) * 100 * sensitivity
        : state.startPosX;
    const nextY =
      state.overflowY > 1
        ? state.startPosY - (dy / state.overflowY) * 100 * sensitivity
        : state.startPosY;

    applyPosition(formatPosition(nextX, nextY));
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    setIsDragging(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    setCommittedPos(livePosRef.current);
  };

  return createPortal(
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        touchAction: 'none',
        userSelect: 'none',
        cursor: isDragging ? 'grabbing' : 'grab',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '1.25rem',
        background: isLight ? '#f1f5f9' : '#090d16',
      }}
    >
      {/* Live Background Layer */}
      <div
        ref={bgLayerRef}
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: `url(${imageUrl})`,
          backgroundPosition: committedPos,
          backgroundSize: 'cover',
          backgroundRepeat: 'no-repeat',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: isLight
              ? 'radial-gradient(circle at center, rgba(241, 245, 249, 0.35) 0%, rgba(241, 245, 249, 0.58) 75%, rgba(241, 245, 249, 0.78) 100%)'
              : 'radial-gradient(circle at center, rgba(9, 13, 22, 0.25) 0%, rgba(9, 13, 22, 0.52) 75%, rgba(9, 13, 22, 0.72) 100%)',
          }}
        />
      </div>

      {/* Desktop & Mobile Safe-Zone Guides */}
      {showGuides && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '14px',
          }}
        >
          {/* Outer frame (current device) */}
          <div
            style={{
              position: 'absolute',
              inset: '14px',
              border: '1.5px dashed rgba(255, 255, 255, 0.45)',
              borderRadius: '16px',
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: '10px',
                left: '12px',
                fontSize: '0.75rem',
                fontWeight: 700,
                color: '#f8fafc',
                background: 'rgba(15, 23, 42, 0.78)',
                border: '1px solid rgba(255, 255, 255, 0.18)',
                padding: '0.2rem 0.55rem',
                borderRadius: '8px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
              }}
            >
              {isPortraitViewport ? <Smartphone size={13} /> : <Monitor size={13} />}
              {isPortraitViewport ? (isEs ? 'Móvil' : 'Mobile') : 'Desktop'}
            </span>
          </div>

          {/* Inner complementary device frame */}
          {!isPortraitViewport ? (
            <div
              style={{
                position: 'relative',
                height: 'calc(100% - 28px)',
                aspectRatio: '9 / 16',
                maxWidth: '88vw',
                border: `2px dashed ${accentColor}`,
                borderRadius: '22px',
                background: 'rgba(139, 92, 246, 0.05)',
                boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.25)',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  top: '10px',
                  right: '10px',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  color: '#ffffff',
                  background: accentColor,
                  padding: '0.2rem 0.55rem',
                  borderRadius: '8px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                }}
              >
                <Smartphone size={13} />
                {isEs ? 'Zona móvil (9:16)' : 'Mobile zone (9:16)'}
              </span>
            </div>
          ) : (
            <div
              style={{
                position: 'relative',
                width: 'calc(100% - 28px)',
                aspectRatio: '16 / 9',
                maxHeight: '72vh',
                border: `2px dashed ${accentColor}`,
                borderRadius: '14px',
                background: 'rgba(139, 92, 246, 0.05)',
                boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.25)',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  top: '8px',
                  right: '8px',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  color: '#ffffff',
                  background: accentColor,
                  padding: '0.2rem 0.5rem',
                  borderRadius: '8px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                }}
              >
                <Monitor size={12} />
                {isEs ? 'Zona desktop (16:9)' : 'Desktop zone (16:9)'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Top instruction pill */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          pointerEvents: 'none',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.45rem',
          padding: '0.45rem 1rem',
          borderRadius: '999px',
          background: 'rgba(15, 23, 42, 0.86)',
          border: '1px solid rgba(255, 255, 255, 0.2)',
          backdropFilter: 'blur(8px)',
          color: '#f8fafc',
          fontSize: '0.86rem',
          fontWeight: 600,
          boxShadow: '0 6px 18px rgba(0, 0, 0, 0.4)',
        }}
      >
        <Move size={15} />
        <span>{isEs ? 'Arrastra para encuadrar el fondo' : 'Drag to reposition background'}</span>
      </div>

      {/* Bottom Controls */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexWrap: 'wrap',
          gap: '0.6rem',
          padding: '0.6rem 0.85rem',
          borderRadius: '14px',
          background: 'rgba(15, 23, 42, 0.72)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          backdropFilter: 'blur(10px)',
        }}
      >
        <button
          type="button"
          onClick={() => setShowGuides((v) => !v)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.4rem',
            minHeight: '40px',
            padding: '0.5rem 1rem',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.24)',
            background: 'rgba(15, 23, 42, 0.9)',
            color: '#f1f5f9',
            fontSize: '0.88rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {showGuides ? <EyeOff size={16} /> : <Eye size={16} />}
          {isEs ? 'Guías' : 'Guides'}
        </button>

        {!isCentered && (
          <button
            type="button"
            onClick={() => {
              applyPosition('50% 50%');
              setCommittedPos('50% 50%');
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.4rem',
              minHeight: '40px',
              padding: '0.5rem 1rem',
              borderRadius: '10px',
              border: '1px solid rgba(255, 255, 255, 0.24)',
              background: 'rgba(15, 23, 42, 0.9)',
              color: '#f1f5f9',
              fontSize: '0.88rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={16} />
            {isEs ? 'Centrar' : 'Reset'}
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          disabled={isSaving}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.4rem',
            minHeight: '40px',
            padding: '0.5rem 1rem',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.24)',
            background: 'rgba(15, 23, 42, 0.9)',
            color: '#cbd5e1',
            fontSize: '0.88rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <X size={16} />
          {isEs ? 'Cancelar' : 'Cancel'}
        </button>

        <button
          type="button"
          onClick={() => onSave(livePosRef.current)}
          disabled={isSaving}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.4rem',
            minHeight: '40px',
            padding: '0.5rem 1.25rem',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.25)',
            background: accentColor,
            color: '#ffffff',
            fontSize: '0.9rem',
            fontWeight: 700,
            cursor: isSaving ? 'wait' : 'pointer',
            boxShadow: '0 4px 14px rgba(0, 0, 0, 0.45)',
          }}
        >
          <Check size={16} />
          {isSaving ? (isEs ? 'Guardando...' : 'Saving...') : (isEs ? 'Listo' : 'Done')}
        </button>
      </div>
    </div>,
    document.body
  );
};
