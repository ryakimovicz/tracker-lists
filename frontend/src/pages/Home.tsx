import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { apiClient, updateLibraryStatusSafe } from '../api/client';
import { useTranslation } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { getProfileTheme } from '../utils/profileThemes';
import { getGuideImportanceStyle, type ImportanceBadgeStyle } from '../utils/guideImportance';
import { useEffectiveSearchParams } from '../hooks/useEffectiveSearchParams';
import { getCachedSeries, setCachedSeries, removeCachedSeries, isCachedSeriesStale, clearCachedSeriesMatching, getCachedSeriesMetadata, setCachedSeriesMetadata, isItemMarkedCaughtUp, setItemMarkedCaughtUp } from '../utils/seriesCache';
import { updateCachedShelfItem, getCachedShelfItems } from '../utils/shelfCache';
import { sortComicIssues } from '../utils/comicOrder';
import {
  bookChaptersToGuideEpisodes,
  fetchGuideSeriesEpisodes,
  filterIncludedGuideEpisodes,
  parseGuideSeriesTarget,
  type GuideEpisode,
} from '../utils/guideSeriesEpisodes';
import { ItemDetailsModal } from '../components/ItemDetailsModal';
import { MediaPoster } from '../components/MediaPoster';
import { AdBanner } from '../components/AdBanner';
import { ReplaceFavoriteModal } from '../components/ReplaceFavoriteModal';
import { ProModal } from '../components/ProModal';
import { PathdLoader } from '../components/PathdLoader';
import { ChevronLeft, ChevronRight, ChevronDown, ChevronsDown, Check, Play, BookOpen, Bookmark, CheckCircle, XCircle, Calendar, Sparkles, Eye, SkipForward, Compass, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getOrderedCategories, getCategoryLabel, getCategoryIcon, sortFilterTabs } from '../utils/categoryOrder';
import { getMaxFavoritesForCategory, canUseAntiSpoiler, canUseComicAntiSpoiler } from '../utils/planPermissions';
import { prefetchMediaDetails } from '../utils/prefetch';
import { useContinuousScroll } from '../hooks/useContinuousScroll';
import { useHideOnScroll } from '../hooks/useHideOnScroll';
import { SwipeViewPager } from '../components/SwipeViewPager';
import { showUndoToast, dismissUndoToast } from '../utils/undoToast';

export const getTagClass = (type: string) => {
  switch (type) {
    case 'movie': return 'tag-badge tag-movie';
    case 'series': return 'tag-badge tag-series';
    case 'anime': return 'tag-badge tag-anime';
    case 'book': return 'tag-badge tag-book';
    case 'comic': return 'tag-badge tag-comic';
    case 'manga': return 'tag-badge tag-manga';
    case 'game': return 'tag-badge tag-game';
    case 'guide': return 'tag-badge tag-guide';
    case 'user': return 'tag-badge tag-user';
    case 'music': return 'tag-badge tag-music';
    default: return 'tag-badge tag-series';
  }
};

export const cleanComicIssueName = (rawName?: string, issueNum?: any, volumeTitle?: string): string => {
  if (!rawName) return '';
  let name = String(rawName).trim();
  const numStr = issueNum != null ? String(issueNum).trim() : '';

  // If name is just "#1" or "Issue 1" or "Issue #1" or identical to number
  if (/^#?\s*\d+(\.\d+)?$/i.test(name) || /^issue\s*#?\s*\d+(\.\d+)?$/i.test(name)) {
    return '';
  }

  // If name is just "<Volume Title> #<num>" or "<Volume Title> Issue #<num>" with no actual issue subtitle
  if (/^.+?\s+(?:issue\s*)?#\s*\d+(\.\d+)?$/i.test(name)) {
    return '';
  }

  // If name includes volume title prefix e.g. "Batman (2016) #1 - The Joker" or "Batman #1 - The Joker"
  const volumePrefixMatch = name.match(/^(.*?)(?:#\s*\d+(\.\d+)?|issue\s*#?\s*\d+(\.\d+)?)\s*[-:–—.]\s*(.*)$/i);
  if (volumePrefixMatch && volumePrefixMatch[3]) {
    name = volumePrefixMatch[3].trim();
  }

  // Strip leading issue number prefix, e.g. "#1 - Title", "#1: Title", "1. Title", "Issue #1 - Title"
  name = name.replace(/^(issue\s*)?#?\s*\d+(\.\d+)?\s*[-:–—.]\s*/i, '').trim();

  // If after stripping it's empty, identical to volume title, or still just the issue number
  if (
    !name ||
    (volumeTitle && name.toLowerCase() === String(volumeTitle).trim().toLowerCase()) ||
    (numStr && (name === numStr || name === `#${numStr}` || name.toLowerCase() === `issue ${numStr}` || name.toLowerCase() === `issue #${numStr}`))
  ) {
    return '';
  }
  return name;
};

// Fast O(1) lookup set of completed episode/issue external_ids hydrated from ItemProgress via /lists/batch-items
let globalCompletedExtIdSet = new Set<string>();
// Shared in-flight promise for /lists/batch-items so mounted Home cards wait for the single
// batched query (~50ms) instead of firing N individual GET /lists/{id} requests on mount.
let activeHomeBatchListsPromise: Promise<void> | null = null;
let homeBatchListsHydrated = false;

// Update caught-up cache and notify Home so category badge counts stay 100% synced with visible cards
const syncItemCaughtUpFlag = (itemId: string | number, isCaughtUp: boolean) => {
  const prev = isItemMarkedCaughtUp(itemId);
  setItemMarkedCaughtUp(itemId, isCaughtUp);
  if (prev !== isCaughtUp) {
    window.dispatchEvent(new Event('home-caught-up-changed'));
  }
};

const isEpCompletedGlobally = (ep: any, isComic: boolean): boolean => {
  if (!ep || globalCompletedExtIdSet.size === 0) return false;
  if (isComic) {
    const cleanId = String(ep.id || ep.external_id || '').replace('cv_issue_', '').replace('metron_issue_', '').replace('metron_', '').replace('cv_', '');
    return (
      globalCompletedExtIdSet.has(`cv_issue_${cleanId}`) ||
      globalCompletedExtIdSet.has(`metron_issue_${cleanId}`) ||
      globalCompletedExtIdSet.has(cleanId) ||
      (ep.external_id ? globalCompletedExtIdSet.has(String(ep.external_id)) : false)
    );
  }
  const cleanTvmId = String(ep.id || '').replace('tvm-ep-', '');
  return (
    globalCompletedExtIdSet.has(`tvm-ep-${cleanTvmId}`) ||
    globalCompletedExtIdSet.has(cleanTvmId) ||
    (ep.external_id ? globalCompletedExtIdSet.has(String(ep.external_id)) : false)
  );
};

// --- Helper Components ---

const getSavedMode = (key?: string): 'one-row' | 'two-rows' | 'collapsed' => {
  if (!key || typeof window === 'undefined') return 'one-row';
  try {
    const saved = localStorage.getItem(`home_scroll_mode_${key}`);
    if (saved === 'one-row' || saved === 'two-rows' || saved === 'collapsed') {
      return saved;
    }
  } catch (e) {
    // ignore
  }
  return 'one-row';
};

const saveMode = (key?: string, mode?: string) => {
  if (!key || !mode || typeof window === 'undefined') return;
  try {
    localStorage.setItem(`home_scroll_mode_${key}`, mode);
  } catch (e) {
    // ignore
  }
};

const ScrollRow = ({ 
  children, 
  title, 
  icon,
  outlineColor, 
  headerExtra,
  itemCount,
  storageKey
}: { 
  children: React.ReactNode, 
  title?: string, 
  icon?: React.ReactNode,
  outlineColor?: string, 
  headerExtra?: React.ReactNode,
  itemCount?: number,
  storageKey?: string
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [rowMode, setRowMode] = useState<'one-row' | 'two-rows' | 'collapsed'>(() => getSavedMode(storageKey));

  useEffect(() => {
    setRowMode(getSavedMode(storageKey));
  }, [storageKey]);

  const [containerWidth, setContainerWidth] = useState<number>(() => {
    return typeof window !== 'undefined' ? window.innerWidth : 1200;
  });

  useEffect(() => {
    if (!containerRef.current) return;
    const updateWidth = () => {
      if (containerRef.current) {
        setContainerWidth(containerRef.current.clientWidth);
      }
    };
    updateWidth();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.contentRect.width > 0) {
            setContainerWidth(entry.contentRect.width);
          }
        }
      });
      ro.observe(containerRef.current);
      return () => ro.disconnect();
    } else {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }
  }, []);

  const actualItemCount = itemCount !== undefined ? itemCount : React.Children.count(children);
  const isMobile = containerWidth < 768;

  // Available width accounting for paddings
  // Desktop: 1 card = 180px + 16px gap, 1 row baseline
  // Mobile: 1 card = ~260px wide, and baseline is already 2 rows per column (each column shows 2 items)
  const availableWidth = Math.max(0, containerWidth - (isMobile ? 16 : 90));
  const maxVisibleInOneRow = isMobile
    ? Math.max(1, Math.floor((availableWidth + 10) / 270))
    : Math.max(1, Math.floor((availableWidth + 16) / 196));

  // On mobile, since baseline is 2 cards per column, the category fits on screen without scroll
  // if actualItemCount <= 2 * maxVisibleInOneRow.
  const canExpandMore = isMobile
    ? actualItemCount > 2 * maxVisibleInOneRow
    : actualItemCount > maxVisibleInOneRow;

  // Use effectiveRowMode so loading states or temporary resize don't destroy user preference
  const effectiveRowMode = (rowMode === 'two-rows' && !canExpandMore) ? 'one-row' : rowMode;

  const isTwoRows = effectiveRowMode === 'two-rows';
  const isTwoRowsByColumn = isTwoRows && actualItemCount > 2 * maxVisibleInOneRow;
  const isTwoRowsByRow = isTwoRows && actualItemCount <= 2 * maxVisibleInOneRow;

  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setCanScrollLeft(scrollLeft > 6);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 6);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollLeft <= 6) {
      el.scrollLeft = 0;
    }
    updateScrollState();
    const timer = setTimeout(updateScrollState, 50);
    el.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState);
    return () => {
      clearTimeout(timer);
      el.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
    };
  }, [updateScrollState, effectiveRowMode, children]);

  const getMaskImage = () => {
    const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
    if (isMobile) {
      if (canScrollLeft && canScrollRight) {
        return 'linear-gradient(to right, transparent 0px, black 28px, black calc(100% - 28px), transparent 100%)';
      } else if (canScrollLeft) {
        return 'linear-gradient(to right, transparent 0px, black 28px, black 100%)';
      } else if (canScrollRight) {
        return 'linear-gradient(to right, black 0px, black calc(100% - 28px), transparent 100%)';
      }
      return 'none';
    }

    if (canScrollLeft && canScrollRight) {
      return 'linear-gradient(to right, transparent 0px, transparent 45px, black 95px, black calc(100% - 95px), transparent calc(100% - 45px), transparent 100%)';
    } else if (canScrollLeft) {
      return 'linear-gradient(to right, transparent 0px, transparent 45px, black 95px, black 100%)';
    } else if (canScrollRight) {
      return 'linear-gradient(to right, black 0px, black calc(100% - 95px), transparent calc(100% - 45px), transparent 100%)';
    }
    return 'none';
  };

  const handleToggle = () => {
    setRowMode(current => {
      let next: 'one-row' | 'two-rows' | 'collapsed';
      if (current === 'one-row') {
        next = canExpandMore ? 'two-rows' : 'collapsed';
      } else if (current === 'two-rows') {
        next = 'collapsed';
      } else {
        next = 'one-row';
      }
      saveMode(storageKey, next);
      return next;
    });
  };

  const getTooltip = () => {
    if (effectiveRowMode === 'one-row') {
      return canExpandMore ? 'Expandir a 2 filas' : 'Ocultar categoría';
    } else if (effectiveRowMode === 'two-rows') {
      return 'Ocultar categoría';
    } else {
      return 'Mostrar categoría';
    }
  };

  const { startScrolling, stopScrolling, handleClick } = useContinuousScroll(
    scrollRef,
    effectiveRowMode === 'two-rows' ? 360 : 300,
    14,
    updateScrollState
  );

  const catColor = outlineColor || "var(--accent-primary)";
  const buttonBaseStyle: React.CSSProperties = {
    position: "absolute",
    top: "50%",
    transform: "translateY(-50%)",
    zIndex: 10,
    background: "var(--bg-tertiary)",
    border: "1.5px solid var(--border-color)",
    borderRadius: "50%",
    width: "40px",
    height: "40px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    boxShadow: "0 4px 6px rgba(0,0,0,0.3)",
    color: "var(--text-primary)",
    transition: "border-color 0.15s ease, background 0.1s ease, color 0.1s ease, transform 0.1s ease, opacity 0.2s ease, visibility 0.2s ease"
  };

  const handleMouseEnter = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.style.borderColor = catColor;
  };
  const handleMouseLeave = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.style.borderColor = "var(--border-color)";
    e.currentTarget.style.background = "var(--bg-tertiary)";
    e.currentTarget.style.color = "var(--text-primary)";
    stopScrolling();
  };
  const handleMouseDownLeft = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.style.background = catColor;
    e.currentTarget.style.borderColor = catColor;
    e.currentTarget.style.color = "var(--bg-primary)";
    startScrolling("left");
  };
  const handleMouseDownRight = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.style.background = catColor;
    e.currentTarget.style.borderColor = catColor;
    e.currentTarget.style.color = "var(--bg-primary)";
    startScrolling("right");
  };
  const handleMouseUp = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.style.background = "var(--bg-tertiary)";
    e.currentTarget.style.borderColor = catColor;
    e.currentTarget.style.color = "var(--text-primary)";
    stopScrolling();
  };

  return (
    <div ref={containerRef} style={{ position: "relative" }}>
      {title && (
        <div 
          className="home-category-header-wrap"
          style={{ display: "flex", flexDirection: "column", gap: "0.5rem", paddingLeft: "45px", paddingRight: "45px", marginBottom: effectiveRowMode === 'collapsed' ? "0.5rem" : "1rem" }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
            <button
              type="button"
              className="home-category-toggle-btn"
              onClick={handleToggle}
              title={getTooltip()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.5rem",
                fontSize: "1.2rem",
                fontWeight: 600,
                color: "var(--text-primary)",
                border: `2px solid ${outlineColor || "var(--border-color)"}`,
                borderRadius: "8px",
                padding: "0.2rem 0.75rem",
                background: "var(--bg-secondary)",
                margin: 0,
                cursor: "pointer",
                transition: "border-color 0.15s ease, transform 0.15s ease",
                outline: "none"
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = "translateY(-1px)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = "none";
              }}
            >
              {icon && <span style={{ display: "inline-flex", alignItems: "center" }}>{icon}</span>}
              <span>{title}</span>
              {itemCount !== undefined && (
                <span
                  className="category-count-badge"
                  style={{
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    padding: '0.15rem 0.55rem',
                    borderRadius: '12px',
                    background: 'rgba(255, 255, 255, 0.08)',
                    color: outlineColor || 'var(--text-primary)',
                    border: `1px solid ${outlineColor || 'var(--border-color)'}`
                  }}
                >
                  {itemCount}
                </span>
              )}
              <span style={{ display: "inline-flex", alignItems: "center", color: outlineColor || "var(--accent-primary)" }}>
                {effectiveRowMode === 'collapsed' ? (
                  <ChevronRight size={18} />
                ) : effectiveRowMode === 'two-rows' ? (
                  <ChevronsDown size={18} />
                ) : (
                  <ChevronDown size={18} />
                )}
              </span>
            </button>
            {headerExtra && effectiveRowMode !== 'collapsed' && (
              <div className="home-category-header-extra" style={{ display: "inline-flex", alignItems: "center" }}>
                {headerExtra}
              </div>
            )}
          </div>
        </div>
      )}
      {effectiveRowMode !== 'collapsed' && (
        <div style={{ position: "relative" }}>
          {/* Left fade click-blocking zone */}
          {canScrollLeft && (
            <div 
              className="scroll-fade-zone scroll-fade-zone-left"
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                bottom: 0,
                width: "70px",
                zIndex: 8,
                pointerEvents: "auto",
                cursor: "default"
              }}
              onClick={(e) => e.stopPropagation()}
            />
          )}

          <button 
            type="button"
            className="scroll-nav-arrow scroll-nav-arrow-left"
            onClick={() => handleClick("left", effectiveRowMode === 'two-rows' ? 360 : 300)}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            onMouseDown={handleMouseDownLeft}
            onMouseUp={handleMouseUp}
            onTouchStart={() => startScrolling("left")}
            onTouchEnd={stopScrolling}
            onTouchCancel={stopScrolling}
            style={{ 
              ...buttonBaseStyle, 
              left: "0px",
              opacity: canScrollLeft ? 1 : 0,
              visibility: canScrollLeft ? "visible" : "hidden",
              pointerEvents: canScrollLeft ? "auto" : "none"
            }}
            aria-label="Scroll left"
          >
            <ChevronLeft size={20} color="currentColor" />
          </button>
          
          <div 
            ref={scrollRef} 
            className={`home-scroll-carousel ${isTwoRows ? 'is-expanded' : ''} ${actualItemCount === 1 ? 'has-single-item' : ''} ${actualItemCount === 2 ? 'has-two-items' : ''} ${actualItemCount === 3 ? 'has-three-items' : ''}`}
            style={{ 
              display: isTwoRows ? "grid" : "flex",
              gridTemplateColumns: isTwoRowsByRow ? `repeat(${maxVisibleInOneRow}, max-content)` : undefined,
              gridTemplateRows: isTwoRows ? "repeat(2, auto)" : undefined,
              gridAutoFlow: isTwoRows ? (isTwoRowsByColumn ? "column" : "row") : undefined,
              gridAutoColumns: isTwoRowsByColumn ? "max-content" : undefined,
              justifyContent: "start",
              alignContent: "start",
              gap: "1rem", 
              overflowX: "auto", 
              scrollbarWidth: "none", 
              msOverflowStyle: "none", 
              paddingTop: "8px", 
              paddingBottom: "1rem", 
              paddingLeft: "45px", 
              paddingRight: "45px",
              WebkitMaskImage: getMaskImage(),
              maskImage: getMaskImage()
            }}
          >
            {children}
          </div>

          <button 
            type="button"
            className="scroll-nav-arrow scroll-nav-arrow-right"
            onClick={() => handleClick("right", effectiveRowMode === 'two-rows' ? 360 : 300)}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            onMouseDown={handleMouseDownRight}
            onMouseUp={handleMouseUp}
            onTouchStart={() => startScrolling("right")}
            onTouchEnd={stopScrolling}
            onTouchCancel={stopScrolling}
            style={{ 
              ...buttonBaseStyle, 
              right: "0px",
              opacity: canScrollRight ? 1 : 0,
              visibility: canScrollRight ? "visible" : "hidden",
              pointerEvents: canScrollRight ? "auto" : "none"
            }}
            aria-label="Scroll right"
          >
            <ChevronRight size={20} color="currentColor" />
          </button>

          {/* Right fade click-blocking zone */}
          {canScrollRight && (
            <div 
              className="scroll-fade-zone scroll-fade-zone-right"
              style={{
                position: "absolute",
                right: 0,
                top: 0,
                bottom: 0,
                width: "70px",
                zIndex: 8,
                pointerEvents: "auto",
                cursor: "default"
              }}
              onClick={(e) => e.stopPropagation()}
            />
          )}
        </div>
      )}
    </div>
  );
};

const CustomCard = ({ 
  title, 
  coverUrl, 
  itemType,
  posterItemType,
  rawItem,
  subtitle1, 
  subtitle2, 
  preSubtitle, 
  coverTopText, 
  coverBottomText, 
  onCheck, 
  onPlay,
  onSkip,
  onClick, 
  onTitleClick, 
  language,
  themeColor,
  themeTextColor,
  actionIcon = 'check',
  shouldBlurCover = false,
  onRevealCover,
  progressPercent,
  progressLabel,
  importanceBadge,
  guideLocationParts,
  actionsDisabled = false
}: { 
  title: string; 
  coverUrl?: string; 
  itemType?: string;
  posterItemType?: string;
  rawItem?: any;
  subtitle1?: string; 
  subtitle2?: string; 
  preSubtitle?: string;
  coverTopText?: string;
  coverBottomText?: string;
  onCheck?: (e: React.MouseEvent) => void;
  onPlay?: (e: React.MouseEvent) => void;
  onSkip?: (e: React.MouseEvent) => void;
  onClick?: () => void;
  onTitleClick?: (e: React.MouseEvent) => void;
  language?: string;
  themeColor?: string;
  themeTextColor?: string;
  actionIcon?: 'check' | 'play';
  shouldBlurCover?: boolean;
  onRevealCover?: () => void;
  progressPercent?: number;
  progressLabel?: string;
  importanceBadge?: ImportanceBadgeStyle | null;
  guideLocationParts?: string[];
  actionsDisabled?: boolean;
}) => {
  const [activeAction, setActiveAction] = useState<'check' | 'play' | 'skip' | null>(null);
  const actionTimerRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      if (actionTimerRef.current) clearTimeout(actionTimerRef.current);
    };
  }, []);

  const handleActionClick = (e: React.MouseEvent, type: 'check' | 'play' | 'skip', callback?: (e: React.MouseEvent) => void) => {
    e.stopPropagation();
    if (activeAction || actionsDisabled) return;
    try { (e.currentTarget as HTMLButtonElement)?.blur(); } catch {}
    setActiveAction(type);

    if (actionTimerRef.current) clearTimeout(actionTimerRef.current);
    actionTimerRef.current = setTimeout(() => {
      callback && callback(e);
      setTimeout(() => setActiveAction(null), 180);
    }, 60);
  };

  const showBoth = !!(onCheck && onPlay);
  const showCheckAndSkip = !!(onCheck && onSkip && !onPlay);
  const hasAction = !!(onCheck || onPlay || onSkip);
  const isSinglePlay = actionIcon === 'play' || !!onPlay;
  const singleType: 'check' | 'play' = isSinglePlay ? 'play' : 'check';
  const singleHandler = onCheck || onPlay;

  return (
    <div 
      onClick={onClick}
      onMouseEnter={() => {
        if (rawItem) prefetchMediaDetails(rawItem);
      }}
      style={{ 
        minWidth: "180px", maxWidth: "180px", background: "var(--bg-secondary)", 
        border: `1px solid ${themeColor || "var(--border-color)"}`, borderRadius: "12px", 
        overflow: "hidden", cursor: "pointer", position: "relative",
        display: "flex", flexDirection: "column",
        boxShadow: themeColor ? `0 0 10px ${themeColor}33` : "none",
        "--title-hover-color": themeColor
      } as React.CSSProperties}
      className={`activity-card activity-card-portrait${itemType === 'guide' ? ' activity-card-guide' : ''}`}
    >
      <div 
        onClick={onTitleClick ? (e) => { e.stopPropagation(); onTitleClick(e); } : undefined}
        className={onTitleClick ? "card-series-title" : "card-item-title"}
        style={{ 
          padding: "0.5rem 0.75rem", 
          fontSize: "0.85rem", 
          fontWeight: 600, 
          borderBottom: "1px solid var(--border-color)", 
          whiteSpace: "nowrap", 
          overflow: "hidden", 
          textOverflow: "ellipsis", 
          cursor: onTitleClick ? "pointer" : "inherit",
          display: onTitleClick ? "flex" : "block",
          alignItems: "center",
          justifyContent: "space-between"
        }}
        title={title}
      >
        {onTitleClick ? (
          <>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{title}</span>
            <ChevronRight size={14} style={{ flexShrink: 0, marginLeft: "0.25rem", opacity: 0.7 }} />
          </>
        ) : (
          title
        )}
      </div>
      <div 
        className="card-media-cover" 
        style={{ width: "100%", height: "240px", background: "var(--bg-tertiary)", position: "relative", overflow: "hidden" }}
        onClick={shouldBlurCover ? (e) => {
          e.stopPropagation();
          onRevealCover?.();
        } : undefined}
      >
        <MediaPoster
          src={coverUrl}
          title={title}
          itemType={posterItemType || itemType || 'movie'}
          height="100%"
          width="100%"
          borderRadius={0}
          shouldBlur={shouldBlurCover}
        />
        {shouldBlurCover && (
          <div
            className="anti-spoiler-overlay"
            onClick={(e) => {
              e.stopPropagation();
              onRevealCover?.();
            }}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.35rem',
              padding: '0.5rem',
              textAlign: 'center',
              cursor: 'pointer',
              background: 'rgba(0, 0, 0, 0.45)',
              backdropFilter: 'blur(3px)',
              WebkitBackdropFilter: 'blur(3px)',
              color: '#fff',
              zIndex: 2,
              userSelect: 'none'
            }}
            title={language === 'es' ? 'Haz clic para revelar la portada' : 'Click to reveal cover'}
          >
            <div 
              className="anti-spoiler-icon-badge"
              style={{
                background: 'rgba(0, 0, 0, 0.65)',
                borderRadius: '50%',
                padding: '0.45rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid rgba(255, 255, 255, 0.25)',
                boxShadow: '0 2px 8px rgba(0,0,0,0.4)'
              }}
            >
              <Eye size={18} />
            </div>
            <span className="anti-spoiler-text" style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.02em', textShadow: '0 1px 4px rgba(0,0,0,0.9)' }}>
              {language === 'es' ? 'Anti-Spoiler' : 'Anti-Spoiler'}
            </span>
          </div>
        )}
        {coverTopText && (
          <div style={{ position: "absolute", top: 0, left: 0, right: 0, padding: "0.5rem", background: "linear-gradient(to bottom, rgba(0,0,0,0.8), transparent)", color: "#fff", fontSize: "0.85rem", fontWeight: 700, textShadow: "0 1px 3px rgba(0,0,0,0.8)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {coverTopText}
          </div>
        )}
        {coverBottomText && (
          <div className={getTagClass(coverBottomText.toLowerCase())} style={{ position: "absolute", bottom: "6px", left: "6px", padding: "2px 6px", borderRadius: "6px", fontSize: "0.68rem", fontWeight: 700, opacity: 0.92, backdropFilter: 'blur(4px)', zIndex: 2, pointerEvents: "none" }}>
            {(() => {
              const key = coverBottomText.toLowerCase();
              if (language === 'es') {
                const map: any = { "movie": "Película", "series": "Serie", "episode": "Serie", "anime": "Anime", "game": "Juego", "book": "Libro", "comic": "Cómic", "manga": "Manga", "guide": "Guía", "user": "Usuario" };
                return map[key] || coverBottomText;
              } else {
                const map: any = { "movie": "Movie", "series": "Series", "episode": "Series", "anime": "Anime", "game": "Game", "book": "Book", "comic": "Comic", "manga": "Manga", "guide": "Guide", "user": "User" };
                return map[key] || coverBottomText;
              }
            })()}
          </div>
        )}
        {importanceBadge && (
          <div
            style={{
              position: "absolute",
              top: "6px",
              left: "6px",
              padding: "2px 6px",
              borderRadius: "6px",
              fontSize: "0.68rem",
              fontWeight: 700,
              color: importanceBadge.color,
              background: importanceBadge.overlayBg,
              border: `1px solid ${importanceBadge.border}`,
              boxShadow: importanceBadge.glow || "none",
              backdropFilter: "blur(4px)",
              zIndex: 2,
              pointerEvents: "none"
            }}
          >
            {importanceBadge.label}
          </div>
        )}
        {progressLabel && (
          <div
            style={{
              position: "absolute",
              bottom: "6px",
              right: "6px",
              padding: "2px 6px",
              borderRadius: "6px",
              fontSize: "0.68rem",
              fontWeight: 700,
              color: "#ffffff",
              background: "rgba(15, 23, 42, 0.84)",
              border: `1px solid ${themeColor || "var(--color-guide)"}`,
              backdropFilter: "blur(4px)",
              zIndex: 2,
              pointerEvents: "none"
            }}
          >
            {progressLabel}
          </div>
        )}
      </div>
      {progressPercent !== undefined && (
        <div className="card-progress-bar" style={{ width: "100%", height: "3px", background: "rgba(255,255,255,0.1)", overflow: "hidden", flexShrink: 0 }}>
          <div
            style={{
              width: `${Math.min(100, Math.max(0, progressPercent))}%`,
              height: "100%",
              background: themeColor || "var(--color-guide)",
              transition: "width 0.25s ease"
            }}
          />
        </div>
      )}
      <div className="card-body-content" style={{ padding: "0.75rem", display: "flex", flexDirection: "column", gap: "0.25rem", flex: 1, minHeight: "2.5rem", paddingRight: preSubtitle ? "0.75rem" : ((showBoth || showCheckAndSkip) ? "75px" : hasAction ? "40px" : "0.75rem") }}>
        {guideLocationParts && guideLocationParts.length > 0 && (
          <div
            className="card-guide-location"
            title={guideLocationParts.join(' › ')}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "0.08rem",
              marginBottom: "0.1rem",
              minWidth: 0
            }}
          >
            {guideLocationParts.map((part, idx) => (
              <div
                key={idx}
                style={{
                  fontSize: idx === 0 ? "0.68rem" : "0.71rem",
                  color: idx === 0 ? "var(--text-muted, var(--text-secondary))" : "var(--text-secondary)",
                  fontWeight: idx === 0 ? 700 : 600,
                  lineHeight: 1.2,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  paddingLeft: idx > 0 ? `${Math.min(idx, 2) * 0.35}rem` : 0
                }}
              >
                {idx > 0 ? `› ${part}` : part}
              </div>
            ))}
          </div>
        )}
        {preSubtitle && <div className="card-pre-subtitle" style={{ fontSize: "0.95rem", color: "var(--text-primary)", fontWeight: 800, lineHeight: 1.2, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{preSubtitle}</div>}
        {(() => {
          const mobileTypeBadge = itemType === 'guide' && coverBottomText ? (
            <span
              className={`card-mobile-type-badge ${getTagClass(coverBottomText.toLowerCase())}`}
              style={{
                display: "none",
                padding: "1px 6px",
                borderRadius: "4px",
                fontSize: "0.64rem",
                fontWeight: 700,
                lineHeight: 1.25,
                flexShrink: 0
              }}
            >
              {(() => {
                const key = coverBottomText.toLowerCase();
                if (language === 'es') {
                  const map: any = { "movie": "Película", "series": "Serie", "episode": "Serie", "anime": "Anime", "game": "Juego", "book": "Libro", "comic": "Cómic", "manga": "Manga", "guide": "Guía", "user": "Usuario" };
                  return map[key] || coverBottomText;
                }
                const map: any = { "movie": "Movie", "series": "Series", "episode": "Series", "anime": "Anime", "game": "Game", "book": "Book", "comic": "Comic", "manga": "Manga", "guide": "Guide", "user": "User" };
                return map[key] || coverBottomText;
              })()}
            </span>
          ) : null;

          const mobileImportanceBadge = itemType === 'guide' && importanceBadge ? (
            <span
              className="card-mobile-importance-badge"
              style={{
                display: "none",
                padding: "1px 6px",
                borderRadius: "4px",
                fontSize: "0.64rem",
                fontWeight: 700,
                lineHeight: 1.25,
                flexShrink: 0,
                color: importanceBadge.color,
                background: importanceBadge.bg,
                border: `1px solid ${importanceBadge.border}`,
                boxShadow: importanceBadge.glow || "none"
              }}
            >
              {importanceBadge.label}
            </span>
          ) : null;

          if (subtitle1 || subtitle2) {
            return (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.15rem", paddingRight: preSubtitle ? ((showBoth || showCheckAndSkip) ? "68px" : hasAction ? "36px" : 0) : 0, minHeight: (preSubtitle && hasAction) ? "30px" : undefined, justifyContent: "center" }}>
                {(subtitle1 || mobileTypeBadge || mobileImportanceBadge) && (
                  <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", flexWrap: "wrap" }}>
                    {subtitle1 && <span style={{ fontSize: "0.9rem", color: "var(--text-primary)", fontWeight: 700 }}>{subtitle1}</span>}
                    {mobileTypeBadge}
                    {mobileImportanceBadge}
                  </div>
                )}
                {subtitle2 && <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", fontWeight: 500, lineHeight: 1.2, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{subtitle2}</div>}
              </div>
            );
          }
          if (mobileTypeBadge || mobileImportanceBadge) {
            return (
              <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", flexWrap: "wrap", marginTop: "0.1rem", minHeight: (preSubtitle && hasAction) ? "28px" : undefined }}>
                {mobileTypeBadge}
                {mobileImportanceBadge}
              </div>
            );
          }
          if (preSubtitle && hasAction) {
            return <div style={{ height: "28px" }} />;
          }
          return null;
        })()}
      </div>
      {showBoth ? (
        <div className="card-actions-wrap" style={{ position: "absolute", bottom: "0.5rem", right: "0.5rem", display: "flex", gap: "0.35rem", zIndex: 2, opacity: actionsDisabled ? 0.4 : undefined, pointerEvents: actionsDisabled ? 'none' : undefined }}>
          <button 
            onClick={(e) => handleActionClick(e, 'check', onCheck)}
            className={`btn-check-seen ${activeAction === 'check' ? 'is-checked-active' : ''}`}
            title={language === 'es' ? 'Marcar como completado' : 'Mark as completed'}
            style={{
              width: "30px", height: "30px", borderRadius: "50%",
              background: activeAction === 'check' ? (themeColor || "var(--accent-primary)") : "var(--bg-tertiary)",
              border: `2px solid ${activeAction === 'check' ? (themeColor || "var(--accent-primary)") : (themeColor || "var(--text-muted)")}`,
              display: "flex", alignItems: "center", justifyContent: "center",
              cursor: "pointer",
              color: activeAction === 'check' ? (themeTextColor || "#ffffff") : (themeColor || "var(--text-primary)"),
              "--btn-hover-bg": themeColor,
              "--btn-hover-text": themeTextColor,
              transition: "background 0.15s ease, color 0.15s ease"
            } as React.CSSProperties}
          >
            <Check size={15} />
          </button>
          <button 
            onClick={(e) => handleActionClick(e, 'play', onPlay)}
            className={`btn-check-seen ${activeAction === 'play' ? 'is-checked-active' : ''}`}
            title={language === 'es' ? 'Comenzar' : 'Start'}
            style={{
              width: "30px", height: "30px", borderRadius: "50%",
              background: activeAction === 'play' ? (themeColor || "var(--accent-primary)") : "var(--bg-tertiary)",
              border: `2px solid ${activeAction === 'play' ? (themeColor || "var(--accent-primary)") : (themeColor || "var(--text-muted)")}`,
              display: "flex", alignItems: "center", justifyContent: "center",
              cursor: "pointer",
              color: activeAction === 'play' ? (themeTextColor || "#ffffff") : (themeColor || "var(--text-primary)"),
              "--btn-hover-bg": themeColor,
              "--btn-hover-text": themeTextColor,
              transition: "background 0.15s ease, color 0.15s ease"
            } as React.CSSProperties}
          >
            <Play size={14} style={{ marginLeft: '2px' }} />
          </button>
        </div>
      ) : showCheckAndSkip ? (
        <div className="card-actions-wrap" style={{ position: "absolute", bottom: "0.5rem", right: "0.5rem", display: "flex", gap: "0.35rem", zIndex: 2 }}>
          <button 
            onClick={(e) => handleActionClick(e, 'skip', onSkip)}
            className={`btn-check-seen ${activeAction === 'skip' ? 'is-checked-active' : ''}`}
            title={language === 'es' ? 'Saltear obra' : 'Skip item'}
            style={{
              width: "30px", height: "30px", borderRadius: "50%",
              background: activeAction === 'skip' ? "var(--text-secondary)" : "var(--bg-tertiary)",
              border: "2px solid var(--border-color)",
              display: "flex", alignItems: "center", justifyContent: "center",
              cursor: "pointer",
              color: activeAction === 'skip' ? "#ffffff" : "var(--text-secondary)",
              "--btn-hover-bg": "var(--text-secondary)",
              "--btn-hover-text": "#ffffff",
              transition: "background 0.15s ease, color 0.15s ease"
            } as React.CSSProperties}
          >
            <SkipForward size={13} />
          </button>
          <button 
            onClick={(e) => handleActionClick(e, 'check', onCheck)}
            className={`btn-check-seen ${activeAction === 'check' ? 'is-checked-active' : ''}`}
            title={language === 'es' ? 'Marcar como completado' : 'Mark as completed'}
            style={{
              width: "30px", height: "30px", borderRadius: "50%",
              background: activeAction === 'check' ? (themeColor || "var(--accent-primary)") : "var(--bg-tertiary)",
              border: `2px solid ${activeAction === 'check' ? (themeColor || "var(--accent-primary)") : (themeColor || "var(--text-muted)")}`,
              display: "flex", alignItems: "center", justifyContent: "center",
              cursor: "pointer",
              color: activeAction === 'check' ? (themeTextColor || "#ffffff") : (themeColor || "var(--text-primary)"),
              "--btn-hover-bg": themeColor,
              "--btn-hover-text": themeTextColor,
              transition: "background 0.15s ease, color 0.15s ease"
            } as React.CSSProperties}
          >
            <Check size={15} />
          </button>
        </div>
      ) : hasAction ? (
        <div className="card-actions-wrap" style={{ position: "absolute", bottom: "0.5rem", right: "0.5rem", zIndex: 2 }}>
          <button 
            onClick={(e) => handleActionClick(e, singleType, singleHandler)}
            className={`btn-check-seen ${activeAction === singleType ? 'is-checked-active' : ''}`}
            title={onPlay ? (language === 'es' ? 'Reanudar en Continuar' : 'Resume in Continue') : (language === 'es' ? 'Marcar como completado' : 'Mark as completed')}
            style={{
              width: "32px", height: "32px", borderRadius: "50%",
              background: activeAction === singleType ? (themeColor || "var(--accent-primary)") : "var(--bg-tertiary)",
              border: `2px solid ${activeAction === singleType ? (themeColor || "var(--accent-primary)") : (themeColor || "var(--text-muted)")}`,
              display: "flex", alignItems: "center", justifyContent: "center",
              cursor: "pointer",
              color: activeAction === singleType ? (themeTextColor || "#ffffff") : (themeColor || "var(--text-primary)"),
              "--btn-hover-bg": themeColor,
              "--btn-hover-text": themeTextColor,
              transition: "background 0.15s ease, color 0.15s ease"
            } as React.CSSProperties}
          >
            {isSinglePlay ? <Play size={15} style={{ marginLeft: '2px' }} /> : <Check size={16} />}
          </button>
        </div>
      ) : null}
    </div>
  );
};

const inFlightSeriesEpisodes = new Map<string, Promise<any[]>>();

const prefetchBatchSeriesEpisodes = (externalIds: string[], maxAgeMs = 60 * 60 * 1000) => {
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const raw of externalIds) {
    const extId = String(raw || '').trim();
    if (!extId || seen.has(extId)) continue;
    seen.add(extId);
    const cacheKey = `${extId}_all_episodes`;
    const cached = getCachedSeries(cacheKey);
    if (Array.isArray(cached) && cached.length > 0 && !isCachedSeriesStale(cacheKey, maxAgeMs)) continue;
    if (inFlightSeriesEpisodes.has(extId)) continue;
    missing.push(extId);
  }
  if (missing.length === 0) return;

  const batchPromise = apiClient
    .post('/search/series/batch-episodes', { external_ids: missing })
    .then((res) => (res.data && typeof res.data === 'object' ? res.data : {}))
    .catch(() => ({} as Record<string, any[]>));

  for (const extId of missing) {
    const perIdPromise = batchPromise
      .then((map: Record<string, any[]>) => {
        const eps = Array.isArray(map[extId]) ? map[extId] : [];
        if (eps.length > 0) {
          setCachedSeries(`${extId}_all_episodes`, eps);
        }
        return eps;
      })
      .finally(() => {
        inFlightSeriesEpisodes.delete(extId);
      });
    inFlightSeriesEpisodes.set(extId, perIdPromise);
  }
};

const getSeriesEpisodesFast = (externalId: string, isComic: boolean): Promise<any[]> => {
  const cacheKeyAll = `${externalId}_all_episodes`;
  const cachedAllEps = getCachedSeries(cacheKeyAll);
  if (cachedAllEps && Array.isArray(cachedAllEps) && cachedAllEps.length > 0) {
    return Promise.resolve(cachedAllEps);
  }
  const existing = inFlightSeriesEpisodes.get(externalId);
  if (existing) {
    return existing;
  }
  const promise = apiClient
    .get(isComic ? `/search/comic/volume/${externalId}/issues` : `/search/series/${externalId}/episodes`)
    .then((res) => {
      const data = Array.isArray(res.data) ? res.data : [];
      if (data.length > 0) {
        setCachedSeries(cacheKeyAll, data);
      }
      return data;
    })
    .catch(() => [])
    .finally(() => {
      inFlightSeriesEpisodes.delete(externalId);
    });
  inFlightSeriesEpisodes.set(externalId, promise);
  return promise;
};

const areHomeCardPropsEqual = (prev: any, next: any) => (
  prev.item?.id === next.item?.id &&
  prev.item?.status === next.item?.status &&
  prev.item?.tracking_list_id === next.item?.tracking_list_id &&
  prev.item?.last_seen_episode === next.item?.last_seen_episode &&
  prev.item?.image_url === next.item?.image_url &&
  prev.item?.title === next.item?.title &&
  prev.item?.pages_read === next.item?.pages_read &&
  prev.item?.total_pages === next.item?.total_pages &&
  prev.item?.completed_at === next.item?.completed_at &&
  prev.language === next.language &&
  prev.actionIcon === next.actionIcon &&
  prev.variant === next.variant &&
  prev.themeColor === next.themeColor &&
  prev.themeTextColor === next.themeTextColor
);

const ActiveSeriesCard = React.memo(({ item, onUpdate, language, onOpenSeries, themeColor, themeTextColor, actionIcon = 'check', variant = 'episode' }: { item: any, onUpdate: () => void, language: string, onOpenSeries: (item: any) => void, themeColor?: string, themeTextColor?: string, actionIcon?: 'check' | 'play', variant?: 'episode' | 'poster' }) => {
  const { user } = useAuth();
  const [isCoverRevealed, setIsCoverRevealed] = useState(false);
  const [isJustChecked, setIsJustChecked] = useState(false);
  const justCheckedTimerRef = useRef<any>(null);
  const [isJustPlayed, setIsJustPlayed] = useState(false);
  const justPlayedTimerRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      if (justCheckedTimerRef.current) clearTimeout(justCheckedTimerRef.current);
      if (justPlayedTimerRef.current) clearTimeout(justPlayedTimerRef.current);
    };
  }, []);
  const pad = (n: number) => n < 10 ? '0' + n : n;
  const isComic = item.item_type === 'comic' || String(item.external_id || '').startsWith('cv_vol_') || String(item.external_id || '').startsWith('metron_series_');

  // Helpers for episode categorization and chronological sorting
  const isExtraEpisode = (ep: any) => {
    if (isComic) return false;
    return ep.is_extra || ep.ep_type === 'insignificant_special' || (ep.season_number === 0 && !ep.is_significant_special && ep.ep_type !== 'significant_special');
  };

  const isSpecialEpisode = (ep: any) => {
    if (isComic) return false;
    return ep.is_significant_special || ep.ep_type === 'significant_special' || (ep.episode_number == null && !ep.is_extra && ep.season_number > 0);
  };

  const readSkippedSpecialsMap = (): Record<string, boolean> => {
    try {
      const raw = localStorage.getItem('pathd_guide_skipped_eps_v1');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };
  const skippedSpecialsRef = useRef<Record<string, boolean>>(readSkippedSpecialsMap());
  const syncedSpecialsKeyRef = useRef<string>('');

  const isEpSkippedSpecial = (ep: any, trackedList?: any[]) => {
    if (isComic || !isSpecialEpisode(ep)) return false;
    const rawId = String(ep.external_id || ep.id || '').trim();
    const cleanId = rawId.replace('tvm-ep-', '');
    const map = skippedSpecialsRef.current;
    if (map[rawId] || map[`tvm-ep-${cleanId}`] || map[cleanId]) return true;
    if (Array.isArray(trackedList)) {
      const match = trackedList.find((t: any) => {
        const te = String(t.external_id || '');
        return te === rawId || te === `tvm-ep-${cleanId}` || te.replace('tvm-ep-', '') === cleanId;
      });
      if (match?.is_skipped) return true;
    }
    return false;
  };

  const sortEpisodesChronologically = (eps: any[]) => {
    if (isComic) {
      return sortComicIssues(eps);
    }
    return [...eps].sort((a: any, b: any) => {
      const aIsSpecial = isSpecialEpisode(a);
      const bIsSpecial = isSpecialEpisode(b);
      const aAir = a.airdate || a.air_date || (a.airstamp ? a.airstamp.substring(0, 10) : null);
      const bAir = b.airdate || b.air_date || (b.airstamp ? b.airstamp.substring(0, 10) : null);

      if ((aIsSpecial || bIsSpecial) && aAir && bAir && aAir !== bAir) {
        return new Date(aAir).getTime() - new Date(bAir).getTime();
      }

      const sA = a.season_number === 0 ? (aIsSpecial ? 0 : 9999) : (a.season_number || 1);
      const sB = b.season_number === 0 ? (bIsSpecial ? 0 : 9999) : (b.season_number || 1);
      if (sA !== sB) return sA - sB;

      const eA = a.episode_number != null ? a.episode_number : 0;
      const eB = b.episode_number != null ? b.episode_number : 0;
      return eA - eB;
    });
  };

  const computeNextCandidate = (trackedList: any[], allEpisodesOverride?: any[]) => {
    const allEps = allEpisodesOverride || getCachedSeries(`${item.external_id}_all_episodes`);
    if (allEps && Array.isArray(allEps) && allEps.length > 0 && trackedList && Array.isArray(trackedList)) {
      const now = Date.now();
      const validEps = !isComic ? allEps.filter((ep: any) => !isExtraEpisode(ep)) : allEps;
      const sortedValidEps = sortEpisodesChronologically(validEps);

      // Build O(1) lookup maps ONCE per call instead of O(E * T) linear .find() scans
      const byExtId = new Map<string, any>();
      const byCleanId = new Map<string, any>();
      const bySeKey = new Map<string, any>();
      for (const t of (trackedList || [])) {
        if (t.external_id) {
          const extStr = String(t.external_id);
          byExtId.set(extStr, t);
          const clean = isComic
            ? extStr.replace('cv_issue_', '').replace('metron_issue_', '').replace('metron_', '').replace('cv_', '')
            : extStr.replace('tvm-ep-', '');
          if (clean) byCleanId.set(clean, t);
        }
        if (!isComic) {
          if (t.season_number != null && t.episode_number != null) {
            bySeKey.set(`${t.season_number}:${t.episode_number}`, t);
          } else if (t.title) {
            const m = String(t.title).match(/S(\d{1,3})E(\d{1,4})/i);
            if (m) bySeKey.set(`${parseInt(m[1], 10)}:${parseInt(m[2], 10)}`, t);
          }
        }
      }

      const getTracked = (ep: any) => {
        if (isComic) {
          const cleanId = String(ep.id || ep.external_id || '').replace('cv_issue_', '').replace('metron_issue_', '').replace('metron_', '').replace('cv_', '');
          const direct = byExtId.get(`cv_issue_${cleanId}`) || byExtId.get(`metron_issue_${cleanId}`) || byCleanId.get(cleanId);
          if (direct) return direct;
          if (ep.issue_number) {
            return (trackedList || []).find((t: any) => t.title && (t.title.includes(`#${ep.issue_number}`) || t.episode_number == ep.issue_number));
          }
          return undefined;
        }
        const cleanTvmId = String(ep.id).replace('tvm-ep-', '');
        return (
          byExtId.get(`tvm-ep-${cleanTvmId}`) ||
          byCleanId.get(cleanTvmId) ||
          (ep.season_number != null && ep.episode_number != null ? bySeKey.get(`${ep.season_number}:${ep.episode_number}`) : undefined)
        );
      };

      const getIssueCachedState = (ep: any) => {
        const cleanId = String(ep.id || ep.external_id || '').replace('metron_issue_', '').replace('metron_', '').replace('cv_issue_', '').replace('cv_', '');
        const extIdKey = String(ep.external_id || ep.id).startsWith('cv_') || String(ep.external_id || ep.id).startsWith('metron_') ? String(ep.external_id || ep.id) : `metron_issue_${cleanId}`;
        return getCachedSeries(`issue_state_${extIdKey}`) || getCachedSeries(`issue_state_cv_issue_${cleanId}`) || getCachedSeries(`issue_state_metron_issue_${cleanId}`) || getCachedSeries(`issue_state_${cleanId}`) || getCachedSeries(`issue_state_cv_issue_metron_issue_${cleanId}`);
      };

      // 1. Prioritize any issue/episode explicitly currently in progress (reading/watching or pages_read > 0 and not complete)
      const inProgressCandidate = sortedValidEps.find((ep: any) => {
        const t = getTracked(ep);
        if ((t && t.is_completed) || isEpCompletedGlobally(ep, isComic)) return false;
        const cached = isComic ? getIssueCachedState(ep) : null;
        if (cached && cached.status === 'read') return false;
        if (cached && (cached.status === 'reading' || (cached.pages_read && cached.pages_read > 0))) {
          return true;
        }
        if (t && (t.status === 'reading' || (t.pages_read && t.pages_read > 0))) {
          return true;
        }
        return false;
      });

      if (inProgressCandidate) {
        return { nextEp: inProgressCandidate, isCaughtUp: false, initialLoad: false };
      }

      // Find the latest index with a confirmed past airdate so dateless TBA episodes
      // at the end of a series/season are treated as UNAIRED (never shown in "Continuar"),
      // while older shows with a single missing date before already-aired episodes still work.
      let lastConfirmedAiredIdx = -1;
      if (!isComic) {
        for (let idx = 0; idx < sortedValidEps.length; idx++) {
          const ep = sortedValidEps[idx];
          if (ep.airstamp) {
            if (new Date(ep.airstamp).getTime() <= now) lastConfirmedAiredIdx = idx;
          } else if (ep.airdate || ep.air_date) {
            const ad = ep.airdate || ep.air_date;
            const at = ep.airtime || '00:00';
            if (new Date(`${ad}T${at}:00Z`).getTime() <= now) lastConfirmedAiredIdx = idx;
          }
        }
      }

      const aired = sortedValidEps.filter((ep: any, idx: number) => {
        const t = getTracked(ep);
        if ((t && (t.is_completed || t.status === 'reading' || (t.pages_read && t.pages_read > 0))) || isEpCompletedGlobally(ep, isComic)) {
          return true;
        }
        const cached = isComic ? getIssueCachedState(ep) : null;
        if (cached && (cached.status === 'read' || cached.status === 'reading' || (cached.pages_read && cached.pages_read > 0))) {
          return true;
        }

        if (isComic) {
          if (ep.air_date || ep.airdate) {
            const ad = ep.air_date || ep.airdate;
            return new Date(ad).getTime() <= now;
          }
          return true;
        }
        if (ep.airstamp) return new Date(ep.airstamp).getTime() <= now;
        if (ep.airdate || ep.air_date) {
          const ad = ep.airdate || ep.air_date;
          const at = ep.airtime || '00:00';
          return new Date(`${ad}T${at}:00Z`).getTime() <= now;
        }
        return idx < lastConfirmedAiredIdx;
      });
      if (aired.length > 0) {
        const effectiveAired = isComic ? aired : aired.filter((ep: any) => !isEpSkippedSpecial(ep, trackedList));
        if (effectiveAired.length === 0) {
          return { nextEp: null, isCaughtUp: true, initialLoad: false };
        }
        const airedCounts = effectiveAired.map((ep: any) => {
          const t = getTracked(ep);
          const listCount = (t?.consumption_count !== undefined) ? t.consumption_count : (t?.is_completed ? 1 : 0);
          if (listCount > 0) return listCount;
          return isEpCompletedGlobally(ep, isComic) ? 1 : 0;
        });
        const minSeen = Math.min(...airedCounts);
        const maxSeen = Math.max(...airedCounts);
        if (minSeen === maxSeen && minSeen > 0) {
          return { nextEp: null, isCaughtUp: true, initialLoad: false };
        }
        
        // Pick the next episode in chronological order (including non-skipped significant specials)
        const targetCycle = minSeen + 1;
        let lastWatchedIndex = -1;
        for (let i = effectiveAired.length - 1; i >= 0; i--) {
          if (airedCounts[i] >= targetCycle) {
            lastWatchedIndex = i;
            break;
          }
        }

        let candidate = null;
        if (lastWatchedIndex !== -1 && lastWatchedIndex + 1 < effectiveAired.length) {
          candidate = effectiveAired.slice(lastWatchedIndex + 1).find((_: any, idx: number) => airedCounts[lastWatchedIndex + 1 + idx] < targetCycle) || null;
        }
        if (!candidate) {
          candidate = effectiveAired.find((_: any, idx: number) => airedCounts[idx] < targetCycle) || null;
        }

        if (candidate) {
          return { nextEp: candidate, isCaughtUp: false, initialLoad: false };
        }
        if (!isComic && maxSeen > 0) {
          return { nextEp: null, isCaughtUp: true, initialLoad: false };
        }
      }
    }
    return { nextEp: null, isCaughtUp: false, initialLoad: true };
  };

  // Compute initial card state ONCE on mount (never on every re-render), preferring cached next_candidate for 0ms mount
  const initStateRef = useRef<{
    nextEp: any;
    isCaughtUp: boolean;
    tracked: any[];
    isInitialLoad: boolean;
  } | null>(null);
  if (!initStateRef.current) {
    const rawInitialCachedList = item.tracking_list_id ? getCachedSeries(`list_${item.tracking_list_id}`) : [];
    const hasInitialCachedList = Array.isArray(rawInitialCachedList);
    const initialCachedList = hasInitialCachedList ? rawInitialCachedList : [];
    const initialSavedNext = getCachedSeries(`next_candidate_${item.id}`);
    const initialPersistedCaughtUp = isItemMarkedCaughtUp(item.id);

    if (initialSavedNext && (initialSavedNext.nextEp || initialSavedNext.isCaughtUp)) {
      initStateRef.current = {
        nextEp: initialSavedNext.nextEp || null,
        isCaughtUp: Boolean(!initialSavedNext.nextEp && (initialSavedNext.isCaughtUp || initialPersistedCaughtUp)),
        tracked: initialCachedList,
        isInitialLoad: false,
      };
    } else {
      const initialComputed = hasInitialCachedList
        ? computeNextCandidate(initialCachedList)
        : { nextEp: null, isCaughtUp: false, initialLoad: true };
      initStateRef.current = {
        nextEp: initialComputed.nextEp || null,
        isCaughtUp: initialComputed.nextEp ? false : (initialComputed.isCaughtUp || initialPersistedCaughtUp || false),
        tracked: initialCachedList,
        isInitialLoad: Boolean(initialComputed.initialLoad && !initialPersistedCaughtUp),
      };
    }
  }

  const [nextEp, setNextEp] = useState<any>(initStateRef.current.nextEp);
  const [isCaughtUp, setIsCaughtUp] = useState<boolean>(initStateRef.current.isCaughtUp);

  const finaleStatus = useMemo(() => {
    if (isComic || variant === 'poster' || !nextEp || isSpecialEpisode(nextEp)) {
      return { isSeasonFinale: false, isLastRegularOfAll: false };
    }
    const allEps = item?.external_id ? getCachedSeries(`${item.external_id}_all_episodes`) : null;
    if (!Array.isArray(allEps) || allEps.length === 0) {
      return { isSeasonFinale: false, isLastRegularOfAll: false };
    }
    const regularEps = allEps.filter((ep: any) => !isExtraEpisode(ep) && !isSpecialEpisode(ep) && Number(ep.season_number) > 0);
    if (regularEps.length === 0) {
      return { isSeasonFinale: false, isLastRegularOfAll: false };
    }
    const curSeason = Number(nextEp.season_number);
    const curEpNum = Number(nextEp.episode_number) || 0;
    const seasonRegularEps = regularEps.filter((ep: any) => Number(ep.season_number) === curSeason);
    const maxEpInSeason = seasonRegularEps.length > 0
      ? Math.max(...seasonRegularEps.map((ep: any) => Number(ep.episode_number) || 0))
      : -1;
    const isSeasonFinale = seasonRegularEps.length > 0 && curEpNum === maxEpInSeason;
    const maxSeason = Math.max(...regularEps.map((ep: any) => Number(ep.season_number) || 0));
    const isLastRegularOfAll = isSeasonFinale && curSeason === maxSeason;
    return { isSeasonFinale, isLastRegularOfAll };
  }, [isComic, variant, nextEp?.season_number, nextEp?.episode_number, item?.external_id]);

  const [seriesEndedStatus, setSeriesEndedStatus] = useState<boolean | null>(() => {
    if (!item?.external_id) return null;
    const cachedMeta = getCachedSeriesMetadata(item.external_id) || getCachedSeries(`series_${item.external_id}`);
    if (cachedMeta && (cachedMeta.status || cachedMeta.is_ended !== undefined)) {
      return cachedMeta.status === 'Ended' || cachedMeta.status === 'Finished' || cachedMeta.status === 'Canceled' || cachedMeta.is_ended === true;
    }
    try {
      const raw = localStorage.getItem('pathd_series_ended_map_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && item.external_id in parsed) {
          return Boolean(parsed[item.external_id]);
        }
      }
    } catch {}
    return null;
  });

  useEffect(() => {
    if (!finaleStatus.isLastRegularOfAll || seriesEndedStatus !== null || !item?.external_id) return;
    let cancelled = false;
    apiClient.get(`/search/series/${item.external_id}`)
      .then((res) => {
        const sData = res.data;
        if (!sData || cancelled) return;
        const ended = sData.status === 'Ended' || sData.status === 'Finished' || sData.status === 'Canceled' || sData.is_ended === true;
        setSeriesEndedStatus(ended);
        const existingCached = getCachedSeriesMetadata(item.external_id) || {};
        setCachedSeriesMetadata(item.external_id, { ...existingCached, ...sData, status: sData.status });
        try {
          const raw = localStorage.getItem('pathd_series_ended_map_v1');
          const parsed = raw ? JSON.parse(raw) : {};
          parsed[item.external_id] = ended;
          localStorage.setItem('pathd_series_ended_map_v1', JSON.stringify(parsed));
        } catch {}
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [finaleStatus.isLastRegularOfAll, seriesEndedStatus, item?.external_id]);

  const finaleBadge = finaleStatus.isLastRegularOfAll && seriesEndedStatus === true
    ? {
        label: language === 'es' ? 'Final de serie' : 'Series finale',
        bg: 'rgba(168, 85, 247, 0.18)',
        color: '#c084fc',
        border: 'rgba(168, 85, 247, 0.45)',
      }
    : finaleStatus.isSeasonFinale
    ? {
        label: language === 'es' ? 'Final de temporada' : 'Season finale',
        bg: 'rgba(245, 158, 11, 0.16)',
        color: '#f59e0b',
        border: 'rgba(245, 158, 11, 0.42)',
      }
    : null;
  const [trackedEpisodes, setTrackedEpisodes] = useState<any[]>(initStateRef.current.tracked);
  const [isLoading, setIsLoading] = useState(false);
  const [isInitialLoad, setIsInitialLoad] = useState<boolean>(initStateRef.current.isInitialLoad);
  // True when episodes/issues could not be loaded (timeout, rate-limit): keep the card visible instead of hiding it
  const [loadFailed, setLoadFailed] = useState<boolean>(false);
  const retryAttemptRef = useRef<number>(0);
  const retryTimerRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setIsCoverRevealed(false);
  }, [nextEp?.id, nextEp?.name]);

  // Sync skipped special episodes from backend once episodes are cached for this series/anime
  useEffect(() => {
    if (isComic || !item.external_id) return;
    const allEps = getCachedSeries(`${item.external_id}_all_episodes`);
    if (!Array.isArray(allEps) || allEps.length === 0) return;
    const specialIds = allEps
      .filter((ep: any) => isSpecialEpisode(ep) && (ep.external_id || ep.id != null))
      .map((ep: any) => {
        const raw = String(ep.external_id || ep.id);
        return raw.startsWith('tvm-ep-') || raw.startsWith('anilist') ? raw : `tvm-ep-${raw}`;
      });
    if (specialIds.length === 0) return;
    const syncKey = `${item.external_id}:${specialIds.length}`;
    if (syncedSpecialsKeyRef.current === syncKey) return;
    syncedSpecialsKeyRef.current = syncKey;

    let cancelled = false;
    apiClient.post('/users/me/progress/bulk-check', { external_ids: specialIds, only_skipped: true })
      .then((res) => {
        if (cancelled || !res.data || typeof res.data !== 'object') return;
        const nextMap = { ...readSkippedSpecialsMap() };
        let changed = false;
        for (const [id, isSk] of Object.entries(res.data as Record<string, boolean>)) {
          if (isSk && !nextMap[id]) {
            nextMap[id] = true;
            changed = true;
          } else if (!isSk && nextMap[id]) {
            delete nextMap[id];
            changed = true;
          }
        }
        skippedSpecialsRef.current = nextMap;
        if (changed) {
          try {
            localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(nextMap));
          } catch {}
          const freshList = item.tracking_list_id ? getCachedSeries(`list_${item.tracking_list_id}`) : trackedEpisodes;
          const recomputed = computeNextCandidate(Array.isArray(freshList) ? freshList : trackedEpisodes, allEps);
          if (recomputed.nextEp) {
            setNextEp(recomputed.nextEp);
            setIsCaughtUp(false);
            syncItemCaughtUpFlag(item.id, false);
            setCachedSeries(`next_candidate_${item.id}`, { nextEp: recomputed.nextEp, isCaughtUp: false });
          } else if (recomputed.isCaughtUp) {
            setNextEp(null);
            setIsCaughtUp(true);
            syncItemCaughtUpFlag(item.id, true);
            setCachedSeries(`next_candidate_${item.id}`, { nextEp: null, isCaughtUp: true });
          }
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [item.external_id, nextEp?.id]);

  const handleSkipSpecial = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!nextEp || isComic || !isSpecialEpisode(nextEp) || isLoading) return;
    const rawId = String(nextEp.external_id || nextEp.id || '').trim();
    if (!rawId) return;
    const epExtId = rawId.startsWith('tvm-ep-') || rawId.startsWith('anilist') ? rawId : `tvm-ep-${rawId}`;

    const prevMap = { ...skippedSpecialsRef.current };
    const nextMap = { ...prevMap, [epExtId]: true };
    skippedSpecialsRef.current = nextMap;
    try {
      localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(nextMap));
    } catch {}

    optimisticLockUntilRef.current = Date.now() + 2500;
    const cachedAllEps = getCachedSeries(`${item.external_id}_all_episodes`);
    const freshList = item.tracking_list_id ? getCachedSeries(`list_${item.tracking_list_id}`) : trackedEpisodes;
    const recomputed = computeNextCandidate(Array.isArray(freshList) ? freshList : trackedEpisodes, Array.isArray(cachedAllEps) ? cachedAllEps : undefined);
    if (recomputed.nextEp) {
      setNextEp(recomputed.nextEp);
      setIsCaughtUp(false);
      syncItemCaughtUpFlag(item.id, false);
      setCachedSeries(`next_candidate_${item.id}`, { nextEp: recomputed.nextEp, isCaughtUp: false });
    } else {
      setNextEp(null);
      setIsCaughtUp(true);
      syncItemCaughtUpFlag(item.id, true);
      setCachedSeries(`next_candidate_${item.id}`, { nextEp: null, isCaughtUp: true });
    }

    const optimisticMovedItem = { ...item, updated_at: new Date().toISOString() };
    updateCachedShelfItem(optimisticMovedItem);
    window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: optimisticMovedItem } }));

    try {
      await apiClient.post('/lists/progress/bulk-set-episodes', {
        external_ids: [epExtId],
        completed: false,
        skipped: true,
        item_type: item.item_type === 'anime' ? 'anime' : 'series',
      });
      window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: [epExtId], item: optimisticMovedItem } }));
      if (!recomputed.nextEp) {
        onUpdate();
      }
    } catch (err) {
      console.error('Failed to skip special episode from Home', err);
      skippedSpecialsRef.current = prevMap;
      try {
        localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(prevMap));
      } catch {}
      fetchNextEpisode(true);
    }
  };

  const optimisticLockUntilRef = useRef<number>(0);

  const fetchNextEpisode = async (force = false) => {
    // Check if we already have a valid candidate from cache to avoid flicker
    const rawCachedList = item.tracking_list_id ? getCachedSeries(`list_${item.tracking_list_id}`) : [];
    if (Array.isArray(rawCachedList)) {
      const syncCandidate = computeNextCandidate(rawCachedList);
      if (syncCandidate.nextEp && Date.now() >= optimisticLockUntilRef.current) {
        setNextEp(syncCandidate.nextEp);
        setIsCaughtUp(false);
        setIsInitialLoad(false);
        setCachedSeries(`next_candidate_${item.id}`, { nextEp: syncCandidate.nextEp, isCaughtUp: false });
      }
    }

    setIsLoading(true);
    let resolved = true;
    try {
      // Reuse batch-hydrated tracking list cache when not forcing a single-card refresh.
      // If Home's single /lists/batch-items request is in flight or hasn't hydrated yet (e.g. cached library
      // rendered at t=0ms before GET /library/ returned), NEVER fire N individual GET /lists/{id} requests;
      // Home will dispatch 'home-batch-synced' as soon as the single batched query finishes.
      let cachedListNow = item.tracking_list_id ? getCachedSeries(`list_${item.tracking_list_id}`) : null;
      if (!force && item.tracking_list_id && !Array.isArray(cachedListNow)) {
        if (activeHomeBatchListsPromise) {
          await activeHomeBatchListsPromise;
          cachedListNow = getCachedSeries(`list_${item.tracking_list_id}`);
        } else if (!homeBatchListsHydrated) {
          // Batch lists not ready yet: keep the card in its loading state (do NOT hide it).
          // Home dispatches 'home-batch-synced' once hydrated.
          resolved = false;
          setIsLoading(false);
          return;
        }
      }
      const listPromise = item.tracking_list_id
        ? (!force && Array.isArray(cachedListNow)
            ? Promise.resolve(cachedListNow)
            : apiClient.get(`/lists/${item.tracking_list_id}`).then(res => res.data.items || []).catch(err => {
                if (err?.response?.status === 404) {
                  return [];
                }
                console.error("Failed to load tracking list for Home card", err);
                return getCachedSeries(`list_${item.tracking_list_id}`) || [];
              }))
        : Promise.resolve([]);

      const episodesPromise = getSeriesEpisodesFast(item.external_id, isComic);

      const [currentTracked, allEps] = await Promise.all([listPromise, episodesPromise]);

      if (Date.now() < optimisticLockUntilRef.current && !force) {
        // We are currently applying an optimistic mark seen, do not overwrite state with potentially stale server response
        return;
      }

      if (item.tracking_list_id && Array.isArray(currentTracked)) {
        setTrackedEpisodes(currentTracked);
        setCachedSeries(`list_${item.tracking_list_id}`, currentTracked);
      }

      const recomputed = computeNextCandidate(currentTracked, allEps);
      if (recomputed.nextEp) {
        retryAttemptRef.current = 0;
        setLoadFailed(false);
        setNextEp(recomputed.nextEp);
        setIsCaughtUp(false);
        syncItemCaughtUpFlag(item.id, false);
        setCachedSeries(`next_candidate_${item.id}`, { nextEp: recomputed.nextEp, isCaughtUp: false });
      } else if (recomputed.isCaughtUp) {
        retryAttemptRef.current = 0;
        setLoadFailed(false);
        setIsCaughtUp(true);
        setNextEp(null);
        syncItemCaughtUpFlag(item.id, true);
        setCachedSeries(`next_candidate_${item.id}`, { nextEp: null, isCaughtUp: true });
      } else {
        // Only persist caught-up when we actually fetched episodes AND have tracked episodes.
        // Never persist caught-up when allEps is empty (e.g. TVMaze rate-limit or transient network failure),
        // otherwise active shows get permanently hidden in localStorage across Home and Profile.
        const allEpsCount = Array.isArray(allEps) ? allEps.length : 0;
        if (allEpsCount > 0 && Array.isArray(currentTracked) && currentTracked.length > 0) {
          retryAttemptRef.current = 0;
          setLoadFailed(false);
          setIsCaughtUp(true);
          syncItemCaughtUpFlag(item.id, true);
          setCachedSeries(`next_candidate_${item.id}`, { nextEp: null, isCaughtUp: true });
        } else {
          setIsCaughtUp(false);
          syncItemCaughtUpFlag(item.id, false);
          if (allEpsCount === 0) {
            // Episodes/issues failed to load (timeout / rate-limit): keep the card visible and retry with backoff
            resolved = false;
            setLoadFailed(true);
            const delays = [3000, 8000, 15000];
            const attempt = retryAttemptRef.current;
            if (attempt < delays.length) {
              retryAttemptRef.current = attempt + 1;
              if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
              retryTimerRef.current = setTimeout(() => {
                fetchNextEpisode(false);
              }, delays[attempt]);
            }
          }
        }
        setNextEp(null);
      }
    } catch (e) {
      console.error("Failed to load next episode/issue for card", e);
      resolved = false;
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
      if (resolved) setIsInitialLoad(false);
    }
  };

  useEffect(() => {
    if (Date.now() >= optimisticLockUntilRef.current) {
      fetchNextEpisode();
    }

    const handleUpdate = (e: Event) => {
      const detailItem = (e as CustomEvent)?.detail?.item;
      // Ignore global (non-targeted) library-updated / progress-updated broadcasts here:
      // Home's top-level listener already refreshes everything via a single POST /lists/batch-items
      // and dispatches 'home-batch-synced', preventing N*2 individual GET /lists/{id} storms.
      if (!detailItem) {
        return;
      }
      const matchesId = detailItem.id != null && String(detailItem.id) === String(item.id);
      const matchesExt = detailItem.external_id && item.external_id && String(detailItem.external_id) === String(item.external_id);
      const matchesList = detailItem.tracking_list_id && item.tracking_list_id && String(detailItem.tracking_list_id) === String(item.tracking_list_id);
      if (!matchesId && !matchesExt && !matchesList) {
        return;
      }
      if (Date.now() >= optimisticLockUntilRef.current) {
        fetchNextEpisode(true);
      }
    };

    const handleBatchSynced = () => {
      if (Date.now() < optimisticLockUntilRef.current) return;
      const freshList = item.tracking_list_id ? getCachedSeries(`list_${item.tracking_list_id}`) : [];
      const freshEps = getCachedSeries(`${item.external_id}_all_episodes`);
      if (Array.isArray(freshList)) {
        setTrackedEpisodes(freshList);
      }
      if (Array.isArray(freshEps) && freshEps.length > 0 && Array.isArray(freshList)) {
        const recomputed = computeNextCandidate(freshList, freshEps);
        if (recomputed.nextEp) {
          retryAttemptRef.current = 0;
          setLoadFailed(false);
          setNextEp(recomputed.nextEp);
          setIsCaughtUp(false);
          syncItemCaughtUpFlag(item.id, false);
          setCachedSeries(`next_candidate_${item.id}`, { nextEp: recomputed.nextEp, isCaughtUp: false });
          setIsInitialLoad(false);
        } else if (recomputed.isCaughtUp) {
          retryAttemptRef.current = 0;
          setLoadFailed(false);
          setIsCaughtUp(true);
          setNextEp(null);
          syncItemCaughtUpFlag(item.id, true);
          setCachedSeries(`next_candidate_${item.id}`, { nextEp: null, isCaughtUp: true });
          setIsInitialLoad(false);
        }
      } else if (!Array.isArray(freshEps) || freshEps.length === 0) {
        // Episodes not cached yet (card was waiting for the batch lists): load them now
        fetchNextEpisode(false);
      }
    };

    window.addEventListener('library-updated', handleUpdate);
    window.addEventListener('progress-updated', handleUpdate);
    window.addEventListener('home-batch-synced', handleBatchSynced);

    return () => {
      window.removeEventListener('library-updated', handleUpdate);
      window.removeEventListener('progress-updated', handleUpdate);
      window.removeEventListener('home-batch-synced', handleBatchSynced);
      if (justCheckedTimerRef.current) clearTimeout(justCheckedTimerRef.current);
    };
  }, [item.id, item.status, item.tracking_list_id]);

  const handleMarkSeen = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLButtonElement)?.blur();
    } catch {}
    if (!nextEp) return;

    const currentEpToMark = nextEp;

    const isCurrentSpecial = isSpecialEpisode(currentEpToMark);
    const titleToSend = isComic
      ? (currentEpToMark.title || `${item.title} ${currentEpToMark.name || `#${currentEpToMark.issue_number || 1}`}`)
      : isCurrentSpecial
        ? `${item.title} - ${language === 'es' ? 'Especial' : 'Special'} - ${currentEpToMark.name || 'Untitled'}`
        : (currentEpToMark.title || `${item.title} - S${pad(currentEpToMark.season_number)}E${pad(currentEpToMark.episode_number)} - ${currentEpToMark.name || 'Untitled'}`);

    const imageToSend = isComic
      ? (currentEpToMark.image_url || currentEpToMark.image?.original || currentEpToMark.image?.medium || currentEpToMark.still_path || item.image_url)
      : (currentEpToMark.still_path || null);

    const epIdToSend = isComic
      ? (String(currentEpToMark.id).startsWith('cv_') || String(currentEpToMark.id).startsWith('metron_') ? currentEpToMark.id : `metron_issue_${currentEpToMark.id}`)
      : currentEpToMark.id;

    // Optimistically update trackedEpisodes and cache immediately
    const newCompletedEpId = String(currentEpToMark.id || '');
    const cleanId = newCompletedEpId.replace('cv_issue_', '').replace('metron_issue_', '').replace('tvm-ep-', '');
    const updatedTracked = [...trackedEpisodes];
    const existingIdx = updatedTracked.findIndex((t: any) => {
      const tCleanId = String(t.external_id || t.id || '').replace('cv_issue_', '').replace('metron_issue_', '').replace('tvm-ep-', '');
      if (tCleanId === cleanId) return true;
      if (isComic && (currentEpToMark.issue_number != null || currentEpToMark.episode_number != null)) {
        const numA = parseFloat(t.episode_number ?? '-1');
        const numB = parseFloat(currentEpToMark.issue_number ?? currentEpToMark.episode_number ?? '-2');
        return numA > 0 && numA === numB;
      }
      return false;
    });

    if (existingIdx !== -1) {
      updatedTracked[existingIdx] = {
        ...updatedTracked[existingIdx],
        is_completed: true,
        consumption_count: (updatedTracked[existingIdx].consumption_count || 0) + 1
      };
    } else {
      updatedTracked.push({
        external_id: isComic ? (newCompletedEpId.startsWith('cv_') || newCompletedEpId.startsWith('metron_') ? newCompletedEpId : `metron_issue_${newCompletedEpId}`) : `tvm-ep-${newCompletedEpId}`,
        id: currentEpToMark.id,
        title: titleToSend,
        is_completed: true,
        consumption_count: 1,
        season_number: currentEpToMark.season_number ?? 1,
        episode_number: currentEpToMark.episode_number ?? currentEpToMark.issue_number ?? 1
      });
    }
    setTrackedEpisodes(updatedTracked);
    setCachedSeries(`list_${item.tracking_list_id}`, updatedTracked);

    // ⚡ INSTANT OPTIMISTIC UI: Compute next candidate based on updatedTracked
    const allEps = getCachedSeries(`${item.external_id}_all_episodes`);
    const recomputed = computeNextCandidate(updatedTracked, allEps);
    let nextCandidate: any = recomputed.nextEp;
    let isLastEpisodeOfAll = false;

    if (!nextCandidate) {
      // Check if all valid episodes are indeed completed
      const validEps = !isComic ? allEps.filter((ep: any) => !isExtraEpisode(ep)) : allEps;
      const sortedAllEps = sortEpisodesChronologically(validEps);
      const allWatched = sortedAllEps.every((ep: any) => {
        const epId = String(ep.id || '').replace('cv_issue_', '').replace('metron_issue_', '').replace('tvm-ep-', '');
        const fullEpId = isComic ? (String(ep.id).startsWith('cv_issue_') || String(ep.id).startsWith('metron_issue_') ? String(ep.id) : `metron_issue_${ep.id}`) : (String(ep.id).startsWith('tvm-ep-') ? String(ep.id) : `tvm-ep-${ep.id}`);
        return updatedTracked.some((t: any) => {
          const tClean = String(t.external_id || t.id || '').replace('cv_issue_', '').replace('metron_issue_', '').replace('tvm-ep-', '');
          return (tClean === epId || t.external_id === fullEpId) && t.is_completed;
        });
      });
      if (allWatched) {
        isLastEpisodeOfAll = true;
      }
    }

    // Visual feedback: paint the tick button immediately so user sees it filled!
    setIsJustChecked(true);
    if (justCheckedTimerRef.current) clearTimeout(justCheckedTimerRef.current);

    // Lock candidate re-computations for 3 seconds to avoid stale server responses overwriting nextEp
    optimisticLockUntilRef.current = Date.now() + 3000;

    // Cache the next candidate immediately in storage ONLY if not last episode of all;
    // for the last episode, we wait until the 450ms animation finishes so it doesn't vanish prematurely!
    if (!isLastEpisodeOfAll) {
      setCachedSeries(`next_candidate_${item.id}`, { nextEp: nextCandidate, isCaughtUp: false });
      const optimisticMovedItem = { ...item, updated_at: new Date().toISOString() };
      updateCachedShelfItem(optimisticMovedItem);
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: optimisticMovedItem } }));
    }

    if (isComic) {
      setCachedSeries(`issue_state_${newCompletedEpId.startsWith('cv_') || newCompletedEpId.startsWith('metron_') ? newCompletedEpId : `metron_issue_${cleanId}`}`, {
        status: 'read',
        pages_read: currentEpToMark.page_count || 0,
        total_pages: currentEpToMark.page_count || 0
      });
    }

    // Delay transitioning to the next episode/issue (or caught-up state) by 250ms so the user has time to see the button painted!
    justCheckedTimerRef.current = setTimeout(() => {
      setIsJustChecked(false);
      setNextEp(nextCandidate);
      if (isLastEpisodeOfAll) {
        setIsCaughtUp(true);
        syncItemCaughtUpFlag(item.id, true);
        setCachedSeries(`next_candidate_${item.id}`, { nextEp: null, isCaughtUp: true });
      } else {
        syncItemCaughtUpFlag(item.id, false);
      }
    }, 250);

    // Check if this item was already completed before in a previous run (rewatch mode)
    let url = `/lists/${item.tracking_list_id}/toggle-series-episode`;
    try {
      const isAlreadyCompleted = trackedEpisodes.some((t: any) => {
        if (isComic) {
          const tCleanId = String(t.external_id || '').replace('cv_issue_', '');
          return (
            t.external_id === `cv_issue_${cleanId}` ||
            tCleanId === cleanId ||
            (currentEpToMark.issue_number && t.title && (t.title.includes(`#${currentEpToMark.issue_number}`) || t.episode_number == currentEpToMark.issue_number))
          ) && t.is_completed;
        }
        const cleanTvmId = String(currentEpToMark.id).replace('tvm-ep-', '');
        const tCleanTvmId = String(t.external_id || '').replace('tvm-ep-', '');
        return (
          t.external_id === `tvm-ep-${cleanTvmId}` ||
          tCleanTvmId === cleanTvmId ||
          (currentEpToMark.episode_number != null && t.title && t.title.includes(`S${pad(currentEpToMark.season_number)}E${pad(currentEpToMark.episode_number)}`)) ||
          (currentEpToMark.name && t.title && t.title.includes(currentEpToMark.name))
        ) && t.is_completed;
      });
      if (isAlreadyCompleted) {
        url += `?action=mark_again`;
      } else {
        url += `?action=complete`;
      }
    } catch (err) {}

    // Non-blocking background sync (with extended timeout & 1 retry on network/timeout error)
    const payload = {
      episode_id: epIdToSend,
      title: titleToSend,
      image_url: imageToSend,
      overview: currentEpToMark.overview,
      season_number: currentEpToMark.season_number ?? 1,
      episode_number: currentEpToMark.episode_number ?? currentEpToMark.issue_number ?? null,
      runtime_minutes: typeof currentEpToMark.runtime === 'number' && currentEpToMark.runtime > 0 ? Math.round(currentEpToMark.runtime) : undefined,
      is_significant_special: isCurrentSpecial
    };

    const sendMarkRequest = (attempt = 0): Promise<any> =>
      apiClient.post(url, payload, { timeout: 60000 }).catch(err => {
        const isTimeoutOrNetwork = !err?.response && (err?.code === 'ECONNABORTED' || err?.message?.includes('timeout') || err?.message === 'Network Error');
        if (isTimeoutOrNetwork && attempt < 1) {
          return sendMarkRequest(attempt + 1);
        }
        throw err;
      });

    const prevItemStatus = item.status;
    const markPromise = sendMarkRequest();
    showUndoToast(
      language === 'es'
        ? (isComic ? 'Número marcado' : 'Episodio marcado')
        : (isComic ? 'Issue marked' : 'Episode marked'),
      async () => {
        try {
          await markPromise.catch(() => {});
          await apiClient.post(`/lists/${item.tracking_list_id}/toggle-series-episode?action=unmark`, payload);
          optimisticLockUntilRef.current = 0;
          removeCachedSeries(`next_candidate_${item.id}`);
          if (item.tracking_list_id) removeCachedSeries(`list_${item.tracking_list_id}`);
          setNextEp(currentEpToMark);
          setIsCaughtUp(false);
          syncItemCaughtUpFlag(item.id, false);
          if (prevItemStatus === 'plan_to_watch' || prevItemStatus === 'plan_to_read' || isLastEpisodeOfAll) {
            const restored = { ...item, status: prevItemStatus };
            updateCachedShelfItem(restored);
            await updateLibraryStatusSafe(item.id, prevItemStatus, { is_undo: true });
            onUpdate();
            window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: restored } }));
          } else {
            window.dispatchEvent(new Event('library-updated'));
          }
          window.dispatchEvent(new Event('progress-updated'));
        } catch {}
      },
      language
    );
    markPromise.then(async () => {
      // If the series / comic was in plan_to_watch / plan_to_read, move it to in-progress
      if (item.status === 'plan_to_watch' || item.status === 'plan_to_read') {
        const nextSt = isComic ? 'reading' : 'watching';
        const updated = { ...item, status: nextSt, updated_at: new Date().toISOString() };
        updateCachedShelfItem(updated);
        window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updated } }));
        updateLibraryStatusSafe(item.id, nextSt).catch(() => {});
        onUpdate();
      }

      // If it is genuinely the last episode/issue of the entire volume/series, mark as completed / read
      if (isLastEpisodeOfAll) {
        const compSt = isComic ? 'read' : 'completed';
        const updated = { ...item, status: compSt, updated_at: new Date().toISOString() };
        updateCachedShelfItem(updated);
        window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updated } }));
        updateLibraryStatusSafe(item.id, compSt).catch(() => {});
        onUpdate();
      }

      // Always notify other pages that activity was logged and library/progress changed,
      // without triggering a redundant Home dashboard refetch that would reorder in-flight optimistic moves
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { skipHomeDashboardRefetch: true } }));
      window.dispatchEvent(new Event('progress-updated'));
    }).catch(err => {
      console.error("Failed to mark item in background", err);
      optimisticLockUntilRef.current = 0;
      fetchNextEpisode(true);
    });
  };

  const handleStartWatching = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isLoading || isJustPlayed) return;
    setIsJustPlayed(true);
    try { (e.currentTarget as HTMLButtonElement)?.blur(); } catch {}

    const prevStatus = item.status;
    const nextSt = isComic ? 'reading' : 'watching';
    const updated = { ...item, status: nextSt, updated_at: new Date().toISOString() };
    updateCachedShelfItem(updated);
    window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updated } }));
    onUpdate();

    showUndoToast(
      language === 'es' ? 'Estado actualizado' : 'Status updated',
      async () => {
        try {
          const restored = { ...item, status: prevStatus };
          updateCachedShelfItem(restored);
          await updateLibraryStatusSafe(item.id, prevStatus, { is_undo: true });
          onUpdate();
          window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: restored } }));
        } catch {}
      },
      language
    );

    if (justPlayedTimerRef.current) clearTimeout(justPlayedTimerRef.current);
    setIsLoading(true);
    updateLibraryStatusSafe(item.id, nextSt)
      .then((res) => {
        if (res?.tracking_list_id) {
          item.tracking_list_id = res.tracking_list_id;
        }
        onUpdate();
      })
      .catch((err) => {
        console.error(err);
      })
      .finally(() => {
        setIsLoading(false);
        setIsJustPlayed(false);
      });
  };

  const handleCardClick = () => {
    if (variant === 'poster') {
      onOpenSeries(item);
      return;
    }
    if (nextEp) {
      if (isComic) {
        const cleanId = String(nextEp.id).replace('cv_issue_', '').replace('metron_issue_', '');
        const matchedTracked = trackedEpisodes.find((t: any) => {
          const tCleanId = String(t.external_id || '').replace('cv_issue_', '').replace('metron_issue_', '');
          return t.external_id === `cv_issue_${cleanId}` || t.external_id === `metron_issue_${cleanId}` || tCleanId === cleanId || (nextEp.issue_number && t.title && (t.title.includes(`#${nextEp.issue_number}`) || t.episode_number == nextEp.issue_number));
        });
        const isCompleted = !!matchedTracked?.is_completed;
        const completedAt = matchedTracked?.completed_at || null;

        onOpenSeries({
          id: nextEp.id,
          rawEpisodeId: nextEp.id,
          list_id: item.tracking_list_id,
          tracking_list_id: item.tracking_list_id,
          item_type: 'comic',
          title: `${item.title} ${nextEp.name || `#${nextEp.issue_number || 1}`}`,
          episode_name: nextEp.name || `#${nextEp.issue_number || 1}`,
          issue_number: nextEp.issue_number,
          season_number: 1,
          episode_number: nextEp.issue_number,
          external_id: String(nextEp.id).startsWith('cv_') || String(nextEp.id).startsWith('metron_') ? nextEp.id : `metron_issue_${nextEp.id}`,
          image_url: nextEp.image_url || nextEp.image?.original || nextEp.image?.medium || nextEp.still_path || item.image_url,
          custom_notes: JSON.stringify({ description: nextEp.overview || '', release_date: nextEp.air_date || nextEp.cover_date || null }),
          release_date: nextEp.air_date || nextEp.cover_date || null,
          is_completed: isCompleted,
          completed_at: completedAt,
          parent_series: item
        });
      } else {
        const isNextSpecial = isSpecialEpisode(nextEp);
        const cleanTvmId = String(nextEp.id).replace('tvm-ep-', '');
        const matchedTracked = trackedEpisodes.find((t: any) => {
          const tCleanTvmId = String(t.external_id || '').replace('tvm-ep-', '');
          return (
            t.external_id === `tvm-ep-${cleanTvmId}` ||
            tCleanTvmId === cleanTvmId ||
            (nextEp.episode_number != null && t.title && t.title.includes(`S${pad(nextEp.season_number)}E${pad(nextEp.episode_number)}`)) ||
            (nextEp.episode_number != null && t.title && t.title.includes(`E${pad(nextEp.episode_number)}`) && (t.section === `Season ${nextEp.season_number}` || t.title.includes(`S${nextEp.season_number}`))) ||
            (nextEp.name && t.title && t.title.includes(nextEp.name))
          );
        });
        const isCompleted = !!matchedTracked?.is_completed;
        const completedAt = matchedTracked?.completed_at || null;

        const modalEpTitle = isNextSpecial
          ? `${item.title} - ${language === 'es' ? 'Especial' : 'Special'} - ${nextEp.name || 'Untitled'}`
          : `${item.title} - S${pad(nextEp.season_number)}E${pad(nextEp.episode_number)} - ${nextEp.name || 'Untitled'}`;

        const modalEpName = isNextSpecial
          ? (nextEp.name || (language === 'es' ? 'Especial' : 'Special'))
          : (nextEp.name || `Episode ${nextEp.episode_number}`);

        onOpenSeries({
          id: nextEp.id,
          rawEpisodeId: nextEp.id,
          list_id: item.tracking_list_id,
          tracking_list_id: item.tracking_list_id,
          item_type: 'episode',
          title: modalEpTitle,
          episode_name: modalEpName,
          season_number: nextEp.season_number,
          episode_number: nextEp.episode_number,
          is_significant_special: isNextSpecial,
          external_id: `tvm-ep-${nextEp.id}`,
          image_url: nextEp.still_path || nextEp.image?.original || nextEp.image?.medium || item.image_url,
          custom_notes: JSON.stringify({ description: nextEp.overview || '', release_date: nextEp.air_date || nextEp.airdate || null }),
          release_date: nextEp.air_date || nextEp.airdate || null,
          is_completed: isCompleted,
          completed_at: completedAt,
          parent_series: item
        });
      }
    } else {
      onOpenSeries(item);
    }
  };

  const getCoverUrl = () => {
    if (isComic) {
      return nextEp?.image_url || nextEp?.image?.original || nextEp?.image?.medium || nextEp?.still_path || item.image_url;
    }
    const episodeStill = nextEp?.still_path || nextEp?.image?.original || nextEp?.image?.medium || nextEp?.image_url;
    if (episodeStill) {
      return episodeStill;
    }
    return item.image_url;
  };
  const coverUrl = getCoverUrl();

  const isPoster = variant === 'poster';
  const canBlurSetting = !user || (canUseAntiSpoiler(user) && user?.blur_unwatched_episodes);
  const canBlurComicSetting = !user || (canUseComicAntiSpoiler(user) && user?.blur_unread_comics);
  const shouldBlurEpisodeCover = Boolean(
    !isPoster &&
    Boolean(nextEp) &&
    !isCoverRevealed &&
    (
      (!isComic && (item.item_type === 'series' || item.item_type === 'anime') && canBlurSetting) ||
      (isComic && canBlurComicSetting)
    )
  );

  let seasonText = '';
  let epName = '';
  let comicPagesRead = 0;

  if (nextEp) {
    if (isComic) {
      const issueNum = nextEp.issue_number || nextEp.episode_number;
      seasonText = issueNum ? `#${issueNum}` : (language === 'es' ? 'Número' : 'Issue');

      // Look up pages_read for this comic issue from trackedEpisodes or cache
      const cleanId = String(nextEp.id || nextEp.external_id || '').replace('metron_issue_', '').replace('metron_', '').replace('cv_issue_', '').replace('cv_', '');
      const extIdKey = String(nextEp.external_id || nextEp.id).startsWith('cv_') || String(nextEp.external_id || nextEp.id).startsWith('metron_') ? String(nextEp.external_id || nextEp.id) : `metron_issue_${cleanId}`;
      const trackedMatch = (trackedEpisodes || []).find((t: any) => {
        const tClean = String(t.external_id || '').replace('metron_issue_', '').replace('metron_', '').replace('cv_issue_', '').replace('cv_', '');
        return (tClean && tClean === cleanId) || t.external_id === extIdKey || (issueNum && t.title && (t.title.includes(`#${issueNum}`) || t.episode_number == issueNum));
      });
      const cachedState = getCachedSeries(`issue_state_${extIdKey}`) || getCachedSeries(`issue_state_cv_issue_${cleanId}`) || getCachedSeries(`issue_state_metron_issue_${cleanId}`) || getCachedSeries(`issue_state_${cleanId}`) || getCachedSeries(`issue_state_cv_issue_metron_issue_${cleanId}`);

      const rawPages = (trackedMatch && (trackedMatch.pages_read ?? trackedMatch.total_pages))
        ?? (cachedState && (cachedState.pages_read ?? cachedState.total_pages))
        ?? nextEp.pages_read
        ?? 0;

      comicPagesRead = parseInt(String(rawPages), 10) || 0;
      // For comics, never repeat the series name or issue title under seasonText
      epName = '';
    } else {
      const isNextSpecial = isSpecialEpisode(nextEp);
      if (isNextSpecial) {
        seasonText = language === 'es' ? 'Especial' : 'Special';
        epName = nextEp.name || (language === 'es' ? 'Especial' : 'Special');
      } else {
        const sStr = pad(nextEp.season_number);
        const eStr = pad(nextEp.episode_number);
        seasonText = language === 'es' ? `T${sStr} | E${eStr}` : `S${sStr} | E${eStr}`;
        epName = nextEp.name || (language === 'es' ? 'Episodio' : 'Episode');
      }
    }
  }

  if (isCaughtUp && !isJustChecked) {
    return null;
  }

  // If nextEp hasn't been found yet and initialLoad is done (truly caught up or nothing left)
  if (!isInitialLoad && !nextEp && !isJustChecked && !loadFailed) {
    return null;
  }

  return (
    <>
      <div 
        onClick={handleCardClick}
        onMouseEnter={() => prefetchMediaDetails(item)}
        style={{ 
          minWidth: (isPoster || isComic) ? "180px" : "220px",
          maxWidth: (isPoster || isComic) ? "180px" : "220px",
          background: "var(--bg-secondary)", 
          border: `1px solid ${themeColor || "var(--border-color)"}`,
          borderRadius: "12px", 
          overflow: "hidden",
          cursor: "pointer",
          position: "relative",
          display: "flex",
          flexDirection: "column",
          boxShadow: themeColor ? `0 0 10px ${themeColor}33` : "none",
          "--title-hover-color": themeColor
        } as React.CSSProperties}
        className={`activity-card ${isPoster || isComic ? 'activity-card-portrait' : 'activity-card-landscape'}`}
      >
        <div 
          onClick={(e) => { e.stopPropagation(); onOpenSeries(item); }}
          className={isPoster ? "card-item-title" : "card-series-title"}
          style={{ padding: "0.5rem 0.75rem", fontSize: "0.85rem", fontWeight: 600, borderBottom: "1px solid var(--border-color)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between" }}
          title={item.title}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{item.title}</span>
          {!isPoster && <ChevronRight size={14} style={{ flexShrink: 0, marginLeft: "0.25rem", opacity: 0.7 }} />}
        </div>
        
        <div 
          className="card-media-cover" 
          style={{ width: "100%", height: (isPoster || isComic) ? "240px" : "125px", background: "var(--bg-tertiary)", position: "relative", overflow: "hidden" }}
          onClick={shouldBlurEpisodeCover ? (e) => {
            e.stopPropagation();
            setIsCoverRevealed(true);
          } : undefined}
        >
          <MediaPoster
            src={isPoster ? item.image_url : coverUrl}
            title={item.title}
            itemType={item.item_type || (isComic ? 'comic' : 'series')}
            height="100%"
            width="100%"
            borderRadius={0}
            shouldBlur={shouldBlurEpisodeCover}
          />
          {shouldBlurEpisodeCover && (
            <div
              className="anti-spoiler-overlay"
              onClick={(e) => {
                e.stopPropagation();
                setIsCoverRevealed(true);
              }}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.35rem',
                padding: '0.5rem',
                textAlign: 'center',
                cursor: 'pointer',
                background: 'rgba(0, 0, 0, 0.45)',
                backdropFilter: 'blur(3px)',
                WebkitBackdropFilter: 'blur(3px)',
                color: '#fff',
                zIndex: 2,
                userSelect: 'none'
              }}
              title={language === 'es' ? 'Haz clic para revelar la portada' : 'Click to reveal cover'}
            >
              <div 
                className="anti-spoiler-icon-badge"
                style={{
                  background: 'rgba(0, 0, 0, 0.65)',
                  borderRadius: '50%',
                  padding: '0.45rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '1px solid rgba(255, 255, 255, 0.25)',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
                  transition: 'transform 0.15s ease'
                }}
              >
                <Eye size={18} />
              </div>
              <span className="anti-spoiler-text" style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.02em', textShadow: '0 1px 4px rgba(0,0,0,0.9)' }}>
                {language === 'es' ? 'Anti-Spoiler' : 'Anti-Spoiler'}
              </span>
            </div>
          )}
        </div>
        
        <div className="card-body-content" style={{ padding: "0.75rem", display: "flex", flexDirection: "column", gap: "0.25rem", flex: 1, minHeight: isPoster ? "2.5rem" : undefined, paddingRight: isPoster ? "75px" : undefined }}>
          {seasonText ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: "0.88rem", color: "var(--text-primary)", fontWeight: 700 }}>{seasonText}</span>
                {finaleBadge && (
                  <span
                    style={{
                      fontSize: '0.64rem',
                      fontWeight: 700,
                      padding: '0.08rem 0.42rem',
                      borderRadius: '999px',
                      background: finaleBadge.bg,
                      color: finaleBadge.color,
                      border: `1px solid ${finaleBadge.border}`,
                      lineHeight: 1.3,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {finaleBadge.label}
                  </span>
                )}
              </div>
              {isComic ? (
                comicPagesRead > 0 ? (
                  <div style={{ fontSize: isPoster ? "0.78rem" : "0.8rem", color: "var(--text-secondary)", fontWeight: 500, lineHeight: 1.2, paddingRight: isPoster ? undefined : "36px" }}>
                    {comicPagesRead} {language === 'es' ? 'págs.' : 'pages'}
                  </div>
                ) : null
              ) : epName ? (
                <div style={{ fontSize: isPoster ? "0.78rem" : "0.8rem", color: "var(--text-secondary)", fontWeight: 500, lineHeight: 1.2, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", paddingRight: isPoster ? undefined : "36px" }}>{epName}</div>
              ) : null}
            </>
          ) : isCaughtUp && isJustChecked ? (
            <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-secondary)", marginTop: "auto", marginBottom: "auto" }}>
              {language === 'es' ? 'Al día' : 'Up to date'}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem", marginTop: "auto", marginBottom: "auto" }}>
              <div style={{ width: "65px", height: "14px", borderRadius: "4px", background: "var(--bg-tertiary)", animation: "pulse 1.5s infinite" }} />
              <div style={{ width: "110px", height: "11px", borderRadius: "4px", background: "var(--bg-tertiary)", opacity: 0.6, animation: "pulse 1.5s infinite" }} />
            </div>
          )}
        </div>
        
        {nextEp && (
          isPoster ? (
            <div className="card-actions-wrap" style={{ position: "absolute", bottom: "0.5rem", right: "0.5rem", display: "flex", gap: "0.35rem", zIndex: 2 }}>
              <button 
                onClick={handleMarkSeen}
                className={`btn-check-seen ${isJustChecked ? 'is-checked-active' : ''}`}
                title={language === 'es' ? (isComic ? 'Marcar primer número' : 'Marcar primer episodio') : (isComic ? 'Mark first issue' : 'Mark first episode')}
                style={{
                  width: "30px", height: "30px", borderRadius: "50%",
                  background: isJustChecked ? (themeColor || "var(--accent-primary)") : "var(--bg-tertiary)", 
                  border: `2px solid ${themeColor || "var(--text-muted)"}`,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  cursor: "pointer", 
                  color: isJustChecked ? (themeTextColor || "#ffffff") : (themeColor || "var(--text-primary)"),
                  "--btn-hover-bg": themeColor,
                  "--btn-hover-text": themeTextColor,
                  transition: "background 0.15s ease, color 0.15s ease"
                } as React.CSSProperties}
              >
                <Check size={15} />
              </button>
              <button 
                onClick={handleStartWatching}
                className={`btn-check-seen ${isJustPlayed ? 'is-checked-active' : ''}`}
                title={language === 'es' ? (isComic ? 'Comenzar a leer' : 'Comenzar a ver') : (isComic ? 'Start reading' : 'Start watching')}
                style={{
                  width: "30px", height: "30px", borderRadius: "50%",
                  background: isJustPlayed ? (themeColor || "var(--accent-primary)") : "var(--bg-tertiary)", 
                  border: `2px solid ${isJustPlayed ? (themeColor || "var(--accent-primary)") : (themeColor || "var(--text-muted)")}`,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  cursor: (isLoading || isJustPlayed) ? "wait" : "pointer", 
                  color: isJustPlayed ? (themeTextColor || "#ffffff") : (themeColor || "var(--text-primary)"),
                  "--btn-hover-bg": themeColor,
                  "--btn-hover-text": themeTextColor,
                  transition: "background 0.15s ease, color 0.15s ease"
                } as React.CSSProperties}
              >
                <Play size={14} style={{ marginLeft: '2px' }} />
              </button>
            </div>
          ) : (
            <div className="card-actions-wrap" style={{ position: "absolute", bottom: "0.5rem", right: "0.5rem", display: "flex", alignItems: "center", gap: "0.35rem", zIndex: 2 }}>
              {!isComic && isSpecialEpisode(nextEp) && (
                <button
                  onClick={handleSkipSpecial}
                  title={language === 'es' ? 'Saltear especial' : 'Skip special'}
                  aria-label={language === 'es' ? 'Saltear especial' : 'Skip special'}
                  style={{
                    width: "30px", height: "30px", borderRadius: "50%",
                    background: "var(--bg-tertiary)",
                    border: "1px solid var(--border-color)",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    cursor: "pointer",
                    color: "var(--text-secondary)",
                    transition: "background 0.15s ease, color 0.15s ease"
                  }}
                >
                  <SkipForward size={14} />
                </button>
              )}
              <button 
                onClick={handleMarkSeen}
                className={`btn-check-seen ${isJustChecked ? 'is-checked-active' : ''}`}
                style={{
                  width: "32px", height: "32px", borderRadius: "50%",
                  background: isJustChecked ? (themeColor || "var(--accent-primary)") : "var(--bg-tertiary)", 
                  border: `2px solid ${themeColor || "var(--text-muted)"}`,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  cursor: "pointer", 
                  color: isJustChecked ? (themeTextColor || "#ffffff") : (themeColor || "var(--text-primary)"),
                  "--btn-hover-bg": themeColor,
                  "--btn-hover-text": themeTextColor,
                  transition: "background 0.15s ease, color 0.15s ease"
                } as React.CSSProperties}
              >
                <Check size={16} />
              </button>
            </div>
          )
        )}
      </div>
    </>
  );
}, areHomeCardPropsEqual);

const CompletedSeriesCard = React.memo(({ item, onUpdate, language, onOpenSeries, themeColor, themeTextColor }: { item: any, onUpdate: () => void, language: string, onOpenSeries: (item: any) => void, themeColor?: string, themeTextColor?: string }) => {
  const [seriesTotals, setSeriesTotals] = useState<{ seasons: number; episodes: number; pages?: number } | null>(() => {
    return getCachedSeries(`totals_${item.id}`) || null;
  });
  const isComic = item.item_type === 'comic' || String(item.external_id || '').startsWith('cv_vol_') || String(item.external_id || '').startsWith('metron_series_');

  useEffect(() => {
    let isMounted = true;
    const computeSeriesTotalsFromCache = () => {
      try {
        if (isComic) {
          const cleanVolId = String(item.external_id || '').replace('metron_series_', '').replace('metron_issue_', '').replace('metron_', '').replace('cv_vol_', '').replace('cv_issue_', '').replace('cv_', '');
          const cacheKeyAll = `${item.external_id}_all_episodes`;
          const allEps = getCachedSeries(cacheKeyAll) || getCachedSeries(`metron_series_${cleanVolId}_all_episodes`) || getCachedSeries(`cv_vol_${cleanVolId}_all_episodes`);
          const totalIssues = (Array.isArray(allEps) && allEps.length > 0)
            ? allEps.length
            : (item.count_of_issues || item.completed_episodes_count || (item.seasons?.[0]?.episode_count) || 1);

          const trackedItems = item.tracking_list_id ? (getCachedSeries(`list_${item.tracking_list_id}`) || []) : [];

          let totalPagesSum = 0;
          if (Array.isArray(allEps) && allEps.length > 0) {
            allEps.forEach((ep: any) => {
              const cleanId = String(ep.id || ep.external_id || '').replace('metron_issue_', '').replace('metron_', '').replace('cv_issue_', '').replace('cv_', '');
              const extIdKey = String(ep.external_id || ep.id).startsWith('cv_') || String(ep.external_id || ep.id).startsWith('metron_') ? String(ep.external_id || ep.id) : `metron_issue_${cleanId}`;
              const trackedItem = (trackedItems || []).find((t: any) => {
                const tClean = String(t.external_id || '').replace('metron_issue_', '').replace('metron_', '').replace('cv_issue_', '').replace('cv_', '');
                return (tClean && tClean === cleanId) || t.external_id === extIdKey || (ep.issue_number && t.title && (t.title.includes(`#${ep.issue_number}`) || t.episode_number == ep.issue_number));
              });
              const cachedState = getCachedSeries(`issue_state_${extIdKey}`) || getCachedSeries(`issue_state_cv_issue_${cleanId}`) || getCachedSeries(`issue_state_metron_issue_${cleanId}`);

              const p = (trackedItem && (trackedItem.pages_read || trackedItem.total_pages || trackedItem.page_count))
                || (cachedState && (cachedState.pages_read || cachedState.total_pages))
                || ep.page_count
                || ep.total_pages
                || ep.pages_read
                || 0;

              const parsed = parseInt(String(p), 10);
              if (!isNaN(parsed) && parsed > 0) {
                totalPagesSum += parsed;
              }
            });
          } else if (item.pages_read || item.total_pages) {
            totalPagesSum = parseInt(String(item.pages_read || item.total_pages), 10) || 0;
          }

          if (isMounted) {
            const totals = {
              seasons: 1,
              episodes: totalIssues,
              pages: totalPagesSum
            };
            setSeriesTotals(totals);
            setCachedSeries(`totals_${item.id}`, totals);
          }
          return;
        }

        // Never trigger per-card network requests for completed series; use cached metadata or DB completed_episodes_count
        const cached = getCachedSeriesMetadata(item.external_id) || getCachedSeries(`series_${item.external_id}`);
        let seasonsCount = 0;
        if (cached && Array.isArray(cached.seasons)) {
          seasonsCount = cached.seasons.filter((s: any) => s.season_number > 0).length;
        }

        const allEps = getCachedSeries(`${item.external_id}_all_episodes`);
        const totalEps = Array.isArray(allEps) && allEps.length > 0
          ? allEps.length
          : (item.completed_episodes_count || 0);
        if (seasonsCount === 0 && Array.isArray(allEps) && allEps.length > 0) {
          const uniqueSeasons = new Set(allEps.map((ep: any) => ep.season_number).filter((s: any) => s > 0));
          seasonsCount = uniqueSeasons.size || 1;
        }

        if (isMounted && (seasonsCount > 0 || totalEps > 0)) {
          const totals = {
            seasons: seasonsCount || 1,
            episodes: totalEps
          };
          setSeriesTotals(totals);
          setCachedSeries(`totals_${item.id}`, totals);
        }
      } catch (e) {
        console.error("Failed to compute series totals for completed card", e);
      }
    };
    computeSeriesTotalsFromCache();
    const handleLibUpdated = (e: Event) => {
      const detailItem = (e as CustomEvent)?.detail?.item;
      if (detailItem && String(detailItem.id) !== String(item.id) && String(detailItem.external_id) !== String(item.external_id)) {
        return;
      }
      computeSeriesTotalsFromCache();
    };
    window.addEventListener('library-updated', handleLibUpdated);
    return () => {
      isMounted = false;
      window.removeEventListener('library-updated', handleLibUpdated);
    };
  }, [item, language]);

  const seasonsLabel = seriesTotals 
    ? (language === 'es' 
        ? `${seriesTotals.seasons} ${seriesTotals.seasons === 1 ? 'temporada' : 'temporadas'}` 
        : `${seriesTotals.seasons} ${seriesTotals.seasons === 1 ? 'season' : 'seasons'}`) 
    : '';
  const episodesLabel = seriesTotals 
    ? (language === 'es' 
        ? `${seriesTotals.episodes} ${seriesTotals.episodes === 1 ? 'episodio' : 'episodios'}` 
        : `${seriesTotals.episodes} ${seriesTotals.episodes === 1 ? 'episode' : 'episodes'}`) 
    : '';
  const comicIssuesLabel = seriesTotals 
    ? (language === 'es' 
        ? `${seriesTotals.episodes} ${seriesTotals.episodes === 1 ? 'número' : 'números'}` 
        : `${seriesTotals.episodes} ${seriesTotals.episodes === 1 ? 'issue' : 'issues'}`) 
    : '';
  const comicPagesLabel = seriesTotals && seriesTotals.pages !== undefined && seriesTotals.pages > 0
    ? (language === 'es' 
        ? `${seriesTotals.pages} ${seriesTotals.pages === 1 ? 'página' : 'páginas'}` 
        : `${seriesTotals.pages} ${seriesTotals.pages === 1 ? 'page' : 'pages'}`) 
    : '';

  return (
    <div 
      onClick={() => onOpenSeries(item)}
      onMouseEnter={() => prefetchMediaDetails(item)}
      style={{ 
        minWidth: "180px", maxWidth: "180px", background: "var(--bg-secondary)", 
        border: `1px solid ${themeColor || "var(--border-color)"}`, borderRadius: "12px", 
        overflow: "hidden", cursor: "pointer", position: "relative",
        display: "flex", flexDirection: "column",
        boxShadow: themeColor ? `0 0 10px ${themeColor}33` : "none",
        "--title-hover-color": themeColor
      } as React.CSSProperties}
      className="activity-card"
    >
      <div 
        className="card-item-title"
        style={{ padding: "0.5rem 0.75rem", fontSize: "0.85rem", fontWeight: 600, borderBottom: "1px solid var(--border-color)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
        title={item.title}
      >
        {item.title}
      </div>

      <div className="card-media-cover" style={{ width: "100%", height: "240px", background: "var(--bg-tertiary)", position: "relative" }}>
        <MediaPoster
          src={item.image_url}
          title={item.title}
          itemType={item.item_type || (isComic ? 'comic' : 'series')}
          height="100%"
          width="100%"
          borderRadius={0}
        />
      </div>
      
      <div className="card-body-content" style={{ padding: "0.75rem", display: "flex", flexDirection: "column", gap: "0.2rem", flex: 1, minHeight: "2.5rem", justifyContent: "center" }}>
        {seriesTotals ? (
          isComic ? (
            <>
              <div style={{ fontSize: "0.88rem", color: "var(--text-primary)", fontWeight: 700 }}>
                {comicIssuesLabel}
              </div>
              {comicPagesLabel ? (
                <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", fontWeight: 500 }}>
                  {comicPagesLabel}
                </div>
              ) : null}
            </>
          ) : (
            <>
              <div style={{ fontSize: "0.88rem", color: "var(--text-primary)", fontWeight: 700 }}>
                {seasonsLabel}
              </div>
              <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", fontWeight: 500 }}>
                {episodesLabel}
              </div>
            </>
          )
        ) : (
          <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-secondary)" }}>
            ...
          </div>
        )}
      </div>
    </div>
  );
}, areHomeCardPropsEqual);

const DroppedSeriesCard = React.memo(({ item, onUpdate, language, onOpenSeries, themeColor, themeTextColor }: { item: any, onUpdate: () => void, language: string, onOpenSeries: (item: any) => void, themeColor?: string, themeTextColor?: string }) => {
  const isComic = item.item_type === 'comic' || String(item.external_id || '').startsWith('cv_vol_') || String(item.external_id || '').startsWith('metron_series_');

  const parseInitialLastSeen = () => {
    if (item.last_seen_episode) {
      if (isComic) {
        const issueMatch = item.last_seen_episode.match(/#(\d+(\.\d+)?)/);
        const issueNum = issueMatch ? issueMatch[1] : null;
        const seasonText = issueNum ? `#${issueNum}` : (language === 'es' ? 'Número' : 'Issue');
        let comicPagesRead = 0;
        const cached = getCachedSeries(`dropped_last_${item.id}`);
        if (cached && typeof cached.comicPagesRead === 'number') {
          comicPagesRead = cached.comicPagesRead;
        }
        return { seasonText, epName: '', comicPagesRead };
      } else {
        const match = item.last_seen_episode.match(/S(\d+)E(\d+)/i);
        if (match) {
          const seasonText = language === 'es' ? `T${match[1]} | E${match[2]}` : `S${match[1]} | E${match[2]}`;
          const nameMatch = item.last_seen_episode.match(/-\s*([^-]+)$/);
          const epName = nameMatch ? nameMatch[1].trim() : '';
          return { seasonText, epName, comicPagesRead: 0 };
        }
      }
    }
    return getCachedSeries(`dropped_last_${item.id}`) || null;
  };

  const [lastEpInfo, setLastEpInfo] = useState<{ seasonText: string; epName: string; comicPagesRead?: number } | null>(parseInitialLastSeen);
  const [isLoading, setIsLoading] = useState(false);
  const [isJustPlayed, setIsJustPlayed] = useState(false);
  const justPlayedTimerRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      if (justPlayedTimerRef.current) clearTimeout(justPlayedTimerRef.current);
    };
  }, []);

  const pad = (n: number) => n < 10 ? '0' + n : n;

  useEffect(() => {
    let isMounted = true;
    const fetchLastCompleted = async () => {
      if (!item.tracking_list_id) return;
      try {
        const listRes = await apiClient.get(`/lists/${item.tracking_list_id}`);
        const trackedEpisodes = listRes.data.items || [];
        const parseEpInfo = (ep: any): { season: number; episode: number } => {
          const match = (ep.title || '').match(/S(\d+)E(\d+)/i);
          if (match) return { season: parseInt(match[1], 10), episode: parseInt(match[2], 10) };
          return { season: ep.season_number || 0, episode: ep.episode_number || 0 };
        };

        const completed = trackedEpisodes
          .filter((e: any) => e.is_completed)
          .map((e: any) => ({ ...e, ...parseEpInfo(e) }))
          .sort((a: any, b: any) => a.season !== b.season ? a.season - b.season : a.episode - b.episode);

        if (completed.length > 0) {
          const last = completed[completed.length - 1];
          if (isComic) {
            const issueNum = last.issue_number || last.episode_number || (last.title ? (last.title.match(/#(\d+(\.\d+)?)/)?.[1]) : null);
            const seasonText = issueNum ? `#${issueNum}` : (language === 'es' ? 'Número' : 'Issue');
            
            const cleanId = String(last.id || last.external_id || '').replace('metron_issue_', '').replace('metron_', '').replace('cv_issue_', '').replace('cv_', '');
            const extIdKey = String(last.external_id || last.id).startsWith('cv_') || String(last.external_id || last.id).startsWith('metron_') ? String(last.external_id || last.id) : `metron_issue_${cleanId}`;
            const cachedState = getCachedSeries(`issue_state_${extIdKey}`) || getCachedSeries(`issue_state_cv_issue_${cleanId}`) || getCachedSeries(`issue_state_metron_issue_${cleanId}`);

            const rawPages = (last && (last.pages_read ?? last.total_pages))
              ?? (cachedState && (cachedState.pages_read ?? cachedState.total_pages))
              ?? 0;

            const comicPagesRead = parseInt(String(rawPages), 10) || 0;

            if (isMounted) {
              setLastEpInfo({ seasonText, epName: '', comicPagesRead });
              setCachedSeries(`dropped_last_${item.id}`, { seasonText, epName: '', comicPagesRead });
            }
          } else {
            const sStr = pad(last.season);
            const eStr = pad(last.episode);
            const seasonText = language === 'es' ? `T${sStr} | E${eStr}` : `S${sStr} | E${eStr}`;
            
            let epName = '';
            const match = (last.title || '').match(/^(.*?)\s*-\s*S\d+E\d+\s*-\s*(.*)$/i);
            if (match) {
              epName = match[2].trim();
            } else {
              epName = last.title || (language === 'es' ? 'Episodio' : 'Episode');
            }
            if (isMounted) {
              setLastEpInfo({ seasonText, epName, comicPagesRead: 0 });
              setCachedSeries(`dropped_last_${item.id}`, { seasonText, epName, comicPagesRead: 0 });
            }
          }
        } else if (item.last_seen_episode) {
          if (isComic) {
            const issueMatch = item.last_seen_episode.match(/#(\d+(\.\d+)?)/);
            const issueNum = issueMatch ? issueMatch[1] : null;
            const seasonText = issueNum ? `#${issueNum}` : (language === 'es' ? 'Número' : 'Issue');
            const matchedItem = trackedEpisodes.find((t: any) => issueNum && t.title && (t.title.includes(`#${issueNum}`) || t.episode_number == issueNum));
            let comicPagesRead = 0;
            if (matchedItem) {
              const cleanId = String(matchedItem.id || matchedItem.external_id || '').replace('metron_issue_', '').replace('metron_', '').replace('cv_issue_', '').replace('cv_', '');
              const extIdKey = String(matchedItem.external_id || matchedItem.id).startsWith('cv_') || String(matchedItem.external_id || matchedItem.id).startsWith('metron_') ? String(matchedItem.external_id || matchedItem.id) : `metron_issue_${cleanId}`;
              const cachedState = getCachedSeries(`issue_state_${extIdKey}`) || getCachedSeries(`issue_state_cv_issue_${cleanId}`) || getCachedSeries(`issue_state_metron_issue_${cleanId}`);
              const rawPages = (matchedItem && (matchedItem.pages_read ?? matchedItem.total_pages))
                ?? (cachedState && (cachedState.pages_read ?? cachedState.total_pages))
                ?? 0;
              comicPagesRead = parseInt(String(rawPages), 10) || 0;
            }
            if (isMounted) {
              setLastEpInfo({ seasonText, epName: '', comicPagesRead });
              setCachedSeries(`dropped_last_${item.id}`, { seasonText, epName: '', comicPagesRead });
            }
          } else {
            const match = item.last_seen_episode.match(/S(\d+)E(\d+)/i);
            if (match) {
              const seasonText = language === 'es' ? `T${match[1]} | E${match[2]}` : `S${match[1]} | E${match[2]}`;
              const nameMatch = item.last_seen_episode.match(/-\s*([^-]+)$/);
              const epName = nameMatch ? nameMatch[1].trim() : '';
              if (isMounted) setLastEpInfo({ seasonText, epName, comicPagesRead: 0 });
            }
          }
        }
      } catch (e) {
        console.error("Failed to load last completed episode for dropped card", e);
      }
    };
    fetchLastCompleted();
    return () => { isMounted = false; };
  }, [item, language]);

  const handleResume = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isLoading || isJustPlayed) return;
    setIsJustPlayed(true);
    try { (e.currentTarget as HTMLButtonElement)?.blur(); } catch {}

    const prevStatus = item.status;
    const nextSt = isComic ? 'reading' : 'watching';
    const updated = { ...item, status: nextSt, updated_at: new Date().toISOString() };
    updateCachedShelfItem(updated);
    window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updated } }));
    onUpdate();

    showUndoToast(
      language === 'es' ? 'Estado actualizado' : 'Status updated',
      async () => {
        try {
          const restored = { ...item, status: prevStatus };
          updateCachedShelfItem(restored);
          await updateLibraryStatusSafe(item.id, prevStatus, { is_undo: true });
          onUpdate();
          window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: restored } }));
        } catch {}
      },
      language
    );

    if (justPlayedTimerRef.current) clearTimeout(justPlayedTimerRef.current);
    setIsLoading(true);
    updateLibraryStatusSafe(item.id, nextSt)
      .then(() => {
        onUpdate();
      })
      .catch((err) => {
        console.error(err);
      })
      .finally(() => {
        setIsLoading(false);
        setIsJustPlayed(false);
      });
  };

  return (
    <div 
      onClick={() => onOpenSeries(item)}
      onMouseEnter={() => prefetchMediaDetails(item)}
      style={{ 
        minWidth: "180px", maxWidth: "180px", background: "var(--bg-secondary)", 
        border: `1px solid ${themeColor || "var(--border-color)"}`, borderRadius: "12px", 
        overflow: "hidden", cursor: "pointer", position: "relative",
        display: "flex", flexDirection: "column",
        boxShadow: themeColor ? `0 0 10px ${themeColor}33` : "none",
        "--title-hover-color": themeColor
      } as React.CSSProperties}
      className="activity-card"
    >
      <div 
        className="card-item-title"
        style={{ padding: "0.5rem 0.75rem", fontSize: "0.85rem", fontWeight: 600, borderBottom: "1px solid var(--border-color)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
        title={item.title}
      >
        {item.title}
      </div>

      <div className="card-media-cover" style={{ width: "100%", height: "240px", background: "var(--bg-tertiary)", position: "relative" }}>
        <MediaPoster
          src={item.image_url}
          title={item.title}
          itemType={item.item_type || (isComic ? 'comic' : 'series')}
          height="100%"
          width="100%"
          borderRadius={0}
        />
      </div>
      
      <div className="card-body-content" style={{ padding: "0.75rem", display: "flex", flexDirection: "column", gap: "0.25rem", flex: 1, minHeight: "2.5rem", paddingRight: "40px" }}>
        {lastEpInfo ? (
          <>
            <div style={{ fontSize: "0.88rem", color: "var(--text-primary)", fontWeight: 700 }}>{lastEpInfo.seasonText}</div>
            {isComic ? (
              lastEpInfo.comicPagesRead && lastEpInfo.comicPagesRead > 0 ? (
                <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", fontWeight: 500, lineHeight: 1.2 }}>
                  {lastEpInfo.comicPagesRead} {language === 'es' ? 'págs.' : 'pages'}
                </div>
              ) : null
            ) : lastEpInfo.epName ? (
              <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", fontWeight: 500, lineHeight: 1.2, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{lastEpInfo.epName}</div>
            ) : null}
          </>
        ) : (
          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 500 }}>
            {language === 'es' 
              ? (isComic ? 'Sin números leídos' : 'Sin episodios vistos') 
              : (isComic ? 'No issues read' : 'No episodes watched')}
          </div>
        )}
      </div>
      
      <div className="card-actions-wrap" style={{ position: "absolute", bottom: "0.5rem", right: "0.5rem", zIndex: 2 }}>
        <button 
          onClick={handleResume}
          disabled={isLoading}
          className={`btn-check-seen ${isJustPlayed ? 'is-checked-active' : ''}`}
          title={language === 'es' ? 'Reanudar en Continuar' : 'Resume in Continue'}
          style={{
            width: "32px", height: "32px", borderRadius: "50%",
            background: isJustPlayed ? (themeColor || "var(--accent-primary)") : "var(--bg-tertiary)",
            border: `2px solid ${isJustPlayed ? (themeColor || "var(--accent-primary)") : (themeColor || "var(--text-muted)")}`,
            display: "flex", alignItems: "center", justifyContent: "center",
            cursor: (isLoading || isJustPlayed) ? "wait" : "pointer",
            color: isJustPlayed ? (themeTextColor || "#ffffff") : (themeColor || "var(--text-primary)"),
            opacity: isLoading ? 0.5 : 1,
            "--btn-hover-bg": themeColor,
            "--btn-hover-text": themeTextColor,
            transition: "background 0.15s ease, color 0.15s ease"
          } as React.CSSProperties}
        >
          <Play size={15} style={{ marginLeft: '2px' }} />
        </button>
      </div>
    </div>
  );
}, areHomeCardPropsEqual);

const ActiveMangaCard = ({
  item,
  language,
  onOpenItem,
  onParentUpdated,
  onFallbackComplete,
  themeColor,
  themeTextColor,
}: {
  item: any;
  language: string;
  onOpenItem: (item: any) => void;
  onParentUpdated: (updatedItem: any) => void;
  onFallbackComplete: (e: React.MouseEvent, item: any) => void;
  themeColor?: string;
  themeTextColor?: string;
}) => {
  const extId = String(item?.external_id || '').trim();
  const rawTot = Number(item?.chapters) || Number(item?.total_pages) || 0;
  const totalChapters = rawTot >= 10000 ? rawTot % 10000 : rawTot;
  const rawRead = Number(item?.pages_read || 0);
  const legacyRead = rawRead >= 10000 ? rawRead % 10000 : rawRead;

  const [completedSet, setCompletedSet] = useState<Set<number>>(() => {
    const init = new Set<number>();
    const mLast = String(item?.last_seen_episode || '').match(/Cap\.\s*(\d+)/i);
    if (mLast) {
      const n = parseInt(mLast[1], 10);
      if (Number.isFinite(n) && n > 0) init.add(n);
    } else if (legacyRead > 0 && (totalChapters === 0 || legacyRead <= totalChapters)) {
      for (let i = 1; i <= legacyRead; i++) init.add(i);
    }
    return init;
  });
  const [usingLegacyFallback, setUsingLegacyFallback] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const fetchChapters = useCallback(async () => {
    if (!extId) return;
    try {
      const res = await apiClient.get('/lists/manga-chapters', {
        params: { parent_external_id: extId },
      });
      const list: number[] = Array.isArray(res.data?.completed_chapters)
        ? res.data.completed_chapters.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0)
        : [];
      if (list.length === 0 && legacyRead > 0 && (totalChapters === 0 || legacyRead <= totalChapters)) {
        const fb = new Set<number>();
        for (let i = 1; i <= legacyRead; i++) fb.add(i);
        setCompletedSet(fb);
        setUsingLegacyFallback(true);
        return;
      }
      setCompletedSet(new Set(list));
      setUsingLegacyFallback(false);
    } catch {
      // keep existing state
    }
  }, [extId, legacyRead, totalChapters]);

  useEffect(() => {
    fetchChapters();
  }, [fetchChapters]);

  useEffect(() => {
    const handler = (evt: Event) => {
      const detail = (evt as CustomEvent<{ externalIds?: string[] }>).detail;
      if (!detail || !Array.isArray(detail.externalIds)) return;
      const prefix = `manga-ch-${extId}-`;
      if (detail.externalIds.some((id) => String(id || '').startsWith(prefix))) {
        fetchChapters();
      }
    };
    window.addEventListener('progress-updated', handler);
    return () => window.removeEventListener('progress-updated', handler);
  }, [extId, fetchChapters]);

  const highestCompleted = useMemo(() => {
    let max = 0;
    completedSet.forEach((n) => {
      if (n > max) max = n;
    });
    return max;
  }, [completedSet]);

  const nextChapter = useMemo(() => {
    const candidate = highestCompleted > 0 ? highestCompleted + 1 : 1;
    if (totalChapters > 0 && candidate > totalChapters) {
      for (let i = 1; i <= totalChapters; i++) {
        if (!completedSet.has(i)) return i;
      }
      return null;
    }
    return candidate;
  }, [highestCompleted, totalChapters, completedSet]);

  const completedCount = completedSet.size;

  const handleCheckNextChapter = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isBusy) return;
    if (nextChapter === null) {
      onFallbackComplete(e, item);
      return;
    }
    setIsBusy(true);
    const prevSet = new Set(completedSet);
    const chaptersToSend = usingLegacyFallback
      ? Array.from(new Set([...Array.from(completedSet), nextChapter])).sort((a, b) => a - b)
      : [nextChapter];
    const extIds = chaptersToSend.map((n) => `manga-ch-${extId}-${n}`);

    setCompletedSet((prev) => {
      const next = new Set(prev);
      next.add(nextChapter);
      return next;
    });
    setUsingLegacyFallback(false);

    try {
      const reqPromise = apiClient.post('/lists/progress/bulk-set-episodes', {
        external_ids: extIds,
        completed: true,
        item_type: 'manga',
        title: `${item.title} - Cap. ${nextChapter}`,
        parent_external_id: extId,
        parent_title: item.title,
        parent_image_url: item.image_url || undefined,
        total_chapters: totalChapters > 0 ? totalChapters : undefined,
      });
      showUndoToast(
        language === 'es' ? 'Capítulo marcado' : 'Chapter marked',
        async () => {
          try {
            setCompletedSet(prevSet);
            await reqPromise.catch(() => {});
            const undoRes = await apiClient.post('/lists/progress/bulk-set-episodes', {
              external_ids: extIds,
              completed: false,
              item_type: 'manga',
              parent_external_id: extId,
              parent_title: item.title,
              total_chapters: totalChapters > 0 ? totalChapters : undefined,
            });
            if (undoRes.data?.parent_item) {
              const restored = { ...item, ...undoRes.data.parent_item };
              updateCachedShelfItem(restored);
              onParentUpdated(restored);
              window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: restored } }));
            } else {
              window.dispatchEvent(new Event('library-updated'));
            }
            window.dispatchEvent(
              new CustomEvent('progress-updated', { detail: { externalIds: extIds, completed: false } })
            );
          } catch {}
        },
        language
      );
      const res = await reqPromise;
      if (res.data?.parent_item) {
        const updated = { ...item, ...res.data.parent_item };
        updateCachedShelfItem(updated);
        onParentUpdated(updated);
        window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updated } }));
      }
      window.dispatchEvent(
        new CustomEvent('progress-updated', { detail: { externalIds: extIds, completed: true } })
      );
    } catch {
      dismissUndoToast();
      setCompletedSet(prevSet);
    } finally {
      setIsBusy(false);
    }
  };

  const subtitle1 = nextChapter !== null ? (language === 'es' ? `Cap. ${nextChapter}` : `Ch. ${nextChapter}`) : undefined;
  const subtitle2 = totalChapters > 0
    ? `${completedCount} / ${totalChapters} ${language === 'es' ? 'caps.' : 'chs.'}`
    : (completedCount > 0
      ? `${completedCount} ${language === 'es' ? (completedCount === 1 ? 'capítulo' : 'capítulos') : (completedCount === 1 ? 'chapter' : 'chapters')}`
      : '');

  return (
    <CustomCard
      title={item.title}
      coverUrl={item.image_url}
      itemType={item.item_type}
      rawItem={item}
      themeColor={themeColor}
      themeTextColor={themeTextColor}
      actionIcon="check"
      subtitle1={subtitle1}
      subtitle2={subtitle2}
      onCheck={handleCheckNextChapter}
      onClick={() => onOpenItem(item)}
      language={language}
    />
  );
};

const ActiveItemCard = ({ item, onUpdate, language, onOpenItem, themeColor, themeTextColor }: { item: any, onUpdate: () => void, language: string, onOpenItem: (item: any) => void, themeColor?: string, themeTextColor?: string }) => {
  const [isLoading, setIsLoading] = useState(false);

  const handleMarkSeen = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const compStatus = ['book', 'comic', 'manga'].includes(item.item_type) ? 'read' : 'completed';
    const prevStatus = item.status;
    const updated = { ...item, status: compStatus };
    updateCachedShelfItem(updated);
    window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updated } }));
    onUpdate();

    setIsLoading(true);
    try {
      const reqPromise = updateLibraryStatusSafe(item.id, compStatus);
      showUndoToast(
        language === 'es' ? 'Marcado como completado' : 'Marked as completed',
        async () => {
          const rollback = { ...item, status: prevStatus };
          updateCachedShelfItem(rollback);
          window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: rollback } }));
          onUpdate();
          try {
            await reqPromise.catch(() => {});
            await updateLibraryStatusSafe(item.id, prevStatus, { is_undo: true });
          } catch {}
        },
        language
      );
      await reqPromise;
    } catch (err) {
      dismissUndoToast();
      console.error(err);
      const rollback = { ...item, status: prevStatus };
      updateCachedShelfItem(rollback);
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: rollback } }));
      onUpdate();
    } finally {
      setIsLoading(false);
    }
  };
  
  const handleCardClick = () => {
    onOpenItem(item);
  };

  const itemThemeColor = themeColor || (item ? `var(--color-${item.item_type})` : undefined);

  return (
    <div 
      onClick={handleCardClick}
      style={{ 
        minWidth: "220px", maxWidth: "220px", background: "var(--bg-secondary)", 
        border: `1px solid ${itemThemeColor || "var(--border-color)"}`, borderRadius: "12px", 
        overflow: "hidden", cursor: "pointer", position: "relative",
        display: "flex", flexDirection: "column",
        boxShadow: itemThemeColor ? `0 0 10px ${itemThemeColor}33` : "none",
        "--title-hover-color": itemThemeColor
      } as React.CSSProperties}
      className="activity-card"
    >
      <div 
        onClick={(e) => { e.stopPropagation(); onOpenItem(item); }}
        className="card-item-title"
        style={{ padding: "0.5rem 0.75rem", fontSize: "0.85rem", fontWeight: 600, borderBottom: "1px solid var(--border-color)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between" }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{item.title}</span>
        <ChevronRight size={14} style={{ flexShrink: 0, marginLeft: "0.25rem", opacity: 0.7 }} />
      </div>

      <div style={{ width: "100%", height: "125px", background: "var(--bg-tertiary)", position: "relative" }}>
        {item.image_url ? (
          <img src={item.image_url} alt={item.title} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        ) : (
          <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", fontSize: "2rem" }}>?</div>
        )}
        
        <div className={getTagClass(item.item_type)} style={{ position: "absolute", bottom: "0.25rem", left: "0.5rem", padding: "0.1rem 0.4rem", borderRadius: "4px", fontSize: "0.7rem", fontWeight: 600, opacity: 0.85, backdropFilter: 'blur(4px)' }}>
          {(() => {
            if (language === 'es') {
              const map: any = { "movie": "Película", "series": "Serie", "anime": "Anime", "game": "Juego", "book": "Libro", "comic": "Cómic", "manga": "Manga", "guide": "Guía", "user": "Usuario" };
              return map[item.item_type.toLowerCase()] || item.item_type;
            } else {
              const map: any = { "movie": "Movie", "series": "Series", "anime": "Anime", "game": "Game", "book": "Book", "comic": "Comic", "manga": "Manga", "guide": "Guide", "user": "User" };
              return map[item.item_type.toLowerCase()] || item.item_type;
            }
          })()}
        </div>
      </div>
      
      <div style={{ padding: "0.75rem", display: "flex", flexDirection: "column", gap: "0.25rem", flex: 1 }}>
        <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-secondary)", marginTop: "auto", marginBottom: "auto", minHeight: "1.2em", display: "flex", flexDirection: "column", gap: "0.15rem" }}>
          <span>
          {(() => {
            const formatMangaVal = (val: number) => {
              if (!val) return '\u00A0';
              const c = val >= 10000 ? (val % 10000) : val;
              if (!c) return '\u00A0';
              return `${c} ${language === 'es' ? (c === 1 ? 'capítulo' : 'capítulos') : (c === 1 ? 'chapter' : 'chapters')}`;
            };
            if (item.status === 'endless') return language === 'es' ? 'Infinito' : 'Endless';
            if (item.status === 'completed' || item.status === 'read') {
                if (item.item_type === 'manga') return formatMangaVal(item.total_pages || item.pages_read);
                if (['book', 'comic'].includes(item.item_type)) return item.total_pages ? `${item.total_pages} ${language === 'es' ? 'páginas' : 'pages'}` : '\u00A0';
                if (item.item_type === 'movie') return item.total_pages ? `${item.total_pages} min` : '\u00A0';
                if (item.item_type === 'game') return item.pages_read > 0 ? `${Math.floor(item.pages_read / 60)}h ${String(item.pages_read % 60).padStart(2, '0')}m` : (language === 'es' ? 'Terminado' : 'Completed');
                return language === 'es' ? 'Visto' : 'Watched';
            }
            if (['plan_to_watch', 'plan_to_read', 'plan_to_play'].includes(item.status)) {
                if (item.item_type === 'manga') return formatMangaVal(item.total_pages);
                if (['book', 'comic'].includes(item.item_type)) return item.total_pages ? `${item.total_pages} ${language === 'es' ? 'páginas' : 'pages'}` : '\u00A0';
                if (item.item_type === 'movie' && item.total_pages) return `${item.total_pages} min`;
                return language === 'es' ? (item.item_type === 'game' ? 'Por jugar' : 'Por ver') : 'Plan to';
            }
            if (item.item_type === 'game') return language === 'es' ? 'Jugando' : 'Playing';
            if (['book', 'comic', 'manga'].includes(item.item_type)) return language === 'es' ? 'Leyendo' : 'Reading';
            return language === 'es' ? 'En pausa' : 'Paused';
          })()}
          </span>
          {(() => {
              if (item.status === 'endless' && item.item_type === 'game' && item.pages_read > 0) {
                  return <span style={{ fontSize: "0.75rem", fontWeight: 500, color: "var(--text-muted)" }}>{Math.floor(item.pages_read / 60)}h {String(item.pages_read % 60).padStart(2, '0')}m</span>;
              }
              if (item.pages_read > 0 && !['completed', 'read', 'endless', 'plan_to_watch', 'plan_to_read', 'plan_to_play'].includes(item.status)) {
                  if (item.item_type === 'game') {
                      return <span style={{ fontSize: "0.75rem", fontWeight: 500, color: "var(--text-muted)" }}>{Math.floor(item.pages_read / 60)}h {String(item.pages_read % 60).padStart(2, '0')}m</span>;
                  }
                  if (item.item_type === 'manga') {
                      const c = item.pages_read >= 10000 ? (item.pages_read % 10000) : item.pages_read;
                      return c > 0 ? <span style={{ fontSize: "0.75rem", fontWeight: 500, color: "var(--text-muted)" }}>{c} {language === 'es' ? (c === 1 ? 'capítulo' : 'capítulos') : (c === 1 ? 'chapter' : 'chapters')}</span> : null;
                  }
                  if (['book', 'comic'].includes(item.item_type)) {
                      return <span style={{ fontSize: "0.75rem", fontWeight: 500, color: "var(--text-muted)" }}>{item.pages_read} {language === 'es' ? 'páginas' : 'pages'}</span>;
                  }
              }
              return null;
          })()}
        </div>
      </div>
      
      <div className="card-actions-wrap" style={{ position: "absolute", bottom: "0.5rem", right: "0.5rem", zIndex: 2 }}>
        <button 
          onClick={handleMarkSeen}
          disabled={isLoading}
          className="btn-check-seen"
          style={{
            width: "32px", height: "32px", borderRadius: "50%",
            background: "var(--bg-tertiary)", border: `2px solid ${themeColor || "var(--text-muted)"}`,
            display: "flex", alignItems: "center", justifyContent: "center",
            cursor: isLoading ? "wait" : "pointer", color: themeColor || "var(--text-primary)",
            opacity: isLoading ? 0.5 : 1,
            "--btn-hover-bg": themeColor,
            "--btn-hover-text": themeTextColor
          } as React.CSSProperties}
        >
          <Check size={16} />
        </button>
      </div>
    </div>
  );
};

// --- Main Component ---

interface HomeGuideCardProps {
  g: any;
  isLight: boolean;
  language: string;
  currentUser: any;
  importanceBadge?: ImportanceBadgeStyle | null;
  revealedGuides: Record<string | number, boolean>;
  onRevealGuide: (key: string | number) => void;
  onCompleteGuideItem: (e: React.MouseEvent, g: any) => void;
  onSkipGuideItem: (e: React.MouseEvent, g: any) => void;
  onMoveGuideToFront?: (listId: number) => void;
  onOpenItem: (item: any) => void;
  onOpenGuide: (listId: number) => void;
}

const HomeGuideCard: React.FC<HomeGuideCardProps> = ({
  g,
  isLight,
  language,
  currentUser,
  importanceBadge,
  revealedGuides,
  onRevealGuide,
  onCompleteGuideItem,
  onSkipGuideItem,
  onMoveGuideToFront,
  onOpenItem,
  onOpenGuide,
}) => {
  const seriesTarget = useMemo(
    () => parseGuideSeriesTarget(g),
    [g?.item_type, g?.external_id]
  );

  const currentItemKey = seriesTarget
    ? `${g.list_id}_${g.item_id}_${seriesTarget.seriesId}_${seriesTarget.kind}_${seriesTarget.seasonNumber ?? ''}`
    : null;
  const guideEpCacheKey = seriesTarget ? `guide_active_ep_${g.list_id}_${g.item_id}` : null;
  const cachedActiveEp: GuideEpisode | null = guideEpCacheKey ? (getCachedSeries(guideEpCacheKey) || null) : null;

  const [loadedUnit, setLoadedUnit] = useState<{
    itemKey: string;
    episodes: GuideEpisode[];
    progress: Record<string, boolean>;
    failed?: boolean;
  } | null>(null);
  const [isMarkingEp, setIsMarkingEp] = useState(false);

  useEffect(() => {
    if (!seriesTarget || !currentItemKey) {
      setLoadedUnit(null);
      return;
    }
    let cancelled = false;

    const load = async () => {
      let allEps: GuideEpisode[] = [];
      if (seriesTarget.kind === 'book_chapters') {
        allEps = bookChaptersToGuideEpisodes(seriesTarget.bookChapters || []);
      } else {
        try {
          allEps = await fetchGuideSeriesEpisodes(seriesTarget.seriesId, seriesTarget.kind);
        } catch {
          if (!cancelled) {
            setLoadedUnit({ itemKey: currentItemKey, episodes: [], progress: {}, failed: true });
          }
          return;
        }
      }
      if (cancelled) return;
      const inc = seriesTarget.kind === 'book_chapters'
        ? allEps
        : filterIncludedGuideEpisodes(allEps, seriesTarget, g.episode_config || null, false);
      let progMap: Record<string, boolean> = {};
      if (inc.length > 0 && currentUser) {
        try {
          const res = await apiClient.post('/users/me/progress/bulk-check', {
            external_ids: inc.map((ep) => ep.external_id),
            include_skipped: true,
          });
          if (!cancelled && res.data) {
            progMap = res.data;
          }
        } catch {
          // ignore
        }
      }
      if (cancelled) return;
      setLoadedUnit({ itemKey: currentItemKey, episodes: inc, progress: progMap, failed: false });
      if (guideEpCacheKey) {
        const firstPending = inc.find((ep) => !progMap[ep.external_id]) || null;
        if (firstPending) {
          setCachedSeries(guideEpCacheKey, firstPending);
        }
      }
    };

    load();
    const handleProgRefresh = () => {
      load();
    };
    window.addEventListener('progress-updated', handleProgRefresh);
    return () => {
      cancelled = true;
      window.removeEventListener('progress-updated', handleProgRefresh);
    };
  }, [currentItemKey, currentUser?.id]);

  const isUnitDataFresh = Boolean(seriesTarget && currentItemKey && loadedUnit && loadedUnit.itemKey === currentItemKey);
  const includedEpisodes = isUnitDataFresh ? loadedUnit!.episodes : null;
  const epProgress = isUnitDataFresh ? loadedUnit!.progress : {};
  const loadFailed = Boolean(isUnitDataFresh && loadedUnit?.failed);

  const pendingEpisodes = useMemo(() => {
    if (!seriesTarget || !includedEpisodes) return [];
    return includedEpisodes.filter((ep) => !epProgress[ep.external_id]);
  }, [seriesTarget, includedEpisodes, epProgress]);

  const activeEpisode: GuideEpisode | null = seriesTarget
    ? (includedEpisodes !== null ? (pendingEpisodes[0] || null) : cachedActiveEp)
    : null;

  useEffect(() => {
    if (guideEpCacheKey && activeEpisode) {
      setCachedSeries(guideEpCacheKey, activeEpisode);
    }
  }, [guideEpCacheKey, activeEpisode?.external_id]);

  const canFallbackToParent =
    !seriesTarget ||
    (seriesTarget.kind === 'manga_chapters' && isUnitDataFresh && !loadFailed && (includedEpisodes?.length || 0) === 0);
  const isWaitingForUnit = Boolean(seriesTarget && !activeEpisode && !canFallbackToParent);

  let insideTop = seriesTarget
    ? String(g.title || '')
        .replace(/\s*-\s*(Temporada|Season)\s+\d+$/i, '')
        .replace(/\s*-\s*Extras$/i, '')
        .trim() || String(g.title || '')
    : String(g.title || '').replace(/\s*-\s*(Temporada|Season)\s+(\d+)$/i, ` - ${language === 'es' ? 'Temporada' : 'Season'} $2`);
  let bottomText1 = '';
  let bottomText2 = '';
  let coverUrl = isWaitingForUnit ? undefined : g.image_url;
  let revealKey: string | number = g.item_id;

  if (isWaitingForUnit) {
    bottomText1 = loadFailed
      ? (language === 'es' ? 'No se pudo cargar' : 'Failed to load')
      : seriesTarget?.kind === 'comic_volume'
        ? (language === 'es' ? 'Cargando número...' : 'Loading issue...')
        : (seriesTarget?.kind === 'manga_chapters' || seriesTarget?.kind === 'book_chapters')
        ? (language === 'es' ? 'Cargando capítulo...' : 'Loading chapter...')
        : (language === 'es' ? 'Cargando episodio...' : 'Loading episode...');
  } else if (activeEpisode) {
    const cleanSeriesTitle = String(g.title || '')
      .replace(/\s*-\s*(Season|Temporada)\s+\d+$/i, '')
      .replace(/\s*-\s*Extras$/i, '')
      .trim();
    insideTop = cleanSeriesTitle || g.title;
    if (seriesTarget?.kind === 'comic_volume') {
      const issueNum = (activeEpisode as any).issue_number ?? activeEpisode.episode_number;
      bottomText1 = issueNum != null && String(issueNum).trim() !== '' ? `#${issueNum}` : '';
      bottomText2 = activeEpisode.name || '';
    } else if (seriesTarget?.kind === 'book_chapters' || seriesTarget?.kind === 'manga_chapters') {
      bottomText1 = language === 'es' ? `Cap. ${activeEpisode.episode_number}` : `Ch. ${activeEpisode.episode_number}`;
      bottomText2 = activeEpisode.name || '';
    } else {
      const sPad = String(activeEpisode.season_number).padStart(2, '0');
      const ePad = String(activeEpisode.episode_number).padStart(2, '0');
      const isSpecialEp = Boolean(
        activeEpisode.is_significant_special ||
        activeEpisode.ep_type === 'significant_special' ||
        activeEpisode.is_special ||
        (!activeEpisode.is_extra && activeEpisode.season_number > 0 && (!activeEpisode.episode_number || activeEpisode.episode_number === 0))
      );
      if (isSpecialEp) {
        bottomText1 =
          activeEpisode.season_number > 0
            ? (language === 'es' ? `T${sPad} | Especial` : `S${sPad} | Special`)
            : (language === 'es' ? 'Especial' : 'Special');
      } else if (activeEpisode.season_number === 0) {
        bottomText1 = activeEpisode.episode_number ? `Extra ${activeEpisode.episode_number}` : 'Extra';
      } else {
        bottomText1 = language === 'es' ? `T${sPad} | E${ePad}` : `S${sPad} | E${ePad}`;
      }
      bottomText2 = activeEpisode.name || '';
    }
    coverUrl = activeEpisode.still_path || g.image_url;
    revealKey = `${g.item_id}_${activeEpisode.external_id}`;
  } else {
    const extIdStr = String(g.external_id || '');
    const chMatch = extIdStr.startsWith('book-ch-') || extIdStr.startsWith('manga-ch-')
      ? (g.title || '').match(/^(.*?)\s*-\s*Cap\.\s*(\d+(?:\.\d+)?)(?:\s*[·-]\s*(.*))?$/i)
      : null;
    if (chMatch) {
      insideTop = chMatch[1].trim();
      bottomText1 = language === 'es' ? `Cap. ${chMatch[2]}` : `Ch. ${chMatch[2]}`;
      bottomText2 = (chMatch[3] || '').trim();
    } else {
    const match = (g.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
    if (match) {
      insideTop = match[1].trim();
      const s = match[2];
      const e = match[3];
      bottomText1 = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
      bottomText2 = match[4].replace(/^\s*-\s*/, '').trim();
    } else {
      const sMatch = (g.title || '').match(/S(\d+)E(\d+)/i);
      if (sMatch) {
        const s = sMatch[1];
        const e = sMatch[2];
        bottomText1 = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
        insideTop = (g.title || '').replace(sMatch[0], '').replace(/-\s*-/, '-').trim();
      } else {
        const comicMatch = (g.title || '').match(/^(.*?)\s*#\s*(\d+(?:\.\d+)?)(?:\s*[-–:]\s*(.*))?$/);
        if (comicMatch) {
          insideTop = comicMatch[1].trim();
          bottomText1 = `#${comicMatch[2]}`;
          bottomText2 = (comicMatch[3] || '').trim();
        }
      }
    }
    }
  }

  const isGuideEpisode = Boolean(
    activeEpisode ||
    g.item_type === 'episode' ||
    String(g.external_id || '').startsWith('tvm-ep-') ||
    /S(\d+)E(\d+)/i.test(g.title || '')
  );
  const isGuideComicIssue = Boolean(
    g.item_type === 'comic' && (
      String(g.external_id || '').startsWith('cv_issue_') ||
      String(g.external_id || '').startsWith('metron_issue_') ||
      /#\d+/.test(g.title || '')
    )
  );
  const canBlurGuideSetting =
    !currentUser || (canUseAntiSpoiler(currentUser) && currentUser?.blur_unwatched_episodes);
  const canBlurGuideComicSetting =
    !currentUser || (canUseComicAntiSpoiler(currentUser) && currentUser?.blur_unread_comics);
  const shouldBlurGuide = Boolean(
    !g.is_completed &&
    !revealedGuides[revealKey] &&
    (
      (isGuideEpisode && canBlurGuideSetting) ||
      (isGuideComicIssue && canBlurGuideComicSetting)
    )
  );

  const gTheme = g.accent_color ? getProfileTheme(g.accent_color, isLight) : null;
  const guideThemeColor = gTheme ? gTheme.accent : 'var(--color-guide)';
  const guideThemeTextColor = gTheme
    ? (gTheme.cssVariables as any)['--accent-text'] || '#ffffff'
    : 'var(--color-text-guide)';
  const effTotal = Math.max(0, (g.total_count || 0) - (g.skipped_count || 0));
  const guideProgressPct =
    g.progress_percentage ??
    (effTotal > 0 ? Math.round(((g.completed_count || 0) / effTotal) * 100) : 0);
  const guideProgressLabel =
    effTotal > 0 ? `${g.completed_count || 0}/${effTotal} · ${Math.round(guideProgressPct)}%` : undefined;
  const guideLocationParts = [g.section_title, g.block_title, g.subblock_title]
    .map((part: any) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean);
  const guideWorkType = g.item_type === 'episode' ? 'series' : g.item_type || undefined;

  const handleCheck = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isWaitingForUnit) return;
    if (!activeEpisode) {
      onCompleteGuideItem(e, g);
      return;
    }
    if (isMarkingEp) return;
    setIsMarkingEp(true);
    const epId = activeEpisode.external_id;
    const isLastPending = pendingEpisodes.length <= 1;

    setLoadedUnit((prev) =>
      prev && prev.itemKey === currentItemKey
        ? { ...prev, progress: { ...prev.progress, [epId]: true } }
        : prev
    );
    if (!isLastPending) {
      onMoveGuideToFront?.(g.list_id);
    }
    try {
      const isComicVol = seriesTarget?.kind === 'comic_volume';
      const isBookCh = seriesTarget?.kind === 'book_chapters';
      const isMangaCh = seriesTarget?.kind === 'manga_chapters';
      const isChapterUnit = isBookCh || isMangaCh;
      const baseTitle = insideTop || g.title || '';
      const issueNum = activeEpisode.issue_number ?? activeEpisode.episode_number;
      const epTitlePayload = isComicVol && issueNum !== undefined && issueNum !== null && String(issueNum).trim() !== ''
        ? `${baseTitle} #${String(issueNum).trim()}`
        : isChapterUnit
          ? `${baseTitle} - Cap. ${activeEpisode.episode_number}`
          : baseTitle;
      await apiClient.post('/lists/progress/bulk-set-episodes', {
        external_ids: [epId],
        completed: true,
        item_type: isChapterUnit ? (g.item_type === 'manga' ? 'manga' : 'book') : (isComicVol ? 'comic' : (g.item_type === 'anime' ? 'anime' : 'series')),
        title: epTitlePayload,
        ...(isChapterUnit ? {
          parent_external_id: String(g.external_id || ''),
          parent_title: String(baseTitle || ''),
          parent_image_url: g.image_url || undefined,
          total_chapters: isMangaCh ? (includedEpisodes?.length || undefined) : undefined,
          completes_book: Boolean((isMangaCh || seriesTarget?.completesBook) && isLastPending),
        } : {}),
      });
      window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: [epId] } }));
      if (isLastPending) {
        onCompleteGuideItem(e, g);
      }
    } catch (err) {
      console.error('Failed to mark guide episode from Home', err);
      setLoadedUnit((prev) =>
        prev && prev.itemKey === currentItemKey
          ? { ...prev, progress: { ...prev.progress, [epId]: false } }
          : prev
      );
    } finally {
      setIsMarkingEp(false);
    }
  };

  const handleSkip = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isWaitingForUnit) return;
    if (!activeEpisode) {
      onSkipGuideItem(e, g);
      return;
    }
    if (isMarkingEp) return;
    setIsMarkingEp(true);
    const epId = activeEpisode.external_id;
    const isLastPending = pendingEpisodes.length <= 1;

    setLoadedUnit((prev) =>
      prev && prev.itemKey === currentItemKey
        ? { ...prev, progress: { ...prev.progress, [epId]: true } }
        : prev
    );
    try {
      const rawSk = localStorage.getItem('pathd_guide_skipped_eps_v1');
      const mapSk = rawSk ? JSON.parse(rawSk) : {};
      mapSk[epId] = true;
      localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(mapSk));
    } catch {
      // ignore
    }
    if (!isLastPending) {
      onMoveGuideToFront?.(g.list_id);
    }
    try {
      await apiClient.post('/lists/progress/bulk-set-episodes', {
        external_ids: [epId],
        completed: false,
        skipped: true,
        item_type: (seriesTarget?.kind === 'book_chapters' || seriesTarget?.kind === 'manga_chapters') ? (g.item_type === 'manga' ? 'manga' : 'book') : (seriesTarget?.kind === 'comic_volume' ? 'comic' : (g.item_type === 'anime' ? 'anime' : 'series')),
      });
      window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: [epId] } }));
      if (isLastPending) {
        onSkipGuideItem(e, g);
      }
    } catch (err) {
      console.error('Failed to skip guide episode from Home', err);
      setLoadedUnit((prev) =>
        prev && prev.itemKey === currentItemKey
          ? { ...prev, progress: { ...prev.progress, [epId]: false } }
          : prev
      );
    } finally {
      setIsMarkingEp(false);
    }
  };

  const handleCardClick = () => {
    if (isWaitingForUnit) return;
    if (activeEpisode) {
      if (seriesTarget?.kind === 'book_chapters' || seriesTarget?.kind === 'manga_chapters') {
        onOpenItem({
          title: g.title,
          item_type: g.item_type,
          external_id: g.external_id,
          image_url: g.image_url,
          description: g.description,
          release_date: g.release_date,
          author_creator: g.author_creator,
          custom_badge: g.custom_badge,
        });
        return;
      }
      if (seriesTarget?.kind === 'comic_volume') {
        const issueNum = activeEpisode.episode_number;
        const issueTitle = activeEpisode.name || (issueNum !== undefined ? `${insideTop} #${issueNum}` : insideTop);
        onOpenItem({
          ...g,
          id: undefined,
          item_type: 'comic',
          external_id: activeEpisode.external_id,
          title: issueTitle,
          episode_name: issueTitle,
          issue_number: issueNum,
          season_number: 1,
          episode_number: issueNum,
          image_url: activeEpisode.still_path || g.image_url,
          rawEpisodeId: activeEpisode.id,
          parent_series: {
            external_id: seriesTarget.seriesId || g.external_id,
            title: insideTop,
            image_url: g.image_url,
            item_type: 'comic',
          },
        });
        return;
      }
      const sPad = String(activeEpisode.season_number).padStart(2, '0');
      const ePad = String(activeEpisode.episode_number).padStart(2, '0');
      const isSpecialEp = Boolean(
        activeEpisode.is_significant_special ||
        activeEpisode.ep_type === 'significant_special' ||
        activeEpisode.is_special ||
        (!activeEpisode.is_extra && activeEpisode.season_number > 0 && (!activeEpisode.episode_number || activeEpisode.episode_number === 0))
      );
      onOpenItem({
        ...g,
        id: undefined,
        item_type: 'episode',
        external_id: activeEpisode.external_id,
        title: isSpecialEp
          ? `${insideTop} - ${language === 'es' ? 'Especial' : 'Special'} - ${activeEpisode.name}`
          : `${insideTop} - S${sPad}E${ePad} - ${activeEpisode.name}`,
        image_url: activeEpisode.still_path || g.image_url,
        season_number: activeEpisode.season_number,
        episode_number: isSpecialEp ? undefined : activeEpisode.episode_number,
        is_significant_special: isSpecialEp,
        rawEpisodeId: activeEpisode.id,
        parent_series: {
          external_id: seriesTarget?.seriesId || g.external_id,
          title: insideTop,
          image_url: g.image_url,
          item_type: g.item_type === 'anime' ? 'anime' : 'series',
        },
      });
      return;
    }
    onOpenItem({
      title: g.title,
      item_type: g.item_type,
      external_id: g.external_id,
      image_url: g.image_url,
      description: g.description,
      release_date: g.release_date,
      author_creator: g.author_creator,
      custom_badge: g.custom_badge,
    });
  };

  return (
    <CustomCard
      title={g.list_title}
      coverUrl={coverUrl}
      itemType="guide"
      posterItemType={g.item_type}
      guideLocationParts={guideLocationParts}
      preSubtitle={insideTop}
      themeColor={guideThemeColor}
      themeTextColor={guideThemeTextColor}
      coverBottomText={guideWorkType}
      subtitle1={bottomText1}
      subtitle2={bottomText2}
      progressPercent={effTotal > 0 ? guideProgressPct : undefined}
      progressLabel={guideProgressLabel}
      importanceBadge={importanceBadge}
      onCheck={handleCheck}
      onSkip={handleSkip}
      actionsDisabled={isWaitingForUnit || isMarkingEp}
      onClick={handleCardClick}
      onTitleClick={(e) => {
        e.stopPropagation();
        onOpenGuide(g.list_id);
      }}
      language={language}
      shouldBlurCover={shouldBlurGuide}
      onRevealCover={() => onRevealGuide(revealKey)}
    />
  );
};

export const Home: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { effectiveSearchParams, searchParams, setSearchParams } = useEffectiveSearchParams('/');
  const { language, t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';
  const { user: currentUser } = useAuth();
  const [, setCaughtUpRevision] = useState(0);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobileViewport(e.matches);
    setIsMobileViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onCaughtUpChanged = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setCaughtUpRevision((r) => r + 1);
      }, 60);
    };
    window.addEventListener('home-caught-up-changed', onCaughtUpChanged);
    return () => {
      window.removeEventListener('home-caught-up-changed', onCaughtUpChanged);
      if (timer) clearTimeout(timer);
    };
  }, []);

  const validHomeTabs = ["watching", "guides", "plan_to_watch", "completed", "dropped", "upcoming"] as const;
  type HomeTab = typeof validHomeTabs[number];

  const currentTabParam = effectiveSearchParams?.get('tab');
  const activeTab: HomeTab = (currentTabParam && validHomeTabs.includes(currentTabParam as any))
    ? (currentTabParam as HomeTab)
    : "watching";

  const [activeHomeTab, setActiveHomeTab] = useState<HomeTab>(activeTab);
  const desktopTabIndicatorRef = useRef<HTMLDivElement | null>(null);
  const isGuidesTabRef = useRef(activeHomeTab === 'guides');
  isGuidesTabRef.current = activeHomeTab === 'guides';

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
    const activeIdx = validHomeTabs.indexOf(activeHomeTab);
    const idx = activeIdx >= 0 ? activeIdx : 0;
    moveDesktopTabIndicator(idx, false);
    const handleResize = () => moveDesktopTabIndicator(idx, true);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [activeHomeTab, language, moveDesktopTabIndicator]);

  useEffect(() => {
    if (!effectiveSearchParams) return;
    setActiveHomeTab(activeTab);
    isGuidesTabRef.current = activeTab === 'guides';
  }, [activeTab, effectiveSearchParams]);

  const handleTabChange = (tab: HomeTab) => {
    isGuidesTabRef.current = tab === 'guides';
    setActiveHomeTab(tab);
    if (tab === 'upcoming') {
      setActiveUpcomingFilter('calendar');
    }

    const tabIdx = validHomeTabs.indexOf(tab);
    if (tabIdx !== -1) {
      if (homeTabsContainerRef.current) {
        homeTabsContainerRef.current.style.setProperty('--tab-progress', String(tabIdx));
      }
      tabItemRefs.current.forEach((el, i) => {
        if (!el) return;
        el.style.setProperty('--tab-act', i === tabIdx ? '1' : '0');
      });
    }

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    resetFiltersScroll(tab !== 'guides');
    const newParams = new URLSearchParams(effectiveSearchParams || searchParams);
    if (tab === "watching") {
      newParams.delete('tab');
    } else {
      newParams.set('tab', tab);
    }
    if (tab !== "upcoming") {
      newParams.delete('view');
    }
    setSearchParams(newParams, { replace: true, state: { pathd_home_guard: true } });
  };
  
  const [libraryItems, setLibraryItems] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('pathd_lib_cache') || sessionStorage.getItem('pathd_lib_cache');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [upNextGuides, setUpNextGuides] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('pathd_upnext_cache') || sessionStorage.getItem('pathd_upnext_cache');
      return cached ? JSON.parse(cached)?.guides || [] : [];
    } catch { return []; }
  });
  const [guideUpdates, setGuideUpdates] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('pathd_updates_cache') || sessionStorage.getItem('pathd_updates_cache');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [expandedGuideUpdateIds, setExpandedGuideUpdateIds] = useState<Record<string, boolean>>({});
  const [upcomingEpisodes, setUpcomingEpisodes] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('pathd_upcoming_episodes_cache') || sessionStorage.getItem('pathd_upcoming_episodes_cache');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [isSyncingEpisodes, setIsSyncingEpisodes] = useState<boolean>(false);
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [revealedGuides, setRevealedGuides] = useState<Record<string | number, boolean>>({});

  const handleOpenItem = useCallback((item: any) => {
    if (!item) return;
    const targetType = item.item_type || 'movie';
    const targetId = item.external_id || item.id;
    if (targetType && targetId) {
      const currentBg = (location.state as any)?.backgroundLocation;
      navigate(`/item/${targetType}/${targetId}`, {
        state: { backgroundLocation: currentBg || location, item }
      });
    } else {
      setSelectedItem(item);
    }
  }, [navigate, location]);
  const [loading, setLoading] = useState(() => {
    try {
      const cached = localStorage.getItem('pathd_lib_cache') || sessionStorage.getItem('pathd_lib_cache');
      return !cached;
    } catch { return true; }
  });
  const [gameFilter, setGameFilter] = useState<"playing" | "endless">("playing");
  const currentViewParam = effectiveSearchParams?.get('view');
  const upcomingFilter: "calendar" | "tba" = (currentViewParam === "tba") ? "tba" : "calendar";
  const [activeUpcomingFilter, setActiveUpcomingFilter] = useState<"calendar" | "tba">(upcomingFilter);

  useEffect(() => {
    if (!effectiveSearchParams) return;
    setActiveUpcomingFilter(upcomingFilter);
  }, [upcomingFilter, effectiveSearchParams]);

  const [homeCategoryFilter, setHomeCategoryFilter] = useState<string>("all");
  const upcomingSwipeRef = useRef<HTMLDivElement>(null);
  const isProgrammaticUpcomingScrollRef = useRef(false);
  const isUserTouchingSwipeRef = useRef(false);
  const upcomingScrollTimeoutRef = useRef<any>(null);

  // Mobile hide-on-scroll filter bar (anti-oscillation, layout-shift safe)
  const {
    showFiltersOnScroll,
    resetFiltersScroll,
  } = useHideOnScroll({ disabledRef: isGuidesTabRef });

  // Mobile Double-Back Exit confirmation (only on Continuar tab, never when closing modals/subroutes)
  const [showExitToast, setShowExitToast] = useState(false);
  const exitToastTimerRef = useRef<any>(null);
  const backPressTimeRef = useRef<number>(0);
  const activeHomeTabRef = useRef<HomeTab>(activeHomeTab);
  activeHomeTabRef.current = activeHomeTab;
  const prevPathnameRef = useRef<string>(location.pathname);
  const prevSearchRef = useRef<string>(location.search);
  const goToHomeStepRef = useRef<(step: number) => void>(() => {});

  useEffect(() => {
    prevPathnameRef.current = location.pathname;
    prevSearchRef.current = location.search;
    // Whenever we leave Home or open a modal, cancel any pending exit toast
    if (location.pathname !== '/' || new URLSearchParams(location.search).has('modal')) {
      backPressTimeRef.current = 0;
      setShowExitToast(false);
      if (exitToastTimerRef.current) clearTimeout(exitToastTimerRef.current);
      return;
    }

    // Re-arm the Home guard whenever returning to '/' from another top-level section (Social, Guides, Explore, Profile)
    // so pressing Back on Home stays on Home (landing on the '/' entry below the guard, never jumping back to Social/etc.)
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      const st = window.history.state as any;
      const alreadyGuarded = Boolean(st && (st.pathd_home_guard || st.usr?.pathd_home_guard));
      if (!alreadyGuarded) {
        const curLoc = window.location.pathname + window.location.search + window.location.hash;
        window.history.pushState({ pathd_home_guard: true }, '', curLoc);
      }
    }
  }, [location.pathname, location.search]);

  useEffect(() => {
    // Only engage mobile back interception on mobile screens
    if (typeof window === 'undefined') return;
    if (window.innerWidth > 768) return;

    // Push guard state on Home so pressing Back triggers popstate instead of immediately exiting
    if (window.location.pathname === '/' && !(window.history.state && (window.history.state as any).pathd_home_guard)) {
      const currentLoc = window.location.pathname + window.location.search + window.location.hash;
      window.history.pushState({ pathd_home_guard: true }, '', currentLoc);
    }

    const handlePopState = (e: PopStateEvent) => {
      // Only intercept back navigation when the resulting URL is Home ('/')
      if (window.location.pathname !== '/') {
        return;
      }

      // If we LANDED ON our guard entry (e.state?.pathd_home_guard === true), it means the user
      // just closed a modal/subroute (e.g. /item/*, /post/*, /music/*, ?modal=...) via X button or Back,
      // popping that upper entry back down onto the Home guard. Never show the exit toast or switch tabs!
      if (e.state && ((e.state as any).pathd_home_guard || (e.state as any).usr?.pathd_home_guard)) {
        backPressTimeRef.current = 0;
        setShowExitToast(false);
        if (exitToastTimerRef.current) clearTimeout(exitToastTimerRef.current);
        return;
      }

      // Safety net: if we somehow arrived from a non-Home pathname or closed a ?modal= query without hitting the guard
      const prevPath = prevPathnameRef.current;
      const prevHadModalParam = new URLSearchParams(prevSearchRef.current).has('modal');
      const curHasModalParam = new URLSearchParams(window.location.search).has('modal');
      if (prevPath !== '/' || (prevHadModalParam && !curHasModalParam)) {
        backPressTimeRef.current = 0;
        setShowExitToast(false);
        if (exitToastTimerRef.current) clearTimeout(exitToastTimerRef.current);
        prevPathnameRef.current = window.location.pathname;
        prevSearchRef.current = window.location.search;
        const curLoc = window.location.pathname + window.location.search + window.location.hash;
        window.history.pushState({ pathd_home_guard: true }, '', curLoc);
        return;
      }

      // If currently on any Home tab other than Continuar ('watching'), go back to Continuar
      if (activeHomeTabRef.current !== 'watching') {
        backPressTimeRef.current = 0;
        setShowExitToast(false);
        if (exitToastTimerRef.current) clearTimeout(exitToastTimerRef.current);
        window.history.pushState({ pathd_home_guard: true }, '', '/');
        goToHomeStepRef.current(0);
        return;
      }

      // Already on Continuar ('watching'): require double-back within 2 seconds to exit
      const now = Date.now();
      const elapsed = now - backPressTimeRef.current;

      if (backPressTimeRef.current > 0 && elapsed < 2000) {
        if (exitToastTimerRef.current) clearTimeout(exitToastTimerRef.current);
        setShowExitToast(false);
        window.history.back();
        return;
      }

      backPressTimeRef.current = now;
      window.history.pushState({ pathd_home_guard: true }, '', '/');
      setShowExitToast(true);

      if (exitToastTimerRef.current) clearTimeout(exitToastTimerRef.current);
      exitToastTimerRef.current = setTimeout(() => {
        setShowExitToast(false);
        backPressTimeRef.current = 0;
      }, 2000);
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (exitToastTimerRef.current) clearTimeout(exitToastTimerRef.current);
    };
  }, []);

  // Mobile swipe tab navigation order:
  // Continuar (0) ↔ Guías (1) ↔ No comenzado (2) ↔ Terminado (3) ↔ Abandonado (4) ↔ Próximos Calendario (5) ↔ Próximos Por confirmar (6)
  const getCurrentHomeStep = (): number => {
    if (activeHomeTab === 'watching') return 0;
    if (activeHomeTab === 'guides') return 1;
    if (activeHomeTab === 'plan_to_watch') return 2;
    if (activeHomeTab === 'completed') return 3;
    if (activeHomeTab === 'dropped') return 4;
    if (activeHomeTab === 'upcoming') {
      return activeUpcomingFilter === 'tba' ? 6 : 5;
    }
    return 0;
  };

  const goToHomeStep = (step: number) => {
    const stepToTab: Record<number, HomeTab> = {
      0: 'watching',
      1: 'guides',
      2: 'plan_to_watch',
      3: 'completed',
      4: 'dropped',
      5: 'upcoming',
      6: 'upcoming'
    };
    const nextTab = stepToTab[step] || 'watching';
    isGuidesTabRef.current = nextTab === 'guides';
    setActiveHomeTab(nextTab);
    setActiveUpcomingFilter(step === 6 ? 'tba' : 'calendar');

    const progressIdx = Math.min(5, Math.max(0, step));
    if (homeTabsContainerRef.current) {
      homeTabsContainerRef.current.style.setProperty('--tab-progress', String(progressIdx));
    }
    tabItemRefs.current.forEach((el, i) => {
      if (!el) return;
      el.style.setProperty('--tab-act', i === progressIdx ? '1' : '0');
    });

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    resetFiltersScroll(nextTab !== 'guides');
    const newParams = new URLSearchParams(effectiveSearchParams || searchParams);
    if (step === 0) {
      newParams.delete('tab');
      newParams.delete('view');
    } else if (step === 1) {
      newParams.set('tab', 'guides');
      newParams.delete('view');
    } else if (step === 2) {
      newParams.set('tab', 'plan_to_watch');
      newParams.delete('view');
    } else if (step === 3) {
      newParams.set('tab', 'completed');
      newParams.delete('view');
    } else if (step === 4) {
      newParams.set('tab', 'dropped');
      newParams.delete('view');
    } else if (step === 5) {
      newParams.set('tab', 'upcoming');
      newParams.delete('view');
    } else if (step === 6) {
      newParams.set('tab', 'upcoming');
      newParams.set('view', 'tba');
    }
    setSearchParams(newParams, { replace: true, state: { pathd_home_guard: true } });
  };
  goToHomeStepRef.current = goToHomeStep;

  const currentHomeStep = getCurrentHomeStep();

  const handleSelectUpcomingSubtab = (mode: "calendar" | "tba") => {
    setActiveUpcomingFilter(mode);
    if (mode === "tba") {
      goToHomeStep(6);
    } else {
      goToHomeStep(5);
    }
  };

  const lastFetchRef = useRef<number>(Date.now());

  // Real-time gesture tracking refs & handler for smooth mobile tab morphing
  const homeTabsContainerRef = useRef<HTMLDivElement>(null);
  const homeCategoryFiltersRef = useRef<HTMLDivElement>(null);
  const upcomingTabsContainerRef = useRef<HTMLDivElement>(null);
  const tabItemRefs = useRef<(HTMLDivElement | null)[]>([]);
  const subtabBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleScrollProgress = useCallback((progress: number) => {
    const mainProgress = Math.min(5, Math.max(0, progress));

    if (homeTabsContainerRef.current) {
      homeTabsContainerRef.current.style.setProperty('--tab-progress', mainProgress.toFixed(4));
    }

    tabItemRefs.current.forEach((el, i) => {
      if (!el) return;
      const dist = Math.abs(mainProgress - i);
      const act = Math.max(0, Math.min(1, 1 - dist));
      el.style.setProperty('--tab-act', act.toFixed(4));
    });

    if (upcomingTabsContainerRef.current) {
      const subProgress = Math.min(1, Math.max(0, progress - 5));
      upcomingTabsContainerRef.current.style.setProperty('--subtab-progress', subProgress.toFixed(4));

      const sub0 = subtabBtnRefs.current[0];
      const sub1 = subtabBtnRefs.current[1];
      if (sub0) sub0.style.setProperty('--subtab-act', (1 - subProgress).toFixed(4));
      if (sub1) sub1.style.setProperty('--subtab-act', subProgress.toFixed(4));
    }
  }, []);

  useEffect(() => {
    handleScrollProgress(currentHomeStep);
  }, [currentHomeStep, handleScrollProgress]);

  // Replace Favorite Modal State & Pro Modal
  const [replaceModalState, setReplaceModalState] = useState<{
    isOpen: boolean;
    newItem: any | null;
    currentFavorites: any[];
  }>({
    isOpen: false,
    newItem: null,
    currentFavorites: []
  });
  const [showProModal, setShowProModal] = useState(false);

  const pendingGuideOpsRef = useRef<number>(0);
  const guideOpQueueRef = useRef<Map<number, Promise<void>>>(new Map());
  const guideQueueNeedsRefetchRef = useRef<boolean>(false);

  const enqueueGuideItemOp = (listId: number, endpoint: string, needsRefetchAfter: boolean) => {
    pendingGuideOpsRef.current += 1;
    if (needsRefetchAfter) {
      guideQueueNeedsRefetchRef.current = true;
    }
    const prevChain = guideOpQueueRef.current.get(listId) || Promise.resolve();
    const nextChain = prevChain
      .catch(() => {})
      .then(async () => {
        try {
          await apiClient.post(endpoint);
        } catch (err) {
          console.error(err);
          guideQueueNeedsRefetchRef.current = true;
        } finally {
          pendingGuideOpsRef.current = Math.max(0, pendingGuideOpsRef.current - 1);
          if (pendingGuideOpsRef.current === 0) {
            const shouldRefetch = guideQueueNeedsRefetchRef.current;
            guideQueueNeedsRefetchRef.current = false;
            window.dispatchEvent(new CustomEvent('library-updated', { detail: { skipHomeDashboardRefetch: true } }));
            // Re-broadcast shortly after so Profile picks up background auto_add_to_library updates
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent('library-updated', { detail: { skipHomeDashboardRefetch: true } }));
            }, 1200);
            if (shouldRefetch) {
              fetchDashboard(true);
            }
          }
        }
      });
    guideOpQueueRef.current.set(listId, nextChain);
  };

  const fetchDashboard = async (silent = false) => {
    const guideOpsAtStart = pendingGuideOpsRef.current;
    try {
      // If we already have items rendered from cache, keep loading false
      if (!silent && libraryItems.length === 0) setLoading(true);
      
      // 1. Fetch library items and secondary feeds in parallel for maximum speed
      const [libRes, upNextRes, updatesRes] = await Promise.allSettled([
        apiClient.get('/library/'),
        apiClient.get('/users/me/up-next'),
        apiClient.get('/users/me/feed/guides-updates')
      ]);

      const libSucceeded = libRes.status === 'fulfilled' && Array.isArray(libRes.value.data);
      let currentLib = libSucceeded ? libRes.value.data : libraryItems;
      
      // Pre-warm all uncached active series/anime/tracked-comic episodes in one server-parallel batch request
      const activeSeriesIds = (currentLib || [])
        .filter((i: any) => {
          if (!i.external_id || i.custom_badge === 'from_guide') return false;
          if ((i.status === 'watching' || i.status === 'plan_to_watch') && (i.item_type === 'series' || i.item_type === 'anime')) {
            return true;
          }
          if ((i.status === 'reading' || i.status === 'plan_to_read') && i.item_type === 'comic' && i.tracking_list_id) {
            return true;
          }
          return false;
        })
        .map((i: any) => String(i.external_id));
      const batchEpisodesPromise = activeSeriesIds.length > 0
        ? prefetchBatchSeriesEpisodes(activeSeriesIds)
        : Promise.resolve();

      // Render the dashboard immediately and cache in localStorage & sessionStorage (never overwrite with empty array on transient error!)
      if (libSucceeded) {
        setLibraryItems(currentLib);
        try {
          localStorage.setItem('pathd_lib_cache', JSON.stringify(currentLib));
          sessionStorage.setItem('pathd_lib_cache', JSON.stringify(currentLib));
        } catch (e) {}
      }

      if (
        upNextRes.status === 'fulfilled' &&
        upNextRes.value.data?.guides &&
        guideOpsAtStart === 0 &&
        pendingGuideOpsRef.current === 0
      ) {
        setUpNextGuides(upNextRes.value.data.guides);
        try {
          localStorage.setItem('pathd_upnext_cache', JSON.stringify(upNextRes.value.data));
          sessionStorage.setItem('pathd_upnext_cache', JSON.stringify(upNextRes.value.data));
        } catch (e) {}
      }

      if (updatesRes.status === 'fulfilled' && updatesRes.value.data) {
        setGuideUpdates(updatesRes.value.data);
        try {
          localStorage.setItem('pathd_updates_cache', JSON.stringify(updatesRes.value.data));
          sessionStorage.setItem('pathd_updates_cache', JSON.stringify(updatesRes.value.data));
        } catch (e) {}
      }

      if (!silent) setLoading(false);

      // 2. Non-blocking background auto-sync ONLY for active series/anime/tracked comics (never completed/dropped!)
      const nowMs = Date.now();
      const trackingSeries = currentLib.filter((i: any) =>
        i.tracking_list_id &&
        i.custom_badge !== 'from_guide' &&
        ['watching', 'reading', 'plan_to_watch', 'plan_to_read'].includes(i.status) &&
        (i.item_type === 'series' || i.item_type === 'anime' || i.item_type === 'comic')
      );
      const standaloneItems = currentLib.filter((i: any) => ['movie', 'game', 'book', 'comic', 'manga'].includes(i.item_type) && !i.tracking_list_id);

      // Fetch release dates / metadata for standalone works with missing dates (cached or throttled)
      (async () => {
        let hasUpdatedStandalone = false;
        const missingItems = standaloneItems.filter((i: any) => !i.release_date).slice(0, 5); // Limit max 5 per load
        for (const item of missingItems) {
          const descCacheKey = `desc_${item.item_type}_${item.external_id}`;
          const cachedDesc = getCachedSeries(descCacheKey);
          if (cachedDesc && (cachedDesc.release_date || cachedDesc.status)) {
            if (cachedDesc.release_date) item.release_date = cachedDesc.release_date;
            if (cachedDesc.status) (item as any).status_meta = cachedDesc.status;
            if (cachedDesc.badge && !item.custom_badge) item.custom_badge = cachedDesc.badge;
            hasUpdatedStandalone = true;
          } else {
            try {
              if (item.item_type === 'movie' && item.external_id && (item.external_id.startsWith('trakt_') || item.external_id.startsWith('omdb_') || item.external_id.startsWith('tt'))) {
                const mRes = await apiClient.get(`/search/movies/${item.external_id}`);
                if (mRes.data) {
                  if (mRes.data.release_date) item.release_date = mRes.data.release_date;
                  if (mRes.data.badge && !item.custom_badge) item.custom_badge = mRes.data.badge;
                  setCachedSeries(descCacheKey, { 
                    description: mRes.data.description, 
                    release_date: mRes.data.release_date,
                    status: mRes.data.status,
                    badge: mRes.data.badge
                  });
                  hasUpdatedStandalone = true;
                }
              } else if (item.external_id) {
                const sRes = await apiClient.get('/search/', { params: { q: item.title, type: item.item_type } });
                const match = (sRes.data || []).find((x: any) => x.external_id === item.external_id) || (sRes.data || [])[0];
                if (match) {
                  if (match.release_date) item.release_date = match.release_date;
                  if (match.status) (item as any).status_meta = match.status;
                  if (match.badge && !item.custom_badge) item.custom_badge = match.badge;
                  setCachedSeries(descCacheKey, { 
                    description: match.description, 
                    release_date: match.release_date,
                    status: match.status,
                    badge: match.badge
                  });
                  hasUpdatedStandalone = true;
                }
              }
            } catch (e) {}
          }
        }
        if (hasUpdatedStandalone) {
          setLibraryItems([...currentLib]);
        }
      })();

      if (trackingSeries.length > 0) {
        setIsSyncingEpisodes(true);
        (async () => {
          try {
            // Hydrate ALL active tracking lists + global ItemProgress in 1 single SQL-batched HTTP request
            // Immediately populate cache when batchListsPromise finishes (without waiting for external episodes).
            const listIdsToFetch: number[] = Array.from(new Set(trackingSeries.map((i: any) => Number(i.tracking_list_id)).filter(Boolean)));
            const batchListsHydratePromise = (listIdsToFetch.length > 0
              ? apiClient.post('/lists/batch-items', { list_ids: listIdsToFetch })
                  .then(res => res.data || { lists: {}, completed_external_ids: [] })
                  .catch(() => ({ lists: {}, completed_external_ids: [] }))
              : Promise.resolve({ lists: {}, completed_external_ids: [] })
            ).then((batchPayload) => {
              const batchListsMap = (batchPayload?.lists || {}) as Record<string, any>;
              if (Array.isArray(batchPayload?.completed_external_ids)) {
                globalCompletedExtIdSet = new Set(batchPayload.completed_external_ids.map((x: any) => String(x)));
              }
              listIdsToFetch.forEach((lid) => {
                const listItems = batchListsMap[String(lid)];
                setCachedSeries(`list_${lid}`, Array.isArray(listItems) ? listItems : []);
              });
              homeBatchListsHydrated = true;
            });

            activeHomeBatchListsPromise = batchListsHydratePromise;
            try {
              await Promise.all([batchEpisodesPromise, batchListsHydratePromise]);
            } finally {
              if (activeHomeBatchListsPromise === batchListsHydratePromise) {
                activeHomeBatchListsPromise = null;
              }
            }
            // Notify all mounted NextEpisodeCards to recompute immediately from the fresh server batch cache (0 extra requests)
            window.dispatchEvent(new Event('home-batch-synced'));

            let allCollectedFutureEps: any[] = [];
            for (const item of trackingSeries) {
              const isComic = item.item_type === 'comic' || String(item.external_id || '').startsWith('cv_vol_') || String(item.external_id || '').startsWith('metron_series_');
              const cacheKeyAll = `${item.external_id}_all_episodes`;
              const allEps = getCachedSeries(cacheKeyAll);

              if (allEps && Array.isArray(allEps) && allEps.length > 0) {
                const trackedEps: any[] = getCachedSeries(`list_${item.tracking_list_id}`) || [];
                const pad = (n: number) => String(n).padStart(2, '0');
                const getEpTracked = (ep: any) => {
                  if (isComic) {
                    const cleanId = String(ep.id || ep.external_id || '').replace('metron_issue_', '').replace('metron_', '').replace('cv_issue_', '').replace('cv_', '');
                    const extIdKey = String(ep.external_id || ep.id).startsWith('cv_') || String(ep.external_id || ep.id).startsWith('metron_') ? String(ep.external_id || ep.id) : `metron_issue_${cleanId}`;
                    return trackedEps.find((t: any) => {
                      const tCleanId = String(t.external_id || '').replace('metron_issue_', '').replace('metron_', '').replace('cv_issue_', '').replace('cv_', '');
                      return t.external_id === extIdKey || tCleanId === cleanId || (ep.issue_number && t.title && (t.title.includes(`#${ep.issue_number}`) || t.episode_number == ep.issue_number));
                    });
                  }
                  const epIdStr = String(ep.id || '');
                  return trackedEps.find((t: any) => {
                    if (t.external_id === `tvm-ep-${ep.id}` || t.external_id === epIdStr || t.id === ep.id) return true;
                    const extIdClean = String(t.external_id || '').replace('tvm-ep-', '');
                    if (extIdClean && extIdClean === epIdStr) return true;
                    if (t.season_number != null && t.episode_number != null) {
                      return t.season_number === ep.season_number && t.episode_number === ep.episode_number;
                    }
                    if (t.title && t.title.includes(`S${pad(ep.season_number)}E${pad(ep.episode_number)}`)) return true;
                    if (t.title && t.title.includes(`E${pad(ep.episode_number)}`) && (t.section === `Season ${ep.season_number}` || t.title.includes(`S${ep.season_number}`))) return true;
                    return false;
                  });
                };

                // Extract future unwatched episodes / unread issues for Upcoming tab
                allEps.forEach(ep => {
                  let epTimestamp = 0;
                  if (ep.airstamp) {
                    epTimestamp = new Date(ep.airstamp).getTime();
                  } else if (ep.airdate || ep.air_date) {
                    const ad = ep.airdate || ep.air_date;
                    const at = ep.airtime || '00:00';
                    epTimestamp = new Date(`${ad}T${at}:00Z`).getTime();
                  }
                  const isFuture = epTimestamp > nowMs;
                  if (isFuture) {
                    let isConsumedOrReading = false;
                    if (isComic) {
                      const cleanId = String(ep.id || ep.external_id || '').replace('metron_issue_', '').replace('metron_', '').replace('cv_issue_', '').replace('cv_', '');
                      const extIdKey = String(ep.external_id || ep.id).startsWith('cv_') || String(ep.external_id || ep.id).startsWith('metron_') ? String(ep.external_id || ep.id) : `metron_issue_${cleanId}`;
                      const t = getEpTracked(ep);
                      const cachedState = getCachedSeries(`issue_state_${extIdKey}`) || getCachedSeries(`issue_state_cv_issue_${cleanId}`) || getCachedSeries(`issue_state_metron_issue_${cleanId}`) || getCachedSeries(`issue_state_${cleanId}`) || getCachedSeries(`issue_state_cv_issue_metron_issue_${cleanId}`);

                      const isRead = (t && t.is_completed) || (cachedState && cachedState.status === 'read');
                      const isReading = (t && (t.status === 'reading' || (t.pages_read && t.pages_read > 0))) || (cachedState && (cachedState.status === 'reading' || (cachedState.pages_read && cachedState.pages_read > 0)));

                      if (isRead || isReading) {
                        isConsumedOrReading = true;
                      }
                    } else {
                      const t = getEpTracked(ep);
                      if (t && t.is_completed) {
                        isConsumedOrReading = true;
                      }
                    }

                    if (!isConsumedOrReading) {
                      const issueOrEpNum = ep.issue_number ?? ep.episode_number;
                      allCollectedFutureEps.push({
                        id: isComic ? `issue-${ep.id || ep.external_id}-${issueOrEpNum}` : `ep-${ep.id || ep.external_id}-${ep.season_number}-${ep.episode_number}`,
                        title: item.title,
                        coverUrl: ep.still_path || ep.image_url || ep.image?.medium || ep.image?.original || item.image_url,
                        themeColor: `var(--color-${item.item_type})`,
                        themeTextColor: `var(--color-text-${item.item_type})`,
                        season_number: isComic ? 1 : ep.season_number,
                        episode_number: issueOrEpNum,
                        airdate: ep.air_date || ep.airdate,
                        airstamp: ep.airstamp,
                        timestamp: epTimestamp,
                        name: isComic ? cleanComicIssueName(ep.name || ep.title || '', issueOrEpNum) : ep.name,
                        item_type: item.item_type,
                        parent_series: item,
                        rawEpisode: ep
                      });
                    }
                  }
                });
              }
            }

            setUpcomingEpisodes(allCollectedFutureEps);
            try {
              localStorage.setItem('pathd_upcoming_episodes_cache', JSON.stringify(allCollectedFutureEps));
              sessionStorage.setItem('pathd_upcoming_episodes_cache', JSON.stringify(allCollectedFutureEps));
            } catch (e) {}
          } finally {
            setIsSyncingEpisodes(false);
          }
        })();
      }

      // Throttled background re-check for completed series/animes (at most every 6h)
      // If a completed show now has future episodes, move it back to 'watching' ("Al día") and add to Próximos
      const completedRecheckCandidates = currentLib
        .filter((i: any) =>
          i.external_id &&
          i.tracking_list_id &&
          i.custom_badge !== 'from_guide' &&
          i.status === 'completed' &&
          (i.item_type === 'series' || i.item_type === 'anime')
        )
        .sort((a: any, b: any) => {
          const ta = new Date(a.updated_at || a.completed_at || 0).getTime();
          const tb = new Date(b.updated_at || b.completed_at || 0).getTime();
          return tb - ta;
        })
        .slice(0, 40);

      let shouldRunCompletedRecheck = false;
      if (completedRecheckCandidates.length > 0) {
        try {
          const lastTs = Number(localStorage.getItem('pathd_completed_recheck_ts') || '0');
          if (!Number.isFinite(lastTs) || Date.now() - lastTs > 6 * 60 * 60 * 1000) {
            shouldRunCompletedRecheck = true;
          }
        } catch {
          shouldRunCompletedRecheck = true;
        }
      }

      if (shouldRunCompletedRecheck) {
        (async () => {
          try {
            const ids = Array.from(new Set(completedRecheckCandidates.map((i: any) => String(i.external_id))));
            const res = await apiClient.post('/search/series/batch-episodes', { external_ids: ids });
            const batchMap = (res.data && typeof res.data === 'object') ? res.data : {};
            const newlyActiveIds = new Set<number>();
            const newlyUpcoming: any[] = [];
            const checkNowMs = Date.now();

            for (const item of completedRecheckCandidates) {
              const eps = Array.isArray(batchMap[String(item.external_id)]) ? batchMap[String(item.external_id)] : [];
              if (eps.length === 0) continue;

              const futureEps = eps.filter((ep: any) => {
                let ts = 0;
                if (ep.airstamp) {
                  ts = new Date(ep.airstamp).getTime();
                } else if (ep.airdate || ep.air_date) {
                  const ad = ep.airdate || ep.air_date;
                  const at = ep.airtime || '00:00';
                  ts = new Date(`${ad}T${at}:00Z`).getTime();
                }
                return ts > checkNowMs;
              });

              const airedEps = eps.filter((ep: any) => {
                if (Number(ep.season_number) === 0) return false;
                let ts = 0;
                if (ep.airstamp) {
                  ts = new Date(ep.airstamp).getTime();
                } else if (ep.airdate || ep.air_date) {
                  const ad = ep.airdate || ep.air_date;
                  const at = ep.airtime || '00:00';
                  ts = new Date(`${ad}T${at}:00Z`).getTime();
                }
                return ts > 0 && ts <= checkNowMs;
              });
              const hasNewAiredUnwatched = airedEps.length > Number(item.completed_episodes_count || 0);

              if (hasNewAiredUnwatched || futureEps.length > 0) {
                setCachedSeries(`${item.external_id}_all_episodes`, eps);
                try {
                  await apiClient.put(`/library/${item.id}`, { status: 'watching' });
                  setItemMarkedCaughtUp(item.id, !hasNewAiredUnwatched);
                  newlyActiveIds.add(item.id);
                  const updatedItem = { ...item, status: 'watching' };
                  updateCachedShelfItem(updatedItem);

                  futureEps.forEach((ep: any) => {
                    let ts = 0;
                    if (ep.airstamp) {
                      ts = new Date(ep.airstamp).getTime();
                    } else if (ep.airdate || ep.air_date) {
                      const ad = ep.airdate || ep.air_date;
                      const at = ep.airtime || '00:00';
                      ts = new Date(`${ad}T${at}:00Z`).getTime();
                    }
                    newlyUpcoming.push({
                      id: `ep-${ep.id || ep.external_id}-${ep.season_number}-${ep.episode_number}`,
                      title: item.title,
                      coverUrl: ep.still_path || ep.image_url || ep.image?.medium || ep.image?.original || item.image_url,
                      themeColor: `var(--color-${item.item_type})`,
                      themeTextColor: `var(--color-text-${item.item_type})`,
                      season_number: ep.season_number,
                      episode_number: ep.episode_number,
                      airdate: ep.air_date || ep.airdate,
                      airstamp: ep.airstamp,
                      timestamp: ts,
                      name: ep.name,
                      item_type: item.item_type,
                      parent_series: updatedItem,
                      rawEpisode: ep
                    });
                  });
                } catch {}
              }
            }

            if (newlyActiveIds.size > 0) {
              setLibraryItems(prev => {
                const next = prev.map(it => newlyActiveIds.has(it.id) ? { ...it, status: 'watching' } : it);
                try {
                  localStorage.setItem('pathd_lib_cache', JSON.stringify(next));
                  sessionStorage.setItem('pathd_lib_cache', JSON.stringify(next));
                } catch {}
                return next;
              });
              if (newlyUpcoming.length > 0) {
                setUpcomingEpisodes(prev => {
                  const existingIds = new Set(prev.map(x => x.id));
                  const merged = [...prev, ...newlyUpcoming.filter(x => !existingIds.has(x.id))];
                  try {
                    localStorage.setItem('pathd_upcoming_episodes_cache', JSON.stringify(merged));
                    sessionStorage.setItem('pathd_upcoming_episodes_cache', JSON.stringify(merged));
                  } catch {}
                  return merged;
                });
              }
            }

            try {
              localStorage.setItem('pathd_completed_recheck_ts', String(Date.now()));
            } catch {}
          } catch {}
        })();
      }

    } catch (err) {
      console.error("Failed to load dashboard", err);
    } finally {
      lastFetchRef.current = Date.now();
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    // If cached items exist, load silently in background without showing blocking spinner
    fetchDashboard(libraryItems.length > 0);

    const handleLibraryUpdate = (e?: any) => {
      if ((e as CustomEvent)?.detail?.skipHomeDashboardRefetch) {
        return;
      }
      const updatedItem = (e as CustomEvent)?.detail?.item;
      if (updatedItem) {
        setLibraryItems(prev => {
          const matchIdx = prev.findIndex(i => (updatedItem.id && i.id === updatedItem.id) || (updatedItem.external_id && i.external_id === updatedItem.external_id && i.item_type === updatedItem.item_type));
          if (matchIdx >= 0) {
            const hasUpdatedAtChanged = Boolean(updatedItem.updated_at && updatedItem.updated_at !== prev[matchIdx].updated_at);
            if (
              !hasUpdatedAtChanged &&
              prev[matchIdx].status === updatedItem.status && 
              prev[matchIdx].completed_at === updatedItem.completed_at &&
              prev[matchIdx].is_favorite === updatedItem.is_favorite
            ) {
              return prev;
            }
            const merged = { ...prev[matchIdx], ...updatedItem };
            if (hasUpdatedAtChanged) {
              return [merged, ...prev.filter((_, idx) => idx !== matchIdx)];
            }
            const next = [...prev];
            next[matchIdx] = merged;
            return next;
          }
          return [updatedItem, ...prev];
        });
        return; // Targeted update handled cleanly, do NOT reload entire dashboard!
      }
      fetchDashboard(true);
    };
    const handleLanguageUpdate = () => {
      fetchDashboard(false);
    };

    // Auto-sync when returning to the tab/window from another device
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        if (Date.now() - lastFetchRef.current > 20000) {
          // Re-fetch dashboard silently in background without wiping local cache prematurely
          fetchDashboard(true);
        }
      }
    };

    const handleUpcomingUpdate = (e: any) => {
      if (e?.detail?.upcoming) {
        setUpcomingEpisodes(e.detail.upcoming);
      }
    };

    window.addEventListener('upcoming-updated', handleUpcomingUpdate);
    window.addEventListener('library-updated', handleLibraryUpdate);
    window.addEventListener('language-updated', handleLanguageUpdate);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      window.removeEventListener('upcoming-updated', handleUpcomingUpdate);
      window.removeEventListener('library-updated', handleLibraryUpdate);
      window.removeEventListener('language-updated', handleLanguageUpdate);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, []);

  const handleStartConsuming = async (e: React.MouseEvent, item: any) => {
    e.stopPropagation();
    if (item.item_id || item.is_addition) {
      const nextQueue = Array.isArray(item.next_items) ? item.next_items : [];
      if (nextQueue.length > 0) {
        const [nextItem, ...restQueue] = nextQueue;
        setUpNextGuides(prev => {
          const idx = prev.findIndex(g => g.list_id === item.list_id);
          if (idx === -1) return prev;
          const g = prev[idx];
          const nextCompleted = (g.completed_count || 0) + 1;
          const effTotal = Math.max(0, (g.total_count || 0) - (g.skipped_count || 0));
          const nextPct = effTotal > 0 ? Math.min(100, Math.round((nextCompleted / effTotal) * 100)) : 0;
          const updated = {
            ...g,
            ...nextItem,
            list_title: g.list_title,
            accent_color: g.accent_color,
            completed_count: nextCompleted,
            skipped_count: g.skipped_count || 0,
            total_count: g.total_count || 0,
            progress_percentage: nextPct,
            next_items: restQueue
          };
          const rest = prev.filter((_, i) => i !== idx);
          return [updated, ...rest];
        });
      } else {
        setUpNextGuides(prev => prev.filter(g => g.item_id !== item.item_id));
      }
      const endpoint = item.is_addition
        ? `/additions/items/additions/${item.addition_item_id}/toggle`
        : `/lists/items/${item.item_id}/toggle`;
      enqueueGuideItemOp(item.list_id, endpoint, nextQueue.length <= 1);
      showUndoToast(
        language === 'es' ? 'Marcado en la guía' : 'Marked in guide',
        () => {
          enqueueGuideItemOp(item.list_id, endpoint, true);
          window.setTimeout(() => { window.dispatchEvent(new Event('library-updated')); }, 350);
        },
        language
      );
      return;
    }

    let targetStatus = 'watching';
    if (item.item_type === 'game') targetStatus = 'playing';
    else if (['book', 'comic', 'manga'].includes(item.item_type)) targetStatus = 'reading';
    else targetStatus = 'watching';

    const prevStatus = item.status;
    const updatedItem = { ...item, status: targetStatus };

    // 1. Optimistic update (0ms latency in UI)
    setLibraryItems(prev => prev.map(i => i.id === item.id ? { ...i, status: targetStatus } : i));
    updateCachedShelfItem(updatedItem);
    window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedItem } }));

    try {
      const reqPromise = updateLibraryStatusSafe(item.id, targetStatus);
      showUndoToast(
        language === 'es' ? 'Estado actualizado' : 'Status updated',
        async () => {
          try {
            const rollbackItem = { ...item, status: prevStatus };
            setLibraryItems(prev => prev.map(i => i.id === item.id ? { ...i, status: prevStatus } : i));
            updateCachedShelfItem(rollbackItem);
            await reqPromise.catch(() => {});
            await updateLibraryStatusSafe(item.id, prevStatus, { is_undo: true });
            window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: rollbackItem } }));
          } catch {}
        },
        language
      );
      await reqPromise;
    } catch (err) {
      dismissUndoToast();
      console.error(err);
      const rollbackItem = { ...item, status: prevStatus };
      setLibraryItems(prev => prev.map(i => i.id === item.id ? { ...i, status: prevStatus } : i));
      updateCachedShelfItem(rollbackItem);
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: rollbackItem } }));
    }
  };

  const moveGuideToFront = useCallback((listId: number) => {
    setUpNextGuides(prev => {
      const idx = prev.findIndex(g => g.list_id === listId);
      if (idx <= 0) return prev;
      const next = [...prev];
      const [target] = next.splice(idx, 1);
      next.unshift(target);
      return next;
    });
  }, []);

  const handleMarkCompleted = async (e: React.MouseEvent, item: any) => {
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLButtonElement)?.blur();
    } catch {}
    if (item.item_id || item.is_addition) {
      const nextQueue = Array.isArray(item.next_items) ? item.next_items : [];
      if (nextQueue.length > 0) {
        const [nextItem, ...restQueue] = nextQueue;
        setUpNextGuides(prev => {
          const idx = prev.findIndex(g => g.list_id === item.list_id);
          if (idx === -1) return prev;
          const g = prev[idx];
          const nextCompleted = (g.completed_count || 0) + 1;
          const effTotal = Math.max(0, (g.total_count || 0) - (g.skipped_count || 0));
          const nextPct = effTotal > 0 ? Math.min(100, Math.round((nextCompleted / effTotal) * 100)) : 0;
          const updated = {
            ...g,
            ...nextItem,
            list_title: g.list_title,
            accent_color: g.accent_color,
            completed_count: nextCompleted,
            skipped_count: g.skipped_count || 0,
            total_count: g.total_count || 0,
            progress_percentage: nextPct,
            next_items: restQueue
          };
          const rest = prev.filter((_, i) => i !== idx);
          return [updated, ...rest];
        });
      } else {
        setUpNextGuides(prev => prev.filter(g => g.item_id !== item.item_id));
      }
      const endpoint = item.is_addition
        ? `/additions/items/additions/${item.addition_item_id}/toggle`
        : `/lists/items/${item.item_id}/toggle`;
      enqueueGuideItemOp(item.list_id, endpoint, nextQueue.length <= 1);
      showUndoToast(
        language === 'es' ? 'Marcado en la guía' : 'Marked in guide',
        () => {
          enqueueGuideItemOp(item.list_id, endpoint, true);
          window.setTimeout(() => { window.dispatchEvent(new Event('library-updated')); }, 350);
        },
        language
      );
      return;
    }

    const compStatus = ['book', 'comic', 'manga'].includes(item.item_type) ? 'read' : 'completed';
    const prevStatus = item.status;
    const prevCompletedAt = item.completed_at;
    const updatedItem = { ...item, status: compStatus, completed_at: new Date().toISOString() };

    // 1. Optimistic update (0ms latency - immediately vanishes from "Continuar"!)
    setLibraryItems(prev => prev.map(i => i.id === item.id ? { ...i, status: compStatus, completed_at: updatedItem.completed_at } : i));
    updateCachedShelfItem(updatedItem);
    window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedItem } }));
    window.dispatchEvent(new Event('progress-updated'));

    try {
      const reqPromise = updateLibraryStatusSafe(item.id, compStatus);
      showUndoToast(
        language === 'es' ? 'Marcado como completado' : 'Marked as completed',
        async () => {
          const rollbackItem = { ...item, status: prevStatus, completed_at: prevCompletedAt };
          setLibraryItems(prev => prev.map(i => i.id === item.id ? { ...i, status: prevStatus, completed_at: prevCompletedAt } : i));
          updateCachedShelfItem(rollbackItem);
          window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: rollbackItem } }));
          try {
            await reqPromise.catch(() => {});
            await updateLibraryStatusSafe(item.id, prevStatus, { is_undo: true });
          } catch {}
        },
        language
      );
      await reqPromise;
    } catch (err) {
      dismissUndoToast();
      console.error(err);
      const rollbackItem = { ...item, status: prevStatus, completed_at: prevCompletedAt };
      setLibraryItems(prev => prev.map(i => i.id === item.id ? { ...i, status: prevStatus, completed_at: prevCompletedAt } : i));
      updateCachedShelfItem(rollbackItem);
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: rollbackItem } }));
    }
  };

  const handleSkipGuideItem = async (e: React.MouseEvent, item: any) => {
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLButtonElement)?.blur();
    } catch {}
    const nextQueue = Array.isArray(item.next_items) ? item.next_items : [];
    if (nextQueue.length > 0) {
      const [nextItem, ...restQueue] = nextQueue;
      setUpNextGuides(prev => {
        const idx = prev.findIndex(g => g.list_id === item.list_id);
        if (idx === -1) return prev;
        const g = prev[idx];
        const nextSkipped = (g.skipped_count || 0) + 1;
        const effTotal = Math.max(0, (g.total_count || 0) - nextSkipped);
        const nextPct = effTotal > 0 ? Math.min(100, Math.round(((g.completed_count || 0) / effTotal) * 100)) : 0;
        const updated = {
          ...g,
          ...nextItem,
          list_title: g.list_title,
          accent_color: g.accent_color,
          completed_count: g.completed_count || 0,
          skipped_count: nextSkipped,
          total_count: g.total_count || 0,
          progress_percentage: nextPct,
          next_items: restQueue
        };
        const rest = prev.filter((_, i) => i !== idx);
        return [updated, ...rest];
      });
    } else {
      setUpNextGuides(prev => prev.filter(g => g.item_id !== item.item_id));
    }
    const endpoint = item.is_addition
      ? `/additions/items/additions/${item.addition_item_id}/toggle-skip`
      : `/lists/items/${item.item_id}/toggle-skip`;
    enqueueGuideItemOp(item.list_id, endpoint, nextQueue.length <= 1);
    showUndoToast(
      language === 'es' ? 'Obra saltada en la guía' : 'Skipped in guide',
      () => {
        enqueueGuideItemOp(item.list_id, endpoint, true);
        window.setTimeout(() => { window.dispatchEvent(new Event('library-updated')); }, 350);
      },
      language
    );
  };

  const getGuideImportanceBadge = (rank?: number | null) => getGuideImportanceStyle(rank, language, isLight);

  if (loading) {
    return (
      <div style={{ minHeight: "60vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <PathdLoader message={language === 'es' ? 'Cargando inicio...' : 'Loading Home...'} />
      </div>
    );
  }

  const startOfTodayMs = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime();
  const nowMs = Date.now();

  // Auto-switch gameFilter if the current selection has 0 games in watching tab, but the other option has games
  const playingGamesCount = libraryItems.filter(i => i.item_type === "game" && i.status === "playing").length;
  const endlessGamesCount = libraryItems.filter(i => i.item_type === "game" && i.status === "endless").length;
  const effectiveGameFilter: "playing" | "endless" = (gameFilter === "endless" && endlessGamesCount === 0 && playingGamesCount > 0)
    ? "playing"
    : (gameFilter === "playing" && playingGamesCount === 0 && endlessGamesCount > 0)
    ? "endless"
    : gameFilter;

  const getItemsForTab = (targetTab: "watching" | "plan_to_watch" | "completed" | "dropped") => {
    const activeLib = libraryItems.filter(i => i.custom_badge !== 'from_guide' && i.item_type !== 'app');
    if (targetTab === "watching") {
      return activeLib.filter(i => {
      if (i.item_type === "custom") return false;
      if (i.item_type === "game") {
        if (effectiveGameFilter === "endless") {
          return i.status === "endless";
        }
        return i.status === "playing";
      }

      if (!["watching", "reading", "playing"].includes(i.status)) return false;

      // For series, anime, and tracked comics in 'watching' / 'reading', only show if there is at least one issue/episode waiting
      if (i.item_type === "series" || i.item_type === "anime" || (i.item_type === "comic" && i.tracking_list_id)) {
        const isComic = i.item_type === "comic";
        const cacheKeyAll = `${i.external_id}_all_episodes`;
        const allEps = getCachedSeries(cacheKeyAll);
        if (allEps && Array.isArray(allEps) && allEps.length > 0) {
          // Track latest confirmed aired episode position so dateless TBA episodes are excluded
          let lastConfirmedAiredKey: [number, number] | null = null;
          if (!isComic) {
            for (const ep of allEps) {
              const isExtraOrSpecial =
                ep.is_extra ||
                ep.ep_type === 'insignificant_special' ||
                ep.is_significant_special ||
                ep.ep_type === 'significant_special' ||
                ep.season_number === 0 ||
                ep.episode_number == null;
              if (isExtraOrSpecial) continue;
              let epAired = false;
              if (ep.airstamp) epAired = new Date(ep.airstamp).getTime() <= nowMs;
              else if (ep.airdate || ep.air_date) {
                const ad = ep.airdate || ep.air_date;
                const at = ep.airtime || '00:00';
                epAired = new Date(`${ad}T${at}:00Z`).getTime() <= nowMs;
              }
              if (epAired) {
                const sNum = Number(ep.season_number || 0);
                const eNum = Number(ep.episode_number || 0);
                if (!lastConfirmedAiredKey || sNum > lastConfirmedAiredKey[0] || (sNum === lastConfirmedAiredKey[0] && eNum > lastConfirmedAiredKey[1])) {
                  lastConfirmedAiredKey = [sNum, eNum];
                }
              }
            }
          }

          const isAiredCheck = (ep: any) => {
            if (isComic) return true;
            const isExtraOrSpecial =
              ep.is_extra ||
              ep.ep_type === 'insignificant_special' ||
              ep.is_significant_special ||
              ep.ep_type === 'significant_special' ||
              ep.season_number === 0 ||
              ep.episode_number == null;
            if (isExtraOrSpecial) return false;
            if (ep.airstamp) return new Date(ep.airstamp).getTime() <= nowMs;
            if (ep.airdate || ep.air_date) {
              const ad = ep.airdate || ep.air_date;
              const at = ep.airtime || '00:00';
              return new Date(`${ad}T${at}:00Z`).getTime() <= nowMs;
            }
            if (!lastConfirmedAiredKey) return false;
            const sNum = Number(ep.season_number || 0);
            const eNum = Number(ep.episode_number || 0);
            return sNum < lastConfirmedAiredKey[0] || (sNum === lastConfirmedAiredKey[0] && eNum < lastConfirmedAiredKey[1]);
          };

          const airedEps = allEps.filter(isAiredCheck);
          if (airedEps.length === 0) return false;

          if (i.tracking_list_id) {
            // Check if tracked list items are cached using O(1) Maps instead of O(E*T) .find()
            const pad = (n: number) => String(n).padStart(2, '0');
            const cachedList = getCachedSeries(`list_${i.tracking_list_id}`);
            if (cachedList && Array.isArray(cachedList)) {
              const byExtId = new Map<string, any>();
              const byRawId = new Map<string, any>();
              const bySeKey = new Map<string, any>();
              for (const t of cachedList) {
                if (t.external_id) {
                  const extStr = String(t.external_id);
                  byExtId.set(extStr, t);
                  if (isComic) {
                    byExtId.set(extStr.replace('cv_issue_', '').replace('metron_issue_', ''), t);
                  }
                }
                if (t.id != null) byRawId.set(String(t.id), t);
                if (!isComic && t.season_number != null && t.episode_number != null) {
                  bySeKey.set(`${t.season_number}:${t.episode_number}`, t);
                } else if (!isComic && t.title) {
                  const m = String(t.title).match(/[ST](\d{1,3})\s*[|\-·]?\s*E(\d{1,4})/i);
                  if (m) bySeKey.set(`${parseInt(m[1], 10)}:${parseInt(m[2], 10)}`, t);
                }
                if (!isComic && t.external_id) {
                  const mExt = String(t.external_id).match(/_s(\d+)_ep_(\d+)$/i);
                  if (mExt) bySeKey.set(`${parseInt(mExt[1], 10)}:${parseInt(mExt[2], 10)}`, t);
                }
              }

              const getEpTracked = (ep: any) => {
                if (isComic) {
                  const cleanId = String(ep.id).replace('cv_issue_', '').replace('metron_issue_', '');
                  const direct = byExtId.get(`cv_issue_${cleanId}`) || byExtId.get(`metron_issue_${cleanId}`) || byExtId.get(cleanId);
                  if (direct) return direct;
                  if (ep.issue_number) {
                    return cachedList.find((t: any) => t.title && (t.title.includes(`#${ep.issue_number}`) || t.episode_number == ep.issue_number));
                  }
                  return undefined;
                }
                return (
                  byExtId.get(`tvm-ep-${ep.id}`) ||
                  byExtId.get(String(ep.id)) ||
                  (ep.external_id ? byExtId.get(String(ep.external_id)) : undefined) ||
                  byRawId.get(String(ep.id)) ||
                  (ep.season_number != null && ep.episode_number != null ? bySeKey.get(`${ep.season_number}:${ep.episode_number}`) : undefined) ||
                  (ep.episode_number != null ? bySeKey.get(`${Number(ep.season_number)}:${Number(ep.episode_number)}`) : undefined)
                );
              };
              const airedCounts = airedEps.map(ep => {
                const t = getEpTracked(ep);
                const listCount = (t?.consumption_count !== undefined) ? t.consumption_count : (t?.is_completed ? 1 : 0);
                if (listCount > 0) return listCount;
                return isEpCompletedGlobally(ep, isComic) ? 1 : 0;
              });
              const minAired = Math.min(...airedCounts);
              const maxAired = Math.max(...airedCounts);
              // If all aired are completed at the exact same count (> 0), then it's fully caught up with no pending items
              if (minAired === maxAired && minAired > 0) {
                return false;
              }
            } else if (isItemMarkedCaughtUp(i.id)) {
              return false;
            }
          }
        } else if (isItemMarkedCaughtUp(i.id)) {
          return false;
        }
      }

      return true;
    });
  } else if (targetTab === "plan_to_watch") {
    return activeLib.filter(i => {
      if (!["plan_to_watch", "plan_to_play", "plan_to_read"].includes(i.status)) return false;
      if (i.item_type === "custom") return false;
      if (i.badge === "dlc" || i.custom_badge === "dlc" || i.badge === "expansion" || i.custom_badge === "expansion") return false;
      
      const isEpisodicComic = i.item_type === 'comic' && (!!i.tracking_list_id || String(i.external_id || '').startsWith('cv_vol_') || String(i.external_id || '').startsWith('metron_series_'));

      // 1. Standalone items (movies, games, books, standalone comics, manga)
      if (i.item_type !== 'series' && i.item_type !== 'anime' && !isEpisodicComic) {
        // If it has no release date at all (unreleased/announced without date like Half-Life 3), do not show in No comenzado
        if (!i.release_date) return false;

        const parts = i.release_date.split('-');
        let rTime = 0;
        if (parts.length === 3) {
          rTime = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2])).getTime();
        } else {
          rTime = new Date(i.release_date).getTime();
        }
        // If future release date, belongs only in Upcoming, not No comenzado
        if (rTime >= startOfTodayMs && rTime > nowMs) return false;
      }

      // 2. Series / anime / comic volumes that haven't aired/released any episode/issue yet belong only in Upcoming
      if (i.item_type === 'series' || i.item_type === 'anime' || isEpisodicComic) {
        const cleanVolId = String(i.external_id || '').replace('metron_series_', '').replace('metron_issue_', '').replace('metron_', '').replace('cv_vol_', '').replace('cv_issue_', '').replace('cv_', '');
        const cacheKeyAll = isEpisodicComic ? `${cleanVolId}_all_episodes` : `${i.external_id}_all_episodes`;
        const allEps = getCachedSeries(cacheKeyAll) || (isEpisodicComic ? getCachedSeries(`metron_series_${cleanVolId}_all_episodes`) : null) || (isEpisodicComic ? getCachedSeries(`cv_vol_${cleanVolId}_all_episodes`) : null) || (isEpisodicComic ? getCachedSeries(`${i.external_id}_all_episodes`) : null);

        const cachedMeta = getCachedSeriesMetadata(i.external_id);
        if (cachedMeta?.status === 'In Development' || cachedMeta?.status === 'Upcoming' || i.custom_badge === 'upcoming' || cachedMeta?.badge === 'upcoming') {
          return false;
        }

        const firstAir = cachedMeta?.first_air_date || cachedMeta?.premiered || i.release_date;
        let isFutureFirstAir = false;
        if (firstAir) {
          const parts = String(firstAir).split('-');
          let rTime = 0;
          if (parts.length === 3) {
            rTime = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2])).getTime();
          } else if (parts.length === 1 && parts[0].length === 4) {
            const yearNum = parseInt(parts[0]);
            if (yearNum > new Date().getFullYear()) isFutureFirstAir = true;
          } else {
            rTime = new Date(firstAir).getTime();
          }
          if (rTime && rTime >= startOfTodayMs && rTime > nowMs) {
            isFutureFirstAir = true;
          }
        }

        if (isFutureFirstAir) {
          return false;
        }

        if (allEps && Array.isArray(allEps) && allEps.length > 0) {
          const hasAnyAired = allEps.some((ep: any) => {
            if (isEpisodicComic) {
              if (ep.air_date || ep.airdate) {
                const ad = ep.air_date || ep.airdate;
                return new Date(ad).getTime() <= nowMs;
              }
              return true;
            }
            const isExtra = ep.is_extra || ep.ep_type === 'insignificant_special' || (ep.season_number === 0 && !ep.is_significant_special && ep.ep_type !== 'significant_special');
            if (isExtra) return false;

            if (ep.airstamp) return new Date(ep.airstamp).getTime() <= nowMs;
            if (ep.airdate || ep.air_date) {
              const ad = ep.airdate || ep.air_date;
              const at = ep.airtime || '00:00';
              return new Date(`${ad}T${at}:00Z`).getTime() <= nowMs;
            }
            return false;
          });
          // If no episode has aired yet, do not show in plan_to_watch
          if (!hasAnyAired) return false;
        }
      }

      return true;
    });
  } else if (targetTab === "completed") {
    return activeLib.filter(i => {
      // Exclude endless games from completed
      if (i.status === "endless") return false;
      if (!["completed", "read"].includes(i.status)) return false;
      if (i.item_type === "custom") return false;

      // Trust the persisted completed/read status; never silently mutate completed -> watching during render!
      return true;
    });
  } else if (targetTab === "dropped") {
    return activeLib.filter(i => i.status === "dropped" && i.item_type !== "custom");
  }
  return [];
};

  // Aggregate all upcoming items (calendar vs TBA)
  let upcomingAllItems: any[] = [];
  let tbaAllItems: any[] = [];
  // 1. Standalone library works (movies, games, manga, books, comics)
  libraryItems.forEach(item => {
      if (item.item_type !== 'series' && item.item_type !== 'anime' && !(item.item_type === 'comic' && item.tracking_list_id)) {
        // Resolve release_date from item or cached metadata
        const descCacheKey = `desc_${item.item_type}_${item.external_id}`;
        const cachedDesc = getCachedSeries(descCacheKey);
        const effectiveDate = item.release_date || cachedDesc?.release_date || (item as any).year || null;

        if (effectiveDate) {
          const parts = String(effectiveDate).split('-');
          let releaseTime = 0;
          if (parts.length === 3) {
            releaseTime = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2])).getTime();
          } else if (parts.length === 1 && parts[0].length === 4) {
            releaseTime = new Date(parseInt(parts[0]), 11, 31).getTime();
          } else {
            releaseTime = new Date(effectiveDate).getTime();
          }

          // Only include in Upcoming Calendar if it releases in the future / today
          if (!isNaN(releaseTime) && releaseTime >= startOfTodayMs) {
            upcomingAllItems.push({
              id: `lib-${item.id}`,
              title: item.title,
              coverUrl: item.image_url,
              themeColor: `var(--color-${item.item_type})`,
              themeTextColor: `var(--color-text-${item.item_type})`,
              timestamp: releaseTime,
              release_date: effectiveDate,
              item_type: item.item_type,
              rawItem: item
            });
          }
        } else {
          // Check if item has explicit metadata indicating it is upcoming/announced (TBA)
          const isExplicitTba = item.custom_badge === 'upcoming' || 
                                (item as any).status_meta === 'Upcoming' ||
                                (cachedDesc && (cachedDesc.status === 'In Production' || cachedDesc.status === 'Upcoming' || cachedDesc.status === 'Planned' || cachedDesc.badge === 'upcoming'));
          
          if (isExplicitTba && item.status !== 'completed' && item.status !== 'read') {
            tbaAllItems.push({
              id: `lib-${item.id}`,
              title: item.title,
              coverUrl: item.image_url,
              themeColor: `var(--color-${item.item_type})`,
              themeTextColor: `var(--color-text-${item.item_type})`,
              timestamp: 0,
              item_type: item.item_type,
              rawItem: item
            });
          }
        }
      }
    });

    // 2. Future episodes from series/anime (or releasing today)
    upcomingEpisodes.forEach(ep => {
      if ((ep.timestamp || 0) >= startOfTodayMs) {
        upcomingAllItems.push(ep);
      }
    });

    // Sort chronologically ascending (closest release first)
    upcomingAllItems.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    // Sort TBA alphabetically
    tbaAllItems.sort((a, b) => (a.title || '').localeCompare(b.title || ''));

  // Filter upcoming and TBA lists by selected category if not 'all'
  const filteredUpcomingAllItems = homeCategoryFilter === 'all'
    ? upcomingAllItems
    : upcomingAllItems.filter(u => u.item_type === homeCategoryFilter);

  const filteredTbaAllItems = homeCategoryFilter === 'all'
    ? tbaAllItems
    : tbaAllItems.filter(u => u.item_type === homeCategoryFilter);

  const getTypeCat = (type: string, plural: boolean = false) => {
    return getCategoryLabel(type, language === 'es', plural);
  };

  const formatUpcomingDate = (dateStr: string | null | undefined, airstamp?: string) => {
    if (airstamp) {
      const d = new Date(airstamp);
      return d.toLocaleDateString(language === 'es' ? 'es-AR' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-');
    if (y && m && d) {
      const dateObj = new Date(parseInt(y), parseInt(m) - 1, parseInt(d));
      return dateObj.toLocaleDateString(language === 'es' ? 'es-AR' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    return dateStr;
  };

  const renderEmptyStateCard = (
    icon: React.ReactNode,
    title: string,
    description: string,
    cta?: { label: string; icon?: React.ReactNode; onClick: () => void }
  ) => (
    <div
      style={{
        textAlign: "center",
        color: "var(--text-secondary)",
        padding: "2.75rem 1.5rem",
        background: "var(--bg-secondary)",
        border: "1px solid var(--border-color)",
        borderRadius: "14px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "0.75rem",
        marginTop: "0.5rem",
      }}
    >
      {icon}
      <div style={{ fontSize: "1.05rem", fontWeight: 600, color: "var(--text-primary)" }}>
        {title}
      </div>
      <p style={{ margin: 0, maxWidth: "440px", fontSize: "0.9rem", lineHeight: 1.5 }}>
        {description}
      </p>
      {cta && (
        <button
          type="button"
          className="btn-primary"
          onClick={cta.onClick}
          style={{
            marginTop: "0.35rem",
            padding: "0.6rem 1.35rem",
            borderRadius: "10px",
            display: "inline-flex",
            alignItems: "center",
            gap: "0.45rem",
            fontWeight: 600,
          }}
        >
          {cta.icon}
          <span>{cta.label}</span>
        </button>
      )}
    </div>
  );

  const renderUpcomingSection = (subMode?: "calendar" | "tba") => {
    const activeSubMode = subMode || upcomingFilter;
    return (
      <div className="upcoming-section-content" style={{ display: "flex", flexDirection: "column", gap: "1rem", width: "100%" }}>
        {/* View content */}
        <div style={{ width: "100%" }}>
          {activeSubMode === "calendar" ? (
            filteredUpcomingAllItems.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
                {(() => {
                  const currentYear = new Date().getFullYear();
                  const groups: { [key: string]: { label: string; items: any[] } } = {};

                  filteredUpcomingAllItems.forEach(uItem => {
                    let dateObj: Date | null = null;
                    if (uItem.airstamp) {
                      dateObj = new Date(uItem.airstamp);
                    } else if (uItem.airdate) {
                      const parts = uItem.airdate.split('-');
                      if (parts.length === 3) dateObj = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
                    } else if (uItem.release_date) {
                      const parts = uItem.release_date.split('-');
                      if (parts.length === 3) dateObj = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
                      else if (parts.length === 1) dateObj = new Date(parseInt(parts[0]), 0, 1);
                    } else if (uItem.timestamp) {
                      dateObj = new Date(uItem.timestamp);
                    }

                    let groupKey = 'unknown';
                    let groupLabel = language === 'es' ? 'Próximamente' : 'Coming Soon';

                    if (dateObj && !isNaN(dateObj.getTime())) {
                      const itemYear = dateObj.getFullYear();
                      const monthNum = String(dateObj.getMonth() + 1).padStart(2, '0');
                      groupKey = `${itemYear}-${monthNum}`;

                      const monthName = dateObj.toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', { month: 'long' });
                      const capitalizedMonth = monthName.charAt(0).toUpperCase() + monthName.slice(1);
                      groupLabel = (itemYear === currentYear) ? capitalizedMonth : `${capitalizedMonth} ${itemYear}`;
                    }

                    if (!groups[groupKey]) {
                      groups[groupKey] = { label: groupLabel, items: [] };
                    }
                    groups[groupKey].items.push(uItem);
                  });

                  const sortedKeys = Object.keys(groups).sort((a, b) => {
                    if (a === 'unknown') return 1;
                    if (b === 'unknown') return -1;
                    return a.localeCompare(b);
                  });

                  return sortedKeys.map(key => {
                    const group = groups[key];
                    return (
                      <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                        <div style={{
                          fontSize: '1rem',
                          fontWeight: 700,
                          color: 'var(--text-primary)',
                          borderBottom: '1px solid var(--border-color)',
                          paddingBottom: '0.35rem',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem'
                        }}>
                          <span>{group.label}</span>
                          <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                            ({group.items.length})
                          </span>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                          {group.items.map(uItem => {
                            const isEpisodeItem = uItem.season_number != null && uItem.episode_number != null;
                            const epLabel = isEpisodeItem
                              ? (uItem.item_type === 'comic'
                                  ? `#${uItem.episode_number}`
                                  : (language === 'es' ? `T${uItem.season_number} E${uItem.episode_number}` : `S${uItem.season_number} E${uItem.episode_number}`))
                              : '';
                            const formattedDate = formatUpcomingDate(uItem.airdate || uItem.release_date, uItem.airstamp);
                            const catLabel = getTypeCat(uItem.item_type);

                            return (
                              <div
                                key={uItem.id}
                                onClick={() => {
                                  if (uItem.rawItem) {
                                    handleOpenItem(uItem.rawItem);
                                  } else if (uItem.item_type === 'comic' && uItem.rawEpisode) {
                                    const ep = uItem.rawEpisode;
                                    const parent = uItem.parent_series;
                                    const issueNum = uItem.episode_number;
                                    handleOpenItem({
                                      id: ep.id,
                                      rawEpisodeId: ep.id,
                                      list_id: parent?.tracking_list_id,
                                      tracking_list_id: parent?.tracking_list_id,
                                      item_type: 'comic',
                                      title: `${parent?.title || uItem.title} #${issueNum}`,
                                      episode_name: ep.name || `#${issueNum}`,
                                      issue_number: issueNum,
                                      season_number: 1,
                                      episode_number: issueNum,
                                      external_id: String(ep.id).startsWith('cv_') || String(ep.id).startsWith('metron_') ? ep.id : `metron_issue_${ep.id}`,
                                      image_url: uItem.coverUrl,
                                      custom_notes: JSON.stringify({ description: ep.overview || '', release_date: uItem.airdate || null }),
                                      release_date: uItem.airdate || null,
                                      parent_series: parent
                                    });
                                  } else if (uItem.rawEpisode && uItem.parent_series) {
                                    const ep = uItem.rawEpisode;
                                    const parent = uItem.parent_series;
                                    const isSpecial = ep.is_significant_special || ep.ep_type === 'significant_special' || (ep.episode_number == null && !ep.is_extra && (ep.season_number || 0) > 0);
                                    const padTwo = (n: any) => String(n || 0).padStart(2, '0');
                                    handleOpenItem({
                                      id: ep.id,
                                      rawEpisodeId: ep.id,
                                      list_id: parent.tracking_list_id,
                                      tracking_list_id: parent.tracking_list_id,
                                      item_type: 'episode',
                                      title: isSpecial
                                        ? `${parent.title} - ${language === 'es' ? 'Especial' : 'Special'} - ${ep.name || 'Untitled'}`
                                        : `${parent.title} - S${padTwo(ep.season_number)}E${padTwo(ep.episode_number)} - ${ep.name || 'Untitled'}`,
                                      episode_name: isSpecial ? (ep.name || (language === 'es' ? 'Especial' : 'Special')) : (ep.name || `Episode ${ep.episode_number}`),
                                      season_number: ep.season_number,
                                      episode_number: ep.episode_number,
                                      is_significant_special: isSpecial,
                                      external_id: `tvm-ep-${ep.id}`,
                                      image_url: ep.image_url || ep.still_path || ep.image?.original || ep.image?.medium || parent.image_url,
                                      custom_notes: JSON.stringify({ description: ep.overview || '', release_date: ep.air_date || ep.airdate || null }),
                                      release_date: ep.air_date || ep.airdate || null,
                                      parent_series: parent
                                    });
                                  } else if (uItem.external_id && uItem.item_type) {
                                    handleOpenItem({
                                      id: uItem.id,
                                      external_id: uItem.external_id,
                                      item_type: uItem.item_type,
                                      title: uItem.title,
                                      image_url: uItem.coverUrl
                                    });
                                  }
                                }}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '1rem',
                                  padding: '0.6rem 0.85rem',
                                  background: 'var(--bg-secondary)',
                                  border: '1px solid var(--border-color)',
                                  borderRadius: '8px',
                                  cursor: 'pointer',
                                  transition: 'all 0.2s ease'
                                }}
                              >
                                <img
                                  src={uItem.coverUrl}
                                  alt={uItem.title}
                                  style={{
                                    width: '42px',
                                    height: '60px',
                                    objectFit: 'cover',
                                    borderRadius: '4px',
                                    flexShrink: 0,
                                    background: 'var(--bg-tertiary)'
                                  }}
                                  onError={(e) => {
                                    (e.target as HTMLElement).style.display = 'none';
                                  }}
                                />

                                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                                  <span style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {uItem.title}
                                  </span>
                                  {isEpisodeItem && (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                                      <span style={{
                                        fontSize: '0.75rem',
                                        fontWeight: 700,
                                        color: uItem.themeTextColor || '#ffffff',
                                        background: uItem.themeColor || 'var(--accent-primary)',
                                        padding: '0.1rem 0.4rem',
                                        borderRadius: '4px',
                                        flexShrink: 0
                                      }}>
                                        {epLabel}
                                      </span>
                                      {(() => {
                                        const displaySubName = uItem.item_type === 'comic'
                                          ? cleanComicIssueName(uItem.name, uItem.episode_number, uItem.title)
                                          : uItem.name;
                                        if (!displaySubName) return null;
                                        return (
                                          <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontStyle: 'italic', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                                            {displaySubName}
                                          </span>
                                        );
                                      })()}
                                    </div>
                                  )}

                                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: '0.35rem', rowGap: '0.05rem' }}>
                                    <span style={{ whiteSpace: 'nowrap' }}>{language === 'es' ? 'Estreno:' : 'Airs:'}</span>
                                    <span style={{ fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>{formattedDate}</span>
                                  </div>
                                </div>

                                <div style={{
                                  padding: '0.25rem 0.6rem',
                                  borderRadius: '12px',
                                  fontSize: '0.7rem',
                                  fontWeight: 600,
                                  background: uItem.themeColor ? `color-mix(in srgb, ${uItem.themeColor} 18%, transparent)` : 'var(--bg-tertiary)',
                                  color: uItem.themeColor || 'var(--text-secondary)',
                                  border: `1px solid ${uItem.themeColor ? `color-mix(in srgb, ${uItem.themeColor} 40%, transparent)` : 'var(--border-color)'}`,
                                  whiteSpace: 'nowrap',
                                  flexShrink: 0,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.3rem'
                                }}>
                                  {getCategoryIcon(uItem.item_type, { size: 12, color: uItem.themeColor || 'var(--text-secondary)' })}
                                  <span>{catLabel}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  });
                })()}
                {isSyncingEpisodes && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)', fontSize: '0.85rem', padding: '0.5rem 0' }}>
                    <div style={{
                      width: '12px',
                      height: '12px',
                      border: '2px solid var(--border-color)',
                      borderTopColor: 'var(--accent-primary, #6366f1)',
                      borderRadius: '50%',
                      animation: 'spin 0.8s linear infinite'
                    }} />
                    <span>{language === 'es' ? 'Sincronizando calendario de series...' : 'Syncing series calendar...'}</span>
                  </div>
                )}
              </div>
            ) : isSyncingEpisodes ? (
              <div style={{ color: "var(--text-secondary)", padding: "1rem 0", display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{
                  width: '14px',
                  height: '14px',
                  border: '2px solid var(--border-color)',
                  borderTopColor: 'var(--accent-primary, #6366f1)',
                  borderRadius: '50%',
                  animation: 'spin 0.8s linear infinite'
                }} />
                <span>{language === 'es' ? 'Cargando próximos episodios...' : 'Loading upcoming episodes...'}</span>
              </div>
            ) : (
              renderEmptyStateCard(
                <Calendar size={36} style={{ opacity: 0.55, color: "var(--accent-primary)" }} />,
                language === 'es' ? 'No hay estrenos próximos en tu calendario' : 'No upcoming releases in your calendar',
                language === 'es'
                  ? 'Agrega series, anime, películas, juegos o lanzamientos pendientes y sus próximos estrenos y episodios aparecerán aquí automáticamente.'
                  : 'Add series, anime, movies, games, or upcoming releases and their future air dates and launches will appear here automatically.',
                {
                  label: language === 'es' ? 'Explorar' : 'Explore',
                  icon: <Compass size={16} />,
                  onClick: () => navigate('/search')
                }
              )
            )
          ) : (
            filteredTbaAllItems.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {filteredTbaAllItems.map(uItem => {
                  const catLabel = getTypeCat(uItem.item_type);
                  return (
                    <div
                      key={uItem.id}
                      onClick={() => {
                        if (uItem.rawItem) handleOpenItem(uItem.rawItem);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '1rem',
                        padding: '0.6rem 0.85rem',
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      <img
                        src={uItem.coverUrl}
                        alt={uItem.title}
                        style={{
                          width: '42px',
                          height: '60px',
                          objectFit: 'cover',
                          borderRadius: '4px',
                          flexShrink: 0,
                          background: 'var(--bg-tertiary)'
                        }}
                        onError={(e) => {
                          (e.target as HTMLElement).style.display = 'none';
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                        <span style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {uItem.title}
                        </span>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          {language === 'es' ? 'Fecha por confirmar (TBA)' : 'Release date to be announced (TBA)'}
                        </div>
                      </div>
                      <div style={{
                        padding: '0.25rem 0.6rem',
                        borderRadius: '12px',
                        fontSize: '0.7rem',
                        fontWeight: 600,
                        background: uItem.themeColor ? `color-mix(in srgb, ${uItem.themeColor} 18%, transparent)` : 'var(--bg-tertiary)',
                        color: uItem.themeColor || 'var(--text-secondary)',
                        border: `1px solid ${uItem.themeColor ? `color-mix(in srgb, ${uItem.themeColor} 40%, transparent)` : 'var(--border-color)'}`,
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem'
                      }}>
                        {getCategoryIcon(uItem.item_type, { size: 12, color: uItem.themeColor || 'var(--text-secondary)' })}
                        <span>{catLabel}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              renderEmptyStateCard(
                <Calendar size={36} style={{ opacity: 0.5, color: "var(--text-secondary)" }} />,
                language === 'es' ? 'No hay obras con fecha por confirmar' : 'No works with TBA release dates',
                language === 'es'
                  ? 'Las obras anunciadas que agregues a tu biblioteca y aún no tengan fecha exacta de estreno se mostrarán aquí.'
                  : 'Announced works you add to your library without a confirmed release date yet will show up here.'
              )
            )
          )}
        </div>
      </div>
    );
  };

  const renderGuidesSection = () => {
    return (
      <div className="upcoming-section-content" style={{ display: "flex", flexDirection: "column", gap: "1rem", width: "100%" }}>
        {upNextGuides.length > 0 ? (
          <>
            {/* Mobile Vertical Stack for Guides */}
            <div className="mobile-vertical-stack mobile-guides-stack home-mobile-only">
              {upNextGuides.map(g => (
                <HomeGuideCard
                  key={g.list_id}
                  g={g}
                  isLight={isLight}
                  language={language}
                  currentUser={currentUser}
                  importanceBadge={getGuideImportanceBadge(g.importance_rank)}
                  revealedGuides={revealedGuides}
                  onRevealGuide={(key) => setRevealedGuides(prev => ({ ...prev, [key]: true }))}
                  onCompleteGuideItem={handleMarkCompleted}
                  onSkipGuideItem={handleSkipGuideItem}
                  onMoveGuideToFront={moveGuideToFront}
                  onOpenItem={handleOpenItem}
                  onOpenGuide={(listId) => navigate(`/guide/${listId}`)}
                />
              ))}
            </div>

            {/* Desktop Multi-Row Grid for Guides (no collapsible header, wraps into as many rows as needed) */}
            <div
              className="home-desktop-only"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '1rem',
                width: '100%',
                alignItems: 'stretch',
              }}
            >
              {upNextGuides.map(g => (
                <HomeGuideCard
                  key={g.list_id}
                  g={g}
                  isLight={isLight}
                  language={language}
                  currentUser={currentUser}
                  importanceBadge={getGuideImportanceBadge(g.importance_rank)}
                  revealedGuides={revealedGuides}
                  onRevealGuide={(key) => setRevealedGuides(prev => ({ ...prev, [key]: true }))}
                  onCompleteGuideItem={handleMarkCompleted}
                  onSkipGuideItem={handleSkipGuideItem}
                  onMoveGuideToFront={moveGuideToFront}
                  onOpenItem={handleOpenItem}
                  onOpenGuide={(listId) => navigate(`/guide/${listId}`)}
                />
              ))}
            </div>
          </>
        ) : (
          renderEmptyStateCard(
            <BookOpen size={36} style={{ opacity: 0.55, color: "var(--color-guide, #2DD4BF)" }} />,
            language === 'es' ? 'Todavía no sigues ninguna guía' : "You aren't following any guides yet",
            language === 'es'
              ? 'Sigue guías de la comunidad para llevar el orden de tus sagas, universos y listas paso a paso.'
              : 'Follow community guides to track your sagas, universes, and lists step by step.',
            {
              label: language === 'es' ? 'Explorar guías' : 'Explore guides',
              icon: <BookOpen size={16} />,
              onClick: () => navigate('/guides')
            }
          )
        )}

        {/* Activity Feed */}
        <AdBanner style={{ margin: "1rem auto 2rem auto" }} />

        <h3 className="mobile-guide-updates-title" style={{ fontSize: "1.2rem", marginBottom: "0.5rem", fontWeight: 600 }}>
          {language === 'es' ? 'Novedades en guías seguidas' : 'Updates in followed guides'}
        </h3>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {(() => {
            const formatEditChanges = (details?: string) => {
              if (!details || !details.startsWith('edited:')) return '';
              const parts = details.slice('edited:'.length).split(',').map(p => p.trim()).filter(Boolean);
              const labels = parts.map(p => {
                if (p === 'title') return language === 'es' ? 'título' : 'title';
                if (p === 'description') return language === 'es' ? 'descripción' : 'description';
                if (p === 'structure') return language === 'es' ? 'estructura/bloques' : 'structure/blocks';
                if (p === 'appearance') return language === 'es' ? 'diseño/portada' : 'appearance/cover';
                return p;
              });
              return labels.join(', ');
            };

            const describeSubUpdate = (sub: any, listTitle: string) => {
              const itemTitle = String(sub.item_title || listTitle || '').replace(/\s*-\s*(Temporada|Season)\s+(\d+)$/i, ` - ${language === 'es' ? 'Temporada' : 'Season'} $2`);
              if (sub.activity_type === 'item_added') {
                return { icon: '+', color: '#22c55e', text: language === 'es' ? `Agregó ${itemTitle}` : `Added ${itemTitle}`, hash: '' };
              }
              if (sub.activity_type === 'item_removed') {
                return { icon: '−', color: '#ef4444', text: language === 'es' ? `Eliminó ${itemTitle}` : `Removed ${itemTitle}`, hash: '' };
              }
              if (sub.activity_type === 'item_moved') {
                return { icon: '↕', color: 'var(--accent-primary)', text: language === 'es' ? `Movió ${itemTitle}` : `Moved ${itemTitle}`, hash: '' };
              }
              if (sub.activity_type === 'guide_created') {
                return { icon: '★', color: 'var(--accent-primary)', text: language === 'es' ? 'Creó la guía' : 'Created the guide', hash: '' };
              }
              if (sub.activity_type === 'guide_published') {
                return { icon: '★', color: 'var(--accent-primary)', text: language === 'es' ? 'Publicó la guía' : 'Published the guide', hash: '' };
              }
              if (sub.activity_type === 'block_edited') {
                let hash = '';
                let text = language === 'es' ? `Editó un bloque` : `Edited a block`;
                if (itemTitle && itemTitle.startsWith('type:')) {
                  const typeMatch = itemTitle.match(/type:([^|]*)(?:\|id:([^|]*))?\|title:(.*)/);
                  if (typeMatch) {
                    const elType = typeMatch[1];
                    if (typeMatch[2]) hash = `#${typeMatch[2]}`;
                    const elTitle = typeMatch[3];
                    const typeNameEs = elType === 'section' ? 'la sección' : elType === 'subblock' ? 'el segmento' : 'el bloque';
                    const typeNameEn = elType === 'section' ? 'section' : elType === 'subblock' ? 'subblock' : 'block';
                    text = elTitle
                      ? (language === 'es' ? `Editó ${typeNameEs} "${elTitle}"` : `Edited ${typeNameEn} "${elTitle}"`)
                      : (language === 'es' ? `Editó ${typeNameEs} sin título` : `Edited untitled ${typeNameEn}`);
                  }
                } else if (itemTitle && itemTitle !== listTitle && itemTitle !== 'un bloque') {
                  text = language === 'es' ? `Editó el bloque "${itemTitle}"` : `Edited block "${itemTitle}"`;
                }
                return { icon: '✎', color: 'var(--accent-primary)', text, hash };
              }
              const editDetail = formatEditChanges(sub.details);
              return {
                icon: '✎',
                color: 'var(--text-secondary)',
                text: editDetail
                  ? (language === 'es' ? `Actualizó ${editDetail}` : `Updated ${editDetail}`)
                  : (language === 'es' ? 'Actualizó la guía' : 'Updated the guide'),
                hash: ''
              };
            };

            // Normalize both grouped payloads (new backend) and legacy flat payloads (stale cache)
            const groupedUpdates: any[] = [];
            if (Array.isArray(guideUpdates)) {
              const legacyGroupMap = new Map<string, any>();
              for (const u of guideUpdates) {
                if (!u) continue;
                if (Array.isArray(u.updates)) {
                  groupedUpdates.push(u);
                } else {
                  const dayKey = u.created_at ? String(u.created_at).slice(0, 10) : 'unknown';
                  const gKey = `legacy_${u.user_id || u.username}_${u.list_id}_${dayKey}`;
                  if (!legacyGroupMap.has(gKey)) {
                    const grp = {
                      id: gKey,
                      user_id: u.user_id,
                      username: u.username || u.creator_name || (language === 'es' ? 'Usuario' : 'User'),
                      photo_url: u.photo_url || u.creator_photo || null,
                      list_id: u.list_id,
                      list_title: u.list_title || u.guide_title || '',
                      created_at: u.created_at,
                      updates: [] as any[],
                    };
                    legacyGroupMap.set(gKey, grp);
                    groupedUpdates.push(grp);
                  }
                  const grp = legacyGroupMap.get(gKey);
                  if (u.activity_type === 'guide_edited' && grp.updates.some((x: any) => x.activity_type === 'guide_edited')) {
                    continue;
                  }
                  grp.updates.push(u);
                }
              }
            }

            if (groupedUpdates.length === 0) {
              return (
                <div style={{ color: "var(--text-secondary)" }}>{language === 'es' ? 'No hay novedades recientes.' : 'No recent updates.'}</div>
              );
            }

            return groupedUpdates.map(group => {
              const groupId = String(group.id);
              const userName = group.username || group.creator_name || (language === 'es' ? 'Usuario' : 'User');
              const userInitial = (userName.charAt(0) || 'U').toUpperCase();
              const photoUrl = group.photo_url || group.creator_photo;
              const listTitle = group.list_title || group.guide_title || '';
              const subUpdates: any[] = Array.isArray(group.updates) ? group.updates : [];
              const isMulti = subUpdates.length > 1;
              const isExpanded = Boolean(expandedGuideUpdateIds[groupId]);

              const addedCnt = group.summary?.added ?? subUpdates.filter(s => s.activity_type === 'item_added').length;
              const removedCnt = group.summary?.removed ?? subUpdates.filter(s => s.activity_type === 'item_removed').length;
              const movedCnt = group.summary?.moved ?? subUpdates.filter(s => s.activity_type === 'item_moved').length;
              const blocksCnt = group.summary?.blocks_edited ?? subUpdates.filter(s => s.activity_type === 'block_edited').length;
              const editChanges: string[] = group.summary?.edit_changes || [];

              const summaryChips: { label: string; color: string }[] = [];
              if (addedCnt > 0) {
                summaryChips.push({
                  label: language === 'es'
                    ? `+${addedCnt} ${addedCnt === 1 ? 'obra agregada' : 'obras agregadas'}`
                    : `+${addedCnt} ${addedCnt === 1 ? 'item added' : 'items added'}`,
                  color: '#22c55e'
                });
              }
              if (removedCnt > 0) {
                summaryChips.push({
                  label: language === 'es'
                    ? `−${removedCnt} ${removedCnt === 1 ? 'eliminada' : 'eliminadas'}`
                    : `−${removedCnt} removed`,
                  color: '#ef4444'
                });
              }
              if (movedCnt > 0) {
                summaryChips.push({
                  label: language === 'es'
                    ? `${movedCnt} ${movedCnt === 1 ? 'movida' : 'movidas'}`
                    : `${movedCnt} moved`,
                  color: 'var(--accent-primary)'
                });
              }
              if (blocksCnt > 0) {
                summaryChips.push({
                  label: language === 'es'
                    ? `${blocksCnt} ${blocksCnt === 1 ? 'bloque editado' : 'bloques editados'}`
                    : `${blocksCnt} ${blocksCnt === 1 ? 'block edited' : 'blocks edited'}`,
                  color: 'var(--accent-primary)'
                });
              }
              if (editChanges.length > 0) {
                const changeText = formatEditChanges('edited:' + editChanges.join(','));
                if (changeText) {
                  const formatted = changeText
                    .replace(/estructura\/bloques/gi, 'Estructura y bloques')
                    .replace(/structure\/blocks/gi, 'Structure & blocks')
                    .replace(/diseño\/portada/gi, 'Diseño y portada')
                    .replace(/appearance\/cover/gi, 'Appearance & cover');
                  const capitalized = formatted.charAt(0).toUpperCase() + formatted.slice(1);
                  summaryChips.push({ label: capitalized, color: 'var(--text-secondary)' });
                }
              }

              // Single concise sentence for single-event groups
              let headerAction = language === 'es' ? 'actualizó la guía' : 'updated the guide';
              if (!isMulti && subUpdates.length === 1) {
                const only = subUpdates[0];
                const onlyTitle = String(only.item_title || listTitle || '').replace(/\s*-\s*(Temporada|Season)\s+(\d+)$/i, ` - ${language === 'es' ? 'Temporada' : 'Season'} $2`);
                if (only.activity_type === 'item_added') headerAction = language === 'es' ? `agregó ${onlyTitle} a` : `added ${onlyTitle} to`;
                else if (only.activity_type === 'item_removed') headerAction = language === 'es' ? `eliminó ${onlyTitle} de` : `removed ${onlyTitle} from`;
                else if (only.activity_type === 'item_moved') headerAction = language === 'es' ? `movió ${onlyTitle} en` : `moved ${onlyTitle} in`;
                else if (only.activity_type === 'guide_created') headerAction = language === 'es' ? 'creó la guía' : 'created the guide';
                else if (only.activity_type === 'guide_published') headerAction = language === 'es' ? 'publicó la guía' : 'published the guide';
                else if (only.activity_type === 'block_edited') {
                  const desc = describeSubUpdate(only, listTitle);
                  headerAction = `${desc.text.charAt(0).toLowerCase()}${desc.text.slice(1)} ${language === 'es' ? 'en' : 'in'}`;
                } else if (only.activity_type === 'guide_edited') {
                  const editDetail = formatEditChanges(only.details);
                  headerAction = editDetail
                    ? (language === 'es' ? `actualizó (${editDetail}) en` : `updated (${editDetail}) in`)
                    : (language === 'es' ? 'actualizó la guía' : 'updated the guide');
                }
              }

              const groupTheme = group.accent_color ? getProfileTheme(group.accent_color, isLight) : null;
              const guideHoverColor = groupTheme ? groupTheme.accent : 'var(--color-guide)';
              const userHoverColor = getProfileTheme(group.user_profile_color || 'default', isLight).accent;

              return (
                <div
                  key={groupId}
                  className="feed-update-card"
                  onClick={() => {
                    if (isMulti) {
                      setExpandedGuideUpdateIds(prev => ({ ...prev, [groupId]: !prev[groupId] }));
                    } else {
                      const only = subUpdates[0];
                      const hash = only ? describeSubUpdate(only, listTitle).hash : '';
                      navigate(`/guide/${group.list_id}${hash}`);
                    }
                  }}
                  style={{
                    background: "var(--bg-secondary)",
                    padding: "0.95rem 1rem",
                    borderRadius: "10px",
                    border: "1px solid var(--border-color)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.65rem",
                    cursor: "pointer",
                    transition: "border-color 0.2s ease, box-shadow 0.2s ease",
                    "--guide-hover-color": guideHoverColor,
                    "--user-hover-color": userHoverColor
                  } as React.CSSProperties}
                >
                  <div className="feed-update-header" style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
                    <div
                      onClick={(e) => { e.stopPropagation(); if (userName) navigate(`/user/${encodeURIComponent(userName)}`); }}
                      style={{ cursor: "pointer", flexShrink: 0 }}
                      className="feed-update-user-link feed-update-avatar"
                    >
                      {photoUrl ? (
                        <img src={photoUrl} alt={userName} style={{ width: 38, height: 38, borderRadius: "50%", objectFit: "cover" }} />
                      ) : (
                        <div style={{ width: 38, height: 38, borderRadius: "50%", background: "var(--bg-tertiary)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 600 }}>{userInitial}</div>
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="feed-update-title" style={{ fontSize: "0.94rem", lineHeight: 1.35 }}>
                        <span
                          className="feed-update-user-link"
                          onClick={(e) => { e.stopPropagation(); if (userName) navigate(`/user/${encodeURIComponent(userName)}`); }}
                          style={{ fontWeight: 700, cursor: "pointer", transition: "color 0.2s ease" }}
                        >{userName}</span>{' '}
                        {headerAction}{' '}
                        <span
                          className="feed-update-guide"
                          onClick={(e) => { e.stopPropagation(); navigate(`/guide/${group.list_id}`); }}
                          style={{ fontStyle: "italic", fontWeight: 600, cursor: "pointer", transition: "color 0.2s ease" }}
                        >{listTitle}</span>
                      </div>
                      <div className="feed-update-meta" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "0.4rem", marginTop: "0.4rem" }}>
                        <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginRight: "0.15rem" }}>
                          {group.created_at ? new Date(group.created_at).toLocaleDateString() : ''}
                        </span>
                        {isMulti && summaryChips.map((chip, cIdx) => {
                          const isNeutral = chip.color === 'var(--text-secondary)';
                          return (
                            <span
                              key={cIdx}
                              className="feed-update-chip"
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                fontSize: "0.72rem",
                                fontWeight: 600,
                                lineHeight: 1.2,
                                padding: "0.18rem 0.55rem",
                                borderRadius: "6px",
                                background: isNeutral
                                  ? "var(--bg-tertiary)"
                                  : `color-mix(in srgb, ${chip.color} 12%, transparent)`,
                                color: chip.color,
                                border: isNeutral
                                  ? "1px solid var(--border-color)"
                                  : `1px solid color-mix(in srgb, ${chip.color} 32%, transparent)`,
                                letterSpacing: "0.01em"
                              }}
                            >
                              {chip.label}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    {isMulti && (
                      <button
                        type="button"
                        className="feed-update-toggle"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedGuideUpdateIds(prev => ({ ...prev, [groupId]: !prev[groupId] }));
                        }}
                        aria-label={isExpanded ? (language === 'es' ? 'Ocultar cambios' : 'Hide changes') : (language === 'es' ? 'Ver cambios' : 'Show changes')}
                        title={isExpanded ? (language === 'es' ? 'Ocultar cambios' : 'Hide changes') : (language === 'es' ? 'Ver cambios' : 'Show changes')}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.35rem",
                          padding: "0.38rem 0.65rem",
                          borderRadius: "999px",
                          background: isExpanded
                            ? `color-mix(in srgb, ${guideHoverColor} 14%, transparent)`
                            : "var(--bg-tertiary)",
                          border: isExpanded
                            ? `1px solid color-mix(in srgb, ${guideHoverColor} 45%, transparent)`
                            : "1px solid var(--border-color)",
                          color: isExpanded ? guideHoverColor : "var(--text-primary)",
                          fontSize: "0.76rem",
                          fontWeight: 700,
                          cursor: "pointer",
                          flexShrink: 0,
                          transition: "background 0.18s ease, border-color 0.18s ease, color 0.18s ease"
                        }}
                      >
                        <span style={{ fontVariantNumeric: "tabular-nums" }}>{subUpdates.length}</span>
                        <ChevronDown size={14} strokeWidth={2.4} style={{ transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s ease' }} />
                      </button>
                    )}
                  </div>

                  {isMulti && isExpanded && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        borderTop: "1px solid var(--border-color)",
                        paddingTop: "0.55rem",
                        paddingLeft: "0.35rem",
                        display: "flex",
                        flexDirection: "column",
                        gap: "0.35rem"
                      }}
                    >
                      {subUpdates.map((sub, sIdx) => {
                        const info = describeSubUpdate(sub, listTitle);
                        return (
                          <div
                            key={sub.id || sIdx}
                            onClick={() => navigate(`/guide/${group.list_id}${info.hash}`)}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "0.5rem",
                              fontSize: "0.84rem",
                              color: "var(--text-primary)",
                              padding: "0.22rem 0.4rem",
                              borderRadius: "6px",
                              cursor: "pointer"
                            }}
                          >
                            <span style={{ width: "16px", textAlign: "center", fontWeight: 800, color: info.color, flexShrink: 0 }}>{info.icon}</span>
                            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{info.text}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            });
          })()}
        </div>
      </div>
    );
  };

  const renderMediaSection = (targetTab: "watching" | "plan_to_watch" | "completed" | "dropped") => {
    const tabItems = getItemsForTab(targetTab);

    return (
      <div style={{ width: "100%" }}>
        {tabItems.length === 0 ? (
          targetTab === "watching" ? (
            <div
              style={{
                textAlign: "center",
                color: "var(--text-secondary)",
                padding: "3rem 1.5rem",
                background: "var(--bg-secondary)",
                border: "1px solid var(--border-color)",
                borderRadius: "14px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "0.85rem",
                marginTop: "0.5rem",
              }}
            >
              <Play size={36} style={{ opacity: 0.55, color: "var(--accent-primary)" }} />
              <div style={{ fontSize: "1.05rem", fontWeight: 600, color: "var(--text-primary)" }}>
                {language === "es" ? "Todavía no tienes obras en progreso" : "No items in progress yet"}
              </div>
              <p style={{ margin: 0, maxWidth: "460px", fontSize: "0.9rem", lineHeight: 1.5 }}>
                {language === "es"
                  ? "Busca obras y marca tu progreso para continuar desde aquí."
                  : "Search and track your progress to continue right from here."}
              </p>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "center",
                  gap: "0.45rem",
                  maxWidth: "520px",
                  marginTop: "0.1rem",
                }}
              >
                {(
                  [
                    { key: "movie", es: "Películas", en: "Movies" },
                    { key: "series", es: "Series", en: "TV Shows" },
                    { key: "anime", es: "Anime", en: "Anime" },
                    { key: "book", es: "Libros", en: "Books" },
                    { key: "comic", es: "Cómics", en: "Comics" },
                    { key: "manga", es: "Mangas", en: "Manga" },
                    { key: "game", es: "Juegos", en: "Games" },
                  ] as const
                ).map((cat) => (
                  <span
                    key={cat.key}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.35rem",
                      padding: "0.28rem 0.65rem",
                      borderRadius: "999px",
                      fontSize: "0.82rem",
                      fontWeight: 600,
                      color: `var(--color-${cat.key})`,
                      background: `color-mix(in srgb, var(--color-${cat.key}) 12%, transparent)`,
                      border: `1px solid color-mix(in srgb, var(--color-${cat.key}) 30%, transparent)`,
                    }}
                  >
                    {getCategoryIcon(cat.key, { size: 14 })}
                    <span>{language === "es" ? cat.es : cat.en}</span>
                  </span>
                ))}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "0.75rem" }}>
                <button
                  type="button"
                  className="btn-primary home-empty-explore-btn"
                  onClick={() => navigate("/search")}
                >
                  <Compass size={20} />
                  <span>{language === "es" ? "Explorar" : "Explore"}</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary home-empty-explore-btn"
                  onClick={() => navigate("/import")}
                >
                  <Upload size={20} />
                  <span>{language === "es" ? "Importar datos" : "Import data"}</span>
                </button>
              </div>
            </div>
          ) : targetTab === "plan_to_watch" ? (
            renderEmptyStateCard(
              <Bookmark size={36} style={{ opacity: 0.55, color: "var(--accent-primary)" }} />,
              language === "es" ? "Tu lista de pendientes está vacía" : "Your watchlist is empty",
              language === "es"
                ? "Guarda obras que quieras ver, leer o jugar más adelante para tenerlas siempre a mano."
                : "Save works you want to watch, read, or play later so they are always at hand.",
              {
                label: language === "es" ? "Explorar" : "Explore",
                icon: <Compass size={16} />,
                onClick: () => navigate("/search"),
              }
            )
          ) : targetTab === "completed" ? (
            renderEmptyStateCard(
              <CheckCircle size={36} style={{ opacity: 0.55, color: "var(--accent-primary)" }} />,
              language === "es" ? "Todavía no completaste ninguna obra" : "No completed works yet",
              language === "es"
                ? "Cada película, serie, anime, libro, cómic, manga o juego que termines aparecerá aquí junto a tu historial."
                : "Every movie, series, anime, book, comic, manga, or game you finish will appear here in your history.",
              {
                label: language === "es" ? "Explorar" : "Explore",
                icon: <Compass size={16} />,
                onClick: () => navigate("/search"),
              }
            )
          ) : (
            renderEmptyStateCard(
              <XCircle size={36} style={{ opacity: 0.55, color: "var(--accent-primary)" }} />,
              language === "es" ? "No tienes obras abandonadas" : "No dropped works",
              language === "es"
                ? "Si en algún momento decides dejar una obra a medias, quedará guardada aquí por si quieres retomarla después."
                : "If you ever decide to stop a work partway through, it will be kept here in case you want to pick it up later.",
              {
                label: language === "es" ? "Explorar" : "Explore",
                icon: <Compass size={16} />,
                onClick: () => navigate("/search"),
              }
            )
          )
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
            {(() => {
              const renderItemCard = (item: any) => {
                const isTrackedComic = item.item_type === "comic" && !!item.tracking_list_id;
                if ((targetTab === "watching" || targetTab === "plan_to_watch") && (item.item_type === "series" || item.item_type === "anime" || isTrackedComic)) {
                  return (
                    <ActiveSeriesCard 
                      key={item.id}
                      item={item}
                      language={language}
                      actionIcon={targetTab === "plan_to_watch" ? "play" : "check"}
                      variant={targetTab === "plan_to_watch" ? "poster" : "episode"}
                      onUpdate={() => {}}
                      onOpenSeries={(seriesItem) => handleOpenItem(seriesItem)}
                      themeColor={`var(--color-${item.item_type})`}
                      themeTextColor={`var(--color-text-${item.item_type})`}
                    />
                  );
                }

                if (targetTab === "watching" && item.item_type === "manga" && item.external_id) {
                  return (
                    <ActiveMangaCard
                      key={item.id}
                      item={item}
                      language={language}
                      onOpenItem={(mangaItem) => handleOpenItem(mangaItem)}
                      onParentUpdated={(updatedItem) => {
                        setLibraryItems((prev) => prev.map((i) => (i.id === updatedItem.id ? { ...i, ...updatedItem } : i)));
                      }}
                      onFallbackComplete={(e, mangaItem) => handleMarkCompleted(e, mangaItem)}
                      themeColor={`var(--color-${item.item_type})`}
                      themeTextColor={`var(--color-text-${item.item_type})`}
                    />
                  );
                }

                if (targetTab === "completed" && (item.item_type === "series" || item.item_type === "anime" || isTrackedComic)) {
                  return (
                    <CompletedSeriesCard 
                      key={item.id}
                      item={item}
                      language={language}
                      onUpdate={() => {}}
                      onOpenSeries={(seriesItem) => handleOpenItem(seriesItem)}
                      themeColor={`var(--color-${item.item_type})`}
                      themeTextColor={`var(--color-text-${item.item_type})`}
                    />
                  );
                }

                if (targetTab === "dropped" && (item.item_type === "series" || item.item_type === "anime" || isTrackedComic)) {
                  return (
                    <DroppedSeriesCard 
                      key={item.id}
                      item={item}
                      language={language}
                      onUpdate={() => {}}
                      onOpenSeries={(seriesItem) => handleOpenItem(seriesItem)}
                      themeColor={`var(--color-${item.item_type})`}
                      themeTextColor={`var(--color-text-${item.item_type})`}
                    />
                  );
                }
                
                return (
                  <CustomCard 
                    key={item.id}
                    title={item.title}
                    coverUrl={item.image_url}
                    itemType={item.item_type}
                    rawItem={item}
                    themeColor={`var(--color-${item.item_type})`}
                    themeTextColor={`var(--color-text-${item.item_type})`}
                    coverBottomText={undefined}
                    actionIcon={targetTab === 'plan_to_watch' || item.status === 'dropped' ? 'play' : 'check'}
                    subtitle1={undefined}
                    subtitle2={(() => {
                      const formatTime = (mins: number) => {
                        if (!mins) return '';
                        const h = Math.floor(mins / 60);
                        const m = mins % 60;
                        return h > 0 ? `${h}h ${m > 0 ? `${String(m).padStart(2, '0')}m` : '00m'}` : `${m}m`;
                      };

                      const formatMangaVal = (val: number) => {
                        if (!val) return '';
                        const c = val >= 10000 ? (val % 10000) : val;
                        if (!c) return '';
                        return `${c} ${language === 'es' ? (c === 1 ? 'capítulo' : 'capítulos') : (c === 1 ? 'chapter' : 'chapters')}`;
                      };

                      if (item.status === 'plan_to_watch') {
                        if (item.item_type === 'movie') return formatTime(item.total_pages);
                        return '';
                      }
                      if (['completed', 'read', 'endless'].includes(item.status)) {
                        if (item.item_type === 'manga') return formatMangaVal(item.total_pages || item.pages_read);
                        if (['book', 'comic'].includes(item.item_type)) return item.total_pages ? `${item.total_pages} ${language === 'es' ? 'páginas' : 'pages'}` : '';
                        if (item.item_type === 'movie') return formatTime(item.total_pages);
                        if (item.item_type === 'game') return formatTime(item.pages_read);
                        return '';
                      }
                      if (item.status === 'dropped') {
                        if (item.item_type === 'manga') return formatMangaVal(item.pages_read);
                        if (['book', 'comic'].includes(item.item_type)) return item.pages_read > 0 ? `${item.pages_read} ${language === 'es' ? 'páginas' : 'pages'}` : '';
                        if (['game', 'movie'].includes(item.item_type)) return formatTime(item.pages_read);
                        return '';
                      }
                      if (['watching', 'reading', 'playing'].includes(item.status)) {
                        if (['game', 'movie'].includes(item.item_type)) return formatTime(item.pages_read);
                        if (item.item_type === 'manga') return formatMangaVal(item.pages_read);
                        if (['book', 'comic'].includes(item.item_type)) return item.pages_read > 0 ? `${item.pages_read} ${language === 'es' ? 'páginas' : 'pages'}` : '';
                      }
                      return "";
                    })()}
                    onCheck={targetTab === 'plan_to_watch' || targetTab === 'watching' ? (e) => handleMarkCompleted(e, item) : undefined}
                    onPlay={targetTab === 'plan_to_watch' || targetTab === 'dropped' ? (e) => handleStartConsuming(e, item) : undefined}
                    onClick={() => handleOpenItem(item)}
                    language={language}
                  />
                );
              };

              if (homeCategoryFilter !== 'all' && homeCategoryFilter !== 'guide') {
                const specificItems = tabItems.filter(i => i.item_type === homeCategoryFilter);
                if (specificItems.length === 0) {
                  return (
                    <div style={{ color: "var(--text-secondary)", padding: "1rem 0" }}>
                      {language === 'es' ? 'No hay elementos en esta categoría.' : 'No items in this category.'}
                    </div>
                  );
                }

                return (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', paddingLeft: '0.5rem', paddingRight: '0.5rem', marginBottom: '0.25rem', flexWrap: 'wrap' }}>
                      {getCategoryIcon(homeCategoryFilter, { size: 20, color: `var(--color-${homeCategoryFilter})` })}
                      <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {getTypeCat(homeCategoryFilter, true)}
                      </h3>
                      <span style={{
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        padding: '0.15rem 0.55rem',
                        borderRadius: '12px',
                        background: 'rgba(255, 255, 255, 0.08)',
                        color: `var(--color-${homeCategoryFilter})`,
                        border: `1px solid var(--color-${homeCategoryFilter})`
                      }}>
                        {specificItems.length}
                      </span>
                      {homeCategoryFilter === 'game' && targetTab === 'watching' && playingGamesCount > 0 && endlessGamesCount > 0 && (
                        <div className="home-games-filter-toggle" style={{ display: "inline-flex", background: "var(--bg-tertiary)", padding: "3px", borderRadius: "8px", gap: "4px", border: "1px solid var(--border-color)", marginLeft: "0.25rem" }}>
                          <button
                            type="button"
                            onClick={() => setGameFilter("playing")}
                            style={{
                              border: "none",
                              background: effectiveGameFilter === "playing" ? "var(--color-game, #10b981)" : "transparent",
                              color: effectiveGameFilter === "playing" ? "var(--color-text-game, #ffffff)" : "var(--text-secondary)",
                              padding: "3px 8px",
                              borderRadius: "6px",
                              fontSize: "0.78rem",
                              fontWeight: 600,
                              cursor: "pointer",
                              transition: "all 0.2s ease"
                            }}
                          >
                            {language === "es" ? "Jugando" : "Playing"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setGameFilter("endless")}
                            style={{
                              border: "none",
                              background: effectiveGameFilter === "endless" ? "var(--color-game, #10b981)" : "transparent",
                              color: effectiveGameFilter === "endless" ? "var(--color-text-game, #ffffff)" : "var(--text-secondary)",
                              padding: "3px 8px",
                              borderRadius: "6px",
                              fontSize: "0.78rem",
                              fontWeight: 600,
                              cursor: "pointer",
                              transition: "all 0.2s ease"
                            }}
                          >
                            {language === "es" ? "Infinito" : "Endless"}
                          </button>
                        </div>
                      )}
                    </div>

                    {isMobileViewport ? (
                      <div className="mobile-vertical-stack home-mobile-only">
                        {specificItems.map(item => renderItemCard(item))}
                      </div>
                    ) : (
                      <div className="home-desktop-only" style={{ display: 'flex', flexDirection: 'column', width: '100%', gap: '1rem' }}>
                        <div className={`desktop-category-grid ${targetTab === 'watching' && (homeCategoryFilter === 'series' || homeCategoryFilter === 'anime') ? 'desktop-category-grid-landscape' : ''}`}>
                          {specificItems.map(item => renderItemCard(item))}
                        </div>
                      </div>
                    )}
                  </>
                );
              }

              return (
                <>
                  {getOrderedCategories(currentUser?.category_order).map(category => {
                    let catItems = tabItems.filter(i => i.item_type === category);
                    
                    if (category === "game" && targetTab === "watching") {
                      const totalActiveGames = libraryItems.filter(i => i.item_type === "game" && (i.status === "playing" || i.status === "endless")).length;
                      if (totalActiveGames === 0) return null;
                    } else if (catItems.length === 0) {
                      return null;
                    }

                    const headerExtra = (category === "game" && targetTab === "watching" && playingGamesCount > 0 && endlessGamesCount > 0) ? (
                      <div className="home-games-filter-toggle" style={{ display: "flex", background: "var(--bg-tertiary)", padding: "3px", borderRadius: "8px", gap: "4px", border: "1px solid var(--border-color)" }}>
                        <button
                          type="button"
                          onClick={() => setGameFilter("playing")}
                          style={{
                            border: "none",
                            background: effectiveGameFilter === "playing" ? "var(--color-game, #10b981)" : "transparent",
                            color: effectiveGameFilter === "playing" ? "var(--color-text-game, #ffffff)" : "var(--text-secondary)",
                            padding: "3px 8px",
                            borderRadius: "6px",
                            fontSize: "0.78rem",
                            fontWeight: 600,
                            cursor: "pointer",
                            transition: "all 0.2s ease"
                          }}
                        >
                          {language === "es" ? "Jugando" : "Playing"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setGameFilter("endless")}
                          style={{
                            border: "none",
                            background: effectiveGameFilter === "endless" ? "var(--color-game, #10b981)" : "transparent",
                            color: effectiveGameFilter === "endless" ? "var(--color-text-game, #ffffff)" : "var(--text-secondary)",
                            padding: "3px 8px",
                            borderRadius: "6px",
                            fontSize: "0.78rem",
                            fontWeight: 600,
                            cursor: "pointer",
                            transition: "all 0.2s ease"
                          }}
                        >
                          {language === "es" ? "Infinito" : "Endless"}
                        </button>
                      </div>
                    ) : null;

                    return (
                      <ScrollRow 
                        key={`${targetTab}_${category}`} 
                        title={getTypeCat(category, true)} 
                        icon={getCategoryIcon(category, { size: 18 })}
                        outlineColor={`var(--color-${category})`} 
                        headerExtra={headerExtra} 
                        itemCount={catItems.length}
                        storageKey={`${targetTab}_${category}`}
                      >
                        {catItems.length === 0 ? (
                          <div style={{ padding: "1rem 0", color: "var(--text-secondary)", fontSize: "0.9rem" }}>
                            {language === 'es' ? 'No hay obras en esta categoría.' : 'No items in this category.'}
                          </div>
                        ) : (
                          catItems.map(item => renderItemCard(item))
                        )}
                      </ScrollRow>
                    );
                  })}
                </>
              );
            })()}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="home-main-container" style={{ maxWidth: "1200px", width: "100%", minWidth: 0, margin: "0 auto", display: "flex", flexDirection: "column", flex: "1 0 auto", gap: "2rem" }}>
      
      {/* Sticky Header: Tabs + Category Filters unified below tabs */}
      <div className="home-sticky-header-wrapper">
        {/* Tabs */}
        <div 
          ref={homeTabsContainerRef}
          className="home-tabs-container"
          onMouseLeave={() => {
            const activeIdx = validHomeTabs.indexOf(activeHomeTab);
            moveDesktopTabIndicator(activeIdx >= 0 ? activeIdx : 0);
          }}
          style={{ 
            display: "flex", 
            gap: "1.75rem", 
            borderBottom: "1px solid var(--border-color)", 
            paddingBottom: "0.75rem", 
            marginBottom: "0.75rem",
            position: "relative",
            zIndex: 2, 
            background: "var(--bg-primary)", 
            paddingTop: "0.5rem",
            '--tab-progress': String(Math.min(5, Math.max(0, currentHomeStep)))
          } as React.CSSProperties}
        >
          {["watching", "guides", "plan_to_watch", "completed", "dropped", "upcoming"].map((tab, idx) => {
            const labels: any = language === 'es'
              ? { "watching": "Continuar", "guides": "Guías", "plan_to_watch": "No comenzado", "completed": "Terminado", "dropped": "Abandonado", "upcoming": "Próximos" }
              : { "watching": "Continue", "guides": "Guides", "plan_to_watch": "Not started", "completed": "Completed", "dropped": "Dropped", "upcoming": "Upcoming" };
            const icons: any = {
              "watching": <Play size={18} />,
              "guides": <BookOpen size={18} />,
              "plan_to_watch": <Bookmark size={18} />,
              "completed": <CheckCircle size={18} />,
              "dropped": <XCircle size={18} />,
              "upcoming": <Calendar size={18} />
            };
            const isActive = activeHomeTab === tab;
            return (
              <div 
                key={tab}
                ref={el => { tabItemRefs.current[idx] = el; }}
                onClick={() => handleTabChange(tab as any)}
                onMouseEnter={() => moveDesktopTabIndicator(idx)}
                className={`home-tab-item ${isActive ? 'active' : ''}`}
                data-tab={tab}
                title={labels[tab]}
                style={{
                  fontSize: "1.05rem", fontWeight: isActive ? 600 : 500,
                  cursor: "pointer", padding: "0.25rem 0", position: "relative",
                  whiteSpace: "nowrap",
                  '--tab-act': isActive ? '1' : '0'
                } as React.CSSProperties}
              >
                <span className="home-tab-icon">{icons[tab]}</span>
                <span className="home-tab-label">{labels[tab]}</span>
              </div>
            );
          })}

          {/* Sliding Hover & Active Indicator for Desktop Tabs */}
          <div
            ref={desktopTabIndicatorRef}
            className="home-tab-indicator home-desktop-only"
            style={{
              position: "absolute",
              bottom: "-1px",
              left: 0,
              width: 0,
              height: "2px",
              background: "var(--accent-primary)",
              opacity: 0,
              transition: "transform 0.16s cubic-bezier(0.2, 0, 0, 1), width 0.16s cubic-bezier(0.2, 0, 0, 1), opacity 0.12s ease",
              pointerEvents: "none",
              willChange: "transform, width"
            }}
          />

          {/* Sliding Continuous Indicator for Mobile Tabs */}
          <div className="home-tabs-sliding-indicator home-mobile-only" />
        </div>

        {/* Category Filters Bar (Todos + 7 Categorías) - Positioned right below tabs */}
        <div 
          ref={homeCategoryFiltersRef}
          className={`home-category-filters-container ${(activeHomeTab === 'guides' || !(
            getItemsForTab('watching').length > 0 ||
            getItemsForTab('plan_to_watch').length > 0 ||
            getItemsForTab('completed').length > 0 ||
            getItemsForTab('dropped').length > 0 ||
            upcomingAllItems.length > 0 ||
            tbaAllItems.length > 0
          )) ? 'guides-hidden' : (showFiltersOnScroll ? 'show' : 'hide')}`}
        >
          <div className="home-category-filters-container-inner">
            {sortFilterTabs([
              { value: 'all', label: language === 'es' ? 'Todo' : 'All' },
              { value: 'movie', label: language === 'es' ? 'Películas' : 'Movies' },
              { value: 'series', label: language === 'es' ? 'Series' : 'TV Shows' },
              { value: 'anime', label: 'Anime' },
              { value: 'book', label: language === 'es' ? 'Libros' : 'Books' },
              { value: 'comic', label: language === 'es' ? 'Cómics' : 'Comics' },
              { value: 'manga', label: 'Mangas' },
              { value: 'game', label: language === 'es' ? 'Juegos' : 'Games' }
            ], currentUser?.category_order).map(tab => {
              const isSelected = homeCategoryFilter === tab.value;

              const tabColor = tab.value === 'all' 
                ? 'var(--accent-primary)' 
                : `var(--color-${tab.value})`;
              const tabTextColor = tab.value === 'all' 
                ? 'var(--accent-text, #0f172a)' 
                : `var(--color-text-${tab.value})`;

              const handleFilterClick = () => {
                setHomeCategoryFilter(tab.value);
              };

              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={handleFilterClick}
                  className={`profile-category-tab search-filter-btn ${isSelected ? 'selected' : ''}`}
                  title={tab.label}
                  style={{
                    padding: '0.35rem 0.85rem',
                    fontSize: '0.85rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    '--tab-color': tabColor,
                    '--tab-text': tabTextColor
                  } as React.CSSProperties}
                >
                  <span className="search-filter-icon" style={{ display: 'inline-flex', alignItems: 'center' }}>
                    {getCategoryIcon(tab.value, { size: 14, color: isSelected ? tabTextColor : tabColor })}
                  </span>
                  <span className="search-filter-label">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sub-tabs: Calendario / Por confirmar (Stationary in Sticky Header) */}
        {(activeHomeTab === 'upcoming' || currentHomeStep === 5 || currentHomeStep === 6) && (
          <div style={{ width: "100%", boxSizing: "border-box" }}>
            {/* Desktop Button Pills */}
            <div className="home-desktop-only" style={{ display: "flex", alignItems: "center", padding: "0.25rem 0 0.5rem" }}>
              <div style={{ display: "flex", background: "var(--bg-tertiary)", padding: "3px", borderRadius: "8px", gap: "4px", border: "1px solid var(--border-color)" }}>
                <button
                  type="button"
                  onClick={() => handleSelectUpcomingSubtab("calendar")}
                  style={{
                    border: "none",
                    background: currentHomeStep === 5 ? "var(--accent-primary, #6366f1)" : "transparent",
                    color: currentHomeStep === 5 ? "var(--accent-text, #0f172a)" : "var(--text-secondary)",
                    padding: "6px 14px",
                    borderRadius: "6px",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "all 0.2s ease"
                  }}
                >
                  {language === "es" ? "Calendario" : "Calendar"}
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectUpcomingSubtab("tba")}
                  style={{
                    border: "none",
                    background: currentHomeStep === 6 ? "var(--accent-primary, #6366f1)" : "transparent",
                    color: currentHomeStep === 6 ? "var(--accent-text, #0f172a)" : "var(--text-secondary)",
                    padding: "6px 14px",
                    borderRadius: "6px",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "all 0.2s ease"
                  }}
                >
                  {language === "es" ? "Por confirmar" : "TBA"}
                </button>
              </div>
            </div>

            {/* Mobile Top-Bar-Style Full Width Tabs */}
            <div
              ref={upcomingTabsContainerRef}
              className="upcoming-mobile-tabs-container home-mobile-only"
              style={{
                marginTop: '0.25rem',
                marginBottom: '0.5rem',
                position: 'relative',
                '--subtab-progress': String(currentHomeStep === 6 ? 1 : 0)
              } as React.CSSProperties}
            >
              <button
                type="button"
                ref={el => { subtabBtnRefs.current[0] = el; }}
                className={`upcoming-mobile-tab-btn ${currentHomeStep === 5 ? "active" : ""}`}
                onClick={() => goToHomeStep(5)}
                style={{
                  '--subtab-act': currentHomeStep === 5 ? '1' : '0'
                } as React.CSSProperties}
              >
                <span>{language === "es" ? "Calendario" : "Calendar"}</span>
              </button>
              <button
                type="button"
                ref={el => { subtabBtnRefs.current[1] = el; }}
                className={`upcoming-mobile-tab-btn ${currentHomeStep === 6 ? "active" : ""}`}
                onClick={() => goToHomeStep(6)}
                style={{
                  '--subtab-act': currentHomeStep === 6 ? '1' : '0'
                } as React.CSSProperties}
              >
                <span>{language === "es" ? "Por confirmar" : "TBA"}</span>
              </button>

              {/* Sliding Continuous Subtab Indicator */}
              <div className="upcoming-tab-sliding-indicator" />
            </div>
          </div>
        )}
      </div>

      {/* Media Row - Edge-to-Edge 1:1 Native Swipe ViewPager across all tabs */}
      {/* Only mount the active slide on desktop (and active + adjacent slides on mobile for smooth swipe preview)
          so switching category filters does NOT re-mount hundreds of off-screen cards from other tabs. */}
      <SwipeViewPager
        currentIndex={currentHomeStep}
        totalSlides={7}
        onSlideChange={goToHomeStep}
        onScrollProgress={handleScrollProgress}
        className="home-swipe-pager"
        ignoreSelector={homeCategoryFilter === 'all' ? '.home-scroll-carousel, .scroll-fade-zone, .scroll-nav-arrow' : undefined}
      >
        <div style={{ width: "100%", flex: 1 }}>{(isMobileViewport ? Math.abs(0 - currentHomeStep) <= 1 : currentHomeStep === 0) ? renderMediaSection("watching") : null}</div>
        <div style={{ width: "100%", flex: 1 }}>{(isMobileViewport ? Math.abs(1 - currentHomeStep) <= 1 : currentHomeStep === 1) ? renderGuidesSection() : null}</div>
        <div style={{ width: "100%", flex: 1 }}>{(isMobileViewport ? Math.abs(2 - currentHomeStep) <= 1 : currentHomeStep === 2) ? renderMediaSection("plan_to_watch") : null}</div>
        <div style={{ width: "100%", flex: 1 }}>{(isMobileViewport ? Math.abs(3 - currentHomeStep) <= 1 : currentHomeStep === 3) ? renderMediaSection("completed") : null}</div>
        <div style={{ width: "100%", flex: 1 }}>{(isMobileViewport ? Math.abs(4 - currentHomeStep) <= 1 : currentHomeStep === 4) ? renderMediaSection("dropped") : null}</div>
        <div style={{ width: "100%", flex: 1 }}>{(isMobileViewport ? Math.abs(5 - currentHomeStep) <= 1 : currentHomeStep === 5) ? renderUpcomingSection("calendar") : null}</div>
        <div style={{ width: "100%", flex: 1 }}>{(isMobileViewport ? Math.abs(6 - currentHomeStep) <= 1 : currentHomeStep === 6) ? renderUpcomingSection("tba") : null}</div>
      </SwipeViewPager>

      {/* Non-intrusive bottom sponsor / AdBanner */}
      <AdBanner />

      {selectedItem && (() => {
        const currentLibItem = libraryItems.find(x => x.external_id === selectedItem.external_id && x.item_type === selectedItem.item_type) || selectedItem;
        const isFav = Boolean(currentLibItem?.is_favorite);

        const handleToggleFavorite = async (itemId: number, currentFav: boolean) => {
          const targetItem = libraryItems.find(li => li.id === itemId) || currentLibItem;
          if (!currentFav && targetItem) {
            const isDlcOrExpansion = targetItem.item_type === 'game' && ['dlc', 'expansion'].includes(targetItem.badge || targetItem.custom_badge || '');
            const isUnconsumed = !isDlcOrExpansion && ['plan_to_watch', 'plan_to_read', 'plan_to_play'].includes(targetItem.status);
            if (isUnconsumed) {
              return;
            }

            const sameCategoryFavs = libraryItems.filter(f => f.item_type === targetItem.item_type && f.is_favorite);
            const maxAllowed = getMaxFavoritesForCategory(currentUser, targetItem.item_type);

            if (sameCategoryFavs.length >= maxAllowed) {
              setReplaceModalState({
                isOpen: true,
                newItem: targetItem,
                currentFavorites: sameCategoryFavs
              });
              return;
            }
          }

          try {
            await apiClient.put(`/library/${itemId}`, { is_favorite: !currentFav });
            const updatedItem = { ...(targetItem || {}), id: itemId, is_favorite: !currentFav };
            setLibraryItems(prev => prev.map(item => item.id === itemId ? { ...item, is_favorite: !currentFav } : item));
            if (selectedItem && selectedItem.id === itemId) {
              setSelectedItem((prev: any) => prev ? { ...prev, is_favorite: !currentFav } : null);
            }
            updateCachedShelfItem(updatedItem);
            window.dispatchEvent(new CustomEvent('favorites-updated', {
              detail: {
                itemId,
                externalId: targetItem?.external_id,
                itemType: targetItem?.item_type,
                isFavorite: !currentFav,
                item: updatedItem
              }
            }));
            window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedItem } }));
          } catch (err) {
            console.error("Failed to toggle favorite in Home", err);
            throw err;
          }
        };

        return (
          <ItemDetailsModal
            item={currentLibItem}
            isOwnProfile={true}
            onClose={() => setSelectedItem(null)}
            onUpdate={(updatedItem?: any) => {
              if (updatedItem && updatedItem.id) {
                setLibraryItems(prev => prev.map(it => (it.id === updatedItem.id || (it.external_id === updatedItem.external_id && it.item_type === updatedItem.item_type)) ? { ...it, ...updatedItem } : it));
                if (selectedItem && (selectedItem.id === updatedItem.id || selectedItem.external_id === updatedItem.external_id)) {
                  setSelectedItem((prev: any) => prev ? { ...prev, ...updatedItem } : null);
                }
              } else if (updatedItem && !updatedItem.id && updatedItem.external_id) {
                setLibraryItems(prev => prev.filter(it => it.external_id !== updatedItem.external_id));
              } else {
                fetchDashboard(true);
              }
            }}
            onOpenItem={(item) => handleOpenItem(item)}
            isFavorite={isFav}
            onToggleFavorite={handleToggleFavorite}
          />
        );
      })()}

      {/* Pro / Premium Modal */}
      {showProModal && (
        <ProModal onClose={() => setShowProModal(false)} />
      )}

      {/* Replace Favorite Modal (Confirmation & 10/10 Selector) */}
      <ReplaceFavoriteModal
        isOpen={replaceModalState.isOpen}
        onClose={() => setReplaceModalState({ isOpen: false, newItem: null, currentFavorites: [] })}
        newItem={replaceModalState.newItem}
        currentFavorites={replaceModalState.currentFavorites}
        isPro={Boolean(currentUser?.is_pro || currentUser?.is_admin || currentUser?.is_vip)}
        onConfirmReplace={async (itemToReplaceId: number, newItemId: number) => {
          try {
            await apiClient.put(`/library/${itemToReplaceId}`, { is_favorite: false });
            await apiClient.put(`/library/${newItemId}`, { is_favorite: true });
            setLibraryItems(prev => prev.map(item => {
              if (item.id === itemToReplaceId) return { ...item, is_favorite: false };
              if (item.id === newItemId) return { ...item, is_favorite: true };
              return item;
            }));
          } catch (err) {
            console.error("Failed to replace favorite", err);
          }
        }}
        onOpenProModal={() => setShowProModal(true)}
      />

      {/* Double-back exit toast confirmation on mobile / PWA */}
      {showExitToast && (
        <div className="mobile-exit-toast">
          {t('exitAppPrompt') || (language === 'es' ? 'Presiona atrás otra vez para salir' : 'Press back again to exit')}
        </div>
      )}
    </div>
  );
};

export default Home;
