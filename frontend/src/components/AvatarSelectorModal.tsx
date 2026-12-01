import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../api/client';
import { Search, X, Check, User as UserIcon } from 'lucide-react';
import { getOrderedCategories, getCategoryIcon } from '../utils/categoryOrder';
import { PathdLoader } from './PathdLoader';

interface Character {
  name: string;
  image_url: string;
  category: string;
  origin: string;
}

interface AvatarSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentPhotoUrl?: string | null;
  isPro?: boolean;
  onAvatarUpdated: (newUrl: string | null) => void;
}

// Client-side session cache for instant character searches
const avatarClientCache = new Map<string, Character[]>();

export const AvatarSelectorModal: React.FC<AvatarSelectorModalProps> = ({
  isOpen,
  onClose,
  currentPhotoUrl,
  onAvatarUpdated,
}) => {
  const { language, t } = useTranslation();
  const { user, refreshProfile } = useAuth();
  const isEs = language === 'es';

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | 'movie' | 'series' | 'anime' | 'book' | 'comic' | 'manga' | 'game' | 'music'>('all');
  const [results, setResults] = useState<Character[]>([]);
  const [visibleCount, setVisibleCount] = useState<number>(24);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMoreComics, setIsLoadingMoreComics] = useState(false);
  const [noMoreComics, setNoMoreComics] = useState(false);
  const [selectedUrl, setSelectedUrl] = useState<string | null>(currentPhotoUrl || null);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');


  // Race condition prevention
  const activeRequestIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const fetchCharacters = async (searchTerm: string) => {
    const trimmed = searchTerm.trim().toLowerCase();
    setNoMoreComics(false);

    const currentRequestId = ++activeRequestIdRef.current;

    // Abort previous in-flight request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    // Instant cache hit
    if (avatarClientCache.has(trimmed)) {
      const cached = avatarClientCache.get(trimmed)!;
      setResults(cached);
      setVisibleCount(24);
      const initialComics = cached.filter(c => c.category === 'comic').length;
      if (initialComics < 4) setNoMoreComics(true);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setErrorMsg('');
    try {
      const res = await apiClient.get('/users/characters/search', {
        params: { query: searchTerm.trim() },
        signal: controller.signal,
      });

      const loaded: Character[] = (res.data || []).filter((c: Character) => c.category !== 'music');

      // Save in cache
      if (res.data) {
        avatarClientCache.set(trimmed, loaded);
      }

      // Only update state if this is still the latest active request
      if (currentRequestId === activeRequestIdRef.current) {
        setResults(loaded);
        setVisibleCount(24);
        const comicCount = loaded.filter(c => c.category === 'comic').length;
        if (comicCount < 4) setNoMoreComics(true);
        setIsLoading(false);
      }
    } catch (err: any) {
      if (err.name === 'CanceledError' || err.name === 'AbortError' || err.code === 'ERR_CANCELED') {
        return;
      }
      if (currentRequestId === activeRequestIdRef.current) {
        console.error('Character search error:', err);
        setIsLoading(false);
      }
    }
  };

  const handleLoadMoreComics = async () => {
    if (isLoadingMoreComics || noMoreComics) return;
    setIsLoadingMoreComics(true);
    try {
      const currentComicCount = results.filter(c => c.category === 'comic').length;
      const res = await apiClient.get('/users/characters/search', {
        params: {
          query: query.trim(),
          category: 'comic',
          offset: currentComicCount,
          limit: 4,
        },
      });
      const newItems: Character[] = res.data || [];
      if (newItems.length < 4) {
        setNoMoreComics(true);
      }
      if (newItems.length > 0) {
        setResults(prev => {
          const existingUrls = new Set(prev.map(p => p.image_url));
          const existingNames = new Set(prev.map(p => p.name.toLowerCase()));
          const dedupedNew = newItems.filter(
            item => !existingUrls.has(item.image_url) && !existingNames.has(item.name.toLowerCase())
          );
          if (dedupedNew.length === 0) {
            setNoMoreComics(true);
            return prev;
          }
          return [...prev, ...dedupedNew];
        });
        setVisibleCount(prev => prev + newItems.length);
      }
    } catch (err) {
      console.error('Error fetching more comic characters:', err);
    } finally {
      setIsLoadingMoreComics(false);
    }
  };

  // Initial popular character suggestions when opening
  useEffect(() => {
    if (!isOpen) return;
    const originalStyle = window.getComputedStyle(document.body).overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalStyle;
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setSelectedUrl(currentPhotoUrl || null);
      setErrorMsg('');
      setQuery('');
      fetchCharacters('');
    } else {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    }
  }, [isOpen]);

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    fetchCharacters(query);
  };

  const handleClearSearch = () => {
    setQuery('');
    fetchCharacters('');
  };



  const handleSaveAvatar = async () => {

    setIsSaving(true);
    setErrorMsg('');
    try {
      await apiClient.put('/users/me/avatar', { photo_url: selectedUrl });
      await refreshProfile();
      onAvatarUpdated(selectedUrl);
      onClose();
    } catch (err: any) {
      setErrorMsg(
        err.response?.data?.detail ||
          (isEs
            ? 'Error al actualizar avatar.'
            : 'Failed to update avatar.')
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetToDefault = async () => {
    setIsSaving(true);
    setErrorMsg('');
    try {
      await apiClient.put('/users/me/avatar', { photo_url: null });
      await refreshProfile();
      onAvatarUpdated(null);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.detail || 'Error resetting avatar.');
    } finally {
      setIsSaving(false);
    }
  };


  const isBackdropMouseDownRef = useRef(false);

  if (!isOpen) return null;

  return (
    <div
      onMouseDown={(e) => {
        isBackdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && isBackdropMouseDownRef.current) {
          onClose();
        }
        isBackdropMouseDownRef.current = false;
      }}
      className="avatar-selector-modal-overlay customize-selector-modal-overlay"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'var(--modal-backdrop-bg, rgba(0, 0, 0, 0.75))',
        backdropFilter: 'blur(var(--modal-backdrop-blur, 6px))',
        WebkitBackdropFilter: 'blur(var(--modal-backdrop-blur, 6px))',
        zIndex: 2000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card avatar-selector-modal-card customize-selector-modal-card"
        style={{
          width: '100%',
          maxWidth: '640px',
          height: 'min(640px, 90vh)',
          display: 'flex',
          flexDirection: 'column',
          padding: '1.75rem',
          borderRadius: '20px',
          gap: '1.25rem',
          boxShadow: 'var(--card-shadow, 0 25px 50px rgba(0,0,0,0.4))',
          overflow: 'hidden',
        }}
      >

        {/* Header */}
        <div className="customize-modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div
              style={{
                display: 'inline-flex',
                padding: '0.5rem',
                borderRadius: '10px',
                background: 'rgba(124, 58, 237, 0.15)',
                color: 'var(--accent-primary)',
              }}
            >
              <UserIcon size={20} />
            </div>

            <div>
              <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 700 }}>
                {isEs ? 'Imagen de perfil' : 'Profile Picture'}
              </h2>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {isEs
                  ? 'Elige tu personaje favorito para tu imagen de perfil'
                  : 'Choose your favorite character for your profile picture'}
              </span>
            </div>
          </div>


          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '0.35rem',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Search Input & Submit Button */}
        <form className="customize-modal-search" onSubmit={handleSearchSubmit} style={{ display: 'flex', gap: '0.75rem', width: '100%' }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <input
              type="search"
              enterKeyHint="search"
              className="input-field"
              placeholder={isEs ? 'Buscar personaje...' : 'Search character...'}
              value={query}
              onChange={(e) => {
                const val = e.target.value;
                setQuery(val);
                if (val.trim() === '') {
                  fetchCharacters('');
                }
              }}
              style={{
                paddingLeft: '2.5rem',
                paddingRight: query ? '2.5rem' : '1rem',
                width: '100%',
                boxSizing: 'border-box'
              }}
              autoFocus
            />
            <Search
              size={16}
              color="var(--text-muted)"
              style={{
                position: 'absolute',
                left: '1rem',
                top: '50%',
                transform: 'translateY(-50%)',
                pointerEvents: 'none'
              }}
            />
            {query && (
              <button
                type="button"
                onClick={handleClearSearch}
                title={isEs ? 'Limpiar búsqueda' : 'Clear search'}
                aria-label={isEs ? 'Limpiar búsqueda' : 'Clear search'}
                style={{
                  position: 'absolute',
                  right: '0.75rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: 'none',
                  borderRadius: '50%',
                  width: '22px',
                  height: '22px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: 'var(--text-muted)',
                  padding: 0,
                  transition: 'background 0.2s, color 0.2s'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(255, 255, 255, 0.25)';
                  e.currentTarget.style.color = '#ffffff';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)';
                  e.currentTarget.style.color = 'var(--text-muted)';
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <button
            type="submit"
            className="btn-primary home-desktop-only"
            style={{
              padding: '0 1.75rem',
              height: '42px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.9rem',
              fontWeight: 600,
              flexShrink: 0
            }}
          >
            {isEs ? 'Buscar' : 'Search'}
          </button>
        </form>

        {/* Category Filters */}
        {(() => {
          const ordered = getOrderedCategories(user?.category_order);
          const allCategories = ['all', ...ordered] as const;

          return (
            <div className="customize-modal-categories" style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
              {allCategories.map(cat => {
                const isSelected = selectedCategory === cat;
                const catColor = cat === 'all' ? 'var(--accent-primary)' : `var(--color-${cat})`;
                const catTextColor = cat === 'all' ? '#ffffff' : `var(--color-text-${cat})`;

                const getLabel = () => {
                  switch (cat) {
                    case 'all': return isEs ? 'Todo' : 'All';
                    case 'movie': return isEs ? 'Películas' : 'Movies';
                    case 'series': return isEs ? 'Series' : 'TV Shows';
                    case 'anime': return 'Anime';
                    case 'book': return isEs ? 'Libros' : 'Books';
                    case 'comic': return isEs ? 'Cómics' : 'Comics';
                    case 'manga': return 'Manga';
                    case 'game': return isEs ? 'Juegos' : 'Games';
                    case 'music': return isEs ? 'Música' : 'Music';
                    default: return cat;
                  }
                };

                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat as any)}
                    style={{
                      padding: '0.3rem 0.75rem',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      borderRadius: '20px',
                      cursor: 'pointer',
                      border: `1.5px solid ${catColor}`,
                      background: isSelected ? catColor : 'rgba(255, 255, 255, 0.03)',
                      color: isSelected ? (cat === 'all' ? '#ffffff' : catTextColor) : 'var(--text-primary)',
                      boxShadow: isSelected ? `0 0 10px ${catColor}40` : 'none',
                      transition: 'all 0.15s ease',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem'
                    }}
                  >
                    {getCategoryIcon(cat, { size: 13, color: isSelected ? (cat === 'all' ? '#ffffff' : catTextColor) : catColor })}
                    <span>{getLabel()}</span>
                  </button>
                );
              })}
            </div>
          );
        })()}

        {errorMsg && (
          <div
            style={{
              padding: '0.65rem 1rem',
              borderRadius: '8px',
              background: 'rgba(239, 68, 68, 0.15)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              color: '#ef4444',
              fontSize: '0.85rem',
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* Characters Grid / Loading State */}
        <div
          className="customize-modal-results-grid avatar-results-grid"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            display: isLoading ? 'flex' : 'grid',
            justifyContent: isLoading ? 'center' : undefined,
            alignItems: isLoading ? 'center' : undefined,
            gridTemplateColumns: isLoading ? undefined : 'repeat(auto-fill, minmax(110px, 1fr))',
            gridAutoRows: isLoading ? undefined : 'max-content',
            alignContent: isLoading ? undefined : 'start',
            gap: '1rem',
            padding: '0.5rem 0.25rem',
          }}
        >
          {isLoading ? (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '3rem 1rem', width: '100%' }}>
              <PathdLoader size="medium" message={isEs ? 'Buscando personajes...' : 'Searching characters...'} />
            </div>
          ) : (() => {
            const filteredResults = results.filter(ch => selectedCategory === 'all' || ch.category === selectedCategory);

            if (filteredResults.length === 0) {
              return (
                <div
                  style={{
                    gridColumn: '1 / -1',
                    textAlign: 'center',
                    padding: '3rem 1rem',
                    color: 'var(--text-muted)',
                    fontSize: '0.9rem',
                  }}
                >
                  {results.length > 0
                    ? isEs
                      ? 'No se encontraron resultados para la búsqueda en esta categoría.'
                      : 'No results found for your search in this category.'
                    : query.trim().length >= 2
                    ? isEs
                      ? 'No se encontraron resultados para la búsqueda.'
                      : 'No results found for your search.'
                    : isEs
                    ? 'Escribe para buscar personajes y portadas de Películas, Series, Anime, Libros, Cómics, Manga y Juegos.'
                    : 'Type to search characters and covers across Movies, TV Shows, Anime, Books, Comics, Manga, and Games.'}
                </div>
              );
            }

            const itemsToDisplay = filteredResults.slice(0, visibleCount).map((ch, idx) => {
              const isSelected = selectedUrl === ch.image_url;
              return (
                <div
                  key={`${ch.name}-${idx}`}
                  onClick={() => setSelectedUrl(ch.image_url)}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    cursor: 'pointer',
                    padding: '0.5rem',
                    borderRadius: '12px',
                    background: isSelected ? 'rgba(124, 58, 237, 0.2)' : 'rgba(255, 255, 255, 0.03)',
                    border: isSelected
                      ? '2px solid var(--accent-primary)'
                      : '1px solid var(--border-color)',
                    transition: 'all 0.2s ease',
                    transform: isSelected ? 'scale(1.04)' : 'scale(1)',
                  }}
                >

                <div
                  style={{
                    width: '74px',
                    height: '74px',
                    borderRadius: '50%',
                    overflow: 'hidden',
                    position: 'relative',
                    background: 'var(--bg-secondary)',
                    boxShadow: isSelected ? '0 0 15px rgba(124, 58, 237, 0.6)' : 'none',
                  }}
                >
                  <img
                    src={ch.image_url}
                    alt={ch.name}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    loading="lazy"
                  />
                  {isSelected && (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: 'rgba(124, 58, 237, 0.45)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Check size={20} color="white" strokeWidth={3} />
                    </div>
                  )}
                </div>

                <span
                  style={{
                    marginTop: '0.45rem',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    textAlign: 'center',
                    color: 'var(--text-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    width: '100%',
                  }}
                  title={ch.name}
                >
                  {ch.name}
                </span>

                {ch.origin && ch.origin.toLowerCase() !== ch.name.toLowerCase() && (
                  <span
                    style={{
                      fontSize: '0.7rem',
                      color: 'var(--text-muted)',
                      textAlign: 'center',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      width: '100%',
                    }}
                    title={ch.origin}
                  >
                    {ch.origin}
                  </span>
                )}

                {selectedCategory === 'all' && (() => {
                  const getCategoryLabel = () => {
                    switch (ch.category) {
                      case 'series': return isEs ? 'Serie' : 'TV Show';
                      case 'movie': return isEs ? 'Película' : 'Movie';
                      case 'anime': return 'Anime';
                      case 'comic': return isEs ? 'Cómic' : 'Comic';
                      case 'manga': return 'Manga';
                      case 'book': return isEs ? 'Libro' : 'Book';
                      case 'game': return isEs ? 'Juego' : 'Game';
                      case 'music': return isEs ? 'Música' : 'Music';
                      default: return isEs ? 'Serie' : 'TV Show';
                    }
                  };
                  return (
                    <span
                      className={`tag-badge tag-${ch.category || 'series'}`}
                      style={{
                        marginTop: '0.25rem',
                        fontSize: '0.62rem',
                        padding: '0.1rem 0.45rem',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                      }}
                    >
                      {getCategoryLabel()}
                    </span>
                  );
                })()}
              </div>
            );
          });

          const hasMore = filteredResults.length > visibleCount;
          const showLoadMoreComics = !hasMore && !noMoreComics && query.trim().length >= 2 && (selectedCategory === 'comic' || selectedCategory === 'all');

          return (
            <>
              {itemsToDisplay}
              {hasMore && (
                <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'center', padding: '1rem 0' }}>
                  <button
                    type="button"
                    onClick={() => setVisibleCount(prev => prev + 24)}
                    className="secondary-button"
                    style={{
                      padding: '0.6rem 1.5rem',
                      borderRadius: '10px',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-secondary)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {isEs ? 'Mostrar más avatares' : 'Load more avatars'} ({filteredResults.length - visibleCount} {isEs ? 'más' : 'more'})
                  </button>
                </div>
              )}
              {showLoadMoreComics && (
                <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'center', padding: '1rem 0' }}>
                  <button
                    type="button"
                    disabled={isLoadingMoreComics}
                    onClick={handleLoadMoreComics}
                    className="secondary-button"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.6rem 1.5rem',
                      borderRadius: '10px',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                      cursor: isLoadingMoreComics ? 'default' : 'pointer',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-secondary)',
                      color: 'var(--text-primary)',
                      opacity: isLoadingMoreComics ? 0.7 : 1,
                    }}
                  >
                    {isLoadingMoreComics ? (
                      <span>{isEs ? 'Cargando...' : 'Loading...'}</span>
                    ) : (
                      <span>{isEs ? 'Mostrar más...' : 'Show more...'}</span>
                    )}
                  </button>
                </div>
              )}
            </>
          );
        })()}
        </div>





        {/* Footer Actions */}
        <div
          className="customize-modal-footer"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            paddingTop: '1rem',
            borderTop: '1px solid var(--border-color)',
            flexWrap: 'wrap',
          }}
        >
          {currentPhotoUrl ? (
            <button
              onClick={handleResetToDefault}
              disabled={isSaving}
              className="btn-secondary"
              style={{ padding: '0.5rem 0.85rem', fontSize: '0.82rem' }}
            >
              <UserIcon size={14} style={{ marginRight: '0.35rem' }} />
              {isEs ? 'Restablecer por defecto' : 'Reset to default'}
            </button>
          ) : (
            <div />
          )}

          <div style={{ display: 'flex', gap: '0.75rem', marginLeft: 'auto', alignItems: 'center' }}>
            <button
              onClick={onClose}
              className="btn-secondary"
              style={{ padding: '0.55rem 1.15rem', fontSize: '0.88rem' }}
            >
              {isEs ? 'Cancelar' : 'Cancel'}
            </button>
            <button
              onClick={handleSaveAvatar}
              disabled={isSaving || !selectedUrl || selectedUrl === currentPhotoUrl}
              className="btn-primary"
              style={{
                padding: '0.55rem 1.35rem',
                fontSize: '0.88rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
              }}
            >
              <Check size={16} />
              {isSaving
                ? isEs
                  ? 'Guardando...'
                  : 'Saving...'
                : isEs
                ? 'Guardar'
                : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
export default AvatarSelectorModal;
