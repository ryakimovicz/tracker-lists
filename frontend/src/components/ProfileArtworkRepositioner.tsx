import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Eye, EyeOff, Minus, Monitor, Move, Plus, RotateCcw, Smartphone, X } from 'lucide-react';
import { parseAvatarPosition, parseResponsivePosition, serializeAvatarPosition, serializeResponsivePosition } from '../utils/artworkPosition';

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
  position: string;
  mobilePosition?: string;
  targetBgRef: React.RefObject<HTMLDivElement | null>;
  previewDevice?: 'desktop' | 'mobile';
  showGuides: boolean;
  isNarrowViewport: boolean;
  language: string;
  accentColor?: string;
  onCommitPosition: (position: string) => void;
  onCommitMobilePosition?: (position: string) => void;
  onCancel: () => void;
}

export const ProfileBannerRepositionOverlay: React.FC<ProfileBannerRepositionOverlayProps> = ({
  imageUrl,
  position,
  mobilePosition,
  targetBgRef,
  showGuides,
  isNarrowViewport,
  language,
  accentColor = '#8b5cf6',
  onCommitPosition,
  onCommitMobilePosition,
  onCancel,
}) => {
  const isEs = language === 'es';
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const mobileZoneRef = useRef<HTMLDivElement | null>(null);
  const naturalSizeRef = useImageNaturalSize(imageUrl);
  const parsed = parsePosition(position);
  const formatted = formatPosition(parsed.x, parsed.y);
  const livePosRef = useRef<string>(formatted);
  const [isDragging, setIsDragging] = useState(false);

  const parsedMobile = parsePosition(mobilePosition || position);
  const [mobileX, setMobileX] = useState<number>(parsedMobile.x);
  const mobileXRef = useRef<number>(parsedMobile.x);
  const [isDraggingMobile, setIsDraggingMobile] = useState(false);
  const mobileDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startMobileX: number;
    travel: number;
  } | null>(null);

  useEffect(() => {
    const nextX = parsePosition(mobilePosition || position).x;
    if (!mobileDragRef.current) {
      mobileXRef.current = nextX;
      setMobileX(nextX);
    }
  }, [mobilePosition, position]);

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
    livePosRef.current = formatted;
    if (targetBgRef.current && !dragStateRef.current) {
      targetBgRef.current.style.backgroundPosition = `center, ${formatted}`;
    }
  }, [formatted, targetBgRef]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  const applyPosition = (pos: string) => {
    livePosRef.current = pos;
    if (targetBgRef.current) {
      targetBgRef.current.style.backgroundPosition = `center, ${pos}`;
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
    onCommitPosition(livePosRef.current);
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
      }}
    />
  );
};

interface ProfileBannerRepositionToolbarProps {
  position: string;
  previewDevice: 'desktop' | 'mobile';
  onPreviewDeviceChange: (device: 'desktop' | 'mobile') => void;
  showGuides: boolean;
  onToggleGuides: () => void;
  isNarrowViewport: boolean;
  language: string;
  accentColor?: string;
  isSaving?: boolean;
  onReset: () => void;
  onCancel: () => void;
  onSave: () => void;
}

export const ProfileBannerRepositionToolbar: React.FC<ProfileBannerRepositionToolbarProps> = ({
  position,
  previewDevice,
  onPreviewDeviceChange,
  showGuides,
  onToggleGuides,
  isNarrowViewport,
  language,
  accentColor = '#8b5cf6',
  isSaving = false,
  onReset,
  onCancel,
  onSave,
}) => {
  const isEs = language === 'es';
  const parsed = parsePosition(position);
  const isCentered = Math.abs(parsed.x - 50) < 0.2 && Math.abs(parsed.y - 50) < 0.2;

  return (
    <div
      className="glass-card"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.65rem',
        padding: '0.75rem 1rem',
        borderRadius: '14px',
        border: `1px solid ${accentColor}`,
        background: 'var(--bg-secondary)',
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.45rem',
          color: 'var(--text-primary)',
          fontSize: '0.84rem',
          fontWeight: 600,
        }}
      >
        <Move size={15} color={accentColor} />
        <span>
          {isEs ? 'Arrastra la portada arriba para encuadrarla' : 'Drag the banner above to reposition'}
        </span>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.5rem',
          marginLeft: 'auto',
        }}
      >
        {!isNarrowViewport && (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              borderRadius: '10px',
              overflow: 'hidden',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-tertiary)',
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
                color: previewDevice === 'desktop' ? '#ffffff' : 'var(--text-primary)',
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
                borderLeft: '1px solid var(--border-color)',
                background: previewDevice === 'mobile' ? accentColor : 'transparent',
                color: previewDevice === 'mobile' ? '#ffffff' : 'var(--text-primary)',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Smartphone size={14} />
              {isEs ? 'Móvil' : 'Mobile'}
            </button>
          </div>
        )}

        {!isCentered && (
          <button
            type="button"
            onClick={onReset}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.35rem',
              minHeight: '38px',
              padding: '0.45rem 0.95rem',
              borderRadius: '10px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-tertiary)',
              color: 'var(--text-primary)',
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
          onClick={onCancel}
          disabled={isSaving}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
            minHeight: '38px',
            padding: '0.45rem 0.95rem',
            borderRadius: '10px',
            border: '1px solid var(--border-color)',
            background: 'var(--bg-tertiary)',
            color: 'var(--text-secondary)',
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
          onClick={onSave}
          disabled={isSaving}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.4rem',
            minHeight: '38px',
            padding: '0.45rem 1.2rem',
            borderRadius: '10px',
            border: 'none',
            background: accentColor,
            color: '#ffffff',
            fontSize: '0.88rem',
            fontWeight: 700,
            cursor: isSaving ? 'wait' : 'pointer',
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
  panelsRef?: React.RefObject<HTMLDivElement | null>;
  panelsLabel?: string;
  language: string;
  isLight: boolean;
  accentColor?: string;
  isSaving?: boolean;
  showUnsavedPrompt?: boolean;
  onDirtyChange?: (isDirty: boolean) => void;
  onRequestClose?: () => void;
  onCancelPrompt?: () => void;
  onDiscard?: () => void;
  onSave: (position: string) => void;
  onClose: () => void;
}

export const ProfileBackgroundRepositionModal: React.FC<ProfileBackgroundRepositionModalProps> = ({
  isOpen,
  imageUrl,
  initialPosition,
  panelsRef,
  panelsLabel,
  language,
  isLight,
  accentColor = '#8b5cf6',
  isSaving = false,
  showUnsavedPrompt = false,
  onDirtyChange,
  onRequestClose,
  onCancelPrompt,
  onDiscard,
  onSave,
  onClose,
}) => {
  const isEs = language === 'es';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bgLayerRef = useRef<HTMLDivElement | null>(null);
  const guidesContainerRef = useRef<HTMLDivElement | null>(null);
  const mobileZoneRef = useRef<HTMLDivElement | null>(null);
  const naturalSizeRef = useImageNaturalSize(isOpen ? imageUrl : null);

  const [isPortraitViewport, setIsPortraitViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  const [isMobileLayout, setIsMobileLayout] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );
  const initialDevices = parseResponsivePosition(initialPosition);
  const activeDeviceKey: 'desktop' | 'mobile' = isMobileLayout ? 'mobile' : 'desktop';
  const initialParsed = parsePosition(initialDevices[activeDeviceKey]);
  const initialFormatted = formatPosition(initialParsed.x, initialParsed.y);
  const initialMobileParsed = parsePosition(initialDevices.mobile);
  const initialMobileX = initialMobileParsed.x;
  const initialMobileY = initialMobileParsed.y;
  const livePosRef = useRef<string>(initialFormatted);
  const [committedPos, setCommittedPos] = useState<string>(initialFormatted);
  const mobileZoneLiveXRef = useRef<number>(initialMobileX);
  const [mobileZoneX, setMobileZoneX] = useState<number>(initialMobileX);
  const [isDragging, setIsDragging] = useState(false);
  const [isDraggingMobileZone, setIsDraggingMobileZone] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [measuredPanelsRect, setMeasuredPanelsRect] = useState<{ left: number; width: number } | null>(null);

  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPosX: number;
    startPosY: number;
    overflowX: number;
    overflowY: number;
  } | null>(null);

  const mobileZoneDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startX: number;
    maxTravel: number;
  } | null>(null);

  const onRequestCloseRef = useRef(onRequestClose);
  const onCloseRef = useRef(onClose);
  const onDirtyChangeRef = useRef(onDirtyChange);
  onRequestCloseRef.current = onRequestClose;
  onCloseRef.current = onClose;
  onDirtyChangeRef.current = onDirtyChange;

  useEffect(() => {
    if (!isOpen) return;
    livePosRef.current = initialFormatted;
    setCommittedPos(initialFormatted);
    mobileZoneLiveXRef.current = initialMobileX;
    setMobileZoneX(initialMobileX);
    onDirtyChangeRef.current?.(false);
  }, [isOpen, initialFormatted, initialMobileX]);

  useEffect(() => {
    if (!isOpen) return;
    const measurePanels = () => {
      const el = panelsRef?.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0) {
          setMeasuredPanelsRect({ left: rect.left, width: rect.width });
          return;
        }
      }
      setMeasuredPanelsRect(null);
    };
    measurePanels();

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleResize = () => {
      setIsPortraitViewport(window.innerHeight > window.innerWidth);
      setIsMobileLayout(window.innerWidth <= 768);
      measurePanels();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (onRequestCloseRef.current) onRequestCloseRef.current();
        else onCloseRef.current();
      }
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, panelsRef]);

  useEffect(() => {
    if (!isOpen) return;
    const isMobileZoneDirty = !isMobileLayout && Math.abs(mobileZoneX - initialMobileX) >= 0.2;
    const isDirty = committedPos !== initialFormatted || isMobileZoneDirty;
    onDirtyChangeRef.current?.(isDirty);
  }, [isOpen, committedPos, initialFormatted, isMobileLayout, mobileZoneX, initialMobileX]);

  if (!isOpen) return null;

  const parsedCurrent = parsePosition(committedPos);
  const isCentered =
    Math.abs(parsedCurrent.x - 50) < 0.2 &&
    Math.abs(parsedCurrent.y - 50) < 0.2 &&
    (isMobileLayout || Math.abs(mobileZoneX - 50) < 0.2);

  const buildSerializedSavePosition = () => {
    if (isMobileLayout) {
      return serializeResponsivePosition(initialDevices.desktop, livePosRef.current);
    }
    const nextMobile = formatPosition(mobileZoneLiveXRef.current, initialMobileY);
    return serializeResponsivePosition(livePosRef.current, nextMobile);
  };

  const computeMobileBoxMetrics = (desktopPosStr: string) => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    const { width: nw, height: nh } = naturalSizeRef.current;
    const desktopParsed = parsePosition(desktopPosStr);

    let rw = vw;
    let imgLeft = 0;
    if (nw > 0 && nh > 0) {
      const scale = Math.max(vw / nw, vh / nh);
      rw = nw * scale;
      const overflowX = Math.max(0, rw - vw);
      imgLeft = -(overflowX * desktopParsed.x) / 100;
    }

    const boxHeight = Math.max(120, vh - 28);
    const boxWidth = Math.min(vw * 0.88, boxHeight * (9 / 20));
    const travel = Math.max(1, rw - boxWidth);
    return { vw, vh, rw, imgLeft, boxWidth, boxHeight, travel };
  };

  const getMobileBoxLeftPx = (mX: number, desktopPosStr: string) => {
    const { imgLeft, travel } = computeMobileBoxMetrics(desktopPosStr);
    return imgLeft + (mX / 100) * travel;
  };

  const applyMobileZoneX = (x: number, desktopPosStr: string = livePosRef.current) => {
    const clamped = Math.round(Math.max(0, Math.min(100, x)) * 10) / 10;
    mobileZoneLiveXRef.current = clamped;
    if (mobileZoneRef.current) {
      const leftPx = getMobileBoxLeftPx(clamped, desktopPosStr);
      mobileZoneRef.current.style.left = `${leftPx}px`;
    }
  };

  const handleMobileZonePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    const { travel } = computeMobileBoxMetrics(livePosRef.current);

    mobileZoneDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startX: mobileZoneLiveXRef.current,
      maxTravel: travel,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setIsDraggingMobileZone(true);
    e.preventDefault();
  };

  const handleMobileZonePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = mobileZoneDragRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - state.startClientX;
    const rawNextX = state.startX + (dx / state.maxTravel) * 100;
    // Keep box within visible area to the right of the 250px sidebar on desktop
    const { vw, imgLeft, boxWidth, travel } = computeMobileBoxMetrics(livePosRef.current);
    const minLeftPx = isMobileLayout ? 0 : 250;
    const maxLeftPx = Math.max(minLeftPx, vw - boxWidth);
    const minX = Math.max(0, ((minLeftPx - imgLeft) / travel) * 100);
    const maxX = Math.min(100, ((maxLeftPx - imgLeft) / travel) * 100);
    const boundedX = Math.max(minX, Math.min(maxX, rawNextX));
    applyMobileZoneX(boundedX);
  };

  const endMobileZoneDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = mobileZoneDragRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    e.stopPropagation();
    mobileZoneDragRef.current = null;
    setIsDraggingMobileZone(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    setMobileZoneX(mobileZoneLiveXRef.current);
  };

  const applyPosition = (pos: string) => {
    livePosRef.current = pos;
    if (bgLayerRef.current) {
      bgLayerRef.current.style.backgroundPosition = pos;
    }
    if (!isMobileLayout && mobileZoneRef.current) {
      mobileZoneRef.current.style.left = `${getMobileBoxLeftPx(mobileZoneLiveXRef.current, pos)}px`;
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
        zIndex: 80,
        touchAction: 'none',
        userSelect: 'none',
        cursor: isDragging ? 'grabbing' : 'grab',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingTop: isMobileLayout ? 'calc(56px + env(safe-area-inset-top, 0px) + 14px)' : '1.25rem',
        paddingBottom: isMobileLayout ? 'calc(60px + env(safe-area-inset-bottom, 0px) + 14px)' : '1.25rem',
        paddingLeft: isMobileLayout ? '1rem' : 'calc(250px + 1.25rem)',
        paddingRight: '1.25rem',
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
          backgroundAttachment: 'fixed',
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

      {/* Desktop Safe-Zone Guides (desktop only) */}
      {showGuides && !isMobileLayout && (
        <div
          ref={guidesContainerRef}
          style={{
            position: 'absolute',
            top: isMobileLayout ? 'calc(56px + env(safe-area-inset-top, 0px))' : 0,
            bottom: isMobileLayout ? 'calc(60px + env(safe-area-inset-bottom, 0px))' : 0,
            left: isMobileLayout ? 0 : '250px',
            right: 0,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '14px',
          }}
        >
          {/* Mobile guides only; on desktop only the draggable Mobile (9:20) frame is shown */}
          {isMobileLayout && (
            <>
              {/* Outer frame (current device) */}
              <div
                style={{
                  position: 'absolute',
                  inset: '10px',
                  border: `2px dashed ${accentColor}`,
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
                    background: accentColor,
                    padding: '0.2rem 0.55rem',
                    borderRadius: '8px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                  }}
                >
                  <Smartphone size={13} />
                  {isEs ? 'Móvil' : 'Mobile'}
                </span>
              </div>

              {/* Profile Panels Coverage Guide (measured directly from real profile card layout) */}
              <div
                style={{
                  position: 'fixed',
                  top: 'calc(56px + env(safe-area-inset-top, 0px) + 16px)',
                  bottom: 'calc(60px + env(safe-area-inset-bottom, 0px) + 16px)',
                  left: measuredPanelsRect ? `${measuredPanelsRect.left}px` : '50%',
                  transform: measuredPanelsRect ? undefined : 'translateX(-50%)',
                  width: measuredPanelsRect
                    ? `${measuredPanelsRect.width}px`
                    : 'calc(100% - 2rem)',
                  border: '1.5px dashed rgba(255, 255, 255, 0.28)',
                  borderRadius: '18px',
                  background: isLight ? 'rgba(241, 245, 249, 0.18)' : 'rgba(9, 13, 22, 0.26)',
                  pointerEvents: 'none',
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    bottom: '10px',
                    left: '12px',
                    fontSize: '0.7rem',
                    fontWeight: 600,
                    color: 'rgba(248, 250, 252, 0.85)',
                    background: 'rgba(15, 23, 42, 0.72)',
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    padding: '0.18rem 0.5rem',
                    borderRadius: '7px',
                  }}
                >
                  {panelsLabel || (isEs ? 'Área de paneles del perfil' : 'Profile panels area')}
                </span>
              </div>
            </>
          )}

          {/* Inner draggable Mobile (9:20) frame — desktop only */}
          {!isMobileLayout && !isPortraitViewport && (
            <div
              style={{
                position: 'fixed',
                top: '14px',
                bottom: '14px',
                left: 0,
                right: 0,
                pointerEvents: 'none',
              }}
            >
              <div
                ref={mobileZoneRef}
                onPointerDown={handleMobileZonePointerDown}
                onPointerMove={handleMobileZonePointerMove}
                onPointerUp={endMobileZoneDrag}
                onPointerCancel={endMobileZoneDrag}
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${getMobileBoxLeftPx(mobileZoneX, committedPos)}px`,
                  height: '100%',
                  aspectRatio: '9 / 20',
                  maxWidth: '88vw',
                  border: `2px dashed ${accentColor}`,
                  borderRadius: '26px',
                  background: `color-mix(in srgb, ${accentColor} 7%, transparent)`,
                  boxShadow: isDraggingMobileZone
                    ? `0 0 0 2px ${accentColor}, 0 0 24px color-mix(in srgb, ${accentColor} 38%, transparent)`
                    : '0 0 0 1px rgba(0, 0, 0, 0.25)',
                  overflow: 'hidden',
                  pointerEvents: 'auto',
                  touchAction: 'none',
                  cursor: isDraggingMobileZone ? 'grabbing' : 'ew-resize',
                }}
              >
                {/* Mobile Header zone (~56px of 844px ≈ 6.8%) */}
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    height: '6.8%',
                    borderBottom: '1.5px dashed rgba(255, 255, 255, 0.45)',
                    background: 'rgba(15, 23, 42, 0.28)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    pointerEvents: 'none',
                  }}
                >
                  <span
                    style={{
                      fontSize: '0.64rem',
                      fontWeight: 600,
                      letterSpacing: '0.02em',
                      color: 'rgba(248, 250, 252, 0.82)',
                    }}
                  >
                    {isEs ? 'Barra superior' : 'Top bar'}
                  </span>
                </div>

                <span
                  style={{
                    position: 'absolute',
                    top: 'calc(6.8% + 8px)',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    whiteSpace: 'nowrap',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    color: '#ffffff',
                    background: accentColor,
                    padding: '0.2rem 0.55rem',
                    borderRadius: '8px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.28rem',
                    pointerEvents: 'none',
                  }}
                >
                  <Smartphone size={12} />
                  {isEs ? 'Móvil (9:20) · Arrastra' : 'Mobile (9:20) · Drag'}
                </span>

                {/* Mobile Bottom Navbar zone (~60px of 844px ≈ 7.2%) */}
                <div
                  style={{
                    position: 'absolute',
                    bottom: 0,
                    left: 0,
                    right: 0,
                    height: '7.2%',
                    borderTop: '1.5px dashed rgba(255, 255, 255, 0.45)',
                    background: 'rgba(15, 23, 42, 0.28)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    pointerEvents: 'none',
                  }}
                >
                  <span
                    style={{
                      fontSize: '0.64rem',
                      fontWeight: 600,
                      letterSpacing: '0.02em',
                      color: 'rgba(248, 250, 252, 0.82)',
                    }}
                  >
                    {isEs ? 'Barra inferior' : 'Bottom bar'}
                  </span>
                </div>
              </div>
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
          flexWrap: 'nowrap',
          gap: isMobileLayout ? '0.45rem' : '0.6rem',
          width: isMobileLayout ? 'calc(100% - 0.5rem)' : 'auto',
          maxWidth: isMobileLayout ? '460px' : 'none',
          padding: 0,
          boxSizing: 'border-box',
        }}
      >
        {!isMobileLayout && (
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
              border: showGuides ? `1px solid ${accentColor}` : '1px solid rgba(255, 255, 255, 0.24)',
              background: 'rgba(15, 23, 42, 0.9)',
              backdropFilter: 'blur(8px)',
              boxShadow: '0 4px 14px rgba(0, 0, 0, 0.45)',
              color: '#f1f5f9',
              opacity: showGuides ? 1 : 0.7,
              fontSize: '0.88rem',
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <Smartphone size={15} />
            {isEs ? 'Guía' : 'Guide'}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            if (onDiscard) onDiscard();
            else onClose();
          }}
          disabled={isSaving}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
            flex: isMobileLayout ? '1 1 0' : undefined,
            minWidth: 0,
            minHeight: '40px',
            padding: isMobileLayout ? '0.5rem 0.5rem' : '0.5rem 1rem',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.24)',
            background: 'rgba(15, 23, 42, 0.9)',
            backdropFilter: 'blur(8px)',
            boxShadow: '0 4px 14px rgba(0, 0, 0, 0.45)',
            color: '#cbd5e1',
            fontSize: isMobileLayout ? '0.84rem' : '0.88rem',
            fontWeight: 600,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          <X size={15} />
          {isEs ? 'Cancelar' : 'Cancel'}
        </button>

        <button
          type="button"
          disabled={isCentered}
          onClick={() => {
            applyPosition('50% 50%');
            setCommittedPos('50% 50%');
            applyMobileZoneX(50);
            setMobileZoneX(50);
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
            flex: isMobileLayout ? '1 1 0' : undefined,
            minWidth: 0,
            minHeight: '40px',
            padding: isMobileLayout ? '0.5rem 0.5rem' : '0.5rem 1rem',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.24)',
            background: 'rgba(15, 23, 42, 0.9)',
            backdropFilter: 'blur(8px)',
            boxShadow: '0 4px 14px rgba(0, 0, 0, 0.45)',
            color: '#f1f5f9',
            fontSize: isMobileLayout ? '0.84rem' : '0.88rem',
            fontWeight: 600,
            cursor: isCentered ? 'default' : 'pointer',
            opacity: isCentered ? 0.5 : 1,
            whiteSpace: 'nowrap',
          }}
        >
          <RotateCcw size={15} />
          {isEs ? 'Centrar' : 'Reset'}
        </button>

        <button
          type="button"
          onClick={() => onSave(buildSerializedSavePosition())}
          disabled={isSaving}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
            flex: isMobileLayout ? '1 1 0' : undefined,
            minWidth: 0,
            minHeight: '40px',
            padding: isMobileLayout ? '0.5rem 0.5rem' : '0.5rem 1.25rem',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.25)',
            backdropFilter: 'blur(8px)',
            whiteSpace: 'nowrap',
            background: accentColor,
            color: '#ffffff',
            fontSize: isMobileLayout ? '0.84rem' : '0.9rem',
            fontWeight: 700,
            cursor: isSaving ? 'wait' : 'pointer',
            boxShadow: '0 4px 14px rgba(0, 0, 0, 0.45)',
          }}
        >
          <Check size={16} />
          {isSaving ? (isEs ? 'Guardando...' : 'Saving...') : (isEs ? 'Listo' : 'Done')}
        </button>
      </div>

      {/* Unsaved changes confirmation dialog */}
      {showUnsavedPrompt && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onCancelPrompt?.();
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10050,
            background: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
            cursor: 'default',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '400px',
              borderRadius: '16px',
              background: isLight ? '#ffffff' : '#111827',
              border: isLight ? '1px solid rgba(15, 23, 42, 0.12)' : '1px solid rgba(255, 255, 255, 0.14)',
              padding: '1.35rem',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.5)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.9rem',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: isLight ? '#0f172a' : '#f8fafc' }}>
              {isEs ? '¿Guardar los cambios?' : 'Save changes?'}
            </h3>
            <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.45, color: isLight ? '#475569' : '#94a3b8' }}>
              {isEs
                ? 'Cambiaste el encuadre del fondo. ¿Quieres guardar la nueva posición antes de salir?'
                : 'You changed the background position. Do you want to save before leaving?'}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.25rem' }}>
              <button
                type="button"
                onClick={onCancelPrompt}
                disabled={isSaving}
                style={{
                  minHeight: '38px',
                  padding: '0.45rem 0.9rem',
                  borderRadius: '10px',
                  border: isLight ? '1px solid #cbd5e1' : '1px solid rgba(255, 255, 255, 0.16)',
                  background: 'transparent',
                  color: isLight ? '#334155' : '#cbd5e1',
                  fontSize: '0.86rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isEs ? 'Seguir editando' : 'Keep editing'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onDiscard) onDiscard();
                  else onClose();
                }}
                disabled={isSaving}
                style={{
                  minHeight: '38px',
                  padding: '0.45rem 0.95rem',
                  borderRadius: '10px',
                  border: '1px solid rgba(239, 68, 68, 0.45)',
                  background: 'rgba(239, 68, 68, 0.14)',
                  color: '#ef4444',
                  fontSize: '0.86rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isEs ? 'Descartar' : 'Discard'}
              </button>
              <button
                type="button"
                onClick={() => onSave(buildSerializedSavePosition())}
                disabled={isSaving}
                style={{
                  minHeight: '38px',
                  padding: '0.45rem 1.05rem',
                  borderRadius: '10px',
                  border: 'none',
                  background: accentColor,
                  color: '#ffffff',
                  fontSize: '0.88rem',
                  fontWeight: 700,
                  cursor: isSaving ? 'wait' : 'pointer',
                }}
              >
                {isSaving ? (isEs ? 'Guardando...' : 'Saving...') : (isEs ? 'Guardar y salir' : 'Save & exit')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};

interface ProfileAvatarRepositionModalProps {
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

export const ProfileAvatarRepositionModal: React.FC<ProfileAvatarRepositionModalProps> = ({
  isOpen,
  imageUrl,
  initialPosition,
  language,
  isLight,
  accentColor = 'var(--accent-primary)',
  isSaving = false,
  onSave,
  onClose,
}) => {
  const isEs = language === 'es';
  const imgRef = useRef<HTMLImageElement | null>(null);
  const naturalSizeRef = useImageNaturalSize(imageUrl);
  const initialParsed = parseAvatarPosition(initialPosition);
  const initialFormatted = formatPosition(initialParsed.x, initialParsed.y);
  const livePosRef = useRef<string>(initialFormatted);
  const [committedPos, setCommittedPos] = useState<string>(initialFormatted);
  const [zoom, setZoom] = useState<number>(initialParsed.zoom);
  const zoomRef = useRef<number>(initialParsed.zoom);
  const [isDragging, setIsDragging] = useState(false);

  const pinchStateRef = useRef<{
    initialDistance: number;
    initialZoom: number;
  } | null>(null);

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
    zoomRef.current = initialParsed.zoom;
    setZoom(initialParsed.zoom);
    if (imgRef.current) {
      imgRef.current.style.objectPosition = initialFormatted;
      imgRef.current.style.transformOrigin = initialFormatted;
      imgRef.current.style.transform = initialParsed.zoom > 1.01 ? `scale(${initialParsed.zoom})` : '';
    }
  }, [isOpen, initialFormatted, initialParsed.zoom]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const parsedCurrent = parsePosition(committedPos);
  const isCentered = Math.abs(parsedCurrent.x - 50) < 0.2 && Math.abs(parsedCurrent.y - 50) < 0.2 && zoom <= 1.01;

  const applyTransform = (pos: string, nextZoom: number) => {
    livePosRef.current = pos;
    zoomRef.current = nextZoom;
    if (imgRef.current) {
      imgRef.current.style.objectPosition = pos;
      imgRef.current.style.transformOrigin = pos;
      imgRef.current.style.transform = nextZoom > 1.01 ? `scale(${nextZoom})` : '';
    }
  };

  const applyPosition = (pos: string) => {
    applyTransform(pos, zoomRef.current);
  };

  const handleZoomChange = (nextZoom: number) => {
    const clamped = Math.round(Math.max(1, Math.min(2.5, nextZoom)) * 100) / 100;
    setZoom(clamped);
    applyTransform(livePosRef.current, clamped);
  };

  const getTouchDistance = (t1: React.Touch, t2: React.Touch) => {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      dragStateRef.current = null;
      setIsDragging(false);
      pinchStateRef.current = {
        initialDistance: Math.max(1, getTouchDistance(e.touches[0], e.touches[1])),
        initialZoom: zoomRef.current,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStateRef.current) {
      e.preventDefault();
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const ratio = dist / pinchStateRef.current.initialDistance;
      handleZoomChange(pinchStateRef.current.initialZoom * ratio);
    }
  };

  const handleTouchEnd = () => {
    if (pinchStateRef.current) {
      pinchStateRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pinchStateRef.current) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const size = 240;
    const currentZoom = zoomRef.current;
    const { width: nw, height: nh } = naturalSizeRef.current;
    let overflowX = size;
    let overflowY = size;
    if (nw > 0 && nh > 0) {
      const scale = Math.max(size / nw, size / nh);
      overflowX = Math.max(0, nw * scale * currentZoom - size);
      overflowY = Math.max(0, nh * scale * currentZoom - size);
    } else if (currentZoom > 1) {
      overflowX = size * (currentZoom - 1);
      overflowY = size * (currentZoom - 1);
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
    const sensitivity = 1.2;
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

  const handleReset = () => {
    setZoom(1);
    applyTransform('50% 50%', 1);
    setCommittedPos('50% 50%');
  };

  return createPortal(
    <div
      className="avatar-reposition-modal-overlay"
      onClick={() => {
        if (!isDragging && !isSaving) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 95,
        background: isLight ? 'rgba(15, 23, 42, 0.55)' : 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card"
        style={{
          width: '100%',
          maxWidth: '420px',
          borderRadius: '20px',
          padding: '1.5rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.25rem',
          background: isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(20, 22, 30, 0.96)',
          border: isLight ? '1px solid rgba(0, 0, 0, 0.1)' : '1px solid rgba(255, 255, 255, 0.12)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {isEs ? 'Encuadrar foto de perfil' : 'Reposition profile picture'}
            </h3>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {isEs
                ? 'Arrastrá la imagen dentro del círculo para ajustar el encuadre'
                : 'Drag the image inside the circle to adjust framing'}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', padding: '0.5rem 0' }}>
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            style={{
              position: 'relative',
              width: 240,
              height: 240,
              borderRadius: '50%',
              overflow: 'hidden',
              border: `3px solid ${accentColor}`,
              boxShadow: 'var(--shadow-lg)',
              touchAction: 'none',
              userSelect: 'none',
              cursor: isDragging ? 'grabbing' : 'grab',
            }}
          >
            <img
              ref={imgRef}
              src={imageUrl}
              alt=""
              draggable={false}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                objectPosition: committedPos,
                transformOrigin: committedPos,
                transform: zoom > 1.01 ? `scale(${zoom})` : undefined,
                pointerEvents: 'none',
                display: 'block',
              }}
            />
            <div
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: 0,
                  right: 0,
                  borderTop: '1px dashed rgba(255, 255, 255, 0.35)',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: 0,
                  bottom: 0,
                  borderLeft: '1px dashed rgba(255, 255, 255, 0.35)',
                }}
              />
            </div>
          </div>
        </div>

        {/* Zoom Slider (desktop only) */}
        <div
          className="avatar-zoom-slider-row"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.65rem',
            padding: '0 0.25rem',
          }}
        >
          <button
            type="button"
            onClick={() => handleZoomChange(zoom - 0.1)}
            disabled={zoom <= 1 || isSaving}
            aria-label={isEs ? 'Alejar' : 'Zoom out'}
            style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-tertiary)',
              color: 'var(--text-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: zoom <= 1 || isSaving ? 'not-allowed' : 'pointer',
              opacity: zoom <= 1 ? 0.45 : 1,
              flexShrink: 0,
            }}
          >
            <Minus size={14} />
          </button>
          <input
            type="range"
            min={1}
            max={2.5}
            step={0.05}
            value={zoom}
            onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
            disabled={isSaving}
            aria-label={isEs ? 'Zoom de imagen' : 'Image zoom'}
            style={{
              flex: 1,
              accentColor,
              cursor: isSaving ? 'wait' : 'pointer',
            }}
          />
          <button
            type="button"
            onClick={() => handleZoomChange(zoom + 0.1)}
            disabled={zoom >= 2.5 || isSaving}
            aria-label={isEs ? 'Acercar' : 'Zoom in'}
            style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-tertiary)',
              color: 'var(--text-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: zoom >= 2.5 || isSaving ? 'not-allowed' : 'pointer',
              opacity: zoom >= 2.5 ? 0.45 : 1,
              flexShrink: 0,
            }}
          >
            <Plus size={14} />
          </button>
          <span
            style={{
              minWidth: '42px',
              textAlign: 'right',
              fontSize: '0.78rem',
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
              color: 'var(--text-secondary)',
            }}
          >
            {Math.round(zoom * 100)}%
          </span>
        </div>

        {/* Zoom hint (mobile only) */}
        <p
          className="avatar-zoom-mobile-hint"
          style={{
            margin: 0,
            textAlign: 'center',
            fontSize: '0.78rem',
            color: 'var(--text-muted)',
          }}
        >
          {isEs
            ? `Pellizcá con dos dedos para hacer zoom${zoom > 1.01 ? ` (${Math.round(zoom * 100)}%)` : ''}`
            : `Pinch with two fingers to zoom${zoom > 1.01 ? ` (${Math.round(zoom * 100)}%)` : ''}`}
        </p>

        <div className="avatar-reposition-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleReset}
            disabled={isCentered || isSaving}
            className="btn-secondary avatar-reposition-btn avatar-reposition-btn-center"
            style={{
              minHeight: '38px',
              padding: '0.45rem 0.85rem',
              borderRadius: '10px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.35rem',
              fontSize: '0.84rem',
              fontWeight: 600,
              opacity: isCentered ? 0.5 : 1,
              cursor: isCentered || isSaving ? 'not-allowed' : 'pointer',
            }}
          >
            <RotateCcw size={14} />
            <span>{isEs ? 'Centrar' : 'Center'}</span>
          </button>
          <div className="avatar-reposition-primary-group" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="btn-secondary avatar-reposition-btn avatar-reposition-btn-cancel"
              style={{
                minHeight: '38px',
                padding: '0.45rem 0.9rem',
                borderRadius: '10px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.35rem',
                fontSize: '0.84rem',
                fontWeight: 600,
              }}
            >
              <X size={14} />
              <span>{isEs ? 'Cancelar' : 'Cancel'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const p = parsePosition(livePosRef.current);
                onSave(serializeAvatarPosition(p.x, p.y, zoomRef.current));
              }}
              disabled={isSaving}
              className="avatar-reposition-btn avatar-reposition-btn-save"
              style={{
                minHeight: '38px',
                padding: '0.45rem 1.05rem',
                borderRadius: '10px',
                border: 'none',
                background: accentColor,
                color: '#ffffff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.35rem',
                fontSize: '0.86rem',
                fontWeight: 700,
                cursor: isSaving ? 'wait' : 'pointer',
              }}
            >
              <Check size={14} />
              <span>{isSaving ? (isEs ? 'Guardando...' : 'Saving...') : (isEs ? 'Listo' : 'Done')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
