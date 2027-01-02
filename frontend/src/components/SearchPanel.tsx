import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Search as SearchIcon, Plus, X, Clock, Check, ChevronDown, ChevronUp, ListVideo, BookOpen } from 'lucide-react';
import { apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { sortFilterTabs, getCategoryIcon, getCategoryColor, getCategorySingularLabel } from '../utils/categoryOrder';
import { fetchGuideSeriesEpisodes, getBookChapterExternalId } from '../utils/guideSeriesEpisodes';
import { getGuideImportanceStyle } from '../utils/guideImportance';
import { canUseComicAntiSpoiler } from '../utils/planPermissions';

interface SearchPanelProps {
  id: string;
  onRemove: (id: string) => void;
  canRemove: boolean;
  language: string;
  t: (key: string) => string;
  addedIds: string[];
  onSelectItem: (item: any) => void;
  setZoomedImage: (url: string) => void;
  importance?: number;
  onChangeImportance?: (rank: number) => void;
  onOpenMobileImportanceSheet?: () => void;
  importanceLabels?: Record<string, string>;
  isMobileView?: boolean;
}

export const SearchPanel: React.FC<SearchPanelProps> = ({
  id, onRemove, canRemove, language, t, addedIds, onSelectItem, setZoomedImage,
  importance, onChangeImportance, onOpenMobileImportanceSheet, importanceLabels, isMobileView
}) => {
  const { user } = useAuth();
  const [revealedIssueCovers, setRevealedIssueCovers] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [activeSearchTab, setActiveSearchTab] = useState<'all' | 'movie' | 'series' | 'anime' | 'book' | 'comic' | 'manga' | 'game'>('all');
  
  const [expandedSeriesId, setExpandedSeriesId] = useState<string | null>(null);
  const [expandedKind, setExpandedKind] = useState<'series' | 'comic'>('series');
  const [expandedEpisodes, setExpandedEpisodes] = useState<any[]>([]);
  const [isLoadingEpisodes, setIsLoadingEpisodes] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [expandedBookId, setExpandedBookId] = useState<string | null>(null);
  const [bookChNumByBook, setBookChNumByBook] = useState<Record<string, string>>({});
  const [bookChTitleByBook, setBookChTitleByBook] = useState<Record<string, string>>({});
  const [bookCompletesByBook, setBookCompletesByBook] = useState<Record<string, boolean>>({});
  const [mangaChTitlesByKey, setMangaChTitlesByKey] = useState<Record<string, string>>({});
  const [mangaChFilterByBook, setMangaChFilterByBook] = useState<Record<string, string>>({});
  const [mangaChLimitByBook, setMangaChLimitByBook] = useState<Record<string, number>>({});
  const [addedChapterKeys, setAddedChapterKeys] = useState<Record<string, boolean>>({});

  const [searchTab, setSearchTab] = useState<'search' | 'manual'>('search');
  const [manualTitle, setManualTitle] = useState('');
  const [manualDescription, setManualDescription] = useState('');
  const [manualType, setManualType] = useState<'movie' | 'series' | 'anime' | 'book' | 'comic' | 'manga' | 'game' | 'custom'>('custom');
  const [rateLimitNotice, setRateLimitNotice] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const cachedAllResultsRef = React.useRef<{ query: string; items: any[]; hasAll: boolean }>({
    query: '',
    items: [],
    hasAll: false,
  });

  const formatWaitLabel = (resetUnixSec: number) => {
    const diffSec = Math.max(1, Math.ceil((resetUnixSec * 1000 - Date.now()) / 1000));
    if (diffSec < 60) {
      return language === 'es' ? `${diffSec}s` : `${diffSec}s`;
    }
    const mins = Math.ceil(diffSec / 60);
    return language === 'es' ? `${mins} min` : `${mins} min`;
  };

  const runSearch = async (tabValue: string) => {
    const cleanQ = searchQuery.trim();
    if (!cleanQ) return;

    setIsSearching(true);
    setRateLimitNotice(null);
    setHasSearched(true);
    try {
      const response = tabValue === 'all'
        ? await apiClient.get('/search/all', { params: { q: cleanQ } })
        : await apiClient.get('/search/', { params: { q: cleanQ, type: tabValue } });
      const ALLOWED_WORK_TYPES = new Set(['movie', 'series', 'anime', 'book', 'comic', 'manga', 'game']);
      const data = (Array.isArray(response.data) ? response.data : []).filter(
        (item: any) => item && ALLOWED_WORK_TYPES.has(item.item_type)
      );
      setSearchResults(data);
      if (tabValue === 'all') {
        cachedAllResultsRef.current = { query: cleanQ, items: data, hasAll: true };
      } else if (cachedAllResultsRef.current.query !== cleanQ) {
        cachedAllResultsRef.current = { query: cleanQ, items: [], hasAll: false };
      }

      const headers = response.headers || {};
      const limCat = headers['x-category-rate-limited'];
      const limCats = headers['x-categories-rate-limited'];
      const resetAt = Number(headers['x-category-rate-limit-reset'] || 0);
      if (limCat) {
        const waitText = resetAt * 1000 > Date.now()
          ? (language === 'es' ? ` Intenta nuevamente en ~${formatWaitLabel(resetAt)}.` : ` Try again in ~${formatWaitLabel(resetAt)}.`)
          : (language === 'es' ? ' Espera unos segundos e intenta de nuevo.' : ' Please wait a few seconds and try again.');
        setRateLimitNotice(
          language === 'es'
            ? `Se alcanzó temporalmente el límite de búsquedas en vivo para ${getCategorySingularLabel(limCat, language)}.${waitText}`
            : `Live search limit temporarily reached for ${getCategorySingularLabel(limCat, language)}.${waitText}`
        );
      } else if (limCats) {
        const labels = String(limCats)
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
          .map(c => getCategorySingularLabel(c, language))
          .join(', ');
        if (labels) {
          setRateLimitNotice(
            language === 'es'
              ? `Límite temporal de búsquedas alcanzado en: ${labels}. Espera unos segundos e intenta de nuevo.`
              : `Temporary search limit reached for: ${labels}. Please wait a few seconds and try again.`
          );
        }
      }
    } catch (err: any) {
      if (err?.response?.status === 429) {
        setRateLimitNotice(
          t('errRateLimit') || (language === 'es'
            ? 'Demasiadas búsquedas seguidas. Espera unos segundos e intenta de nuevo.'
            : 'Too many searches in a row. Please wait a few seconds and try again.')
        );
      }
      console.error(err);
    } finally {
      setIsSearching(false);
    }
  };

  const triggerSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await runSearch(activeSearchTab);
  };

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim()) return;
    
    onSelectItem({
      item_type: manualType,
      title: manualTitle.trim(),
      description: manualDescription.trim() || undefined,
      external_id: `manual-${Date.now()}`
    });
    setManualTitle('');
    setManualDescription('');
  };

  const formatReleaseDate = (dateStr?: string) => {
    if (!dateStr) return '';
    if (/^\d{4}$/.test(dateStr)) return dateStr;
    try {
      const cleanStr = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
      const parts = cleanStr.split('-');
      if (parts.length === 3) {
        const year = parseInt(parts[0]);
        const month = parseInt(parts[1]) - 1;
        const day = parseInt(parts[2]);
        const date = new Date(year, month, day);
        if (!isNaN(date.getTime())) {
          return new Intl.DateTimeFormat(language === 'es' ? 'es-ES' : 'en-US', { day: '2-digit', month: 'long', year: 'numeric' }).format(date);
        }
      }
      return dateStr;
    } catch {
      return dateStr;
    }
  };

  const handleLoadSeriesEpisodes = async (seriesId: string) => {
    if (expandedSeriesId === seriesId && expandedKind === 'series') {
      setExpandedSeriesId(null);
      return;
    }
    setExpandedKind('series');
    setExpandedSeriesId(seriesId);
    setExpandedEpisodes([]);
    setIsLoadingEpisodes(true);
    try {
      const res = await apiClient.get(`/search/series/${seriesId}/episodes`);
      setExpandedEpisodes(res.data || []);
      const seasons = Array.from(new Set((res.data || []).map((ep: any) => ep.season_number))).sort((a: any, b: any) => {
        if (a === 0) return 1;
        if (b === 0) return -1;
        return a - b;
      });
      if (seasons.length > 0) setSelectedSeason(seasons[0] as number);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoadingEpisodes(false);
    }
  };

  const handleLoadComicIssues = async (volumeId: string) => {
    if (expandedSeriesId === volumeId && expandedKind === 'comic') {
      setExpandedSeriesId(null);
      return;
    }
    setExpandedKind('comic');
    setExpandedSeriesId(volumeId);
    setExpandedEpisodes([]);
    setIsLoadingEpisodes(true);
    try {
      const issues = await fetchGuideSeriesEpisodes(volumeId, 'comic_volume');
      setExpandedEpisodes(issues || []);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoadingEpisodes(false);
    }
  };

  const [seasonSheetOpen, setSeasonSheetOpen] = useState(false);
  const [seasonSheetDragY, setSeasonSheetDragY] = useState(0);
  const seasonSheetStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (!seasonSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setSeasonSheetOpen(false);
        setSeasonSheetDragY(0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [seasonSheetOpen]);

  return (
    <div className="create-guide-search-panel" style={{
      display: 'flex', flexDirection: 'column',
      width: '100%', minWidth: '320px', maxWidth: '400px',
      height: '650px',
      background: 'var(--bg-primary)',
      border: '1px solid var(--border-color)',
      borderRadius: '8px',
      padding: '1rem',
      position: 'relative',
      flexShrink: 0,
      boxSizing: 'border-box',
    }}>
      {(onChangeImportance || canRemove) && (() => {
        const isLight = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light';
        const currImp = importance ?? 3;
        const currentImpStyle = getGuideImportanceStyle(currImp, language, isLight);
        const getImpLabel = (rank: number) => {
          const custom = importanceLabels?.[String(rank)];
          const st = getGuideImportanceStyle(rank, language, isLight);
          return custom ? `${rank} - ${custom}` : `${rank} - ${st?.label || rank}`;
        };
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginTop: isMobileView ? '0.15rem' : 0, marginBottom: isMobileView ? '0.6rem' : '0.45rem', width: '100%' }}>
            {onChangeImportance ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0, width: isMobileView ? '100%' : 'auto' }}>
                {!isMobileView && (
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    {language === 'es' ? 'Importancia:' : 'Importance:'}
                  </span>
                )}
                {!isMobileView ? (
                  <select
                    value={currImp}
                    onChange={(e) => onChangeImportance(Number(e.target.value))}
                    style={{
                      padding: '0.22rem 0.55rem',
                      borderRadius: '6px',
                      border: currentImpStyle?.border || '1px solid var(--border-color)',
                      background: currentImpStyle?.bg || 'var(--bg-secondary)',
                      color: currentImpStyle?.color || 'var(--text-primary)',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      outline: 'none',
                    }}
                  >
                    {[1, 2, 3, 4, 5].map((r) => {
                      const st = getGuideImportanceStyle(r, language, isLight);
                      return (
                        <option
                          key={r}
                          value={r}
                          style={{
                            background: isLight ? '#ffffff' : '#181a24',
                            color: st?.color || 'var(--text-primary)',
                            fontWeight: 600,
                          }}
                        >
                          {getImpLabel(r)}
                        </option>
                      );
                    })}
                  </select>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenMobileImportanceSheet?.()}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.4rem',
                      width: '100%',
                      minHeight: '40px',
                      padding: '0.5rem 0.85rem',
                      borderRadius: '10px',
                      border: currentImpStyle?.border || '1px solid var(--border-color)',
                      background: currentImpStyle?.bg || 'var(--bg-secondary)',
                      color: currentImpStyle?.color || 'var(--text-primary)',
                      fontSize: '0.84rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                      <span
                        style={{
                          width: '8px',
                          height: '8px',
                          borderRadius: '50%',
                          background: currentImpStyle?.color || 'var(--accent-primary)',
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {getImpLabel(currImp)}
                      </span>
                    </span>
                    <ChevronDown size={15} style={{ flexShrink: 0 }} />
                  </button>
                )}
              </div>
            ) : <div />}
            {canRemove && (
              <button type="button" onClick={() => onRemove(id)} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.2rem', lineHeight: 1, padding: '0 0.15rem' }}>
                &times;
              </button>
            )}
          </div>
        );
      })()}

      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border-color)', marginBottom: '0.5rem' }}>
        <button
          type="button"
          onClick={() => setSearchTab('search')}
          style={{ flex: 1, padding: '0.5rem', background: 'transparent', border: 'none', borderBottom: searchTab === 'search' ? '2px solid var(--accent-primary)' : '2px solid transparent', color: searchTab === 'search' ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: 600, cursor: 'pointer' }}
        >
          {language === 'es' ? 'Buscar obra' : 'Search'}
        </button>
        <button
          type="button"
          onClick={() => {
            setSearchTab('manual');
            if (!manualTitle && searchQuery) setManualTitle(searchQuery);
            if (activeSearchTab !== 'all') setManualType(activeSearchTab);
          }}
          style={{ flex: 1, padding: '0.5rem', background: 'transparent', border: 'none', borderBottom: searchTab === 'manual' ? '2px solid var(--accent-primary)' : '2px solid transparent', color: searchTab === 'manual' ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: 600, cursor: 'pointer' }}
        >
          {language === 'es' ? 'Manual' : 'Manual'}
        </button>
      </div>

      {searchTab === 'search' ? (
        <>
          <form onSubmit={triggerSearch} style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <div style={{ flex: 1, position: 'relative' }}>
              <input
                type="text"
                className="input-field"
                placeholder={language === 'es' ? 'Ej. Batman...' : 'e.g. Batman...'}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  paddingLeft: '2.25rem',
                  paddingRight: searchQuery ? '2.25rem' : '0.85rem',
                  width: '100%',
                  boxSizing: 'border-box'
                }}
              />
              <SearchIcon size={14} color="var(--text-muted)" style={{ position: 'absolute', left: '0.85rem', top: '50%', transform: 'translateY(-50%)' }} />
              {searchQuery && (
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSearchQuery('');
                      setSearchResults([]);
                    }
                  }}
                  title={language === 'es' ? 'Limpiar búsqueda' : 'Clear search'}
                  aria-label={language === 'es' ? 'Limpiar búsqueda' : 'Clear search'}
                  style={{
                    position: 'absolute',
                    right: '0.3rem',
                    top: 0,
                    bottom: 0,
                    margin: 'auto 0',
                    background: 'transparent',
                    border: 'none',
                    width: '34px',
                    height: '34px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: 'var(--text-muted)',
                    padding: 0,
                    touchAction: 'manipulation',
                  }}
                >
                  <span
                    style={{
                      width: '20px',
                      height: '20px',
                      borderRadius: '50%',
                      background: 'rgba(148, 163, 184, 0.16)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={13} />
                  </span>
                </button>
              )}
            </div>
            <button type="submit" disabled={isSearching} className="btn-primary" style={{ padding: '0 1rem' }}>
              {isSearching ? '...' : t('searchButton')}
            </button>
          </form>

          {/* Category Tabs */}
          <div className="search-panel-category-tabs" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.35rem', borderBottom: '1px solid var(--border-color)', marginBottom: '0.6rem', paddingBottom: '0.6rem' }}>
              {sortFilterTabs([
                { value: 'all', label: language === 'es' ? 'Todo' : 'All' },
                { value: 'movie', label: language === 'es' ? 'Películas' : 'Movies' },
                { value: 'series', label: language === 'es' ? 'Series' : 'TV Shows' },
                { value: 'anime', label: 'Anime' },
                { value: 'book', label: language === 'es' ? 'Libros' : 'Books' },
                { value: 'comic', label: language === 'es' ? 'Cómics' : 'Comics' },
                { value: 'manga', label: 'Mangas' },
                { value: 'game', label: language === 'es' ? 'Juegos' : 'Games' }
              ], user?.category_order).map(tab => {
                const isSelected = activeSearchTab === tab.value;
                const tabColor = tab.value === 'all' ? 'var(--accent-primary)' : `var(--color-${tab.value})`;
                const tabTextColor = tab.value === 'all' ? 'var(--accent-text, #0f172a)' : `var(--color-text-${tab.value})`;

                return (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => {
                      setActiveSearchTab(tab.value as any);
                      const cleanQ = searchQuery.trim();
                      if (cleanQ && tab.value !== activeSearchTab) {
                        if (
                          cachedAllResultsRef.current.hasAll &&
                          cachedAllResultsRef.current.query === cleanQ &&
                          !rateLimitNotice
                        ) {
                          const allItems = cachedAllResultsRef.current.items;
                          setSearchResults(
                            tab.value === 'all'
                              ? allItems
                              : allItems.filter((it: any) => it.item_type === tab.value)
                          );
                        } else {
                          runSearch(tab.value);
                        }
                      }
                    }}
                    className={`search-panel-cat-btn${tab.value === 'all' ? ' is-all' : ''}`}
                    title={tab.label}
                    aria-label={tab.label}
                    style={{
                      padding: '0.32rem 0.65rem',
                      height: '32px',
                      borderRadius: '999px', border: '1px solid',
                      borderColor: isSelected ? tabColor : 'var(--border-color)',
                      background: isSelected ? tabColor : 'transparent',
                      color: isSelected ? tabTextColor : 'var(--text-secondary)',
                      cursor: 'pointer', fontWeight: 600, fontSize: '0.82rem', whiteSpace: 'nowrap',
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem',
                      flexShrink: 0
                    }}
                  >
                    {getCategoryIcon(tab.value, { size: 15, color: isSelected ? tabTextColor : tabColor })}
                    <span className="search-panel-cat-label">{tab.label}</span>
                  </button>
                );
              })}
          </div>

          <div className="search-panel-results-list" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.75rem', paddingRight: '0.25rem' }}>
            {rateLimitNotice && !isSearching && (
              <div style={{
                padding: '0.65rem 0.8rem',
                borderRadius: '8px',
                background: 'rgba(245, 158, 11, 0.1)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                color: '#f59e0b',
                fontSize: '0.78rem',
                lineHeight: 1.4,
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.5rem'
              }}>
                <Clock size={15} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
                <span>{rateLimitNotice}</span>
              </div>
            )}
            {searchResults.length === 0 && !isSearching && !rateLimitNotice && (
              <p style={{ color: 'var(--text-secondary)', textAlign: 'center', margin: '2rem 0', fontSize: '0.85rem' }}>
                {hasSearched
                  ? (language === 'es' ? 'No se encontraron elementos.' : 'No items found.')
                  : (language === 'es' ? 'Escribe y busca para ver resultados.' : 'Type and search to display results.')}
              </p>
            )}
            {(() => {
              const filtered = activeSearchTab === 'all'
                ? searchResults
                : searchResults.filter(item => {
                    if (activeSearchTab === 'series') return item.item_type === 'series';
                    if (activeSearchTab === 'anime') return item.item_type === 'anime';
                    if (activeSearchTab === 'movie') return item.item_type === 'movie';
                    if (activeSearchTab === 'book') return item.item_type === 'book';
                    if (activeSearchTab === 'comic') return item.item_type === 'comic';
                    if (activeSearchTab === 'manga') return item.item_type === 'manga';
                    if (activeSearchTab === 'game') return item.item_type === 'game';
                    return true;
                  });
              
              if (filtered.length === 0 && searchResults.length > 0) {
                return (
                  <p style={{ color: 'var(--text-secondary)', textAlign: 'center', margin: '2rem 0', fontSize: '0.85rem' }}>
                    {language === 'es' ? 'No se encontraron elementos.' : 'No items found.'}
                  </p>
                );
              }
              
              return filtered.map((media) => {
                const isAlreadyAdded = media.external_id && (addedIds.includes(media.external_id) || (media.cv_id && addedIds.includes(media.cv_id)));
                const isComicIssue = media.item_type === 'comic' && (String(media.external_id || '').startsWith('cv_issue_') || String(media.external_id || '').startsWith('metron_issue_') || media.badge === 'issue' || media.badge === 'número' || media.badge === 'numero');
                const isComicVolume = media.item_type === 'comic' && !isComicIssue;
                const hasExpandBtn = media.item_type === 'series' || media.item_type === 'anime' || media.item_type === 'book' || media.item_type === 'manga' || isComicVolume;
                const displayTitle = isComicVolume ? media.title.replace(/\s*\(\d{4}\)$/, '') : media.title;
                
                return (
                  <div
                    key={media.external_id}
                    className="search-panel-result-card"
                    style={{
                      display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.75rem',
                      background: 'var(--bg-secondary)', border: '1px solid var(--border-color)',
                      borderRadius: '8px', textAlign: 'left'
                    }}
                  >
                    <div className="search-panel-result-top" style={{ display: 'flex', gap: '0.7rem', alignItems: 'center' }}>
                      {media.image_url && (
                        <img
                          src={media.image_url}
                          alt={media.title}
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          onClick={() => setZoomedImage(media.image_url)}
                          style={{ width: '44px', height: '64px', objectFit: 'cover', borderRadius: '4px', cursor: 'zoom-in', flexShrink: 0 }}
                        />
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <h5
                          title={displayTitle}
                          style={{
                            margin: 0,
                            fontSize: '0.85rem',
                            fontWeight: 700,
                            lineHeight: 1.25,
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                            overflowWrap: 'anywhere',
                          }}
                        >
                          {displayTitle}
                        </h5>
                        {(() => {
                          const dateStr = media.release_date ? formatReleaseDate(media.release_date) : '';
                          const authorStr = media.creator || '';
                          if (!authorStr && !dateStr) return null;
                          return (
                            <div style={{ marginBottom: '0.1rem' }}>
                              {authorStr && (
                                <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={authorStr}>
                                  {authorStr}
                                </span>
                              )}
                              {dateStr && (
                                <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={dateStr}>
                                  {dateStr}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                        <span style={{ fontSize: '0.7rem', color: getCategoryColor(media.item_type), fontWeight: 600 }}>
                          {getCategorySingularLabel(media.item_type, language)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => onSelectItem(media)}
                        className="btn-primary search-panel-add-btn-desktop"
                        style={{
                          padding: '0.32rem 0.68rem',
                          fontSize: '0.74rem',
                          fontWeight: 600,
                          borderRadius: '8px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          flexShrink: 0,
                          background: isAlreadyAdded ? 'rgba(16, 185, 129, 0.15)' : 'var(--accent-primary)',
                          color: isAlreadyAdded ? '#10b981' : 'var(--accent-text, #ffffff)',
                          border: isAlreadyAdded ? '1px solid rgba(16, 185, 129, 0.45)' : 'none',
                          boxShadow: isAlreadyAdded ? 'none' : undefined,
                        }}
                      >
                        {isAlreadyAdded ? <Check size={13} /> : <Plus size={13} />}
                        <span>{isAlreadyAdded ? (language === 'es' ? 'Añadido' : 'Added') : (language === 'es' ? 'Añadir' : 'Add')}</span>
                      </button>
                    </div>

                    <div className={`search-panel-result-actions-bar${hasExpandBtn ? ' has-expand-btn' : ''}`} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      {(media.item_type === 'series' || media.item_type === 'anime') && (() => {
                        const isEpsOpen = expandedSeriesId === media.external_id && expandedKind === 'series';
                        return (
                          <button
                            type="button"
                            onClick={() => handleLoadSeriesEpisodes(media.external_id)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.28rem',
                              padding: '0.22rem 0.6rem',
                              borderRadius: '999px',
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              border: isEpsOpen
                                ? '1px solid var(--accent-primary)'
                                : '1px solid color-mix(in srgb, var(--accent-primary) 40%, transparent)',
                              background: isEpsOpen
                                ? 'color-mix(in srgb, var(--accent-primary) 20%, transparent)'
                                : 'color-mix(in srgb, var(--accent-primary) 10%, transparent)',
                              color: 'var(--accent-primary)',
                              transition: 'all 0.15s ease',
                            }}
                          >
                            <ListVideo size={12} />
                            <span>
                              {isEpsOpen
                                ? (language === 'es' ? 'Ocultar episodios' : 'Hide episodes')
                                : (language === 'es' ? 'Ver episodios' : 'View episodes')}
                            </span>
                            {isEpsOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          </button>
                        );
                      })()}

                      {(media.item_type === 'book' || media.item_type === 'manga') && (() => {
                        const isBookOpen = expandedBookId === media.external_id;
                        const isManga = media.item_type === 'manga';
                        const chAccent = isManga ? 'var(--color-manga, #3b82f6)' : 'var(--color-book, #10b981)';
                        return (
                          <button
                            type="button"
                            onClick={() => setExpandedBookId(isBookOpen ? null : media.external_id)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.28rem',
                              padding: '0.22rem 0.6rem',
                              borderRadius: '999px',
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              border: isBookOpen
                                ? `1px solid ${chAccent}`
                                : `1px solid color-mix(in srgb, ${chAccent} 40%, transparent)`,
                              background: isBookOpen
                                ? `color-mix(in srgb, ${chAccent} 20%, transparent)`
                                : `color-mix(in srgb, ${chAccent} 10%, transparent)`,
                              color: chAccent,
                              transition: 'all 0.15s ease',
                            }}
                          >
                            <BookOpen size={12} />
                            <span>
                              {isBookOpen
                                ? (language === 'es' ? 'Ocultar capítulos' : 'Hide chapters')
                                : (language === 'es' ? 'Capítulos' : 'Chapters')}
                            </span>
                            {isBookOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          </button>
                        );
                      })()}

                      {media.item_type === 'comic' &&
                        !String(media.external_id || '').startsWith('cv_issue_') &&
                        !String(media.external_id || '').startsWith('metron_issue_') && (() => {
                          const isIssuesOpen = expandedSeriesId === media.external_id && expandedKind === 'comic';
                          return (
                            <button
                              type="button"
                              onClick={() => handleLoadComicIssues(media.external_id)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.28rem',
                                padding: '0.22rem 0.6rem',
                                borderRadius: '999px',
                                fontSize: '0.72rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                border: isIssuesOpen
                                  ? '1px solid var(--accent-primary)'
                                  : '1px solid color-mix(in srgb, var(--accent-primary) 40%, transparent)',
                                background: isIssuesOpen
                                  ? 'color-mix(in srgb, var(--accent-primary) 20%, transparent)'
                                  : 'color-mix(in srgb, var(--accent-primary) 10%, transparent)',
                                color: 'var(--accent-primary)',
                                transition: 'all 0.15s ease',
                              }}
                            >
                              <BookOpen size={12} />
                              <span>
                                {isIssuesOpen
                                  ? (language === 'es' ? 'Ocultar números' : 'Hide issues')
                                  : (language === 'es' ? 'Ver números' : 'View issues')}
                              </span>
                              {isIssuesOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                            </button>
                          );
                        })()}

                      <button
                        type="button"
                        onClick={() => onSelectItem(media)}
                        className="btn-primary search-panel-add-btn-mobile"
                        style={{
                          padding: '0.32rem 0.68rem',
                          fontSize: '0.74rem',
                          fontWeight: 600,
                          borderRadius: '8px',
                          alignItems: 'center',
                          gap: '0.25rem',
                          flexShrink: 0,
                          background: isAlreadyAdded ? 'rgba(16, 185, 129, 0.15)' : 'var(--accent-primary)',
                          color: isAlreadyAdded ? '#10b981' : 'var(--accent-text, #ffffff)',
                          border: isAlreadyAdded ? '1px solid rgba(16, 185, 129, 0.45)' : 'none',
                          boxShadow: isAlreadyAdded ? 'none' : undefined,
                        }}
                      >
                        {isAlreadyAdded ? <Check size={13} /> : <Plus size={13} />}
                        <span>{isAlreadyAdded ? (language === 'es' ? 'Añadido' : 'Added') : (language === 'es' ? 'Añadir' : 'Add')}</span>
                      </button>
                    </div>

                    {(media.item_type === 'book' || media.item_type === 'manga') && expandedBookId === media.external_id && (() => {
                      const isManga = media.item_type === 'manga';
                      const chAccent = isManga ? 'var(--color-manga, #3b82f6)' : 'var(--color-book, #10b981)';
                      const knownMangaChapters = isManga ? Math.floor(Number(media.chapters || 0)) : 0;

                      if (isManga && knownMangaChapters > 0) {
                        const filterStr = (mangaChFilterByBook[media.external_id] || '').trim();
                        const limit = mangaChLimitByBook[media.external_id] || 60;
                        const allNums: number[] = [];
                        for (let n = 1; n <= knownMangaChapters; n++) {
                          if (!filterStr || String(n).includes(filterStr)) {
                            allNums.push(n);
                          }
                        }
                        const visibleNums = allNums.slice(0, limit);
                        const remaining = Math.max(0, allNums.length - visibleNums.length);

                        return (
                          <div
                            className="search-panel-child-box"
                            style={{
                              marginTop: '0.55rem',
                              background: 'var(--bg-primary)',
                              border: `1px solid color-mix(in srgb, ${chAccent} 40%, var(--border-color))`,
                              borderRadius: '10px',
                              overflow: 'hidden',
                              display: 'flex',
                              flexDirection: 'column',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.5rem',
                                padding: '0.45rem 0.65rem',
                                borderBottom: '1px solid var(--border-color)',
                                background: 'var(--bg-secondary)',
                              }}
                            >
                              <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                {language === 'es'
                                  ? `Capítulos (1–${knownMangaChapters})`
                                  : `Chapters (1–${knownMangaChapters})`}
                              </span>
                              {knownMangaChapters > 20 && (
                                <input
                                  type="text"
                                  value={filterStr}
                                  onChange={(e) => setMangaChFilterByBook((prev) => ({ ...prev, [media.external_id]: e.target.value }))}
                                  placeholder={language === 'es' ? 'Filtrar nº...' : 'Filter #...'}
                                  className="input-field"
                                  style={{ width: '90px', padding: '0.18rem 0.45rem', fontSize: '0.72rem', minHeight: 'auto' }}
                                />
                              )}
                            </div>

                            <div className="search-panel-child-scroll" style={{ maxHeight: '230px', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                              {visibleNums.map((n, idx) => {
                                const rowKey = `${media.external_id}::${n}`;
                                const chExtId = getBookChapterExternalId(media.external_id, n, 'manga');
                                const isAdded = Boolean(addedChapterKeys[rowKey] || addedIds.includes(chExtId));
                                const rowTitle = mangaChTitlesByKey[rowKey] || '';
                                return (
                                  <div
                                    key={rowKey}
                                    className="search-panel-child-row"
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '0.45rem',
                                      padding: '0.38rem 0.65rem',
                                      borderBottom: idx < visibleNums.length - 1 ? '1px solid var(--border-color)' : 'none',
                                    }}
                                  >
                                    <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-primary)', width: '52px', flexShrink: 0 }}>
                                      {language === 'es' ? `Cap. ${n}` : `Ch. ${n}`}
                                    </span>
                                    <input
                                      type="text"
                                      value={rowTitle}
                                      onChange={(e) => setMangaChTitlesByKey((prev) => ({ ...prev, [rowKey]: e.target.value }))}
                                      placeholder={language === 'es' ? 'Nombre (opcional)' : 'Title (optional)'}
                                      className="input-field"
                                      style={{ flex: 1, minWidth: 0, padding: '0.2rem 0.45rem', fontSize: '0.74rem', minHeight: 'auto' }}
                                    />
                                    <button
                                      type="button"
                                      className="search-panel-child-add-btn"
                                      onClick={() => {
                                        const cleanChTitle = rowTitle.trim();
                                        onSelectItem({
                                          item_type: 'manga',
                                          external_id: chExtId,
                                          title: cleanChTitle ? `${media.title} - Cap. ${n} · ${cleanChTitle}` : `${media.title} - Cap. ${n}`,
                                          image_url: media.image_url,
                                          release_date: media.release_date,
                                          creator: media.creator,
                                          total_chapters: knownMangaChapters,
                                        });
                                        setAddedChapterKeys((prev) => ({ ...prev, [rowKey]: true }));
                                      }}
                                      title={isAdded ? (language === 'es' ? 'Añadido' : 'Added') : (language === 'es' ? 'Añadir capítulo' : 'Add chapter')}
                                      style={{
                                        width: '26px',
                                        height: '26px',
                                        borderRadius: '6px',
                                        border: isAdded ? `1px solid ${chAccent}` : 'none',
                                        background: isAdded ? 'transparent' : chAccent,
                                        color: isAdded ? chAccent : '#ffffff',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                        flexShrink: 0,
                                      }}
                                    >
                                      {isAdded ? <Check size={13} /> : <Plus size={13} />}
                                    </button>
                                  </div>
                                );
                              })}

                              {remaining > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setMangaChLimitByBook((prev) => ({ ...prev, [media.external_id]: limit + 60 }))}
                                  style={{
                                    padding: '0.45rem',
                                    background: 'transparent',
                                    border: 'none',
                                    borderTop: '1px solid var(--border-color)',
                                    color: chAccent,
                                    fontSize: '0.74rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  {language === 'es' ? `Mostrar más (${remaining} restantes)` : `Show more (${remaining} remaining)`}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      }

                      const chNumStr = bookChNumByBook[media.external_id] ?? '1';
                      const chTitleStr = bookChTitleByBook[media.external_id] ?? '';
                      const isFinalCh = Boolean(bookCompletesByBook[media.external_id]);
                      const handleAddBookChapter = () => {
                        const parsed = Number(chNumStr);
                        const finalNum = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
                        const cleanChTitle = chTitleStr.trim();
                        onSelectItem({
                          item_type: media.item_type,
                          external_id: getBookChapterExternalId(media.external_id, finalNum, media.item_type),
                          title: cleanChTitle ? `${media.title} - Cap. ${finalNum} · ${cleanChTitle}` : `${media.title} - Cap. ${finalNum}`,
                          image_url: media.image_url,
                          release_date: media.release_date,
                          creator: media.creator,
                          completes_book: isFinalCh,
                        });
                        setBookChNumByBook((prev) => ({ ...prev, [media.external_id]: String(finalNum + 1) }));
                        setBookChTitleByBook((prev) => ({ ...prev, [media.external_id]: '' }));
                        setBookCompletesByBook((prev) => ({ ...prev, [media.external_id]: false }));
                      };
                      return (
                        <div
                          style={{
                            marginTop: '0.55rem',
                            padding: '0.6rem 0.65rem',
                            background: 'var(--bg-primary)',
                            border: `1px solid color-mix(in srgb, ${chAccent} 40%, var(--border-color))`,
                            borderRadius: '10px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.4rem',
                          }}
                        >
                          <div style={{ display: 'flex', flexWrap: 'nowrap', gap: '0.4rem', alignItems: 'center', width: '100%' }}>
                            <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', fontWeight: 600, flexShrink: 0 }}>
                              {language === 'es' ? 'Cap.' : 'Ch.'}
                            </span>
                            <input
                              type="number"
                              min={1}
                              step={1}
                              value={chNumStr}
                              onChange={(e) => setBookChNumByBook((prev) => ({ ...prev, [media.external_id]: e.target.value }))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddBookChapter();
                                }
                              }}
                              className="input-field"
                              style={{ width: '58px', padding: '0.25rem 0.4rem', fontSize: '0.78rem', flexShrink: 0, minHeight: 'auto' }}
                            />
                            <input
                              type="text"
                              value={chTitleStr}
                              onChange={(e) => setBookChTitleByBook((prev) => ({ ...prev, [media.external_id]: e.target.value }))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddBookChapter();
                                }
                              }}
                              placeholder={language === 'es' ? 'Nombre (opcional)' : 'Title (optional)'}
                              className="input-field"
                              style={{ flex: 1, minWidth: 0, padding: '0.25rem 0.45rem', fontSize: '0.78rem', minHeight: 'auto' }}
                            />
                            <button
                              type="button"
                              onClick={handleAddBookChapter}
                              title={language === 'es' ? 'Añadir capítulo' : 'Add chapter'}
                              style={{
                                width: '26px',
                                height: '26px',
                                borderRadius: '6px',
                                border: 'none',
                                background: chAccent,
                                color: isManga ? '#ffffff' : '#0f172a',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                flexShrink: 0,
                              }}
                            >
                              <Plus size={13} />
                            </button>
                          </div>
                          <label
                            style={{
                              width: '100%',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              fontSize: '0.74rem',
                              color: isFinalCh ? chAccent : 'var(--text-secondary)',
                              cursor: 'pointer',
                              userSelect: 'none',
                              marginTop: '0.1rem',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={isFinalCh}
                              onChange={(e) => setBookCompletesByBook((prev) => ({ ...prev, [media.external_id]: e.target.checked }))}
                              style={{ accentColor: chAccent, cursor: 'pointer', margin: 0 }}
                            />
                            <span>
                              {isManga
                                ? (language === 'es' ? 'Último capítulo (completa el manga)' : 'Final chapter (completes the manga)')
                                : (language === 'es' ? 'Último capítulo (completa el libro)' : 'Final chapter (completes the book)')}
                            </span>
                          </label>
                        </div>
                      );
                    })()}

                    {expandedSeriesId === media.external_id && expandedKind === 'comic' && (
                      <div
                        className="search-panel-child-box"
                        style={{
                          marginTop: '0.6rem',
                          display: 'flex',
                          flexDirection: 'column',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          borderRadius: '10px',
                          overflow: 'hidden',
                        }}
                      >
                        {isLoadingEpisodes ? (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', textAlign: 'center', padding: '1rem 0.75rem' }}>
                            {language === 'es' ? 'Cargando números...' : 'Loading issues...'}
                          </div>
                        ) : expandedEpisodes.length === 0 ? (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', textAlign: 'center', padding: '1rem 0.75rem' }}>
                            {language === 'es' ? 'No hay números disponibles.' : 'No issues available.'}
                          </div>
                        ) : (
                          <>
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                padding: '0.5rem 0.65rem',
                                borderBottom: '1px solid var(--border-color)',
                                background: 'var(--bg-secondary)',
                              }}
                            >
                              <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                {language === 'es'
                                  ? `Números (${expandedEpisodes.length})`
                                  : `Issues (${expandedEpisodes.length})`}
                              </span>
                            </div>

                            <div style={{ maxHeight: '230px', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                              {expandedEpisodes.map((issue, idx) => {
                                const issueNumStr =
                                  issue.issue_number !== null && issue.issue_number !== undefined && String(issue.issue_number).trim() !== ''
                                    ? String(issue.issue_number).trim()
                                    : String(issue.episode_number ?? idx + 1);
                                const rawName = String(issue.name || '').trim();
                                const baseMediaTitle = String(media.title || '').replace(/\s*\(\d{4}\)\s*$/, '').trim().toLowerCase();
                                const rawNameLower = rawName.toLowerCase();
                                const rawNameWithoutYear = rawNameLower.replace(/\s*\(\d{4}\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
                                const isRedundantIssueName =
                                  !rawName ||
                                  rawName === `#${issueNumStr}` ||
                                  rawNameLower === `issue #${issueNumStr}` ||
                                  rawNameLower === `número #${issueNumStr}` ||
                                  (baseMediaTitle && rawNameWithoutYear === `${baseMediaTitle} #${issueNumStr}`) ||
                                  (baseMediaTitle && rawNameLower.includes(baseMediaTitle) && rawNameLower.includes(`#${issueNumStr}`));
                                const hasDistinctTitle = !isRedundantIssueName;
                                const displayIssueTitle = hasDistinctTitle
                                  ? rawName
                                  : `${media.title} #${issueNumStr}`;
                                const fullTitle = hasDistinctTitle
                                  ? `${media.title} #${issueNumStr} - ${rawName}`
                                  : `${media.title} #${issueNumStr}`;
                                const extId = issue.external_id;
                                const isIssueAdded = addedIds.includes(extId);

                                return (
                                  <div
                                    key={extId || issue.id || idx}
                                    className="search-panel-child-row"
                                    style={{
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      gap: '0.55rem',
                                      padding: '0.45rem 0.65rem',
                                      borderBottom: idx < expandedEpisodes.length - 1 ? '1px solid var(--border-color)' : 'none',
                                    }}
                                  >
                                    {issue.still_path && (() => {
                                      const issueKey = String(issue.id || issue.external_id || issue.still_path);
                                      const issueBlurred = Boolean(canUseComicAntiSpoiler(user) && user?.blur_unread_comics && !revealedIssueCovers[issueKey]);
                                      return (
                                        <div
                                          onClick={(e) => {
                                            if (issueBlurred) {
                                              e.stopPropagation();
                                              setRevealedIssueCovers((prev) => ({ ...prev, [issueKey]: true }));
                                            }
                                          }}
                                          title={issueBlurred ? (language === 'es' ? 'Clic para revelar portada' : 'Click to reveal cover') : undefined}
                                          style={{
                                            width: '24px',
                                            height: '36px',
                                            borderRadius: '3px',
                                            overflow: 'hidden',
                                            flexShrink: 0,
                                            cursor: issueBlurred ? 'pointer' : 'default',
                                          }}
                                        >
                                          <img
                                            src={issue.still_path}
                                            alt=""
                                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                            style={{
                                              width: '100%',
                                              height: '100%',
                                              objectFit: 'cover',
                                              display: 'block',
                                              filter: issueBlurred ? 'blur(6px)' : 'none',
                                              transform: issueBlurred ? 'scale(1.15)' : 'scale(1)',
                                              transition: 'filter 0.2s ease, transform 0.2s ease',
                                            }}
                                          />
                                        </div>
                                      );
                                    })()}
                                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.12rem' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0 }}>
                                        <span
                                          style={{
                                            fontSize: '0.68rem',
                                            fontWeight: 700,
                                            color: 'var(--accent-primary)',
                                            background: 'color-mix(in srgb, var(--accent-primary) 12%, transparent)',
                                            padding: '0.06rem 0.35rem',
                                            borderRadius: '4px',
                                            flexShrink: 0,
                                          }}
                                        >
                                          #{issueNumStr}
                                        </span>
                                        <span
                                          style={{
                                            fontSize: '0.78rem',
                                            fontWeight: 600,
                                            color: 'var(--text-primary)',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                          }}
                                          title={displayIssueTitle}
                                        >
                                          {displayIssueTitle}
                                        </span>
                                      </div>
                                      {issue.air_date && (
                                        <span style={{ fontSize: '0.67rem', color: 'var(--text-muted)' }}>
                                          {formatReleaseDate(issue.air_date)}
                                        </span>
                                      )}
                                    </div>

                                    <button
                                      type="button"
                                      className="search-panel-child-add-btn"
                                      onClick={() => onSelectItem({
                                        item_type: 'comic',
                                        external_id: extId,
                                        title: fullTitle,
                                        image_url: issue.still_path || media.image_url,
                                        release_date: issue.air_date || media.release_date,
                                        creator: media.creator,
                                      })}
                                      title={isIssueAdded ? (language === 'es' ? 'Añadido' : 'Added') : (language === 'es' ? 'Añadir número' : 'Add issue')}
                                      style={{
                                        width: '26px',
                                        height: '26px',
                                        borderRadius: '6px',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                        flexShrink: 0,
                                        background: isIssueAdded ? 'transparent' : 'var(--color-comic, #f87171)',
                                        color: isIssueAdded ? 'var(--color-comic, #f87171)' : '#0f172a',
                                        border: isIssueAdded ? '1px solid var(--color-comic, #f87171)' : 'none',
                                        transition: 'all 0.15s ease',
                                      }}
                                    >
                                      {isIssueAdded ? <Check size={13} /> : <Plus size={13} />}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {expandedSeriesId === media.external_id && expandedKind === 'series' && (
                      <div
                        className="search-panel-child-box"
                        style={{
                          marginTop: '0.6rem',
                          display: 'flex',
                          flexDirection: 'column',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          borderRadius: '10px',
                          overflow: 'hidden',
                        }}
                      >
                        {isLoadingEpisodes ? (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', textAlign: 'center', padding: '1rem 0.75rem' }}>
                            {language === 'es' ? 'Cargando episodios...' : 'Loading episodes...'}
                          </div>
                        ) : expandedEpisodes.length === 0 ? (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', textAlign: 'center', padding: '1rem 0.75rem' }}>
                            {language === 'es' ? 'No hay episodios disponibles.' : 'No episodes available.'}
                          </div>
                        ) : (() => {
                          const sortedSeasons = Array.from(new Set(expandedEpisodes.map(ep => ep.season_number))).sort((a: any, b: any) => {
                            if (a === 0) return 1;
                            if (b === 0) return -1;
                            return a - b;
                          }) as number[];
                          const seasonEps = expandedEpisodes.filter(ep => ep.season_number === selectedSeason);
                          const seasonIds = seasonEps.map(ep => `tvm-ep-${ep.id}`);
                          const seasonExtId = selectedSeason === 0 ? `extras-${media.external_id}` : `season-${media.external_id}-${selectedSeason}`;
                          const isSeasonAdded = addedIds.includes(seasonExtId) || (seasonIds.length > 0 && seasonIds.every(id => addedIds.includes(id)));
                          const seasonLabel = selectedSeason === 0 ? 'Extras' : `${language === 'es' ? 'Temporada' : 'Season'} ${selectedSeason}`;

                          return (
                            <>
                              {/* Fixed Season Header Bar */}
                              <div
                                className="search-panel-season-header"
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: '0.5rem',
                                  padding: '0.55rem 0.65rem',
                                  borderBottom: '1px solid var(--border-color)',
                                  background: 'var(--bg-secondary)',
                                  flexWrap: 'wrap',
                                }}
                              >
                                {!isMobileView ? (
                                  <select
                                    value={selectedSeason}
                                    onChange={(e) => setSelectedSeason(parseInt(e.target.value, 10))}
                                    aria-label={language === 'es' ? 'Seleccionar temporada' : 'Select season'}
                                    style={{
                                      flex: '1 1 130px',
                                      minWidth: 0,
                                      padding: '0.35rem 0.6rem',
                                      fontSize: '0.78rem',
                                      fontWeight: 600,
                                      background: 'var(--bg-primary)',
                                      border: '1px solid var(--border-color)',
                                      color: 'var(--text-primary)',
                                      borderRadius: '8px',
                                      cursor: 'pointer',
                                      outline: 'none',
                                    }}
                                  >
                                    {sortedSeasons.map((season) => {
                                      const count = expandedEpisodes.filter(ep => ep.season_number === season).length;
                                      const label = season === 0
                                        ? 'Extras'
                                        : `${language === 'es' ? 'Temporada' : 'Season'} ${season}`;
                                      return (
                                        <option key={season} value={season}>
                                          {label} ({count})
                                        </option>
                                      );
                                    })}
                                  </select>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => setSeasonSheetOpen(true)}
                                      style={{
                                        flex: '1 1 130px',
                                        minWidth: 0,
                                        minHeight: '36px',
                                        padding: '0.35rem 0.7rem',
                                        fontSize: '0.82rem',
                                        fontWeight: 600,
                                        background: 'var(--bg-primary)',
                                        border: '1px solid var(--border-color)',
                                        color: 'var(--text-primary)',
                                        borderRadius: '8px',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: '0.4rem',
                                      }}
                                    >
                                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {`${seasonLabel} (${seasonEps.length})`}
                                      </span>
                                      <ChevronDown size={15} style={{ flexShrink: 0 }} />
                                    </button>
                                    {seasonSheetOpen && typeof document !== 'undefined' && createPortal(
                                      <div
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSeasonSheetOpen(false);
                                          setSeasonSheetDragY(0);
                                        }}
                                        style={{
                                          position: 'fixed',
                                          inset: 0,
                                          background: 'rgba(0, 0, 0, 0.64)',
                                          backdropFilter: 'blur(4px)',
                                          WebkitBackdropFilter: 'blur(4px)',
                                          zIndex: 2650,
                                          display: 'flex',
                                          alignItems: 'flex-end',
                                          justifyContent: 'center',
                                        }}
                                      >
                                        <div
                                          onClick={(e) => e.stopPropagation()}
                                          onTouchStart={(e) => {
                                            seasonSheetStartYRef.current = e.touches[0].clientY;
                                          }}
                                          onTouchMove={(e) => {
                                            if (seasonSheetStartYRef.current === null) return;
                                            const dy = Math.max(0, e.touches[0].clientY - seasonSheetStartYRef.current);
                                            if (dy > 0) setSeasonSheetDragY(dy);
                                          }}
                                          onTouchEnd={() => {
                                            if (seasonSheetDragY > 65) {
                                              setSeasonSheetOpen(false);
                                            }
                                            seasonSheetStartYRef.current = null;
                                            setSeasonSheetDragY(0);
                                          }}
                                          style={{
                                            width: '100%',
                                            maxWidth: '480px',
                                            maxHeight: '70vh',
                                            background: (typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light') ? '#f8fafc' : '#111522',
                                            borderTopLeftRadius: '18px',
                                            borderTopRightRadius: '18px',
                                            padding: '0.65rem 1rem calc(1rem + env(safe-area-inset-bottom, 0px))',
                                            borderTop: '1px solid var(--border-color)',
                                            boxShadow: '0 -12px 32px rgba(0, 0, 0, 0.45)',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '0.45rem',
                                            transform: seasonSheetDragY > 0 ? `translateY(${seasonSheetDragY}px)` : 'translateY(0)',
                                            transition: seasonSheetDragY > 0 ? 'none' : 'transform 0.2s ease',
                                          }}
                                        >
                                          <div
                                            style={{
                                              width: '40px',
                                              height: '4px',
                                              borderRadius: '999px',
                                              background: 'var(--border-color)',
                                              margin: '0 auto 0.35rem auto',
                                              flexShrink: 0,
                                            }}
                                          />
                                          <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.2rem', textAlign: 'center', flexShrink: 0 }}>
                                            {language === 'es' ? 'Seleccionar temporada' : 'Select season'}
                                          </div>
                                          <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                                            {sortedSeasons.map((season) => {
                                              const count = expandedEpisodes.filter(ep => ep.season_number === season).length;
                                              const label = season === 0
                                                ? 'Extras'
                                                : `${language === 'es' ? 'Temporada' : 'Season'} ${season}`;
                                              const active = season === selectedSeason;
                                              return (
                                                <button
                                                  key={season}
                                                  type="button"
                                                  onClick={() => {
                                                    setSelectedSeason(season);
                                                    setSeasonSheetOpen(false);
                                                    setSeasonSheetDragY(0);
                                                  }}
                                                  style={{
                                                    width: '100%',
                                                    textAlign: 'left',
                                                    padding: '0.78rem 0.95rem',
                                                    borderRadius: '10px',
                                                    border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                                                    background: active ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'transparent',
                                                    color: active ? 'var(--accent-primary)' : 'var(--text-primary)',
                                                    fontWeight: active ? 700 : 500,
                                                    fontSize: '0.92rem',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    cursor: 'pointer',
                                                  }}
                                                >
                                                  <span>{label} ({count})</span>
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
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectItem({
                                      item_type: media.item_type,
                                      external_id: seasonExtId,
                                      title: `${media.title} - ${seasonLabel}`,
                                      image_url: media.image_url,
                                      description: selectedSeason === 0 ? (language === 'es' ? 'Extras y especiales no canónicos' : 'Extras') : `${language === 'es' ? 'Temporada completa' : 'Full season'}`,
                                      season_episodes: seasonEps,
                                      series_title: media.title,
                                      series_image: media.image_url
                                    });
                                  }}
                                  style={{
                                    padding: '0.36rem 0.7rem',
                                    fontSize: '0.74rem',
                                    fontWeight: 600,
                                    borderRadius: '8px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.28rem',
                                    cursor: 'pointer',
                                    flexShrink: 0,
                                    whiteSpace: 'nowrap',
                                    background: isSeasonAdded ? 'rgba(16, 185, 129, 0.15)' : 'var(--accent-primary)',
                                    color: isSeasonAdded ? '#10b981' : 'var(--accent-text, #ffffff)',
                                    border: isSeasonAdded ? '1px solid rgba(16, 185, 129, 0.45)' : 'none',
                                    transition: 'all 0.15s ease',
                                  }}
                                >
                                  {isSeasonAdded ? <Check size={13} /> : <Plus size={13} />}
                                  <span>
                                    {isSeasonAdded
                                      ? (language === 'es' ? 'Añadida' : 'Added')
                                      : (selectedSeason === 0
                                        ? (language === 'es' ? 'Añadir Extras' : 'Add Extras')
                                        : (language === 'es' ? 'Añadir temp.' : 'Add season'))}
                                  </span>
                                </button>
                              </div>

                              {/* Scrollable Episodes List */}
                              <div style={{ maxHeight: '230px', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                                {seasonEps.map((ep, epIdx) => {
                                  const ep_num = ep.episode_number;
                                  const ep_name = ep.name || (language === 'es' ? 'Sin título' : 'Untitled Episode');
                                  const isSpecial = ep.ep_type === 'significant_special' || ep.is_special;
                                  const isExtra = ep.ep_type === 'insignificant_special' || ep.is_extra || ep.season_number === 0;
                                  const seasonStr = selectedSeason < 10 ? '0' + selectedSeason : selectedSeason;
                                  const epPrefix = isExtra ? `Extra ${ep_num}` : isSpecial ? `[Especial] S${seasonStr}E${ep_num < 10 ? '0' + ep_num : ep_num}` : `S${seasonStr}E${ep_num < 10 ? '0' + ep_num : ep_num}`;
                                  const fullTitle = `${media.title} - ${epPrefix} - ${ep_name}`;
                                  const still = ep.still_path;
                                  const image_url = still ? still : media.image_url;

                                  const ext_id = `tvm-ep-${ep.id}`;
                                  const isEpAdded = addedIds.includes(ext_id);

                                  return (
                                    <div
                                      key={ep.id}
                                      className="search-panel-child-row"
                                      style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        gap: '0.55rem',
                                        padding: '0.45rem 0.65rem',
                                        borderBottom: epIdx < seasonEps.length - 1 ? '1px solid var(--border-color)' : 'none',
                                        transition: 'background-color 0.12s ease',
                                      }}
                                    >
                                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.12rem' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0 }}>
                                          <span
                                            style={{
                                              fontSize: '0.68rem',
                                              fontWeight: 700,
                                              color: 'var(--accent-primary)',
                                              background: 'color-mix(in srgb, var(--accent-primary) 12%, transparent)',
                                              padding: '0.06rem 0.35rem',
                                              borderRadius: '4px',
                                              flexShrink: 0,
                                            }}
                                          >
                                            {isExtra ? `#${ep_num}` : `E${ep_num < 10 ? `0${ep_num}` : ep_num}`}
                                          </span>
                                          {isSpecial && (
                                            <span style={{ fontSize: '0.6rem', padding: '0.06rem 0.32rem', borderRadius: '4px', background: 'rgba(234, 179, 8, 0.2)', color: '#eab308', fontWeight: 700, flexShrink: 0 }}>
                                              {language === 'es' ? 'Especial' : 'Special'}
                                            </span>
                                          )}
                                          {isExtra && (
                                            <span style={{ fontSize: '0.6rem', padding: '0.06rem 0.32rem', borderRadius: '4px', background: 'rgba(156, 163, 175, 0.18)', color: 'var(--text-secondary)', fontWeight: 700, flexShrink: 0 }}>
                                              Extra
                                            </span>
                                          )}
                                          <span
                                            style={{
                                              fontSize: '0.78rem',
                                              fontWeight: 600,
                                              color: 'var(--text-primary)',
                                              overflow: 'hidden',
                                              textOverflow: 'ellipsis',
                                              whiteSpace: 'nowrap',
                                            }}
                                            title={ep_name}
                                          >
                                            {ep_name}
                                          </span>
                                        </div>
                                        {ep.air_date && (
                                          <span style={{ fontSize: '0.67rem', color: 'var(--text-muted)' }}>
                                            {formatReleaseDate(ep.air_date)}
                                          </span>
                                        )}
                                      </div>

                                      <button
                                        type="button"
                                        className="search-panel-child-add-btn"
                                        onClick={() => onSelectItem({
                                          item_type: media.item_type,
                                          external_id: ext_id,
                                          title: fullTitle,
                                          image_url: image_url,
                                          description: ep.overview
                                        })}
                                        title={isEpAdded ? (language === 'es' ? 'Añadido' : 'Added') : (language === 'es' ? 'Añadir episodio' : 'Add episode')}
                                        style={{
                                          width: '26px',
                                          height: '26px',
                                          borderRadius: '6px',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          cursor: 'pointer',
                                          flexShrink: 0,
                                          background: isEpAdded ? 'transparent' : getCategoryColor(media.item_type),
                                          color: isEpAdded ? getCategoryColor(media.item_type) : '#0f172a',
                                          border: isEpAdded ? `1px solid ${getCategoryColor(media.item_type)}` : 'none',
                                          transition: 'all 0.15s ease',
                                        }}
                                      >
                                        {isEpAdded ? <Check size={13} /> : <Plus size={13} />}
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>
        </>
      ) : (
        <form className="search-panel-manual-form" onSubmit={handleManualAdd} style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1 }}>
          <div className="form-group">
            <label className="form-label">
              {language === 'es' ? 'Tipo de obra' : 'Media Type'} <span style={{ color: 'var(--accent-primary)' }}>*</span>
            </label>
            <div className="search-panel-manual-types" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', width: '100%' }}>
              {(['movie', 'series', 'anime', 'book', 'comic', 'manga', 'game', 'custom'] as const).map((typeKey) => {
                const isSelected = manualType === typeKey;
                const catColor = typeKey === 'custom' ? 'var(--color-guide, #2DD4BF)' : getCategoryColor(typeKey);
                const label = typeKey === 'custom'
                  ? (language === 'es' ? 'Otro' : 'Custom')
                  : getCategorySingularLabel(typeKey, language);
                return (
                  <button
                    key={typeKey}
                    type="button"
                    onClick={() => setManualType(typeKey)}
                    style={{
                      flex: '1 1 auto',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.35rem',
                      padding: '0.38rem 0.65rem',
                      whiteSpace: 'nowrap',
                      borderRadius: '999px',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      border: `1px solid ${isSelected ? catColor : 'var(--border-color)'}`,
                      background: isSelected
                        ? `color-mix(in srgb, ${catColor} 20%, transparent)`
                        : 'var(--bg-secondary)',
                      color: isSelected ? catColor : 'var(--text-secondary)',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {typeKey !== 'custom' && getCategoryIcon(typeKey, { size: 13 })}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">{language === 'es' ? 'Título del elemento' : 'Item title'} <span style={{ color: 'var(--accent-primary)' }}>*</span></label>
            <input
              type="text"
              required
              className="input-field"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              placeholder={language === 'es' ? 'Ej. Mi Serie Favorita' : 'e.g. My Favorite Series'}
            />
          </div>
          <div className="form-group search-panel-manual-desc-group" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">{language === 'es' ? 'Descripción (opcional)' : 'Description (optional)'}</label>
            <textarea
              className="input-field search-panel-manual-textarea"
              value={manualDescription}
              onChange={(e) => setManualDescription(e.target.value)}
              style={{ flex: 1, resize: 'none' }}
              placeholder={language === 'es' ? 'Detalles sobre este elemento...' : 'Details about this item...'}
            />
          </div>
          <button type="submit" className="btn-primary search-panel-manual-submit" style={{ width: '100%', padding: '0.75rem' }}>
            {language === 'es' ? 'Añadir manualmente' : 'Add manually'}
          </button>
        </form>
      )}
    </div>
  );
};
