import { apiClient } from '../api/client';

export type ShareCardFormat = 'square' | 'story';
export type ShareCardTheme = 'light' | 'dark';

export interface ShareCardCategoryStat {
  key: string;
  label: string;
  count: number;
  total: number;
  color: string;
}

export interface ShareCardFavoriteItem {
  title: string;
  item_type: string;
  image_url?: string | null;
  rating?: number | null;
  color?: string;
  categoryLabel?: string;
  progressLabel?: string | null;
  isHundredPercent?: boolean;
}

export interface ProfileShareCardData {
  username: string;
  photoUrl?: string | null;
  accentColor?: string | null;
  totalCompleted: number;
  guidesCount: number;
  categories: ShareCardCategoryStat[];
  language: 'es' | 'en';
  theme?: ShareCardTheme;
}

export interface FavoritesShareCardData {
  username: string;
  photoUrl?: string | null;
  accentColor?: string | null;
  favorites: ShareCardFavoriteItem[];
  language: 'es' | 'en';
  theme?: ShareCardTheme;
}

export interface GuideShareCardData {
  id: number;
  title: string;
  creatorUsername?: string | null;
  itemsCount: number;
  averageRating?: number | null;
  bannerUrl?: string | null;
  coverUrl?: string | null;
  accentColor?: string | null;
  completedCount?: number;
  skippedCount?: number;
  progressPercent?: number;
  includeProgress?: boolean;
  progressUsername?: string | null;
  progressUserPhotoUrl?: string | null;
  language: 'es' | 'en';
  theme?: ShareCardTheme;
}

export interface ReviewShareCardData {
  itemTitle: string;
  itemType: string;
  categoryLabel: string;
  categoryColor: string;
  posterUrl?: string | null;
  rating?: number | null;
  reviewText?: string | null;
  username: string;
  userPhotoUrl?: string | null;
  shareUrl?: string;
  language: 'es' | 'en';
  theme?: ShareCardTheme;
}

const FONT_HEADING = '"Plus Jakarta Sans", "DM Sans", system-ui, -apple-system, sans-serif';
const FONT_BODY = '"DM Sans", system-ui, -apple-system, sans-serif';

const FALLBACK_CATEGORY_HEX: Record<string, string> = {
  '--color-movie': '#4ade80',
  '--color-series': '#fb7185',
  '--color-anime': '#f472b6',
  '--color-book': '#f59e0b',
  '--color-comic': '#fb923c',
  '--color-manga': '#60a5fa',
  '--color-game': '#c084fc',
  '--color-guide': '#2dd4bf',
  '--accent-primary': '#f59e0b',
};

function resolveCanvasHexColor(raw: string | null | undefined, fallback = '#f59e0b'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  let val = raw.trim();
  const varMatch = val.match(/^var\(\s*(--[a-zA-Z0-9-_]+)/);
  if (varMatch) {
    const varName = varMatch[1];
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const computed = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
      if (computed) val = computed;
      else if (FALLBACK_CATEGORY_HEX[varName]) val = FALLBACK_CATEGORY_HEX[varName];
    } else if (FALLBACK_CATEGORY_HEX[varName]) {
      val = FALLBACK_CATEGORY_HEX[varName];
    }
  }
  if (/^#[0-9a-fA-F]{6}$/.test(val)) return val;
  if (/^#[0-9a-fA-F]{3}$/.test(val)) {
    return `#${val[1]}${val[1]}${val[2]}${val[2]}${val[3]}${val[3]}`;
  }
  return fallback;
}

function resolveCorsSafeImageUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
      return trimmed;
    }
    const base = (apiClient.defaults.baseURL || '/api/v1').replace(/\/+$/, '');
    return `${base}/seo/image-proxy?url=${encodeURIComponent(trimmed)}`;
  } catch {
    return trimmed;
  }
}

function loadImageCorsSafe(url: string | null | undefined, timeoutMs = 6000): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let done = false;
    const finish = (val: HTMLImageElement | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = resolveCorsSafeImageUrl(url);
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius = 0
) {
  ctx.save();
  if (radius > 0) {
    drawRoundedRect(ctx, x, y, w, h, radius);
    ctx.clip();
  }
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = w / Math.max(1, h);
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / boxRatio;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  // Ellipsis on last line if truncated
  const joined = lines.join(' ');
  if (joined.length < text.trim().length && lines.length > 0) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[lines.length - 1] = `${last}…`;
  }
  return lines;
}

function drawPathdLogoMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const s = size / 200;
  ctx.save();
  ctx.translate(x, y);
  // Amber stem
  ctx.fillStyle = '#f59e0b';
  drawRoundedRect(ctx, 14 * s, 14 * s, 34 * s, 172 * s, 17 * s);
  ctx.fill();
  // Green bar
  ctx.fillStyle = '#4ade80';
  drawRoundedRect(ctx, 60 * s, 14 * s, 94 * s, 34 * s, 17 * s);
  ctx.fill();
  // Blue bar
  ctx.fillStyle = '#60a5fa';
  drawRoundedRect(ctx, 60 * s, 60 * s, 126 * s, 34 * s, 17 * s);
  ctx.fill();
  // Purple bar
  ctx.fillStyle = '#c084fc';
  drawRoundedRect(ctx, 60 * s, 106 * s, 80 * s, 34 * s, 17 * s);
  ctx.fill();
  ctx.restore();
}

function resolveShareTheme(explicit?: ShareCardTheme): ShareCardTheme {
  if (explicit === 'light' || explicit === 'dark') return explicit;
  if (typeof document !== 'undefined') {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }
  return 'dark';
}

interface CardPalette {
  isLight: boolean;
  bgStart: string;
  bgMid: string;
  bgEnd: string;
  glow1Alpha: string;
  glow2Color: string;
  glowZero: string;
  frameBorder: string;
  cardBg: string;
  cardBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textDim: string;
  trackBg: string;
  footerDivider: string;
  footerBrand: string;
  footerUrl: string;
  guideKpiColor: string;
  emptyStar: string;
  starFill: string;
  starText: string;
  posterBorder: string;
  posterShadow: string;
}

function getCardPalette(theme: ShareCardTheme): CardPalette {
  if (theme === 'light') {
    return {
      isLight: true,
      bgStart: '#f8fafc',
      bgMid: '#eef2f7',
      bgEnd: '#f1f5f9',
      glow1Alpha: '22',
      glow2Color: 'rgba(59, 130, 246, 0.12)',
      glowZero: 'rgba(248, 250, 252, 0)',
      frameBorder: 'rgba(15, 23, 42, 0.09)',
      cardBg: 'rgba(255, 255, 255, 0.94)',
      cardBorder: 'rgba(15, 23, 42, 0.10)',
      textPrimary: '#0f172a',
      textSecondary: '#334155',
      textMuted: '#64748b',
      textDim: '#94a3b8',
      trackBg: 'rgba(15, 23, 42, 0.09)',
      footerDivider: 'rgba(15, 23, 42, 0.10)',
      footerBrand: '#0f172a',
      footerUrl: '#475569',
      guideKpiColor: '#0d9488',
      emptyStar: 'rgba(15, 23, 42, 0.15)',
      starFill: '#f59e0b',
      starText: '#d97706',
      posterBorder: 'rgba(15, 23, 42, 0.12)',
      posterShadow: 'rgba(15, 23, 42, 0.22)',
    };
  }
  return {
    isLight: false,
    bgStart: '#090d16',
    bgMid: '#0d1424',
    bgEnd: '#090d16',
    glow1Alpha: '30',
    glow2Color: 'rgba(96, 165, 250, 0.16)',
    glowZero: 'rgba(9, 13, 22, 0)',
    frameBorder: 'rgba(255, 255, 255, 0.08)',
    cardBg: 'rgba(18, 24, 38, 0.88)',
    cardBorder: 'rgba(255, 255, 255, 0.09)',
    textPrimary: '#f8fafc',
    textSecondary: 'rgba(226, 232, 240, 0.88)',
    textMuted: 'rgba(148, 163, 184, 0.78)',
    textDim: 'rgba(148, 163, 184, 0.55)',
    trackBg: 'rgba(255, 255, 255, 0.08)',
    footerDivider: 'rgba(255, 255, 255, 0.10)',
    footerBrand: '#f8fafc',
    footerUrl: 'rgba(226, 232, 240, 0.80)',
    guideKpiColor: '#2dd4bf',
    emptyStar: 'rgba(255, 255, 255, 0.16)',
    starFill: '#fbbf24',
    starText: '#fbbf24',
    posterBorder: 'rgba(255, 255, 255, 0.16)',
    posterShadow: 'rgba(0, 0, 0, 0.55)',
  };
}

function drawBaseBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  accent: string,
  palette: CardPalette
) {
  const bgGrad = ctx.createLinearGradient(0, 0, w, h);
  bgGrad.addColorStop(0, palette.bgStart);
  bgGrad.addColorStop(0.55, palette.bgMid);
  bgGrad.addColorStop(1, palette.bgEnd);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle accent glow top-left
  const glow1 = ctx.createRadialGradient(w * 0.15, h * 0.12, 0, w * 0.15, h * 0.12, w * 0.65);
  glow1.addColorStop(0, `${accent}${palette.glow1Alpha}`);
  glow1.addColorStop(1, palette.glowZero);
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, w, h);

  // Subtle secondary glow bottom-right
  const glow2 = ctx.createRadialGradient(w * 0.88, h * 0.88, 0, w * 0.88, h * 0.88, w * 0.55);
  glow2.addColorStop(0, palette.glow2Color);
  glow2.addColorStop(1, palette.glowZero);
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, w, h);

  // Subtle outer frame border
  ctx.strokeStyle = palette.frameBorder;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 28, 28, w - 56, h - 56, 36);
  ctx.stroke();
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  subtitle: string,
  palette: CardPalette
) {
  const isStory = h > w;
  // Keep 9:16 footer safely above Instagram/WhatsApp/TikTok bottom UI (~240px)
  const footerY = isStory ? h - 256 : h - 88;
  ctx.strokeStyle = palette.footerDivider;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(64, footerY - (isStory ? 30 : 26));
  ctx.lineTo(w - 64, footerY - (isStory ? 30 : 26));
  ctx.stroke();

  const logoSize = isStory ? 44 : 42;
  drawPathdLogoMark(ctx, 64, footerY - 8, logoSize);

  ctx.font = `800 ${isStory ? 38 : 34}px ${FONT_HEADING}`;
  ctx.fillStyle = palette.footerBrand;
  ctx.textBaseline = 'middle';
  const textX = 64 + logoSize + 14;
  ctx.fillText('Path', textX, footerY + 14);
  const pathW = ctx.measureText('Path').width;
  ctx.fillStyle = '#f59e0b';
  ctx.fillText('d', textX + pathW, footerY + 14);

  ctx.font = `600 ${isStory ? 28 : 25}px ${FONT_BODY}`;
  ctx.fillStyle = palette.footerUrl;
  ctx.textAlign = 'right';
  ctx.fillText(subtitle, w - 64, footerY + 14);
  ctx.textAlign = 'left';
}

function drawAvatar(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  cx: number,
  cy: number,
  radius: number,
  username: string,
  accent: string
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (img) {
    drawImageCover(ctx, img, cx - radius, cy - radius, radius * 2, radius * 2);
  } else {
    const grad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
    grad.addColorStop(0, accent);
    grad.addColorStop(1, '#4f46e5');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.font = `800 ${Math.round(radius * 0.9)}px ${FONT_HEADING}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((username[0] || 'P').toUpperCase(), cx, cy + 2);
  }
  ctx.restore();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 2, 0, Math.PI * 2);
  ctx.stroke();
}

function drawCategoryIcon(
  ctx: CanvasRenderingContext2D,
  categoryKey: string,
  x: number,
  y: number,
  size: number,
  color: string
) {
  const key = (categoryKey || '').toLowerCase().trim();
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const strokePaths = (ds: string[]) => {
    for (const d of ds) {
      ctx.stroke(new Path2D(d));
    }
  };

  switch (key) {
    case 'movie': {
      drawRoundedRect(ctx, 3, 3, 18, 18, 2);
      ctx.stroke();
      strokePaths([
        'M7 3v18',
        'M3 7.5h4',
        'M3 12h18',
        'M3 16.5h4',
        'M17 3v18',
        'M17 7.5h4',
        'M17 16.5h4',
      ]);
      break;
    }
    case 'series': {
      strokePaths(['m17 2-5 5-5-5']);
      drawRoundedRect(ctx, 2, 7, 20, 15, 2);
      ctx.stroke();
      break;
    }
    case 'anime': {
      ctx.translate(12, 12);
      ctx.rotate(Math.PI / 4);
      ctx.translate(-12, -12);
      strokePaths([
        'M 1.8 9.2 C 7.2 9.2 9.2 7.2 9.2 1.8',
        'M 14.8 1.8 C 14.8 7.2 16.8 9.2 22.2 9.2',
        'M 22.2 14.8 C 16.8 14.8 14.8 16.8 14.8 22.2',
        'M 9.2 22.2 C 9.2 16.8 7.2 14.8 1.8 14.8',
      ]);
      break;
    }
    case 'book': {
      strokePaths([
        'M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20',
      ]);
      break;
    }
    case 'comic': {
      strokePaths([
        'M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z',
      ]);
      break;
    }
    case 'manga': {
      strokePaths([
        'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719',
      ]);
      break;
    }
    case 'game': {
      strokePaths([
        'M6 11h4',
        'M8 9v4',
        'M15 12h0.01',
        'M18 10h0.01',
        'M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z',
      ]);
      break;
    }
    default: {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(12, 12, 7, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

export async function renderProfileShareCard(
  data: ProfileShareCardData,
  format: ShareCardFormat
): Promise<HTMLCanvasElement> {
  const w = 1080;
  const h = format === 'story' ? 1920 : 1080;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const isEs = data.language === 'es';
  const palette = getCardPalette(resolveShareTheme(data.theme));
  const accent = resolveCanvasHexColor(data.accentColor, '#f59e0b');

  drawBaseBackground(ctx, w, h, accent, palette);

  const avatarImg = await loadImageCorsSafe(data.photoUrl);
  const isStory = format === 'story';
  const topOffset = isStory ? 236 : 68;
  const avatarR = isStory ? 68 : 62;
  const avatarCx = 68 + avatarR;
  const avatarCy = topOffset + avatarR;
  const headerTextX = avatarCx + avatarR + 30;

  // Header: Avatar + Username (clean, centered with avatar — no redundant subtitle)
  drawAvatar(ctx, avatarImg, avatarCx, avatarCy, avatarR, data.username, accent);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 68 : 58}px ${FONT_HEADING}`;
  ctx.fillStyle = palette.textPrimary;
  ctx.fillText(data.username, headerTextX, avatarCy + 2);
  ctx.textBaseline = 'alphabetic';

  // 2 KPI Stat Cards (Completadas & Guías)
  const kpiY = topOffset + (isStory ? 164 : 154);
  const kpiGap = 28;
  const kpiW = (w - 128 - kpiGap) / 2;
  const kpiH = isStory ? 200 : 162;

  const kpis = [
    {
      value: String(data.totalCompleted),
      label: isEs ? 'Obras completadas' : 'Completed works',
      color: accent,
    },
    {
      value: String(data.guidesCount),
      label: isEs ? 'Guías' : 'Guides',
      color: palette.guideKpiColor,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = 64 + idx * (kpiW + kpiGap);
    ctx.fillStyle = palette.cardBg;
    drawRoundedRect(ctx, x, kpiY, kpiW, kpiH, 26);
    ctx.fill();
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `800 ${isStory ? 82 : 66}px ${FONT_HEADING}`;
    ctx.fillStyle = kpi.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(kpi.value, x + kpiW / 2, kpiY + kpiH * 0.42);

    ctx.font = `600 ${isStory ? 30 : 25}px ${FONT_BODY}`;
    ctx.fillStyle = palette.textSecondary;
    ctx.fillText(kpi.label, x + kpiW / 2, kpiY + kpiH * 0.78);
  });
  ctx.textAlign = 'left';

  // Category Breakdown Card
  const catsY = kpiY + kpiH + 30;
  const catsH = h - catsY - (isStory ? 312 : 146);
  ctx.fillStyle = palette.cardBg;
  drawRoundedRect(ctx, 64, catsY, w - 128, catsH, 28);
  ctx.fill();
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `800 ${isStory ? 38 : 30}px ${FONT_HEADING}`;
  ctx.fillStyle = palette.textPrimary;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(isEs ? 'Progreso por categoría' : 'Progress by category', 100, catsY + (isStory ? 62 : 56));

  ctx.textAlign = 'right';
  ctx.font = `600 ${isStory ? 24 : 20}px ${FONT_BODY}`;
  ctx.fillStyle = palette.textMuted;
  ctx.fillText(isEs ? 'completadas / total' : 'completed / total', w - 100, catsY + (isStory ? 60 : 54));
  ctx.textAlign = 'left';

  const sortedCats = data.categories;
  const rowStartY = catsY + (isStory ? 108 : 88);
  const availableH = catsH - (isStory ? 128 : 106);
  const rowStep = availableH / Math.max(1, sortedCats.length);

  sortedCats.forEach((cat, i) => {
    const ry = rowStartY + i * rowStep;
    const barX = 100;
    const barW = w - 200;
    const barH = isStory ? 22 : 15;
    const iconSize = isStory ? 32 : 24;
    const catHex = resolveCanvasHexColor(cat.color, accent);
    const totalVal = Math.max(cat.total || 0, cat.count || 0);

    // Category icon matching Pathd UI
    drawCategoryIcon(ctx, cat.key, barX, ry + (isStory ? 0 : 1), iconSize, catHex);

    ctx.font = `700 ${isStory ? 36 : 26}px ${FONT_BODY}`;
    ctx.fillStyle = totalVal > 0 ? palette.textPrimary : palette.textMuted;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(cat.label, barX + iconSize + (isStory ? 14 : 12), ry + (isStory ? 28 : 22));

    // Right side: bold completed count + muted "/ total"
    const totalText = ` / ${totalVal}`;
    ctx.font = `600 ${isStory ? 28 : 22}px ${FONT_BODY}`;
    const totalTextW = ctx.measureText(totalText).width;
    ctx.textAlign = 'right';
    ctx.fillStyle = palette.textMuted;
    ctx.fillText(totalText, barX + barW, ry + (isStory ? 28 : 22));

    ctx.font = `800 ${isStory ? 38 : 27}px ${FONT_HEADING}`;
    ctx.fillStyle = cat.count > 0 ? catHex : palette.textDim;
    ctx.fillText(String(cat.count), barX + barW - totalTextW, ry + (isStory ? 28 : 22));
    ctx.textAlign = 'left';

    const trackY = ry + (isStory ? 46 : 31);
    ctx.fillStyle = palette.trackBg;
    drawRoundedRect(ctx, barX, trackY, barW, barH, barH / 2);
    ctx.fill();

    if (cat.count > 0 && totalVal > 0) {
      const ratio = Math.min(1, cat.count / totalVal);
      const fillW = Math.max(barH * 1.4, ratio * barW);
      ctx.fillStyle = catHex;
      drawRoundedRect(ctx, barX, trackY, fillW, barH, barH / 2);
      ctx.fill();
    }
  });

  drawFooter(ctx, w, h, `pathd.net/user/${data.username}`, palette);
  return canvas;
}

function selectBalancedFavorites(
  favorites: ShareCardFavoriteItem[],
  maxItems: number
): ShareCardFavoriteItem[] {
  if (favorites.length <= maxItems) return favorites;
  const pickedIndices = new Set<number>();
  const seenCats = new Set<string>();

  // Pass 1: guarantee at least 1 favorite from each category present
  favorites.forEach((item, idx) => {
    const cat = item.item_type || 'other';
    if (!seenCats.has(cat) && pickedIndices.size < maxItems) {
      seenCats.add(cat);
      pickedIndices.add(idx);
    }
  });

  // Pass 2: fill any remaining slots in exact profile order
  favorites.forEach((_, idx) => {
    if (!pickedIndices.has(idx) && pickedIndices.size < maxItems) {
      pickedIndices.add(idx);
    }
  });

  // Return strictly in the user's exact Profile order
  return favorites.filter((_, idx) => pickedIndices.has(idx));
}

export async function renderFavoritesShareCard(
  data: FavoritesShareCardData,
  format: ShareCardFormat
): Promise<HTMLCanvasElement> {
  const w = 1080;
  const h = format === 'story' ? 1920 : 1080;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const isEs = data.language === 'es';
  const palette = getCardPalette(resolveShareTheme(data.theme));
  const accent = resolveCanvasHexColor(data.accentColor, '#f59e0b');

  drawBaseBackground(ctx, w, h, accent, palette);

  const maxSlots = format === 'story' ? 9 : 7;
  const items = selectBalancedFavorites(data.favorites, maxSlots);
  const [avatarImg, ...posterImgs] = await Promise.all([
    loadImageCorsSafe(data.photoUrl),
    ...items.map((it) => loadImageCorsSafe(it.image_url)),
  ]);

  const isStory = format === 'story';
  const topOffset = isStory ? 236 : 64;
  const avatarR = isStory ? 50 : 46;
  const avatarCx = 68 + avatarR;
  const avatarCy = topOffset + avatarR;
  drawAvatar(ctx, avatarImg, avatarCx, avatarCy, avatarR, data.username, accent);

  const favHeading = isEs ? `Los favoritos de ${data.username}` : `${data.username}'s Favorites`;
  const headingX = avatarCx + avatarR + 26;
  const maxHeadingW = w - headingX - 64;
  let headingSize = isStory ? 52 : 46;
  ctx.font = `800 ${headingSize}px ${FONT_HEADING}`;
  while (headingSize > 30 && ctx.measureText(favHeading).width > maxHeadingW) {
    headingSize -= 2;
    ctx.font = `800 ${headingSize}px ${FONT_HEADING}`;
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.textPrimary;
  ctx.fillText(favHeading, headingX, avatarCy + 2);
  ctx.textBaseline = 'alphabetic';

  // Balanced grid: 4 cols for 7 items in 1:1 (4 + 3 centered), 3 cols otherwise
  const cols = format === 'square' && items.length === 7 ? 4 : 3;
  const rows = Math.ceil(Math.max(1, items.length) / cols);
  const gridX = 64;
  const gridY = topOffset + avatarR * 2 + (isStory ? 32 : 30);
  const gridW = w - 128;
  const gridH = h - gridY - (isStory ? 312 : 144);
  const gap = cols === 4 ? 18 : (isStory ? 22 : 24);
  const cellW = (gridW - gap * (cols - 1)) / cols;
  const cellH = Math.min(format === 'story' ? 398 : 340, (gridH - gap * (rows - 1)) / Math.max(1, rows));

  if (items.length === 0) {
    ctx.fillStyle = palette.cardBg;
    drawRoundedRect(ctx, gridX, gridY, gridW, 240, 24);
    ctx.fill();
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = `600 28px ${FONT_BODY}`;
    ctx.fillStyle = palette.textMuted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      isEs ? 'Aún no hay obras destacadas' : 'No favorite works yet',
      w / 2,
      gridY + 120
    );
    ctx.textAlign = 'left';
  } else {
    items.forEach((item, idx) => {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const itemsInThisRow = row === rows - 1 ? items.length - row * cols : cols;
      const rowWidth = itemsInThisRow * cellW + (itemsInThisRow - 1) * gap;
      const rowStartX = gridX + (gridW - rowWidth) / 2;
      const x = rowStartX + col * (cellW + gap);
      const y = gridY + row * (cellH + gap);
      const catColor = resolveCanvasHexColor(item.color, accent);
      const poster = posterImgs[idx];

      // Card base
      ctx.fillStyle = '#121826';
      drawRoundedRect(ctx, x, y, cellW, cellH, 20);
      ctx.fill();

      if (poster) {
        drawImageCover(ctx, poster, x, y, cellW, cellH, 20);
      } else {
        // Stylized fallback cover when image blocks CORS or is absent
        const grad = ctx.createLinearGradient(x, y, x + cellW, y + cellH);
        grad.addColorStop(0, `${catColor}44`);
        grad.addColorStop(1, '#121826');
        ctx.fillStyle = grad;
        drawRoundedRect(ctx, x, y, cellW, cellH, 20);
        ctx.fill();
      }

      // Bottom scrim for readable title
      ctx.save();
      drawRoundedRect(ctx, x, y, cellW, cellH, 20);
      ctx.clip();
      const scrim = ctx.createLinearGradient(x, y + cellH * 0.42, x, y + cellH);
      scrim.addColorStop(0, 'rgba(9, 13, 22, 0)');
      scrim.addColorStop(0.65, 'rgba(9, 13, 22, 0.82)');
      scrim.addColorStop(1, 'rgba(9, 13, 22, 0.96)');
      ctx.fillStyle = scrim;
      ctx.fillRect(x, y, cellW, cellH);
      ctx.restore();

      // 100% golden pill top-right if completed at 100%
      if (item.isHundredPercent) {
        const badgeText = '100%';
        ctx.font = `800 ${cols === 4 ? 17 : 20}px ${FONT_HEADING}`;
        const bw = ctx.measureText(badgeText).width + 22;
        const bh = cols === 4 ? 30 : 34;
        ctx.fillStyle = 'rgba(9, 13, 22, 0.84)';
        drawRoundedRect(ctx, x + cellW - bw - 12, y + 12, bw, bh, bh / 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#fbbf24';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, x + cellW - bw / 2 - 12, y + 12 + bh / 2 + 1);
        ctx.textAlign = 'left';
      }

      // Subtle category color accent bar at bottom edge (clean poster, no tiny unreadable badge)
      ctx.save();
      drawRoundedRect(ctx, x, y, cellW, cellH, 20);
      ctx.clip();
      ctx.fillStyle = catColor;
      ctx.fillRect(x, y + cellH - 6, cellW, 6);
      ctx.restore();

      // Optional compact progress line right under title
      const hasProgressLine = Boolean(item.progressLabel && item.progressLabel.trim());
      const progressFontSize = cols === 4 ? 17 : (isStory ? 21 : 19);
      const progressBlockH = hasProgressLine ? progressFontSize + 10 : 0;

      // Title
      const titleFontSize = cols === 4 ? 22 : (isStory ? 26 : 24);
      const titleLineH = Math.round(titleFontSize * 1.22);
      ctx.font = `700 ${titleFontSize}px ${FONT_HEADING}`;
      ctx.fillStyle = '#f8fafc';
      ctx.textBaseline = 'alphabetic';
      const titleLines = wrapText(ctx, item.title, cellW - 28, 2);
      const baseLineY = y + cellH - 20 - progressBlockH - (titleLines.length - 1) * titleLineH;
      titleLines.forEach((line, li) => {
        ctx.fillText(line, x + 14, baseLineY + li * titleLineH);
      });

      if (hasProgressLine) {
        ctx.font = `600 ${progressFontSize}px ${FONT_BODY}`;
        ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
        const progLines = wrapText(ctx, item.progressLabel!.trim(), cellW - 28, 1);
        ctx.fillText(progLines[0] || '', x + 14, y + cellH - 18);
      }

      // Card border
      ctx.strokeStyle = palette.posterBorder;
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, x, y, cellW, cellH, 20);
      ctx.stroke();
    });
  }

  drawFooter(ctx, w, h, `pathd.net/user/${data.username}`, palette);
  return canvas;
}

export async function renderGuideShareCard(
  data: GuideShareCardData,
  format: ShareCardFormat
): Promise<HTMLCanvasElement> {
  const w = 1080;
  const h = format === 'story' ? 1920 : 1080;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const isEs = data.language === 'es';
  const palette = getCardPalette(resolveShareTheme(data.theme));
  const accent = resolveCanvasHexColor(data.accentColor, palette.guideKpiColor);

  drawBaseBackground(ctx, w, h, accent, palette);

  const [heroImg, progressAvatarImg] = await Promise.all([
    loadImageCorsSafe(data.bannerUrl || data.coverUrl),
    data.includeProgress && data.progressUsername
      ? loadImageCorsSafe(data.progressUserPhotoUrl)
      : Promise.resolve(null),
  ]);

  const isStory = format === 'story';
  const hasProgress = Boolean(data.includeProgress && typeof data.progressPercent === 'number');
  const pct = hasProgress ? Math.max(0, Math.min(100, Math.round(data.progressPercent!))) : 0;

  const heroX = 64;
  const heroW = w - 128;
  const cardGap = isStory ? 36 : 28;
  const heroH = isStory ? 780 : 510;
  const infoH = isStory
    ? (hasProgress ? (pct === 100 ? 440 : 390) : 260)
    : (1080 - 72 - heroH - cardGap - 148);
  const safeTop = isStory ? 236 : 72;
  const safeBottom = isStory ? h - 312 : h - 148;
  const stackH = heroH + cardGap + infoH;
  const heroY = isStory ? safeTop + Math.max(0, Math.round((safeBottom - safeTop - stackH) / 2)) : safeTop;

  // Hero banner card
  ctx.fillStyle = '#121826';
  drawRoundedRect(ctx, heroX, heroY, heroW, heroH, 30);
  ctx.fill();

  if (heroImg) {
    drawImageCover(ctx, heroImg, heroX, heroY, heroW, heroH, 30);
    ctx.save();
    drawRoundedRect(ctx, heroX, heroY, heroW, heroH, 30);
    ctx.clip();
    const scrim = ctx.createLinearGradient(heroX, heroY, heroX, heroY + heroH);
    scrim.addColorStop(0, 'rgba(9, 13, 22, 0.15)');
    scrim.addColorStop(0.55, 'rgba(9, 13, 22, 0.52)');
    scrim.addColorStop(1, 'rgba(9, 13, 22, 0.94)');
    ctx.fillStyle = scrim;
    ctx.fillRect(heroX, heroY, heroW, heroH);
    ctx.restore();
  } else {
    const grad = ctx.createLinearGradient(heroX, heroY, heroX + heroW, heroY + heroH);
    grad.addColorStop(0, `${accent}45`);
    grad.addColorStop(1, '#121826');
    ctx.fillStyle = grad;
    drawRoundedRect(ctx, heroX, heroY, heroW, heroH, 30);
    ctx.fill();
  }

  ctx.strokeStyle = palette.posterBorder;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, heroX, heroY, heroW, heroH, 30);
  ctx.stroke();

  // Badge top-left inside hero
  const badgeText = isEs ? 'GUÍA' : 'GUIDE';
  const badgeFontSize = isStory ? 24 : 20;
  const badgeH = isStory ? 48 : 42;
  ctx.font = `800 ${badgeFontSize}px ${FONT_HEADING}`;
  const badgeW = ctx.measureText(badgeText).width + 40;
  ctx.fillStyle = 'rgba(9, 13, 22, 0.8)';
  drawRoundedRect(ctx, heroX + 32, heroY + 32, badgeW, badgeH, badgeH / 2);
  ctx.fill();
  ctx.strokeStyle = `${accent}aa`;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, heroX + 52, heroY + 32 + badgeH / 2 + 1);

  // Guide Title + Meta at bottom of hero
  ctx.font = `800 ${isStory ? 62 : 50}px ${FONT_HEADING}`;
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'alphabetic';
  const titleLines = wrapText(ctx, data.title, heroW - 68, 3);
  const lineH = isStory ? 74 : 58;
  const titleStartY = heroY + heroH - (isStory ? 88 : 76) - (titleLines.length - 1) * lineH;
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, heroX + 34, titleStartY + idx * lineH);
  });

  const metaParts: string[] = [];
  if (data.creatorUsername) metaParts.push(data.creatorUsername);
  if (data.itemsCount > 0) metaParts.push(`${data.itemsCount} ${isEs ? 'obras' : 'works'}`);
  if (typeof data.averageRating === 'number' && data.averageRating > 0) {
    metaParts.push(`★ ${data.averageRating.toFixed(1)}`);
  }
  ctx.font = `600 ${isStory ? 30 : 26}px ${FONT_BODY}`;
  ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
  ctx.fillText(metaParts.join('  ·  '), heroX + 34, heroY + heroH - (isStory ? 34 : 28));

  // Progress / Info Section
  const infoY = heroY + heroH + cardGap;

  ctx.fillStyle = palette.cardBg;
  drawRoundedRect(ctx, 64, infoY, w - 128, infoH, 28);
  ctx.fill();
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (hasProgress) {
    const completed = data.completedCount ?? 0;

    const labelSize = isStory ? 34 : 26;
    const avatarR = data.progressUsername ? (isStory ? 26 : 20) : 0;
    const headerRowH = Math.max(labelSize, avatarR * 2);
    const pctSize = isStory ? 132 : 96;
    const countSize = isStory ? 38 : 30;
    const barH = isStory ? 36 : 26;
    const showCelebration = pct === 100;
    const captionSize = isStory ? 30 : 24;

    const gapLabelToPct = isStory ? 28 : 18;
    const gapPctToBar = isStory ? 40 : 28;
    const gapBarToCaption = showCelebration ? (isStory ? 46 : 34) : 0;
    const blockH =
      headerRowH +
      gapLabelToPct +
      pctSize * 0.82 +
      gapPctToBar +
      barH +
      (showCelebration ? gapBarToCaption + captionSize : 0);
    const startY = infoY + Math.max(32, (infoH - blockH) / 2);

    const headerCenterY = startY + headerRowH / 2;
    const progressHeading = data.progressUsername
      ? (isEs ? `Progreso de ${data.progressUsername}` : `${data.progressUsername}'s progress`)
      : (isEs ? 'Mi progreso' : 'My progress');

    let textStartX = 108;
    if (data.progressUsername && avatarR > 0) {
      drawAvatar(ctx, progressAvatarImg, 108 + avatarR, headerCenterY, avatarR, data.progressUsername, accent);
      textStartX = 108 + avatarR * 2 + (isStory ? 18 : 14);
    }

    let effLabelSize = labelSize;
    const maxHeadingW = w - textStartX - 108;
    ctx.font = `700 ${effLabelSize}px ${FONT_HEADING}`;
    while (effLabelSize > 20 && ctx.measureText(progressHeading).width > maxHeadingW) {
      effLabelSize -= 2;
      ctx.font = `700 ${effLabelSize}px ${FONT_HEADING}`;
    }
    ctx.fillStyle = palette.textSecondary;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(progressHeading, textStartX, headerCenterY + 1);
    ctx.textBaseline = 'alphabetic';

    const pctY = startY + headerRowH + gapLabelToPct + pctSize * 0.82;
    ctx.font = `800 ${pctSize}px ${FONT_HEADING}`;
    ctx.fillStyle = accent;
    ctx.fillText(`${pct}%`, 108, pctY);

    ctx.font = `700 ${countSize}px ${FONT_BODY}`;
    ctx.fillStyle = palette.textPrimary;
    ctx.textAlign = 'right';
    ctx.fillText(
      `${completed} / ${data.itemsCount} ${isEs ? 'completadas' : 'completed'}`,
      w - 108,
      pctY - (isStory ? (data.skippedCount ? 34 : 12) : (data.skippedCount ? 26 : 8))
    );
    if (data.skippedCount && data.skippedCount > 0) {
      const skippedLabel = data.skippedCount === 1
        ? (isEs ? 'omitida' : 'skipped')
        : (isEs ? 'omitidas' : 'skipped');
      ctx.font = `600 ${Math.round(countSize * 0.72)}px ${FONT_BODY}`;
      ctx.fillStyle = palette.textSecondary;
      ctx.fillText(
        `${data.skippedCount} ${skippedLabel}`,
        w - 108,
        pctY - (isStory ? 6 : 2)
      );
    }
    ctx.textAlign = 'left';

    const barX = 108;
    const barW = w - 216;
    const barY = pctY + gapPctToBar;

    ctx.fillStyle = palette.trackBg;
    drawRoundedRect(ctx, barX, barY, barW, barH, barH / 2);
    ctx.fill();

    if (pct > 0) {
      ctx.fillStyle = accent;
      drawRoundedRect(ctx, barX, barY, Math.max(barH, (pct / 100) * barW), barH, barH / 2);
      ctx.fill();
    }

    if (showCelebration) {
      ctx.font = `700 ${captionSize}px ${FONT_BODY}`;
      ctx.fillStyle = accent;
      ctx.fillText(
        isEs ? '¡Guía completada al 100%!' : '100% completed!',
        108,
        barY + barH + gapBarToCaption
      );
    }
  } else {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${isStory ? 46 : 36}px ${FONT_HEADING}`;
    ctx.fillStyle = palette.textPrimary;
    const ctaLines = wrapText(
      ctx,
      isEs ? 'Seguí el orden paso a paso en Pathd' : 'Follow the order step by step on Pathd',
      w - 220,
      2
    );
    const ctaLineH = isStory ? 58 : 46;
    const ctaStartY = infoY + infoH * 0.42 - ((ctaLines.length - 1) * ctaLineH) / 2;
    ctaLines.forEach((line, idx) => {
      ctx.fillText(line, w / 2, ctaStartY + idx * ctaLineH);
    });

    ctx.font = `600 ${isStory ? 30 : 25}px ${FONT_BODY}`;
    ctx.fillStyle = palette.textMuted;
    const subLines = wrapText(
      ctx,
      isEs ? 'Películas · Series · Anime · Libros · Cómics · Manga · Juegos' : 'Movies · TV · Anime · Books · Comics · Manga · Games',
      w - 220,
      2
    );
    const subLineH = isStory ? 42 : 34;
    const subStartY = infoY + infoH * 0.65 - ((subLines.length - 1) * subLineH) / 2;
    subLines.forEach((line, idx) => {
      ctx.fillText(line, w / 2, subStartY + idx * subLineH);
    });
    ctx.textAlign = 'left';
  }

  drawFooter(ctx, w, h, `pathd.net/guide/${data.id}`, palette);
  return canvas;
}

function drawStarShape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawRatingStars(
  ctx: CanvasRenderingContext2D,
  x: number,
  cy: number,
  rating: number,
  starSize: number,
  gap: number,
  palette: CardPalette
): number {
  const outerR = starSize / 2;
  const innerR = outerR * 0.45;
  for (let i = 0; i < 5; i++) {
    const cx = x + outerR + i * (starSize + gap);
    const fillLevel = Math.max(0, Math.min(1, rating - i));

    // Empty star base
    ctx.fillStyle = palette.emptyStar;
    drawStarShape(ctx, cx, cy, outerR, innerR);
    ctx.fill();

    if (fillLevel > 0) {
      ctx.save();
      if (fillLevel < 1) {
        ctx.beginPath();
        ctx.rect(cx - outerR, cy - outerR, outerR * 2 * fillLevel, outerR * 2);
        ctx.clip();
      }
      ctx.fillStyle = palette.starFill;
      drawStarShape(ctx, cx, cy, outerR, innerR);
      ctx.fill();
      ctx.restore();
    }
  }
  return x + 5 * starSize + 4 * gap;
}

export async function renderReviewShareCard(
  data: ReviewShareCardData,
  format: ShareCardFormat
): Promise<HTMLCanvasElement> {
  const w = 1080;
  const h = format === 'story' ? 1920 : 1080;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const isEs = data.language === 'es';
  const palette = getCardPalette(resolveShareTheme(data.theme));
  const accent = resolveCanvasHexColor(data.categoryColor, '#f59e0b');

  drawBaseBackground(ctx, w, h, accent, palette);

  const [posterImg, avatarImg] = await Promise.all([
    loadImageCorsSafe(data.posterUrl),
    loadImageCorsSafe(data.userPhotoUrl),
  ]);

  const cleanReview = (data.reviewText || '').replace(/\s+/g, ' ').trim();
  const hasRating = typeof data.rating === 'number' && data.rating > 0;

  if (format === 'square') {
    // 1:1 Editorial layout: Poster left + Title/Stars right, Quote card below
    const topY = 82;
    const posterX = 76;
    const posterW = 200;
    const posterH = 300;

    // Poster card
    ctx.save();
    ctx.shadowColor = palette.posterShadow;
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = '#121826';
    drawRoundedRect(ctx, posterX, topY, posterW, posterH, 20);
    ctx.fill();
    ctx.restore();

    if (posterImg) {
      drawImageCover(ctx, posterImg, posterX, topY, posterW, posterH, 20);
    } else {
      const pGrad = ctx.createLinearGradient(posterX, topY, posterX + posterW, topY + posterH);
      pGrad.addColorStop(0, `${accent}55`);
      pGrad.addColorStop(1, '#121826');
      ctx.fillStyle = pGrad;
      drawRoundedRect(ctx, posterX, topY, posterW, posterH, 20);
      ctx.fill();
    }
    ctx.strokeStyle = palette.posterBorder;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, posterX, topY, posterW, posterH, 20);
    ctx.stroke();

    // Right metadata column
    const metaX = posterX + posterW + 42;
    const metaW = w - metaX - 76;

    // Category pill
    const pillLabel = data.categoryLabel.toUpperCase();
    ctx.font = `800 17px ${FONT_HEADING}`;
    const pillW = ctx.measureText(pillLabel).width + 30;
    ctx.fillStyle = `${accent}22`;
    drawRoundedRect(ctx, metaX, topY + 6, pillW, 34, 17);
    ctx.fill();
    ctx.strokeStyle = `${accent}99`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.textBaseline = 'middle';
    ctx.fillText(pillLabel, metaX + 15, topY + 23);

    // Work title
    ctx.font = `800 44px ${FONT_HEADING}`;
    ctx.fillStyle = palette.textPrimary;
    ctx.textBaseline = 'alphabetic';
    const titleLines = wrapText(ctx, data.itemTitle, metaW, 3);
    titleLines.forEach((line, idx) => {
      ctx.fillText(line, metaX, topY + 96 + idx * 52);
    });

    // Stars
    if (hasRating) {
      const starsY = topY + 116 + (titleLines.length - 1) * 52 + 22;
      const starsEndX = drawRatingStars(ctx, metaX, starsY, data.rating!, 32, 8, palette);
      ctx.font = `800 30px ${FONT_HEADING}`;
      ctx.fillStyle = palette.starText;
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `${data.rating! % 1 === 0 ? data.rating!.toFixed(0) : data.rating!.toFixed(1)} / 5`,
        starsEndX + 16,
        starsY + 1
      );
    }

    // Reviewer attribution
    const authorY = topY + posterH - 28;
    drawAvatar(ctx, avatarImg, metaX + 26, authorY, 26, data.username, accent);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 24px ${FONT_HEADING}`;
    ctx.fillStyle = palette.textPrimary;
    ctx.fillText(data.username, metaX + 66, authorY - 8);
    ctx.font = `500 18px ${FONT_BODY}`;
    ctx.fillStyle = palette.textMuted;
    ctx.fillText(isEs ? 'Reseña en Pathd' : 'Review on Pathd', metaX + 66, authorY + 16);

    // Quote card
    const quoteY = topY + posterH + 40;
    const quoteH = h - quoteY - 150;
    ctx.fillStyle = palette.cardBg;
    drawRoundedRect(ctx, 76, quoteY, w - 152, quoteH, 28);
    ctx.fill();
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Accent bar on left of quote card
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, 106, quoteY + 38, 6, quoteH - 76, 3);
    ctx.fill();

    // Decorative quote mark
    ctx.font = `800 96px Georgia, serif`;
    ctx.fillStyle = `${accent}30`;
    ctx.textBaseline = 'top';
    ctx.fillText('“', 130, quoteY + 12);

    const quoteText = cleanReview || (isEs ? 'Calificada en Pathd' : 'Rated on Pathd');
    const fontSize = quoteText.length <= 110 ? 34 : quoteText.length <= 220 ? 28 : 24;
    const lineHeight = Math.round(fontSize * 1.45);
    const maxLines = Math.max(3, Math.floor((quoteH - 96) / lineHeight));

    ctx.font = `${cleanReview ? '500' : '600'} ${fontSize}px ${FONT_BODY}`;
    ctx.fillStyle = cleanReview ? palette.textPrimary : palette.textMuted;
    ctx.textBaseline = 'alphabetic';
    const qLines = wrapText(ctx, quoteText, w - 252, maxLines);
    const totalTextH = qLines.length * lineHeight;
    const startTextY = quoteY + (quoteH - totalTextH) / 2 + fontSize * 0.85;
    qLines.forEach((line, idx) => {
      ctx.fillText(line, 140, startTextY + idx * lineHeight);
    });
  } else {
    // 9:16 Story layout: Centered large poster + Title/Stars + Editorial Quote card
    const posterW = 300;
    const posterH = 450;
    const posterX = (w - posterW) / 2;
    const posterY = 236;

    ctx.save();
    ctx.shadowColor = palette.posterShadow;
    ctx.shadowBlur = 44;
    ctx.shadowOffsetY = 20;
    ctx.fillStyle = '#121826';
    drawRoundedRect(ctx, posterX, posterY, posterW, posterH, 26);
    ctx.fill();
    ctx.restore();

    if (posterImg) {
      drawImageCover(ctx, posterImg, posterX, posterY, posterW, posterH, 26);
    } else {
      const pGrad = ctx.createLinearGradient(posterX, posterY, posterX + posterW, posterY + posterH);
      pGrad.addColorStop(0, `${accent}55`);
      pGrad.addColorStop(1, '#121826');
      ctx.fillStyle = pGrad;
      drawRoundedRect(ctx, posterX, posterY, posterW, posterH, 26);
      ctx.fill();
    }
    ctx.strokeStyle = palette.posterBorder;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, posterX, posterY, posterW, posterH, 26);
    ctx.stroke();

    // Category pill centered
    const pillLabel = data.categoryLabel.toUpperCase();
    ctx.font = `800 18px ${FONT_HEADING}`;
    const pillW = ctx.measureText(pillLabel).width + 34;
    const pillY = posterY + posterH + 32;
    ctx.fillStyle = `${accent}24`;
    drawRoundedRect(ctx, (w - pillW) / 2, pillY, pillW, 36, 18);
    ctx.fill();
    ctx.strokeStyle = `${accent}99`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillLabel, w / 2, pillY + 18);

    // Title centered
    ctx.font = `800 46px ${FONT_HEADING}`;
    ctx.fillStyle = palette.textPrimary;
    ctx.textBaseline = 'alphabetic';
    const titleLines = wrapText(ctx, data.itemTitle, w - 160, 2);
    titleLines.forEach((line, idx) => {
      ctx.fillText(line, w / 2, pillY + 90 + idx * 56);
    });
    ctx.textAlign = 'left';

    // Stars centered
    let nextY = pillY + 98 + (titleLines.length - 1) * 56;
    if (hasRating) {
      const starSize = 36;
      const starGap = 10;
      const ratingLabel = `${data.rating! % 1 === 0 ? data.rating!.toFixed(0) : data.rating!.toFixed(1)} / 5`;
      ctx.font = `800 32px ${FONT_HEADING}`;
      const labelW = ctx.measureText(ratingLabel).width;
      const totalRowW = 5 * starSize + 4 * starGap + 18 + labelW;
      const startX = (w - totalRowW) / 2;
      const starsCy = nextY + 32;
      const endX = drawRatingStars(ctx, startX, starsCy, data.rating!, starSize, starGap, palette);
      ctx.fillStyle = palette.starText;
      ctx.textBaseline = 'middle';
      ctx.fillText(ratingLabel, endX + 18, starsCy + 1);
      nextY = starsCy + 48;
    } else {
      nextY += 24;
    }

    // Quote card
    const quoteY = nextY + 18;
    const quoteH = h - quoteY - 312;
    ctx.fillStyle = palette.cardBg;
    drawRoundedRect(ctx, 76, quoteY, w - 152, quoteH, 30);
    ctx.fill();
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = accent;
    drawRoundedRect(ctx, 110, quoteY + 46, 6, quoteH - 170, 3);
    ctx.fill();

    ctx.font = `800 112px Georgia, serif`;
    ctx.fillStyle = `${accent}2c`;
    ctx.textBaseline = 'top';
    ctx.fillText('“', 134, quoteY + 16);

    const quoteText = cleanReview || (isEs ? 'Calificada en Pathd' : 'Rated on Pathd');
    const fontSize = quoteText.length <= 130 ? 38 : quoteText.length <= 280 ? 32 : 27;
    const lineHeight = Math.round(fontSize * 1.48);
    const quoteAreaH = quoteH - 180;
    const maxLines = Math.max(4, Math.floor(quoteAreaH / lineHeight));

    ctx.font = `${cleanReview ? '500' : '600'} ${fontSize}px ${FONT_BODY}`;
    ctx.fillStyle = cleanReview ? palette.textPrimary : palette.textMuted;
    ctx.textBaseline = 'alphabetic';
    const qLines = wrapText(ctx, quoteText, w - 260, maxLines);
    const totalTextH = qLines.length * lineHeight;
    const startTextY = quoteY + 52 + (quoteAreaH - totalTextH) / 2 + fontSize * 0.85;
    qLines.forEach((line, idx) => {
      ctx.fillText(line, 144, startTextY + idx * lineHeight);
    });

    // Reviewer attribution inside bottom of quote card
    const attrY = quoteY + quoteH - 58;
    drawAvatar(ctx, avatarImg, 144, attrY, 30, data.username, accent);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 26px ${FONT_HEADING}`;
    ctx.fillStyle = palette.textPrimary;
    ctx.fillText(data.username, 190, attrY - 8);
    ctx.font = `500 20px ${FONT_BODY}`;
    ctx.fillStyle = palette.textMuted;
    ctx.fillText(isEs ? 'Reseña en Pathd' : 'Review on Pathd', 190, attrY + 18);
  }

  drawFooter(ctx, w, h, `pathd.net/user/${data.username}`, palette);
  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to generate PNG blob'));
    }, 'image/png');
  });
}

export async function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  const blob = await canvasToBlob(canvas);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function shareCanvasPng(
  canvas: HTMLCanvasElement,
  filename: string,
  title: string,
  text: string
): Promise<'shared' | 'downloaded'> {
  const blob = await canvasToBlob(canvas);
  const file = new File([blob], filename, { type: 'image/png' });
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    await navigator.share({ files: [file], title, text });
    return 'shared';
  }
  await downloadCanvasPng(canvas, filename);
  return 'downloaded';
}
