import type React from 'react';

export interface ResponsiveArtworkPositions {
  desktop: string;
  mobile: string;
}

export interface AvatarPosition {
  x: number;
  y: number;
  zoom: number;
}

const DEFAULT_POS = '50% 50%';

const parseAxis = (raw: string | undefined, fallback: number): number => {
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  if (lower === 'left' || lower === 'top') return 0;
  if (lower === 'center') return 50;
  if (lower === 'right' || lower === 'bottom') return 100;
  const num = parseFloat(raw.replace('%', ''));
  if (Number.isNaN(num)) return fallback;
  return Math.max(0, Math.min(100, num));
};

export const parseAvatarPosition = (raw?: string | null): AvatarPosition => {
  if (!raw || typeof raw !== 'string') return { x: 50, y: 50, zoom: 1 };
  const parts = raw.trim().split(/\s+/);
  const x = parseAxis(parts[0], 50);
  const y = parseAxis(parts[1], 50);
  const zRaw = parts[2] ? parseFloat(parts[2]) : 1;
  const zoom = Number.isNaN(zRaw) ? 1 : Math.max(1, Math.min(2.5, zRaw));
  return { x, y, zoom };
};

export const serializeAvatarPosition = (x: number, y: number, zoom: number): string => {
  const rx = Math.round(Math.max(0, Math.min(100, x)) * 10) / 10;
  const ry = Math.round(Math.max(0, Math.min(100, y)) * 10) / 10;
  const rz = Math.round(Math.max(1, Math.min(2.5, zoom)) * 100) / 100;
  return rz <= 1.01 ? `${rx}% ${ry}%` : `${rx}% ${ry}% ${rz}`;
};

export const getAvatarImageStyle = (pos?: string | null): React.CSSProperties => {
  const { x, y, zoom } = parseAvatarPosition(pos);
  const objPos = `${x}% ${y}%`;
  if (zoom <= 1.01) {
    return { objectPosition: objPos };
  }
  return {
    objectPosition: objPos,
    transform: `scale(${zoom})`,
    transformOrigin: objPos,
  };
};

export const parseResponsivePosition = (raw?: string | null): ResponsiveArtworkPositions => {
  if (!raw || typeof raw !== 'string') {
    return { desktop: DEFAULT_POS, mobile: DEFAULT_POS };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { desktop: DEFAULT_POS, mobile: DEFAULT_POS };
  }
  if (trimmed.includes('|')) {
    const [d, m] = trimmed.split('|').map((part) => part.trim());
    return {
      desktop: d || DEFAULT_POS,
      mobile: m || d || DEFAULT_POS,
    };
  }
  return {
    desktop: trimmed,
    mobile: trimmed,
  };
};

export const serializeResponsivePosition = (desktop: string, mobile: string): string => {
  const d = (desktop || DEFAULT_POS).trim();
  const m = (mobile || DEFAULT_POS).trim();
  return d === m ? d : `${d}|${m}`;
};

export const resolveResponsivePosition = (raw?: string | null, isMobile?: boolean): string => {
  const parsed = parseResponsivePosition(raw);
  return isMobile ? parsed.mobile : parsed.desktop;
};
