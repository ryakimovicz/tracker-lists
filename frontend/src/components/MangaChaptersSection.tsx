import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, RotateCcw, X } from 'lucide-react';
import { apiClient } from '../api/client';
import { showUndoToast, dismissUndoToast } from '../utils/undoToast';

export interface MangaParentSyncPatch {
  id?: number;
  status?: string;
  pages_read?: number;
  total_pages?: number;
  last_seen_episode?: string | null;
  custom_badge?: string | null;
  completed_at?: string | null;
}

interface MangaChaptersSectionProps {
  selectedItem: any;
  apiTotalChapters: number;
  userTotalChapters?: number;
  onSaveTotalChapters?: (total: number) => void;
  language: string;
  isAuthenticated: boolean;
  onParentSync?: (patch: MangaParentSyncPatch) => void;
}

const PAGE_SIZE = 100;

export const MangaChaptersSection: React.FC<MangaChaptersSectionProps> = ({
  selectedItem,
  apiTotalChapters,
  userTotalChapters = 0,
  onSaveTotalChapters,
  language,
  isAuthenticated,
  onParentSync,
}) => {
  const isEs = language === 'es';
  const parentExtId = String(selectedItem?.external_id || '').trim();
  const parentTitle = String(selectedItem?.title || '').trim();
  const parentImageUrl = selectedItem?.image_url || undefined;

  const [localUserTotal, setLocalUserTotal] = useState(userTotalChapters > 0 ? userTotalChapters : 0);
  const [customTotalInput, setCustomTotalInput] = useState(userTotalChapters > 0 ? String(userTotalChapters) : '');
  const effectiveTotalChapters = apiTotalChapters > 0 ? apiTotalChapters : localUserTotal;

  const [completedNums, setCompletedNums] = useState<Set<number>>(new Set());
  const [chapterCounts, setChapterCounts] = useState<Record<string, number>>({});
  const [usingLegacyFallback, setUsingLegacyFallback] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [promptChapter, setPromptChapter] = useState<
    | { mode: 'unmarked'; chapter: number; preceding: number[] }
    | { mode: 'marked'; chapter: number; count: number }
    | null
  >(null);
  const hasPushedPromptHistoryRef = React.useRef(false);

  useEffect(() => {
    const next = userTotalChapters > 0 ? userTotalChapters : 0;
    setLocalUserTotal(next);
    setCustomTotalInput(next > 0 ? String(next) : '');
  }, [parentExtId, userTotalChapters]);

  useEffect(() => {
    if (!promptChapter) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPromptChapter(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [promptChapter]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isOpen = Boolean(promptChapter);
    if (isOpen && !hasPushedPromptHistoryRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), itemSubModal: 'manga_chapter_prompt' },
        '',
        window.location.href
      );
      hasPushedPromptHistoryRef.current = true;
    } else if (!isOpen && hasPushedPromptHistoryRef.current) {
      hasPushedPromptHistoryRef.current = false;
      if (window.history.state?.itemSubModal === 'manga_chapter_prompt') {
        window.history.back();
      }
    }
  }, [promptChapter]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      if (window.history.state?.itemSubModal !== 'manga_chapter_prompt') {
        hasPushedPromptHistoryRef.current = false;
        setPromptChapter(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const chapterExtId = useCallback(
    (num: number) => `manga-ch-${parentExtId}-${num}`,
    [parentExtId]
  );

  const fetchChapters = useCallback(async () => {
    if (!parentExtId || !isAuthenticated) {
      setCompletedNums(new Set());
      setChapterCounts({});
      setUsingLegacyFallback(false);
      return;
    }
    setIsLoading(true);
    try {
      const res = await apiClient.get('/lists/manga-chapters', {
        params: { parent_external_id: parentExtId },
      });
      const list: number[] = Array.isArray(res.data?.completed_chapters)
        ? res.data.completed_chapters.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0)
        : [];
      const counts: Record<string, number> =
        res.data?.chapter_counts && typeof res.data.chapter_counts === 'object'
          ? res.data.chapter_counts
          : {};

      if (list.length === 0) {
        const rawRead = Number(selectedItem?.pages_read || 0);
        const legacyRead = rawRead >= 10000 ? rawRead % 10000 : rawRead;
        if (legacyRead > 0 && (effectiveTotalChapters === 0 || legacyRead <= effectiveTotalChapters)) {
          const fallbackSet = new Set<number>();
          const fallbackCounts: Record<string, number> = {};
          for (let i = 1; i <= legacyRead; i++) {
            fallbackSet.add(i);
            fallbackCounts[String(i)] = 1;
          }
          setCompletedNums(fallbackSet);
          setChapterCounts(fallbackCounts);
          setUsingLegacyFallback(true);
          return;
        }
      }

      setCompletedNums(new Set(list));
      setChapterCounts(counts);
      setUsingLegacyFallback(false);
    } catch {
      // keep existing state on transient error
    } finally {
      setIsLoading(false);
    }
  }, [parentExtId, isAuthenticated, selectedItem?.pages_read, effectiveTotalChapters]);

  useEffect(() => {
    setPageIndex(0);
    setPromptChapter(null);
    fetchChapters();
  }, [parentExtId, fetchChapters]);

  useEffect(() => {
    const handler = (evt: Event) => {
      const detail = (evt as CustomEvent<{ externalIds?: string[] }>).detail;
      if (!detail || !Array.isArray(detail.externalIds)) return;
      const prefix = `manga-ch-${parentExtId}-`;
      if (detail.externalIds.some((id) => String(id || '').startsWith(prefix))) {
        fetchChapters();
      }
    };
    window.addEventListener('progress-updated', handler);
    return () => window.removeEventListener('progress-updated', handler);
  }, [parentExtId, fetchChapters]);

  const highestCompleted = useMemo(() => {
    if (completedNums.size === 0) return 0;
    let max = 0;
    completedNums.forEach((n) => {
      if (n > max) max = n;
    });
    return max;
  }, [completedNums]);

  const sortedCompleted = useMemo(
    () => Array.from(completedNums).sort((a, b) => a - b),
    [completedNums]
  );
  const completedCount = completedNums.size;
  const displayTotal = effectiveTotalChapters > 0 ? effectiveTotalChapters : highestCompleted;
  const totalPages = Math.max(1, Math.ceil(displayTotal / PAGE_SIZE));
  const safePageIndex = Math.min(pageIndex, totalPages - 1);
  const pageStartIdx = safePageIndex * PAGE_SIZE;

  const visibleNumbers = useMemo(() => {
    if (displayTotal > 0) {
      const start = pageStartIdx + 1;
      const end = Math.min(displayTotal, pageStartIdx + PAGE_SIZE);
      const arr: number[] = [];
      for (let n = start; n <= end; n++) arr.push(n);
      return arr;
    }
    return sortedCompleted.slice(pageStartIdx, pageStartIdx + PAGE_SIZE);
  }, [displayTotal, pageStartIdx, sortedCompleted]);

  const nextUnreadChapter = useMemo(() => {
    const candidate = highestCompleted > 0 ? highestCompleted + 1 : 1;
    if (effectiveTotalChapters > 0 && candidate > effectiveTotalChapters) {
      for (let i = 1; i <= effectiveTotalChapters; i++) {
        if (!completedNums.has(i)) return i;
      }
      return null;
    }
    return candidate;
  }, [highestCompleted, effectiveTotalChapters, completedNums]);

  const allCompleted = effectiveTotalChapters > 0 && completedCount >= effectiveTotalChapters;
  const progressPct = effectiveTotalChapters > 0
    ? Math.min(100, Math.round((completedCount / effectiveTotalChapters) * 100))
    : 0;

  const commitChapters = useCallback(
    async (
      targetChapters: number[],
      completed: boolean,
      options?: { reRead?: boolean; forceMaterializeLegacy?: number[] }
    ) => {
      if (!parentExtId || !isAuthenticated || isBusy || targetChapters.length === 0) return;
      setIsBusy(true);
      setPromptChapter(null);

      const sendChapters =
        options?.forceMaterializeLegacy && completed
          ? Array.from(new Set([...options.forceMaterializeLegacy, ...targetChapters])).sort((a, b) => a - b)
          : [...targetChapters].sort((a, b) => a - b);

      const extIds = sendChapters.map(chapterExtId);

      const prevNums = new Set(completedNums);
      const prevCounts = { ...chapterCounts };
      setCompletedNums((prev) => {
        const next = new Set(prev);
        for (const n of sendChapters) {
          if (completed) {
            next.add(n);
          } else {
            const cur = prevCounts[String(n)] || 1;
            if (cur > 1) {
              next.add(n);
            } else {
              next.delete(n);
            }
          }
        }
        return next;
      });
      setChapterCounts((prev) => {
        const next = { ...prev };
        for (const n of targetChapters) {
          const k = String(n);
          if (completed) {
            next[k] = options?.reRead ? (next[k] || 1) + 1 : Math.max(next[k] || 0, 1);
          } else {
            const cur = prevCounts[k] || 1;
            if (cur > 1) {
              next[k] = cur - 1;
            } else {
              delete next[k];
            }
          }
        }
        return next;
      });
      setUsingLegacyFallback(false);

      try {
        const reqPromise = apiClient.post('/lists/progress/bulk-set-episodes', {
          external_ids: extIds,
          completed,
          re_read: Boolean(options?.reRead),
          item_type: 'manga',
          title:
            targetChapters.length === 1
              ? `${parentTitle} - Cap. ${targetChapters[0]}`
              : `${parentTitle} (${targetChapters.length} caps.)`,
          parent_external_id: parentExtId,
          parent_title: parentTitle,
          parent_image_url: parentImageUrl,
          total_chapters: effectiveTotalChapters > 0 ? effectiveTotalChapters : undefined,
        });
        if (!(options as any)?.skipUndoToast) {
          const msg = language === 'es'
            ? (completed
                ? (targetChapters.length > 1 ? `${targetChapters.length} capítulos marcados` : 'Capítulo marcado')
                : (targetChapters.length > 1 ? `${targetChapters.length} capítulos desmarcados` : 'Capítulo desmarcado'))
            : (completed
                ? (targetChapters.length > 1 ? `${targetChapters.length} chapters marked` : 'Chapter marked')
                : (targetChapters.length > 1 ? `${targetChapters.length} chapters unmarked` : 'Chapter unmarked'));
          showUndoToast(
            msg,
            async () => {
              await reqPromise.catch(() => {});
              setCompletedNums(prevNums);
              setChapterCounts(prevCounts);
              try {
                const undoRes = await apiClient.post('/lists/progress/bulk-set-episodes', {
                  external_ids: extIds,
                  completed: !completed,
                  item_type: 'manga',
                  parent_external_id: parentExtId,
                  parent_title: parentTitle,
                  parent_image_url: parentImageUrl,
                  total_chapters: effectiveTotalChapters > 0 ? effectiveTotalChapters : undefined,
                });
                if (undoRes.data?.parent_item && onParentSync) {
                  onParentSync(undoRes.data.parent_item);
                }
                window.dispatchEvent(
                  new CustomEvent('progress-updated', { detail: { externalIds: extIds, completed: !completed } })
                );
              } catch {}
            },
            language
          );
        }
        const res = await reqPromise;
        if (res.data?.parent_item && onParentSync) {
          onParentSync(res.data.parent_item);
        }
        window.dispatchEvent(
          new CustomEvent('progress-updated', { detail: { externalIds: extIds, completed } })
        );
      } catch {
        dismissUndoToast();
        setCompletedNums(prevNums);
        setChapterCounts(prevCounts);
      } finally {
        setIsBusy(false);
      }
    },
    [
      parentExtId,
      isAuthenticated,
      isBusy,
      chapterExtId,
      completedNums,
      chapterCounts,
      parentTitle,
      parentImageUrl,
      effectiveTotalChapters,
      onParentSync,
    ]
  );

  const handleChapterClick = (ch: number) => {
    if (!isAuthenticated || isBusy) return;
    if (completedNums.has(ch)) {
      const count = chapterCounts[String(ch)] || 1;
      setPromptChapter({ mode: 'marked', chapter: ch, count });
      return;
    }
    let lastBefore = 0;
    completedNums.forEach((n) => {
      if (n < ch && n > lastBefore) lastBefore = n;
    });
    const preceding: number[] = [];
    for (let i = lastBefore + 1; i < ch; i++) {
      if (!completedNums.has(i)) preceding.push(i);
    }
    if (preceding.length > 0) {
      setPromptChapter({ mode: 'unmarked', chapter: ch, preceding });
    } else {
      const legacy = usingLegacyFallback ? Array.from(completedNums) : undefined;
      commitChapters([ch], true, { forceMaterializeLegacy: legacy });
    }
  };

  const handleSaveCustomTotal = () => {
    const trimmed = customTotalInput.trim();
    if (trimmed === '') {
      setLocalUserTotal(0);
      onSaveTotalChapters?.(0);
      return;
    }
    const parsed = parseInt(trimmed, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      setLocalUserTotal(parsed);
      setCustomTotalInput(String(parsed));
      onSaveTotalChapters?.(parsed);
    } else {
      setCustomTotalInput(localUserTotal > 0 ? String(localUserTotal) : '');
    }
  };

  const handleClearCustomTotal = () => {
    setLocalUserTotal(0);
    setCustomTotalInput('');
    onSaveTotalChapters?.(0);
  };

  if (!parentExtId) return null;

  const accent = 'var(--color-manga, #3b82f6)';
  const solidAccent = '#2563eb';
  const showToolbar = totalPages > 1;

  return (
    <div
      style={{
        marginTop: '1rem',
        padding: '0.85rem 0.95rem',
        background: 'rgba(255, 255, 255, 0.025)',
        border: '1px solid var(--border-color)',
        borderRadius: '12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.7rem',
      }}
    >
      {/* Row 1: Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.5rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <BookOpen size={16} color={accent} />
          <span style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {isEs ? 'Capítulos' : 'Chapters'}
          </span>
          <span
            style={{
              fontSize: '0.73rem',
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
              color: allCompleted ? '#10b981' : accent,
              background: allCompleted ? 'rgba(16, 185, 129, 0.14)' : 'rgba(59, 130, 246, 0.14)',
              padding: '0.16rem 0.52rem',
              borderRadius: '999px',
            }}
          >
            {effectiveTotalChapters > 0
              ? `${completedCount} / ${effectiveTotalChapters}`
              : `${completedCount} ${isEs ? (completedCount === 1 ? 'leído' : 'leídos') : 'read'}`}
          </span>
          {isLoading && (
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              {isEs ? 'Cargando...' : 'Loading...'}
            </span>
          )}
          {apiTotalChapters === 0 && isAuthenticated && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', marginLeft: '0.25rem' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                Total:
              </span>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  borderRadius: '7px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-secondary)',
                  overflow: 'hidden',
                }}
              >
                <input
                  type="number"
                  min={0}
                  max={99999}
                  placeholder="—"
                  value={customTotalInput}
                  onChange={(e) => setCustomTotalInput(e.target.value)}
                  onBlur={handleSaveCustomTotal}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handleSaveCustomTotal();
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  style={{
                    width: '52px',
                    padding: '0.22rem 0.35rem',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.73rem',
                    fontWeight: 600,
                    textAlign: 'center',
                    outline: 'none',
                  }}
                />
                {localUserTotal > 0 && (
                  <button
                    type="button"
                    onClick={handleClearCustomTotal}
                    title={isEs ? 'Quitar total' : 'Clear total'}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0.22rem 0.32rem',
                      border: 'none',
                      borderLeft: '1px solid var(--border-color)',
                      background: 'rgba(255,255,255,0.04)',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {isAuthenticated && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            {nextUnreadChapter !== null && !allCompleted && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  const legacy = usingLegacyFallback ? Array.from(completedNums) : undefined;
                  commitChapters([nextUnreadChapter], true, { forceMaterializeLegacy: legacy });
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  padding: '0.3rem 0.68rem',
                  borderRadius: '8px',
                  border: 'none',
                  background: solidAccent,
                  color: '#ffffff',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  cursor: isBusy ? 'wait' : 'pointer',
                  transition: 'opacity 0.12s ease',
                  opacity: isBusy ? 0.65 : 1,
                }}
              >
                <Check size={13} strokeWidth={2.75} />
                <span>{`Cap. ${nextUnreadChapter}`}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Thin progress bar when total is known */}
      {effectiveTotalChapters > 0 && (
        <div
          style={{
            width: '100%',
            height: '3px',
            borderRadius: '999px',
            background: 'rgba(255, 255, 255, 0.08)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${progressPct}%`,
              height: '100%',
              background: allCompleted ? '#10b981' : accent,
              borderRadius: '999px',
              transition: 'width 0.2s ease',
            }}
          />
        </div>
      )}

      {/* Row 2: Unified toolbar */}
      {showToolbar && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.5rem',
          }}
        >
          {/* Left side: pagination pills OR Add chapter input group */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
            {totalPages > 1 &&
              Array.from({ length: totalPages }, (_, idx) => {
                const s = idx * PAGE_SIZE + 1;
                const e = Math.min(displayTotal, (idx + 1) * PAGE_SIZE);
                const active = idx === safePageIndex;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setPageIndex(idx)}
                    style={{
                      padding: '0.2rem 0.5rem',
                      borderRadius: '6px',
                      border: `1px solid ${active ? accent : 'var(--border-color)'}`,
                      background: active ? 'rgba(59, 130, 246, 0.16)' : 'transparent',
                      color: active ? accent : 'var(--text-secondary)',
                      fontSize: '0.72rem',
                      fontWeight: active ? 700 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    {`${s}–${e}`}
                  </button>
                );
              })}
          </div>
        </div>
      )}

      {/* Confirmation modal (matches series/anime/comic previous prompt) */}
      {promptChapter && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
          onClick={() => setPromptChapter(null)}
        >
          <div
            className="glass-card"
            style={{
              width: '100%',
              maxWidth: '420px',
              background: 'var(--bg-secondary)',
              borderRadius: '12px',
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
              boxShadow: '0 12px 30px rgba(0,0,0,0.4)',
              border: '1px solid var(--border-color)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {promptChapter.mode === 'unmarked'
                  ? (isEs ? '¿Marcar capítulos anteriores?' : 'Mark previous chapters?')
                  : (isEs ? `Capítulo ${promptChapter.chapter}` : `Chapter ${promptChapter.chapter}`)}
              </h3>
              <button
                type="button"
                onClick={() => setPromptChapter(null)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}
              >
                <X size={18} />
              </button>
            </div>

            {promptChapter.mode === 'unmarked' ? (
              <>
                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                  {isEs
                    ? `Hay ${promptChapter.preceding.length} ${promptChapter.preceding.length === 1 ? 'capítulo anterior sin marcar' : 'capítulos anteriores sin marcar'} antes del Cap. ${promptChapter.chapter}. ¿Querés marcarlos también?`
                    : `There are ${promptChapter.preceding.length} unmarked ${promptChapter.preceding.length === 1 ? 'chapter' : 'chapters'} before Ch. ${promptChapter.chapter}. Mark them too?`}
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => {
                      const legacy = usingLegacyFallback ? Array.from(completedNums) : undefined;
                      commitChapters([...promptChapter.preceding, promptChapter.chapter], true, {
                        forceMaterializeLegacy: legacy,
                      });
                    }}
                    style={{
                      width: '100%',
                      padding: '0.6rem 0.9rem',
                      borderRadius: '8px',
                      border: 'none',
                      background: solidAccent,
                      color: '#ffffff',
                      fontSize: '0.86rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {isEs
                      ? `Marcar hasta #${promptChapter.chapter} (${promptChapter.preceding.length + 1})`
                      : `Mark up to #${promptChapter.chapter} (${promptChapter.preceding.length + 1})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const legacy = usingLegacyFallback ? Array.from(completedNums) : undefined;
                      commitChapters([promptChapter.chapter], true, {
                        forceMaterializeLegacy: legacy,
                      });
                    }}
                    style={{
                      width: '100%',
                      padding: '0.58rem 0.9rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-tertiary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {isEs ? `Solo marcar #${promptChapter.chapter}` : `Only mark #${promptChapter.chapter}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPromptChapter(null)}
                    style={{
                      width: '100%',
                      padding: '0.5rem 0.9rem',
                      borderRadius: '8px',
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text-muted)',
                      fontSize: '0.83rem',
                      cursor: 'pointer',
                    }}
                  >
                    {isEs ? 'Cancelar' : 'Cancel'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                  {isEs
                    ? `Este capítulo ya está marcado como leído${promptChapter.count > 1 ? ` (x${promptChapter.count})` : ''}.`
                    : `This chapter is already marked as read${promptChapter.count > 1 ? ` (x${promptChapter.count})` : ''}.`}
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => commitChapters([promptChapter.chapter], true, { reRead: true })}
                    style={{
                      width: '100%',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.35rem',
                      padding: '0.6rem 0.9rem',
                      borderRadius: '8px',
                      border: 'none',
                      background: '#f59e0b',
                      color: '#111827',
                      fontSize: '0.86rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <RotateCcw size={14} />
                    <span>
                      {isEs
                        ? `Marcar relectura (x${promptChapter.count + 1})`
                        : `Mark re-read (x${promptChapter.count + 1})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const legacy = usingLegacyFallback ? Array.from(completedNums) : undefined;
                      if (legacy) {
                        const remaining = legacy.filter((n) => n !== promptChapter.chapter);
                        commitChapters([promptChapter.chapter], false, {
                          forceMaterializeLegacy: remaining,
                        });
                      } else {
                        commitChapters([promptChapter.chapter], false);
                      }
                    }}
                    style={{
                      width: '100%',
                      padding: '0.58rem 0.9rem',
                      borderRadius: '8px',
                      border: '1px solid rgba(239, 68, 68, 0.5)',
                      background: 'rgba(239, 68, 68, 0.12)',
                      color: '#f87171',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {promptChapter.count > 1
                      ? (isEs ? 'Desmarcar última lectura' : 'Unmark last read')
                      : (isEs ? 'Desmarcar capítulo' : 'Unmark chapter')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPromptChapter(null)}
                    style={{
                      width: '100%',
                      padding: '0.5rem 0.9rem',
                      borderRadius: '8px',
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text-muted)',
                      fontSize: '0.83rem',
                      cursor: 'pointer',
                    }}
                  >
                    {isEs ? 'Cancelar' : 'Cancel'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Compact chapter grid */}
      {visibleNumbers.length === 0 ? (
        <div
          style={{
            fontSize: '0.78rem',
            color: 'var(--text-muted)',
            padding: '0.5rem 0.65rem',
            borderRadius: '8px',
            border: '1px dashed var(--border-color)',
            textAlign: 'center',
          }}
        >
          {isEs
            ? 'Sin capítulos marcados todavía. Usá "✓ Cap. 1" o definí un Total.'
            : 'No chapters marked yet. Use "✓ Ch. 1" or set a Total.'}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(46px, 1fr))',
            gap: '0.35rem',
            maxHeight: '205px',
            overflowY: 'auto',
            padding: '4px 4px 4px 2px',
          }}
        >
          {visibleNumbers.map((ch) => {
            const isDone = completedNums.has(ch);
            const count = chapterCounts[String(ch)] || 1;
            return (
              <button
                key={ch}
                type="button"
                disabled={!isAuthenticated || isBusy}
                onClick={() => handleChapterClick(ch)}
                title={
                  isDone
                    ? isEs
                      ? `Capítulo ${ch} leído${count > 1 ? ` (x${count})` : ''}`
                      : `Chapter ${ch} read${count > 1 ? ` (x${count})` : ''}`
                    : isEs
                      ? `Marcar capítulo ${ch}`
                      : `Mark chapter ${ch}`
                }
                style={{
                  position: 'relative',
                  height: '34px',
                  borderRadius: '8px',
                  border: `1px solid ${isDone ? 'rgba(59, 130, 246, 0.6)' : 'var(--border-color)'}`,
                  background: isDone ? 'rgba(59, 130, 246, 0.18)' : 'rgba(255, 255, 255, 0.025)',
                  color: isDone ? '#eff6ff' : 'var(--text-secondary)',
                  fontSize: '0.79rem',
                  fontWeight: isDone ? 700 : 500,
                  fontVariantNumeric: 'tabular-nums',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.16rem',
                  cursor: !isAuthenticated ? 'default' : isBusy ? 'wait' : 'pointer',
                  transition: 'background 0.12s ease, border-color 0.12s ease',
                }}
              >
                {isDone && <Check size={11} color={accent} strokeWidth={3} />}
                <span>{ch}</span>
                {isDone && count > 1 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: '-4px',
                      right: '-4px',
                      fontSize: '0.58rem',
                      fontWeight: 800,
                      background: '#f59e0b',
                      color: '#111827',
                      padding: '0 0.24rem',
                      borderRadius: '999px',
                      lineHeight: 1.35,
                    }}
                  >
                    {`x${count}`}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
