import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useEffectiveSearchParams } from '../hooks/useEffectiveSearchParams';
import { apiClient } from '../api/client';
import { getProfileTheme } from '../utils/profileThemes';
import { SwipeViewPager } from '../components/SwipeViewPager';
import { GuideMediaTypeBar } from '../components/GuideMediaTypeBar';
import { GuideIcon, CreateGuideIcon } from '../components/CreateGuideIcon';
import { ProModal } from '../components/ProModal';
import { AuthorUsername } from '../components/MentionTag';
import { ConfirmModal } from '../components/ConfirmModal';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import {
  ArrowUpDown,
  Bookmark,
  BookOpen,
  Clock,
  Compass,
  Flame,
  Lock,
  Pencil,
  Plus,
  Star,
  Trash2,
  Users,
} from 'lucide-react';

const validGuideTabs = ['mine', 'discover'] as const;
type GuideHubTab = typeof validGuideTabs[number];

const normalizeGuideTab = (raw: string | null): GuideHubTab | null => {
  if (!raw) return null;
  if (raw === 'seguidas' || raw === 'saved' || raw === 'followed' || raw === 'creadas' || raw === 'mine' || raw === 'created') return 'mine';
  if (raw === 'descubrir' || raw === 'discover' || raw === 'populares' || raw === 'popular' || raw === 'explorar' || raw === 'explore' || raw === 'guides' || raw === 'nuevas' || raw === 'new') return 'discover';
  return null;
};

interface GuideCardProps {
  guide: any;
  language: string;
  isLight: boolean;
  t: (key: string) => string;
  onOpen: (id: number) => void;
  showCreator?: boolean;
  showVisibility?: boolean;
  showOwnerActions?: boolean;
  onEdit?: (guide: any) => void;
  onDelete?: (guide: any) => void;
}

const GuideHubCard: React.FC<GuideCardProps> = React.memo(({
  guide,
  language,
  isLight,
  t,
  onOpen,
  showCreator = true,
  showVisibility = false,
  showOwnerActions = false,
  onEdit,
  onDelete,
}) => {
  const gTheme = guide.accent_color ? getProfileTheme(guide.accent_color, isLight) : null;
  const guideAccent = gTheme ? gTheme.accent : 'var(--color-guide, #2DD4BF)';
  const guideAccentText = gTheme ? ((gTheme.cssVariables as any)['--accent-text'] || '#ffffff') : '#ffffff';
  const guideColorVars: React.CSSProperties = (gTheme
    ? {
        '--guide-accent': gTheme.accent,
        '--title-hover-color': gTheme.accent,
        '--card-hover-glow': gTheme.glow,
        '--accent-primary': gTheme.accent,
      }
    : {
        '--guide-accent': 'var(--color-guide, #2DD4BF)',
        '--title-hover-color': 'var(--color-guide, #2DD4BF)',
        '--accent-primary': 'var(--color-guide, #2DD4BF)',
      }) as unknown as React.CSSProperties;

  const vis = String(guide.visibility || 'public').toLowerCase();
  const visibilityLabel =
    vis === 'draft'
      ? (language === 'es' ? 'Borrador' : 'Draft')
      : vis === 'private'
        ? (language === 'es' ? 'Privada' : 'Private')
        : vis === 'unlisted'
          ? (language === 'es' ? 'No listada' : 'Unlisted')
          : (language === 'es' ? 'Pública' : 'Public');
  const visibilityBg =
    vis === 'draft'
      ? 'rgba(245, 158, 11, 0.92)'
      : vis === 'private'
        ? 'rgba(15, 23, 42, 0.88)'
        : vis === 'unlisted'
          ? 'rgba(100, 116, 139, 0.9)'
          : 'rgba(45, 212, 191, 0.9)';
  const visibilityColor = vis === 'draft' ? '#0f172a' : '#ffffff';

  const itemsCount = guide.items_count ?? (Array.isArray(guide.items) ? guide.items.length : 0);
  const creatorName = guide.creator_username || guide.creator || '';
  const completedCount = guide.user_completed_count ?? 0;
  const effectiveTotal = guide.user_effective_total ?? itemsCount;
  const progressPct = guide.user_progress_percentage != null ? Math.round(guide.user_progress_percentage) : 0;
  const progressBadgeText = `${completedCount}/${effectiveTotal} - ${progressPct}%`;

  return (
    <div
      className="activity-card activity-card-portrait guide-explore-card"
      style={{
        minWidth: 0,
        width: '100%',
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-color)',
        borderRadius: '12px',
        overflow: 'hidden',
        cursor: 'pointer',
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        transition: 'transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease',
        ...guideColorVars,
      }}
      onClick={() => onOpen(guide.id)}
    >
      {/* Title + Rating / Followers */}
      <div
        style={{
          padding: '0.5rem 0.75rem',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '0.5rem',
        }}
      >
        <div
          className="card-item-title"
          style={{
            fontSize: '0.88rem',
            fontWeight: 600,
            lineHeight: 1.3,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            flex: 1,
            minWidth: 0,
            transition: 'color 0.2s ease',
          }}
          title={guide.title}
        >
          {guide.title}
        </div>
        {(guide.average_rating != null || (guide.saves_count || 0) > 0) && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: '2px',
              flexShrink: 0,
              paddingTop: '1px',
            }}
          >
            {(guide.saves_count || 0) > 0 && (
              <span
                title={language === 'es' ? 'Seguidores de la guía' : 'Guide followers'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  color: '#ec4899',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  lineHeight: 1.2,
                  whiteSpace: 'nowrap',
                }}
              >
                <Users size={12} />
                {guide.saves_count >= 1000
                  ? `${(guide.saves_count / 1000).toFixed(guide.saves_count >= 10000 ? 0 : 1)}k`
                  : guide.saves_count}
              </span>
            )}
            {guide.average_rating != null && (
              <span
                title={language === 'es' ? 'Valoración promedio' : 'Average rating'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  color: '#eab308',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  lineHeight: 1.2,
                  whiteSpace: 'nowrap',
                }}
              >
                <Star size={12} fill="#eab308" color="#eab308" />
                {guide.average_rating}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Cover Collage or Banner */}
      <div
        className="card-media-cover"
        style={{
          position: 'relative',
          width: '100%',
          height: '140px',
          background: 'linear-gradient(135deg, rgba(255,255,255,0.05), rgba(0,0,0,0.4))',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {guide.banner_url ? (
          <img
            src={guide.banner_url}
            alt={guide.title}
            style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: guide.banner_position || '50% 50%' }}
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        ) : guide.covers && guide.covers.length > 0 ? (
          <div
            className="guide-cover-collage"
            style={{
              display: 'grid',
              gridTemplateColumns: guide.covers.length >= 2 ? '1fr 1fr' : '1fr',
              gridTemplateRows: guide.covers.length >= 3 ? '1fr 1fr' : '1fr',
              width: '100%',
              height: '100%',
              gap: '2px',
              background: '#000',
            }}
          >
            {guide.covers.slice(0, 4).map((img: string, cIdx: number) => (
              <img
                key={cIdx}
                src={img}
                alt=""
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
            ))}
          </div>
        ) : (
          <div className="guide-cover-fallback" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
            <BookOpen size={28} color={guideAccent} />
          </div>
        )}

        {showVisibility && (
          <span
            className="guide-visibility-badge home-desktop-only"
            style={{
              position: 'absolute',
              top: '6px',
              left: '6px',
              fontSize: '0.7rem',
              padding: '0.15rem 0.45rem',
              borderRadius: '4px',
              background: visibilityBg,
              color: visibilityColor,
              fontWeight: 700,
              backdropFilter: 'blur(4px)',
              zIndex: 2,
            }}
          >
            {visibilityLabel}
          </span>
        )}

        <span
          className="guide-progress-badge-desktop"
          title={
            language === 'es'
              ? `Tu progreso: ${progressBadgeText}`
              : `Your progress: ${progressBadgeText}`
          }
          style={{
            position: 'absolute',
            bottom: '6px',
            right: '6px',
            fontSize: '0.72rem',
            fontWeight: 700,
            padding: '2px 7px',
            borderRadius: '6px',
            background:
              progressPct >= 100
                ? guideAccent
                : 'rgba(15, 23, 42, 0.84)',
            color:
              progressPct >= 100
                ? guideAccentText
                : '#ffffff',
            border: `1px solid ${guideAccent}`,
            backdropFilter: 'blur(4px)',
            zIndex: 2,
            whiteSpace: 'nowrap',
          }}
        >
          {progressBadgeText}
        </span>
      </div>

      <GuideMediaTypeBar mediaTypeCounts={guide.media_type_counts} language={language} />

      {/* Body Content */}
      <div
        className="card-body-content"
        style={{
          padding: '0.75rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.3rem',
          flex: 1,
          minHeight: '2.5rem',
          justifyContent: 'center',
        }}
      >
        {showCreator && creatorName && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <div
              style={{
                width: '16px',
                height: '16px',
                borderRadius: '50%',
                background: guideAccent,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '0.62rem',
                fontWeight: 700,
                color: guideAccentText,
                overflow: 'hidden',
                flexShrink: 0,
              }}
            >
              {guide.creator_photo_url ? (
                <img src={guide.creator_photo_url} alt={guide.creator_username || ''} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                creatorName.charAt(0).toUpperCase() || 'P'
              )}
            </div>
            <span
              style={{
                fontSize: '0.75rem',
                color: 'var(--text-secondary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              <AuthorUsername username={creatorName} style={{ fontSize: '0.75rem', fontWeight: 600 }} />
            </span>
          </div>
        )}

        <div
          className="guide-mobile-badges-row"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', minWidth: 0, flexWrap: 'wrap' }}>
            {showVisibility && (
              <span
                className="home-mobile-only"
                style={{
                  fontSize: '0.66rem',
                  padding: '0.1rem 0.4rem',
                  borderRadius: '4px',
                  background: visibilityBg,
                  color: visibilityColor,
                  fontWeight: 700,
                  lineHeight: 1.2,
                  whiteSpace: 'nowrap',
                }}
              >
                {visibilityLabel}
              </span>
            )}
            <span
              className="guide-progress-badge-mobile"
              title={
                language === 'es'
                  ? `Tu progreso: ${progressBadgeText}`
                  : `Your progress: ${progressBadgeText}`
              }
              style={{
                fontSize: '0.68rem',
                fontWeight: 700,
                padding: '0.1rem 0.45rem',
                borderRadius: '5px',
                background:
                  progressPct >= 100
                    ? guideAccent
                    : 'rgba(15, 23, 42, 0.84)',
                color:
                  progressPct >= 100
                    ? guideAccentText
                    : '#ffffff',
                border: `1px solid ${guideAccent}`,
                lineHeight: 1.25,
                whiteSpace: 'nowrap',
              }}
            >
              {progressBadgeText}
            </span>
          </div>
        </div>
      </div>

      {showOwnerActions && (
        <div
          className="guide-owner-actions-bar"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onEdit?.(guide)}
            className="guide-owner-action-btn is-edit"
            style={{
              color: guide.can_edit === false ? '#f59e0b' : 'var(--text-secondary)',
            }}
            title={language === 'es' ? 'Editar' : 'Edit'}
          >
            {guide.can_edit === false ? <Lock size={14} /> : <Pencil size={14} />}
            <span className="home-desktop-only">{language === 'es' ? 'Editar' : 'Edit'}</span>
          </button>
          <button
            type="button"
            onClick={() => onDelete?.(guide)}
            className="guide-owner-action-btn is-delete"
            style={{
              color: '#ef4444',
            }}
            title={language === 'es' ? 'Eliminar' : 'Delete'}
          >
            <Trash2 size={14} />
            <span className="home-desktop-only">{language === 'es' ? 'Eliminar' : 'Delete'}</span>
          </button>
        </div>
      )}
    </div>
  );
});

export const Guides: React.FC = () => {
  const { t, language } = useTranslation();
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';

  const guidesJsonLd = useMemo(() => ({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: language === 'es' ? 'Guías • Pathd' : 'Guides • Pathd',
        url: 'https://pathd.net/guides',
        inLanguage: language === 'es' ? 'es' : 'en',
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Pathd', item: 'https://pathd.net/' },
          { '@type': 'ListItem', position: 2, name: language === 'es' ? 'Guías' : 'Guides', item: 'https://pathd.net/guides' },
        ],
      },
    ],
  }), [language]);

  useDocumentMeta({
    title: language === 'es' ? 'Guías • Pathd' : 'Guides • Pathd',
    description: language === 'es'
      ? 'Explora y crea guías cronológicas y temáticas combinando películas, series, anime, libros, cómics, manga y videojuegos.'
      : 'Explore and create chronological and thematic guides combining movies, TV shows, anime, books, comics, manga, and video games.',
    canonical: 'https://pathd.net/guides',
    lang: language,
    jsonLd: guidesJsonLd,
  });
  const navigate = useNavigate();
  const { effectiveSearchParams, searchParams, setSearchParams } = useEffectiveSearchParams('/guides');

  const rawUrlTab = effectiveSearchParams?.get('tab') || null;
  const urlTab = normalizeGuideTab(rawUrlTab);
  const [activeTab, setActiveTab] = useState<GuideHubTab>(urlTab || 'mine');
  const [myGuidesFilter, setMyGuidesFilter] = useState<'all' | 'created' | 'saved'>('all');
  const [discoverSort, setDiscoverSort] = useState<'popular' | 'new'>(
    rawUrlTab === 'new' || rawUrlTab === 'nuevas' ? 'new' : 'popular'
  );
  const [popularPeriod, setPopularPeriod] = useState<'all' | '30d' | '7d'>('all');
  const popularPeriodRef = useRef<'all' | '30d' | '7d'>('all');
  const exploreCacheByPeriodRef = useRef<Partial<Record<'all' | '30d' | '7d', any>>>({});
  const userManuallyPickedTabRef = useRef<boolean>(Boolean(urlTab));
  const autoFallbackAppliedRef = useRef<boolean>(false);

  const [savedGuides, setSavedGuides] = useState<any[]>(() => {
    try {
      const cached = sessionStorage.getItem('pathd_me_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed?.saved_lists)) return parsed.saved_lists;
      }
    } catch (_) {}
    return [];
  });

  const [createdGuides, setCreatedGuides] = useState<any[]>(() => {
    try {
      const cached = sessionStorage.getItem('pathd_me_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed?.created_lists)) return parsed.created_lists;
      }
    } catch (_) {}
    return [];
  });

  const [loadingUserGuides, setLoadingUserGuides] = useState<boolean>(() => {
    return !sessionStorage.getItem('pathd_me_cache');
  });

  const [exploreGuidesData, setExploreGuidesData] = useState<any>(() => {
    try {
      const cached = sessionStorage.getItem('pathd_guides_explore_cache');
      if (cached) return JSON.parse(cached);
    } catch (_) {}
    return null;
  });
  const [loadingExploreGuides, setLoadingExploreGuides] = useState<boolean>(!exploreGuidesData);

  // Modals
  const [showProModal, setShowProModal] = useState(false);
  const [guideToDelete, setGuideToDelete] = useState<any | null>(null);
  const [deletingGuide, setDeletingGuide] = useState(false);

  // Sync URL ?tab=...
  useEffect(() => {
    if (!effectiveSearchParams) return;
    const nextUrlTab = normalizeGuideTab(effectiveSearchParams.get('tab'));
    if (nextUrlTab) {
      userManuallyPickedTabRef.current = true;
      setActiveTab(nextUrlTab);
    }
  }, [effectiveSearchParams]);

  const fetchUserGuides = useCallback(async () => {
    try {
      const res = await apiClient.get('/users/me');
      const nextSaved = Array.isArray(res.data?.saved_lists) ? res.data.saved_lists : [];
      const nextCreated = Array.isArray(res.data?.created_lists) ? res.data.created_lists : [];
      setSavedGuides(nextSaved);
      setCreatedGuides(nextCreated);
      try {
        sessionStorage.setItem('pathd_me_cache', JSON.stringify(res.data));
      } catch (_) {}

      // Default to 'mine', falling back to 'discover' if the user has no created or saved guides yet
      if (!userManuallyPickedTabRef.current && !autoFallbackAppliedRef.current) {
        autoFallbackAppliedRef.current = true;
        if (nextSaved.length === 0 && nextCreated.length === 0) {
          setActiveTab('discover');
        }
      }
    } catch (err) {
      console.error('Failed to load user guides', err);
    } finally {
      setLoadingUserGuides(false);
    }
  }, []);

  const fetchExploreGuides = useCallback(async (period: 'all' | '30d' | '7d' = popularPeriodRef.current) => {
    try {
      const url = period === 'all' ? '/lists/explore' : `/lists/explore?period=${period}`;
      const res = await apiClient.get(url);
      exploreCacheByPeriodRef.current[period] = res.data;
      if (popularPeriodRef.current === period) {
        setExploreGuidesData(res.data);
      }
      if (period === 'all') {
        try {
          sessionStorage.setItem('pathd_guides_explore_cache', JSON.stringify(res.data));
        } catch (_) {}
      }
    } catch (err) {
      console.error('Failed to load explore guides', err);
    } finally {
      if (popularPeriodRef.current === period) {
        setLoadingExploreGuides(false);
      }
    }
  }, []);

  const handlePopularPeriodChange = (nextPeriod: 'all' | '30d' | '7d') => {
    if (popularPeriodRef.current === nextPeriod) return;
    popularPeriodRef.current = nextPeriod;
    setPopularPeriod(nextPeriod);
    const cached = exploreCacheByPeriodRef.current[nextPeriod];
    if (cached) {
      setExploreGuidesData(cached);
      setLoadingExploreGuides(false);
    } else {
      setLoadingExploreGuides(true);
    }
    fetchExploreGuides(nextPeriod);
  };

  const lastFetchRef = useRef<number>(Date.now());

  useEffect(() => {
    fetchUserGuides();
    fetchExploreGuides();
    lastFetchRef.current = Date.now();

    const handleRefresh = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchRef.current > 15000) {
        fetchUserGuides();
        lastFetchRef.current = Date.now();
      }
    };

    const handleGuidesUpdated = () => {
      fetchUserGuides();
      fetchExploreGuides();
      lastFetchRef.current = Date.now();
    };

    document.addEventListener('visibilitychange', handleRefresh);
    window.addEventListener('focus', handleRefresh);
    window.addEventListener('guides-updated', handleGuidesUpdated);
    return () => {
      document.removeEventListener('visibilitychange', handleRefresh);
      window.removeEventListener('focus', handleRefresh);
      window.removeEventListener('guides-updated', handleGuidesUpdated);
    };
  }, [fetchUserGuides, fetchExploreGuides]);

  // Refresh user guides whenever navigating back to /guides (keeps keep-alive view fresh)
  useEffect(() => {
    if (location.pathname === '/guides' && Date.now() - lastFetchRef.current > 2000) {
      fetchUserGuides();
      lastFetchRef.current = Date.now();
    }
  }, [location.pathname, fetchUserGuides]);

  const prevLangRef = useRef(language);
  useEffect(() => {
    if (prevLangRef.current === language) return;
    prevLangRef.current = language;
    exploreCacheByPeriodRef.current = {};
    try {
      sessionStorage.removeItem('pathd_me_cache');
      sessionStorage.removeItem('pathd_guides_explore_cache');
    } catch {}
    fetchUserGuides();
    fetchExploreGuides(popularPeriodRef.current);
  }, [language, fetchUserGuides, fetchExploreGuides]);

  const createdGuideIdSet = useMemo(() => new Set(createdGuides.map((g) => g.id)), [createdGuides]);
  const savedOnlyGuides = useMemo(
    () => savedGuides.filter((g) => !createdGuideIdSet.has(g.id)),
    [savedGuides, createdGuideIdSet]
  );
  const allMyGuides = useMemo(
    () => [...createdGuides, ...savedOnlyGuides],
    [createdGuides, savedOnlyGuides]
  );
  const displayedMyGuides = useMemo(() => {
    if (myGuidesFilter === 'created') return createdGuides;
    if (myGuidesFilter === 'saved') return savedOnlyGuides;
    return allMyGuides;
  }, [myGuidesFilter, createdGuides, savedOnlyGuides, allMyGuides]);

  // Tab indicator & SwipeViewPager (0: mine, 1: discover)
  const currentStep = activeTab === 'discover' ? 1 : 0;

  const subtabsContainerRef = useRef<HTMLDivElement>(null);
  const subtabItemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const desktopIndicatorRef = useRef<HTMLDivElement | null>(null);

  const getTabColor = () => 'var(--accent-primary)';

  const moveDesktopIndicator = useCallback((targetIdx: number, instant = false) => {
    const indicator = desktopIndicatorRef.current;
    const el = subtabItemRefs.current[targetIdx];
    if (!indicator || !el) return;
    if (instant) {
      indicator.style.transition = 'none';
    }
    indicator.style.transform = `translate3d(${el.offsetLeft}px, 0, 0)`;
    indicator.style.width = `${el.offsetWidth}px`;
    indicator.style.background = getTabColor();
    indicator.style.opacity = '1';
    if (instant) {
      void indicator.offsetWidth;
      indicator.style.transition = 'transform 0.16s cubic-bezier(0.2, 0, 0, 1), width 0.16s cubic-bezier(0.2, 0, 0, 1), background-color 0.16s ease, opacity 0.12s ease';
    }
  }, []);

  useEffect(() => {
    moveDesktopIndicator(currentStep, false);
    const handleResize = () => moveDesktopIndicator(currentStep, true);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [currentStep, language, allMyGuides.length, moveDesktopIndicator]);

  const handleScrollProgress = useCallback((progress: number) => {
    const clamped = Math.min(1, Math.max(0, progress));
    if (subtabsContainerRef.current) {
      subtabsContainerRef.current.style.setProperty('--tab-progress', clamped.toFixed(4));
      subtabsContainerRef.current.style.setProperty('--explore-indicator-color', 'var(--accent-primary)');
    }
    subtabItemRefs.current.forEach((el, i) => {
      if (!el) return;
      const dist = Math.abs(clamped - i);
      const act = Math.max(0, Math.min(1, 1 - dist));
      el.style.setProperty('--tab-act', act.toFixed(4));
    });
  }, []);

  useEffect(() => {
    handleScrollProgress(currentStep);
  }, [currentStep, handleScrollProgress]);

  const goToStep = (step: number) => {
    const targetTab: GuideHubTab = step === 1 ? 'discover' : 'mine';
    userManuallyPickedTabRef.current = true;
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    setActiveTab(targetTab);
    if (subtabsContainerRef.current) {
      subtabsContainerRef.current.style.setProperty('--tab-progress', String(step));
      subtabsContainerRef.current.style.setProperty('--explore-indicator-color', getTabColor());
    }
    subtabItemRefs.current.forEach((el, i) => {
      if (!el) return;
      el.style.setProperty('--tab-act', i === step ? '1' : '0');
    });

    const newParams = new URLSearchParams(effectiveSearchParams || searchParams);
    if (targetTab === 'mine') {
      newParams.delete('tab');
    } else {
      newParams.set('tab', targetTab);
    }
    setSearchParams(newParams);
  };

  const handleOpenGuide = useCallback((id: number) => {
    navigate(`/guide/${id}`);
  }, [navigate]);

  const handleEditGuide = useCallback((guide: any) => {
    if (guide.can_edit !== false) {
      navigate(`/create?edit=${guide.id}`);
    } else {
      setShowProModal(true);
    }
  }, [navigate]);

  const confirmDeleteGuide = async () => {
    if (!guideToDelete) return;
    setDeletingGuide(true);
    try {
      await apiClient.delete(`/lists/${guideToDelete.id}`);
      setCreatedGuides(prev => prev.filter(g => g.id !== guideToDelete.id));
      setSavedGuides(prev => prev.filter(g => g.id !== guideToDelete.id));
      setGuideToDelete(null);
      window.dispatchEvent(new Event('guides-updated'));
    } catch (err) {
      console.error('Failed to delete guide', err);
    } finally {
      setDeletingGuide(false);
    }
  };

  const popularGuides: any[] = exploreGuidesData?.populares || [];
  const newGuides: any[] = exploreGuidesData?.nuevas || [];

  const gridStyle: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(235px, 1fr))',
    gap: '1rem',
  };

  const renderGuidesSkeleton = () => (
    <div style={gridStyle} aria-busy="true" aria-label={language === 'es' ? 'Cargando guías' : 'Loading guides'}>
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="guide-skeleton-card">
          <div className="pathd-skeleton" style={{ width: '100%', height: '132px', borderRadius: '10px' }} />
          <div className="pathd-skeleton" style={{ width: '76%', height: '16px' }} />
          <div className="pathd-skeleton" style={{ width: '52%', height: '12px' }} />
          <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.2rem' }}>
            <div className="pathd-skeleton" style={{ width: '58px', height: '20px', borderRadius: '999px' }} />
            <div className="pathd-skeleton" style={{ width: '48px', height: '20px', borderRadius: '999px' }} />
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="guides-page-container" style={{ maxWidth: '1200px', margin: '0 auto', width: '100%', minWidth: 0, display: 'flex', flexDirection: 'column', flex: '1 0 auto', paddingBottom: '5.5rem' }}>
      {/* Subtabs Bar */}
      <div
        ref={subtabsContainerRef}
        className="explore-subtabs-container"
        onMouseLeave={() => moveDesktopIndicator(currentStep)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '1.75rem',
          borderBottom: '1px solid var(--border-color)',
          paddingBottom: '0.75rem',
          position: 'relative',
          '--tab-progress': String(currentStep),
          '--explore-tab-count': '2',
          '--explore-indicator-color': 'var(--accent-primary)',
        } as React.CSSProperties}
      >
        <button
          type="button"
          ref={(el) => { subtabItemRefs.current[0] = el; }}
          className={`explore-subtab-item ${activeTab === 'mine' ? 'active' : ''}`}
          onClick={() => goToStep(0)}
          onMouseEnter={() => moveDesktopIndicator(0)}
          style={{
            fontSize: '1.02rem',
            fontWeight: activeTab === 'mine' ? 600 : 500,
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            padding: '0.25rem 0',
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem',
            '--tab-color': 'var(--accent-primary)',
            '--tab-act': activeTab === 'mine' ? '1' : '0',
          } as React.CSSProperties}
        >
          <span className="explore-subtab-icon">
            <GuideIcon size={17} />
          </span>
          <span className="explore-subtab-label">
            {language === 'es' ? 'Mis guías' : 'My Guides'}
            {allMyGuides.length > 0 ? ` (${allMyGuides.length})` : ''}
          </span>
        </button>

        <button
          type="button"
          ref={(el) => { subtabItemRefs.current[1] = el; }}
          className={`explore-subtab-item ${activeTab === 'discover' ? 'active' : ''}`}
          onClick={() => goToStep(1)}
          onMouseEnter={() => moveDesktopIndicator(1)}
          style={{
            fontSize: '1.02rem',
            fontWeight: activeTab === 'discover' ? 600 : 500,
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            padding: '0.25rem 0',
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem',
            '--tab-color': 'var(--accent-primary)',
            '--tab-act': activeTab === 'discover' ? '1' : '0',
          } as React.CSSProperties}
        >
          <span className="explore-subtab-icon">
            <Compass size={17} />
          </span>
          <span className="explore-subtab-label">
            {language === 'es' ? 'Descubrir' : 'Discover'}
          </span>
        </button>

        {/* Desktop sliding indicator */}
        <div
          ref={desktopIndicatorRef}
          className="explore-subtab-indicator home-desktop-only"
          style={{
            position: 'absolute',
            bottom: '-1px',
            left: 0,
            width: 0,
            height: '2px',
            background: 'var(--accent-primary)',
            opacity: 0,
            transition: 'transform 0.16s cubic-bezier(0.2, 0, 0, 1), width 0.16s cubic-bezier(0.2, 0, 0, 1), background-color 0.16s ease, opacity 0.12s ease',
            pointerEvents: 'none',
            willChange: 'transform, width',
          }}
        />

        {/* Mobile sliding indicator */}
        <div className="explore-subtabs-sliding-indicator home-mobile-only" />
      </div>

      {/* Swipeable Tab Content */}
      <SwipeViewPager
        currentIndex={currentStep}
        totalSlides={3}
        onSlideChange={goToStep}
        onScrollProgress={handleScrollProgress}
        className="guides-swipe-pager"
      >
        {/* Slide 0: Mis guías (Creadas + Guardadas) */}
        <div className="guides-slide-inner" style={{ width: '100%', flex: 1 }}>
          {loadingUserGuides ? renderGuidesSkeleton() : allMyGuides.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                color: 'var(--text-secondary)',
                padding: '3rem 1.5rem',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                borderRadius: '14px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.85rem',
              }}
            >
              <GuideIcon size={38} style={{ opacity: 0.45, color: 'var(--accent-primary)' }} />
              <div style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {language === 'es' ? 'Todavía no tienes guías aquí' : "You don't have any guides yet"}
              </div>
              <p style={{ margin: 0, maxWidth: '420px', fontSize: '0.9rem' }}>
                {language === 'es'
                  ? 'Crea tus propios órdenes cronológicos o guarda guías de la comunidad para llevar el seguimiento paso a paso.'
                  : 'Create your own watch/reading orders or save community guides to track them step by step.'}
              </p>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.6rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => navigate('/create')}
                  style={{
                    padding: '0.55rem 1.1rem',
                    borderRadius: '10px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                  }}
                >
                  <CreateGuideIcon size={17} idSuffix="guides-empty-cta" />
                  <span>{language === 'es' ? 'Crear guía' : 'Create guide'}</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => goToStep(1)}
                  style={{
                    padding: '0.55rem 1.1rem',
                    borderRadius: '10px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                  }}
                >
                  <Compass size={16} />
                  <span>{language === 'es' ? 'Descubrir guías' : 'Discover guides'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Filter pills: All / Created / Saved */}
              <div className="guides-my-filter-bar" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                {([
                  { id: 'all' as const, label: language === 'es' ? 'Todas' : 'All', count: allMyGuides.length },
                  { id: 'created' as const, label: language === 'es' ? 'Creadas' : 'Created', count: createdGuides.length },
                  { id: 'saved' as const, label: language === 'es' ? 'Guardadas' : 'Saved', count: savedOnlyGuides.length },
                ]).map((f) => {
                  const active = myGuidesFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      className={`guides-my-filter-btn ${active ? 'active' : ''}`}
                      onClick={() => setMyGuidesFilter(f.id)}
                      style={{
                        padding: '0.28rem 0.78rem',
                        borderRadius: '999px',
                        fontSize: '0.8rem',
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                        border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                        background: active ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'var(--bg-secondary)',
                        color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {f.label} ({f.count})
                    </button>
                  );
                })}
              </div>

              {displayedMyGuides.length === 0 ? (
                <div
                  style={{
                    textAlign: 'center',
                    color: 'var(--text-secondary)',
                    padding: '2.5rem 1.5rem',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '0.75rem',
                  }}
                >
                  {myGuidesFilter === 'created' ? (
                    <>
                      <GuideIcon size={34} style={{ opacity: 0.45, color: 'var(--accent-primary)' }} />
                      <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {language === 'es' ? 'Todavía no creaste ninguna guía' : "You haven't created any guides yet"}
                      </div>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => navigate('/create')}
                        style={{
                          padding: '0.5rem 1rem',
                          borderRadius: '10px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.45rem',
                        }}
                      >
                        <CreateGuideIcon size={16} idSuffix="guides-empty-created-cta" />
                        <span>{language === 'es' ? 'Crear mi primera guía' : 'Create my first guide'}</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <Bookmark size={34} style={{ opacity: 0.45, color: 'var(--color-guide, #2DD4BF)' }} />
                      <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {language === 'es' ? 'No tienes guías guardadas de otros usuarios' : "You haven't saved guides from other users yet"}
                      </div>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => goToStep(1)}
                        style={{
                          padding: '0.5rem 1rem',
                          borderRadius: '10px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.45rem',
                        }}
                      >
                        <Compass size={15} />
                        <span>{language === 'es' ? 'Descubrir guías' : 'Discover guides'}</span>
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div style={gridStyle}>
                  {displayedMyGuides.map((guide) => {
                    const isOwned = createdGuideIdSet.has(guide.id);
                    return (
                      <GuideHubCard
                        key={guide.id}
                        guide={guide}
                        language={language}
                        isLight={isLight}
                        t={t}
                        onOpen={handleOpenGuide}
                        showCreator={!isOwned}
                        showVisibility
                        showOwnerActions={isOwned}
                        onEdit={isOwned ? handleEditGuide : undefined}
                        onDelete={isOwned ? setGuideToDelete : undefined}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Slide 1: Descubrir */}
        <div className="guides-slide-inner" style={{ width: '100%', flex: 1 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {/* Period filter (left) & Sort bar (right) — matches Social layout */}
            <div
              className="guides-discover-controls"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '0.6rem',
              }}
            >
              {discoverSort === 'popular' ? (
                <div className="guides-period-filters" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                  {([
                    { id: 'all' as const, label: language === 'es' ? 'Siempre' : 'All time' },
                    { id: '30d' as const, label: language === 'es' ? '30 días' : '30 days' },
                    { id: '7d' as const, label: language === 'es' ? '7 días' : '7 days' },
                  ]).map((p) => {
                    const active = popularPeriod === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        className={`guides-period-btn ${active ? 'active' : ''}`}
                        onClick={() => handlePopularPeriodChange(p.id)}
                        style={{
                          padding: '0.24rem 0.68rem',
                          borderRadius: '999px',
                          fontSize: '0.78rem',
                          fontWeight: active ? 700 : 500,
                          cursor: 'pointer',
                          border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                          background: active ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'var(--bg-secondary)',
                          color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="home-desktop-only" />
              )}

              <div className="guides-discover-sort-desktop home-desktop-only" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', marginLeft: 'auto' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.78rem', color: 'var(--text-muted)', marginRight: '0.1rem' }}>
                  <ArrowUpDown size={12} />
                  {language === 'es' ? 'Ordenar:' : 'Sort:'}
                </span>
                {([
                  { id: 'popular' as const, label: language === 'es' ? 'Populares' : 'Popular' },
                  { id: 'new' as const, label: language === 'es' ? 'Más recientes' : 'Newest' },
                ]).map((opt) => {
                  const active = discoverSort === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDiscoverSort(opt.id)}
                      style={{
                        padding: '0.24rem 0.68rem',
                        borderRadius: '999px',
                        fontSize: '0.78rem',
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                        border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                        background: active ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'var(--bg-secondary)',
                        color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="social-sort-segmented home-mobile-only">
                {([
                  { id: 'popular' as const, label: language === 'es' ? 'Populares' : 'Popular', icon: <Flame size={14} /> },
                  { id: 'new' as const, label: language === 'es' ? 'Más recientes' : 'Newest', icon: <Clock size={14} /> },
                ]).map((opt) => {
                  const active = discoverSort === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`social-sort-seg-btn ${active ? 'active' : ''}`}
                      onClick={() => setDiscoverSort(opt.id)}
                    >
                      {opt.icon}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {(() => {
              const discoverList = discoverSort === 'new' ? newGuides : popularGuides;
              if (loadingExploreGuides) return renderGuidesSkeleton();
              if (discoverList.length === 0) {
                return (
                  <div
                    style={{
                      textAlign: 'center',
                      color: 'var(--text-secondary)',
                      padding: '3rem 1.5rem',
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      borderRadius: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '0.85rem',
                    }}
                  >
                    <Compass size={38} style={{ opacity: 0.5, color: 'var(--color-guide, #2DD4BF)' }} />
                    <div style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {language === 'es' ? 'Aún no hay guías públicas disponibles.' : 'No public guides available yet.'}
                    </div>
                  </div>
                );
              }
              return (
                <div style={gridStyle}>
                  {discoverList.map((guide: any) => (
                    <GuideHubCard
                      key={guide.id}
                      guide={guide}
                      language={language}
                      isLight={isLight}
                      t={t}
                      onOpen={handleOpenGuide}
                      showCreator
                    />
                  ))}
                </div>
              );
            })()}
          </div>
        </div>
      </SwipeViewPager>

      {/* Delete confirmation modal */}
      <ConfirmModal
        isOpen={Boolean(guideToDelete)}
        title={language === 'es' ? 'Eliminar guía' : 'Delete guide'}
        message={
          guideToDelete
            ? (language === 'es'
                ? `¿Seguro que quieres eliminar "${guideToDelete.title}"? Esta acción no se puede deshacer.`
                : `Are you sure you want to delete "${guideToDelete.title}"? This action cannot be undone.`)
            : ''
        }
        confirmText={language === 'es' ? 'Eliminar' : 'Delete'}
        cancelText={language === 'es' ? 'Cancelar' : 'Cancel'}
        type="danger"
        isLoading={deletingGuide}
        onConfirm={confirmDeleteGuide}
        onClose={() => {
          if (!deletingGuide) setGuideToDelete(null);
        }}
      />

      {/* Floating Action Button: Create Guide */}
      <button
        type="button"
        className="guides-create-fab"
        onClick={() => navigate('/create')}
        aria-label={language === 'es' ? 'Crear guía' : 'Create Guide'}
        title={language === 'es' ? 'Crear guía' : 'Create Guide'}
      >
        <Plus size={26} strokeWidth={2.5} />
      </button>

      {showProModal && <ProModal onClose={() => setShowProModal(false)} />}
    </div>
  );
};

export default Guides;
