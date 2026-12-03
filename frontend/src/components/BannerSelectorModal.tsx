import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiClient } from '../api/client';
import { Search, X, Check, Image as ImageIcon, Sparkles, Trash2, Lock } from 'lucide-react';
import { getOrderedCategories, getCategoryIcon } from '../utils/categoryOrder';
import { isCategoryInPlan, hasPremiumBadge } from '../utils/planPermissions';
import { PathdLoader } from './PathdLoader';

interface BannerItem {
  title: string;
  image_url: string;
  category: string;
  origin: string;
}

interface BannerSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentBannerUrl?: string | null;
  onBannerUpdated: (newUrl: string | null) => void;
  mode?: 'profile' | 'guide';
}

// Client-side session cache for instant subsequent searches
const bannerClientCache = new Map<string, BannerItem[]>();

export const BannerSelectorModal: React.FC<BannerSelectorModalProps> = ({
  isOpen,
  onClose,
  currentBannerUrl,
  onBannerUpdated,
  mode = 'profile',
}) => {
  const { language, t } = useTranslation();
  const { user, refreshProfile } = useAuth();
  const { resolvedTheme } = useTheme();
  const isEs = language === 'es';
  const isLight = resolvedTheme === 'light';

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | 'movie' | 'series' | 'anime' | 'book' | 'comic' | 'manga' | 'game' | 'music'>('all');

  const [results, setResults] = useState<BannerItem[]>([]);
  const [visibleCount, setVisibleCount] = useState<number>(24);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedUrl, setSelectedUrl] = useState<string | null>(currentBannerUrl || null);
  const [selectedItemCategory, setSelectedItemCategory] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Race condition prevention
  const activeRequestIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const fetchBanners = async (searchTerm: string) => {
    const trimmed = searchTerm.trim().toLowerCase();
    
    const currentRequestId = ++activeRequestIdRef.current;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    // Instant cache hit
    if (bannerClientCache.has(trimmed)) {
      setResults(bannerClientCache.get(trimmed)!);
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
        params: { query: searchTerm.trim(), type: 'banner' },
        signal: controller.signal,
      });

      if (currentRequestId === activeRequestIdRef.current) {
        const data = (res.data || []).filter((b: any) => b.category !== 'music');
        bannerClientCache.set(trimmed, data);
        setResults(data);
        setVisibleCount(24);
        setIsLoading(false);
      }
    } catch (err: any) {
      if (err.name === 'CanceledError' || err.name === 'AbortError' || err.code === 'ERR_CANCELED') {
        return;
      }
      if (currentRequestId === activeRequestIdRef.current) {
        console.error('Banner search error:', err);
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
      setSelectedUrl(currentBannerUrl || null);
      setErrorMsg('');
      setQuery('');
      fetchBanners('');
    } else {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    }
  }, [isOpen, currentBannerUrl]);

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    fetchBanners(query);
  };

  const handleClearSearch = () => {
    setQuery('');
    fetchBanners('');
  };


  const handleSaveBanner = async () => {

    setIsSaving(true);
    setErrorMsg('');
    try {
      if (mode === 'profile') {
        await apiClient.put('/users/me/banner', { banner_url: selectedUrl, banner_category: selectedItemCategory });
        await refreshProfile();
      }
      onBannerUpdated(selectedUrl);
      onClose();
    } catch (err: any) {
      setErrorMsg(
        err.response?.data?.detail ||
          (isEs ? 'Error al guardar el banner de portada' : 'Failed to save profile banner')
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetToDefault = async () => {
    setIsSaving(true);
    setErrorMsg('');
    try {
      if (mode === 'profile') {
        await apiClient.put('/users/me/banner', { banner_url: null });
      }
      setSelectedUrl(null);
      await refreshProfile();
      onBannerUpdated(null);
      onClose();
    } catch (err: any) {
      setErrorMsg(
        err.response?.data?.detail ||
          (isEs ? 'Error al restablecer el banner' : 'Failed to reset banner')
      );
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
      className="banner-selector-modal-overlay customize-selector-modal-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'var(--modal-backdrop-bg, rgba(0, 0, 0, 0.75))',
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
        className="glass-card banner-selector-modal-card customize-selector-modal-card"
        style={{
          width: '100%',
          maxWidth: '720px',
          height: 'min(760px, 92vh)',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '20px',
          padding: '1.75rem',
          gap: '1.25rem',
          border: '1px solid var(--border-color)',
          background: 'var(--bg-primary)',
          boxShadow: 'var(--card-shadow, 0 20px 40px rgba(0,0,0,0.4))',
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
                background: 'rgba(139, 92, 246, 0.15)',
                color: '#8b5cf6',
              }}
            >
              <ImageIcon size={22} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                {mode === 'guide'
                  ? (isEs ? 'Portada de guía' : 'Guide Cover')
                  : (isEs ? 'Portada de perfil' : 'Profile Banner')}
                <span
                  style={{
                    fontSize: '0.7rem',
                    background: 'rgba(245, 158, 11, 0.15)',
                    color: '#f59e0b',
                    padding: '0.15rem 0.45rem',
                    borderRadius: '4px',
                    fontWeight: 700,
                  }}
                >
                  ★
                </span>
              </h2>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {mode === 'guide'
                  ? (isEs
                    ? 'Elige una imagen panorámica de alta definición para la portada de tu guía'
                    : 'Choose a high-definition panoramic wallpaper for your guide cover')
                  : (isEs
                    ? 'Elige una imagen panorámica de alta definición para el encabezado de tu perfil'
                    : 'Choose a high-definition panoramic wallpaper for your profile header')}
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
              padding: '0.4rem',
              borderRadius: '8px',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Live Preview of Selected Banner (Matches Profile Header 1:1) */}
        {mode === 'profile' && (
        <div
          className="banner-preview-box customize-modal-preview"
          style={{
            position: 'relative',
            width: '100%',
            height: '175px',
            borderRadius: '16px',
            overflow: 'hidden',
            background: 'var(--surface-color)',
            border: selectedUrl 
              ? (isLight ? '1px solid rgba(0, 0, 0, 0.1)' : '1px solid rgba(255, 255, 255, 0.12)') 
              : '1px solid var(--border-color)',
            boxShadow: isLight ? '0 8px 24px rgba(0,0,0,0.08)' : '0 8px 24px rgba(0,0,0,0.35)',
            display: 'flex',
            alignItems: 'center',
            padding: '1.5rem 1.75rem',
            gap: '1.25rem',
          }}
        >
          {selectedUrl && (
            <>
              {/* Banner Image Layer */}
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
              {/* Atmospheric Gradient overlay */}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: isLight
                    ? 'linear-gradient(180deg, rgba(255, 255, 255, 0.4) 0%, rgba(241, 245, 249, 0.78) 55%, rgba(241, 245, 249, 0.94) 100%)'
                    : 'linear-gradient(180deg, rgba(15, 15, 20, 0.4) 0%, rgba(15, 15, 20, 0.85) 55%, rgba(15, 15, 20, 0.98) 100%)',
                  zIndex: 1,
                }}
              />
            </>
          )}

          {/* Avatar simulation */}
          <div style={{ position: 'relative', zIndex: 2, flexShrink: 0 }}>

            {user?.photo_url ? (
              <img
                src={user.photo_url}
                alt={user.username}
                className="banner-preview-avatar"
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '2.5px solid var(--accent-primary)',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                }}
              />
            ) : (
              <div
                className="banner-preview-avatar"
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: '50%',
                  border: '2.5px solid var(--accent-primary)',
                  background: 'linear-gradient(135deg, var(--accent-primary), #4f46e5)',
                  color: 'white',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.5rem',
                  fontWeight: 800,
                  boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                }}
              >
                {user?.username?.charAt(0).toUpperCase() || 'U'}
              </div>
            )}
          </div>

          {/* User info simulation */}
          <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                {user?.username || 'Username'}
              </span>
              {hasPremiumBadge(user) && (
              <span
                style={{
                  fontSize: '0.65rem',
                  background: 'rgba(245, 158, 11, 0.15)',
                  color: '#f59e0b',
                  padding: '0.1rem 0.35rem',
                  borderRadius: '3px',
                  fontWeight: 700,
                }}
              >
                PREMIUM
              </span>
              )}
            </div>
            <span style={{ fontSize: '0.75rem', color: selectedUrl ? (isLight ? 'var(--text-secondary)' : 'rgba(255,255,255,0.75)') : 'var(--text-muted)' }}>
              {selectedUrl
                ? (isEs ? 'Vista previa de cómo se verá en tu perfil' : 'Live preview of your profile header')
                : (isEs ? 'Sin portada' : 'No banner')}
            </span>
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
              placeholder={isEs ? 'Buscar portada...' : 'Search banner...'}
              value={query}
              onChange={(e) => {
                const val = e.target.value;
                setQuery(val);
                if (val.trim() === '') {
                  fetchBanners('');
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
                const catColor = cat === 'all' ? '#f59e0b' : `var(--color-${cat})`;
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

        {/* Banners Grid / Loading State */}
        <div
          className="customize-modal-results-grid banner-results-grid"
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
              <PathdLoader size="medium" message={isEs ? 'Buscando portadas...' : 'Searching banners...'} />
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
                    ? 'Escribe para buscar portadas de Películas, Series, Anime, Libros, Cómics, Manga y Juegos.'
                    : 'Type to search banners from Movies, TV Shows, Anime, Books, Comics, Manga, and Games.'}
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
                      const url = new URL(window.location.href);
                      url.searchParams.set('modal', 'premium');
                      window.history.pushState(window.history.state, '', url.pathname + url.search + url.hash);
                      window.dispatchEvent(new PopStateEvent('popstate'));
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
                      ? '2px solid #f59e0b'
                      : '1px solid var(--border-color)',
                    opacity: isAllowed ? 1 : 0.72,
                    transition: 'all 0.2s ease',
                    transform: isSelected ? 'scale(1.02)' : 'scale(1)',
                    boxShadow: isSelected ? '0 0 15px rgba(245, 158, 11, 0.4)' : 'none',
                  }}
                >
                  {!isAllowed && (
                    <div
                      style={{
                        position: 'absolute',
                        top: '0.5rem',
                        right: '0.5rem',
                        zIndex: 5,
                        background: 'rgba(0, 0, 0, 0.78)',
                        color: '#f59e0b',
                        border: '1px solid rgba(245, 158, 11, 0.45)',
                        borderRadius: '6px',
                        padding: '0.2rem 0.4rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                        fontSize: '0.68rem',
                        fontWeight: 700
                      }}
                    >
                      <Lock size={11} />
                    </div>
                  )}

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
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    loading="lazy"
                  />
                  {isSelected && (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: 'rgba(245, 158, 11, 0.35)',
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
                    {isEs ? 'Mostrar más portadas' : 'Load more banners'} ({filteredResults.length - visibleCount} {isEs ? 'más' : 'more'})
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
            borderTop: '1px solid var(--border-color)',
            paddingTop: '1rem',
          }}
        >
          {currentBannerUrl ? (
            <button
              type="button"
              onClick={handleResetToDefault}
              disabled={isSaving}
              className="btn-secondary"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontSize: '0.85rem',
                color: '#ef4444',
                borderColor: 'rgba(239, 68, 68, 0.3)',
              }}
            >
              <Trash2 size={15} />
              {isEs ? 'Quitar portada' : 'Remove Banner'}
            </button>
          ) : <div />}

          <div style={{ display: 'flex', gap: '0.75rem', marginLeft: 'auto', alignItems: 'center' }}>
            <button type="button" onClick={onClose} className="btn-secondary" disabled={isSaving}>
              {isEs ? 'Cancelar' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={handleSaveBanner}
              disabled={isSaving || !selectedUrl || selectedUrl === currentBannerUrl}
              className="btn-primary"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                background: '#8b5cf6',
                borderColor: '#8b5cf6',
                color: '#ffffff',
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
