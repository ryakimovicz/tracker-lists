import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../context/LanguageContext';
import { canUseAntiSpoiler, canUseComicAntiSpoiler, canUseReconsumptionHistory, canUsePrivateNotes } from '../utils/planPermissions';
import { useTheme } from '../context/ThemeContext';
import { getProfileTheme } from '../utils/profileThemes';
import { apiClient, updateLibraryStatusSafe } from '../api/client';
import { showSpoilerToast } from '../utils/spoilerToast';
import { showUndoToast, dismissUndoToast } from '../utils/undoToast';
import { shouldShowTranslateButton } from '../utils/languageDetect';
import { Star, Heart, X, Flag, CheckCircle, Check, CheckCheck, Plus, Bookmark, BookmarkPlus, MoreVertical, Trash2, Clock, ChevronUp, ChevronDown, RotateCcw, BookOpen, Gamepad2, Package, Sparkles, Puzzle, Layers, ChevronLeft, ChevronRight, Calendar, RefreshCw, AlertCircle, Globe, Repeat, Trophy, ShieldAlert, Infinity as InfinityIcon, Reply, ThumbsUp, Edit2, Image as ImageIcon, Volume2, VolumeX, Play, Pause, MessageSquare, Eye, EyeOff, ArrowLeft, ArrowUpDown, Languages, Loader2, Share2, Send, Crown, SkipForward, Lock, FileText } from 'lucide-react';




import { getCachedSeries, setCachedSeries, removeCachedSeries, clearCachedSeriesMatching, getCachedSeriesMetadata, setCachedSeriesMetadata, invalidatePoisonedSeriesCache } from '../utils/seriesCache';
import { getCachedShelfItems, createShelfMap, findInShelfMap, updateCachedShelfItem, removeCachedShelfItem } from '../utils/shelfCache';
import { useAuth } from '../context/AuthContext';
import { KlipyPicker } from './KlipyPicker';
import type { SelectedKlipyMedia } from './KlipyPicker';
import { CommentSortBar } from './CommentSortBar';
import { sortRepliesOldestFirst, sortRootComments, type CommentSortMode } from '../utils/commentSort';
import { isKlipyFavorite, toggleKlipyFavorite } from '../utils/klipyFavorites';
import { renderFormattedContentWithMentions, AuthorUsername } from './MentionTag';
import { ConfirmModal } from './ConfirmModal';
import { ReportModal } from './ReportModal';
import { getCategoryColor, getCategorySingularLabel } from '../utils/categoryOrder';
import { MobileProgressPickerModal } from './MobileProgressPickerModal';
import { sortComicIssues } from '../utils/comicOrder';
import { AutoResizeCommentInput } from './AutoResizeCommentInput';
import { MangaChaptersSection } from './MangaChaptersSection';
import { CopyEmailButton } from './CopyEmailButton';




const getSecondaryDescriptionSource = (item: any, notesObj?: any): { name: string; url?: string } | null => {
  if (!item) return null;
  const explicitSource = (item.description_source || notesObj?.description_source || '').toLowerCase();
  const extId = String(item.external_id || '');
  const itemType = item.item_type;

  if (explicitSource) {
    if (explicitSource.includes('wiki')) {
      return { name: 'Wikipedia', url: 'https://www.wikipedia.org' };
    }
    if (explicitSource.includes('inventaire') || explicitSource.includes('wikidata')) {
      return { name: 'Inventaire (Wikidata)', url: 'https://inventaire.io' };
    }
    if (explicitSource.includes('openlibrary') && itemType !== 'book') {
      return { name: 'Open Library', url: 'https://openlibrary.org' };
    }
    if (explicitSource.includes('fanart')) {
      return { name: 'Fanart.tv', url: 'https://fanart.tv' };
    }
  }

  if (extId.startsWith('wiki_')) {
    return { name: 'Wikipedia', url: 'https://www.wikipedia.org' };
  }

  if (itemType === 'book' && extId.startsWith('inventaire-')) {
    return { name: 'Inventaire (Wikidata)', url: 'https://inventaire.io' };
  }

  return null;
};

const getSecondaryCoverAttribution = (imageUrl?: string, itemType?: string, externalId?: string): { name: string; url: string } | null => {
  if (!imageUrl) return null;
  const url = imageUrl.toLowerCase();
  const extId = String(externalId || '').toLowerCase();

  if (url.includes('fanart.tv')) {
    return { name: 'Fanart.tv', url: 'https://fanart.tv' };
  }

  if (url.includes('commons.wikimedia.org') || url.includes('wikimedia.org') || url.includes('wikipedia.org')) {
    if (!extId.startsWith('wiki_')) {
      return { name: 'Wikimedia Commons', url: 'https://commons.wikimedia.org' };
    }
  }

  if (url.includes('dzcdn.net') || url.includes('deezer.com')) {
    return { name: 'Deezer', url: 'https://www.deezer.com' };
  }

  if (itemType === 'book' && !extId.startsWith('inventaire-') && url.includes('inventaire.io')) {
    return { name: 'Inventaire', url: 'https://inventaire.io' };
  }

  if (itemType === 'book' && extId.startsWith('inventaire-') && url.includes('openlibrary.org')) {
    return { name: 'Open Library', url: 'https://openlibrary.org' };
  }

  return null;
};

interface ItemDetailsModalProps {
  item: any;
  isOwnProfile: boolean;
  userIdParam?: string | null;
  profileId?: number;
  profileColor?: string | null;
  onClose: () => void;
  onBack?: () => void;
  onUpdate: (updatedItem?: any) => void; // Triggered when item details/status changes
  onOpenItem?: (item: any) => void;
  isFavorite?: boolean; // Prop from parent
  onToggleFavorite?: (itemId: number, currentFav: boolean, updatedItem?: any) => void | Promise<void>;
  onStatusChange?: (itemId: number, newStatus: string) => void;
}

class ErrorBoundary extends React.Component<{children: any}, {hasError: boolean, error: any}> {
  constructor(props: any) { super(props); this.state = { hasError: false, error: null }; }
  static getDerivedStateFromError(error: any) { return { hasError: true, error }; }
  componentDidCatch(error: any, info: any) { console.error("Modal Error:", error, info); }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ position: 'fixed', top:0, left:0, right:0, bottom:0, background: 'rgba(0,0,0,0.8)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="glass-card" style={{ padding: '2rem', color: 'red' }}>
            <h3>Error Rendering Modal</h3>
            <p>{String(this.state.error)}</p>
            <button onClick={() => window.location.reload()} className="btn-primary">Reload</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const ModalScrollRow: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setCanScrollLeft(scrollLeft > 4);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 4);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollState();
    const timer = setTimeout(updateScrollState, 50);
    el.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState);
    return () => {
      clearTimeout(timer);
      el.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
    };
  }, [updateScrollState, children]);

  const getMaskImage = () => {
    if (canScrollLeft && canScrollRight) {
      return 'linear-gradient(to right, transparent 0px, transparent 25px, black 65px, black calc(100% - 65px), transparent calc(100% - 25px), transparent 100%)';
    } else if (canScrollLeft) {
      return 'linear-gradient(to right, transparent 0px, transparent 25px, black 65px, black 100%)';
    } else if (canScrollRight) {
      return 'linear-gradient(to right, black 0px, black calc(100% - 65px), transparent calc(100% - 25px), transparent 100%)';
    }
    return 'none';
  };

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const scrollAmount = 260;
      scrollRef.current.scrollBy({ left: direction === 'left' ? -scrollAmount : scrollAmount, behavior: 'smooth' });
    }
  };

  return (
    <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
      {/* Left fade click-blocking zone */}
      {canScrollLeft && (
        <div 
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: '45px',
            zIndex: 8,
            pointerEvents: 'auto',
            cursor: 'default'
          }}
          onClick={(e) => e.stopPropagation()}
        />
      )}

      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); scroll('left'); }}
        style={{
          position: 'absolute',
          left: '-8px',
          top: '50%',
          transform: 'translateY(-50%)',
          zIndex: 10,
          background: 'var(--bg-tertiary)',
          border: '1px solid var(--border-color)',
          borderRadius: '50%',
          width: '32px',
          height: '32px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          boxShadow: '0 4px 10px rgba(0,0,0,0.5)',
          color: 'var(--text-primary)',
          opacity: canScrollLeft ? 1 : 0,
          visibility: canScrollLeft ? 'visible' : 'hidden',
          pointerEvents: canScrollLeft ? 'auto' : 'none',
          transition: 'all 0.2s ease'
        }}
        aria-label="Scroll left"
      >
        <ChevronLeft size={18} />
      </button>

      <div
        ref={scrollRef}
        style={{
          display: 'flex',
          gap: '0.65rem',
          overflowX: 'auto',
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
          width: '100%',
          padding: '0.25rem 1.25rem',
          WebkitMaskImage: getMaskImage(),
          maskImage: getMaskImage()
        }}
      >
        {children}
      </div>

      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); scroll('right'); }}
        style={{
          position: 'absolute',
          right: '-8px',
          top: '50%',
          transform: 'translateY(-50%)',
          zIndex: 10,
          background: 'var(--bg-tertiary)',
          border: '1px solid var(--border-color)',
          borderRadius: '50%',
          width: '32px',
          height: '32px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          boxShadow: '0 4px 10px rgba(0,0,0,0.5)',
          color: 'var(--text-primary)',
          opacity: canScrollRight ? 1 : 0,
          visibility: canScrollRight ? 'visible' : 'hidden',
          pointerEvents: canScrollRight ? 'auto' : 'none',
          transition: 'all 0.2s ease'
        }}
        aria-label="Scroll right"
      >
        <ChevronRight size={18} />
      </button>

      {/* Right fade click-blocking zone */}
      {canScrollRight && (
        <div 
          style={{
            position: 'absolute',
            right: 0,
            top: 0,
            bottom: 0,
            width: '45px',
            zIndex: 8,
            pointerEvents: 'auto',
            cursor: 'default'
          }}
          onClick={(e) => e.stopPropagation()}
        />
      )}
    </div>
  );
};

function formatCompactCount(value: number, lang: string): string {
  const n = Number.isFinite(value) ? value : 0;
  const locale = lang === 'es' ? 'es-ES' : 'en-US';
  if (n >= 1_000_000) {
    const num = (n / 1_000_000).toLocaleString(locale, { maximumFractionDigits: 1 });
    return `${num}M`;
  }
  if (n >= 10_000) {
    const num = (n / 1_000).toLocaleString(locale, { maximumFractionDigits: 1 });
    return `${num}K`;
  }
  return n.toLocaleString(locale);
}

export const ItemDetailsModal: React.FC<ItemDetailsModalProps> = (props) => {
  if (!props.item) return null;
  const rawId = props.item.external_id || props.item.id || `${props.item.title}_${props.item.item_type}` || 'active_modal_item';
  const itemKey = `${props.item.item_type || 'media'}_${rawId}`;
  return <ErrorBoundary><ItemDetailsModalInner key={itemKey} {...props} /></ErrorBoundary>;
};

export const MediaAttachmentView: React.FC<{
  mediaUrl?: string | null;
  mediaType?: string | null;
  maxWidth?: string;
  maxHeight?: string;
  isRemovable?: boolean;
  onRemove?: () => void;
  removeTitle?: string;
  borderAccent?: boolean;
  allowPausePlay?: boolean;
}> = React.memo(({
  mediaUrl,
  mediaType,
  maxWidth = '260px',
  maxHeight = '200px',
  isRemovable = false,
  onRemove,
  removeTitle = 'Remove media',
  borderAccent = false,
  allowPausePlay = true
}) => {
  const [isMuted, setIsMuted] = useState(true);
  const [volume, setVolume] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('klipy_clip_volume');
      return saved ? parseFloat(saved) : 0.8;
    } catch (e) {
      return 0.8;
    }
  });
  const [isPaused, setIsPaused] = useState(false);
  const [showVolumeSlider, setShowVolumeSlider] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const clipInstanceId = useRef<string>(Math.random().toString(36).substring(2, 9));

  if (!mediaUrl) return null;
  const isClip = mediaType === 'clip' || mediaUrl.endsWith('.mp4') || mediaUrl.endsWith('.webm');
  const isSticker = mediaType === 'sticker';

  // Global sound coordination: Only one clip unmuted at any given time across all comments/modals
  useEffect(() => {
    if (!isClip) return;
    const handleOtherClipUnmuted = (e: CustomEvent<{ id: string }>) => {
      if (e.detail?.id !== clipInstanceId.current) {
        setIsMuted(true);
        if (videoRef.current) {
          videoRef.current.muted = true;
        }
      }
    };

    window.addEventListener('app_clip_unmuted' as any, handleOtherClipUnmuted as EventListener);
    return () => {
      window.removeEventListener('app_clip_unmuted' as any, handleOtherClipUnmuted as EventListener);
    };
  }, [isClip]);

  // Auto-mute when clip leaves the viewport (scrolling) or when window loses visibility/focus
  useEffect(() => {
    if (!isClip) return;

    // Visibility / blur handler
    const handleVisibilityOrBlur = () => {
      if (document.hidden) {
        setIsMuted(true);
        if (videoRef.current) videoRef.current.muted = true;
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrBlur);
    window.addEventListener('blur', handleVisibilityOrBlur);

    // IntersectionObserver to detect when clip scrolls out of view
    let observer: IntersectionObserver | null = null;
    if (containerRef.current && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting || entry.intersectionRatio < 0.2) {
              setIsMuted(true);
              if (videoRef.current) {
                videoRef.current.muted = true;
              }
            }
          });
        },
        { threshold: [0, 0.2] }
      );
      observer.observe(containerRef.current);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrBlur);
      window.removeEventListener('blur', handleVisibilityOrBlur);
      if (observer) observer.disconnect();
    };
  }, [isClip]);

  const notifyUnmuted = () => {
    window.dispatchEvent(
      new CustomEvent('app_clip_unmuted', {
        detail: { id: clipInstanceId.current }
      })
    );
  };

  const togglePlayPause = (e: React.MouseEvent) => {
    if (!allowPausePlay || !videoRef.current) return;
    e.stopPropagation();
    if (videoRef.current.paused) {
      videoRef.current.play().catch(() => {});
      setIsPaused(false);
    } else {
      videoRef.current.pause();
      setIsPaused(true);
    }
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (videoRef.current) {
      if (isMuted) {
        const targetVol = volume > 0 ? volume : 0.8;
        videoRef.current.muted = false;
        videoRef.current.volume = targetVol;
        if (volume === 0) setVolume(0.8);
        setIsMuted(false);
        notifyUnmuted();
      } else {
        videoRef.current.muted = true;
        setIsMuted(true);
      }
    }
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const newVol = parseFloat(e.target.value);
    setVolume(newVol);
    try {
      localStorage.setItem('klipy_clip_volume', String(newVol));
    } catch (err) {}
    if (videoRef.current) {
      videoRef.current.volume = newVol;
      if (newVol > 0) {
        videoRef.current.muted = false;
        setIsMuted(false);
        notifyUnmuted();
      } else {
        videoRef.current.muted = true;
        setIsMuted(true);
      }
    }
  };

  const [isFavorite, setIsFavorite] = useState<boolean>(() => {
    return mediaUrl ? isKlipyFavorite(mediaUrl) : false;
  });

  useEffect(() => {
    if (!mediaUrl) return;
    setIsFavorite(isKlipyFavorite(mediaUrl));

    const handleFavChange = (e: CustomEvent<{ url: string; isFavorite: boolean }>) => {
      if (e.detail?.url === mediaUrl) {
        setIsFavorite(e.detail.isFavorite);
      }
    };

    window.addEventListener('klipy_favorites_changed' as any, handleFavChange as EventListener);
    return () => {
      window.removeEventListener('klipy_favorites_changed' as any, handleFavChange as EventListener);
    };
  }, [mediaUrl]);

  const handleToggleFavorite = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!mediaUrl) return;
    const nowFav = toggleKlipyFavorite({
      url: mediaUrl,
      type: (mediaType as any) || (isClip ? 'clip' : isSticker ? 'sticker' : 'gif'),
      preview_url: mediaUrl
    });
    setIsFavorite(nowFav);
  };

  return (
    <div
      ref={containerRef}
      style={{
      position: 'relative',
      maxWidth: isSticker ? '140px' : maxWidth,
      maxHeight: maxHeight,
      borderRadius: '8px',
      overflow: 'hidden',
      border: isSticker ? 'none' : (borderAccent ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)'),
      background: isSticker ? 'transparent' : '#000',
      display: 'inline-block',
      userSelect: 'none'
    }}>
      {/* Top-Left Favorite Button */}
      <button
        type="button"
        onClick={handleToggleFavorite}
        title={isFavorite ? 'Quitar de favoritos' : 'Guardar en favoritos'}
        aria-label={isFavorite ? 'Quitar de favoritos' : 'Guardar en favoritos'}
        style={{
          position: 'absolute',
          top: '5px',
          left: '5px',
          background: isFavorite ? 'rgba(236, 72, 153, 0.95)' : 'rgba(0, 0, 0, 0.65)',
          color: isFavorite ? '#fff' : '#cbd5e1',
          border: '1px solid rgba(255, 255, 255, 0.2)',
          borderRadius: '50%',
          width: '24px',
          height: '24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          zIndex: 4,
          backdropFilter: 'blur(4px)',
          transition: 'all 0.15s ease',
          boxShadow: '0 2px 8px rgba(0,0,0,0.4)'
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.transform = 'scale(1.15)';
          if (!isFavorite) e.currentTarget.style.color = '#ec4899';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = 'scale(1)';
          if (!isFavorite) e.currentTarget.style.color = '#cbd5e1';
        }}
      >
        <Heart size={13} fill={isFavorite ? '#fff' : 'none'} />
      </button>
      {isClip ? (
        <div
          onClick={togglePlayPause}
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            cursor: allowPausePlay ? 'pointer' : 'default'
          }}
        >
          <video
            ref={videoRef}
            src={mediaUrl}
            muted={isMuted}
            loop
            autoPlay
            playsInline
            style={{ width: '100%', maxHeight: maxHeight, objectFit: 'contain', display: 'block' }}
          />

          {/* Pause overlay icon */}
          {allowPausePlay && isPaused && (
            <div style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              background: 'rgba(0, 0, 0, 0.65)',
              color: '#fff',
              borderRadius: '50%',
              width: '40px',
              height: '40px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              backdropFilter: 'blur(4px)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.5)'
            }}>
              <Play size={20} fill="#fff" style={{ marginLeft: '3px' }} />
            </div>
          )}

          {/* Audio controls container */}
          <div
            onClick={(e) => e.stopPropagation()}
            onMouseEnter={() => setShowVolumeSlider(true)}
            onMouseLeave={() => setShowVolumeSlider(false)}
            style={{
              position: 'absolute',
              bottom: '6px',
              right: '6px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              background: 'rgba(0, 0, 0, 0.8)',
              padding: showVolumeSlider ? '3px 8px 3px 4px' : '0px',
              borderRadius: '20px',
              backdropFilter: 'blur(6px)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              zIndex: 3,
              transition: 'all 0.2s ease'
            }}
          >
            <button
              type="button"
              onClick={toggleMute}
              title={isMuted ? 'Activar sonido' : 'Silenciar'}
              aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
              style={{
                background: isMuted ? 'transparent' : 'rgba(236, 72, 153, 0.85)',
                color: '#fff',
                border: 'none',
                borderRadius: '50%',
                width: '26px',
                height: '26px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              {isMuted || volume === 0 ? <VolumeX size={13} /> : <Volume2 size={13} />}
            </button>

            {showVolumeSlider && (
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={volume}
                onChange={handleVolumeChange}
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                title={`Volumen: ${Math.round(volume * 100)}%`}
                style={{
                  width: '55px',
                  height: '4px',
                  accentColor: '#ec4899',
                  cursor: 'pointer'
                }}
              />
            )}
          </div>
        </div>
      ) : (
        <img
          src={mediaUrl}
          alt="Media attachment"
          loading="lazy"
          style={{
            width: '100%',
            maxHeight: maxHeight,
            objectFit: isSticker ? 'contain' : 'cover',
            display: 'block'
          }}
        />
      )}

      {isRemovable && onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          title={removeTitle}
          style={{
            position: 'absolute',
            top: '4px',
            right: '4px',
            background: 'rgba(0,0,0,0.7)',
            color: '#fff',
            border: 'none',
            borderRadius: '50%',
            width: '22px',
            height: '22px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            zIndex: 4
          }}
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
});

export const StarRatingDisplay: React.FC<{
  rating: number;
  size?: number;
  gap?: string;
}> = React.memo(({ rating, size = 16, gap = '2px' }) => {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap }}>
      {[1, 2, 3, 4, 5].map((star) => {
        const fillPercent = Math.max(0, Math.min(100, Math.round((rating - (star - 1)) * 100)));
        return (
          <div
            key={star}
            style={{
              position: 'relative',
              width: `${size}px`,
              height: `${size}px`,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            {/* Background empty star */}
            <Star
              size={size}
              fill="none"
              color="var(--text-muted)"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: `${size}px`,
                height: `${size}px`,
                display: 'block'
              }}
            />
            {/* Foreground filled/half-filled star */}
            {fillPercent > 0 && (
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: `${fillPercent >= 75 ? 100 : fillPercent >= 25 ? 50 : 0}%`,
                  height: '100%',
                  overflow: 'hidden',
                  pointerEvents: 'none'
                }}
              >
                <Star
                  size={size}
                  fill="#f59e0b"
                  color="#f59e0b"
                  style={{
                    display: 'block',
                    width: `${size}px`,
                    height: `${size}px`,
                    minWidth: `${size}px`,
                    minHeight: `${size}px`,
                    maxWidth: `${size}px`,
                    maxHeight: `${size}px`
                  }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
});

export const RootReviewEditor: React.FC<{
  initialRating: number;
  initialReview: string;
  initialIsSpoiler?: boolean;
  onSave: (rating: number, content: string, isSpoiler: boolean) => void;
  onDelete: () => void;
  hasExistingReview: boolean;
  isSaving: boolean;
  isItemTracked: boolean;
  isEpisode: boolean;
  user: any;
  language: string;
  reviewPlaceholder?: string;
}> = React.memo(({
  initialRating,
  initialReview,
  initialIsSpoiler = false,
  onSave,
  onDelete,
  hasExistingReview,
  isSaving,
  isItemTracked,
  isEpisode,
  user,
  language,
  reviewPlaceholder
}) => {
  const [rating, setRating] = useState<number>(initialRating);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [text, setText] = useState<string>(initialReview);
  const [isSpoiler, setIsSpoiler] = useState<boolean>(initialIsSpoiler);
  const [isOwnSpoilerRevealed, setIsOwnSpoilerRevealed] = useState<boolean>(false);
  const [isOwnReviewExpanded, setIsOwnReviewExpanded] = useState<boolean>(false);
  const [isEditingReview, setIsEditingReview] = useState<boolean>(false);

  useEffect(() => {
    setRating(initialRating);
  }, [initialRating]);

  useEffect(() => {
    setText(initialReview);
  }, [initialReview]);

  useEffect(() => {
    setIsSpoiler(initialIsSpoiler);
  }, [initialIsSpoiler]);

  // If not tracked and no existing review, do not occupy space
  if (!isItemTracked && !hasExistingReview) {
    return null;
  }

  const displayedRating = rating > 0 ? rating : initialRating;
  const effectiveRating = hoverRating > 0 ? hoverRating : displayedRating;
  const isRated = hasExistingReview || displayedRating > 0;
  const hasPublishedText = Boolean(initialReview && initialReview.trim());

  const handleContainerMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!user || !isItemTracked) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    const ratio = rect.width > 0 ? x / rect.width : 0;
    const rawVal = ratio * 5;
    const roundedHalf = Math.max(0.5, Math.min(5, Math.ceil(rawVal * 2) / 2));
    setHoverRating(roundedHalf);
  };

  const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!user || !isItemTracked || isSaving) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    const ratio = rect.width > 0 ? x / rect.width : 0;
    const rawVal = ratio * 5;
    const roundedHalf = Math.max(0.5, Math.min(5, Math.ceil(rawVal * 2) / 2));
    setRating(roundedHalf);
    onSave(roundedHalf, isEditingReview ? text : initialReview, isEditingReview ? isSpoiler : initialIsSpoiler);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <h5 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 600, color: isRated ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
            {language === 'es' ? (isRated ? 'Tu reseña' : 'Tu reseña:') : (isRated ? 'Your Review' : 'Your Review:')}
          </h5>

          <div
            onMouseMove={handleContainerMouseMove}
            onMouseLeave={() => setHoverRating(0)}
            onClick={handleContainerClick}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              cursor: (user && isItemTracked && !isSaving) ? 'pointer' : 'not-allowed',
              opacity: (user && isItemTracked) ? 1 : 0.35,
              padding: '3px 5px',
              borderRadius: '8px',
              userSelect: 'none',
              transition: 'opacity 0.2s ease',
              background: 'rgba(255,255,255,0.02)',
            }}
            title={!isItemTracked
              ? (isEpisode
                  ? (language === 'es' ? 'Marca este episodio como visto para calificarlo' : 'Mark this episode as watched to rate it')
                  : (language === 'es' ? 'Añade este elemento a tu estantería para calificarlo' : 'Add this item to your shelf to rate it'))
              : (effectiveRating > 0 ? `${effectiveRating} / 5` : '')
            }
          >
            <div style={{ pointerEvents: 'none' }}>
              <StarRatingDisplay rating={effectiveRating} size={isRated ? 20 : 24} gap={isRated ? '4px' : '5px'} />
            </div>
          </div>

          {effectiveRating > 0 && (
            <span style={{ fontSize: isRated ? '0.85rem' : '0.88rem', color: '#f59e0b', fontWeight: 700 }}>
              {isRated ? effectiveRating : `${effectiveRating} / 5`}
            </span>
          )}

          {initialIsSpoiler && hasPublishedText && !isEditingReview && (
            <span style={{
              fontSize: '0.72rem',
              padding: '2px 6px',
              borderRadius: '4px',
              background: 'rgba(239, 68, 68, 0.15)',
              color: '#ef4444',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px'
            }}>
              <EyeOff size={11} />
              Spoiler
            </span>
          )}
        </div>

        {isRated && (
          <div className="root-review-actions" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.15rem', flexShrink: 0 }}>
            {hasPublishedText && !isEditingReview && (
              <button
                type="button"
                className="root-review-action-btn"
                onClick={() => {
                  setText(initialReview);
                  setIsSpoiler(initialIsSpoiler);
                  setIsEditingReview(true);
                }}
                disabled={isSaving}
                title={language === 'es' ? 'Editar texto de la reseña' : 'Edit review text'}
                aria-label={language === 'es' ? 'Editar texto de la reseña' : 'Edit review text'}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: isSaving ? 'wait' : 'pointer',
                  opacity: isSaving ? 0.5 : 1,
                  padding: '0.3rem',
                  borderRadius: '6px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Edit2 size={14} />
              </button>
            )}
            <button
              type="button"
              className="root-review-action-btn is-delete"
              onClick={() => {
                setRating(0);
                setText('');
                setIsSpoiler(false);
                setIsEditingReview(false);
                onDelete();
              }}
              disabled={isSaving}
              title={language === 'es' ? 'Eliminar reseña' : 'Delete review'}
              aria-label={language === 'es' ? 'Eliminar reseña' : 'Delete review'}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#ef4444',
                cursor: isSaving ? 'wait' : 'pointer',
                opacity: isSaving ? 0.5 : 1,
                padding: '0.3rem',
                borderRadius: '6px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Trash2 size={15} />
            </button>
          </div>
        )}
      </div>

      {!isItemTracked && user ? (
        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontStyle: 'italic', display: 'block' }}>
          {isEpisode
            ? (language === 'es'
                ? 'Marca este episodio como visto para poder puntuarlo con estrellas.'
                : 'Mark this episode as watched to rate it with stars.')
            : (language === 'es'
                ? 'Añade este elemento a tu estantería para poder puntuarlo con estrellas.'
                : 'Add this item to your shelf to rate it with stars.')
          }
        </span>
      ) : isEditingReview ? (
        <form
          className={`guide-comment-input-row${text.trim() ? ' is-expanded' : ''}`}
          onSubmit={(e) => {
            e.preventDefault();
            if (isSaving || displayedRating <= 0) return;
            onSave(displayedRating, text, isSpoiler);
            setIsEditingReview(false);
          }}
          style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end', marginTop: '0.15rem', width: '100%' }}
        >
          <AutoResizeCommentInput
            value={text}
            onChange={setText}
            maxLength={5000}
            maxHeight={160}
            placeholder={
              reviewPlaceholder ||
              (language === 'es'
                ? 'Escribe tu reseña (opcional)...'
                : 'Write your review (optional)...')
            }
            style={{
              flex: 1,
              minWidth: 0,
              padding: '0.55rem 0.95rem',
              borderRadius: '20px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-secondary, rgba(255,255,255,0.04))',
              color: 'var(--text-primary)',
              fontSize: '0.88rem',
              outline: 'none',
            }}
          />
          <button
            type="button"
            onClick={() => setIsSpoiler((prev) => { const next = !prev; showSpoilerToast(next, language); return next; })}
            title={
              language === 'es'
                ? (isSpoiler ? 'Quitar marca de spoiler' : 'Marcar como spoiler')
                : (isSpoiler ? 'Remove spoiler tag' : 'Mark as spoiler')
            }
            aria-pressed={isSpoiler}
            style={{
              background: isSpoiler ? 'rgba(239, 68, 68, 0.16)' : 'transparent',
              border: isSpoiler ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid transparent',
              color: isSpoiler ? '#ef4444' : 'var(--text-muted)',
              borderRadius: '999px',
              cursor: 'pointer',
              padding: '0.38rem 0.5rem',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              transition: 'all 0.15s ease',
            }}
          >
            <EyeOff size={18} />
          </button>
          <button
            type="button"
            className="btn-secondary root-review-cancel-btn"
            disabled={isSaving}
            title={language === 'es' ? 'Cancelar' : 'Cancel'}
            aria-label={language === 'es' ? 'Cancelar' : 'Cancel'}
            onClick={() => {
              setText(initialReview);
              setIsSpoiler(initialIsSpoiler);
              setIsEditingReview(false);
            }}
            style={{
              width: '36px',
              height: '36px',
              padding: 0,
              borderRadius: '999px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <X size={16} />
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={isSaving || displayedRating <= 0}
            title={language === 'es' ? 'Guardar' : 'Save'}
            aria-label={language === 'es' ? 'Guardar' : 'Save'}
            style={{
              width: '36px',
              height: '36px',
              padding: 0,
              borderRadius: '999px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Check size={16} />
          </button>
        </form>
      ) : isRated && hasPublishedText ? (
        <div style={{ position: 'relative', minWidth: 0, width: '100%' }}>
          <div style={{
            fontSize: '0.9rem',
            color: 'var(--text-primary)',
            lineHeight: '1.45',
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            wordBreak: 'break-word',
            ...(initialReview.trim().length > 180 && !isOwnReviewExpanded ? {
              display: '-webkit-box',
              WebkitLineClamp: 3,
              WebkitBoxOrient: 'vertical' as const,
              overflow: 'hidden'
            } : {}),
          }}>
            {initialIsSpoiler && !isOwnSpoilerRevealed ? (
              <span
                role="button"
                tabIndex={0}
                className="spoiler-text-hidden"
                onClick={() => setIsOwnSpoilerRevealed(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setIsOwnSpoilerRevealed(true);
                  }
                }}
                title={language === 'es' ? 'Clic para mostrar el spoiler' : 'Click to reveal spoiler'}
              >
                {initialReview}
              </span>
            ) : (
              initialReview
            )}
          </div>
          {initialReview.trim().length > 180 && (!initialIsSpoiler || isOwnSpoilerRevealed) && (
            <button
              type="button"
              onClick={() => setIsOwnReviewExpanded(prev => !prev)}
              style={{
                background: 'transparent',
                border: 'none',
                padding: '0.25rem 0 0 0',
                color: 'var(--accent-primary)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              {isOwnReviewExpanded
                ? (language === 'es' ? 'Ver menos' : 'Show less')
                : (language === 'es' ? 'Ver más' : 'Show more')}
            </button>
          )}
        </div>
      ) : isRated && user && isItemTracked ? (
        <form
          className={`guide-comment-input-row${text.trim() ? ' is-expanded' : ''}`}
          onSubmit={(e) => {
            e.preventDefault();
            if (isSaving || !user || displayedRating === 0 || !text.trim()) return;
            onSave(displayedRating, text, isSpoiler);
          }}
          style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end', marginTop: '0.15rem', width: '100%' }}
        >
          <AutoResizeCommentInput
            value={text}
            onChange={setText}
            maxLength={5000}
            maxHeight={160}
            placeholder={
              reviewPlaceholder ||
              (language === 'es'
                ? 'Escribe una reseña sobre esta obra (opcional)...'
                : 'Write a review about this item (optional)...')
            }
            style={{
              flex: 1,
              minWidth: 0,
              padding: '0.55rem 0.95rem',
              borderRadius: '20px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-secondary, rgba(255,255,255,0.04))',
              color: 'var(--text-primary)',
              fontSize: '0.88rem',
              outline: 'none',
            }}
          />
          <button
            type="button"
            onClick={() => setIsSpoiler((prev) => { const next = !prev; showSpoilerToast(next, language); return next; })}
            title={
              language === 'es'
                ? (isSpoiler ? 'Quitar marca de spoiler' : 'Marcar como spoiler')
                : (isSpoiler ? 'Remove spoiler tag' : 'Mark as spoiler')
            }
            aria-pressed={isSpoiler}
            style={{
              background: isSpoiler ? 'rgba(239, 68, 68, 0.16)' : 'transparent',
              border: isSpoiler ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid transparent',
              color: isSpoiler ? '#ef4444' : 'var(--text-muted)',
              borderRadius: '999px',
              cursor: 'pointer',
              padding: '0.38rem 0.5rem',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              transition: 'all 0.15s ease',
            }}
          >
            <EyeOff size={18} />
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={isSaving || !user || displayedRating === 0 || !text.trim()}
            title={language === 'es' ? 'Publicar reseña' : 'Publish review'}
            style={{
              padding: '0.55rem 0.95rem',
              borderRadius: '20px',
              fontSize: '0.85rem',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Send size={15} />
          </button>
        </form>
      ) : null}
    </div>
  );
});

const RootCommentEditor: React.FC<{
  commentMedia: SelectedKlipyMedia | null;
  onOpenKlipy: () => void;
  onRemoveMedia: () => void;
  onSubmit: (text: string, isSpoiler: boolean) => Promise<boolean> | boolean;
  isSubmitting: boolean;
  user: any;
  language: string;
}> = React.memo(({
  commentMedia,
  onOpenKlipy,
  onRemoveMedia,
  onSubmit,
  isSubmitting,
  user,
  language
}) => {
  const [localText, setLocalText] = useState<string>('');
  const [localIsSpoiler, setLocalIsSpoiler] = useState<boolean>(false);

  const handleLocalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !user || (!localText.trim() && !commentMedia)) return;
    const ok = await onSubmit(localText, localIsSpoiler);
    if (ok !== false) {
      setLocalText('');
      setLocalIsSpoiler(false);
    }
  };

  return (
    <form
      onSubmit={handleLocalSubmit}
      style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
    >
      {/* Attached Media Preview */}
      {commentMedia && (
        <div style={{ marginBottom: '0.15rem' }}>
          <MediaAttachmentView
            mediaUrl={commentMedia.url}
            mediaType={commentMedia.type}
            maxWidth="220px"
            maxHeight="160px"
            borderAccent
            isRemovable
            onRemove={onRemoveMedia}
            removeTitle={language === 'es' ? 'Quitar multimedia' : 'Remove media'}
            allowPausePlay={true}
          />
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-end' }}>
        <AutoResizeCommentInput
          value={localText}
          onChange={setLocalText}
          maxHeight={120}
          maxLength={2000}
          placeholder={language === 'es' ? 'Escribe un comentario...' : 'Write a comment...'}
          style={{
            flex: 1,
            minWidth: 0,
            padding: '0.55rem 0.95rem',
            borderRadius: '20px',
            border: '1px solid var(--border-color)',
            background: 'var(--bg-secondary, rgba(255,255,255,0.04))',
            color: 'var(--text-primary)',
            fontSize: '0.88rem',
            outline: 'none'
          }}
        />
        <button
          type="button"
          onClick={() => setLocalIsSpoiler(prev => { const next = !prev; showSpoilerToast(next, language); return next; })}
          aria-pressed={localIsSpoiler}
          title={language === 'es' ? (localIsSpoiler ? 'Quitar marca de spoiler' : 'Marcar como spoiler') : (localIsSpoiler ? 'Remove spoiler tag' : 'Mark as spoiler')}
          style={{
            background: localIsSpoiler ? 'rgba(239, 68, 68, 0.16)' : 'transparent',
            border: localIsSpoiler ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid transparent',
            color: localIsSpoiler ? '#ef4444' : 'var(--text-muted)',
            borderRadius: '999px',
            cursor: 'pointer',
            padding: '0.38rem 0.5rem',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            transition: 'all 0.15s ease'
          }}
        >
          <EyeOff size={18} />
        </button>
        <button
          type="button"
          onClick={onOpenKlipy}
          title="KLIPY (GIFs / Memes / Audio)"
          aria-label={language === 'es' ? 'Añadir GIF / Multimedia' : 'Add GIF / Media'}
          style={{
            background: 'transparent',
            border: 'none',
            color: commentMedia ? '#ec4899' : 'var(--accent-primary)',
            cursor: 'pointer',
            padding: '0.4rem',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}
        >
          <ImageIcon size={20} />
        </button>
        <button
          type="submit"
          className="btn-primary"
          disabled={isSubmitting || !user || (!localText.trim() && !commentMedia)}
          aria-label={language === 'es' ? 'Enviar comentario' : 'Send comment'}
          style={{
            padding: '0.55rem 0.95rem',
            borderRadius: '20px',
            fontSize: '0.85rem',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}
        >
          <Send size={15} />
        </button>
      </div>
    </form>
  );
});

const ReviewReplyForm: React.FC<{
  replyToUser: string;
  replyMedia: SelectedKlipyMedia | null;
  onCancel: () => void;
  onOpenKlipy: () => void;
  onRemoveMedia: () => void;
  onSubmit: (text: string, isSpoiler: boolean) => void;
  isSubmitting: boolean;
  language: string;
}> = React.memo(({
  replyToUser,
  replyMedia,
  onCancel,
  onOpenKlipy,
  onRemoveMedia,
  onSubmit,
  isSubmitting,
  language
}) => {
  const [text, setText] = useState(`@${replyToUser} `);
  const [isSpoiler, setIsSpoiler] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (textareaRef.current) {
      const len = textareaRef.current.value.length;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(len, len);
    }
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !replyMedia) return;
    onSubmit(text, isSpoiler);
  };

  return (
    <form
      onSubmit={handleSubmit}
      style={{
        marginTop: '0.5rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.5rem',
        padding: '0.75rem',
        background: 'rgba(0,0,0,0.15)',
        borderRadius: '6px',
        border: '1px solid var(--border-color)'
      }}
    >
      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between' }}>
        <span>{language === 'es' ? `Respondiendo a @${replyToUser}` : `Replying to @${replyToUser}`}</span>
        <button
          type="button"
          onClick={onCancel}
          style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.75rem' }}
        >
          {language === 'es' ? 'Cancelar' : 'Cancel'}
        </button>
      </div>
      <textarea
        ref={textareaRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={2000}
        placeholder={language === 'es' ? 'Escribe una respuesta...' : 'Write a reply...'}
        rows={2}
        className="input-field"
        style={{ width: '100%', fontSize: '0.85rem', padding: '0.5rem', resize: 'vertical' }}
      />

      {/* Attached Reply Media Preview */}
      {replyMedia && (
        <MediaAttachmentView
          mediaUrl={replyMedia.url}
          mediaType={replyMedia.type}
          maxWidth="180px"
          maxHeight="130px"
          borderAccent
          isRemovable
          onRemove={onRemoveMedia}
          removeTitle={language === 'es' ? 'Quitar multimedia' : 'Remove media'}
          allowPausePlay={true}
        />
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setIsSpoiler(prev => !prev)}
          aria-pressed={isSpoiler}
          title={language === 'es' ? (isSpoiler ? 'Quitar marca de spoiler' : 'Marcar como spoiler') : (isSpoiler ? 'Remove spoiler tag' : 'Mark as spoiler')}
          style={{
            background: isSpoiler ? 'rgba(239, 68, 68, 0.14)' : 'transparent',
            border: isSpoiler ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid var(--border-color)',
            color: isSpoiler ? '#ef4444' : 'var(--text-secondary)',
            borderRadius: '6px',
            padding: '0.28rem 0.5rem',
            fontSize: '0.76rem',
            fontWeight: isSpoiler ? 600 : 400,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.3rem',
            transition: 'all 0.15s ease'
          }}
        >
          <EyeOff size={13} />
          <span>Spoiler</span>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
        <button
          type="button"
          onClick={onOpenKlipy}
          title={language === 'es' ? 'Añadir GIF / Multimedia' : 'Add GIF / Media'}
          aria-label={language === 'es' ? 'Añadir GIF / Multimedia' : 'Add GIF / Media'}
          style={{
            background: replyMedia ? 'rgba(236, 72, 153, 0.12)' : 'transparent',
            border: replyMedia ? '1px solid #ec4899' : '1px solid var(--border-color)',
            color: replyMedia ? '#ec4899' : 'var(--text-secondary)',
            borderRadius: '6px',
            padding: '0.3rem 0.45rem',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'all 0.15s ease'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = '#ec4899';
            e.currentTarget.style.color = '#ec4899';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = replyMedia ? '#ec4899' : 'var(--border-color)';
            e.currentTarget.style.color = replyMedia ? '#ec4899' : 'var(--text-secondary)';
          }}
        >
          <ImageIcon size={14} />
        </button>

        <button
          type="submit"
          className="btn-primary"
          disabled={(!text.trim() && !replyMedia) || isSubmitting}
          style={{ padding: '0.3rem 0.8rem', fontSize: '0.8rem' }}
        >
          {isSubmitting
            ? (language === 'es' ? 'Enviando...' : 'Sending...')
            : (language === 'es' ? 'Responder' : 'Reply')
          }
        </button>
        </div>
      </div>
    </form>
  );
});

const ReviewEditReplyForm: React.FC<{
  initialText: string;
  editingMedia: SelectedKlipyMedia | null;
  onCancel: () => void;
  onOpenKlipy: () => void;
  onRemoveMedia: () => void;
  onSave: (text: string) => void;
  isSubmitting: boolean;
  language: string;
}> = React.memo(({
  initialText,
  editingMedia,
  onCancel,
  onOpenKlipy,
  onRemoveMedia,
  onSave,
  isSubmitting,
  language
}) => {
  const [text, setText] = useState(initialText);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (textareaRef.current) {
      const len = textareaRef.current.value.length;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(len, len);
    }
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.2rem', width: '100%' }}>
      <textarea
        ref={textareaRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        className="input-field"
        style={{ width: '100%', fontSize: '0.85rem', padding: '0.4rem', resize: 'vertical' }}
      />

      {/* Attached Edit Reply Media Preview */}
      {editingMedia && (
        <MediaAttachmentView
          mediaUrl={editingMedia.url}
          mediaType={editingMedia.type}
          maxWidth="160px"
          maxHeight="120px"
          borderAccent
          isRemovable
          onRemove={onRemoveMedia}
          removeTitle={language === 'es' ? 'Quitar multimedia' : 'Remove media'}
          allowPausePlay={true}
        />
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button
          type="button"
          onClick={onCancel}
          style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: '0.75rem', cursor: 'pointer', padding: '0.2rem 0.5rem' }}
        >
          {language === 'es' ? 'Cancelar' : 'Cancel'}
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <button
            type="button"
            onClick={onOpenKlipy}
            title={language === 'es' ? 'Añadir GIF / Multimedia' : 'Add GIF / Media'}
            aria-label={language === 'es' ? 'Añadir GIF / Multimedia' : 'Add GIF / Media'}
            style={{
              background: editingMedia ? 'rgba(236, 72, 153, 0.12)' : 'transparent',
              border: editingMedia ? '1px solid #ec4899' : '1px solid var(--border-color)',
              color: editingMedia ? '#ec4899' : 'var(--text-secondary)',
              borderRadius: '6px',
              padding: '0.3rem 0.45rem',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 0.15s ease'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = '#ec4899';
              e.currentTarget.style.color = '#ec4899';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = editingMedia ? '#ec4899' : 'var(--border-color)';
              e.currentTarget.style.color = editingMedia ? '#ec4899' : 'var(--text-secondary)';
            }}
          >
            <ImageIcon size={14} />
          </button>
          <button
            type="button"
            onClick={() => onSave(text)}
            className="btn-primary"
            disabled={(!text.trim() && !editingMedia) || isSubmitting}
            style={{ padding: '0.2rem 0.6rem', fontSize: '0.75rem' }}
          >
            {isSubmitting
              ? (language === 'es' ? 'Guardando...' : 'Saving...')
              : (language === 'es' ? 'Guardar' : 'Save')
            }
          </button>
        </div>
      </div>
    </div>
  );
});


const ItemDetailsModalInner: React.FC<ItemDetailsModalProps> = ({
  item: initialItem,
  isOwnProfile,
  userIdParam,
  profileId,
  profileColor,
  onClose,
  onBack,
  onUpdate: rawOnUpdate,
  onOpenItem,
  isFavorite = false,
  onToggleFavorite,
  onStatusChange
}) => {
  const onUpdate = React.useCallback((updatedItem?: any) => {
    if (rawOnUpdate) rawOnUpdate(updatedItem);
    if (updatedItem && !updatedItem.id) {
      window.dispatchEvent(new CustomEvent('library-updated', {
        detail: {
          deletedExternalId: updatedItem.external_id,
          deleteHistory: true
        }
      }));
    } else {
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedItem } }));
    }
  }, [rawOnUpdate]);
  const { t, language } = useTranslation();
  const { resolvedTheme } = useTheme();
  const { user, refreshProfile } = useAuth();
  const isLight = resolvedTheme === 'light';
  const effectiveColor = profileColor || user?.profile_color;
  const isProActive = Boolean(user?.is_pro || (profileId && profileId === user?.id && user?.is_pro));
  const profileTheme = getProfileTheme(effectiveColor, isLight);
  const [modalNotice, setModalNotice] = useState<string | null>(null);
  const modalNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showModalNotice = (msg: string) => {
    setModalNotice(msg);
    if (modalNoticeTimerRef.current) clearTimeout(modalNoticeTimerRef.current);
    modalNoticeTimerRef.current = setTimeout(() => setModalNotice(null), 4000);
  };
  const handleApiErrorNotice = (err: any, fallbackLog?: string) => {
    const detail = err?.response?.data?.detail;
    if (err?.response?.status === 403 && typeof detail === 'string' && /premium|pro|only log up to/i.test(detail)) {
      window.dispatchEvent(new CustomEvent('open-pro-modal'));
      return;
    }
    if (detail) {
      showModalNotice(String(detail));
    } else if (fallbackLog) {
      console.error(fallbackLog, err);
    } else {
      console.error(err);
    }
  };

  
  const getKeptHistoryKeys = (it: any): string[] => {
    if (!it) return [];
    const tKey = String(it.item_type || 'movie').toLowerCase();
    const keys = new Set<string>();
    const addRaw = (raw: any) => {
      const s = String(raw || '').trim();
      if (!s) return;
      keys.add(`${tKey}:${s}`);
      const stripped = s.replace(/^(omdb_|trakt_|tvm_|tvm-|metron_series_|metron_issue_|cv_vol_|cv_issue_|cv_|openlibrary-|anilist_|anime_|igdb_)/, '');
      if (stripped && stripped !== s) {
        keys.add(`${tKey}:${stripped}`);
      }
    };
    addRaw(it.external_id);
    if (it.imdb_id) {
      const cleanIm = String(it.imdb_id).replace(/^omdb_/, '').trim();
      if (cleanIm) {
        keys.add(`${tKey}:${cleanIm}`);
        keys.add(`${tKey}:omdb_${cleanIm}`);
      }
    }
    return Array.from(keys);
  };

  const resolveItemForCurrentUser = (rawItem: any, fallbackFav?: boolean) => {
    if (!rawItem) return rawItem;
    const isForeignItem = Boolean(rawItem.user_id && (!user || Number(rawItem.user_id) !== Number(user.id)));

    let baseItem = rawItem;
    if (isForeignItem) {
      // Strip the other user's personal shelf state so the modal never flashes their status/rating/favorite
      const {
        id: _fId,
        user_id: _fUserId,
        status: _fStatus,
        is_favorite: _fFav,
        favorited_at: _fFavAt,
        favorite_order: _fFavOrder,
        completed_at: _fCompAt,
        updated_at: _fUpdAt,
        pages_read: _fPages,
        tracking_list_id: _fTrackId,
        custom_badge: _fBadge,
        is_hundred_percent: _fHundred,
        times_completed: _fTimes,
        times_completed_standard: _fTimesStd,
        times_completed_hundred: _fTimesHun,
        last_seen_episode: _fLastEp,
        last_seen_episode_count: _fLastEpCnt,
        completed_episodes_count: _fCompEps,
        rating: _fRating,
        ...sharedMediaFields
      } = rawItem;
      baseItem = sharedMediaFields;
    }

    const baseFav = !isForeignItem
      ? (baseItem.is_favorite !== undefined ? baseItem.is_favorite : fallbackFav)
      : undefined;

    if (!isForeignItem && baseItem.id) {
      return { ...baseItem, is_favorite: baseFav };
    }

    if (user) {
      try {
        const cached = getCachedShelfItems();
        const map = createShelfMap(cached);
        const matched = findInShelfMap(map, baseItem.item_type, baseItem.external_id || baseItem.id)
          || (baseItem.cv_id ? findInShelfMap(map, baseItem.item_type, baseItem.cv_id) : undefined)
          || (baseItem.metron_id ? findInShelfMap(map, baseItem.item_type, baseItem.metron_id) : undefined);
        if (matched && matched.id) {
          return {
            ...baseItem,
            ...matched,
            id: matched.id,
            status: matched.status || baseItem.status,
            is_favorite: matched.is_favorite !== undefined ? matched.is_favorite : baseFav,
            tracking_list_id: matched.tracking_list_id ?? baseItem.tracking_list_id,
            completed_at: matched.completed_at ?? baseItem.completed_at
          };
        }
      } catch (_) {}

      // Restore status preserved when user removed the item keeping history
      const keptKeys = getKeptHistoryKeys(baseItem);
      if (keptKeys.length > 0) {
        try {
          const rawKept = localStorage.getItem('pathd_kept_history_status_v1');
          if (rawKept) {
            const keptMap = JSON.parse(rawKept);
            let kept: any = null;
            for (const k of keptKeys) {
              if (keptMap[k] && keptMap[k].status) {
                kept = keptMap[k];
                break;
              }
            }
            if (kept && kept.status) {
              return {
                ...baseItem,
                id: undefined,
                status: kept.status,
                completed_at: kept.completed_at ?? baseItem.completed_at,
                pages_read: kept.pages_read ?? baseItem.pages_read,
                last_seen_episode: kept.last_seen_episode ?? baseItem.last_seen_episode,
                rating: kept.rating ?? baseItem.rating,
                is_favorite: baseFav,
              };
            }
          }
        } catch (_) {}
      }
    }

    return { ...baseItem, is_favorite: baseFav };
  };

  const [selectedItem, setSelectedItem] = useState<any>(() => resolveItemForCurrentUser(initialItem, isFavorite || undefined));
  const isPathdApp = Boolean(selectedItem?.item_type === 'app' && selectedItem?.external_id === 'pathd');
  const [pathdGiftClaimed, setPathdGiftClaimed] = useState(false);
  const [pathdGiftLoading, setPathdGiftLoading] = useState(false);
  const [pathdGiftError, setPathdGiftError] = useState<string | null>(null);

  useEffect(() => {
    if (!isPathdApp) return;
    const handlePathdAdded = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      const updated = detail?.item;
      if (updated && updated.item_type === 'app' && updated.external_id === 'pathd') {
        setSelectedItem((prev: any) => (prev ? { ...prev, ...updated, image_url: '/pathd-poster.svg' } : updated));
      }
    };
    window.addEventListener('library-updated', handlePathdAdded);
    return () => window.removeEventListener('library-updated', handlePathdAdded);
  }, [isPathdApp]);

  useEffect(() => {
    if (isFavorite !== undefined) {
      setSelectedItem((prev: any) => {
        if (!prev || prev.is_favorite === isFavorite) return prev;
        return { ...prev, is_favorite: isFavorite };
      });
    }
  }, [isFavorite]);
  const [isCoverPeek, setIsCoverPeek] = useState(false);
  const [isEpisodeCoverRevealed, setIsEpisodeCoverRevealed] = useState(false);
  
  const [itemReviews, setItemReviews] = useState<any[]>([]);
  const [userRating, setUserRating] = useState<number>(0);
  const [userComment, setUserComment] = useState<string>('');
  const [userIsSpoiler, setUserIsSpoiler] = useState<boolean>(false);
  const [revealedReviewSpoilers, setRevealedReviewSpoilers] = useState<Record<number, boolean>>({});
  const [commentMedia, setCommentMedia] = useState<SelectedKlipyMedia | null>(null);
  const [newCommentText, setNewCommentText] = useState<string>('');
  const [newCommentMedia, setNewCommentMedia] = useState<SelectedKlipyMedia | null>(null);
  const [isPostingComment, setIsPostingComment] = useState<boolean>(false);
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [editingCommentText, setEditingCommentText] = useState<string>('');
  const [editingCommentMedia, setEditingCommentMedia] = useState<SelectedKlipyMedia | null>(null);
  const [pagesReadVal, setPagesReadVal] = useState<number | ''>(0);
  const [gameTimeFormat, setGameTimeFormat] = useState<'hm' | 'decimal'>(() => {
    try {
      return localStorage.getItem('pathd_game_time_format_v1') === 'decimal' ? 'decimal' : 'hm';
    } catch {
      return 'hm';
    }
  });
  const [decimalHoursDraft, setDecimalHoursDraft] = useState<string | null>(null);
  const [totalPagesVal, setTotalPagesVal] = useState<number | ''>('');
  const [hasInteractedWithTime, setHasInteractedWithTime] = useState<boolean>(false);
  const [isSavingReview, setIsSavingReview] = useState(false);
  const [replyTarget, setReplyTarget] = useState<{ rootReviewId: number; replyToUser: string; targetReviewId: number } | null>(null);
  const [reviewStarFilter, setReviewStarFilter] = useState<'all' | 5 | 4 | 3 | 2 | 1>('all');
  const [reviewSortMode, setReviewSortMode] = useState<'helpful' | 'newest'>('helpful');
  const workCommentInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [replyText, setReplyText] = useState<string>('');
  const [replyMedia, setReplyMedia] = useState<SelectedKlipyMedia | null>(null);
  const REPLIES_PAGE_SIZE = 5;
  const [collapsedReplies, setCollapsedReplies] = useState<Record<number, boolean>>({});
  const [visibleRepliesCount, setVisibleRepliesCount] = useState<Record<number, number>>({});
  const [commentSortMode, setCommentSortMode] = useState<CommentSortMode>('relevance');
  const [isSubmittingReply, setIsSubmittingReply] = useState<boolean>(false);
  const [isEditingComment, setIsEditingComment] = useState<boolean>(false);
  const [editingReplyId, setEditingReplyId] = useState<number | null>(null);
  const [editingReplyText, setEditingReplyText] = useState<string>('');
  const [editingReplyMedia, setEditingReplyMedia] = useState<SelectedKlipyMedia | null>(null);
  const [activeBottomTab, setActiveBottomTab] = useState<'reviews' | 'notes' | 'comments'>('reviews');
  const [privateNoteText, setPrivateNoteText] = useState<string>('');
  const [savedPrivateNoteText, setSavedPrivateNoteText] = useState<string>('');
  const [privateNoteUpdatedAt, setPrivateNoteUpdatedAt] = useState<string | null>(null);
  const [privateNoteLoading, setPrivateNoteLoading] = useState<boolean>(false);
  const [privateNoteSaving, setPrivateNoteSaving] = useState<boolean>(false);
  const [privateNoteFeedback, setPrivateNoteFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const privateNoteDebounceRef = useRef<number | null>(null);
  const privateNoteTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [newCommentIsSpoiler, setNewCommentIsSpoiler] = useState<boolean>(false);
  const [showCommentsSpoilerModal, setShowCommentsSpoilerModal] = useState<boolean>(false);
  const [deleteCommentId, setDeleteCommentId] = useState<number | null>(() => {
    if (typeof window === 'undefined') return null;
    const p = new URLSearchParams(window.location.search);
    const id = p.get('delete_comment');
    return id ? Number(id) : null;
  });

  // Klipy Picker Modal state
  const [klipyPickerTarget, setKlipyPickerTarget] = useState<'comment' | 'reply' | 'edit_reply' | 'edit_comment' | null>(null);

  // Game & Manga relations & Navigation history
  const [gameRelations, setGameRelations] = useState<{ collections?: any[], bundle_games?: any[], editions?: any[], dlcs?: any[], parent_game?: any } | null>(null);
  const [isLoadingGameRelations, setIsLoadingGameRelations] = useState<boolean>(false);
  const [mangaRelations, setMangaRelations] = useState<{ sequels_prequels?: any[], spin_offs_side_stories?: any[], other_relations?: any[] } | null>(null);
  const [isLoadingMangaRelations, setIsLoadingMangaRelations] = useState<boolean>(false);
  const [historyStack, setHistoryStack] = useState<any[]>([]);

  const [descExpanded, setDescExpanded] = useState(false);
  const [translatedDesc, setTranslatedDesc] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [showOriginalDesc, setShowOriginalDesc] = useState(true);
  const [translatedItemReviews, setTranslatedItemReviews] = useState<Record<number, { text: string; show: boolean; loading?: boolean }>>({});
  const mouseDownOnBackdropRef = useRef(false);
  const [episodes, setEpisodes] = useState<any[]>([]);
  const [skippedSpecials, setSkippedSpecials] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem('pathd_guide_skipped_eps_v1');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const handleToggleSpecialSkip = async (ep: any, extIdKey: string) => {
    if (!user || !extIdKey) return;
    const prevMap = skippedSpecials;
    const targetSkipped = !Boolean(skippedSpecials[extIdKey]);
    const nextMap: Record<string, boolean> = { ...skippedSpecials };
    if (targetSkipped) nextMap[extIdKey] = true;
    else delete nextMap[extIdKey];
    setSkippedSpecials(nextMap);
    try {
      localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(nextMap));
    } catch {}

    if (targetSkipped) {
      setGlobalProgress(prev => ({ ...prev, [extIdKey]: false }));
    }

    try {
      await apiClient.post('/lists/progress/bulk-set-episodes', {
        external_ids: [extIdKey],
        completed: false,
        skipped: targetSkipped,
        item_type: selectedItem?.item_type === 'anime' ? 'anime' : 'series',
      });
      window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: [extIdKey], item: selectedItem } }));
      if (onUpdate) {
        setTimeout(() => onUpdate(), 350);
      }
    } catch (err) {
      console.error('Failed to toggle special episode skip', err);
      setSkippedSpecials(prevMap);
      try {
        localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(prevMap));
      } catch {}
    }
  };

  useEffect(() => {
    if (!user || !selectedItem?.external_id) return;
    if (selectedItem.item_type !== 'series' && selectedItem.item_type !== 'anime') return;
    const cachedAll = getCachedSeries(`${selectedItem.external_id}_all_episodes`);
    if (!Array.isArray(cachedAll) || cachedAll.length === 0) return;
    const specialIds = cachedAll
      .filter((e: any) => (e.is_significant_special || e.ep_type === 'significant_special') && !e.is_extra)
      .map((e: any) => {
        const raw = String(e.external_id || e.id || '');
        return raw.startsWith('tvm-ep-') || raw.startsWith('anilist') ? raw : `tvm-ep-${raw}`;
      })
      .filter(Boolean);
    if (specialIds.length === 0) return;
    let cancelled = false;
    apiClient.post('/users/me/progress/bulk-check', { external_ids: specialIds, only_skipped: true })
      .then((res) => {
        if (cancelled || !res.data || typeof res.data !== 'object') return;
        setSkippedSpecials(prev => {
          const next = { ...prev };
          let changed = false;
          for (const [id, isSk] of Object.entries(res.data as Record<string, boolean>)) {
            if (isSk && !next[id]) {
              next[id] = true;
              changed = true;
            } else if (!isSk && next[id]) {
              delete next[id];
              changed = true;
            }
          }
          if (changed) {
            try {
              localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(next));
            } catch {}
          }
          return changed ? next : prev;
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user, selectedItem?.external_id, selectedItem?.item_type, episodes.length]);
  const [seasons, setSeasons] = useState<any[]>(() => {
    if (Array.isArray(initialItem?.seasons) && initialItem.seasons.length > 0) {
      return [...initialItem.seasons].sort((a: any, b: any) => {
        if (a.season_number === 0) return 1;
        if (b.season_number === 0) return -1;
        return a.season_number - b.season_number;
      });
    }
    const isSeriesOrComic = (initialItem?.item_type === 'series' || initialItem?.item_type === 'anime' || initialItem?.item_type === 'comic') && initialItem?.external_id;
    if (isSeriesOrComic) {
      const cachedMeta = getCachedSeriesMetadata(initialItem.external_id);
      if (cachedMeta && Array.isArray(cachedMeta.seasons) && cachedMeta.seasons.length > 0) {
        return [...cachedMeta.seasons].sort((a: any, b: any) => {
          if (a.season_number === 0) return 1;
          if (b.season_number === 0) return -1;
          return a.season_number - b.season_number;
        });
      }
    }
    return [];
  });
  const [activeSeason, setActiveSeason] = useState<number | null>(null);
  const [seasonEpisodes, setSeasonEpisodes] = useState<{ [seasonNumber: number]: any[] }>({});
  const [globalProgress, setGlobalProgress] = useState<Record<string, boolean>>({});
  const [isLoadingSeasonEpisodes, setIsLoadingSeasonEpisodes] = useState(false);
  const [isLoadingSeasons, setIsLoadingSeasons] = useState(false);
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(false);
  const [bulkProgressLabel, setBulkProgressLabel] = useState<string | null>(null);
  const [loadingSeasonNum, setLoadingSeasonNum] = useState<number | null>(null);
  const [contentRateLimit, setContentRateLimit] = useState<{ category: string; resetAt: number; reason: string } | null>(null);

  const formatContentResetInfo = (resetAtSecs: number, lang: string) => {
    const isEs = lang === 'es';
    const now = Date.now();
    const resetMs = resetAtSecs * 1000;
    const diffSecs = Math.max(0, Math.round((resetMs - now) / 1000));
    const diffMins = Math.round(diffSecs / 60);
    const diffHours = Math.floor(diffMins / 60);
    const remMins = diffMins % 60;

    const resetDate = new Date(resetMs);
    const isToday = resetDate.toDateString() === new Date().toDateString();

    const timeStr = resetDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = resetDate.toLocaleDateString([], { day: 'numeric', month: 'short' });

    let fullTimeDisplay = '';
    if (isToday) {
      fullTimeDisplay = isEs ? `Hoy a las ${timeStr} hs` : `Today at ${timeStr}`;
    } else {
      fullTimeDisplay = isEs ? `El ${dateStr} a las ${timeStr} hs` : `${dateStr} at ${timeStr}`;
    }

    let relativeDisplay = '';
    if (diffHours > 0) {
      relativeDisplay = isEs 
        ? `en ~${diffHours} h${remMins > 0 ? ` ${remMins} min` : ''}` 
        : `in ~${diffHours}h${remMins > 0 ? ` ${remMins}m` : ''}`;
    } else if (diffMins > 0) {
      relativeDisplay = isEs ? `en ~${diffMins} min` : `in ~${diffMins} min`;
    } else {
      relativeDisplay = isEs ? 'en unos instantes' : 'in a few moments';
    }

    return { fullTimeDisplay, relativeDisplay };
  };

  
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);
  const zoomedImagePushedHistoryRef = useRef(false);

  const closeZoomedImage = useCallback(() => {
    if (zoomedImagePushedHistoryRef.current && typeof window !== 'undefined') {
      zoomedImagePushedHistoryRef.current = false;
      window.history.back();
    } else {
      setZoomedImage(null);
    }
  }, []);

  useEffect(() => {
    if (!zoomedImage) return;
    if (typeof window !== 'undefined' && !zoomedImagePushedHistoryRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), itemZoomedImage: true },
        '',
        window.location.href
      );
      zoomedImagePushedHistoryRef.current = true;
    }

    const handlePopState = () => {
      if (zoomedImagePushedHistoryRef.current) {
        zoomedImagePushedHistoryRef.current = false;
      }
      setZoomedImage(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeZoomedImage();
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [zoomedImage, closeZoomedImage]);
  const [showMenu, setShowMenu] = useState(false);
  const [showShelfMenu, setShowShelfMenu] = useState(false);
  const [showEpisodeMenu, setShowEpisodeMenu] = useState(false);
  const [openEpisodeMenuId, setOpenEpisodeMenuId] = useState<number | null>(null);
  const [openSeasonMenuId, setOpenSeasonMenuId] = useState<number | null>(null);
  const [episodeActionItem, setEpisodeActionItem] = useState<{ ep: any, listId: number } | null>(null);
  const [seasonActionItem, setSeasonActionItem] = useState<any | null>(null);
  const [showAllWatchedMenu, setShowAllWatchedMenu] = useState(false);
  const [showSingleWatchedMenu, setShowSingleWatchedMenu] = useState(false);
  const [consumptionHistory, setConsumptionHistory] = useState<string[]>([]);
  const [consumptionEntries, setConsumptionEntries] = useState<{ id?: number, consumed_at: string, is_hundred_percent: boolean }[]>([]);
  
  const [showReconsumedModal, setShowReconsumedModal] = useState(false);
  const [showSeriesScopeModal, setShowSeriesScopeModal] = useState(false);
  const [pendingSeriesScopeAction, setPendingSeriesScopeAction] = useState<'mark_all' | 'mark_again' | 'remove' | 'toggle'>('toggle');
  const [showHundredPercentDecisionModal, setShowHundredPercentDecisionModal] = useState(false);
  const [showStatusChangeModal, setShowStatusChangeModal] = useState(false);
  const [pendingStatusChange, setPendingStatusChange] = useState<string | null>(null);
  const [showRemoveShelfModal, setShowRemoveShelfModal] = useState(false);
  const [showReportMediaModal, setShowReportMediaModal] = useState(false);
  const [showProgressPickerModal, setShowProgressPickerModal] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = new URLSearchParams(window.location.search);
    return p.get('modal') === 'progress_picker';
  });
  const [progressPickerTarget, setProgressPickerTarget] = useState<'time' | 'pages_read' | 'total_pages'>(() => {
    if (typeof window === 'undefined') return 'time';
    const p = new URLSearchParams(window.location.search);
    const target = p.get('picker');
    if (target === 'pages_read' || target === 'total_pages' || target === 'time') return target;
    return 'time';
  });
  const [reportReason, setReportReason] = useState('Contenido para adultos / explícito');
  const [showReportReasonSheet, setShowReportReasonSheet] = useState(false);
  const [reportReasonSheetDragY, setReportReasonSheetDragY] = useState(0);
  const reportReasonSheetStartYRef = useRef<number | null>(null);
  const hasPushedReportReasonSheetRef = useRef(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => setIsMobileViewport(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const toggleAllSeqRef = useRef<number>(0);

  // Dialog for prompt to mark previous missing episodes
  const [pendingPreviousPrompt, setPendingPreviousPrompt] = useState<{
    type: 'episode' | 'season';
    targetEp?: any;
    targetSeason?: any;
    missingEpisodes: any[];
  } | null>(null);

  const [comicVisibleCount, setComicVisibleCount] = useState<number>(100);

  // Dialog for comic issue status confirmations & re-read / unmark options
  const hasPushedPrevPromptRef = useRef(false);
  const hasPushedComicPromptRef = useRef(false);
  const [comicIssuePrompt, setComicIssuePrompt] = useState<{
    type: 'unmark_reading' | 'unmark_dropped' | 'read_options' | 'read_to_reading';
    cleanId: string;
    extId: string;
    issueNum: number;
    effectiveListId?: number;
  } | null>(null);

  // Dialog for series/anime episode status confirmations & re-watch / unmark options
  const [seriesEpisodePrompt, setSeriesEpisodePrompt] = useState<{
    type: 'unmark_watching' | 'unmark_dropped' | 'watched_options' | 'watched_to_watching';
    cleanId: string;
    extId: string;
    epData: any;
    effectiveListId?: number;
  } | null>(null);

  const getMissingPreviousEpisodesForEp = (ep: any, passedAllEps?: any[]) => {
    const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_') || String(selectedItem?.external_id || '').startsWith('cv_issue_') || String(selectedItem?.external_id || '').startsWith('metron_series_') || String(selectedItem?.external_id || '').startsWith('metron_issue_');
    const cleanId = String(selectedItem?.external_id || selectedItem?.id || '').replace('tvm-ep-', '').replace('cv_vol_', '').replace('cv_issue_', '').replace('cv_', '').replace('metron_series_', '').replace('metron_issue_', '');
    
    let allEps: any[] = [];
    const flattenedSeasonEps = Object.values(seasonEpisodes || {}).flat();
    const poolCandidates = [
      passedAllEps,
      flattenedSeasonEps,
      getCachedSeries(`${cleanId}_all_episodes_v2`),
      getCachedSeries(`${selectedItem?.external_id}_all_episodes_v2`),
      getCachedSeries(`${cleanId}_all_episodes`),
      getCachedSeries(`cv_vol_${cleanId}_all_episodes`),
      getCachedSeries(`${selectedItem?.external_id}_all_episodes`),
      seasonEpisodes[1],
      (seasonEpisodes && seasonEpisodes[ep?.season_number || 1])
    ];
    for (const c of poolCandidates) {
      if (Array.isArray(c) && c.length > allEps.length) {
        allEps = c;
      }
    }

    if (!allEps || !Array.isArray(allEps) || allEps.length === 0) {
      return [];
    }

    const getIssueNum = (x: any) => {
      if (x == null) return -1;
      if (x.issue_number != null && !isNaN(parseFloat(x.issue_number))) return parseFloat(x.issue_number);
      if (x.episode_number != null && !isNaN(parseFloat(x.episode_number))) return parseFloat(x.episode_number);
      if (x.name) {
        const match = String(x.name).match(/#(\d+(\.\d+)?)/);
        if (match) return parseFloat(match[1]);
      }
      if (x.title) {
        const match = String(x.title).match(/#(\d+(\.\d+)?)/);
        if (match) return parseFloat(match[1]);
      }
      return -1;
    };

    if (isComic) {
      const stripComicPrefix = (val: any) =>
        String(val || '')
          .replace('cv_issue_metron_issue_', '')
          .replace('cv_issue_', '')
          .replace('metron_issue_', '')
          .replace('cv_', '')
          .replace('metron_', '');
      const targetEpNum = getIssueNum(ep);
      const cleanEpId = stripComicPrefix(ep.id || ep.external_id);

      // Build fast lookup set of completed issue numbers and IDs for O(1) lookups
      const completedExtIds = new Set<string>();
      const completedIssueNums = new Set<number>();

      Object.keys(globalProgress).forEach(k => {
        if (globalProgress[k]) {
          const cleanK = stripComicPrefix(k);
          completedExtIds.add(k);
          if (cleanK) {
            completedExtIds.add(cleanK);
            completedExtIds.add(`cv_issue_${cleanK}`);
            completedExtIds.add(`metron_issue_${cleanK}`);
          }
        }
      });

      (episodes || []).forEach((x: any) => {
        if (x.is_completed || x.completed_at) {
          const cleanX = stripComicPrefix(x.external_id || x.id);
          if (cleanX) {
            completedExtIds.add(cleanX);
            completedExtIds.add(`cv_issue_${cleanX}`);
            completedExtIds.add(`metron_issue_${cleanX}`);
          }
          if (x.external_id) completedExtIds.add(x.external_id);
          const xNum = getIssueNum(x);
          if (xNum >= 0) completedIssueNums.add(xNum);
        }
      });

      // Sort issues using the exact same hybrid order displayed in the modal
      const sortedIssues = sortComicIssues(allEps);

      const isIssueCompleted = (itemEp: any) => {
        const rawId = stripComicPrefix(itemEp.id || itemEp.external_id);
        const extKey = itemEp.external_id || (String(itemEp.id || '').startsWith('metron_') || String(itemEp.id || '').startsWith('cv_') ? String(itemEp.id) : `metron_issue_${rawId}`);
        const itemEpNum = getIssueNum(itemEp);

        if (
          completedExtIds.has(extKey) ||
          completedExtIds.has(rawId) ||
          completedExtIds.has(`cv_issue_${rawId}`) ||
          completedExtIds.has(`metron_issue_${rawId}`) ||
          (itemEp.id && completedExtIds.has(String(itemEp.id))) ||
          (itemEp.external_id && completedExtIds.has(itemEp.external_id))
        ) {
          return true;
        }
        if (itemEpNum >= 0 && completedIssueNums.has(itemEpNum)) {
          return true;
        }

        const cachedState =
          getCachedSeries(`issue_state_${extKey}`) ||
          getCachedSeries(`issue_state_metron_issue_${rawId}`) ||
          getCachedSeries(`issue_state_cv_issue_${rawId}`);
        if (cachedState && (cachedState.status === 'read' || cachedState.is_completed)) return true;

        return false;
      };

      // Use the exact visual order in sortedIssues so "mark previous" always matches the list
      const targetIndex = sortedIssues.findIndex((itemEp: any) => {
        const cleanItemId = stripComicPrefix(itemEp.id || itemEp.external_id);
        return (
          (cleanEpId && cleanItemId && cleanEpId === cleanItemId) ||
          (ep.external_id && itemEp.external_id && ep.external_id === itemEp.external_id) ||
          String(itemEp.id) === String(ep.id)
        );
      });

      let precedingIssues: any[] = [];
      if (targetIndex > 0) {
        precedingIssues = sortedIssues.slice(0, targetIndex);
      } else if (targetIndex < 0 && targetEpNum > 0) {
        precedingIssues = sortedIssues.filter((itemEp: any) => {
          const n = getIssueNum(itemEp);
          return n >= 0 && n < targetEpNum;
        });
      }

      if (precedingIssues.length === 0) {
        return [];
      }

      // Find closest previous completed issue
      let lastMarkedIndex = -1;
      for (let i = precedingIssues.length - 1; i >= 0; i--) {
        if (isIssueCompleted(precedingIssues[i])) {
          lastMarkedIndex = i;
          break;
        }
      }

      const sliceStart = lastMarkedIndex !== -1 ? lastMarkedIndex + 1 : 0;
      const candidates = precedingIssues.slice(sliceStart);
      const missing = candidates.filter((itemEp: any) => !isIssueCompleted(itemEp));

      return missing;
    }

    // Series / Anime Episodes Logic
    // Exclude extras and optional specials when checking consecutive missing regular episodes,
    // so skipping specials never triggers false "mark previous" prompts when the previous regular episode is already watched.
    const isOptionalSpecial = (e: any) => Boolean(
      e.is_extra ||
      e.ep_type === 'insignificant_special' ||
      e.is_significant_special ||
      e.ep_type === 'significant_special' ||
      e.season_number === 0 ||
      e.episode_number == null
    );
    if (isOptionalSpecial(ep)) {
      return [];
    }
    const canonicalEps = allEps.filter((e: any) => !isOptionalSpecial(e) && e.season_number > 0);

    const sortedAllEps = [...canonicalEps].sort((a: any, b: any) => {
      const sA = a.season_number || 1;
      const sB = b.season_number || 1;
      if (sA !== sB) return sA - sB;
      if (a.episode_number !== b.episode_number) {
        return (a.episode_number || 0) - (b.episode_number || 0);
      }
      return (a.id || 0) - (b.id || 0);
    });

    const targetSeason = ep.season_number || 1;
    const targetEpNumber = ep.episode_number ?? 0;

    // Episode S1E1 never has preceding missing episodes
    if (targetSeason === 1 && targetEpNumber === 1) {
      return [];
    }

    const targetIndex = sortedAllEps.findIndex((itemEp: any) => {
      if (ep.id && (String(itemEp.id) === String(ep.id) || (itemEp.external_id && itemEp.external_id === `tvm-ep-${ep.id}`))) return true;
      if (ep.external_id && itemEp.external_id && itemEp.external_id === ep.external_id) return true;
      if (itemEp.season_number === targetSeason && itemEp.episode_number === targetEpNumber) return true;
      return false;
    });

    const completedEpIds = new Set<string>();
    const completedEpKeys = new Set<string>();

    Object.keys(globalProgress).forEach(k => {
      if (globalProgress[k]) {
        completedEpIds.add(k);
        const cleanK = k.replace('tvm-ep-', '');
        completedEpIds.add(cleanK);
        completedEpIds.add(`tvm-ep-${cleanK}`);
      }
    });

    (episodes || []).forEach((x: any) => {
      const extKey = x.external_id ? String(x.external_id) : '';
      const explicitGlobal = extKey && globalProgress[extKey] !== undefined ? Boolean(globalProgress[extKey]) : undefined;
      const isRowCompleted = explicitGlobal !== undefined ? explicitGlobal : Boolean(x.is_completed);
      if (isRowCompleted) {
        if (extKey) {
          completedEpIds.add(extKey);
          const cleanX = extKey.replace('tvm-ep-', '');
          completedEpIds.add(cleanX);
          completedEpIds.add(`tvm-ep-${cleanX}`);
        }
        if (x.season_number != null && x.episode_number != null) {
          completedEpKeys.add(`s${x.season_number}_e${x.episode_number}`);
        } else if (x.title) {
          const mSe = String(x.title).match(/S(\d+)E(\d+)/i);
          if (mSe) {
            completedEpKeys.add(`s${parseInt(mSe[1], 10)}_e${parseInt(mSe[2], 10)}`);
          }
        }
      }
    });

    const isEpCompleted = (itemEp: any) => {
      const epIdStr = String(itemEp.id);
      const extKey = `tvm-ep-${epIdStr}`;
      if (completedEpIds.has(extKey) || completedEpIds.has(epIdStr) || (itemEp.external_id && completedEpIds.has(itemEp.external_id))) {
        return true;
      }
      if (itemEp.season_number != null && itemEp.episode_number != null && completedEpKeys.has(`s${itemEp.season_number}_e${itemEp.episode_number}`)) {
        return true;
      }
      return false;
    };

    let precedingEps: any[] = [];
    if (targetIndex > 0) {
      precedingEps = sortedAllEps.slice(0, targetIndex);
    } else if (targetIndex < 0) {
      precedingEps = sortedAllEps.filter((itemEp: any) => {
        const s = itemEp.season_number || 1;
        const e = itemEp.episode_number ?? 0;
        if (s < targetSeason) return true;
        if (s === targetSeason && e < targetEpNumber) return true;
        return false;
      });
    }

    if (precedingEps.length === 0) return [];

    // Walk backwards and stop at the first already-marked episode:
    // only return the contiguous unmarked episodes immediately preceding the target.
    let lastMarkedIndex = -1;
    for (let i = precedingEps.length - 1; i >= 0; i--) {
      if (isEpCompleted(precedingEps[i])) {
        lastMarkedIndex = i;
        break;
      }
    }

    const sliceStart = lastMarkedIndex !== -1 ? lastMarkedIndex + 1 : 0;
    return precedingEps.slice(sliceStart);
  };

  const getMissingPreviousEpisodesForSeason = (s: any) => {
    const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
    let allEps = getCachedSeries(cacheKeyAll);
    if (!allEps || !Array.isArray(allEps)) return [];

    if (s.is_extras || s.season_number === 0) return [];

    const targetSeason = s.season_number;

    const completedEpIds = new Set<string>();
    const completedEpKeys = new Set<string>();
    Object.keys(globalProgress).forEach(k => {
      if (globalProgress[k]) {
        completedEpIds.add(k);
        const cleanK = k.replace('tvm-ep-', '');
        completedEpIds.add(cleanK);
        completedEpIds.add(`tvm-ep-${cleanK}`);
      }
    });
    (episodes || []).forEach((x: any) => {
      const extKey = x.external_id ? String(x.external_id) : '';
      const explicitGlobal = extKey && globalProgress[extKey] !== undefined ? Boolean(globalProgress[extKey]) : undefined;
      const isRowCompleted = explicitGlobal !== undefined ? explicitGlobal : Boolean(x.is_completed);
      if (isRowCompleted) {
        if (extKey) {
          completedEpIds.add(extKey);
          const cleanX = extKey.replace('tvm-ep-', '');
          completedEpIds.add(cleanX);
          completedEpIds.add(`tvm-ep-${cleanX}`);
        }
        if (x.season_number != null && x.episode_number != null) {
          completedEpKeys.add(`s${x.season_number}_e${x.episode_number}`);
        } else if (x.title) {
          const mSe = String(x.title).match(/S(\d+)E(\d+)/i);
          if (mSe) {
            completedEpKeys.add(`s${parseInt(mSe[1], 10)}_e${parseInt(mSe[2], 10)}`);
          }
        }
      }
    });

    const isEpCompleted = (itemEp: any) => {
      const epIdStr = String(itemEp.id);
      const extKey = `tvm-ep-${epIdStr}`;
      if (completedEpIds.has(extKey) || completedEpIds.has(epIdStr) || (itemEp.external_id && completedEpIds.has(itemEp.external_id))) {
        return true;
      }
      if (itemEp.season_number != null && itemEp.episode_number != null && completedEpKeys.has(`s${itemEp.season_number}_e${itemEp.episode_number}`)) {
        return true;
      }
      return false;
    };

    const precedingRegularEps = allEps
      .filter((itemEp: any) => (
        !itemEp.is_extra &&
        itemEp.ep_type !== 'insignificant_special' &&
        !itemEp.is_significant_special &&
        itemEp.ep_type !== 'significant_special' &&
        itemEp.season_number > 0 &&
        itemEp.episode_number != null &&
        itemEp.season_number < targetSeason
      ))
      .sort((a: any, b: any) => (a.season_number - b.season_number) || ((a.episode_number || 0) - (b.episode_number || 0)));

    if (precedingRegularEps.length === 0) return [];

    // Walk backwards from the last regular episode before targetSeason and stop at the first already-marked one
    let lastMarkedIndex = -1;
    for (let i = precedingRegularEps.length - 1; i >= 0; i--) {
      if (isEpCompleted(precedingRegularEps[i])) {
        lastMarkedIndex = i;
        break;
      }
    }

    const sliceStart = lastMarkedIndex !== -1 ? lastMarkedIndex + 1 : 0;
    return precedingRegularEps.slice(sliceStart);
  };

  const handleSendMediaReport = async () => {
    if (!selectedItem) return;
    setIsSubmittingReport(true);
    setReportFeedback(null);
    try {
      await apiClient.post('/library/report-media', {
        item_type: selectedItem.item_type,
        external_id: String(selectedItem.external_id || selectedItem.id),
        title: selectedItem.title,
        image_url: selectedItem.image_url,
        reason: reportReason
      });
      setReportFeedback(language === 'es' ? '¡Gracias! El reporte fue enviado a los administradores.' : 'Thank you! The report has been sent to admins.');
      setTimeout(() => {
        closeSubModal(false);
        setReportFeedback(null);
      }, 1800);
    } catch (e: any) {
      setReportFeedback(language === 'es' ? 'Error al enviar reporte.' : 'Error sending report.');
    } finally {
      setIsSubmittingReport(false);
    }
  };

  useEffect(() => {
    setTranslatedDesc(null);
    setShowOriginalDesc(true);
    setTranslatedItemReviews({});
  }, [language]);

  const handleTranslateItemReview = async (reviewId: number, content: string) => {
    if (!content?.trim()) return;
    const existing = translatedItemReviews[reviewId];
    if (existing?.loading) return;
    if (existing?.text) {
      setTranslatedItemReviews(prev => ({ ...prev, [reviewId]: { ...existing, show: !existing.show } }));
      return;
    }
    setTranslatedItemReviews(prev => ({ ...prev, [reviewId]: { text: '', show: false, loading: true } }));
    try {
      const res = await apiClient.post('/translate/', { text: content, target_language: language });
      setTranslatedItemReviews(prev => ({
        ...prev,
        [reviewId]: { text: res.data?.translated_text || content, show: true, loading: false }
      }));
    } catch {
      setTranslatedItemReviews(prev => ({ ...prev, [reviewId]: { text: '', show: false, loading: false } }));
    }
  };

  const handleTranslateDescription = async (textToTranslate: string) => {
    if (!textToTranslate) return;
    if (translatedDesc) {
      setShowOriginalDesc(false);
      return;
    }
    try {
      setIsTranslating(true);
      const res = await apiClient.post('/translate/', { text: textToTranslate, target_language: language });
      if (res.data && res.data.translated_text) {
        setTranslatedDesc(res.data.translated_text);
        setShowOriginalDesc(false);
      }
    } catch (err) {
      console.error("Translation error:", err);
    } finally {
      setIsTranslating(false);
    }
  };

  const getDefaultStatus = (type: string) => {
    if (type === 'game') return 'plan_to_play';
    if (['book', 'comic', 'manga'].includes(type)) return 'plan_to_read';
    return 'plan_to_watch';
  };

  const getCompletedStatus = (type: string) => {
    if (['book', 'comic', 'manga'].includes(type)) return 'read';
    return 'completed';
  };

  const handleAddToShelf = async () => {
    if (!selectedItem) return;
    if (selectedItem.id && selectedItem.custom_badge !== 'from_guide') {
      // Already in shelf, show menu
      setShowShelfMenu(!showShelfMenu);
    } else {
      const preservedStatus =
        selectedItem.status &&
        !['plan_to_watch', 'plan_to_play', 'plan_to_read', 'untracked'].includes(selectedItem.status)
          ? selectedItem.status
          : getDefaultStatus(selectedItem.item_type);
      const resId = await ensureTracked(preservedStatus);
      if (resId) {
        onUpdate && onUpdate();
      }
    }
  };

  const handleToggleFavoriteClick = async () => {
    if (!user || !selectedItem?.id) return;
    const currentFav = Boolean(selectedItem.is_favorite ?? isFavorite);
    const newFav = !currentFav;

    if (newFav) {
      const isDlcOrExpansion = selectedItem?.item_type === 'game' && ['dlc', 'expansion'].includes(selectedItem?.badge || selectedItem?.custom_badge);
      const isUnconsumed = !isDlcOrExpansion && ['plan_to_watch', 'plan_to_read', 'plan_to_play'].includes(selectedItem?.status);
      if (isUnconsumed) return;
    }

    const updatedModalItem = { ...selectedItem, is_favorite: newFav };
    setSelectedItem(updatedModalItem);
    updateCachedShelfItem(updatedModalItem);

    try {
      const cachedLibStr = sessionStorage.getItem('pathd_lib_cache');
      if (cachedLibStr) {
        let cachedLib: any[] = JSON.parse(cachedLibStr);
        cachedLib = cachedLib.map((it: any) => {
          if (it.id === selectedItem.id || (it.external_id && it.external_id === selectedItem.external_id && it.item_type === selectedItem.item_type)) {
            return { ...it, is_favorite: newFav };
          }
          return it;
        });
        sessionStorage.setItem('pathd_lib_cache', JSON.stringify(cachedLib));
      }
    } catch (e) {}

    window.dispatchEvent(new CustomEvent('library-updated', {
      detail: { item: updatedModalItem }
    }));
    window.dispatchEvent(new CustomEvent('favorites-updated', {
      detail: {
        itemId: selectedItem.id,
        externalId: selectedItem.external_id,
        itemType: selectedItem.item_type,
        isFavorite: newFav,
        item: updatedModalItem
      }
    }));

    try {
      if (onToggleFavorite) {
        await onToggleFavorite(selectedItem.id, currentFav, updatedModalItem);
      } else {
        await apiClient.put(`/library/${selectedItem.id}`, { is_favorite: newFav });
      }
    } catch (err: any) {
      console.error("Failed to toggle favorite:", err);
      const rollbackItem = { ...selectedItem, is_favorite: currentFav };
      setSelectedItem(rollbackItem);
      updateCachedShelfItem(rollbackItem);
      window.dispatchEvent(new CustomEvent('library-updated', {
        detail: { item: rollbackItem }
      }));
      window.dispatchEvent(new CustomEvent('favorites-updated', {
        detail: {
          itemId: selectedItem.id,
          externalId: selectedItem.external_id,
          itemType: selectedItem.item_type,
          isFavorite: currentFav,
          item: rollbackItem
        }
      }));
      if (err.response?.data?.detail) {
        handleApiErrorNotice(err);
      }
      return;
    }

    if (onUpdate) {
      onUpdate(updatedModalItem);
    }
  };

  const handleMarkCompleted = async () => {
    if (!selectedItem) return;
    const compStatus = getCompletedStatus(selectedItem.item_type);
    const prevStatus = selectedItem.status;
    const prevCompletedAt = selectedItem.completed_at;

    if (selectedItem.id) {
      const optimisticItem = {
        ...selectedItem,
        status: compStatus,
        completed_at: selectedItem.completed_at || new Date().toISOString()
      };
      setSelectedItem((prev: any) => prev ? optimisticItem : null);
      updateCachedShelfItem(optimisticItem);
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: optimisticItem } }));
      onUpdate && onUpdate(optimisticItem);

      try {
        const res = await updateLibraryStatusSafe(selectedItem.id, compStatus);
        const updatedItem = { ...optimisticItem, ...res };
        setSelectedItem((prev: any) => prev ? updatedItem : null);
        updateCachedShelfItem(updatedItem);
        window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedItem } }));
        onUpdate && onUpdate(updatedItem);
        
        if (user) {
          apiClient.get(`/library/${selectedItem.id}/consumption-history`)
            .then(hRes => {
              if (hRes.data && hRes.data.history) {
                setConsumptionHistory(hRes.data.history);
              }
            })
            .catch(console.error);
        }
      } catch (e: any) {
        const rollbackItem = { ...selectedItem, status: prevStatus, completed_at: prevCompletedAt };
        setSelectedItem((prev: any) => prev ? rollbackItem : null);
        updateCachedShelfItem(rollbackItem);
        window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: rollbackItem } }));
        onUpdate && onUpdate(rollbackItem);

        if (e.response?.data?.detail) {
          handleApiErrorNotice(e);
        } else {
          console.error(e);
        }
      }
    } else {
      await ensureTracked(compStatus);
    }
  };

  const handleToggleAllEpisodes = async (action?: 'mark_all' | 'mark_again' | 'remove' | 'toggle', scope: 'seasons_only' | 'seasons_and_specials' | 'all' | 'extras_only' = 'seasons_and_specials', passedEpisodes?: any[]) => {
    if (!selectedItem) return;
    const isComic = selectedItem.item_type === 'comic' || String(selectedItem.external_id || '').startsWith('cv_vol_') || String(selectedItem.external_id || '').startsWith('metron_series_');
    let effectiveListId = selectedItem.tracking_list_id;
    let newlyTrackedItem: any = null;
    if (!effectiveListId) {
      const defaultSt = isComic ? 'reading' : 'watching';
      const tracked = await ensureTracked(defaultSt);
      if (!tracked) return;
      if (typeof tracked === 'object') {
        newlyTrackedItem = tracked;
        effectiveListId = tracked.tracking_list_id;
      } else {
        effectiveListId = tracked;
      }
    }

    const isAllCompleted = isComic ? (selectedItem.status === 'read' || selectedItem.status === 'completed') : selectedItem.status === 'completed';
    const isMarkAgain = action === 'mark_again';
    const targetCompleted = (action === 'mark_all' || isMarkAgain) ? true : action === 'remove' ? false : !isAllCompleted;

    // When marking only regular seasons as watched, auto-skip unwatched significant specials
    if (targetCompleted && !isComic && scope === 'seasons_only') {
      const sourceEps = Array.isArray(passedEpisodes) && passedEpisodes.length > 0
        ? passedEpisodes
        : (getCachedSeries(`${selectedItem.external_id}_all_episodes`) || []);
      const significantSpecialKeys = sourceEps
        .filter((ep: any) => (ep.is_significant_special || ep.ep_type === 'significant_special') && !ep.is_extra)
        .map((ep: any) => {
          const rawId = String(ep.external_id || ep.id || '');
          if (!rawId) return '';
          return (rawId.startsWith('tvm-ep-') || rawId.startsWith('anilist')) ? rawId : `tvm-ep-${rawId}`;
        })
        .filter((k: string) => k && !skippedSpecials[k]);
      if (significantSpecialKeys.length > 0) {
        const nextSkipped: Record<string, boolean> = { ...skippedSpecials };
        significantSpecialKeys.forEach((k: string) => { nextSkipped[k] = true; });
        setSkippedSpecials(nextSkipped);
        try {
          localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(nextSkipped));
        } catch {}
        apiClient.post('/lists/progress/bulk-set-episodes', {
          external_ids: significantSpecialKeys,
          completed: false,
          skipped: true,
          item_type: selectedItem.item_type === 'anime' ? 'anime' : 'series',
        }).catch(() => {});
      }
    }

    // Sequence ID for race condition protection against rapid clicks
    const opSeq = ++toggleAllSeqRef.current;

    // 1. Optimistic UI: Immediately update selectedItem status so the button changes state in 0ms!
    const optimisticStatus = targetCompleted 
      ? (isComic ? 'read' : 'completed') 
      : (isComic ? 'plan_to_read' : 'plan_to_watch');

    const optimisticItem = {
      ...selectedItem,
      status: optimisticStatus,
      completed_at: targetCompleted ? (selectedItem.completed_at || new Date().toISOString()) : null,
      last_seen_episode: targetCompleted ? selectedItem.last_seen_episode : null,
      pages_read: isComic ? (targetCompleted ? (selectedItem.total_pages || selectedItem.pages_read) : 0) : selectedItem.pages_read
    };
    if (isComic && !targetCompleted) setPagesReadVal(0);
    setSelectedItem(optimisticItem);
    onUpdate && onUpdate(optimisticItem);

    // Helper: filter episodes strictly according to the chosen scope (seasons_only / seasons_and_specials / extras_only / all)
    const filterEpsByScope = (epsList: any[]): any[] => {
      if (!Array.isArray(epsList) || epsList.length === 0) return [];
      let filtered = [...epsList];
      if (!isComic) {
        if (scope === 'seasons_only') {
          filtered = filtered.filter((ep: any) => (
            !ep.is_significant_special &&
            !ep.is_extra &&
            ep.season_number > 0 &&
            ep.episode_number != null &&
            ep.ep_type !== 'significant_special' &&
            ep.ep_type !== 'insignificant_special'
          ));
        } else if (scope === 'seasons_and_specials') {
          filtered = filtered.filter((ep: any) => (
            !ep.is_extra &&
            ep.ep_type !== 'insignificant_special' &&
            ep.season_number !== 0
          ));
        } else if (scope === 'extras_only') {
          filtered = filtered.filter((ep: any) => (
            ep.is_extra ||
            ep.ep_type === 'insignificant_special' ||
            ep.season_number === 0
          ));
        }

        // Filter out unaired episodes when marking as watched: only mark episodes that already aired
        if (action !== 'remove') {
          const nowMs = Date.now();
          filtered = filtered.filter((ep: any) => {
            if (ep.airstamp) return new Date(ep.airstamp).getTime() <= nowMs;
            if (ep.airdate || ep.air_date) {
              const ad = ep.airdate || ep.air_date;
              const at = ep.airtime || '00:00';
              return new Date(`${ad}T${at}:00Z`).getTime() <= nowMs;
            }
            return true;
          });
        }
      }
      return filtered;
    };

    // 2. Optimistic UI: Immediately mark only the episodes matching the chosen scope so seasons and episode rows update in 0ms!
    const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
    let cachedAll = passedEpisodes || getCachedSeries(cacheKeyAll);
    const existingKnown: any[] = (cachedAll && Array.isArray(cachedAll) && cachedAll.length > 0)
      ? cachedAll
      : (episodes && episodes.length > 0 ? episodes : Object.values(seasonEpisodes).flat());

    const optimisticTargetEps = filterEpsByScope(existingKnown);
    if (optimisticTargetEps.length > 0) {
      const newProg: Record<string, boolean> = {};
      optimisticTargetEps.forEach((ep: any) => {
        if (isComic) {
          const cleanEpId = String(ep.id || ep.external_id || '').replace('cv_issue_', '').replace('cv_', '');
          const idKey = `cv_issue_${cleanEpId}`;
          newProg[idKey] = targetCompleted;
          if (cleanEpId) newProg[cleanEpId] = targetCompleted;
          if (ep.id) newProg[String(ep.id)] = targetCompleted;
          if (ep.external_id) newProg[ep.external_id] = targetCompleted;

          const stateToSave = targetCompleted ? {
            status: 'read',
            pages_read: ep.page_count || ep.total_pages || 0,
            total_pages: ep.page_count || ep.total_pages || null
          } : {
            status: '',
            pages_read: 0,
            total_pages: ep.page_count || ep.total_pages || null
          };
          setCachedSeries(`issue_state_cv_issue_${cleanEpId}`, stateToSave);
          setCachedSeries(`issue_state_${idKey}`, stateToSave);
          if (ep.external_id) setCachedSeries(`issue_state_${ep.external_id}`, stateToSave);
        } else {
          const idKey = ep.external_id || (typeof ep.id === 'string' && ep.id.startsWith('tvm-ep-') ? ep.id : `tvm-ep-${ep.id}`);
          if (idKey) newProg[idKey] = targetCompleted;
          if (ep.id) newProg[`tvm-ep-${ep.id}`] = targetCompleted;
        }
      });
      setGlobalProgress(prev => ({ ...prev, ...newProg }));
    }

    if (!cachedAll || !Array.isArray(cachedAll) || cachedAll.length === 0) {
      try {
        const endpoint = isComic ? `/search/comic/volume/${selectedItem.external_id}/issues` : `/search/series/${selectedItem.external_id}/episodes`;
        const epRes = await apiClient.get(endpoint);
        if (opSeq !== toggleAllSeqRef.current) return;
        if (Array.isArray(epRes.data) && epRes.data.length > 0) {
          cachedAll = epRes.data;
          setCachedSeries(cacheKeyAll, cachedAll);
          const extraProg: Record<string, boolean> = {};
          filterEpsByScope(cachedAll).forEach((ep: any) => {
            if (isComic) {
              const cleanEpId = String(ep.id || ep.external_id || '').replace('cv_issue_', '').replace('cv_', '');
              const idKey = `cv_issue_${cleanEpId}`;
              extraProg[idKey] = targetCompleted;
              if (cleanEpId) extraProg[cleanEpId] = targetCompleted;
              if (ep.id) extraProg[String(ep.id)] = targetCompleted;
              if (ep.external_id) extraProg[ep.external_id] = targetCompleted;

              const stateToSave = targetCompleted ? {
                status: 'read',
                pages_read: ep.page_count || ep.total_pages || 0,
                total_pages: ep.page_count || ep.total_pages || null
              } : {
                status: '',
                pages_read: 0,
                total_pages: ep.page_count || ep.total_pages || null
              };
              setCachedSeries(`issue_state_cv_issue_${cleanEpId}`, stateToSave);
              setCachedSeries(`issue_state_${idKey}`, stateToSave);
              if (ep.external_id) setCachedSeries(`issue_state_${ep.external_id}`, stateToSave);
            } else {
              const idKey = ep.external_id || (typeof ep.id === 'string' && ep.id.startsWith('tvm-ep-') ? ep.id : `tvm-ep-${ep.id}`);
              if (idKey) extraProg[idKey] = targetCompleted;
              if (ep.id) extraProg[`tvm-ep-${ep.id}`] = targetCompleted;
            }
          });
          setGlobalProgress(prev => ({ ...prev, ...extraProg }));
        }
      } catch (err) {
        console.error("Failed to fetch all episodes for bulk toggle", err);
      }
    }

    // Filter cachedAll according to chosen scope
    const targetEps: any[] = filterEpsByScope(cachedAll || []);

    setBulkProgressLabel(
      targetCompleted
        ? (language === 'es' ? (isComic ? 'Marcando números...' : 'Marcando episodios...') : (isComic ? 'Marking issues...' : 'Marking episodes...'))
        : (language === 'es' ? 'Actualizando progreso...' : 'Updating progress...')
    );
    try {
      const res = await apiClient.post(`/lists/${effectiveListId}/bulk-toggle-all-seasons`, {
        episodes: targetEps.length > 0 ? targetEps : (cachedAll || null),
        completed: targetCompleted,
        mark_again: isMarkAgain
      });

      // Discard stale response if the user triggered a newer action
      if (opSeq !== toggleAllSeqRef.current) return;

      let updatedList = episodes;
      if (episodes.length === 0) {
        const listRes = await apiClient.get(`/lists/${effectiveListId}`);
        if (opSeq !== toggleAllSeqRef.current) return;
        updatedList = listRes.data.items || [];
        setEpisodes(updatedList);
        setCachedSeries(`list_${effectiveListId}`, updatedList);
      }

      const allKnownEps: any[] = (cachedAll && Array.isArray(cachedAll) && cachedAll.length > 0) ? cachedAll : (episodes || []);
      const extIds = (updatedList.length > 0 ? updatedList : allKnownEps).map((x: any) => x.external_id || (x.id ? `cv_issue_${String(x.id).replace('cv_issue_', '').replace('cv_', '')}` : '')).filter(Boolean);
      let latestProg: Record<string, boolean> = {};
      if (!targetCompleted && extIds.length > 0) {
        const progRes = await apiClient.post('/users/me/progress/bulk-check', { external_ids: extIds });
        if (opSeq !== toggleAllSeqRef.current) return;
        latestProg = progRes.data || {};
        const resetProg: Record<string, boolean> = {};
        allKnownEps.forEach((ep: any) => {
          if (isComic) {
            const cleanEpId = String(ep.id || ep.external_id || '').replace('cv_issue_', '').replace('cv_', '');
            const idKey = `cv_issue_${cleanEpId}`;
            const isComp = !!latestProg[idKey] || !!latestProg[cleanEpId] || !!latestProg[String(ep.id)] || (ep.external_id ? !!latestProg[ep.external_id] : false);
            resetProg[idKey] = isComp;
            if (cleanEpId) resetProg[cleanEpId] = isComp;
            if (ep.id) resetProg[String(ep.id)] = isComp;
            if (ep.external_id) resetProg[ep.external_id] = isComp;
            const stateToSave = isComp ? {
              status: 'read',
              pages_read: ep.page_count || ep.total_pages || 0,
              total_pages: ep.page_count || ep.total_pages || null
            } : {
              status: '',
              pages_read: 0,
              total_pages: ep.page_count || ep.total_pages || null
            };
            setCachedSeries(`issue_state_cv_issue_${cleanEpId}`, stateToSave);
            setCachedSeries(`issue_state_${idKey}`, stateToSave);
            if (ep.external_id) setCachedSeries(`issue_state_${ep.external_id}`, stateToSave);
          } else {
            const idKey = ep.external_id || (typeof ep.id === 'string' && ep.id.startsWith('tvm-ep-') ? ep.id : `tvm-ep-${ep.id}`);
            if (idKey) resetProg[idKey] = !!latestProg[idKey];
          }
        });
        extIds.forEach((eid: string) => {
          resetProg[eid] = !!latestProg[eid];
        });
        setGlobalProgress(prev => ({ ...prev, ...resetProg }));
      } else if (!targetCompleted) {
        const resetProg: Record<string, boolean> = {};
        allKnownEps.forEach((ep: any) => {
          if (isComic) {
            const cleanEpId = String(ep.id || ep.external_id || '').replace('cv_issue_', '').replace('cv_', '');
            const idKey = `cv_issue_${cleanEpId}`;
            resetProg[idKey] = false;
            if (cleanEpId) resetProg[cleanEpId] = false;
            if (ep.id) resetProg[String(ep.id)] = false;
            if (ep.external_id) resetProg[ep.external_id] = false;
            const stateToSave = {
              status: '',
              pages_read: 0,
              total_pages: ep.page_count || ep.total_pages || null
            };
            setCachedSeries(`issue_state_cv_issue_${cleanEpId}`, stateToSave);
            setCachedSeries(`issue_state_${idKey}`, stateToSave);
            if (ep.external_id) setCachedSeries(`issue_state_${ep.external_id}`, stateToSave);
          } else {
            const idKey = ep.external_id || (typeof ep.id === 'string' && ep.id.startsWith('tvm-ep-') ? ep.id : `tvm-ep-${ep.id}`);
            if (idKey) resetProg[idKey] = false;
          }
        });
        setGlobalProgress(prev => ({ ...prev, ...resetProg }));
      }

      // Compute next status accurately:
      let nextStatus = res.data?.status;
      if (!nextStatus) {
        if (targetCompleted) {
          nextStatus = isComic ? 'read' : 'completed';
        } else {
          const hasAnyRemainingWatched = updatedList.some((it: any) => latestProg[it.external_id] || (latestProg[it.external_id] === undefined && it.is_completed));
          if (isComic) {
            nextStatus = hasAnyRemainingWatched ? 'reading' : 'plan_to_read';
          } else {
            nextStatus = hasAnyRemainingWatched ? 'watching' : 'plan_to_watch';
          }
        }
      }

      const baseItem = newlyTrackedItem ? { ...selectedItem, ...newlyTrackedItem } : selectedItem;
      const updatedSelected = {
        ...baseItem,
        status: nextStatus,
        completed_at: (nextStatus === 'completed' || nextStatus === 'read') ? (baseItem.completed_at || new Date().toISOString()) : null,
        pages_read: isComic && (nextStatus === 'plan_to_read' || !targetCompleted) ? 0 : baseItem.pages_read
      };
      setSelectedItem(updatedSelected);

      // Optimistically update sessionStorage so Home and Profile have the updated status immediately
      try {
        const cachedLibStr = sessionStorage.getItem('pathd_lib_cache');
        if (cachedLibStr) {
          let cachedLib: any[] = JSON.parse(cachedLibStr);
          const existsIdx = cachedLib.findIndex((it: any) => (updatedSelected.id && it.id === updatedSelected.id) || (it.external_id === updatedSelected.external_id && it.item_type === updatedSelected.item_type));
          if (existsIdx >= 0) {
            cachedLib[existsIdx] = { ...cachedLib[existsIdx], ...updatedSelected };
          } else if (updatedSelected.id) {
            cachedLib = [updatedSelected, ...cachedLib];
          }
          sessionStorage.setItem('pathd_lib_cache', JSON.stringify(cachedLib));
        }
      } catch (e) {}

      updateCachedShelfItem(updatedSelected);

      const targetId = updatedSelected.id;
      if (targetId && onStatusChange) {
        onStatusChange(targetId, nextStatus);
      }
      onUpdate && onUpdate(updatedSelected);

      if (targetId && user) {
        apiClient.get(`/library/${targetId}/consumption-history`)
          .then(hRes => {
            if (hRes.data) {
              if (hRes.data.history) setConsumptionHistory(hRes.data.history);
              if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
            }
          })
          .catch(console.error);
      }

      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedSelected } }));

      if (action !== 'remove') {
        const prevStatusAll = selectedItem?.status;
        const sourceEps = targetEps.length > 0 ? targetEps : (cachedAll || []);
        const newlyMarkedIds = sourceEps
          .map((ep: any) =>
            isComic
              ? (ep.external_id || `cv_issue_${String(ep.id || '').replace('cv_issue_', '').replace('cv_', '')}`)
              : (String(ep.external_id || '').startsWith('tvm-ep-') ? ep.external_id : `tvm-ep-${ep.id}`)
          )
          .filter((extId: string) => Boolean(extId) && !episodes.some((old: any) => old?.external_id === extId && Boolean(old?.is_completed)) && !globalProgress[extId]);
        showUndoToast(
          language === 'es'
            ? (isComic ? 'Todo leído' : 'Todo visto')
            : (isComic ? 'All read' : 'All watched'),
          async () => {
              const undoIdSet = new Set(newlyMarkedIds);
              if (newlyMarkedIds.length > 0) {
                const cleanUndoIds = new Set(newlyMarkedIds.map((id: string) => id.replace(/^cv_issue_metron_issue_|^metron_issue_|^cv_issue_|^cv_|^metron_/, '')));
                setGlobalProgress(prev => {
                  const next = { ...prev };
                  newlyMarkedIds.forEach((id: string) => {
                    next[id] = false;
                    if (isComic) {
                      const cleanId = id.replace(/^cv_issue_metron_issue_|^metron_issue_|^cv_issue_|^cv_|^metron_/, '');
                      next[cleanId] = false;
                      next[`cv_issue_${cleanId}`] = false;
                      next[`metron_issue_${cleanId}`] = false;
                      removeCachedSeries(`issue_state_cv_issue_${cleanId}`);
                      removeCachedSeries(`issue_state_metron_issue_${cleanId}`);
                      removeCachedSeries(`issue_state_${id}`);
                    }
                  });
                  return next;
                });
                setEpisodes(prev => prev.map((it: any) => {
                  const itExt = String(it?.external_id || '');
                  const itClean = itExt.replace(/^cv_issue_metron_issue_|^metron_issue_|^cv_issue_|^cv_|^metron_/, '');
                  const matched = undoIdSet.has(itExt) || (isComic && cleanUndoIds.has(itClean));
                  return matched ? { ...it, is_completed: false, completed_at: null } : it;
                }));
                await apiClient.post('/lists/progress/bulk-set-episodes', {
                  external_ids: newlyMarkedIds,
                  completed: false,
                  item_type: isComic ? 'comic' : (selectedItem?.item_type || 'series'),
                  title: selectedItem?.title || '',
                });
              }
              if (prevStatusAll && targetId) {
                await updateLibraryStatusSafe(targetId, prevStatusAll, { is_undo: true });
                setSelectedItem((prev: any) => prev ? { ...prev, status: prevStatusAll } : null);
                updateCachedShelfItem({ ...updatedSelected, status: prevStatusAll });
              }
              if (effectiveListId) {
                  const refreshRes = await apiClient.get(`/lists/${effectiveListId}`);
                  const refreshedList = refreshRes.data?.items || [];
                  setEpisodes(refreshedList);
                  setCachedSeries(`list_${effectiveListId}`, refreshedList);
                
              }
              window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: { ...updatedSelected, status: prevStatusAll } } }));
              window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: newlyMarkedIds, completed: false } }));
              onUpdate && onUpdate();
            
          },
          language
        );
      }
    } catch (err: any) {
      if (opSeq !== toggleAllSeqRef.current) return;
      console.error("Bulk toggle all seasons failed:", err?.response?.data || err);
    } finally {
      if (opSeq === toggleAllSeqRef.current) {
        setBulkProgressLabel(null);
      }
    }
  };

  const handleMarkDropped = async () => {
    if (!selectedItem) return;
    setShowMenu(false);
    
    const isDropped = selectedItem.status === 'dropped';
    let targetStatus = 'dropped';
    if (isDropped) {
      if (selectedItem.item_type === 'game') targetStatus = 'playing';
      else if (['book', 'comic', 'manga'].includes(selectedItem.item_type)) targetStatus = 'reading';
      else targetStatus = 'watching';
    }

    const prevStatus = selectedItem.status;

    if (selectedItem.id) {
      const optimisticItem = { ...selectedItem, status: targetStatus };
      setSelectedItem((prev: any) => prev ? optimisticItem : null);
      updateCachedShelfItem(optimisticItem);
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: optimisticItem } }));
      onUpdate && onUpdate(optimisticItem);

      try {
        const res = await updateLibraryStatusSafe(selectedItem.id, targetStatus);
        const updatedItem = { ...optimisticItem, ...res };
        setSelectedItem((prev: any) => prev ? updatedItem : null);
        updateCachedShelfItem(updatedItem);
        window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedItem } }));
        onUpdate && onUpdate(updatedItem);
      } catch (e) {
        const rollbackItem = { ...selectedItem, status: prevStatus };
        setSelectedItem((prev: any) => prev ? rollbackItem : null);
        updateCachedShelfItem(rollbackItem);
        window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: rollbackItem } }));
        onUpdate && onUpdate(rollbackItem);
        console.error(e);
      }
    } else {
      await ensureTracked(targetStatus);
    }
  };

  const handleToggleStatus = async (statusId: string, bypassModal = false) => {
    if (!selectedItem) return;
    const isCurrentlyCompleted = ['completed', 'read'].includes(selectedItem.status);
    const hasHistory = consumptionHistory && consumptionHistory.length > 0;
    
    // If completed or has history, and clicking a different non-completed status, prompt choice modal
    if (!bypassModal && (isCurrentlyCompleted || hasHistory) && statusId !== selectedItem.status && !['completed', 'read'].includes(statusId)) {
      setPendingStatusChange(statusId);
      setShowStatusChangeModal(true);
      return;
    }

    const isCurrentlyActive = selectedItem.status === statusId;
    let newStatus = statusId;
    if (isCurrentlyActive) {
      if (statusId === 'dropped' && (selectedItem.item_type === 'series' || selectedItem.item_type === 'anime')) {
        const hasProgress = episodes.some((ep: any) => ep.is_completed) || Object.values(globalProgress).some(Boolean) || !!selectedItem.last_seen_episode;
        newStatus = hasProgress ? 'watching' : getDefaultStatus(selectedItem.item_type);
      } else if (statusId === 'dropped' && selectedItem.item_type === 'comic') {
        const hasProgress = episodes.some((ep: any) => ep.is_completed) || Object.values(globalProgress).some(Boolean) || !!selectedItem.last_seen_episode;
        newStatus = hasProgress ? 'reading' : getDefaultStatus(selectedItem.item_type);
      } else {
        newStatus = getDefaultStatus(selectedItem.item_type);
      }
    }

    const previousStatus = selectedItem.status;
    const previousCompletedAt = selectedItem.completed_at;
    const optimisticCompletedAt = ['completed', 'read'].includes(newStatus) ? (selectedItem.completed_at || new Date().toISOString()) : null;

    let extraPayload: Record<string, any> = {};
    let clearedMangaIdsPromise: Promise<string[]> | null = null;
    let newlyMarkedMangaIdsPromise: Promise<string[]> | null = null;
    const prevPagesRead = selectedItem.pages_read || 0;
    const prevLastSeen = selectedItem.last_seen_episode || null;
    if (selectedItem.item_type === 'movie' && (newStatus === 'completed' || newStatus === 'plan_to_watch')) {
      setPagesReadVal(0);
      setHasInteractedWithTime(false);
      extraPayload = { pages_read: 0 };
    } else if (selectedItem.item_type === 'manga' && newStatus === 'read') {
      const rawTotal = typeof totalPagesVal === 'number' && totalPagesVal > 0 ? (totalPagesVal >= 10000 ? totalPagesVal % 10000 : totalPagesVal) : 0;
      const itemTotal = Number(selectedItem.total_pages || 0);
      const normItemTotal = itemTotal >= 10000 ? itemTotal % 10000 : itemTotal;
      const mChaps = Number(selectedItem.chapters) || Number((mangaRelations as any)?.chapters) || rawTotal || normItemTotal;
      if (mChaps > 0) {
        setPagesReadVal(mChaps);
        setTotalPagesVal(mChaps);
        extraPayload = { pages_read: mChaps, total_pages: mChaps, last_seen_episode: `Cap. ${mChaps}` };
        if (selectedItem.external_id) {
          const extId = String(selectedItem.external_id);
          const allIds = Array.from({ length: mChaps }, (_, i) => `manga-ch-${extId}-${i + 1}`);
          newlyMarkedMangaIdsPromise = apiClient.get('/lists/manga-chapters', { params: { parent_external_id: extId } })
            .then((chRes) => {
              const prevNums = new Set<number>(Array.isArray(chRes.data?.completed_chapters) ? chRes.data.completed_chapters : []);
              const newlyAddedIds = allIds.filter((_, idx) => !prevNums.has(idx + 1));
              return apiClient.post('/lists/progress/bulk-set-episodes', {
                external_ids: allIds, completed: true, item_type: 'manga', title: selectedItem.title,
                parent_external_id: extId, parent_title: selectedItem.title,
                parent_image_url: selectedItem.image_url || undefined, total_chapters: mChaps,
              }).then(() => {
                window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: allIds, completed: true } }));
                return newlyAddedIds;
              });
            }).catch(() => []);
        }
      }
    } else if (selectedItem.item_type === 'manga' && newStatus === 'plan_to_read') {
      setPagesReadVal(0);
      extraPayload = { pages_read: 0, last_seen_episode: null };
      if (selectedItem.external_id) {
        const extId = String(selectedItem.external_id);
        clearedMangaIdsPromise = apiClient.get('/lists/manga-chapters', { params: { parent_external_id: extId } })
          .then((chRes) => {
            const nums: number[] = Array.isArray(chRes.data?.completed_chapters) ? chRes.data.completed_chapters : [];
            if (nums.length > 0) {
              const allIds = nums.map((n) => `manga-ch-${extId}-${n}`);
              return apiClient.post('/lists/progress/bulk-set-episodes', {
                external_ids: allIds, completed: false, item_type: 'manga', parent_external_id: extId, parent_title: selectedItem.title,
              }).then(() => {
                window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: allIds, completed: false } }));
                return allIds;
              });
            }
            return [];
          }).catch(() => []);
      }
    }

    if (selectedItem.id) {
      // 1. Instant 0ms Optimistic Update in UI, modal, caches, and listeners
      const optimisticItem = {
        ...selectedItem,
        status: newStatus,
        completed_at: optimisticCompletedAt,
        ...extraPayload
      };
      setSelectedItem((prev: any) => prev ? optimisticItem : null);
      updateCachedShelfItem(optimisticItem);
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: optimisticItem } }));
      onUpdate && onUpdate(optimisticItem);

      try {
        const shouldShowUndo = Boolean(previousStatus) || !['plan_to_watch', 'plan_to_read', 'plan_to_play'].includes(newStatus);
        const prevHundred = Boolean(selectedItem.is_hundred_percent);
        const reqPromise = updateLibraryStatusSafe(selectedItem.id, newStatus, extraPayload);
        if (shouldShowUndo) {
          showUndoToast(
            language === 'es' ? 'Estado actualizado' : 'Status updated',
            async () => {
              const rollbackItem = {
                ...selectedItem,
                status: previousStatus,
                completed_at: previousCompletedAt,
                is_hundred_percent: prevHundred,
                pages_read: prevPagesRead,
                last_seen_episode: prevLastSeen,
              };
              setSelectedItem((prev: any) => prev ? rollbackItem : null);
              if (selectedItem.item_type === 'manga') setPagesReadVal(prevPagesRead);
              updateCachedShelfItem(rollbackItem);
              window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: rollbackItem } }));
              onUpdate && onUpdate(rollbackItem);
                await reqPromise.catch(() => {});
                if (clearedMangaIdsPromise) {
                  const restoredIds = await clearedMangaIdsPromise;
                  if (restoredIds.length > 0 && selectedItem.external_id) {
                    await apiClient.post('/lists/progress/bulk-set-episodes', {
                      external_ids: restoredIds,
                      completed: true,
                      item_type: 'manga',
                      parent_external_id: String(selectedItem.external_id),
                      parent_title: selectedItem.title,
                    });
                    window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: restoredIds, completed: true } }));
                  }
                }
                if (newlyMarkedMangaIdsPromise) {
                  const toUnmarkIds = await newlyMarkedMangaIdsPromise;
                  if (toUnmarkIds.length > 0 && selectedItem.external_id) {
                    await apiClient.post('/lists/progress/bulk-set-episodes', {
                      external_ids: toUnmarkIds,
                      completed: false,
                      item_type: 'manga',
                      parent_external_id: String(selectedItem.external_id),
                      parent_title: selectedItem.title,
                    });
                    window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: toUnmarkIds, completed: false } }));
                  }
                }
                await updateLibraryStatusSafe(selectedItem.id, previousStatus, {
                  is_hundred_percent: prevHundred,
                  pages_read: prevPagesRead,
                  last_seen_episode: prevLastSeen,
                  is_undo: true,
                });
              
            },
            language
          );
        }
        const res = await reqPromise;
        const updatedItem = { ...optimisticItem, ...res };
        setSelectedItem((prev: any) => prev ? updatedItem : null);
        updateCachedShelfItem(updatedItem);
        window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedItem } }));
        onUpdate && onUpdate(updatedItem);

        if (['completed', 'read'].includes(newStatus) && user) {
          apiClient.get(`/library/${selectedItem.id}/consumption-history`)
            .then(hRes => {
              if (hRes.data) {
                if (hRes.data.history) setConsumptionHistory(hRes.data.history);
                if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
              }
            })
            .catch(console.error);
        }
      } catch (e: any) {
        dismissUndoToast();
        // Rollback on failure
        const rollbackItem = {
          ...selectedItem,
          status: previousStatus,
          completed_at: previousCompletedAt
        };
        setSelectedItem((prev: any) => prev ? rollbackItem : null);
        updateCachedShelfItem(rollbackItem);
        window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: rollbackItem } }));
        onUpdate && onUpdate(rollbackItem);

        if (e.response?.data?.detail) {
          handleApiErrorNotice(e);
        } else {
          console.error(e);
        }
      }
    } else {
      // Untracked work: optimistically show status in modal while ensureTracked resolves
      const optimisticItem = {
        ...selectedItem,
        status: newStatus,
        completed_at: optimisticCompletedAt
      };
      setSelectedItem((prev: any) => prev ? optimisticItem : null);
      try {
        const tracked = await ensureTracked(newStatus);
        if (!tracked) {
          setSelectedItem((prev: any) => prev ? { ...prev, status: previousStatus } : null);
        }
      } catch (e) {
        setSelectedItem((prev: any) => prev ? { ...prev, status: previousStatus } : null);
      }
    }
  };

  const applyStatusChangeWithHistory = async (keepHistory: boolean) => {
    if (!pendingStatusChange || !selectedItem) return;
    const nextStatus = pendingStatusChange;
    setShowStatusChangeModal(false);
    setPendingStatusChange(null);

    if (!keepHistory && selectedItem.id) {
      // User chose to replace/remove the latest completion record
      try {
        await apiClient.delete(`/library/${selectedItem.id}/consumption-history/latest`);
        if (user) {
          apiClient.get(`/library/${selectedItem.id}/consumption-history`)
            .then(hRes => {
              if (hRes.data) {
                if (hRes.data.history) setConsumptionHistory(hRes.data.history);
                if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
              }
            })
            .catch(console.error);
        }
      } catch (e) {
        console.error(e);
      }
    }

    await handleToggleStatus(nextStatus, true);
  };

  const handleMarkConsumedAgain = async (isHundred = false) => {
    if (!selectedItem || !selectedItem.id) return;
    setShowShelfMenu(false);
    setShowSingleWatchedMenu(false);
    try {
      const url = isHundred ? `/library/${selectedItem.id}/mark-consumed?is_hundred_percent=true` : `/library/${selectedItem.id}/mark-consumed`;
      const res = await apiClient.post(url);
      const updatedItem = { ...selectedItem, ...res.data };
      setSelectedItem((prev: any) => prev ? updatedItem : null);

      try {
        const cachedLibStr = sessionStorage.getItem('pathd_lib_cache');
        if (cachedLibStr) {
          let cachedLib: any[] = JSON.parse(cachedLibStr);
          cachedLib = cachedLib.map((it: any) => it.id === selectedItem.id ? { ...it, ...res.data } : it);
          sessionStorage.setItem('pathd_lib_cache', JSON.stringify(cachedLib));
        }
      } catch (e) {}

      updateCachedShelfItem(updatedItem);
      
      // Refresh history list
      if (user) {
        apiClient.get(`/library/${selectedItem.id}/consumption-history`)
          .then(hRes => {
            if (hRes.data) {
              if (hRes.data.history) setConsumptionHistory(hRes.data.history);
              if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
            }
          })
          .catch(console.error);
      }
      window.dispatchEvent(new Event('library-updated'));
      onUpdate && onUpdate(updatedItem);
    } catch (e: any) {
      if (e.response?.data?.detail) {
        handleApiErrorNotice(e);
      } else {
        console.error(e);
      }
    }
  };

  const handleToggleHundredPercent = async () => {
    if (!selectedItem) return;

    // If game is already completed:
    if (selectedItem.status === 'completed') {
      if (selectedItem.is_hundred_percent) {
        // Already 100%: clicking 100% again opens re-consumption options modal
        openSubModal('reconsume');
      } else {
        // Completed but not 100%: ask if they want to update current playthrough or log new 100% playthrough
        setShowHundredPercentDecisionModal(true);
      }
      return;
    }

    // If game is not completed yet (e.g. playing, endless, dropped, plan_to_play, or untracked):
    // Directly complete at 100%
    if (selectedItem.id) {
      const optimisticItem = { ...selectedItem, status: 'completed', is_hundred_percent: true, completed_at: selectedItem.completed_at || new Date().toISOString() };
      setSelectedItem((prev: any) => prev ? optimisticItem : null);
      updateCachedShelfItem(optimisticItem);
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: optimisticItem } }));
      onUpdate && onUpdate(optimisticItem);

      try {
        const prevStatus = selectedItem.status;
        const prevHundred = Boolean(selectedItem.is_hundred_percent);
        const reqPromise = updateLibraryStatusSafe(selectedItem.id, 'completed', {
          is_hundred_percent: true
        });
        showUndoToast(
          language === 'es' ? 'Marcado al 100%' : 'Marked 100%',
          async () => {
            const rollbackItem = { ...selectedItem, status: prevStatus, is_hundred_percent: prevHundred };
            setSelectedItem((prev: any) => prev ? rollbackItem : null);
            updateCachedShelfItem(rollbackItem);
            window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: rollbackItem } }));
            onUpdate && onUpdate(rollbackItem);
              await reqPromise.catch(() => {});
              await updateLibraryStatusSafe(selectedItem.id, prevStatus, {
                is_hundred_percent: prevHundred,
                is_undo: true,
              });
              if (user) {
                apiClient.get(`/library/${selectedItem.id}/consumption-history`)
                  .then(hRes => {
                    if (hRes.data) {
                      if (hRes.data.history) setConsumptionHistory(hRes.data.history);
                      if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
                    }
                  })
                  ;
              }
            
          },
          language
        );
        const res = await reqPromise;
        const updatedItem = { ...optimisticItem, ...res };
        setSelectedItem((prev: any) => prev ? updatedItem : null);
        updateCachedShelfItem(updatedItem);

        if (user) {
          apiClient.get(`/library/${selectedItem.id}/consumption-history`)
            .then(hRes => {
              if (hRes.data) {
                if (hRes.data.history) setConsumptionHistory(hRes.data.history);
                if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
              }
            })
            .catch(console.error);
        }
      } catch (e: any) {
        console.error(e);
      }
    } else {
      const tracked = await ensureTracked('completed', true);
      if (tracked && tracked.id) {
        setSelectedItem((prev: any) => prev ? { ...prev, status: 'completed', is_hundred_percent: true, ...tracked } : null);
        if (user) {
          apiClient.get(`/library/${tracked.id}/consumption-history`)
            .then(hRes => {
              if (hRes.data) {
                if (hRes.data.history) setConsumptionHistory(hRes.data.history);
                if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
              }
            })
            .catch(console.error);
        }
        onUpdate && onUpdate();
      }
    }
  };

  const handleUpdateCurrentPlaythroughToHundred = async () => {
    if (!selectedItem || !selectedItem.id) return;
    setShowHundredPercentDecisionModal(false);
    try {
      const prevStatus100 = selectedItem.status;
      const res = await apiClient.put(`/library/${selectedItem.id}`, {
        is_hundred_percent: true
      });
      setSelectedItem((prev: any) => prev ? { ...prev, is_hundred_percent: true, ...res.data } : null);
      showUndoToast(
        language === 'es' ? 'Marcado al 100%' : 'Marked 100%',
        async () => {
            const reverted = { ...selectedItem, status: prevStatus100, is_hundred_percent: false };
            setSelectedItem((prev: any) => prev ? reverted : null);
            updateCachedShelfItem(reverted);
            await updateLibraryStatusSafe(selectedItem.id, prevStatus100, { is_hundred_percent: false, is_undo: true });
            if (user) {
              apiClient.get(`/library/${selectedItem.id}/consumption-history`)
                .then(hRes => {
                  if (hRes.data) {
                    if (hRes.data.history) setConsumptionHistory(hRes.data.history);
                    if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
                  }
                })
                ;
            }
            window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: reverted } }));
            onUpdate && onUpdate(reverted);
          
        },
        language
      );
      if (user) {
        apiClient.get(`/library/${selectedItem.id}/consumption-history`)
          .then(hRes => {
            if (hRes.data) {
              if (hRes.data.history) setConsumptionHistory(hRes.data.history);
              if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
            }
          })
          .catch(console.error);
      }
      onUpdate && onUpdate();
    } catch (e) {
      console.error("Failed to update playthrough to 100%", e);
    }
  };

  useEffect(() => {
    const anyChoiceOpen = showSeriesScopeModal || showStatusChangeModal || showHundredPercentDecisionModal || !!episodeActionItem || !!seasonActionItem || !!pendingPreviousPrompt || !!comicIssuePrompt;
    if (!anyChoiceOpen) return;
    window.history.pushState({ pathdChoiceSubModal: true }, '');
    const handleChoicePop = () => {
      setShowSeriesScopeModal(false);
      setShowStatusChangeModal(false);
      setShowHundredPercentDecisionModal(false);
      setEpisodeActionItem(null);
      setSeasonActionItem(null);
      setPendingPreviousPrompt(null);
      setComicIssuePrompt(null);
    };
    window.addEventListener('popstate', handleChoicePop);
    return () => {
      window.removeEventListener('popstate', handleChoicePop);
    };
  }, [showSeriesScopeModal, showStatusChangeModal, showHundredPercentDecisionModal, episodeActionItem, seasonActionItem, pendingPreviousPrompt, comicIssuePrompt]);

  const handleLogNewPlaythroughHundred = async () => {
    setShowHundredPercentDecisionModal(false);
    await handleMarkConsumedAgain(true);
    if (selectedItem?.id) {
      showUndoToast(
        language === 'es' ? 'Nueva partida al 100%' : 'New 100% playthrough',
        async () => {
            await handleRemoveLatestConsumption();
          
        },
        language
      );
    }
  };

  const isAnySubModalOpen = (deleteCommentId !== null) || showCommentsSpoilerModal || showReconsumedModal || showSeriesScopeModal || showHundredPercentDecisionModal || showStatusChangeModal || showRemoveShelfModal || showReportMediaModal || !!episodeActionItem || !!seasonActionItem || !!pendingPreviousPrompt || !!comicIssuePrompt;

  const handleRemoveLatestConsumption = async () => {
    if (!selectedItem || !selectedItem.id) return;
    setShowSingleWatchedMenu(false);
    setShowAllWatchedMenu(false);
    try {
      const res = await apiClient.delete(`/library/${selectedItem.id}/consumption-history/latest`);
      const updatedItem = { ...selectedItem, ...res.data };
      setSelectedItem((prev: any) => prev ? updatedItem : null);
      
      try {
        const cachedLibStr = sessionStorage.getItem('pathd_lib_cache');
        if (cachedLibStr) {
          let cachedLib: any[] = JSON.parse(cachedLibStr);
          cachedLib = cachedLib.map((it: any) => it.id === selectedItem.id ? { ...it, ...res.data } : it);
          sessionStorage.setItem('pathd_lib_cache', JSON.stringify(cachedLib));
        }
      } catch (e) {}

      updateCachedShelfItem(updatedItem);

      if (updatedItem.item_type === 'manga' && updatedItem.status === 'plan_to_read') {
        setPagesReadVal(0);
        if (updatedItem.external_id) {
          window.dispatchEvent(new CustomEvent('progress-updated', {
            detail: { externalIds: [`manga-ch-${updatedItem.external_id}-1`], completed: false }
          }));
        }
      }

      // Refresh history and entries
      if (user) {
        apiClient.get(`/library/${selectedItem.id}/consumption-history`)
          .then(hRes => {
            if (hRes.data) {
              if (hRes.data.history) setConsumptionHistory(hRes.data.history);
              if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
            }
          })
          .catch(console.error);
      }
      window.dispatchEvent(new Event('library-updated'));
      onUpdate && onUpdate(updatedItem);
    } catch (e) {
      console.error(e);
    }
  };

  const handleRemoveFromShelf = async (deleteHistory = false) => {
    if (!selectedItem || !selectedItem.id) return;
    setShowMenu(false);
    setShowShelfMenu(false);
    try {
      const removedId = selectedItem.id;
      const url = deleteHistory ? `/library/${selectedItem.id}?delete_history=true` : `/library/${selectedItem.id}`;
      await apiClient.delete(url);
      if (deleteHistory) {
        if (selectedItem.item_type === 'manga' && selectedItem.external_id) {
          window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: [`manga-ch-${selectedItem.external_id}-1`], completed: false } }));
        } else {
          window.dispatchEvent(new Event('progress-updated'));
        }
      }
      
      try {
        const cachedLibStr = sessionStorage.getItem('pathd_lib_cache');
        if (cachedLibStr) {
          let cachedLib: any[] = JSON.parse(cachedLibStr);
          cachedLib = cachedLib.filter((it: any) => it.id !== removedId);
          sessionStorage.setItem('pathd_lib_cache', JSON.stringify(cachedLib));
        }
      } catch (e) {}

      removeCachedShelfItem(removedId, selectedItem.external_id, selectedItem.item_type);

      const keptKeys = getKeptHistoryKeys(selectedItem);
      if (deleteHistory) {
        if (keptKeys.length > 0) {
          try {
            const raw = localStorage.getItem('pathd_kept_history_status_v1');
            if (raw) {
              const map = JSON.parse(raw);
              for (const k of keptKeys) delete map[k];
              localStorage.setItem('pathd_kept_history_status_v1', JSON.stringify(map));
            }
          } catch {}
        }
        setItemReviews(prev => (prev || []).filter((r: any) => !(r.user_id === user?.id && !r.parent_id && r.rating !== null && r.rating !== undefined)));
        if (selectedItem?.item_type && selectedItem?.external_id) {
          removeCachedSeries(`reviews_${selectedItem.item_type}_${selectedItem.external_id}`);
        }
        const cleanId = String(selectedItem.external_id || selectedItem.id || '').replace('cv_vol_', '').replace('cv_issue_', '').replace('cv_', '').replace('metron_series_', '').replace('metron_issue_', '').replace('tvm-ep-', '').replace('tvm_', '');
        clearCachedSeriesMatching(`issue_state_`);
        if (cleanId) {
          removeCachedSeries(`comic_vol_${cleanId}`);
          removeCachedSeries(`series_${cleanId}`);
          removeCachedSeries(`${cleanId}_all_episodes`);
          removeCachedSeries(`${cleanId}_all_episodes_v2`);
          removeCachedSeries(`${cleanId}_metadata`);
        }
        if (selectedItem.tracking_list_id) {
          removeCachedSeries(`list_${selectedItem.tracking_list_id}`);
        }
        setGlobalProgress({});
        setEpisodes(prev => (prev || []).map((ep: any) => ({ ...ep, is_completed: false, completed_at: null })));
        setSeasonEpisodes(prev => Object.fromEntries(Object.entries(prev || {}).map(([k, eps]) => [k, (eps || []).map((ep: any) => ({ ...ep, is_completed: false, completed_at: null }))])));
        setPagesReadVal(0);
        setConsumptionHistory([]);
        setConsumptionEntries([]);
        setUserRating(0);
        setUserComment('');
        setUserIsSpoiler(false);
        setCommentMedia(null);
      }

      const updatedModalItem = {
        ...selectedItem,
        id: undefined,
        tracking_list_id: undefined,
        is_favorite: false,
        ...(deleteHistory ? {
          status: undefined,
          completed_at: undefined,
          pages_read: 0,
          last_seen_episode: null,
          rating: null
        } : {})
      };

      if (!deleteHistory && keptKeys.length > 0 && selectedItem.status) {
        try {
          const raw = localStorage.getItem('pathd_kept_history_status_v1');
          const map = raw ? JSON.parse(raw) : {};
          const payload = {
            status: selectedItem.status,
            completed_at: selectedItem.completed_at || null,
            pages_read: selectedItem.pages_read || 0,
            last_seen_episode: selectedItem.last_seen_episode || null,
            rating: selectedItem.rating ?? null,
          };
          for (const k of keptKeys) {
            map[k] = payload;
          }
          localStorage.setItem('pathd_kept_history_status_v1', JSON.stringify(map));
        } catch {}
      }

      setSelectedItem(updatedModalItem);

      window.dispatchEvent(new CustomEvent('progress-updated', {
        detail: {
          deletedId: removedId,
          deletedExternalId: selectedItem.external_id,
          deleteHistory
        }
      }));
      window.dispatchEvent(new CustomEvent('library-updated', {
        detail: {
          deletedId: removedId,
          deletedExternalId: selectedItem.external_id,
          deleteHistory
        }
      }));
      if (rawOnUpdate) rawOnUpdate(updatedModalItem);
    } catch (e) {
      console.error(e);
    }
  };

  const formatDate = (date: Date) => {
    return date.toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  };

  const getDateSpecificity = (raw?: string | null): number => {
    if (!raw) return 0;
    const s = String(raw).trim();
    if (!s) return 0;
    const lower = s.toLowerCase();
    if (['n/a', 'na', 'none', 'null', 'undefined', 'unknown', 'desconocida', 'desconocido', '-', '--'].includes(lower)) return 0;
    if (/^(tba|tbd|to be announced|to be determined|por anunciar|por confirmar)$/i.test(s)) return 1;
    const clean = s.includes('T') ? s.split('T')[0] : s;
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return 4;
    if (/^\d{4}-\d{2}$/.test(clean)) return 3;
    if (/^\d{4}$/.test(clean)) return 2;
    if (/[a-zA-Z]{3,}\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[a-zA-Z]{3,}\s+\d{4}/.test(clean)) return 4;
    if (/[a-zA-Z]{3,}\s+\d{4}/.test(clean)) return 3;
    if (/\b(1\d{3}|20\d{2}|2100)\b/.test(clean)) return 2;
    return 0;
  };

  const preferMoreSpecificDate = (a?: string | null, b?: string | null): string | undefined => {
    const scoreA = getDateSpecificity(a);
    const scoreB = getDateSpecificity(b);
    if (scoreA === 0 && scoreB === 0) return undefined;
    return scoreB > scoreA ? (b || undefined) : (a || undefined);
  };

  const formatReleaseDate = (dateStr?: string | null) => {
    if (!dateStr) return '';
    const raw = String(dateStr).trim();
    if (!raw) return '';

    const lower = raw.toLowerCase();
    if (['n/a', 'na', 'none', 'null', 'undefined', 'unknown', 'desconocida', 'desconocido', '-', '--'].includes(lower)) {
      return '';
    }
    if (/^(tba|tbd|to be announced|to be determined|por anunciar|por confirmar)$/i.test(raw)) {
      return language === 'es' ? 'Por anunciar' : 'TBA';
    }

    const locale = language === 'es' ? 'es-ES' : 'en-US';
    const formatMonthYear = (year: number, monthIdx: number) => {
      const d = new Date(year, monthIdx, 1);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleDateString(locale, { year: 'numeric', month: 'long' });
    };

    try {
      const cleanStr = raw.includes('T') ? raw.split('T')[0] : raw;

      // 1. Full ISO date: YYYY-MM-DD
      const fullIso = cleanStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (fullIso) {
        const year = parseInt(fullIso[1], 10);
        const month = parseInt(fullIso[2], 10) - 1;
        const day = parseInt(fullIso[3], 10);
        if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
          const date = new Date(year, month, day);
          if (!isNaN(date.getTime())) return formatDate(date);
        }
      }

      // 2. Year + Month ISO: YYYY-MM
      const ymIso = cleanStr.match(/^(\d{4})-(\d{2})$/);
      if (ymIso) {
        const year = parseInt(ymIso[1], 10);
        const month = parseInt(ymIso[2], 10) - 1;
        if (month >= 0 && month <= 11) {
          return formatMonthYear(year, month);
        }
      }

      // 3. Exact 4-digit year: YYYY
      if (/^(1\d{3}|20\d{2}|2100)$/.test(cleanStr)) {
        return cleanStr;
      }

      // 4. Natural month + day + year (e.g. "May 1, 1991" or "1 May 1991")
      const hasDayAndMonth = /[a-zA-Z]{3,}\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[a-zA-Z]{3,}\s+\d{4}/.test(cleanStr);
      if (hasDayAndMonth) {
        const parsed = new Date(cleanStr);
        if (!isNaN(parsed.getTime())) return formatDate(parsed);
      }

      // 5. Natural month + year (e.g. "May 1991", "November 2026")
      const monthNamesEn: Record<string, number> = {
        jan: 0, january: 0, ene: 0, enero: 0,
        feb: 1, february: 1, febrero: 1,
        mar: 2, march: 2, marzo: 2,
        apr: 3, april: 3, abr: 3, abril: 3,
        may: 4, mayo: 4,
        jun: 5, june: 5, junio: 5,
        jul: 6, july: 6, julio: 6,
        aug: 7, august: 7, ago: 7, agosto: 7,
        sep: 8, sept: 8, september: 8, septiembre: 8,
        oct: 9, october: 9, octubre: 9,
        nov: 10, november: 10, noviembre: 10,
        dec: 11, december: 11, dic: 11, diciembre: 11
      };
      const natMonthYear = cleanStr.match(/^([a-zA-Z]+)\.?\s+(?:de\s+)?(1\d{3}|20\d{2}|2100)$/i);
      if (natMonthYear) {
        const mIdx = monthNamesEn[natMonthYear[1].toLowerCase()];
        if (mIdx !== undefined) {
          return formatMonthYear(parseInt(natMonthYear[2], 10), mIdx);
        }
      }

      // 6. Fallback: extract valid 4-digit year (e.g. "c1991", "1994?")
      const yearFallback = cleanStr.match(/\b(1\d{3}|20\d{2}|2100)\b/);
      if (yearFallback) {
        return yearFallback[1];
      }

      return '';
    } catch (e) {
      return '';
    }
  };

  const getAllowedStatuses = (type: string) => {
    if (type === 'game') {
      return [
        { value: 'plan_to_play', label: language === 'es' ? 'Por jugar' : 'Plan to Play' },
        { value: 'playing', label: language === 'es' ? 'Jugando' : 'Playing' },
        { value: 'completed', label: language === 'es' ? 'Terminado' : 'Completed' },
        { value: 'dropped', label: language === 'es' ? 'Abandonado' : 'Dropped' }
      ];
    }
    if (type === 'movie') {
      return [
        { value: 'plan_to_watch', label: language === 'es' ? 'Por ver' : 'Plan to Watch' },
        { value: 'completed', label: language === 'es' ? 'Visto' : 'Completed' },
        { value: 'dropped', label: language === 'es' ? 'Abandonado' : 'Dropped' }
      ];
    }
    if (type === 'series' || type === 'anime') {
      return [
        { value: 'plan_to_watch', label: language === 'es' ? 'Por ver' : 'Plan to Watch' },
        { value: 'watching', label: language === 'es' ? 'Viendo' : 'Watching' },
        { value: 'completed', label: language === 'es' ? 'Terminada' : 'Completed' },
        { value: 'dropped', label: language === 'es' ? 'Abandonado' : 'Dropped' }
      ];
    }
    return [
      { value: 'plan_to_read', label: language === 'es' ? 'Por leer' : 'Plan to Read' },
      { value: 'reading', label: language === 'es' ? 'Leyendo' : 'Reading' },
      { value: 'read', label: language === 'es' ? 'Leído' : 'Read' },
      { value: 'dropped', label: language === 'es' ? 'Abandonado' : 'Dropped' }
    ];
  };

  const findNextSeasonToSee = (items: any[], seasonsList: any[]) => {
    const completed = items.filter(ep => ep.is_completed);
    if (completed.length === 0) return 1;
    
    const sorted = [...completed].sort((a, b) => {
      const sA = parseInt(a.section?.match(/Season (\d+)/)?.[1] || '0');
      const sB = parseInt(b.section?.match(/Season (\d+)/)?.[1] || '0');
      if (sA !== sB) return sA - sB;
      const epA = parseInt(a.title?.match(/E(\d+)/)?.[1] || '0');
      const epB = parseInt(b.title?.match(/E(\d+)/)?.[1] || '0');
      if (epA !== epB) return epA - epB;
      return a.order_index - b.order_index;
    });
    
    const lastCompleted = sorted[sorted.length - 1];
    const lastSeasonNum = parseInt(lastCompleted.section?.match(/Season (\d+)/)?.[1] || '1');
    const lastEpisodeNum = parseInt(lastCompleted.title?.match(/E(\d+)/)?.[1] || '1');
    
    const seasonInfo = seasonsList.find(s => s.season_number === lastSeasonNum);
    const maxEpisodes = seasonInfo ? seasonInfo.episode_count : 0;
    
    if (lastEpisodeNum < maxEpisodes) {
      return lastSeasonNum;
    } else {
      const nextSeasonNum = lastSeasonNum + 1;
      const hasNextSeason = seasonsList.some(s => s.season_number === nextSeasonNum);
      return hasNextSeason ? nextSeasonNum : lastSeasonNum;
    }
  };

  const handleLoadSeasonEpisodes = async (seriesId: string, seasonNumber: number) => {
    if (seasonEpisodes[seasonNumber]) return;
    const isComic = selectedItem?.item_type === 'comic';
    const cacheKeyAll = `${seriesId}_all_episodes`;
    const cachedAll = getCachedSeries(cacheKeyAll) || getCachedSeries(`${seriesId}_all_episodes_v2`);
    
    const processAllEps = (allEps: any[]) => {
      const extIds = allEps.map(e => e.external_id || (isComic ? (String(e.id).startsWith('metron_') || String(e.id).startsWith('cv_') ? e.id : `cv_issue_${e.id}`) : `tvm-ep-${e.id}`));
      if (extIds.length > 0) {
        apiClient.post('/users/me/progress/bulk-check', { external_ids: extIds })
          .then(progRes => {
            setGlobalProgress(prev => ({ ...prev, ...progRes.data }));
          })
          .catch(e => console.error("Failed to fetch global progress", e));
      }

      const grouped: Record<number, any[]> = {};
      allEps.forEach(ep => {
        const sNum = ep.season_number ?? 1;
        if (!grouped[sNum]) grouped[sNum] = [];
        grouped[sNum].push(ep);
      });
      if (isComic) {
        Object.keys(grouped).forEach(k => {
          const key = parseInt(k);
          grouped[key] = sortComicIssues(grouped[key]);
        });
      }
      setSeasonEpisodes(prev => ({ ...prev, ...grouped }));
    };

    if (cachedAll && Array.isArray(cachedAll)) {
      processAllEps(cachedAll);
      return;
    }

    setIsLoadingSeasonEpisodes(true);
    try {
      const url = isComic ? `/search/comic/volume/${seriesId}/issues` : `/search/series/${seriesId}/episodes`;
      const res = await apiClient.get(url);
      setCachedSeries(cacheKeyAll, res.data);
      if (!isComic) setCachedSeries(`${seriesId}_all_episodes_v2`, res.data);
      processAllEps(res.data || []);
    } catch (err) {
      console.error("Failed to load season episodes", err);
    } finally {
      setIsLoadingSeasonEpisodes(false);
    }
  };
  const lastInitialKeyRef = React.useRef<string>('');
  const hasManuallyToggledSeasonRef = React.useRef<boolean>(false);
  const hasUserScrolledSeasonContainerRef = React.useRef<boolean>(false);
  const hasUserScrolledComicContainerRef = React.useRef<boolean>(false);

  const findNextEpisodeCandidate = React.useCallback((
    allEps: any[],
    trackedList: any[],
    currentProgress: Record<string, boolean>,
    isComic: boolean
  ) => {
    if (!allEps || !Array.isArray(allEps) || allEps.length === 0) {
      return { nextEp: null, isCaughtUp: false };
    }

    const pad = (n: number) => n < 10 ? '0' + n : String(n);

    const isExtraEpisode = (ep: any) => {
      if (isComic) return false;
      return ep.is_extra || ep.ep_type === 'insignificant_special' || (ep.season_number === 0 && !ep.is_significant_special && ep.ep_type !== 'significant_special');
    };

    const isSpecialEpisode = (ep: any) => {
      if (isComic) return false;
      return ep.is_significant_special || ep.ep_type === 'significant_special' || (ep.episode_number == null && !ep.is_extra && ep.season_number > 0);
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

    const now = Date.now();
    const validEps = !isComic ? allEps.filter((ep: any) => !isExtraEpisode(ep)) : allEps;
    const sortedValidEps = sortEpisodesChronologically(validEps);
    const aired = sortedValidEps.filter((ep: any) => {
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
      return true;
    });

    if (aired.length === 0) {
      return { nextEp: null, isCaughtUp: false };
    }

    const getTrackedCount = (ep: any) => {
      if (isComic) {
        const cleanId = String(ep.id || ep.external_id || '').replace('cv_issue_', '').replace('cv_', '');
        const extIdKey = `cv_issue_${cleanId}`;
        const cachedState = getCachedSeries(`issue_state_${extIdKey}`) || getCachedSeries(`issue_state_cv_issue_${cleanId}`);
        const hasExplicitProgress = (extIdKey in currentProgress) || (cleanId in currentProgress);
        if (hasExplicitProgress) {
          if (currentProgress[extIdKey] || currentProgress[cleanId]) return 1;
        } else if (cachedState && (cachedState.status === 'read' || cachedState.is_completed)) {
          return 1;
        }
        const t = (trackedList || []).find((x: any) => {
          const xClean = String(x.external_id || '').replace('cv_issue_', '').replace('cv_', '');
          return (xClean && xClean === cleanId) || x.external_id === extIdKey || (ep.issue_number && x.title && (x.title.includes(`#${ep.issue_number}`) || x.episode_number == ep.issue_number));
        });
        return (t?.consumption_count !== undefined) ? t.consumption_count : (t?.is_completed ? 1 : 0);
      }

      const cleanTvmId = String(ep.id).replace('tvm-ep-', '');
      const extIdKey = `tvm-ep-${cleanTvmId}`;
      const hasExplicitProgress = (extIdKey in currentProgress) || (cleanTvmId in currentProgress);
      if (hasExplicitProgress) {
        if (currentProgress[extIdKey] || currentProgress[cleanTvmId]) return 1;
      }
      const t = (trackedList || []).find((x: any) => {
        const tCleanTvmId = String(x.external_id || '').replace('tvm-ep-', '');
        return (
          x.external_id === extIdKey ||
          tCleanTvmId === cleanTvmId ||
          x.id === ep.id ||
          (ep.season_number != null && ep.episode_number != null && x.season_number === ep.season_number && x.episode_number === ep.episode_number) ||
          (ep.episode_number != null && x.title && x.title.includes(`S${pad(ep.season_number)}E${pad(ep.episode_number)}`)) ||
          (ep.episode_number != null && x.title && x.title.includes(`E${pad(ep.episode_number)}`) && (x.section === `Season ${ep.season_number}` || x.title.includes(`S${ep.season_number}`)))
        );
      });
      return (t?.consumption_count !== undefined) ? t.consumption_count : (t?.is_completed ? 1 : 0);
    };

    const airedCounts = aired.map(ep => getTrackedCount(ep));
    const minSeen = Math.min(...airedCounts);
    const maxSeen = Math.max(...airedCounts);
    if (minSeen === maxSeen && minSeen > 0) {
      return { nextEp: null, isCaughtUp: true };
    }

    let candidate = null;
    const targetCycle = minSeen + 1;
    let lastWatchedIndex = -1;
    for (let i = aired.length - 1; i >= 0; i--) {
      const count = airedCounts[i];
      if (count >= targetCycle) {
        lastWatchedIndex = i;
        break;
      }
    }
    if (lastWatchedIndex !== -1 && lastWatchedIndex + 1 < aired.length) {
      candidate = aired.slice(lastWatchedIndex + 1).find((_, idx) => airedCounts[lastWatchedIndex + 1 + idx] < targetCycle) || null;
    }
    if (!candidate) {
      candidate = aired.find((_, idx) => airedCounts[idx] < targetCycle) || null;
    }
    return { nextEp: candidate, isCaughtUp: false };
  }, []);

  const calculateDefaultActiveSeason = React.useCallback((
    allEps: any[],
    currentSeasons: any[],
    currentProgress: Record<string, boolean>,
    userEps: any[],
    isComic: boolean
  ): number => {
    const firstSeason = currentSeasons?.find((s: any) => s.season_number > 0)?.season_number ?? currentSeasons?.[0]?.season_number ?? 1;
    if (!allEps || allEps.length === 0) {
      return firstSeason;
    }
    const { nextEp, isCaughtUp } = findNextEpisodeCandidate(allEps, userEps, currentProgress, isComic);
    if (isCaughtUp) {
      return firstSeason;
    }
    if (nextEp && nextEp.season_number != null) {
      return nextEp.season_number;
    }
    return firstSeason;
  }, [findNextEpisodeCandidate]);

  useEffect(() => {
    if (!hasManuallyToggledSeasonRef.current && selectedItem?.external_id && seasons.length > 0) {
      const isComic = selectedItem.item_type === 'comic' || String(selectedItem.external_id || '').startsWith('cv_vol_');
      const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
      const allEps = getCachedSeries(cacheKeyAll);
      if (allEps && Array.isArray(allEps) && allEps.length > 0) {
        const targetSeason = calculateDefaultActiveSeason(allEps, seasons, globalProgress, episodes, isComic);
        if (targetSeason != null) {
          setActiveSeason(targetSeason);
        }
      }
    }
  }, [globalProgress, episodes, seasons, selectedItem?.external_id, calculateDefaultActiveSeason]);

  useEffect(() => {
    const originalStyle = window.getComputedStyle(document.body).overflow;
    document.body.style.overflow = 'hidden';

    const handleProgUpdated = (e: any) => {
      const detail = e.detail;
      if (detail && detail.deleteHistory) {
        setGlobalProgress({});
        setEpisodes([]);
        setSeasonEpisodes({});
        setPagesReadVal(0);
      }
    };
    window.addEventListener('progress-updated', handleProgUpdated);

    return () => {
      document.body.style.overflow = originalStyle;
      window.removeEventListener('progress-updated', handleProgUpdated);
    };
  }, []);

  useEffect(() => {
    if (!initialItem) return;

    const currentKey = `${initialItem.external_id || initialItem.id}_${initialItem.item_type}`;
    if (lastInitialKeyRef.current === currentKey) {
      // If lookup just enriched imdb_id / external_id for an untracked item, check kept-history status
      if (user && !selectedItem?.id && !selectedItem?.status) {
        const resolved = resolveItemForCurrentUser(initialItem);
        if (resolved?.status) {
          setSelectedItem((prev: any) => prev ? { ...prev, ...resolved } : resolved);
        }
      }
      // Avoid resetting all episode progress states when only parent shelf list refreshed
      return;
    }
    lastInitialKeyRef.current = currentKey;
    hasManuallyToggledSeasonRef.current = false;
    hasUserScrolledSeasonContainerRef.current = false;
    hasUserScrolledComicContainerRef.current = false;
    setComicVisibleCount(100);
    
    const initModal = async (incomingItem: any) => {
      let item = resolveItemForCurrentUser(incomingItem);

      // 1. Render item immediately with whatever data we already have
      const initialMangaMax = item.item_type === 'manga' && item.chapters
        ? (Number(item.chapters) || 0)
        : 0;
      const initialPagesRead = item.item_type === 'manga' && (item.pages_read || 0) >= 10000
        ? (item.pages_read % 10000)
        : (item.pages_read || 0);
      const rawStoredTotal = item.total_pages || item.page_count || 0;
      const initialTotalPages = item.item_type === 'manga'
        ? (initialMangaMax > 0 ? initialMangaMax : (rawStoredTotal >= 10000 ? (rawStoredTotal % 10000) : (rawStoredTotal || '')))
        : (rawStoredTotal || '');
      setSelectedItem(item);
      setUserRating(Number(item.rating) || 0);
      setUserComment('');
      setPagesReadVal(initialPagesRead);
      setTotalPagesVal(initialTotalPages);
      setHasInteractedWithTime(false);
      setItemReviews([]);
      setDescExpanded(false);
      setIsEpisodeCoverRevealed(false);
      setGlobalProgress({});
      setEpisodes([]);
      setSeasonEpisodes({});

      const isActualEpisode = Boolean(
        (item.external_id && (item.external_id.startsWith('tvm-ep-') || item.external_id.startsWith('cv_issue_'))) ||
        item.item_type === 'episode'
      );
      const isComicIssueInit = item.item_type === 'comic' && (isActualEpisode || (item.external_id && (item.external_id.startsWith('cv_issue_') || item.external_id.startsWith('metron_issue_'))) || item.issue_number != null);

      if (isComicIssueInit && item.external_id) {
        const rawExtId = String(item.external_id);
        const cleanId = rawExtId
          .replace('cv_issue_metron_issue_', '')
          .replace('cv_issue_cv_issue_', '')
          .replace('metron_issue_', '')
          .replace('metron_', '')
          .replace('cv_issue_', '')
          .replace('cv_', '');
        const extId = rawExtId.startsWith('cv_') || rawExtId.startsWith('metron_') ? rawExtId : `metron_issue_${cleanId}`;
        const effectiveTrackingListId = item.tracking_list_id || item.parent_series?.tracking_list_id;

        // 1. Check local list cache for completion
        let isReadFromList = Boolean(item.is_completed || item.completed_at || globalProgress[extId] || globalProgress[`metron_issue_${cleanId}`] || globalProgress[`cv_issue_${cleanId}`]);
        if (!isReadFromList && effectiveTrackingListId) {
          const cachedList = getCachedSeries(`list_${effectiveTrackingListId}`);
          if (Array.isArray(cachedList)) {
            const found = cachedList.find((it: any) => {
              const cId = String(it.external_id || '').replace('metron_issue_', '').replace('metron_', '').replace('cv_issue_', '').replace('cv_', '');
              return (cId === cleanId || it.external_id === extId || it.external_id === `metron_issue_${cleanId}` || it.external_id === `cv_issue_${cleanId}`) && it.is_completed;
            });
            if (found) isReadFromList = true;
          }
        }

        const cachedIssueState = getCachedSeries(`issue_state_${extId}`)
          || getCachedSeries(`issue_state_metron_issue_${cleanId}`)
          || getCachedSeries(`issue_state_cv_issue_${cleanId}`)
          || getCachedSeries(`issue_state_${cleanId}`)
          || (cleanId && getCachedSeries(`issue_state_cv_issue_metron_issue_${cleanId}`))
          || (cleanId && getCachedSeries(`issue_state_cv_issue_cv_issue_${cleanId}`));

        if (isReadFromList || (cachedIssueState && cachedIssueState.status === 'read')) {
          item = {
            ...item,
            status: 'read',
            is_completed: true,
            pages_read: item.total_pages || item.page_count || cachedIssueState?.pages_read || item.pages_read || 0,
            total_pages: cachedIssueState?.total_pages !== undefined ? cachedIssueState.total_pages : (item.total_pages || item.page_count)
          };
          setPagesReadVal(item.pages_read || 0);
          setTotalPagesVal(item.total_pages || item.page_count || '');
          setSelectedItem(item);
        } else if (cachedIssueState) {
          item = {
            ...item,
            status: cachedIssueState.status || item.status,
            pages_read: cachedIssueState.pages_read !== undefined ? cachedIssueState.pages_read : item.pages_read,
            total_pages: cachedIssueState.total_pages !== undefined ? cachedIssueState.total_pages : (item.total_pages || item.page_count)
          };
          setPagesReadVal(item.pages_read || 0);
          setTotalPagesVal(item.total_pages || item.page_count || '');
          setSelectedItem(item);
        }

        // 2. Perform quick bulk-check for this issue in background to verify read status with backend
        apiClient.post('/users/me/progress/bulk-check', { external_ids: [extId] })
          .then(res => {
            if (res.data && res.data[extId]) {
              setGlobalProgress(prev => ({ ...prev, [extId]: true }));
              setSelectedItem((prev: any) => prev ? {
                ...prev,
                status: 'read',
                is_completed: true,
                pages_read: prev.total_pages || prev.page_count || prev.pages_read
              } : null);
              const readSync = {
                status: 'read',
                pages_read: item.total_pages || item.page_count || 0,
                total_pages: item.total_pages || item.page_count
              };
              setCachedSeries(`issue_state_${extId}`, readSync);
              setCachedSeries(`issue_state_metron_issue_${cleanId}`, readSync);
              setCachedSeries(`issue_state_cv_issue_${cleanId}`, readSync);
              setCachedSeries(`issue_state_${cleanId}`, readSync);
              if (rawExtId && rawExtId !== extId) setCachedSeries(`issue_state_${rawExtId}`, readSync);
            }
          })
          .catch(() => {});
      } else if (!isComicIssueInit && isActualEpisode && item.external_id) {
        const cleanId = String(item.external_id).replace('tvm-ep-', '');
        const extId = `tvm-ep-${cleanId}`;
        const effectiveTrackingListId = item.tracking_list_id || item.parent_series?.tracking_list_id;

        // Check local list cache for completion
        let isWatchedFromList = Boolean(item.is_completed || item.completed_at || globalProgress[extId]);
        if (!isWatchedFromList && effectiveTrackingListId) {
          const cachedList = getCachedSeries(`list_${effectiveTrackingListId}`);
          if (Array.isArray(cachedList)) {
            const found = cachedList.find((it: any) => {
              const cId = String(it.external_id || it.id || '').replace('tvm-ep-', '');
              return (cId === cleanId || it.external_id === extId) && it.is_completed;
            });
            if (found) isWatchedFromList = true;
          }
        }

        const cachedEpState = getCachedSeries(`episode_state_tvm_ep_${cleanId}`) || getCachedSeries(`episode_state_${extId}`);

        if (isWatchedFromList || (cachedEpState && (cachedEpState.status === 'completed' || cachedEpState.status === 'watched'))) {
          item = {
            ...item,
            status: 'completed',
            is_completed: true,
            pages_read: item.total_pages || item.page_count || cachedEpState?.pages_read || item.pages_read || 0,
            total_pages: cachedEpState?.total_pages !== undefined ? cachedEpState.total_pages : (item.total_pages || item.page_count || 45)
          };
          setPagesReadVal(item.pages_read || 0);
          setTotalPagesVal(item.total_pages || 45);
          setSelectedItem(item);
        } else if (cachedEpState) {
          item = {
            ...item,
            status: cachedEpState.status || item.status,
            pages_read: cachedEpState.pages_read !== undefined ? cachedEpState.pages_read : item.pages_read,
            total_pages: cachedEpState.total_pages !== undefined ? cachedEpState.total_pages : (item.total_pages || item.page_count || 45)
          };
          setPagesReadVal(item.pages_read || 0);
          setTotalPagesVal(item.total_pages || 45);
          setSelectedItem(item);
        } else if (!item.total_pages && !item.page_count) {
          setTotalPagesVal(45);
        }

        apiClient.post('/users/me/progress/bulk-check', { external_ids: [extId] })
          .then(res => {
            if (res.data && res.data[extId]) {
              setGlobalProgress(prev => ({ ...prev, [extId]: true }));
              setSelectedItem((prev: any) => prev ? {
                ...prev,
                status: 'completed',
                is_completed: true,
                pages_read: prev.total_pages || prev.page_count || prev.pages_read
              } : null);
              const watchedState = {
                status: 'completed',
                pages_read: item.total_pages || item.page_count || 45,
                total_pages: item.total_pages || item.page_count || 45
              };
              setCachedSeries(`episode_state_${extId}`, watchedState);
              setCachedSeries(`episode_state_tvm_ep_${cleanId}`, watchedState);
            }
          })
          .catch(() => {});
      }

        const processAllEps = (allEps: any[], customProgress?: Record<string, boolean>, customList?: any[]) => {
          const isComic = item.item_type === 'comic';
          const extIds = allEps.map(e => e.external_id || (isComic ? (String(e.id).startsWith('metron_') || String(e.id).startsWith('cv_') ? e.id : `cv_issue_${e.id}`) : `tvm-ep-${e.id}`));
          if (extIds.length > 0) {
            apiClient.post('/users/me/progress/bulk-check', { external_ids: extIds })
              .then(progRes => {
                setGlobalProgress(prev => {
                  const merged = { ...prev, ...progRes.data };
                  if (!hasManuallyToggledSeasonRef.current) {
                    const targetSeason = calculateDefaultActiveSeason(allEps, seasons, merged, customList || episodes, isComic);
                    setActiveSeason(targetSeason);
                  }
                  return merged;
                });
              })
              .catch(e => console.error("Failed to fetch global progress", e));
          }

          const grouped: Record<number, any[]> = {};
          allEps.forEach(ep => {
            const sNum = ep.season_number ?? 1;
            if (!grouped[sNum]) grouped[sNum] = [];
            grouped[sNum].push(ep);
          });

          // Sort episodes in each season chronologically by air date / episode number
          Object.keys(grouped).forEach(k => {
            const key = parseInt(k);
            if (isComic) {
              grouped[key] = sortComicIssues(grouped[key]);
              return;
            }
            grouped[key].sort((a: any, b: any) => {
              if (a.air_date && b.air_date) {
                const diff = new Date(a.air_date).getTime() - new Date(b.air_date).getTime();
                if (diff !== 0) return diff;
              }
              return (a.episode_number || 999) - (b.episode_number || 999);
            });
          });

          setSeasonEpisodes(prev => ({ ...prev, ...grouped }));

          setSeasons(prevSeasons => {
            const currentSeasons = (prevSeasons && prevSeasons.length > 0) ? [...prevSeasons] : [];

            // If currentSeasons is empty, derive seasons directly from grouped episodes
            if (currentSeasons.length === 0) {
              const derived: any[] = Object.keys(grouped)
                .map(k => parseInt(k))
                .filter(k => k > 0)
                .map(sNum => ({
                  id: sNum,
                  season_number: sNum,
                  episode_count: (grouped[sNum] || []).length
                }))
                .sort((a, b) => a.season_number - b.season_number);
              if (grouped[0] && grouped[0].length > 0) {
                derived.push({ id: 0, season_number: 0, is_extras: true, episode_count: grouped[0].length });
              }
              if (derived.length > 0) {
                if (!hasManuallyToggledSeasonRef.current) {
                  const targetSeason = calculateDefaultActiveSeason(allEps, derived, customProgress || globalProgress, customList || episodes, isComic);
                  setActiveSeason(targetSeason);
                }
                return derived;
              }
              return currentSeasons;
            }

            // Update existing seasons with real episode counts from grouped
            let validSeasons: any[] = currentSeasons.map(s => {
              const countInEps = (grouped[s.season_number] || []).length;
              return {
                ...s,
                episode_count: countInEps > 0 ? countInEps : s.episode_count
              };
            });

            // Merge any seasons present in grouped that were missing in currentSeasons
            Object.keys(grouped).forEach(k => {
              const sNum = parseInt(k);
              if (sNum > 0 && !validSeasons.some(s => s.season_number === sNum)) {
                validSeasons.push({
                  id: sNum,
                  season_number: sNum,
                  episode_count: grouped[sNum].length
                });
              }
            });

            // Ensure Extras (season_number: 0) is always at the very end
            validSeasons.sort((a, b) => {
              if (a.season_number === 0) return 1;
              if (b.season_number === 0) return -1;
              return a.season_number - b.season_number;
            });

            if (!hasManuallyToggledSeasonRef.current) {
              const targetSeason = calculateDefaultActiveSeason(allEps, validSeasons, customProgress || globalProgress, customList || episodes, isComic);
              setActiveSeason(targetSeason);
            }

            return validSeasons.length > 0 ? validSeasons : currentSeasons;
          });
        };

        // 2. If it's a series or comic volume, immediately load and render from memory cache if available (0 ms)
        const isSeriesOrComic = (item.item_type === 'series' || item.item_type === 'anime' || item.item_type === 'comic') && !isActualEpisode && item.external_id;
        if (isSeriesOrComic) {
          const seriesId = item.external_id;
          const cacheKeyMeta = `${seriesId}_metadata`;
          const cacheKeyAll = `${seriesId}_all_episodes`;
          const cachedMeta = getCachedSeriesMetadata(seriesId);
          const cachedAll = getCachedSeries(cacheKeyAll) || getCachedSeries(`${seriesId}_all_episodes_v2`);

          if (cachedMeta && Array.isArray(cachedMeta.seasons) && cachedMeta.seasons.length > 0) {
            const sortedSeasons = [...cachedMeta.seasons].sort((a, b) => {
              if (a.season_number === 0) return 1;
              if (b.season_number === 0) return -1;
              return a.season_number - b.season_number;
            });
            setSeasons(prev => (prev && prev.length > sortedSeasons.length ? prev : sortedSeasons));
            if (!hasManuallyToggledSeasonRef.current) {
              const isComic = item.item_type === 'comic';
              const targetSeason = calculateDefaultActiveSeason(cachedAll || [], sortedSeasons, globalProgress, episodes, isComic);
              setActiveSeason(targetSeason);
            }
          }

          if (cachedAll && Array.isArray(cachedAll) && cachedAll.length > 0) {
            processAllEps(cachedAll);
          }
        }

        // 3. Asynchronously fetch personal library state and freshest series metadata in parallel
        const isOwnItem = isOwnProfile || !incomingItem.user_id || incomingItem.user_id === user?.id;
        const effectiveTrackingListId = item.tracking_list_id || (isOwnItem ? incomingItem.parent_series?.tracking_list_id : undefined);

        if (user && effectiveTrackingListId) {
          apiClient.get(`/lists/${effectiveTrackingListId}`).then(listRes => {
            const itemsList = listRes.data.items || [];
            setEpisodes(itemsList);
            setCachedSeries(`list_${effectiveTrackingListId}`, itemsList);
            const extIds = itemsList.map((x: any) => x.external_id).filter(Boolean);
            if (extIds.length > 0) {
              apiClient.post('/users/me/progress/bulk-check', { external_ids: extIds })
                .then(progRes => {
                  setGlobalProgress(prev => ({ ...prev, ...progRes.data }));
                })
                .catch(e => console.error("Failed to fetch global progress from tracker list", e));
            }
          }).catch(err => {
            if (err?.response?.status === 404 || err?.response?.status === 403) {
              removeCachedSeries(`list_${effectiveTrackingListId}`);
              setSelectedItem((prev: any) => {
                if (!prev) return null;
                const next = { ...prev };
                delete next.tracking_list_id;
                updateCachedShelfItem(next);
                return next;
              });
              setEpisodes([]);
            }
          });
        }

        if (user && incomingItem.external_id && !isComicIssueInit && !isActualEpisode) {
          apiClient.get('/library/lookup', {
            params: {
              external_id: incomingItem.external_id,
              item_type: incomingItem.item_type || undefined,
            },
          }).then(lookupRes => {
            const myMatch = lookupRes.data?.item || null;
            if (myMatch) {
              setSelectedItem((prev: any) => prev ? {
                ...prev,
                id: myMatch.id,
                status: myMatch.status,
                custom_badge: myMatch.custom_badge,
                completed_at: myMatch.completed_at,
                pages_read: myMatch.pages_read,
                total_pages: myMatch.total_pages || incomingItem.total_pages,
                tracking_list_id: myMatch.tracking_list_id,
                is_favorite: myMatch.is_favorite
              } : null);

              if (myMatch.pages_read !== undefined && myMatch.pages_read !== null) {
                const normalizedRead = myMatch.item_type === 'manga' && myMatch.pages_read >= 10000
                  ? (myMatch.pages_read % 10000)
                  : myMatch.pages_read;
                setPagesReadVal(normalizedRead);
              }
              if (myMatch.total_pages) {
                setTotalPagesVal(myMatch.total_pages);
              }
              updateCachedShelfItem(myMatch);

              if (myMatch.tracking_list_id && myMatch.tracking_list_id !== effectiveTrackingListId) {
                apiClient.get(`/lists/${myMatch.tracking_list_id}`).then(listRes => {
                  const itemsList = listRes.data.items || [];
                  setEpisodes(itemsList);
                  setCachedSeries(`list_${myMatch.tracking_list_id}`, itemsList);
                  const extIds = itemsList.map((x: any) => x.external_id).filter(Boolean);
                  if (extIds.length > 0) {
                    apiClient.post('/users/me/progress/bulk-check', { external_ids: extIds })
                      .then(progRes => {
                        setGlobalProgress(prev => ({ ...prev, ...progRes.data }));
                      })
                      .catch(e => console.error("Failed to fetch global progress from tracker list", e));
                  }
                }).catch(err => {
                  if (err?.response?.status === 404 || err?.response?.status === 403) {
                    removeCachedSeries(`list_${myMatch.tracking_list_id}`);
                    setSelectedItem((prev: any) => {
                      if (!prev) return null;
                      const next = { ...prev };
                      delete next.tracking_list_id;
                      return next;
                    });
                    setEpisodes([]);
                  }
                });
              }
            } else if (isOwnProfile || !profileId || profileId === user?.id) {
              // If the item is NOT in the user's library, clear shelf IDs,
              // but preserve any status kept when removed with "keep history"
              setSelectedItem((prev: any) => {
                if (!prev) return null;
                const next = { ...prev };
                delete next.id;
                delete next.tracking_list_id;
                delete next.is_favorite;

                let kept: any = null;
                try {
                  const rawKept = localStorage.getItem('pathd_kept_history_status_v1');
                  if (rawKept) {
                    const keptMap = JSON.parse(rawKept);
                    const keys = new Set([
                      ...getKeptHistoryKeys(prev),
                      ...getKeptHistoryKeys(incomingItem),
                    ]);
                    for (const k of keys) {
                      if (keptMap[k] && keptMap[k].status) {
                        kept = keptMap[k];
                        break;
                      }
                    }
                  }
                } catch (_) {}

                if (kept && kept.status) {
                  next.status = kept.status;
                  next.completed_at = kept.completed_at ?? next.completed_at;
                  next.pages_read = kept.pages_read ?? next.pages_read;
                  next.last_seen_episode = kept.last_seen_episode ?? next.last_seen_episode;
                  if (kept.rating !== undefined && kept.rating !== null) {
                    next.rating = kept.rating;
                  }
                } else {
                  delete next.status;
                  delete next.completed_at;
                }
                return next;
              });
              setEpisodes([]);
            }
          }).catch(err => {
            console.error("Failed to check personal library state", err);
          });
        }

        if ((item.item_type === 'series' || item.item_type === 'anime') && !isActualEpisode && item.external_id) {
          const seriesId = item.external_id;
          const cacheKeyAll = `${seriesId}_all_episodes`;
          const descCacheKeyForSeries = `desc_${item.item_type}_${seriesId}`;
          const cachedMeta = getCachedSeriesMetadata(seriesId);
          const cachedAll = getCachedSeries(cacheKeyAll) || getCachedSeries(`${seriesId}_all_episodes_v2`);
          const cachedDescForSeries = getCachedSeries(descCacheKeyForSeries);

          const hasValidSeasons = Boolean(cachedMeta && Array.isArray(cachedMeta.seasons) && (
            cachedMeta.seasons.length > 1 ||
            (cachedMeta.seasons.length === 1 && (!cachedAll || !cachedAll.some((e: any) => (e.season_number || 1) > 1)))
          ));
          const hasSeriesDesc = Boolean(
            (item.description && String(item.description).trim().length > 0) ||
            (cachedDescForSeries?.description && String(cachedDescForSeries.description).trim().length > 0) ||
            (cachedMeta?.description && String(cachedMeta.description).trim().length > 0) ||
            (cachedMeta?.overview && String(cachedMeta.overview).trim().length > 0)
          );

          let pendingSeriesFetches = 1; // episodes fetch below
          const markOneSeriesFetchDone = () => {
            pendingSeriesFetches = Math.max(0, pendingSeriesFetches - 1);
            if (pendingSeriesFetches === 0) {
              setIsLoadingSeasons(false);
            }
          };

          if (!hasValidSeasons && (!cachedAll || !Array.isArray(cachedAll) || cachedAll.length === 0)) {
            setIsLoadingSeasons(true);
          } else {
            setIsLoadingSeasons(false);
          }

          if (!hasValidSeasons || !hasSeriesDesc) {
            pendingSeriesFetches += 1;
            if (!hasSeriesDesc) {
              setIsLoadingMetadata(true);
            }
            apiClient.get(`/search/series/${seriesId}`).then(seriesRes => {
              const limCat = seriesRes.headers?.['x-category-rate-limited'];
              const rst = Number(seriesRes.headers?.['x-category-rate-limit-reset'] || 0);
              const rsn = seriesRes.headers?.['x-category-rate-limit-reason'] || 'temporary_limit';
              if (limCat && rst > 0) {
                setContentRateLimit({ category: limCat, resetAt: rst, reason: rsn });
              }

              const seriesData = seriesRes.data || {};
              let rawSeasons = seriesData?.seasons || [];
              if (rawSeasons.length === 0) {
                // If API was rate limited or empty, derive seasons from cachedAll if available
                if (cachedAll && Array.isArray(cachedAll) && cachedAll.length > 0) {
                  const sNums = Array.from(new Set(cachedAll.map((e: any) => e.season_number ?? 1).filter((s: number) => s > 0))).sort((a: number, b: number) => a - b);
                  if (sNums.length > 0) {
                    rawSeasons = sNums.map((sNum: number) => ({
                      id: sNum,
                      season_number: sNum,
                      episode_count: cachedAll.filter((e: any) => (e.season_number ?? 1) === sNum).length
                    }));
                  }
                }
              }

              const resolvedDesc = seriesData.description || seriesData.overview || '';
              const resolvedDate = seriesData.release_date || seriesData.first_air_date || null;
              if (resolvedDesc || resolvedDate) {
                setCachedSeries(descCacheKeyForSeries, { description: resolvedDesc, release_date: resolvedDate });
              }

              if (rawSeasons.length > 0) {
                const sortedSeasons = [...rawSeasons].sort((a: any, b: any) => {
                  if (a.season_number === 0) return 1;
                  if (b.season_number === 0) return -1;
                  return a.season_number - b.season_number;
                });
                setCachedSeriesMetadata(seriesId, { ...seriesData, seasons: sortedSeasons });
                if (seriesData.title || resolvedDesc || resolvedDate) {
                  setSelectedItem((prev: any) => prev ? {
                    ...prev,
                    ...(seriesData.title ? { title: seriesData.title } : {}),
                    ...(!prev.description && resolvedDesc ? { description: resolvedDesc } : {}),
                    ...(!prev.release_date && resolvedDate ? { release_date: resolvedDate } : {}),
                    ...(resolvedDesc ? { custom_notes: JSON.stringify({ description: resolvedDesc, release_date: resolvedDate || prev.release_date || null }) } : {}),
                  } : null);
                }
                setSeasons(prev => (prev && prev.length > sortedSeasons.length ? prev : sortedSeasons));
                setIsLoadingSeasons(false);
                if (!hasManuallyToggledSeasonRef.current) {
                  const targetSeason = calculateDefaultActiveSeason(cachedAll || [], sortedSeasons, globalProgress, episodes, false);
                  setActiveSeason(targetSeason);
                }
              } else if (resolvedDesc || resolvedDate) {
                setSelectedItem((prev: any) => prev ? {
                  ...prev,
                  ...(!prev.description && resolvedDesc ? { description: resolvedDesc } : {}),
                  ...(!prev.release_date && resolvedDate ? { release_date: resolvedDate } : {}),
                  ...(resolvedDesc ? { custom_notes: JSON.stringify({ description: resolvedDesc, release_date: resolvedDate || prev.release_date || null }) } : {}),
                } : null);
              }
            }).catch(err => {
              const hdrs = err.response?.headers || {};
              const limCat = hdrs['x-category-rate-limited'] || (err.response?.status === 429 ? (item.item_type === 'anime' ? 'anime' : 'series') : null);
              const rst = Number(hdrs['x-category-rate-limit-reset'] || 0);
              const rsn = hdrs['x-category-rate-limit-reason'] || (err.response?.status === 429 ? 'daily_limit' : 'temporary_limit');
              if (limCat && rst > 0) {
                setContentRateLimit({ category: limCat, resetAt: rst, reason: rsn });
              }
              console.error(err);
            }).finally(() => {
              setIsLoadingMetadata(false);
              markOneSeriesFetchDone();
            });
          } else if (cachedMeta) {
            const resolvedDesc = cachedMeta.description || cachedMeta.overview;
            const resolvedDate = cachedMeta.release_date || cachedMeta.first_air_date;
            if (cachedMeta.title || resolvedDesc || resolvedDate) {
              setSelectedItem((prev: any) => prev ? {
                ...prev,
                ...(cachedMeta.title ? { title: cachedMeta.title } : {}),
                ...(!prev.description && resolvedDesc ? { description: resolvedDesc } : {}),
                ...(!prev.release_date && resolvedDate ? { release_date: resolvedDate } : {}),
                ...(resolvedDesc ? { custom_notes: JSON.stringify({ description: resolvedDesc, release_date: resolvedDate || prev.release_date || null }) } : {}),
              } : null);
            }
            setIsLoadingMetadata(false);
          }

          // Background network sync: always fetch latest episodes in background so newly released episodes appear seamlessly
          if (!cachedAll || !Array.isArray(cachedAll) || cachedAll.length === 0) {
            setIsLoadingSeasonEpisodes(true);
          }
          apiClient.get(`/search/series/${seriesId}/episodes`).then(res => {
            const limCat = res.headers?.['x-category-rate-limited'];
            const rst = Number(res.headers?.['x-category-rate-limit-reset'] || 0);
            const rsn = res.headers?.['x-category-rate-limit-reason'] || 'temporary_limit';
            if (limCat && rst > 0) {
              setContentRateLimit({ category: limCat, resetAt: rst, reason: rsn });
            }

            if (Array.isArray(res.data) && res.data.length > 0) {
              setCachedSeries(cacheKeyAll, res.data);
              setCachedSeries(`${seriesId}_all_episodes_v2`, res.data);
              processAllEps(res.data);
              setIsLoadingSeasons(false);
            }
          }).catch(err => {
            const hdrs = err.response?.headers || {};
            const limCat = hdrs['x-category-rate-limited'] || (err.response?.status === 429 ? (item.item_type === 'anime' ? 'anime' : 'series') : null);
            const rst = Number(hdrs['x-category-rate-limit-reset'] || 0);
            const rsn = hdrs['x-category-rate-limit-reason'] || (err.response?.status === 429 ? 'daily_limit' : 'temporary_limit');
            if (limCat && rst > 0) {
              setContentRateLimit({ category: limCat, resetAt: rst, reason: rsn });
            }
          }).finally(() => {
            setIsLoadingSeasonEpisodes(false);
            markOneSeriesFetchDone();
          });
      }

        // Comic Volume loading (structured like series with seasons/issues)
        const isComicVolume = item.item_type === 'comic' && !isActualEpisode && item.external_id && !item.external_id.startsWith('cv_issue_') && !item.external_id.startsWith('metron_issue_');
        if (isComicVolume) {
          const volId = item.external_id;
          const cacheKeyMeta = `${volId}_metadata`;
          const cacheKeyAll = `${volId}_all_episodes`;
          const cachedMeta = getCachedSeries(cacheKeyMeta);
          const cachedAll = getCachedSeries(cacheKeyAll);

          if (!cachedMeta || !cachedMeta.seasons) {
            apiClient.get(`/search/comic/volume/${volId}`).then(volRes => {
              const limCat = volRes.headers?.['x-category-rate-limited'];
              const rst = Number(volRes.headers?.['x-category-rate-limit-reset'] || 0);
              const rsn = volRes.headers?.['x-category-rate-limit-reason'] || 'temporary_limit';
              if (limCat && rst > 0) {
                setContentRateLimit({ category: limCat, resetAt: rst, reason: rsn });
              }

              const volData = volRes.data || {};
              let rawSeasons = volData?.seasons || [{ id: 1, season_number: 1, episode_count: volData.count_of_issues || 1 }];
              const currentYear = new Date().getFullYear();
              const startYrInt = parseInt(volData.start_year || volData.first_air_date || '0');
              const isEndedVal = volData.is_ended !== undefined ? volData.is_ended : (startYrInt > 0 && startYrInt < currentYear - 1);
              const statusVal = volData.status || (isEndedVal ? 'Ended' : 'Running');
              const fullMeta = { ...volData, seasons: rawSeasons, is_ended: isEndedVal, status: statusVal };
              if (volData.cv_id || volData.metron_id) {
                try {
                  const cachedItems = getCachedShelfItems();
                  const shelfMap = createShelfMap(cachedItems);
                  const matchedShelf = (volData.cv_id ? findInShelfMap(shelfMap, 'comic', volData.cv_id) : undefined)
                    || (volData.metron_id ? findInShelfMap(shelfMap, 'comic', volData.metron_id) : undefined);
                  if (matchedShelf && matchedShelf.id) {
                    setSelectedItem((prev: any) => prev ? {
                      ...prev,
                      ...matchedShelf,
                      id: matchedShelf.id,
                      status: matchedShelf.status || prev.status,
                      is_favorite: matchedShelf.is_favorite ?? prev.is_favorite,
                      tracking_list_id: matchedShelf.tracking_list_id ?? prev.tracking_list_id,
                      completed_at: matchedShelf.completed_at ?? prev.completed_at
                    } : null);
                  }
                } catch (_) {}
              }
              
              setCachedSeries(cacheKeyMeta, fullMeta);
              setCachedSeries(`comic_vol_${volId}`, fullMeta);
              setCachedSeries(`series_${volId}`, fullMeta);
              setSeasons(rawSeasons);
              if (!hasManuallyToggledSeasonRef.current) {
                const targetSeason = calculateDefaultActiveSeason(cachedAll || [], rawSeasons, globalProgress, episodes, true);
                setActiveSeason(targetSeason);
              }
              setSelectedItem((prev: any) => prev ? {
                ...prev,
                title: prev.title || volData.name || volData.volume_name,
                image_url: prev.image_url || volData.image_url,
                description: prev.description || volData.overview,
                release_date: preferMoreSpecificDate(prev.release_date, volData.first_air_date),
                start_year: volData.start_year,
                is_ended: isEndedVal,
                series_status: statusVal
              } : null);
            }).catch(err => {
              const hdrs = err.response?.headers || {};
              const limCat = hdrs['x-category-rate-limited'] || (err.response?.status === 429 ? 'comic' : null);
              const rst = Number(hdrs['x-category-rate-limit-reset'] || 0);
              const rsn = hdrs['x-category-rate-limit-reason'] || (err.response?.status === 429 ? 'daily_limit' : 'temporary_limit');
              if (limCat && rst > 0) {
                setContentRateLimit({ category: limCat, resetAt: rst, reason: rsn });
              }
            });
          } else {
            const currentYear = new Date().getFullYear();
            const startYrInt = parseInt(cachedMeta.start_year || cachedMeta.first_air_date || '0');
            const isEndedVal = cachedMeta.is_ended !== undefined ? cachedMeta.is_ended : (startYrInt > 0 && startYrInt < currentYear - 1);
            const statusVal = cachedMeta.status || (isEndedVal ? 'Ended' : 'Running');
            
            setSeasons(cachedMeta.seasons);
            if (!hasManuallyToggledSeasonRef.current) {
              const targetSeason = calculateDefaultActiveSeason(cachedAll || [], cachedMeta.seasons, globalProgress, episodes, true);
              setActiveSeason(targetSeason);
            }
            setSelectedItem((prev: any) => prev ? {
              ...prev,
              title: prev.title || cachedMeta.name || cachedMeta.volume_name,
              image_url: prev.image_url || cachedMeta.image_url,
              description: prev.description || cachedMeta.overview,
              release_date: preferMoreSpecificDate(prev.release_date, cachedMeta.first_air_date),
              start_year: cachedMeta.start_year,
              is_ended: isEndedVal,
              series_status: statusVal
            } : null);
          }

          apiClient.get(`/search/comic/volume/${volId}/issues`).then(res => {
            const limCat = res.headers?.['x-category-rate-limited'];
            const rst = Number(res.headers?.['x-category-rate-limit-reset'] || 0);
            const rsn = res.headers?.['x-category-rate-limit-reason'] || 'temporary_limit';
            if (limCat && rst > 0) {
              setContentRateLimit({ category: limCat, resetAt: rst, reason: rsn });
            }

            if (Array.isArray(res.data) && res.data.length > 0) {
              setCachedSeries(cacheKeyAll, res.data);
              processAllEps(res.data);
            }
          }).catch(err => {
            const hdrs = err.response?.headers || {};
            const limCat = hdrs['x-category-rate-limited'] || (err.response?.status === 429 ? 'comic' : null);
            const rst = Number(hdrs['x-category-rate-limit-reset'] || 0);
            const rsn = hdrs['x-category-rate-limit-reason'] || (err.response?.status === 429 ? 'daily_limit' : 'temporary_limit');
            if (limCat && rst > 0) {
              setContentRateLimit({ category: limCat, resetAt: rst, reason: rsn });
            }
          }).finally(() => setIsLoadingSeasonEpisodes(false));

          if (!cachedAll || !Array.isArray(cachedAll) || cachedAll.length === 0) {
            setIsLoadingSeasonEpisodes(true);
          }
        }

        // Comic Issue individual loading (enrich parent series information if missing)
        const isComicIssueFetch = item.item_type === 'comic' && (isActualEpisode || (item.external_id && (item.external_id.startsWith('cv_issue_') || item.external_id.startsWith('metron_issue_'))));
        if (isComicIssueFetch && item.external_id) {
          apiClient.get(`/search/comic/issue/${item.external_id}`).then(res => {
            if (res.data) {
              setSelectedItem((prev: any) => prev ? {
                ...prev,
                title: res.data.title || res.data.name || prev.title,
                name: res.data.name || res.data.title || prev.name,
                parent_series: res.data.parent_series || prev.parent_series,
                overview: res.data.overview || prev.overview,
                description: res.data.description || prev.description,
                page_count: res.data.page_count || prev.page_count,
                total_pages: res.data.page_count || res.data.total_pages || prev.total_pages
              } : null);
              if (res.data.page_count) {
                setTotalPagesVal((prev: any) => (prev !== '' && prev !== 0) ? prev : res.data.page_count);
              }
            }
          }).catch(console.error);
        }

        // Fetch game relations (collections, DLCs, editions, base game)
        if (item.item_type === 'game' && item.external_id) {
          const cachedRel = getCachedSeries(`game_rel_${item.external_id}`);
          if (cachedRel) {
            setGameRelations(cachedRel);
            setIsLoadingGameRelations(false);
          } else {
            setIsLoadingGameRelations(true);
          }
          apiClient.get(`/search/game/${item.external_id}/relations`)
            .then(res => {
              setGameRelations(res.data || null);
              if (res.data) setCachedSeries(`game_rel_${item.external_id}`, res.data);
            })
            .catch(e => {
              console.error("Failed to load game relations", e);
              if (!cachedRel) setGameRelations(null);
            })
            .finally(() => setIsLoadingGameRelations(false));
        } else {
          setGameRelations(null);
        }

        // Fetch manga relations (sequels, prequels, spin-offs, side stories) + total chapters from AniList
        if (item.item_type === 'manga' && item.external_id) {
          const applyMangaTotals = (relData: any) => {
            if (!relData) return;
            const apiChaps = Number(relData.chapters) || 0;
            if (apiChaps > 0) {
              setTotalPagesVal(apiChaps);
              setSelectedItem((prev: any) => {
                if (!prev) return null;
                const isReadStatus = prev.status === 'read' || prev.status === 'completed';
                const prevRead = prev.pages_read >= 10000 ? (prev.pages_read % 10000) : (prev.pages_read || 0);
                const nextPagesRead = (isReadStatus && prevRead === 0) ? apiChaps : prevRead;
                if (isReadStatus && prevRead === 0) {
                  setPagesReadVal(apiChaps);
                }
                return {
                  ...prev,
                  chapters: apiChaps || prev.chapters,
                  total_pages: apiChaps,
                  pages_read: nextPagesRead
                };
              });
              if (item.id && (!item.total_pages || item.total_pages !== apiChaps)) {
                const isReadStatus = item.status === 'read' || item.status === 'completed';
                const itemRead = item.pages_read >= 10000 ? (item.pages_read % 10000) : (item.pages_read || 0);
                const payload: any = { total_pages: apiChaps };
                if (isReadStatus && itemRead === 0) {
                  payload.pages_read = apiChaps;
                } else if (item.pages_read >= 10000) {
                  payload.pages_read = itemRead;
                }
                apiClient.put(`/library/${item.id}`, payload).catch(() => {});
              }
            }
          };

          const cachedRel = getCachedSeries(`manga_rel_${item.external_id}`);
          if (cachedRel) {
            setMangaRelations(cachedRel);
            applyMangaTotals(cachedRel);
            setIsLoadingMangaRelations(false);
          } else {
            setIsLoadingMangaRelations(true);
          }
          apiClient.get(`/search/manga/${item.external_id}/relations`)
            .then(res => {
              setMangaRelations(res.data || null);
              if (res.data) {
                setCachedSeries(`manga_rel_${item.external_id}`, res.data);
                applyMangaTotals(res.data);
              }
            })
            .catch(e => {
              console.error("Failed to load manga relations", e);
              if (!cachedRel) setMangaRelations(null);
            })
            .finally(() => setIsLoadingMangaRelations(false));
        } else {
          setMangaRelations(null);
        }

      // Movie metadata enrichment (if poster is missing or placeholder)
      if (item.item_type === 'movie') {
        const hasPlaceholderPoster = !item.image_url || item.image_url.includes('photo-1489599849927') || item.image_url.includes('photo-1543002588');
        const isWikiItem = item.external_id && item.external_id.startsWith('wiki_');

        if (hasPlaceholderPoster || isWikiItem || !item.description) {
          if (item.external_id && (item.external_id.startsWith('trakt_') || item.external_id.startsWith('omdb_') || item.external_id.startsWith('tt'))) {
            apiClient.get(`/search/movies/${item.external_id}`)
              .then(res => {
                const found = res.data;
                if (found) {
                  const validNewPoster = found.image_url && !found.image_url.includes('photo-1489599849927') && !found.image_url.includes('photo-1543002588');
                    if (validNewPoster || found.description) {
                    setSelectedItem((prev: any) => prev ? {
                      ...prev,
                      image_url: validNewPoster ? found.image_url : prev.image_url,
                      description: found.description || prev.description,
                      release_date: found.release_date || prev.release_date,
                      external_id: found.external_id || prev.external_id,
                      rating: prev.rating ?? item.rating
                    } : null);

                    if (item.id && item.status && !item.list_id && !item.item_id && (validNewPoster || (found.external_id && found.external_id !== item.external_id))) {
                      apiClient.put(`/library/${item.id}`, {
                        image_url: validNewPoster ? found.image_url : item.image_url,
                        release_date: found.release_date || item.release_date,
                        external_id: found.external_id || item.external_id,
                        imdb_id: found.imdb_id || item.imdb_id
                      }).then(() => {
                        onUpdate && onUpdate();
                      }).catch(() => {});
                    }
                  }
                }
              })
              .catch(console.error);
          } else if (isWikiItem || hasPlaceholderPoster) {
            apiClient.get(`/search/?q=${encodeURIComponent(item.title)}&type=movie`)
              .then(movieSearchRes => {
                const matches = movieSearchRes.data || [];
                const found = matches.find((m: any) => m.external_id === item.external_id) || (isWikiItem ? matches[0] : null);
                if (found) {
                  const validNewPoster = found.image_url && !found.image_url.includes('photo-1489599849927') && !found.image_url.includes('photo-1543002588');
                  if (validNewPoster || found.description) {
                    setSelectedItem((prev: any) => prev ? {
                      ...prev,
                      image_url: validNewPoster ? found.image_url : prev.image_url,
                      description: found.description || prev.description,
                      release_date: found.release_date || prev.release_date,
                      external_id: found.external_id || prev.external_id,
                      rating: prev.rating ?? item.rating
                    } : null);

                    if (item.id && validNewPoster) {
                      apiClient.put(`/library/${item.id}`, {
                        image_url: found.image_url,
                        description: found.description || item.description,
                        release_date: found.release_date || item.release_date,
                        external_id: found.external_id || item.external_id
                      }).then(() => {
                        onUpdate && onUpdate();
                      }).catch(console.error);
                    }

                    // If URL is currently showing the old wiki_ ID, silently update to the new ID
                    if (found.external_id && (found.external_id.startsWith('trakt_') || found.external_id.startsWith('omdb_')) && window.location.pathname.includes('/item/')) {
                      const newPath = window.location.pathname.replace(item.external_id, found.external_id);
                      if (newPath !== window.location.pathname) {
                        window.history.replaceState(window.history.state, '', newPath);
                      }
                    }
                  }
                }
              })
              .catch(console.error);
          }
        }
      }

      // Reviews prefetch & cache resolution
      if (item.item_type && item.external_id) {
        const cacheKeyReviews = `reviews_${item.item_type}_${item.external_id}`;
        const cachedRev = getCachedSeries(cacheKeyReviews);
        if (cachedRev && Array.isArray(cachedRev)) {
          setItemReviews(cachedRev);
          const currentUserId = user?.id;
          if (currentUserId) {
            const myReview = cachedRev.find((r: any) => r.user_id === currentUserId && !r.parent_id && r.rating !== null && r.rating !== undefined);
            if (myReview) {
              setUserRating(myReview.rating || 0);
              setUserComment(myReview.content || '');
              setUserIsSpoiler(Boolean(myReview.is_spoiler));
              if (myReview.media_url) {
                setCommentMedia({
                  url: myReview.media_url,
                  type: myReview.media_type || 'gif',
                  slug: '',
                  title: ''
                });
              } else {
                setCommentMedia(null);
              }
            }
          }
        }

        apiClient.get(`/reviews/${item.item_type}/${item.external_id}`)
          .then(res => {
            if (res.data) {
              setItemReviews(res.data);
              setCachedSeries(cacheKeyReviews, res.data);
              const currentUserId = user?.id;
              if (currentUserId) {
                const myReview = res.data.find((r: any) => r.user_id === currentUserId && !r.parent_id && r.rating !== null && r.rating !== undefined);
                if (myReview) {
                  setUserRating(myReview.rating || 0);
                  setUserComment(myReview.content || '');
                  setUserIsSpoiler(Boolean(myReview.is_spoiler));
                  if (myReview.media_url) {
                    setCommentMedia({
                      url: myReview.media_url,
                      type: myReview.media_type || 'gif',
                      slug: '',
                      title: ''
                    });
                  } else {
                    setCommentMedia(null);
                  }
                } else if (!cachedRev) {
                  setUserRating(0);
                  setUserComment('');
                  setUserIsSpoiler(false);
                  setCommentMedia(null);
                }
              }
            }
          })
          .catch(console.error);
      }

      // Fetch consumption history if user is Pro
      const historyTargetKey = isComicIssueInit
        ? (item.external_id ? `cv_issue_${String(item.external_id).replace('cv_issue_', '').replace('cv_', '')}` : item.id)
        : (item.id || item.external_id || (isActualEpisode ? item.rawEpisodeId : null));
      if (historyTargetKey && user) {
        const itemTypeParam = isComicIssueInit ? '?item_type=episode' : (item.item_type ? `?item_type=${item.item_type}` : '');
        apiClient.get(`/library/${historyTargetKey}/consumption-history${itemTypeParam}`)
          .then(hRes => {
            if (hRes.data) {
              if (hRes.data.history) setConsumptionHistory(hRes.data.history);
              if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
            }
          })
          .catch(console.error);
      } else {
        setConsumptionHistory([]);
        setConsumptionEntries([]);
      }

      const descCacheKey = `desc_${item.item_type}_${item.external_id}`;
      const cachedDesc = getCachedSeries(descCacheKey);
      if (item.item_type === 'app' && item.external_id === 'pathd') {
        setIsLoadingMetadata(false);
      } else if (cachedDesc) {
        setIsLoadingMetadata(false);
        setSelectedItem((prev: any) => {
          if (!prev) return null;
          return {
            ...prev,
            custom_notes: JSON.stringify({ description: cachedDesc.description, release_date: cachedDesc.release_date })
          };
        });
      } else if (item.item_type === 'episode' || isActualEpisode) {
        if (item.imdb_id && item.imdb_id.startsWith('tvm_')) {
          setIsLoadingMetadata(true);
          const showId = item.imdb_id.replace('tvm_', '');
          apiClient.get(`/search/series/tvm_${showId}`)
            .then(showRes => {
              const showData = showRes.data;
              const seriesName = showData?.title || showData?.name || 'Series';
              const epNum = item.latest_episode || item.episode_number || item.number;
              const seasonNum = item.latest_season || item.season_number || item.season || 1;
              const epTitle = `${seriesName} - S${String(seasonNum).padStart(2, '0')}E${String(epNum).padStart(2, '0')}`;
              
              setSelectedItem((prev: any) => prev ? {
                ...prev,
                title: epTitle,
                parent_series: {
                  external_id: `tvm_${showId}`,
                  title: seriesName,
                  item_type: 'series'
                }
              } : null);

              // Also fetch overview for this episode
              apiClient.get(`/search/series/tvm_${showId}/episodes`)
                .then(allEpsRes => {
                  const eps = allEpsRes.data || [];
                  const thisEp = eps.find((e: any) => e.id === item.id || `tvm-ep-${e.id}` === item.external_id || (e.season === seasonNum && e.number === epNum));
                  if (thisEp) {
                    const descVal = { description: thisEp.summary || thisEp.overview || '', release_date: thisEp.airdate || null };
                    setCachedSeries(descCacheKey, descVal);
                    setSelectedItem((prev: any) => prev ? {
                      ...prev,
                      image_url: prev.image_url || thisEp.image?.original || thisEp.image?.medium || null,
                      custom_notes: JSON.stringify(descVal)
                    } : null);
                  }
                })
                .catch(console.error)
                .finally(() => setIsLoadingMetadata(false));
            })
            .catch(e => { console.error(e); setIsLoadingMetadata(false); });
        } else {
          const match = item.external_id.match(/tmdb-tv-(\d+)-s(\d+)-e(\d+)/);
          if (match) {
            setIsLoadingMetadata(true);
            const actualSeriesId = `tmdb-tv-${match[1]}`;
            apiClient.get(`/search/series/${actualSeriesId}`)
              .then(seriesRes => {
                const seriesData = seriesRes.data;
                const seriesName = seriesData?.name || seriesData?.title || 'Series';
                const epTitle = `${seriesName} - S${match[2].padStart(2, '0')}E${match[3].padStart(2, '0')}`;
                
                setSelectedItem((prev: any) => prev ? {
                  ...prev,
                  title: epTitle,
                  parent_series: {
                    external_id: actualSeriesId,
                    title: seriesName,
                    item_type: 'series'
                  }
                } : null);
                
                if (seriesData?.seasons) {
                  const seasonObj = seriesData.seasons.find((s: any) => s.season_number === parseInt(match[2]));
                  const epCount = seasonObj?.episode_count || 10;
                  const seasonEps = Array.from({ length: epCount }, (_, i) => ({
                    id: `${actualSeriesId}-s${match[2]}-e${i + 1}`,
                    season_number: parseInt(match[2]),
                    episode_number: i + 1,
                    title: `Episodio ${i + 1}`
                  }));
                  setSeasonEpisodes(prev => ({ ...prev, [parseInt(match[2])]: seasonEps }));
                  
                  apiClient.get(`/search/series/${actualSeriesId}/episodes`)
                    .then(allEpsRes => {
                      const allEps = allEpsRes.data || [];
                      const matchedEp = allEps.find((e: any) => 
                        (e.season_number === parseInt(match[2]) && e.episode_number === parseInt(match[3]))
                      );
                      if (matchedEp) {
                        setSelectedItem((prev: any) => prev ? {
                          ...prev,
                          custom_notes: JSON.stringify({ description: matchedEp.overview || '', release_date: matchedEp.air_date || null }),
                        } : null);
                      }
                    })
                    .catch(e => console.error(e))
                    .finally(() => setIsLoadingMetadata(false));
                }
              })
              .catch(e => { console.error(e); setIsLoadingMetadata(false); });
          } else {
            setIsLoadingMetadata(false);
          }
        }
      } else {
        if (item.description) {
          const cachedVal = { description: item.description, release_date: item.release_date || null };
          setCachedSeries(descCacheKey, cachedVal);
          setSelectedItem((prev: any) => {
            if (!prev) return null;
            return {
              ...prev,
              custom_notes: JSON.stringify(cachedVal)
            };
          });
          setIsLoadingMetadata(false);
        } else if ((item.item_type === 'series' || item.item_type === 'anime') && item.external_id) {
          // Handled directly by /search/series/{external_id} above (exact ID lookup instead of fragile title search)
        } else {
          setIsLoadingMetadata(true);
          apiClient.get('/search/', { params: { q: item.title, type: item.item_type === 'anime' ? 'series' : item.item_type } })
            .then(searchRes => {
              const cleanExt = (item.external_id || '').replace('omdb_', '').replace('trakt_', '');
              const match = searchRes.data.find((x: any) => {
                if (x.external_id === item.external_id) return true;
                if (x.imdb_id && (x.imdb_id === cleanExt || x.imdb_id === item.imdb_id)) return true;
                if (x.external_id && cleanExt && x.external_id.includes(cleanExt)) return true;
                return false;
              }) || (!item.external_id || (Array.isArray(searchRes.data) && searchRes.data.length === 1) ? searchRes.data[0] : null);

              if (match) {
                const cachedVal = { description: match.description || '', release_date: match.release_date || null };
                setCachedSeries(descCacheKey, cachedVal);
                setSelectedItem((prev: any) => {
                  if (!prev) return null;
                  return {
                    ...prev,
                    description: match.description || prev.description,
                    release_date: match.release_date || prev.release_date,
                    custom_notes: JSON.stringify(cachedVal)
                  };
                });
              }
            })
            .catch(e => console.error(e))
            .finally(() => {
              setIsLoadingMetadata(false);
            });
        }
      }
    };

    initModal(initialItem);
  }, [initialItem?.external_id, initialItem?.id, profileId]);

  const isEpisode = !!(
    String(selectedItem?.external_id || '').startsWith('tvm-ep-') ||
    String(selectedItem?.external_id || '').startsWith('cv_issue_') ||
    String(selectedItem?.external_id || '').startsWith('metron_issue_') ||
    selectedItem?.item_type === 'episode' ||
    (selectedItem?.item_type !== 'comic' && selectedItem?.list_id)
  );
  const isComicIssue = Boolean(
    (selectedItem?.item_type === 'comic' || selectedItem?.parent_series?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_issue_') || String(selectedItem?.external_id || '').startsWith('metron_issue_')) &&
    (isEpisode || selectedItem?.item_type === 'episode' || String(selectedItem?.external_id || '').startsWith('cv_issue_') || String(selectedItem?.external_id || '').startsWith('metron_issue_') || selectedItem?.issue_number != null || selectedItem?.badge === 'issue')
  );
  const isEpisodeCompleted = Boolean(isEpisode && (
    selectedItem?.status === 'read' ||
    selectedItem?.completed_at || 
    selectedItem?.is_completed || 
    (selectedItem?.id && (
      globalProgress[`tvm-ep-${selectedItem.rawEpisodeId || selectedItem.id}`] ||
      globalProgress[`cv_issue_${selectedItem.rawEpisodeId || selectedItem.id}`] ||
      globalProgress[selectedItem.external_id]
    ))
  ));
  const isItemConsumed = isEpisode
    ? isEpisodeCompleted
    : Boolean(
        selectedItem?.status === 'completed' ||
        selectedItem?.status === 'read' ||
        selectedItem?.completed_at ||
        selectedItem?.is_completed ||
        selectedItem?.is_hundred_percent
      );
  const isItemTracked = isEpisode ? (isComicIssue ? Boolean(selectedItem?.status || isEpisodeCompleted) : isEpisodeCompleted) : Boolean(selectedItem?.id && selectedItem?.status);

  const getEpisodeHeaderInfo = () => {
    if (!isEpisode) return null;
    let seriesName = selectedItem?.parent_series?.title || selectedItem?.series_title || selectedItem?.volume_name || '';
    let seasonNum = selectedItem?.season_number;
    let episodeNum = selectedItem?.episode_number || selectedItem?.issue_number;
    let episodeName = selectedItem?.episode_name || '';

    const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_issue_');
    const rawTitle = selectedItem?.title || '';

    if (isComic) {
      if (!seriesName && selectedItem?.parent_series?.title) {
        seriesName = selectedItem.parent_series.title;
      }
      let displayTitle = rawTitle;
      if (seriesName && displayTitle.startsWith(seriesName)) {
        displayTitle = displayTitle.slice(seriesName.length).trim();
      }
      if (episodeNum && displayTitle.startsWith(`#${episodeNum}`)) {
        displayTitle = displayTitle.replace(new RegExp(`^#${episodeNum}\\s*(-|:)?\\s*`), '').trim();
      }
      const issueBadge = episodeNum ? `#${episodeNum}` : (language === 'es' ? 'Número individual' : 'Issue');
      return {
        seriesName: seriesName || (selectedItem?.parent_series ? selectedItem.parent_series.title : null),
        seasonNum: 1,
        episodeNum,
        seasonBadge: issueBadge,
        episodeName: displayTitle || (language === 'es' ? `Número #${episodeNum || 1}` : `Issue #${episodeNum || 1}`)
      };
    }

    const matchSpecialWithSeason = rawTitle.match(/^(.*?)\s*-\s*S(\d+)\s*[•·-]\s*\[?Especial\]?\s*-\s*(.*)$/i);
    const matchSpecialSimple = rawTitle.match(/^(.*?)\s*-\s*\[?Especial\]?\s*-\s*(.*)$/i);
    const matchExtra = rawTitle.match(/^(.*?)\s*-\s*Extras?\s*(\d+)?\s*-\s*(.*)$/i);
    const matchFull = rawTitle.match(/^(.*?)\s*-\s*S(\d+)E(\d+)\s*-\s*(.*)$/i);

    let isSpecial = selectedItem?.is_significant_special || selectedItem?.ep_type === 'significant_special' || (!episodeNum && seasonNum === 0);
    let isExtra = selectedItem?.is_extra || selectedItem?.ep_type === 'insignificant_special' || (seasonNum === 0 && !selectedItem?.is_significant_special && selectedItem?.ep_type !== 'significant_special');

    if (matchSpecialWithSeason) {
      if (!seriesName) seriesName = matchSpecialWithSeason[1].trim();
      if (!seasonNum) seasonNum = parseInt(matchSpecialWithSeason[2], 10);
      episodeName = matchSpecialWithSeason[3].trim();
      isSpecial = true;
    } else if (matchSpecialSimple) {
      if (!seriesName) seriesName = matchSpecialSimple[1].trim();
      episodeName = matchSpecialSimple[2].trim();
      isSpecial = true;
    } else if (matchExtra) {
      if (!seriesName) seriesName = matchExtra[1].trim();
      if (!episodeNum && matchExtra[2]) episodeNum = parseInt(matchExtra[2], 10);
      episodeName = matchExtra[3].trim();
      isExtra = true;
    } else if (matchFull) {
      if (!seriesName) seriesName = matchFull[1].trim();
      if (!seasonNum) seasonNum = parseInt(matchFull[2], 10);
      if (!episodeNum) episodeNum = parseInt(matchFull[3], 10);
      if (!episodeName) episodeName = matchFull[4].trim();
    } else {
      const matchSimple = rawTitle.match(/^(.*?)\s*-\s*S(\d+)E(\d+)/i);
      if (matchSimple) {
        if (!seriesName) seriesName = matchSimple[1].trim();
        if (!seasonNum) seasonNum = parseInt(matchSimple[2], 10);
        if (!episodeNum) episodeNum = parseInt(matchSimple[3], 10);
      }
    }

    if (!episodeName && rawTitle) {
      episodeName = rawTitle;
    }

    if (episodeName) {
      if (seriesName && episodeName.startsWith(seriesName)) {
        const afterSeries = episodeName.slice(seriesName.length);
        if (/^\s*[-•·]\s*/.test(afterSeries)) {
          episodeName = afterSeries.replace(/^\s*[-•·]\s*/, '').trim();
        }
      }
      episodeName = episodeName
        .replace(/^S\d+\s*[•·-]\s*\[?Especial\]?\s*-\s*/i, '')
        .replace(/^\[?Especial\]?\s*-\s*/i, '')
        .replace(/^Extras?\s*\d*\s*-\s*/i, '')
        .replace(/^Extras?\s*-\s*/i, '')
        .replace(/^S\d+E\d+\s*-\s*/i, '')
        .trim();
    }
    if (!episodeName) {
      episodeName = language === 'es' ? 'Episodio sin título' : 'Untitled Episode';
    }

    let seasonBadge: string | null = null;
    if (isExtra) {
      seasonBadge = episodeNum ? (language === 'es' ? `Extra ${episodeNum}` : `Extra ${episodeNum}`) : (language === 'es' ? 'Extra' : 'Extra');
    } else if (isSpecial) {
      seasonBadge = seasonNum && seasonNum > 0
        ? (language === 'es' ? `Temporada ${seasonNum} • Especial` : `Season ${seasonNum} • Special`)
        : (language === 'es' ? 'Especial' : 'Special');
    } else if (seasonNum !== undefined && seasonNum !== null && episodeNum !== undefined && episodeNum !== null) {
      seasonBadge = language === 'es' ? `Temporada ${seasonNum} • Episodio ${episodeNum}` : `Season ${seasonNum} • Episode ${episodeNum}`;
    }

    return {
      seriesName: seriesName || (selectedItem?.parent_series ? selectedItem.parent_series.title : null),
      seasonNum,
      episodeNum,
      seasonBadge,
      episodeName
    };
  };

  // Sync Bottom Tab ('reviews' | 'comments') and Spoiler Warning ('?warning=spoilers') with URL
  const initialUrlCheckDone = useRef(false);
  const isClosingSpoilerViaBackRef = useRef(false);
  const pendingConfirmCommentsAfterPopRef = useRef(false);

  const updateModalUrlParams = useCallback((newTab: 'reviews' | 'comments', warningOpen: boolean, usePush: boolean = false) => {
    if (typeof window === 'undefined') return;
    const currentUrl = new URL(window.location.href);
    currentUrl.searchParams.delete('warning');
    const nextState = { ...(window.history.state || {}) };
    if (warningOpen) {
      nextState.commentsSpoilerWarning = true;
      currentUrl.searchParams.delete('tab');
    } else {
      delete nextState.commentsSpoilerWarning;
      if (newTab === 'comments') {
        currentUrl.searchParams.set('tab', 'comments');
      } else {
        currentUrl.searchParams.delete('tab');
      }
    }
    const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
    const currentRelative = window.location.pathname + (window.location.search || '') + (window.location.hash || '');
    const warningStateChanged = Boolean(window.history.state?.commentsSpoilerWarning) !== warningOpen;
    if (newRelative !== currentRelative || warningStateChanged) {
      if (usePush) {
        window.history.pushState(nextState, '', newRelative);
      } else {
        window.history.replaceState(nextState, '', newRelative);
      }
    }
  }, []);

  // Initial check on mount or when consumption status changes
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    const warningParam = params.get('warning');

    if (warningParam === 'spoilers' || tabParam === 'comments') {
      setShowCommentsSpoilerModal(false);
      setActiveBottomTab('comments');
      updateModalUrlParams('comments', false);
      initialUrlCheckDone.current = true;
      return;
    }

    const modalParam = params.get('modal');
    if (modalParam === 'reconsume') {
      setShowReconsumedModal(true);
    } else if (modalParam === 'report') {
      setShowReportMediaModal(true);
    } else if (modalParam === 'remove_shelf') {
      setShowRemoveShelfModal(true);
    } else if (modalParam === 'progress_picker') {
      setShowProgressPickerModal(true);
      const pickerParam = params.get('picker') as 'time' | 'pages_read' | 'total_pages' | null;
      if (pickerParam) setProgressPickerTarget(pickerParam);
    }

    initialUrlCheckDone.current = true;
  }, [isItemConsumed, updateModalUrlParams]);

  const openDeleteReviewConfirm = (reviewId: number) => {
    if (typeof window === 'undefined') return;
    setDeleteCommentId(reviewId);
    const currentUrl = new URL(window.location.href);
    currentUrl.searchParams.set('delete_comment', String(reviewId));
    const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
    window.history.pushState(window.history.state, '', newRelative);
  };

  const closeDeleteReviewConfirm = (useBack: boolean = true) => {
    setDeleteCommentId(null);
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('delete_comment')) {
      if (useBack) {
        window.history.back();
      } else {
        const currentUrl = new URL(window.location.href);
        currentUrl.searchParams.delete('delete_comment');
        const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
        window.history.replaceState(window.history.state, '', newRelative);
      }
    }
  };

  const openSubModal = (modalName: 'reconsume' | 'report' | 'remove_shelf' | 'progress_picker', pickerType?: 'time' | 'pages_read' | 'total_pages') => {
    if (modalName === 'reconsume') setShowReconsumedModal(true);
    if (modalName === 'report') setShowReportMediaModal(true);
    if (modalName === 'remove_shelf') setShowRemoveShelfModal(true);
    if (modalName === 'progress_picker') {
      if (pickerType) setProgressPickerTarget(pickerType);
      setShowProgressPickerModal(true);
    }
    if (typeof window !== 'undefined') {
      const nextState = {
        ...(window.history.state || {}),
        itemSubModal: modalName,
        ...(modalName === 'progress_picker' && pickerType ? { itemSubModalPicker: pickerType } : {})
      };
      window.history.pushState(nextState, '', window.location.href);
    }
  };

  const closeSubModal = (useBack: boolean = true) => {
    setShowReconsumedModal(false);
    setShowReportReasonSheet(false);
    setReportReasonSheetDragY(0);
    setShowReportMediaModal(false);
    setShowRemoveShelfModal(false);
    setShowProgressPickerModal(false);
    if (typeof window !== 'undefined') {
      const m = window.history.state?.itemSubModal;
      if (m && ['reconsume', 'report', 'remove_shelf', 'progress_picker'].includes(m)) {
        if (useBack) {
          window.history.back();
        } else {
          const nextState = { ...(window.history.state || {}) };
          delete nextState.itemSubModal;
          delete nextState.itemSubModalPicker;
          window.history.replaceState(nextState, '', window.location.href);
        }
      }
    }
  };

  // History push/pop support for mobile report reason bottom sheet (keeps report modal open on Back)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (showReportReasonSheet && !hasPushedReportReasonSheetRef.current) {
      window.history.pushState({ ...(window.history.state || {}), reportReasonSheet: true }, '', window.location.href);
      hasPushedReportReasonSheetRef.current = true;
    } else if (!showReportReasonSheet && hasPushedReportReasonSheetRef.current) {
      hasPushedReportReasonSheetRef.current = false;
      if (window.history.state?.reportReasonSheet) window.history.back();
    }
  }, [showReportReasonSheet]);

  // History push/pop support for previous-episode/issue confirmation modal (without changing URL)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isOpen = Boolean(pendingPreviousPrompt);
    if (isOpen && !hasPushedPrevPromptRef.current) {
      window.history.pushState({ ...(window.history.state || {}), itemSubModal: 'previous_prompt' }, '', window.location.href);
      hasPushedPrevPromptRef.current = true;
    } else if (!isOpen && hasPushedPrevPromptRef.current) {
      hasPushedPrevPromptRef.current = false;
      if (window.history.state?.itemSubModal === 'previous_prompt') window.history.back();
    }
  }, [pendingPreviousPrompt]);

  // History push/pop support for comic issue prompt modal (without changing URL)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isOpen = Boolean(comicIssuePrompt);
    if (isOpen && !hasPushedComicPromptRef.current) {
      window.history.pushState({ ...(window.history.state || {}), itemSubModal: 'comic_issue_prompt' }, '', window.location.href);
      hasPushedComicPromptRef.current = true;
    } else if (!isOpen && hasPushedComicPromptRef.current) {
      hasPushedComicPromptRef.current = false;
      if (window.history.state?.itemSubModal === 'comic_issue_prompt') window.history.back();
    }
  }, [comicIssuePrompt]);

  // Listen for browser Back/Forward (popstate) to handle spoiler warning modal, delete confirmation, submodals, and tab changes
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const warningParam = params.get('warning');
      const tabParam = params.get('tab');
      const deleteCommentParam = params.get('delete_comment');
      const subModalState = window.history.state?.itemSubModal;

      // Sync delete comment confirmation
      setDeleteCommentId(deleteCommentParam ? Number(deleteCommentParam) : null);

      // Sync submodals from history.state
      setShowReconsumedModal(subModalState === 'reconsume');
      setShowReportMediaModal(subModalState === 'report');
      if (!window.history.state?.reportReasonSheet) {
        hasPushedReportReasonSheetRef.current = false;
        setShowReportReasonSheet(false);
        setReportReasonSheetDragY(0);
      }
      setShowRemoveShelfModal(subModalState === 'remove_shelf');
      setShowProgressPickerModal(subModalState === 'progress_picker');
      if (subModalState !== 'previous_prompt') { hasPushedPrevPromptRef.current = false; setPendingPreviousPrompt(null); }
      if (subModalState !== 'comic_issue_prompt') { hasPushedComicPromptRef.current = false; setComicIssuePrompt(null); }
      if (subModalState === 'progress_picker') {
        const pickerState = window.history.state?.itemSubModalPicker as 'time' | 'pages_read' | 'total_pages' | undefined;
        if (pickerState) setProgressPickerTarget(pickerState);
      }

      // If Klipy modal is active, let KlipyPicker handle its own popstate
      if (window.history.state?.klipyMedia) return;

      if (pendingConfirmCommentsAfterPopRef.current) {
        pendingConfirmCommentsAfterPopRef.current = false;
        setShowCommentsSpoilerModal(false);
        setActiveBottomTab('comments');
        updateModalUrlParams('comments', false, false);
        return;
      }

      if (Boolean(window.history.state?.commentsSpoilerWarning) || warningParam === 'spoilers') {
        setShowCommentsSpoilerModal(true);
      } else {
        // If spoiler warning was open and user pressed back, close warning and return to reviews
        setShowCommentsSpoilerModal(prev => {
          if (prev) {
            isClosingSpoilerViaBackRef.current = true;
          }
          return false;
        });

        if (tabParam === 'comments') {
          setActiveBottomTab('comments');
        } else {
          setActiveBottomTab('reviews');
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Clean up URL parameters on unmount if they were set by this modal
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        let changed = false;
        if (params.get('warning') === 'spoilers') {
          params.delete('warning');
          changed = true;
        }
        if (params.get('tab') === 'comments') {
          params.delete('tab');
          changed = true;
        }
        if (params.get('delete_comment')) {
          params.delete('delete_comment');
          changed = true;
        }
        const m = params.get('modal');
        if (m && ['reconsume', 'report', 'remove_shelf', 'progress_picker'].includes(m)) {
          params.delete('modal');
          params.delete('picker');
          changed = true;
        }
        if (changed) {
          const newRelative = window.location.pathname + (params.toString() ? `?${params.toString()}` : '') + (window.location.hash || '');
          window.history.replaceState(window.history.state, '', newRelative);
        }
      }
    };
  }, []);

  useEffect(() => {
    const extId = selectedItem?.external_id ? String(selectedItem.external_id).trim() : '';
    const itemType = selectedItem?.item_type ? String(selectedItem.item_type).trim().toLowerCase() : '';
    if (!user || !extId || !itemType) {
      setPrivateNoteText('');
      setSavedPrivateNoteText('');
      setPrivateNoteUpdatedAt(null);
      setPrivateNoteFeedback(null);
      return;
    }
    let cancelled = false;
    setPrivateNoteLoading(true);
    setPrivateNoteFeedback(null);
    apiClient
      .get('/library/note', { params: { item_type: itemType, external_id: extId } })
      .then((res) => {
        if (cancelled) return;
        const c = String(res.data?.content || '');
        setPrivateNoteText(c);
        setSavedPrivateNoteText(c);
        setPrivateNoteUpdatedAt(res.data?.updated_at || null);
      })
      .catch(() => {
        if (cancelled) return;
        setPrivateNoteText('');
        setSavedPrivateNoteText('');
        setPrivateNoteUpdatedAt(null);
      })
      .finally(() => {
        if (!cancelled) setPrivateNoteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, selectedItem?.external_id, selectedItem?.item_type]);

  const handleSavePrivateNote = async (overrideContent?: string) => {
    const extId = selectedItem?.external_id ? String(selectedItem.external_id).trim() : '';
    const itemType = selectedItem?.item_type ? String(selectedItem.item_type).trim().toLowerCase() : '';
    if (!user || !extId || !itemType || !canUsePrivateNotes(user)) return;
    const contentToSave = overrideContent !== undefined ? overrideContent : privateNoteText;
    setPrivateNoteSaving(true);
    setPrivateNoteFeedback(null);
    try {
      const res = await apiClient.put('/library/note', {
        item_type: itemType,
        external_id: extId,
        content: contentToSave,
      });
      const saved = String(res.data?.content || '');
      if (overrideContent === '') {
        setPrivateNoteText('');
      }
      setSavedPrivateNoteText(saved);
      setPrivateNoteUpdatedAt(res.data?.updated_at || null);
      setPrivateNoteFeedback({
        type: 'ok',
        text: saved.trim() === ''
          ? (language === 'es' ? 'Nota eliminada' : 'Note deleted')
          : (language === 'es' ? 'Nota guardada' : 'Note saved'),
      });
      window.setTimeout(() => setPrivateNoteFeedback(null), 2500);
    } catch (err: any) {
      const rawDetail = err?.response?.data?.detail;
      const errText = typeof rawDetail === 'string'
        ? rawDetail
        : (language === 'es' ? 'No se pudo guardar la nota' : 'Could not save note');
      setPrivateNoteFeedback({
        type: 'err',
        text: errText,
      });
    } finally {
      setPrivateNoteSaving(false);
    }
  };

  useEffect(() => {
    if (privateNoteDebounceRef.current !== null) {
      window.clearTimeout(privateNoteDebounceRef.current);
      privateNoteDebounceRef.current = null;
    }
    if (!user || !canUsePrivateNotes(user) || privateNoteLoading || privateNoteText === savedPrivateNoteText) {
      return;
    }
    privateNoteDebounceRef.current = window.setTimeout(() => {
      privateNoteDebounceRef.current = null;
      void handleSavePrivateNote(privateNoteText);
    }, 1200);
    return () => {
      if (privateNoteDebounceRef.current !== null) {
        window.clearTimeout(privateNoteDebounceRef.current);
        privateNoteDebounceRef.current = null;
      }
    };
  }, [privateNoteText, savedPrivateNoteText, privateNoteLoading]);

  useEffect(() => {
    const el = privateNoteTextareaRef.current;
    if (!el || activeBottomTab !== 'notes') return;
    el.style.height = 'auto';
    const maxH = isMobileViewport ? 320 : 420;
    const nextH = Math.min(el.scrollHeight, maxH);
    el.style.height = `${nextH}px`;
    el.style.overflowY = el.scrollHeight > maxH ? 'auto' : 'hidden';
  }, [privateNoteText, activeBottomTab, isMobileViewport]);

  const handleSelectBottomTab = (tab: 'reviews' | 'notes' | 'comments') => {
    if (tab === 'reviews') {
      setActiveBottomTab('reviews');
      setShowCommentsSpoilerModal(false);
      updateModalUrlParams('reviews', false);
      return;
    }
    if (tab === 'notes') {
      setActiveBottomTab('notes');
      setShowCommentsSpoilerModal(false);
      return;
    }
    if (tab === 'comments') {
      if (activeBottomTab === 'comments') return;
      setActiveBottomTab('comments');
      setShowCommentsSpoilerModal(false);
      updateModalUrlParams('comments', false);
    }
  };

  const epHeaderInfo = isEpisode ? getEpisodeHeaderInfo() : null;

  const isComicOrIssue = Boolean(
    isComicIssue ||
    selectedItem?.item_type === 'comic' ||
    selectedItem?.parent_series?.item_type === 'comic' ||
    String(selectedItem?.external_id || '').startsWith('cv_issue_') ||
    String(selectedItem?.external_id || '').startsWith('cv_vol_')
  );

  const shouldBlurEpisodeCover = Boolean(
    isEpisode &&
    !isEpisodeCompleted &&
    !isEpisodeCoverRevealed &&
    (
      (!isComicOrIssue && canUseAntiSpoiler(user) && user?.blur_unwatched_episodes) ||
      (isComicIssue && canUseComicAntiSpoiler(user) && user?.blur_unread_comics)
    )
  );

  const handleSaveReview = async (ratingVal: number, customContent?: string, customIsSpoiler?: boolean) => {
    if (!selectedItem || !selectedItem.external_id || !isItemTracked) return;
    const textToSave = customContent !== undefined ? customContent : userComment;
    const spoilerVal = customIsSpoiler !== undefined ? customIsSpoiler : userIsSpoiler;
    setIsSavingReview(true);
    // Optimistic UI update
    setUserRating(ratingVal);
    setUserComment(textToSave);
    setUserIsSpoiler(spoilerVal);
    try {
      let resolvedItemTitle: string | null = null;
      let resolvedImageUrl: string | null = selectedItem.image_url || selectedItem.poster_path || selectedItem.parent_series?.image_url || null;
      let reviewMeta: Record<string, any> | null = null;

      if (isEpisode) {
        const info = getEpisodeHeaderInfo();
        if (info) {
          if (isComicIssue) {
            resolvedItemTitle = `${info.seriesName || selectedItem.title || ''} ${info.seasonBadge || ''}${info.episodeName ? ` - ${info.episodeName}` : ''}`.trim();
          } else {
            const sNum = info.seasonNum || 1;
            const eNum = info.episodeNum || 1;
            const sPadded = sNum < 10 ? `0${sNum}` : `${sNum}`;
            const ePadded = eNum < 10 ? `0${eNum}` : `${eNum}`;
            resolvedItemTitle = `${info.seriesName || ''} - S${sPadded}E${ePadded}${info.episodeName ? ` - ${info.episodeName}` : ''}`.trim();
          }
          reviewMeta = {
            show_name: info.seriesName || null,
            series_title: info.seriesName || null,
            series_external_id: selectedItem.parent_series?.external_id || null,
            season_number: info.seasonNum || null,
            episode_number: info.episodeNum || null,
            issue_number: info.episodeNum || null,
            episode_name: info.episodeName || null,
            is_single_episode: !isComicIssue
          };
        }
      }
      if (!resolvedItemTitle) {
        resolvedItemTitle = selectedItem.title || null;
      }

      const res = await apiClient.post(`/reviews/${selectedItem.item_type}/${selectedItem.external_id}`, {
        rating: ratingVal > 0 ? ratingVal : null,
        content: textToSave.trim() ? textToSave : null,
        media_url: null,
        media_type: null,
        is_spoiler: spoilerVal,
        item_title: resolvedItemTitle,
        image_url: resolvedImageUrl,
        metadata_json: reviewMeta ? JSON.stringify(reviewMeta) : null
      });
      if (res.data) {
        setItemReviews(prev => {
          const idx = prev.findIndex(r => r.id === res.data.id || (r.user_id === user?.id && !r.parent_id && r.rating !== null && r.rating !== undefined));
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = res.data;
            return next;
          }
          return [res.data, ...prev];
        });
      }
      onUpdate?.({ ...selectedItem, rating: ratingVal > 0 ? ratingVal : null });
    } catch(err) {
      console.error("Failed to save review", err);
      // Re-fetch to reconcile on error
      const revRes = await apiClient.get(`/reviews/${selectedItem.item_type}/${selectedItem.external_id}`);
      setItemReviews(revRes.data);
    } finally {
      setIsSavingReview(false);
    }
  };

  const handleDeleteComment = async () => {
    if (!selectedItem || !selectedItem.external_id) return;
    const myRootReview = (itemReviews || []).find((r: any) => r.user_id === user?.id && !r.parent_id && r.rating !== null && r.rating !== undefined);
    setIsSavingReview(true);
    // Optimistically reset both stars and text
    setUserRating(0);
    setUserComment('');
    setUserIsSpoiler(false);
    setCommentMedia(null);
    try {
      if (myRootReview?.id) {
        await apiClient.delete(`/reviews/${myRootReview.id}`);
        setItemReviews(prev => prev.filter(r => r.id !== myRootReview.id));
      } else {
        await apiClient.post(`/reviews/${selectedItem.item_type}/${selectedItem.external_id}`, {
          rating: null,
          content: null,
          media_url: null,
          media_type: null
        });
      }
      onUpdate?.({ ...selectedItem, rating: null });
    } catch(err) {
      console.error("Failed to delete review", err);
      const revRes = await apiClient.get(`/reviews/${selectedItem.item_type}/${selectedItem.external_id}`);
      setItemReviews(revRes.data);
    } finally {
      setIsSavingReview(false);
    }
  };

  const handlePostCommunityComment = async (submittedText?: string, submittedSpoiler?: boolean): Promise<boolean> => {
    const effectiveText = submittedText !== undefined ? submittedText : newCommentText;
    const effectiveSpoiler = submittedSpoiler !== undefined ? submittedSpoiler : newCommentIsSpoiler;
    const hasText = Boolean(effectiveText.trim());
    const hasMedia = Boolean(newCommentMedia?.url);
    if (!selectedItem || !selectedItem.external_id || (!hasText && !hasMedia) || isPostingComment) return false;
    setIsPostingComment(true);
    try {
      let resolvedItemTitle: string | null = null;
      let resolvedImageUrl: string | null = selectedItem.image_url || selectedItem.poster_path || selectedItem.parent_series?.image_url || null;
      let reviewMeta: Record<string, any> | null = null;

      if (isEpisode) {
        const info = getEpisodeHeaderInfo();
        if (info) {
          if (isComicIssue) {
            resolvedItemTitle = `${info.seriesName || selectedItem.title || ''} ${info.seasonBadge || ''}${info.episodeName ? ` - ${info.episodeName}` : ''}`.trim();
          } else {
            const sNum = info.seasonNum || 1;
            const eNum = info.episodeNum || 1;
            const sPadded = sNum < 10 ? `0${sNum}` : `${sNum}`;
            const ePadded = eNum < 10 ? `0${eNum}` : `${eNum}`;
            resolvedItemTitle = `${info.seriesName || ''} - S${sPadded}E${ePadded}${info.episodeName ? ` - ${info.episodeName}` : ''}`.trim();
          }
          reviewMeta = {
            show_name: info.seriesName || null,
            series_title: info.seriesName || null,
            series_external_id: selectedItem.parent_series?.external_id || null,
            season_number: info.seasonNum || null,
            episode_number: info.episodeNum || null,
            issue_number: info.episodeNum || null,
            episode_name: info.episodeName || null,
            is_single_episode: !isComicIssue
          };
        }
      }
      if (!resolvedItemTitle) {
        resolvedItemTitle = selectedItem.title || null;
      }

      const res = await apiClient.post(`/reviews/${selectedItem.item_type}/${selectedItem.external_id}`, {
        content: hasText ? effectiveText.trim() : null,
        media_url: newCommentMedia?.url || null,
        media_type: newCommentMedia?.type || null,
        is_comment: true,
        is_spoiler: effectiveSpoiler,
        item_title: resolvedItemTitle,
        image_url: resolvedImageUrl,
        metadata_json: reviewMeta ? JSON.stringify(reviewMeta) : null
      });
      setItemReviews(prev => {
        const exists = prev.some(r => r.id === res.data.id);
        if (exists) return prev.map(r => r.id === res.data.id ? res.data : r);
        return [...prev, res.data];
      });
      setNewCommentText('');
      setNewCommentMedia(null);
      setNewCommentIsSpoiler(false);
      return true;
    } catch (err) {
      console.error("Failed to post comment", err);
      return false;
    } finally {
      setIsPostingComment(false);
    }
  };

  const handleSaveEditCommunityComment = async (commentId: number, customText?: string) => {
    const textToSave = customText !== undefined ? customText : editingCommentText;
    const hasText = Boolean(textToSave.trim());
    const hasMedia = Boolean(editingCommentMedia?.url);
    if ((!hasText && !hasMedia) || isPostingComment) return;
    setIsPostingComment(true);
    try {
      const res = await apiClient.put(`/reviews/${commentId}`, {
        content: textToSave.trim() || null,
        media_url: editingCommentMedia?.url || null,
        media_type: editingCommentMedia?.type || null
      });
      setItemReviews(prev => prev.map(r => r.id === commentId ? res.data : r));
      setEditingCommentId(null);
      setEditingCommentText('');
      setEditingCommentMedia(null);
    } catch (err: any) {
      if (err.response?.data?.detail) {
        handleApiErrorNotice(err);
      } else {
        console.error("Failed to edit comment", err);
      }
    } finally {
      setIsPostingComment(false);
    }
  };

  const handleDeleteReviewItem = async (reviewId: number) => {
    try {
      await apiClient.delete(`/reviews/${reviewId}`);
      if (selectedItem?.item_type && selectedItem?.external_id) {
        const revRes = await apiClient.get(`/reviews/${selectedItem.item_type}/${selectedItem.external_id}`);
        setItemReviews(revRes.data);
        const myReview = revRes.data.find((r: any) => r.user_id === user?.id && !r.parent_id);
        if (myReview) {
          setUserComment(myReview.content || '');
          setUserRating(myReview.rating || 0);
          setUserIsSpoiler(Boolean(myReview.is_spoiler));
          if (myReview.media_url) {
            setCommentMedia({
              url: myReview.media_url,
              type: myReview.media_type || 'gif',
              slug: '',
              title: ''
            });
          } else {
            setCommentMedia(null);
          }
        } else {
          setUserRating(0);
          setUserComment('');
          setCommentMedia(null);
        }
      }
    } catch (err) {
      console.error("Failed to delete review", err);
    } finally {
      closeDeleteReviewConfirm(true);
    }
  };

  const [reportReviewTarget, setReportReviewTarget] = useState<{ id: number; isReview?: boolean } | null>(null);

  const handleReportReviewItem = (reviewId: number, isReview = false) => {
    if (!user) return;
    setReportReviewTarget({ id: reviewId, isReview });
  };

  const handleSubmitReviewReport = async (reason: string) => {
    if (!reportReviewTarget) return;
    await apiClient.post(`/reviews/${reportReviewTarget.id}/report`, { reason });
  };

  const handleVoteReview = async (reviewId: number) => {
    if (!user) return;
    try {
      const res = await apiClient.post(`/reviews/${reviewId}/vote`);
      const isVoted = res.data.is_voted_by_me ?? res.data.is_voted ?? false;
      setItemReviews(prev => prev.map(r => {
        if (r.id === reviewId) {
          return {
            ...r,
            vote_count: typeof res.data.vote_count === 'number' ? res.data.vote_count : (isVoted ? (r.vote_count || 0) + 1 : Math.max(0, (r.vote_count || 0) - 1)),
            is_voted_by_me: isVoted
          };
        }
        return r;
      }));
    } catch (err) {
      console.error("Failed to vote review", err);
    }
  };

  const handleOpenReply = (rootReviewId: number, targetReviewId: number, targetUsername: string) => {
    if (replyTarget && replyTarget.targetReviewId === targetReviewId) {
      setReplyTarget(null);
      setNewCommentText('');
      setNewCommentMedia(null);
      setNewCommentIsSpoiler(false);
    } else {
      setReplyTarget({
        rootReviewId,
        replyToUser: targetUsername,
        targetReviewId
      });
      setNewCommentText((prev) => (prev.trim() ? prev : `@${targetUsername} `));
      setCollapsedReplies(prev => ({ ...prev, [rootReviewId]: false }));
      window.requestAnimationFrame(() => workCommentInputRef.current?.focus());
    }
  };

  const handlePostReply = async (customText: string, rootParentId: number, isSpoilerReply: boolean = false) => {
    const hasText = Boolean(customText.trim());
    const hasMedia = Boolean(newCommentMedia?.url);
    if (!selectedItem || (!hasText && !hasMedia) || isSubmittingReply) return;
    setIsSubmittingReply(true);
    try {
      const resolvedTitle = selectedItem.title || null;
      const resolvedImage = selectedItem.image_url || selectedItem.poster_path || selectedItem.parent_series?.image_url || null;

      const res = await apiClient.post(`/reviews/${selectedItem.item_type}/${selectedItem.external_id}`, {
        content: customText.trim() || null,
        media_url: newCommentMedia?.url || null,
        media_type: newCommentMedia?.type || null,
        parent_id: rootParentId,
        is_spoiler: isSpoilerReply,
        item_title: resolvedTitle,
        image_url: resolvedImage
      });
      setItemReviews(prev => [...prev, res.data]);
      setNewCommentText('');
      setNewCommentMedia(null);
      setNewCommentIsSpoiler(false);
      setReplyTarget(null);
      setCollapsedReplies(prev => ({ ...prev, [rootParentId]: false }));
      setVisibleRepliesCount(prev => ({ ...prev, [rootParentId]: Math.max(prev[rootParentId] || REPLIES_PAGE_SIZE, 9999) }));
    } catch (err) {
      console.error("Failed to post reply", err);
    } finally {
      setIsSubmittingReply(false);
    }
  };

  const handleSaveEditReply = async (replyId: number, customText?: string) => {
    const textToSave = customText !== undefined ? customText : editingReplyText;
    const hasText = Boolean(textToSave.trim());
    const hasMedia = Boolean(editingReplyMedia?.url);
    if ((!hasText && !hasMedia) || isSubmittingReply) return;
    setIsSubmittingReply(true);
    try {
      const res = await apiClient.put(`/reviews/${replyId}`, {
        content: textToSave.trim() || null,
        media_url: editingReplyMedia?.url || null,
        media_type: editingReplyMedia?.type || null
      });
      setItemReviews(prev => prev.map(r => r.id === replyId ? res.data : r));
      setEditingReplyId(null);
      setEditingReplyText('');
      setEditingReplyMedia(null);
    } catch (err: any) {
      if (err.response?.data?.detail) {
        handleApiErrorNotice(err);
      } else {
        console.error("Failed to edit reply", err);
      }
    } finally {
      setIsSubmittingReply(false);
    }
  };

  const toggleCollapseReplies = (reviewId: number) => {
    setCollapsedReplies(prev => {
      const currentlyCollapsed = prev[reviewId] !== false;
      if (!currentlyCollapsed) {
        setVisibleRepliesCount(v => ({ ...v, [reviewId]: REPLIES_PAGE_SIZE }));
      }
      return {
        ...prev,
        [reviewId]: !currentlyCollapsed
      };
    });
  };

  const isWithinEditWindow = (createdDateStr: string) => {
    if (!createdDateStr) return false;
    try {
      const d = new Date(createdDateStr.endsWith('Z') ? createdDateStr : `${createdDateStr}Z`);
      const now = new Date();
      return (now.getTime() - d.getTime()) <= 30 * 60 * 1000;
    } catch {
      return false;
    }
  };

  const formatReviewDate = (dateStr: string) => {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr.endsWith('Z') ? dateStr : `${dateStr}Z`);
      return d.toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
    } catch {
      return dateStr;
    }
  };

  const renderReviewContent = (content: string) => {
    return renderFormattedContentWithMentions(content);
  };


  
  const ensureTrackedPromiseRef = React.useRef<Promise<any | null> | null>(null);

  const ensureTracked = async (status: string, isHundredPercent: boolean = false) => {
    if (selectedItem.id && selectedItem.custom_badge !== 'from_guide') return selectedItem;
    if (ensureTrackedPromiseRef.current) {
      return await ensureTrackedPromiseRef.current;
    }
    
    ensureTrackedPromiseRef.current = (async () => {
      try {
        const res = await apiClient.post('/library/', {
          external_id: selectedItem.external_id,
          title: selectedItem.title,
          image_url: selectedItem.image_url,
          description: selectedItem.description,
          item_type: selectedItem.item_type,
          release_date: selectedItem.release_date,
          custom_badge: selectedItem.badge || (selectedItem.custom_badge === 'from_guide' ? null : selectedItem.custom_badge) || null,
          total_pages: totalPagesVal !== '' ? totalPagesVal : (selectedItem.total_pages || selectedItem.page_count || null),
          pages_read: (status === 'read' && totalPagesVal !== '') ? totalPagesVal : (pagesReadVal !== '' ? pagesReadVal : 0),
          status: status,
          is_hundred_percent: isHundredPercent
        });
        
        const newItem = res.data;
        if (newItem && !newItem.tracking_list_id && ['series', 'anime', 'comic'].includes(selectedItem.item_type || newItem.item_type)) {
          try {
            const trackRes = await apiClient.post(`/library/${newItem.id}/ensure-tracking`);
            if (trackRes.data?.tracking_list_id) {
              newItem.tracking_list_id = trackRes.data.tracking_list_id;
            }
          } catch (tErr) {
            console.error("Failed to ensure tracking list after creation", tErr);
          }
        }

        setSelectedItem((prev: any) => ({
          ...prev,
          ...newItem
        }));

        // Optimistically update sessionStorage so Home and Profile have the new item in 0ms
        try {
          const cachedLibStr = sessionStorage.getItem('pathd_lib_cache');
          let cachedLib: any[] = cachedLibStr ? JSON.parse(cachedLibStr) : [];
          const existsIdx = cachedLib.findIndex((it: any) => it.id === newItem.id || (it.external_id === newItem.external_id && it.item_type === newItem.item_type));
          if (existsIdx >= 0) {
            cachedLib[existsIdx] = { ...cachedLib[existsIdx], ...newItem };
          } else {
            cachedLib = [newItem, ...cachedLib];
          }
          sessionStorage.setItem('pathd_lib_cache', JSON.stringify(cachedLib));
        } catch (e) {}

        updateCachedShelfItem(newItem);

        syncUpcomingCacheForWork(newItem);
        window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: newItem } }));
        window.dispatchEvent(new CustomEvent('progress-updated', { detail: { item: newItem } }));
        window.dispatchEvent(new CustomEvent('activity-created', { detail: { item: newItem } }));
        onUpdate && onUpdate(newItem);
        return newItem;
      } catch (e) {
        console.error("Failed to add to library", e);
        return null;
      } finally {
        ensureTrackedPromiseRef.current = null;
      }
    })();

    return await ensureTrackedPromiseRef.current;
  };

  const syncUpcomingCacheForWork = (work: any, trackedListItems?: any[]) => {
    try {
      const targetWork = (work?.item_type === 'episode' && work?.parent_series) ? work.parent_series : (work || selectedItem);
      if (!targetWork || !targetWork.external_id) return;
      const cleanId = String(targetWork.external_id).replace(/^tvm[-_]/, '').replace(/^cv[-_]vol[-_]/, '');
      const allEps = 
        getCachedSeries(`${targetWork.external_id}_all_episodes_v2`) ||
        getCachedSeries(`${cleanId}_all_episodes_v2`) ||
        getCachedSeries(`${targetWork.external_id}_all_episodes`) ||
        getCachedSeries(`${cleanId}_all_episodes`) ||
        [];
      
      if (!Array.isArray(allEps) || allEps.length === 0) return;

      const nowMs = Date.now();
      const currentTracked = trackedListItems || episodes || [];

      const getEpTracked = (ep: any) => {
        const epIdStr = String(ep.id || ep.external_id || '');
        return currentTracked.find((t: any) => {
          if (t.id != null && (t.id === ep.id || String(t.id) === epIdStr)) return true;
          const extClean = String(t.external_id || '').replace('tvm-ep-', '').replace('cv_issue_', '');
          if (extClean && extClean === epIdStr) return true;
          if (t.season_number != null && t.episode_number != null) {
            return t.season_number === ep.season_number && t.episode_number === ep.episode_number;
          }
          return false;
        });
      };

      const futureEps: any[] = [];
      allEps.forEach((ep: any) => {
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
          const t = getEpTracked(ep);
          const isWatched = t && t.is_completed;
          if (!isWatched) {
            futureEps.push({
              id: `ep-${ep.id || ep.external_id}-${ep.season_number}-${ep.episode_number}`,
              title: targetWork.title,
              coverUrl: ep.image_url || ep.still_path || ep.image?.medium || ep.image?.original || targetWork.image_url,
              themeColor: `var(--color-${targetWork.item_type || 'series'})`,
              themeTextColor: `var(--color-text-${targetWork.item_type || 'series'})`,
              season_number: ep.season_number,
              episode_number: ep.episode_number,
              airdate: ep.airdate || ep.air_date,
              airstamp: ep.airstamp,
              timestamp: epTimestamp,
              name: ep.name,
              item_type: targetWork.item_type || 'series',
              parent_series: targetWork,
              rawEpisode: ep
            });
          }
        }
      });

      let existingUpcoming: any[] = [];
      try {
        const cachedRaw = localStorage.getItem('pathd_upcoming_episodes_cache') || sessionStorage.getItem('pathd_upcoming_episodes_cache');
        if (cachedRaw) existingUpcoming = JSON.parse(cachedRaw);
      } catch (_) {}

      const workIdStr = String(targetWork.external_id);
      const workTitleStr = (targetWork.title || '').toLowerCase().trim();
      const filtered = existingUpcoming.filter((u: any) => {
        const uParentExt = u.parent_series?.external_id ? String(u.parent_series.external_id) : '';
        const uTitle = (u.title || '').toLowerCase().trim();
        return uParentExt !== workIdStr && uTitle !== workTitleStr;
      });

      const isTracked = !targetWork.status || ['watching', 'reading', 'plan_to_watch', 'plan_to_read'].includes(targetWork.status);
      const updatedUpcoming = isTracked ? [...filtered, ...futureEps] : filtered;

      updatedUpcoming.sort((a: any, b: any) => (a.timestamp || 0) - (b.timestamp || 0));

      try {
        localStorage.setItem('pathd_upcoming_episodes_cache', JSON.stringify(updatedUpcoming));
        sessionStorage.setItem('pathd_upcoming_episodes_cache', JSON.stringify(updatedUpcoming));
      } catch (_) {}

      window.dispatchEvent(new CustomEvent('upcoming-updated', { detail: { upcoming: updatedUpcoming } }));
    } catch (err) {
      console.warn("Failed to sync upcoming cache for work", err);
    }
  };

  const autoSyncedEndedKeyRef = useRef<string | null>(null);

  const checkCompletionStatus = async (effectiveListId: number, currentEpisodes: any[]) => {
    const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_');
    const cleanVolId = String(selectedItem?.external_id || '').replace('cv_vol_', '').replace('cv_issue_', '').replace('cv_', '');
    const seriesCacheKey = `series_${selectedItem?.external_id}`;
    const cachedSeriesData = selectedItem?.external_id ? (getCachedSeries(seriesCacheKey) || getCachedSeries(`${selectedItem?.external_id}_metadata`)) : null;
    const volMeta = isComic ? (getCachedSeries(`comic_vol_${selectedItem?.external_id}`) || getCachedSeries(`${selectedItem?.external_id}_metadata`) || getCachedSeries(`cv_vol_${cleanVolId}_metadata`)) : null;
    const cachedAll = isComic 
      ? (getCachedSeries(`${cleanVolId}_all_episodes`) || getCachedSeries(`cv_vol_${cleanVolId}_all_episodes`) || getCachedSeries(`${selectedItem?.external_id}_all_episodes`)) 
      : getCachedSeries(`${selectedItem?.external_id}_all_episodes`);

    const canonicalSeasons = (seasons || []).filter((s: any) => s.season_number > 0 && !s.is_extras);
    let totalEpisodes = canonicalSeasons.reduce((acc: number, s: any) => acc + (s.episode_count || 0), 0);

    // For TV series/anime, find all significant specials
    let significantSpecials: any[] = [];
    if (!isComic && Array.isArray(cachedAll) && cachedAll.length > 0) {
      significantSpecials = cachedAll.filter((e: any) => (e.is_significant_special || e.ep_type === 'significant_special') && !e.is_extra);
      totalEpisodes += significantSpecials.length;
    }

    if (isComic) {
      const comicIssueCount =
        volMeta?.count_of_issues ||
        selectedItem?.count_of_issues ||
        volMeta?.total_issues ||
        selectedItem?.total_issues ||
        (Array.isArray(cachedAll) && cachedAll.length > 0 ? cachedAll.length : 0) ||
        (seasonEpisodes && seasonEpisodes[1] && seasonEpisodes[1].length > 0 ? seasonEpisodes[1].length : 0) ||
        (totalEpisodes > 1 ? totalEpisodes : 0);
      if (comicIssueCount > 0) {
        totalEpisodes = comicIssueCount;
      }
    }

    let completedEpisodes = 0;
    if (isComic && Array.isArray(cachedAll) && cachedAll.length > 0) {
      completedEpisodes = cachedAll.filter((ep: any) => {
        const cleanEpId = String(ep.id || ep.external_id || '').replace('cv_issue_', '').replace('cv_', '');
        const idKey = `cv_issue_${cleanEpId}`;
        const inList = currentEpisodes.find((it: any) => {
          const cleanItId = String(it.external_id || '').replace('cv_issue_', '').replace('cv_', '');
          return cleanItId === cleanEpId || it.external_id === idKey || it.external_id === ep.external_id;
        });
        if (inList) return !!inList.is_completed;
        return !!globalProgress[idKey] || !!globalProgress[cleanEpId];
      }).length;
    } else {
      // Completed regular episodes (season > 0, not extra)
      const completedRegular = currentEpisodes.filter((ep: any) => ep.is_completed && ep.season_number !== 0 && !ep.is_extra && ep.ep_type !== 'insignificant_special').length;
      
      // Completed significant specials
      let completedSpecials = 0;
      if (significantSpecials.length > 0) {
        completedSpecials = significantSpecials.filter((sp: any) => {
          const extId = typeof sp.id === 'string' && sp.id.startsWith('tvm-ep-') ? sp.id : `tvm-ep-${sp.id}`;
          if (globalProgress[extId] !== undefined) return !!globalProgress[extId];
          const found = currentEpisodes.find((x: any) => x.external_id === extId || x.id === sp.id);
          return found ? !!found.is_completed : false;
        }).length;
      }

      completedEpisodes = completedRegular + completedSpecials;
    }

    // Check if the series / comic volume is ended/finished forever
    const currentYear = new Date().getFullYear();
    const startYr = parseInt(selectedItem?.start_year || volMeta?.start_year || selectedItem?.release_date || '0');
    const showStatusStr = (cachedSeriesData?.status || selectedItem?.series_status || '').toLowerCase();
    const isEnded = isComic
      ? (selectedItem?.is_ended === true || volMeta?.is_ended === true || volMeta?.status === 'Ended' || selectedItem?.status === 'Ended' || (startYr > 0 && startYr < currentYear - 1))
      : (showStatusStr === 'ended' || showStatusStr === 'canceled' || showStatusStr === 'cancelled' || selectedItem?.is_ended === true);

    // Truly finished ONLY if series is ended AND all total episodes (regular + relevant specials) are completed (must have totalEpisodes > 0)
    const knownVolIssues = isComic ? (volMeta?.count_of_issues || selectedItem?.count_of_issues || volMeta?.total_issues || selectedItem?.total_issues) : null;
    const isTrulyCompleted = (canonicalSeasons.length > 0 || isComic) && isEnded && totalEpisodes > 0 && completedEpisodes >= totalEpisodes && (!knownVolIssues || completedEpisodes >= knownVolIssues);

    if (isTrulyCompleted) {
      const completedStatus = isComic ? 'read' : 'completed';
      if (selectedItem.status !== completedStatus) {
        try {
          let targetId = selectedItem.item_type === 'episode' ? (selectedItem.parent_series?.id || null) : selectedItem.id;
          const targetExtId = selectedItem.parent_series?.external_id || (selectedItem.item_type !== 'episode' ? selectedItem.external_id : null);
          if (!targetId) {
            const libRes = await apiClient.get('/library/');
            const match = (libRes.data || []).find((x: any) => (targetExtId && x.external_id === targetExtId) || (effectiveListId && x.tracking_list_id === effectiveListId));
            if (match) {
              targetId = match.id;
            }
          }
          if (targetId) {
            await apiClient.put(`/library/${targetId}`, { status: completedStatus });
            if (selectedItem.item_type !== 'episode') {
              setSelectedItem((prev: any) => ({ ...prev, status: completedStatus, id: targetId }));
              try {
                const cachedLibStr = sessionStorage.getItem('pathd_lib_cache');
                if (cachedLibStr) {
                  let cachedLib: any[] = JSON.parse(cachedLibStr);
                  cachedLib = cachedLib.map((it: any) => (it.id === targetId || it.external_id === selectedItem.external_id) ? { ...it, status: completedStatus } : it);
                  sessionStorage.setItem('pathd_lib_cache', JSON.stringify(cachedLib));
                }
              } catch (e) {}
              const updatedDetail = { id: targetId, external_id: selectedItem.external_id, item_type: selectedItem.item_type, status: completedStatus };
              syncUpcomingCacheForWork(updatedDetail, currentEpisodes);
              window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedDetail } }));
              window.dispatchEvent(new CustomEvent('progress-updated', { detail: { item: updatedDetail } }));
              window.dispatchEvent(new CustomEvent('activity-created', { detail: { item: updatedDetail } }));
            }
          }
        } catch (e) {
          console.error("Failed to auto-complete", e);
        }
      }
    } else {
      // If the series is NOT truly ended/completed (e.g. ongoing series caught up "Al día", or partially watched)
      // When an episode is toggled:
      // If completedEpisodes > 0: status is 'watching' (or 'reading').
      // If completedEpisodes === 0: status is 'plan_to_watch' (or 'plan_to_read').
      const fallbackStatus = completedEpisodes > 0 ? (isComic ? 'reading' : 'watching') : (isComic ? 'plan_to_read' : 'plan_to_watch');
      const needsUpdate = selectedItem.item_type === 'episode' || 
                          selectedItem.status === 'completed' || 
                          selectedItem.status === 'read' || 
                          (completedEpisodes > 0 && (selectedItem.status === 'dropped' || selectedItem.status === 'plan_to_watch' || selectedItem.status === 'plan_to_read'));

      if (needsUpdate && selectedItem.status !== fallbackStatus) {
        try {
          let targetId = selectedItem.item_type === 'episode' ? (selectedItem.parent_series?.id || null) : selectedItem.id;
          const targetExtId = selectedItem.parent_series?.external_id || (selectedItem.item_type !== 'episode' ? selectedItem.external_id : null);
          if (!targetId) {
            const libRes = await apiClient.get('/library/');
            const match = (libRes.data || []).find((x: any) => (targetExtId && x.external_id === targetExtId) || (effectiveListId && x.tracking_list_id === effectiveListId));
            if (match) {
              targetId = match.id;
            }
          }
          if (targetId) {
            await apiClient.put(`/library/${targetId}`, { status: fallbackStatus });
            if (selectedItem.item_type !== 'episode') {
              setSelectedItem((prev: any) => ({
                ...prev,
                status: fallbackStatus,
                id: targetId,
                last_seen_episode: completedEpisodes > 0 ? prev?.last_seen_episode : null
              }));
              try {
                const cachedLibStr = sessionStorage.getItem('pathd_lib_cache');
                if (cachedLibStr) {
                  let cachedLib: any[] = JSON.parse(cachedLibStr);
                  cachedLib = cachedLib.map((it: any) => (it.id === targetId || it.external_id === selectedItem.external_id) ? { ...it, status: fallbackStatus, completed_at: null } : it);
                  sessionStorage.setItem('pathd_lib_cache', JSON.stringify(cachedLib));
                }
              } catch (e) {}
              const updatedDetail = { id: targetId, external_id: selectedItem.external_id, item_type: selectedItem.item_type, status: fallbackStatus, completed_at: null };
              updateCachedShelfItem(updatedDetail);
              syncUpcomingCacheForWork(updatedDetail, currentEpisodes);
              window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedDetail } }));
              window.dispatchEvent(new CustomEvent('progress-updated', { detail: { item: updatedDetail } }));
              window.dispatchEvent(new CustomEvent('activity-created', { detail: { item: updatedDetail } }));
            }
          } else if (selectedItem.item_type !== 'episode') {
            setSelectedItem((prev: any) => ({
              ...prev,
              status: fallbackStatus,
              last_seen_episode: completedEpisodes > 0 ? prev?.last_seen_episode : null
            }));
            try {
              const cachedLibStr = sessionStorage.getItem('pathd_lib_cache');
              if (cachedLibStr) {
                let cachedLib: any[] = JSON.parse(cachedLibStr);
                cachedLib = cachedLib.map((it: any) => (it.external_id === selectedItem.external_id) ? { ...it, status: fallbackStatus, completed_at: null } : it);
                sessionStorage.setItem('pathd_lib_cache', JSON.stringify(cachedLib));
              }
            } catch (e) {}
            if (selectedItem.external_id) {
              updateCachedShelfItem({ id: selectedItem.id, external_id: selectedItem.external_id, item_type: selectedItem.item_type, status: fallbackStatus, completed_at: null });
            }
            window.dispatchEvent(new Event('library-updated'));
          }
        } catch (e) {
          console.error("Failed to revert completion status", e);
        }
      }
    }
  };

  // Auto-heal: if an ended series/anime is still marked 'watching' in DB (e.g. final episode was marked from Home/Guide)
  // and all canonical episodes are already completed, promote it to 'completed' automatically once loaded.
  useEffect(() => {
    if (!selectedItem || !user) return;
    if (selectedItem.item_type !== 'series' && selectedItem.item_type !== 'anime') return;
    if (selectedItem.status !== 'watching') return;
    if (!seasons || seasons.length === 0 || !episodes || episodes.length === 0) return;

    const extId = selectedItem.external_id;
    if (!extId) return;
    const syncKey = `${extId}:${episodes.length}`;
    if (autoSyncedEndedKeyRef.current === syncKey) return;

    const cachedSeriesData = getCachedSeries(`series_${extId}`) || getCachedSeries(`${extId}_metadata`);
    const showStatusStr = String(cachedSeriesData?.status || selectedItem?.series_status || '').toLowerCase();
    const isEnded = showStatusStr === 'ended' || showStatusStr === 'canceled' || showStatusStr === 'cancelled' || showStatusStr === 'finished' || selectedItem?.is_ended === true || cachedSeriesData?.is_ended === true;
    if (!isEnded) return;

    const canonicalSeasons = seasons.filter((s: any) => s.season_number > 0 && !s.is_extras);
    const totalRegular = canonicalSeasons.reduce((acc: number, s: any) => acc + (s.episode_count || 0), 0);
    const completedRegular = episodes.filter((ep: any) => ep.is_completed && ep.season_number !== 0 && !ep.is_extra && ep.ep_type !== 'insignificant_special').length;

    if (totalRegular > 0 && completedRegular >= totalRegular) {
      autoSyncedEndedKeyRef.current = syncKey;
      checkCompletionStatus(selectedItem.tracking_list_id || 0, episodes);
    }
  }, [selectedItem?.external_id, selectedItem?.status, selectedItem?.series_status, selectedItem?.tracking_list_id, seasons, episodes, user]);

  const handleBackToParent = async () => {
    if (onBack) {
      onBack();
      return;
    }
    if (historyStack.length > 0) {
      handleGoBackHistory();
      return;
    }
    let parentTarget = selectedItem?.parent_series;
    if (!parentTarget && selectedItem?.series_external_id) {
      parentTarget = {
        external_id: selectedItem.series_external_id,
        title: epHeaderInfo?.seriesName || selectedItem.series_title || selectedItem.title,
        image_url: selectedItem.series_image_url || selectedItem.image_url,
        item_type: selectedItem.series_item_type || (selectedItem.item_type === 'anime' ? 'anime' : 'series'),
      };
    }
    if (!parentTarget && selectedItem?.external_id) {
      try {
        if (isComicIssue) {
          const res = await apiClient.get(`/search/comic/issue/${selectedItem.external_id}`);
          if (res.data?.parent_series) {
            parentTarget = res.data.parent_series;
          }
        } else {
          const epNumId = String(selectedItem.external_id).replace(/^tvm-ep-/i, '');
          if (/^\d+$/.test(epNumId)) {
            const epRes = await fetch(`https://api.tvmaze.com/episodes/${epNumId}?embed=show`);
            if (epRes.ok) {
              const epData = await epRes.json();
              const show = epData?._embedded?.show;
              const showId = show?.id || (epData?._links?.show?.href ? epData._links.show.href.split('/').pop() : null);
              if (showId) {
                parentTarget = {
                  external_id: `tvm_${showId}`,
                  title: show?.name || epHeaderInfo?.seriesName || selectedItem.title,
                  image_url: show?.image?.original || show?.image?.medium || undefined,
                  item_type: selectedItem.item_type === 'anime' ? 'anime' : 'series',
                };
              }
            }
          }
        }
      } catch (e) {
        console.error("Failed to resolve parent work", e);
      }
    }
    if (parentTarget) {
      const nextParent = { ...parentTarget, _hideBackButton: true };
      if (onOpenItem) {
        onOpenItem(nextParent);
      } else {
        setSelectedItem(nextParent);
      }
      return;
    }
    onClose();
  };

  const handleGoBackHistory = () => {
    if (historyStack.length === 0) {
      onClose();
      return;
    }
    const prevItem = historyStack[historyStack.length - 1];
    setHistoryStack(prev => prev.slice(0, prev.length - 1));
    if (onOpenItem) {
      onOpenItem(prevItem);
    } else {
      setSelectedItem(prevItem);
    }
  };

  const handleUnmarkComicIssue = async () => {
    if (!comicIssuePrompt) return;
    const { cleanId, extId, effectiveListId, issueNum } = comicIssuePrompt;
    setComicIssuePrompt(null);

    let stillCompleted = false;
    let newCompletedAt: string | null = null;

    if (effectiveListId) {
      try {
        const res = await apiClient.post(`/lists/${effectiveListId}/toggle-series-episode?action=remove`, {
          episode_id: extId,
          title: selectedItem?.title || `Issue #${issueNum}`,
          image_url: selectedItem?.image_url,
          overview: selectedItem?.overview || selectedItem?.custom_notes || '',
          season_number: 1,
          episode_number: issueNum
        });
        stillCompleted = Boolean(res.data?.is_completed);
        newCompletedAt = res.data?.completed_at || null;
      } catch (e) {
        console.error("Failed to unmark issue from tracking list", e);
      }
    } else if (extId) {
      try {
        const res = await apiClient.post('/lists/progress/unmark', { external_id: extId });
        stillCompleted = Boolean(res.data?.is_completed);
        newCompletedAt = res.data?.completed_at || null;
      } catch (e) {
        console.error("Failed to unmark issue progress", e);
      }
    }

    const totalP = totalPagesVal !== '' ? totalPagesVal : (selectedItem?.total_pages || selectedItem?.page_count || 0);

    if (stillCompleted) {
      const readState = {
        status: 'read',
        pages_read: totalP,
        total_pages: totalP || null
      };
      setCachedSeries(`issue_state_${extId}`, readState);
      setCachedSeries(`issue_state_metron_issue_${cleanId}`, readState);
      setCachedSeries(`issue_state_cv_issue_${cleanId}`, readState);
      setCachedSeries(`issue_state_${cleanId}`, readState);
      setCachedSeries(`issue_state_cv_issue_metron_issue_${cleanId}`, readState);
      setGlobalProgress(prev => ({ ...prev, [extId]: true }));
      setSelectedItem((prev: any) => prev ? {
        ...prev,
        status: 'read',
        is_completed: true,
        completed_at: newCompletedAt || prev.completed_at,
        pages_read: totalP
      } : null);
      setPagesReadVal(totalP);
    } else {
      const emptyState = {
        status: '',
        pages_read: 0,
        total_pages: totalP || null
      };
      setCachedSeries(`issue_state_${extId}`, emptyState);
      setCachedSeries(`issue_state_metron_issue_${cleanId}`, emptyState);
      setCachedSeries(`issue_state_cv_issue_${cleanId}`, emptyState);
      setCachedSeries(`issue_state_${cleanId}`, emptyState);
      setCachedSeries(`issue_state_cv_issue_metron_issue_${cleanId}`, emptyState);
      setGlobalProgress(prev => ({ ...prev, [extId]: false }));
      setSelectedItem((prev: any) => prev ? {
        ...prev,
        status: '',
        is_completed: false,
        completed_at: null,
        pages_read: 0
      } : null);
      setPagesReadVal(0);
    }

    // Refresh consumption history
    const targetHistoryKey = extId || cleanId || selectedItem?.external_id || selectedItem?.id;
    if (targetHistoryKey && user) {
      try {
        const hRes = await apiClient.get(`/library/${targetHistoryKey}/consumption-history?item_type=episode`);
        if (hRes.data) {
          setConsumptionHistory(hRes.data.history || []);
          setConsumptionEntries(hRes.data.entries || []);
        }
      } catch (e) {
        console.error("Failed to refresh consumption history", e);
      }
    } else {
      setConsumptionHistory([]);
      setConsumptionEntries([]);
    }

    window.dispatchEvent(new Event('library-updated'));
    onUpdate && onUpdate();
  };

  const handleComicIssueReadToReading = async (keepHistory: boolean) => {
    if (!comicIssuePrompt) return;
    const { cleanId, extId, effectiveListId, issueNum } = comicIssuePrompt;
    setComicIssuePrompt(null);

    if (!keepHistory && effectiveListId) {
      try {
        await apiClient.post(`/lists/${effectiveListId}/toggle-series-episode?action=remove`, {
          episode_id: extId,
          title: selectedItem?.title || `Issue #${issueNum}`,
          image_url: selectedItem?.image_url,
          overview: selectedItem?.overview || selectedItem?.custom_notes || '',
          season_number: 1,
          episode_number: issueNum
        });
      } catch (e) {
        console.error("Failed to remove previous completion", e);
      }
    }

    setGlobalProgress(prev => ({ ...prev, [extId]: false }));

    const stateToSave = {
      status: 'reading',
      pages_read: 0,
      total_pages: totalPagesVal !== '' ? totalPagesVal : (selectedItem?.total_pages || selectedItem?.page_count || null)
    };
    setCachedSeries(`issue_state_${extId}`, stateToSave);
    setCachedSeries(`issue_state_metron_issue_${cleanId}`, stateToSave);
    setCachedSeries(`issue_state_cv_issue_${cleanId}`, stateToSave);
    setCachedSeries(`issue_state_${cleanId}`, stateToSave);
    setCachedSeries(`issue_state_cv_issue_metron_issue_${cleanId}`, stateToSave);

    setSelectedItem((prev: any) => prev ? {
      ...prev,
      status: 'reading',
      is_completed: false,
      completed_at: null,
      pages_read: 0
    } : null);
    setPagesReadVal(0);

    // Refresh consumption history
    const targetHistoryKey = extId || cleanId || selectedItem?.external_id || selectedItem?.id;
    if (targetHistoryKey && user) {
      try {
        const hRes = await apiClient.get(`/library/${targetHistoryKey}/consumption-history?item_type=episode`);
        if (hRes.data) {
          setConsumptionHistory(hRes.data.history || []);
          setConsumptionEntries(hRes.data.entries || []);
        }
      } catch (e) {
        console.error("Failed to refresh consumption history", e);
      }
    }

    window.dispatchEvent(new Event('library-updated'));
    onUpdate && onUpdate();
  };

  const handleToggleComicIssueStatus = async (newStatus: 'read' | 'reading' | 'dropped', bypassPrompt = false) => {
    if (!selectedItem) return;

    const rawExtId = String(selectedItem.external_id || selectedItem.id || '');
    const cleanId = rawExtId
      .replace('cv_issue_metron_issue_', '')
      .replace('cv_issue_cv_issue_', '')
      .replace('metron_issue_', '')
      .replace('metron_', '')
      .replace('cv_issue_', '')
      .replace('cv_', '');
    const extId = rawExtId.startsWith('cv_') || rawExtId.startsWith('metron_') ? rawExtId : `metron_issue_${cleanId}`;
    const issueNum = selectedItem.episode_number ?? selectedItem.issue_number ?? (cleanId.match(/\d+$/)?.[0] ? parseInt(cleanId.match(/\d+$/)![0]) : 1);
    const effectiveListId = selectedItem.tracking_list_id || selectedItem.parent_series?.tracking_list_id;

    if (!bypassPrompt) {
      // 1. If currently 'reading' and clicks 'reading' -> confirm unmark
      if (newStatus === 'reading' && selectedItem.status === 'reading' && !isEpisodeCompleted) {
        setComicIssuePrompt({ type: 'unmark_reading', cleanId, extId, issueNum, effectiveListId });
        return;
      }
      // 2. If currently 'dropped' and clicks 'dropped' -> confirm unmark
      if (newStatus === 'dropped' && selectedItem.status === 'dropped' && !isEpisodeCompleted) {
        setComicIssuePrompt({ type: 'unmark_dropped', cleanId, extId, issueNum, effectiveListId });
        return;
      }
      // 3. If currently 'read' and clicks 'read' -> options (re-read or unmark)
      if (newStatus === 'read' && (selectedItem.status === 'read' || isEpisodeCompleted)) {
        setComicIssuePrompt({ type: 'read_options', cleanId, extId, issueNum, effectiveListId });
        return;
      }
      // 4. If currently 'read' and clicks 'reading' -> options (new reading or replace/edit)
      if (newStatus === 'reading' && (selectedItem.status === 'read' || isEpisodeCompleted)) {
        setComicIssuePrompt({ type: 'read_to_reading', cleanId, extId, issueNum, effectiveListId });
        return;
      }
    }

    // 0. Optimistic instant visual feedback for button state
    setSelectedItem((prev: any) => prev ? {
      ...prev,
      status: newStatus,
      is_completed: newStatus === 'read'
    } : null);

    // 1. Resolve parent volume
    let parentVol = selectedItem.parent_series;
    if (!parentVol && selectedItem.external_id) {
      try {
        const issueRes = await apiClient.get(`/search/comic/issue/${selectedItem.external_id}`);
        if (issueRes.data?.parent_series) {
          parentVol = issueRes.data.parent_series;
          setSelectedItem((prev: any) => ({ ...prev, parent_series: parentVol }));
        }
      } catch (e) {
        console.error("Failed to fetch comic issue parent volume", e);
      }
    }

    // 2. Add or update parent volume in user's library
    let parentLibItem: any = null;
    if (parentVol && parentVol.external_id) {
      try {
        const volumeTargetStatus = newStatus === 'dropped' ? 'dropped' : 'reading';
        
        const volPostRes = await apiClient.post('/library/', {
          external_id: parentVol.external_id,
          title: parentVol.title,
          image_url: parentVol.image_url,
          description: parentVol.description || '',
          item_type: 'comic',
          release_date: parentVol.release_date || null,
          status: volumeTargetStatus
        });
        parentLibItem = volPostRes.data;

        if (parentLibItem && parentLibItem.id) {
          if (newStatus === 'dropped' && parentLibItem.status !== 'dropped') {
            await apiClient.put(`/library/${parentLibItem.id}`, { status: 'dropped' });
            parentLibItem.status = 'dropped';
          } else if ((newStatus === 'reading' || newStatus === 'read') && (parentLibItem.status === 'plan_to_read' || parentLibItem.status === 'dropped' || parentLibItem.status === 'untracked')) {
            await apiClient.put(`/library/${parentLibItem.id}`, { status: 'reading' });
            parentLibItem.status = 'reading';
          }
        }

        if (parentLibItem && !parentLibItem.tracking_list_id) {
          try {
            const trackRes = await apiClient.post(`/library/${parentLibItem.id}/ensure-tracking`);
            if (trackRes.data?.tracking_list_id) {
              parentLibItem.tracking_list_id = trackRes.data.tracking_list_id;
            }
          } catch (tErr) {
            console.error("Failed to ensure tracking list for volume", tErr);
          }
        }
      } catch (vErr) {
        console.error("Failed to add/update parent volume in library", vErr);
      }
    }

    // 3. Update Issue in Tracking List
    const targetListId = effectiveListId || parentLibItem?.tracking_list_id;

    if (targetListId) {
      try {
        if (newStatus === 'read') {
          await apiClient.post(`/lists/${targetListId}/toggle-series-episode?action=mark_again`, {
            episode_id: extId,
            title: selectedItem.title || `Issue #${issueNum}`,
            image_url: selectedItem.image_url,
            overview: selectedItem.overview || selectedItem.custom_notes || '',
            season_number: 1,
            episode_number: issueNum
          });
          setGlobalProgress(prev => ({ ...prev, [extId]: true }));
        } else if (newStatus === 'reading' || newStatus === 'dropped') {
          const isComplete = Boolean(selectedItem.completed_at || selectedItem.is_completed || globalProgress[extId]);
          if (isComplete) {
            await apiClient.post(`/lists/${targetListId}/toggle-series-episode?action=remove`, {
              episode_id: extId,
              title: selectedItem.title || `Issue #${issueNum}`,
              image_url: selectedItem.image_url,
              overview: selectedItem.overview || selectedItem.custom_notes || '',
              season_number: 1,
              episode_number: issueNum
            });
          }
          setGlobalProgress(prev => ({ ...prev, [extId]: false }));
        }
      } catch (tErr) {
        console.error("Failed to update issue in tracking list", tErr);
      }
    }

    // 4. Update cache
    const updatedPagesRead = newStatus === 'read' ? (totalPagesVal || selectedItem.total_pages || selectedItem.page_count || 0) : (pagesReadVal || 0);

    const stateToSave = {
      status: newStatus,
      pages_read: updatedPagesRead,
      total_pages: totalPagesVal !== '' ? totalPagesVal : (selectedItem.total_pages || selectedItem.page_count || null)
    };
    setCachedSeries(`issue_state_${extId}`, stateToSave);
    setCachedSeries(`issue_state_metron_issue_${cleanId}`, stateToSave);
    setCachedSeries(`issue_state_cv_issue_${cleanId}`, stateToSave);
    setCachedSeries(`issue_state_${cleanId}`, stateToSave);
    setCachedSeries(`issue_state_cv_issue_metron_issue_${cleanId}`, stateToSave);
    if (rawExtId && rawExtId !== extId) setCachedSeries(`issue_state_${rawExtId}`, stateToSave);

    // 5. Update local selectedItem state
    if (newStatus === 'read') {
      const finalPages = totalPagesVal || selectedItem.total_pages || selectedItem.page_count || 0;
      setPagesReadVal(finalPages);
    }

    setSelectedItem((prev: any) => ({
      ...prev,
      status: newStatus,
      is_completed: newStatus === 'read',
      completed_at: newStatus === 'read' ? (prev?.completed_at || new Date().toISOString()) : null,
      pages_read: updatedPagesRead,
      parent_series: parentVol ? { ...parentVol, status: newStatus === 'dropped' ? 'dropped' : (parentLibItem?.status || 'reading') } : prev?.parent_series
    }));

    const targetHistoryKey = extId || cleanId || selectedItem.external_id || selectedItem.id;
    if (targetHistoryKey && user) {
      apiClient.get(`/library/${targetHistoryKey}/consumption-history?item_type=episode`)
        .then(hRes => {
          if (hRes.data) {
            if (hRes.data.history) setConsumptionHistory(hRes.data.history);
            if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
          }
        })
        .catch(console.error);
    }

    window.dispatchEvent(new Event('library-updated'));
    onUpdate && onUpdate();
  };

  const handleUnmarkSeriesEpisode = async () => {
    if (!seriesEpisodePrompt) return;
    const { cleanId, extId, epData, effectiveListId } = seriesEpisodePrompt;
    setSeriesEpisodePrompt(null);

    let stillCompleted = false;
    let newCompletedAt: string | null = null;

    if (effectiveListId) {
      try {
        const res = await apiClient.post(`/lists/${effectiveListId}/toggle-series-episode?action=remove`, {
          episode_id: epData.id,
          title: epData.title,
          image_url: epData.image_url,
          overview: epData.custom_notes || epData.overview || '',
          season_number: epData.season_number || 1,
          episode_number: epData.episode_number || 1
        });
        stillCompleted = Boolean(res.data?.is_completed);
        newCompletedAt = res.data?.completed_at || null;
      } catch (e) {
        console.error("Failed to unmark series episode from tracking list", e);
      }
    } else if (extId) {
      try {
        await apiClient.post('/lists/progress/bulk-set-episodes', {
          external_ids: [extId],
          completed: false,
          item_type: selectedItem?.parent_series?.item_type || 'series',
          title: epData?.title || selectedItem?.title || extId,
        });
      } catch (e) {
        console.error("Failed to unmark series episode", e);
      }
    }

    const defaultDuration = selectedItem?.total_pages || selectedItem?.runtime || selectedItem?.page_count || 45;
    const totalP = totalPagesVal !== '' ? totalPagesVal : defaultDuration;

    if (stillCompleted) {
      const watchedState = {
        status: 'completed',
        pages_read: totalP,
        total_pages: totalP || null
      };
      setCachedSeries(`episode_state_${extId}`, watchedState);
      setCachedSeries(`episode_state_tvm_ep_${cleanId}`, watchedState);
      setGlobalProgress(prev => ({ ...prev, [extId]: true }));
      setSelectedItem((prev: any) => prev ? {
        ...prev,
        status: 'completed',
        is_completed: true,
        completed_at: newCompletedAt || prev.completed_at,
        pages_read: totalP
      } : null);
      setPagesReadVal(totalP);
    } else {
      const emptyState = {
        status: '',
        pages_read: 0,
        total_pages: totalP || null
      };
      setCachedSeries(`episode_state_${extId}`, emptyState);
      setCachedSeries(`episode_state_tvm_ep_${cleanId}`, emptyState);
      setGlobalProgress(prev => ({ ...prev, [extId]: false }));
      setSelectedItem((prev: any) => prev ? {
        ...prev,
        status: '',
        is_completed: false,
        completed_at: null,
        pages_read: 0
      } : null);
      setPagesReadVal(0);
    }

    const targetHistoryKey = extId || cleanId || selectedItem?.external_id || selectedItem?.id;
    if (targetHistoryKey && user) {
      try {
        const hRes = await apiClient.get(`/library/${targetHistoryKey}/consumption-history?item_type=episode`);
        if (hRes.data) {
          setConsumptionHistory(hRes.data.history || []);
          setConsumptionEntries(hRes.data.entries || []);
        }
      } catch (e) {
        console.error("Failed to refresh consumption history", e);
      }
    } else {
      setConsumptionHistory([]);
      setConsumptionEntries([]);
    }

    window.dispatchEvent(new Event('library-updated'));
    window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: [extId], completed: stillCompleted } }));
    onUpdate && onUpdate();
  };

  const handleSeriesEpisodeWatchedToWatching = async (keepHistory: boolean) => {
    if (!seriesEpisodePrompt) return;
    const { cleanId, extId, epData, effectiveListId } = seriesEpisodePrompt;
    setSeriesEpisodePrompt(null);

    if (!keepHistory && effectiveListId) {
      try {
        await apiClient.post(`/lists/${effectiveListId}/toggle-series-episode?action=remove`, {
          episode_id: epData.id,
          title: epData.title,
          image_url: epData.image_url,
          overview: epData.custom_notes || epData.overview || '',
          season_number: epData.season_number || 1,
          episode_number: epData.episode_number || 1
        });
      } catch (e) {
        console.error("Failed to remove previous episode completion", e);
      }
    }

    setGlobalProgress(prev => ({ ...prev, [extId]: false }));

    const defaultDuration = selectedItem?.total_pages || selectedItem?.runtime || selectedItem?.page_count || 45;
    const stateToSave = {
      status: 'watching',
      pages_read: 0,
      total_pages: totalPagesVal !== '' ? totalPagesVal : defaultDuration
    };
    setCachedSeries(`episode_state_${extId}`, stateToSave);
    setCachedSeries(`episode_state_tvm_ep_${cleanId}`, stateToSave);

    setSelectedItem((prev: any) => prev ? {
      ...prev,
      status: 'watching',
      is_completed: false,
      completed_at: null,
      pages_read: 0
    } : null);
    setPagesReadVal(0);

    const targetHistoryKey = extId || cleanId || selectedItem?.external_id || selectedItem?.id;
    if (targetHistoryKey && user) {
      try {
        const hRes = await apiClient.get(`/library/${targetHistoryKey}/consumption-history?item_type=episode`);
        if (hRes.data) {
          setConsumptionHistory(hRes.data.history || []);
          setConsumptionEntries(hRes.data.entries || []);
        }
      } catch (e) {
        console.error("Failed to refresh consumption history", e);
      }
    }

    window.dispatchEvent(new Event('library-updated'));
    onUpdate && onUpdate();
  };

  const handleToggleSeriesEpisodeStatus = async (newStatus: 'completed' | 'watching' | 'dropped', bypassPrompt = false) => {
    if (!selectedItem) return;

    const cleanId = String(selectedItem.external_id || selectedItem.id || '').replace('tvm-ep-', '');
    const extId = `tvm-ep-${cleanId}`;
    const effectiveListId = selectedItem.tracking_list_id || selectedItem.parent_series?.tracking_list_id;

    const epData = {
      id: selectedItem.rawEpisodeId || (selectedItem.external_id ? parseInt(cleanId) : selectedItem.id),
      title: selectedItem.title,
      image_url: selectedItem.image_url,
      custom_notes: selectedItem.custom_notes || '',
      overview: selectedItem.overview || selectedItem.custom_notes || '',
      season_number: selectedItem.season_number || 1,
      episode_number: selectedItem.episode_number || 1
    };

    if (!bypassPrompt) {
      // 1. If currently 'watching' and clicks 'watching' -> confirm unmark
      if (newStatus === 'watching' && selectedItem.status === 'watching' && !isEpisodeCompleted) {
        setSeriesEpisodePrompt({ type: 'unmark_watching', cleanId, extId, epData, effectiveListId });
        return;
      }
      // 2. If currently 'dropped' and clicks 'dropped' -> confirm unmark
      if (newStatus === 'dropped' && selectedItem.status === 'dropped' && !isEpisodeCompleted) {
        setSeriesEpisodePrompt({ type: 'unmark_dropped', cleanId, extId, epData, effectiveListId });
        return;
      }
      // 3. If currently 'completed' and clicks 'completed' -> options (re-watch or unmark)
      if (newStatus === 'completed' && (selectedItem.status === 'completed' || isEpisodeCompleted)) {
        setSeriesEpisodePrompt({ type: 'watched_options', cleanId, extId, epData, effectiveListId });
        return;
      }
      // 4. If currently 'completed' and clicks 'watching' -> options (new watching or replace/edit)
      if (newStatus === 'watching' && (selectedItem.status === 'completed' || isEpisodeCompleted)) {
        setSeriesEpisodePrompt({ type: 'watched_to_watching', cleanId, extId, epData, effectiveListId });
        return;
      }
    }

    // 1. Resolve parent series
    let parentSer = selectedItem.parent_series;
    if (!parentSer && selectedItem.external_id) {
      try {
        const epRes = await apiClient.get(`/search/episode/${selectedItem.external_id}`);
        if (epRes.data?.parent_series) {
          parentSer = epRes.data.parent_series;
          setSelectedItem((prev: any) => ({ ...prev, parent_series: parentSer }));
        }
      } catch (e) {
        console.error("Failed to fetch episode parent series", e);
      }
    }

    // 2. Add or update parent series in user's library if needed
    let parentLibItem: any = null;
    if (parentSer && parentSer.external_id) {
      try {
        const parentType = parentSer.item_type || (selectedItem.category === 'anime' ? 'anime' : 'series');
        const seriesTargetStatus = newStatus === 'dropped' ? 'dropped' : 'watching';

        const serPostRes = await apiClient.post('/library/', {
          external_id: parentSer.external_id,
          title: parentSer.title,
          image_url: parentSer.image_url,
          description: parentSer.description || '',
          item_type: parentType,
          release_date: parentSer.release_date || null,
          status: seriesTargetStatus
        });
        parentLibItem = serPostRes.data;

        if (parentLibItem && parentLibItem.id) {
          if (newStatus === 'dropped' && parentLibItem.status !== 'dropped') {
            await apiClient.put(`/library/${parentLibItem.id}`, { status: 'dropped' });
            parentLibItem.status = 'dropped';
          } else if ((newStatus === 'watching' || newStatus === 'completed') && (parentLibItem.status === 'plan_to_watch' || parentLibItem.status === 'dropped' || parentLibItem.status === 'untracked')) {
            await apiClient.put(`/library/${parentLibItem.id}`, { status: 'watching' });
            parentLibItem.status = 'watching';
          }
        }

        if (parentLibItem && !parentLibItem.tracking_list_id) {
          try {
            const trackRes = await apiClient.post(`/library/${parentLibItem.id}/ensure-tracking`);
            if (trackRes.data?.tracking_list_id) {
              parentLibItem.tracking_list_id = trackRes.data.tracking_list_id;
            }
          } catch (tErr) {
            console.error("Failed to ensure tracking list for series", tErr);
          }
        }
      } catch (sErr) {
        console.error("Failed to add/update parent series in library", sErr);
      }
    }

    // 3. Update Episode in Tracking List
    const targetListId = effectiveListId || parentLibItem?.tracking_list_id;
    if (targetListId) {
      try {
        if (newStatus === 'completed') {
          const cachedList = getCachedSeries(`list_${targetListId}`) || [];
          const isAlreadyCompleted = Array.isArray(cachedList) && cachedList.some((t: any) => {
            const tCleanId = String(t.external_id || t.id || '').replace('tvm-ep-', '');
            return (t.external_id === extId || tCleanId === cleanId || (epData.season_number != null && epData.episode_number != null && t.season_number === epData.season_number && t.episode_number === epData.episode_number)) && t.is_completed;
          });
          const actionParam = isAlreadyCompleted ? 'mark_again' : 'complete';

          await apiClient.post(`/lists/${targetListId}/toggle-series-episode?action=${actionParam}`, {
            episode_id: epData.id,
            title: epData.title,
            image_url: epData.image_url,
            overview: epData.custom_notes || epData.overview || '',
            season_number: epData.season_number || 1,
            episode_number: epData.episode_number || 1
          });
          setGlobalProgress(prev => ({ ...prev, [extId]: true }));

          // Update cached tracking list for instant Home / parent synchronization
          try {
            const listRes = await apiClient.get(`/lists/${targetListId}`);
            if (listRes.data?.items) {
              setCachedSeries(`list_${targetListId}`, listRes.data.items);
              setEpisodes(listRes.data.items);
            }
          } catch (listErr) {
            console.error("Failed to refresh cached list after completing episode", listErr);
          }
        } else if (newStatus === 'watching' || newStatus === 'dropped') {
          const isComplete = Boolean(selectedItem.completed_at || selectedItem.is_completed || globalProgress[extId]);
          if (isComplete) {
            await apiClient.post(`/lists/${targetListId}/toggle-series-episode?action=remove`, {
              episode_id: epData.id,
              title: epData.title,
              image_url: epData.image_url,
              overview: epData.custom_notes || epData.overview || '',
              season_number: epData.season_number || 1,
              episode_number: epData.episode_number || 1
            });

            try {
              const listRes = await apiClient.get(`/lists/${targetListId}`);
              if (listRes.data?.items) {
                setCachedSeries(`list_${targetListId}`, listRes.data.items);
                setEpisodes(listRes.data.items);
              }
            } catch (listErr) {
              console.error("Failed to refresh cached list after un-completing episode", listErr);
            }
          }
          setGlobalProgress(prev => ({ ...prev, [extId]: false }));
        }
      } catch (tErr) {
        console.error("Failed to update episode in tracking list", tErr);
      }
    }

    // 4. Update cache
    const defaultDuration = selectedItem.total_pages || selectedItem.runtime || selectedItem.page_count || 45;
    const updatedPagesRead = newStatus === 'completed' ? (totalPagesVal || defaultDuration) : (pagesReadVal || 0);

    const stateToSave = {
      status: newStatus,
      pages_read: updatedPagesRead,
      total_pages: totalPagesVal !== '' ? totalPagesVal : defaultDuration
    };
    setCachedSeries(`episode_state_${extId}`, stateToSave);
    setCachedSeries(`episode_state_tvm_ep_${cleanId}`, stateToSave);

    // 5. Update local selectedItem state
    if (newStatus === 'completed') {
      const finalPages = totalPagesVal || defaultDuration;
      setPagesReadVal(finalPages);
    }

    setSelectedItem((prev: any) => ({
      ...prev,
      status: newStatus,
      is_completed: newStatus === 'completed',
      completed_at: newStatus === 'completed' ? (prev?.completed_at || new Date().toISOString()) : null,
      pages_read: updatedPagesRead,
      parent_series: parentSer ? { ...parentSer, status: newStatus === 'dropped' ? 'dropped' : (parentLibItem?.status || 'watching') } : prev?.parent_series
    }));

    const targetHistoryKey = extId || cleanId || selectedItem.external_id || selectedItem.id;
    if (targetHistoryKey && user) {
      apiClient.get(`/library/${targetHistoryKey}/consumption-history?item_type=episode`)
        .then(hRes => {
          if (hRes.data) {
            if (hRes.data.history) setConsumptionHistory(hRes.data.history);
            if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
          }
        })
        .catch(console.error);
    }

    window.dispatchEvent(new Event('library-updated'));
    onUpdate && onUpdate();
  };

  const handleSavePagesRead = async (pages: number) => {
    if (!selectedItem) return;
    const rawExtId = String(selectedItem.external_id || selectedItem.id || '');
    const cleanId = rawExtId
      .replace('cv_issue_metron_issue_', '')
      .replace('cv_issue_cv_issue_', '')
      .replace('metron_issue_', '')
      .replace('metron_', '')
      .replace('cv_issue_', '')
      .replace('cv_', '')
      .replace('tvm-ep-', '');
    const isEpisodeOnly = isEpisode && !isComicIssue;

    if (isComicIssue) {
      const extId = rawExtId.startsWith('cv_') || rawExtId.startsWith('metron_') ? rawExtId : `metron_issue_${cleanId}`;
      const stateToSave = {
        status: selectedItem.status || 'reading',
        pages_read: pages,
        total_pages: totalPagesVal !== '' ? totalPagesVal : (selectedItem.total_pages || selectedItem.page_count || null)
      };
      setCachedSeries(`issue_state_${extId}`, stateToSave);
      setCachedSeries(`issue_state_metron_issue_${cleanId}`, stateToSave);
      setCachedSeries(`issue_state_cv_issue_${cleanId}`, stateToSave);
      setCachedSeries(`issue_state_${cleanId}`, stateToSave);
      setCachedSeries(`issue_state_cv_issue_metron_issue_${cleanId}`, stateToSave);
      if (rawExtId && rawExtId !== extId) setCachedSeries(`issue_state_${rawExtId}`, stateToSave);
      setSelectedItem((prev: any) => prev ? { ...prev, pages_read: pages } : null);
      window.dispatchEvent(new Event('library-updated'));
      onUpdate && onUpdate();
      return;
    }

    if (isEpisodeOnly) {
      const extId = `tvm-ep-${cleanId}`;
      const defaultDuration = selectedItem.total_pages || selectedItem.runtime || selectedItem.page_count || 45;
      const stateToSave = {
        status: selectedItem.status || 'watching',
        pages_read: pages,
        total_pages: totalPagesVal !== '' ? totalPagesVal : defaultDuration
      };
      setCachedSeries(`episode_state_${extId}`, stateToSave);
      setCachedSeries(`episode_state_tvm_ep_${cleanId}`, stateToSave);
      setSelectedItem((prev: any) => prev ? { ...prev, pages_read: pages } : null);
      window.dispatchEvent(new Event('library-updated'));
      onUpdate && onUpdate();
      return;
    }

    if (selectedItem.id) {
      const updatedItem = { ...selectedItem, pages_read: pages };
      setSelectedItem((prev: any) => prev ? { ...prev, pages_read: pages } : null);
      updateCachedShelfItem(updatedItem);
      try {
        const cachedLibStr = sessionStorage.getItem('pathd_lib_cache');
        if (cachedLibStr) {
          const cachedLib: any[] = JSON.parse(cachedLibStr);
          const existsIdx = cachedLib.findIndex((it: any) => it.id === selectedItem.id || (it.external_id === selectedItem.external_id && it.item_type === selectedItem.item_type));
          if (existsIdx >= 0) {
            cachedLib[existsIdx] = { ...cachedLib[existsIdx], pages_read: pages };
            sessionStorage.setItem('pathd_lib_cache', JSON.stringify(cachedLib));
          }
        }
      } catch (_) {}
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedItem } }));
      onUpdate && onUpdate(updatedItem);
      try {
        await apiClient.put(`/library/${selectedItem.id}`, { pages_read: pages });
      } catch (err) {
        console.error("Failed to save pages read", err);
      }
    } else {
      const updatedItem = { ...selectedItem, pages_read: pages };
      setSelectedItem((prev: any) => prev ? { ...prev, pages_read: pages } : null);
      updateCachedShelfItem(updatedItem);
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedItem } }));
      onUpdate && onUpdate(updatedItem);
    }
  };

  const handleUpdatePages = (newPages: number) => {
    setHasInteractedWithTime(true);
    const isMangaItem = !isEpisode && selectedItem?.item_type === 'manga';
    const apiMangaChaps = isMangaItem ? (Number(selectedItem?.chapters) || Number((mangaRelations as any)?.chapters) || 0) : 0;
    const rawMax = (typeof totalPagesVal === 'number' && totalPagesVal > 0) ? totalPagesVal : 0;
    const maxPages = isMangaItem
      ? (apiMangaChaps > 0 ? apiMangaChaps : (rawMax >= 10000 ? (rawMax % 10000) : rawMax))
      : rawMax;
    let finalPages = Math.max(0, isNaN(newPages) ? 0 : newPages);
    if (maxPages > 0) {
      if (finalPages >= maxPages) {
        finalPages = maxPages;
        if (selectedItem?.status !== 'read') {
          if (isComicIssue) {
            handleToggleComicIssueStatus('read');
          } else {
            handleToggleStatus('read');
          }
        }
      } else if (selectedItem?.status === 'read') {
        if (isComicIssue) {
          handleToggleComicIssueStatus('reading');
        } else {
          handleToggleStatus('reading');
        }
      }
    }
    setPagesReadVal(finalPages);
    handleSavePagesRead(finalPages);
  };

  const handleSaveTotalPages = (newTotal?: number | '') => {
    const valToSave = newTotal !== undefined ? newTotal : totalPagesVal;
    const finalTotal = (valToSave === '' || valToSave === 0) ? null : valToSave;
    setTotalPagesVal(valToSave);
    const rawExtId = String(selectedItem?.external_id || selectedItem?.id || '');
    const cleanId = rawExtId
      .replace('cv_issue_metron_issue_', '')
      .replace('cv_issue_cv_issue_', '')
      .replace('metron_issue_', '')
      .replace('metron_', '')
      .replace('cv_issue_', '')
      .replace('cv_', '');
    const extId = rawExtId.startsWith('cv_') || rawExtId.startsWith('metron_') ? rawExtId : `metron_issue_${cleanId}`;

    if (isComicIssue) {
      const stateToSave = {
        status: selectedItem?.status || 'reading',
        pages_read: pagesReadVal || 0,
        total_pages: finalTotal
      };
      setCachedSeries(`issue_state_${extId}`, stateToSave);
      setCachedSeries(`issue_state_metron_issue_${cleanId}`, stateToSave);
      setCachedSeries(`issue_state_cv_issue_${cleanId}`, stateToSave);
      setCachedSeries(`issue_state_${cleanId}`, stateToSave);
      setCachedSeries(`issue_state_cv_issue_metron_issue_${cleanId}`, stateToSave);
      if (rawExtId && rawExtId !== extId) setCachedSeries(`issue_state_${rawExtId}`, stateToSave);
      setSelectedItem((prev: any) => prev ? { ...prev, total_pages: finalTotal, page_count: finalTotal } : null);
      window.dispatchEvent(new Event('library-updated'));
      onUpdate && onUpdate();
      return;
    }

    if (selectedItem?.id) {
      const updatedItem = { ...selectedItem, total_pages: finalTotal };
      setSelectedItem((prev: any) => prev ? { ...prev, total_pages: finalTotal } : null);
      updateCachedShelfItem(updatedItem);
      try {
        const cachedLibStr = sessionStorage.getItem('pathd_lib_cache');
        if (cachedLibStr) {
          const cachedLib: any[] = JSON.parse(cachedLibStr);
          const existsIdx = cachedLib.findIndex((it: any) => it.id === selectedItem.id || (it.external_id === selectedItem.external_id && it.item_type === selectedItem.item_type));
          if (existsIdx >= 0) {
            cachedLib[existsIdx] = { ...cachedLib[existsIdx], total_pages: finalTotal };
            sessionStorage.setItem('pathd_lib_cache', JSON.stringify(cachedLib));
          }
        }
      } catch (_) {}
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedItem } }));
      onUpdate && onUpdate(updatedItem);
      apiClient.put(`/library/${selectedItem.id}`, { total_pages: finalTotal }).catch(() => {});
    }
  };

  const updateDuration = (newTotalMins: number) => {
    setHasInteractedWithTime(true);
    const maxDurationMins = selectedItem?.total_pages || selectedItem?.runtime || selectedItem?.page_count || (isEpisode && !isComicIssue ? 45 : 0);
    let finalMins = Math.max(0, newTotalMins);
    if (selectedItem?.item_type === 'movie' && maxDurationMins > 0) {
      if (finalMins >= maxDurationMins) {
        finalMins = maxDurationMins;
        if (selectedItem.status !== 'completed') {
          handleToggleStatus('completed');
        }
      } else if (selectedItem.status === 'completed') {
        handleToggleStatus('watching');
      }
    } else if (isEpisode && !isComicIssue && maxDurationMins > 0) {
      if (finalMins >= maxDurationMins) {
        finalMins = maxDurationMins;
        if (selectedItem?.status !== 'completed' && !isEpisodeCompleted) {
          handleToggleSeriesEpisodeStatus('completed');
        }
      } else if (selectedItem?.status === 'completed' || isEpisodeCompleted) {
        handleToggleSeriesEpisodeStatus('watching');
      }
    }
    setPagesReadVal(finalMins);
    handleSavePagesRead(finalMins);
  };

  const handleOpenRelatedGame = (related: any) => {
    const target: any = {
      external_id: String(related.external_id || related.id),
      title: related.title,
      image_url: related.image_url,
      item_type: related.item_type || 'game',
      ...(related.badge ? { badge: related.badge } : {}),
      ...(related.is_dlc ? { is_dlc: true } : {}),
      ...(related.parent_game ? { parent_game: related.parent_game } : {}),
      _hideBackButton: true,
    };
    if (onOpenItem) {
      onOpenItem(target);
    } else {
      setSelectedItem(target);
    }
  };

  const handleOpenRelatedManga = (related: any) => {
    const target = {
      external_id: String(related.external_id || related.id),
      title: related.title,
      image_url: related.image_url,
      item_type: 'manga',
      _hideBackButton: true,
    };
    if (onOpenItem) {
      onOpenItem(target);
    } else {
      setSelectedItem(target);
    }
  };

  const handleExecuteBulkToggle = async (episodesToMark: any[]) => {
    if (!episodesToMark || episodesToMark.length === 0) return;

    const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_') || String(selectedItem?.external_id || '').startsWith('metron_series_') || String(selectedItem?.external_id || '').startsWith('metron_issue_');

    const newProg: Record<string, boolean> = {};
    episodesToMark.forEach((ep: any) => {
      const rawEp = String(ep.external_id || ep.id || '');
      const cleanEpId = rawEp
        .replace('cv_issue_metron_issue_', '')
        .replace('metron_issue_', '')
        .replace('cv_issue_', '')
        .replace('cv_', '')
        .replace('metron_', '');
      const idKey = isComic
        ? (rawEp.startsWith('metron_issue_') || rawEp.startsWith('cv_issue_') ? rawEp : `metron_issue_${cleanEpId}`)
        : (rawEp.startsWith('tvm-ep-') ? rawEp : `tvm-ep-${rawEp}`);
      newProg[idKey] = true;
      if (isComic) {
        if (cleanEpId) {
          newProg[cleanEpId] = true;
          newProg[`metron_issue_${cleanEpId}`] = true;
          newProg[`cv_issue_${cleanEpId}`] = true;
        }
        if (ep.id) newProg[String(ep.id)] = true;
        if (ep.external_id) newProg[ep.external_id] = true;
        const issueState = {
          status: 'read',
          is_completed: true,
          pages_read: ep.page_count || ep.total_pages || 0,
          total_pages: ep.page_count || ep.total_pages || 0
        };
        setCachedSeries(`issue_state_cv_issue_${cleanEpId}`, issueState);
        setCachedSeries(`issue_state_metron_issue_${cleanEpId}`, issueState);
        setCachedSeries(`issue_state_${idKey}`, issueState);
      }
    });
    setGlobalProgress(prev => ({ ...prev, ...newProg }));

    let effectiveListId = selectedItem.tracking_list_id;
    if (!effectiveListId) {
      const tracked = await ensureTracked(isComic ? 'reading' : 'watching');
      if (!tracked) return;
      effectiveListId = typeof tracked === 'number' ? tracked : tracked.tracking_list_id;
      if (!effectiveListId && typeof tracked === 'object' && tracked?.id) {
        try {
          const trackRes = await apiClient.post(`/library/${tracked.id}/ensure-tracking`);
          if (trackRes.data?.tracking_list_id) {
            effectiveListId = trackRes.data.tracking_list_id;
          }
        } catch (tErr) {
          console.error("Failed to ensure tracking list for bulk toggle", tErr);
        }
      }
      if (!effectiveListId) return;
    }

    setBulkProgressLabel(
      language === 'es'
        ? `Marcando ${episodesToMark.length} ${isComic ? 'números' : 'episodios'}...`
        : `Marking ${episodesToMark.length} ${isComic ? 'issues' : 'episodes'}...`
    );
    try {
      let toggleRes: any;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          toggleRes = await apiClient.post(`/lists/${effectiveListId}/bulk-toggle-episodes`, {
            episodes: episodesToMark
          });
          break;
        } catch (err: any) {
          const status = err?.response?.status;
          const isRetryable = !err?.response || status === 429 || (status >= 500 && status < 600);
          if (attempt === 0 && isRetryable) {
            await new Promise(resolve => setTimeout(resolve, 900));
            continue;
          }
          throw err;
        }
      }
      const returnedStatus = toggleRes.data?.status;
      const listRes = await apiClient.get(`/lists/${effectiveListId}`);
      const updatedList = listRes.data.items || [];
      setEpisodes(updatedList);
      setCachedSeries(`list_${effectiveListId}`, updatedList);
      const extProgMap: Record<string, boolean> = {};
      updatedList.forEach((it: any) => {
        if (it.external_id) {
          const isDone = !!it.is_completed;
          const cleanEid = String(it.external_id)
            .replace('cv_issue_metron_issue_', '')
            .replace('metron_issue_', '')
            .replace('cv_issue_', '')
            .replace('cv_', '')
            .replace('metron_', '')
            .replace('tvm-ep-', '');
          extProgMap[it.external_id] = !!(extProgMap[it.external_id] || isDone);
          if (cleanEid) {
            extProgMap[cleanEid] = !!(extProgMap[cleanEid] || isDone);
            if (isComic) {
              extProgMap[`metron_issue_${cleanEid}`] = !!(extProgMap[`metron_issue_${cleanEid}`] || isDone);
              extProgMap[`cv_issue_${cleanEid}`] = !!(extProgMap[`cv_issue_${cleanEid}`] || isDone);
            } else {
              extProgMap[`tvm-ep-${cleanEid}`] = !!(extProgMap[`tvm-ep-${cleanEid}`] || isDone);
            }
          }
        }
      });
      setGlobalProgress(prev => ({ ...prev, ...extProgMap, ...newProg }));
      if (returnedStatus === 'read' || returnedStatus === 'completed' || !returnedStatus) {
        await checkCompletionStatus(effectiveListId, updatedList);
      }

      const targetStatus = returnedStatus || (isComic ? 'reading' : 'watching');
      const returnedLastSeen = toggleRes.data?.last_seen_episode;

      // Extract last seen unit from episodesToMark if not returned
      let computedLastSeen = returnedLastSeen;
      if (!computedLastSeen && episodesToMark.length > 0) {
        const sortedEps = [...episodesToMark].sort((a, b) => {
          const aNum = parseFloat(String(a.issue_number || a.episode_number || 0));
          const bNum = parseFloat(String(b.issue_number || b.episode_number || 0));
          return aNum - bNum;
        });
        const lastEp = sortedEps[sortedEps.length - 1];
        if (isComic) {
          computedLastSeen = lastEp.title || (lastEp.issue_number ? `#${lastEp.issue_number}` : (lastEp.name ? `#${lastEp.name}` : undefined));
        } else {
          computedLastSeen = lastEp.title || `S${String(lastEp.season_number || 1).padStart(2, '0')}E${String(lastEp.episode_number || 1).padStart(2, '0')}`;
        }
      }

      const updatedSelected = {
        ...selectedItem,
        status: targetStatus,
        tracking_list_id: effectiveListId,
        ...(computedLastSeen ? { last_seen_episode: computedLastSeen } : {})
      };
      setSelectedItem((prev: any) => prev ? {
        ...prev,
        status: targetStatus,
        tracking_list_id: effectiveListId,
        ...(computedLastSeen ? { last_seen_episode: computedLastSeen } : {})
      } : updatedSelected);

      try {
        const cachedLibStr = sessionStorage.getItem('pathd_lib_cache');
        if (cachedLibStr) {
          let cachedLib: any[] = JSON.parse(cachedLibStr);
          const existsIdx = cachedLib.findIndex((it: any) => (selectedItem?.id && it.id === selectedItem.id) || (it.external_id === selectedItem?.external_id && it.item_type === selectedItem?.item_type));
          if (existsIdx >= 0) {
            cachedLib[existsIdx] = {
              ...cachedLib[existsIdx],
              status: targetStatus,
              tracking_list_id: effectiveListId,
              completed_at: null,
              ...(computedLastSeen ? { last_seen_episode: computedLastSeen } : {})
            };
          } else if (selectedItem?.id) {
            cachedLib = [{
              ...selectedItem,
              status: targetStatus,
              tracking_list_id: effectiveListId,
              completed_at: null,
              ...(computedLastSeen ? { last_seen_episode: computedLastSeen } : {})
            }, ...cachedLib];
          }
          sessionStorage.setItem('pathd_lib_cache', JSON.stringify(cachedLib));
        }
      } catch (e) {}

      updateCachedShelfItem(updatedSelected);

      syncUpcomingCacheForWork(updatedSelected, updatedList);
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedSelected } }));
      window.dispatchEvent(new CustomEvent('progress-updated', { detail: { item: updatedSelected } }));
      window.dispatchEvent(new CustomEvent('activity-created', { detail: { item: updatedSelected } }));
      onUpdate && onUpdate(updatedSelected);

      const prevStatusBulk = selectedItem?.status;
      showUndoToast(
        language === 'es'
          ? (isComic ? 'Números marcados' : 'Episodios marcados')
          : (isComic ? 'Issues marked' : 'Episodes marked'),
        async () => {
            const extIds = episodesToMark.map((ep: any) =>
              isComic
                ? (ep.external_id || `cv_issue_${ep.id}`)
                : (String(ep.external_id || '').startsWith('tvm-ep-') ? ep.external_id : `tvm-ep-${ep.id}`)
            );
            if (extIds.length > 0) {
              const undoIdSet = new Set(extIds);
              const cleanUndoIds = new Set(extIds.map((id: string) => id.replace(/^cv_issue_metron_issue_|^metron_issue_|^cv_issue_|^cv_|^metron_/, '')));
              setGlobalProgress(prev => {
                const next = { ...prev };
                extIds.forEach((id: string) => {
                  next[id] = false;
                  if (isComic) {
                    const cleanId = id.replace(/^cv_issue_metron_issue_|^metron_issue_|^cv_issue_|^cv_|^metron_/, '');
                    next[cleanId] = false;
                    next[`cv_issue_${cleanId}`] = false;
                    next[`metron_issue_${cleanId}`] = false;
                    removeCachedSeries(`issue_state_cv_issue_${cleanId}`);
                    removeCachedSeries(`issue_state_metron_issue_${cleanId}`);
                    removeCachedSeries(`issue_state_${id}`);
                  }
                });
                return next;
              });
              setEpisodes(prev => prev.map((it: any) => {
                const itExt = String(it?.external_id || '');
                const itClean = itExt.replace(/^cv_issue_metron_issue_|^metron_issue_|^cv_issue_|^cv_|^metron_/, '');
                const matched = undoIdSet.has(itExt) || (isComic && cleanUndoIds.has(itClean));
                return matched ? { ...it, is_completed: false, completed_at: null } : it;
              }));
              await apiClient.post('/lists/progress/bulk-set-episodes', {
                external_ids: extIds,
                completed: false,
                item_type: isComic ? 'comic' : (selectedItem?.item_type || 'series'),
                title: selectedItem?.title || '',
              });
            }
            if (prevStatusBulk && selectedItem?.id) {
              await updateLibraryStatusSafe(selectedItem.id, prevStatusBulk, { is_undo: true });
              setSelectedItem((prev: any) => prev ? { ...prev, status: prevStatusBulk } : null);
              updateCachedShelfItem({ ...selectedItem, status: prevStatusBulk });
            }
            if (effectiveListId) {
                const refreshRes = await apiClient.get(`/lists/${effectiveListId}`);
                const refreshedList = refreshRes.data?.items || [];
                setEpisodes(refreshedList);
                setCachedSeries(`list_${effectiveListId}`, refreshedList);
              
            }
            window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: { ...selectedItem, status: prevStatusBulk } } }));
            window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: extIds, completed: false } }));
            onUpdate && onUpdate();
          
        },
        language
      );
    } catch (err) {
      console.error("Bulk toggle missing episodes failed", err);
    } finally {
      setBulkProgressLabel(null);
    }
  };

  const handleToggleEpisode = async (listId: number, ep: any, action?: 'mark_again' | 'remove', skipUndoToast = false) => {
    let effectiveListId = listId || selectedItem?.tracking_list_id;
    const prevStatus = selectedItem?.status;
    const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_') || String(selectedItem?.external_id || '').startsWith('metron_series_');
    const epIdToSend = isComic
      ? (ep.external_id || (String(ep.id).startsWith('cv_') || String(ep.id).startsWith('metron_') ? ep.id : `cv_issue_${ep.id}`))
      : ep.id;

    if (!effectiveListId && action === 'remove') {
      const extIdToUnmark = isComic ? String(epIdToSend) : `tvm-ep-${ep.id}`;
      try {
        const res = await apiClient.post('/lists/progress/unmark', { external_id: extIdToUnmark });
        const stillCompleted = Boolean(res.data?.is_completed);
        setGlobalProgress(prev => ({
          ...prev,
          [extIdToUnmark]: stillCompleted,
          [String(ep.id)]: stillCompleted
        }));
        window.dispatchEvent(new Event('library-updated'));
      } catch (err) {
        console.error("Failed to unmark episode/issue progress", err);
      }
      return;
    }

    if (!effectiveListId) {
      try {
        const defaultSt = isComic ? 'reading' : 'watching';
        const tracked = await ensureTracked(defaultSt);
        if (!tracked) return;
        if (typeof tracked === 'object') {
          effectiveListId = tracked.tracking_list_id;
          setSelectedItem((prev: any) => ({
            ...prev,
            ...tracked
          }));
        } else {
          effectiveListId = tracked;
        }
      } catch (err) {
        console.error("Failed to track series automatically", err);
        return;
      }
    }
    
    const rawEpOpt = String(ep.external_id || ep.id || '');
    const cleanEpIdOpt = rawEpOpt
      .replace('cv_issue_metron_issue_', '')
      .replace('metron_issue_', '')
      .replace('cv_issue_', '')
      .replace('cv_', '')
      .replace('metron_', '');
    const targetKeyProgOpt = isComic
      ? (rawEpOpt.startsWith('metron_issue_') || rawEpOpt.startsWith('cv_issue_') ? rawEpOpt : `metron_issue_${cleanEpIdOpt}`)
      : `tvm-ep-${ep.id}`;

    const prevEpisodesOpt = episodes;
    const prevGlobalProgressOpt = globalProgress;
    if (action === 'remove') {
      setGlobalProgress(prev => ({
        ...prev,
        [targetKeyProgOpt]: false,
        ...(isComic ? {
          [cleanEpIdOpt]: false,
          [`metron_issue_${cleanEpIdOpt}`]: false,
          [`cv_issue_${cleanEpIdOpt}`]: false,
          [String(ep.id)]: false,
          ...(ep.external_id ? { [ep.external_id]: false } : {})
        } : {
          [String(ep.id)]: false,
        })
      }));
      setEpisodes(prev => prev.map((it: any) => {
        const itExt = String(it?.external_id || '');
        const isMatch = isComic
          ? (itExt === targetKeyProgOpt || itExt === `cv_issue_${cleanEpIdOpt}` || itExt === `metron_issue_${cleanEpIdOpt}` || String(it?.id) === String(ep.id))
          : (itExt === `tvm-ep-${ep.id}` || String(it?.id) === String(ep.id));
        if (!isMatch) return it;
        const curCount = Number(it?.times_completed || it?.watch_count || 1);
        return curCount > 1
          ? { ...it, is_completed: true, times_completed: curCount - 1, watch_count: curCount - 1 }
          : { ...it, is_completed: false, completed_at: null };
      }));
    }

    try {
      const url = action ? `/lists/${effectiveListId}/toggle-series-episode?action=${action}` : `/lists/${effectiveListId}/toggle-series-episode`;
      
      let epTitleToSend = ep.title;
      if (!epTitleToSend) {
        if (isComic) {
          epTitleToSend = `${selectedItem.title} ${ep.name || `#${ep.issue_number || 1}`}`;
        } else {
          const sNum = ep.season_number || 1;
          const eNum = ep.episode_number ?? ep.issue_number ?? 1;
          const sPad = String(sNum).padStart(2, '0');
          const ePad = String(eNum).padStart(2, '0');
          epTitleToSend = `${selectedItem.title} - S${sPad}E${ePad} - ${ep.name || ep.episode_name || 'Untitled Episode'}`;
        }
      }

      const reqPromise = apiClient.post(url, {
        episode_id: epIdToSend,
        title: epTitleToSend,
        image_url: ep.image_url || ep.image?.original || ep.image?.medium || ep.still_path || selectedItem.image_url,
        overview: ep.custom_notes || ep.overview,
        season_number: ep.season_number || 1,
        episode_number: ep.episode_number ?? ep.issue_number,
        runtime_minutes: typeof ep.runtime === 'number' && ep.runtime > 0 ? Math.round(ep.runtime) : (typeof ep.runtime_minutes === 'number' && ep.runtime_minutes > 0 ? Math.round(ep.runtime_minutes) : undefined)
      });

      if (!skipUndoToast) {
        const predictedCompleted = action !== 'remove';
        showUndoToast(
          language === 'es'
            ? (predictedCompleted
                ? (isComic ? 'Número marcado' : 'Episodio marcado')
                : (isComic ? 'Número desmarcado' : 'Episodio desmarcado'))
            : (predictedCompleted
                ? (isComic ? 'Issue marked' : 'Episode marked')
                : (isComic ? 'Issue unmarked' : 'Episode unmarked')),
          async () => {
              await reqPromise.catch(() => {});
              await handleToggleEpisode(effectiveListId, ep, predictedCompleted ? 'remove' : undefined, true);
              if (predictedCompleted && prevStatus && ['dropped', 'plan_to_watch', 'plan_to_read'].includes(prevStatus) && selectedItem?.id) {
                await apiClient.put(`/library/${selectedItem.id}`, { status: prevStatus, is_undo: true });
                setSelectedItem((prev: any) => prev ? { ...prev, status: prevStatus } : null);
                window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: { ...selectedItem, status: prevStatus } } }));
              }
            
          },
          language
        );
      }

      const res = await reqPromise;
      
      const listRes = await apiClient.get(`/lists/${effectiveListId}`);
      const updatedList = listRes.data.items || [];
      setEpisodes(updatedList);
      setCachedSeries(`list_${effectiveListId}`, updatedList);

      const isTargetEpisode = selectedItem && (
        isEpisode ||
        selectedItem.is_episode ||
        selectedItem.external_id === `tvm-ep-${ep.id}` ||
        selectedItem.external_id === `cv_issue_${ep.id}` ||
        (selectedItem.rawEpisodeId && String(selectedItem.rawEpisodeId) === String(ep.id))
      );

      const rawEp = String(ep.external_id || ep.id || '');
      const cleanEpId = rawEp
        .replace('cv_issue_metron_issue_', '')
        .replace('metron_issue_', '')
        .replace('cv_issue_', '')
        .replace('cv_', '')
        .replace('metron_', '');
      const targetKeyProg = isComic
        ? (rawEp.startsWith('metron_issue_') || rawEp.startsWith('cv_issue_') ? rawEp : `metron_issue_${cleanEpId}`)
        : `tvm-ep-${ep.id}`;
      setGlobalProgress(prev => ({
        ...prev,
        [targetKeyProg]: !!res.data.is_completed,
        ...(isComic ? {
          [cleanEpId]: !!res.data.is_completed,
          [`metron_issue_${cleanEpId}`]: !!res.data.is_completed,
          [`cv_issue_${cleanEpId}`]: !!res.data.is_completed,
          [String(ep.id)]: !!res.data.is_completed,
          ...(ep.external_id ? { [ep.external_id]: !!res.data.is_completed } : {})
        } : {})
      }));

      if (isComic) {
        const issueState = {
          status: res.data.is_completed ? 'read' : '',
          is_completed: !!res.data.is_completed,
          pages_read: res.data.is_completed ? (ep.page_count || ep.total_pages || 0) : 0,
          total_pages: ep.page_count || ep.total_pages || 0
        };
        setCachedSeries(`issue_state_cv_issue_${cleanEpId}`, issueState);
        setCachedSeries(`issue_state_metron_issue_${cleanEpId}`, issueState);
        setCachedSeries(`issue_state_${targetKeyProg}`, issueState);
        setCachedSeries(`issue_state_${targetKeyProg}`, issueState);
        if (ep.external_id) setCachedSeries(`issue_state_${ep.external_id}`, issueState);
      }

      if (isTargetEpisode) {
        setSelectedItem((prev: any) => prev ? { ...prev, completed_at: res.data.completed_at, is_completed: res.data.is_completed } : null);
        const targetFetchKey = selectedItem.id || selectedItem.external_id || `tvm-ep-${ep.id}`;
        if (targetFetchKey && user) {
          apiClient.get(`/library/${targetFetchKey}/consumption-history?item_type=${selectedItem.item_type || 'episode'}`)
            .then(hRes => {
              if (hRes.data) {
                if (hRes.data.history) setConsumptionHistory(hRes.data.history);
                if (hRes.data.entries) setConsumptionEntries(hRes.data.entries);
              }
            })
            .catch(console.error);
        }
      } else if (res.data.is_completed && ['dropped', 'plan_to_watch', 'plan_to_read'].includes(selectedItem?.status)) {
        const nextSt = isComic ? 'reading' : 'watching';
        setSelectedItem((prev: any) => prev ? { ...prev, status: nextSt } : null);
      }
      
      await checkCompletionStatus(effectiveListId, updatedList);
      syncUpcomingCacheForWork(selectedItem, updatedList);
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: selectedItem } }));
      window.dispatchEvent(new CustomEvent('progress-updated', { detail: { item: selectedItem } }));
      window.dispatchEvent(new CustomEvent('activity-created', { detail: { item: selectedItem } }));
      onUpdate && onUpdate();
    } catch (err) {
      if (!skipUndoToast) dismissUndoToast();
      if (action === 'remove') {
        setEpisodes(prevEpisodesOpt);
        setGlobalProgress(prevGlobalProgressOpt);
      }
      console.error("Failed to toggle episode", err);
    }
  };

  const isCosmeticDlc = false; // Allow full tracking (hours, 100%, statuses) for all games, mods, and expansions
  const ratings = (itemReviews || []).filter(r => r.rating !== null && r.rating !== 0).map(r => r.rating);
  const avgRating = ratings.length > 0 ? (ratings.reduce((a: number, b: number) => a + b, 0) / ratings.length).toFixed(1) : null;



  const getModalTheme = () => {
    let cat = selectedItem?.item_type || 'movie';
    if (isEpisode) {
      if (selectedItem.parent_series?.item_type === 'anime' || selectedItem.category === 'anime') {
        cat = 'anime';
      } else if (selectedItem.parent_series?.item_type === 'comic' || selectedItem.item_type === 'comic' || String(selectedItem.external_id || '').startsWith('cv_issue_')) {
        cat = 'comic';
      } else {
        cat = 'series';
      }
    }

    // Category color mapping dynamically referencing theme tokens
    const categoryTokens: Record<string, { colorVar: string; textVar: string; lightHex: string; darkHex: string }> = {
      movie: { colorVar: '--color-movie', textVar: '--color-text-movie', lightHex: '#16A34A', darkHex: '#4ADE80' },
      series: { colorVar: '--color-series', textVar: '--color-text-series', lightHex: '#FACC15', darkHex: '#FDE047' },
      anime: { colorVar: '--color-anime', textVar: '--color-text-anime', lightHex: '#EA580C', darkHex: '#FF8833' },
      game: { colorVar: '--color-game', textVar: '--color-text-game', lightHex: '#9333EA', darkHex: '#C084FC' },
      comic: { colorVar: '--color-comic', textVar: '--color-text-comic', lightHex: '#DC2626', darkHex: '#F87171' },
      manga: { colorVar: '--color-manga', textVar: '--color-text-manga', lightHex: '#2563EB', darkHex: '#60A5FA' },
      book: { colorVar: '--color-book', textVar: '--color-text-book', lightHex: '#7C4A27', darkHex: '#A26946' },
      music: { colorVar: '--color-music', textVar: '--color-text-music', lightHex: '#15803D', darkHex: '#1DB954' }
    };

    const token = categoryTokens[cat] || categoryTokens.movie;
    const isLightMode = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light';

    // For Pathd easter egg app modal, use the user's interface theme color
    const userProfileTheme = cat === 'app' ? getProfileTheme(effectiveColor) : null;
    const getContrastText = (hex: string): string => {
      const clean = hex.replace('#', '');
      if (clean.length !== 6) return '#0f172a';
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.58 ? '#0f172a' : '#ffffff';
    };

    // In light mode: use refined, subtle tint with high contrast border and soft studio shadow
    // In dark mode: use immersive neon glow with deep charcoal card
    const accentVar = userProfileTheme ? userProfileTheme.accent : `var(${token.colorVar})`;
    const textVar = userProfileTheme ? getContrastText(userProfileTheme.accent) : `var(${token.textVar})`;
    const activeHex = userProfileTheme ? userProfileTheme.accent : (isLightMode ? token.lightHex : token.darkHex);

    const bgGradient = isLightMode
      ? `linear-gradient(180deg, color-mix(in srgb, ${activeHex} 14%, #ffffff) 0%, #ffffff 260px)`
      : `linear-gradient(180deg, color-mix(in srgb, ${activeHex} 22%, #090d16) 0%, rgba(9, 13, 22, 0.98) 280px)`;

    const borderColor = isLightMode
      ? `color-mix(in srgb, ${activeHex} 30%, rgba(203, 213, 225, 0.8))`
      : `color-mix(in srgb, ${activeHex} 38%, transparent)`;

    const glowColor = isLightMode
      ? `color-mix(in srgb, ${activeHex} 15%, transparent)`
      : `color-mix(in srgb, ${activeHex} 28%, transparent)`;

    const modalBoxShadow = isLightMode
      ? `0 20px 45px -10px rgba(15, 23, 42, 0.12), 0 0 25px ${glowColor}`
      : `0 25px 60px rgba(0, 0, 0, 0.7), 0 0 35px ${glowColor}`;

    return {
      category: cat,
      accent: accentVar,
      text: textVar,
      border: borderColor,
      glow: glowColor,
      cssVariables: {
        '--accent-primary': accentVar,
        '--accent-secondary': accentVar,
        '--accent-hover': accentVar,
        '--border-color': borderColor,
        '--border-glow': glowColor,
        '--btn-glow': borderColor,
        '--btn-glow-hover': accentVar,
        '--accent-text': textVar,
        '--accent-text-hover': textVar,
        '--card-shadow': isLightMode ? `0 12px 30px -8px rgba(15, 23, 42, 0.08)` : `0 20px 50px -10px ${glowColor}`,
        '--scrollbar-thumb': isLightMode ? `color-mix(in srgb, ${activeHex} 45%, rgba(15, 23, 42, 0.18))` : borderColor,
        '--scrollbar-thumb-hover': accentVar,
        '--scrollbar-track': isLightMode ? `color-mix(in srgb, ${activeHex} 8%, rgba(0, 0, 0, 0.04))` : 'rgba(0, 0, 0, 0.25)'
      } as React.CSSProperties,
      modalStyles: {
        background: bgGradient,
        border: `1px solid ${borderColor}`,
        boxShadow: modalBoxShadow
      }
    };
  };

  const modalTheme = getModalTheme();
  const isCurrentLightMode = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light';

  if (!selectedItem) return null;
  
  return createPortal(
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          mouseDownOnBackdropRef.current = true;
        } else {
          mouseDownOnBackdropRef.current = false;
        }
      }}
      onMouseUp={(e) => {
        if (e.target === e.currentTarget && mouseDownOnBackdropRef.current) {
          onClose();
        }
        mouseDownOnBackdropRef.current = false;
      }}
      className="item-details-modal-overlay"
      style={{
        position: 'fixed',
        top: 0, left: 0, right: 0, bottom: 0,
        background: isCurrentLightMode ? 'rgba(15, 23, 42, 0.45)' : 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2000,
        ...modalTheme.cssVariables
      }}
    >
      {modalNotice && (
        <div
          onClick={(e) => { e.stopPropagation(); setModalNotice(null); }}
          role="alert"
          style={{
            position: 'fixed',
            top: '1.25rem',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 2500,
            maxWidth: 'calc(100vw - 2rem)',
            padding: '0.65rem 1rem',
            borderRadius: '12px',
            background: 'rgba(15, 23, 42, 0.96)',
            border: '1px solid rgba(239, 68, 68, 0.45)',
            color: '#f8fafc',
            fontSize: '0.84rem',
            fontWeight: 600,
            boxShadow: '0 12px 30px rgba(0, 0, 0, 0.45)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.6rem',
            cursor: 'pointer',
          }}
        >
          <span>{modalNotice}</span>
          <X size={14} style={{ opacity: 0.75, flexShrink: 0 }} />
        </div>
      )}
      <div
        className="glass-card item-details-modal-card"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          width: '650px',
          maxHeight: '90vh',
          padding: isEpisode ? '2rem' : '4rem 2rem 2rem 2rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.5rem',
          overflowY: isAnySubModalOpen ? 'hidden' : 'auto',
          textAlign: 'left',
          ...modalTheme.modalStyles,
          ...modalTheme.cssVariables
        }}
      >

              {/* Modal Header */}
              <div className="item-details-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem' }}>
                <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'center' }}>
                  {!isEpisode &&
                    !(
                      initialItem?.item_type === 'episode' ||
                      String(initialItem?.external_id || '').startsWith('tvm-ep-') ||
                      String(initialItem?.external_id || '').startsWith('cv_issue_') ||
                      String(initialItem?.external_id || '').startsWith('metron_issue_') ||
                      initialItem?.issue_number != null
                    ) &&
                    (onBack || historyStack.length > 0) && (
                    <button
                      type="button"
                      onClick={handleBackToParent}
                      className="btn-circle-action"
                      title={language === 'es' ? (isComicIssue ? 'Volver al volumen' : 'Volver a la serie') : (isComicIssue ? 'Back to volume' : 'Back to series')}
                      style={{
                        width: '34px',
                        height: '34px',
                        minWidth: '34px',
                        minHeight: '34px',
                        padding: 0,
                        borderRadius: '50%',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        cursor: 'pointer',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-tertiary)',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      <ArrowLeft size={18} />
                    </button>
                  )}

                  {isEpisode && epHeaderInfo ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                      {epHeaderInfo.seriesName && (
                        <div 
                          onClick={handleBackToParent}
                          style={{ 
                            fontSize: '0.9rem', 
                            fontWeight: 600, 
                            color: 'var(--accent-primary)', 
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            width: 'fit-content'
                          }}
                          title={language === 'es' 
                            ? (onBack || historyStack.length > 0 ? (isComicIssue ? 'Volver al volumen' : 'Volver a la serie') : (isComicIssue ? 'Ver volumen completo' : 'Ver serie completa')) 
                            : (onBack || historyStack.length > 0 ? (isComicIssue ? 'Back to volume' : 'Back to series') : (isComicIssue ? 'View full volume' : 'View full series'))
                          }
                        >
                          <ChevronLeft size={15} style={{ flexShrink: 0 }} />
                          <span>{epHeaderInfo.seriesName}</span>
                        </div>
                      )}

                      <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: '1.25' }}>
                        {epHeaderInfo.episodeName}
                      </h2>

                      <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                        {epHeaderInfo.seasonBadge && (
                          <span style={{
                            background: 'var(--bg-tertiary)',
                            border: '1px solid var(--border-color)',
                            borderRadius: '6px',
                            padding: '0.15rem 0.5rem',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            color: 'var(--text-secondary)'
                          }}>
                            {epHeaderInfo.seasonBadge}
                          </span>
                        )}

                        {avgRating && (
                          <span style={{ fontSize: '0.78rem', color: '#f59e0b', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.1rem' }}>
                            ★ {avgRating} / 5 ({ratings.length} {language === 'es' ? 'val.' : 'ratings'})
                          </span>
                        )}
                        {selectedItem.completed_at && (
                          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                            ✓ {language === 'es' ? 'Visto el: ' : 'Watched on: '}
                            {formatDate(new Date(selectedItem.completed_at))}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div>
                      {(() => {
                        const badgeLower = String(selectedItem?.badge || selectedItem?.custom_badge || '').toLowerCase();
                        const isDlcGame =
                          selectedItem?.item_type === 'game' &&
                          (['dlc', 'expansion', 'standalone_expansion'].includes(badgeLower) || Boolean((selectedItem as any)?.is_dlc));
                        const dlcParent = isDlcGame ? (gameRelations?.parent_game || (selectedItem as any)?.parent_game) : null;
                        if (!dlcParent || !dlcParent.title) return null;
                        return (
                          <div
                            onClick={() => handleOpenRelatedGame(dlcParent)}
                            style={{
                              fontSize: '0.9rem',
                              fontWeight: 600,
                              color: 'var(--accent-primary)',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              width: 'fit-content',
                              marginBottom: '0.25rem',
                            }}
                            title={language === 'es' ? 'Ver juego principal' : 'View main game'}
                          >
                            <ChevronLeft size={15} style={{ flexShrink: 0 }} />
                            <span>{dlcParent.title}</span>
                          </div>
                        );
                      })()}
                      <h2 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 700 }}>{selectedItem.title}</h2>
                      <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.3rem' }}>
                        {selectedItem?.item_type !== 'episode' && (
                          <span
                            className={selectedItem?.item_type === 'app' ? 'tag-badge' : `tag-badge tag-${selectedItem?.item_type || 'movie'}`}
                            style={{
                              fontSize: '0.7rem',
                              ...(selectedItem?.item_type === 'app'
                                ? {
                                    background: `color-mix(in srgb, ${modalTheme.accent} 16%, transparent)`,
                                    color: modalTheme.accent,
                                    border: `1px solid color-mix(in srgb, ${modalTheme.accent} 38%, transparent)`,
                                  }
                                : {}),
                            }}
                          >
                            {selectedItem?.item_type === 'app'
                              ? 'App'
                              : selectedItem?.item_type === 'comic'
                              ? (language === 'es' ? 'Cómic' : 'Comic')
                              : selectedItem?.item_type === 'manga'
                              ? 'Manga'
                              : t('media' + (selectedItem?.item_type || 'movie').charAt(0).toUpperCase() + (selectedItem?.item_type || 'movie').slice(1))}
                          </span>
                        )}

                        {avgRating && (
                          <span style={{ fontSize: '0.78rem', color: '#f59e0b', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.1rem' }}>
                            ★ {avgRating} / 5 ({ratings.length} {language === 'es' ? 'val.' : 'ratings'})
                          </span>
                        )}
                        {selectedItem.completed_at && (() => {
                          const itType = selectedItem.item_type;
                          const extIdStr = String(selectedItem.external_id || '');
                          const isMultiPart =
                            itType === 'series' ||
                            itType === 'anime' ||
                            itType === 'manga' ||
                            (itType === 'comic' && (Boolean(selectedItem.tracking_list_id) || extIdStr.startsWith('cv_vol_') || extIdStr.startsWith('metron_series_')));
                          if (isMultiPart) {
                            const userFinished = selectedItem.status === 'completed' || selectedItem.status === 'read';
                            const cachedMeta = extIdStr ? (getCachedSeries(`series_${extIdStr}`) || getCachedSeries(`${extIdStr}_metadata`) || getCachedSeries(`comic_vol_${extIdStr}`)) : null;
                            const rawPubStatus = String(cachedMeta?.status || selectedItem.series_status || selectedItem.status_meta || '').toLowerCase();
                            const isPubEnded =
                              rawPubStatus === 'ended' ||
                              rawPubStatus === 'finished' ||
                              rawPubStatus === 'canceled' ||
                              rawPubStatus === 'cancelled' ||
                              selectedItem.is_ended === true ||
                              cachedMeta?.is_ended === true;
                            if (!userFinished || !isPubEnded) return null;
                            return (
                              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                                ✓ {language === 'es' ? 'Terminado el: ' : 'Completed on: '}
                                {formatDate(new Date(selectedItem.completed_at))}
                              </span>
                            );
                          }
                          return (
                            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                              ✓ {itType === 'movie'
                                ? (language === 'es' ? 'Visto el: ' : 'Watched on: ')
                                : (language === 'es' ? 'Terminado el: ' : 'Completed on: ')
                              }
                              {formatDate(new Date(selectedItem.completed_at))}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  )}
                </div>

                <div className="item-details-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  {/* Report Media Button */}
                  {user && !isEpisode && !isPathdApp && (
                    <button
                      type="button"
                      onClick={() => openSubModal('report')}
                      className="btn-circle-action item-details-report-btn"
                      title={language === 'es' ? 'Reportar obra' : 'Report media'}
                      style={{
                        width: '34px',
                        height: '34px',
                        minWidth: '34px',
                        minHeight: '34px',
                        padding: 0,
                        borderRadius: '50%',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        cursor: 'pointer',
                        color: 'var(--text-secondary)',
                        border: '1px solid var(--border-color)',
                        background: 'transparent',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      <ShieldAlert size={17} />
                    </button>
                  )}

                  {/* Favorite button for all items */}
                  {user && selectedItem?.id && !isEpisode && !isPathdApp && (() => {
                    const isDlcOrExpansion = selectedItem?.item_type === 'game' && ['dlc', 'expansion'].includes(selectedItem?.badge || selectedItem?.custom_badge);
                    const isUnconsumed = !isDlcOrExpansion && ['plan_to_watch', 'plan_to_read', 'plan_to_play'].includes(selectedItem?.status);
                    const itemIsFavorite = Boolean(selectedItem?.is_favorite ?? isFavorite);
                    return (
                      <button
                        type="button"
                        disabled={isUnconsumed && !itemIsFavorite}
                        onClick={handleToggleFavoriteClick}
                        className={`btn-favorite-heart ${itemIsFavorite ? 'is-favorite' : ''}`}
                        title={isUnconsumed && !itemIsFavorite
                          ? (language === 'es' ? 'Empieza a consumir la obra para poder agregarla a favoritos' : 'Start consuming this item to add it to favorites')
                          : itemIsFavorite
                          ? (language === 'es' ? 'Quitar de favoritos' : 'Remove from Favorites')
                          : (language === 'es' ? 'Agregar a favoritos' : 'Add to Favorites')
                        }
                        style={{
                          width: '34px',
                          height: '34px',
                          minWidth: '34px',
                          minHeight: '34px',
                          flexShrink: 0,
                          cursor: (isUnconsumed && !itemIsFavorite) ? 'not-allowed' : 'pointer',
                          opacity: (isUnconsumed && !itemIsFavorite) ? 0.4 : 1,
                          color: itemIsFavorite ? 'var(--color-user, #F472B6)' : 'var(--text-secondary)',
                          border: itemIsFavorite ? '1px solid var(--color-user, #F472B6)' : '1px solid var(--border-color)',
                          background: itemIsFavorite ? 'rgba(244, 114, 182, 0.12)' : 'rgba(255, 255, 255, 0.05)',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        <Heart size={18} fill={itemIsFavorite ? 'var(--color-user, #F472B6)' : 'none'} />
                      </button>
                    );
                  })()}

                  {/* Button + (Add to Shelf / Follow) */}
                  {user && !isEpisode && (() => {
                    const isExplicitlyAdded = Boolean(selectedItem?.id && selectedItem?.custom_badge !== 'from_guide');
                    return (
                    <div style={{ position: 'relative' }}>
                      <button
                        type="button"
                        onClick={async () => {
                          if (isExplicitlyAdded) {
                            if (isPathdApp) {
                              await handleRemoveFromShelf(false);
                              return;
                            }
                            const hasProgress = (selectedItem.status !== 'plan_to_watch' && 
                                                selectedItem.status !== 'plan_to_play' && 
                                                selectedItem.status !== 'plan_to_read' && 
                                                selectedItem.status !== 'untracked' && 
                                                Boolean(selectedItem.status || selectedItem.completed_at || selectedItem.last_seen_episode || selectedItem.rating || selectedItem.consumption_count > 0 || selectedItem.total_time_spent > 0 || (episodes && episodes.some((ep: any) => ep.is_completed)) || Object.values(globalProgress).some(Boolean))) ||
                                                (consumptionHistory && consumptionHistory.length > 0);
                            if (!hasProgress) {
                              await handleRemoveFromShelf(true);
                            } else {
                              openSubModal('remove_shelf');
                            }
                          } else {
                            handleAddToShelf();
                          }
                        }}
                        className="btn-circle-action"
                        title={isExplicitlyAdded 
                          ? (language === 'es' ? 'Quitar' : 'Remove')
                          : (language === 'es' ? 'Agregar' : 'Add')
                        }
                        style={{
                          width: '34px',
                          height: '34px',
                          minWidth: '34px',
                          minHeight: '34px',
                          padding: 0,
                          borderRadius: '50%',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          border: '1px solid',
                          background: isExplicitlyAdded ? (isPathdApp ? modalTheme.accent : `var(--color-${selectedItem.item_type || 'movie'})`) : 'var(--bg-tertiary)',
                          borderColor: isExplicitlyAdded ? (isPathdApp ? modalTheme.accent : `var(--color-${selectedItem.item_type || 'movie'})`) : 'var(--border-color)',
                          color: isExplicitlyAdded ? (isPathdApp ? modalTheme.text : `var(--color-text-${selectedItem.item_type || 'movie'})`) : 'var(--text-primary)',
                          cursor: 'pointer',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        {isExplicitlyAdded ? <Bookmark size={18} fill="currentColor" /> : <BookmarkPlus size={18} />}
                      </button>
                    </div>
                    );
                  })()}
                </div>
              </div>

              {/* Modal Close button */}
              <button
                type="button"
                onClick={() => onClose()}
                className="item-details-close-btn"
                title={language === 'es' ? 'Cerrar' : 'Close'}
                style={{
                  position: 'absolute',
                  top: '1.25rem',
                  right: '1.25rem',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  padding: '0.25rem',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zIndex: 10
                }}
              >
                <X size={20} />
              </button>

              {/* Modal Body Info */}
              <div className="item-details-body-layout" style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
                {selectedItem.image_url && (
                    <div
                      className="item-details-cover-container"
                      style={{
                        position: 'relative',
                        width: '130px',
                        height: '190px',
                        borderRadius: '8px',
                        overflow: 'hidden'
                      }}
                    >
                      <img
                        src={isPathdApp ? '/pathd-poster.svg' : selectedItem.image_url}
                        alt={selectedItem.title}
                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        onClick={() => {
                          if (shouldBlurEpisodeCover) {
                            setIsEpisodeCoverRevealed(true);
                          } else {
                            setZoomedImage(isPathdApp ? '/pathd-poster.svg' : selectedItem.image_url);
                          }
                        }}
                        style={{ 
                          width: '100%', height: '100%',
                          objectFit: 'cover',
                          borderRadius: '8px', 
                          cursor: shouldBlurEpisodeCover ? 'pointer' : 'zoom-in', 
                          boxShadow: '0 5px 15px rgba(0,0,0,0.3)',
                          filter: shouldBlurEpisodeCover ? 'blur(16px)' : 'none',
                          transform: shouldBlurEpisodeCover ? 'scale(1.08)' : 'scale(1)',
                          transition: 'filter 0.3s ease, transform 0.3s ease'
                        }}
                      />
                      {shouldBlurEpisodeCover && (
                        <div
                          onClick={() => setIsEpisodeCoverRevealed(true)}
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
                            gap: '0.4rem',
                            padding: '0.5rem',
                            textAlign: 'center',
                            cursor: 'pointer',
                            background: 'rgba(0, 0, 0, 0.45)',
                            backdropFilter: 'blur(2px)',
                            color: '#fff',
                            zIndex: 2,
                            borderRadius: '8px',
                            userSelect: 'none'
                          }}
                          title={language === 'es' ? 'Haz clic para revelar la portada' : 'Click to reveal cover'}
                        >
                          <div style={{
                            background: 'rgba(0, 0, 0, 0.65)',
                            borderRadius: '50%',
                            width: '34px',
                            height: '34px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 4px 10px rgba(0,0,0,0.5)',
                            border: '1px solid rgba(255,255,255,0.2)'
                          }}>
                            <Eye size={17} />
                          </div>
                          <span style={{
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            textShadow: '0 2px 4px rgba(0,0,0,0.9)',
                            lineHeight: 1.2
                          }}>
                            {language === 'es' ? 'Revelar portada' : 'Reveal cover'}
                          </span>
                        </div>
                      )}
                      {selectedItem.image_url && selectedItem.image_url.includes('489599849927-2ee91cede3ba') && !shouldBlurEpisodeCover && (
                        <div style={{
                          position: 'absolute', top: 0, left: 0, width: '100%', height: '52%',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          padding: '0.5rem', textAlign: 'center', pointerEvents: 'none',
                          background: 'linear-gradient(to bottom, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.4) 80%, transparent 100%)',
                          boxSizing: 'border-box', borderRadius: '8px 8px 0 0'
                        }}>
                          <span style={{
                            color: '#ffffff', fontSize: '0.8rem', fontWeight: 700, lineHeight: '1.2',
                            textShadow: '0 2px 6px rgba(0,0,0,0.9)', letterSpacing: '0.02em',
                            display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden'
                          }}>
                            {selectedItem.title}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                
                <div className="item-details-info-column" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem', minWidth: '250px' }}>
                  {/* Description info */}
                  {(() => {
                    const parseNotes = (notes: string) => {
                      try {
                        if (notes.startsWith('{')) return JSON.parse(notes);
                      } catch(e){}
                      return { description: notes, sub_items: [] };
                    };
                    const stripHtml = (html: string) => {
                      if (!html) return '';
                      const clean = html.replace(/<[^>]*>/g, '');
                      const txt = document.createElement('textarea');
                      txt.innerHTML = clean;
                      return txt.value;
                    };

                    if (isLoadingMetadata) {
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '0.25rem 0' }}>
                          <div>
                            <h5 style={{ margin: '0 0 0.4rem 0', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Descripción:' : 'Description:'}</h5>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                              <div className="skeleton" style={{ height: '0.85rem', width: '100%' }}></div>
                              <div className="skeleton" style={{ height: '0.85rem', width: '92%' }}></div>
                              <div className="skeleton" style={{ height: '0.85rem', width: '95%' }}></div>
                              {selectedItem.genres && <p style={{ margin: '0 0 0.5rem 0' }}><strong>{language === 'es' ? 'Géneros' : 'Genres'}:</strong> {selectedItem.genres}</p>}
                            </div>
                          </div>
                          <div>
                            <h5 style={{ margin: '0 0 0.4rem 0', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Fecha de lanzamiento:' : 'Release Date:'}</h5>
                            <div className="skeleton" style={{ height: '0.9rem', width: '130px' }}></div>
                          </div>
                        </div>
                      );
                    }

                    const notes = parseNotes(selectedItem.custom_notes || '');
                    const rawOriginalDesc = isPathdApp
                      ? (language === 'es'
                          ? 'Pathd es tu espacio para organizar, seguir y descubrir películas, series, anime, libros, cómics, mangas y videojuegos, además de crear y explorar guías de la comunidad. ¡Muchas gracias por usar Pathd y ser parte de esto!'
                          : 'Pathd is your space to organize, track, and discover movies, TV shows, anime, books, comics, manga, and video games, plus create and explore community guides. Thank you so much for using Pathd and being part of this!')
                      : stripHtml(notes.description || selectedItem.description || initialItem.description || '');
                    let cleanText = rawOriginalDesc;
                    const isTranslatedView = !showOriginalDesc && translatedDesc;
                    if (isTranslatedView) {
                      cleanText = stripHtml(translatedDesc);
                    }
                    
                    const shouldTruncate = cleanText.length > 180 && !(isPathdApp && (typeof window === 'undefined' || window.innerWidth > 768));
                    const displayedText = shouldTruncate && !descExpanded
                      ? cleanText.slice(0, 180).replace(/\.\.\.$/, '') + '...'
                      : cleanText;

                    return (
                      <div className="item-details-desc-meta-wrap" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                        {cleanText && (
                          <div style={{ overflow: 'hidden' }}>
                            <h5 style={{ margin: '0 0 0.25rem 0', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Descripción:' : 'Description:'}</h5>
                            {descExpanded && shouldTruncate ? (
                              <div
                                style={{
                                  maxHeight: '160px',
                                  overflowY: 'auto',
                                  WebkitOverflowScrolling: 'touch',
                                  paddingRight: '0.25rem',
                                  fontSize: '0.88rem',
                                  color: 'var(--text-primary)',
                                  lineHeight: '1.45',
                                  whiteSpace: 'pre-wrap',
                                }}
                              >
                                {displayedText}
                              </div>
                            ) : (
                              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-primary)', lineHeight: '1.4' }}>
                                {displayedText}
                                {shouldTruncate && (
                                  <button
                                    onClick={() => setDescExpanded(true)}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: 'var(--accent-primary)',
                                      cursor: 'pointer',
                                      fontWeight: 600,
                                      fontSize: '0.82rem',
                                      marginLeft: '0.4rem',
                                      padding: 0
                                    }}
                                  >
                                    {language === 'es' ? 'Leer más' : 'Read more'}
                                  </button>
                                )}
                              </p>
                            )}

                            {((descExpanded && shouldTruncate) || (user && !isPathdApp && (!showOriginalDesc || shouldShowTranslateButton(rawOriginalDesc, language)))) && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.45rem', flexWrap: 'wrap' }}>
                                {user && !isPathdApp && (!showOriginalDesc || shouldShowTranslateButton(rawOriginalDesc, language)) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (showOriginalDesc) {
                                        handleTranslateDescription(notes.description || selectedItem.description || initialItem.description || '');
                                      } else {
                                        setShowOriginalDesc(true);
                                      }
                                    }}
                                    disabled={isTranslating}
                                    style={{
                                      background: 'transparent',
                                      border: '1px solid var(--border-color)',
                                      borderRadius: '4px',
                                      color: !showOriginalDesc ? 'var(--accent-primary)' : 'var(--text-secondary)',
                                      cursor: isTranslating ? 'wait' : 'pointer',
                                      fontWeight: 500,
                                      fontSize: '0.75rem',
                                      padding: '0.2rem 0.5rem',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '0.3rem',
                                      opacity: isTranslating ? 0.7 : 1
                                    }}
                                  >
                                    <Languages size={12} />
                                    {isTranslating
                                      ? (language === 'es' ? 'Traduciendo...' : 'Translating...')
                                      : (showOriginalDesc
                                          ? (language === 'es' ? 'Traducir' : 'Translate')
                                          : (language === 'es' ? 'Ver original' : 'Show original'))
                                    }
                                  </button>
                                )}
                                {descExpanded && shouldTruncate && (
                                  <button
                                    type="button"
                                    onClick={() => setDescExpanded(false)}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: 'var(--accent-primary)',
                                      cursor: 'pointer',
                                      fontWeight: 600,
                                      fontSize: '0.82rem',
                                      padding: 0
                                    }}
                                  >
                                    {language === 'es' ? 'Leer menos' : 'Read less'}
                                  </button>
                                )}
                              </div>
                            )}

                            {(() => {
                              const secondaryDesc = getSecondaryDescriptionSource(selectedItem, notes);
                              if (!secondaryDesc) return null;
                              return (
                                <div style={{ marginTop: '0.4rem', fontSize: '0.78rem', color: 'var(--text-muted)', fontStyle: 'italic', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                                  <span>
                                    {language === 'es' ? '* Descripción provista por ' : '* Description provided by '}
                                    {secondaryDesc.url ? (
                                      <a href={secondaryDesc.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
                                        {secondaryDesc.name}
                                      </a>
                                    ) : (
                                      <span style={{ fontWeight: 500, color: 'var(--text-secondary)' }}>{secondaryDesc.name}</span>
                                    )}
                                  </span>
                                </div>
                              );
                            })()}
                          </div>
                        )}
                        <div className="item-details-date-row" style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap' }}>
                          {(() => {
                            const bestRawDate = preferMoreSpecificDate(selectedItem.release_date, notes.release_date);
                            const formattedDate = formatReleaseDate(bestRawDate);
                            if (!formattedDate) return null;
                            return (
                              <div>
                                <h5 style={{ margin: '0 0 0.25rem 0', color: 'var(--text-secondary)' }}>
                                  {language === 'es' ? 'Fecha de lanzamiento:' : 'Release Date:'}
                                </h5>
                                <span style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                                  {formattedDate}
                                </span>
                              </div>
                            );
                          })()}
                          {selectedItem.item_type === 'movie' && (selectedItem.total_pages || selectedItem.page_count) && (
                            <div>
                              <h5 style={{ margin: '0 0 0.25rem 0', color: 'var(--text-secondary)' }}>
                                {language === 'es' ? 'Duración:' : 'Duration:'}
                              </h5>
                              <span style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                                {(() => { const m = selectedItem.total_pages || selectedItem.page_count; const h = Math.floor(m / 60); const mins = m % 60; return h > 0 ? `${h}h ${mins > 0 ? `${String(mins).padStart(2, '0')}m` : ''}` : `${mins}m`; })()}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Unified Review section (Stars + optional text commentary + Guardar) */}
                  {user && (isItemTracked || isPathdApp || Boolean((itemReviews || []).some((r: any) => r.user_id === user?.id && !r.parent_id && r.rating !== null && r.rating !== undefined))) && (
                    <div className="item-details-mobile-fullwidth">
                      {(() => {
                        const myRootReview = (itemReviews || []).find((r: any) => r.user_id === user?.id && !r.parent_id && r.rating !== null && r.rating !== undefined);
                        const hasExistingReview = Boolean(myRootReview && ((myRootReview.rating && myRootReview.rating > 0) || (myRootReview.content && myRootReview.content.trim())));

                        return (
                          <RootReviewEditor
                            initialRating={userRating}
                            initialReview={userComment}
                            initialIsSpoiler={Boolean(myRootReview?.is_spoiler ?? userIsSpoiler)}
                            onSave={handleSaveReview}
                            onDelete={handleDeleteComment}
                            hasExistingReview={hasExistingReview}
                            isSaving={isSavingReview}
                            isItemTracked={isItemTracked || isPathdApp}
                            isEpisode={isEpisode}
                            user={user}
                            language={language}
                          />
                        );
                      })()}

                      {/* Pathd Easter Egg rating feedback / gift */}
                      {isPathdApp && userRating > 0 && (() => {
                        const suggestionsCard = (
                          <div style={{
                            marginTop: '0.75rem',
                            padding: '0.85rem 1rem',
                            borderRadius: '10px',
                            background: 'rgba(245, 158, 11, 0.08)',
                            border: '1px solid rgba(245, 158, 11, 0.28)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.35rem',
                            fontSize: '0.85rem',
                            color: 'var(--text-primary)',
                          }}>
                            <span style={{ fontWeight: 600 }}>
                              {language === 'es'
                                ? '¿Qué podemos mejorar? Nos encantaría leer tu sugerencia:'
                                : 'What can we improve? We would love to hear your feedback:'}
                            </span>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                              <a
                                href="mailto:support@pathd.net"
                                style={{ color: 'var(--accent-primary, #f59e0b)', fontWeight: 600, textDecoration: 'none' }}
                              >
                                support@pathd.net
                              </a>
                              <CopyEmailButton email="support@pathd.net" />
                            </div>
                          </div>
                        );

                        if (userRating <= 2.5) {
                          return suggestionsCard;
                        }

                        const isAlreadyPremium = Boolean(user.is_pro || user.is_vip || user.is_admin);
                        const alreadyClaimed = Boolean(user.claimed_easter_egg_premium || pathdGiftClaimed);

                        if (alreadyClaimed) {
                          return (
                            <>
                              <div style={{
                                marginTop: '0.75rem',
                                padding: '0.8rem 1rem',
                                borderRadius: '10px',
                                background: 'rgba(16, 185, 129, 0.1)',
                                border: '1px solid rgba(16, 185, 129, 0.3)',
                                fontSize: '0.85rem',
                                color: '#34d399',
                                fontWeight: 600,
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.45rem',
                              }}>
                                <CheckCircle size={16} />
                                <span>
                                  {language === 'es'
                                    ? 'Ya canjeaste tu mes de regalo de Pathd Premium.'
                                    : 'You already claimed your free month of Pathd Premium.'}
                                </span>
                              </div>
                              {suggestionsCard}
                            </>
                          );
                        }

                        if (isAlreadyPremium) {
                          return (
                            <>
                              <div style={{
                                marginTop: '0.75rem',
                                padding: '0.8rem 1rem',
                                borderRadius: '10px',
                                background: 'rgba(245, 158, 11, 0.08)',
                                border: '1px solid rgba(245, 158, 11, 0.25)',
                                fontSize: '0.85rem',
                                color: 'var(--text-secondary)',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.45rem',
                              }}>
                                <Crown size={15} color="#f59e0b" />
                                <span>
                                  {language === 'es'
                                    ? '¡Gracias por apoyarnos siendo Premium!'
                                    : 'Thank you for supporting us as a Premium member!'}
                                </span>
                              </div>
                              {suggestionsCard}
                            </>
                          );
                        }

                        return (
                          <>
                            <div style={{
                              marginTop: '0.75rem',
                              padding: '0.9rem 1rem',
                              borderRadius: '10px',
                              background: 'rgba(245, 158, 11, 0.1)',
                              border: '1px solid rgba(245, 158, 11, 0.35)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.6rem',
                            }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                                <Sparkles size={16} color="#f59e0b" />
                                <span>
                                  {language === 'es'
                                    ? '¡Gracias por tu apoyo! Tenés 1 mes de Pathd Premium de regalo.'
                                    : 'Thanks for your support! You unlocked 1 free month of Pathd Premium.'}
                                </span>
                              </div>
                              <button
                                type="button"
                                disabled={pathdGiftLoading}
                                onClick={async () => {
                                  setPathdGiftLoading(true);
                                  setPathdGiftError(null);
                                  try {
                                    await apiClient.post('/users/me/claim-pathd-gift');
                                    setPathdGiftClaimed(true);
                                    await refreshProfile();
                                  } catch (err: any) {
                                    setPathdGiftError(
                                      err?.response?.data?.detail ||
                                        (language === 'es' ? 'No se pudo activar el regalo.' : 'Could not claim gift.')
                                    );
                                  } finally {
                                    setPathdGiftLoading(false);
                                  }
                                }}
                                style={{
                                  alignSelf: 'flex-start',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.45rem',
                                  padding: '0.5rem 1rem',
                                  borderRadius: '8px',
                                  border: 'none',
                                  background: '#f59e0b',
                                  color: '#111827',
                                  fontWeight: 700,
                                  fontSize: '0.84rem',
                                  cursor: pathdGiftLoading ? 'wait' : 'pointer',
                                  opacity: pathdGiftLoading ? 0.7 : 1,
                                }}
                              >
                                {pathdGiftLoading ? <Loader2 size={15} className="spin" /> : <Crown size={15} />}
                                <span>
                                  {language === 'es'
                                    ? 'Canjear 1 mes de regalo de Premium'
                                    : 'Claim 1 free month of Premium'}
                                </span>
                              </button>
                              {pathdGiftError && (
                                <span style={{ fontSize: '0.78rem', color: '#f87171' }}>{pathdGiftError}</span>
                              )}
                            </div>
                            {suggestionsCard}
                          </>
                        );
                      })()}
                    </div>
                  )}

                  {/* Favorite toggler moved to 3-dots menu */}

                  {/* Modern & Comfortable Pages / Chapters Read Picker for books, mangas and comic issues */}
                  {((!isEpisode && selectedItem && selectedItem.item_type === 'book') || isComicIssue) && (() => {
                    const isMangaItem = !isEpisode && selectedItem?.item_type === 'manga';
                    const isRead = selectedItem.status === 'read' || (isComicIssue && isEpisodeCompleted);
                    const isReadingOrDropped = ['reading', 'dropped'].includes(selectedItem.status) || (isComicIssue && !isRead && selectedItem.status);

                    if (!isRead && !isReadingOrDropped) {
                      return null;
                    }

                    const rawCurrentPages = typeof pagesReadVal === 'number' ? pagesReadVal : 0;
                    const currentPages = isMangaItem && rawCurrentPages >= 10000 ? (rawCurrentPages % 10000) : rawCurrentPages;
                    const apiMangaChaps = isMangaItem ? (Number(selectedItem.chapters) || Number((mangaRelations as any)?.chapters) || 0) : 0;
                    const rawMaxPages = (typeof totalPagesVal === 'number' && totalPagesVal > 0) ? totalPagesVal : 0;
                    const maxPages = isMangaItem
                      ? (apiMangaChaps > 0 ? apiMangaChaps : (rawMaxPages >= 10000 ? (rawMaxPages % 10000) : rawMaxPages))
                      : rawMaxPages;
                    const unitText = isMangaItem ? (language === 'es' ? 'caps' : 'chs') : (language === 'es' ? 'págs' : 'pages');

                    const handleTotalPagesBlur = () => {
                      handleSaveTotalPages();
                    };

                    if (isRead) {
                      // When completed / read: show dedicated Total Pages / Total Chapters field
                      return (
                        <div style={{
                          marginTop: '0.6rem',
                          padding: '0.65rem 0.9rem',
                          background: 'rgba(255, 255, 255, 0.03)',
                          border: '1px solid var(--border-color)',
                          borderRadius: '10px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '0.5rem'
                        }}>
                          <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <BookOpen size={15} color="var(--accent-primary)" />
                            {isMangaItem
                              ? (language === 'es' ? 'Capítulos totales:' : 'Total chapters:')
                              : (language === 'es' ? 'Páginas totales:' : 'Total pages:')}
                          </span>

                          <div
                            onClick={() => {
                              if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                                openSubModal('progress_picker', 'total_pages');
                              }
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              background: 'var(--bg-secondary)',
                              border: '1px solid var(--border-color)',
                              borderRadius: '6px',
                              padding: '0.25rem 0.55rem',
                              gap: '0.3rem',
                              cursor: (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'pointer' : 'default'
                            }}
                          >
                            <input
                              type="number"
                              min={0}
                              max={isMangaItem && apiMangaChaps > 0 ? apiMangaChaps : 99999}
                              disabled={!user}
                              readOnly={typeof window !== 'undefined' && window.innerWidth <= 768}
                              value={maxPages > 0 ? maxPages : totalPagesVal}
                              placeholder={isMangaItem ? (language === 'es' ? 'Ej: 200' : 'Ex: 200') : (language === 'es' ? 'Ej: 320' : 'Ex: 320')}
                              onFocus={(e) => {
                                if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                                  e.target.blur();
                                  openSubModal('progress_picker', 'total_pages');
                                  return;
                                }
                                if (totalPagesVal === 0) setTotalPagesVal('');
                              }}
                              onChange={(e) => {
                                let val: number | '' = e.target.value === '' ? '' : parseInt(e.target.value) || 0;
                                if (typeof val === 'number' && isMangaItem && apiMangaChaps > 0 && val > apiMangaChaps) {
                                  val = apiMangaChaps;
                                }
                                setTotalPagesVal(val);
                              }}
                              onBlur={handleTotalPagesBlur}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  handleTotalPagesBlur();
                                  (e.target as HTMLInputElement).blur();
                                }
                              }}
                              style={{
                                width: '68px',
                                textAlign: 'center',
                                background: 'transparent',
                                border: 'none',
                                color: (maxPages > 0 || totalPagesVal) ? 'var(--text-primary)' : 'var(--text-muted)',
                                fontWeight: 700,
                                fontSize: '0.9rem',
                                outline: 'none',
                                padding: 0,
                                cursor: (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'pointer' : 'text'
                              }}
                            />
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                              {unitText}
                            </span>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div style={{
                        marginTop: '0.6rem',
                        padding: '0.65rem 0.9rem',
                        background: 'rgba(255, 255, 255, 0.03)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '10px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.5rem'
                      }}>
                        {/* Main row: Label + [ Pages/Chapters Read ] / [ Total Pages/Chapters ] */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                          <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <BookOpen size={15} color="var(--accent-primary)" />
                            {isMangaItem
                              ? (language === 'es' ? 'Capítulos leídos:' : 'Chapters read:')
                              : (language === 'es' ? 'Páginas leídas:' : 'Pages read:')}
                          </span>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            {/* Current Pages/Chapters Input Box */}
                            <div
                              onClick={() => {
                                if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                                  openSubModal('progress_picker', 'pages_read');
                                }
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                background: 'var(--bg-secondary)',
                                border: '1px solid var(--border-color)',
                                borderRadius: '6px',
                                padding: '0.25rem 0.55rem',
                                gap: '0.25rem',
                                cursor: (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'pointer' : 'default'
                              }}
                            >
                              <input
                                type="number"
                                min={0}
                                max={maxPages > 0 ? maxPages : 99999}
                                disabled={!user}
                                readOnly={typeof window !== 'undefined' && window.innerWidth <= 768}
                                value={currentPages === 0 ? (pagesReadVal === '' ? '' : 0) : currentPages}
                                placeholder="0"
                                onFocus={(e) => {
                                  if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                                    e.target.blur();
                                    openSubModal('progress_picker', 'pages_read');
                                    return;
                                  }
                                  if (pagesReadVal === 0) setPagesReadVal('');
                                }}
                                onChange={(e) => {
                                  const val = e.target.value === '' ? '' : parseInt(e.target.value) || 0;
                                  if (typeof val === 'number') {
                                    handleUpdatePages(val);
                                  } else {
                                    setPagesReadVal('');
                                  }
                                }}
                                onBlur={() => {
                                  if (pagesReadVal === '') handleUpdatePages(0);
                                }}
                                onWheel={(e) => {
                                  if (user) {
                                    handleUpdatePages(currentPages + (e.deltaY < 0 ? 1 : -1));
                                  }
                                }}
                                style={{
                                  width: '60px',
                                  textAlign: 'center',
                                  background: 'transparent',
                                  border: 'none',
                                  color: 'var(--text-primary)',
                                  fontWeight: 700,
                                  fontSize: '0.9rem',
                                  outline: 'none',
                                  padding: 0,
                                  cursor: (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'pointer' : 'text'
                                }}
                              />
                            </div>

                            <span style={{ fontWeight: 700, color: 'var(--text-muted)' }}>/</span>

                            {/* Total Pages/Chapters Input Box (Editable if needed) */}
                            <div
                              onClick={() => {
                                if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                                  openSubModal('progress_picker', 'total_pages');
                                }
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                background: 'var(--bg-secondary)',
                                border: '1px solid var(--border-color)',
                                borderRadius: '6px',
                                padding: '0.25rem 0.55rem',
                                gap: '0.25rem',
                                cursor: (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'pointer' : 'default'
                              }}
                            >
                              <input
                                type="number"
                                min={0}
                                max={isMangaItem && apiMangaChaps > 0 ? apiMangaChaps : 99999}
                                disabled={!user}
                                readOnly={typeof window !== 'undefined' && window.innerWidth <= 768}
                                value={maxPages > 0 ? maxPages : totalPagesVal}
                                placeholder={language === 'es' ? 'Total' : 'Total'}
                                onFocus={(e) => {
                                  if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                                    e.target.blur();
                                    openSubModal('progress_picker', 'total_pages');
                                    return;
                                  }
                                  if (totalPagesVal === 0) setTotalPagesVal('');
                                }}
                                onChange={(e) => {
                                  let val: number | '' = e.target.value === '' ? '' : parseInt(e.target.value) || 0;
                                  if (typeof val === 'number' && isMangaItem && apiMangaChaps > 0 && val > apiMangaChaps) {
                                    val = apiMangaChaps;
                                  }
                                  setTotalPagesVal(val);
                                }}
                                onBlur={handleTotalPagesBlur}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    handleTotalPagesBlur();
                                    (e.target as HTMLInputElement).blur();
                                  }
                                }}
                                style={{
                                  width: '60px',
                                  textAlign: 'center',
                                  background: 'transparent',
                                  border: 'none',
                                  color: (maxPages > 0 || totalPagesVal) ? 'var(--text-primary)' : 'var(--text-muted)',
                                  fontWeight: 700,
                                  fontSize: '0.9rem',
                                  outline: 'none',
                                  padding: 0,
                                  cursor: (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'pointer' : 'text'
                                }}
                              />
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                                {unitText}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Clean & Comfortable Hours and Minutes Picker */}
                  {!isCosmeticDlc && selectedItem && ( 
                    (!isEpisode && selectedItem.item_type === 'game' && ['completed', 'playing', 'dropped', 'endless'].includes(selectedItem.status)) || 
                    (!isEpisode && selectedItem.item_type === 'movie' && ['watching', 'dropped'].includes(selectedItem.status)) ||
                    (isEpisode && !isComicIssue && (['watching', 'dropped'].includes(selectedItem.status) || (hasInteractedWithTime && (selectedItem.status === 'completed' || isEpisodeCompleted))))
                  ) && (() => {
                    const currentTotalMins = typeof pagesReadVal === 'number' ? pagesReadVal : 0;
                    const currentHours = Math.floor(currentTotalMins / 60);
                    const currentMinutes = currentTotalMins % 60;
                    const maxDurationMins = selectedItem.total_pages || selectedItem.runtime || selectedItem.page_count || (isEpisode && !isComicIssue ? 45 : 0);

                    const handleHoursChange = (h: number) => {
                      const validH = Math.max(0, isNaN(h) ? 0 : h);
                      updateDuration(validH * 60 + currentMinutes);
                    };

                    const handleMinutesChange = (m: number) => {
                      let validM = isNaN(m) ? 0 : m;
                      if (validM >= 60) {
                        updateDuration((currentHours + Math.floor(validM / 60)) * 60 + (validM % 60));
                      } else if (validM < 0) {
                        updateDuration(Math.max(0, currentHours * 60 + validM));
                      } else {
                        updateDuration(currentHours * 60 + validM);
                      }
                    };

                    return (
                      <div style={{
                        marginTop: '0.6rem',
                        padding: '0.65rem 0.9rem',
                        background: 'rgba(255, 255, 255, 0.03)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '10px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.5rem'
                      }}>
                        {/* Main row: Label + [ HH ] h : [ MM ] min (or decimal hours for games) + Total Duration */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <Clock size={15} color="var(--accent-primary)" />
                              {(selectedItem.item_type === 'movie' || isEpisode) 
                                ? (language === 'es' ? 'Tiempo visto:' : 'Time watched:')
                                : (language === 'es' ? 'Horas jugadas:' : 'Hours played:')}
                            </span>
                            {!isEpisode && selectedItem.item_type === 'game' && (
                              <div
                                role="group"
                                aria-label={language === 'es' ? 'Formato de tiempo' : 'Time format'}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  background: 'var(--bg-secondary)',
                                  border: '1px solid var(--border-color)',
                                  borderRadius: '6px',
                                  padding: '1px',
                                  fontSize: '0.7rem',
                                  fontWeight: 600,
                                }}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setGameTimeFormat('hm');
                                    setDecimalHoursDraft(null);
                                    try { localStorage.setItem('pathd_game_time_format_v1', 'hm'); } catch {}
                                  }}
                                  style={{
                                    border: 'none',
                                    borderRadius: '5px',
                                    padding: '0.15rem 0.4rem',
                                    cursor: 'pointer',
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    background: gameTimeFormat === 'hm' ? 'var(--color-game, var(--accent-primary))' : 'transparent',
                                    color: gameTimeFormat === 'hm' ? 'var(--color-text-game, #ffffff)' : 'var(--text-muted)',
                                    transition: 'all 0.15s ease',
                                  }}
                                >
                                  h:m
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setGameTimeFormat('decimal');
                                    setDecimalHoursDraft(null);
                                    try { localStorage.setItem('pathd_game_time_format_v1', 'decimal'); } catch {}
                                  }}
                                  title={language === 'es' ? 'Solo horas con decimales (ej. 105.3h como en Steam)' : 'Decimal hours (e.g. 105.3h like Steam)'}
                                  style={{
                                    border: 'none',
                                    borderRadius: '5px',
                                    padding: '0.15rem 0.4rem',
                                    cursor: 'pointer',
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    background: gameTimeFormat === 'decimal' ? 'var(--color-game, var(--accent-primary))' : 'transparent',
                                    color: gameTimeFormat === 'decimal' ? 'var(--color-text-game, #ffffff)' : 'var(--text-muted)',
                                    transition: 'all 0.15s ease',
                                  }}
                                >
                                  0.0h
                                </button>
                              </div>
                            )}
                          </div>

                          {!isEpisode && selectedItem.item_type === 'game' && gameTimeFormat === 'decimal' ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                background: 'var(--bg-secondary)',
                                border: '1px solid var(--border-color)',
                                borderRadius: '6px',
                                padding: '0.25rem 0.55rem',
                                gap: '0.3rem'
                              }}>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  disabled={!user}
                                  value={
                                    decimalHoursDraft !== null
                                      ? decimalHoursDraft
                                      : Number((currentTotalMins / 60).toFixed(1)).toString()
                                  }
                                  onChange={(e) => {
                                    const raw = e.target.value.replace(',', '.');
                                    if (!/^\d*\.?\d{0,2}$/.test(raw)) return;
                                    setDecimalHoursDraft(raw);
                                    const parsed = parseFloat(raw);
                                    if (!isNaN(parsed) && parsed >= 0) {
                                      updateDuration(Math.round(parsed * 60));
                                    } else if (raw === '') {
                                      updateDuration(0);
                                    }
                                  }}
                                  onBlur={() => setDecimalHoursDraft(null)}
                                  onWheel={(e) => {
                                    if (user) {
                                      setDecimalHoursDraft(null);
                                      const nextMins = Math.max(0, currentTotalMins + (e.deltaY < 0 ? 6 : -6));
                                      updateDuration(nextMins);
                                    }
                                  }}
                                  placeholder="0.0"
                                  style={{
                                    width: '68px',
                                    textAlign: 'center',
                                    background: 'transparent',
                                    border: 'none',
                                    color: 'var(--text-primary)',
                                    fontWeight: 700,
                                    fontSize: '0.9rem',
                                    outline: 'none',
                                    padding: 0,
                                  }}
                                />
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>h</span>
                              </div>
                            </div>
                          ) : (
                          <div
                            onClick={() => {
                              if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                                openSubModal('progress_picker', 'time');
                              }
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.4rem',
                              cursor: (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'pointer' : 'default'
                            }}
                          >
                            {/* Hours Input Box */}
                            <div style={{
                              display: 'flex',
                              alignItems: 'center',
                              background: 'var(--bg-secondary)',
                              border: '1px solid var(--border-color)',
                              borderRadius: '6px',
                              padding: '0.25rem 0.55rem',
                              gap: '0.25rem'
                            }}>
                              <input
                                type="number"
                                min={0}
                                max={9999}
                                disabled={!user}
                                readOnly={typeof window !== 'undefined' && window.innerWidth <= 768}
                                value={currentHours}
                                onFocus={(e) => {
                                  if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                                    e.target.blur();
                                    openSubModal('progress_picker', 'time');
                                  }
                                }}
                                onChange={(e) => handleHoursChange(parseInt(e.target.value) || 0)}
                                onWheel={(e) => {
                                  if (user) {
                                    handleHoursChange(currentHours + (e.deltaY < 0 ? 1 : -1));
                                  }
                                }}
                                style={{
                                  width: '48px',
                                  textAlign: 'center',
                                  background: 'transparent',
                                  border: 'none',
                                  color: 'var(--text-primary)',
                                  fontWeight: 700,
                                  fontSize: '0.9rem',
                                  outline: 'none',
                                  padding: 0,
                                  cursor: (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'pointer' : 'text'
                                }}
                              />
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>h</span>
                            </div>

                            <span style={{ fontWeight: 700, color: 'var(--text-muted)' }}>:</span>

                            {/* Minutes Input Box */}
                            <div style={{
                              display: 'flex',
                              alignItems: 'center',
                              background: 'var(--bg-secondary)',
                              border: '1px solid var(--border-color)',
                              borderRadius: '6px',
                              padding: '0.25rem 0.55rem',
                              gap: '0.25rem'
                            }}>
                              <input
                                type="number"
                                min={0}
                                max={59}
                                disabled={!user}
                                readOnly={typeof window !== 'undefined' && window.innerWidth <= 768}
                                value={String(currentMinutes).padStart(2, '0')}
                                onFocus={(e) => {
                                  if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                                    e.target.blur();
                                    openSubModal('progress_picker', 'time');
                                  }
                                }}
                                onChange={(e) => handleMinutesChange(parseInt(e.target.value) || 0)}
                                onWheel={(e) => {
                                  if (user) {
                                    handleMinutesChange(currentMinutes + (e.deltaY < 0 ? 1 : -1));
                                  }
                                }}
                                style={{
                                  width: '38px',
                                  textAlign: 'center',
                                  background: 'transparent',
                                  border: 'none',
                                  color: 'var(--text-primary)',
                                  fontWeight: 700,
                                  fontSize: '0.9rem',
                                  outline: 'none',
                                  padding: 0,
                                  cursor: (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'pointer' : 'text'
                                }}
                              />
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>m</span>
                            </div>

                            {maxDurationMins > 0 && (
                              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginLeft: '0.35rem' }}>
                                / {Math.floor(maxDurationMins / 60)}h {String(maxDurationMins % 60).padStart(2, '0')}m
                              </span>
                            )}
                          </div>
                          )}
                        </div>
                        {!isEpisode && selectedItem.item_type === 'game' && currentTotalMins >= 1440 && (() => {
                          const d = Math.floor(currentTotalMins / 1440);
                          const remAfterDays = currentTotalMins % 1440;
                          const h = Math.floor(remAfterDays / 60);
                          const m = remAfterDays % 60;
                          const isEs = language === 'es';
                          const parts: string[] = [];
                          parts.push(isEs ? `${d} ${d === 1 ? 'día' : 'días'}` : `${d} ${d === 1 ? 'day' : 'days'}`);
                          if (h > 0) parts.push(isEs ? `${h} ${h === 1 ? 'hora' : 'horas'}` : `${h} ${h === 1 ? 'hour' : 'hours'}`);
                          if (m > 0) parts.push(isEs ? `${m} ${m === 1 ? 'minuto' : 'minutos'}` : `${m} ${m === 1 ? 'minute' : 'minutes'}`);
                          const conj = isEs ? ' y ' : ' and ';
                          const formatted =
                            parts.length === 1
                              ? parts[0]
                              : `${parts.slice(0, -1).join(', ')}${conj}${parts[parts.length - 1]}`;
                          return (
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textAlign: 'right' }}>
                              ≈ {formatted}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })()}
                  </div>
                </div>


                  {/* Completion / Status Buttons */}
                  {user && !isCosmeticDlc && !isPathdApp && (
                    <div style={{ marginTop: '0.75rem' }}>
                      {selectedItem?.item_type === 'game' ? (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '0.4rem' }}>
                          <button
                            type="button"
                            onClick={handleToggleHundredPercent}
                            style={{
                              width: '100%',
                              background: (selectedItem?.status === 'completed' && selectedItem?.is_hundred_percent) ? '#f59e0b' : 'var(--bg-tertiary)',
                              border: (selectedItem?.status === 'completed' && selectedItem?.is_hundred_percent) ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.5rem 0.2rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: (selectedItem?.status === 'completed' && selectedItem?.is_hundred_percent) ? '#ffffff' : 'var(--text-primary)',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '0.25rem',
                              transition: 'all 0.2s ease'
                            }}
                          >
                            <Trophy size={13} strokeWidth={2.2} />
                            <span>100%</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (selectedItem?.status === 'completed') {
                                openSubModal('reconsume');
                              } else {
                                handleToggleStatus('completed');
                              }
                            }}
                            style={{
                              width: '100%',
                              background: (selectedItem?.status === 'completed' && !selectedItem?.is_hundred_percent) ? 'var(--color-game)' : 'var(--bg-tertiary)',
                              border: (selectedItem?.status === 'completed' && !selectedItem?.is_hundred_percent) ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.5rem 0.2rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: (selectedItem?.status === 'completed' && !selectedItem?.is_hundred_percent) ? '#ffffff' : 'var(--text-primary)',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '0.25rem',
                              transition: 'all 0.2s ease'
                            }}
                          >
                            <Check size={13} strokeWidth={2.2} />
                            <span>{language === 'es' ? 'Terminado' : 'Beaten'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStatus('playing')}
                            style={{
                              width: '100%',
                              background: selectedItem?.status === 'playing' ? 'var(--color-game)' : 'var(--bg-tertiary)',
                              border: selectedItem?.status === 'playing' ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.5rem 0.2rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: selectedItem?.status === 'playing' ? '#ffffff' : 'var(--text-primary)',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              transition: 'all 0.2s ease'
                            }}
                          >
                            {language === 'es' ? 'Jugando' : 'Playing'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStatus('endless')}
                            style={{
                              width: '100%',
                              background: selectedItem?.status === 'endless' ? 'var(--color-game)' : 'var(--bg-tertiary)',
                              border: selectedItem?.status === 'endless' ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.5rem 0.2rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: selectedItem?.status === 'endless' ? '#ffffff' : 'var(--text-primary)',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '0.25rem',
                              transition: 'all 0.2s ease'
                            }}
                          >
                            <InfinityIcon size={13} strokeWidth={2.2} />
                            <span>{language === 'es' ? 'Infinito' : 'Endless'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStatus('dropped')}
                            style={{
                              width: '100%',
                              background: selectedItem?.status === 'dropped' ? '#ef4444' : 'var(--bg-tertiary)',
                              border: selectedItem?.status === 'dropped' ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.5rem 0.2rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: selectedItem?.status === 'dropped' ? '#ffffff' : 'var(--text-primary)',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              transition: 'all 0.2s ease'
                            }}
                          >
                            {language === 'es' ? 'Abandonado' : 'Dropped'}
                          </button>
                        </div>
                      ) : isComicIssue ? (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem' }}>
                          <button
                            type="button"
                            onClick={() => handleToggleComicIssueStatus('read')}
                            style={{
                              width: '100%',
                              background: (selectedItem?.status === 'read' || isEpisodeCompleted) ? 'var(--color-comic)' : 'var(--bg-tertiary)',
                              border: (selectedItem?.status === 'read' || isEpisodeCompleted) ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.6rem 0.5rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: (selectedItem?.status === 'read' || isEpisodeCompleted) ? 'var(--color-text-comic)' : 'var(--text-primary)',
                              fontSize: '0.85rem',
                              fontWeight: 600,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '0.35rem',
                              transition: 'all 0.2s ease'
                            }}
                          >
                            <Check size={14} strokeWidth={2.5} />
                            <span>{language === 'es' ? 'Leído' : 'Read'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleComicIssueStatus('reading')}
                            style={{
                              width: '100%',
                              background: (selectedItem?.status === 'reading' && !isEpisodeCompleted) ? 'var(--color-comic)' : 'var(--bg-tertiary)',
                              border: (selectedItem?.status === 'reading' && !isEpisodeCompleted) ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.6rem 0.5rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: (selectedItem?.status === 'reading' && !isEpisodeCompleted) ? 'var(--color-text-comic)' : 'var(--text-primary)',
                              fontSize: '0.85rem',
                              fontWeight: 600,
                              transition: 'all 0.2s ease'
                            }}
                          >
                            {language === 'es' ? 'Leyendo' : 'Reading'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleComicIssueStatus('dropped')}
                            style={{
                              width: '100%',
                              background: selectedItem?.status === 'dropped' ? '#ef4444' : 'var(--bg-tertiary)',
                              border: selectedItem?.status === 'dropped' ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.6rem 0.5rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: selectedItem?.status === 'dropped' ? '#ffffff' : 'var(--text-primary)',
                              fontSize: '0.85rem',
                              fontWeight: 600,
                              transition: 'all 0.2s ease'
                            }}
                          >
                            {language === 'es' ? 'Abandonado' : 'Dropped'}
                          </button>
                        </div>
                      ) : (isEpisode && !isComicIssue) ? (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem' }}>
                          <button
                            type="button"
                            onClick={() => handleToggleSeriesEpisodeStatus('completed')}
                            style={{
                              width: '100%',
                              background: (selectedItem?.status === 'completed' || isEpisodeCompleted) ? modalTheme.accent : 'var(--bg-tertiary)',
                              border: (selectedItem?.status === 'completed' || isEpisodeCompleted) ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.6rem 0.5rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: (selectedItem?.status === 'completed' || isEpisodeCompleted) ? modalTheme.text : 'var(--text-primary)',
                              fontSize: '0.85rem',
                              fontWeight: 600,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '0.35rem',
                              transition: 'all 0.2s ease'
                            }}
                          >
                            <Check size={14} strokeWidth={2.5} />
                            <span>{language === 'es' ? 'Visto' : 'Watched'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleSeriesEpisodeStatus('watching')}
                            style={{
                              width: '100%',
                              background: (selectedItem?.status === 'watching' && !isEpisodeCompleted) ? modalTheme.accent : 'var(--bg-tertiary)',
                              border: (selectedItem?.status === 'watching' && !isEpisodeCompleted) ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.6rem 0.5rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: (selectedItem?.status === 'watching' && !isEpisodeCompleted) ? modalTheme.text : 'var(--text-primary)',
                              fontSize: '0.85rem',
                              fontWeight: 600,
                              transition: 'all 0.2s ease'
                            }}
                          >
                            {language === 'es' ? 'Viendo' : 'Watching'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleSeriesEpisodeStatus('dropped')}
                            style={{
                              width: '100%',
                              background: selectedItem?.status === 'dropped' ? '#ef4444' : 'var(--bg-tertiary)',
                              border: selectedItem?.status === 'dropped' ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.6rem 0.5rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: selectedItem?.status === 'dropped' ? '#ffffff' : 'var(--text-primary)',
                              fontSize: '0.85rem',
                              fontWeight: 600,
                              transition: 'all 0.2s ease'
                            }}
                          >
                            {language === 'es' ? 'Abandonado' : 'Dropped'}
                          </button>
                        </div>
                      ) : (selectedItem?.item_type === 'comic' && !isEpisode) ? (() => {
                        const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
                        const cachedAll = getCachedSeries(cacheKeyAll) || [];
                        const issuesList = (seasonEpisodes[1] && seasonEpisodes[1].length > 0) ? seasonEpisodes[1] : cachedAll;
                        
                        const isAllIssuesRead = (() => {
                          if (issuesList.length === 0) return selectedItem?.status === 'read' || selectedItem?.status === 'completed';
                          return issuesList.every((ep: any) => {
                            const cleanId = String(ep.id || ep.external_id || '').replace('cv_issue_', '').replace('cv_', '');
                            const extId = `cv_issue_${cleanId}`;
                            if (globalProgress[extId] !== undefined) return !!globalProgress[extId];
                            if (cleanId && globalProgress[cleanId] !== undefined) return !!globalProgress[cleanId];
                            if (ep.id && globalProgress[String(ep.id)] !== undefined) return !!globalProgress[String(ep.id)];
                            if (ep.external_id && globalProgress[ep.external_id] !== undefined) return !!globalProgress[ep.external_id];
                            const cachedState = getCachedSeries(`issue_state_${extId}`) || getCachedSeries(`issue_state_cv_issue_${cleanId}`);
                            if (cachedState && cachedState.status !== undefined) return (cachedState.status === 'read' || !!cachedState.is_completed);
                            const found = (episodes || []).find((x: any) => {
                              const xClean = String(x.external_id || x.id || '').replace('cv_issue_', '').replace('cv_', '');
                              return xClean === cleanId || x.external_id === extId || x.id === ep.id;
                            });
                            return !!found?.is_completed;
                          });
                        })();

                        return (
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.5rem', width: '100%' }}>
                            <button
                              type="button"
                              onClick={() => {
                                if (isAllIssuesRead || selectedItem?.status === 'read' || selectedItem?.status === 'completed') {
                                  openSubModal('reconsume');
                                } else {
                                  const cacheKey = `${selectedItem.external_id}_all_episodes`;
                                  const list = (seasonEpisodes[1] && seasonEpisodes[1].length > 0) ? seasonEpisodes[1] : (getCachedSeries(cacheKey) || []);
                                  handleToggleAllEpisodes('mark_all', 'all', list);
                                }
                              }}
                              style={{
                                width: '100%',
                                background: isAllIssuesRead 
                                  ? 'var(--color-comic)' 
                                  : 'var(--bg-tertiary)',
                                border: isAllIssuesRead 
                                  ? 'none' 
                                  : '1px solid var(--border-color)',
                                borderRadius: '8px',
                                padding: '0.6rem 0.5rem',
                                textAlign: 'center',
                                cursor: 'pointer',
                                color: isAllIssuesRead 
                                  ? 'var(--color-text-comic)' 
                                  : 'var(--text-primary)',
                                fontSize: '0.85rem',
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '0.35rem',
                                transition: 'all 0.2s ease'
                              }}
                            >
                              <CheckCheck size={16} strokeWidth={2.5} />
                              <span>{language === 'es' ? 'Todo leído' : 'All Read'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleStatus('dropped')}
                              style={{
                                width: '100%',
                                background: selectedItem?.status === 'dropped' ? '#ef4444' : 'var(--bg-tertiary)',
                                border: selectedItem?.status === 'dropped' ? 'none' : '1px solid var(--border-color)',
                                borderRadius: '8px',
                                padding: '0.6rem 0.5rem',
                                textAlign: 'center',
                                cursor: 'pointer',
                                color: selectedItem?.status === 'dropped' ? '#ffffff' : 'var(--text-primary)',
                                fontSize: '0.85rem',
                                fontWeight: 600,
                                transition: 'all 0.2s ease'
                              }}
                            >
                              {language === 'es' ? 'Abandonado' : 'Dropped'}
                            </button>
                          </div>
                        );
                      })() : (selectedItem?.item_type === 'series' || selectedItem?.item_type === 'anime') ? (() => {
                        const { isAllWatched, areRegularSeasonsWatched } = (() => {
                          const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
                          const cachedAll = getCachedSeries(cacheKeyAll) || [];

                          // Helper to check if an episode is watched
                          const isEpWatched = (epId: any, seasonNum?: number, epNum?: number) => {
                            if (!epId) return false;
                            const extId = typeof epId === 'string' && epId.startsWith('tvm-ep-') ? epId : `tvm-ep-${epId}`;
                            if (globalProgress[extId] !== undefined) return !!globalProgress[extId];
                            const found = (episodes || []).find(x => 
                              x.external_id === extId || 
                              x.id === epId ||
                              (seasonNum !== undefined && epNum !== undefined && x.season_number === seasonNum && x.episode_number === epNum)
                            );
                            if (found) {
                              return globalProgress[found.external_id] !== undefined ? !!globalProgress[found.external_id] : !!found.is_completed;
                            }
                            return false;
                          };

                          const canonicalSeasons = seasons.filter((s: any) => s.season_number > 0 && !s.is_extras);
                          
                          // If no seasons structure exists, check regular episodes directly from the episodes list
                          if (canonicalSeasons.length === 0) {
                            const regularDbEps = (episodes || []).filter((x: any) => x.season_number > 0 && !x.is_extra && !x.section?.toLowerCase().includes('extra'));
                            const isDone = regularDbEps.length > 0 && regularDbEps.every((x: any) => globalProgress[x.external_id] !== undefined ? !!globalProgress[x.external_id] : !!x.is_completed);
                            if (regularDbEps.length === 0 && selectedItem?.status === 'completed') {
                              return { isAllWatched: true, areRegularSeasonsWatched: true };
                            }
                            return { isAllWatched: isDone, areRegularSeasonsWatched: isDone };
                          }

                          const seasonsAllDone = canonicalSeasons.every((s: any) => {
                            let sEps = seasonEpisodes[s.season_number];
                            if (!Array.isArray(sEps) || sEps.length === 0) {
                              sEps = cachedAll.filter((ep: any) => 
                                ep.season_number === s.season_number && 
                                !ep.is_extra && 
                                ep.ep_type !== 'insignificant_special' && 
                                ep.ep_type !== 'significant_special' && 
                                !ep.is_significant_special
                              );
                            }

                            if (!Array.isArray(sEps) || sEps.length === 0) {
                              const listSeps = (episodes || []).filter(x => x.season_number === s.season_number || x.section === `Season ${s.season_number}`);
                              return listSeps.length > 0 && listSeps.every(x => globalProgress[x.external_id] !== undefined ? !!globalProgress[x.external_id] : !!x.is_completed);
                            }

                            return sEps.every((te: any) => isEpWatched(te.id, s.season_number, te.episode_number ?? te.number));
                          });

                          if (!seasonsAllDone) return { isAllWatched: false, areRegularSeasonsWatched: false };

                          // Also check standalone significant specials if any exist in cached episodes
                          if (cachedAll && Array.isArray(cachedAll) && cachedAll.length > 0) {
                            const significantSpecials = cachedAll.filter((e: any) => (e.is_significant_special || e.ep_type === 'significant_special') && !e.is_extra);
                            if (significantSpecials.length > 0) {
                              const specialsAllDone = significantSpecials.every((te: any) => {
                                const rawSpId = String(te.external_id || te.id || '');
                                const spKey = rawSpId.startsWith('tvm-ep-') || rawSpId.startsWith('anilist') ? rawSpId : `tvm-ep-${rawSpId}`;
                                return isEpWatched(te.id, te.season_number, te.episode_number ?? te.number) || Boolean(skippedSpecials[spKey] || skippedSpecials[rawSpId]);
                              });
                              return { isAllWatched: specialsAllDone, areRegularSeasonsWatched: true };
                            }
                          }

                          return { isAllWatched: true, areRegularSeasonsWatched: true };
                        })();

                        return (
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.5rem' }}>
                            <button
                              type="button"
                              onClick={async () => {
                                if (isAllWatched) {
                                  openSubModal('reconsume');
                                } else {
                                  const cacheKeyAll = `${selectedItem?.external_id}_all_episodes`;
                                  let cachedAll = getCachedSeries(cacheKeyAll);
                                  if (!cachedAll || !Array.isArray(cachedAll) || cachedAll.length === 0) {
                                    try {
                                      const epRes = await apiClient.get(`/search/series/${selectedItem.external_id}/episodes`);
                                      if (Array.isArray(epRes.data) && epRes.data.length > 0) {
                                        cachedAll = epRes.data;
                                        setCachedSeries(cacheKeyAll, cachedAll);
                                      }
                                    } catch (err) {
                                      console.error("Failed to fetch episodes for series scope check", err);
                                    }
                                  }

                                  const allEps = cachedAll || [];
                                  const hasSpecials = allEps.some((ep: any) => (ep.is_significant_special || ep.ep_type === 'significant_special') && !ep.is_extra);
                                  const hasExtras = allEps.some((ep: any) => ep.is_extra || ep.ep_type === 'insignificant_special' || ep.season_number === 0);

                                  // If no specials AND no extras exist, mark regular seasons directly without asking
                                  if (!hasSpecials && !hasExtras) {
                                    handleToggleAllEpisodes('mark_all', 'seasons_only', allEps);
                                  } else {
                                    setPendingSeriesScopeAction('mark_all');
                                    setShowSeriesScopeModal(true);
                                  }
                                }
                              }}
                              style={{
                                width: '100%',
                                background: isAllWatched
                                  ? `var(--color-${selectedItem?.item_type || 'series'})` 
                                  : areRegularSeasonsWatched 
                                    ? 'transparent' 
                                    : 'var(--bg-tertiary)',
                                border: isAllWatched
                                  ? 'none' 
                                  : areRegularSeasonsWatched 
                                    ? `2px dashed var(--color-${selectedItem?.item_type || 'series'})` 
                                    : '1px solid var(--border-color)',
                                borderRadius: '8px',
                                padding: '0.6rem 0.5rem',
                                textAlign: 'center',
                                cursor: 'pointer',
                                color: isAllWatched 
                                  ? `var(--color-text-${selectedItem?.item_type || 'series'})` 
                                  : areRegularSeasonsWatched 
                                    ? `var(--color-${selectedItem?.item_type || 'series'})` 
                                    : 'var(--text-primary)',
                                fontSize: '0.85rem',
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '0.35rem',
                                transition: 'all 0.2s ease'
                              }}
                            >
                              {bulkProgressLabel ? (
                                <>
                                  <Loader2 size={15} className="spin" />
                                  <span>{bulkProgressLabel}</span>
                                </>
                              ) : (
                                <>
                                  <CheckCheck size={16} strokeWidth={2.5} />
                                  <span>{language === 'es' ? 'Todo visto' : 'All watched'}</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleStatus('dropped')}
                              style={{
                                width: '100%',
                                background: selectedItem?.status === 'dropped' ? '#ef4444' : 'var(--bg-tertiary)',
                                border: selectedItem?.status === 'dropped' ? 'none' : '1px solid var(--border-color)',
                                borderRadius: '8px',
                                padding: '0.6rem 0.5rem',
                                textAlign: 'center',
                                cursor: 'pointer',
                                color: selectedItem?.status === 'dropped' ? '#ffffff' : 'var(--text-primary)',
                                fontSize: '0.85rem',
                                fontWeight: 600,
                                transition: 'all 0.2s ease'
                              }}
                            >
                              {language === 'es' ? 'Abandonado' : 'Dropped'}
                            </button>
                          </div>
                        );
                      })() : (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem' }}>
                          <button
                            type="button"
                            onClick={() => {
                              if (selectedItem?.status === 'completed' || selectedItem?.status === 'read') {
                                openSubModal('reconsume');
                              } else {
                                handleToggleStatus(['book', 'comic', 'manga'].includes(selectedItem?.item_type) ? 'read' : 'completed');
                              }
                            }}
                            style={{
                              width: '100%',
                              background: (selectedItem?.status === 'completed' || selectedItem?.status === 'read') ? `var(--color-${selectedItem?.item_type})` : 'var(--bg-tertiary)',
                              border: (selectedItem?.status === 'completed' || selectedItem?.status === 'read') ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.6rem 0.5rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: (selectedItem?.status === 'completed' || selectedItem?.status === 'read') ? `var(--color-text-${selectedItem?.item_type})` : 'var(--text-primary)',
                              fontSize: '0.85rem',
                              fontWeight: 600,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '0.35rem',
                              transition: 'all 0.2s ease'
                            }}
                          >
                            <Check size={14} strokeWidth={2.5} />
                            <span>{['book', 'comic', 'manga'].includes(selectedItem?.item_type) ? (language === 'es' ? 'Leído' : 'Read') : (language === 'es' ? 'Visto' : 'Watched')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(['book', 'comic', 'manga'].includes(selectedItem?.item_type) ? 'reading' : 'watching')}
                            style={{
                              width: '100%',
                              background: ['watching', 'reading'].includes(selectedItem?.status) ? `var(--color-${selectedItem?.item_type})` : 'var(--bg-tertiary)',
                              border: ['watching', 'reading'].includes(selectedItem?.status) ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.6rem 0.5rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: ['watching', 'reading'].includes(selectedItem?.status) ? `var(--color-text-${selectedItem?.item_type})` : 'var(--text-primary)',
                              fontSize: '0.85rem',
                              fontWeight: 600,
                              transition: 'all 0.2s ease'
                            }}
                          >
                            {['book', 'comic', 'manga'].includes(selectedItem?.item_type)
                              ? (language === 'es' ? 'Leyendo' : 'Reading')
                              : selectedItem?.item_type === 'movie'
                              ? (language === 'es' ? 'Pausada' : 'Paused')
                              : (language === 'es' ? 'Viendo' : 'Watching')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStatus('dropped')}
                            style={{
                              width: '100%',
                              background: selectedItem?.status === 'dropped' ? '#ef4444' : 'var(--bg-tertiary)',
                              border: selectedItem?.status === 'dropped' ? 'none' : '1px solid var(--border-color)',
                              borderRadius: '8px',
                              padding: '0.6rem 0.5rem',
                              textAlign: 'center',
                              cursor: 'pointer',
                              color: selectedItem?.status === 'dropped' ? '#ffffff' : 'var(--text-primary)',
                              fontSize: '0.85rem',
                              fontWeight: 600,
                              transition: 'all 0.2s ease'
                            }}
                          >
                            {language === 'es' ? 'Abandonado' : 'Dropped'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* PRO Consumption History for Single Items (Movies, Games, Books, Comic Issues, Manga Volumes) */}
                  {(!['series', 'anime', 'comic'].includes(selectedItem?.item_type) || isEpisode || isComicIssue) && consumptionHistory.length > 1 && (() => {
                    const hasHistoryAccess = canUseReconsumptionHistory(user, selectedItem?.item_type);
                    const openPro = () => window.dispatchEvent(new CustomEvent('open-pro-modal'));
                    const placeholderRows = [
                      { num: consumptionHistory.length, date: '18 oct 2026', time: '21:30', latest: true, first: false },
                      { num: Math.max(1, consumptionHistory.length - 1), date: '04 jul 2026', time: '19:15', latest: false, first: consumptionHistory.length === 2 },
                      { num: Math.max(1, consumptionHistory.length - 2), date: '12 feb 2026', time: '16:40', latest: false, first: consumptionHistory.length === 3 },
                    ].slice(0, Math.min(consumptionHistory.length, 3));
                    return (
                    <div
                      onClick={!hasHistoryAccess ? openPro : undefined}
                      role={!hasHistoryAccess ? 'button' : undefined}
                      tabIndex={!hasHistoryAccess ? 0 : undefined}
                      style={{
                        cursor: !hasHistoryAccess ? 'pointer' : undefined,
                      marginTop: '0.75rem',
                      padding: '0.75rem 0.9rem',
                      background: 'rgba(255, 255, 255, 0.025)',
                      border: '1px solid var(--border-color)',
                      borderRadius: '12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.6rem'
                    }}>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        color: 'var(--accent-primary)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.5px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          <Calendar size={14} />
                          <span>{language === 'es' ? 'Historial de registros' : 'Consumption History'}</span>
                          <span style={{
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            padding: '0.08rem 0.42rem',
                            borderRadius: '999px',
                            background: 'color-mix(in srgb, var(--accent-primary) 16%, transparent)',
                            color: 'var(--accent-primary)',
                          }}>
                            {consumptionHistory.length}
                          </span>
                        </div>
                        <span style={{
                          fontSize: '0.65rem',
                          background: 'color-mix(in srgb, var(--accent-primary) 14%, transparent)',
                          border: '1px solid color-mix(in srgb, var(--accent-primary) 35%, transparent)',
                          color: 'var(--accent-primary)',
                          padding: '0.12rem 0.5rem',
                          borderRadius: '999px',
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem'
                        }}>
                          <Crown size={11} />
                          PREMIUM
                        </span>
                      </div>
                      {hasHistoryAccess ? (
                      <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.35rem',
                        maxHeight: '124px',
                        overflowY: 'auto',
                        paddingRight: '0.35rem'
                      }}>
                        {consumptionHistory.map((dStr, idx) => {
                          const dateObj = new Date(dStr);
                          const isValidDate = !isNaN(dateObj.getTime());
                          const datePart = isValidDate
                            ? dateObj.toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', {
                                year: 'numeric',
                                month: 'short',
                                day: 'numeric',
                              })
                            : dStr;
                          const timePart = isValidDate
                            ? dateObj.toLocaleTimeString(language === 'es' ? 'es-ES' : 'en-US', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '';

                          const matchingEntry = consumptionEntries.find(e => e.consumed_at === dStr);
                          const isEntryHundred = matchingEntry ? matchingEntry.is_hundred_percent : (idx === 0 && selectedItem?.is_hundred_percent);
                          const isLatest = idx === 0;
                          const isFirst = idx === consumptionHistory.length - 1 && consumptionHistory.length > 1;

                          return (
                            <div key={idx} style={{
                              minHeight: '34px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '0.65rem',
                              padding: '0.35rem 0.55rem',
                              borderRadius: '8px',
                              background: isLatest ? 'color-mix(in srgb, var(--accent-primary) 8%, transparent)' : 'rgba(255, 255, 255, 0.02)',
                              border: isLatest ? '1px solid color-mix(in srgb, var(--accent-primary) 22%, transparent)' : '1px solid transparent',
                              fontSize: '0.78rem',
                              color: 'var(--text-secondary)'
                            }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                                <span style={{
                                  width: '8px',
                                  height: '8px',
                                  borderRadius: '50%',
                                  flexShrink: 0,
                                  background: isLatest ? 'var(--accent-primary)' : 'rgba(148, 163, 184, 0.45)',
                                  boxShadow: isLatest ? '0 0 8px color-mix(in srgb, var(--accent-primary) 60%, transparent)' : 'none',
                                }} />
                                <span style={{
                                  fontSize: '0.72rem',
                                  fontWeight: 700,
                                  color: isLatest ? 'var(--text-primary)' : 'var(--text-secondary)',
                                  background: 'rgba(255, 255, 255, 0.06)',
                                  padding: '0.08rem 0.4rem',
                                  borderRadius: '6px',
                                }}>
                                  #{consumptionHistory.length - idx}
                                </span>
                                {isLatest && (
                                  <span style={{
                                    fontSize: '0.66rem',
                                    fontWeight: 700,
                                    color: 'var(--accent-primary)',
                                    background: 'color-mix(in srgb, var(--accent-primary) 14%, transparent)',
                                    padding: '0.06rem 0.38rem',
                                    borderRadius: '999px',
                                  }}>
                                    {language === 'es' ? 'Última vez' : 'Latest'}
                                  </span>
                                )}
                                {isFirst && (
                                  <span style={{
                                    fontSize: '0.66rem',
                                    fontWeight: 600,
                                    color: 'var(--text-secondary)',
                                    background: 'rgba(255, 255, 255, 0.05)',
                                    padding: '0.06rem 0.38rem',
                                    borderRadius: '999px',
                                  }}>
                                    {language === 'es' ? '1.ª vez' : '1st time'}
                                  </span>
                                )}
                                {isEntryHundred && (
                                  <span style={{
                                    fontSize: '0.68rem',
                                    fontWeight: 700,
                                    color: '#f59e0b',
                                    background: 'rgba(245, 158, 11, 0.12)',
                                    border: '1px solid rgba(245, 158, 11, 0.3)',
                                    padding: '0.05rem 0.3rem',
                                    borderRadius: '4px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.2rem'
                                  }}>
                                    <Trophy size={10} />
                                    <span>100%</span>
                                  </span>
                                )}
                              </div>
                              <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.35rem', flexShrink: 0 }}>
                                <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.78rem' }}>
                                  {datePart}
                                </span>
                                {timePart && (
                                  <span style={{ color: 'var(--text-secondary)', fontWeight: 500, fontSize: '0.72rem' }}>
                                    {timePart}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      ) : (
                        <div style={{ position: 'relative' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', filter: 'blur(5px)', userSelect: 'none', pointerEvents: 'none', opacity: 0.65 }}>
                            {placeholderRows.map((row, rIdx) => (
                              <div key={rIdx} style={{
                                minHeight: '34px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.65rem',
                                padding: '0.35rem 0.55rem',
                                borderRadius: '8px',
                                background: row.latest ? 'color-mix(in srgb, var(--accent-primary) 8%, transparent)' : 'rgba(255, 255, 255, 0.02)',
                                border: row.latest ? '1px solid color-mix(in srgb, var(--accent-primary) 22%, transparent)' : '1px solid transparent',
                                fontSize: '0.78rem',
                              }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: row.latest ? 'var(--accent-primary)' : 'rgba(148, 163, 184, 0.45)' }} />
                                  <span style={{ fontSize: '0.72rem', fontWeight: 700, background: 'rgba(255, 255, 255, 0.06)', padding: '0.08rem 0.4rem', borderRadius: '6px' }}>#{row.num}</span>
                                </div>
                                <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.35rem' }}>
                                  <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.78rem' }}>{row.date}</span>
                                  <span style={{ color: 'var(--text-secondary)', fontWeight: 500, fontSize: '0.72rem' }}>{row.time}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              fontSize: '0.76rem',
                              fontWeight: 700,
                              color: 'var(--text-primary)',
                              background: 'color-mix(in srgb, var(--bg-secondary) 88%, transparent)',
                              border: '1px solid color-mix(in srgb, var(--accent-primary) 45%, transparent)',
                              padding: '0.32rem 0.75rem',
                              borderRadius: '999px',
                              boxShadow: '0 6px 18px rgba(0, 0, 0, 0.35)',
                            }}>
                              <Crown size={13} color="var(--accent-primary)" />
                              {language === 'es' ? 'Desbloquear con Premium' : 'Unlock with Premium'}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                    );
                  })()}

                  {/* TV Series Season / Comic Volume Accordion Tracking */}
                  {(selectedItem.item_type === 'series' || selectedItem.item_type === 'anime' || selectedItem.item_type === 'comic') && !isEpisode && (
                    <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                        <h4 style={{ margin: 0, fontSize: '1.1rem' }}>
                          {selectedItem.item_type === 'comic' 
                            ? (language === 'es' ? 'Seguimiento de números' : 'Issues Tracking')
                            : (language === 'es' ? 'Temporadas' : 'Seasons')}
                        </h4>
                        {bulkProgressLabel && (
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.4rem',
                            fontSize: '0.76rem',
                            fontWeight: 600,
                            color: `var(--color-${selectedItem.item_type || 'series'})`,
                            background: `color-mix(in srgb, var(--color-${selectedItem.item_type || 'series'}) 12%, transparent)`,
                            border: `1px solid color-mix(in srgb, var(--color-${selectedItem.item_type || 'series'}) 35%, transparent)`,
                            padding: '0.2rem 0.6rem',
                            borderRadius: '999px'
                          }}>
                            <Loader2 size={13} className="spin" />
                            <span>{bulkProgressLabel}</span>
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        {selectedItem.item_type === 'comic' ? (
                          (() => {
                            const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
                            const cachedAll = getCachedSeries(cacheKeyAll);
                            const displayedIssues = (seasonEpisodes[1] && seasonEpisodes[1].length > 0)
                              ? seasonEpisodes[1]
                              : (Array.isArray(cachedAll) ? cachedAll : []);

                            if (contentRateLimit && displayedIssues.length === 0 && (contentRateLimit.resetAt * 1000 > Date.now())) {
                              const reset = formatContentResetInfo(contentRateLimit.resetAt, language);
                              return (
                                <div style={{
                                  padding: '1rem',
                                  margin: '0.25rem 0',
                                  borderRadius: '8px',
                                  border: '1px solid rgba(245, 158, 11, 0.4)',
                                  background: 'rgba(245, 158, 11, 0.08)',
                                  color: 'var(--text-primary)',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '0.4rem',
                                  fontSize: '0.85rem'
                                }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, color: '#f59e0b' }}>
                                    <Clock size={16} />
                                    <span>{language === 'es' ? 'Límite de consultas alcanzado' : 'Rate limit reached'}</span>
                                  </div>
                                  <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                                    {language === 'es'
                                      ? 'Se ha alcanzado temporalmente el cupo de solicitudes de la API de cómics. No se pudieron cargar los números en este momento.'
                                      : 'The API rate limit for comics has been reached. Issues could not be loaded at this time.'}
                                  </p>
                                  <div style={{ fontSize: '0.8rem', color: '#f59e0b', fontWeight: 500, marginTop: '0.2rem' }}>
                                    {language === 'es'
                                      ? `Disponible nuevamente: ${reset.fullTimeDisplay} (${reset.relativeDisplay})`
                                      : `Available again: ${reset.fullTimeDisplay} (${reset.relativeDisplay})`}
                                  </div>
                                </div>
                              );
                            }

                            if (isLoadingSeasonEpisodes && displayedIssues.length === 0) {
                              return (
                                <div style={{ padding: '1rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                                  {language === 'es' ? 'Cargando números...' : 'Loading issues...'}
                                </div>
                              );
                            }

                            if (displayedIssues.length === 0) {
                              return (
                                <div style={{ padding: '1rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                                  {language === 'es' ? 'No se encontraron números.' : 'No issues found.'}
                                </div>
                              );
                            }

                            const { nextEp, isCaughtUp } = findNextEpisodeCandidate(displayedIssues, episodes, globalProgress, true);
                            const comicNextCandidate = nextEp;

                            const parseEpNum = (x: any) => {
                              if (x == null) return -1;
                              if (x.issue_number != null && !isNaN(parseFloat(x.issue_number))) return parseFloat(x.issue_number);
                              if (x.episode_number != null && !isNaN(parseFloat(x.episode_number))) return parseFloat(x.episode_number);
                              if (x.name) {
                                const m = String(x.name).match(/#(\d+(\.\d+)?)/);
                                if (m) return parseFloat(m[1]);
                              }
                              if (x.title) {
                                const m = String(x.title).match(/#(\d+(\.\d+)?)/);
                                if (m) return parseFloat(m[1]);
                              }
                              return -1;
                            };

                            // Locate target index so user's reading point (e.g. #404 and #405) is loaded and visible at once
                            let targetIndex = -1;
                            if (comicNextCandidate) {
                              const targetNum = parseEpNum(comicNextCandidate);
                              targetIndex = displayedIssues.findIndex(ep => {
                                if (ep.id === comicNextCandidate.id || ep.external_id === comicNextCandidate.external_id) return true;
                                const epNum = parseEpNum(ep);
                                return targetNum >= 0 && epNum >= 0 && epNum === targetNum;
                              });
                            } else if (isCaughtUp) {
                              targetIndex = displayedIssues.length - 1;
                            }

                            if (targetIndex < 0) {
                              for (let i = displayedIssues.length - 1; i >= 0; i--) {
                                const ep = displayedIssues[i];
                                const cleanEpId = String(ep.id || ep.external_id || '')
                                  .replace('cv_issue_metron_issue_', '')
                                  .replace('cv_issue_', '')
                                  .replace('metron_issue_', '')
                                  .replace('cv_', '')
                                  .replace('metron_', '');
                                const extIdKey = ep.external_id || (String(ep.id).startsWith('metron_') || String(ep.id).startsWith('cv_') ? String(ep.id) : `metron_issue_${cleanEpId}`);
                                const cachedIssueState = getCachedSeries(`issue_state_${extIdKey}`) || getCachedSeries(`issue_state_cv_issue_${cleanEpId}`);
                                const epNumFloat = parseEpNum(ep);
                                const dbEp = (episodes || []).find((x: any) => {
                                  const xClean = String(x.external_id || '').replace('cv_issue_', '').replace('cv_', '');
                                  if (xClean && cleanEpId && xClean === cleanEpId) return true;
                                  if (x.external_id && (x.external_id === extIdKey || x.external_id === ep.external_id || x.external_id === cleanEpId)) return true;
                                  const xNum = parseEpNum(x);
                                  return epNumFloat >= 0 && xNum >= 0 && epNumFloat === xNum;
                                });
                                const isCompleted = !!globalProgress[extIdKey] || !!globalProgress[cleanEpId] || !!dbEp?.is_completed || !!dbEp?.completed_at || (cachedIssueState && (cachedIssueState.status === 'read' || cachedIssueState.is_completed));
                                if (isCompleted) {
                                  targetIndex = i;
                                  break;
                                }
                              }
                            }

                            const requiredCount = targetIndex >= 0 ? Math.max(100, Math.ceil((targetIndex + 5) / 100) * 100) : 100;
                            const effectiveVisibleCount = Math.max(comicVisibleCount, requiredCount);
                            const visibleIssues = displayedIssues.slice(0, effectiveVisibleCount);

                            return (
                              <div 
                                onWheel={() => { hasUserScrolledComicContainerRef.current = true; }}
                                onTouchMove={() => { hasUserScrolledComicContainerRef.current = true; }}
                                onMouseDown={() => { hasUserScrolledComicContainerRef.current = true; }}
                                style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '380px', overflowY: 'auto', paddingRight: '0.25rem' }}
                              >
                                {visibleIssues.map((ep: any) => {
                                  const cleanEpId = String(ep.id || ep.external_id || '')
                                    .replace('cv_issue_metron_issue_', '')
                                    .replace('cv_issue_', '')
                                    .replace('metron_issue_', '')
                                    .replace('cv_', '')
                                    .replace('metron_', '');
                                  const extIdKey = ep.external_id || (String(ep.id).startsWith('metron_') || String(ep.id).startsWith('cv_') ? String(ep.id) : `metron_issue_${cleanEpId}`);
                                  const epNumFloat = parseEpNum(ep);

                                  const isCandidateNext = comicNextCandidate && (
                                    String(ep.id).replace('cv_issue_', '') === String(comicNextCandidate.id).replace('cv_issue_', '') ||
                                    (epNumFloat >= 0 && epNumFloat === parseFloat(comicNextCandidate.issue_number ?? comicNextCandidate.episode_number ?? -1)) ||
                                    (ep.external_id && (ep.external_id === comicNextCandidate.external_id || ep.external_id === `cv_issue_${comicNextCandidate.id}`))
                                  );

                                  const dbEp = (episodes || []).find(x => {
                                    const xClean = String(x.external_id || '')
                                      .replace('cv_issue_metron_issue_', '')
                                      .replace('cv_issue_', '')
                                      .replace('metron_issue_', '')
                                      .replace('cv_', '')
                                      .replace('metron_', '');
                                    if (xClean && cleanEpId && xClean === cleanEpId) return true;
                                    if (x.external_id && (x.external_id === extIdKey || x.external_id === ep.external_id || x.external_id === cleanEpId)) return true;
                                    const xNum = parseEpNum(x);
                                    if (epNumFloat >= 0 && xNum >= 0 && epNumFloat === xNum) return true;
                                    return false;
                                  });

                                  const cachedIssueState =
                                    getCachedSeries(`issue_state_${extIdKey}`) ||
                                    getCachedSeries(`issue_state_metron_issue_${cleanEpId}`) ||
                                    getCachedSeries(`issue_state_cv_issue_${cleanEpId}`);
                                  const isCompleted = !!globalProgress[extIdKey] || !!globalProgress[cleanEpId] || !!globalProgress[`metron_issue_${cleanEpId}`] || !!globalProgress[`cv_issue_${cleanEpId}`] || !!dbEp?.is_completed || !!dbEp?.completed_at || (cachedIssueState && (cachedIssueState.status === 'read' || cachedIssueState.is_completed));
                                  const isTargetRow = isCandidateNext || (!comicNextCandidate && targetIndex >= 0 && displayedIssues[targetIndex]?.id === ep.id);

                                  return (
                                    <div
                                      key={ep.id || ep.external_id || `cv_${cleanEpId}`}
                                      className="episode-item-row"
                                      ref={(el) => {
                                        if (el && isTargetRow && !hasUserScrolledComicContainerRef.current) {
                                          const container = el.parentElement;
                                          if (container) {
                                            const prevEl = el.previousElementSibling as HTMLElement | null;
                                            const targetEl = isCandidateNext ? (prevEl || el) : el;
                                            const topPos = Math.max(0, targetEl.offsetTop - 8);
                                            if (Math.abs(container.scrollTop - topPos) > 4) {
                                              container.scrollTop = topPos;
                                            }
                                          }
                                        }
                                      }}
                                      onClick={() => {
                                        const issueTitle = (ep.name && (ep.name.includes('#') || ep.name.toLowerCase().includes(selectedItem.title.toLowerCase())))
                                          ? ep.name
                                          : `${selectedItem.title} #${ep.issue_number || ep.episode_number || 1}${ep.name ? ` - ${ep.name}` : ''}`;
                                        onOpenItem && onOpenItem({
                                          id: dbEp ? dbEp.id : ep.id,
                                          list_id: selectedItem.tracking_list_id,
                                          item_type: 'comic',
                                          external_id: extIdKey,
                                          title: issueTitle,
                                          image_url: ep.image_url || ep.image?.original || ep.image?.medium || ep.still_path || selectedItem.image_url,
                                          custom_notes: JSON.stringify({ description: ep.overview || '', release_date: ep.air_date || null }),
                                          completed_at: dbEp?.completed_at,
                                          is_completed: isCompleted,
                                          season_number: ep.season_number,
                                          episode_number: ep.episode_number,
                                          issue_number: ep.issue_number ?? ep.episode_number,
                                          rawEpisodeId: ep.id,
                                          release_date: ep.air_date,
                                          parent_series: selectedItem
                                        });
                                      }}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'stretch',
                                        justifyContent: 'space-between',
                                        padding: 0,
                                        background: 'var(--bg-secondary)',
                                        border: '1px solid var(--border-color)',
                                        borderRadius: '6px',
                                        gap: '0.75rem',
                                        overflow: 'hidden',
                                        cursor: 'pointer',
                                        transition: 'all 0.15s ease'
                                      }}
                                    >
                                      {/* Left side: Issue Title and Date */}
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, overflow: 'hidden', flex: 1, padding: '0.75rem 0 0.75rem 1rem' }}>
                                        <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={ep.name || 'Untitled'}>
                                          {ep.name || (ep.issue_number ? `#${ep.issue_number}` : 'Untitled')}
                                        </span>
                                        {(() => {
                                          const formattedAir = formatReleaseDate(ep.air_date);
                                          return formattedAir ? (
                                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                                              ({formattedAir})
                                            </span>
                                          ) : null;
                                        })()}
                                      </div>

                                      {/* Right side: Read Completion Checkmark */}
                                      <div style={{ position: 'relative', flexShrink: 0, alignSelf: 'stretch', display: 'flex', alignItems: 'stretch' }} onClick={(e) => e.stopPropagation()}>
                                        <button
                                          type="button"
                                          disabled={!user}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            const currentIsCompleted = isCompleted;
                                            if (currentIsCompleted) {
                                              setEpisodeActionItem({ ep, listId: selectedItem.tracking_list_id });
                                            } else {
                                              const missing = getMissingPreviousEpisodesForEp(ep, displayedIssues);
                                              if (missing.length > 0) {
                                                setPendingPreviousPrompt({
                                                  type: 'episode',
                                                  targetEp: ep,
                                                  missingEpisodes: missing
                                                });
                                                return;
                                              }
                                              setGlobalProgress(prev => ({ ...prev, [extIdKey]: true, [cleanEpId]: true }));
                                              handleToggleEpisode(selectedItem.tracking_list_id, ep);
                                            }
                                          }}
                                          style={{
                                            background: isCompleted ? `var(--color-${selectedItem.item_type || 'movie'})` : 'transparent',
                                            border: 'none',
                                            borderLeft: '1px solid var(--border-color)',
                                            borderRadius: 0,
                                            minWidth: '40px',
                                            height: '100%',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            cursor: user ? 'pointer' : 'default',
                                            color: isCompleted ? `var(--color-text-${selectedItem.item_type || 'movie'})` : 'var(--text-muted)',
                                            opacity: isCompleted ? 1 : 0.75,
                                            transition: 'all 0.2s ease',
                                            padding: '0 0.65rem'
                                          }}
                                          title={isCompleted ? (language === 'es' ? 'Número leído' : 'Read') : (language === 'es' ? 'Marcar como leído' : 'Mark as read')}
                                        >
                                          <Check size={14} strokeWidth={2.75} />
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}

                                {displayedIssues.length > effectiveVisibleCount && (
                                  <div style={{ display: 'flex', justifyContent: 'center', paddingTop: '0.5rem', paddingBottom: '0.25rem' }}>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setComicVisibleCount(prev => Math.max(prev, effectiveVisibleCount) + 100);
                                      }}
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '0.4rem',
                                        padding: '0.5rem 1.1rem',
                                        borderRadius: '8px',
                                        border: '1px solid var(--border-color)',
                                        background: 'var(--bg-card, rgba(255,255,255,0.06))',
                                        color: 'var(--text-color)',
                                        fontSize: '0.82rem',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        transition: 'all 0.2s ease',
                                      }}
                                      onMouseEnter={(e) => {
                                        (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--color-comic, #8b5cf6)';
                                        (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(-1px)';
                                      }}
                                      onMouseLeave={(e) => {
                                        (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--border-color)';
                                        (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(0)';
                                      }}
                                    >
                                      <ChevronDown size={15} />
                                      {language === 'es'
                                        ? `Cargar más números (${visibleIssues.length} de ${displayedIssues.length})`
                                        : `Load more issues (${visibleIssues.length} of ${displayedIssues.length})`}
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })()
                        ) : seasons.length === 0 ? (
                          isLoadingSeasons ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                              <div className="skeleton" style={{ height: '46px', width: '100%', borderRadius: '10px' }} />
                              <div className="skeleton" style={{ height: '46px', width: '100%', borderRadius: '10px' }} />
                            </div>
                          ) : contentRateLimit && (contentRateLimit.resetAt * 1000 > Date.now()) ? (
                            (() => {
                              const reset = formatContentResetInfo(contentRateLimit.resetAt, language);
                              return (
                                <div style={{
                                  padding: '0.9rem 1rem',
                                  borderRadius: '10px',
                                  border: '1px solid rgba(245, 158, 11, 0.4)',
                                  background: 'rgba(245, 158, 11, 0.08)',
                                  color: 'var(--text-primary)',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '0.35rem',
                                  fontSize: '0.84rem'
                                }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 600, color: '#f59e0b' }}>
                                    <Clock size={15} />
                                    <span>{language === 'es' ? 'Límite de consultas alcanzado' : 'Rate limit reached'}</span>
                                  </div>
                                  <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                                    {language === 'es'
                                      ? 'No se pudieron cargar las temporadas en este momento por el límite temporal de la API.'
                                      : 'Seasons could not be loaded right now due to the temporary API rate limit.'}
                                  </p>
                                  <div style={{ fontSize: '0.78rem', color: '#f59e0b', fontWeight: 500 }}>
                                    {language === 'es'
                                      ? `Disponible nuevamente: ${reset.fullTimeDisplay} (${reset.relativeDisplay})`
                                      : `Available again: ${reset.fullTimeDisplay} (${reset.relativeDisplay})`}
                                  </div>
                                </div>
                              );
                            })()
                          ) : (
                            <div style={{
                              padding: '0.9rem 1rem',
                              borderRadius: '10px',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-secondary)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '0.75rem',
                              fontSize: '0.84rem',
                              color: 'var(--text-secondary)'
                            }}>
                              <span>
                                {language === 'es'
                                  ? 'No se pudieron cargar las temporadas.'
                                  : 'Could not load seasons.'}
                              </span>
                              {selectedItem.external_id && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem', flexShrink: 0 }}
                                  onClick={() => {
                                    const sid = selectedItem.external_id;
                                    setIsLoadingSeasons(true);
                                    setContentRateLimit(null);
                                    Promise.allSettled([
                                      apiClient.get(`/search/series/${sid}`).then(seriesRes => {
                                        const seriesData = seriesRes.data || {};
                                        const rawSeasons = seriesData?.seasons || [];
                                        if (rawSeasons.length > 0) {
                                          const sorted = [...rawSeasons].sort((a: any, b: any) => (a.season_number === 0 ? 1 : b.season_number === 0 ? -1 : a.season_number - b.season_number));
                                          setCachedSeriesMetadata(sid, { ...seriesData, seasons: sorted });
                                          setSeasons(sorted);
                                        }
                                        const resolvedDesc = seriesData.description || seriesData.overview;
                                        const resolvedDate = seriesData.release_date || seriesData.first_air_date;
                                        if (resolvedDesc || resolvedDate) {
                                          setSelectedItem((prev: any) => prev ? {
                                            ...prev,
                                            ...(!prev.description && resolvedDesc ? { description: resolvedDesc } : {}),
                                            ...(!prev.release_date && resolvedDate ? { release_date: resolvedDate } : {}),
                                            ...(resolvedDesc ? { custom_notes: JSON.stringify({ description: resolvedDesc, release_date: resolvedDate || prev.release_date || null }) } : {}),
                                          } : null);
                                        }
                                      }),
                                      apiClient.get(`/search/series/${sid}/episodes`).then(epRes => {
                                        if (Array.isArray(epRes.data) && epRes.data.length > 0) {
                                          setCachedSeries(`${sid}_all_episodes`, epRes.data);
                                          setCachedSeries(`${sid}_all_episodes_v2`, epRes.data);
                                          const grouped: { [k: number]: any[] } = {};
                                          epRes.data.forEach((ep: any) => {
                                            const sNum = ep.is_extra || ep.ep_type === 'insignificant_special' ? 0 : (ep.season_number ?? 1);
                                            if (!grouped[sNum]) grouped[sNum] = [];
                                            grouped[sNum].push(ep);
                                          });
                                          setSeasonEpisodes(prev => ({ ...prev, ...grouped }));
                                          const derived = Object.keys(grouped)
                                            .map(k => parseInt(k))
                                            .filter(k => k > 0)
                                            .sort((a, b) => a - b)
                                            .map(sNum => ({ id: sNum, season_number: sNum, episode_count: grouped[sNum].length }));
                                          if (derived.length > 0) {
                                            setSeasons(prev => (prev && prev.length > derived.length ? prev : derived));
                                          }
                                        }
                                      })
                                    ]).finally(() => setIsLoadingSeasons(false));
                                  }}
                                >
                                  {language === 'es' ? 'Reintentar' : 'Retry'}
                                </button>
                              )}
                            </div>
                          )
                        ) : (
                          (() => {
                            // 1. Calculate air date range for each regular season
                            const seasonDateRanges: Record<number, { start?: string, end?: string }> = {};
                            seasons.forEach((s: any) => {
                              if (s.season_number === 0 || s.is_extras) return;
                              const sEps = (seasonEpisodes[s.season_number] || []).filter((e: any) => e.air_date);
                              if (sEps.length > 0) {
                                const sortedDates = sEps.map((e: any) => e.air_date).sort();
                                seasonDateRanges[s.season_number] = {
                                  start: sortedDates[0],
                                  end: sortedDates[sortedDates.length - 1]
                                };
                              }
                            });

                            // 2. Extract standalone specials from cached all episodes
                            const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
                            const cachedAll = getCachedSeries(cacheKeyAll);
                            const standaloneSpecials: any[] = [];
                            if (cachedAll && Array.isArray(cachedAll)) {
                              cachedAll.forEach((ep: any) => {
                                const isSig = ep.is_significant_special || ep.ep_type === 'significant_special';
                                const isExt = ep.is_extra || ep.ep_type === 'insignificant_special' || ep.season_number === 0;
                                if (isSig && !isExt) {
                                  const parentSeason = ep.season_number;
                                  const parentRange = parentSeason ? seasonDateRanges[parentSeason] : null;
                                  const epDate = ep.air_date;
                                  const isInsideParentSeason = parentRange && parentRange.start && parentRange.end && epDate && epDate >= parentRange.start && epDate <= parentRange.end;
                                  if (!isInsideParentSeason) {
                                    standaloneSpecials.push(ep);
                                  }
                                }
                              });
                            }

                            standaloneSpecials.sort((a, b) => {
                              if (a.air_date && b.air_date) return new Date(a.air_date).getTime() - new Date(b.air_date).getTime();
                              return 0;
                            });

                            type TimelineItem = 
                              | { type: 'season'; season: any }
                              | { type: 'standalone_special'; episode: any };

                            const timeline: TimelineItem[] = [];
                            const regularSeasons = seasons.filter((s: any) => s.season_number > 0 && !s.is_extras).sort((a: any, b: any) => a.season_number - b.season_number);
                            let unplacedSpecials = [...standaloneSpecials];

                            regularSeasons.forEach((s: any) => {
                              const sRange = seasonDateRanges[s.season_number];
                              const sStart = sRange?.start;

                              if (sStart) {
                                const before = unplacedSpecials.filter(ep => ep.air_date && ep.air_date < sStart);
                                before.forEach(ep => timeline.push({ type: 'standalone_special', episode: ep }));
                                unplacedSpecials = unplacedSpecials.filter(ep => !ep.air_date || ep.air_date >= sStart);
                              }

                              timeline.push({ type: 'season', season: s });
                            });

                            unplacedSpecials.forEach(ep => timeline.push({ type: 'standalone_special', episode: ep }));

                            const extrasSeason = seasons.find((s: any) => s.season_number === 0 || s.is_extras);
                            if (extrasSeason) {
                              timeline.push({ type: 'season', season: extrasSeason });
                            }

                            return timeline.map((item) => {
                              if (item.type === 'standalone_special') {
                                const ep = item.episode;
                                const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_') || String(selectedItem?.external_id || '').startsWith('metron_series_');
                                const cleanEpId = String(ep.id || ep.external_id || '')
                                  .replace('cv_issue_metron_issue_', '')
                                  .replace('cv_issue_', '')
                                  .replace('metron_issue_', '')
                                  .replace('cv_', '')
                                  .replace('metron_', '');
                                const extIdKey = isComic
                                  ? (String(ep.external_id || ep.id).startsWith('metron_') || String(ep.external_id || ep.id).startsWith('cv_') ? String(ep.external_id || ep.id) : `metron_issue_${cleanEpId}`)
                                  : `tvm-ep-${ep.id}`;
                                const epNumFloat = parseFloat(ep.issue_number ?? ep.episode_number ?? -1);

                                const dbEp = (episodes || []).find(x => {
                                  if (isComic) {
                                    const xClean = String(x.external_id || '').replace('cv_issue_', '').replace('cv_', '');
                                    if (xClean && cleanEpId && xClean === cleanEpId) return true;
                                    if (x.external_id === extIdKey || x.external_id === ep.external_id) return true;
                                    if (epNumFloat >= 0 && parseFloat(x.episode_number ?? -1) === epNumFloat) return true;
                                    return false;
                                  }
                                  return x.external_id === extIdKey || x.id === ep.id;
                                });

                                const cachedIssueState = isComic ? (getCachedSeries(`issue_state_${extIdKey}`) || getCachedSeries(`issue_state_cv_issue_${cleanEpId}`)) : null;
                                const isCompleted = isComic
                                  ? (!!globalProgress[extIdKey] || !!globalProgress[cleanEpId] || !!dbEp?.is_completed || !!dbEp?.completed_at || (cachedIssueState && (cachedIssueState.status === 'read' || cachedIssueState.is_completed)))
                                  : (!!globalProgress[extIdKey] || !!dbEp?.is_completed);

                                return (
                                  <div
                                    key={`standalone-${ep.id}`}
                                    className="episode-item-row"
                                    onClick={() => {
                                      const specTitle = isComic
                                        ? ((ep.name && (ep.name.includes('#') || ep.name.toLowerCase().includes(selectedItem.title.toLowerCase())))
                                            ? ep.name
                                            : `${selectedItem.title} #${ep.issue_number || ep.episode_number || 1}${ep.name ? ` - ${ep.name}` : ''}`)
                                        : `${selectedItem.title} - ${language === 'es' ? 'Especial' : 'Special'} • ${ep.name || 'Untitled'}`;
                                      onOpenItem && onOpenItem({
                                        id: dbEp ? dbEp.id : ep.id,
                                        list_id: selectedItem.tracking_list_id,
                                        item_type: isComic ? 'comic' : 'episode',
                                        external_id: extIdKey,
                                        title: specTitle,
                                        image_url: ep.image_url || ep.image?.original || ep.image?.medium || ep.still_path || selectedItem.image_url,
                                        custom_notes: JSON.stringify({ description: ep.overview || '', release_date: ep.air_date || null }),
                                        completed_at: dbEp?.completed_at,
                                        is_completed: isCompleted,
                                        season_number: ep.season_number,
                                        episode_number: ep.episode_number,
                                        issue_number: ep.issue_number ?? ep.episode_number,
                                        rawEpisodeId: ep.id,
                                        release_date: ep.air_date,
                                        parent_series: selectedItem
                                      });
                                    }}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'stretch',
                                      justifyContent: 'space-between',
                                      padding: 0,
                                      background: 'rgba(245, 158, 11, 0.05)',
                                      border: '1px dashed rgba(245, 158, 11, 0.35)',
                                      borderRadius: '6px',
                                      gap: '0.75rem',
                                      overflow: 'hidden',
                                      cursor: 'pointer'
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', minWidth: 0, overflow: 'hidden', flex: 1, padding: '0.45rem 0 0.45rem 0.65rem' }}>
                                      <span style={{
                                        fontSize: '0.68rem',
                                        fontWeight: 700,
                                        textTransform: 'uppercase',
                                        background: 'rgba(245, 158, 11, 0.15)',
                                        color: '#f59e0b',
                                        border: '1px solid rgba(245, 158, 11, 0.35)',
                                        padding: '0.1rem 0.35rem',
                                        borderRadius: '4px',
                                        flexShrink: 0
                                      }}>
                                        {language === 'es' ? 'Especial' : 'Special'}
                                      </span>
                                      <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={ep.name || 'Untitled'}>
                                        {ep.name || 'Untitled'}
                                      </span>
                                      {(() => {
                                        const formattedAir = formatReleaseDate(ep.air_date);
                                        return formattedAir ? (
                                          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                                            ({formattedAir})
                                          </span>
                                        ) : null;
                                      })()}
                                    </div>
                                    <div style={{ position: 'relative', flexShrink: 0, alignSelf: 'stretch', display: 'inline-flex', alignItems: 'stretch', gap: 0 }} onClick={(e) => e.stopPropagation()}>
                                      <button
                                        type="button"
                                        disabled={!user}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleToggleSpecialSkip(ep, extIdKey);
                                        }}
                                        title={
                                          skippedSpecials[extIdKey]
                                            ? (language === 'es' ? 'Dejar de saltear especial' : 'Unskip special')
                                            : (language === 'es' ? 'Saltear especial' : 'Skip special')
                                        }
                                        aria-label={
                                          skippedSpecials[extIdKey]
                                            ? (language === 'es' ? 'Dejar de saltear especial' : 'Unskip special')
                                            : (language === 'es' ? 'Saltear especial' : 'Skip special')
                                        }
                                        style={{
                                          background: skippedSpecials[extIdKey] ? 'rgba(148, 163, 184, 0.24)' : 'transparent',
                                          border: 'none',
                                          borderLeft: '1px solid var(--border-color)',
                                          borderRadius: 0,
                                          minWidth: '38px',
                                          height: '100%',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          cursor: user ? 'pointer' : 'default',
                                          color: skippedSpecials[extIdKey] ? '#94a3b8' : 'var(--text-muted)',
                                          opacity: skippedSpecials[extIdKey] ? 1 : 0.75,
                                          transition: 'all 0.2s ease',
                                          padding: '0 0.6rem'
                                        }}
                                      >
                                        <SkipForward size={13} />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!user}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const currentIsCompleted = isCompleted;
                                          if (currentIsCompleted) {
                                            setEpisodeActionItem({ ep, listId: selectedItem.tracking_list_id });
                                          } else {
                                            const missing = getMissingPreviousEpisodesForEp(ep);
                                            if (missing.length > 0) {
                                              setPendingPreviousPrompt({
                                                type: 'episode',
                                                targetEp: ep,
                                                missingEpisodes: missing
                                              });
                                              return;
                                            }
                                            if (skippedSpecials[extIdKey]) {
                                              setSkippedSpecials(prev => {
                                                const next = { ...prev };
                                                delete next[extIdKey];
                                                try { localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(next)); } catch {}
                                                return next;
                                              });
                                            }
                                            setGlobalProgress(prev => ({ ...prev, [extIdKey]: true, ...(isComic ? { [cleanEpId]: true } : {}) }));
                                            handleToggleEpisode(selectedItem.tracking_list_id, ep);
                                          }
                                        }}
                                        style={{
                                          background: isCompleted ? `var(--color-${selectedItem.item_type || 'movie'})` : 'transparent',
                                          border: 'none',
                                          borderLeft: '1px solid var(--border-color)',
                                          borderRadius: 0,
                                          minWidth: '38px',
                                          height: '100%',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          cursor: user ? 'pointer' : 'default',
                                          color: isCompleted ? `var(--color-text-${selectedItem.item_type || 'movie'})` : 'var(--text-muted)',
                                          opacity: isCompleted ? 1 : 0.75,
                                          transition: 'all 0.2s ease',
                                          padding: '0 0.6rem'
                                        }}
                                      >
                                        <Check size={14} strokeWidth={2.75} />
                                      </button>
                                    </div>
                                  </div>
                                );
                              }

                              const s = item.season;
                              const isSeasonActive = activeSeason === s.season_number;
                              const seasonAccentVar = `var(--color-${selectedItem.item_type || 'series'})`;
                              const { isSeasonDone, isSeasonPartial, watchedCount } = (() => {
                                const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
                                const cachedAll = getCachedSeries(cacheKeyAll) || [];

                                const isEpWatched = (epId: any, seasonNum?: number, epNum?: number) => {
                                  if (!epId) return false;
                                  const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_');
                                  if (isComic) {
                                    const cleanId = String(epId).replace('cv_issue_', '').replace('cv_', '');
                                    const extId = `cv_issue_${cleanId}`;
                                    if (globalProgress[extId] !== undefined) return !!globalProgress[extId];
                                    if (globalProgress[cleanId] !== undefined) return !!globalProgress[cleanId];
                                    if (globalProgress[String(epId)] !== undefined) return !!globalProgress[String(epId)];
                                    const cachedState = getCachedSeries(`issue_state_${extId}`) || getCachedSeries(`issue_state_cv_issue_${cleanId}`);
                                    if (cachedState && (cachedState.status === 'read' || cachedState.is_completed)) return true;
                                    const found = (episodes || []).find((x: any) => {
                                      const xClean = String(x.external_id || x.id || '').replace('cv_issue_', '').replace('cv_', '');
                                      return xClean === cleanId || x.external_id === extId || x.id === epId;
                                    });
                                    return !!found?.is_completed;
                                  }
                                  const extId = typeof epId === 'string' && epId.startsWith('tvm-ep-') ? epId : `tvm-ep-${epId}`;
                                  if (globalProgress[extId] !== undefined) return !!globalProgress[extId];
                                  const found = (episodes || []).find(x => 
                                    x.external_id === extId || 
                                    x.id === epId ||
                                    (x.season_number === seasonNum && x.episode_number === epNum)
                                  );
                                  return !!found?.is_completed;
                                };

                                let seasonEps = seasonEpisodes[s.season_number];
                                if (!seasonEps || seasonEps.length === 0) {
                                  seasonEps = cachedAll.filter((e: any) => e.season_number === s.season_number);
                                }

                                if (!seasonEps || seasonEps.length === 0) return { isSeasonDone: false, isSeasonPartial: false, watchedCount: 0 };

                                const isExtrasSeason = s.season_number === 0 || s.is_extras;
                                if (isExtrasSeason) {
                                  const wCount = seasonEps.filter((e: any) => isEpWatched(e.id, e.season_number, e.episode_number)).length;
                                  const extrasAllDone = seasonEps.length > 0 && wCount === seasonEps.length;
                                  return {
                                    isSeasonDone: extrasAllDone,
                                    isSeasonPartial: false,
                                    watchedCount: wCount
                                  };
                                }

                                const regularEps = seasonEps.filter((e: any) => !e.is_extra && e.ep_type !== 'insignificant_special' && !e.is_significant_special && e.ep_type !== 'significant_special');
                                const sigSpecials = seasonEps.filter((e: any) => e.is_significant_special || e.ep_type === 'significant_special');

                                const wCount = seasonEps.filter((e: any) => isEpWatched(e.id, e.season_number, e.episode_number)).length;
                                const regularAllDone = regularEps.length > 0 && regularEps.every((e: any) => isEpWatched(e.id, e.season_number, e.episode_number));
                                const sigAllDone = sigSpecials.length === 0 || sigSpecials.every((e: any) => isEpWatched(e.id, e.season_number, e.episode_number));

                                return {
                                  isSeasonDone: regularAllDone && sigAllDone,
                                  isSeasonPartial: regularAllDone && !sigAllDone,
                                  watchedCount: wCount
                                };
                              })();

                              const seasonLabel = s.season_number > 0 
                                ? `${language === 'es' ? 'Temporada' : 'Season'} ${s.season_number}` 
                                : (language === 'es' ? 'Extras' : 'Extras');

                              const displayedSeasonEps = (seasonEpisodes[s.season_number] && seasonEpisodes[s.season_number].length > 0)
                                ? seasonEpisodes[s.season_number]
                                : ((getCachedSeries(`${selectedItem.external_id}_all_episodes`) || []).filter((e: any) => e.season_number === s.season_number));

                              const totalSeasonEpCount = displayedSeasonEps.length > 0 ? displayedSeasonEps.length : s.episode_count;
                              const countUnitLabel = totalSeasonEpCount === 1
                                ? (language === 'es' ? 'episodio' : 'episode')
                                : (language === 'es' ? 'episodios' : 'episodes');

                              return (
                                <div
                                  key={`season_${s.season_number}`}
                                  className={`season-accordion-card${isSeasonActive ? ' is-expanded' : ''}`}
                                  style={{ '--season-accent': seasonAccentVar } as React.CSSProperties}
                                >
                                    <div
                                      role="button"
                                      tabIndex={0}
                                      className="season-accordion-header"
                                      style={{ padding: 0, alignItems: 'stretch', overflow: 'hidden' }}
                                      onClick={() => {
                                        hasManuallyToggledSeasonRef.current = true;
                                        if (isSeasonActive) {
                                          setActiveSeason(null);
                                        } else {
                                          hasUserScrolledSeasonContainerRef.current = false;
                                          setActiveSeason(s.season_number);
                                          handleLoadSeasonEpisodes(selectedItem.external_id, s.season_number);
                                        }
                                      }}
                                    >
                                      {/* Left side: Chevron icon and Season Title */}
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: 1, padding: '0.7rem 0 0.7rem 0.9rem' }}>
                                        <span style={{ display: 'inline-flex', alignItems: 'center', color: isSeasonActive ? seasonAccentVar : 'var(--text-muted)', flexShrink: 0, transition: 'color 0.18s ease' }}>
                                          {isSeasonActive ? <ChevronDown size={18} strokeWidth={2.5} /> : <ChevronRight size={18} strokeWidth={2.2} />}
                                        </span>
                                        <span style={{ minWidth: 0, display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', rowGap: '0.2rem' }}>
                                          <span>{seasonLabel}</span>
                                          <span className="season-count-pill">
                                            {watchedCount > 0 && watchedCount < totalSeasonEpCount
                                              ? `${watchedCount}/${totalSeasonEpCount} ${countUnitLabel}`
                                              : `${totalSeasonEpCount} ${countUnitLabel}`}
                                          </span>
                                        </span>
                                      </div>

                                      {/* Right side: Season Completion Checkmark matching episode items */}
                                      <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0, marginLeft: '0.5rem' }}>
                                        <button
                                          type="button"
                                          onClick={async (e) => {
                                            e.stopPropagation();
                                            if (isSeasonDone || isSeasonPartial) {
                                              setSeasonActionItem(s);
                                              return;
                                            }

                                            const missing = getMissingPreviousEpisodesForSeason(s);
                                            if (missing.length > 0) {
                                              setPendingPreviousPrompt({
                                                type: 'season',
                                                targetSeason: s,
                                                missingEpisodes: missing
                                              });
                                              return;
                                            }

                                            let effectiveListId = selectedItem.tracking_list_id;
                                            if (!effectiveListId) {
                                              const defaultStatus = 'watching';
                                              const tracked = await ensureTracked(defaultStatus);
                                              if (!tracked) return;
                                              effectiveListId = tracked.tracking_list_id || tracked;
                                            }
                                            
                                            const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
                                            let allEps = getCachedSeries(cacheKeyAll) || [];
                                            let seasonEps = seasonEpisodes[s.season_number];
                                            if (!seasonEps || seasonEps.length === 0) {
                                              seasonEps = allEps.filter((e: any) => e.season_number === s.season_number);
                                            }

                                            const isExtrasSeason = s.season_number === 0 || s.is_extras;
                                            const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_');
                                            const newProgress: Record<string, boolean> = {};
                                            seasonEps.forEach((e: any) => {
                                              if (isExtrasSeason || (!e.is_extra && e.ep_type !== 'insignificant_special')) {
                                                if (isComic) {
                                                  const cleanId = String(e.id || e.external_id || '').replace('cv_issue_', '').replace('cv_', '');
                                                  newProgress[`cv_issue_${cleanId}`] = true;
                                                  newProgress[cleanId] = true;
                                                  newProgress[String(e.id)] = true;
                                                  const readState = { status: 'read', is_completed: true, pages_read: e.page_count || e.total_pages || null, total_pages: e.page_count || e.total_pages || null };
                                                  setCachedSeries(`issue_state_cv_issue_${cleanId}`, readState);
                                                  setCachedSeries(`issue_state_cv_issue_${e.id}`, readState);
                                                  if (e.external_id) setCachedSeries(`issue_state_${e.external_id}`, readState);
                                                } else {
                                                  newProgress[`tvm-ep-${e.id}`] = true;
                                                }
                                              }
                                            });
                                            setGlobalProgress(prev => ({ ...prev, ...newProgress }));

                                            setLoadingSeasonNum(s.season_number);
                                            setBulkProgressLabel(
                                              language === 'es'
                                                ? `Guardando Temporada ${s.season_number}...`
                                                : `Saving Season ${s.season_number}...`
                                            );
                                            try {
                                              await apiClient.post(`/lists/${effectiveListId}/bulk-toggle-season`, {
                                                season_number: s.season_number,
                                                episodes: seasonEps || null,
                                                completed: true
                                              });

                                              const listRes = await apiClient.get(`/lists/${effectiveListId}`);
                                              const updatedList = listRes.data.items || [];
                                              setEpisodes(updatedList);
                                              await checkCompletionStatus(effectiveListId, updatedList);
                                              syncUpcomingCacheForWork(selectedItem, updatedList);
                                              window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: selectedItem } }));
                                              window.dispatchEvent(new CustomEvent('progress-updated', { detail: { item: selectedItem } }));
                                              window.dispatchEvent(new CustomEvent('activity-created', { detail: { item: selectedItem } }));
                                              onUpdate && onUpdate();
                                            } catch (err) {
                                              console.error("Failed to mark season as completed", err);
                                            } finally {
                                              setLoadingSeasonNum(null);
                                              setBulkProgressLabel(null);
                                            }
                                          }}
                                          style={{
                                            background: isSeasonDone 
                                              ? `var(--color-${selectedItem.item_type || 'movie'})` 
                                              : isSeasonPartial 
                                                ? `color-mix(in srgb, var(--color-${selectedItem.item_type || 'movie'}) 16%, transparent)` 
                                                : 'transparent',
                                            border: 'none',
                                            borderLeft: '1px solid var(--border-color)',
                                            borderRadius: 0,
                                            minWidth: '42px',
                                            alignSelf: 'stretch',
                                            height: '100%',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            cursor: user ? 'pointer' : 'default',
                                            color: isSeasonDone 
                                              ? `var(--color-text-${selectedItem.item_type || 'movie'})` 
                                              : isSeasonPartial 
                                                ? `var(--color-${selectedItem.item_type || 'movie'})` 
                                                : 'var(--text-muted)',
                                            opacity: isSeasonDone || isSeasonPartial ? 1 : 0.75,
                                            padding: '0 0.7rem',
                                            transition: 'all 0.2s ease'
                                          }}
                                          title={isSeasonDone ? (language === 'es' ? 'Temporada completa' : 'Completed') : isSeasonPartial ? (language === 'es' ? 'Regular completo (pendientes especiales)' : 'Regular completed') : ''}
                                        >
                                          {loadingSeasonNum === s.season_number ? <Loader2 size={14} className="spin" /> : <Check size={15} strokeWidth={2.75} />}
                                        </button>
                                      </div>
                                    </div>

                                    {isSeasonActive && (
                                       <div 
                                         className="season-episodes-drawer"
                                         onWheel={() => { hasUserScrolledSeasonContainerRef.current = true; }}
                                         onTouchMove={() => { hasUserScrolledSeasonContainerRef.current = true; }}
                                         onMouseDown={() => { hasUserScrolledSeasonContainerRef.current = true; }}
                                       >
                                         <div className="season-episodes-rail">
                                         {contentRateLimit && displayedSeasonEps.length === 0 && (contentRateLimit.resetAt * 1000 > Date.now()) ? (
                                            (() => {
                                              const reset = formatContentResetInfo(contentRateLimit.resetAt, language);
                                              return (
                                                <div style={{
                                                  padding: '1rem',
                                                  margin: '0.25rem 0',
                                                  borderRadius: '8px',
                                                  border: '1px solid rgba(245, 158, 11, 0.4)',
                                                  background: 'rgba(245, 158, 11, 0.08)',
                                                  color: 'var(--text-primary)',
                                                  display: 'flex',
                                                  flexDirection: 'column',
                                                  gap: '0.4rem',
                                                  fontSize: '0.85rem'
                                                }}>
                                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, color: '#f59e0b' }}>
                                                    <Clock size={16} />
                                                    <span>{language === 'es' ? 'Límite de consultas alcanzado' : 'Rate limit reached'}</span>
                                                  </div>
                                                  <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                                                    {language === 'es'
                                                      ? 'Se ha alcanzado temporalmente el cupo de solicitudes de la API de series. No se pudieron cargar los episodios en este momento.'
                                                      : 'The API rate limit has been reached. Episodes could not be loaded at this time.'}
                                                  </p>
                                                  <div style={{ fontSize: '0.8rem', color: '#f59e0b', fontWeight: 500, marginTop: '0.2rem' }}>
                                                    {language === 'es'
                                                      ? `Disponible nuevamente: ${reset.fullTimeDisplay} (${reset.relativeDisplay})`
                                                      : `Available again: ${reset.fullTimeDisplay} (${reset.relativeDisplay})`}
                                                  </div>
                                                </div>
                                              );
                                            })()
                                          ) : isLoadingSeasonEpisodes && displayedSeasonEps.length === 0 ? (
                                           <div style={{ padding: '1rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                                             {language === 'es' ? 'Cargando contenido...' : 'Loading...'}
                                           </div>
                                         ) : displayedSeasonEps.length === 0 ? (
                                           <div style={{ padding: '0.85rem 1rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                                             <span>{language === 'es' ? 'No se encontraron episodios.' : 'No episodes found.'}</span>
                                             {selectedItem.external_id && (
                                               <button
                                                 type="button"
                                                 className="btn-secondary"
                                                 style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem', flexShrink: 0 }}
                                                 onClick={(e) => {
                                                   e.stopPropagation();
                                                   handleLoadSeasonEpisodes(selectedItem.external_id, s.season_number);
                                                 }}
                                               >
                                                 {language === 'es' ? 'Reintentar' : 'Retry'}
                                               </button>
                                             )}
                                           </div>
                                         ) : (() => {
                                             const nextCandidate = (() => {
                                               const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_') || String(selectedItem?.external_id || '').startsWith('metron_series_');
                                               const cacheKeyAll = `${selectedItem?.external_id}_all_episodes`;
                                               const allEps = getCachedSeries(cacheKeyAll) || [];
                                               return findNextEpisodeCandidate(allEps, episodes, globalProgress, isComic).nextEp;
                                             })();

                                             return displayedSeasonEps.map((ep: any) => {
                                               const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_') || String(selectedItem?.external_id || '').startsWith('metron_series_');
                                               const cleanEpId = String(ep.id || ep.external_id || '').replace('cv_issue_metron_issue_', '').replace('cv_issue_', '').replace('metron_issue_', '').replace('cv_', '').replace('metron_', '');
                                               const extIdKey = isComic ? (String(ep.external_id || ep.id).startsWith('metron_') || String(ep.external_id || ep.id).startsWith('cv_') ? String(ep.external_id || ep.id) : `metron_issue_${cleanEpId}`) : `tvm-ep-${ep.id}`;
                                               const epNumFloat = parseFloat(ep.issue_number ?? ep.episode_number ?? -1);

                                               const isCandidateNext = nextCandidate && (
                                                 String(ep.id).replace('tvm-ep-', '') === String(nextCandidate.id).replace('tvm-ep-', '') ||
                                                 (ep.season_number === nextCandidate.season_number && ep.episode_number != null && ep.episode_number === nextCandidate.episode_number) ||
                                                 (isComic && epNumFloat >= 0 && epNumFloat === parseFloat(nextCandidate.issue_number ?? nextCandidate.episode_number ?? -1))
                                               );

                                               const dbEp = (episodes || []).find(x => {
                                                 if (isComic) {
                                                   const xClean = String(x.external_id || '').replace('cv_issue_metron_issue_', '').replace('cv_issue_', '').replace('metron_issue_', '').replace('cv_', '').replace('metron_', '');
                                                   if (xClean && cleanEpId && xClean === cleanEpId) return true;
                                                   if (x.external_id === extIdKey || x.external_id === ep.external_id) return true;
                                                   if (epNumFloat >= 0 && parseFloat(x.episode_number ?? -1) === epNumFloat) return true;
                                                   return false;
                                                 }
                                                 return x.external_id === extIdKey || x.id === ep.id;
                                               });

                                               const cachedIssueState = isComic ? (getCachedSeries(`issue_state_${extIdKey}`) || getCachedSeries(`issue_state_metron_issue_${cleanEpId}`) || getCachedSeries(`issue_state_cv_issue_${cleanEpId}`)) : null;
                                               const isCompleted = isComic
                                                 ? (!!globalProgress[extIdKey] || !!globalProgress[cleanEpId] || !!dbEp?.is_completed || !!dbEp?.completed_at || (cachedIssueState && (cachedIssueState.status === 'read' || cachedIssueState.is_completed)))
                                                 : (!!globalProgress[extIdKey] || !!dbEp?.is_completed);

                                               const isSpecial = ep.is_significant_special || ep.ep_type === 'significant_special' || (ep.episode_number == null && !ep.is_extra && ep.season_number > 0);
                                               const isExtra = ep.is_extra || ep.ep_type === 'insignificant_special' || ep.season_number === 0;

                                               return (
                                                <div
                                                  key={ep.id || `s${s.season_number}_e${ep.episode_number}`}
                                                  className={`episode-item-row${isCompleted ? ' is-completed' : ''}`}
                                                  style={{ padding: 0, alignItems: 'stretch', overflow: 'hidden' }}
                                                  ref={(el) => {
                                                    if (el && isCandidateNext && !hasUserScrolledSeasonContainerRef.current) {
                                                      const container = el.closest('.season-episodes-drawer') as HTMLElement | null;
                                                      if (container) {
                                                        const prevEl = el.previousElementSibling as HTMLElement | null;
                                                        const targetEl = prevEl || el;
                                                        const topPos = Math.max(0, targetEl.offsetTop - 8);
                                                        if (Math.abs(container.scrollTop - topPos) > 4) {
                                                          container.scrollTop = topPos;
                                                        }
                                                      }
                                                    }
                                                  }}
                                                  onClick={() => {
                                                    const seasonEpTitle = isComic
                                                      ? ((ep.name && (ep.name.includes('#') || ep.name.toLowerCase().includes(selectedItem.title.toLowerCase())))
                                                          ? ep.name
                                                          : `${selectedItem.title} #${ep.issue_number || ep.episode_number || 1}${ep.name ? ` - ${ep.name}` : ''}`)
                                                      : `${selectedItem.title} - ${ep.season_number > 0 ? (ep.season_number < 10 ? 'S0' + ep.season_number : 'S' + ep.season_number) : (language === 'es' ? 'Extras' : 'Extras')}${ep.episode_number != null ? (ep.episode_number < 10 ? 'E0' + ep.episode_number : 'E' + ep.episode_number) : (isSpecial ? ' • ' + (language === 'es' ? 'Especial' : 'Special') : '')} - ${ep.name || 'Untitled'}`;
                                                    onOpenItem && onOpenItem({
                                                      id: dbEp ? dbEp.id : ep.id,
                                                      list_id: selectedItem.tracking_list_id,
                                                      item_type: isComic ? 'comic' : 'episode',
                                                      external_id: extIdKey,
                                                      title: seasonEpTitle,
                                                      image_url: ep.image_url || ep.image?.original || ep.image?.medium || ep.still_path || selectedItem.image_url,
                                                      custom_notes: JSON.stringify({ description: ep.overview || '', release_date: ep.air_date || null }),
                                                      completed_at: dbEp?.completed_at,
                                                      is_completed: isCompleted,
                                                      season_number: ep.season_number,
                                                      episode_number: ep.episode_number,
                                                      issue_number: ep.issue_number ?? ep.episode_number,
                                                      rawEpisodeId: ep.id,
                                                      release_date: ep.air_date,
                                                      parent_series: selectedItem
                                                    });
                                                  }}
                                                >
                                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0, overflow: 'hidden', flex: 1, padding: '0.55rem 0 0.55rem 0.75rem' }}>
                                                    {isSpecial && (
                                                      <span style={{
                                                        fontSize: '0.68rem',
                                                        fontWeight: 700,
                                                        textTransform: 'uppercase',
                                                        background: 'rgba(245, 158, 11, 0.15)',
                                                        color: '#f59e0b',
                                                        border: '1px solid rgba(245, 158, 11, 0.35)',
                                                        padding: '0.1rem 0.35rem',
                                                        borderRadius: '4px',
                                                        flexShrink: 0
                                                      }}>
                                                        {language === 'es' ? 'Especial' : 'Special'}
                                                      </span>
                                                    )}
                                                    {isExtra && (
                                                      <span style={{
                                                        fontSize: '0.68rem',
                                                        fontWeight: 700,
                                                        textTransform: 'uppercase',
                                                        background: 'rgba(148, 163, 184, 0.15)',
                                                        color: 'var(--text-muted)',
                                                        border: '1px solid var(--border-color)',
                                                        padding: '0.1rem 0.35rem',
                                                        borderRadius: '4px',
                                                        flexShrink: 0
                                                      }}>
                                                        {language === 'es' ? 'Extra' : 'Extra'}
                                                      </span>
                                                    )}
                                                    {ep.episode_number != null && (
                                                      <span className="episode-num-badge">
                                                        {`E${ep.episode_number < 10 ? `0${ep.episode_number}` : ep.episode_number}`}
                                                      </span>
                                                    )}
                                                    <span style={{ fontSize: '0.84rem', fontWeight: 450, color: isCompleted ? 'var(--text-secondary)' : 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={ep.name || 'Untitled'}>
                                                      {ep.name || 'Untitled'}
                                                    </span>
                                                  </div>
                                                  <div style={{ position: 'relative', flexShrink: 0, alignSelf: 'stretch', display: 'inline-flex', alignItems: 'stretch', gap: 0 }} onClick={(e) => e.stopPropagation()}>
                                                    {isSpecial && !isExtra && !isComic && (
                                                      <button
                                                        type="button"
                                                        disabled={!user}
                                                        onClick={(e) => {
                                                          e.stopPropagation();
                                                          handleToggleSpecialSkip(ep, extIdKey);
                                                        }}
                                                        title={
                                                          skippedSpecials[extIdKey]
                                                            ? (language === 'es' ? 'Dejar de saltear especial' : 'Unskip special')
                                                            : (language === 'es' ? 'Saltear especial' : 'Skip special')
                                                        }
                                                        aria-label={
                                                          skippedSpecials[extIdKey]
                                                            ? (language === 'es' ? 'Dejar de saltear especial' : 'Unskip special')
                                                            : (language === 'es' ? 'Saltear especial' : 'Skip special')
                                                        }
                                                        style={{
                                                          background: skippedSpecials[extIdKey] ? 'rgba(148, 163, 184, 0.24)' : 'transparent',
                                                          border: 'none',
                                                          borderLeft: '1px solid var(--border-color)',
                                                          borderRadius: 0,
                                                          minWidth: '38px',
                                                          height: '100%',
                                                          display: 'inline-flex',
                                                          alignItems: 'center',
                                                          justifyContent: 'center',
                                                          cursor: user ? 'pointer' : 'default',
                                                          color: skippedSpecials[extIdKey] ? '#94a3b8' : 'var(--text-muted)',
                                                          opacity: skippedSpecials[extIdKey] ? 1 : 0.75,
                                                          transition: 'all 0.2s ease',
                                                          padding: '0 0.6rem'
                                                        }}
                                                      >
                                                        <SkipForward size={13} />
                                                      </button>
                                                    )}
                                                    <button
                                                      type="button"
                                                      disabled={!user}
                                                      onClick={(e) => {
                                                        e.stopPropagation();
                                                        const currentIsCompleted = isCompleted;
                                                        if (currentIsCompleted) {
                                                          setEpisodeActionItem({ ep, listId: selectedItem.tracking_list_id });
                                                        } else {
                                                          const missing = getMissingPreviousEpisodesForEp(ep);
                                                          if (missing.length > 0) {
                                                            setPendingPreviousPrompt({
                                                              type: 'episode',
                                                              targetEp: ep,
                                                              missingEpisodes: missing
                                                            });
                                                            return;
                                                          }
                                                          if (skippedSpecials[extIdKey]) {
                                                            setSkippedSpecials(prev => {
                                                              const next = { ...prev };
                                                              delete next[extIdKey];
                                                              try { localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(next)); } catch {}
                                                              return next;
                                                            });
                                                          }
                                                          setGlobalProgress(prev => ({ ...prev, [extIdKey]: true, ...(isComic ? { [cleanEpId]: true } : {}) }));
                                                          handleToggleEpisode(selectedItem.tracking_list_id, ep);
                                                        }
                                                      }}
                                                      style={{
                                                        background: isCompleted ? `var(--color-${selectedItem.item_type || 'movie'})` : 'transparent',
                                                        border: 'none',
                                                        borderLeft: '1px solid var(--border-color)',
                                                        borderRadius: 0,
                                                        minWidth: '38px',
                                                        height: '100%',
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        cursor: user ? 'pointer' : 'default',
                                                        color: isCompleted ? `var(--color-text-${selectedItem.item_type || 'movie'})` : 'var(--text-muted)',
                                                        opacity: isCompleted ? 1 : 0.75,
                                                        transition: 'all 0.2s ease',
                                                        padding: '0 0.6rem'
                                                      }}
                                                    >
                                                      <Check size={14} strokeWidth={2.75} />
                                                    </button>
                                                  </div>
                                                </div>
                                            );
                                          });
                                        })()}
                                        </div>
                                      </div>
                                    )}
                                </div>
                              );
                            });
                          })()
                        )}
                      </div>

                      {/* PRO Consumption History for Series (Rendered below seasons & episodes) */}
                      {consumptionHistory.length > 1 && (() => {
                        const hasHistoryAccess = canUseReconsumptionHistory(user, selectedItem?.item_type);
                        const openPro = () => window.dispatchEvent(new CustomEvent('open-pro-modal'));
                        const placeholderRows = [
                          { num: consumptionHistory.length, date: '18 oct 2026', time: '21:30', latest: true },
                          { num: Math.max(1, consumptionHistory.length - 1), date: '04 jul 2026', time: '19:15', latest: false },
                          { num: Math.max(1, consumptionHistory.length - 2), date: '12 feb 2026', time: '16:40', latest: false },
                        ].slice(0, Math.min(consumptionHistory.length, 3));
                        return (
                        <div
                          onClick={!hasHistoryAccess ? openPro : undefined}
                          role={!hasHistoryAccess ? 'button' : undefined}
                          tabIndex={!hasHistoryAccess ? 0 : undefined}
                          style={{
                            cursor: !hasHistoryAccess ? 'pointer' : undefined,
                          marginTop: '0.85rem',
                          padding: '0.65rem 0.85rem',
                          background: 'rgba(124, 58, 237, 0.05)',
                          border: '1px solid rgba(124, 58, 237, 0.2)',
                          borderRadius: '8px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.4rem'
                        }}>
                          <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.5rem',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            color: 'var(--accent-primary)',
                            textTransform: 'uppercase',
                            letterSpacing: '0.5px'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <Calendar size={14} />
                              <span>{language === 'es' ? (selectedItem?.item_type === 'comic' ? 'Historial de registros (volumen completo)' : 'Historial de registros (serie completa)') : (selectedItem?.item_type === 'comic' ? 'Full Volume Consumption History' : 'Full Series Consumption History')}</span>
                              <span style={{
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                padding: '0.08rem 0.42rem',
                                borderRadius: '999px',
                                background: 'color-mix(in srgb, var(--accent-primary) 16%, transparent)',
                                color: 'var(--accent-primary)',
                              }}>
                                {consumptionHistory.length}
                              </span>
                            </div>
                            <span style={{
                              fontSize: '0.65rem',
                              background: 'color-mix(in srgb, var(--accent-primary) 14%, transparent)',
                              border: '1px solid color-mix(in srgb, var(--accent-primary) 35%, transparent)',
                              color: 'var(--accent-primary)',
                              padding: '0.12rem 0.5rem',
                              borderRadius: '999px',
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem'
                            }}>
                              <Crown size={11} />
                              PREMIUM
                            </span>
                          </div>
                          {hasHistoryAccess ? (
                          <div style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.35rem',
                            maxHeight: '124px',
                            overflowY: 'auto',
                            paddingRight: '0.35rem'
                          }}>
                            {consumptionHistory.map((dStr, idx) => {
                              const dateObj = new Date(dStr);
                              const isValidDate = !isNaN(dateObj.getTime());
                              const datePart = isValidDate
                                ? dateObj.toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', {
                                    year: 'numeric',
                                    month: 'short',
                                    day: 'numeric',
                                  })
                                : dStr;
                              const timePart = isValidDate
                                ? dateObj.toLocaleTimeString(language === 'es' ? 'es-ES' : 'en-US', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : '';
                              const isLatest = idx === 0;
                              const isFirst = idx === consumptionHistory.length - 1 && consumptionHistory.length > 1;

                              return (
                                <div key={idx} style={{
                                  minHeight: '34px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '0.65rem',
                                  padding: '0.35rem 0.55rem',
                                  borderRadius: '8px',
                                  background: isLatest ? 'color-mix(in srgb, var(--accent-primary) 8%, transparent)' : 'rgba(255, 255, 255, 0.02)',
                                  border: isLatest ? '1px solid color-mix(in srgb, var(--accent-primary) 22%, transparent)' : '1px solid transparent',
                                  fontSize: '0.78rem',
                                  color: 'var(--text-secondary)'
                                }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                                    <span style={{
                                      width: '8px',
                                      height: '8px',
                                      borderRadius: '50%',
                                      flexShrink: 0,
                                      background: isLatest ? 'var(--accent-primary)' : 'rgba(148, 163, 184, 0.45)',
                                      boxShadow: isLatest ? '0 0 8px color-mix(in srgb, var(--accent-primary) 60%, transparent)' : 'none',
                                    }} />
                                    <span style={{
                                      fontSize: '0.72rem',
                                      fontWeight: 700,
                                      color: isLatest ? 'var(--text-primary)' : 'var(--text-secondary)',
                                      background: 'rgba(255, 255, 255, 0.06)',
                                      padding: '0.08rem 0.4rem',
                                      borderRadius: '6px',
                                    }}>
                                      #{consumptionHistory.length - idx}
                                    </span>
                                    {isLatest && (
                                      <span style={{
                                        fontSize: '0.66rem',
                                        fontWeight: 700,
                                        color: 'var(--accent-primary)',
                                        background: 'color-mix(in srgb, var(--accent-primary) 14%, transparent)',
                                        padding: '0.06rem 0.38rem',
                                        borderRadius: '999px',
                                      }}>
                                        {language === 'es' ? 'Última vez' : 'Latest'}
                                      </span>
                                    )}
                                    {isFirst && (
                                      <span style={{
                                        fontSize: '0.66rem',
                                        fontWeight: 600,
                                        color: 'var(--text-secondary)',
                                        background: 'rgba(255, 255, 255, 0.05)',
                                        padding: '0.06rem 0.38rem',
                                        borderRadius: '999px',
                                      }}>
                                        {language === 'es' ? '1.ª vez' : '1st time'}
                                      </span>
                                    )}
                                  </div>
                                  <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.35rem', flexShrink: 0 }}>
                                    <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.78rem' }}>
                                      {datePart}
                                    </span>
                                    {timePart && (
                                      <span style={{ color: 'var(--text-secondary)', fontWeight: 500, fontSize: '0.72rem' }}>
                                        {timePart}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          ) : (
                            <div style={{ position: 'relative' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', filter: 'blur(5px)', userSelect: 'none', pointerEvents: 'none', opacity: 0.65 }}>
                                {placeholderRows.map((row, rIdx) => (
                                  <div key={rIdx} style={{
                                    minHeight: '34px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '0.65rem',
                                    padding: '0.35rem 0.55rem',
                                    borderRadius: '8px',
                                    background: row.latest ? 'color-mix(in srgb, var(--accent-primary) 8%, transparent)' : 'rgba(255, 255, 255, 0.02)',
                                    border: row.latest ? '1px solid color-mix(in srgb, var(--accent-primary) 22%, transparent)' : '1px solid transparent',
                                    fontSize: '0.78rem',
                                  }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: row.latest ? 'var(--accent-primary)' : 'rgba(148, 163, 184, 0.45)' }} />
                                      <span style={{ fontSize: '0.72rem', fontWeight: 700, background: 'rgba(255, 255, 255, 0.06)', padding: '0.08rem 0.4rem', borderRadius: '6px' }}>#{row.num}</span>
                                    </div>
                                    <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.35rem' }}>
                                      <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.78rem' }}>{row.date}</span>
                                      <span style={{ color: 'var(--text-secondary)', fontWeight: 500, fontSize: '0.72rem' }}>{row.time}</span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.35rem',
                                  fontSize: '0.76rem',
                                  fontWeight: 700,
                                  color: 'var(--text-primary)',
                                  background: 'color-mix(in srgb, var(--bg-secondary) 88%, transparent)',
                                  border: '1px solid color-mix(in srgb, var(--accent-primary) 45%, transparent)',
                                  padding: '0.32rem 0.75rem',
                                  borderRadius: '999px',
                                  boxShadow: '0 6px 18px rgba(0, 0, 0, 0.35)',
                                }}>
                                  <Crown size={13} color="var(--accent-primary)" />
                                  {language === 'es' ? 'Desbloquear con Premium' : 'Unlock with Premium'}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                        );
                      })()}
                    </div>
                  )}

              {/* Game Relations: Base Game, Collections, Editions, DLCs */}
              {selectedItem?.item_type === 'game' && !isEpisode && (gameRelations || isLoadingGameRelations) && (
                <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  {isLoadingGameRelations && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                      <span className="spinner" style={{ width: '16px', height: '16px' }} />
                      {language === 'es' ? 'Cargando contenido relacionado...' : 'Loading related content...'}
                    </div>
                  )}

                  {/* Parent Base Game (if current item is a DLC or expansion) */}
                  {gameRelations?.parent_game && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <h5 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                        <Gamepad2 size={16} color="var(--accent-primary)" />
                        {language === 'es' ? 'Juego Base Principal' : 'Base Game'}
                      </h5>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => handleOpenRelatedGame(gameRelations.parent_game)}
                        className="glass-card"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.75rem',
                          padding: '0.6rem 0.8rem',
                          borderRadius: '8px',
                          cursor: 'pointer',
                          background: 'var(--bg-secondary)',
                          border: '1px solid var(--border-color)',
                          transition: 'all 0.15s ease'
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.borderColor = 'var(--accent-primary)';
                          e.currentTarget.style.transform = 'translateX(4px)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.borderColor = 'var(--border-color)';
                          e.currentTarget.style.transform = 'translateX(0)';
                        }}
                      >
                        <div style={{ width: '40px', height: '52px', borderRadius: '4px', overflow: 'hidden', background: '#111', flexShrink: 0 }}>
                          {gameRelations.parent_game.image_url ? (
                            <img src={gameRelations.parent_game.image_url} alt={gameRelations.parent_game.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          ) : (
                            <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Gamepad2 size={18} /></div>
                          )}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          <span style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                            {gameRelations.parent_game.title}
                          </span>
                          {gameRelations.parent_game.release_year && (
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                              {gameRelations.parent_game.release_year}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Bundle Games (if current item is a collection or bundle) */}
                  {gameRelations?.bundle_games && gameRelations.bundle_games.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <h5 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                        <Package size={16} color="#10b981" />
                        {language === 'es' ? 'Juegos y contenido de esta colección' : 'Games in this Collection'}
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>({gameRelations.bundle_games.length})</span>
                      </h5>
                      <ModalScrollRow>
                        {gameRelations.bundle_games.map((g: any) => (
                          <div
                            key={g.id || g.external_id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleOpenRelatedGame(g)}
                            className="glass-card"
                            style={{
                              minWidth: '120px',
                              maxWidth: '120px',
                              padding: '0.4rem',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              transition: 'transform 0.15s ease, border-color 0.15s ease',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-secondary)',
                              flexShrink: 0
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = 'translateY(-2px)';
                              e.currentTarget.style.borderColor = 'var(--accent-primary)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = 'translateY(0)';
                              e.currentTarget.style.borderColor = 'var(--border-color)';
                            }}
                          >
                            <div style={{ width: '100%', height: '140px', borderRadius: '6px', overflow: 'hidden', background: '#111', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              {g.image_url ? (
                                <img src={g.image_url} alt={g.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                <Gamepad2 size={24} color="var(--text-muted)" />
                              )}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                              <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-primary)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: '1.2' }}>
                                {g.title}
                              </span>
                              {g.release_year && (
                                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{g.release_year}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </ModalScrollRow>
                    </div>
                  )}

                  {/* Collections Containing This Game */}
                  {gameRelations?.collections && gameRelations.collections.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <h5 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                        <Layers size={16} color="#3b82f6" />
                        {language === 'es' ? 'Incluido en colecciones y trilogías' : 'Included in Collections & Bundles'}
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>({gameRelations.collections.length})</span>
                      </h5>
                      <ModalScrollRow>
                        {gameRelations.collections.map((g: any) => (
                          <div
                            key={g.id || g.external_id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleOpenRelatedGame(g)}
                            className="glass-card"
                            style={{
                              minWidth: '120px',
                              maxWidth: '120px',
                              padding: '0.4rem',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              transition: 'transform 0.15s ease, border-color 0.15s ease',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-secondary)',
                              flexShrink: 0
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = 'translateY(-2px)';
                              e.currentTarget.style.borderColor = 'var(--accent-primary)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = 'translateY(0)';
                              e.currentTarget.style.borderColor = 'var(--border-color)';
                            }}
                          >
                            <div style={{ width: '100%', height: '140px', borderRadius: '6px', overflow: 'hidden', background: '#111', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              {g.image_url ? (
                                <img src={g.image_url} alt={g.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                <Package size={24} color="var(--text-muted)" />
                              )}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                              <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-primary)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: '1.2' }}>
                                {g.title}
                              </span>
                              {g.release_year && (
                                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{g.release_year}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </ModalScrollRow>
                    </div>
                  )}

                  {/* Editions and Versions */}
                  {gameRelations?.editions && gameRelations.editions.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <h5 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                        <Sparkles size={16} color="#f59e0b" />
                        {language === 'es' ? 'Distintas Ediciones y Versiones' : 'Editions & Alternative Versions'}
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>({gameRelations.editions.length})</span>
                      </h5>
                      <ModalScrollRow>
                        {gameRelations.editions.map((g: any) => (
                          <div
                            key={g.id || g.external_id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleOpenRelatedGame(g)}
                            className="glass-card"
                            style={{
                              minWidth: '120px',
                              maxWidth: '120px',
                              padding: '0.4rem',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              transition: 'transform 0.15s ease, border-color 0.15s ease',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-secondary)',
                              flexShrink: 0
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = 'translateY(-2px)';
                              e.currentTarget.style.borderColor = 'var(--accent-primary)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = 'translateY(0)';
                              e.currentTarget.style.borderColor = 'var(--border-color)';
                            }}
                          >
                            <div style={{ width: '100%', height: '140px', borderRadius: '6px', overflow: 'hidden', background: '#111', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              {g.image_url ? (
                                <img src={g.image_url} alt={g.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                <Sparkles size={24} color="var(--text-muted)" />
                              )}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                              <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-primary)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: '1.2' }}>
                                {g.title}
                              </span>
                              {g.release_year && (
                                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{g.release_year}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </ModalScrollRow>
                    </div>
                  )}

                  {/* DLCs & Expansions */}
                  {gameRelations?.dlcs && gameRelations.dlcs.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <h5 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                        <Puzzle size={16} color="#8b5cf6" />
                        {language === 'es' ? 'Expansiones y DLCs' : 'Expansions & DLCs'}
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>({gameRelations.dlcs.length})</span>
                      </h5>
                      <ModalScrollRow>
                        {gameRelations.dlcs.map((g: any) => (
                          <div
                            key={g.id || g.external_id}
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              handleOpenRelatedGame({
                                ...g,
                                is_dlc: true,
                                badge: g.badge || 'dlc',
                                parent_game: {
                                  external_id: selectedItem.external_id,
                                  title: selectedItem.title,
                                  image_url: selectedItem.image_url,
                                  item_type: 'game',
                                },
                              })
                            }
                            className="glass-card"
                            style={{
                              minWidth: '120px',
                              maxWidth: '120px',
                              padding: '0.4rem',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              transition: 'transform 0.15s ease, border-color 0.15s ease',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-secondary)',
                              flexShrink: 0
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = 'translateY(-2px)';
                              e.currentTarget.style.borderColor = 'var(--accent-primary)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = 'translateY(0)';
                              e.currentTarget.style.borderColor = 'var(--border-color)';
                            }}
                          >
                            <div style={{ width: '100%', height: '140px', borderRadius: '6px', overflow: 'hidden', background: '#111', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              {g.image_url ? (
                                <img src={g.image_url} alt={g.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                <Puzzle size={24} color="var(--text-muted)" />
                              )}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                              <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-primary)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: '1.2' }}>
                                {g.title}
                              </span>
                              {g.release_year && (
                                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{g.release_year}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </ModalScrollRow>
                    </div>
                  )}

                </div>
              )}

              {/* Unified Manga Chapters Grid (both known API chapters and ongoing) */}
              {selectedItem?.item_type === 'manga' && !isEpisode && selectedItem?.external_id && (
                <MangaChaptersSection
                  selectedItem={selectedItem}
                  apiTotalChapters={Number(selectedItem.chapters) || Number((mangaRelations as any)?.chapters) || 0}
                  userTotalChapters={(() => { const raw = Number(selectedItem.total_pages || 0); return raw >= 10000 ? raw % 10000 : raw; })()}
                  onSaveTotalChapters={(nextTotal) => { const finalTotal = nextTotal > 0 ? nextTotal : null; setSelectedItem((prev: any) => (prev ? { ...prev, total_pages: finalTotal } : prev)); handleSaveTotalPages(nextTotal > 0 ? nextTotal : 0); }}
                  language={language}
                  isAuthenticated={Boolean(user)}
                  onParentSync={(patch) => {
                    const updated = selectedItem ? { ...selectedItem, ...patch } : null;
                    setSelectedItem((prev: any) => (prev ? { ...prev, ...patch } : prev));
                    if (updated) { updateCachedShelfItem(updated); window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updated } })); onUpdate && onUpdate(updated); }
                    if (typeof patch.pages_read === 'number') setPagesReadVal(patch.pages_read);
                    if (typeof patch.total_pages === 'number' && patch.total_pages > 0) setTotalPagesVal(patch.total_pages);
                  }}
                />
              )}

              {/* Manga Relations: Sequels, Prequels, Spin-offs, Side Stories */}
              {selectedItem?.item_type === 'manga' && !isEpisode && (mangaRelations || isLoadingMangaRelations) && (
                <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  {isLoadingMangaRelations && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                      <span className="spinner" style={{ width: '16px', height: '16px' }} />
                      {language === 'es' ? 'Cargando mangas relacionados...' : 'Loading related manga...'}
                    </div>
                  )}

                  {/* Sequels & Prequels */}
                  {mangaRelations?.sequels_prequels && mangaRelations.sequels_prequels.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <h5 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                        <Layers size={16} color="var(--color-manga)" />
                        {language === 'es' ? 'Secuelas y Precuelas' : 'Sequels & Prequels'}
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>({mangaRelations.sequels_prequels.length})</span>
                      </h5>
                      <ModalScrollRow>
                        {mangaRelations.sequels_prequels.map((m: any) => (
                          <div
                            key={m.id || m.external_id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleOpenRelatedManga(m)}
                            className="glass-card"
                            style={{
                              minWidth: '120px',
                              maxWidth: '120px',
                              padding: '0.4rem',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              transition: 'transform 0.15s ease, border-color 0.15s ease',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-secondary)',
                              flexShrink: 0
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = 'translateY(-2px)';
                              e.currentTarget.style.borderColor = 'var(--color-manga)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = 'translateY(0)';
                              e.currentTarget.style.borderColor = 'var(--border-color)';
                            }}
                          >
                            <div style={{ width: '100%', height: '140px', borderRadius: '6px', overflow: 'hidden', background: '#111', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              {m.image_url ? (
                                <img src={m.image_url} alt={m.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                <BookOpen size={24} color="var(--text-muted)" />
                              )}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                              <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-primary)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: '1.2' }}>
                                {m.title}
                              </span>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '0.68rem', color: 'var(--color-manga)', fontWeight: 600 }}>
                                  {m.relation_type === 'SEQUEL' ? (language === 'es' ? 'Secuela' : 'Sequel') : (language === 'es' ? 'Precuela' : 'Prequel')}
                                </span>
                                {m.release_year && (
                                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{m.release_year}</span>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </ModalScrollRow>
                    </div>
                  )}

                  {/* Spin-offs, Side Stories & Alternative */}
                  {mangaRelations?.spin_offs_side_stories && mangaRelations.spin_offs_side_stories.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <h5 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                        <Sparkles size={16} color="#f59e0b" />
                        {language === 'es' ? 'Spin-offs e Historias Alternativas' : 'Spin-offs & Side Stories'}
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>({mangaRelations.spin_offs_side_stories.length})</span>
                      </h5>
                      <ModalScrollRow>
                        {mangaRelations.spin_offs_side_stories.map((m: any) => (
                          <div
                            key={m.id || m.external_id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleOpenRelatedManga(m)}
                            className="glass-card"
                            style={{
                              minWidth: '120px',
                              maxWidth: '120px',
                              padding: '0.4rem',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              transition: 'transform 0.15s ease, border-color 0.15s ease',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-secondary)',
                              flexShrink: 0
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = 'translateY(-2px)';
                              e.currentTarget.style.borderColor = '#f59e0b';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = 'translateY(0)';
                              e.currentTarget.style.borderColor = 'var(--border-color)';
                            }}
                          >
                            <div style={{ width: '100%', height: '140px', borderRadius: '6px', overflow: 'hidden', background: '#111', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              {m.image_url ? (
                                <img src={m.image_url} alt={m.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                <Sparkles size={24} color="var(--text-muted)" />
                              )}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                              <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-primary)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: '1.2' }}>
                                {m.title}
                              </span>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '0.68rem', color: '#f59e0b', fontWeight: 600 }}>
                                  {m.relation_type === 'SPIN_OFF' ? 'Spin-off' : m.relation_type === 'SIDE_STORY' ? (language === 'es' ? 'Historia paralela' : 'Side Story') : (language === 'es' ? 'Alternativo' : 'Alternative')}
                                </span>
                                {m.release_year && (
                                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{m.release_year}</span>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </ModalScrollRow>
                    </div>
                  )}

                  {/* Other Relations */}
                  {mangaRelations?.other_relations && mangaRelations.other_relations.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <h5 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                        <Layers size={16} color="#10b981" />
                        {language === 'es' ? 'Otras obras relacionadas' : 'Other Related Works'}
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>({mangaRelations.other_relations.length})</span>
                      </h5>
                      <ModalScrollRow>
                        {mangaRelations.other_relations.map((m: any) => (
                          <div
                            key={m.id || m.external_id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleOpenRelatedManga(m)}
                            className="glass-card"
                            style={{
                              minWidth: '120px',
                              maxWidth: '120px',
                              padding: '0.4rem',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              transition: 'transform 0.15s ease, border-color 0.15s ease',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-secondary)',
                              flexShrink: 0
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = 'translateY(-2px)';
                              e.currentTarget.style.borderColor = '#10b981';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = 'translateY(0)';
                              e.currentTarget.style.borderColor = 'var(--border-color)';
                            }}
                          >
                            <div style={{ width: '100%', height: '140px', borderRadius: '6px', overflow: 'hidden', background: '#111', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              {m.image_url ? (
                                <img src={m.image_url} alt={m.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                <BookOpen size={24} color="var(--text-muted)" />
                              )}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                              <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-primary)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: '1.2' }}>
                                {m.title}
                              </span>
                              {m.release_year && (
                                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{m.release_year}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </ModalScrollRow>
                    </div>
                  )}

                </div>
              )}


              {/* Data Provider Attribution Footer */}
              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem', marginBottom: '0.25rem', textAlign: 'center', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {language === 'es' ? 'Datos y recursos provistos por ' : 'Data and resources powered by '}
                {selectedItem.item_type === 'game' && (
                  <a href="https://www.igdb.com" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
                    IGDB / Twitch
                  </a>
                )}
                {selectedItem.item_type === 'book' && (
                  (selectedItem.external_id || '').startsWith('inventaire-') ? (
                    <a href="https://inventaire.io" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
                      Inventaire
                    </a>
                  ) : (
                    <a href="https://openlibrary.org" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
                      Open Library
                    </a>
                  )
                )}
                {selectedItem.item_type === 'movie' && (
                  (selectedItem.external_id || '').startsWith('wiki_') ? (
                    <a href="https://www.wikipedia.org" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
                      Wikipedia
                    </a>
                  ) : (
                    <a href="https://trakt.tv" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
                      Trakt
                    </a>
                  )
                )}
                {(selectedItem.item_type === 'series' || selectedItem.item_type === 'anime' || selectedItem.item_type === 'episode' || (selectedItem.external_id || '').startsWith('tvm-ep-')) && (
                  <a href="https://www.tvmaze.com" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
                    TVMaze
                  </a>
                )}
                {selectedItem.item_type === 'manga' && (
                  <a href="https://anilist.co" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
                    AniList
                  </a>
                )}
                {selectedItem.item_type === 'comic' && (
                  <>
                    <a href="https://metron.cloud" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
                      Metron
                    </a>
                    <a
                      href="https://creativecommons.org/licenses/by-sa/4.0/"
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Creative Commons Attribution-ShareAlike 4.0 International"
                      style={{ color: 'var(--text-muted)', textDecoration: 'none', marginLeft: '0.25rem', fontSize: '0.7rem' }}
                    >
                      (CC BY-SA 4.0)
                    </a>
                  </>
                )}
                {selectedItem.item_type === 'music' && (
                  <a href="https://www.last.fm" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
                    Last.fm
                  </a>
                )}
                {(() => {
                  const secondaryCover = getSecondaryCoverAttribution(
                    selectedItem.image_url || initialItem.image_url,
                    selectedItem.item_type,
                    selectedItem.external_id || initialItem.external_id
                  );
                  if (!secondaryCover) return null;
                  return (
                    <span>
                      {language === 'es' ? ' y portada de ' : ' and cover art from '}
                      <a href={secondaryCover.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
                        {secondaryCover.name}
                      </a>
                    </span>
                  );
                })()}
              </div>

              {/* Bottom Tabs: Reseñas & Comentarios */}
              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.85rem', textAlign: 'left' }}>
                {(() => {
                  const reviewsList = (itemReviews || []).filter((r: any) => !r.parent_id && r.rating !== null && r.rating !== undefined);
                  const commentsList = (itemReviews || []).filter((r: any) => !r.parent_id && (r.rating === null || r.rating === undefined));

                  return (
                    <div style={isMobileViewport
                      ? { display: 'grid', gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 0.85fr) minmax(0, 1.15fr)', gap: '0.3rem', width: '100%', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }
                      : { display: 'flex', alignItems: 'center', gap: '0.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }
                    }>
                      <button
                        type="button"
                        onClick={() => handleSelectBottomTab('reviews')}
                        style={{
                          background: activeBottomTab === 'reviews' ? 'var(--accent-primary)' : 'transparent',
                          color: activeBottomTab === 'reviews' ? 'var(--accent-text, #fff)' : 'var(--text-secondary)',
                          border: 'none',
                          borderRadius: '6px',
                          padding: isMobileViewport ? '0.4rem 0.25rem' : '0.35rem 0.75rem',
                          fontSize: isMobileViewport ? '0.76rem' : '0.9rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: isMobileViewport ? '0.22rem' : '0.4rem',
                          minWidth: 0,
                          width: isMobileViewport ? '100%' : 'auto',
                          whiteSpace: 'nowrap',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <Star size={isMobileViewport ? 12 : 15} style={{ flexShrink: 0 }} fill={activeBottomTab === 'reviews' ? 'var(--accent-text, #fff)' : 'none'} />
                        <span>{language === 'es' ? 'Reseñas' : 'Reviews'}</span>
                        {!isMobileViewport && (
                          <span style={{
                            fontSize: '0.75rem',
                            background: activeBottomTab === 'reviews' ? 'rgba(255,255,255,0.25)' : 'var(--bg-tertiary)',
                            padding: '0.1rem 0.4rem',
                            borderRadius: '10px',
                            flexShrink: 0
                          }}>
                            {formatCompactCount(reviewsList.length, language)}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectBottomTab('notes')}
                        style={{
                          background: activeBottomTab === 'notes' ? 'var(--accent-primary)' : 'transparent',
                          color: activeBottomTab === 'notes' ? 'var(--accent-text, #fff)' : 'var(--text-secondary)',
                          border: 'none',
                          borderRadius: '6px',
                          padding: isMobileViewport ? '0.4rem 0.25rem' : '0.35rem 0.75rem',
                          fontSize: isMobileViewport ? '0.76rem' : '0.9rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: isMobileViewport ? '0.22rem' : '0.4rem',
                          minWidth: 0,
                          width: isMobileViewport ? '100%' : 'auto',
                          whiteSpace: 'nowrap',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <FileText size={isMobileViewport ? 12 : 15} style={{ flexShrink: 0 }} />
                        <span>{language === 'es' ? 'Notas' : 'Notes'}</span>
                        <Crown size={isMobileViewport ? 11 : 13} style={{ color: activeBottomTab === 'notes' ? 'var(--accent-text, #0f172a)' : '#f59e0b', flexShrink: 0 }} />
                        {savedPrivateNoteText.trim().length > 0 && (
                          <span
                            title={language === 'es' ? 'Tenés una nota guardada' : 'You have a saved note'}
                            style={{
                              width: '7px',
                              height: '7px',
                              borderRadius: '999px',
                              background: activeBottomTab === 'notes' ? 'var(--accent-text, #fff)' : 'var(--accent-primary)',
                              display: 'inline-block'
                            }}
                          />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectBottomTab('comments')}
                        style={{
                          background: activeBottomTab === 'comments' ? 'var(--accent-primary)' : 'transparent',
                          color: activeBottomTab === 'comments' ? 'var(--accent-text, #fff)' : 'var(--text-secondary)',
                          border: 'none',
                          borderRadius: '6px',
                          padding: isMobileViewport ? '0.4rem 0.25rem' : '0.35rem 0.75rem',
                          fontSize: isMobileViewport ? '0.76rem' : '0.9rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: isMobileViewport ? '0.22rem' : '0.4rem',
                          minWidth: 0,
                          width: isMobileViewport ? '100%' : 'auto',
                          whiteSpace: 'nowrap',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <MessageSquare size={isMobileViewport ? 12 : 15} style={{ flexShrink: 0 }} />
                        <span>{language === 'es' ? 'Comentarios' : 'Comments'}</span>
                        {!isMobileViewport && (
                          <span style={{
                            fontSize: '0.75rem',
                            background: activeBottomTab === 'comments' ? 'rgba(255,255,255,0.25)' : 'var(--bg-tertiary)',
                            padding: '0.1rem 0.4rem',
                            borderRadius: '10px',
                            flexShrink: 0
                          }}>
                            {formatCompactCount(commentsList.length, language)}
                          </span>
                        )}
                      </button>
                    </div>
                  );
                })()}

                {/* Private Notes Tab (Premium — 1 private note per work) */}
                {activeBottomTab === 'notes' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', padding: '0.25rem 0 0.75rem' }}>
                    {!user ? (
                      <div style={{
                        padding: '1.25rem',
                        borderRadius: '12px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-secondary)',
                        color: 'var(--text-secondary)',
                        fontSize: '0.9rem',
                        textAlign: 'center'
                      }}>
                        {language === 'es'
                          ? 'Iniciá sesión para usar las notas privadas en tus obras.'
                          : 'Sign in to use private notes on your works.'}
                      </div>
                    ) : !canUsePrivateNotes(user) ? (
                      <>
                        {savedPrivateNoteText.trim().length > 0 && (
                          <div style={{
                            padding: '0.9rem 1rem',
                            borderRadius: '12px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-secondary)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.45rem'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                              <Lock size={13} />
                              <span>{language === 'es' ? 'Tu nota guardada (solo lectura)' : 'Your saved note (read-only)'}</span>
                            </div>
                            <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.9rem', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                              {savedPrivateNoteText}
                            </div>
                          </div>
                        )}
                        <div style={{
                          padding: isMobileViewport ? '1rem' : '1.35rem 1.25rem',
                          borderRadius: '14px',
                          border: '1px solid rgba(245, 158, 11, 0.35)',
                          background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.10), rgba(15, 23, 42, 0.04))',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'flex-start',
                          gap: '0.65rem'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.98rem', color: 'var(--text-primary)' }}>
                              <Lock size={16} style={{ color: '#f59e0b' }} />
                              <span>
                                {savedPrivateNoteText.trim().length > 0
                                  ? (language === 'es' ? 'Vuelve a editar tus notas' : 'Edit your notes again')
                                  : (language === 'es' ? 'Notas privadas' : 'Private Notes')}
                              </span>
                            </div>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem',
                              fontSize: '0.72rem',
                              fontWeight: 800,
                              letterSpacing: '0.04em',
                              padding: '0.2rem 0.55rem',
                              borderRadius: '999px',
                              background: 'rgba(245, 158, 11, 0.18)',
                              color: '#f59e0b',
                              border: '1px solid rgba(245, 158, 11, 0.35)'
                            }}>
                              <Crown size={12} />
                              <span>PREMIUM</span>
                            </span>
                          </div>
                          <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                            {savedPrivateNoteText.trim().length > 0
                              ? (language === 'es'
                                  ? 'Tu nota guardada sigue segura y podés leerla cuando quieras. Volvé a activar Pathd Premium para editarla, actualizarla y guardar notas nuevas en cualquier obra.'
                                  : 'Your saved note stays safe and readable anytime. Renew Pathd Premium to edit, update, and save new notes on any work.')
                              : (language === 'es'
                                  ? 'Esta sección te permite guardar una nota privada por obra (teorías, recordatorios, dónde te quedaste o cualquier apunte personal). Nadie más puede verla. Activa Pathd Premium para desbloquearla.'
                                  : 'This section lets you save a private note for each work (theories, reminders, where you left off, or any personal thought). Only you can see it. Upgrade to Pathd Premium to unlock it.')}
                          </p>
                          <button
                            type="button"
                            onClick={() => { window.location.href = '/premium'; }}
                            style={{
                              marginTop: '0.15rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.4rem',
                              padding: '0.5rem 0.95rem',
                              borderRadius: '8px',
                              border: 'none',
                              background: '#f59e0b',
                              color: '#0f172a',
                              fontSize: '0.85rem',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            <Crown size={14} />
                            <span>
                              {savedPrivateNoteText.trim().length > 0
                                ? (language === 'es' ? 'Volver a Premium' : 'Renew Premium')
                                : (language === 'es' ? 'Hacerse Premium' : 'Upgrade to Premium')}
                            </span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                            <Lock size={13} />
                            <span>{language === 'es' ? 'Solo visible para vos' : 'Only visible to you'}</span>
                          </span>
                          <span style={{ fontSize: '0.78rem', color: privateNoteText.length >= 2000 ? '#ef4444' : 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                            {privateNoteText.length} / 2000
                          </span>
                        </div>
                        <textarea
                          ref={privateNoteTextareaRef}
                          value={privateNoteText}
                          onChange={(e) => setPrivateNoteText(e.target.value.slice(0, 2000))}
                          onBlur={() => {
                            if (privateNoteText !== savedPrivateNoteText && !privateNoteSaving) {
                              if (privateNoteDebounceRef.current !== null) {
                                window.clearTimeout(privateNoteDebounceRef.current);
                                privateNoteDebounceRef.current = null;
                              }
                              void handleSavePrivateNote(privateNoteText);
                            }
                          }}
                          maxLength={2000}
                          rows={isMobileViewport ? 4 : 5}
                          disabled={privateNoteLoading}
                          placeholder={language === 'es'
                            ? 'Escribí tu nota privada sobre esta obra...'
                            : 'Write your private note about this work...'}
                          style={{
                            width: '100%',
                            boxSizing: 'border-box',
                            padding: '0.75rem 0.85rem',
                            borderRadius: '10px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-secondary)',
                            color: 'var(--text-primary)',
                            fontSize: isMobileViewport ? '16px' : '0.9rem',
                            lineHeight: 1.5,
                            resize: 'none',
                            minHeight: isMobileViewport ? '110px' : '125px',
                            maxHeight: isMobileViewport ? '320px' : '420px',
                            outline: 'none',
                            fontFamily: 'inherit'
                          }}
                        />
                        <div style={{
                          display: 'flex',
                          flexDirection: isMobileViewport ? 'column' : 'row',
                          alignItems: isMobileViewport ? 'stretch' : 'center',
                          justifyContent: 'space-between',
                          gap: isMobileViewport ? '0.5rem' : '0.75rem',
                          flexWrap: 'wrap'
                        }}>
                          <div style={{ fontSize: '0.8rem', minHeight: '1.1rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                            {privateNoteSaving ? (
                              <>
                                <Loader2 size={13} className="spin" style={{ color: 'var(--text-muted)' }} />
                                <span style={{ color: 'var(--text-muted)' }}>
                                  {language === 'es' ? 'Guardando...' : 'Saving...'}
                                </span>
                              </>
                            ) : privateNoteFeedback ? (
                              <span style={{ color: privateNoteFeedback.type === 'ok' ? '#22c55e' : '#ef4444', fontWeight: 600 }}>
                                {privateNoteFeedback.text}
                              </span>
                            ) : privateNoteUpdatedAt ? (
                              <span style={{ color: 'var(--text-muted)' }}>
                                {language === 'es' ? 'Última edición: ' : 'Last edited: '}
                                {new Date(privateNoteUpdatedAt).toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US')}
                              </span>
                            ) : null}
                          </div>
                          {(savedPrivateNoteText.trim().length > 0 || privateNoteText.trim().length > 0) && (
                            <div style={{ display: 'flex', alignItems: 'center', width: isMobileViewport ? '100%' : 'auto' }}>
                              <button
                                type="button"
                                disabled={privateNoteSaving}
                                onClick={() => {
                                  if (privateNoteDebounceRef.current !== null) {
                                    window.clearTimeout(privateNoteDebounceRef.current);
                                    privateNoteDebounceRef.current = null;
                                  }
                                  void handleSavePrivateNote('');
                                }}
                                style={{
                                  width: isMobileViewport ? '100%' : 'auto',
                                  padding: isMobileViewport ? '0.72rem 1rem' : '0.45rem 0.85rem',
                                  borderRadius: '8px',
                                  border: '1px solid rgba(239, 68, 68, 0.35)',
                                  background: 'rgba(239, 68, 68, 0.1)',
                                  color: '#ef4444',
                                  fontSize: isMobileViewport ? '0.92rem' : '0.84rem',
                                  fontWeight: 600,
                                  cursor: privateNoteSaving ? 'wait' : 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: '0.4rem'
                                }}
                              >
                                <Trash2 size={14} />
                                <span>{language === 'es' ? 'Eliminar nota' : 'Delete note'}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Unified Comment/Reply composer lives at the bottom of the Comments tab */}

                {activeBottomTab !== 'notes' && (() => {
                  const isReviewsTab = activeBottomTab === 'reviews';
                  const displayedList = (itemReviews || []).filter((r: any) => {
                    if (r.parent_id) return false;
                    if (isReviewsTab) {
                      // Official reviews: must have a star rating
                      return r.rating !== null && r.rating !== undefined;
                    } else {
                      // Community comments: no rating
                      return r.rating === null || r.rating === undefined;
                    }
                  });

                  if (displayedList.length === 0) {
                    return (
                      <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                        {isReviewsTab
                          ? (language === 'es' ? 'Nadie ha dejado una reseña sobre esta obra aún.' : 'No reviews on this item yet.')
                          : (language === 'es' ? 'Nadie ha comentado sobre esta obra aún.' : 'No comments on this item yet.')
                        }
                      </p>
                    );
                  }

                  const renderMediaAttachment = (
                    mediaUrl?: string | null,
                    mediaType?: string | null,
                    isSpoilerHidden = false,
                    onReveal?: () => void
                  ) => {
                    if (!mediaUrl) return null;
                    const isSticker = mediaType === 'sticker';

                    if (isSpoilerHidden) {
                      return (
                        <div style={{ marginTop: '0.4rem' }}>
                          <div
                            role="button"
                            tabIndex={0}
                            className="spoiler-media-hidden"
                            onClick={onReveal}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onReveal?.();
                              }
                            }}
                            title={language === 'es' ? 'Clic para mostrar el spoiler' : 'Click to reveal spoiler'}
                          >
                            <div className="spoiler-media-blur">
                              <MediaAttachmentView
                                mediaUrl={mediaUrl}
                                mediaType={mediaType}
                                maxWidth={isSticker ? '140px' : '260px'}
                                maxHeight="200px"
                                allowPausePlay={false}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div style={{ marginTop: '0.4rem' }}>
                        <MediaAttachmentView
                          mediaUrl={mediaUrl}
                          mediaType={mediaType}
                          maxWidth={isSticker ? '140px' : '260px'}
                          maxHeight="200px"
                          allowPausePlay={true}
                        />
                      </div>
                    );
                  };

                  const getReviewStarBand = (rating?: number | null): 1 | 2 | 3 | 4 | 5 => {
                    const r = Number(rating || 0);
                    if (r >= 4.75) return 5;
                    if (r >= 3.75) return 4;
                    if (r >= 2.75) return 3;
                    if (r >= 1.75) return 2;
                    return 1;
                  };

                  const bandCounts: Record<1 | 2 | 3 | 4 | 5, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
                  if (isReviewsTab) {
                    for (const rev of displayedList) {
                      bandCounts[getReviewStarBand(rev.rating)] += 1;
                    }
                  }

                  const bandTooltips: Record<1 | 2 | 3 | 4 | 5, string> = {
                    5: '5.0 ★',
                    4: '4.0 – 4.5 ★',
                    3: '3.0 – 3.5 ★',
                    2: '2.0 – 2.5 ★',
                    1: '0.5 – 1.5 ★',
                  };

                  const sortedDisplayedList = isReviewsTab
                    ? (reviewStarFilter === 'all'
                        ? [...displayedList]
                        : displayedList.filter((rev: any) => getReviewStarBand(rev.rating) === reviewStarFilter)
                      ).sort((a: any, b: any) => {
                        const tA = new Date(a.created_at || 0).getTime();
                        const tB = new Date(b.created_at || 0).getTime();
                        if (reviewSortMode === 'newest') return tB - tA;
                        const vDiff = (b.vote_count || 0) - (a.vote_count || 0);
                        if (vDiff !== 0) return vDiff;
                        return tB - tA;
                      })
                    : sortRootComments(
                        displayedList,
                        commentSortMode,
                        (rootNode: any) => (itemReviews || []).filter((r: any) => r.parent_id === rootNode.id).length
                      );

                  return (
                    <>
                    {isReviewsTab ? (
                      <div
                        className="view-guide-reviews-toolbar"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '0.6rem',
                          marginBottom: '0.45rem',
                        }}
                      >
                        <div className="view-guide-reviews-stars" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => setReviewStarFilter('all')}
                            style={{
                              padding: '0.24rem 0.68rem',
                              borderRadius: '999px',
                              fontSize: '0.78rem',
                              fontWeight: reviewStarFilter === 'all' ? 700 : 500,
                              cursor: 'pointer',
                              border: reviewStarFilter === 'all' ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                              background: reviewStarFilter === 'all' ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'var(--bg-secondary)',
                              color: reviewStarFilter === 'all' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                              transition: 'all 0.15s ease',
                            }}
                          >
                            {language === 'es' ? 'Todas' : 'All'} ({displayedList.length})
                          </button>
                          {([5, 4, 3, 2, 1] as const).map((band) => {
                            const active = reviewStarFilter === band;
                            const count = bandCounts[band];
                            return (
                              <button
                                key={band}
                                type="button"
                                onClick={() => setReviewStarFilter(band)}
                                title={bandTooltips[band]}
                                style={{
                                  padding: '0.24rem 0.62rem',
                                  borderRadius: '999px',
                                  fontSize: '0.78rem',
                                  fontWeight: active ? 700 : 500,
                                  cursor: 'pointer',
                                  border: active ? '1px solid #f59e0b' : '1px solid var(--border-color)',
                                  background: active ? 'rgba(245, 158, 11, 0.15)' : 'var(--bg-secondary)',
                                  color: active ? '#f59e0b' : 'var(--text-secondary)',
                                  opacity: count === 0 && !active ? 0.55 : 1,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.25rem',
                                  transition: 'all 0.15s ease',
                                }}
                              >
                                <Star size={11} fill={active ? '#f59e0b' : 'none'} color={active ? '#f59e0b' : 'currentColor'} />
                                <span>{band}</span>
                                {count > 0 && <span style={{ opacity: 0.78 }}>({count})</span>}
                              </button>
                            );
                          })}
                        </div>

                        {displayedList.length > 1 && (
                          <div className="view-guide-reviews-sort" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', marginLeft: 'auto' }}>
                            <span className="view-guide-sort-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.78rem', color: 'var(--text-muted)', marginRight: '0.1rem' }}>
                              <ArrowUpDown size={12} />
                              {language === 'es' ? 'Ordenar:' : 'Sort:'}
                            </span>
                            {([
                              { id: 'helpful' as const, label: language === 'es' ? 'Más útiles' : 'Most helpful' },
                              { id: 'newest' as const, label: language === 'es' ? 'Más recientes' : 'Newest' },
                            ]).map((opt) => {
                              const active = reviewSortMode === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setReviewSortMode(opt.id)}
                                  style={{
                                    padding: '0.24rem 0.68rem',
                                    borderRadius: '999px',
                                    fontSize: '0.78rem',
                                    fontWeight: active ? 700 : 500,
                                    cursor: 'pointer',
                                    border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                                    background: active ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'var(--bg-secondary)',
                                    color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                                    transition: 'all 0.15s ease',
                                  }}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ) : sortedDisplayedList.length > 1 ? (
                      <CommentSortBar
                        sortMode={commentSortMode}
                        onChange={setCommentSortMode}
                        language={language}
                        compact
                      />
                    ) : null}
                    {isReviewsTab && sortedDisplayedList.length === 0 ? (
                      <div style={{ padding: '1.75rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.88rem', fontStyle: 'italic' }}>
                        {language === 'es' ? 'No hay reseñas con esta valoración.' : 'No reviews with this rating.'}
                      </div>
                    ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                      {sortedDisplayedList.map((rootNode: any) => {
                        const childReplies = sortRepliesOldestFirst((itemReviews || []).filter((r: any) => r.parent_id === rootNode.id));
                        const hasReplies = childReplies.length > 0;
                        const isCollapsed = collapsedReplies[rootNode.id] !== false;
                        const replyLimit = visibleRepliesCount[rootNode.id] ?? REPLIES_PAGE_SIZE;
                        const visibleChildReplies = hasReplies ? childReplies.slice(0, replyLimit) : [];
                        const remainingChildReplies = hasReplies ? childReplies.length - visibleChildReplies.length : 0;
                        const isReplyingRoot = replyTarget?.targetReviewId === rootNode.id;
                        const isEditingThisComment = editingCommentId === rootNode.id;

                        return (
                          <div
                            key={rootNode.id}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.5rem'
                            }}
                          >
                            <div
                              style={{
                                padding: '0.75rem 0',
                                background: 'transparent',
                                border: 'none',
                                borderBottom: '1px solid var(--border-color)',
                                borderRadius: 0,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.45rem',
                              }}
                            >
                            {/* Header */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', minWidth: 0 }}>
                                {rootNode.is_deleted ? (
                                  <div style={{
                                    width: '32px',
                                    height: '32px',
                                    borderRadius: '50%',
                                    background: 'var(--bg-tertiary)',
                                    color: 'var(--text-muted)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    fontSize: '0.82rem',
                                    fontWeight: 700,
                                    flexShrink: 0
                                  }}>
                                    ?
                                  </div>
                                ) : rootNode.photo_url ? (
                                  <img
                                    src={rootNode.photo_url}
                                    alt={rootNode.username}
                                    style={{
                                      width: '32px',
                                      height: '32px',
                                      borderRadius: '50%',
                                      objectFit: 'cover',
                                      border: '1px solid var(--border-color)',
                                      flexShrink: 0
                                    }}
                                  />
                                ) : (
                                  <div style={{
                                    width: '32px',
                                    height: '32px',
                                    borderRadius: '50%',
                                    background: 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))',
                                    color: '#fff',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    fontSize: '0.82rem',
                                    fontWeight: 700,
                                    flexShrink: 0
                                  }}>
                                    {(rootNode.username || 'U')[0].toUpperCase()}
                                  </div>
                                )}
                                <AuthorUsername
                                  username={rootNode.username}
                                  isDeleted={rootNode.is_deleted}
                                  deletedLabel={language === 'es' ? 'Usuario' : 'User'}
                                  style={{ fontSize: '0.9rem' }}
                                />
                                {rootNode.created_at && (
                                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                                    • {formatReviewDate(rootNode.created_at)}
                                    {!rootNode.is_deleted && rootNode.is_edited && (
                                      <span style={{ marginLeft: '0.35rem', fontStyle: 'italic', color: 'var(--text-muted)', fontSize: '0.74rem' }}>
                                        ({language === 'es' ? 'Editado' : 'Edited'})
                                      </span>
                                    )}
                                  </span>
                                )}
                                {!isReviewsTab && !rootNode.is_deleted && user && user.id === rootNode.user_id && (
                                  <button
                                    className="guide-comment-delete-btn"
                                    onClick={() => openDeleteReviewConfirm(rootNode.id)}
                                    title={language === 'es' ? 'Eliminar comentario' : 'Delete comment'}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: 'var(--text-muted)',
                                      cursor: 'pointer',
                                      padding: '0.15rem',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      marginLeft: '0.1rem'
                                    }}
                                    onMouseEnter={(e) => (e.currentTarget.style.color = '#ef4444')}
                                    onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                {!rootNode.is_deleted && rootNode.is_spoiler && (
                                  <span style={{
                                    fontSize: '0.72rem',
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    background: 'rgba(239, 68, 68, 0.15)',
                                    color: '#ef4444',
                                    border: '1px solid rgba(239, 68, 68, 0.3)',
                                    fontWeight: 600,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '3px'
                                  }}>
                                    <EyeOff size={11} />
                                    Spoiler
                                  </span>
                                )}
                                {!rootNode.is_deleted && rootNode.rating && (
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.82rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245, 158, 11, 0.12)', padding: '0.18rem 0.52rem', borderRadius: '999px', whiteSpace: 'nowrap' }}>
                                    <Star size={12} fill="#f59e0b" color="#f59e0b" />
                                    {Number(rootNode.rating).toFixed(1)}
                                  </span>
                                )}
                                {!rootNode.is_deleted && user && !rootNode.rating && user.id === rootNode.user_id && isWithinEditWindow(rootNode.created_at) && (
                                  <button
                                    onClick={() => {
                                      if (isEditingThisComment) {
                                        setEditingCommentId(null);
                                        setEditingCommentText('');
                                        setEditingCommentMedia(null);
                                      } else {
                                        setEditingCommentId(rootNode.id);
                                        setEditingCommentText(rootNode.content || '');
                                        if (rootNode.media_url) {
                                          setEditingCommentMedia({
                                            url: rootNode.media_url,
                                            type: rootNode.media_type || 'gif',
                                            slug: '',
                                            title: ''
                                          });
                                        } else {
                                          setEditingCommentMedia(null);
                                        }
                                      }
                                    }}
                                    title={language === 'es' ? 'Editar comentario' : 'Edit comment'}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: isEditingThisComment ? 'var(--accent-primary)' : 'var(--text-muted)',
                                      cursor: 'pointer',
                                      padding: '0.2rem',
                                      display: 'flex',
                                      alignItems: 'center'
                                    }}
                                    onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--accent-primary)')}
                                    onMouseLeave={(e) => (e.currentTarget.style.color = isEditingThisComment ? 'var(--accent-primary)' : 'var(--text-muted)')}
                                  >
                                    <Edit2 size={13} />
                                  </button>
                                )}
                                {!rootNode.is_deleted && user && user.id !== rootNode.user_id && Boolean((rootNode.content && rootNode.content.trim()) || rootNode.media_url) && (
                                  <button
                                    onClick={() => handleReportReviewItem(rootNode.id, rootNode.rating != null && rootNode.rating > 0)}
                                    title={language === 'es' ? 'Reportar' : 'Report'}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: 'var(--text-muted)',
                                      cursor: 'pointer',
                                      padding: '0.2rem',
                                      display: 'flex',
                                      alignItems: 'center'
                                    }}
                                    onMouseEnter={(e) => (e.currentTarget.style.color = '#f59e0b')}
                                    onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
                                  >
                                    <Flag size={13} />
                                  </button>
                                )}

                              </div>
                            </div>

                            {/* Comment text or Edit Form */}
                            {rootNode.is_deleted ? (
                              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                                {language === 'es' ? 'Comentario eliminado.' : 'Comment deleted.'}
                              </p>
                            ) : isEditingThisComment ? (
                              <ReviewEditReplyForm
                                initialText={rootNode.content || ''}
                                editingMedia={editingCommentMedia}
                                onCancel={() => {
                                  setEditingCommentId(null);
                                  setEditingCommentText('');
                                  setEditingCommentMedia(null);
                                }}
                                onOpenKlipy={() => setKlipyPickerTarget('edit_comment')}
                                onRemoveMedia={() => setEditingCommentMedia(null)}
                                onSave={(text) => handleSaveEditCommunityComment(rootNode.id, text)}
                                isSubmitting={isPostingComment}
                                language={language}
                              />
                              ) : (() => {
                                const isAuthor = user?.id === rootNode.user_id;
                                const isSpoilerHidden = Boolean(rootNode.is_spoiler && !isAuthor && !isItemConsumed && !revealedReviewSpoilers[rootNode.id]);
                                const revealRootSpoiler = () => setRevealedReviewSpoilers(prev => ({ ...prev, [rootNode.id]: true }));

                                return (
                                  <>
                                    {rootNode.content && (
                                      <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-primary)', whiteSpace: 'pre-wrap', lineHeight: '1.45' }}>
                                        {isSpoilerHidden ? (
                                          <span
                                            role="button"
                                            tabIndex={0}
                                            className="spoiler-text-hidden"
                                            onClick={revealRootSpoiler}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                revealRootSpoiler();
                                              }
                                            }}
                                            title={language === 'es' ? 'Clic para mostrar el spoiler' : 'Click to reveal spoiler'}
                                          >
                                            {renderReviewContent(translatedItemReviews[rootNode.id]?.show ? translatedItemReviews[rootNode.id].text : rootNode.content)}
                                          </span>
                                        ) : (
                                          renderReviewContent(translatedItemReviews[rootNode.id]?.show ? translatedItemReviews[rootNode.id].text : rootNode.content)
                                        )}
                                      </p>
                                    )}
                                    {renderMediaAttachment(rootNode.media_url, rootNode.media_type, isSpoilerHidden, revealRootSpoiler)}
                                  </>
                                );
                              })()}

                            {/* Actions */}
                            <div className="guide-comment-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.25rem', flexWrap: 'wrap' }}>
                              {(() => {
                                const isOwnRoot = Boolean(user?.id != null && rootNode.user_id === user.id);
                                const canVoteRoot = Boolean(user && !isOwnRoot);
                                return (
                                  <button
                                    type="button"
                                    disabled={!canVoteRoot}
                                    onClick={canVoteRoot ? () => handleVoteReview(rootNode.id) : undefined}
                                    title={isOwnRoot ? (language === 'es' ? 'No puedes dar like a tu propia publicación' : 'You cannot like your own post') : undefined}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: rootNode.is_voted_by_me ? 'var(--accent-primary)' : 'var(--text-secondary)',
                                      padding: 0,
                                      fontSize: '0.78rem',
                                      fontWeight: 600,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '0.28rem',
                                      cursor: canVoteRoot ? 'pointer' : 'default',
                                      transition: 'all 0.2s ease'
                                    }}
                                  >
                                    <ThumbsUp size={13} fill={rootNode.is_voted_by_me ? 'var(--accent-primary)' : 'none'} />
                                    <span>{rootNode.vote_count || 0}</span>
                                  </button>
                                );
                              })()}

                              {user && !rootNode.is_deleted && rootNode.content && (!rootNode.is_spoiler || user.id === rootNode.user_id || isItemConsumed || revealedReviewSpoilers[rootNode.id]) && (translatedItemReviews[rootNode.id]?.show || shouldShowTranslateButton(rootNode.content, language)) && (
                                <button
                                  type="button"
                                  disabled={translatedItemReviews[rootNode.id]?.loading}
                                  onClick={() => handleTranslateItemReview(rootNode.id, rootNode.content)}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: translatedItemReviews[rootNode.id]?.show ? 'var(--accent-primary)' : 'var(--text-secondary)',
                                    padding: 0,
                                    fontSize: '0.78rem',
                                    fontWeight: 600,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.28rem',
                                    cursor: 'pointer'
                                  }}
                                >
                                  <Languages size={12} />
                                  <span>
                                    {translatedItemReviews[rootNode.id]?.loading
                                      ? '...'
                                      : translatedItemReviews[rootNode.id]?.show
                                        ? (language === 'es' ? 'Ver original' : 'Show original')
                                        : (language === 'es' ? 'Traducir' : 'Translate')}
                                  </span>
                                </button>
                              )}

                              {user && activeBottomTab === 'comments' && (
                                <button
                                  onClick={() => handleOpenReply(rootNode.id, rootNode.id, rootNode.username)}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: isReplyingRoot ? 'var(--accent-primary)' : 'var(--text-secondary)',
                                    fontSize: '0.78rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.3rem',
                                    padding: '0.2rem 0.4rem'
                                  }}
                                >
                                  <Reply size={13} />
                                  <span>{isReplyingRoot ? (language === 'es' ? 'Cancelar' : 'Cancel') : (language === 'es' ? 'Responder' : 'Reply')}</span>
                                </button>
                              )}
                            </div>

                            {hasReplies && (
                              <div style={{ marginTop: '0.15rem' }}>
                                <button
                                  type="button"
                                  onClick={() => toggleCollapseReplies(rootNode.id)}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: 'var(--accent-primary)',
                                    fontSize: '0.78rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.3rem',
                                    padding: '0.2rem 0'
                                  }}
                                >
                                  {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                                  <span>
                                    {isCollapsed
                                      ? (language === 'es' ? `Mostrar ${childReplies.length} ${childReplies.length === 1 ? 'respuesta' : 'respuestas'}` : `Show ${childReplies.length} ${childReplies.length === 1 ? 'reply' : 'replies'}`)
                                      : (language === 'es' ? `Ocultar ${childReplies.length} ${childReplies.length === 1 ? 'respuesta' : 'respuestas'}` : `Hide ${childReplies.length} ${childReplies.length === 1 ? 'reply' : 'replies'}`)
                                    }
                                  </span>
                                </button>
                              </div>
                            )}
                            </div>

                            {/* Replies List */}
                            {hasReplies && !isCollapsed && (
                              <div
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '0.5rem',
                                  marginLeft: '1.25rem',
                                  paddingLeft: '0.85rem',
                                  borderLeft: '2px solid var(--border-color)',
                                  marginTop: '0.1rem'
                                }}
                              >
                                {visibleChildReplies.map((reply: any) => {
                                  const isReplyingChild = replyTarget?.targetReviewId === reply.id;
                                  const isEditingThisReply = editingReplyId === reply.id;

                                  return (
                                    <div
                                      key={reply.id}
                                      style={{
                                        padding: '0.45rem 0',
                                        background: 'transparent',
                                        border: 'none',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '0.35rem'
                                      }}
                                    >
                                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                          {reply.is_deleted ? (
                                            <div style={{
                                              width: '24px',
                                              height: '24px',
                                              borderRadius: '50%',
                                              background: 'var(--bg-primary)',
                                              color: 'var(--text-muted)',
                                              display: 'flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                              fontSize: '0.7rem',
                                              fontWeight: 700,
                                              flexShrink: 0
                                            }}>
                                              ?
                                            </div>
                                          ) : reply.photo_url ? (
                                            <img
                                              src={reply.photo_url}
                                              alt={reply.username}
                                              style={{
                                                width: '24px',
                                                height: '24px',
                                                borderRadius: '50%',
                                                objectFit: 'cover',
                                                border: '1px solid var(--border-color)',
                                                flexShrink: 0
                                              }}
                                            />
                                          ) : (
                                            <div style={{
                                              width: '24px',
                                              height: '24px',
                                              borderRadius: '50%',
                                              background: 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))',
                                              color: '#fff',
                                              display: 'flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                              fontSize: '0.7rem',
                                              fontWeight: 700,
                                              flexShrink: 0
                                            }}>
                                              {(reply.username || 'U')[0].toUpperCase()}
                                           </div>
                                          )}
                                          <AuthorUsername
                                            username={reply.username}
                                            isDeleted={reply.is_deleted}
                                            deletedLabel={language === 'es' ? 'Usuario' : 'User'}
                                            style={{ fontSize: '0.85rem' }}
                                          />
                                          {reply.created_at && (
                                            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                                              • {formatReviewDate(reply.created_at)}
                                              {!reply.is_deleted && reply.is_edited && (
                                                <span style={{ marginLeft: '0.35rem', fontStyle: 'italic', color: 'var(--text-muted)', fontSize: '0.7rem' }}>
                                                  ({language === 'es' ? 'Editado' : 'Edited'})
                                                </span>
                                              )}
                                            </span>
                                          )}
                                          {!reply.is_deleted && user && user.id === reply.user_id && (
                                            <button
                                              onClick={() => openDeleteReviewConfirm(reply.id)}
                                              title={language === 'es' ? 'Eliminar respuesta' : 'Delete reply'}
                                              style={{
                                                background: 'transparent',
                                                border: 'none',
                                                color: 'var(--text-muted)',
                                                cursor: 'pointer',
                                                padding: '0.15rem',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                marginLeft: '0.1rem'
                                              }}
                                              onMouseEnter={(e) => (e.currentTarget.style.color = '#ef4444')}
                                              onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
                                            >
                                              <Trash2 size={12} />
                                            </button>
                                          )}
                                        </div>

                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                          {!reply.is_deleted && user && user.id === reply.user_id && isWithinEditWindow(reply.created_at) && (
                                            <button
                                              onClick={() => {
                                                if (isEditingThisReply) {
                                                  setEditingReplyId(null);
                                                  setEditingReplyText('');
                                                  setEditingReplyMedia(null);
                                                } else {
                                                  setEditingReplyId(reply.id);
                                                  setEditingReplyText(reply.content || '');
                                                  if (reply.media_url) {
                                                    setEditingReplyMedia({
                                                      url: reply.media_url,
                                                      type: reply.media_type || 'gif',
                                                      slug: '',
                                                      title: ''
                                                    });
                                                  } else {
                                                    setEditingReplyMedia(null);
                                                  }
                                                }
                                              }}
                                              title={language === 'es' ? 'Editar respuesta' : 'Edit reply'}
                                              style={{
                                                background: 'transparent',
                                                border: 'none',
                                                color: isEditingThisReply ? 'var(--accent-primary)' : 'var(--text-muted)',
                                                cursor: 'pointer',
                                                padding: '0.2rem',
                                                display: 'flex',
                                                alignItems: 'center'
                                              }}
                                              onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--accent-primary)')}
                                              onMouseLeave={(e) => (e.currentTarget.style.color = isEditingThisReply ? 'var(--accent-primary)' : 'var(--text-muted)')}
                                            >
                                              <Edit2 size={12} />
                                            </button>
                                          )}
                                          {!reply.is_deleted && user && user.id !== reply.user_id && (
                                            <button
                                              onClick={() => handleReportReviewItem(reply.id)}
                                              title={language === 'es' ? 'Reportar' : 'Report'}
                                              style={{
                                                background: 'transparent',
                                                border: 'none',
                                                color: 'var(--text-muted)',
                                                cursor: 'pointer',
                                                padding: '0.2rem',
                                                display: 'flex',
                                                alignItems: 'center'
                                              }}
                                              onMouseEnter={(e) => (e.currentTarget.style.color = '#f59e0b')}
                                              onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
                                            >
                                              <Flag size={12} />
                                            </button>
                                          )}

                                        </div>
                                      </div>

                                      {reply.is_deleted ? (
                                        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                                          {language === 'es' ? 'Comentario eliminado.' : 'Comment deleted.'}
                                        </p>
                                      ) : isEditingThisReply ? (
                                        <ReviewEditReplyForm
                                          initialText={reply.content || ''}
                                          editingMedia={editingReplyMedia}
                                          onCancel={() => {
                                            setEditingReplyId(null);
                                            setEditingReplyText('');
                                            setEditingReplyMedia(null);
                                          }}
                                          onOpenKlipy={() => setKlipyPickerTarget('edit_reply')}
                                          onRemoveMedia={() => setEditingReplyMedia(null)}
                                          onSave={(text) => handleSaveEditReply(reply.id, text)}
                                          isSubmitting={isSubmittingReply}
                                          language={language}
                                        />
                                      ) : (() => {
                                        const isReplyAuthor = user?.id === reply.user_id;
                                        const isReplySpoilerHidden = Boolean(reply.is_spoiler && !isReplyAuthor && !isItemConsumed && !revealedReviewSpoilers[reply.id]);
                                        const revealReplySpoiler = () => setRevealedReviewSpoilers(prev => ({ ...prev, [reply.id]: true }));

                                        return (
                                          <>
                                            {reply.is_spoiler && (
                                              <span style={{
                                                alignSelf: 'flex-start',
                                                fontSize: '0.68rem',
                                                padding: '1px 5px',
                                                borderRadius: '4px',
                                                background: 'rgba(239, 68, 68, 0.15)',
                                                color: '#ef4444',
                                                border: '1px solid rgba(239, 68, 68, 0.3)',
                                                fontWeight: 600,
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '3px',
                                                marginBottom: '0.2rem'
                                              }}>
                                                <EyeOff size={10} />
                                                Spoiler
                                              </span>
                                            )}
                                            {reply.content && (
                                              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-primary)', whiteSpace: 'pre-wrap', lineHeight: '1.4' }}>
                                                {isReplySpoilerHidden ? (
                                                  <span
                                                    role="button"
                                                    tabIndex={0}
                                                    className="spoiler-text-hidden"
                                                    onClick={revealReplySpoiler}
                                                    onKeyDown={(e) => {
                                                      if (e.key === 'Enter' || e.key === ' ') {
                                                        e.preventDefault();
                                                        revealReplySpoiler();
                                                      }
                                                    }}
                                                    title={language === 'es' ? 'Clic para mostrar el spoiler' : 'Click to reveal spoiler'}
                                                  >
                                                    {renderReviewContent(translatedItemReviews[reply.id]?.show ? translatedItemReviews[reply.id].text : reply.content)}
                                                  </span>
                                                ) : (
                                                  renderReviewContent(translatedItemReviews[reply.id]?.show ? translatedItemReviews[reply.id].text : reply.content)
                                                )}
                                              </p>
                                            )}
                                            {renderMediaAttachment(reply.media_url, reply.media_type, isReplySpoilerHidden, revealReplySpoiler)}
                                          </>
                                        );
                                      })()}

                                      {!reply.is_deleted && !isEditingThisReply && (
                                        <div className="guide-comment-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.15rem', flexWrap: 'wrap' }}>
                                          {(() => {
                                            const isOwnReply = Boolean(user?.id != null && reply.user_id === user.id);
                                            const canVoteReply = Boolean(user && !isOwnReply);
                                            return (
                                              <button
                                                type="button"
                                                disabled={!canVoteReply}
                                                onClick={canVoteReply ? () => handleVoteReview(reply.id) : undefined}
                                                title={isOwnReply ? (language === 'es' ? 'No puedes dar like a tu propia respuesta' : 'You cannot like your own reply') : undefined}
                                                style={{
                                                  background: 'transparent',
                                                  border: 'none',
                                                  color: reply.is_voted_by_me ? 'var(--accent-primary)' : 'var(--text-secondary)',
                                                  padding: 0,
                                                  fontSize: '0.76rem',
                                                  fontWeight: 600,
                                                  display: 'inline-flex',
                                                  alignItems: 'center',
                                                  gap: '0.28rem',
                                                  cursor: canVoteReply ? 'pointer' : 'default'
                                                }}
                                              >
                                                <ThumbsUp size={13} fill={reply.is_voted_by_me ? 'var(--accent-primary)' : 'none'} />
                                                <span>{reply.vote_count || 0}</span>
                                              </button>
                                            );
                                          })()}

                                          {user && !reply.is_deleted && reply.content && (translatedItemReviews[reply.id]?.show || shouldShowTranslateButton(reply.content, language)) && (
                                            <button
                                              type="button"
                                              disabled={translatedItemReviews[reply.id]?.loading}
                                              onClick={() => handleTranslateItemReview(reply.id, reply.content)}
                                              style={{
                                                background: 'transparent',
                                                border: 'none',
                                                color: translatedItemReviews[reply.id]?.show ? 'var(--accent-primary)' : 'var(--text-secondary)',
                                                padding: 0,
                                                fontSize: '0.76rem',
                                                fontWeight: 600,
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '0.25rem',
                                                cursor: 'pointer'
                                              }}
                                            >
                                              <Languages size={11} />
                                              <span>
                                                {translatedItemReviews[reply.id]?.loading
                                                  ? '...'
                                                  : translatedItemReviews[reply.id]?.show
                                                    ? (language === 'es' ? 'Ver original' : 'Show original')
                                                    : (language === 'es' ? 'Traducir' : 'Translate')}
                                              </span>
                                            </button>
                                          )}

                                          {user && (
                                            <button
                                              onClick={() => handleOpenReply(rootNode.id, reply.id, reply.username)}
                                              style={{
                                                background: 'transparent',
                                                border: 'none',
                                                color: isReplyingChild ? 'var(--accent-primary)' : 'var(--text-secondary)',
                                                fontSize: '0.74rem',
                                                fontWeight: 600,
                                                cursor: 'pointer',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '0.25rem',
                                                padding: '0.15rem 0.35rem'
                                              }}
                                            >
                                              <Reply size={12} />
                                              <span>{isReplyingChild ? (language === 'es' ? 'Cancelar' : 'Cancel') : (language === 'es' ? 'Responder' : 'Reply')}</span>
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                                {remainingChildReplies > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setVisibleRepliesCount(prev => ({
                                        ...prev,
                                        [rootNode.id]: (prev[rootNode.id] ?? REPLIES_PAGE_SIZE) + REPLIES_PAGE_SIZE
                                      }))
                                    }
                                    style={{
                                      alignSelf: 'flex-start',
                                      marginTop: '0.2rem',
                                      padding: '0.28rem 0.75rem',
                                      borderRadius: '999px',
                                      background: 'var(--bg-tertiary)',
                                      border: '1px solid var(--border-color)',
                                      color: 'var(--accent-primary)',
                                      fontSize: '0.76rem',
                                      fontWeight: 600,
                                      cursor: 'pointer'
                                    }}
                                  >
                                    {language === 'es'
                                      ? `Cargar más respuestas (${remainingChildReplies})`
                                      : `Load more replies (${remainingChildReplies})`}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    )}
                    </>
                  );
                })()}
              {/* Unified bottom composer for Work comments & replies (scoped inside Bottom Tabs) */}
              {activeBottomTab === 'comments' && (
                <div className="guide-comments-composer-inner work-comments-composer-sticky">
                  {user ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (replyTarget) {
                          handlePostReply(newCommentText, replyTarget.rootReviewId, newCommentIsSpoiler);
                        } else {
                          handlePostCommunityComment(newCommentText, newCommentIsSpoiler);
                        }
                      }}
                      style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}
                    >
                      {replyTarget && (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.5rem',
                            marginBottom: '0.35rem',
                            padding: '0.38rem 0.7rem',
                            borderRadius: '8px',
                            background: 'color-mix(in srgb, var(--accent-primary) 12%, transparent)',
                            border: '1px solid color-mix(in srgb, var(--accent-primary) 28%, transparent)',
                            fontSize: '0.78rem',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {language === 'es' ? `Respondiendo a @${replyTarget.replyToUser}` : `Replying to @${replyTarget.replyToUser}`}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTarget(null);
                              setNewCommentText('');
                              setNewCommentMedia(null);
                              setNewCommentIsSpoiler(false);
                            }}
                            title={language === 'es' ? 'Cancelar respuesta' : 'Cancel reply'}
                            aria-label={language === 'es' ? 'Cancelar respuesta' : 'Cancel reply'}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'inherit',
                              cursor: 'pointer',
                              padding: '4px',
                              display: 'inline-flex',
                              flexShrink: 0,
                            }}
                          >
                            <X size={15} />
                          </button>
                        </div>
                      )}
                      {newCommentMedia && (
                        <div>
                          <MediaAttachmentView
                            mediaUrl={newCommentMedia.url}
                            mediaType={newCommentMedia.type}
                            maxWidth="200px"
                            maxHeight="120px"
                            borderAccent
                            isRemovable
                            onRemove={() => setNewCommentMedia(null)}
                            removeTitle={language === 'es' ? 'Quitar multimedia' : 'Remove media'}
                            allowPausePlay={true}
                          />
                        </div>
                      )}
                      <div className={`guide-comment-input-row${(newCommentText.trim() || newCommentMedia || replyTarget) ? ' is-expanded' : ''}`} style={{ display: 'flex', gap: '0.4rem', alignItems: 'flex-end' }}>
                        <AutoResizeCommentInput
                          inputRef={workCommentInputRef}
                          value={newCommentText}
                          onChange={setNewCommentText}
                          maxLength={2000}
                          maxHeight={120}
                          placeholder={
                            replyTarget
                              ? (language === 'es' ? `Respondiendo a @${replyTarget.replyToUser}...` : `Replying to @${replyTarget.replyToUser}...`)
                              : (language === 'es' ? 'Escribe un comentario...' : 'Write a comment...')
                          }
                          style={{
                            flex: 1,
                            minWidth: 0,
                            padding: '0.5rem 0.85rem',
                            borderRadius: '20px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-secondary, rgba(255,255,255,0.04))',
                            color: 'var(--text-primary)',
                            fontSize: '0.88rem',
                            outline: 'none',
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => setNewCommentIsSpoiler(prev => { const next = !prev; showSpoilerToast(next, language); return next; })}
                          title={
                            language === 'es'
                              ? (newCommentIsSpoiler ? 'Quitar marca de spoiler' : 'Marcar como spoiler')
                              : (newCommentIsSpoiler ? 'Remove spoiler tag' : 'Mark as spoiler')
                          }
                          aria-pressed={newCommentIsSpoiler}
                          style={{
                            background: newCommentIsSpoiler ? 'rgba(239, 68, 68, 0.16)' : 'transparent',
                            border: newCommentIsSpoiler ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid transparent',
                            color: newCommentIsSpoiler ? '#ef4444' : 'var(--text-muted)',
                            borderRadius: '999px',
                            cursor: 'pointer',
                            padding: '0.38rem 0.5rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <EyeOff size={18} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setKlipyPickerTarget('comment')}
                          title="KLIPY (GIFs / Memes / Audio)"
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--accent-primary)',
                            cursor: 'pointer',
                            padding: '0.4rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <ImageIcon size={20} />
                        </button>
                        <button
                          type="submit"
                          className="btn-primary"
                          disabled={(isPostingComment || isSubmittingReply) || (!newCommentText.trim() && !newCommentMedia)}
                          style={{
                            padding: '0.55rem 0.95rem',
                            borderRadius: '20px',
                            fontSize: '0.85rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Send size={15} />
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                      {language === 'es' ? 'Inicia sesión para comentar.' : 'Log in to comment.'}
                    </div>
                  )}
                </div>
              )}
              </div>

            </div>
              {/* Floating Modal 1: Re-consumption Options Dialog */}
              {showReconsumedModal && createPortal(
                <div
                  className="confirm-modal-overlay"
                  style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 9999,
                    background: 'rgba(0, 0, 0, 0.65)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1rem'
                  }}
                  onClick={() => closeSubModal(true)}
                >
                  <div
                    className="glass-card"
                    style={{
                      width: '100%',
                      maxWidth: '380px',
                      background: 'var(--bg-secondary)',
                      borderRadius: '12px',
                      padding: '1.25rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '1rem',
                      boxShadow: '0 12px 30px rgba(0,0,0,0.4)',
                      border: '1px solid var(--border-color)'
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {selectedItem.item_type === 'movie'
                          ? (language === 'es' ? 'Opciones de visualización' : 'Viewing options')
                          : selectedItem.item_type === 'game'
                          ? (language === 'es' ? 'Opciones de partida' : 'Play options')
                          : ['book', 'comic', 'manga'].includes(selectedItem.item_type)
                          ? (language === 'es' ? 'Opciones de lectura' : 'Reading options')
                          : (language === 'es' ? 'Opciones de seguimiento' : 'Tracking options')
                        }
                      </h3>
                      <button
                        type="button"
                        onClick={() => closeSubModal(true)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      {!canUseReconsumptionHistory(user, selectedItem?.item_type) && consumptionHistory.length >= 2 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                          <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', paddingLeft: '0.15rem' }}>
                            {language === 'es' ? 'Límite de 2 registros en el plan gratis' : '2-log limit reached on the Free plan'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              closeSubModal(false);
                              window.dispatchEvent(new CustomEvent('open-pro-modal'));
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'color-mix(in srgb, var(--accent-primary) 14%, transparent)',
                              border: '1px solid color-mix(in srgb, var(--accent-primary) 40%, transparent)',
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                              fontSize: '0.9rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            <Crown size={16} style={{ flexShrink: 0, color: 'var(--accent-primary)' }} />
                            <span>{language === 'es' ? 'Actualizar a Premium' : 'Upgrade to Premium'}</span>
                          </button>
                        </div>
                      ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          closeSubModal(false);
                          if (selectedItem.item_type === 'series' || selectedItem.item_type === 'anime') {
                            const cacheKeyAll = `${selectedItem?.external_id}_all_episodes`;
                            let cachedAll = getCachedSeries(cacheKeyAll);
                            if (!cachedAll || !Array.isArray(cachedAll) || cachedAll.length === 0) {
                              try {
                                const epRes = await apiClient.get(`/search/series/${selectedItem.external_id}/episodes`);
                                if (Array.isArray(epRes.data) && epRes.data.length > 0) {
                                  cachedAll = epRes.data;
                                  setCachedSeries(cacheKeyAll, cachedAll);
                                }
                              } catch (err) {}
                            }
                            const allEps = cachedAll || [];
                            const hasSpecials = allEps.some((ep: any) => (ep.is_significant_special || ep.ep_type === 'significant_special') && !ep.is_extra);
                            const hasExtras = allEps.some((ep: any) => ep.is_extra || ep.ep_type === 'insignificant_special' || ep.season_number === 0);
                            if (!hasSpecials && !hasExtras) {
                              await handleToggleAllEpisodes('mark_again', 'seasons_only', allEps);
                            } else {
                              setPendingSeriesScopeAction('mark_again');
                              setShowSeriesScopeModal(true);
                            }
                          } else if (selectedItem.item_type === 'comic' && !isEpisode) {
                            const cacheKey = `${selectedItem.external_id}_all_episodes`;
                            const list = (seasonEpisodes[1] && seasonEpisodes[1].length > 0) ? seasonEpisodes[1] : (getCachedSeries(cacheKey) || []);
                            await handleToggleAllEpisodes('mark_again', 'all', list);
                          } else {
                            await handleMarkConsumedAgain();
                          }
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'var(--bg-tertiary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          fontWeight: 600,
                          fontSize: '0.9rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <RotateCcw size={16} style={{ flexShrink: 0, color: 'var(--accent-primary)' }} />
                        <span>
                          {selectedItem.item_type === 'movie' 
                            ? (language === 'es' ? 'Volver a marcar como vista' : 'Mark as seen again')
                            : selectedItem.item_type === 'game'
                            ? (language === 'es' ? 'Volver a marcar como jugado' : 'Mark as played again')
                            : ['book', 'comic', 'manga'].includes(selectedItem.item_type)
                            ? (language === 'es' ? 'Volver a marcar como leído' : 'Mark as read again')
                            : (language === 'es' ? 'Volver a marcar como visto' : 'Mark as watched again')
                          }
                        </span>
                      </button>
                      )}

                      {selectedItem.item_type === 'game' && (
                        <button
                          type="button"
                          onClick={async () => {
                            closeSubModal(false);
                            await handleMarkConsumedAgain(true);
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.65rem',
                            padding: '0.75rem 1rem',
                            borderRadius: '8px',
                            background: 'rgba(245, 158, 11, 0.08)',
                            border: '1px solid rgba(245, 158, 11, 0.3)',
                            color: '#f59e0b',
                            fontWeight: 600,
                            fontSize: '0.9rem',
                            cursor: 'pointer',
                            textAlign: 'left'
                          }}
                        >
                          <Trophy size={16} style={{ flexShrink: 0 }} />
                          <span>
                            {language === 'es' ? 'Volver a marcar como jugado (100%)' : 'Mark as played again (100%)'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={async () => {
                          closeSubModal(false);
                          if (selectedItem.item_type === 'series' || selectedItem.item_type === 'anime') {
                            const cacheKeyAll = `${selectedItem?.external_id}_all_episodes`;
                            let cachedAll = getCachedSeries(cacheKeyAll);
                            if (!cachedAll || !Array.isArray(cachedAll) || cachedAll.length === 0) {
                              try {
                                const epRes = await apiClient.get(`/search/series/${selectedItem.external_id}/episodes`);
                                if (Array.isArray(epRes.data) && epRes.data.length > 0) {
                                  cachedAll = epRes.data;
                                  setCachedSeries(cacheKeyAll, cachedAll);
                                }
                              } catch (err) {}
                            }
                            const allEps = cachedAll || [];
                            const isEpWatchedNow = (ep: any) => {
                              if (!ep || !ep.id) return false;
                              const extId = typeof ep.id === 'string' && ep.id.startsWith('tvm-ep-') ? ep.id : `tvm-ep-${ep.id}`;
                              if (globalProgress[extId] !== undefined) return !!globalProgress[extId];
                              const found = (episodes || []).find((x: any) => x.external_id === extId || x.id === ep.id);
                              return found ? (globalProgress[found.external_id] !== undefined ? !!globalProgress[found.external_id] : !!found.is_completed) : false;
                            };
                            const hasWatchedSpecials = allEps.some((ep: any) => (ep.is_significant_special || ep.ep_type === 'significant_special') && !ep.is_extra && isEpWatchedNow(ep));
                            const hasWatchedExtras = allEps.some((ep: any) => (ep.is_extra || ep.ep_type === 'insignificant_special' || ep.season_number === 0) && isEpWatchedNow(ep));
                            if (!hasWatchedSpecials && !hasWatchedExtras) {
                              await handleToggleAllEpisodes('remove', 'seasons_only');
                            } else {
                              setPendingSeriesScopeAction('remove');
                              setShowSeriesScopeModal(true);
                            }
                          } else if (selectedItem.item_type === 'comic' && !isEpisode) {
                            const cacheKey = `${selectedItem.external_id}_all_episodes`;
                            const list = (seasonEpisodes[1] && seasonEpisodes[1].length > 0) ? seasonEpisodes[1] : (getCachedSeries(cacheKey) || []);
                            await handleToggleAllEpisodes('remove', 'all', list);
                          } else {
                            await handleRemoveLatestConsumption();
                          }
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'rgba(239, 68, 68, 0.08)',
                          border: '1px solid rgba(239, 68, 68, 0.25)',
                          color: '#ef4444',
                          fontWeight: 600,
                          fontSize: '0.9rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <Trash2 size={16} style={{ flexShrink: 0 }} />
                        <span>
                          {(selectedItem.item_type === 'series' || selectedItem.item_type === 'anime' || (selectedItem.item_type === 'comic' && !isEpisode) || !consumptionHistory || consumptionHistory.length <= 1)
                            ? (language === 'es' ? 'Desmarcar' : 'Unmark')
                            : (language === 'es' ? (selectedItem?.item_type === 'game' ? 'Desmarcar última partida' : ['book', 'comic', 'manga'].includes(selectedItem?.item_type) ? 'Desmarcar última lectura' : 'Desmarcar última visualización') : (selectedItem?.item_type === 'game' ? 'Unmark latest playthrough' : ['book', 'comic', 'manga'].includes(selectedItem?.item_type) ? 'Unmark latest read' : 'Unmark latest watch'))
                          }
                        </span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => closeSubModal(true)}
                      style={{
                        padding: '0.55rem',
                        borderRadius: '6px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-secondary)',
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                        fontWeight: 500
                      }}
                    >
                      {language === 'es' ? 'Cancelar' : 'Cancel'}
                    </button>
                  </div>
                </div>,
                document.body
              )}

              {/* Floating Modal 1.2: Series Scope Selection Dialog (Seasons / Specials / Extras) */}
              {showSeriesScopeModal && (() => {
                const cacheKeyAll = `${selectedItem?.external_id}_all_episodes`;
                const cachedAll = getCachedSeries(cacheKeyAll) || [];
                
                const hasSpecials = cachedAll.some((ep: any) => (ep.is_significant_special || ep.ep_type === 'significant_special') && !ep.is_extra);
                const hasExtras = cachedAll.some((ep: any) => ep.is_extra || ep.ep_type === 'insignificant_special' || ep.season_number === 0);

                const isEpWatched = (ep: any) => {
                  if (!ep || !ep.id) return false;
                  const extId = typeof ep.id === 'string' && ep.id.startsWith('tvm-ep-') ? ep.id : `tvm-ep-${ep.id}`;
                  if (globalProgress[extId] !== undefined) return !!globalProgress[extId];
                  const found = (episodes || []).find(x => 
                    x.external_id === extId || 
                    x.id === ep.id ||
                    (ep.season_number !== undefined && ep.episode_number !== undefined && x.season_number === ep.season_number && x.episode_number === ep.episode_number)
                  );
                  if (found) {
                    return globalProgress[found.external_id] !== undefined ? !!globalProgress[found.external_id] : !!found.is_completed;
                  }
                  return false;
                };

                const watchedSeasonsCount = cachedAll.filter((ep: any) => !ep.is_significant_special && !ep.is_extra && ep.season_number > 0 && ep.ep_type !== 'significant_special' && ep.ep_type !== 'insignificant_special' && isEpWatched(ep)).length;
                const watchedSpecialsCount = cachedAll.filter((ep: any) => (ep.is_significant_special || ep.ep_type === 'significant_special') && !ep.is_extra && isEpWatched(ep)).length;
                const watchedExtrasCount = cachedAll.filter((ep: any) => (ep.is_extra || ep.ep_type === 'insignificant_special' || ep.season_number === 0) && isEpWatched(ep)).length;

                const regularDbEps = (episodes || []).filter((x: any) => x.season_number > 0 && !x.is_extra && !x.section?.toLowerCase().includes('extra'));
                const hasWatchedRegularDb = regularDbEps.length > 0 && regularDbEps.some((x: any) => globalProgress[x.external_id] !== undefined ? !!globalProgress[x.external_id] : !!x.is_completed);

                const isRemove = pendingSeriesScopeAction === 'remove';

                // Determine which options to show
                const showSeasonsOption = !isRemove ? true : (watchedSeasonsCount > 0 || hasWatchedRegularDb || selectedItem?.status === 'completed');
                const showSpecialsOption = !isRemove ? hasSpecials : (hasSpecials && watchedSpecialsCount > 0);
                const showAllOption = !isRemove ? hasExtras : (hasExtras && watchedExtrasCount > 0);
                const showExtrasOnlyOption = isRemove && hasExtras && watchedExtrasCount > 0 && watchedSeasonsCount === 0 && watchedSpecialsCount === 0 && !hasWatchedRegularDb;

                return createPortal(
                  <div
                    className="confirm-modal-overlay"
                    style={{
                      position: 'fixed',
                      inset: 0,
                      zIndex: 9999,
                      background: 'rgba(0, 0, 0, 0.65)',
                      backdropFilter: 'blur(4px)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '1rem'
                    }}
                    onClick={() => setShowSeriesScopeModal(false)}
                  >
                    <div
                      className="glass-card"
                      style={{
                        width: '100%',
                        maxWidth: '430px',
                        background: 'var(--bg-secondary)',
                        borderRadius: '12px',
                        padding: '1.25rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '1rem',
                        boxShadow: '0 12px 30px rgba(0,0,0,0.4)',
                        border: '1px solid var(--border-color)'
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {isRemove
                            ? (language === 'es' ? '¿Qué deseas desmarcar?' : 'What do you want to unmark?')
                            : pendingSeriesScopeAction === 'mark_again'
                            ? (language === 'es' ? '¿Qué deseas volver a marcar como visto?' : 'What do you want to mark as watched again?')
                            : (language === 'es' ? '¿Qué deseas marcar como visto?' : 'What do you want to mark as watched?')}
                        </h3>
                        <button
                          type="button"
                          onClick={() => setShowSeriesScopeModal(false)}
                          style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}
                        >
                          <X size={18} />
                        </button>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                        {/* Option 1: Solo temporadas */}
                        {showSeasonsOption && (
                          <button
                            type="button"
                            onClick={async () => {
                              setShowSeriesScopeModal(false);
                              await handleToggleAllEpisodes(pendingSeriesScopeAction, 'seasons_only');
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'var(--bg-tertiary)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                              fontSize: '0.9rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            {isRemove ? (
                              <Trash2 size={16} style={{ flexShrink: 0, color: '#ef4444' }} />
                            ) : (
                              <Check size={16} strokeWidth={3} style={{ flexShrink: 0, color: 'var(--accent-primary)' }} />
                            )}
                            <span>
                              {language === 'es' ? 'Solo episodios regulares' : 'Regular episodes only'}
                            </span>
                          </button>
                        )}

                        {/* Option 2: Regulares + Especiales */}
                        {showSpecialsOption && (
                          <button
                            type="button"
                            onClick={async () => {
                              setShowSeriesScopeModal(false);
                              await handleToggleAllEpisodes(pendingSeriesScopeAction, 'seasons_and_specials');
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'var(--bg-tertiary)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                              fontSize: '0.9rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            {isRemove ? (
                              <Trash2 size={16} style={{ flexShrink: 0, color: '#ef4444' }} />
                            ) : (
                              <Check size={16} strokeWidth={3} style={{ flexShrink: 0, color: 'var(--accent-primary)' }} />
                            )}
                            <span>
                              {language === 'es' ? 'Regulares + Especiales' : 'Regular + Specials'}
                            </span>
                          </button>
                        )}

                        {/* Option 3: Todo (regulares, especiales y extras) */}
                        {showAllOption && (
                          <button
                            type="button"
                            onClick={async () => {
                              setShowSeriesScopeModal(false);
                              await handleToggleAllEpisodes(pendingSeriesScopeAction, 'all');
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'var(--bg-tertiary)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                              fontSize: '0.9rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            {isRemove ? (
                              <Trash2 size={16} style={{ flexShrink: 0, color: '#ef4444' }} />
                            ) : (
                              <Check size={16} strokeWidth={3} style={{ flexShrink: 0, color: 'var(--accent-primary)' }} />
                            )}
                            <span>
                              {language === 'es'
                                ? (hasSpecials ? 'Todo (regulares, especiales y extras)' : 'Todo (regulares y extras)')
                                : (hasSpecials ? 'All (Regular, Specials & Extras)' : 'All (Regular & Extras)')
                              }
                            </span>
                          </button>
                        )}

                        {/* Option 4: Solo Extras (si solo se habían marcado extras) */}
                        {showExtrasOnlyOption && (
                          <button
                            type="button"
                            onClick={async () => {
                              setShowSeriesScopeModal(false);
                              await handleToggleAllEpisodes('remove', 'extras_only');
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'var(--bg-tertiary)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                              fontSize: '0.9rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            <Trash2 size={16} style={{ flexShrink: 0, color: '#ef4444' }} />
                            <span>
                              {language === 'es' ? 'Desmarcar Extras' : 'Unmark Extras'}
                            </span>
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowSeriesScopeModal(false)}
                        style={{
                          padding: '0.55rem',
                          borderRadius: '6px',
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--text-secondary)',
                          fontSize: '0.85rem',
                          cursor: 'pointer',
                          fontWeight: 500
                        }}
                      >
                        {language === 'es' ? 'Cancelar' : 'Cancel'}
                      </button>
                    </div>
                  </div>,
                  document.body
                );
              })()}

              {/* Floating Modal 1.5: 100% Completion Decision Dialog */}
              {showHundredPercentDecisionModal && createPortal(
                <div
                  className="confirm-modal-overlay"
                  style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 9999,
                    background: 'rgba(0, 0, 0, 0.65)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1rem'
                  }}
                  onClick={() => setShowHundredPercentDecisionModal(false)}
                >
                  <div
                    className="glass-card"
                    style={{
                      width: '100%',
                      maxWidth: '430px',
                      background: 'var(--bg-secondary)',
                      borderRadius: '12px',
                      padding: '1.25rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '1rem',
                      boxShadow: '0 12px 30px rgba(0,0,0,0.4)',
                      border: '1px solid var(--border-color)'
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
                      <Trophy size={22} style={{ color: '#f59e0b', flexShrink: 0 }} />
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {language === 'es' ? 'Completado al 100%' : '100% Completion'}
                      </h3>
                    </div>

                    <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      {language === 'es'
                        ? 'Ya tienes una partida completada en tu historial. ¿Cómo deseas registrar este 100%?'
                        : 'You already have a completed playthrough in your history. How would you like to log this 100%?'
                      }
                    </p>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      <button
                        type="button"
                        onClick={handleUpdateCurrentPlaythroughToHundred}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'rgba(245, 158, 11, 0.1)',
                          border: '1px solid rgba(245, 158, 11, 0.35)',
                          color: 'var(--text-primary)',
                          fontWeight: 600,
                          fontSize: '0.88rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <Trophy size={18} style={{ flexShrink: 0, color: '#f59e0b' }} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          <span style={{ color: '#f59e0b', fontWeight: 700 }}>
                            {language === 'es' ? 'Actualizar mi partida actual al 100%' : 'Update current playthrough to 100%'}
                          </span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>
                            {language === 'es' ? 'Indica que tu partida anterior completada alcanzó el 100%' : 'Mark your previous playthrough as having reached 100%'}
                          </span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={handleLogNewPlaythroughHundred}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'var(--bg-tertiary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          fontWeight: 600,
                          fontSize: '0.88rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <RotateCcw size={18} style={{ flexShrink: 0, color: 'var(--accent-primary)' }} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          <span>
                            {language === 'es' ? 'Registrar como una nueva partida al 100%' : 'Log as a new 100% playthrough'}
                          </span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>
                            {language === 'es' ? 'Guarda un nuevo registro en tu historial como segunda pasada' : 'Add a new entry to your history as a second playthrough'}
                          </span>
                        </div>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowHundredPercentDecisionModal(false)}
                      style={{
                        padding: '0.55rem',
                        borderRadius: '6px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-secondary)',
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                        fontWeight: 500
                      }}
                    >
                      {language === 'es' ? 'Cancelar' : 'Cancel'}
                    </button>
                  </div>
                </div>,
                document.body
              )}

              {/* Floating Modal 2: Status Change Decision Dialog */}
              {showStatusChangeModal && pendingStatusChange && createPortal(
                <div
                  className="confirm-modal-overlay"
                  style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 9999,
                    background: 'rgba(0, 0, 0, 0.65)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1rem'
                  }}
                  onClick={() => {
                    setShowStatusChangeModal(false);
                    setPendingStatusChange(null);
                  }}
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
                      border: '1px solid var(--border-color)'
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
                      <AlertCircle size={22} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {language === 'es' ? 'Cambio de estado' : 'Status Change'}
                      </h3>
                    </div>

                    <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      {language === 'es'
                        ? 'Esta obra ya tiene registros de finalización en tu historial. ¿Cómo deseas guardar este nuevo estado?'
                        : 'This title has completion records in your history. How would you like to save this new status?'
                      }
                    </p>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      <button
                        type="button"
                        onClick={() => applyStatusChangeWithHistory(true)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'var(--bg-tertiary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          fontWeight: 600,
                          fontSize: '0.88rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <RotateCcw size={16} style={{ flexShrink: 0, color: 'var(--accent-primary)' }} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          <span>{language === 'es' ? 'Mantener historial anterior' : 'Keep previous history'}</span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>
                            {language === 'es' ? 'Conserva las fechas pasadas y actualiza el estado' : 'Preserve past completion dates and update status'}
                          </span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => applyStatusChangeWithHistory(false)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'rgba(239, 68, 68, 0.08)',
                          border: '1px solid rgba(239, 68, 68, 0.25)',
                          color: '#ef4444',
                          fontWeight: 600,
                          fontSize: '0.88rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <Trash2 size={16} style={{ flexShrink: 0 }} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          <span>{language === 'es' ? (selectedItem?.item_type === 'game' ? 'Reemplazar última partida' : ['book', 'comic', 'manga'].includes(selectedItem?.item_type) ? 'Reemplazar última lectura' : 'Reemplazar última visualización') : (selectedItem?.item_type === 'game' ? 'Replace latest playthrough' : ['book', 'comic', 'manga'].includes(selectedItem?.item_type) ? 'Replace latest read' : 'Replace latest watch')}</span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>
                            {language === 'es' ? 'Borra la última fecha de completado y cambia el estado' : 'Delete latest completion date and change status'}
                          </span>
                        </div>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setShowStatusChangeModal(false);
                        setPendingStatusChange(null);
                      }}
                      style={{
                        padding: '0.55rem',
                        borderRadius: '6px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-secondary)',
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                        fontWeight: 500
                      }}
                    >
                      {language === 'es' ? 'Cancelar' : 'Cancel'}
                    </button>
                  </div>
                </div>,
                document.body
              )}

              {/* Floating Modal 3: Remove from Shelf Confirmation Dialog */}
              {showRemoveShelfModal && createPortal(
                <div
                  className="confirm-modal-overlay"
                  style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 9999,
                    background: 'rgba(0, 0, 0, 0.65)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1rem'
                  }}
                  onClick={() => closeSubModal(true)}
                >
                  <div
                    className="glass-card"
                    style={{
                      width: '100%',
                      maxWidth: '380px',
                      background: 'var(--bg-secondary)',
                      borderRadius: '12px',
                      padding: '1.25rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '1rem',
                      boxShadow: '0 12px 30px rgba(0,0,0,0.4)',
                      border: '1px solid var(--border-color)'
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {language === 'es' ? '¿Quitar de la estantería?' : 'Remove from shelf?'}
                      </h3>
                      <button
                        type="button"
                        onClick={() => closeSubModal(true)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      {language === 'es'
                        ? 'Elige cómo deseas remover esta obra de tu estantería:'
                        : 'Choose how you would like to remove this item from your shelf:'
                      }
                    </p>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      <button
                        type="button"
                        onClick={() => {
                          closeSubModal(true);
                          handleRemoveFromShelf(false);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'var(--bg-tertiary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          fontWeight: 600,
                          fontSize: '0.88rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <Trash2 size={16} style={{ flexShrink: 0, color: 'var(--text-secondary)' }} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          <span>{language === 'es' ? 'Quitar conservando historial' : 'Remove keeping history'}</span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>
                            {language === 'es'
                              ? (selectedItem?.item_type === 'game' ? 'Se quita de tu estantería pero se mantienen tus partidas y estadísticas' : ['book', 'comic', 'manga'].includes(selectedItem?.item_type) ? 'Se quita de tu estantería pero se mantienen tus lecturas y estadísticas' : 'Se quita de tu estantería pero se mantienen tus visualizaciones y estadísticas')
                              : (selectedItem?.item_type === 'game' ? 'Removes from shelf but preserves your playthroughs and statistics' : ['book', 'comic', 'manga'].includes(selectedItem?.item_type) ? 'Removes from shelf but preserves your reads and statistics' : 'Removes from shelf but preserves your watches and statistics')
                            }
                          </span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          closeSubModal(true);
                          handleRemoveFromShelf(true);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'rgba(239, 68, 68, 0.08)',
                          border: '1px solid rgba(239, 68, 68, 0.25)',
                          color: '#ef4444',
                          fontWeight: 600,
                          fontSize: '0.88rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <Trash2 size={16} style={{ flexShrink: 0 }} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          <span>{language === 'es' ? 'Quitar eliminando todo' : 'Remove deleting everything'}</span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>
                            {language === 'es'
                              ? (selectedItem?.item_type === 'game' ? 'Borra todo el progreso, historial de partidas y calificaciones' : ['book', 'comic', 'manga'].includes(selectedItem?.item_type) ? 'Borra todo el progreso, historial de lecturas y calificaciones' : 'Borra todo el progreso, historial de visualizaciones y calificaciones')
                              : (selectedItem?.item_type === 'game' ? 'Wipes all progress, playthrough history, and reviews' : ['book', 'comic', 'manga'].includes(selectedItem?.item_type) ? 'Wipes all progress, reading history, and reviews' : 'Wipes all progress, watch history, and reviews')
                            }
                          </span>
                        </div>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => closeSubModal(true)}
                      style={{
                        padding: '0.55rem',
                        borderRadius: '6px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-secondary)',
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                        fontWeight: 500
                      }}
                    >
                      {language === 'es' ? 'Cancelar' : 'Cancel'}
                    </button>
                  </div>
                </div>,
                document.body
              )}

              {/* Floating Modal 4: Report Media Dialog */}
              {showReportMediaModal && createPortal(
                <div
                  className="confirm-modal-overlay"
                  style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 9999,
                    background: 'rgba(0, 0, 0, 0.7)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1rem'
                  }}
                  onClick={() => closeSubModal(true)}
                >
                  <div
                    className="glass-card"
                    style={{
                      width: '100%',
                      maxWidth: '420px',
                      background: 'var(--bg-secondary)',
                      borderRadius: '14px',
                      padding: '1.5rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '1.1rem',
                      boxShadow: '0 12px 35px rgba(0,0,0,0.5)',
                      border: '1px solid var(--border-color)'
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <ShieldAlert size={20} color="#ef4444" />
                        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {language === 'es' ? 'Reportar obra' : 'Report Media Item'}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => closeSubModal(true)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                        {selectedItem.title}
                      </div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', textTransform: 'capitalize', marginTop: '0.15rem' }}>
                        {selectedItem.item_type}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <label style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {language === 'es' ? 'Motivo del reporte:' : 'Report reason:'}
                      </label>
                      {(() => {
                        const reportOptions = [
                          { value: 'Contenido para adultos / explícito', label: language === 'es' ? 'Contenido para adultos / explícito (NSFW)' : 'Adult / Explicit Content (NSFW)' },
                          { value: 'Portada inapropiada u ofensiva', label: language === 'es' ? 'Portada inapropiada u ofensiva' : 'Inappropriate or offensive cover' },
                          { value: 'Información o título erróneo', label: language === 'es' ? 'Información o título erróneo' : 'Wrong title or metadata' },
                          { value: 'Spam / Duplicado', label: language === 'es' ? 'Spam o duplicado' : 'Spam or duplicate' },
                          { value: 'Otro', label: language === 'es' ? 'Otro motivo' : 'Other reason' },
                        ];
                        const currentLabel = reportOptions.find((o) => o.value === reportReason)?.label || reportReason;
                        if (isMobileViewport) {
                          return (
                            <button
                              type="button"
                              onClick={() => setShowReportReasonSheet(true)}
                              style={{
                                width: '100%',
                                padding: '0.65rem 0.75rem',
                                borderRadius: '8px',
                                background: 'var(--bg-tertiary)',
                                border: '1px solid var(--border-color)',
                                color: 'var(--text-primary)',
                                fontSize: '0.88rem',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.5rem',
                                textAlign: 'left',
                                cursor: 'pointer',
                                outline: 'none'
                              }}
                            >
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {currentLabel}
                              </span>
                              <ChevronDown size={16} style={{ flexShrink: 0, color: 'var(--text-secondary)' }} />
                            </button>
                          );
                        }
                        return (
                          <select
                            value={reportReason}
                            onChange={(e) => setReportReason(e.target.value)}
                            style={{
                              width: '100%',
                              padding: '0.65rem',
                              borderRadius: '8px',
                              background: 'var(--bg-tertiary)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                              fontSize: '0.88rem',
                              outline: 'none'
                            }}
                          >
                            {reportOptions.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        );
                      })()}
                    </div>

                    {reportFeedback && (
                      <div style={{
                        padding: '0.6rem 0.85rem',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        background: reportFeedback.includes('Error') ? 'rgba(239, 68, 68, 0.15)' : 'rgba(34, 197, 94, 0.15)',
                        color: reportFeedback.includes('Error') ? '#ef4444' : '#22c55e',
                        border: reportFeedback.includes('Error') ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid rgba(34, 197, 94, 0.3)'
                      }}>
                        {reportFeedback}
                      </div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.25rem' }}>
                      <button
                        type="button"
                        onClick={handleSendMediaReport}
                        disabled={isSubmittingReport}
                        style={{
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: '#ef4444',
                          border: 'none',
                          color: '#ffffff',
                          fontWeight: 700,
                          fontSize: '0.9rem',
                          cursor: isSubmittingReport ? 'wait' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '0.4rem',
                          opacity: isSubmittingReport ? 0.7 : 1
                        }}
                      >
                        <ShieldAlert size={16} />
                        <span>{isSubmittingReport ? (language === 'es' ? 'Enviando...' : 'Sending...') : (language === 'es' ? 'Enviar Reporte' : 'Submit Report')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => closeSubModal(true)}
                        style={{
                          padding: '0.6rem 1rem',
                          borderRadius: '8px',
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--text-secondary)',
                          fontSize: '0.85rem',
                          cursor: 'pointer'
                        }}
                      >
                        {language === 'es' ? 'Cancelar' : 'Cancel'}
                      </button>
                    </div>
                  </div>
                </div>,
                document.body
              )}

              {/* Mobile Swipe-Down Bottom Sheet: Report Reason */}
              {showReportMediaModal && showReportReasonSheet && createPortal(
                <div
                  onClick={() => {
                    setShowReportReasonSheet(false);
                    setReportReasonSheetDragY(0);
                  }}
                  style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 10020,
                    background: 'rgba(0, 0, 0, 0.55)',
                    backdropFilter: 'blur(3px)',
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'center'
                  }}
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    onTouchStart={(e) => {
                      reportReasonSheetStartYRef.current = e.touches[0].clientY;
                    }}
                    onTouchMove={(e) => {
                      if (reportReasonSheetStartYRef.current === null) return;
                      const dy = Math.max(0, e.touches[0].clientY - reportReasonSheetStartYRef.current);
                      if (dy > 0) setReportReasonSheetDragY(dy);
                    }}
                    onTouchEnd={() => {
                      if (reportReasonSheetDragY > 65) {
                        setShowReportReasonSheet(false);
                      }
                      reportReasonSheetStartYRef.current = null;
                      setReportReasonSheetDragY(0);
                    }}
                    style={{
                      width: '100%',
                      maxWidth: '480px',
                      background: isCurrentLightMode ? '#f8fafc' : '#111522',
                      borderTopLeftRadius: '18px',
                      borderTopRightRadius: '18px',
                      padding: '0.65rem 1rem calc(1rem + env(safe-area-inset-bottom, 0px))',
                      borderTop: '1px solid var(--border-color)',
                      boxShadow: '0 -12px 32px rgba(0, 0, 0, 0.45)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.45rem',
                      transform: reportReasonSheetDragY > 0 ? `translateY(${reportReasonSheetDragY}px)` : 'translateY(0)',
                      transition: reportReasonSheetDragY > 0 ? 'none' : 'transform 0.2s ease'
                    }}
                  >
                    <div
                      style={{
                        width: '40px',
                        height: '4px',
                        borderRadius: '999px',
                        background: 'var(--border-color)',
                        margin: '0 auto 0.35rem auto'
                      }}
                    />
                    <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.2rem', textAlign: 'center' }}>
                      {language === 'es' ? 'Motivo del reporte' : 'Report reason'}
                    </div>
                    {[
                      { value: 'Contenido para adultos / explícito', label: language === 'es' ? 'Contenido para adultos / explícito (NSFW)' : 'Adult / Explicit Content (NSFW)' },
                      { value: 'Portada inapropiada u ofensiva', label: language === 'es' ? 'Portada inapropiada u ofensiva' : 'Inappropriate or offensive cover' },
                      { value: 'Información o título erróneo', label: language === 'es' ? 'Información o título erróneo' : 'Wrong title or metadata' },
                      { value: 'Spam / Duplicado', label: language === 'es' ? 'Spam o duplicado' : 'Spam or duplicate' },
                      { value: 'Otro', label: language === 'es' ? 'Otro motivo' : 'Other reason' },
                    ].map((opt) => {
                      const active = reportReason === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setReportReason(opt.value);
                            setShowReportReasonSheet(false);
                            setReportReasonSheetDragY(0);
                          }}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            padding: '0.78rem 0.95rem',
                            borderRadius: '10px',
                            border: active ? '1px solid #ef4444' : '1px solid var(--border-color)',
                            background: active ? 'rgba(239, 68, 68, 0.14)' : 'transparent',
                            color: active ? '#ef4444' : 'var(--text-primary)',
                            fontWeight: active ? 700 : 600,
                            fontSize: '0.92rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            cursor: 'pointer'
                          }}
                        >
                          <span>{opt.label}</span>
                          {active && <Check size={16} />}
                        </button>
                      );
                    })}
                  </div>
                </div>,
                document.body
              )}

              {/* Floating Modal 5: Episode Options Dialog */}
              {episodeActionItem && createPortal(
                <div
                  className="confirm-modal-overlay"
                  style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 9999,
                    background: 'rgba(0, 0, 0, 0.65)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1rem'
                  }}
                  onClick={() => setEpisodeActionItem(null)}
                >
                  <div
                    className="glass-card"
                    style={{
                      width: '100%',
                      maxWidth: '380px',
                      background: 'var(--bg-secondary)',
                      borderRadius: '12px',
                      padding: '1.25rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '1rem',
                      boxShadow: '0 12px 30px rgba(0,0,0,0.4)',
                      border: '1px solid var(--border-color)'
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_')
                          ? (language === 'es' ? 'Opciones del número' : 'Issue options')
                          : (language === 'es' ? 'Opciones del episodio' : 'Episode options')}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setEpisodeActionItem(null)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                        {episodeActionItem.ep.name || episodeActionItem.ep.title || (episodeActionItem.ep.issue_number ? `#${episodeActionItem.ep.issue_number}` : (language === 'es' ? `Episodio ${episodeActionItem.ep.episode_number}` : `Episode ${episodeActionItem.ep.episode_number}`))}
                      </span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      <button
                        type="button"
                        onClick={async () => {
                          const item = episodeActionItem;
                          setEpisodeActionItem(null);
                          await handleToggleEpisode(item.listId, item.ep, 'mark_again');
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'var(--bg-tertiary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          fontWeight: 600,
                          fontSize: '0.9rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <RotateCcw size={16} style={{ flexShrink: 0, color: 'var(--accent-primary)' }} />
                        <span>
                          {selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_')
                            ? (language === 'es' ? 'Volver a marcar como leído' : 'Mark as read again')
                            : (language === 'es' ? 'Volver a marcar como visto' : 'Mark as seen again')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          const item = episodeActionItem;
                          setEpisodeActionItem(null);
                          const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_');
                          const cleanEpId = String(item.ep.id || item.ep.external_id || '').replace('cv_issue_', '').replace('cv_', '');
                          const progKey = isComic ? `cv_issue_${cleanEpId}` : `tvm-ep-${item.ep.id}`;
                          setGlobalProgress(prev => ({
                            ...prev,
                            [progKey]: false,
                            ...(isComic ? {
                              [cleanEpId]: false,
                              [`cv_issue_${cleanEpId}`]: false,
                              [String(item.ep.id)]: false,
                              ...(item.ep.external_id ? { [item.ep.external_id]: false } : {})
                            } : { [`tvm-ep-${item.ep.id}`]: false })
                          }));
                          if (isComic) {
                            const emptyState = { status: '', pages_read: 0, total_pages: item.ep.page_count || item.ep.total_pages || null };
                            setCachedSeries(`issue_state_cv_issue_${cleanEpId}`, emptyState);
                            setCachedSeries(`issue_state_${progKey}`, emptyState);
                            if (item.ep.external_id) setCachedSeries(`issue_state_${item.ep.external_id}`, emptyState);
                          }
                          await handleToggleEpisode(item.listId, item.ep, 'remove');
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'rgba(239, 68, 68, 0.08)',
                          border: '1px solid rgba(239, 68, 68, 0.25)',
                          color: '#ef4444',
                          fontWeight: 600,
                          fontSize: '0.9rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <Trash2 size={16} style={{ flexShrink: 0 }} />
                        <span>{language === 'es' ? 'Desmarcar' : 'Unmark'}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setEpisodeActionItem(null)}
                      style={{
                        padding: '0.55rem',
                        borderRadius: '6px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-secondary)',
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                        fontWeight: 500
                      }}
                    >
                      {language === 'es' ? 'Cancelar' : 'Cancel'}
                    </button>
                  </div>
                </div>,
                document.body
              )}

              {/* Floating Modal 6: Season Options Dialog */}
              {seasonActionItem && createPortal(
                <div
                  className="confirm-modal-overlay"
                  style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 9999,
                    background: 'rgba(0, 0, 0, 0.65)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1rem'
                  }}
                  onClick={() => setSeasonActionItem(null)}
                >
                  <div
                    className="glass-card"
                    style={{
                      width: '100%',
                      maxWidth: '380px',
                      background: 'var(--bg-secondary)',
                      borderRadius: '12px',
                      padding: '1.25rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '1rem',
                      boxShadow: '0 12px 30px rgba(0,0,0,0.4)',
                      border: '1px solid var(--border-color)'
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {language === 'es' ? `Temporada ${seasonActionItem.season_number}` : `Season ${seasonActionItem.season_number}`}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setSeasonActionItem(null)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      {language === 'es'
                        ? `Opciones para toda la temporada ${seasonActionItem.season_number} (${seasonActionItem.episode_count || 0} ${(seasonActionItem.episode_count || 0) === 1 ? 'episodio' : 'episodios'})`
                        : `Options for Season ${seasonActionItem.season_number} (${seasonActionItem.episode_count || 0} episodes)`
                      }
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      <button
                        type="button"
                        onClick={async () => {
                          const s = seasonActionItem;
                          setSeasonActionItem(null);
                          let effectiveListId = selectedItem.tracking_list_id;
                          if (!effectiveListId) {
                            const isComic = selectedItem.item_type === 'comic' || String(selectedItem.external_id || '').startsWith('cv_vol_');
                            const tracked = await ensureTracked(isComic ? 'reading' : 'watching');
                            if (!tracked) return;
                            effectiveListId = typeof tracked === 'number' ? tracked : tracked.tracking_list_id;
                          }

                          let seriesEps = seasonEpisodes[s.season_number];
                          if (!seriesEps || seriesEps.length === 0) {
                            const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
                            const cachedAll = getCachedSeries(cacheKeyAll);
                            if (cachedAll && Array.isArray(cachedAll)) {
                              seriesEps = cachedAll.filter((ep: any) => ep.season_number === s.season_number);
                            }
                          }

                          const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_');
                          if (seriesEps && seriesEps.length > 0) {
                            const newProg: Record<string, boolean> = {};
                            seriesEps.forEach((ep: any) => {
                              if (isComic) {
                                const cleanId = String(ep.id || ep.external_id || '').replace('cv_issue_', '').replace('cv_', '');
                                newProg[`cv_issue_${cleanId}`] = true;
                                newProg[cleanId] = true;
                                newProg[String(ep.id)] = true;
                                const readState = { status: 'read', is_completed: true, pages_read: ep.page_count || ep.total_pages || null, total_pages: ep.page_count || ep.total_pages || null };
                                setCachedSeries(`issue_state_cv_issue_${cleanId}`, readState);
                                setCachedSeries(`issue_state_cv_issue_${ep.id}`, readState);
                                if (ep.external_id) setCachedSeries(`issue_state_${ep.external_id}`, readState);
                              } else {
                                newProg[`tvm-ep-${ep.id}`] = true;
                              }
                            });
                            setGlobalProgress(prev => ({ ...prev, ...newProg }));
                          }

                          try {
                            await apiClient.post(`/lists/${effectiveListId}/bulk-toggle-season`, {
                              season_number: s.season_number,
                              episodes: seriesEps || null,
                              completed: true,
                              mark_again: true
                            });
                            const listRes = await apiClient.get(`/lists/${effectiveListId}`);
                            const updatedList = listRes.data.items || [];
                            setEpisodes(updatedList);
                            await checkCompletionStatus(effectiveListId, updatedList);
                            syncUpcomingCacheForWork(selectedItem, updatedList);
                            window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: selectedItem } }));
                            window.dispatchEvent(new CustomEvent('progress-updated', { detail: { item: selectedItem } }));
                            window.dispatchEvent(new CustomEvent('activity-created', { detail: { item: selectedItem } }));
                            onUpdate && onUpdate();
                          } catch (err) {
                            console.error("Mark season again failed", err);
                          }
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'var(--bg-tertiary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          fontWeight: 600,
                          fontSize: '0.9rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <RotateCcw size={16} style={{ flexShrink: 0, color: 'var(--accent-primary)' }} />
                        <span>{language === 'es' ? 'Volver a marcar toda la temporada' : 'Mark entire season as watched again'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          const s = seasonActionItem;
                          setSeasonActionItem(null);
                          const effectiveListId = selectedItem.tracking_list_id;

                          const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_');
                          let seriesEps = seasonEpisodes[s.season_number];
                          if (!seriesEps || seriesEps.length === 0) {
                            const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
                            const cachedAll = getCachedSeries(cacheKeyAll);
                            if (cachedAll && Array.isArray(cachedAll)) {
                              seriesEps = cachedAll.filter((ep: any) => ep.season_number === s.season_number);
                            }
                          }

                          if (seriesEps && seriesEps.length > 0) {
                            const newProg: Record<string, boolean> = {};
                            seriesEps.forEach((ep: any) => {
                              if (isComic) {
                                const cleanId = String(ep.id || ep.external_id || '').replace('cv_issue_', '').replace('cv_', '');
                                newProg[`cv_issue_${cleanId}`] = false;
                                newProg[cleanId] = false;
                                newProg[String(ep.id)] = false;
                                if (ep.external_id) newProg[ep.external_id] = false;
                                const emptyState = { status: '', pages_read: 0, total_pages: ep.page_count || ep.total_pages || null };
                                setCachedSeries(`issue_state_cv_issue_${cleanId}`, emptyState);
                                setCachedSeries(`issue_state_cv_issue_${ep.id}`, emptyState);
                                if (ep.external_id) setCachedSeries(`issue_state_${ep.external_id}`, emptyState);
                              } else {
                                newProg[`tvm-ep-${ep.id}`] = false;
                              }
                            });
                            setGlobalProgress(prev => ({ ...prev, ...newProg }));
                          }

                          try {
                            if (effectiveListId) {
                              await apiClient.post(`/lists/${effectiveListId}/bulk-toggle-season`, {
                                season_number: s.season_number,
                                episodes: seriesEps || null,
                                completed: false
                              });
                              const listRes = await apiClient.get(`/lists/${effectiveListId}`);
                              const updatedList = listRes.data.items || [];
                              setEpisodes(updatedList);
                              await checkCompletionStatus(effectiveListId, updatedList);
                              syncUpcomingCacheForWork(selectedItem, updatedList);
                              window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: selectedItem } }));
                              window.dispatchEvent(new CustomEvent('progress-updated', { detail: { item: selectedItem } }));
                              window.dispatchEvent(new CustomEvent('activity-created', { detail: { item: selectedItem } }));
                              onUpdate && onUpdate();
                            } else {
                              if ((!seriesEps || seriesEps.length === 0) && !isComic && selectedItem?.external_id) {
                                const epRes = await apiClient.get(`/search/series/${selectedItem.external_id}/episodes`);
                                const allList = Array.isArray(epRes.data) ? epRes.data : [];
                                seriesEps = allList.filter((ep: any) => ep.season_number === s.season_number);
                              }
                              const extIds: string[] = [];
                              (seriesEps || []).forEach((ep: any) => {
                                if (isComic) {
                                  extIds.push(ep.external_id || `cv_issue_${ep.id}`);
                                } else if (ep.id != null) {
                                  extIds.push(`tvm-ep-${ep.id}`);
                                }
                              });
                              if (!isComic && selectedItem?.external_id) {
                                extIds.push(`tvm-season-${selectedItem.external_id}-${s.season_number}`);
                              }
                              if (extIds.length > 0) {
                                await apiClient.post('/lists/progress/bulk-set-episodes', {
                                  external_ids: extIds,
                                  completed: false,
                                  item_type: selectedItem.item_type || 'series',
                                  title: selectedItem.title,
                                });
                              }
                              window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: selectedItem } }));
                              window.dispatchEvent(new CustomEvent('progress-updated', { detail: { externalIds: extIds, completed: false } }));
                              onUpdate && onUpdate();
                            }
                          } catch (err) {
                            console.error("Remove season failed", err);
                          }
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'rgba(239, 68, 68, 0.08)',
                          border: '1px solid rgba(239, 68, 68, 0.25)',
                          color: '#ef4444',
                          fontWeight: 600,
                          fontSize: '0.9rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <Trash2 size={16} style={{ flexShrink: 0 }} />
                        <span>{language === 'es' ? 'Desmarcar' : 'Unmark'}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSeasonActionItem(null)}
                      style={{
                        padding: '0.55rem',
                        borderRadius: '6px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-secondary)',
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                        fontWeight: 500
                      }}
                    >
                      {language === 'es' ? 'Cancelar' : 'Cancel'}
                    </button>
                  </div>
                </div>,
                document.body
              )}

              {/* Floating Modal 6: Prompt to mark previous missing episodes */}
              {pendingPreviousPrompt && createPortal(
                <div
                  className="confirm-modal-overlay"
                  style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 9999,
                    background: 'rgba(0, 0, 0, 0.65)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1rem'
                  }}
                  onClick={() => setPendingPreviousPrompt(null)}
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
                      border: '1px solid var(--border-color)'
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_')
                          ? (language === 'es' ? '¿Marcar números anteriores?' : 'Mark previous issues?')
                          : (language === 'es' ? '¿Marcar episodios anteriores?' : 'Mark previous episodes?')
                        }
                      </h3>
                      <button
                        type="button"
                        onClick={() => setPendingPreviousPrompt(null)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      {pendingPreviousPrompt.type === 'episode' ? (
                        (selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_')) ? (
                          language === 'es'
                            ? `Tienes ${pendingPreviousPrompt.missingEpisodes.length} número${pendingPreviousPrompt.missingEpisodes.length > 1 ? 's anteriores sin marcar' : ' anterior sin marcar'}. ¿Deseas marcar también los faltantes o solo este número?`
                            : `You have ${pendingPreviousPrompt.missingEpisodes.length} missing previous issue${pendingPreviousPrompt.missingEpisodes.length > 1 ? 's' : ''}. Do you want to mark all previous missing issues as read too?`
                        ) : (
                          language === 'es'
                            ? `Tienes ${pendingPreviousPrompt.missingEpisodes.length} episodio${pendingPreviousPrompt.missingEpisodes.length > 1 ? 's anteriores sin marcar' : ' anterior sin marcar'}. ¿Deseas marcar también los faltantes o solo este episodio?`
                            : `You have ${pendingPreviousPrompt.missingEpisodes.length} missing previous episode${pendingPreviousPrompt.missingEpisodes.length > 1 ? 's' : ''}. Do you want to mark all previous missing episodes as watched too?`
                        )
                      ) : (
                        language === 'es'
                          ? `Tienes ${pendingPreviousPrompt.missingEpisodes.length} episodio${pendingPreviousPrompt.missingEpisodes.length > 1 ? 's de temporadas anteriores sin marcar' : ' de temporadas anteriores sin marcar'}. ¿Deseas marcar también los faltantes o solo esta temporada?`
                          : `You have ${pendingPreviousPrompt.missingEpisodes.length} missing episode${pendingPreviousPrompt.missingEpisodes.length > 1 ? 's' : ''} from previous seasons. Do you want to mark all previous missing episodes too?`
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      {/* Option 1: Mark all previous missing + this episode/season */}
                      <button
                        type="button"
                        onClick={async () => {
                          const prompt = pendingPreviousPrompt;
                          setPendingPreviousPrompt(null);
                          if (prompt.type === 'episode') {
                            const toMark = [...prompt.missingEpisodes, prompt.targetEp];
                            await handleExecuteBulkToggle(toMark);
                          } else if (prompt.type === 'season') {
                            const s = prompt.targetSeason;
                            let seriesEps = seasonEpisodes[s.season_number];
                            if (!seriesEps || seriesEps.length === 0) {
                              const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
                              const cachedAll = getCachedSeries(cacheKeyAll);
                              if (cachedAll && Array.isArray(cachedAll)) {
                                seriesEps = cachedAll.filter((ep: any) => ep.season_number === s.season_number);
                              }
                            }
                            const toMark = [...prompt.missingEpisodes, ...(seriesEps || [])];
                            await handleExecuteBulkToggle(toMark);
                          }
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: `var(--color-${selectedItem.item_type || 'movie'})`,
                          border: 'none',
                          color: `var(--color-text-${selectedItem.item_type || 'movie'})`,
                          fontWeight: 700,
                          fontSize: '0.9rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <Check size={16} strokeWidth={3} style={{ flexShrink: 0 }} />
                        <span>
                          {language === 'es'
                            ? `Marcar este y todos los anteriores faltantes (${pendingPreviousPrompt.missingEpisodes.length})`
                            : `Mark this and all missing previous (${pendingPreviousPrompt.missingEpisodes.length})`
                          }
                        </span>
                      </button>

                      {/* Option 2: Mark only this episode or season */}
                      <button
                        type="button"
                        onClick={async () => {
                          const prompt = pendingPreviousPrompt;
                          setPendingPreviousPrompt(null);
                          if (prompt.type === 'episode') {
                            const isComic = selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_') || String(selectedItem?.external_id || '').startsWith('metron_series_') || String(selectedItem?.external_id || '').startsWith('metron_issue_');
                            const rawEp = String(prompt.targetEp.id || prompt.targetEp.external_id || '');
                            const cleanEpId = rawEp.replace('metron_issue_', '').replace('cv_issue_', '').replace('cv_', '');
                            const progKey = isComic ? (rawEp.startsWith('metron_issue_') || rawEp.startsWith('cv_issue_') ? rawEp : `cv_issue_${cleanEpId}`) : `tvm-ep-${prompt.targetEp.id}`;
                            setGlobalProgress(prev => ({ ...prev, [progKey]: true, ...(isComic ? { [cleanEpId]: true, [`metron_issue_${cleanEpId}`]: true, [`cv_issue_${cleanEpId}`]: true } : {}) }));
                            await handleToggleEpisode(selectedItem.tracking_list_id, prompt.targetEp);
                          } else if (prompt.type === 'season') {
                            const s = prompt.targetSeason;
                            let effectiveListId = selectedItem.tracking_list_id;
                            if (!effectiveListId) {
                              const isComic = selectedItem.item_type === 'comic' || String(selectedItem.external_id || '').startsWith('cv_vol_');
                              const tracked = await ensureTracked(isComic ? 'reading' : 'watching');
                              if (!tracked) return;
                              effectiveListId = typeof tracked === 'number' ? tracked : tracked.tracking_list_id;
                            }
                            let seriesEps = seasonEpisodes[s.season_number];
                            if (!seriesEps || seriesEps.length === 0) {
                              const cacheKeyAll = `${selectedItem.external_id}_all_episodes`;
                              const cachedAll = getCachedSeries(cacheKeyAll);
                              if (cachedAll && Array.isArray(cachedAll)) {
                                seriesEps = cachedAll.filter((ep: any) => ep.season_number === s.season_number);
                              }
                            }
                            if (seriesEps && seriesEps.length > 0) {
                              const newProg: Record<string, boolean> = {};
                              seriesEps.forEach((ep: any) => {
                                newProg[`tvm-ep-${ep.id}`] = true;
                              });
                              setGlobalProgress(prev => ({ ...prev, ...newProg }));
                            }
                            try {
                              await apiClient.post(`/lists/${effectiveListId}/bulk-toggle-season`, {
                                season_number: s.season_number,
                                episodes: seriesEps || null,
                                completed: true
                              });
                              const listRes = await apiClient.get(`/lists/${effectiveListId}`);
                              const updatedList = listRes.data.items || [];
                              setEpisodes(updatedList);
                              await checkCompletionStatus(effectiveListId, updatedList);
                              syncUpcomingCacheForWork(selectedItem, updatedList);
                              window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: selectedItem } }));
                              window.dispatchEvent(new CustomEvent('progress-updated', { detail: { item: selectedItem } }));
                              window.dispatchEvent(new CustomEvent('activity-created', { detail: { item: selectedItem } }));
                              onUpdate && onUpdate();
                            } catch (err) {
                              console.error("Bulk toggle failed", err);
                            }
                          }
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.65rem',
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          background: 'var(--bg-tertiary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          fontWeight: 600,
                          fontSize: '0.9rem',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <Check size={16} style={{ flexShrink: 0, color: 'var(--accent-primary)' }} />
                        <span>
                          {pendingPreviousPrompt.type === 'season'
                            ? (language === 'es' ? 'Marcar únicamente esta temporada' : 'Mark only this season')
                            : (selectedItem?.item_type === 'comic' || String(selectedItem?.external_id || '').startsWith('cv_vol_')
                                ? (language === 'es' ? 'Marcar únicamente este número' : 'Mark only this issue')
                                : (language === 'es' ? 'Marcar únicamente este episodio' : 'Mark only this episode')
                              )
                          }
                        </span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setPendingPreviousPrompt(null)}
                      style={{
                        padding: '0.55rem',
                        borderRadius: '6px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-secondary)',
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                        fontWeight: 500
                      }}
                    >
                      {language === 'es' ? 'Cancelar' : 'Cancel'}
                    </button>
                  </div>
                </div>,
                document.body
              )}

              {/* Floating Modal 7: Comic Issue Options / Decision Dialog */}
              {comicIssuePrompt && createPortal(
                <div
                  className="confirm-modal-overlay"
                  style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 9999,
                    background: 'rgba(0, 0, 0, 0.65)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1rem'
                  }}
                  onClick={() => setComicIssuePrompt(null)}
                >
                  <div
                    className="glass-card"
                    style={{
                      width: '100%',
                      maxWidth: '400px',
                      background: 'var(--bg-secondary)',
                      borderRadius: '12px',
                      padding: '1.25rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '1rem',
                      boxShadow: '0 12px 30px rgba(0,0,0,0.4)',
                      border: '1px solid var(--border-color)'
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {comicIssuePrompt.type === 'unmark_reading'
                          ? (language === 'es' ? '¿Desmarcar como Leyendo?' : 'Unmark from Reading?')
                          : comicIssuePrompt.type === 'unmark_dropped'
                          ? (language === 'es' ? '¿Desmarcar como Abandonado?' : 'Unmark from Dropped?')
                          : comicIssuePrompt.type === 'read_options'
                          ? (language === 'es' ? 'Opciones del número' : 'Issue options')
                          : (language === 'es' ? 'Cambio de estado' : 'Status Change')
                        }
                      </h3>
                      <button
                        type="button"
                        onClick={() => setComicIssuePrompt(null)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      {comicIssuePrompt.type === 'unmark_reading' && (
                        <span>{language === 'es' ? 'El número dejará de estar marcado en progreso.' : 'This issue will no longer be marked as in progress.'}</span>
                      )}
                      {comicIssuePrompt.type === 'unmark_dropped' && (
                        <span>{language === 'es' ? 'El número dejará de estar marcado como abandonado.' : 'This issue will no longer be marked as dropped.'}</span>
                      )}
                      {comicIssuePrompt.type === 'read_options' && (
                        <span>{language === 'es' ? 'Este número ya está marcado como leído. ¿Qué deseas hacer?' : 'This issue is already marked as read. What would you like to do?'}</span>
                      )}
                      {comicIssuePrompt.type === 'read_to_reading' && (
                        <span>{language === 'es' ? 'Este número ya fue completado. ¿Cómo deseas guardar este nuevo estado a Leyendo?' : 'This issue was already completed. How would you like to save this new status to Reading?'}</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      {(comicIssuePrompt.type === 'unmark_reading' || comicIssuePrompt.type === 'unmark_dropped') && (
                        <button
                          type="button"
                          onClick={handleUnmarkComicIssue}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.65rem',
                            padding: '0.75rem 1rem',
                            borderRadius: '8px',
                            background: 'rgba(239, 68, 68, 0.08)',
                            border: '1px solid rgba(239, 68, 68, 0.25)',
                            color: '#ef4444',
                            fontWeight: 600,
                            fontSize: '0.9rem',
                            cursor: 'pointer',
                            textAlign: 'left'
                          }}
                        >
                          <Trash2 size={16} style={{ flexShrink: 0 }} />
                          <span>{language === 'es' ? 'Desmarcar' : 'Unmark'}</span>
                        </button>
                      )}

                      {comicIssuePrompt.type === 'read_options' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setComicIssuePrompt(null);
                              handleToggleComicIssueStatus('read', true);
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'var(--bg-tertiary)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                              fontSize: '0.9rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            <RotateCcw size={16} style={{ flexShrink: 0, color: 'var(--color-comic)' }} />
                            <span>{language === 'es' ? 'Volver a marcar como leído (releída)' : 'Mark as read again'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleUnmarkComicIssue}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'rgba(239, 68, 68, 0.08)',
                              border: '1px solid rgba(239, 68, 68, 0.25)',
                              color: '#ef4444',
                              fontWeight: 600,
                              fontSize: '0.9rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            <Trash2 size={16} style={{ flexShrink: 0 }} />
                            <span>{language === 'es' ? 'Desmarcar número' : 'Unmark issue'}</span>
                          </button>
                        </>
                      )}

                      {comicIssuePrompt.type === 'read_to_reading' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleComicIssueReadToReading(true)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'var(--bg-tertiary)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                              fontSize: '0.88rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            <RotateCcw size={16} style={{ flexShrink: 0, color: 'var(--color-comic)' }} />
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                              <span>{language === 'es' ? 'Comenzar nueva leída' : 'Start new reading'}</span>
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>
                                {language === 'es' ? 'Conserva la lectura anterior y pasa a Leyendo' : 'Preserve past read date and set status to Reading'}
                              </span>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleComicIssueReadToReading(false)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'rgba(239, 68, 68, 0.08)',
                              border: '1px solid rgba(239, 68, 68, 0.25)',
                              color: '#ef4444',
                              fontWeight: 600,
                              fontSize: '0.88rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            <Trash2 size={16} style={{ flexShrink: 0 }} />
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                              <span>{language === 'es' ? 'Reemplazar / Editar última leída' : 'Replace / Edit latest read'}</span>
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>
                                {language === 'es' ? 'Borra la finalización anterior y pasa a Leyendo' : 'Delete previous completion and set status to Reading'}
                              </span>
                            </div>
                          </button>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setComicIssuePrompt(null)}
                      style={{
                        padding: '0.55rem',
                        borderRadius: '6px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-secondary)',
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                        fontWeight: 500
                      }}
                    >
                      {language === 'es' ? 'Cancelar' : 'Cancel'}
                    </button>
                  </div>
                </div>,
                document.body
              )}

              {/* Floating Modal 8: Series / Anime Episode Options / Decision Dialog */}
              {seriesEpisodePrompt && createPortal(
                <div
                  className="confirm-modal-overlay"
                  style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 9999,
                    background: 'rgba(0, 0, 0, 0.65)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1rem'
                  }}
                  onClick={() => setSeriesEpisodePrompt(null)}
                >
                  <div
                    className="glass-card"
                    style={{
                      width: '100%',
                      maxWidth: '400px',
                      background: 'var(--bg-secondary)',
                      borderRadius: '12px',
                      padding: '1.25rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '1rem',
                      boxShadow: '0 12px 30px rgba(0,0,0,0.4)',
                      border: '1px solid var(--border-color)'
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {seriesEpisodePrompt.type === 'unmark_watching'
                          ? (language === 'es' ? '¿Desmarcar como Viendo?' : 'Unmark from Watching?')
                          : seriesEpisodePrompt.type === 'unmark_dropped'
                          ? (language === 'es' ? '¿Desmarcar como Abandonado?' : 'Unmark from Dropped?')
                          : seriesEpisodePrompt.type === 'watched_options'
                          ? (language === 'es' ? 'Opciones del episodio' : 'Episode options')
                          : (language === 'es' ? 'Cambio de estado' : 'Status Change')
                        }
                      </h3>
                      <button
                        type="button"
                        onClick={() => setSeriesEpisodePrompt(null)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      {seriesEpisodePrompt.type === 'unmark_watching' && (
                        <span>{language === 'es' ? 'El episodio dejará de estar marcado en progreso.' : 'This episode will no longer be marked as in progress.'}</span>
                      )}
                      {seriesEpisodePrompt.type === 'unmark_dropped' && (
                        <span>{language === 'es' ? 'El episodio dejará de estar marcado como abandonado.' : 'This episode will no longer be marked as dropped.'}</span>
                      )}
                      {seriesEpisodePrompt.type === 'watched_options' && (
                        <span>{language === 'es' ? 'Este episodio ya está marcado como visto. ¿Qué deseas hacer?' : 'This episode is already marked as watched. What would you like to do?'}</span>
                      )}
                      {seriesEpisodePrompt.type === 'watched_to_watching' && (
                        <span>{language === 'es' ? 'Este episodio ya fue visto. ¿Cómo deseas guardar este nuevo estado a Viendo?' : 'This episode was already watched. How would you like to save this new status to Watching?'}</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      {(seriesEpisodePrompt.type === 'unmark_watching' || seriesEpisodePrompt.type === 'unmark_dropped') && (
                        <button
                          type="button"
                          onClick={handleUnmarkSeriesEpisode}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.65rem',
                            padding: '0.75rem 1rem',
                            borderRadius: '8px',
                            background: 'rgba(239, 68, 68, 0.08)',
                            border: '1px solid rgba(239, 68, 68, 0.25)',
                            color: '#ef4444',
                            fontWeight: 600,
                            fontSize: '0.9rem',
                            cursor: 'pointer',
                            textAlign: 'left'
                          }}
                        >
                          <Trash2 size={16} style={{ flexShrink: 0 }} />
                          <span>{language === 'es' ? 'Desmarcar' : 'Unmark'}</span>
                        </button>
                      )}

                      {seriesEpisodePrompt.type === 'watched_options' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setSeriesEpisodePrompt(null);
                              handleToggleSeriesEpisodeStatus('completed', true);
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'var(--bg-tertiary)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                              fontSize: '0.9rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            <RotateCcw size={16} style={{ flexShrink: 0, color: modalTheme.accent }} />
                            <span>{language === 'es' ? 'Volver a marcar como visto (revisión)' : 'Mark as watched again'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleUnmarkSeriesEpisode}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'rgba(239, 68, 68, 0.08)',
                              border: '1px solid rgba(239, 68, 68, 0.25)',
                              color: '#ef4444',
                              fontWeight: 600,
                              fontSize: '0.9rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            <Trash2 size={16} style={{ flexShrink: 0 }} />
                            <span>{language === 'es' ? 'Desmarcar episodio' : 'Unmark episode'}</span>
                          </button>
                        </>
                      )}

                      {seriesEpisodePrompt.type === 'watched_to_watching' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSeriesEpisodeWatchedToWatching(true)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'var(--bg-tertiary)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                              fontSize: '0.88rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            <RotateCcw size={16} style={{ flexShrink: 0, color: modalTheme.accent }} />
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                              <span>{language === 'es' ? 'Comenzar nueva visualización' : 'Start new watching'}</span>
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>
                                {language === 'es' ? 'Conserva la vista anterior y pasa a Viendo' : 'Preserve past watched date and set status to Watching'}
                              </span>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSeriesEpisodeWatchedToWatching(false)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              background: 'rgba(239, 68, 68, 0.08)',
                              border: '1px solid rgba(239, 68, 68, 0.25)',
                              color: '#ef4444',
                              fontWeight: 600,
                              fontSize: '0.88rem',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            <Trash2 size={16} style={{ flexShrink: 0 }} />
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                              <span>{language === 'es' ? 'Reemplazar / Editar última vista' : 'Replace / Edit latest watch'}</span>
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>
                                {language === 'es' ? 'Borra la finalización anterior y pasa a Viendo' : 'Delete previous completion and set status to Watching'}
                              </span>
                            </div>
                          </button>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setSeriesEpisodePrompt(null)}
                      style={{
                        padding: '0.55rem',
                        borderRadius: '6px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-secondary)',
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                        fontWeight: 500
                      }}
                    >
                      {language === 'es' ? 'Cancelar' : 'Cancel'}
                    </button>
                  </div>
                </div>,
                document.body
              )}

              <KlipyPicker
                isOpen={klipyPickerTarget !== null}
                onClose={() => setKlipyPickerTarget(null)}
                onSelectMedia={(media) => {
                  if (klipyPickerTarget === 'comment') {
                    setNewCommentMedia(media);
                  } else if (klipyPickerTarget === 'edit_comment') {
                    setEditingCommentMedia(media);
                  } else if (klipyPickerTarget === 'reply') {
                    setReplyMedia(media);
                  } else if (klipyPickerTarget === 'edit_reply') {
                    setEditingReplyMedia(media);
                  }
                  setKlipyPickerTarget(null);
                }}
              />

              <ConfirmModal
                isOpen={showCommentsSpoilerModal}
                title={language === 'es' ? 'Advertencia de spoilers' : 'Spoiler Warning'}
                message={
                  language === 'es'
                    ? 'Todavía no has consumido esta obra y los comentarios pueden contener spoilers. ¿Deseas ver los comentarios de todas formas?'
                    : 'You haven\'t completed this item yet and comments may contain spoilers. Do you want to view the comments anyway?'
                }
                type="warning"
                confirmText={language === 'es' ? 'Sí, ver comentarios' : 'Yes, show comments'}
                cancelText={language === 'es' ? 'No, permanecer aquí' : 'No, stay here'}
                onConfirm={() => {
                  setShowCommentsSpoilerModal(false);
                  const hasPushedWarning = Boolean(window.history.state?.commentsSpoilerWarning) || new URLSearchParams(window.location.search).get('warning') === 'spoilers';
                  if (hasPushedWarning) {
                    // Pop the extra history entry pushed for the spoiler warning, then switch to comments in-place
                    pendingConfirmCommentsAfterPopRef.current = true;
                    window.history.back();
                  } else {
                    setActiveBottomTab('comments');
                    updateModalUrlParams('comments', false, false);
                  }
                }}
                onClose={() => {
                  setShowCommentsSpoilerModal(false);
                  // If closed via UI button and spoiler warning pushed a history entry, navigate back to remove it
                  const hasPushedWarning = Boolean(window.history.state?.commentsSpoilerWarning) || new URLSearchParams(window.location.search).get('warning') === 'spoilers';
                  if (hasPushedWarning) {
                    window.history.back();
                  } else {
                    updateModalUrlParams('reviews', false, false);
                  }
                }}
              />

              <ConfirmModal
                isOpen={deleteCommentId !== null}
                title={language === 'es' ? 'Eliminar comentario' : 'Delete comment'}
                message={
                  language === 'es'
                    ? '¿Estás seguro de que deseas eliminar este comentario? Esta acción no se puede deshacer.'
                    : 'Are you sure you want to delete this comment? This action cannot be undone.'
                }
                type="danger"
                confirmText={language === 'es' ? 'Eliminar' : 'Delete'}
                cancelText={language === 'es' ? 'Cancelar' : 'Cancel'}
                onConfirm={() => {
                  if (deleteCommentId) {
                    handleDeleteReviewItem(deleteCommentId);
                  }
                }}
                onClose={() => closeDeleteReviewConfirm(true)}
              />

              <MobileProgressPickerModal
                isOpen={showProgressPickerModal}
                onClose={() => closeSubModal(true)}
                mode={progressPickerTarget === 'time' ? 'time' : 'pages'}
                unitLabel={!isEpisode && selectedItem?.item_type === 'manga' ? (language === 'es' ? 'caps' : 'chs') : undefined}
                value={
                  progressPickerTarget === 'time'
                    ? (typeof pagesReadVal === 'number' ? pagesReadVal : 0)
                    : progressPickerTarget === 'total_pages'
                      ? (() => {
                          const rawTotal = typeof totalPagesVal === 'number' && totalPagesVal > 0 ? totalPagesVal : 0;
                          if (!isEpisode && selectedItem?.item_type === 'manga') {
                            const apiChaps = Number(selectedItem?.chapters) || Number((mangaRelations as any)?.chapters) || 0;
                            return apiChaps > 0 ? apiChaps : (rawTotal >= 10000 ? (rawTotal % 10000) : rawTotal);
                          }
                          return rawTotal;
                        })()
                      : (() => {
                          const rawRead = typeof pagesReadVal === 'number' ? pagesReadVal : 0;
                          return (!isEpisode && selectedItem?.item_type === 'manga' && rawRead >= 10000) ? (rawRead % 10000) : rawRead;
                        })()
                }
                maxValue={
                  progressPickerTarget === 'time'
                    ? (selectedItem?.total_pages || selectedItem?.runtime || selectedItem?.page_count || (isEpisode && !isComicIssue ? 45 : 0))
                    : progressPickerTarget === 'total_pages'
                      ? (!isEpisode && selectedItem?.item_type === 'manga'
                          ? (Number(selectedItem?.chapters) || Number((mangaRelations as any)?.chapters) || 0)
                          : 0)
                      : (() => {
                          const rawMax = (typeof totalPagesVal === 'number' && totalPagesVal > 0) ? totalPagesVal : (selectedItem?.total_pages || selectedItem?.page_count || 0);
                          if (!isEpisode && selectedItem?.item_type === 'manga') {
                            const apiChaps = Number(selectedItem?.chapters) || Number((mangaRelations as any)?.chapters) || 0;
                            return apiChaps > 0 ? apiChaps : (rawMax >= 10000 ? (rawMax % 10000) : rawMax);
                          }
                          return rawMax;
                        })()
                }
                title={
                  progressPickerTarget === 'time'
                    ? ((selectedItem?.item_type === 'movie' || isEpisode)
                        ? (language === 'es' ? 'Tiempo visto' : 'Time watched')
                        : (language === 'es' ? 'Horas jugadas' : 'Hours played'))
                    : progressPickerTarget === 'total_pages'
                      ? (!isEpisode && selectedItem?.item_type === 'manga'
                          ? (language === 'es' ? 'Capítulos totales' : 'Total chapters')
                          : (language === 'es' ? 'Páginas totales' : 'Total pages'))
                      : (!isEpisode && selectedItem?.item_type === 'manga'
                          ? (language === 'es' ? 'Capítulos leídos' : 'Chapters read')
                          : (language === 'es' ? 'Páginas leídas' : 'Pages read'))
                }
                onChange={(val) => {
                  if (progressPickerTarget === 'time') {
                    updateDuration(val);
                  } else if (progressPickerTarget === 'total_pages') {
                    handleSaveTotalPages(val);
                  } else {
                    handleUpdatePages(val);
                  }
                }}
              />
              <ReportModal
                isOpen={reportReviewTarget !== null}
                onClose={() => setReportReviewTarget(null)}
                onSubmit={handleSubmitReviewReport}
                includeSpoilerOption={Boolean(reportReviewTarget?.isReview)}
                targetLabel={
                  reportReviewTarget?.isReview
                    ? (language === 'es' ? 'reseña' : 'review')
                    : (language === 'es' ? 'comentario' : 'comment')
                }
              />
              {zoomedImage && (
                <div
                  role="dialog"
                  aria-label={language === 'es' ? 'Vista ampliada de la imagen' : 'Enlarged image view'}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeZoomedImage();
                  }}
                  style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 10060,
                    background: 'rgba(0, 0, 0, 0.88)',
                    backdropFilter: 'blur(6px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1.25rem',
                    cursor: 'zoom-out',
                  }}
                >
                  <button
                    type="button"
                    aria-label={language === 'es' ? 'Cerrar' : 'Close'}
                    onClick={(e) => {
                      e.stopPropagation();
                      closeZoomedImage();
                    }}
                    style={{
                      position: 'fixed',
                      top: 'calc(1rem + env(safe-area-inset-top, 0px))',
                      right: '1rem',
                      background: 'transparent',
                      border: 'none',
                      color: '#ffffff',
                      cursor: 'pointer',
                      padding: '0.4rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={28} />
                  </button>
                  <img
                    src={zoomedImage}
                    alt={selectedItem?.title || ''}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      maxWidth: '92vw',
                      maxHeight: '88vh',
                      objectFit: 'contain',
                      borderRadius: '12px',
                      boxShadow: '0 20px 50px rgba(0, 0, 0, 0.65)',
                      cursor: 'default',
                    }}
                  />
                </div>
              )}
    </div>,
    document.body
  );
};
