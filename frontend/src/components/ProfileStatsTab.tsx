import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Play,
  BookOpen,
  Gamepad2,
  Star,
  Trophy,
  Flame,
  Calendar,
  Sparkles,
  Lock,
  RefreshCw,
  TrendingUp,
  TrendingDown,
  Layers,
  Film,
  Tv,
  Crown,
  Clock,
  Check,
  ChevronDown,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { getCategoryIcon, getOrderedCategories } from '../utils/categoryOrder';

interface ProfileStatsTabProps {
  userId: number;
  language: string;
  isOwnProfile: boolean;
  categoryOrder?: string | null;
  onOpenProModal?: () => void;
}

interface StatsResponse {
  owner_tier: 'free' | 'streaming' | 'reading' | 'premium';
  capabilities: {
    advanced_categories: string[];
    allowed_ranges: string[];
    can_filter_status: boolean;
    can_filter_rating: boolean;
    can_filter_guide: boolean;
    can_toggle_reconsumptions: boolean;
    has_cross_media: boolean;
    has_yoy: boolean;
  };
  applied_filters: {
    range: string;
    year: number | null;
    date_from: string | null;
    date_to: string | null;
    category: string;
    status: string;
    min_rating: number | null;
    guide_id: number | null;
    include_reconsumptions: boolean;
  };
  available_years: number[];
  available_guides: { id: number; title: string }[];
  enrichment_pending: number;
  summary: {
    unique_works: number;
    completed_works: number;
    in_progress_works: number;
    dropped_works: number;
    plan_works: number;
    total_reconsumptions: number;
    total_consumptions: number;
    completed_guides_count: number;
    followed_guides_count?: number;
    by_category: {
      category: string;
      total: number;
      completed: number;
      in_progress: number;
      dropped: number;
      plan: number;
      hundred_percent: number;
    }[];
  };
  ratings: {
    average: number | null;
    total_rated: number;
    distribution: { rating: number; count: number }[];
    by_category: { category: string; average: number; count: number }[];
  };
  volume: {
    streaming: {
      total_minutes: number;
      days: number;
      hours: number;
      minutes: number;
      movies_completed: number;
      episodes_watched: number;
      series_episodes: number;
      anime_episodes: number;
      is_estimated: boolean;
    } | null;
    reading: {
      pages_read: number;
      comic_issues_read: number;
      manga_volumes: number;
      manga_chapters: number;
      books_completed: number;
      comics_completed: number;
      manga_completed: number;
    } | null;
    games: {
      completed: number;
      hundred_percent: number;
      playing: number;
      endless: number;
      platforms_count: number;
      total_playtime_minutes?: number;
      playtime_hours?: number;
      playtime_minutes?: number;
    } | null;
  };
  monthly_activity: {
    month: string;
    year: number;
    month_num: number;
    total: number;
    streaming: number;
    reading: number;
    games: number;
  }[];
  dna: {
    top_genres: { name: string; count: number }[];
    top_decades: { decade: string; count: number }[];
    top_studios: { name: string; count: number }[];
    top_creators: { name: string; count: number }[];
    top_platforms: { name: string; count: number }[];
  } | null;
  pace: {
    avg_per_week: number;
    streaming_per_week: number | null;
    reading_pages_per_week: number | null;
    most_active_month: { month: string; count: number } | null;
    current_streak_weeks: number;
    longest_streak_weeks: number;
    yoy: {
      current_year: number;
      previous_year: number;
      current_total: number;
      previous_total: number;
      delta_pct: number;
      monthly_comparison: { month_num: number; current: number; previous: number }[];
    } | null;
  } | null;
}

const MONTHS_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const CATEGORY_LABELS_ES: Record<string, string> = {
  all: 'Todo',
  movie: 'Películas',
  series: 'Series',
  anime: 'Anime',
  book: 'Libros',
  comic: 'Cómics',
  manga: 'Mangas',
  game: 'Juegos',
};

const CATEGORY_LABELS_EN: Record<string, string> = {
  all: 'All',
  movie: 'Movies',
  series: 'TV Shows',
  anime: 'Anime',
  book: 'Books',
  comic: 'Comics',
  manga: 'Manga',
  game: 'Games',
};

const ALL_CATS = ['movie', 'series', 'anime', 'book', 'comic', 'manga', 'game'];

interface EasterEggItem {
  id: string | null;
  slot_index: number;
  unlocked: boolean;
  revealed: boolean;
  discovered_at: string | null;
  global_pct: number;
}

interface EasterEggsResponse {
  total_count: number;
  unlocked_count: number;
  items: EasterEggItem[];
}

const EASTER_EGG_META: Record<string, { es: { title: string; desc: string }; en: { title: string; desc: string } }> = {
  pat: {
    es: { title: 'PAT', desc: 'Una palmadita de cariño.' },
    en: { title: 'PAT', desc: 'A friendly little pat.' },
  },
  dad: {
    es: { title: 'DAD', desc: 'Are you winning, son?' },
    en: { title: 'DAD', desc: 'Are you winning, son?' },
  },
  hat: {
    es: { title: 'HAT', desc: 'Un sombrero sorpresa para la ocasión.' },
    en: { title: 'HAT', desc: 'A surprise hat for the occasion.' },
  },
  add: {
    es: { title: 'ADD', desc: 'Agregaste Pathd a tu propia estantería.' },
    en: { title: 'ADD', desc: 'You added Pathd to your own shelf.' },
  },
  haha: {
    es: { title: 'HAHA', desc: 'Un ataque de risa en la cabecera.' },
    en: { title: 'HAHA', desc: 'A burst of laughter in the header.' },
  },
  tada: {
    es: { title: 'TADA', desc: '¡Confeti para celebrar tu curiosidad!' },
    en: { title: 'TADA', desc: 'Confetti to celebrate your curiosity!' },
  },
  aha: {
    es: { title: 'AHA', desc: 'Un momento Take On Me en blanco y negro.' },
    en: { title: 'AHA', desc: 'A Take On Me sketch moment.' },
  },
  php: {
    es: { title: 'PHP', desc: '¡Cuidado! Territorio de Python.' },
    en: { title: 'PHP', desc: 'Caution! Python territory.' },
  },
  app: {
    es: { title: 'APP', desc: 'Pathd instalable en tu teléfono desde el navegador.' },
    en: { title: 'APP', desc: 'Pathd installable on your phone from the browser.' },
  },
  data: {
    es: { title: 'DATA', desc: 'Lluvia de código estilo Matrix.' },
    en: { title: 'DATA', desc: 'Matrix-style falling code rain.' },
  },
  ahh: {
    es: { title: 'AHH', desc: 'Un grito de cómic inesperado.' },
    en: { title: 'AHH', desc: 'An unexpected comic book scream.' },
  },
  adhd: {
    es: { title: 'TDAH', desc: 'Un segundo de distracción y todo se desordenó.' },
    en: { title: 'ADHD', desc: 'One second of distraction and everything went everywhere.' },
  },
  hd: {
    es: { title: 'HD', desc: 'Modo 144p retro activado.' },
    en: { title: 'HD', desc: 'Retro 144p mode activated.' },
  },
  http: {
    es: { title: 'HTTP', desc: 'Viajaste a la web cruda de 1995.' },
    en: { title: 'HTTP', desc: 'You traveled back to the raw 1995 web.' },
  },
  tap: {
    es: { title: 'TAP', desc: 'Toc, toc... ¿alguien ahí?' },
    en: { title: 'TAP', desc: 'Knock, knock... anyone there?' },
  },
};

export const ProfileStatsTab: React.FC<ProfileStatsTabProps> = ({
  userId,
  language,
  isOwnProfile,
  categoryOrder,
  onOpenProModal,
}) => {
  const isEs = language === 'es';
  const monthNames = isEs ? MONTHS_ES : MONTHS_EN;
  const [showYearSheet, setShowYearSheet] = useState(false);

  useEffect(() => {
    if (!showYearSheet) return;
    let closedByPopState = false;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowYearSheet(false);
    };
    const onPopState = () => {
      closedByPopState = true;
      setShowYearSheet(false);
    };
    window.history.pushState({ ...(window.history.state || {}), statsYearSheet: true }, '');
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('popstate', onPopState);
      if (!closedByPopState && window.history.state?.statsYearSheet) {
        window.history.back();
      }
    };
  }, [showYearSheet]);
  const catLabels = isEs ? CATEGORY_LABELS_ES : CATEGORY_LABELS_EN;
  const orderedCategories = React.useMemo(() => {
    const ordered = getOrderedCategories(categoryOrder).filter((c) => ALL_CATS.includes(c));
    const missing = ALL_CATS.filter((c) => !ordered.includes(c));
    return [...ordered, ...missing];
  }, [categoryOrder]);
  const catOrderIndex = React.useMemo(() => {
    const map: Record<string, number> = {};
    orderedCategories.forEach((c, idx) => { map[c] = idx; });
    return map;
  }, [orderedCategories]);

  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [easterEggs, setEasterEggs] = useState<EasterEggsResponse | null>(null);

  // Filter state
  const [rangeKey, setRangeKey] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [category, setCategory] = useState<string>('all');
  const [includeReconsumptions, setIncludeReconsumptions] = useState<boolean>(true);

  const enrichmentRetryRef = useRef<number>(0);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const fetchEggs = () => {
      apiClient.get<EasterEggsResponse>(`/users/${userId}/easter-eggs`)
        .then((res) => {
          if (!cancelled) setEasterEggs(res.data);
        })
        .catch(() => {
          if (!cancelled) setEasterEggs(null);
        });
    };
    fetchEggs();
    const onDiscovered = () => fetchEggs();
    window.addEventListener('easter-egg-discovered', onDiscovered);
    return () => {
      cancelled = true;
      window.removeEventListener('easter-egg-discovered', onDiscovered);
    };
  }, [userId]);

  const fetchStats = useCallback(async (silent = false) => {
    if (!userId) return;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const params: Record<string, any> = {
        range: rangeKey,
        category,
        include_reconsumptions: includeReconsumptions,
      };
      if (rangeKey === 'year') params.year = selectedYear;

      const res = await apiClient.get<StatsResponse>(`/users/${userId}/stats`, { params });
      setStats(res.data);
    } catch (err: any) {
      setError(err?.response?.data?.detail || (isEs ? 'No se pudieron cargar las estadísticas.' : 'Failed to load statistics.'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [userId, rangeKey, selectedYear, category, includeReconsumptions, isEs]);

  useEffect(() => {
    enrichmentRetryRef.current = 0;
    fetchStats(false);
  }, [fetchStats]);

  // If background metadata enrichment was queued, silently refresh once after 4.5s
  useEffect(() => {
    if (!stats || stats.enrichment_pending <= 0 || enrichmentRetryRef.current >= 2) return;
    const timer = setTimeout(() => {
      enrichmentRetryRef.current += 1;
      fetchStats(true);
    }, 4500);
    return () => clearTimeout(timer);
  }, [stats, fetchStats]);

  const formatMonthLabel = (ym: string) => {
    const [y, m] = ym.split('-');
    const idx = parseInt(m, 10) - 1;
    if (idx >= 0 && idx < 12) return `${monthNames[idx]} ${y}`;
    return ym;
  };

  if (loading && !stats) {
    return (
      <div className="profile-stats-root" aria-busy="true" aria-label={isEs ? 'Cargando estadísticas' : 'Loading statistics'}>
        <div className="glass-card stats-card">
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="pathd-skeleton" style={{ width: `${64 + (i % 3) * 18}px`, height: '28px', borderRadius: '999px' }} />
            ))}
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="pathd-skeleton" style={{ width: '82px', height: '26px' }} />
            ))}
          </div>
        </div>
        <div className="stats-kpi-grid">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="glass-card stats-kpi-card">
              <div className="pathd-skeleton" style={{ width: '58%', height: '13px' }} />
              <div className="pathd-skeleton" style={{ width: '42%', height: '28px', marginTop: '0.2rem' }} />
              <div className="pathd-skeleton" style={{ width: '70%', height: '12px', marginTop: '0.15rem' }} />
            </div>
          ))}
        </div>
        <div className="glass-card stats-card">
          <div className="pathd-skeleton" style={{ width: '180px', height: '16px' }} />
          <div className="pathd-skeleton" style={{ width: '100%', height: '10px', borderRadius: '999px' }} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '0.6rem' }}>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="pathd-skeleton" style={{ height: '54px', borderRadius: '10px' }} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass-card" style={{ padding: '2.5rem 1.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
        {error}
      </div>
    );
  }

  if (!stats) return null;

  const { owner_tier, capabilities, summary, ratings, volume, monthly_activity, dna, pace } = stats;
  const isFree = owner_tier === 'free';
  const completionPct = summary.unique_works > 0
    ? Math.round((summary.completed_works / summary.unique_works) * 100)
    : 0;

  const orderedSummaryByCategory = [...summary.by_category].sort(
    (a, b) => (catOrderIndex[a.category] ?? 99) - (catOrderIndex[b.category] ?? 99)
  );

  const maxRatingBucket = Math.max(1, ...ratings.distribution.map(d => d.count));
  const maxMonthlyTotal = Math.max(1, ...monthly_activity.map(m => m.total));

  const renderLockedTeaser = (title: string, desc: string) => {
    if (!isOwnProfile) return null;
    const isInteractive = Boolean(onOpenProModal);
    return (
      <div
        className="glass-card"
        role={isInteractive ? 'button' : undefined}
        tabIndex={isInteractive ? 0 : undefined}
        onClick={isInteractive ? onOpenProModal : undefined}
        onKeyDown={isInteractive ? (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenProModal?.();
          }
        } : undefined}
        style={{
          padding: '1.25rem',
          borderRadius: '14px',
          border: '1px dashed rgba(245, 158, 11, 0.35)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '0.85rem',
          background: 'rgba(245, 158, 11, 0.03)',
          cursor: isInteractive ? 'pointer' : 'default',
          transition: 'border-color 0.15s ease, background 0.15s ease',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', width: '100%', gap: '0.65rem' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.45rem', fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)', minWidth: 0, lineHeight: 1.3 }}>
            <Lock size={15} style={{ color: '#f59e0b', flexShrink: 0, marginTop: '2px' }} />
            <span>{title}</span>
          </div>
          <span
            style={{
              fontSize: '0.68rem',
              fontWeight: 800,
              letterSpacing: '0.04em',
              padding: '0.2rem 0.55rem',
              borderRadius: '999px',
              background: 'rgba(245, 158, 11, 0.14)',
              color: '#f59e0b',
              border: '1px solid rgba(245, 158, 11, 0.3)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              lineHeight: 1.25,
            }}
          >
            <Crown size={11} />
            <span>PREMIUM</span>
          </span>
        </div>
        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
          {desc}
        </p>
        {onOpenProModal && (
          <button
            type="button"
            className="btn-secondary"
            onClick={(e) => {
              e.stopPropagation();
              onOpenProModal();
            }}
            style={{
              fontSize: '0.8rem',
              padding: '0.4rem 0.85rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              borderColor: 'rgba(245, 158, 11, 0.35)',
              color: '#f59e0b',
            }}
          >
            <Crown size={14} style={{ color: '#f59e0b' }} />
            <span>{isEs ? 'Hacerse Premium' : 'Upgrade to Premium'}</span>
          </button>
        )}
      </div>
    );
  };

  const renderRankedList = (title: string, items: { name: string; count: number }[], accentColor: string) => {
    if (!items || items.length === 0) return null;
    const maxVal = Math.max(1, ...items.map((i) => i.count || 0));
    return (
      <div className="glass-card" style={{ padding: '1.15rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text-primary)' }}>{title}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          {items.map((item) => (
            <div key={item.name} style={{ display: 'flex', flexDirection: 'column', gap: '0.22rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
                <span style={{ color: 'var(--text-primary)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '80%' }}>
                  {item.name}
                </span>
                <span style={{ color: 'var(--text-secondary)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                  {item.count}
                </span>
              </div>
              <div style={{ height: '6px', borderRadius: '999px', background: 'rgba(148,163,184,0.14)', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.max(6, (item.count / maxVal) * 100)}%`,
                    height: '100%',
                    borderRadius: '999px',
                    background: accentColor,
                    transition: 'width 0.35s ease',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="profile-stats-root">
      {/* Filters & Controls Panel */}
      <div className="glass-card stats-card">
        {/* Row 1: Category Filter Pills (available to ALL tiers) */}
        <div className="stats-categories-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
          {['all', ...orderedCategories].map((cat) => {
            const isSelected = category === cat;
            const color = cat === 'all' ? 'var(--accent-primary)' : `var(--color-${cat})`;
            const textColor = cat === 'all' ? 'var(--accent-text, #0f172a)' : `var(--color-text-${cat})`;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`profile-category-tab ${isSelected ? 'selected' : ''}`}
                style={{
                  padding: '0.32rem 0.72rem',
                  fontSize: '0.8rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  '--tab-color': color,
                  '--tab-text': textColor,
                } as React.CSSProperties}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center' }}>
                  {getCategoryIcon(cat, { size: 13, color: isSelected ? textColor : color })}
                </span>
                <span>{catLabels[cat] || cat}</span>
              </button>
            );
          })}
        </div>

        {/* Row 2: Date Range (Histórico, 30 días, Año) + Reconsumos Switch */}
        <div className="stats-options-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="stats-range-group" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
            {[
              { id: 'all', label: isEs ? 'Histórico' : 'All time' },
              { id: 'last_30_days', label: isEs ? '30 días' : '30 days' },
            ].map((r) => {
              const allowed = capabilities.allowed_ranges.includes(r.id);
              if (!allowed && !isOwnProfile) return null;
              const active = rangeKey === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    if (!allowed) {
                      onOpenProModal?.();
                      return;
                    }
                    setRangeKey(r.id);
                  }}
                  style={{
                    padding: '0.3rem 0.65rem',
                    borderRadius: '8px',
                    fontSize: '0.78rem',
                    fontWeight: active ? 700 : 500,
                    border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                    background: active ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'transparent',
                    color: active ? 'var(--accent-primary)' : allowed ? 'var(--text-secondary)' : 'var(--text-muted)',
                    opacity: allowed ? 1 : 0.65,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                  }}
                >
                  {!allowed && <Lock size={11} />}
                  <span>{r.label}</span>
                </button>
              );
            })}

            {(() => {
              const yearAllowed = capabilities.allowed_ranges.includes('year');
              if (!yearAllowed) {
                if (!isOwnProfile) return null;
                return (
                  <button
                    type="button"
                    onClick={() => onOpenProModal?.()}
                    style={{
                      padding: '0.3rem 0.65rem',
                      borderRadius: '8px',
                      fontSize: '0.78rem',
                      fontWeight: 500,
                      border: '1px solid var(--border-color)',
                      background: 'transparent',
                      color: 'var(--text-muted)',
                      opacity: 0.65,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                    }}
                  >
                    <Lock size={11} />
                    <span>{isEs ? 'Año' : 'Year'}</span>
                  </button>
                );
              }
              const isYearActive = rangeKey === 'year';
              const years = stats.available_years.length > 0 ? stats.available_years : [new Date().getFullYear()];
              return (
                <>
                  <select
                    value={isYearActive ? String(selectedYear) : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      setSelectedYear(Number(val));
                      setRangeKey('year');
                    }}
                    className="input-field stats-select stats-year-select-desktop"
                    style={{
                      padding: '0.3rem 0.65rem',
                      borderRadius: '8px',
                      fontSize: '0.78rem',
                      fontWeight: isYearActive ? 700 : 500,
                      border: isYearActive ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                      background: isYearActive ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'transparent',
                      color: isYearActive ? 'var(--accent-primary)' : 'var(--text-secondary)',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="" disabled hidden>{isEs ? 'Año' : 'Year'}</option>
                    {years.map((y) => (
                      <option key={y} value={String(y)} style={{ color: 'var(--text-primary)', background: 'var(--bg-secondary)' }}>
                        {y}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setShowYearSheet(true)}
                    className="input-field stats-select stats-year-trigger-mobile"
                    style={{
                      padding: '0.3rem 0.65rem',
                      borderRadius: '8px',
                      fontSize: '0.78rem',
                      fontWeight: isYearActive ? 700 : 500,
                      border: isYearActive ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                      background: isYearActive ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'transparent',
                      color: isYearActive ? 'var(--accent-primary)' : 'var(--text-secondary)',
                      cursor: 'pointer',
                    }}
                  >
                    <span>{isYearActive ? selectedYear : (isEs ? 'Año' : 'Year')}</span>
                    <ChevronDown size={14} />
                  </button>
                  {showYearSheet && typeof document !== 'undefined' && createPortal(
                    <div
                      className="stats-year-sheet-overlay"
                      onClick={() => setShowYearSheet(false)}
                    >
                      <div
                        className="stats-year-sheet-panel"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="stats-year-sheet-handle" />
                        <div className="stats-year-sheet-header">
                          {isEs ? 'Seleccionar año' : 'Select year'}
                        </div>
                        <div className="stats-year-sheet-list">
                          {years.map((y) => {
                            const active = isYearActive && selectedYear === y;
                            return (
                              <button
                                key={y}
                                type="button"
                                className={`stats-year-sheet-option ${active ? 'active' : ''}`}
                                onClick={() => {
                                  setSelectedYear(y);
                                  setRangeKey('year');
                                  setShowYearSheet(false);
                                }}
                              >
                                <span>{y}</span>
                                {active && <Check size={16} />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>,
                    document.body
                  )}
                </>
              );
            })()}
          </div>

          {capabilities.can_toggle_reconsumptions && (
            <label
              className="stats-reconsumptions-toggle"
              title={isEs
                ? 'Incluye las veces que volviste a ver, leer o jugar una obra en el tiempo total, volumen y gráfico mensual.'
                : 'Includes re-watches, re-reads, and replays in total time, volume, and monthly activity chart.'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontSize: '0.8rem',
                color: 'var(--text-primary)',
                cursor: 'pointer',
                padding: '0.28rem 0.65rem',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                background: includeReconsumptions ? 'color-mix(in srgb, var(--accent-primary) 12%, transparent)' : 'transparent',
                userSelect: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={includeReconsumptions}
                onChange={(e) => setIncludeReconsumptions(e.target.checked)}
                style={{ accentColor: 'var(--accent-primary)', cursor: 'pointer' }}
              />
              <span>{isEs ? 'Incluir reconsumos' : 'Include re-consumptions'}</span>
            </label>
          )}
        </div>

        {stats.enrichment_pending > 0 && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
            <RefreshCw size={12} className="spin" />
            <span>
              {isEs
                ? `Enriqueciendo metadatos de ${stats.enrichment_pending} obras en segundo plano...`
                : `Enriching metadata for ${stats.enrichment_pending} works in background...`}
            </span>
          </div>
        )}
      </div>

      {/* 1. Summary KPI Row (Always visible from Free!) */}
      <div className="stats-kpi-grid">
        <div className="glass-card stats-kpi-card">
          <div className="stats-kpi-label">
            <Layers size={14} style={{ color: 'var(--accent-primary)' }} />
            <span>{isEs ? 'Obras únicas' : 'Unique works'}</span>
          </div>
          <div className="stats-kpi-value">{summary.unique_works}</div>
          <div className="stats-kpi-sub">
            {summary.total_reconsumptions > 0
              ? (isEs
                  ? `${summary.total_reconsumptions} ${summary.total_reconsumptions === 1 ? 'reconsumo' : 'reconsumos'}`
                  : `${summary.total_reconsumptions} ${summary.total_reconsumptions === 1 ? 're-consumption' : 're-consumptions'}`)
              : (isEs ? 'Sin reconsumos aún' : 'No re-consumptions yet')}
          </div>
        </div>

        <div className="glass-card stats-kpi-card">
          <div className="stats-kpi-label">
            <Trophy size={14} style={{ color: '#10b981' }} />
            <span>{isEs ? 'Completadas' : 'Completed'}</span>
          </div>
          <div className="stats-kpi-value">{summary.completed_works}</div>
          <div className="stats-kpi-sub" style={{ color: '#10b981', fontWeight: 600 }}>
            {completionPct}% {isEs ? 'de la estantería' : 'of shelf'}
          </div>
        </div>

        <div className="glass-card stats-kpi-card">
          <div className="stats-kpi-label">
            <Play size={14} style={{ color: '#3b82f6' }} />
            <span>{isEs ? 'En curso' : 'In progress'}</span>
          </div>
          <div className="stats-kpi-value">{summary.in_progress_works}</div>
          <div className="stats-kpi-sub">
            {summary.plan_works} {isEs ? 'pendientes' : 'planned'} · {summary.dropped_works} {isEs ? 'abandonadas' : 'dropped'}
          </div>
        </div>

        <div className="glass-card stats-kpi-card">
          <div className="stats-kpi-label">
            <BookOpen size={14} style={{ color: 'var(--color-guide, #2DD4BF)' }} />
            <span>{isEs ? 'Guías completadas' : 'Completed guides'}</span>
          </div>
          <div className="stats-kpi-value" style={{ color: 'var(--color-guide, #2DD4BF)' }}>
            {summary.completed_guides_count}
          </div>
          <div className="stats-kpi-sub">
            {summary.followed_guides_count && summary.followed_guides_count > 0
              ? (isEs
                  ? `de ${summary.followed_guides_count} ${summary.followed_guides_count === 1 ? 'guía seguida' : 'guías seguidas'}`
                  : `of ${summary.followed_guides_count} followed ${summary.followed_guides_count === 1 ? 'guide' : 'guides'}`)
              : (isEs ? 'Sin guías seguidas' : 'No followed guides')}
          </div>
        </div>
      </div>

      {/* Category Distribution Bar */}
      {orderedSummaryByCategory.length > 0 && (
        <div className="glass-card" style={{ padding: '1.15rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
            {isEs ? 'Distribución por categoría' : 'Category breakdown'}
          </div>
          <div style={{ display: 'flex', height: '10px', borderRadius: '999px', overflow: 'hidden', gap: '2px', background: 'rgba(148,163,184,0.12)' }}>
            {orderedSummaryByCategory.map((c) => (
              <div
                key={c.category}
                title={`${catLabels[c.category] || c.category}: ${c.total}`}
                style={{
                  flex: c.total,
                  background: `var(--color-${c.category})`,
                  minWidth: '4px',
                }}
              />
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '0.6rem' }}>
            {orderedSummaryByCategory.map((c) => (
              <div key={c.category} className="stats-category-tile">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem', fontWeight: 600, color: `var(--color-${c.category})` }}>
                    {getCategoryIcon(c.category, { size: 13, color: `var(--color-${c.category})` })}
                    <span>{catLabels[c.category] || c.category}</span>
                  </span>
                  <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                    {c.total}
                  </span>
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  {c.completed} {isEs ? 'comp.' : 'done'} · {c.in_progress} {isEs ? 'en curso' : 'active'}
                  {c.category === 'game' && c.hundred_percent > 0 ? ` · ${c.hundred_percent} 100%` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. Ratings Section (Global + Distribution for all; per-category for Paid) */}
      <div className="glass-card" style={{ padding: '1.15rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.95rem' }}>
            <Star size={16} style={{ color: '#f59e0b', fill: '#f59e0b' }} />
            <span>{isEs ? 'Calificaciones' : 'Ratings'}</span>
          </div>
          {ratings.average !== null ? (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.45rem' }}>
              <span style={{ fontSize: '1.45rem', fontWeight: 800, color: '#f59e0b', fontVariantNumeric: 'tabular-nums' }}>
                {ratings.average.toFixed(2)}
              </span>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                / 5 · {ratings.total_rated} {isEs ? 'calificaciones' : 'ratings'}
              </span>
            </div>
          ) : (
            <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {isEs ? 'Sin calificaciones todavía' : 'No ratings yet'}
            </span>
          )}
        </div>

        {/* 0.5 to 5.0 Bar Chart */}
        {ratings.total_rated > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: '0.35rem', alignItems: 'end', height: '96px', paddingTop: '0.5rem' }}>
            {ratings.distribution.map((bucket) => {
              const pct = bucket.count > 0 ? Math.max(10, (bucket.count / maxRatingBucket) * 100) : 3;
              return (
                <div
                  key={bucket.rating}
                  title={`${bucket.rating}★: ${bucket.count}`}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.3rem', height: '100%', justifyContent: 'flex-end' }}
                >
                  {bucket.count > 0 && (
                    <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                      {bucket.count}
                    </span>
                  )}
                  <div
                    style={{
                      width: '100%',
                      height: `${pct}%`,
                      borderRadius: '6px 6px 2px 2px',
                      background: bucket.count > 0 ? '#f59e0b' : 'rgba(148,163,184,0.14)',
                      opacity: bucket.count > 0 ? 0.85 : 0.4,
                      transition: 'height 0.3s ease',
                    }}
                  />
                  <span style={{ fontSize: '0.66rem', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    {bucket.rating}
                  </span>
                </div>
              );
            })}
          </div>
        )}

      </div>

      {/* 3. Volume / Real Time Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.9rem' }}>
        {volume.streaming ? (
          <div className="glass-card" style={{ padding: '1.15rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.95rem', color: 'var(--color-series, #f59e0b)' }}>
                <Film size={16} />
                <span>{isEs ? 'Tiempo visto' : 'Watch time'}</span>
              </div>
            </div>
            <div style={{ fontSize: '1.55rem', fontWeight: 800, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
              {volume.streaming.days > 0 ? `${volume.streaming.days}d ` : ''}
              {volume.streaming.hours}h {volume.streaming.minutes}m
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                <Film size={13} /> {volume.streaming.movies_completed} {isEs ? 'películas' : 'movies'}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                <Tv size={13} /> {volume.streaming.episodes_watched} {isEs ? 'episodios' : 'episodes'}
              </span>
            </div>
          </div>
        ) : renderLockedTeaser(
          isEs ? 'Tiempo visto y episodios' : 'Watch time & episodes',
          isEs ? 'Calcula tus días y horas reales viendo películas, series y anime.' : 'Track your real days and hours watching movies, series, and anime.'
        )}

        {volume.reading ? (
          <div className="glass-card" style={{ padding: '1.15rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.95rem', color: 'var(--color-book, #10b981)' }}>
              <BookOpen size={16} />
              <span>{isEs ? 'Volumen de lectura' : 'Reading volume'}</span>
            </div>
            <div style={{ fontSize: '1.55rem', fontWeight: 800, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
              {volume.reading.pages_read.toLocaleString()} <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{isEs ? 'páginas de libros' : 'book pages'}</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <span>{volume.reading.comic_issues_read} {isEs ? 'números de cómic' : 'comic issues'}</span>
              <span>· {volume.reading.manga_chapters} {isEs ? 'capítulos de manga' : 'manga chapters'}</span>
            </div>
          </div>
        ) : renderLockedTeaser(
          isEs ? 'Páginas, cómics y manga' : 'Pages, comics & manga',
          isEs ? 'Lleva el conteo de páginas leídas, números de cómics y capítulos de manga.' : 'Track pages read, comic issues, and manga chapters.'
        )}

        {volume.games ? (
          <div className="glass-card" style={{ padding: '1.15rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.95rem', color: 'var(--color-game, #8b5cf6)' }}>
              <Gamepad2 size={16} />
              <span>{isEs ? 'Juegos' : 'Games'}</span>
            </div>
            <div style={{ fontSize: '1.55rem', fontWeight: 800, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
              {volume.games.completed} <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{isEs ? 'completados' : 'completed'}</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: '#f59e0b', fontWeight: 600 }}>
                <Trophy size={13} /> {volume.games.hundred_percent} {isEs ? 'al 100%' : 'at 100%'}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                · <Clock size={13} />{' '}
                {(volume.games.playtime_hours ?? 0) > 0
                  ? `${(volume.games.playtime_hours ?? 0).toLocaleString()}h${(volume.games.playtime_minutes ?? 0) > 0 ? ` ${volume.games.playtime_minutes}m` : ''}`
                  : `${volume.games.playtime_minutes ?? 0}m`}
              </span>
              {volume.games.endless > 0 && <span>· {volume.games.endless} {isEs ? 'infinitos' : 'endless'}</span>}
            </div>
          </div>
        ) : renderLockedTeaser(
          isEs ? 'Estadísticas de videojuegos' : 'Gaming insights',
          isEs
            ? 'Desbloquea estadísticas detalladas en las 7 categorías y comparativa año contra año con Pathd Premium.'
            : 'Unlock detailed analytics across all 7 categories and year-over-year comparisons with Pathd Premium.'
        )}
      </div>

      {/* 4. Monthly Activity Chart */}
      {!isFree && monthly_activity.length > 0 ? (
        <div className="glass-card" style={{ padding: '1.15rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.95rem' }}>
              <Calendar size={16} style={{ color: 'var(--accent-primary)' }} />
              <span>{isEs ? 'Actividad mensual' : 'Monthly activity'}</span>
            </div>
            {capabilities.has_cross_media && (
              <div style={{ display: 'flex', gap: '0.75rem', fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: '#f59e0b' }} /> Streaming
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: '#10b981' }} /> {isEs ? 'Lectura' : 'Reading'}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: '#8b5cf6' }} /> {isEs ? 'Juegos' : 'Games'}
                </span>
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${monthly_activity.length}, 1fr)`, gap: '0.35rem', alignItems: 'end', height: '130px', paddingTop: '0.5rem' }}>
            {monthly_activity.map((m) => {
              const totalPct = m.total > 0 ? Math.max(8, (m.total / maxMonthlyTotal) * 100) : 3;
              return (
                <div
                  key={m.month}
                  title={`${formatMonthLabel(m.month)}: ${m.total}`}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.3rem', height: '100%', justifyContent: 'flex-end' }}
                >
                  {m.total > 0 && (
                    <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                      {m.total}
                    </span>
                  )}
                  <div
                    style={{
                      width: '100%',
                      maxWidth: '30px',
                      height: `${totalPct}%`,
                      borderRadius: '6px 6px 2px 2px',
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column-reverse',
                      background: m.total > 0 ? 'transparent' : 'rgba(148,163,184,0.14)',
                    }}
                  >
                    {m.total > 0 && capabilities.has_cross_media ? (
                      <>
                        {m.streaming > 0 && <div style={{ flex: m.streaming, background: '#f59e0b' }} />}
                        {m.reading > 0 && <div style={{ flex: m.reading, background: '#10b981' }} />}
                        {m.games > 0 && <div style={{ flex: m.games, background: '#8b5cf6' }} />}
                      </>
                    ) : m.total > 0 ? (
                      <div style={{ flex: 1, background: 'var(--accent-primary)' }} />
                    ) : null}
                  </div>
                  <span style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>
                    {monthNames[(m.month_num - 1) % 12]}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : isFree ? renderLockedTeaser(
        isEs ? 'Actividad mensual, top gustos y rachas' : 'Monthly activity, top genres & streaks',
        isEs
          ? 'Descubre tus géneros, décadas, estudios y autores favoritos, tu ritmo semanal y gráficos mensuales con Pathd Premium.'
          : 'Discover your top genres, decades, studios, authors, weekly pace, and monthly charts with Pathd Premium.'
      ) : null}

      {/* 5. Pace, Streaks & YoY Comparison */}
      {pace && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: '0.85rem' }}>
            <div className="glass-card" style={{ padding: '1rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                <Flame size={14} style={{ color: '#f97316' }} />
                {isEs ? 'Racha semanal' : 'Weekly streak'}
              </span>
              <span style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                {pace.current_streak_weeks} {isEs ? 'sem.' : 'wks'}
              </span>
              <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                {isEs ? `Máxima: ${pace.longest_streak_weeks} sem.` : `Best: ${pace.longest_streak_weeks} wks`}
              </span>
            </div>

            <div className="glass-card" style={{ padding: '1rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                <Sparkles size={14} style={{ color: 'var(--accent-primary)' }} />
                {isEs ? 'Ritmo promedio' : 'Weekly pace'}
              </span>
              <span style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                {pace.avg_per_week}{' '}
                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {isEs ? 'obras/sem' : 'works/wk'}
                </span>
              </span>
              <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                {(category === 'series' || category === 'anime') && pace.streaming_per_week !== null
                  ? `${pace.streaming_per_week} ${isEs ? 'eps/sem' : 'eps/wk'}`
                  : category === 'book' && pace.reading_pages_per_week !== null
                  ? `${pace.reading_pages_per_week} ${isEs ? 'págs/sem' : 'pages/wk'}`
                  : (isEs ? 'en semanas activas' : 'per active week')}
              </span>
            </div>

            <div className="glass-card" style={{ padding: '1rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                <Calendar size={14} style={{ color: '#38bdf8' }} />
                {isEs ? 'Mes más activo' : 'Most active month'}
              </span>
              <span style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                {pace.most_active_month ? formatMonthLabel(pace.most_active_month.month) : '—'}
              </span>
              <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                {pace.most_active_month
                  ? `${pace.most_active_month.count} ${isEs ? 'consumos' : 'consumptions'}`
                  : (isEs ? 'Sin datos en el rango' : 'No data in range')}
              </span>
            </div>

            {pace.yoy && (
              <div className="glass-card" style={{ padding: '1rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                  {pace.yoy.delta_pct >= 0 ? <TrendingUp size={14} style={{ color: '#10b981' }} /> : <TrendingDown size={14} style={{ color: '#ef4444' }} />}
                  {`${pace.yoy.current_year} vs ${pace.yoy.previous_year}`}
                </span>
                <span
                  style={{
                    fontSize: '1.45rem',
                    fontWeight: 800,
                    color: pace.yoy.delta_pct >= 0 ? '#10b981' : '#ef4444',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {pace.yoy.delta_pct > 0 ? `+${pace.yoy.delta_pct}%` : `${pace.yoy.delta_pct}%`}
                </span>
                <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                  {`${pace.yoy.current_total} vs ${pace.yoy.previous_total} ${isEs ? 'obras' : 'works'}`}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. Top Tastes (DNA) */}
      {dna && (() => {
        const studiosTitle =
          category === 'series' || category === 'anime'
            ? (isEs ? 'Top cadenas' : 'Top networks')
            : category === 'game' || category === 'movie'
            ? (isEs ? 'Top estudios' : 'Top studios')
            : category === 'book' || category === 'comic' || category === 'manga'
            ? (isEs ? 'Top editoriales' : 'Top publishers')
            : (isEs ? 'Top estudios, cadenas y editoriales' : 'Top studios, networks & publishers');

        const creatorsTitle =
          category === 'movie'
            ? (isEs ? 'Top directores' : 'Top directors')
            : category === 'book' || category === 'comic' || category === 'manga'
            ? (isEs ? 'Top autores' : 'Top authors')
            : category === 'series' || category === 'anime' || category === 'game'
            ? (isEs ? 'Top creadores' : 'Top creators')
            : (isEs ? 'Top directores y autores' : 'Top directors & authors');

        return (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '0.9rem' }}>
            {renderRankedList(isEs ? 'Top géneros' : 'Top genres', dna.top_genres, 'var(--accent-primary)')}
            {dna.top_decades.length > 0 && renderRankedList(
              isEs ? 'Décadas' : 'Decades',
              dna.top_decades.map(d => ({ name: d.decade, count: d.count })),
              '#38bdf8'
            )}
            {renderRankedList(studiosTitle, dna.top_studios, '#10b981')}
            {renderRankedList(creatorsTitle, dna.top_creators, '#f472b6')}
          </div>
        );
      })()}

      {/* 7. Secretos / Easter Eggs */}
      {easterEggs && easterEggs.unlocked_count > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', marginTop: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Sparkles size={17} style={{ color: 'var(--accent-primary)' }} />
              <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {isEs ? 'Secretos' : 'Secrets'}
              </h3>
            </div>
            <span
              style={{
                fontSize: '0.78rem',
                fontWeight: 700,
                padding: '0.25rem 0.65rem',
                borderRadius: '999px',
                background: 'color-mix(in srgb, var(--accent-primary) 14%, transparent)',
                color: 'var(--accent-primary)',
                border: '1px solid color-mix(in srgb, var(--accent-primary) 30%, transparent)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {easterEggs.unlocked_count} / {easterEggs.total_count} {isEs ? 'encontrados' : 'found'}
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
              gap: '0.75rem',
            }}
          >
            {easterEggs.items.map((item) => {
              const formatPct = (pct: number) => {
                if (pct < 0.1) return isEs ? '< 0,1%' : '< 0.1%';
                return `${isEs ? pct.toFixed(1).replace('.', ',') : pct.toFixed(1)}%`;
              };
              const formatDate = (iso: string | null) => {
                if (!iso) return null;
                try {
                  return new Date(iso).toLocaleDateString(isEs ? 'es-ES' : 'en-US', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  });
                } catch {
                  return null;
                }
              };

              const meta = item.revealed && item.id ? EASTER_EGG_META[item.id] : null;
              const dateLabel = formatDate(item.discovered_at);

              if (item.unlocked && item.revealed && meta) {
                return (
                  <div
                    key={item.slot_index}
                    className="glass-card"
                    style={{
                      padding: '0.9rem 1rem',
                      borderRadius: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                      border: '1px solid color-mix(in srgb, var(--accent-primary) 35%, transparent)',
                      background: 'color-mix(in srgb, var(--accent-primary) 6%, var(--card-bg, rgba(17,24,39,0.55)))',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                        <span style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {isEs ? meta.es.title : meta.en.title}
                        </span>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.2rem',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            color: 'var(--accent-primary)',
                            flexShrink: 0,
                          }}
                        >
                          <Check size={12} />
                        </span>
                      </div>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                        {isEs ? meta.es.desc : meta.en.desc}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem', fontSize: '0.7rem', color: 'var(--text-secondary)', opacity: 0.85 }}>
                      <span>{dateLabel || ''}</span>
                      <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                        {formatPct(item.global_pct)} {isEs ? 'de usuarios' : 'of users'}
                      </span>
                    </div>
                  </div>
                );
              }

              if (item.unlocked && !item.revealed) {
                return (
                  <div
                    key={item.slot_index}
                    className="glass-card"
                    style={{
                      padding: '0.9rem 1rem',
                      borderRadius: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                      border: '1px solid color-mix(in srgb, var(--accent-primary) 28%, transparent)',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                        <span style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          ???
                        </span>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.2rem',
                            fontSize: '0.67rem',
                            fontWeight: 700,
                            padding: '0.12rem 0.45rem',
                            borderRadius: '999px',
                            background: 'color-mix(in srgb, var(--accent-primary) 12%, transparent)',
                            color: 'var(--accent-primary)',
                            flexShrink: 0,
                          }}
                        >
                          <Check size={11} />
                          {isEs ? 'Desbloqueado' : 'Unlocked'}
                        </span>
                      </div>
                      <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                        {isEs ? 'Descúbrelo para revelar este secreto.' : 'Find it to reveal this secret.'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem', fontSize: '0.7rem', color: 'var(--text-secondary)', opacity: 0.85 }}>
                      <span>{dateLabel || ''}</span>
                      <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                        {formatPct(item.global_pct)} {isEs ? 'de usuarios' : 'of users'}
                      </span>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={item.slot_index}
                  className="glass-card"
                  style={{
                    padding: '0.9rem 1rem',
                    borderRadius: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    opacity: 0.52,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <Lock size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                    <span style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                      ???
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem', fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                    <span>{isEs ? 'Bloqueado' : 'Locked'}</span>
                    <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                      {formatPct(item.global_pct)} {isEs ? 'de usuarios' : 'of users'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
