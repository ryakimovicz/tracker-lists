import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiClient } from '../api/client';
import { Search, X, Check, Monitor, Trash2, Sparkles, Lock } from 'lucide-react';
import { getOrderedCategories, getCategoryIcon } from '../utils/categoryOrder';
import { PathdLoader } from './PathdLoader';
import { hasPremiumBadge, isCategoryInPlan } from '../utils/planPermissions';

interface BackgroundItem {
  title: string;
  image_url: string;
  category: string;
  origin: string;
}

interface BackgroundSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentBackgroundUrl?: string | null;
  onBackgroundUpdated: (newUrl: string | null) => void;
  mode?: 'profile' | 'guide';
}

// Client-side session cache for instant subsequent searches
const backgroundClientCache = new Map<string, BackgroundItem[]>();

export const BackgroundSelectorModal: React.FC<BackgroundSelectorModalProps> = ({
  isOpen,
  onClose,
  currentBackgroundUrl,
  onBackgroundUpdated,
  mode = 'profile',
}) => {
  const { language, t } = useTranslation();
  const { user, refreshProfile } = useAuth();
  const { resolvedTheme } = useTheme();
  const isEs = language === 'es';
  const isLight = resolvedTheme === 'light';

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | 'movie' | 'series' | 'anime' | 'book' | 'comic' | 'manga' | 'game' | 'music'>('all');

  const [results, setResults] = useState<BackgroundItem[]>([]);
  const [visibleCount, setVisibleCount] = useState<number>(24);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedUrl, setSelectedUrl] = useState<string | null>(currentBackgroundUrl || null);
  const [selectedItemCategory, setSelectedItemCategory] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Race condition prevention
  const activeRequestIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const fetchBackgrounds = async (searchTerm: string) => {
    const trimmed = searchTerm.trim().toLowerCase();

    const currentRequestId = ++activeRequestIdRef.current;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    // Instant cache hit
    if (backgroundClientCache.has(trimmed)) {
      setResults(backgroundClientCache.get(trimmed)!);
      setVisibleCount(24);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setErrorMsg('');
    try {
      const res = await apiClient.get('/users/banners/search', {
        params: { query: searchTerm.trim(), type: 'background' },
        signal: controller.signal,
      });

      if (currentRequestId === activeRequestIdRef.current) {
        const data = (res.data || []).filter((b: any) => b.category !== 'music');
        backgroundClientCache.set(trimmed, data);
        setResults(data);
        setVisibleCount(24);
        setIsLoading(false);
      }
    } catch (err: any) {
      if (err.name === 'CanceledError' || err.name === 'AbortError' || err.code === 'ERR_CANCELED') {
        return;
      }
      if (currentRequestId === activeRequestIdRef.current) {
        console.error('Background search error:', err);
        setIsLoading(false);
      }
    }
  };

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
      setSelectedUrl(currentBackgroundUrl || null);
      setErrorMsg('');
      setQuery('');
      fetchBackgrounds('');
    } else {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    }
  }, [isOpen, currentBackgroundUrl]);

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    fetchBackgrounds(query);
  };

  const handleClearSearch = () => {
    setQuery('');
    fetchBackgrounds('');
  };


  const handleSaveBackground = async () => {
    setIsSaving(true);
    setErrorMsg('');
    try {
      if (mode === 'profile') {
        await apiClient.put('/users/me/background', { background_url: selectedUrl, background_category: selectedItemCategory });
        await refreshProfile();
      }
      onBackgroundUpdated(selectedUrl);
      onClose();
    } catch (err: any) {
      setErrorMsg(
        err.response?.data?.detail ||
          (isEs
            ? 'Error al actualizar fondo de perfil.'
            : 'Failed to update profile background.')
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveBackground = async () => {
    setIsSaving(true);
    setErrorMsg('');
    try {
      if (mode === 'profile') {
        await apiClient.put('/users/me/background', { background_url: null });
        await refreshProfile();
      }
      setSelectedUrl(null);
      onBackgroundUpdated(null);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.detail || (isEs ? 'Error al quitar fondo.' : 'Error removing background.'));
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
      className="background-selector-modal-overlay customize-selector-modal-overlay"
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
        className="glass-card background-selector-modal-card customize-selector-modal-card"
        style={{
          width: '100%',
          maxWidth: '740px',
          height: 'min(780px, 94vh)',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '20px',
          padding: '1.75rem',
          gap: '1.25rem',
          border: '1px solid var(--border-color)',
          background: 'var(--bg-primary)',
          boxShadow: 'var(--card-shadow, 0 25px 50px rgba(0,0,0,0.4))',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div className="customize-modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div
              style={{
                display: 'inline-flex',
                padding: '0.5rem',
                borderRadius: '10px',
                background: 'rgba(16, 185, 129, 0.15)',
                color: '#10b981',
              }}
            >
              <Monitor size={22} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                {mode === 'guide'
                  ? (isEs ? 'Fondo de guía' : 'Guide Background')
                  : (isEs ? 'Fondo de pantalla del perfil' : 'Profile Background Wallpaper')}
                <span
                  style={{
                    fontSize: '0.7rem',
                    background: 'rgba(245, 158, 11, 0.15)',
                    color: '#f59e0b',
                    padding: '0.15rem 0.45rem',
                    borderRadius: '4px',
                    fontWeight: 700,
                    letterSpacing: '0.04em',
                  }}
                >
                  ★
                </span>
              </h2>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                {mode === 'guide'
                  ? (isEs
                    ? 'Fondo inmersivo en 1080p y 4K para la página de tu guía.'
                    : 'Immersive 1080p and 4K wallpaper covering your guide page.')
                  : (isEs
                    ? 'Fondo inmersivo en 1080p y 4K para toda tu página de perfil.'
                    : 'Immersive 1080p and 4K wallpaper covering your entire profile page.')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '0.4rem',
              borderRadius: '8px',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Live Preview of Selected Profile Background */}
        {mode === 'profile' && (
        <div
          className="background-preview-box customize-modal-preview"
          style={{
            position: 'relative',
            width: '100%',
            height: '160px',
            borderRadius: '16px',
            overflow: 'hidden',
            background: 'var(--bg-primary)',
            border: selectedUrl 
              ? (isLight ? '1px solid rgba(0, 0, 0, 0.1)' : '1px solid rgba(255, 255, 255, 0.15)') 
              : '1px solid var(--border-color)',
            boxShadow: isLight ? '0 8px 24px rgba(0,0,0,0.08)' : '0 8px 24px rgba(0,0,0,0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          {selectedUrl ? (
            <>
              {/* Wallpaper Layer */}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  backgroundImage: `url(${selectedUrl})`,
                  backgroundPosition: 'center',
                  backgroundSize: 'cover',
                  backgroundRepeat: 'no-repeat',
                  zIndex: 0,
                }}
              />
              {/* Atmospheric vignette */}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: isLight
                    ? 'radial-gradient(circle at center, rgba(241, 245, 249, 0.7) 0%, rgba(241, 245, 249, 0.88) 80%, rgba(241, 245, 249, 0.98) 100%)'
                    : 'radial-gradient(circle at center, rgba(9, 13, 22, 0.65) 0%, rgba(9, 13, 22, 0.88) 80%, rgba(9, 13, 22, 0.96) 100%)',
                  backdropFilter: 'blur(2px)',
                  zIndex: 1,
                }}
              />
            </>
          ) : (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'var(--bg-primary)',
                zIndex: 0,
              }}
            />
          )}

          {/* Profile Card Simulation on Top of Background */}
          <div
            className="background-preview-card"
            style={{
              position: 'relative',
              zIndex: 2,
              display: 'flex',
              alignItems: 'center',
              gap: '1.25rem',
              background: isLight ? 'rgba(255, 255, 255, 0.85)' : 'rgba(18, 24, 38, 0.65)',
              border: isLight ? '1px solid rgba(0, 0, 0, 0.08)' : '1px solid rgba(255, 255, 255, 0.12)',
              borderRadius: '12px',
              padding: '0.85rem 1.25rem',
              backdropFilter: 'blur(8px)',
              maxWidth: '480px',
              width: '100%',
              boxShadow: isLight ? '0 8px 24px rgba(0,0,0,0.1)' : '0 8px 24px rgba(0,0,0,0.5)',
            }}
          >
            {user?.photo_url ? (
              <img
                src={user.photo_url}
                alt={user.username}
                className="background-preview-avatar"
                style={{
                  width: 50,
                  height: 50,
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '2px solid var(--accent-primary)',
                }}
              />
            ) : (
              <div
                className="background-preview-avatar"
                style={{
                  width: 50,
                  height: 50,
                  borderRadius: '50%',
                  border: '2px solid var(--accent-primary)',
                  background: 'var(--accent-primary)',
                  color: 'white',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.2rem',
                  fontWeight: 800,
                }}
              >
                {user?.username?.charAt(0).toUpperCase() || 'U'}
              </div>
            )}
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                  {user?.username || 'Usuario'}
                </span>
                {hasPremiumBadge(user) && (
                  <span style={{ fontSize: '0.65rem', background: 'rgba(245, 158, 11, 0.2)', color: '#f59e0b', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 700 }}>
                    ★ PREMIUM
                  </span>
                )}
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {selectedUrl
                  ? (isEs ? 'Vista previa del fondo ambiental' : 'Ambient wallpaper preview')
                  : (isEs ? 'Sin fondo de pantalla' : 'No background wallpaper')}
              </span>
            </div>
          </div>
        </div>
        )}

        {/* Search Input & Submit Button */}
        <form className="customize-modal-search" onSubmit={handleSearchSubmit} style={{ display: 'flex', gap: '0.75rem', width: '100%' }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <input
              type="search"
              enterKeyHint="search"
              className="input-field"
              value={query}
              onChange={(e) => {
                const val = e.target.value;
                setQuery(val);
                if (val.trim() === '') {
                  fetchBackgrounds('');
                }
              }}
              placeholder={isEs ? 'Buscar fondo...' : 'Search background...'}
              style={{
                width: '100%',
                paddingLeft: '2.5rem',
                paddingRight: query ? '2.5rem' : '1rem',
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
                pointerEvents: 'none',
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

        {/* Category Filters (Canonical Order) */}
        {(() => {
          const ordered = getOrderedCategories(user?.category_order);
          const allCategories = ['all', ...ordered] as const;

          return (
            <div className="customize-modal-categories" style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
              {allCategories.map(cat => {
                const isSelected = selectedCategory === cat;
                const catColor = cat === 'all' ? '#10b981' : `var(--color-${cat})`;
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

        {/* Backgrounds Grid / Loading State */}
        <div
          className="customize-modal-results-grid background-results-grid"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            display: isLoading ? 'flex' : 'grid',
            justifyContent: isLoading ? 'center' : undefined,
            alignItems: isLoading ? 'center' : undefined,
            gridTemplateColumns: isLoading ? undefined : 'repeat(auto-fill, minmax(200px, 1fr))',
            gridAutoRows: isLoading ? undefined : 'max-content',
            alignContent: isLoading ? undefined : 'start',
            gap: '1rem',
            padding: '0.5rem 0.25rem',
          }}
        >
          {isLoading ? (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '3rem 1rem', width: '100%' }}>
              <PathdLoader size="medium" message={isEs ? 'Buscando fondos...' : 'Searching backgrounds...'} />
            </div>
          ) : (() => {
            const filteredResults = results.filter(b => selectedCategory === 'all' || b.category === selectedCategory);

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
                    ? 'Escribe para buscar fondos 1080p de Películas, Series, Anime, Libros, Cómics, Manga y Juegos.'
                    : 'Type to search 1080p backgrounds from Movies, TV Shows, Anime, Books, Comics, Manga, and Games.'}
                </div>
              );
            }

            const itemsToDisplay = filteredResults.slice(0, visibleCount).map((b, idx) => {
              const isSelected = selectedUrl === b.image_url;
              const isAllowed = isCategoryInPlan(user, b.category);
              return (
                <div
                  key={`${b.title}-${idx}`}
                  onClick={() => {
                    if (!isAllowed) {
                      window.dispatchEvent(new CustomEvent('open-pro-modal'));
                      return;
                    }
                    setSelectedUrl(b.image_url);
                    setSelectedItemCategory(b.category || null);
                  }}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    flexDirection: 'column',
                    cursor: 'pointer',
                    borderRadius: '12px',
                    overflow: 'hidden',
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: isSelected
                      ? '2px solid #10b981'
                      : '1px solid var(--border-color)',
                    transition: 'all 0.2s ease',
                    transform: isSelected ? 'scale(1.02)' : 'scale(1)',
                    boxShadow: isSelected ? '0 0 15px rgba(16, 185, 129, 0.4)' : 'none',
                    opacity: isAllowed ? 1 : 0.65,
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      height: '110px',
                      position: 'relative',
                      background: 'var(--bg-secondary)',
                    }}
                  >
                    <img
                      src={b.image_url}
                      alt={b.title}
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                        filter: isAllowed ? 'none' : 'grayscale(50%)',
                      }}
                      loading="lazy"
                    />
                    {!isAllowed && (
                      <div
                        style={{
                          position: 'absolute',
                          top: '8px',
                          left: '8px',
                          background: 'rgba(0, 0, 0, 0.72)',
                          color: '#f59e0b',
                          borderRadius: '6px',
                          padding: '0.25rem 0.4rem',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          backdropFilter: 'blur(4px)',
                        }}
                      >
                        <Lock size={12} />
                      </div>
                    )}
                    {isSelected && (
                      <div
                        style={{
                          position: 'absolute',
                          inset: 0,
                          background: 'rgba(16, 185, 129, 0.35)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Check size={26} color="white" strokeWidth={3} />
                      </div>
                    )}
                    {selectedCategory === 'all' && (
                      <span
                        className={`tag-badge tag-${b.category || 'game'}`}
                        style={{
                          position: 'absolute',
                          top: '6px',
                          right: '6px',
                          fontSize: '0.6rem',
                          padding: '0.1rem 0.4rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                        }}
                      >
                        {b.category === 'game' ? (isEs ? 'Juego' : 'Game') :
                         b.category === 'anime' ? 'Anime' :
                         b.category === 'manga' ? 'Manga' :
                         b.category === 'comic' ? (isEs ? 'Cómic' : 'Comic') :
                         b.category === 'book' ? (isEs ? 'Libro' : 'Book') :
                         b.category === 'movie' ? (isEs ? 'Película' : 'Movie') :
                         b.category === 'music' ? (isEs ? 'Música' : 'Music') : (isEs ? 'Serie' : 'TV Show')}
                      </span>
                    )}
                  </div>

                  <div style={{ padding: '0.5rem 0.6rem', textAlign: 'left' }}>
                    <span
                      style={{
                        display: 'block',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={b.title}
                    >
                      {b.title}
                    </span>
                    {b.origin && b.origin !== b.title && (
                      <span
                        style={{
                          display: 'block',
                          fontSize: '0.7rem',
                          color: 'var(--text-muted)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={b.origin}
                      >
                        {b.origin}
                      </span>
                    )}
                  </div>
                </div>
              );
            });

            const hasMore = filteredResults.length > visibleCount;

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
                      {isEs ? 'Mostrar más fondos' : 'Load more backgrounds'} ({filteredResults.length - visibleCount} {isEs ? 'más' : 'more'})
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
            borderTop: '1px solid var(--border-color)',
            paddingTop: '1rem',
          }}
        >
          {currentBackgroundUrl ? (
            <button
              type="button"
              onClick={handleRemoveBackground}
              disabled={isSaving}
              className="btn-secondary"
              style={{
                padding: '0.55rem 1rem',
                fontSize: '0.85rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                borderColor: '#ef4444',
                color: '#ef4444',
              }}
            >
              <Trash2 size={16} />
              {isEs ? 'Quitar fondo' : 'Remove Background'}
            </button>
          ) : (
            <div />
          )}

          <div style={{ display: 'flex', gap: '0.75rem', marginLeft: 'auto', alignItems: 'center' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="btn-secondary"
              style={{ padding: '0.55rem 1.15rem', fontSize: '0.88rem' }}
            >
              {isEs ? 'Cancelar' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={handleSaveBackground}
              disabled={isSaving || !selectedUrl || selectedUrl === currentBackgroundUrl}
              className="btn-primary"
              style={{
                padding: '0.55rem 1.35rem',
                fontSize: '0.88rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                background: '#10b981',
                borderColor: '#10b981',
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

export default BackgroundSelectorModal;
