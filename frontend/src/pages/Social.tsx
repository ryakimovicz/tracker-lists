import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Users, Compass, Star, User, RefreshCw, ArrowUpDown, Flame, Clock } from 'lucide-react';
import { apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { SocialActivityCard } from '../components/SocialActivityCard';
import type { ActivityCardData } from '../components/SocialActivityCard';
import { ItemDetailsModal } from '../components/ItemDetailsModal';
import { PathdLoader } from '../components/PathdLoader';
import { SwipeViewPager } from '../components/SwipeViewPager';
import { Link, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { useEffectiveSearchParams } from '../hooks/useEffectiveSearchParams';
import { useDocumentMeta } from '../hooks/useDocumentMeta';

type SocialTab = 'following' | 'discover' | 'reviews' | 'me';

const DISCOVER_SEEN_KEY = 'pathd_social_seen_discover_v1';
const DISCOVER_SEEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DISCOVER_SEEN_MAX = 150;

const getSeenDiscoverIds = (): number[] => {
  try {
    const raw = localStorage.getItem(DISCOVER_SEEN_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    const valid = parsed.filter(
      (entry: any) => entry && typeof entry.id === 'number' && typeof entry.ts === 'number' && now - entry.ts <= DISCOVER_SEEN_TTL_MS
    );
    return valid.slice(-DISCOVER_SEEN_MAX).map((e: any) => e.id);
  } catch (_) {
    return [];
  }
};

const markDiscoverItemsSeen = (items: ActivityCardData[]) => {
  if (!items || items.length === 0) return;
  try {
    const now = Date.now();
    const raw = localStorage.getItem(DISCOVER_SEEN_KEY);
    const existing: Array<{ id: number; ts: number }> = raw ? JSON.parse(raw) : [];
    const map = new Map<number, number>();
    if (Array.isArray(existing)) {
      for (const e of existing) {
        if (e && typeof e.id === 'number' && typeof e.ts === 'number' && now - e.ts <= DISCOVER_SEEN_TTL_MS) {
          map.set(e.id, e.ts);
        }
      }
    }
    for (const item of items) {
      if (typeof item.id === 'number') {
        map.set(item.id, now);
      }
      if (Array.isArray(item.merged_ids)) {
        for (const mid of item.merged_ids) {
          if (typeof mid === 'number') map.set(mid, now);
        }
      }
    }
    const merged = Array.from(map.entries())
      .map(([id, ts]) => ({ id, ts }))
      .sort((a, b) => a.ts - b.ts)
      .slice(-DISCOVER_SEEN_MAX);
    localStorage.setItem(DISCOVER_SEEN_KEY, JSON.stringify(merged));
  } catch (_) {}
};

const getCachedFeed = (tab: SocialTab): ActivityCardData[] => {
  try {
    const raw = sessionStorage.getItem(`pathd_social_feed_${tab}`) || localStorage.getItem(`pathd_social_feed_${tab}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (_) {}
  return [];
};

export const Social: React.FC = () => {
  const { user } = useAuth();
  const { language } = useTranslation();
  const isEs = language === 'es';

  useDocumentMeta({
    title: isEs ? 'Social • Pathd' : 'Social • Pathd',
    description: isEs
      ? 'Actividad reciente, reseñas y recomendaciones de la comunidad de Pathd.'
      : 'Recent activity, reviews, and recommendations from the Pathd community.',
    canonical: 'https://pathd.net/social',
    lang: language,
  });
  const navigate = useNavigate();
  const location = useLocation();
  const { effectiveSearchParams, searchParams, setSearchParams } = useEffectiveSearchParams('/social');

  const validTabs: SocialTab[] = ['following', 'discover', 'reviews', 'me'];
  const tabParam = effectiveSearchParams?.get('tab');
  const activeTab: SocialTab = (tabParam && validTabs.includes(tabParam as SocialTab))
    ? (tabParam as SocialTab)
    : 'following';

  const [activeSocialTab, setActiveSocialTab] = useState<SocialTab>(activeTab);
  const desktopTabIndicatorRef = useRef<HTMLDivElement | null>(null);

  const moveDesktopTabIndicator = useCallback((targetIdx: number, instant = false) => {
    const indicator = desktopTabIndicatorRef.current;
    const el = tabItemRefs.current[targetIdx];
    if (!indicator || !el) return;
    if (instant) {
      indicator.style.transition = 'none';
    }
    indicator.style.transform = `translate3d(${el.offsetLeft}px, 0, 0)`;
    indicator.style.width = `${el.offsetWidth}px`;
    indicator.style.opacity = '1';
    if (instant) {
      void indicator.offsetWidth;
      indicator.style.transition = 'transform 0.16s cubic-bezier(0.2, 0, 0, 1), width 0.16s cubic-bezier(0.2, 0, 0, 1), opacity 0.12s ease';
    }
  }, []);

  useEffect(() => {
    const activeIdx = validTabs.indexOf(activeSocialTab);
    const idx = activeIdx >= 0 ? activeIdx : 0;
    moveDesktopTabIndicator(idx, false);
    const handleResize = () => moveDesktopTabIndicator(idx, true);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [activeSocialTab, language, moveDesktopTabIndicator]);

  useEffect(() => {
    if (!effectiveSearchParams) return;
    setActiveSocialTab(activeTab);
  }, [activeTab, effectiveSearchParams]);

  // Fast in-memory cache to allow 0ms instantaneous tab switching
  const feedCacheRef = useRef<Partial<Record<SocialTab, ActivityCardData[]>>>({
    following: getCachedFeed('following'),
    discover: getCachedFeed('discover'),
    reviews: getCachedFeed('reviews'),
    me: getCachedFeed('me'),
  });

  const activeTabRef = useRef<SocialTab>(activeSocialTab);
  activeTabRef.current = activeSocialTab;

  const abortControllerRef = useRef<AbortController | null>(null);

  const [tabFeeds, setTabFeeds] = useState<Record<SocialTab, ActivityCardData[]>>(() => ({
    following: feedCacheRef.current.following || [],
    discover: feedCacheRef.current.discover || [],
    reviews: feedCacheRef.current.reviews || [],
    me: feedCacheRef.current.me || [],
  }));
  const [tabLoading, setTabLoading] = useState<Record<SocialTab, boolean>>(() => ({
    following: (feedCacheRef.current.following || []).length === 0,
    discover: (feedCacheRef.current.discover || []).length === 0,
    reviews: (feedCacheRef.current.reviews || []).length === 0,
    me: (feedCacheRef.current.me || []).length === 0,
  }));
  const [tabHasMore, setTabHasMore] = useState<Record<SocialTab, boolean>>({
    following: true,
    discover: true,
    reviews: true,
    me: true,
  });
  const [tabLoadingMore, setTabLoadingMore] = useState<Record<SocialTab, boolean>>({
    following: false,
    discover: false,
    reviews: false,
    me: false,
  });
  const [gridCols, setGridCols] = useState<number>(3);
  const gridContainerRefs = useRef<Partial<Record<SocialTab, HTMLDivElement | null>>>({});
  const tabRawItemsRef = useRef<Record<SocialTab, ActivityCardData[]>>({
    following: [],
    discover: [],
    reviews: [],
    me: [],
  });
  const tabLoadingMoreRef = useRef<Record<SocialTab, boolean>>({
    following: false,
    discover: false,
    reviews: false,
    me: false,
  });

  // Keep feed lists and session cache in sync when likes or comments change from cards or PostRouteModal
  useEffect(() => {
    const handleActivityUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{
        activityId: number;
        likes_count?: number;
        is_liked_by_me?: boolean;
        comments_count?: number;
      }>).detail;
      if (!detail || typeof detail.activityId !== 'number') return;

      const patchList = (list: ActivityCardData[]): { changed: boolean; next: ActivityCardData[] } => {
        let changed = false;
        const next = list.map((item) => {
          if (item.id !== detail.activityId) return item;
          changed = true;
          return {
            ...item,
            ...(typeof detail.likes_count === 'number' ? { likes_count: detail.likes_count } : {}),
            ...(typeof detail.is_liked_by_me === 'boolean' ? { is_liked_by_me: detail.is_liked_by_me } : {}),
            ...(typeof detail.comments_count === 'number' ? { comments_count: detail.comments_count } : {}),
          };
        });
        return { changed, next };
      };

      const tabs: SocialTab[] = ['following', 'discover', 'reviews', 'me'];
      tabs.forEach((tab) => {
        const raw = tabRawItemsRef.current[tab];
        if (raw && raw.length > 0) {
          const res = patchList(raw);
          if (res.changed) tabRawItemsRef.current[tab] = res.next;
        }
        const cached = feedCacheRef.current[tab];
        if (cached && cached.length > 0) {
          const res = patchList(cached);
          if (res.changed) {
            feedCacheRef.current[tab] = res.next;
            try {
              sessionStorage.setItem(`pathd_social_feed_${tab}`, JSON.stringify(res.next.slice(0, 40)));
            } catch (_) {}
          }
        }
      });

      setTabFeeds((prev) => {
        let anyChanged = false;
        const nextState = { ...prev };
        tabs.forEach((tab) => {
          const res = patchList(prev[tab]);
          if (res.changed) {
            anyChanged = true;
            nextState[tab] = res.next;
          }
        });
        return anyChanged ? nextState : prev;
      });
    };

    window.addEventListener('social-activity-updated', handleActivityUpdated);
    return () => window.removeEventListener('social-activity-updated', handleActivityUpdated);
  }, []);
  const tabHasMoreRef = useRef<Record<SocialTab, boolean>>({
    following: true,
    discover: true,
    reviews: true,
    me: true,
  });
  const PAGE_LIMITS: Record<SocialTab, number> = {
    following: 20,
    discover: 25,
    reviews: 20,
    me: 30,
  };
  const getEndpointForTab = (tab: SocialTab) => {
    if (tab === 'discover') return '/social/feed/discover';
    if (tab === 'reviews') return '/social/feed/reviews';
    if (tab === 'me') return '/social/feed/me';
    return '/social/feed/following';
  };

  // Dynamically measure actual CSS grid column count for any screen width / zoom / sidebar state
  useEffect(() => {
    const measureCols = () => {
      const el = gridContainerRefs.current[activeSocialTab]
        || gridContainerRefs.current.following
        || gridContainerRefs.current.discover
        || gridContainerRefs.current.reviews
        || gridContainerRefs.current.me;
      if (!el) return;
      const tpl = window.getComputedStyle(el).gridTemplateColumns;
      if (!tpl || tpl === 'none') return;
      const count = tpl.trim().split(/\s+/).filter(Boolean).length;
      if (count >= 1) {
        setGridCols(prev => (prev !== count ? count : prev));
      }
    };

    measureCols();
    const rafId = window.requestAnimationFrame(measureCols);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureCols) : null;
    const el = gridContainerRefs.current[activeSocialTab];
    if (ro && el) ro.observe(el);
    window.addEventListener('resize', measureCols);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', measureCols);
    };
  }, [activeSocialTab, tabFeeds, tabLoading]);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedItem, setSelectedItem] = useState<any | null>(null);

  const [followingSort, setFollowingSort] = useState<'newest' | 'popular'>('newest');
  const [discoverSort, setDiscoverSort] = useState<'popular' | 'newest'>('popular');
  const [reviewsSort, setReviewsSort] = useState<'newest' | 'popular'>('newest');
  const [reviewsStarFilter, setReviewsStarFilter] = useState<'all' | 5 | 4 | 3 | 2 | 1>('all');

  const followingSortRef = useRef<'newest' | 'popular'>('newest');
  const discoverSortRef = useRef<'popular' | 'newest'>('popular');
  const reviewsSortRef = useRef<'newest' | 'popular'>('newest');
  const reviewsStarFilterRef = useRef<'all' | 5 | 4 | 3 | 2 | 1>('all');

  const discoverSeedRef = useRef<number>(Math.floor(Math.random() * 1_000_000_000));
  const discoverSeenSnapshotRef = useRef<number[]>(getSeenDiscoverIds());

  const refreshDiscoverSnapshot = () => {
    discoverSeedRef.current = Math.floor(Math.random() * 1_000_000_000);
    discoverSeenSnapshotRef.current = getSeenDiscoverIds();
  };

  const isDefaultTabQuery = (tab: SocialTab) => {
    if (tab === 'following') return followingSortRef.current === 'newest';
    if (tab === 'discover') return discoverSortRef.current === 'popular';
    if (tab === 'reviews') return reviewsSortRef.current === 'newest' && reviewsStarFilterRef.current === 'all';
    return true;
  };

  const buildFeedUrl = (tab: SocialTab, skip: number, limit: number) => {
    const endpoint = getEndpointForTab(tab);
    const params = new URLSearchParams();
    params.set('skip', String(skip));
    params.set('limit', String(limit));
    if (tab === 'following') {
      params.set('sort', followingSortRef.current);
    } else if (tab === 'discover') {
      params.set('sort', discoverSortRef.current);
      if (discoverSortRef.current === 'popular') {
        params.set('seed', String(discoverSeedRef.current));
        if (discoverSeenSnapshotRef.current.length > 0) {
          params.set('seen_ids', discoverSeenSnapshotRef.current.join(','));
        }
      }
    } else if (tab === 'reviews') {
      params.set('sort', reviewsSortRef.current);
      if (reviewsStarFilterRef.current !== 'all') {
        params.set('star_band', String(reviewsStarFilterRef.current));
      }
    }
    return `${endpoint}?${params.toString()}`;
  };

  const refreshingRef = useRef(refreshing);
  refreshingRef.current = refreshing;

  const handleOpenItem = (item: any) => {
    if (!item) return;
    const targetType = item.item_type || 'movie';
    if (targetType === 'user') {
      const targetUser = item.title || item.external_id || item.id;
      if (targetUser) {
        navigate(`/user/${encodeURIComponent(String(targetUser))}`);
      }
      return;
    }
    const targetId = item.external_id || item.id;
    if (targetType && targetId) {
      const currentBg = (location.state as any)?.backgroundLocation;
      navigate(`/item/${targetType}/${targetId}`, {
        state: { backgroundLocation: currentBg || location, item }
      });
    } else {
      setSelectedItem(item);
    }
  };

  const consolidateFeedItems = (rawData: ActivityCardData[]): ActivityCardData[] => {
    const consolidated: ActivityCardData[] = [];
    const seenReviewRating = new Map<string, number>();
    const recordMerged = (keeper: ActivityCardData, absorbed: ActivityCardData) => {
      const set = new Set<number>(keeper.merged_ids || []);
      if (absorbed.id && absorbed.id !== keeper.id) set.add(absorbed.id);
      (absorbed.merged_ids || []).forEach(mid => {
        if (mid && mid !== keeper.id) set.add(mid);
      });
      keeper.merged_ids = Array.from(set);
    };

    const getWorkIdent = (item: ActivityCardData) => {
      const meta = item.metadata_json ? (typeof item.metadata_json === 'string' ? JSON.parse(item.metadata_json) : item.metadata_json) : {};
      const workTitle = (meta.series_title || meta.volume_title || meta.show_name || meta.work_title || '').trim().toLowerCase();
      const seriesExtId = (meta.series_external_id || meta.parent_external_id || meta.volume_id || '').trim().toLowerCase();
      const cleanItemTitle = (item.item_title || '').trim().toLowerCase();
      return { workTitle, seriesExtId, cleanItemTitle, meta };
    };

    for (const rawItem of rawData) {
      const item: ActivityCardData = { ...rawItem, merged_ids: rawItem.merged_ids ? [...rawItem.merged_ids] : undefined };
      const itemMeta = item.metadata_json ? (typeof item.metadata_json === 'string' ? JSON.parse(item.metadata_json) : item.metadata_json) : {};
      if ((item.details || '').toLowerCase() === 'dropped' || (itemMeta.status || '').toLowerCase() === 'dropped') {
        continue;
      }

      const isReview = item.activity_type === 'item_reviewed';
      const isRating = item.activity_type === 'item_rated';
      const reviewKey = (isReview || isRating) && (item.external_id || item.item_title)
        ? `${item.user_id}_${item.external_id || item.item_title}`
        : null;

      if (reviewKey && seenReviewRating.has(reviewKey)) {
        const idx = seenReviewRating.get(reviewKey)!;
        const existing = consolidated[idx];
        if (existing.activity_type === 'item_reviewed' && isRating) {
          try {
            const meta = existing.metadata_json ? (typeof existing.metadata_json === 'string' ? JSON.parse(existing.metadata_json) : existing.metadata_json) : {};
            if (!meta.rating && item.details) {
              meta.rating = Number(item.details);
              existing.metadata_json = JSON.stringify(meta);
            }
          } catch (_) {}
          recordMerged(existing, item);
          continue;
        } else if (existing.activity_type === 'item_rated' && isReview) {
          try {
            const meta = item.metadata_json ? (typeof item.metadata_json === 'string' ? JSON.parse(item.metadata_json) : item.metadata_json) : {};
            if (!meta.rating && existing.details) {
              meta.rating = Number(existing.details);
              item.metadata_json = JSON.stringify(meta);
            }
          } catch (_) {}
          recordMerged(item, existing);
          consolidated[idx] = item;
          continue;
        }
      }

      if (reviewKey) {
        seenReviewRating.set(reviewKey, consolidated.length);
      }

      const isFavorite = item.activity_type === 'item_favorited' || item.activity_type === 'shelf_favorite';
      if (isFavorite) {
        const itemWorkExt = (item.external_id || '').trim().toLowerCase();
        const itemWorkTitle = (item.item_title || '').trim().toLowerCase();
        const dupTarget = consolidated.find(c =>
          c.user_id === item.user_id &&
          (c.activity_type === 'item_favorited' || c.activity_type === 'shelf_favorite') &&
          ((itemWorkExt && c.external_id && (c.external_id || '').trim().toLowerCase() === itemWorkExt) ||
           (itemWorkTitle && c.item_title && (c.item_title || '').trim().toLowerCase() === itemWorkTitle))
        );
        if (dupTarget) {
          recordMerged(dupTarget, item);
          continue;
        }
      }

      const isUnitOrRangeEvent = Boolean(
        itemMeta.is_range ||
        itemMeta.is_single_episode ||
        itemMeta.is_season ||
        (item.external_id && (
          String(item.external_id).startsWith('tvm-ep-') ||
          String(item.external_id).startsWith('cv_issue_') ||
          String(item.external_id).startsWith('metron_issue_') ||
          String(item.external_id).startsWith('book-ch-') ||
          String(item.external_id).startsWith('manga-ch-')
        )) ||
        item.item_type === 'episode'
      );

      const isWorkCompletion = !isUnitOrRangeEvent &&
        (item.activity_type === 'item_completed' || item.activity_type === 'item_status_changed') &&
        (itemMeta.status === 'completed' || itemMeta.status === 'read' || (item.details || '').toLowerCase() === 'completed' || (item.details || '').toLowerCase() === 'read');

      const isUnitConsumption = isUnitOrRangeEvent &&
        (item.activity_type === 'episode_watched' || item.activity_type === 'issue_read' || item.activity_type === 'item_progress_updated' || item.activity_type === 'item_status_changed' || item.activity_type === 'item_completed');

      const isShelfAdd = item.activity_type === 'shelf_add' || item.activity_type === 'item_added_to_library';
      const isStatusChanged = item.activity_type === 'item_status_changed' || item.activity_type === 'item_completed';

      let mergedWithExisting = false;

      if (isShelfAdd) {
        const itemWorkExt = (item.external_id || '').trim().toLowerCase();
        const itemWorkTitle = (item.item_title || '').trim().toLowerCase();
        for (let i = consolidated.length - 1; i >= Math.max(0, consolidated.length - 15); i--) {
          const target = consolidated[i];
          if (target.user_id !== item.user_id) continue;
          const targetIsStatus = target.activity_type === 'item_status_changed' || target.activity_type === 'item_completed';
          if (!targetIsStatus) continue;

          const targetExt = (target.external_id || '').trim().toLowerCase();
          const targetTitle = (target.item_title || '').trim().toLowerCase();
          const matchesWork = (itemWorkExt && targetExt && itemWorkExt === targetExt) ||
            (itemWorkTitle && targetTitle && itemWorkTitle === targetTitle);

          if (matchesWork) {
            const targetMeta = target.metadata_json ? (typeof target.metadata_json === 'string' ? JSON.parse(target.metadata_json) : target.metadata_json) : {};
            targetMeta.also_added = true;
            target.metadata_json = JSON.stringify(targetMeta);
            recordMerged(target, item);
            mergedWithExisting = true;
            break;
          }
        }
      } else if (isStatusChanged) {
        const itemWorkExt = (item.external_id || '').trim().toLowerCase();
        const itemWorkTitle = (item.item_title || '').trim().toLowerCase();
        for (let i = consolidated.length - 1; i >= Math.max(0, consolidated.length - 15); i--) {
          const target = consolidated[i];
          if (target.user_id !== item.user_id) continue;
          const targetIsAdd = target.activity_type === 'shelf_add' || target.activity_type === 'item_added_to_library';
          if (!targetIsAdd) continue;

          const targetExt = (target.external_id || '').trim().toLowerCase();
          const targetTitle = (target.item_title || '').trim().toLowerCase();
          const matchesWork = (itemWorkExt && targetExt && itemWorkExt === targetExt) ||
            (itemWorkTitle && targetTitle && itemWorkTitle === targetTitle);

          if (matchesWork) {
            itemMeta.also_added = true;
            item.metadata_json = JSON.stringify(itemMeta);
            recordMerged(item, target);
            consolidated[i] = item;
            mergedWithExisting = true;
            break;
          }
        }
      }

      const isSameMediaFamily = (t1?: string | null, t2?: string | null) => {
        const norm = (t?: string | null) => {
          const v = String(t || '').toLowerCase();
          return v === 'episode' ? 'series' : v;
        };
        const a = norm(t1);
        const b = norm(t2);
        if (!a || !b) return false;
        if (a === b) return true;
        return ['series', 'anime'].includes(a) && ['series', 'anime'].includes(b);
      };
      const isStrictTitleMatch = (baseTitle: string, candidateTitle: string) => {
        if (!baseTitle || !candidateTitle) return false;
        return (
          candidateTitle === baseTitle ||
          candidateTitle.startsWith(`${baseTitle} - `) ||
          candidateTitle.startsWith(`${baseTitle} (`)
        );
      };

      if (!mergedWithExisting && isWorkCompletion) {
        const itemWorkTitle = (item.item_title || '').trim().toLowerCase();
        const itemWorkExt = (item.external_id || '').trim().toLowerCase();
        for (let i = consolidated.length - 1; i >= Math.max(0, consolidated.length - 15); i--) {
          const target = consolidated[i];
          if (target.user_id !== item.user_id) continue;
          if (!isSameMediaFamily(item.item_type, target.item_type)) continue;
          const targetIdent = getWorkIdent(target);
          if (itemWorkExt && targetIdent.seriesExtId && itemWorkExt !== targetIdent.seriesExtId) continue;
          const targetTitleLower = (target.item_title || '').trim().toLowerCase();
          const matchesWork = (itemWorkExt && targetIdent.seriesExtId && itemWorkExt === targetIdent.seriesExtId) ||
            (itemWorkTitle && targetIdent.workTitle && itemWorkTitle === targetIdent.workTitle) ||
            isStrictTitleMatch(itemWorkTitle, targetTitleLower);

          if (matchesWork) {
            const targetMeta = target.metadata_json ? (typeof target.metadata_json === 'string' ? JSON.parse(target.metadata_json) : target.metadata_json) : {};
            targetMeta.finished_work = true;
            target.metadata_json = JSON.stringify(targetMeta);
            recordMerged(target, item);
            mergedWithExisting = true;
            break;
          }
        }
      } else if (!mergedWithExisting && isUnitConsumption) {
        const unitIdent = getWorkIdent(item);
        for (let i = consolidated.length - 1; i >= Math.max(0, consolidated.length - 15); i--) {
          const target = consolidated[i];
          if (target.user_id !== item.user_id) continue;
          if (!isSameMediaFamily(item.item_type, target.item_type)) continue;
          const targetMeta = target.metadata_json ? (typeof target.metadata_json === 'string' ? JSON.parse(target.metadata_json) : target.metadata_json) : {};
          const targetIsUnitOrRange = Boolean(
            targetMeta.is_range ||
            targetMeta.is_single_episode ||
            targetMeta.is_season ||
            (typeof targetMeta.count === 'number' && targetMeta.count > 0) ||
            (target.external_id && (
              String(target.external_id).startsWith('tvm-ep-') ||
              String(target.external_id).startsWith('tvm-season-') ||
              String(target.external_id).startsWith('season-') ||
              String(target.external_id).startsWith('cv_issue_') ||
              String(target.external_id).startsWith('metron_issue_') ||
              String(target.external_id).startsWith('book-ch-') ||
              String(target.external_id).startsWith('manga-ch-')
            )) ||
            /\s*-\s*(?:Temporada|Season)\s+\d+\s*$/i.test(String(target.item_title || '')) ||
            target.item_type === 'episode'
          );
          const targetIsCompletion = !targetIsUnitOrRange &&
            (target.activity_type === 'item_completed' || target.activity_type === 'item_status_changed') &&
            (targetMeta.status === 'completed' || targetMeta.status === 'read' || (target.details || '').toLowerCase() === 'completed' || (target.details || '').toLowerCase() === 'read');

          if (targetIsCompletion) {
            const targetTitle = (target.item_title || '').trim().toLowerCase();
            const targetExt = (target.external_id || '').trim().toLowerCase();
            if (targetExt && unitIdent.seriesExtId && targetExt !== unitIdent.seriesExtId) continue;
            const itemTitleLower = (item.item_title || '').trim().toLowerCase();
            const matchesWork = (targetExt && unitIdent.seriesExtId && targetExt === unitIdent.seriesExtId) ||
              (targetTitle && unitIdent.workTitle && targetTitle === unitIdent.workTitle) ||
              isStrictTitleMatch(targetTitle, itemTitleLower);

            if (matchesWork) {
              itemMeta.finished_work = true;
              item.metadata_json = JSON.stringify(itemMeta);
              recordMerged(item, target);
              consolidated[i] = item;
              mergedWithExisting = true;
              break;
            }
          }
        }
      }

      if (!mergedWithExisting) {
        consolidated.push(item);
      }
    }

    return consolidated;
  };

  const fetchTabFeed = async (tab: SocialTab, isRefresh = false, signal?: AbortSignal) => {
    if (signal?.aborted || activeTabRef.current !== tab) {
      return;
    }

    if (isRefresh) {
      setRefreshing(true);
      refreshingRef.current = true;
    }

    try {
      const limit = PAGE_LIMITS[tab];
      const useCache = isDefaultTabQuery(tab);
      const res = await apiClient.get(buildFeedUrl(tab, 0, limit), { signal });

      // Discard stale response if user switched tabs during network request
      if (signal?.aborted || activeTabRef.current !== tab) {
        return;
      }

      if (Array.isArray(res.data)) {
        tabRawItemsRef.current[tab] = res.data;
        const hasMore = res.data.length >= limit;
        tabHasMoreRef.current[tab] = hasMore;
        setTabHasMore(prev => ({ ...prev, [tab]: hasMore }));

        const consolidated = consolidateFeedItems(res.data);

        if (tab === 'discover') {
          markDiscoverItemsSeen(consolidated);
        }

        // Cache both in memory ref and storage only for default sort/filter
        if (useCache) {
          feedCacheRef.current[tab] = consolidated;
          const serialized = JSON.stringify(consolidated);
          try {
            sessionStorage.setItem(`pathd_social_feed_${tab}`, serialized);
            localStorage.setItem(`pathd_social_feed_${tab}`, serialized);
          } catch (_) {}
        }

        setTabFeeds(prev => ({ ...prev, [tab]: consolidated }));
        setTabLoading(prev => ({ ...prev, [tab]: false }));
      }
    } catch (err: any) {
      if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED' || signal?.aborted) {
        return; // Request was aborted due to tab switch; ignore silently
      }
      console.error(`Error loading social feed for tab ${tab}:`, err);
    } finally {
      setTabLoading(prev => ({ ...prev, [tab]: false }));
      setRefreshing(false);
      refreshingRef.current = false;
    }
  };

  const [hasNewUpdates, setHasNewUpdates] = useState(false);
  const lastFeedFetchRef = useRef<number>(Date.now());

  useEffect(() => {
    activeTabRef.current = activeSocialTab;

    // Abort any pending fetch for another tab
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Immediately show cached items if available (only for default sort/filter); otherwise show loader
    const cached = isDefaultTabQuery(activeSocialTab)
      ? (feedCacheRef.current[activeSocialTab] || getCachedFeed(activeSocialTab))
      : [];
    if (cached && cached.length > 0) {
      feedCacheRef.current[activeSocialTab] = cached;
      setTabFeeds(prev => ({ ...prev, [activeSocialTab]: cached }));
      setTabLoading(prev => ({ ...prev, [activeSocialTab]: false }));
    } else {
      setTabLoading(prev => ({ ...prev, [activeSocialTab]: true }));
    }

    setHasNewUpdates(false);
    lastFeedFetchRef.current = Date.now();

    fetchTabFeed(activeSocialTab, false, controller.signal);

    return () => {
      controller.abort();
    };
  }, [activeSocialTab]);

  const prevLangRef = useRef(language);
  useEffect(() => {
    if (prevLangRef.current === language) return;
    prevLangRef.current = language;
    feedCacheRef.current = {};
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith('pathd_social_feed_')) sessionStorage.removeItem(k);
      }
    } catch {}
    fetchTabFeed(activeTabRef.current, false);
  }, [language]);

  // Listen to system library and progress events to immediately refresh Social in the background
  useEffect(() => {
    const handleImmediateRefresh = () => {
      const currentTab = activeTabRef.current;
      try {
        sessionStorage.removeItem(`pathd_social_feed_${currentTab}`);
        localStorage.removeItem(`pathd_social_feed_${currentTab}`);
      } catch (_) {}
      delete feedCacheRef.current[currentTab];
      fetchTabFeed(currentTab, true);
    };

    window.addEventListener('library-updated', handleImmediateRefresh);
    window.addEventListener('progress-updated', handleImmediateRefresh);
    window.addEventListener('activity-created', handleImmediateRefresh);

    return () => {
      window.removeEventListener('library-updated', handleImmediateRefresh);
      window.removeEventListener('progress-updated', handleImmediateRefresh);
      window.removeEventListener('activity-created', handleImmediateRefresh);
    };
  }, []);

  // Check for updates when user returns to the tab or refocuses (debounced with ref check)
  useEffect(() => {
    const isTabOnPopular = (tab: SocialTab) => {
      if (tab === 'following') return followingSortRef.current === 'popular';
      if (tab === 'discover') return discoverSortRef.current === 'popular';
      if (tab === 'reviews') return reviewsSortRef.current === 'popular';
      return false;
    };

    const handleVisibilityOrFocus = async () => {
      if (document.visibilityState !== 'visible') return;
      const currentTab = activeTabRef.current;
      if (isTabOnPopular(currentTab)) return;

      const timePassed = Date.now() - lastFeedFetchRef.current;
      if (timePassed <= 30000 || tabLoading[currentTab] || refreshingRef.current) return;

      lastFeedFetchRef.current = Date.now();
      try {
        const res = await apiClient.get(buildFeedUrl(currentTab, 0, 1));
        if (activeTabRef.current !== currentTab) return;
        const latest = Array.isArray(res.data) ? res.data[0] : null;
        const currentFirst = tabRawItemsRef.current[currentTab]?.[0] || tabFeeds[currentTab]?.[0];
        if (latest && (!currentFirst || latest.id !== currentFirst.id)) {
          setHasNewUpdates(true);
        }
      } catch (_) {}
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, []);

  const handleTabChange = (tab: SocialTab) => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    if (tab === activeSocialTab) return;
    setActiveSocialTab(tab);
    setHasNewUpdates(false);
    activeTabRef.current = tab;

    const tabIdx = validTabs.indexOf(tab);
    if (tabIdx !== -1) {
      if (socialTabsContainerRef.current) {
        socialTabsContainerRef.current.style.setProperty('--tab-progress', String(tabIdx));
      }
      tabItemRefs.current.forEach((el, i) => {
        if (!el) return;
        el.style.setProperty('--tab-act', i === tabIdx ? '1' : '0');
      });
    }

    const newParams = new URLSearchParams(effectiveSearchParams || searchParams);
    if (tab === 'following') {
      newParams.delete('tab');
    } else {
      newParams.set('tab', tab);
    }
    setSearchParams(newParams, { replace: true });
  };

  const currentSocialStep = validTabs.indexOf(activeSocialTab);

  const goToSocialStep = (step: number) => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    const targetTab = validTabs[step] || 'following';
    setActiveSocialTab(targetTab);
    activeTabRef.current = targetTab;

    if (socialTabsContainerRef.current) {
      socialTabsContainerRef.current.style.setProperty('--tab-progress', String(step));
    }
    tabItemRefs.current.forEach((el, i) => {
      if (!el) return;
      el.style.setProperty('--tab-act', i === step ? '1' : '0');
    });

    const newParams = new URLSearchParams(effectiveSearchParams || searchParams);
    if (targetTab === 'following') {
      newParams.delete('tab');
    } else {
      newParams.set('tab', targetTab);
    }
    setSearchParams(newParams, { replace: true });
  };

  // Real-time gesture tracking refs & handler for smooth mobile tab morphing
  const socialTabsContainerRef = useRef<HTMLDivElement>(null);
  const tabItemRefs = useRef<(HTMLDivElement | null)[]>([]);

  const handleScrollProgress = useCallback((progress: number) => {
    const clamped = Math.min(3, Math.max(0, progress));
    if (socialTabsContainerRef.current) {
      socialTabsContainerRef.current.style.setProperty('--tab-progress', clamped.toFixed(4));
    }
    tabItemRefs.current.forEach((el, i) => {
      if (!el) return;
      const dist = Math.abs(clamped - i);
      const act = Math.max(0, Math.min(1, 1 - dist));
      el.style.setProperty('--tab-act', act.toFixed(4));
    });
  }, []);

  useEffect(() => {
    handleScrollProgress(currentSocialStep);
  }, [currentSocialStep, handleScrollProgress]);

  const handleApplyUpdates = () => {
    setHasNewUpdates(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (activeSocialTab === 'discover') {
      refreshDiscoverSnapshot();
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    fetchTabFeed(activeSocialTab, true, controller.signal);
  };

  const loadMoreForTab = async (tab: SocialTab, customLimit?: number) => {
    if (tabLoadingMoreRef.current[tab] || !tabHasMoreRef.current[tab]) return;
    tabLoadingMoreRef.current[tab] = true;
    setTabLoadingMore(prev => ({ ...prev, [tab]: true }));

    try {
      const limit = customLimit ?? PAGE_LIMITS[tab];
      const currentRaw = tabRawItemsRef.current[tab] || [];
      const skip = currentRaw.length;
      const useCache = isDefaultTabQuery(tab);
      const res = await apiClient.get(buildFeedUrl(tab, skip, limit));

      if (Array.isArray(res.data)) {
        const hasMore = res.data.length >= limit;
        tabHasMoreRef.current[tab] = hasMore;
        setTabHasMore(prev => ({ ...prev, [tab]: hasMore }));

        if (res.data.length > 0) {
          const existingIds = new Set(currentRaw.map(x => x.id));
          const freshItems = res.data.filter((x: ActivityCardData) => !existingIds.has(x.id));
          const mergedRaw = [...currentRaw, ...freshItems];
          tabRawItemsRef.current[tab] = mergedRaw;

          const consolidated = consolidateFeedItems(mergedRaw);
          if (tab === 'discover') {
            markDiscoverItemsSeen(consolidated);
          }
          if (useCache) {
            feedCacheRef.current[tab] = consolidated;
            try {
              const serialized = JSON.stringify(consolidated);
              sessionStorage.setItem(`pathd_social_feed_${tab}`, serialized);
              localStorage.setItem(`pathd_social_feed_${tab}`, serialized);
            } catch (_) {}
          }
          setTabFeeds(prev => ({ ...prev, [tab]: consolidated }));
        }
      }
    } catch (err) {
      console.error(`Failed to load more for ${tab}:`, err);
    } finally {
      tabLoadingMoreRef.current[tab] = false;
      setTabLoadingMore(prev => ({ ...prev, [tab]: false }));
    }
  };

  const handleDeleteActivity = (id: number) => {
    let deletedIdsSet = new Set<number>([id]);
    const activeItems = tabFeeds[activeSocialTab] || [];
    const targetCard = activeItems.find(a => a.id === id);
    if (targetCard?.merged_ids) {
      targetCard.merged_ids.forEach(mid => deletedIdsSet.add(mid));
    }

    (['following', 'discover', 'reviews', 'me'] as SocialTab[]).forEach(tabKey => {
      if (tabRawItemsRef.current[tabKey]?.length) {
        tabRawItemsRef.current[tabKey] = tabRawItemsRef.current[tabKey].filter(r => !deletedIdsSet.has(r.id));
      }
    });

    setTabFeeds(prev => {
      const next = { ...prev };
      (['following', 'discover', 'reviews', 'me'] as SocialTab[]).forEach(tabKey => {
        const current = prev[tabKey] || [];
        const updated = current.filter(a => !deletedIdsSet.has(a.id) && !(a.merged_ids || []).some(mid => deletedIdsSet.has(mid)));
        if (updated.length !== current.length) {
          next[tabKey] = updated;
          feedCacheRef.current[tabKey] = updated;
          try {
            const serialized = JSON.stringify(updated);
            sessionStorage.setItem(`pathd_social_feed_${tabKey}`, serialized);
            localStorage.setItem(`pathd_social_feed_${tabKey}`, serialized);
          } catch (_) {}
        }
      });
      return next;
    });

    // Immediately pull the next older activity(ies) so deleting never leaves an empty page while older records exist
    if (tabHasMoreRef.current[activeSocialTab]) {
      loadMoreForTab(activeSocialTab, Math.max(1, deletedIdsSet.size));
    }
  };

  const tabsConfig = [
    {
      id: 'following' as SocialTab,
      label: isEs ? 'Siguiendo' : 'Following',
      icon: Users,
      description: isEs ? 'Actividad de personas a las que sigues' : 'Activity from users you follow'
    },
    {
      id: 'discover' as SocialTab,
      label: isEs ? 'Descubrir' : 'Discover',
      icon: Compass,
      description: isEs ? 'Hitos y actividad comunitaria global' : 'Global community milestones and highlights'
    },
    {
      id: 'reviews' as SocialTab,
      label: isEs ? 'Reseñas' : 'Reviews',
      icon: Star,
      description: isEs ? 'Calificaciones y reseñas recientes' : 'Recent ratings and community reviews'
    },
    {
      id: 'me' as SocialTab,
      label: isEs ? 'Mi actividad' : 'My Activity',
      icon: User,
      description: isEs ? 'Tu muro público y gestión de visibilidad' : 'Your public feed and visibility settings'
    }
  ];

  const triggerTabRefetch = (tab: SocialTab) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    tabRawItemsRef.current[tab] = [];
    tabHasMoreRef.current[tab] = true;
    setTabHasMore(prev => ({ ...prev, [tab]: true }));
    setTabFeeds(prev => ({ ...prev, [tab]: [] }));
    setTabLoading(prev => ({ ...prev, [tab]: true }));
    lastFeedFetchRef.current = Date.now();

    fetchTabFeed(tab, false, controller.signal);
  };

  const handleSortChange = (tab: 'following' | 'discover' | 'reviews', nextSort: 'newest' | 'popular') => {
    if (tab === 'following') {
      if (followingSortRef.current === nextSort) return;
      followingSortRef.current = nextSort;
      setFollowingSort(nextSort);
    } else if (tab === 'discover') {
      if (discoverSortRef.current === nextSort) return;
      discoverSortRef.current = nextSort;
      setDiscoverSort(nextSort);
      if (nextSort === 'popular') {
        refreshDiscoverSnapshot();
      }
    } else {
      if (reviewsSortRef.current === nextSort) return;
      reviewsSortRef.current = nextSort;
      setReviewsSort(nextSort);
    }
    triggerTabRefetch(tab);
  };

  const handleReviewsStarFilterChange = (nextBand: 'all' | 5 | 4 | 3 | 2 | 1) => {
    if (reviewsStarFilterRef.current === nextBand) return;
    reviewsStarFilterRef.current = nextBand;
    setReviewsStarFilter(nextBand);
    triggerTabRefetch('reviews');
  };

  const getSortForTab = (tab: 'following' | 'discover' | 'reviews') =>
    tab === 'following' ? followingSort : tab === 'discover' ? discoverSort : reviewsSort;

  const renderSortPills = (tab: 'following' | 'discover' | 'reviews') => {
    const currentSort = getSortForTab(tab);
    const sortOptions: Array<{ id: 'popular' | 'newest'; label: string }> = [
      { id: 'popular', label: isEs ? 'Populares' : 'Popular' },
      { id: 'newest', label: isEs ? 'Más recientes' : 'Newest' },
    ];

    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'nowrap' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.78rem', color: 'var(--text-muted)', marginRight: '0.1rem' }}>
          <ArrowUpDown size={12} />
          {isEs ? 'Ordenar:' : 'Sort:'}
        </span>
        {sortOptions.map((opt) => {
          const active = currentSort === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSortChange(tab, opt.id)}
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
                whiteSpace: 'nowrap',
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  };

  const renderFeedControls = (tab: SocialTab) => {
    if (tab === 'me') return null;

    const currentSort = getSortForTab(tab);

    const sortOptions: Array<{ id: 'popular' | 'newest'; label: string; icon: React.ReactNode }> = [
      { id: 'popular', label: isEs ? 'Populares' : 'Popular', icon: <Flame size={14} /> },
      { id: 'newest', label: isEs ? 'Más recientes' : 'Newest', icon: <Clock size={14} /> },
    ];

    const bandTooltips: Record<1 | 2 | 3 | 4 | 5, string> = {
      5: '5.0 ★',
      4: '4.0 – 4.5 ★',
      3: '3.0 – 3.5 ★',
      2: '2.0 – 2.5 ★',
      1: '0.5 – 1.5 ★',
    };

    return (
      <div className={`social-feed-controls ${tab === 'reviews' ? 'is-reviews' : 'is-sort-only'}`}>
        {tab === 'reviews' && (
          <div className="social-star-filters">
            <button
              type="button"
              className={`social-star-filter-btn is-all ${reviewsStarFilter === 'all' ? 'active' : ''}`}
              onClick={() => handleReviewsStarFilterChange('all')}
              style={{
                padding: '0.24rem 0.68rem',
                borderRadius: '999px',
                fontSize: '0.78rem',
                fontWeight: reviewsStarFilter === 'all' ? 700 : 500,
                cursor: 'pointer',
                border: reviewsStarFilter === 'all' ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                background: reviewsStarFilter === 'all' ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'var(--bg-secondary)',
                color: reviewsStarFilter === 'all' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                transition: 'all 0.15s ease',
              }}
            >
              {isEs ? 'Todas' : 'All'}
            </button>
            {([5, 4, 3, 2, 1] as const).map((band) => {
              const active = reviewsStarFilter === band;
              return (
                <button
                  key={band}
                  type="button"
                  className={`social-star-filter-btn ${active ? 'active' : ''}`}
                  onClick={() => handleReviewsStarFilterChange(band)}
                  title={bandTooltips[band]}
                  style={{
                    padding: '0.24rem 0.62rem',
                    borderRadius: '999px',
                    fontSize: '0.78rem',
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                    border: active ? '1px solid #f59e0b' : '1px solid var(--border-color)',
                    background: active ? 'rgba(245, 158, 11, 0.15)' : 'var(--bg-secondary)',
                    color: active ? '#f59e0b' : 'var(--text-secondary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <Star size={11} fill={active ? '#f59e0b' : 'none'} color={active ? '#f59e0b' : 'currentColor'} />
                  <span>{band}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="social-sort-desktop home-desktop-only">
          {renderSortPills(tab)}
        </div>

        <div className="social-sort-segmented home-mobile-only">
          {sortOptions.map((opt) => {
            const active = currentSort === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                className={`social-sort-seg-btn ${active ? 'active' : ''}`}
                onClick={() => handleSortChange(tab, opt.id)}
              >
                {opt.icon}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderSocialFeed = (tab: SocialTab) => {
    const items = tabFeeds[tab] || [];
    const isLoading = tabLoading[tab] && items.length === 0;
    const controls = renderFeedControls(tab);

    if (isLoading) {
      return (
        <div>
          {controls}
          <div style={{ minHeight: '45vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '3rem 1rem' }}>
            <PathdLoader size="medium" message={isEs ? 'Cargando comunidad...' : 'Loading community...'} />
          </div>
        </div>
      );
    }

    if (items.length === 0) {
      const isFilteredReviewsEmpty = tab === 'reviews' && reviewsStarFilter !== 'all';
      return (
        <div>
          {controls}
          <div className="glass-card" style={{ padding: '4rem 2rem', textAlign: 'center', borderRadius: '16px' }}>
            <h3 style={{ fontSize: '1.4rem', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
              {tab === 'following'
                ? (isEs ? 'Tu muro está en silencio' : 'Your feed is quiet')
                : tab === 'discover'
                ? (isEs ? 'Todavía no hay actividad en la comunidad' : 'No community activity yet')
                : isFilteredReviewsEmpty
                ? (isEs ? 'No hay reseñas con esta calificación' : 'No reviews with this rating')
                : tab === 'reviews'
                ? (isEs ? 'Todavía no hay reseñas' : 'No reviews yet')
                : (isEs ? 'No hay actividad disponible' : 'No activity available')}
            </h3>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem', fontSize: '0.95rem', maxWidth: '460px', margin: '0 auto 1.5rem auto' }}>
              {tab === 'following'
                ? (isEs ? 'Los usuarios que sigues no han registrado actividad recientemente. ¡Explora la pestaña Descubrir para conectar con más personas!' : 'Users you follow have not recorded activity recently. Explore Discover to find new people!')
                : tab === 'discover'
                ? (isEs ? 'Cuando los usuarios completen obras, publiquen guías o compartan su progreso, los verás aquí.' : 'When users complete works, publish guides, or share their progress, you will see them here.')
                : isFilteredReviewsEmpty
                ? (isEs ? 'Prueba con otro filtro de estrellas o vuelve a ver todas las reseñas.' : 'Try another star filter or switch back to all reviews.')
                : tab === 'reviews'
                ? (isEs ? 'Cuando la comunidad comparta opiniones y calificaciones sobre obras y guías, aparecerán aquí.' : 'When the community shares thoughts and ratings on works and guides, they will appear here.')
                : (isEs ? 'Todavía no has registrado actividad pública. Completa obras o califícalas para ver tu progreso aquí.' : 'You have not logged public activity yet. Complete items or rate them to see your progress.')}
            </p>
            {tab === 'following' && (
              <button
                type="button"
                onClick={() => goToSocialStep(1)}
                className="btn-primary"
                style={{
                  padding: '0.6rem 1.35rem',
                  borderRadius: '10px',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                }}
              >
                <Compass size={16} />
                <span>{isEs ? 'Ir a Descubrir' : 'Go to Discover'}</span>
              </button>
            )}
            {tab === 'me' && (
              <button
                type="button"
                onClick={() => navigate('/search')}
                className="btn-primary"
                style={{
                  padding: '0.6rem 1.35rem',
                  borderRadius: '10px',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                }}
              >
                <Compass size={16} />
                <span>{isEs ? 'Explorar' : 'Explore'}</span>
              </button>
            )}
          </div>
        </div>
      );
    }

    // When more pages exist, keep the last row completely full for the current column count
    const visibleItems = (tabHasMore[tab] && gridCols > 1 && items.length >= gridCols)
      ? items.slice(0, Math.floor(items.length / gridCols) * gridCols)
      : items;

    return (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {controls}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <div
          ref={el => { gridContainerRefs.current[tab] = el; }}
          className="social-feed-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
            gap: '1.25rem',
            alignItems: 'stretch'
          }}
        >
          {visibleItems.map(act => (
            <SocialActivityCard
              key={act.id}
              activity={act}
              isOwnActivity={Boolean(user && user.id === act.user_id)}
              onDelete={handleDeleteActivity}
              onOpenItem={(item) => handleOpenItem(item)}
            />
          ))}
        </div>

        {tabHasMore[tab] && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '0.5rem 0 1.5rem 0' }}>
            <button
              type="button"
              disabled={tabLoadingMore[tab]}
              onClick={() => {
                const base = PAGE_LIMITS[tab];
                const alignedLimit = gridCols > 1 ? Math.ceil(base / gridCols) * gridCols : base;
                loadMoreForTab(tab, alignedLimit);
              }}
              className="btn-secondary"
              style={{
                padding: '0.65rem 1.75rem',
                borderRadius: '25px',
                fontWeight: 600,
                fontSize: '0.9rem',
                cursor: tabLoadingMore[tab] ? 'wait' : 'pointer',
                opacity: tabLoadingMore[tab] ? 0.7 : 1
              }}
            >
              {tabLoadingMore[tab]
                ? (isEs ? 'Cargando...' : 'Loading...')
                : (isEs ? 'Ver más' : 'Load more')}
            </button>
          </div>
        )}
        </div>
      </div>
    );
  };

  return (
    <div className="social-page-container" style={{ maxWidth: '1200px', width: '100%', minWidth: 0, margin: '0 auto', display: 'flex', flexDirection: 'column', flex: '1 0 auto', gap: '0.85rem' }}>
      {/* Unified Underline Tabs Bar */}
      <div
        ref={socialTabsContainerRef}
        className="social-tabs-container"
        onMouseLeave={() => {
          const activeIdx = validTabs.indexOf(activeSocialTab);
          moveDesktopTabIndicator(activeIdx >= 0 ? activeIdx : 0);
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '1.75rem',
          borderBottom: '1px solid var(--border-color)',
          paddingBottom: '0.75rem',
          marginBottom: 0,
          position: 'sticky',
          top: 0,
          zIndex: 20,
          background: 'var(--bg-primary)',
          marginTop: '-2rem',
          paddingTop: '1.35rem',
          '--tab-progress': String(currentSocialStep)
        } as React.CSSProperties}
      >
        {tabsConfig.map((tab, idx) => {
          const Icon = tab.icon;
          const isActive = activeSocialTab === tab.id;
          return (
            <div
              key={tab.id}
              ref={el => { tabItemRefs.current[idx] = el; }}
              onClick={() => goToSocialStep(idx)}
              onMouseEnter={() => moveDesktopTabIndicator(idx)}
              className={`social-tab-item ${isActive ? 'active' : ''}`}
              title={tab.label}
              style={{
                fontSize: '1.05rem',
                fontWeight: isActive ? 600 : 500,
                color: isActive ? 'var(--accent-primary)' : 'var(--text-secondary)',
                cursor: 'pointer',
                padding: '0.25rem 0',
                position: 'relative',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                whiteSpace: 'nowrap',
                transition: 'color 0.15s ease',
                '--tab-act': isActive ? '1' : '0'
              } as React.CSSProperties}
            >
              <span className="social-tab-icon">
                <Icon size={18} />
              </span>
              <span className="social-tab-label">{tab.label}</span>
            </div>
          );
        })}

        {/* Sliding Hover & Active Indicator for Desktop Social Tabs */}
        <div
          ref={desktopTabIndicatorRef}
          className="social-tab-indicator home-desktop-only"
          style={{
            position: 'absolute',
            bottom: '-1px',
            left: 0,
            width: 0,
            height: '2px',
            background: 'var(--accent-primary)',
            opacity: 0,
            transition: 'transform 0.16s cubic-bezier(0.2, 0, 0, 1), width 0.16s cubic-bezier(0.2, 0, 0, 1), opacity 0.12s ease',
            pointerEvents: 'none',
            willChange: 'transform, width'
          }}
        />

        {/* Sliding Continuous Indicator for Mobile Social Tabs */}
        <div className="social-tabs-sliding-indicator home-mobile-only" />
      </div>

      {/* Floating Centered Refresh Button (portaled to body so it never shifts content and stays fixed on screen) */}
      {hasNewUpdates && location.pathname.startsWith('/social') && createPortal(
        <div className="social-new-updates-floating">
          <button
            onClick={handleApplyUpdates}
            style={{
              pointerEvents: 'auto',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.5rem 1.15rem',
              borderRadius: '24px',
              border: '1px solid var(--accent-primary)',
              background: 'var(--bg-secondary, #1e2029)',
              color: 'var(--accent-primary, #6366f1)',
              fontSize: '0.88rem',
              fontWeight: 600,
              cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(0,0,0,0.3)',
              transition: 'all 0.2s ease',
              backdropFilter: 'blur(8px)'
            }}
            onMouseEnter={e => {
              e.currentTarget.style.transform = 'translateY(-2px)';
              e.currentTarget.style.boxShadow = '0 6px 18px rgba(99,102,241,0.25)';
            }}
            onMouseLeave={e => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = '0 4px 14px rgba(0,0,0,0.3)';
            }}
          >
            <RefreshCw size={14} />
            <span>{isEs ? 'Ver nuevos' : 'See new'}</span>
          </button>
        </div>,
        document.body
      )}

      {/* Edge-to-Edge 1:1 Native Swipe ViewPager across Social Feeds */}
      <SwipeViewPager
        currentIndex={currentSocialStep}
        totalSlides={4}
        onSlideChange={goToSocialStep}
        onScrollProgress={handleScrollProgress}
        className="social-swipe-pager"
      >
        <div style={{ width: "100%", flex: 1 }}>{renderSocialFeed('following')}</div>
        <div style={{ width: "100%", flex: 1 }}>{renderSocialFeed('discover')}</div>
        <div style={{ width: "100%", flex: 1 }}>{renderSocialFeed('reviews')}</div>
        <div style={{ width: "100%", flex: 1 }}>{renderSocialFeed('me')}</div>
      </SwipeViewPager>

      {selectedItem && (
        <ItemDetailsModal
          item={selectedItem}
          isOwnProfile={true}
          profileId={user?.id}
          onClose={() => setSelectedItem(null)}
          onOpenItem={(item) => handleOpenItem(item)}
          onUpdate={() => {
            if (abortControllerRef.current) {
              abortControllerRef.current.abort();
            }
            const controller = new AbortController();
            abortControllerRef.current = controller;
            fetchTabFeed(activeSocialTab, true, controller.signal);
          }}
        />
      )}
    </div>
  );
};
export default Social;
