import React, { useState, useEffect, useCallback, useRef } from 'react';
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

export const ProfileStatsTab: React.FC<ProfileStatsTabProps> = ({
  userId,
  language,
  isOwnProfile,
  categoryOrder,
  onOpenProModal,
}) => {
  const isEs = language === 'es';
  const monthNames = isEs ? MONTHS_ES : MONTHS_EN;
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

  // Filter state
  const [rangeKey, setRangeKey] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [category, setCategory] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [minRating, setMinRating] = useState<string>('');
  const [guideId, setGuideId] = useState<string>('');
  const [includeReconsumptions, setIncludeReconsumptions] = useState<boolean>(true);

  const enrichmentRetryRef = useRef<number>(0);

  const fetchStats = useCallback(async (silent = false) => {
    if (!userId) return;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const params: Record<string, any> = {
        range: rangeKey,
        category,
        status: statusFilter,
        include_reconsumptions: includeReconsumptions,
      };
      if (rangeKey === 'year') params.year = selectedYear;
      if (rangeKey === 'custom') {
        if (dateFrom) params.date_from = dateFrom;
        if (dateTo) params.date_to = dateTo;
      }
      if (minRating) params.min_rating = parseFloat(minRating);
      if (guideId) params.guide_id = parseInt(guideId, 10);

      const res = await apiClient.get<StatsResponse>(`/users/${userId}/stats`, { params });
      setStats(res.data);
    } catch (err: any) {
      setError(err?.response?.data?.detail || (isEs ? 'No se pudieron cargar las estadísticas.' : 'Failed to load statistics.'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [userId, rangeKey, selectedYear, dateFrom, dateTo, category, statusFilter, minRating, guideId, includeReconsumptions, isEs]);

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
      <div className="glass-card" style={{ padding: '3rem 1.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
        <RefreshCw size={24} className="spin" style={{ marginBottom: '0.75rem', opacity: 0.7 }} />
        <div>{isEs ? 'Calculando estadísticas...' : 'Calculating statistics...'}</div>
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
  const orderedRatingsByCategory = [...ratings.by_category].sort(
    (a, b) => (catOrderIndex[a.category] ?? 99) - (catOrderIndex[b.category] ?? 99)
  );

  const maxRatingBucket = Math.max(1, ...ratings.distribution.map(d => d.count));
  const maxMonthlyTotal = Math.max(1, ...monthly_activity.map(m => m.total));

  const renderLockedTeaser = (title: string, desc: string, badgeLabel: string) => {
    if (!isOwnProfile) return null;
    return (
      <div
        className="glass-card"
        style={{
          padding: '1.25rem',
          borderRadius: '14px',
          border: '1px dashed var(--border-color)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '0.85rem',
          background: 'rgba(255,255,255,0.015)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', width: '100%', gap: '0.65rem' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.45rem', fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)', minWidth: 0, lineHeight: 1.3 }}>
            <Lock size={15} style={{ color: 'var(--accent-primary)', flexShrink: 0, marginTop: '2px' }} />
            <span>{title}</span>
          </div>
          <span
            style={{
              fontSize: '0.7rem',
              fontWeight: 700,
              padding: '0.2rem 0.55rem',
              borderRadius: '999px',
              background: 'color-mix(in srgb, var(--accent-primary) 15%, transparent)',
              color: 'var(--accent-primary)',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              lineHeight: 1.25,
            }}
          >
            {badgeLabel}
          </span>
        </div>
        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
          {desc}
        </p>
        {onOpenProModal && (
          <button
            type="button"
            className="btn-secondary"
            onClick={onOpenProModal}
            style={{
              fontSize: '0.8rem',
              padding: '0.4rem 0.85rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
            }}
          >
            <Crown size={14} />
            <span>{isEs ? 'Ver planes' : 'View plans'}</span>
          </button>
        )}
      </div>
    );
  };

  const renderRankedList = (title: string, items: { name: string; count: number }[], accentColor: string) => {
    if (!items || items.length === 0) return null;
    const maxVal = Math.max(1, items[0]?.count || 1);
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
    <div className="profile-stats-root" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', width: '100%' }}>
      {/* Filters & Controls Panel */}
      <div className="glass-card" style={{ padding: '1rem 1.15rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        {/* Row 1: Category Filter Pills (available to ALL tiers) */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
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

        {/* Row 2: Date Range + Advanced Filters + Re-consumption Switch */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
            {/* Date Range pills */}
            {[
              { id: 'all', label: isEs ? 'Histórico' : 'All time' },
              { id: 'this_year', label: isEs ? 'Este año' : 'This year' },
              { id: 'last_year', label: isEs ? 'Año pasado' : 'Last year' },
              { id: 'last_30_days', label: isEs ? 'Últimos 30 días' : 'Last 30 days' },
              { id: 'year', label: isEs ? 'Por año' : 'By year' },
              { id: 'custom', label: isEs ? 'Personalizado' : 'Custom' },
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

            {/* Year picker (Premium) */}
            {rangeKey === 'year' && capabilities.allowed_ranges.includes('year') && (
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="input-field"
                style={{ width: 'auto', padding: '0.28rem 0.6rem', fontSize: '0.8rem', minHeight: 'auto' }}
              >
                {(stats.available_years.length > 0 ? stats.available_years : [new Date().getFullYear()]).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            )}

            {/* Custom date inputs (Premium) */}
            {rangeKey === 'custom' && capabilities.allowed_ranges.includes('custom') && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="input-field"
                  style={{ width: 'auto', padding: '0.25rem 0.5rem', fontSize: '0.78rem', minHeight: 'auto' }}
                />
                <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>—</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="input-field"
                  style={{ width: 'auto', padding: '0.25rem 0.5rem', fontSize: '0.78rem', minHeight: 'auto' }}
                />
              </div>
            )}
          </div>

          {/* Secondary Filters (Status, Rating, Guide, Re-consumptions) */}
          {(capabilities.can_filter_status || capabilities.can_filter_rating || capabilities.can_filter_guide || capabilities.can_toggle_reconsumptions) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
              {capabilities.can_filter_status && (
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="input-field"
                  style={{ width: 'auto', padding: '0.28rem 0.6rem', fontSize: '0.78rem', minHeight: 'auto' }}
                >
                  <option value="all">{isEs ? 'Todos los estados' : 'All statuses'}</option>
                  <option value="completed">{isEs ? 'Completado' : 'Completed'}</option>
                  <option value="in_progress">{isEs ? 'En curso' : 'In progress'}</option>
                  <option value="dropped">{isEs ? 'Abandonado' : 'Dropped'}</option>
                </select>
              )}

              {capabilities.can_filter_rating && (
                <select
                  value={minRating}
                  onChange={(e) => setMinRating(e.target.value)}
                  className="input-field"
                  style={{ width: 'auto', padding: '0.28rem 0.6rem', fontSize: '0.78rem', minHeight: 'auto' }}
                >
                  <option value="">{isEs ? 'Cualquier nota' : 'Any rating'}</option>
                  <option value="3">★ 3.0+</option>
                  <option value="4">★ 4.0+</option>
                  <option value="4.5">★ 4.5+</option>
                  <option value="5">★ 5.0</option>
                </select>
              )}

              {capabilities.can_filter_guide && stats.available_guides.length > 0 && (
                <select
                  value={guideId}
                  onChange={(e) => setGuideId(e.target.value)}
                  className="input-field"
                  style={{ width: 'auto', maxWidth: '200px', padding: '0.28rem 0.6rem', fontSize: '0.78rem', minHeight: 'auto' }}
                >
                  <option value="">{isEs ? 'Todas las guías' : 'All guides'}</option>
                  {stats.available_guides.map((g) => (
                    <option key={g.id} value={String(g.id)}>{g.title}</option>
                  ))}
                </select>
              )}

              {capabilities.can_toggle_reconsumptions && (
                <label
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
                  <span>{isEs ? 'Incluir re-consumos' : 'Include re-consumptions'}</span>
                </label>
              )}
            </div>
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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: '0.85rem' }}>
        <div className="glass-card" style={{ padding: '1.1rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Layers size={14} style={{ color: 'var(--accent-primary)' }} />
            <span>{isEs ? 'Obras únicas' : 'Unique works'}</span>
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
            {summary.unique_works}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            {summary.total_reconsumptions > 0
              ? (isEs ? `· ${summary.total_reconsumptions} re-consumos` : `· ${summary.total_reconsumptions} re-watches/reads`)
              : (isEs ? 'Sin re-consumos aún' : 'No re-consumptions yet')}
          </div>
        </div>

        <div className="glass-card" style={{ padding: '1.1rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Trophy size={14} style={{ color: '#10b981' }} />
            <span>{isEs ? 'Completadas' : 'Completed'}</span>
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
            {summary.completed_works}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#10b981', fontWeight: 600 }}>
            {completionPct}% {isEs ? 'de la estantería' : 'of shelf'}
          </div>
        </div>

        <div className="glass-card" style={{ padding: '1.1rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Play size={14} style={{ color: '#3b82f6' }} />
            <span>{isEs ? 'En curso' : 'In progress'}</span>
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
            {summary.in_progress_works}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            {summary.plan_works} {isEs ? 'pendientes' : 'planned'} · {summary.dropped_works} {isEs ? 'abandonadas' : 'dropped'}
          </div>
        </div>

        <div className="glass-card" style={{ padding: '1.1rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <BookOpen size={14} style={{ color: 'var(--color-guide, #2DD4BF)' }} />
            <span>{isEs ? 'Guías completadas' : 'Completed guides'}</span>
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--color-guide, #2DD4BF)', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
            {summary.completed_guides_count}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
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
              <div
                key={c.category}
                style={{
                  padding: '0.65rem 0.75rem',
                  borderRadius: '10px',
                  background: 'rgba(255,255,255,0.025)',
                  border: '1px solid var(--border-color)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem',
                }}
              >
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

        {/* Per-category average ratings (for paid categories) */}
        {orderedRatingsByCategory.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', paddingTop: '0.25rem', borderTop: '1px solid var(--border-color)' }}>
            {orderedRatingsByCategory.map((rc) => (
              <div
                key={rc.category}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '0.28rem 0.6rem',
                  borderRadius: '8px',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--border-color)',
                  fontSize: '0.78rem',
                }}
              >
                {getCategoryIcon(rc.category, { size: 12, color: `var(--color-${rc.category})` })}
                <span style={{ color: 'var(--text-secondary)' }}>{catLabels[rc.category] || rc.category}:</span>
                <span style={{ fontWeight: 700, color: '#f59e0b' }}>★ {rc.average.toFixed(1)}</span>
                <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>({rc.count})</span>
              </div>
            ))}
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
                <span>{isEs ? 'Tiempo visto (Streaming)' : 'Watch time (Streaming)'}</span>
              </div>
              {volume.streaming.is_estimated && (
                <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                  {isEs ? '~estimado' : '~est.'}
                </span>
              )}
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
          isEs ? 'Calcula tus días y horas reales viendo películas, series y anime.' : 'Track your real days and hours watching movies, series, and anime.',
          'Streaming / Premium'
        )}

        {volume.reading ? (
          <div className="glass-card" style={{ padding: '1.15rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.95rem', color: 'var(--color-book, #10b981)' }}>
              <BookOpen size={16} />
              <span>{isEs ? 'Volumen de lectura' : 'Reading volume'}</span>
            </div>
            <div style={{ fontSize: '1.55rem', fontWeight: 800, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
              {volume.reading.pages_read.toLocaleString()} <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{isEs ? 'páginas' : 'pages'}</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <span>{volume.reading.comic_issues_read} {isEs ? 'números de cómic' : 'comic issues'}</span>
              <span>· {volume.reading.manga_chapters} {isEs ? 'capítulos de manga' : 'manga chapters'}</span>
            </div>
          </div>
        ) : renderLockedTeaser(
          isEs ? 'Páginas, cómics y manga' : 'Pages, comics & manga',
          isEs ? 'Lleva el conteo de páginas leídas, números de cómics y capítulos de manga.' : 'Track pages read, comic issues, and manga chapters.',
          isEs ? 'Lectura / Premium' : 'Reading / Premium'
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
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <span style={{ color: '#f59e0b', fontWeight: 600 }}>★ {volume.games.hundred_percent} al 100%</span>
              <span>· {volume.games.platforms_count} {isEs ? 'plataformas' : 'platforms'}</span>
              {volume.games.endless > 0 && <span>· {volume.games.endless} {isEs ? 'infinitos' : 'endless'}</span>}
            </div>
          </div>
        ) : renderLockedTeaser(
          isEs ? 'Juegos y comparativas Cross-Media' : 'Gaming & Cross-Media insights',
          isEs
            ? 'Incluye todo Streaming y Lectura, más estadísticas de videojuegos, comparativa año contra año y filtros por guía.'
            : 'Includes all Streaming and Reading stats, plus gaming insights, year-over-year comparisons, and guide filters.',
          'Premium'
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
          ? 'Descubre tus géneros, décadas, estudios y autores favoritos, tu ritmo semanal y gráficos mensuales en los Packs o Premium.'
          : 'Discover your top genres, decades, studios, authors, weekly pace, and monthly charts with Packs or Premium.',
        isEs ? 'Packs / Premium' : 'Packs / Premium'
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
                {pace.avg_per_week} <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>/{isEs ? 'sem' : 'wk'}</span>
              </span>
              <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                {pace.streaming_per_week !== null
                  ? `${pace.streaming_per_week} ${isEs ? 'pelis/eps' : 'movies/eps'}/${isEs ? 'sem' : 'wk'}`
                  : pace.reading_pages_per_week !== null
                  ? `${pace.reading_pages_per_week} ${isEs ? 'págs' : 'pages'}/${isEs ? 'sem' : 'wk'}`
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
                  {`${pace.yoy.current_total} vs ${pace.yoy.previous_total}`}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. Top Tastes (DNA) */}
      {dna && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '0.9rem' }}>
          {renderRankedList(isEs ? 'Top géneros' : 'Top genres', dna.top_genres, 'var(--accent-primary)')}
          {dna.top_decades.length > 0 && renderRankedList(
            isEs ? 'Décadas' : 'Decades',
            dna.top_decades.map(d => ({ name: d.decade, count: d.count })),
            '#38bdf8'
          )}
          {renderRankedList(
            owner_tier === 'reading'
              ? (isEs ? 'Top editoriales' : 'Top publishers')
              : (isEs ? 'Top estudios / redes / editoriales' : 'Top studios / networks / publishers'),
            dna.top_studios,
            '#10b981'
          )}
          {renderRankedList(
            owner_tier === 'reading'
              ? (isEs ? 'Top autores' : 'Top authors')
              : (isEs ? 'Top directores y autores' : 'Top directors & authors'),
            dna.top_creators,
            '#f472b6'
          )}
          {dna.top_platforms.length > 0 && renderRankedList(
            isEs ? 'Top plataformas (Juegos)' : 'Top platforms (Games)',
            dna.top_platforms,
            '#8b5cf6'
          )}
        </div>
      )}
    </div>
  );
};
