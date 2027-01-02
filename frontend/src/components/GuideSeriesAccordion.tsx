import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight, Check, EyeOff, RotateCcw, Search, SkipForward, Tv, X } from 'lucide-react';
import { apiClient } from '../api/client';
import { showUndoToast } from '../utils/undoToast';
import {
  fetchGuideSeriesEpisodes,
  filterIncludedGuideEpisodes,
  formatEpisodeCode,
  getBookChapterExternalId,
  groupGuideEpisodesBySeason,
  isExtraGuideEpisode,
  isSignificantSpecialGuideEpisode,
  parseGuideSeriesTarget,
  type BookGuideChapter,
  type GuideEpisode,
  type GuideEpisodeConfig,
} from '../utils/guideSeriesEpisodes';

const mangaApiChaptersCache = new Map<string, number>();

interface GuideSeriesAccordionProps {
  item: any;
  mode: 'editor' | 'viewer';
  language: string;
  isAuthenticated?: boolean;
  parentCompleted?: boolean;
  parentSkipped?: boolean;
  isLastChapterOfParent?: boolean;
  onUpdateConfig?: (nextConfig: GuideEpisodeConfig) => void;
  onSyncParentCompleted?: (completed: boolean) => void;
  onPartialDoneChange?: (isPartialDone: boolean) => void;
}

export const GuideSeriesAccordion: React.FC<GuideSeriesAccordionProps> = ({
  item,
  mode,
  language,
  isAuthenticated = false,
  parentCompleted = false,
  parentSkipped = false,
  isLastChapterOfParent = false,
  onUpdateConfig,
  onSyncParentCompleted,
  onPartialDoneChange,
}) => {
  const target = useMemo(() => parseGuideSeriesTarget(item), [item?.item_type, item?.external_id]);
  const targetSeriesId = target?.seriesId || '';
  const targetKind = target?.kind || '';
  const targetSeasonNumber = target?.seasonNumber;

  const [isExpanded, setIsExpanded] = useState(false);
  const [expandedSeasons, setExpandedSeasons] = useState<Record<number, boolean>>({});
  const [allEpisodes, setAllEpisodes] = useState<GuideEpisode[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [episodeProgress, setEpisodeProgress] = useState<Record<string, boolean>>({});
  const [skippedEpisodes, setSkippedEpisodes] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem('pathd_guide_skipped_eps_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore
    }
    return {};
  });
  const persistSkippedEpisodes = (nextMap: Record<string, boolean>) => {
    try {
      localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(nextMap));
    } catch {
      // ignore
    }
  };
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const EPISODES_PAGE_SIZE = 40;
  const [visibleCountBySeason, setVisibleCountBySeason] = useState<Record<number, number>>({});
  const [seasonFilterQuery, setSeasonFilterQuery] = useState<Record<number, string>>({});

  const config: GuideEpisodeConfig = useMemo(
    () => ({
      include_extras: Boolean(item?.include_extras),
      excluded_seasons: Array.isArray(item?.excluded_seasons) ? item.excluded_seasons : [],
      excluded_episode_ids: Array.isArray(item?.excluded_episode_ids) ? item.excluded_episode_ids : [],
    }),
    [item?.include_extras, item?.excluded_seasons, item?.excluded_episode_ids]
  );

  // Reset loaded episodes if the underlying series changes
  useEffect(() => {
    setAllEpisodes(null);
    setLoadError(false);
    setVisibleCountBySeason({});
    setSeasonFilterQuery({});
  }, [targetSeriesId]);

  // Fetch episodes on demand when expanded
  useEffect(() => {
    if (!targetSeriesId || !isExpanded || allEpisodes !== null) return;
    let cancelled = false;
    setIsLoading(true);
    setLoadError(false);
    fetchGuideSeriesEpisodes(targetSeriesId, targetKind || 'series')
      .then((eps) => {
        if (cancelled) return;
        setAllEpisodes(eps);
        // Auto-expand single season, comic volume, or season target
        if (targetKind === 'season' && targetSeasonNumber != null) {
          setExpandedSeasons({ [targetSeasonNumber]: true });
        } else if (targetKind === 'extras') {
          setExpandedSeasons({ 0: true });
        } else if (targetKind === 'comic_volume') {
          setExpandedSeasons({ 1: true });
        } else if (target) {
          const seasons = groupGuideEpisodesBySeason(
            filterIncludedGuideEpisodes(eps, target, config, mode === 'editor')
          );
          if (seasons.length === 1) {
            setExpandedSeasons({ [seasons[0].seasonNumber]: true });
          }
        }
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
      setIsLoading(false);
    };
  }, [targetSeriesId, targetKind, targetSeasonNumber, isExpanded, allEpisodes, retryTick]);

  const includedEpisodes = useMemo(() => {
    if (!target || !allEpisodes) return [];
    return filterIncludedGuideEpisodes(allEpisodes, target, config, false);
  }, [target, allEpisodes, config]);

  const editorVisibleEpisodes = useMemo(() => {
    if (!target || !allEpisodes) return [];
    return filterIncludedGuideEpisodes(allEpisodes, target, config, true);
  }, [target, allEpisodes, config]);

  const groupedSeasons = useMemo(() => {
    const list = mode === 'editor' ? editorVisibleEpisodes : includedEpisodes;
    return groupGuideEpisodesBySeason(list);
  }, [mode, editorVisibleEpisodes, includedEpisodes]);

  const completedCount = useMemo(() => {
    if (mode !== 'viewer' || includedEpisodes.length === 0) return 0;
    return includedEpisodes.filter((ep) => Boolean(episodeProgress[ep.external_id])).length;
  }, [mode, includedEpisodes, episodeProgress]);

  const hasExtrasAvailable = useMemo(() => {
    if (!allEpisodes || target?.kind !== 'series') return false;
    return allEpisodes.some((ep) => isExtraGuideEpisode(ep));
  }, [allEpisodes, target?.kind]);

  const progressVersionRef = React.useRef(0);
  const prevParentCompletedRef = React.useRef(parentCompleted);
  const pendingParentMarkRef = React.useRef(false);
  const prevParentSkippedRef = React.useRef(parentSkipped);
  const pendingParentSkipRef = React.useRef(false);

  // When parent card transitions to skipped/unskipped, cascade to all included episodes/issues
  useEffect(() => {
    if (mode !== 'viewer') return;
    const transitionedToSkipped = !prevParentSkippedRef.current && parentSkipped;
    const transitionedToUnskipped = prevParentSkippedRef.current && !parentSkipped;
    prevParentSkippedRef.current = parentSkipped;

    const applySkip = (flag: boolean) => {
      progressVersionRef.current += 1;
      const extIds = includedEpisodes.map((ep) => ep.external_id);
      setSkippedEpisodes((prev) => {
        const next: Record<string, boolean> = { ...prev };
        for (const id of extIds) {
          if (flag) next[id] = true;
          else delete next[id];
        }
        persistSkippedEpisodes(next);
        return next;
      });
      if (flag) {
        setEpisodeProgress((prev) => {
          const next = { ...prev };
          for (const id of extIds) {
            next[id] = false;
          }
          return next;
        });
      }
      if (isAuthenticated && extIds.length > 0) {
        apiClient.post('/lists/progress/bulk-set-episodes', {
          external_ids: extIds,
          completed: false,
          skipped: flag,
          item_type: target?.kind === 'comic_volume' ? 'comic' : (item?.item_type || 'series'),
        }).catch(() => {});
      }
    };

    if (transitionedToSkipped) {
      if (includedEpisodes.length === 0) {
        pendingParentSkipRef.current = true;
      } else {
        pendingParentSkipRef.current = false;
        applySkip(true);
      }
    } else if (transitionedToUnskipped) {
      pendingParentSkipRef.current = false;
      if (includedEpisodes.length > 0) {
        applySkip(false);
      }
    } else if (parentSkipped && pendingParentSkipRef.current && includedEpisodes.length > 0) {
      pendingParentSkipRef.current = false;
      applySkip(true);
    } else if (!parentSkipped) {
      pendingParentSkipRef.current = false;
    }
  }, [mode, parentSkipped, includedEpisodes, isAuthenticated, target?.kind, item?.item_type]);

  // When parent card transitions to completed, mark all included episodes/issues immediately
  useEffect(() => {
    if (mode !== 'viewer') return;
    const transitionedToCompleted = !prevParentCompletedRef.current && parentCompleted;
    const transitionedToUncompleted = prevParentCompletedRef.current && !parentCompleted;
    prevParentCompletedRef.current = parentCompleted;

    if (transitionedToCompleted) {
      if (includedEpisodes.length === 0) {
        pendingParentMarkRef.current = true;
      } else {
        pendingParentMarkRef.current = false;
        progressVersionRef.current += 1;
        setEpisodeProgress((prev) => {
          const next = { ...prev };
          for (const ep of includedEpisodes) {
            next[ep.external_id] = true;
          }
          return next;
        });
        setSkippedEpisodes((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const ep of includedEpisodes) {
            if (next[ep.external_id]) {
              delete next[ep.external_id];
              changed = true;
            }
          }
          if (changed) persistSkippedEpisodes(next);
          return changed ? next : prev;
        });
      }
    } else if (transitionedToUncompleted) {
      pendingParentMarkRef.current = false;
    } else if (parentCompleted && pendingParentMarkRef.current && includedEpisodes.length > 0) {
      pendingParentMarkRef.current = false;
      progressVersionRef.current += 1;
      setEpisodeProgress((prev) => {
        const next = { ...prev };
        for (const ep of includedEpisodes) {
          next[ep.external_id] = true;
        }
        return next;
      });
    } else if (!parentCompleted) {
      pendingParentMarkRef.current = false;
    }
  }, [mode, parentCompleted, includedEpisodes]);

  useEffect(() => {
    if (mode !== 'viewer' || !onPartialDoneChange || includedEpisodes.length === 0) return;
    if (Object.keys(episodeProgress).length === 0) return;
    let doneCount = 0;
    let skippedCount = 0;
    for (const ep of includedEpisodes) {
      if (episodeProgress[ep.external_id]) doneCount += 1;
      else if (skippedEpisodes[ep.external_id]) skippedCount += 1;
    }
    const isAllResolvedWithSkips =
      doneCount > 0 &&
      skippedCount > 0 &&
      doneCount + skippedCount === includedEpisodes.length;
    onPartialDoneChange(isAllResolvedWithSkips);
  }, [mode, includedEpisodes, episodeProgress, skippedEpisodes, onPartialDoneChange]);

  // Fetch user's episode completion state in viewer mode once episodes are loaded
  useEffect(() => {
    if (mode !== 'viewer' || !isAuthenticated || !allEpisodes || includedEpisodes.length === 0) return;
    let cancelled = false;
    const versionAtStart = progressVersionRef.current;
    const extIds = includedEpisodes.map((ep) => ep.external_id);
    Promise.all([
      apiClient.post('/users/me/progress/bulk-check', { external_ids: extIds }),
      apiClient.post('/users/me/progress/bulk-check', { external_ids: extIds, only_skipped: true }),
    ])
      .then(([compRes, skipRes]) => {
        if (cancelled) return;
        if (progressVersionRef.current !== versionAtStart) return;
        if (compRes.data) {
          setEpisodeProgress((prev) => ({ ...prev, ...compRes.data }));
        }
        if (skipRes.data && typeof skipRes.data === 'object') {
          setSkippedEpisodes((prev) => {
            const next: Record<string, boolean> = { ...prev };
            let changed = false;
            for (const [id, isSk] of Object.entries(skipRes.data as Record<string, boolean>)) {
              if (isSk && !next[id]) {
                next[id] = true;
                changed = true;
              } else if (!isSk && next[id]) {
                delete next[id];
                changed = true;
              }
            }
            if (changed) {
              persistSkippedEpisodes(next);
            }
            return changed ? next : prev;
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mode, isAuthenticated, allEpisodes, includedEpisodes.length]);

  // Sync live when parent series/season card is toggled in ViewGuide
  useEffect(() => {
    if (mode !== 'viewer') return;
    const handleProgressUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ externalIds?: string[]; completed?: boolean; skipped?: boolean }>).detail;
      if (!detail || !Array.isArray(detail.externalIds) || typeof detail.completed !== 'boolean') return;
      progressVersionRef.current += 1;
      const flag = detail.completed;
      setEpisodeProgress((prev) => {
        const next = { ...prev };
        for (const id of detail.externalIds!) {
          next[id] = flag;
        }
        return next;
      });
      if (detail.skipped === true) {
        setSkippedEpisodes((prev) => {
          const next = { ...prev };
          for (const id of detail.externalIds!) {
            next[id] = true;
          }
          persistSkippedEpisodes(next);
          return next;
        });
      } else if (flag) {
        setSkippedEpisodes((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const id of detail.externalIds!) {
            if (next[id]) {
              delete next[id];
              changed = true;
            }
          }
          if (changed) persistSkippedEpisodes(next);
          return changed ? next : prev;
        });
      }
    };
    window.addEventListener('progress-updated', handleProgressUpdated);
    return () => window.removeEventListener('progress-updated', handleProgressUpdated);
  }, [mode]);

  const itemTypeLower = String(item?.item_type || '').toLowerCase();
  const isMangaItem = itemTypeLower === 'manga';
  const isBookItem = itemTypeLower === 'book' || isMangaItem;
  const chapterWorkType: 'book' | 'manga' = isMangaItem ? 'manga' : 'book';
  const chapterAccent = isMangaItem ? 'var(--color-manga, #3b82f6)' : 'var(--color-book, #10b981)';
  const bookChapters: BookGuideChapter[] = useMemo(() => {
    if (!isBookItem) return [];
    const raw = Array.isArray(item?.book_chapters)
      ? item.book_chapters
      : Array.isArray(item?.episode_config?.book_chapters)
        ? item.episode_config.book_chapters
        : [];
    return [...raw].sort((a: BookGuideChapter, b: BookGuideChapter) => Number(a.number) - Number(b.number));
  }, [isBookItem, item?.book_chapters, item?.episode_config?.book_chapters]);
  const completesBook = Boolean(item?.completes_book ?? item?.episode_config?.completes_book);
  const isIndividualChapterItem = /^(book|manga)-ch-/.test(String(item?.external_id || ''));
  const mangaParentExtId = useMemo(() => {
    if (!isMangaItem) return '';
    const ext = String(item?.external_id || '');
    const m = ext.match(/^manga-ch-(.+)-(\d+(?:\.\d+)?)$/);
    return m ? m[1] : ext;
  }, [isMangaItem, item?.external_id]);
  const inlineTotalChapters = Math.floor(
    Number(item?.total_chapters || item?.episode_config?.total_chapters || 0)
  );
  const [apiMangaChapters, setApiMangaChapters] = useState<number | null>(() => {
    if (!isMangaItem) return 0;
    if (inlineTotalChapters > 0) return inlineTotalChapters;
    if (mangaParentExtId && mangaApiChaptersCache.has(mangaParentExtId)) {
      return mangaApiChaptersCache.get(mangaParentExtId)!;
    }
    return null;
  });

  useEffect(() => {
    const shouldCheckEditor =
      mode === 'editor' &&
      isMangaItem &&
      Boolean(mangaParentExtId) &&
      (bookChapters.length > 0 || (isIndividualChapterItem && isLastChapterOfParent));
    const shouldCheckViewer =
      mode === 'viewer' &&
      isMangaItem &&
      Boolean(mangaParentExtId) &&
      !isIndividualChapterItem &&
      bookChapters.length === 0;
    if (!shouldCheckEditor && !shouldCheckViewer) {
      return;
    }
    if (inlineTotalChapters > 0) {
      setApiMangaChapters(inlineTotalChapters);
      return;
    }
    if (mangaApiChaptersCache.has(mangaParentExtId)) {
      setApiMangaChapters(mangaApiChaptersCache.get(mangaParentExtId)!);
      return;
    }
    const cleanId = mangaParentExtId.replace(/^(?:manga_|anilist_)/, '');
    if (!/^\d+$/.test(cleanId)) {
      mangaApiChaptersCache.set(mangaParentExtId, 0);
      setApiMangaChapters(0);
      return;
    }
    let cancelled = false;
    apiClient
      .get(`/search/manga/${cleanId}/relations`)
      .then((res) => {
        const ch = Math.floor(Number(res.data?.chapters || 0));
        mangaApiChaptersCache.set(mangaParentExtId, ch);
        if (!cancelled) setApiMangaChapters(ch);
      })
      .catch(() => {
        if (!cancelled) setApiMangaChapters(0);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, isMangaItem, mangaParentExtId, inlineTotalChapters, bookChapters.length, isIndividualChapterItem, isLastChapterOfParent]);

  const hideMangaCompletesCheckbox = isMangaItem && (apiMangaChapters === null || apiMangaChapters > 0);

  // Load book chapter progress when expanded in viewer mode
  useEffect(() => {
    if (!isBookItem || mode !== 'viewer' || !isAuthenticated || bookChapters.length === 0) return;
    let cancelled = false;
    apiClient
      .post('/users/me/progress/bulk-check', {
        external_ids: bookChapters.map((c) => c.external_id),
        include_skipped: true,
      })
      .then((res) => {
        if (!cancelled && res.data) {
          setEpisodeProgress(res.data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isBookItem, mode, isAuthenticated, bookChapters.length, item?.id]);

  if (isBookItem) {
    const isIndividualChapter = /^(book|manga)-ch-/.test(String(item?.external_id || ''));
    const canExpandFullManga =
      mode === 'viewer' && isMangaItem && bookChapters.length === 0 && !isIndividualChapter && apiMangaChapters !== null && apiMangaChapters > 0;
    if (bookChapters.length === 0 && !canExpandFullManga) {
      if (mode === 'editor' && isIndividualChapter && isLastChapterOfParent && !hideMangaCompletesCheckbox) {
        const isEs = language === 'es';
        return (
          <div
            style={{
              marginTop: '0.35rem',
              paddingTop: '0.35rem',
              borderTop: '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontSize: '0.74rem',
                fontWeight: 600,
                color: completesBook ? chapterAccent : 'var(--text-secondary)',
                cursor: 'pointer',
                padding: '0.2rem 0.5rem',
                borderRadius: 6,
                border: `1px solid ${completesBook ? chapterAccent : 'var(--border-color)'}`,
                background: completesBook ? 'rgba(16, 185, 129, 0.12)' : 'rgba(255,255,255,0.03)',
                userSelect: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={completesBook}
                onChange={(e) => onUpdateConfig?.({ ...config, completes_book: e.target.checked })}
                style={{ accentColor: chapterAccent, cursor: 'pointer', margin: 0 }}
              />
              <span>
                {isMangaItem
                  ? (isEs ? 'Completa el manga' : 'Completes the manga')
                  : (isEs ? 'Completa el libro' : 'Completes the book')}
              </span>
            </label>
          </div>
        );
      }
      return null;
    }
    const isEs = language === 'es';
    if (bookChapters.length === 0) {
      // Full manga in viewer mode falls through to the main target accordion below
    } else {

    const handleUpdateChapter = (oldExtId: string, nextNumRaw: string, nextTitleRaw?: string) => {
      const targetCh = bookChapters.find((c) => c.external_id === oldExtId);
      if (!targetCh) return;
      const parsedNum = Number(nextNumRaw);
      const finalNum = Number.isFinite(parsedNum) && parsedNum > 0 ? parsedNum : targetCh.number;
      const nextExtId = getBookChapterExternalId(item.external_id || item.id, finalNum, chapterWorkType);
      const nextTitle = nextTitleRaw !== undefined ? (nextTitleRaw.trim() || undefined) : targetCh.title;
      const nextList = bookChapters
        .map((c) => (c.external_id === oldExtId ? { ...c, number: finalNum, title: nextTitle, external_id: nextExtId } : c))
        .sort((a, b) => Number(a.number) - Number(b.number));
      onUpdateConfig?.({ ...config, book_chapters: nextList, completes_book: completesBook });
    };

    const handleRemoveChapter = (extId: string) => {
      const nextList = bookChapters.filter((c) => c.external_id !== extId);
      onUpdateConfig?.({
        ...config,
        book_chapters: nextList,
        completes_book: nextList.length > 0 ? completesBook : false,
      });
    };

    const handleToggleCompletesBook = (checked: boolean) => {
      onUpdateConfig?.({ ...config, book_chapters: bookChapters, completes_book: checked });
    };

    const handleToggleBookChapter = async (ch: BookGuideChapter) => {
      if (!isAuthenticated || busyKey) return;
      const wasDone = Boolean(episodeProgress[ch.external_id]);
      const targetDone = !wasDone;
      const nextProg = { ...episodeProgress, [ch.external_id]: targetDone };
      setEpisodeProgress(nextProg);
      setBusyKey(ch.external_id);
      const allDone = bookChapters.every((c) => Boolean(nextProg[c.external_id]));
      try {
        await apiClient.post('/lists/progress/bulk-set-episodes', {
          external_ids: [ch.external_id],
          completed: targetDone,
          item_type: chapterWorkType,
          title: `${item.title} - Cap. ${ch.number}`,
          parent_external_id: String(item.external_id || ''),
          parent_title: String(item.title || ''),
          parent_image_url: item.image_url || undefined,
          completes_book: Boolean(targetDone && completesBook && allDone),
        });
        if (onSyncParentCompleted) {
          if (allDone && !parentCompleted) onSyncParentCompleted(true);
          else if (!allDone && parentCompleted) onSyncParentCompleted(false);
        }
        window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: [ch.external_id] } }));
      } catch (err) {
        console.error('Failed to update book chapter progress', err);
        setEpisodeProgress(episodeProgress);
      } finally {
        setBusyKey(null);
      }
    };

    const handleSkipBookChapter = async (ch: BookGuideChapter) => {
      if (!isAuthenticated || busyKey) return;
      const wasSkipped = Boolean(skippedEpisodes[ch.external_id]);
      const nextSkipVal = !wasSkipped;
      const nextSkipped = { ...skippedEpisodes, [ch.external_id]: nextSkipVal };
      setSkippedEpisodes(nextSkipped);
      try {
        localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(nextSkipped));
      } catch {}
      setBusyKey(ch.external_id);
      try {
        await apiClient.post('/lists/progress/bulk-set-episodes', {
          external_ids: [ch.external_id],
          completed: false,
          skipped: nextSkipVal,
          item_type: chapterWorkType,
        });
        window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: [ch.external_id] } }));
      } catch {
        setSkippedEpisodes(skippedEpisodes);
      } finally {
        setBusyKey(null);
      }
    };

    const doneCount = bookChapters.filter((c) => Boolean(episodeProgress[c.external_id])).length;

    return (
      <div
        className="guide-series-accordion"
        onClick={(e) => e.stopPropagation()}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.45rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="guide-series-accordion-toggle"
            onClick={(e) => {
              e.stopPropagation();
              setIsExpanded((prev) => !prev);
            }}
            style={{
              background: 'transparent',
              border: 'none',
              padding: '0.25rem 0',
              color: 'var(--text-secondary)',
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              width: 'fit-content',
            }}
          >
            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <BookOpen size={13} style={{ opacity: 0.85 }} />
            <span>{isEs ? 'Capítulos' : 'Chapters'}</span>
            {bookChapters.length > 0 && (
              <span
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  padding: '0.08rem 0.4rem',
                  borderRadius: '6px',
                  background: 'rgba(255,255,255,0.06)',
                  color: mode === 'viewer' && doneCount === bookChapters.length ? '#10b981' : 'var(--text-secondary)',
                }}
              >
                {mode === 'viewer' ? `${doneCount}/${bookChapters.length}` : bookChapters.length}
              </span>
            )}
          </button>

          {mode === 'editor' && !hideMangaCompletesCheckbox && (
            <label
              onClick={(e) => e.stopPropagation()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                fontSize: '0.76rem',
                fontWeight: 600,
                padding: '0.18rem 0.5rem',
                borderRadius: '6px',
                border: completesBook ? `1px solid ${chapterAccent}` : '1px solid var(--border-color)',
                background: completesBook ? `color-mix(in srgb, ${chapterAccent} 14%, transparent)` : 'transparent',
                color: completesBook ? chapterAccent : 'var(--text-secondary)',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={completesBook}
                onChange={(e) => handleToggleCompletesBook(e.target.checked)}
                style={{ accentColor: chapterAccent, cursor: 'pointer', margin: 0 }}
              />
              <span>
                {isMangaItem
                  ? (isEs ? 'Completa el manga' : 'Completes the manga')
                  : (isEs ? 'Completa el libro' : 'Completes the book')}
              </span>
            </label>
          )}
        </div>

        {isExpanded && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', paddingLeft: '0.4rem' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem' }}>
              {bookChapters.map((ch) => {
                const isDone = Boolean(episodeProgress[ch.external_id]);
                const isSkip = Boolean(skippedEpisodes[ch.external_id]);
                return (
                  <div
                    key={ch.external_id}
                    className={`guide-book-chapter-row${mode === 'viewer' && isAuthenticated ? ' has-actions' : ''}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                      padding: mode === 'viewer' && isAuthenticated ? '0 0 0 0.65rem' : '0.35rem 0.55rem',
                      borderRadius: '8px',
                      background: isDone ? 'rgba(16, 185, 129, 0.08)' : 'rgba(255,255,255,0.03)',
                      border: '1px solid var(--border-color)',
                      fontSize: '0.83rem',
                      overflow: 'hidden',
                    }}
                  >
                    {mode === 'editor' ? (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1, minWidth: 0 }}>
                          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                            {isEs ? 'Cap.' : 'Ch.'}
                          </span>
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={ch.number}
                            onChange={(e) => handleUpdateChapter(ch.external_id, e.target.value, undefined)}
                            className="input-field"
                            style={{ width: '64px', padding: '0.22rem 0.4rem', fontSize: '0.8rem' }}
                          />
                          <input
                            type="text"
                            value={ch.title || ''}
                            onChange={(e) => handleUpdateChapter(ch.external_id, String(ch.number), e.target.value)}
                            placeholder={isEs ? 'Nombre del capítulo (opcional)' : 'Chapter title (optional)'}
                            className="input-field"
                            style={{ flex: 1, minWidth: '120px', padding: '0.22rem 0.5rem', fontSize: '0.8rem' }}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveChapter(ch.external_id)}
                          title={isEs ? 'Quitar capítulo' : 'Remove chapter'}
                          style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '0.15rem', display: 'flex', flexShrink: 0 }}
                        >
                          <X size={14} />
                        </button>
                      </>
                    ) : (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0, flex: 1 }}>
                          <span style={{ fontWeight: 700, color: isDone ? '#10b981' : 'var(--text-primary)', flexShrink: 0 }}>
                            {isEs ? `Cap. ${ch.number}` : `Ch. ${ch.number}`}
                          </span>
                          {ch.title && (
                            <span style={{ color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {ch.title}
                            </span>
                          )}
                        </div>
                        {isAuthenticated && (
                        <div className="view-guide-progress-actions is-accordion-row">
                          <button
                            type="button"
                            className={`view-guide-progress-btn is-skip${isSkip ? ' is-active' : ''}`}
                            disabled={busyKey === ch.external_id}
                            onClick={() => handleSkipBookChapter(ch)}
                            title={isSkip ? (isEs ? 'Quitar salto' : 'Unskip') : (isEs ? 'Saltear' : 'Skip')}
                            aria-label={isSkip ? (isEs ? 'Quitar salto' : 'Unskip') : (isEs ? 'Saltear' : 'Skip')}
                          >
                            <SkipForward size={13} />
                          </button>
                          <button
                            type="button"
                            className={`view-guide-progress-btn is-check${isDone ? ' is-active' : ''}`}
                            disabled={busyKey === ch.external_id}
                            onClick={() => handleToggleBookChapter(ch)}
                            title={isDone ? (isEs ? 'Marcar como no leído' : 'Mark unread') : (isEs ? 'Marcar como leído' : 'Mark read')}
                            aria-label={isDone ? (isEs ? 'Marcar como no leído' : 'Mark unread') : (isEs ? 'Marcar como leído' : 'Mark read')}
                          >
                            <Check size={14} strokeWidth={2.75} />
                          </button>
                        </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
    }
  }

  if (!target) return null;

  const excludedSeasonsSet = new Set<number>(config.excluded_seasons || []);
  const excludedEpSet = new Set<string>(config.excluded_episode_ids || []);
  const excludedCount =
    (config.excluded_seasons?.length || 0) + (config.excluded_episode_ids?.length || 0);

  const toggleSeasonExpanded = (seasonNum: number) => {
    setExpandedSeasons((prev) => ({ ...prev, [seasonNum]: !prev[seasonNum] }));
  };

  // Editor handlers
  const handleToggleIncludeExtras = () => {
    if (!onUpdateConfig) return;
    onUpdateConfig({
      ...config,
      include_extras: !config.include_extras,
    });
  };

  const handleToggleExcludeSeason = (seasonNum: number) => {
    if (!onUpdateConfig) return;
    const next = new Set<number>(config.excluded_seasons || []);
    if (next.has(seasonNum)) next.delete(seasonNum);
    else next.add(seasonNum);
    onUpdateConfig({
      ...config,
      excluded_seasons: Array.from(next),
    });
  };

  const handleToggleExcludeEpisode = (extId: string) => {
    if (!onUpdateConfig) return;
    const next = new Set<string>(config.excluded_episode_ids || []);
    if (next.has(extId)) next.delete(extId);
    else next.add(extId);
    onUpdateConfig({
      ...config,
      excluded_episode_ids: Array.from(next),
    });
  };

  // Viewer handlers
  const handleToggleEpisodesSkip = async (eps: GuideEpisode[], targetSkipped: boolean, key: string) => {
    if (!isAuthenticated || eps.length === 0) return;
    const extIds = eps.map((e) => e.external_id);
    const prevSkipped = skippedEpisodes;
    const nextSkipped: Record<string, boolean> = { ...skippedEpisodes };
    extIds.forEach((id) => {
      if (targetSkipped) nextSkipped[id] = true;
      else delete nextSkipped[id];
    });
    setSkippedEpisodes(nextSkipped);
    persistSkippedEpisodes(nextSkipped);

    if (targetSkipped) {
      const nextProgress: Record<string, boolean> = { ...episodeProgress };
      let progressChanged = false;
      extIds.forEach((id) => {
        if (nextProgress[id]) {
          nextProgress[id] = false;
          progressChanged = true;
        }
      });
      if (progressChanged) {
        setEpisodeProgress(nextProgress);
      }
    }

    setBusyKey(key);
    try {
      await apiClient.post('/lists/progress/bulk-set-episodes', {
        external_ids: extIds,
        completed: false,
        skipped: targetSkipped,
        item_type: target.kind === 'manga_chapters' ? 'manga' : (target.kind === 'comic_volume' ? 'comic' : (item.item_type === 'anime' ? 'anime' : 'series')),
      });
      window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: extIds } }));
      if (eps.length > 0) {
        const snapshotSkipped = extIds.reduce<Record<string, boolean>>((acc, id) => {
          acc[id] = Boolean(prevSkipped[id]);
          return acc;
        }, {});
        const snapshotCompleted = extIds.reduce<Record<string, boolean>>((acc, id) => {
          acc[id] = Boolean(episodeProgress[id]);
          return acc;
        }, {});
        const msg = language === 'es'
          ? (targetSkipped ? (eps.length > 1 ? `Saltados ${eps.length} elementos` : 'Elemento saltado') : (eps.length > 1 ? `Skip quitado (${eps.length})` : 'Skip quitado'))
          : (targetSkipped ? (eps.length > 1 ? `Skipped ${eps.length} items` : 'Item skipped') : (eps.length > 1 ? `Unskipped ${eps.length} items` : 'Item unskipped'));
        showUndoToast(msg, async () => {
          const toSkip = extIds.filter((id) => snapshotSkipped[id]);
          const toMark = extIds.filter((id) => !snapshotSkipped[id] && snapshotCompleted[id]);
          const toClear = extIds.filter((id) => !snapshotSkipped[id] && !snapshotCompleted[id]);
          progressVersionRef.current += 1;
          setSkippedEpisodes((prev) => {
            const next = { ...prev };
            for (const id of extIds) {
              if (snapshotSkipped[id]) next[id] = true;
              else delete next[id];
            }
            persistSkippedEpisodes(next);
            return next;
          });
          setEpisodeProgress((prev) => {
            const next = { ...prev };
            for (const id of extIds) next[id] = Boolean(snapshotCompleted[id]);
            return next;
          });
          const itemType = target.kind === 'manga_chapters' ? 'manga' : (target.kind === 'comic_volume' ? 'comic' : (item.item_type === 'anime' ? 'anime' : 'series'));
          if (toSkip.length > 0) {
            await apiClient.post('/lists/progress/bulk-set-episodes', { external_ids: toSkip, completed: false, skipped: true, item_type: itemType });
          }
          if (toMark.length > 0) {
            await apiClient.post('/lists/progress/bulk-set-episodes', { external_ids: toMark, completed: true, skipped: false, item_type: itemType });
          }
          if (toClear.length > 0) {
            await apiClient.post('/lists/progress/bulk-set-episodes', { external_ids: toClear, completed: false, skipped: false, item_type: itemType });
          }
          window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: extIds } }));
        }, language);
      }
    } catch (err) {
      console.error('Failed to update skipped episodes', err);
      setSkippedEpisodes(prevSkipped);
      persistSkippedEpisodes(prevSkipped);
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleEpisodesProgress = async (eps: GuideEpisode[], targetCompleted: boolean, key: string) => {
    if (!isAuthenticated || eps.length === 0) return;
    const extIds = eps.map((e) => e.external_id);
    const optimisticNext: Record<string, boolean> = { ...episodeProgress };
    extIds.forEach((id) => {
      optimisticNext[id] = targetCompleted;
    });
    setEpisodeProgress(optimisticNext);

    // Marking as completed clears skipped state for those episodes
    if (targetCompleted) {
      const nextSkipped: Record<string, boolean> = { ...skippedEpisodes };
      let changed = false;
      extIds.forEach((id) => {
        if (nextSkipped[id]) {
          delete nextSkipped[id];
          changed = true;
        }
      });
      if (changed) {
        setSkippedEpisodes(nextSkipped);
        persistSkippedEpisodes(nextSkipped);
      }
    }

    setBusyKey(key);

    try {
      const isMangaCh = target.kind === 'manga_chapters';
      await apiClient.post('/lists/progress/bulk-set-episodes', {
        external_ids: extIds,
        completed: targetCompleted,
        item_type: isMangaCh ? 'manga' : (target.kind === 'comic_volume' ? 'comic' : (item.item_type === 'anime' ? 'anime' : 'series')),
        ...(isMangaCh ? {
          parent_external_id: String(item.external_id || ''),
          parent_title: String(item.title || ''),
          parent_image_url: item.image_url || undefined,
          total_chapters: includedEpisodes.length || undefined,
          title: eps.length === 1 ? `${item.title} - Cap. ${eps[0].episode_number}` : String(item.title || ''),
          completes_book: Boolean(targetCompleted && includedEpisodes.length > 0 && includedEpisodes.every((ep) => Boolean(optimisticNext[ep.external_id]))),
        } : {}),
      });

      // Sync parent guide item completion automatically
      if (onSyncParentCompleted && includedEpisodes.length > 0) {
        const allDone = includedEpisodes.every((ep) => Boolean(optimisticNext[ep.external_id]));
        if (allDone && !parentCompleted) {
          onSyncParentCompleted(true);
        } else if (!allDone && parentCompleted) {
          onSyncParentCompleted(false);
        }
      }

      window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: extIds } }));
      if (eps.length > 0) {
        const snapshotCompleted = extIds.reduce<Record<string, boolean>>((acc, id) => {
          acc[id] = Boolean(episodeProgress[id]);
          return acc;
        }, {});
        const snapshotSkipped = extIds.reduce<Record<string, boolean>>((acc, id) => {
          acc[id] = Boolean(skippedEpisodes[id]);
          return acc;
        }, {});
        const msg = language === 'es'
          ? (targetCompleted ? (eps.length > 1 ? `Marcados ${eps.length} elementos` : 'Marcado como visto') : (eps.length > 1 ? `Desmarcados ${eps.length} elementos` : 'Desmarcado'))
          : (targetCompleted ? (eps.length > 1 ? `Marked ${eps.length} items` : 'Marked as done') : (eps.length > 1 ? `Unmarked ${eps.length} items` : 'Unmarked'));
        showUndoToast(msg, async () => {
          const toMark = extIds.filter((id) => snapshotCompleted[id]);
          const toSkip = extIds.filter((id) => !snapshotCompleted[id] && snapshotSkipped[id]);
          const toClear = extIds.filter((id) => !snapshotCompleted[id] && !snapshotSkipped[id]);
          progressVersionRef.current += 1;
          setEpisodeProgress((prev) => {
            const next = { ...prev };
            for (const id of extIds) next[id] = Boolean(snapshotCompleted[id]);
            return next;
          });
          setSkippedEpisodes((prev) => {
            const next = { ...prev };
            for (const id of extIds) {
              if (snapshotSkipped[id]) next[id] = true;
              else delete next[id];
            }
            persistSkippedEpisodes(next);
            return next;
          });
          const itemType = target.kind === 'manga_chapters' ? 'manga' : (target.kind === 'comic_volume' ? 'comic' : (item.item_type === 'anime' ? 'anime' : 'series'));
          if (toMark.length > 0) {
            await apiClient.post('/lists/progress/bulk-set-episodes', { external_ids: toMark, completed: true, skipped: false, item_type: itemType });
          }
          if (toSkip.length > 0) {
            await apiClient.post('/lists/progress/bulk-set-episodes', { external_ids: toSkip, completed: false, skipped: true, item_type: itemType });
          }
          if (toClear.length > 0) {
            await apiClient.post('/lists/progress/bulk-set-episodes', { external_ids: toClear, completed: false, skipped: false, item_type: itemType });
          }
          window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: extIds } }));
        }, language);
      }
    } catch (err) {
      console.error('Failed to update guide episodes progress', err);
      // Rollback
      setEpisodeProgress(episodeProgress);
    } finally {
      setBusyKey(null);
    }
  };

  const isComicVolume = target.kind === 'comic_volume';
  const isMangaChapters = target.kind === 'manga_chapters';

  const toggleLabel =
    isComicVolume
      ? language === 'es'
        ? 'Números'
        : 'Issues'
      : isMangaChapters
      ? language === 'es'
        ? 'Capítulos'
        : 'Chapters'
      : target.kind === 'series'
      ? language === 'es'
        ? 'Temporadas y episodios'
        : 'Seasons & episodes'
      : target.kind === 'extras'
      ? language === 'es'
        ? 'Extras'
        : 'Extras'
      : language === 'es'
      ? 'Episodios'
      : 'Episodes';

  return (
    <div
      className="guide-series-accordion"
      onClick={(e) => e.stopPropagation()}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.45rem',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="guide-series-accordion-toggle"
          onClick={(e) => {
            e.stopPropagation();
            setIsExpanded((prev) => !prev);
          }}
          style={{
            background: 'transparent',
            border: 'none',
            padding: '0.25rem 0',
            color: 'var(--text-secondary)',
            fontSize: '0.85rem',
            fontWeight: 600,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
          }}
        >
          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {isComicVolume || isMangaChapters ? <BookOpen size={13} style={{ opacity: 0.85 }} /> : <Tv size={13} style={{ opacity: 0.8 }} />}
          <span>{toggleLabel}</span>
          {mode === 'viewer' && allEpisodes && includedEpisodes.length > 0 && (
            <span
              style={{
                fontSize: '0.7rem',
                fontWeight: 700,
                padding: '0.08rem 0.4rem',
                borderRadius: '6px',
                background:
                  completedCount === includedEpisodes.length
                    ? 'rgba(16, 185, 129, 0.18)'
                    : 'rgba(148, 163, 184, 0.16)',
                color:
                  completedCount === includedEpisodes.length
                    ? '#10b981'
                    : 'var(--text-secondary)',
              }}
            >
              {completedCount}/{includedEpisodes.length}
            </span>
          )}
          {mode === 'editor' && excludedCount > 0 && (
            <span
              style={{
                fontSize: '0.68rem',
                fontWeight: 600,
                padding: '0.06rem 0.38rem',
                borderRadius: '6px',
                background: 'rgba(245, 158, 11, 0.15)',
                color: '#f59e0b',
              }}
            >
              {excludedCount} {language === 'es' ? (excludedCount === 1 ? 'excluido' : 'excluidos') : 'excluded'}
            </span>
          )}
        </button>

        {mode === 'editor' && isExpanded && target.kind === 'series' && hasExtrasAvailable && (
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontSize: '0.73rem',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            <input
              type="checkbox"
              checked={Boolean(config.include_extras)}
              onChange={handleToggleIncludeExtras}
              style={{ accentColor: 'var(--accent-primary)', cursor: 'pointer' }}
            />
            <span>{language === 'es' ? 'Incluir extras' : 'Include extras'}</span>
          </label>
        )}
      </div>

      {isExpanded && (
        <div className="guide-series-accordion-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', paddingLeft: '0.35rem' }}>
          {isLoading ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', padding: '0.35rem 0' }}>
              {isComicVolume
                ? (language === 'es' ? 'Cargando números...' : 'Loading issues...')
                : isMangaChapters
                ? (language === 'es' ? 'Cargando capítulos...' : 'Loading chapters...')
                : (language === 'es' ? 'Cargando episodios...' : 'Loading episodes...')}
            </div>
          ) : loadError ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem', color: 'var(--text-secondary)', padding: '0.35rem 0' }}>
              <span>
                {isComicVolume
                  ? (language === 'es' ? 'No se pudieron cargar los números.' : 'Could not load issues.')
                  : isMangaChapters
                  ? (language === 'es' ? 'No se pudieron cargar los capítulos.' : 'Could not load chapters.')
                  : (language === 'es' ? 'No se pudieron cargar los episodios.' : 'Could not load episodes.')}
              </span>
              <button
                type="button"
                onClick={() => {
                  setAllEpisodes(null);
                  setLoadError(false);
                  setRetryTick((t) => t + 1);
                }}
                style={{
                  background: 'transparent',
                  border: '1px solid var(--border-color)',
                  borderRadius: '6px',
                  padding: '0.15rem 0.5rem',
                  fontSize: '0.72rem',
                  color: 'var(--accent-primary)',
                  cursor: 'pointer',
                }}
              >
                {language === 'es' ? 'Reintentar' : 'Retry'}
              </button>
            </div>
          ) : groupedSeasons.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', padding: '0.35rem 0' }}>
              {isComicVolume
                ? (language === 'es' ? 'No se encontraron números.' : 'No issues found.')
                : isMangaChapters
                ? (language === 'es' ? 'No se encontraron capítulos.' : 'No chapters found.')
                : (language === 'es' ? 'No se encontraron episodios.' : 'No episodes found.')}
            </div>
          ) : (
            groupedSeasons.map(({ seasonNumber, episodes }) => {
              const isSeasonExcluded = mode === 'editor' && excludedSeasonsSet.has(seasonNumber);
              const isSingleDirectSeason =
                target.kind === 'season' || target.kind === 'extras' || target.kind === 'comic_volume' || target.kind === 'manga_chapters';
              const isSeasonOpen = isSingleDirectSeason || Boolean(expandedSeasons[seasonNumber]);
              const seasonLabel =
                seasonNumber === 0
                  ? language === 'es'
                    ? 'Extras'
                    : 'Extras'
                  : language === 'es'
                  ? `Temporada ${seasonNumber}`
                  : `Season ${seasonNumber}`;

              const seasonCompletedCount =
                mode === 'viewer'
                  ? episodes.filter((ep) => Boolean(episodeProgress[ep.external_id])).length
                  : 0;
              const seasonSkippedCount =
                mode === 'viewer'
                  ? episodes.filter((ep) => Boolean(skippedEpisodes[ep.external_id])).length
                  : 0;
              const isSeasonAllCompleted =
                mode === 'viewer' && episodes.length > 0 && seasonCompletedCount === episodes.length;
              const isSeasonAllResolvedWithSkips =
                mode === 'viewer' &&
                episodes.length > 0 &&
                !isSeasonAllCompleted &&
                seasonCompletedCount > 0 &&
                seasonSkippedCount > 0 &&
                seasonCompletedCount + seasonSkippedCount === episodes.length;
              const isSeasonAllSkipped =
                mode === 'viewer' &&
                episodes.length > 0 &&
                episodes.every((ep) => Boolean(skippedEpisodes[ep.external_id]));

              return (
                <div
                  key={seasonNumber}
                  className="guide-series-season-group"
                  style={{
                    borderLeft: isSingleDirectSeason ? 'none' : '2px solid var(--border-color)',
                    paddingLeft: isSingleDirectSeason ? 0 : '0.6rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.3rem',
                    opacity: isSeasonExcluded ? 0.5 : (isSeasonAllSkipped ? 0.65 : 1),
                  }}
                >
                  {isSingleDirectSeason && !isComicVolume && mode === 'viewer' && isAuthenticated && episodes.length > 1 && (
                    <div
                      className="guide-series-summary-row"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        padding: '0 0 0 0.65rem',
                        borderRadius: '7px',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--border-color)',
                        overflow: 'hidden',
                        minHeight: '34px',
                      }}
                    >
                      <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {seasonCompletedCount}/{episodes.length}{' '}
                        {isComicVolume
                          ? (language === 'es' ? 'números' : 'issues')
                          : isMangaChapters
                          ? (language === 'es' ? 'capítulos' : 'chapters')
                          : (language === 'es' ? 'episodios' : 'episodes')}
                      </span>
                      <div className="view-guide-progress-actions is-accordion-row">
                        <button
                          type="button"
                          className={`view-guide-progress-btn is-skip${isSeasonAllSkipped ? ' is-active' : ''}`}
                          disabled={busyKey === `season-${seasonNumber}`}
                          onClick={() =>
                            handleToggleEpisodesSkip(episodes, !isSeasonAllSkipped, `season-${seasonNumber}`)
                          }
                          title={
                            isSeasonAllSkipped
                              ? (language === 'es' ? 'Dejar de saltear todos' : 'Unskip all')
                              : (language === 'es' ? 'Saltear todos' : 'Skip all')
                          }
                          aria-label={
                            isSeasonAllSkipped
                              ? (language === 'es' ? 'Dejar de saltear todos' : 'Unskip all')
                              : (language === 'es' ? 'Saltear todos' : 'Skip all')
                          }
                        >
                          <SkipForward size={13} />
                        </button>
                        <button
                          type="button"
                          className={`view-guide-progress-btn is-check${isSeasonAllCompleted ? ' is-active' : ''}`}
                          disabled={busyKey === `season-${seasonNumber}`}
                          onClick={() =>
                            handleToggleEpisodesProgress(episodes, !isSeasonAllCompleted, `season-${seasonNumber}`)
                          }
                          title={
                            isSeasonAllCompleted
                              ? (language === 'es' ? 'Desmarcar todos' : 'Unmark all')
                              : (language === 'es' ? 'Marcar todos' : 'Mark all')
                          }
                          aria-label={
                            isSeasonAllCompleted
                              ? (language === 'es' ? 'Desmarcar todos' : 'Unmark all')
                              : (language === 'es' ? 'Marcar todos' : 'Mark all')
                          }
                        >
                          <Check size={14} strokeWidth={2.75} />
                        </button>
                      </div>
                    </div>
                  )}
                  {!isSingleDirectSeason && (
                    <div
                      className="guide-series-season-header"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        padding: '0.42rem 0.6rem',
                        borderRadius: '7px',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <button
                        type="button"
                        className="guide-series-season-title-btn"
                        onClick={() => toggleSeasonExpanded(seasonNumber)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: 0,
                          color: 'var(--text-primary)',
                          fontSize: '0.88rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.4rem',
                          textDecoration: isSeasonExcluded ? 'line-through' : 'none',
                        }}
                      >
                        {isSeasonOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        <span>{seasonLabel}</span>
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                          {mode === 'viewer'
                            ? `(${seasonCompletedCount}/${episodes.length})`
                            : `(${episodes.length})`}
                        </span>
                      </button>

                      {mode === 'editor' ? (
                        <button
                          type="button"
                          onClick={() => handleToggleExcludeSeason(seasonNumber)}
                          title={
                            isSeasonExcluded
                              ? language === 'es'
                                ? 'Restaurar temporada'
                                : 'Restore season'
                              : language === 'es'
                              ? 'Excluir temporada de la guía'
                              : 'Exclude season from guide'
                          }
                          style={{
                            background: 'transparent',
                            border: '1px solid var(--border-color)',
                            borderRadius: '6px',
                            padding: '0.28rem 0.65rem',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            color: isSeasonExcluded ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            flexShrink: 0,
                          }}
                        >
                          {isSeasonExcluded ? <RotateCcw size={14} /> : <EyeOff size={14} />}
                          <span>
                            {isSeasonExcluded
                              ? language === 'es'
                                ? 'Restaurar'
                                : 'Restore'
                              : language === 'es'
                              ? 'Excluir'
                              : 'Exclude'}
                          </span>
                        </button>
                      ) : isAuthenticated ? (
                        <div className="view-guide-progress-actions is-accordion-row">
                          <button
                            type="button"
                            className={`view-guide-progress-btn is-skip${isSeasonAllSkipped ? ' is-active' : ''}`}
                            disabled={busyKey === `season-${seasonNumber}`}
                            onClick={() =>
                              handleToggleEpisodesSkip(
                                episodes,
                                !isSeasonAllSkipped,
                                `season-${seasonNumber}`
                              )
                            }
                            title={
                              isSeasonAllSkipped
                                ? language === 'es'
                                  ? 'Dejar de saltear temporada'
                                  : 'Unskip season'
                                : language === 'es'
                                ? 'Saltear temporada'
                                : 'Skip season'
                            }
                            aria-label={
                              isSeasonAllSkipped
                                ? language === 'es'
                                  ? 'Dejar de saltear temporada'
                                  : 'Unskip season'
                                : language === 'es'
                                ? 'Saltear temporada'
                                : 'Skip season'
                            }
                          >
                            <SkipForward size={13} />
                          </button>
                          <button
                            type="button"
                            className={`view-guide-progress-btn is-check guide-series-season-check-btn${isSeasonAllCompleted ? ' is-active' : isSeasonAllResolvedWithSkips ? ' is-partial-done' : ''}`}
                            disabled={busyKey === `season-${seasonNumber}`}
                            onClick={() =>
                              handleToggleEpisodesProgress(
                                episodes,
                                !isSeasonAllCompleted,
                                `season-${seasonNumber}`
                              )
                            }
                            title={
                              isSeasonAllCompleted
                                ? language === 'es'
                                  ? 'Desmarcar temporada'
                                  : 'Unmark season'
                                : language === 'es'
                                ? 'Marcar temporada completa'
                                : 'Mark full season'
                            }
                            aria-label={
                              isSeasonAllCompleted
                                ? language === 'es'
                                  ? 'Desmarcar temporada'
                                  : 'Unmark season'
                                : language === 'es'
                                ? 'Marcar temporada completa'
                                : 'Mark full season'
                            }
                          >
                            <Check size={14} strokeWidth={2.75} />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {isSeasonOpen && !isSeasonExcluded && (() => {
                    const showQuickFilter = !isComicVolume && episodes.length > EPISODES_PAGE_SIZE;
                    const rawFilter = showQuickFilter ? (seasonFilterQuery[seasonNumber] || '').trim().toLowerCase() : '';
                    const filteredEps = rawFilter
                      ? episodes.filter((ep) => {
                          const codeStr = formatEpisodeCode(ep, language).toLowerCase();
                          const epNumStr = String(ep.episode_number ?? '');
                          const issueNumStr = ep.issue_number != null ? String(ep.issue_number).toLowerCase() : '';
                          const nameStr = (ep.name || '').toLowerCase();
                          return (
                            codeStr.includes(rawFilter) ||
                            epNumStr.includes(rawFilter) ||
                            issueNumStr.includes(rawFilter) ||
                            nameStr.includes(rawFilter)
                          );
                        })
                      : episodes;
                    const visibleLimit = visibleCountBySeason[seasonNumber] || EPISODES_PAGE_SIZE;
                    const displayedEps = filteredEps.slice(0, visibleLimit);
                    const hasMoreEps = filteredEps.length > displayedEps.length;
                    const remainingCount = filteredEps.length - displayedEps.length;

                    const loadMoreEps = () => {
                      setVisibleCountBySeason((prev) => ({
                        ...prev,
                        [seasonNumber]: (prev[seasonNumber] || EPISODES_PAGE_SIZE) + EPISODES_PAGE_SIZE,
                      }));
                    };

                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                        {showQuickFilter && (
                          <div
                            style={{
                              position: 'relative',
                              display: 'flex',
                              alignItems: 'center',
                            }}
                          >
                            <Search
                              size={13}
                              style={{
                                position: 'absolute',
                                left: '0.55rem',
                                color: 'var(--text-muted)',
                                pointerEvents: 'none',
                              }}
                            />
                            <input
                              type="text"
                              value={seasonFilterQuery[seasonNumber] || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSeasonFilterQuery((prev) => ({ ...prev, [seasonNumber]: val }));
                                setVisibleCountBySeason((prev) => ({ ...prev, [seasonNumber]: EPISODES_PAGE_SIZE }));
                              }}
                              placeholder={
                                isComicVolume
                                  ? (language === 'es' ? 'Filtrar por número o título...' : 'Filter by issue or title...')
                                  : isMangaChapters
                                  ? (language === 'es' ? 'Filtrar por capítulo...' : 'Filter by chapter...')
                                  : (language === 'es' ? 'Filtrar por episodio o título...' : 'Filter by episode or title...')
                              }
                              style={{
                                width: '100%',
                                padding: '0.32rem 1.8rem 0.32rem 1.75rem',
                                fontSize: '0.78rem',
                                borderRadius: '7px',
                                border: '1px solid var(--border-color)',
                                background: 'var(--bg-primary)',
                                color: 'var(--text-primary)',
                                outline: 'none',
                              }}
                            />
                            {seasonFilterQuery[seasonNumber] && (
                              <button
                                type="button"
                                onClick={() => setSeasonFilterQuery((prev) => ({ ...prev, [seasonNumber]: '' }))}
                                aria-label={language === 'es' ? 'Limpiar filtro' : 'Clear filter'}
                                style={{
                                  position: 'absolute',
                                  right: '0.35rem',
                                  background: 'transparent',
                                  border: 'none',
                                  color: 'var(--text-secondary)',
                                  cursor: 'pointer',
                                  padding: '0.15rem',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                }}
                              >
                                <X size={13} />
                              </button>
                            )}
                          </div>
                        )}
                        <div
                          className="guide-series-episodes-list"
                          onScroll={(e) => {
                            if (!hasMoreEps) return;
                            const el = e.currentTarget;
                            if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) {
                              loadMoreEps();
                            }
                          }}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.35rem',
                            maxHeight: '320px',
                            overflowY: 'auto',
                            paddingRight: '0.2rem',
                          }}
                        >
                          {displayedEps.length === 0 ? (
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', padding: '0.4rem 0.25rem' }}>
                              {language === 'es' ? 'Sin resultados para ese filtro.' : 'No matches for that filter.'}
                            </div>
                          ) : (
                          displayedEps.map((ep) => {
                        const isEpExcluded = mode === 'editor' && excludedEpSet.has(ep.external_id);
                        const isEpDone = mode === 'viewer' && Boolean(episodeProgress[ep.external_id]);
                        const isEpSkipped = mode === 'viewer' && Boolean(skippedEpisodes[ep.external_id]);
                        const isSpecial = isSignificantSpecialGuideEpisode(ep);
                        const isExtra = isExtraGuideEpisode(ep);
                        const code = formatEpisodeCode(ep, language);

                        return (
                          <div
                            key={ep.external_id}
                            className="guide-series-episode-row"
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '0.55rem',
                              padding: '0.45rem 0.6rem',
                              borderRadius: '7px',
                              background: 'var(--bg-primary)',
                              border: '1px solid var(--border-color)',
                              opacity: isEpExcluded ? 0.45 : (isEpSkipped ? 0.6 : 1),
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.45rem',
                                minWidth: 0,
                                flex: 1,
                              }}
                            >
                              <span
                                className="guide-series-episode-code"
                                style={{
                                  fontSize: '0.76rem',
                                  fontWeight: 700,
                                  color: 'var(--accent-primary)',
                                  flexShrink: 0,
                                }}
                              >
                                {code}
                              </span>
                              {isSpecial && (
                                <span
                                  style={{
                                    fontSize: '0.62rem',
                                    fontWeight: 700,
                                    padding: '0.04rem 0.3rem',
                                    borderRadius: '4px',
                                    background: 'rgba(234, 179, 8, 0.18)',
                                    color: '#eab308',
                                    flexShrink: 0,
                                  }}
                                >
                                  {language === 'es' ? 'Especial' : 'Special'}
                                </span>
                              )}
                              {isExtra && !isSpecial && (
                                <span
                                  style={{
                                    fontSize: '0.62rem',
                                    fontWeight: 700,
                                    padding: '0.04rem 0.3rem',
                                    borderRadius: '4px',
                                    background: 'rgba(148, 163, 184, 0.18)',
                                    color: 'var(--text-secondary)',
                                    flexShrink: 0,
                                  }}
                                >
                                  Extra
                                </span>
                              )}
                              <span
                                className="guide-series-episode-name"
                                style={{
                                  fontSize: '0.85rem',
                                  color: 'var(--text-primary)',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  textDecoration: isEpExcluded ? 'line-through' : 'none',
                                }}
                                title={ep.name}
                              >
                                {ep.name}
                              </span>
                            </div>

                            {mode === 'editor' ? (
                              <button
                                type="button"
                                className="guide-series-episode-action-btn"
                                onClick={() => handleToggleExcludeEpisode(ep.external_id)}
                                title={
                                  isEpExcluded
                                    ? language === 'es'
                                      ? 'Restaurar episodio'
                                      : 'Restore episode'
                                    : language === 'es'
                                    ? 'Excluir episodio de la guía'
                                    : 'Exclude episode from guide'
                                }
                                style={{
                                  background: 'transparent',
                                  border: '1px solid var(--border-color)',
                                  borderRadius: '6px',
                                  padding: '0.3rem 0.45rem',
                                  color: isEpExcluded
                                    ? 'var(--accent-primary)'
                                    : 'var(--text-secondary)',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {isEpExcluded ? <RotateCcw size={16} /> : <EyeOff size={16} />}
                              </button>
                            ) : isAuthenticated ? (
                              <div className="view-guide-progress-actions is-accordion-row">
                                <button
                                  type="button"
                                  className={`view-guide-progress-btn is-skip${isEpSkipped ? ' is-active' : ''}`}
                                  disabled={busyKey === ep.external_id}
                                  onClick={() =>
                                    handleToggleEpisodesSkip([ep], !isEpSkipped, ep.external_id)
                                  }
                                  title={
                                    isEpSkipped
                                      ? (language === 'es' ? 'Dejar de saltear' : 'Unskip')
                                      : (isComicVolume
                                          ? (language === 'es' ? 'Saltear número' : 'Skip issue')
                                          : isMangaChapters
                                          ? (language === 'es' ? 'Saltear capítulo' : 'Skip chapter')
                                          : (language === 'es' ? 'Saltear episodio' : 'Skip episode'))
                                  }
                                  aria-label={
                                    isEpSkipped
                                      ? (language === 'es' ? 'Dejar de saltear' : 'Unskip')
                                      : (isComicVolume
                                          ? (language === 'es' ? 'Saltear número' : 'Skip issue')
                                          : isMangaChapters
                                          ? (language === 'es' ? 'Saltear capítulo' : 'Skip chapter')
                                          : (language === 'es' ? 'Saltear episodio' : 'Skip episode'))
                                  }
                                >
                                  <SkipForward size={13} />
                                </button>
                                <button
                                  type="button"
                                  className={`view-guide-progress-btn is-check guide-series-episode-check-btn${isEpDone ? ' is-active' : ''}`}
                                  disabled={busyKey === ep.external_id}
                                  onClick={() =>
                                    handleToggleEpisodesProgress([ep], !isEpDone, ep.external_id)
                                  }
                                  title={
                                    isEpDone
                                      ? (isComicVolume
                                          ? (language === 'es' ? 'Desmarcar número' : 'Unmark issue')
                                          : isMangaChapters
                                          ? (language === 'es' ? 'Desmarcar capítulo' : 'Unmark chapter')
                                          : (language === 'es' ? 'Desmarcar episodio' : 'Unmark episode'))
                                      : (isComicVolume
                                          ? (language === 'es' ? 'Marcar número como leído' : 'Mark issue as read')
                                          : isMangaChapters
                                          ? (language === 'es' ? 'Marcar capítulo como leído' : 'Mark chapter as read')
                                          : (language === 'es' ? 'Marcar episodio como visto' : 'Mark episode as watched'))
                                  }
                                  aria-label={
                                    isEpDone
                                      ? (isComicVolume
                                          ? (language === 'es' ? 'Desmarcar número' : 'Unmark issue')
                                          : isMangaChapters
                                          ? (language === 'es' ? 'Desmarcar capítulo' : 'Unmark chapter')
                                          : (language === 'es' ? 'Desmarcar episodio' : 'Unmark episode'))
                                      : (isComicVolume
                                          ? (language === 'es' ? 'Marcar número como leído' : 'Mark issue as read')
                                          : isMangaChapters
                                          ? (language === 'es' ? 'Marcar capítulo como leído' : 'Mark chapter as read')
                                          : (language === 'es' ? 'Marcar episodio como visto' : 'Mark episode as watched'))
                                  }
                                >
                                  <Check size={14} strokeWidth={2.75} />
                                </button>
                              </div>
                            ) : null}
                          </div>
                        );
                      }))}
                      {hasMoreEps && (
                        <button
                          type="button"
                          onClick={loadMoreEps}
                          style={{
                            width: '100%',
                            padding: '0.42rem 0.75rem',
                            borderRadius: '7px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-secondary)',
                            color: 'var(--accent-primary)',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            textAlign: 'center',
                          }}
                        >
                          {language === 'es'
                            ? `Mostrar ${Math.min(EPISODES_PAGE_SIZE, remainingCount)} más (${displayedEps.length} de ${filteredEps.length})`
                            : `Show ${Math.min(EPISODES_PAGE_SIZE, remainingCount)} more (${displayedEps.length} of ${filteredEps.length})`}
                        </button>
                      )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
