export interface ResponsiveArtworkPositions {
  desktop: string;
  mobile: string;
}

const DEFAULT_POS = '50% 50%';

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
