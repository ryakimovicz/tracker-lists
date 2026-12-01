import React, { useEffect, useRef, useState } from 'react';
import { Check, Move, RotateCcw } from 'lucide-react';

interface RepositionableBannerProps {
  src: string;
  alt: string;
  position?: string | null;
  isRepositioning: boolean;
  onChangePosition: (nextPosition: string) => void;
  onDone: () => void;
  language: string;
  className?: string;
  style?: React.CSSProperties;
  loading?: 'lazy' | 'eager';
  accentColor?: string;
}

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

export const RepositionableBanner: React.FC<RepositionableBannerProps> = ({
  src,
  alt,
  position,
  isRepositioning,
  onChangePosition,
  onDone,
  language,
  className,
  style,
  loading,
  accentColor = '#8b5cf6',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const livePosRef = useRef<string>('50% 50%');
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPosX: number;
    startPosY: number;
    overflowX: number;
    overflowY: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const parsed = parsePosition(position);
  const normalizedPos = formatPosition(parsed.x, parsed.y);
  const isCentered = Math.abs(parsed.x - 50) < 0.2 && Math.abs(parsed.y - 50) < 0.2;

  useEffect(() => {
    livePosRef.current = normalizedPos;
    if (imgRef.current && !dragStateRef.current) {
      imgRef.current.style.objectPosition = normalizedPos;
    }
  }, [normalizedPos]);

  useEffect(() => {
    if (!isRepositioning) {
      setIsDragging(false);
      dragStateRef.current = null;
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onDone();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isRepositioning, onDone]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isRepositioning) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const container = containerRef.current;
    const img = imgRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const cw = Math.max(1, rect.width);
    const ch = Math.max(1, rect.height);
    const nw = img?.naturalWidth || 0;
    const nh = img?.naturalHeight || 0;

    let overflowX = 0;
    let overflowY = 0;
    if (nw > 0 && nh > 0) {
      const scale = Math.max(cw / nw, ch / nh);
      overflowX = Math.max(0, nw * scale - cw);
      overflowY = Math.max(0, nh * scale - ch);
    } else {
      overflowX = cw;
      overflowY = ch;
    }

    const current = parsePosition(livePosRef.current || position);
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
      // ignore if capture is unavailable
    }
    setIsDragging(true);
    e.preventDefault();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!isRepositioning || !state || state.pointerId !== e.pointerId) return;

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

    const formatted = formatPosition(nextX, nextY);
    livePosRef.current = formatted;
    if (imgRef.current) {
      imgRef.current.style.objectPosition = formatted;
    }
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
    onChangePosition(livePosRef.current);
  };

  return (
    <div
      ref={containerRef}
      className={className}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      style={{
        position: 'relative',
        overflow: 'hidden',
        ...style,
        touchAction: isRepositioning ? 'none' : undefined,
        userSelect: isRepositioning ? 'none' : undefined,
        cursor: isRepositioning ? (isDragging ? 'grabbing' : 'grab') : undefined,
        boxShadow: isRepositioning ? `0 0 0 2px ${accentColor}, 0 0 18px rgba(139, 92, 246, 0.35)` : style?.boxShadow,
      }}
    >
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        loading={loading}
        decoding="async"
        draggable={false}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          objectPosition: normalizedPos,
          display: 'block',
          pointerEvents: 'none',
          userSelect: 'none',
        }}
      />

      {isRepositioning && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '0.6rem',
            background: 'linear-gradient(180deg, rgba(15, 23, 42, 0.32) 0%, rgba(15, 23, 42, 0.05) 45%, rgba(15, 23, 42, 0.48) 100%)',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.3rem 0.7rem',
              borderRadius: '999px',
              background: 'rgba(15, 23, 42, 0.82)',
              border: '1px solid rgba(255, 255, 255, 0.18)',
              backdropFilter: 'blur(6px)',
              color: '#f8fafc',
              fontSize: '0.76rem',
              fontWeight: 600,
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)',
            }}
          >
            <Move size={13} />
            <span>{language === 'es' ? 'Arrastra para encuadrar' : 'Drag to reposition'}</span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.6rem',
              pointerEvents: 'auto',
            }}
          >
            {!isCentered && (
              <button
                type="button"
                onClick={() => {
                  livePosRef.current = '50% 50%';
                  if (imgRef.current) imgRef.current.style.objectPosition = '50% 50%';
                  onChangePosition('50% 50%');
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.4rem',
                  minHeight: '38px',
                  padding: '0.5rem 1rem',
                  borderRadius: '10px',
                  border: '1px solid rgba(255, 255, 255, 0.25)',
                  background: 'rgba(15, 23, 42, 0.88)',
                  backdropFilter: 'blur(6px)',
                  color: '#f1f5f9',
                  fontSize: '0.88rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.35)',
                }}
              >
                <RotateCcw size={16} />
                {language === 'es' ? 'Centrar' : 'Reset'}
              </button>
            )}
            <button
              type="button"
              onClick={onDone}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.4rem',
                minHeight: '38px',
                padding: '0.5rem 1.2rem',
                borderRadius: '10px',
                border: '1px solid rgba(255, 255, 255, 0.25)',
                background: accentColor,
                color: '#ffffff',
                fontSize: '0.9rem',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(0, 0, 0, 0.4)',
              }}
            >
              <Check size={16} />
              {language === 'es' ? 'Listo' : 'Done'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
