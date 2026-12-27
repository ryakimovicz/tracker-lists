import { apiClient } from '../api/client';
import { getCachedSeries, setCachedSeries } from './seriesCache';
import { sortComicIssues } from './comicOrder';

export interface BookGuideChapter {
  number: number;
  title?: string;
  external_id: string;
}

export interface GuideSeriesTarget {
  kind: 'series' | 'season' | 'extras' | 'comic_volume' | 'book_chapters' | 'manga_chapters';
  seriesId: string;
  seasonNumber?: number;
  bookChapters?: BookGuideChapter[];
  completesBook?: boolean;
}

export interface GuideEpisodeConfig {
  include_extras?: boolean;
  excluded_seasons?: number[];
  excluded_episode_ids?: string[];
  book_chapters?: BookGuideChapter[];
  completes_book?: boolean;
}

export function getBookChapterExternalId(workExternalId: string, chapterNum: number | string, itemType?: string): string {
  const prefix = String(itemType || '').toLowerCase() === 'manga' ? 'manga-ch' : 'book-ch';
  return `${prefix}-${String(workExternalId).trim()}-${String(chapterNum).trim()}`;
}

export function bookChaptersToGuideEpisodes(chapters: BookGuideChapter[]): GuideEpisode[] {
  return [...chapters]
    .sort((a, b) => Number(a.number) - Number(b.number))
    .map((ch) => ({
      id: ch.external_id,
      external_id: ch.external_id,
      season_number: 1,
      episode_number: Number(ch.number),
      name: ch.title || '',
    }));
}

export interface GuideEpisode {
  id: number | string;
  external_id: string;
  season_number: number;
  episode_number: number;
  issue_number?: string | number | null;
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

  // Individual episode or manual custom item — not expandable
  if (extId.startsWith('tvm-ep-') || extId.startsWith('manual-') || itemType === 'episode') {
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

  // Comic volume (not an individual comic issue)
  if (itemType === 'comic') {
    if (extId.startsWith('cv_issue_') || extId.startsWith('metron_issue_')) {
      return null;
    }
    return {
      kind: 'comic_volume',
      seriesId: extId,
    };
  }

  // Book or Manga with optional chapter breakdown
  if (itemType === 'book' || itemType === 'manga') {
    const rawChapters = Array.isArray(item.book_chapters)
      ? item.book_chapters
      : Array.isArray(item.episode_config?.book_chapters)
        ? item.episode_config.book_chapters
        : [];
    if (rawChapters.length > 0) {
      return {
        kind: 'book_chapters',
        seriesId: extId,
        bookChapters: rawChapters,
        completesBook: Boolean(item.completes_book ?? item.episode_config?.completes_book),
      };
    }
    if (itemType === 'manga' && !extId.startsWith('manga-ch-')) {
      return {
        kind: 'manga_chapters',
        seriesId: extId,
      };
    }
    return null;
  }

  return null;
}

export function getComicIssueExternalId(ep: any): string {
  if (ep?.external_id && String(ep.external_id).trim()) {
    return String(ep.external_id).trim();
  }
  const rawIdStr = String(ep?.id ?? '').trim();
  if (rawIdStr.startsWith('metron_') || rawIdStr.startsWith('cv_')) {
    return rawIdStr;
  }
  const stripped = rawIdStr.replace(/^(metron_issue_|cv_issue_|metron_|cv_)/, '');
  return `metron_issue_${stripped}`;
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

export async function fetchGuideSeriesEpisodes(
  seriesId: string,
  kind: GuideSeriesTarget['kind'] = 'series'
): Promise<GuideEpisode[]> {
  if (!seriesId) return [];
  const cleanId = String(seriesId).trim();

  if (kind === 'manga_chapters') {
    const cacheKey = `${cleanId}_manga_chapters_v1`;
    const cached = getCachedSeries(cacheKey);
    if (Array.isArray(cached)) {
      return cached;
    }

    const numericId = cleanId.replace(/^(?:manga_|anilist_)/, '');
    if (!/^\d+$/.test(numericId)) {
      return [];
    }

    const flightKey = `manga:${cleanId}`;
    const existing = inFlightRequests.get(flightKey);
    if (existing) return existing;

    const promise = apiClient
      .get(`/search/manga/${encodeURIComponent(numericId)}/relations`)
      .then((res) => {
        const total = Math.floor(Number(res.data?.chapters || 0));
        if (total <= 0) {
          setCachedSeries(cacheKey, []);
          return [];
        }
        const chapters: GuideEpisode[] = Array.from({ length: total }, (_, idx) => {
          const n = idx + 1;
          const eid = getBookChapterExternalId(cleanId, n, 'manga');
          return {
            id: eid,
            external_id: eid,
            season_number: 1,
            episode_number: n,
            name: '',
          };
        });
        setCachedSeries(cacheKey, chapters);
        return chapters;
      })
      .finally(() => {
        inFlightRequests.delete(flightKey);
      });

    inFlightRequests.set(flightKey, promise);
    return promise;
  }

  if (kind === 'comic_volume') {
    const cacheKey = `${cleanId}_comic_issues_v1`;
    const legacyKey = `${cleanId}_all_episodes`;
    const cached = getCachedSeries(cacheKey) || getCachedSeries(legacyKey);
    if (Array.isArray(cached) && cached.length > 0) {
      return normalizeComicIssues(cached);
    }

    const flightKey = `comic:${cleanId}`;
    const existing = inFlightRequests.get(flightKey);
    if (existing) return existing;

    const promise = apiClient
      .get(`/search/comic/volume/${encodeURIComponent(cleanId)}/issues`)
      .then((res) => {
        const raw = Array.isArray(res.data) ? res.data : [];
        if (raw.length > 0) {
          setCachedSeries(cacheKey, raw);
          setCachedSeries(legacyKey, raw);
        }
        return normalizeComicIssues(raw);
      })
      .finally(() => {
        inFlightRequests.delete(flightKey);
      });

    inFlightRequests.set(flightKey, promise);
    return promise;
  }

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

function normalizeComicIssues(rawList: any[]): GuideEpisode[] {
  const sorted = sortComicIssues(rawList);
  return sorted.map((ep: any, idx: number) => {
    const rawNum = ep.issue_number ?? ep.episode_number ?? null;
    const parsedNum = rawNum !== null && rawNum !== undefined && rawNum !== '' ? parseFloat(String(rawNum)) : idx + 1;
    return {
      id: ep.id ?? getComicIssueExternalId(ep),
      external_id: getComicIssueExternalId(ep),
      season_number: 1,
      episode_number: Number.isFinite(parsedNum) ? parsedNum : idx + 1,
      issue_number: rawNum !== null && rawNum !== undefined && String(rawNum).trim() !== '' ? rawNum : null,
      name: ep.name || ep.title || (rawNum ? `#${rawNum}` : `Issue #${idx + 1}`),
      air_date: ep.air_date || ep.store_date || ep.cover_date || null,
      still_path: ep.still_path || ep.image_url || ep.image || null,
    };
  });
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

  if (target.kind === 'manga_chapters') {
    return allEpisodes
      .filter((ep) => ignoreExclusions || !excludedEpIds.has(ep.external_id))
      .sort((a, b) => (a.episode_number || 0) - (b.episode_number || 0));
  }

  if (target.kind === 'comic_volume') {
    const filteredIssues = allEpisodes.filter((ep) => {
      if (!ignoreExclusions && excludedEpIds.has(ep.external_id)) return false;
      return true;
    });
    return sortComicIssues(filteredIssues);
  }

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
  const ext = String(ep.external_id || '');
  if (ext.startsWith('manga-ch-') || ext.startsWith('book-ch-')) {
    return language === 'es' ? `Cap. ${ep.episode_number}` : `Ch. ${ep.episode_number}`;
  }
  if (ep.issue_number !== undefined) {
    if (ep.issue_number !== null && String(ep.issue_number).trim() !== '') {
      return `#${ep.issue_number}`;
    }
    return language === 'es' ? 'Número' : 'Issue';
  }
  const s = String(ep.season_number).padStart(2, '0');
  const e = String(ep.episode_number).padStart(2, '0');
  if (ep.season_number === 0) {
    return language === 'es' ? `Extra ${ep.episode_number}` : `Extra ${ep.episode_number}`;
  }
  return language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
}
