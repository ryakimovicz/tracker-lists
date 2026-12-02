import { apiClient } from '../api/client';
import { getCachedSeries, setCachedSeries } from './seriesCache';

export interface GuideSeriesTarget {
  kind: 'series' | 'season' | 'extras';
  seriesId: string;
  seasonNumber?: number;
}

export interface GuideEpisodeConfig {
  include_extras?: boolean;
  excluded_seasons?: number[];
  excluded_episode_ids?: string[];
}

export interface GuideEpisode {
  id: number | string;
  external_id: string;
  season_number: number;
  episode_number: number;
  name: string;
  air_date?: string | null;
  still_path?: string | null;
  is_extra?: boolean;
  is_special?: boolean;
  is_significant_special?: boolean;
  ep_type?: string;
}

/**
 * Detects whether a guide item represents a full TV/Anime series, a specific season,
 * or an extras collection (i.e. expandable into episodes).
 * Returns null for individual episodes (tvm-ep-*), movies, books, comics, manga, or games.
 */
export function parseGuideSeriesTarget(item: any): GuideSeriesTarget | null {
  if (!item) return null;
  const itemType = String(item.item_type || '').toLowerCase();
  const extId = String(item.external_id || '').trim();
  if (!extId) return null;

  // Individual episode — not expandable
  if (extId.startsWith('tvm-ep-') || itemType === 'episode') {
    return null;
  }

  // Specific season: season-tvm_123-1 or season-123-1
  const seasonMatch = extId.match(/^season-(.+)-(\d+)$/);
  if (seasonMatch) {
    return {
      kind: 'season',
      seriesId: seasonMatch[1],
      seasonNumber: parseInt(seasonMatch[2], 10),
    };
  }

  // Extras bundle: extras-tvm_123
  const extrasMatch = extId.match(/^extras-(.+)$/);
  if (extrasMatch) {
    return {
      kind: 'extras',
      seriesId: extrasMatch[1],
      seasonNumber: 0,
    };
  }

  // Full series / anime
  if (itemType === 'series' || itemType === 'anime') {
    return {
      kind: 'series',
      seriesId: extId,
    };
  }

  return null;
}

export function getEpisodeExternalId(ep: { id: number | string; external_id?: string }): string {
  if (ep.external_id && String(ep.external_id).startsWith('tvm-ep-')) {
    return String(ep.external_id);
  }
  const raw = String(ep.id ?? '');
  return raw.startsWith('tvm-ep-') ? raw : `tvm-ep-${raw}`;
}

export function isExtraGuideEpisode(ep: any): boolean {
  if (!ep) return false;
  if (ep.is_extra || ep.ep_type === 'insignificant_special') return true;
  if (ep.season_number === 0 && !ep.is_significant_special && ep.ep_type !== 'significant_special') {
    return true;
  }
  return false;
}

export function isSignificantSpecialGuideEpisode(ep: any): boolean {
  if (!ep) return false;
  return Boolean(ep.is_significant_special || ep.ep_type === 'significant_special' || ep.is_special);
}

const inFlightRequests = new Map<string, Promise<GuideEpisode[]>>();

export async function fetchGuideSeriesEpisodes(seriesId: string): Promise<GuideEpisode[]> {
  if (!seriesId) return [];
  const cleanId = String(seriesId).trim();
  const cacheKey = `${cleanId}_all_episodes_v2`;
  const legacyKey = `${cleanId}_all_episodes`;
  const cached = getCachedSeries(cacheKey) || getCachedSeries(legacyKey);
  if (Array.isArray(cached) && cached.length > 0) {
    return normalizeEpisodes(cached);
  }

  const existing = inFlightRequests.get(cleanId);
  if (existing) return existing;

  const promise = apiClient
    .get(`/search/series/${encodeURIComponent(cleanId)}/episodes`)
    .then((res) => {
      const raw = Array.isArray(res.data) ? res.data : [];
      if (raw.length > 0) {
        setCachedSeries(cacheKey, raw);
        setCachedSeries(legacyKey, raw);
      }
      return normalizeEpisodes(raw);
    })
    .finally(() => {
      inFlightRequests.delete(cleanId);
    });

  inFlightRequests.set(cleanId, promise);
  return promise;
}

function normalizeEpisodes(rawList: any[]): GuideEpisode[] {
  return rawList.map((ep: any) => ({
    id: ep.id,
    external_id: getEpisodeExternalId(ep),
    season_number: typeof ep.season_number === 'number' ? ep.season_number : parseInt(ep.season_number || '1', 10),
    episode_number: typeof ep.episode_number === 'number' ? ep.episode_number : parseInt(ep.episode_number || '0', 10),
    name: ep.name || ep.episode_name || 'Untitled Episode',
    air_date: ep.air_date || ep.airdate || null,
    still_path: ep.still_path || ep.image_url || null,
    is_extra: ep.is_extra,
    is_special: ep.is_special,
    is_significant_special: ep.is_significant_special,
    ep_type: ep.ep_type,
  }));
}

/**
 * Returns episodes sorted chronologically within each season (and seasons ascending, extras last).
 */
export function sortGuideEpisodes(episodes: GuideEpisode[]): GuideEpisode[] {
  return [...episodes].sort((a, b) => {
    const sA = a.season_number === 0 ? 9999 : a.season_number;
    const sB = b.season_number === 0 ? 9999 : b.season_number;
    if (sA !== sB) return sA - sB;
    if (a.air_date && b.air_date && a.air_date !== b.air_date) {
      return new Date(a.air_date).getTime() - new Date(b.air_date).getTime();
    }
    return (a.episode_number || 0) - (b.episode_number || 0);
  });
}

/**
 * Filters all fetched episodes of a series to the ones that belong to this guide item,
 * respecting target (full series vs. season vs. extras) and creator config
 * (include_extras, excluded_seasons, excluded_episode_ids).
 */
export function filterIncludedGuideEpisodes(
  allEpisodes: GuideEpisode[],
  target: GuideSeriesTarget,
  config?: GuideEpisodeConfig | null,
  ignoreExclusions = false
): GuideEpisode[] {
  const includeExtras = Boolean(config?.include_extras);
  const excludedSeasons = new Set<number>(ignoreExclusions ? [] : (config?.excluded_seasons || []));
  const excludedEpIds = new Set<string>(ignoreExclusions ? [] : (config?.excluded_episode_ids || []));

  const filtered = allEpisodes.filter((ep) => {
    const isExtra = isExtraGuideEpisode(ep);
    if (target.kind === 'extras') {
      if (!isExtra && ep.season_number !== 0) return false;
    } else if (target.kind === 'season') {
      if (ep.season_number !== target.seasonNumber) return false;
      if (isExtra && !includeExtras) return false;
    } else {
      // Full series: by default regular episodes + significant specials; extras only if include_extras is true
      if (isExtra && !includeExtras) return false;
    }

    if (!ignoreExclusions) {
      if (excludedSeasons.has(ep.season_number)) return false;
      if (excludedEpIds.has(ep.external_id)) return false;
    }
    return true;
  });

  return sortGuideEpisodes(filtered);
}

export function groupGuideEpisodesBySeason(episodes: GuideEpisode[]): Array<{ seasonNumber: number; episodes: GuideEpisode[] }> {
  const map = new Map<number, GuideEpisode[]>();
  for (const ep of episodes) {
    const s = ep.season_number;
    if (!map.has(s)) map.set(s, []);
    map.get(s)!.push(ep);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => (a === 0 ? 9999 : a) - (b === 0 ? 9999 : b))
    .map(([seasonNumber, eps]) => ({ seasonNumber, episodes: eps }));
}

export function formatEpisodeCode(ep: GuideEpisode, language: string): string {
  const s = String(ep.season_number).padStart(2, '0');
  const e = String(ep.episode_number).padStart(2, '0');
  if (ep.season_number === 0) {
    return language === 'es' ? `Extra ${ep.episode_number}` : `Extra ${ep.episode_number}`;
  }
  return language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
}
