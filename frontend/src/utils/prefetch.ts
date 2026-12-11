import { apiClient } from '../api/client';
import { getCachedSeries, setCachedSeries, getCachedSeriesMetadata, setCachedSeriesMetadata } from './seriesCache';

const CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes fresh cache

const prefetchTimers: Record<string, number> = {};
const prefetchedItems = new Set<string>();

/**
 * Prefetches details and episodes/issues in the background for a media item (series, anime, comic, movie).
 * When the user opens the modal, the data is already in cache and opens instantly with 0ms delay.
 */
export const prefetchMediaDetails = (item: any) => {
  if (!item || !item.external_id) return;
  const extId = String(item.external_id);
  const type = (item.item_type || '').toLowerCase();

  if (prefetchedItems.has(extId)) return;
  prefetchedItems.add(extId);

  if (type === 'series' || type === 'anime' || extId.startsWith('tvm_') || extId.startsWith('anime_')) {
    const cacheKeyMeta = `${extId}_metadata`;
    const cacheKeyAll = `${extId}_all_episodes`;

    if (!getCachedSeriesMetadata(extId)) {
      apiClient.get(`/search/series/${extId}`).then(res => {
        if (res.data) {
          const seriesData = res.data || {};
          let rawSeasons = seriesData.seasons || [];
          if (rawSeasons.length > 0) {
            const sortedSeasons = [...rawSeasons].sort((a: any, b: any) => {
              if (a.season_number === 0) return 1;
              if (b.season_number === 0) return -1;
              return a.season_number - b.season_number;
            });
            setCachedSeriesMetadata(extId, { ...seriesData, seasons: sortedSeasons });
          }
        }
      }).catch(() => {});
    }

    if (!getCachedSeries(cacheKeyAll)) {
      apiClient.get(`/search/series/${extId}/episodes`).then(res => {
        if (Array.isArray(res.data) && res.data.length > 0) {
          setCachedSeries(cacheKeyAll, res.data);
        }
      }).catch(() => {});
    }
  } else if (type === 'comic' || extId.startsWith('cv_vol_') || extId.startsWith('cv_issue_') || extId.startsWith('metron_')) {
    // Intentionally skipped: Metron API enforces a strict 20 req/min limit.
    // Comics are loaded on-demand when the user clicks the card to open ItemDetailsModal.
    return;
  } else if (type === 'game') {
    const cacheKeyRel = `game_rel_${extId}`;
    if (!getCachedSeries(cacheKeyRel)) {
      apiClient.get(`/search/game/${extId}/relations`).then(res => {
        if (res.data) setCachedSeries(cacheKeyRel, res.data);
      }).catch(() => {});
    }
  } else if (type === 'manga') {
    const cacheKeyRel = `manga_rel_${extId}`;
    if (!getCachedSeries(cacheKeyRel)) {
      apiClient.get(`/search/manga/${extId}/relations`).then(res => {
        if (res.data) setCachedSeries(cacheKeyRel, res.data);
      }).catch(() => {});
    }
  } else if (type === 'movie') {
    if ((extId.startsWith('trakt_') || extId.startsWith('omdb_') || extId.startsWith('tt')) && (!item.description || !item.image_url)) {
      const cacheKeyMovie = `movie_${extId}`;
      if (!getCachedSeries(cacheKeyMovie)) {
        apiClient.get(`/search/movies/${extId}`).then(res => {
          if (res.data) setCachedSeries(cacheKeyMovie, res.data);
        }).catch(() => {
          // Store empty fallback so it does not retry failed external prefetch
          setCachedSeries(cacheKeyMovie, item || {});
        });
      }
    }
  }

  // Also prefetch reviews for the item in background
  if (type && extId) {
    const cacheKeyRev = `reviews_${type}_${extId}`;
    if (!getCachedSeries(cacheKeyRev)) {
      apiClient.get(`/reviews/${type}/${extId}`).then(res => {
        if (res.data) setCachedSeries(cacheKeyRev, res.data);
      }).catch(() => {});
    }
  }
};

export const prefetchRoute = (route: string) => {
  const now = Date.now();
  const lastFetch = prefetchTimers[route] || 0;
  if (now - lastFetch < CACHE_TTL_MS) {
    return; // Already freshly cached
  }
  prefetchTimers[route] = now;

  switch (route) {
    case '/search':
    case '/explore': {
      // Prefetch explore recommendations and lightweight shelf items
      Promise.allSettled([
        apiClient.get('/search/explore/tabs'),
        apiClient.get('/library/shelf')
      ]).then(([expRes, shelfRes]) => {
        if (expRes.status === 'fulfilled' && expRes.value.data) {
          sessionStorage.setItem('pathd_explore_cache', JSON.stringify(expRes.value.data));
        }
        if (shelfRes.status === 'fulfilled' && Array.isArray(shelfRes.value.data)) {
          const serialized = JSON.stringify(shelfRes.value.data);
          try {
            localStorage.setItem('pathd_shelf_cache', serialized);
            sessionStorage.setItem('pathd_shelf_cache', serialized);
          } catch (_) {}
        }
      }).catch(() => {});
      break;
    }
    case '/social': {
      // Prefetch primary social feed (following + discover)
      Promise.allSettled([
        apiClient.get('/social/feed/following'),
        apiClient.get('/social/feed/discover')
      ]).then(([followingRes, discoverRes]) => {
        if (followingRes.status === 'fulfilled' && Array.isArray(followingRes.value.data)) {
          const serialized = JSON.stringify(followingRes.value.data);
          try {
            sessionStorage.setItem('pathd_social_feed_following', serialized);
            localStorage.setItem('pathd_social_feed_following', serialized);
          } catch (_) {}
        }
        if (discoverRes.status === 'fulfilled' && Array.isArray(discoverRes.value.data)) {
          const serialized = JSON.stringify(discoverRes.value.data);
          try {
            sessionStorage.setItem('pathd_social_feed_discover', serialized);
            localStorage.setItem('pathd_social_feed_discover', serialized);
          } catch (_) {}
        }
      }).catch(() => {});
      break;
    }
    case '/profile': {
      // Prefetch profile and library
      Promise.allSettled([
        apiClient.get('/users/me'),
        apiClient.get('/library/'),
        apiClient.get('/users/me/activity')
      ]).then(([meRes, libRes, actRes]) => {
        if (meRes.status === 'fulfilled') sessionStorage.setItem('pathd_me_cache', JSON.stringify(meRes.value.data));
        if (libRes.status === 'fulfilled') sessionStorage.setItem('pathd_lib_cache', JSON.stringify(libRes.value.data));
        if (actRes.status === 'fulfilled') sessionStorage.setItem('pathd_act_cache', JSON.stringify(actRes.value.data));
      }).catch(() => {});
      break;
    }
    case '/guides': {
      Promise.allSettled([
        apiClient.get('/lists/explore'),
        apiClient.get('/users/me')
      ]).then(([guidesRes, meRes]) => {
        if (guidesRes.status === 'fulfilled' && guidesRes.value.data) {
          try {
            sessionStorage.setItem('pathd_guides_explore_cache', JSON.stringify(guidesRes.value.data));
          } catch (_) {}
        }
        if (meRes.status === 'fulfilled' && meRes.value.data) {
          try {
            sessionStorage.setItem('pathd_me_cache', JSON.stringify(meRes.value.data));
          } catch (_) {}
        }
      }).catch(() => {});
      break;
    }
    case '/': {
      // Prefetch home dashboard data
      Promise.allSettled([
        apiClient.get('/library/'),
        apiClient.get('/users/me/up-next'),
        apiClient.get('/users/me/feed/guides-updates')
      ]).then(([libRes, upNextRes, updatesRes]) => {
        if (libRes.status === 'fulfilled') sessionStorage.setItem('pathd_lib_cache', JSON.stringify(libRes.value.data));
        if (upNextRes.status === 'fulfilled') sessionStorage.setItem('pathd_upnext_cache', JSON.stringify(upNextRes.value.data));
        if (updatesRes.status === 'fulfilled') sessionStorage.setItem('pathd_updates_cache', JSON.stringify(updatesRes.value.data));
      }).catch(() => {});
      break;
    }
    case '/settings': {
      try {
        import('../pages/Settings');
      } catch (_) {}
      break;
    }
    case '/import': {
      try {
        import('../pages/ImportLibrary');
      } catch (_) {}
      break;
    }
    default:
      break;
  }
};

/**
 * Runs idle warm-up 1s after app initialization
 */
export const initGlobalPrefetch = () => {
  if (typeof window === 'undefined') return;

  const runWarmup = () => {
    // 1. Immediately pre-warm the dynamic imports so JS modules are pre-compiled in memory
    try {
      import('../pages/Home');
      import('../pages/Social');
      import('../pages/Guides');
      import('../pages/Search');
      import('../pages/Profile');
      import('../pages/CreateGuide');
      import('../pages/Settings');
      import('../pages/ImportLibrary');
    } catch (_) {}

    // 2. Prefetch initial data
    setTimeout(() => {
      prefetchRoute('/search');
      setTimeout(() => prefetchRoute('/social'), 600);
      setTimeout(() => prefetchRoute('/profile'), 1200);
    }, 1000);
  };

  if ('requestIdleCallback' in window) {
    (window as any).requestIdleCallback(runWarmup);
  } else {
    setTimeout(runWarmup, 1000);
  }
};
