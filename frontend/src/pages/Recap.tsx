import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Share2,
  Sparkles,
  Star,
  X,
  Crown,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { apiClient } from '../api/client';
import { getCategoryColor, getCategoryIcon, getCategoryLabel } from '../utils/categoryOrder';
import { getUserPlanTier } from '../utils/planPermissions';
import { getProfileTheme, PROFILE_THEME_COLORS } from '../utils/profileThemes';
import { PathdLoader } from '../components/PathdLoader';

const DEFAULT_ACCENT = '#f59e0b';
const PREMIUM_SWATCHES = PROFILE_THEME_COLORS.map((c) => c.dark.accent);

const SLIDE_DURATION_MS = 6000;

type CardKind = 'general' | 'category' | 'tastes';
type CardAspect = '9:16' | '1:1';

function hexToRgb(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '245, 158, 11';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

function getMonthLabel(monthKey: string, isEs: boolean): string {
  const m = Number(monthKey.split('-')[1] || 0);
  const es = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const en = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  if (m >= 1 && m <= 12) return (isEs ? es : en)[m - 1];
  return monthKey;
}

function formatInt(n: number, isEs: boolean): string {
  const num = Math.round(n);
  const sep = isEs ? '.' : ',';
  return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

function formatDecimal(n: number, isEs: boolean): string {
  return n.toLocaleString(isEs ? 'es-ES' : 'en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

const CATEGORY_HEX: Record<string, string> = {
  movie: '#4ade80',
  series: '#facc15',
  anime: '#fb923c',
  book: '#d97706',
  comic: '#f87171',
  manga: '#60a5fa',
  game: '#c084fc',
};

function getCatHex(key: string, fallback = '#f59e0b'): string {
  return CATEGORY_HEX[key] || fallback;
}

function drawCategoryIcon(
  ctx: CanvasRenderingContext2D,
  key: string,
  cx: number,
  cy: number,
  size: number,
  color: string
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.11);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const r = size / 2;

  if (key === 'movie') {
    drawRoundedRect(ctx, cx - r * 0.9, cy - r * 0.65, size * 0.9, size * 0.65, r * 0.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.45, cy - r * 0.65);
    ctx.lineTo(cx - r * 0.15, cy - r * 0.2);
    ctx.moveTo(cx + r * 0.15, cy - r * 0.65);
    ctx.lineTo(cx + r * 0.45, cy - r * 0.2);
    ctx.stroke();
  } else if (key === 'series') {
    drawRoundedRect(ctx, cx - r * 0.9, cy - r * 0.45, size * 0.9, size * 0.65, r * 0.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.4, cy - r * 0.85);
    ctx.lineTo(cx, cy - r * 0.45);
    ctx.lineTo(cx + r * 0.4, cy - r * 0.85);
    ctx.stroke();
  } else if (key === 'anime') {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const rad = i % 2 === 0 ? r * 0.9 : r * 0.38;
      const x = cx + Math.cos(a) * rad;
      const y = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  } else if (key === 'book') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.55);
    ctx.lineTo(cx - r * 0.8, cy - r * 0.72);
    ctx.lineTo(cx - r * 0.8, cy + r * 0.58);
    ctx.lineTo(cx, cy + r * 0.72);
    ctx.lineTo(cx + r * 0.8, cy + r * 0.58);
    ctx.lineTo(cx + r * 0.8, cy - r * 0.72);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.55);
    ctx.lineTo(cx, cy + r * 0.72);
    ctx.stroke();
  } else if (key === 'comic') {
    drawRoundedRect(ctx, cx - r * 0.85, cy - r * 0.7, size * 0.85, size * 0.58, r * 0.25);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.45, cy + r * 0.46);
    ctx.lineTo(cx - r * 0.55, cy + r * 0.88);
    ctx.lineTo(cx - r * 0.1, cy + r * 0.46);
    ctx.stroke();
  } else if (key === 'manga') {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.78, cy);
    ctx.lineTo(cx + r * 0.78, cy);
    ctx.stroke();
  } else {
    drawRoundedRect(ctx, cx - r * 0.95, cy - r * 0.5, size * 0.95, size * 0.52, r * 0.45);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.45, cy - r * 0.18);
    ctx.lineTo(cx - r * 0.45, cy + r * 0.18);
    ctx.moveTo(cx - r * 0.63, cy);
    ctx.lineTo(cx - r * 0.27, cy);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + r * 0.35, cy - r * 0.08, r * 0.1, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.56, cy + r * 0.08, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function loadAvatarCorsSafe(photoUrl: string | null | undefined, timeoutMs = 5000): Promise<HTMLImageElement | null> {
  if (!photoUrl) return Promise.resolve(null);
  const trimmed = String(photoUrl).trim();
  if (!trimmed) return Promise.resolve(null);
  const src = trimmed.startsWith('/')
    ? trimmed
    : `${(apiClient.defaults.baseURL || '/api/v1').replace(/\/+$/, '')}/seo/image-proxy?url=${encodeURIComponent(trimmed)}`;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let done = false;
    const finish = (val: HTMLImageElement | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = src;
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
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export const Recap: React.FC = () => {
  const { year: yearParam } = useParams<{ year?: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { language } = useTranslation();
  const isEs = language === 'es';

  const currentYear = new Date().getFullYear();
  const targetYear = useMemo(() => {
    const parsed = Number(yearParam);
    if (Number.isInteger(parsed) && parsed >= 2020 && parsed <= currentYear + 1) {
      return parsed;
    }
    return currentYear;
  }, [yearParam, currentYear]);

  const isPremium = getUserPlanTier(user) === 'premium';
  const defaultUserAccent = useMemo(() => {
    if (!isPremium) return DEFAULT_ACCENT;
    const rawKey = (user as any)?.profile_color || (user as any)?.accent_color || (user as any)?.custom_color;
    const theme = rawKey ? getProfileTheme(rawKey) : null;
    if (theme?.accent) return theme.accent;
    if (typeof rawKey === 'string' && rawKey.startsWith('#')) return rawKey;
    if (typeof window !== 'undefined') {
      const cssVar = getComputedStyle(document.documentElement).getPropertyValue('--accent-primary').trim();
      if (cssVar.startsWith('#')) return cssVar;
    }
    return DEFAULT_ACCENT;
  }, [isPremium, user]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<any | null>(null);

  const [slideIdx, setSlideIdx] = useState(0);
  const [revealStep, setRevealStep] = useState(0);
  const [progress, setProgress] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const [cardKind, setCardKind] = useState<CardKind>('general');
  const [cardAspect, setCardAspect] = useState<CardAspect>('9:16');
  const [selectedCat, setSelectedCat] = useState<string>('movie');
  const [cardColor, setCardColor] = useState<string>(defaultUserAccent);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [avatarImg, setAvatarImg] = useState<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let active = true;
    loadAvatarCorsSafe((user as any)?.photo_url).then((img) => {
      if (active) setAvatarImg(img);
    });
    return () => {
      active = false;
    };
  }, [(user as any)?.photo_url]);
  const pointerDownAtRef = useRef<number>(0);
  const elapsedMsRef = useRef<number>(0);

  useEffect(() => {
    setCardColor(defaultUserAccent);
  }, [defaultUserAccent]);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    setLoading(true);
    setError(null);
    apiClient
      .get(`/users/${user.id}/stats?range=year&year=${targetYear}&for_recap=true`)
      .then((res) => {
        if (!active) return;
        setStats(res.data || null);
        const byCatRaw = res.data?.summary?.by_category;
        const byCatList: any[] = Array.isArray(byCatRaw) ? byCatRaw : [];
        const firstActive = byCatList
          .filter((v: any) => (v?.completed || 0) > 0 || (v?.total || 0) > 0)
          .sort((a: any, b: any) => (b?.completed || b?.total || 0) - (a?.completed || a?.total || 0))[0];
        if (firstActive?.category) setSelectedCat(String(firstActive.category));
      })
      .catch(() => {
        if (!active) return;
        setError(isEs ? 'No se pudo cargar tu Recap.' : 'Could not load your Recap.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id, targetYear, isEs]);

  const derived = useMemo(() => {
    const summary = stats?.summary || {};
    const byCatRaw = summary.by_category;
    const categories = (Array.isArray(byCatRaw) ? byCatRaw : [])
      .map((val: any) => ({
        key: String(val?.category || ''),
        completed: Number(val?.completed || 0),
        total: Number(val?.total || 0),
      }))
      .filter((c) => c.key && (c.completed > 0 || c.total > 0))
      .sort((a, b) => b.completed - a.completed || b.total - a.total);

    const totalCompleted =
      Number(summary.completed_works ?? 0) ||
      categories.reduce((acc, c) => acc + c.completed, 0);
    const totalTracked =
      Number(summary.unique_works ?? 0) ||
      categories.reduce((acc, c) => acc + c.total, 0);

    const topCategory = categories[0] || null;
    const ratingsObj = stats?.ratings || {};
    const avgRating = ratingsObj.average != null ? Number(ratingsObj.average) : null;
    const ratedCount = Number(ratingsObj.total_rated ?? 0);
    const dist = Array.isArray(ratingsObj.distribution) ? ratingsObj.distribution : [];
    const fiveStarCount = Number(
      dist.find((d: any) => Number(d?.rating) === 5)?.count || 0
    );

    const volume = stats?.volume || {};
    const watchMinutes = Number(volume.streaming?.total_minutes ?? 0);
    const watchHours = Math.round(watchMinutes / 60);
    const moviesCompleted = Number(volume.streaming?.movies_completed ?? 0);
    const episodes = Number(volume.streaming?.episodes_watched ?? 0);
    const seriesEpisodes = Number(volume.streaming?.series_episodes ?? 0);
    const animeEpisodes = Number(volume.streaming?.anime_episodes ?? 0);
    const pages = Number(volume.reading?.pages_read ?? 0);
    const chapters = Number(volume.reading?.manga_chapters ?? 0);
    const issues = Number(volume.reading?.comic_issues_read ?? 0);
    const gameHours = Number(volume.games?.playtime_hours ?? 0) || Math.round(Number(volume.games?.total_playtime_minutes ?? 0) / 60);
    const hasVolume = watchHours > 0 || episodes > 0 || pages > 0 || chapters > 0 || issues > 0 || gameHours > 0;

    const dna = stats?.dna || {};
    const topGenres: Array<{ name: string; count: number }> = Array.isArray(dna.top_genres)
      ? dna.top_genres.slice(0, 5).map((g: any) => ({ name: String(g.name || g.label || ''), count: Number(g.count || 0) })).filter((g: any) => g.name)
      : [];
    const rawCreators = Array.isArray(dna.top_creators) && dna.top_creators.length > 0
      ? dna.top_creators
      : (Array.isArray(dna.top_studios) ? dna.top_studios : []);
    const topCreators: Array<{ name: string; count: number }> = rawCreators
      .slice(0, 4)
      .map((c: any) => ({ name: String(c.name || c.label || ''), count: Number(c.count || 0) }))
      .filter((c: any) => c.name);
    const hasTastes = topGenres.length > 0 || topCreators.length > 0;

    const monthly: Array<{ month: string; count: number }> = Array.isArray(stats?.monthly_activity)
      ? stats.monthly_activity.map((m: any) => ({ month: String(m.month || ''), count: Number(m.total || m.count || 0) }))
      : [];
    const peakFromPace = stats?.pace?.most_active_month
      ? { month: String(stats.pace.most_active_month.month || ''), count: Number(stats.pace.most_active_month.count || 0) }
      : null;
    const peakMonth = (peakFromPace && peakFromPace.count > 0)
      ? peakFromPace
      : monthly.reduce<{ month: string; count: number } | null>(
          (best, cur) => (!best || cur.count > best.count ? cur : best),
          null
        );
    const reconsumptions = Number(summary.total_reconsumptions ?? 0);
    const hasRhythm = Boolean(peakMonth && peakMonth.count > 0) || reconsumptions > 0;

    const recapWorks = stats?.recap_works || {};
    const featuredPosters: Array<{ title: string; item_type: string; image_url: string; rating: number | null }> =
      Array.isArray(recapWorks.featured_posters) ? recapWorks.featured_posters : [];
    const streamingPosters: Array<{ title: string; item_type: string; image_url: string; rating: number | null }> =
      Array.isArray(recapWorks.streaming_posters) ? recapWorks.streaming_posters : [];
    const topRatedWorks: Array<{ title: string; item_type: string; image_url: string; rating: number | null }> =
      Array.isArray(recapWorks.top_rated) ? recapWorks.top_rated : [];

    return {
      categories,
      totalCompleted,
      totalTracked,
      topCategory,
      avgRating,
      ratedCount,
      fiveStarCount,
      watchHours,
      moviesCompleted,
      episodes,
      seriesEpisodes,
      animeEpisodes,
      pages,
      chapters,
      issues,
      gameHours,
      hasVolume,
      topGenres,
      topCreators,
      hasTastes,
      peakMonth,
      reconsumptions,
      hasRhythm,
      featuredPosters,
      streamingPosters,
      topRatedWorks,
    };
  }, [stats]);

  const slides = useMemo(() => {
    const list: string[] = ['welcome'];
    if (derived.categories.length > 0) list.push('categories');
    if (derived.hasVolume) list.push('volume');
    if (derived.ratedCount > 0 || derived.avgRating != null) list.push('ratings');
    if (derived.hasTastes) list.push('tastes');
    if (derived.hasRhythm) list.push('rhythm');
    list.push('share');
    return list;
  }, [derived]);

  const activeSlide = slides[slideIdx] || 'welcome';
  const isShareSlide = activeSlide === 'share';

  const goToSlide = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(slides.length - 1, nextIdx));
    elapsedMsRef.current = 0;
    setProgress(0);
    setRevealStep(0);
    setSlideIdx(clamped);
  };

  useEffect(() => {
    elapsedMsRef.current = 0;
    setProgress(0);
    setRevealStep(0);
  }, [slideIdx]);

  useEffect(() => {
    if (loading || error || isShareSlide || isPaused || revealStep >= 2) return;
    const t = window.setTimeout(() => {
      setRevealStep((s) => Math.min(2, s + 1));
    }, 850);
    return () => window.clearTimeout(t);
  }, [slideIdx, revealStep, loading, error, isShareSlide, isPaused]);

  const revealStyle = (step: number): React.CSSProperties => ({
    opacity: isShareSlide || revealStep >= step ? 1 : 0,
    transform: isShareSlide || revealStep >= step ? 'translateY(0)' : 'translateY(18px)',
    transition: 'opacity 0.45s cubic-bezier(0.22, 1, 0.36, 1), transform 0.45s cubic-bezier(0.22, 1, 0.36, 1)',
  });

  const handleAdvance = () => {
    if (!isShareSlide && revealStep < 2) {
      setRevealStep((s) => Math.min(2, s + 1));
      return;
    }
    goToSlide(slideIdx + 1);
  };

  useEffect(() => {
    if (loading || error || isShareSlide || isPaused) return;
    const baseElapsed = elapsedMsRef.current;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const nextElapsed = Math.min(SLIDE_DURATION_MS, baseElapsed + (Date.now() - startedAt));
      elapsedMsRef.current = nextElapsed;
      const pct = (nextElapsed / SLIDE_DURATION_MS) * 100;
      setProgress(pct);
      if (pct >= 100) {
        window.clearInterval(timer);
        goToSlide(slideIdx + 1);
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [slideIdx, loading, error, isShareSlide, isPaused, slides.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') navigate('/profile');
      if (e.key === 'ArrowRight') handleAdvance();
      if (e.key === 'ArrowLeft') goToSlide(slideIdx - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, slides.length, isShareSlide, revealStep]);

  // Render Share Card on HTML5 Canvas
  useEffect(() => {
    if (!isShareSlide || !stats) return;
    const canvas = canvasRef.current || document.createElement('canvas');
    canvasRef.current = canvas;
    const width = 1080;
    const height = cardAspect === '9:16' ? 1920 : 1080;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const baseAccent = isPremium ? cardColor : DEFAULT_ACCENT;
    const activeCatHex = cardKind === 'category' ? getCatHex(selectedCat, baseAccent) : baseAccent;
    const accent = baseAccent;
    const rgb = hexToRgb(cardKind === 'category' && !isPremium ? activeCatHex : accent);
    const isTall = cardAspect === '9:16';

    const topSafe = isTall ? 210 : 68;
    const bottomSafe = isTall ? 170 : 64;
    const pad = 74;
    const contentW = width - pad * 2;
    const colW = (contentW - 28) / 2;

    // Vibrant layered background
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#090d16');
    bg.addColorStop(0.48, '#10182d');
    bg.addColorStop(1, '#181336');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const glowTop = ctx.createRadialGradient(width * 0.2, height * 0.16, 30, width * 0.2, height * 0.16, width * 0.92);
    glowTop.addColorStop(0, `rgba(${rgb}, 0.58)`);
    glowTop.addColorStop(0.5, `rgba(${rgb}, 0.16)`);
    glowTop.addColorStop(1, 'rgba(9, 13, 22, 0)');
    ctx.fillStyle = glowTop;
    ctx.fillRect(0, 0, width, height);

    const glowBottom = ctx.createRadialGradient(width * 0.85, height * 0.82, 40, width * 0.85, height * 0.82, width * 0.8);
    glowBottom.addColorStop(0, `rgba(${rgb}, 0.36)`);
    glowBottom.addColorStop(1, 'rgba(9, 13, 22, 0)');
    ctx.fillStyle = glowBottom;
    ctx.fillRect(0, 0, width, height);

    // Outer frame border (respecting safe area visually)
    ctx.strokeStyle = `rgba(${rgb}, 0.25)`;
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, 28, 28, width - 56, height - 56, 36);
    ctx.stroke();

    // Header inside safe zone: Brand mark left (fixed Solar Amber stem matching logo.svg), RECAP pill right
    ctx.fillStyle = '#f59e0b';
    drawRoundedRect(ctx, pad, topSafe + 4, 10, 54, 5);
    ctx.fill();
    ctx.fillStyle = '#4ade80';
    drawRoundedRect(ctx, pad + 15, topSafe + 4, 28, 10, 5);
    ctx.fill();
    ctx.fillStyle = '#60a5fa';
    drawRoundedRect(ctx, pad + 15, topSafe + 19, 37, 10, 5);
    ctx.fill();
    ctx.fillStyle = '#c084fc';
    drawRoundedRect(ctx, pad + 15, topSafe + 34, 24, 10, 5);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 46px system-ui, -apple-system, sans-serif';
    ctx.fillText('Pathd', pad + 64, topSafe + 46);

    const pillW = 224;
    const pillH = 54;
    ctx.fillStyle = `rgba(${rgb}, 0.22)`;
    drawRoundedRect(ctx, width - pad - pillW, topSafe + 2, pillW, pillH, 27);
    ctx.fill();
    ctx.strokeStyle = `rgba(${rgb}, 0.65)`;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 24px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`RECAP ${targetYear}`, width - pad - pillW / 2, topSafe + 38);
    ctx.textAlign = 'left';

    // User row: real profile photo (via image-proxy for CORS) with initial fallback + username WITHOUT '@'
    const userRowY = topSafe + (isTall ? 132 : 108);
    const uname = user?.username || 'Pathd';
    const avR = 38;
    ctx.save();
    ctx.beginPath();
    ctx.arc(pad + avR, userRowY, avR, 0, Math.PI * 2);
    ctx.closePath();
    if (avatarImg && avatarImg.naturalWidth > 0 && avatarImg.naturalHeight > 0) {
      ctx.clip();
      const iw = avatarImg.naturalWidth;
      const ih = avatarImg.naturalHeight;
      const size = avR * 2;
      const scale = Math.max(size / iw, size / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      ctx.drawImage(avatarImg, pad + avR - dw / 2, userRowY - dh / 2, dw, dh);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.arc(pad + avR, userRowY, avR, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = accent;
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillStyle = `rgba(${rgb}, 0.28)`;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = accent;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '900 38px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(uname.charAt(0).toUpperCase(), pad + avR, userRowY + 2);
      ctx.restore();
    }

    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 ${isTall ? 64 : 54}px system-ui, -apple-system, sans-serif`;
    ctx.fillText(uname, pad + avR * 2 + 24, userRowY + 20);

    const drawStatTile = (x: number, y: number, w: number, h: number, label: string, value: string, valColor = '#f8fafc', strokeRgb = rgb) => {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.76)';
      drawRoundedRect(ctx, x, y, w, h, 26);
      ctx.fill();
      ctx.strokeStyle = `rgba(${strokeRgb}, 0.48)`;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = valColor;
      ctx.font = `800 ${isTall ? 64 : 50}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(value, x + 32, y + h * 0.56);

      ctx.fillStyle = 'rgba(203, 213, 225, 0.9)';
      ctx.font = `600 ${isTall ? 28 : 24}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(label, x + 32, y + h * 0.82);
    };

    const heroY = userRowY + (isTall ? 115 : 88);

    if (cardKind === 'general') {
      ctx.fillStyle = accent;
      ctx.font = `900 ${isTall ? 195 : 124}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(formatInt(derived.totalCompleted, isEs), pad, heroY + (isTall ? 140 : 88));
      ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
      ctx.font = `700 ${isTall ? 38 : 28}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(isEs ? 'obras completadas este año' : 'works completed this year', pad, heroY + (isTall ? 196 : 128));

      const gridY = heroY + (isTall ? 245 : 158);
      const tileH = isTall ? 185 : 132;
      drawStatTile(pad, gridY, colW, tileH, isEs ? 'Nota promedio' : 'Avg rating', derived.avgRating != null ? `${formatDecimal(derived.avgRating, isEs)} ★` : '—');
      drawStatTile(pad + colW + 28, gridY, colW, tileH, isEs ? 'Mes más activo' : 'Peak month', derived.peakMonth ? getMonthLabel(derived.peakMonth.month, isEs) : '—');

      // Show ALL consumed categories (never dropping categories in 1:1!)
      const barsTop = gridY + tileH + (isTall ? 68 : 42);
      ctx.fillStyle = 'rgba(203, 213, 225, 0.9)';
      ctx.font = `700 ${isTall ? 28 : 22}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(isEs ? 'TODAS TUS CATEGORÍAS' : 'ALL YOUR CATEGORIES', pad, barsTop);

      const barsToShow = derived.categories;
      const maxCat = Math.max(1, ...barsToShow.map((c) => c.completed));
      const availH = (height - bottomSafe - 65) - (barsTop + 26);
      const rowStep = Math.min(isTall ? 92 : 52, Math.max(36, availH / Math.max(1, barsToShow.length)));
      const labelX = pad + 44;
      const barStartX = pad + (isTall ? 240 : 210);
      const barMaxW = width - pad - 96 - barStartX;

      barsToShow.forEach((c, idx) => {
        const y = barsTop + 30 + idx * rowStep;
        const catHex = getCatHex(c.key, accent);
        const barW = Math.max(20, (barMaxW * c.completed) / maxCat);
        const barH = isTall ? 30 : 20;

        drawCategoryIcon(ctx, c.key, pad + 16, y + barH * 0.5 + 2, isTall ? 28 : 22, catHex);

        ctx.fillStyle = '#f8fafc';
        ctx.font = `700 ${isTall ? 30 : 23}px system-ui, -apple-system, sans-serif`;
        ctx.fillText(getCategoryLabel(c.key, isEs), labelX, y + barH * 0.8);

        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        drawRoundedRect(ctx, barStartX, y + 2, barMaxW, barH, barH / 2);
        ctx.fill();

        ctx.fillStyle = catHex;
        drawRoundedRect(ctx, barStartX, y + 2, Math.min(barW, barMaxW), barH, barH / 2);
        ctx.fill();

        ctx.fillStyle = '#f8fafc';
        ctx.font = `800 ${isTall ? 30 : 23}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'right';
        ctx.fillText(formatInt(c.completed, isEs), width - pad, y + barH * 0.8);
        ctx.textAlign = 'left';
      });
    } else if (cardKind === 'category') {
      const catEntry = derived.categories.find((c) => c.key === selectedCat) || derived.topCategory;
      const catKey = catEntry?.key || selectedCat;
      const catHex = getCatHex(catKey, accent);
      const catRgb = hexToRgb(catHex);
      const catLabel = getCategoryLabel(catKey, isEs);
      const pct = derived.totalCompleted > 0 ? Math.round(((catEntry?.completed || 0) / derived.totalCompleted) * 100) : 0;

      // Spotlight badge with large category icon
      const badgeSize = isTall ? 150 : 112;
      ctx.fillStyle = `rgba(${catRgb}, 0.2)`;
      drawRoundedRect(ctx, pad, heroY + 10, badgeSize, badgeSize, 32);
      ctx.fill();
      ctx.strokeStyle = catHex;
      ctx.lineWidth = 4;
      ctx.stroke();
      drawCategoryIcon(ctx, catKey, pad + badgeSize / 2, heroY + 10 + badgeSize / 2, badgeSize * 0.56, catHex);

      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.font = `700 ${isTall ? 30 : 24}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(isEs ? 'CATEGORÍA DESTACADA' : 'FEATURED CATEGORY', pad + badgeSize + 30, heroY + (isTall ? 62 : 48));

      ctx.fillStyle = catHex;
      ctx.font = `900 ${isTall ? 88 : 68}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(catLabel, pad + badgeSize + 30, heroY + (isTall ? 142 : 112));

      const countY = heroY + badgeSize + (isTall ? 175 : 132);
      ctx.fillStyle = '#f8fafc';
      ctx.font = `900 ${isTall ? 220 : 148}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(formatInt(catEntry?.completed || 0, isEs), pad, countY);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
      ctx.font = `700 ${isTall ? 40 : 30}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(isEs ? 'obras completadas este año' : 'works completed this year', pad, countY + (isTall ? 58 : 44));

      const gridY = countY + (isTall ? 120 : 88);
      const tileH = isTall ? 200 : 155;
      drawStatTile(pad, gridY, colW, tileH, isEs ? 'En estantería' : 'Tracked', formatInt(catEntry?.total || 0, isEs), '#f8fafc', catRgb);
      drawStatTile(pad + colW + 28, gridY, colW, tileH, isEs ? 'Del total del año' : 'Of year total', `${pct}%`, catHex, catRgb);

      if (isTall) {
        drawStatTile(pad, gridY + tileH + 28, contentW, 185, isEs ? 'Total general del año' : 'Total works this year', formatInt(derived.totalCompleted, isEs), '#f8fafc', catRgb);
      }
    } else {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.font = `700 ${isTall ? 32 : 26}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(isEs ? 'TOP GÉNEROS' : 'TOP GENRES', pad, heroY + 24);

      const genresToDraw = derived.topGenres.slice(0, isTall ? 5 : 4);
      let gx = pad;
      let gy = heroY + (isTall ? 60 : 48);
      ctx.font = `800 ${isTall ? 36 : 30}px system-ui, -apple-system, sans-serif`;
      genresToDraw.forEach((g, idx) => {
        const text = `${g.name} · ${formatInt(g.count, isEs)}`;
        const pillHeight = isTall ? 68 : 56;
        const tw = ctx.measureText(text).width + 54;
        if (gx + tw > width - pad) {
          gx = pad;
          gy += pillHeight + 16;
        }
        ctx.fillStyle = idx === 0 ? accent : 'rgba(255, 255, 255, 0.12)';
        drawRoundedRect(ctx, gx, gy, tw, pillHeight, pillHeight / 2);
        ctx.fill();
        ctx.fillStyle = idx === 0 ? '#0f172a' : '#f8fafc';
        ctx.fillText(text, gx + 27, gy + pillHeight * 0.65);
        gx += tw + 16;
      });

      const gridY = gy + (isTall ? 128 : 96);
      const tileH = isTall ? 195 : 148;
      drawStatTile(pad, gridY, colW, tileH, isEs ? 'Horas vistas' : 'Hours watched', `${formatInt(derived.watchHours, isEs)} h`, accent);
      drawStatTile(pad + colW + 28, gridY, colW, tileH, isEs ? 'Episodios' : 'Episodes', formatInt(derived.episodes, isEs));
      drawStatTile(pad, gridY + tileH + 26, colW, tileH, isEs ? 'Páginas leídas' : 'Pages read', formatInt(derived.pages, isEs));
      drawStatTile(pad + colW + 28, gridY + tileH + 26, colW, tileH, isEs ? 'Horas jugadas' : 'Hours played', `${formatInt(derived.gameHours, isEs)} h`);

      if (isTall && derived.topCreators.length > 0) {
        const creatorsTop = gridY + tileH * 2 + 94;
        ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
        ctx.font = '700 28px system-ui, -apple-system, sans-serif';
        ctx.fillText(isEs ? 'CREADORES Y ESTUDIOS TOP' : 'TOP CREATORS & STUDIOS', pad, creatorsTop);
        derived.topCreators.slice(0, 3).forEach((c, idx) => {
          const cy = creatorsTop + 34 + idx * 78;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
          drawRoundedRect(ctx, pad, cy, contentW, 62, 18);
          ctx.fill();
          ctx.fillStyle = '#f8fafc';
          ctx.font = '700 30px system-ui, -apple-system, sans-serif';
          ctx.fillText(c.name, pad + 26, cy + 41);
          ctx.fillStyle = accent;
          ctx.textAlign = 'right';
          ctx.fillText(formatInt(c.count, isEs), width - pad - 26, cy + 41);
          ctx.textAlign = 'left';
        });
      }
    }

    // Footer inside safe zone
    ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
    ctx.font = '700 32px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('pathd.net', width / 2, height - bottomSafe);
    ctx.textAlign = 'left';

    setPreviewUrl(canvas.toDataURL('image/png'));
  }, [isShareSlide, stats, cardAspect, cardKind, selectedCat, cardColor, isPremium, targetYear, user?.username, derived, isEs, avatarImg]);

  const handleDownload = () => {
    if (!previewUrl) return;
    const a = document.createElement('a');
    a.href = previewUrl;
    a.download = `pathd-recap-${targetYear}-${cardKind}-${cardAspect.replace(':', 'x')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleNativeShare = async () => {
    if (!canvasRef.current || !navigator.share) {
      handleDownload();
      return;
    }
    canvasRef.current.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], `pathd-recap-${targetYear}.png`, { type: 'image/png' });
      try {
        await navigator.share({ files: [file], title: `Pathd Recap ${targetYear}` });
      } catch {
        // cancelled
      }
    }, 'image/png');
  };

  if (loading) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#090d16' }}>
        <PathdLoader />
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', background: '#090d16', color: '#f8fafc', padding: '1.5rem', textAlign: 'center' }}>
        <p style={{ margin: 0 }}>{error || (isEs ? 'Sin datos para este año.' : 'No data for this year.')}</p>
        <button type="button" className="btn-primary" onClick={() => navigate('/profile')}>
          {isEs ? 'Volver al perfil' : 'Back to profile'}
        </button>
      </div>
    );
  }

  const activeAccent = isPremium ? cardColor : DEFAULT_ACCENT;
  const activeRgb = hexToRgb(activeAccent);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        background: `radial-gradient(circle at 20% 15%, rgba(${activeRgb}, 0.28), transparent 55%), linear-gradient(160deg, #090d16 0%, #0f172a 55%, #131c31 100%)`,
        color: '#f8fafc',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '0.85rem',
        overflow: 'hidden',
      }}
      onPointerDown={() => {
        pointerDownAtRef.current = Date.now();
        if (!isShareSlide) setIsPaused(true);
      }}
      onPointerUp={() => setIsPaused(false)}
      onPointerLeave={() => setIsPaused(false)}
    >
      {/* Story container */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: '460px',
          height: '100%',
          maxHeight: '860px',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '20px',
          background: 'rgba(9, 13, 22, 0.55)',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          backdropFilter: 'blur(12px)',
          overflow: 'hidden',
        }}
      >
        {/* Top segmented progress bars */}
        <div style={{ display: 'flex', gap: '4px', padding: '0.85rem 0.9rem 0.4rem', zIndex: 5 }}>
          {slides.map((s, i) => (
            <div
              key={s}
              style={{
                flex: 1,
                height: '3px',
                borderRadius: '999px',
                background: 'rgba(255, 255, 255, 0.22)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  height: '100%',
                  width: i < slideIdx ? '100%' : i === slideIdx ? `${isShareSlide ? 100 : progress}%` : '0%',
                  background: activeAccent,
                  transition: i === slideIdx ? 'width 50ms linear' : 'none',
                }}
              />
            </div>
          ))}
        </div>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.3rem 0.9rem 0.5rem', zIndex: 5 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem', fontWeight: 700, color: activeAccent }}>
            <Sparkles size={15} />
            <span>Pathd Recap {targetYear}</span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/profile')}
            aria-label={isEs ? 'Cerrar' : 'Close'}
            style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: '#f8fafc', borderRadius: '50%', width: 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Tap Zones (hidden on share slide) */}
        {!isShareSlide && (
          <>
            <button
              type="button"
              aria-label={isEs ? 'Anterior' : 'Previous'}
              onClick={() => {
                if (Date.now() - pointerDownAtRef.current > 220) return;
                goToSlide(slideIdx - 1);
              }}
              style={{ position: 'absolute', left: 0, top: 70, bottom: 0, width: '32%', background: 'transparent', border: 'none', zIndex: 4, cursor: 'pointer' }}
            />
            <button
              type="button"
              aria-label={isEs ? 'Siguiente' : 'Next'}
              onClick={() => {
                if (Date.now() - pointerDownAtRef.current > 220) return;
                handleAdvance();
              }}
              style={{ position: 'absolute', right: 0, top: 70, bottom: 0, width: '68%', background: 'transparent', border: 'none', zIndex: 4, cursor: 'pointer' }}
            />
          </>
        )}

        {/* Slide Body */}
        <div key={activeSlide} style={{ flex: 1, minHeight: 0, overflow: 'hidden', padding: 'clamp(0.55rem, 1.6vh, 1.25rem) clamp(0.95rem, 2.5vw, 1.35rem)', display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', gap: 'clamp(0.5rem, 1.4vh, 1rem)' }}>
          {activeSlide === 'welcome' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', textAlign: 'center', alignItems: 'center', gap: 'clamp(0.55rem, 1.5vh, 1.1rem)' }}>
              <div style={{ fontSize: 'clamp(0.78rem, 1.6vh, 0.95rem)', letterSpacing: '0.16em', textTransform: 'uppercase', color: activeAccent, fontWeight: 800, ...revealStyle(0) }}>
                {isEs ? 'Tu año en cultura' : 'Your year in culture'}
              </div>
              <h1 style={{ margin: 0, fontSize: 'clamp(2rem, 4.8vh, 2.8rem)', fontWeight: 900, lineHeight: 1.05, ...revealStyle(0) }}>
                {isEs ? `Tu ${targetYear}\nen Pathd` : `Your ${targetYear}\non Pathd`}
              </h1>
              {derived.featuredPosters.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0.2rem 0', height: 'clamp(110px, 19vh, 165px)', ...revealStyle(1) }}>
                  {derived.featuredPosters.slice(0, 5).map((p, idx, arr) => {
                    const mid = (arr.length - 1) / 2;
                    const offset = idx - mid;
                    return (
                      <img
                        key={`${p.image_url}-${idx}`}
                        src={p.image_url}
                        alt={p.title}
                        style={{
                          width: 'clamp(68px, 11vh, 102px)',
                          height: 'clamp(100px, 16.5vh, 150px)',
                          objectFit: 'cover',
                          borderRadius: '10px',
                          border: `2px solid ${idx === Math.floor(mid) ? activeAccent : 'rgba(255,255,255,0.22)'}`,
                          boxShadow: '0 10px 24px rgba(0,0,0,0.55)',
                          marginLeft: idx === 0 ? 0 : '-20px',
                          transform: `rotate(${offset * 7}deg) translateY(${Math.abs(offset) * 6}px)`,
                          zIndex: 5 - Math.abs(Math.round(offset)),
                          position: 'relative',
                        }}
                      />
                    );
                  })}
                </div>
              )}
              <div style={{ fontSize: 'clamp(2.6rem, 7vh, 4.6rem)', fontWeight: 900, color: activeAccent, lineHeight: 1, ...revealStyle(1) }}>
                {formatInt(derived.totalCompleted, isEs)}
              </div>
              <div style={{ fontSize: 'clamp(0.92rem, 1.9vh, 1.1rem)', color: 'rgba(226,232,240,0.88)', fontWeight: 600, ...revealStyle(1) }}>
                {isEs ? 'obras completadas este año' : 'works completed this year'}
              </div>
            </div>
          )}

          {activeSlide === 'categories' && (() => {
            const topCat = derived.categories[0];
            const restCats = derived.categories.slice(1);
            const topHex = topCat ? getCatHex(topCat.key, activeAccent) : activeAccent;
            const topRgb = hexToRgb(topHex);
            const topPct = topCat && derived.totalCompleted > 0 ? Math.round((topCat.completed / derived.totalCompleted) * 100) : 0;
            const topPosters = topCat
              ? derived.featuredPosters.filter((p) => p.item_type === topCat.key).slice(0, 3)
              : [];
            const heroPosters = topPosters.length > 0 ? topPosters : derived.featuredPosters.slice(0, 3);

            return (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 'clamp(0.5rem, 1.4vh, 1rem)' }}>
                <h2 style={{ margin: 0, fontSize: 'clamp(1.25rem, 2.8vh, 1.75rem)', fontWeight: 800, ...revealStyle(0) }}>
                  {isEs ? 'Tu universo en números' : 'Your universe in numbers'}
                </h2>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 'clamp(0.45rem, 1.1vh, 0.75rem)' }}>
                  {topCat && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.75rem',
                        padding: 'clamp(0.8rem, 1.8vh, 1.15rem) 1.05rem',
                        borderRadius: '16px',
                        background: `rgba(${topRgb}, 0.2)`,
                        border: `1.5px solid ${topHex}`,
                        ...revealStyle(1),
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.18rem', minWidth: 0 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: 'clamp(0.76rem, 1.5vh, 0.86rem)', fontWeight: 800, color: topHex, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                          {getCategoryIcon(topCat.key, { size: 15, color: topHex })}
                          <span>#1 · {getCategoryLabel(topCat.key, isEs)}</span>
                        </span>
                        <span style={{ fontSize: 'clamp(2.1rem, 4.8vh, 3rem)', fontWeight: 900, lineHeight: 1.05, color: '#f8fafc' }}>
                          {formatInt(topCat.completed, isEs)}
                        </span>
                        <span style={{ fontSize: 'clamp(0.75rem, 1.45vh, 0.85rem)', color: 'rgba(226,232,240,0.82)' }}>
                          {isEs ? `${topPct}% de tu año` : `${topPct}% of your year`}
                        </span>
                      </div>
                      {heroPosters.length > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                          {heroPosters.map((p, idx) => (
                            <img
                              key={`${p.image_url}-${idx}`}
                              src={p.image_url}
                              alt={p.title}
                              style={{
                                width: 'clamp(42px, 6.8vh, 58px)',
                                height: 'clamp(62px, 10vh, 86px)',
                                objectFit: 'cover',
                                borderRadius: '7px',
                                border: `1.5px solid ${topHex}`,
                                boxShadow: '0 6px 14px rgba(0,0,0,0.5)',
                                marginLeft: idx === 0 ? 0 : '-16px',
                                transform: `rotate(${(idx - 1) * 6}deg)`,
                              }}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {restCats.length > 0 && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'clamp(0.45rem, 1.1vh, 0.7rem)', ...revealStyle(2) }}>
                      {restCats.map((c, idx) => {
                        const hex = getCatHex(c.key, activeAccent);
                        const rgb = hexToRgb(hex);
                        const isLastOdd = restCats.length % 2 === 1 && idx === restCats.length - 1;
                        return (
                          <div
                            key={c.key}
                            style={{
                              gridColumn: isLastOdd ? '1 / -1' : undefined,
                              display: 'flex',
                              flexDirection: isLastOdd ? 'row' : 'column',
                              alignItems: isLastOdd ? 'center' : 'flex-start',
                              justifyContent: 'space-between',
                              gap: '0.2rem',
                              padding: 'clamp(0.55rem, 1.35vh, 0.85rem) 0.9rem',
                              borderRadius: '14px',
                              background: `rgba(${rgb}, 0.1)`,
                              border: `1px solid rgba(${rgb}, 0.35)`,
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: 'clamp(0.8rem, 1.65vh, 0.9rem)', fontWeight: 700, color: hex }}>
                              {getCategoryIcon(c.key, { size: 16, color: hex })}
                              <span>{getCategoryLabel(c.key, isEs)}</span>
                            </span>
                            <span style={{ fontSize: 'clamp(1.35rem, 2.8vh, 1.75rem)', fontWeight: 900, color: '#f8fafc', lineHeight: 1.1 }}>
                              {formatInt(c.completed, isEs)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {activeSlide === 'volume' && (() => {
            const streamingKeys = ['movie', 'series', 'anime'];
            const catOrder = derived.categories.map((c) => c.key);
            const rawActiveStreaming: string[] = [];
            if (derived.moviesCompleted > 0) rawActiveStreaming.push('movie');
            if (derived.seriesEpisodes > 0) rawActiveStreaming.push('series');
            if (derived.animeEpisodes > 0) rawActiveStreaming.push('anime');
            const activeStreamingKeys = rawActiveStreaming.length > 0
              ? rawActiveStreaming.sort((a, b) => {
                  const ia = catOrder.indexOf(a);
                  const ib = catOrder.indexOf(b);
                  return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
                })
              : derived.categories.filter((c) => streamingKeys.includes(c.key)).map((c) => c.key);

            const metrics: Array<{ key: string; iconKeys: string[]; hex: string; value: string; label: string }> = [];
            if (derived.watchHours > 0) {
              const watchIcons = activeStreamingKeys.length > 0 ? activeStreamingKeys : ['movie'];
              metrics.push({ key: 'watch', iconKeys: watchIcons, hex: getCatHex(watchIcons[0]), value: `${formatInt(derived.watchHours, isEs)} h`, label: isEs ? 'Vistas' : 'Watched' });
            }
            if (derived.episodes > 0) {
              const episodeIcons: string[] = [];
              if (derived.seriesEpisodes > 0 && derived.animeEpisodes > 0) {
                episodeIcons.push(...(derived.animeEpisodes >= derived.seriesEpisodes ? ['anime', 'series'] : ['series', 'anime']));
              } else if (derived.animeEpisodes > 0) {
                episodeIcons.push('anime');
              } else if (derived.seriesEpisodes > 0) {
                episodeIcons.push('series');
              } else {
                episodeIcons.push('series');
              }
              metrics.push({ key: 'episodes', iconKeys: episodeIcons, hex: getCatHex(episodeIcons[0]), value: formatInt(derived.episodes, isEs), label: isEs ? 'Episodios' : 'Episodes' });
            }
            if (derived.pages > 0) {
              metrics.push({ key: 'pages', iconKeys: ['book'], hex: getCatHex('book'), value: formatInt(derived.pages, isEs), label: isEs ? 'Páginas' : 'Pages' });
            }
            if (derived.chapters + derived.issues > 0) {
              const hasChapters = derived.chapters > 0;
              const hasIssues = derived.issues > 0;
              const chIcons = hasChapters && hasIssues
                ? (derived.chapters >= derived.issues ? ['manga', 'comic'] : ['comic', 'manga'])
                : hasChapters
                  ? ['manga']
                  : ['comic'];
              const chLabel = hasChapters && hasIssues
                ? (isEs ? 'Cap. / Números' : 'Ch. / Issues')
                : hasChapters
                  ? (isEs ? 'Capítulos' : 'Chapters')
                  : (isEs ? 'Números' : 'Issues');
              metrics.push({ key: 'chapters', iconKeys: chIcons, hex: getCatHex(chIcons[0]), value: formatInt(derived.chapters + derived.issues, isEs), label: chLabel });
            }
            if (derived.gameHours > 0) {
              metrics.push({ key: 'games', iconKeys: ['game'], hex: getCatHex('game'), value: `${formatInt(derived.gameHours, isEs)} h`, label: isEs ? 'Jugadas' : 'Played' });
            }
            const watchDays = Math.round((derived.watchHours / 24) * 10) / 10;
            const streamingPosters = (
              derived.streamingPosters.length > 0
                ? derived.streamingPosters
                : derived.featuredPosters.filter((p) => streamingKeys.includes(p.item_type))
            ).slice(0, 4);

            return (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 'clamp(0.5rem, 1.4vh, 1rem)' }}>
                <h2 style={{ margin: 0, fontSize: 'clamp(1.25rem, 2.8vh, 1.75rem)', fontWeight: 800, ...revealStyle(0) }}>
                  {isEs ? 'Tiempo y volumen real' : 'Real time & volume'}
                </h2>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 'clamp(0.55rem, 1.5vh, 0.9rem)' }}>
                  {derived.watchHours > 0 && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.75rem',
                        padding: 'clamp(0.65rem, 1.5vh, 0.95rem) 1rem',
                        borderRadius: '15px',
                        background: `rgba(${activeRgb}, 0.14)`,
                        border: `1px solid rgba(${activeRgb}, 0.35)`,
                        ...revealStyle(1),
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.18rem', minWidth: 0 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: 'clamp(0.72rem, 1.4vh, 0.82rem)', fontWeight: 800, color: activeAccent, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                          <span>{isEs ? 'Tu maratón' : 'Your marathon'}</span>
                          {activeStreamingKeys.length > 0 && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.28rem' }}>
                              {activeStreamingKeys.map((k) => (
                                <span key={k} title={getCategoryLabel(k, isEs)} style={{ display: 'inline-flex' }}>
                                  {getCategoryIcon(k, { size: 13, color: getCatHex(k) })}
                                </span>
                              ))}
                            </span>
                          )}
                        </span>
                        <span style={{ fontSize: 'clamp(0.9rem, 1.9vh, 1.05rem)', fontWeight: 700, color: '#f8fafc', lineHeight: 1.25 }}>
                          {derived.watchHours >= 24
                            ? (isEs ? `≈ ${formatDecimal(watchDays, isEs)} días frente a la pantalla` : `≈ ${formatDecimal(watchDays, isEs)} days on screen`)
                            : (isEs ? `${formatInt(derived.watchHours, isEs)} h frente a la pantalla` : `${formatInt(derived.watchHours, isEs)} h on screen`)}
                        </span>
                      </div>
                      {streamingPosters.length > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                          {streamingPosters.map((p, idx) => (
                            <img
                              key={`${p.image_url}-${idx}`}
                              src={p.image_url}
                              alt={p.title}
                              style={{
                                width: 'clamp(36px, 5.8vh, 48px)',
                                height: 'clamp(52px, 8.6vh, 72px)',
                                objectFit: 'cover',
                                borderRadius: '6px',
                                border: '1.5px solid rgba(255,255,255,0.22)',
                                boxShadow: '0 6px 14px rgba(0,0,0,0.45)',
                                marginLeft: idx === 0 ? 0 : '-12px',
                              }}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'clamp(0.45rem, 1.2vh, 0.75rem)', ...revealStyle(2) }}>
                    {metrics.map((m, idx) => {
                      const rgb = hexToRgb(m.hex);
                      const isLastOdd = metrics.length % 2 === 1 && idx === metrics.length - 1;
                      return (
                        <div
                          key={m.key}
                          style={{
                            gridColumn: isLastOdd ? '1 / -1' : undefined,
                            display: 'flex',
                            flexDirection: isLastOdd ? 'row' : 'column',
                            alignItems: isLastOdd ? 'center' : 'flex-start',
                            justifyContent: 'space-between',
                            gap: '0.25rem',
                            padding: 'clamp(0.7rem, 1.65vh, 1.15rem) 1rem',
                            borderRadius: '15px',
                            background: `rgba(${rgb}, 0.11)`,
                            border: `1px solid rgba(${rgb}, 0.36)`,
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.32rem', fontSize: 'clamp(0.78rem, 1.5vh, 0.88rem)', fontWeight: 700, color: m.hex }}>
                            {m.iconKeys.map((k) => (
                              <span key={k} title={getCategoryLabel(k, isEs)} style={{ display: 'inline-flex' }}>
                                {getCategoryIcon(k, { size: 15, color: getCatHex(k) })}
                              </span>
                            ))}
                            <span style={{ marginLeft: '0.1rem' }}>{m.label}</span>
                          </span>
                          <span style={{ fontSize: 'clamp(1.55rem, 3.2vh, 2.25rem)', fontWeight: 900, color: '#f8fafc', lineHeight: 1.05 }}>
                            {m.value}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })()}

          {activeSlide === 'ratings' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 'clamp(0.5rem, 1.4vh, 1rem)' }}>
              <h2 style={{ margin: 0, fontSize: 'clamp(1.25rem, 2.8vh, 1.75rem)', fontWeight: 800, ...revealStyle(0) }}>
                {isEs ? 'Tus calificaciones' : 'Your ratings'}
              </h2>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center', gap: 'clamp(0.65rem, 1.8vh, 1.1rem)' }}>
                <div style={revealStyle(0)}>
                  <Star size={48} color={activeAccent} fill={activeAccent} />
                </div>
                <div style={{ fontSize: 'clamp(2.8rem, 7.5vh, 4.6rem)', fontWeight: 900, color: activeAccent, lineHeight: 1, ...revealStyle(1) }}>
                  {derived.avgRating != null ? formatDecimal(derived.avgRating, isEs) : '—'}
                </div>
                <div style={{ color: 'rgba(226,232,240,0.88)', fontSize: 'clamp(0.92rem, 1.9vh, 1.05rem)', ...revealStyle(2) }}>
                  {isEs
                    ? `Nota promedio en ${formatInt(derived.ratedCount, isEs)} obras calificadas`
                    : `Average across ${formatInt(derived.ratedCount, isEs)} rated works`}
                </div>
                {derived.fiveStarCount > 0 && (
                  <div style={{ padding: '0.55rem 1.15rem', borderRadius: '999px', background: `rgba(${activeRgb}, 0.22)`, border: `1px solid ${activeAccent}`, fontWeight: 700, fontSize: 'clamp(0.84rem, 1.7vh, 0.95rem)', ...revealStyle(2) }}>
                    {isEs ? `${formatInt(derived.fiveStarCount, isEs)} obras con 5 estrellas` : `${formatInt(derived.fiveStarCount, isEs)} five-star favorites`}
                  </div>
                )}
                {derived.topRatedWorks.length > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.55rem', marginTop: '0.25rem', ...revealStyle(2) }}>
                    {derived.topRatedWorks.slice(0, 4).map((w, idx) => (
                      <div key={`${w.image_url}-${idx}`} style={{ position: 'relative', flexShrink: 0 }}>
                        <img
                          src={w.image_url}
                          alt={w.title}
                          style={{
                            width: 'clamp(62px, 10vh, 84px)',
                            height: 'clamp(92px, 15vh, 124px)',
                            objectFit: 'cover',
                            borderRadius: '9px',
                            border: `1.5px solid ${activeAccent}`,
                            boxShadow: '0 8px 18px rgba(0,0,0,0.45)',
                            display: 'block',
                          }}
                        />
                        {w.rating != null && (
                          <span
                            style={{
                              position: 'absolute',
                              bottom: 4,
                              right: 4,
                              background: 'rgba(9, 13, 22, 0.85)',
                              color: '#fbbf24',
                              fontSize: '0.66rem',
                              fontWeight: 800,
                              padding: '1px 5px',
                              borderRadius: '5px',
                              lineHeight: 1.3,
                            }}
                          >
                            {formatDecimal(w.rating, isEs)} ★
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeSlide === 'tastes' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 'clamp(0.5rem, 1.4vh, 1rem)' }}>
              <h2 style={{ margin: 0, fontSize: 'clamp(1.25rem, 2.8vh, 1.75rem)', fontWeight: 800, ...revealStyle(0) }}>
                {isEs ? 'Tus top gustos' : 'Your top tastes'}
              </h2>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 'clamp(0.65rem, 1.8vh, 1.25rem)' }}>
                {derived.topGenres.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'clamp(0.35rem, 0.9vh, 0.55rem)', ...revealStyle(1) }}>
                    {derived.topGenres.map((g, idx) => (
                      <span
                        key={g.name}
                        style={{
                          padding: 'clamp(0.4rem, 1vh, 0.6rem) 0.95rem',
                          borderRadius: '999px',
                          fontWeight: 700,
                          fontSize: idx === 0 ? 'clamp(0.92rem, 1.9vh, 1.08rem)' : 'clamp(0.82rem, 1.7vh, 0.94rem)',
                          background: idx === 0 ? activeAccent : 'rgba(255,255,255,0.1)',
                          color: idx === 0 ? '#0f172a' : '#f8fafc',
                        }}
                      >
                        {g.name} ({formatInt(g.count, isEs)})
                      </span>
                    ))}
                  </div>
                )}
                {derived.topCreators.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 'clamp(0.35rem, 0.9vh, 0.55rem)', ...revealStyle(2) }}>
                    <div style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'rgba(203,213,225,0.72)', fontWeight: 700 }}>
                      {isEs ? 'Creadores / Estudios frecuentes' : 'Frequent creators / studios'}
                    </div>
                    {derived.topCreators.map((c) => (
                      <div key={c.name} style={{ display: 'flex', justifyContent: 'space-between', padding: 'clamp(0.45rem, 1.15vh, 0.7rem) 1rem', borderRadius: '12px', background: 'rgba(255,255,255,0.06)', fontSize: 'clamp(0.86rem, 1.8vh, 0.96rem)' }}>
                        <span>{c.name}</span>
                        <span style={{ color: activeAccent, fontWeight: 800 }}>{formatInt(c.count, isEs)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeSlide === 'rhythm' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 'clamp(0.5rem, 1.4vh, 1rem)' }}>
              <h2 style={{ margin: 0, fontSize: 'clamp(1.25rem, 2.8vh, 1.75rem)', fontWeight: 800, ...revealStyle(0) }}>
                {isEs ? 'Tu ritmo del año' : 'Your rhythm'}
              </h2>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center', gap: 'clamp(0.65rem, 1.8vh, 1.2rem)' }}>
                {derived.peakMonth && (
                  <>
                    <div style={{ fontSize: 'clamp(2.2rem, 5.8vh, 3.2rem)', fontWeight: 900, color: activeAccent, lineHeight: 1.05, ...revealStyle(1) }}>
                      {getMonthLabel(derived.peakMonth.month, isEs)}
                    </div>
                    <div style={{ fontSize: 'clamp(0.95rem, 2vh, 1.1rem)', color: 'rgba(226,232,240,0.88)', ...revealStyle(2) }}>
                      {isEs
                        ? `Fue tu mes más activo (${formatInt(derived.peakMonth.count, isEs)} obras)`
                        : `Was your busiest month (${formatInt(derived.peakMonth.count, isEs)} works)`}
                    </div>
                  </>
                )}
                {derived.reconsumptions > 0 && (
                  <div style={{ padding: '0.55rem 1.15rem', borderRadius: '999px', background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.14)', fontWeight: 700, fontSize: 'clamp(0.84rem, 1.7vh, 0.95rem)', ...revealStyle(2) }}>
                    {isEs ? `${formatInt(derived.reconsumptions, isEs)} reconsumos en ${targetYear}` : `${formatInt(derived.reconsumptions, isEs)} re-consumptions in ${targetYear}`}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeSlide === 'share' && (
            <div style={{ position: 'relative', flex: 1, minHeight: 0, width: '100%', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {previewUrl && (
                <div
                  style={{
                    height: '100%',
                    aspectRatio: '9 / 16',
                    maxWidth: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <img
                    src={previewUrl}
                    alt={`Pathd Recap ${targetYear}`}
                    style={{
                      width: '100%',
                      height: 'auto',
                      maxHeight: '100%',
                      objectFit: 'contain',
                      borderRadius: '16px',
                    }}
                  />
                </div>
              )}

              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  zIndex: 5,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                  padding: '0.5rem',
                  borderRadius: '14px',
                  background: 'rgba(9, 13, 22, 0.72)',
                  backdropFilter: 'blur(10px)',
                }}
              >
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                {([
                  { id: 'general', es: 'General', en: 'General' },
                  { id: 'category', es: 'Categoría', en: 'Category' },
                  { id: 'tastes', es: 'Gustos', en: 'Tastes' },
                ] as const).map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => setCardKind(k.id)}
                    style={{
                      flex: 1,
                      padding: '0.48rem',
                      borderRadius: '10px',
                      border: cardKind === k.id ? `1.5px solid ${activeAccent}` : '1px solid rgba(255,255,255,0.16)',
                      background: cardKind === k.id ? `rgba(${activeRgb}, 0.2)` : 'rgba(255,255,255,0.06)',
                      color: '#f8fafc',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {isEs ? k.es : k.en}
                  </button>
                ))}
              </div>

              {cardKind === 'category' && derived.categories.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0.4rem' }}>
                  {derived.categories.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      title={getCategoryLabel(c.key, isEs)}
                      aria-label={getCategoryLabel(c.key, isEs)}
                      onClick={() => setSelectedCat(c.key)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 38,
                        height: 34,
                        padding: 0,
                        borderRadius: '10px',
                        border: selectedCat === c.key ? `1.5px solid ${getCategoryColor(c.key)}` : '1px solid rgba(255,255,255,0.14)',
                        background: selectedCat === c.key ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)',
                        color: '#f8fafc',
                        cursor: 'pointer',
                      }}
                    >
                      {getCategoryIcon(c.key, { size: 16, color: getCategoryColor(c.key) })}
                    </button>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                  {(['9:16', '1:1'] as const).map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setCardAspect(a)}
                      style={{
                        padding: '0.36rem 0.7rem',
                        borderRadius: '8px',
                        border: cardAspect === a ? `1.5px solid ${activeAccent}` : '1px solid rgba(255,255,255,0.14)',
                        background: cardAspect === a ? `rgba(${activeRgb}, 0.2)` : 'rgba(255,255,255,0.05)',
                        color: '#f8fafc',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {a === '9:16' ? 'Stories 9:16' : 'X / 1:1'}
                    </button>
                  ))}
                </div>

                {isPremium ? (
                  <button
                    type="button"
                    onClick={() => setShowColorPicker((v) => !v)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.45rem',
                      padding: '0.36rem 0.72rem',
                      borderRadius: '8px',
                      border: showColorPicker ? `1.5px solid ${activeAccent}` : '1px solid rgba(255,255,255,0.14)',
                      background: 'rgba(255,255,255,0.06)',
                      color: '#f8fafc',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ width: 13, height: 13, borderRadius: '50%', background: cardColor, border: '1.5px solid rgba(255,255,255,0.6)' }} />
                    <span>{isEs ? 'Color' : 'Color'}</span>
                  </button>
                ) : (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.72rem', color: 'rgba(203,213,225,0.75)' }}>
                    <Crown size={12} color="#f59e0b" />
                    {isEs ? 'Colores en Premium' : 'Colors on Premium'}
                  </span>
                )}
              </div>

              {isPremium && showColorPicker && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(26px, 1fr))',
                    gap: '0.48rem',
                    justifyItems: 'center',
                    padding: '0.65rem',
                    borderRadius: '12px',
                    background: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.12)',
                  }}
                >
                  {PREMIUM_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={hex}
                      onClick={() => {
                        setCardColor(hex);
                        setShowColorPicker(false);
                      }}
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: '50%',
                        background: hex,
                        border: cardColor === hex ? '2.5px solid #fff' : '1px solid rgba(255,255,255,0.28)',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    />
                  ))}
                </div>
              )}
              </div>

              <div
                style={{
                  position: 'absolute',
                  bottom: 0,
                  left: 0,
                  right: 0,
                  zIndex: 5,
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '0.55rem',
                  padding: '0.45rem',
                  borderRadius: '14px',
                  background: 'rgba(9, 13, 22, 0.68)',
                  backdropFilter: 'blur(10px)',
                }}
              >
                <button
                  type="button"
                  onClick={handleDownload}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.4rem',
                    padding: '0.7rem',
                    borderRadius: '12px',
                    border: 'none',
                    background: activeAccent,
                    color: '#0f172a',
                    fontWeight: 800,
                    fontSize: '0.86rem',
                    cursor: 'pointer',
                  }}
                >
                  <Download size={16} />
                  {isEs ? 'Descargar' : 'Download'}
                </button>
                <button
                  type="button"
                  onClick={handleNativeShare}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.4rem',
                    padding: '0.7rem',
                    borderRadius: '12px',
                    border: '1px solid rgba(255,255,255,0.2)',
                    background: 'rgba(255,255,255,0.1)',
                    color: '#f8fafc',
                    fontWeight: 700,
                    fontSize: '0.86rem',
                    cursor: 'pointer',
                  }}
                >
                  <Share2 size={16} />
                  {isEs ? 'Compartir' : 'Share'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Bottom nav for desktop convenience */}
        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.5rem 0.9rem 0.85rem', zIndex: 5 }}>
          <button
            type="button"
            disabled={slideIdx === 0}
            onClick={() => goToSlide(slideIdx - 1)}
            style={{ background: 'rgba(255,255,255,0.08)', border: 'none', color: '#f8fafc', borderRadius: '999px', width: 34, height: 34, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: slideIdx === 0 ? 'default' : 'pointer', opacity: slideIdx === 0 ? 0.3 : 1 }}
          >
            <ChevronLeft size={18} />
          </button>
          <span style={{ fontSize: '0.76rem', color: 'rgba(203,213,225,0.65)', alignSelf: 'center' }}>
            {slideIdx + 1} / {slides.length}
          </span>
          <button
            type="button"
            disabled={slideIdx === slides.length - 1}
            onClick={() => goToSlide(slideIdx + 1)}
            style={{ background: 'rgba(255,255,255,0.08)', border: 'none', color: '#f8fafc', borderRadius: '999px', width: 34, height: 34, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: slideIdx === slides.length - 1 ? 'default' : 'pointer', opacity: slideIdx === slides.length - 1 ? 0.3 : 1 }}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </div>
  );
};

export default Recap;
