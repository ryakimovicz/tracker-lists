import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation, useSearchParams, useParams, Link } from 'react-router-dom';
import { useTranslation } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { GuideMediaTypeBar } from '../components/GuideMediaTypeBar';
import { useEffectiveSearchParams } from '../hooks/useEffectiveSearchParams';
import { useAuth } from '../context/AuthContext';
import { getProfileTheme } from '../utils/profileThemes';

import { apiClient, updateLibraryStatusSafe } from '../api/client';

function formatExactCount(value: number, lang: string): string {
  const n = Number.isFinite(value) ? value : 0;
  return n.toLocaleString(lang === 'es' ? 'es-ES' : 'en-US');
}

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
import { getCachedSeries, setCachedSeries, getCachedSeriesMetadata, setCachedSeriesMetadata, isItemMarkedCaughtUp } from '../utils/seriesCache';
import { updateCachedShelfItem, getCachedShelfItems } from '../utils/shelfCache';
import { ItemDetailsModal, StarRatingDisplay } from '../components/ItemDetailsModal';
import { MediaPoster } from '../components/MediaPoster';
import { AvatarSelectorModal } from '../components/AvatarSelectorModal';
import { BannerSelectorModal } from '../components/BannerSelectorModal';
import { BackgroundSelectorModal } from '../components/BackgroundSelectorModal';
import { ProModal } from '../components/ProModal';
import { ReplaceFavoriteModal } from '../components/ReplaceFavoriteModal';
import { AdBanner } from '../components/AdBanner';
import { ConfirmModal } from '../components/ConfirmModal';
import { ShareCardModal, type ProfileShareCardTab } from '../components/ShareCardModal';
import { PathdLoader } from '../components/PathdLoader';
import { getOrderedCategories, getCategoryIcon, getCategoryColor, getCategorySingularLabel } from '../utils/categoryOrder';
import { getMaxFavoritesForCategory, hasPremiumBadge, getVisibleBannerUrl, getVisibleBackgroundUrl } from '../utils/planPermissions';
import { resolveResponsivePosition, getAvatarImageStyle } from '../utils/artworkPosition';
import { useContinuousScroll } from '../hooks/useContinuousScroll';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { SwipeViewPager } from '../components/SwipeViewPager';
import { AnimeVeinIcon } from '../components/AnimeVeinIcon';
import { ProfileStatsTab } from '../components/ProfileStatsTab';


import {
  BarChart3,
  Check,
  Flag,
  BookOpen,
  Calendar,
  Grid,
  Heart,
  History,
  Trash2,
  AlertCircle,
  CheckCircle,
  Eye,
  Edit,
  Settings,
  Share2,
  Star,
  UserPlus,
  UserCheck,
  Users,
  X,
  Pencil,
  Image as ImageIcon,
  Monitor,
  Crown,
  AlertTriangle,
  Lock,
  Music,
  ExternalLink,
  HelpCircle,
  Clock,
  Trophy,
  LayoutGrid,
  List,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  Plus,
  Film,
  Tv,
  Gamepad2,
  Book,
  Compass,
  MessageSquare,
  MessageCircle,
  Sparkles,
  ArrowDownToLine,
  Disc,
  Mic,
  Headphones,
  Infinity as InfinityIcon,
  CalendarDays,
  MoreVertical,
} from 'lucide-react';

import { MusicServiceGuideModal } from '../components/MusicServiceGuideModal';
import { MusicDetailsModal } from '../components/MusicDetailsModal';
import { batchPrefetchMusicItems, prefetchMusicDetails } from '../utils/musicPrefetch';





interface LibraryItem {
  id: number;
  item_type: 'game' | 'movie' | 'series' | 'anime' | 'book' | 'comic' | 'manga' | 'episode' | 'season' | string;
  external_id: string;
  title: string;
  image_url: string | null;
  imdb_id?: string;
  status: string;
  is_favorite: boolean;
  favorited_at?: string;
  favorite_order?: number;
  is_hundred_percent?: boolean;
  created_at: string;
  completed_at?: string;
  updated_at?: string;
  last_seen_episode?: string;
  badge?: string;
  custom_badge?: string;
  pages_read?: number;
  total_pages?: number;
  tracking_list_id?: number;
  times_completed?: number;
  times_completed_standard?: number;
  times_completed_hundred?: number;
  last_seen_episode_count?: number;
  completed_episodes_count?: number;
  release_date?: string;
  rating?: number | null;
}



interface UserProfile {
  id: number;
  username: string;
  email: string;
  photo_url: string;
  photo_position?: string | null;
  banner_url?: string;
  banner_position?: string;
  background_url?: string;
  background_position?: string;
  is_admin: boolean;
  created_at: string;
  created_lists: any[];
  saved_lists: any[];
  completed_guides?: any[];
  is_pro?: boolean;
  is_vip?: boolean;
  admin_warning?: string;
  profile_color?: string;
  lastfm_username?: string;
  followers_count?: number;
  following_count?: number;
  is_following?: boolean;
  category_order?: string;
}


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

interface ShelfCardItemProps {
  item: LibraryItem;
  mediaFilter: string;
  isEffectiveFav: boolean;
  isOwnProfile: boolean;
  language: string;
  t: (key: string) => string;
  renderBadges: (item: LibraryItem) => React.ReactNode;
  onOpenDetails: (item: LibraryItem) => void;
  onToggleFavorite: (itemId: number, currentFav: boolean) => void;
  formatDate: (date: Date) => string;
}

const ShelfCardItem = React.memo<ShelfCardItemProps>(({
  item,
  mediaFilter,
  isEffectiveFav,
  isOwnProfile,
  language,
  t,
  renderBadges,
  onOpenDetails,
  onToggleFavorite,
  formatDate
}) => {
  const isGame = item.item_type === 'game';
  const isPathdApp = item.item_type === 'app';
  const rawBadge = (item.custom_badge || '').toLowerCase();

  const getGameBadgeLabel = (b: string) => {
    if (b === 'collection' || b === 'pack') return language === 'es' ? 'Colección' : 'Collection';
    if (b === 'expansion') return language === 'es' ? 'Expansión' : 'Expansion';
    if (b === 'dlc') return 'DLC';
    if (b === 'edition') return language === 'es' ? 'Edición' : 'Edition';
    if (b === 'remake') return 'Remake';
    if (b === 'remaster') return 'Remaster';
    return null;
  };

  const specialGameLabel = isGame ? getGameBadgeLabel(rawBadge) : null;
  const isDlcOrExpansion = item.item_type === 'game' && ['dlc', 'expansion'].includes(item.badge || item.custom_badge || '');
  const isUnconsumed = !isDlcOrExpansion && ['plan_to_watch', 'plan_to_read', 'plan_to_play'].includes(item.status);

  const match = (item.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
  const isEpOrSeason = item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-');

  let displayTitle = item.title;
  if (isEpOrSeason && item.last_seen_episode && (item.title || '').toLowerCase().startsWith((item.last_seen_episode || '').toLowerCase() + ' - ')) {
    displayTitle = (item.title || '').slice(item.last_seen_episode.length + 3);
  }

  return (
    <div
      className="glass-card"
      style={{
        width: '100%',
        minWidth: 0,
        padding: '0.85rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.65rem',
        backdropFilter: 'none',
        WebkitBackdropFilter: 'none',
        boxSizing: 'border-box'
      }}
    >
      <div style={{ position: 'relative', cursor: 'pointer', width: '100%', aspectRatio: '2 / 3', borderRadius: '8px', overflow: 'hidden' }} onClick={() => onOpenDetails(item)}>
        <MediaPoster
          src={item.image_url}
          title={item.title}
          itemType={item.item_type}
          height="100%"
          width="100%"
          borderRadius="8px"
        />

        {/* Tag / Category Badge */}
        {(() => {
          if (mediaFilter === 'all') {
            const normType = (item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-')) ? 'series' : item.item_type;
            const label = isGame 
              ? (specialGameLabel || (language === 'es' ? 'Juego' : 'Game'))
              : (item.item_type === 'episode' || item.external_id?.startsWith('tvm-ep-'))
              ? (language === 'es' ? 'Serie' : 'TV Show')
              : item.item_type === 'season'
              ? (language === 'es' ? 'Temporada' : 'Season')
              : item.item_type === 'app'
              ? 'App'
              : item.item_type === 'comic' ? (language === 'es' ? 'Cómic' : 'Comic') : item.item_type === 'manga' ? 'Manga' : t('media' + item.item_type.charAt(0).toUpperCase() + item.item_type.slice(1));

            return (
              <div
                className={getTagClass(normType)}
                style={{
                  position: "absolute",
                  top: "0.5rem",
                  left: "0.5rem",
                  padding: "0.2rem 0.35rem",
                  borderRadius: "4px",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: 0.95,
                  zIndex: 1
                }}
                title={label}
              >
                {getCategoryIcon(normType, { size: 14, color: 'currentColor' })}
              </div>
            );
          }

          if (isGame && specialGameLabel) {
            return (
              <div className="tag-badge tag-game" style={{ position: "absolute", top: "0.5rem", left: "0.5rem", padding: "0.15rem 0.45rem", borderRadius: "4px", fontSize: "0.7rem", fontWeight: 600, opacity: 0.9, zIndex: 1 }}>
                {specialGameLabel}
              </div>
            );
          }

          return null;
        })()}

        {/* Favorite Heart Button (Unified Pink) */}
        {isOwnProfile && !isPathdApp && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(item.id, isEffectiveFav);
          }}
          className={`btn-favorite-heart ${isEffectiveFav ? 'is-favorite' : ''}`}
          style={{
            position: 'absolute',
            top: '0.5rem',
            right: '0.5rem',
            width: '32px',
            height: '32px',
            cursor: isUnconsumed && !isEffectiveFav ? 'not-allowed' : 'pointer',
            opacity: isUnconsumed && !isEffectiveFav ? 0.35 : 1,
            color: isEffectiveFav ? 'var(--color-user, #F472B6)' : 'var(--text-secondary)'
          }}
          title={isUnconsumed && !isEffectiveFav
            ? (language === 'es' ? 'Empieza a consumir esta obra para poder agregarla a favoritos' : 'Start consuming this item to add it to favorites')
            : (isEffectiveFav
              ? (language === 'es' ? 'Quitar de favoritos' : 'Remove from Favorites')
              : (language === 'es' ? 'Agregar a favoritos' : 'Add to Favorites'))
          }
        >
          <Heart size={16} fill={isEffectiveFav ? 'var(--color-user, #F472B6)' : 'none'} />
        </button>
        )}
      </div>

      <div style={{ flex: 1, textAlign: 'left', cursor: 'pointer' }} onClick={() => onOpenDetails(item)}>
        {isEpOrSeason && match ? (
          <div style={{ display: 'flex', flexDirection: 'column', marginBottom: '0.25rem' }}>
            <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.title}>{match[1].trim()}</h4>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-primary)', marginTop: '0.1rem' }}>{language === 'es' ? `T${match[2]} | E${match[3]}` : `S${match[2]} | E${match[3]}`}</span>
            {match[4].replace(/^\s*-\s*/, '').trim() && <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--text-secondary)', marginTop: '0.1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{match[4].replace(/^\s*-\s*/, '').trim()}</span>}
          </div>
        ) : (
          <>
            <h4 style={{ margin: '0 0 0.25rem 0', fontSize: '0.92rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.title}>
              {displayTitle}
            </h4>
            {isEpOrSeason && item.last_seen_episode && (
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 500, display: 'block', marginTop: '0.1rem' }}>
                {language === 'es' ? 'Serie: ' : 'Show: '}{item.last_seen_episode}
              </span>
            )}
          </>
        )}

        {/* Unified Badges System */}
        <div style={{ marginTop: '0.25rem' }}>
          {renderBadges(item)}
        </div>

        {/* Followed series / comic volume / manga last completed episode, issue or chapter */}
        {(item.item_type === 'series' || item.item_type === 'anime' || item.item_type === 'comic' || item.item_type === 'manga') && item.last_seen_episode && (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 500, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.35rem' }}>
            {(() => {
              let formatted = item.last_seen_episode;
              if (item.item_type === 'manga') {
                formatted = item.last_seen_episode;
              } else if (item.item_type === 'comic') {
                const issueMatch = item.last_seen_episode.match(/#(\d+(\.\d+)?)/) || item.last_seen_episode.match(/^(\d+(\.\d+)?)$/);
                if (issueMatch) {
                  formatted = `#${issueMatch[1]}`;
                } else if (item.last_seen_episode.startsWith(item.title)) {
                  formatted = item.last_seen_episode.slice(item.title.length).trim() || item.last_seen_episode;
                }
              } else {
                const matchSpecialSeason = item.last_seen_episode.match(/S(\d+)\s*[•·-]\s*\[?Especial\]?/i);
                const matchSpecial = item.last_seen_episode.match(/\[?Especial\]?/i);
                const matchExtra = item.last_seen_episode.match(/Extras?\s*(\d+)?/i);
                const matchEp = item.last_seen_episode.match(/S(\d+)E(\d+)/i);

                if (matchEp) {
                  const s = String(matchEp[1]).padStart(2, '0');
                  const e = String(matchEp[2]).padStart(2, '0');
                  formatted = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
                } else if (matchSpecialSeason) {
                  const s = String(matchSpecialSeason[1]).padStart(2, '0');
                  formatted = language === 'es' ? `T${s} • Especial` : `S${s} • Special`;
                } else if (matchExtra) {
                  const epNum = matchExtra[1];
                  formatted = epNum ? `Extra ${epNum}` : 'Extra';
                } else if (matchSpecial) {
                  formatted = language === 'es' ? 'Especial' : 'Special';
                }
              }

              const seriesRuns = item.times_completed || (item.completed_at ? 1 : 0);
              const epRuns = item.last_seen_episode_count || 1;
              const showEpBadge = epRuns > 1 && epRuns !== seriesRuns;

              return (
                <>
                  <span>{`${language === 'es' ? 'Último: ' : 'Last: '}${formatted}`}</span>
                  {showEpBadge && (
                    <span style={{
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      color: 'var(--accent-primary)',
                      background: 'rgba(99, 102, 241, 0.15)',
                      padding: '0.05rem 0.35rem',
                      borderRadius: '4px'
                    }}>
                      {`x${epRuns}`}
                    </span>
                  )}
                </>
              );
            })()}
          </span>
        )}

        {/* Movie Duration / Watched Time */}
        {item.item_type === 'movie' && (item.pages_read || item.total_pages || 0) > 0 && (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.2rem' }}>
            <Clock size={12} />
            {(() => {
              const mins = item.pages_read || item.total_pages || 0;
              const h = Math.floor(mins / 60);
              const m = mins % 60;
              return h > 0 ? `${h}h ${m > 0 ? `${String(m).padStart(2, '0')}m` : '00m'}` : `${m}m`;
            })()}
          </span>
        )}

        {/* Game Hours Played */}
        {item.item_type === 'game' && (item.pages_read || 0) > 0 && (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.2rem' }}>
            <Clock size={12} />
            {Math.floor((item.pages_read || 0) / 60)}h {String((item.pages_read || 0) % 60).padStart(2, '0')}m
          </span>
        )}

        {/* Book / Comic / Manga Pages or Chapters Read */}
        {['book', 'comic', 'manga'].includes(item.item_type) && (!item.tracking_list_id && !item.last_seen_episode) && ((item.pages_read || 0) > 0 || (item.total_pages || 0) > 0) && (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.2rem' }}>
            <BookOpen size={12} />
            {(() => {
              const rawRead = item.pages_read || 0;
              const rawTotal = item.total_pages || 0;
              const isManga = item.item_type === 'manga';
              const read = isManga && rawRead >= 10000 ? (rawRead % 10000) : rawRead;
              const total = isManga && rawTotal >= 10000 ? (rawTotal % 10000) : rawTotal;
              const unitSingle = isManga ? (language === 'es' ? 'cap.' : 'ch.') : (language === 'es' ? 'pág.' : 'page');
              const unitPlural = isManga ? (language === 'es' ? 'caps.' : 'chs.') : (language === 'es' ? 'págs.' : 'pages');

              if (item.status === 'read' || item.status === 'completed') {
                const count = total > 0 ? total : read;
                return `${count} ${count === 1 ? unitSingle : unitPlural}`;
              }
              if (read > 0 && total > 0) {
                return `${read} / ${total} ${unitPlural}`;
              }
              const count = read > 0 ? read : total;
              return `${count} ${count === 1 ? unitSingle : unitPlural}`;
            })()}
          </span>
        )}

        {/* Formatted Date */}
        {(item.completed_at || item.updated_at) && (
          <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontStyle: 'italic', display: 'block', marginTop: '0.3rem' }}>
            {new Date(item.completed_at || item.updated_at || new Date()).toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
          </span>
        )}
      </div>
    </div>
  );
});

interface ShelfListItemRowProps {
  item: LibraryItem;
  mediaFilter: string;
  isEffectiveFav: boolean;
  isOwnProfile: boolean;
  language: string;
  renderBadges: (item: LibraryItem) => React.ReactNode;
  onOpenDetails: (item: LibraryItem) => void;
  onToggleFavorite: (itemId: number, currentFav: boolean) => void;
  formatDate: (date: Date) => string;
}

const ShelfListItemRow = React.memo<ShelfListItemRowProps>(({
  item,
  mediaFilter,
  isEffectiveFav,
  isOwnProfile,
  language,
  renderBadges,
  onOpenDetails,
  onToggleFavorite,
  formatDate
}) => {
  const isDlcOrExpansion = item.item_type === 'game' && ['dlc', 'expansion'].includes(item.badge || item.custom_badge || '');
  const isUnconsumed = !isDlcOrExpansion && ['plan_to_watch', 'plan_to_read', 'plan_to_play'].includes(item.status);

  // Prepare title & episode formatted strings
  const match = (item.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
  const isEpOrSeason = item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-');
  let displayTitle = item.title;
  let episodeSubtext = '';
  if (isEpOrSeason && match) {
    displayTitle = match[1].trim();
    const s = match[2];
    const e = match[3];
    const epName = match[4].replace(/^\s*-\s*/, '').trim();
    const formattedSE = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
    episodeSubtext = epName ? `${formattedSE} - ${epName}` : formattedSE;
  } else if (isEpOrSeason && item.last_seen_episode && (item.title || '').toLowerCase().startsWith((item.last_seen_episode || '').toLowerCase() + ' - ')) {
    displayTitle = (item.title || '').slice(item.last_seen_episode.length + 3);
  }

  // Prepare metadata snippet for Line 2
  let metadataSnippet: React.ReactNode = null;
  if (item.item_type === 'movie' && (item.pages_read || item.total_pages || 0) > 0) {
    const mins = item.pages_read || item.total_pages || 0;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    metadataSnippet = (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
        <Clock size={12} />
        {h > 0 ? `${h}h ${m > 0 ? `${String(m).padStart(2, '0')}m` : '00m'}` : `${m}m`}
      </span>
    );
  } else if (item.item_type === 'game' && (item.pages_read || 0) > 0) {
    metadataSnippet = (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
        <Clock size={12} />
        {Math.floor((item.pages_read || 0) / 60)}h {String((item.pages_read || 0) % 60).padStart(2, '0')}m
      </span>
    );
  } else if ((item.item_type === 'series' || item.item_type === 'anime' || item.item_type === 'comic' || item.item_type === 'manga') && item.last_seen_episode) {
    let formatted = item.last_seen_episode;
    if (item.item_type === 'manga') {
      formatted = item.last_seen_episode;
    } else if (item.item_type === 'comic') {
      const issueMatch = item.last_seen_episode.match(/#(\d+(\.\d+)?)/) || item.last_seen_episode.match(/^(\d+(\.\d+)?)$/);
      if (issueMatch) formatted = `#${issueMatch[1]}`;
      else if (item.last_seen_episode.startsWith(item.title)) formatted = item.last_seen_episode.slice(item.title.length).trim() || item.last_seen_episode;
    } else {
      const matchSE = item.last_seen_episode.match(/S(\d+)E(\d+)/i);
      if (matchSE) {
        const s = String(matchSE[1]).padStart(2, '0');
        const e = String(matchSE[2]).padStart(2, '0');
        formatted = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
      }
    }
    metadataSnippet = (
      <span>{`${language === 'es' ? 'Último: ' : 'Last: '}${formatted}`}</span>
    );
  } else if (['book', 'comic', 'manga'].includes(item.item_type) && (!item.tracking_list_id && !item.last_seen_episode) && ((item.pages_read || 0) > 0 || (item.total_pages || 0) > 0)) {
    const rawRead = item.pages_read || 0;
    const rawTotal = item.total_pages || 0;
    const isManga = item.item_type === 'manga';
    const read = isManga && rawRead >= 10000 ? (rawRead % 10000) : rawRead;
    const total = isManga && rawTotal >= 10000 ? (rawTotal % 10000) : rawTotal;
    const unit = isManga ? (language === 'es' ? 'caps.' : 'chs.') : (language === 'es' ? 'págs.' : 'pages');
    const label = (item.status === 'read' || item.status === 'completed')
      ? `${total > 0 ? total : read} ${unit}`
      : (read > 0 && total > 0)
      ? `${read} / ${total} ${unit}`
      : `${read > 0 ? read : total} ${unit}`;
    metadataSnippet = (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
        <BookOpen size={12} />
        {label}
      </span>
    );
  }

  return (
    <div
      key={item.id}
      className="shelf-list-item-row"
      onClick={() => onOpenDetails(item)}
    >
      {/* Left: Poster thumbnail */}
      <div style={{ width: '44px', height: '62px', borderRadius: '6px', overflow: 'hidden', flexShrink: 0 }}>
        <MediaPoster
          src={item.image_url}
          title={item.title}
          itemType={item.item_type}
          height="100%"
          width="100%"
          borderRadius="6px"
        />
      </div>

      {/* Center: 2 Lines of info */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.25rem', textAlign: 'left' }}>
        {/* Line 1: Title + category badge if 'all' + status badges on right */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: 1 }}>
            <span style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.title}>
              {displayTitle}
            </span>
            {mediaFilter === 'all' && (
              <span
                className={getTagClass((item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-')) ? 'series' : item.item_type)}
                style={{ padding: '0.15rem 0.35rem', borderRadius: '4px', fontSize: '0.7rem', display: 'inline-flex', alignItems: 'center' }}
              >
                {getCategoryIcon((item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-')) ? 'series' : item.item_type, { size: 12, color: 'currentColor' })}
              </span>
            )}
          </div>
          <div style={{ flexShrink: 0 }}>
            {renderBadges(item)}
          </div>
        </div>

        {/* Line 2: Media metadata on left, date on right */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {episodeSubtext && (
              <span style={{ color: 'var(--accent-primary)', fontWeight: 500 }}>
                {episodeSubtext}
              </span>
            )}
            {metadataSnippet}
          </div>
          {(item.completed_at || item.updated_at) && (
            <span style={{ fontSize: '0.72rem', fontStyle: 'italic', flexShrink: 0, whiteSpace: 'nowrap' }}>
              {new Date(item.completed_at || item.updated_at || new Date()).toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
            </span>
          )}
        </div>
      </div>

      {/* Right: Favorite Heart button */}
      {isOwnProfile && item.item_type !== 'app' && (
      <div className="shelf-row-heart-wrap" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={() => onToggleFavorite(item.id, isEffectiveFav)}
          className={`shelf-row-heart-btn ${isEffectiveFav ? 'is-favorite' : ''}`}
          style={{
            cursor: isUnconsumed && !isEffectiveFav ? 'not-allowed' : 'pointer',
            opacity: isUnconsumed && !isEffectiveFav ? 0.35 : 1,
            color: isEffectiveFav ? 'var(--color-user, #F472B6)' : 'var(--text-secondary)'
          }}
          title={isUnconsumed && !isEffectiveFav
            ? (language === 'es' ? 'Empieza a consumir esta obra para poder agregarla a favoritos' : 'Start consuming this item to add it to favorites')
            : (isEffectiveFav
              ? (language === 'es' ? 'Quitar de favoritos' : 'Remove from Favorites')
              : (language === 'es' ? 'Agregar a favoritos' : 'Add to Favorites'))
          }
        >
          <Heart size={18} fill={isEffectiveFav ? 'var(--color-user, #F472B6)' : 'none'} />
        </button>
      </div>
      )}
    </div>
  );
});

// In-memory cache for own library (avoids sessionStorage 5MB QuotaExceededError on large 2,000+ libraries)
let inMemoryOwnLibraryCache: LibraryItem[] | null = null;

export const Profile: React.FC = () => {
  const { t, language } = useTranslation();
  const { resolvedTheme } = useTheme();
  const { refreshProfile } = useAuth();
  const navigate = useNavigate();
  const { username: usernameParam } = useParams<{ username?: string }>();
  const { effectiveSearchParams, searchParams, setSearchParams } = useEffectiveSearchParams('/profile');
  const userIdParam = (effectiveSearchParams || searchParams).get('user_id');
  const targetUserIdentifier = usernameParam || userIdParam;
  const location = useLocation();

  const handleOpenItem = useCallback((item: any) => {
    if (!item) return;
    const targetType = item.item_type || 'movie';
    const targetId = item.external_id || item.id;
    if (targetType === 'music') {
      const isArtist = typeof targetId === 'string' && targetId.startsWith('artist:');
      const cleanArtist = isArtist ? targetId.replace('artist:', '') : (item.title || '');
      const currentBg = (location.state as any)?.backgroundLocation;
      navigate(`/music/artist/${encodeURIComponent(cleanArtist)}`, {
        state: { backgroundLocation: currentBg || location, image: item.image_url }
      });
      return;
    }
    if (targetType && targetId) {
      const currentBg = (location.state as any)?.backgroundLocation;
      navigate(`/item/${targetType}/${targetId}`, {
        state: { backgroundLocation: currentBg || location, item }
      });
    } else {
      setSelectedItem(item);
    }
  }, [navigate, location]);

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);

  const isLight = resolvedTheme === 'light';

  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [showBannerModal, setShowBannerModal] = useState(false);
  const [showBackgroundModal, setShowBackgroundModal] = useState(false);
  const [showProModal, setShowProModal] = useState(false);
  const [showShareCardModal, setShowShareCardModal] = useState(false);
  const [showReportUserModal, setShowReportUserModal] = useState(false);
  const [showProfileMoreMenu, setShowProfileMoreMenu] = useState(false);
  const [profileMenuDragY, setProfileMenuDragY] = useState(0);
  const profileMenuDragStartRef = useRef<number | null>(null);
  const profileMoreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showReportUserModal) return;
    let pushedHistory = false;
    let closedByPopState = false;
    try {
      window.history.pushState({ reportUserModal: true }, '');
      pushedHistory = true;
    } catch {}
    const handlePopState = () => {
      closedByPopState = true;
      setShowReportUserModal(false);
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (pushedHistory && !closedByPopState && window.history.state?.reportUserModal) {
        try {
          window.history.back();
        } catch {}
      }
    };
  }, [showReportUserModal]);

  useEffect(() => {
    if (!showProfileMoreMenu) {
      setProfileMenuDragY(0);
      return;
    }
    const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
    const prevOverflow = document.body.style.overflow;
    let pushedHistory = false;
    let closedByPopState = false;

    if (isMobile) {
      document.body.style.overflow = 'hidden';
      try {
        window.history.pushState({ profileMoreMenu: true }, '');
        pushedHistory = true;
      } catch {}
    }

    const handlePopState = () => {
      closedByPopState = true;
      setShowProfileMoreMenu(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowProfileMoreMenu(false);
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (!isMobile && profileMoreMenuRef.current && !profileMoreMenuRef.current.contains(e.target as Node)) {
        setShowProfileMoreMenu(false);
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      if (isMobile) {
        document.body.style.overflow = prevOverflow;
      }
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
      if (pushedHistory && !closedByPopState && window.history.state?.profileMoreMenu) {
        try {
          window.history.back();
        } catch {}
      }
    };
  }, [showProfileMoreMenu]);
  const [reportUserReason, setReportUserReason] = useState('offensive_username');
  const [reportUserDetails, setReportUserDetails] = useState('');
  const [isSubmittingUserReport, setIsSubmittingUserReport] = useState(false);
  const [reportToastMsg, setReportToastMsg] = useState<string | null>(null);
  const [shareCardInitialTab, setShareCardInitialTab] = useState<ProfileShareCardTab>('profile');
  const [showMusicGuideModal, setShowMusicGuideModal] = useState(false);
  const [replaceModalState, setReplaceModalState] = useState<{
    isOpen: boolean;
    newItem: LibraryItem | null;
    currentFavorites: LibraryItem[];
  }>({
    isOpen: false,
    newItem: null,
    currentFavorites: []
  });

  const [profile, setProfile] = useState<UserProfile | null>(() => {
    if (!targetUserIdentifier) {
      try {
        const cached = sessionStorage.getItem('pathd_me_cache');
        return cached ? JSON.parse(cached) : null;
      } catch { return null; }
    } else {
      try {
        const cached = sessionStorage.getItem(`pathd_user_cache_${targetUserIdentifier.toLowerCase()}`);
        return cached ? JSON.parse(cached) : null;
      } catch { return null; }
    }
  });

  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>(() => {
    if (!targetUserIdentifier) {
      if (inMemoryOwnLibraryCache && inMemoryOwnLibraryCache.length > 0) {
        return inMemoryOwnLibraryCache;
      }
      try {
        const cached = sessionStorage.getItem('pathd_lib_cache');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {}
      return [];
    } else {
      try {
        const cached = sessionStorage.getItem(`pathd_user_lib_${targetUserIdentifier.toLowerCase()}`);
        return cached ? JSON.parse(cached) : [];
      } catch { return []; }
    }
  });
  const [isLibraryLoading, setIsLibraryLoading] = useState<boolean>(() => libraryItems.length === 0);
  const libraryItemsRef = useRef<LibraryItem[]>(libraryItems);
  useEffect(() => {
    libraryItemsRef.current = libraryItems;
  }, [libraryItems]);

  const validProfileTabs = ['shelf', 'guides', 'favorites', 'activity', 'stats', 'music'] as const;
  type ProfileTab = typeof validProfileTabs[number];

  const profileTabParam = effectiveSearchParams?.get('tab');
  const activeTab: ProfileTab = (profileTabParam && validProfileTabs.includes(profileTabParam as any))
    ? (profileTabParam as ProfileTab)
    : 'shelf';

  const [activeProfileTab, setActiveProfileTab] = useState<ProfileTab>(activeTab);

  useEffect(() => {
    if (!effectiveSearchParams) return;
    setActiveProfileTab(activeTab);
  }, [activeTab, effectiveSearchParams]);

  const handleTabChange = (tab: ProfileTab) => {
    setActiveProfileTab(tab);
    const newParams = new URLSearchParams(effectiveSearchParams || searchParams);
    if (tab === 'shelf') {
      newParams.delete('tab');
    } else {
      newParams.set('tab', tab);
    }
    if (tab !== 'guides') {
      newParams.delete('subtab');
    }
    if (tab !== 'music') {
      newParams.delete('type');
      newParams.delete('period');
    }
    setSearchParams(newParams);
  };

  const [mediaFilter, setMediaFilter] = useState<'all' | 'movie' | 'series' | 'anime' | 'book' | 'comic' | 'manga' | 'game'>('all');
  const [shelfStatusFilter, setShelfStatusFilter] = useState<string>('all');
  const [favoritesMediaFilter, setFavoritesMediaFilter] = useState<'all' | 'movie' | 'series' | 'anime' | 'book' | 'comic' | 'manga' | 'game'>('all');
  const [showReorderTooltip, setShowReorderTooltip] = useState(false);
  const [showMobileReorderToast, setShowMobileReorderToast] = useState(false);
  const mobileToastTimerRef = useRef<any>(null);
  const [mobileToastDragX, setMobileToastDragX] = useState(0);
  const [isMobileToastDragging, setIsMobileToastDragging] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobileViewport(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const mobileToastTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const getCleanErrorMessage = useCallback((err: any, fallback: string): string => {
    const detail = err?.response?.data?.detail;
    if (!detail || typeof detail !== 'string') return fallback;
    const isInternal = /sqlite|sql|psycopg|postgres|railway|integrityerror|not null|foreign key|syntaxerror|traceback|operationalerror|internal server error|connection to server|password authentication/i.test(detail);
    if (isInternal || (err?.response?.status && err.response.status >= 500)) {
      return fallback;
    }
    return detail;
  }, []);

  const showErrorMessage = useCallback((err: any, fallback: string) => {
    const cleanMsg = getCleanErrorMessage(err, fallback);
    setErrorMsg(cleanMsg);
    setTimeout(() => {
      setErrorMsg(prev => prev === cleanMsg ? '' : prev);
    }, 4500);
  }, [getCleanErrorMessage]);

  const showSuccessMessage = useCallback((msg: string, durationMs: number = 3500) => {
    setSuccessMsg(msg);
    setTimeout(() => {
      setSuccessMsg(prev => prev === msg ? '' : prev);
    }, durationMs);
  }, []);
  const [profileNotFound, setProfileNotFound] = useState(false);
  const [loading, setLoading] = useState(() => {
    if (!targetUserIdentifier) {
      try {
        return !sessionStorage.getItem('pathd_me_cache');
      } catch { return true; }
    } else {
      try {
        return !sessionStorage.getItem(`pathd_user_cache_${targetUserIdentifier.toLowerCase()}`);
      } catch { return true; }
    }
  });
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type?: 'danger' | 'warning';
    confirmText?: string;
    onConfirm: () => void;
  } | null>(null);

  const openConfirmDialog = (dialog: {
    title: string;
    message: string;
    type?: 'danger' | 'warning';
    confirmText?: string;
    onConfirm: () => void;
  }, actionParam: string = 'confirm') => {
    setConfirmDialog({ ...dialog, isOpen: true });
    if (typeof window !== 'undefined') {
      const currentUrl = new URL(window.location.href);
      currentUrl.searchParams.set('action', actionParam);
      const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
      window.history.pushState(window.history.state, '', newRelative);
    }
  };

  const closeConfirmDialog = (useBack: boolean = true) => {
    setConfirmDialog(null);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('action')) {
        if (useBack) {
          window.history.back();
        } else {
          const currentUrl = new URL(window.location.href);
          currentUrl.searchParams.delete('action');
          const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
          window.history.replaceState(window.history.state, '', newRelative);
        }
      }
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const p = new URLSearchParams(window.location.search);
      if (!p.get('action')) {
        setConfirmDialog(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const isOwnProfile = Boolean(!targetUserIdentifier || String(profile?.id) === String(currentUser?.id) || (currentUser?.username && usernameParam?.toLowerCase() === currentUser.username.toLowerCase()));

  useEffect(() => {
    if (libraryItems.length > 0) {
      const openItemId = searchParams.get('openItem');
      if (openItemId && !selectedItem) {
        const itemToOpen = libraryItems.find(item => item.id.toString() === openItemId);
        if (itemToOpen) {
          handleOpenItemDetails(itemToOpen);
        }
      }
    }
  }, [libraryItems, searchParams]);

  // Handle return from Dodo Payments checkout flow
  useEffect(() => {
    const payment = searchParams.get('payment');
    const subscriptionId = searchParams.get('subscription_id');
    const status = searchParams.get('status');

    if (payment === 'success') {
      if (status && ['failed', 'cancelled', 'canceled', 'expired'].includes(status.toLowerCase())) {
        const errTimer = setTimeout(() => {
          showErrorMessage(
            null,
            language === 'es'
              ? 'El pago no pudo completarse. Puedes intentarlo nuevamente cuando quieras.'
              : 'The payment could not be completed. You can try again anytime.'
          );
        }, 350);
        return () => clearTimeout(errTimer);
      }

      apiClient.post('/payments/verify-success', {
        subscription_id: subscriptionId,
        status: status || 'active'
      }).then(async (res) => {
        if (res.data?.status === 'success') {
          await refreshProfile();
          await fetchProfileAndLibrary();
          const tier = String(res.data?.plan_tier || 'premium').toLowerCase();
          const planLabel = tier === 'streaming'
            ? (language === 'es' ? 'Pack de Streaming' : 'Streaming Pack')
            : tier === 'reading'
              ? (language === 'es' ? 'Pack de Lectura' : 'Reading Pack')
              : 'Pathd Premium';
          showSuccessMessage(
            language === 'es'
              ? `⭐ ¡Bienvenido a ${planLabel}! Tu suscripción se activó con éxito.`
              : `⭐ Welcome to ${planLabel}! Your subscription was successfully activated.`,
            6000
          );
        } else {
          showErrorMessage(
            null,
            language === 'es'
              ? 'El pago no pudo completarse o aún está pendiente.'
              : 'The payment could not be completed or is still pending.'
          );
        }
      }).catch(err => {
        console.error('Error verifying payment:', err);
      });
    }
  }, [searchParams]);



  // Viewer state for full list details
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);
  const [activities, setActivities] = useState<any[]>([]);

  // Shelf expansion & pagination states
  const [isShelfExpanded, setIsShelfExpanded] = useState(false);
  const [shelfVisibleRows, setShelfVisibleRows] = useState(4);
  const profileStickySentinelRef = useRef<HTMLDivElement>(null);
  const profileStickyHeaderRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const checkStuck = () => {
      const sentinel = profileStickySentinelRef.current;
      const header = profileStickyHeaderRef.current;
      if (!sentinel || !header) return;
      const rect = sentinel.getBoundingClientRect();
      // Ignore while hidden inside MainTabsKeeper (display: none)
      if (rect.width === 0 && rect.height === 0) return;
      const topOffset = window.innerWidth <= 768 ? 57 : 0;
      const stuck = window.scrollY > 4 && rect.top <= topOffset + 2;
      header.classList.toggle('is-stuck', stuck);
    };

    checkStuck();
    window.addEventListener('scroll', checkStuck, { passive: true });
    window.addEventListener('resize', checkStuck, { passive: true });
    return () => {
      window.removeEventListener('scroll', checkStuck);
      window.removeEventListener('resize', checkStuck);
    };
  }, [profile?.id, activeProfileTab]);
  const [isCreatedGuidesExpanded, setIsCreatedGuidesExpanded] = useState(false);
  const [isSavedGuidesExpanded, setIsSavedGuidesExpanded] = useState(false);
  const [createdGuidesPage, setCreatedGuidesPage] = useState(1);
  const [savedGuidesPage, setSavedGuidesPage] = useState(1);

  const guidesSubTabParam = effectiveSearchParams?.get('subtab');
  const profileGuidesSubTab: 'created' | 'saved' | 'completed' =
    guidesSubTabParam === 'saved'
      ? 'saved'
      : guidesSubTabParam === 'completed'
        ? 'completed'
        : 'created';

  const [activeGuidesSubTab, setActiveGuidesSubTab] = useState<'created' | 'saved' | 'completed'>(profileGuidesSubTab);

  const [filterGuidesCompleted, setFilterGuidesCompleted] = useState<boolean>(guidesSubTabParam === 'completed');
  const [filterGuidesCreated, setFilterGuidesCreated] = useState<boolean>(false);

  useEffect(() => {
    if (!effectiveSearchParams) return;
    setActiveGuidesSubTab(profileGuidesSubTab);
    if (effectiveSearchParams.get('subtab') === 'completed') {
      setFilterGuidesCompleted(true);
    }
  }, [profileGuidesSubTab, effectiveSearchParams]);

  const musicTypeParam = effectiveSearchParams?.get('type');
  const validMusicTypes = ['artists', 'albums', 'tracks'] as const;
  const initialMusicType: 'artists' | 'albums' | 'tracks' = (musicTypeParam && validMusicTypes.includes(musicTypeParam as any))
    ? (musicTypeParam as 'artists' | 'albums' | 'tracks')
    : 'artists';

  const musicPeriodParam = searchParams.get('period');
  const validMusicPeriods = ['7day', '1month', 'overall'] as const;
  const initialMusicPeriod: '7day' | '1month' | 'overall' = (musicPeriodParam && validMusicPeriods.includes(musicPeriodParam as any))
    ? (musicPeriodParam as '7day' | '1month' | 'overall')
    : '7day';

  const [musicType, setMusicType] = useState<'artists' | 'albums' | 'tracks'>(initialMusicType);
  const [musicPeriod, setMusicPeriod] = useState<'7day' | '1month' | 'overall'>(initialMusicPeriod);

  useEffect(() => {
    if (musicTypeParam && validMusicTypes.includes(musicTypeParam as any)) {
      setMusicType(musicTypeParam as 'artists' | 'albums' | 'tracks');
    } else if (activeProfileTab === 'music' && !musicTypeParam) {
      setMusicType('artists');
    }
  }, [musicTypeParam, activeProfileTab]);

  // Music integration temporarily paused and hidden
  const hasMusic = false;

  // Compute main tab progress from slide progress
  const computeMainProgress = useCallback((p: number, hasM: boolean): number => {
    if (hasM) {
      if (p <= 2) return p;
      if (p <= 4) return 2;
      return 2 + (p - 4);
    }
    return p;
  }, []);

  const getCurrentProfileStep = useCallback((): number => {
    if (activeProfileTab === 'shelf') return 0;
    if (activeProfileTab === 'guides') return 1;
    if (hasMusic) {
      if (activeProfileTab === 'music') {
        if (musicType === 'albums') return 3;
        if (musicType === 'tracks') return 4;
        return 2;
      }
      if (activeProfileTab === 'favorites') return 5;
      if (activeProfileTab === 'stats') return 6;
      if (activeProfileTab === 'activity') return 7;
    } else {
      if (activeProfileTab === 'favorites') return 2;
      if (activeProfileTab === 'stats') return 3;
      if (activeProfileTab === 'activity') return 4;
    }
    return 0;
  }, [activeProfileTab, hasMusic, musicType]);

  const currentProfileStep = getCurrentProfileStep();

  const isPublicUserRoute = Boolean(usernameParam && profile && !(profile as any).is_private);
  const profileJsonLd = useMemo(() => {
    if (!isPublicUserRoute || !profile?.username) return null;
    return {
      '@context': 'https://schema.org',
      '@type': 'ProfilePage',
      mainEntity: {
        '@type': 'Person',
        name: profile.username,
        alternateName: `@${profile.username}`,
        url: `https://pathd.net/user/${profile.username}`,
        image: profile.photo_url || undefined,
      },
    };
  }, [isPublicUserRoute, profile?.username, profile?.photo_url]);

  useDocumentMeta({
    title: isPublicUserRoute && profile?.username ? `${profile.username} • Pathd` : undefined,
    description:
      isPublicUserRoute && profile?.username
        ? `Explore ${profile.username}'s media shelf, guides, favorites, and stats on Pathd.`
        : undefined,
    canonical:
      isPublicUserRoute && profile?.username
        ? `https://pathd.net/user/${profile.username}`
        : undefined,
    ogImage: isPublicUserRoute ? profile?.banner_url || profile?.photo_url || undefined : undefined,
    noindex: Boolean(profile && !isOwnProfile && (profile as any).is_private),
    lang: language,
    jsonLd: profileJsonLd,
  });

  // Gestural tracking refs
  const profileTabsNavRef = useRef<HTMLDivElement>(null);
  const profileTabBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const guidesSubtabsNavRef = useRef<HTMLDivElement>(null);
  const guidesSubtabBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const musicSubtabsNavRef = useRef<HTMLDivElement>(null);
  const musicSubtabBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const goToProfileStep = useCallback((step: number) => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }

    let nextTab: ProfileTab = 'shelf';
    let nextGuidesSubTab: 'created' | 'saved' | 'completed' = 'created';
    let nextMusicType: 'artists' | 'albums' | 'tracks' = musicType;

    const newParams = new URLSearchParams(searchParams);

    if (step === 0) {
      nextTab = 'shelf';
      newParams.delete('tab');
      newParams.delete('subtab');
      newParams.delete('type');
      newParams.delete('period');
    } else if (step === 1) {
      nextTab = 'guides';
      nextGuidesSubTab = 'created';
      newParams.set('tab', 'guides');
      newParams.delete('subtab');
      newParams.delete('type');
      newParams.delete('period');
    } else if (hasMusic && step === 2) {
      nextTab = 'music';
      nextMusicType = 'artists';
      newParams.set('tab', 'music');
      newParams.delete('subtab');
      newParams.delete('type');
    } else if (hasMusic && step === 3) {
      nextTab = 'music';
      nextMusicType = 'albums';
      newParams.set('tab', 'music');
      newParams.delete('subtab');
      newParams.set('type', 'albums');
    } else if (hasMusic && step === 4) {
      nextTab = 'music';
      nextMusicType = 'tracks';
      newParams.set('tab', 'music');
      newParams.delete('subtab');
      newParams.set('type', 'tracks');
    } else if ((hasMusic && step === 5) || (!hasMusic && step === 2)) {
      nextTab = 'favorites';
      newParams.set('tab', 'favorites');
      newParams.delete('subtab');
      newParams.delete('type');
      newParams.delete('period');
    } else if ((hasMusic && step === 6) || (!hasMusic && step === 3)) {
      nextTab = 'stats';
      newParams.set('tab', 'stats');
      newParams.delete('subtab');
      newParams.delete('type');
      newParams.delete('period');
    } else if ((hasMusic && step === 7) || (!hasMusic && step === 4)) {
      nextTab = 'activity';
      newParams.set('tab', 'activity');
      newParams.delete('subtab');
      newParams.delete('type');
      newParams.delete('period');
    }

    setActiveProfileTab(nextTab);
    setActiveGuidesSubTab(nextGuidesSubTab);
    setMusicType(nextMusicType);

    // Synchronously update DOM styles for 0ms visual feedback
    const mainProg = computeMainProgress(step, hasMusic);
    if (profileTabsNavRef.current) {
      profileTabsNavRef.current.style.setProperty('--tab-progress', mainProg.toFixed(4));
      let indColor = 'var(--accent-primary)';
      if (hasMusic) {
        if (mainProg <= 1) {
          indColor = `color-mix(in srgb, var(--color-guide, #2DD4BF) ${Math.round(mainProg * 100)}%, var(--accent-primary))`;
        } else if (mainProg <= 2) {
          indColor = `color-mix(in srgb, var(--color-music, #1DB954) ${Math.round((mainProg - 1) * 100)}%, var(--color-guide, #2DD4BF))`;
        } else if (mainProg <= 3) {
          indColor = `color-mix(in srgb, #F472B6 ${Math.round((mainProg - 2) * 100)}%, var(--color-music, #1DB954))`;
        } else {
          indColor = `color-mix(in srgb, var(--accent-primary) ${Math.round((mainProg - 3) * 100)}%, #F472B6)`;
        }
      } else {
        if (mainProg <= 1) {
          indColor = `color-mix(in srgb, var(--color-guide, #2DD4BF) ${Math.round(mainProg * 100)}%, var(--accent-primary))`;
        } else if (mainProg <= 2) {
          indColor = `color-mix(in srgb, #F472B6 ${Math.round((mainProg - 1) * 100)}%, var(--color-guide, #2DD4BF))`;
        } else {
          indColor = `color-mix(in srgb, var(--accent-primary) ${Math.round((mainProg - 2) * 100)}%, #F472B6)`;
        }
      }
      profileTabsNavRef.current.style.setProperty('--profile-indicator-color', indColor);
    }

    const mainTabCount = hasMusic ? 6 : 5;
    for (let i = 0; i < mainTabCount; i++) {
      const el = profileTabBtnRefs.current[i];
      if (!el) continue;
      const dist = Math.abs(mainProg - i);
      const act = Math.max(0, Math.min(1, 1 - dist));
      el.style.setProperty('--tab-act', act.toFixed(4));
    }

    if (hasMusic && nextTab === 'music') {
      const mSubProg = nextMusicType === 'albums' ? 1 : nextMusicType === 'tracks' ? 2 : 0;
      if (musicSubtabsNavRef.current) {
        musicSubtabsNavRef.current.style.setProperty('--music-subtab-progress', String(mSubProg));
      }
      musicSubtabBtnRefs.current.forEach((el, idx) => {
        if (!el) return;
        el.style.setProperty('--subtab-act', idx === mSubProg ? '1' : '0');
      });
    }

    setSearchParams(newParams);
  }, [hasMusic, musicType, searchParams, setSearchParams, computeMainProgress]);

  const handleSelectGuidesSubtab = useCallback((mode: 'created' | 'saved' | 'completed') => {
    goToProfileStep(mode === 'saved' ? 2 : mode === 'completed' ? 3 : 1);
  }, [goToProfileStep]);

  const handleScrollProgress = useCallback((progress: number) => {
    const totalSlidesCount = hasMusic ? 8 : 5;
    const clamped = Math.min(totalSlidesCount - 1, Math.max(0, progress));

    const mainProg = computeMainProgress(clamped, hasMusic);
    if (profileTabsNavRef.current) {
      profileTabsNavRef.current.style.setProperty('--tab-progress', mainProg.toFixed(4));

      let indColor = 'var(--accent-primary)';
      if (hasMusic) {
        if (mainProg <= 1) {
          indColor = `color-mix(in srgb, var(--color-guide, #2DD4BF) ${Math.round(mainProg * 100)}%, var(--accent-primary))`;
        } else if (mainProg <= 2) {
          indColor = `color-mix(in srgb, var(--color-music, #1DB954) ${Math.round((mainProg - 1) * 100)}%, var(--color-guide, #2DD4BF))`;
        } else if (mainProg <= 3) {
          indColor = `color-mix(in srgb, #F472B6 ${Math.round((mainProg - 2) * 100)}%, var(--color-music, #1DB954))`;
        } else {
          indColor = `color-mix(in srgb, var(--accent-primary) ${Math.round((mainProg - 3) * 100)}%, #F472B6)`;
        }
      } else {
        if (mainProg <= 1) {
          indColor = `color-mix(in srgb, var(--color-guide, #2DD4BF) ${Math.round(mainProg * 100)}%, var(--accent-primary))`;
        } else if (mainProg <= 2) {
          indColor = `color-mix(in srgb, #F472B6 ${Math.round((mainProg - 1) * 100)}%, var(--color-guide, #2DD4BF))`;
        } else {
          indColor = `color-mix(in srgb, var(--accent-primary) ${Math.round((mainProg - 2) * 100)}%, #F472B6)`;
        }
      }
      profileTabsNavRef.current.style.setProperty('--profile-indicator-color', indColor);
    }

    const mainTabCount = hasMusic ? 6 : 5;
    for (let i = 0; i < mainTabCount; i++) {
      const el = profileTabBtnRefs.current[i];
      if (!el) continue;
      const dist = Math.abs(mainProg - i);
      const act = Math.max(0, Math.min(1, 1 - dist));
      el.style.setProperty('--tab-act', act.toFixed(4));
    }

    // Guides subtabs (between step 1, 2, 3)
    if (clamped >= 0.5 && clamped <= 3.5) {
      const gSubProg = Math.max(0, Math.min(2, clamped - 1));
      if (guidesSubtabsNavRef.current) {
        guidesSubtabsNavRef.current.style.setProperty('--guides-subtab-progress', gSubProg.toFixed(4));
      }
      guidesSubtabBtnRefs.current.forEach((el, idx) => {
        if (!el) return;
        const dist = Math.abs(gSubProg - idx);
        const act = Math.max(0, Math.min(1, 1 - dist));
        el.style.setProperty('--subtab-act', act.toFixed(4));
      });
    }

    // Music subtabs (between step 4, 5, 6)
    if (hasMusic && clamped >= 3.5 && clamped <= 6.5) {
      const mSubProg = Math.max(0, Math.min(2, clamped - 4));
      if (musicSubtabsNavRef.current) {
        musicSubtabsNavRef.current.style.setProperty('--music-subtab-progress', mSubProg.toFixed(4));
      }
      musicSubtabBtnRefs.current.forEach((el, idx) => {
        if (!el) return;
        const dist = Math.abs(mSubProg - idx);
        const act = Math.max(0, Math.min(1, 1 - dist));
        el.style.setProperty('--subtab-act', act.toFixed(4));
      });
    }
  }, [hasMusic, computeMainProgress]);

  const mainTabs = useMemo(() => {
    const tabs: { id: 'shelf' | 'guides' | 'music' | 'favorites' | 'activity' | 'stats'; label: string; color: string; step: number }[] = [
      { id: 'shelf', label: language === 'es' ? 'Estantería' : 'Shelf', color: 'var(--accent-primary)', step: 0 },
      { id: 'guides', label: language === 'es' ? 'Guías' : 'Guides', color: 'var(--color-guide, #2DD4BF)', step: 1 },
    ];
    if (hasMusic) {
      tabs.push({ id: 'music', label: language === 'es' ? 'Música' : 'Music', color: 'var(--color-music, #1DB954)', step: 4 });
    }
    tabs.push({ id: 'favorites', label: language === 'es' ? 'Favoritos' : 'Favorites', color: '#F472B6', step: hasMusic ? 5 : 2 });
    tabs.push({ id: 'stats', label: language === 'es' ? 'Estadísticas' : 'Stats', color: '#38bdf8', step: hasMusic ? 6 : 3 });
    tabs.push({ id: 'activity', label: language === 'es' ? 'Actividad' : 'Activity', color: 'var(--accent-primary)', step: hasMusic ? 7 : 4 });
    return tabs;
  }, [language, hasMusic]);

  const desktopProfileIndicatorRef = useRef<HTMLDivElement | null>(null);

  const moveDesktopProfileIndicator = useCallback((targetIdx: number, instant = false) => {
    const indicator = desktopProfileIndicatorRef.current;
    const el = profileTabBtnRefs.current[targetIdx];
    const tab = mainTabs[targetIdx];
    if (!indicator || !el || !tab) return;
    if (instant) {
      indicator.style.transition = 'none';
    }
    indicator.style.transform = `translate3d(${el.offsetLeft}px, 0, 0)`;
    indicator.style.width = `${el.offsetWidth}px`;
    indicator.style.background = tab.color;
    indicator.style.opacity = '1';
    if (instant) {
      void indicator.offsetWidth;
      indicator.style.transition = 'transform 0.16s cubic-bezier(0.2, 0, 0, 1), width 0.16s cubic-bezier(0.2, 0, 0, 1), background-color 0.16s ease, opacity 0.12s ease';
    }
  }, [mainTabs]);

  useEffect(() => {
    const activeIdx = mainTabs.findIndex(t => t.id === activeProfileTab);
    const idx = activeIdx >= 0 ? activeIdx : 0;
    moveDesktopProfileIndicator(idx, false);
    const handleResize = () => moveDesktopProfileIndicator(idx, true);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [activeProfileTab, mainTabs, profile, moveDesktopProfileIndicator]);

  const isCarouselFilter = ((hasMusic ? currentProfileStep === 7 : currentProfileStep === 4) && favoritesMediaFilter === 'all');

  const [favoritesPage, setFavoritesPage] = useState(1);
  const [shelfViewMode, setShelfViewMode] = useState<'grid' | 'list'>(() => {
    try {
      const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
      const storageKey = isMobile ? 'pathd_shelf_view_mode_mobile' : 'pathd_shelf_view_mode';
      const saved = localStorage.getItem(storageKey);
      if (saved === 'list' || saved === 'grid') return saved;
      return isMobile ? 'list' : 'grid';
    } catch {
      const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
      return isMobile ? 'list' : 'grid';
    }
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [shelfSearchQuery, setShelfSearchQuery] = useState('');
  const [translatedShelfQuery, setTranslatedShelfQuery] = useState('');
  const shelfTranslationCacheRef = useRef<Record<string, string>>({});

  useEffect(() => {
    const trimmed = shelfSearchQuery.trim();
    if (trimmed.length < 3) {
      setTranslatedShelfQuery('');
      return;
    }
    const key = trimmed.toLowerCase();
    if (key in shelfTranslationCacheRef.current) {
      setTranslatedShelfQuery(shelfTranslationCacheRef.current[key]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await apiClient.get<{ translated: string | null; detected_lang: string }>('/translate/query', {
          params: { q: trimmed },
        });
        const tr = res.data?.translated || '';
        shelfTranslationCacheRef.current[key] = tr;
        if (!cancelled) {
          setTranslatedShelfQuery(tr);
        }
      } catch {
        if (!cancelled) setTranslatedShelfQuery('');
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [shelfSearchQuery]);

  useEffect(() => {
    setShelfVisibleRows(4);
  }, [mediaFilter, shelfStatusFilter, shelfSearchQuery, shelfViewMode]);
  const shelfContainerRef = useRef<HTMLDivElement>(null);
  const shelfCategoryFiltersRef = useRef<HTMLDivElement>(null);
  const favoritesCategoryFiltersRef = useRef<HTMLDivElement>(null);
  const shelfScrollRef = useRef<HTMLDivElement>(null);
  const shelfListScrollRef = useRef<HTMLDivElement>(null);
  const [canShelfScrollLeft, setCanShelfScrollLeft] = useState(false);
  const [canShelfScrollRight, setCanShelfScrollRight] = useState(false);
  const [canShelfListScrollTop, setCanShelfListScrollTop] = useState(false);
  const [canShelfListScrollBottom, setCanShelfListScrollBottom] = useState(false);
  const shelfRightScrollGraceRef = useRef<number>(0);
  const [shelfContainerWidth, setShelfContainerWidth] = useState(0);

  const guidesContainerRef = useRef<HTMLDivElement>(null);
  const [guidesContainerWidth, setGuidesContainerWidth] = useState(0);

  const createdGuidesScrollRef = useRef<HTMLDivElement>(null);
  const [canCreatedGuidesScrollLeft, setCanCreatedGuidesScrollLeft] = useState(false);
  const [canCreatedGuidesScrollRight, setCanCreatedGuidesScrollRight] = useState(false);

  const savedGuidesScrollRef = useRef<HTMLDivElement>(null);
  const [canSavedGuidesScrollLeft, setCanSavedGuidesScrollLeft] = useState(false);
  const [canSavedGuidesScrollRight, setCanSavedGuidesScrollRight] = useState(false);

  const [isFavoritesExpanded, setIsFavoritesExpanded] = useState(false);
  const [favoritesViewMode, setFavoritesViewMode] = useState<'grid' | 'list'>(() => {
    try {
      const saved = localStorage.getItem('pathd_favorites_view_mode');
      return (saved === 'list' || saved === 'grid') ? saved : 'grid';
    } catch {
      return 'grid';
    }
  });
  const favoritesContainerRef = useRef<HTMLDivElement>(null);
  const favoritesScrollRef = useRef<HTMLDivElement>(null);
  const favoritesListScrollRef = useRef<HTMLDivElement>(null);
  const [canFavoritesScrollLeft, setCanFavoritesScrollLeft] = useState(false);
  const [canFavoritesScrollRight, setCanFavoritesScrollRight] = useState(false);
  const [canFavoritesListScrollTop, setCanFavoritesListScrollTop] = useState(false);
  const [canFavoritesListScrollBottom, setCanFavoritesListScrollBottom] = useState(false);
  const [favoritesContainerWidth, setFavoritesContainerWidth] = useState(0);

  const shelfControlsWrapperRef = useRef<HTMLDivElement>(null);
  const [mobileShelfMaxHeight, setMobileShelfMaxHeight] = useState<number | null>(null);

  const updateMobileShelfHeight = useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth > 768) {
      setMobileShelfMaxHeight(null);
      return;
    }
    const vh = window.innerHeight;
    const headerH = document.querySelector<HTMLElement>('.mobile-header')?.offsetHeight || 56;
    const tabsH = profileTabsNavRef.current?.offsetHeight || 48;
    const controlsH = shelfControlsWrapperRef.current?.offsetHeight || 110;
    const bottomNavH = document.querySelector<HTMLElement>('.mobile-bottom-nav')?.offsetHeight || 60;

    // Spacing: minimal breathing room for divider line above bottom navigation bar
    const spacing = 16;
    const available = Math.max(220, vh - headerH - tabsH - controlsH - bottomNavH - spacing);
    setMobileShelfMaxHeight(available);
  }, []);

  useEffect(() => {
    updateMobileShelfHeight();
    window.addEventListener('resize', updateMobileShelfHeight);
    window.addEventListener('orientationchange', updateMobileShelfHeight);

    const observer = typeof ResizeObserver !== 'undefined' && shelfControlsWrapperRef.current
      ? new ResizeObserver(() => updateMobileShelfHeight())
      : null;

    if (observer && shelfControlsWrapperRef.current) {
      observer.observe(shelfControlsWrapperRef.current);
    }

    return () => {
      window.removeEventListener('resize', updateMobileShelfHeight);
      window.removeEventListener('orientationchange', updateMobileShelfHeight);
      if (observer) observer.disconnect();
    };
  }, [updateMobileShelfHeight, mediaFilter, shelfStatusFilter, favoritesMediaFilter, libraryItems.length, shelfSearchQuery]);

  const updateShelfScrollState = useCallback(() => {
    const el = shelfScrollRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const hasRightGrace = Date.now() < shelfRightScrollGraceRef.current;
    const canLeft = scrollLeft > 4 || hasRightGrace;
    const canRight = scrollLeft < scrollWidth - clientWidth - 4;
    setCanShelfScrollLeft(prev => (prev !== canLeft ? canLeft : prev));
    setCanShelfScrollRight(prev => (prev !== canRight ? canRight : prev));
  }, []);

  const updateShelfListScrollState = useCallback(() => {
    const el = shelfListScrollRef.current;
    if (!el) return;
    (el.style as any).webkitMaskImage = 'none';
    el.style.maskImage = 'none';
    setCanShelfListScrollTop(false);
    setCanShelfListScrollBottom(false);
  }, []);

  const updateFavoritesListScrollState = useCallback(() => {
    const el = favoritesListScrollRef.current;
    if (!el) return;
    (el.style as any).webkitMaskImage = 'none';
    el.style.maskImage = 'none';
    setCanFavoritesListScrollTop(false);
    setCanFavoritesListScrollBottom(false);
  }, []);

  const updateCreatedGuidesScrollState = useCallback(() => {
    const el = createdGuidesScrollRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const canLeft = scrollLeft > 4;
    const canRight = scrollLeft < scrollWidth - clientWidth - 4;
    setCanCreatedGuidesScrollLeft(prev => (prev !== canLeft ? canLeft : prev));
    setCanCreatedGuidesScrollRight(prev => (prev !== canRight ? canRight : prev));

    const containerWidth = guidesContainerRef.current?.clientWidth || clientWidth;
    const availableWidth = Math.max(0, containerWidth - 90);
    const maxGuidesInOneRow = Math.max(1, Math.floor((availableWidth + 16) / 276));
    const col = Math.round(scrollLeft / 276);
    const page = Math.max(1, Math.floor(col / maxGuidesInOneRow) + 1);
    setCreatedGuidesPage(prev => (prev !== page ? page : prev));
  }, []);

  const updateSavedGuidesScrollState = useCallback(() => {
    const el = savedGuidesScrollRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const canLeft = scrollLeft > 4;
    const canRight = scrollLeft < scrollWidth - clientWidth - 4;
    setCanSavedGuidesScrollLeft(prev => (prev !== canLeft ? canLeft : prev));
    setCanSavedGuidesScrollRight(prev => (prev !== canRight ? canRight : prev));

    const containerWidth = guidesContainerRef.current?.clientWidth || clientWidth;
    const availableWidth = Math.max(0, containerWidth - 90);
    const maxGuidesInOneRow = Math.max(1, Math.floor((availableWidth + 16) / 276));
    const col = Math.round(scrollLeft / 276);
    const page = Math.max(1, Math.floor(col / maxGuidesInOneRow) + 1);
    setSavedGuidesPage(prev => (prev !== page ? page : prev));
  }, []);

  const updateFavoritesScrollState = useCallback(() => {
    const el = favoritesScrollRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const canLeft = scrollLeft > 4;
    const canRight = scrollLeft < scrollWidth - clientWidth - 4;
    setCanFavoritesScrollLeft(prev => (prev !== canLeft ? canLeft : prev));
    setCanFavoritesScrollRight(prev => (prev !== canRight ? canRight : prev));

    const containerWidth = favoritesContainerRef.current?.clientWidth || clientWidth;
    const availableWidth = Math.max(0, containerWidth - 90);
    const maxVisibleInOneRow = Math.max(1, Math.floor((availableWidth + 16) / 196));
    const col = Math.round(scrollLeft / 201);
    const page = Math.max(1, Math.floor(col / maxVisibleInOneRow) + 1);
    setFavoritesPage(prev => (prev !== page ? page : prev));
  }, []);

  const shelfContinuousScroll = useContinuousScroll(shelfScrollRef, isShelfExpanded ? 360 : 300, 14, updateShelfScrollState);
  const createdContinuousScroll = useContinuousScroll(createdGuidesScrollRef, isCreatedGuidesExpanded ? 480 : 360, 14, updateCreatedGuidesScrollState);
  const savedContinuousScroll = useContinuousScroll(savedGuidesScrollRef, isSavedGuidesExpanded ? 480 : 360, 14, updateSavedGuidesScrollState);
  const favoritesContinuousScroll = useContinuousScroll(favoritesScrollRef, isFavoritesExpanded ? 360 : 300, 14, updateFavoritesScrollState);

  const handleToggleShelfExpanded = useCallback(() => {
    const el = shelfScrollRef.current;
    if (el && shelfViewMode === 'grid') {
      const currentScrollLeft = el.scrollLeft;
      const colWidth = 201; // 185px card + 16px gap
      const isExpanding = !isShelfExpanded;
      const targetScrollLeft = isExpanding
        ? Math.floor((currentScrollLeft / colWidth) / 2) * colWidth
        : Math.floor(currentScrollLeft / colWidth) * 2 * colWidth;

      setIsShelfExpanded(isExpanding);
      requestAnimationFrame(() => {
        if (shelfScrollRef.current) {
          shelfScrollRef.current.scrollLeft = targetScrollLeft;
          updateShelfScrollState();
        }
      });
    } else {
      setIsShelfExpanded(!isShelfExpanded);
    }
  }, [isShelfExpanded, shelfViewMode, updateShelfScrollState]);

  const handleToggleCreatedGuidesExpanded = useCallback(() => {
    const el = createdGuidesScrollRef.current;
    if (el) {
      const currentScrollLeft = el.scrollLeft;
      const colWidth = 276; // 260px card + 16px gap
      const isExpanding = !isCreatedGuidesExpanded;
      const targetScrollLeft = isExpanding
        ? Math.floor((currentScrollLeft / colWidth) / 2) * colWidth
        : Math.floor(currentScrollLeft / colWidth) * 2 * colWidth;

      setIsCreatedGuidesExpanded(isExpanding);
      requestAnimationFrame(() => {
        if (createdGuidesScrollRef.current) {
          createdGuidesScrollRef.current.scrollLeft = targetScrollLeft;
          updateCreatedGuidesScrollState();
        }
      });
    } else {
      setIsCreatedGuidesExpanded(!isCreatedGuidesExpanded);
    }
  }, [isCreatedGuidesExpanded, updateCreatedGuidesScrollState]);

  const handleToggleSavedGuidesExpanded = useCallback(() => {
    const el = savedGuidesScrollRef.current;
    if (el) {
      const currentScrollLeft = el.scrollLeft;
      const colWidth = 276; // 260px card + 16px gap
      const isExpanding = !isSavedGuidesExpanded;
      const targetScrollLeft = isExpanding
        ? Math.floor((currentScrollLeft / colWidth) / 2) * colWidth
        : Math.floor(currentScrollLeft / colWidth) * 2 * colWidth;

      setIsSavedGuidesExpanded(isExpanding);
      requestAnimationFrame(() => {
        if (savedGuidesScrollRef.current) {
          savedGuidesScrollRef.current.scrollLeft = targetScrollLeft;
          updateSavedGuidesScrollState();
        }
      });
    } else {
      setIsSavedGuidesExpanded(!isSavedGuidesExpanded);
    }
  }, [isSavedGuidesExpanded, updateSavedGuidesScrollState]);

  const handleToggleFavoritesExpanded = useCallback(() => {
    const el = favoritesScrollRef.current;
    if (el && favoritesViewMode === 'grid') {
      const currentScrollLeft = el.scrollLeft;
      const colWidth = 201; // 185px card + 16px gap
      const isExpanding = !isFavoritesExpanded;
      const targetScrollLeft = isExpanding
        ? Math.floor((currentScrollLeft / colWidth) / 2) * colWidth
        : Math.floor(currentScrollLeft / colWidth) * 2 * colWidth;

      setIsFavoritesExpanded(isExpanding);
      requestAnimationFrame(() => {
        if (favoritesScrollRef.current) {
          favoritesScrollRef.current.scrollLeft = targetScrollLeft;
          updateFavoritesScrollState();
        }
      });
    } else {
      setIsFavoritesExpanded(!isFavoritesExpanded);
    }
  }, [isFavoritesExpanded, favoritesViewMode, updateFavoritesScrollState]);

  const handleSetFavoritesViewMode = useCallback((newMode: 'grid' | 'list') => {
    if (newMode === favoritesViewMode) return;

    let targetIndex = 0;
    if (favoritesViewMode === 'grid') {
      const el = favoritesScrollRef.current;
      if (el) {
        const sl = el.scrollLeft;
        const colWidth = 201; // 185px + 16px
        if (!isFavoritesExpanded) {
          targetIndex = Math.max(0, Math.round(sl / colWidth));
        } else {
          const col = Math.max(0, Math.floor(sl / colWidth));
          targetIndex = col * 2;
        }
      }
    } else {
      const listEl = favoritesListScrollRef.current;
      if (listEl) {
        const st = listEl.scrollTop;
        const children = Array.from(listEl.children) as HTMLElement[];
        if (children.length > 0) {
          let found = 0;
          for (let i = 0; i < children.length; i++) {
            if (children[i].offsetTop + children[i].offsetHeight / 2 >= st) {
              found = i;
              break;
            }
          }
          targetIndex = found;
        } else {
          targetIndex = Math.max(0, Math.round(st / 78));
        }
      }
    }

    setFavoritesViewMode(newMode);
    try { localStorage.setItem('pathd_favorites_view_mode', newMode); } catch {}

    requestAnimationFrame(() => {
      if (newMode === 'list') {
        const listEl = favoritesListScrollRef.current;
        if (listEl) {
          const children = listEl.children;
          if (children && children.length > 0 && children[targetIndex]) {
            const firstChild = children[0] as HTMLElement;
            const targetChild = children[targetIndex] as HTMLElement;
            listEl.scrollTop = targetChild.offsetTop - firstChild.offsetTop;
          } else {
            listEl.scrollTop = targetIndex * 78;
          }
        }
      } else {
        const el = favoritesScrollRef.current;
        if (el) {
          const colWidth = 201;
          const targetScrollLeft = isFavoritesExpanded
            ? Math.floor(targetIndex / 2) * colWidth
            : targetIndex * colWidth;
          el.scrollLeft = targetScrollLeft;
          updateFavoritesScrollState();
        }
      }
    });
  }, [favoritesViewMode, isFavoritesExpanded, updateFavoritesScrollState]);

  const handleSetShelfViewMode = useCallback((newMode: 'grid' | 'list') => {
    if (newMode === shelfViewMode) return;

    let targetIndex = 0;
    if (shelfViewMode === 'grid') {
      // Transitioning Grid -> List: find leftmost visible item
      const el = shelfScrollRef.current;
      if (el) {
        const sl = el.scrollLeft;
        const colWidth = 201; // 185px + 16px
        if (!isShelfExpanded) {
          targetIndex = Math.max(0, Math.round(sl / colWidth));
        } else {
          const col = Math.max(0, Math.floor(sl / colWidth));
          targetIndex = col * 2;
        }
      }
    } else {
      // Transitioning List -> Grid: find topmost visible item
      const listEl = shelfListScrollRef.current;
      if (listEl) {
        const st = listEl.scrollTop;
        const children = Array.from(listEl.children) as HTMLElement[];
        if (children.length > 0) {
          let found = 0;
          for (let i = 0; i < children.length; i++) {
            if (children[i].offsetTop + children[i].offsetHeight / 2 >= st) {
              found = i;
              break;
            }
          }
          targetIndex = found;
        } else {
          targetIndex = Math.max(0, Math.round(st / 78));
        }
      }
    }

    setShelfViewMode(newMode);
    try {
      const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
      const storageKey = isMobile ? 'pathd_shelf_view_mode_mobile' : 'pathd_shelf_view_mode';
      localStorage.setItem(storageKey, newMode);
    } catch {}

    requestAnimationFrame(() => {
      if (newMode === 'list') {
        const listEl = shelfListScrollRef.current;
        if (listEl) {
          const children = listEl.children;
          if (children && children.length > 0 && children[targetIndex]) {
            const firstChild = children[0] as HTMLElement;
            const targetChild = children[targetIndex] as HTMLElement;
            listEl.scrollTop = targetChild.offsetTop - firstChild.offsetTop;
          } else {
            listEl.scrollTop = targetIndex * 78;
          }
        }
      } else {
        const el = shelfScrollRef.current;
        if (el) {
          const colWidth = 201;
          const targetScrollLeft = isShelfExpanded
            ? Math.floor(targetIndex / 2) * colWidth
            : targetIndex * colWidth;
          el.scrollLeft = targetScrollLeft;
          updateShelfScrollState();
        }
      }
    });
  }, [shelfViewMode, isShelfExpanded, updateShelfScrollState]);

  useEffect(() => {
    if (activeTab !== 'shelf') return;
    const el = shelfScrollRef.current;
    if (!el) return;
    updateShelfScrollState();
    const raf = requestAnimationFrame(updateShelfScrollState);
    const timer1 = setTimeout(updateShelfScrollState, 50);
    const timer2 = setTimeout(updateShelfScrollState, 150);
    el.addEventListener('scroll', updateShelfScrollState, { passive: true });
    window.addEventListener('resize', updateShelfScrollState);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer1);
      clearTimeout(timer2);
      el.removeEventListener('scroll', updateShelfScrollState);
      window.removeEventListener('resize', updateShelfScrollState);
    };
  }, [updateShelfScrollState, activeTab, isShelfExpanded, shelfViewMode, libraryItems, shelfSearchQuery, mediaFilter, shelfStatusFilter]);

  useEffect(() => {
    if (activeTab !== 'shelf') return;
    const listEl = shelfListScrollRef.current;
    if (!listEl) return;
    updateShelfListScrollState();
    const raf = requestAnimationFrame(updateShelfListScrollState);
    const timer1 = setTimeout(updateShelfListScrollState, 50);
    const timer2 = setTimeout(updateShelfListScrollState, 150);
    listEl.addEventListener('scroll', updateShelfListScrollState, { passive: true });
    window.addEventListener('resize', updateShelfListScrollState);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer1);
      clearTimeout(timer2);
      listEl.removeEventListener('scroll', updateShelfListScrollState);
      window.removeEventListener('resize', updateShelfListScrollState);
    };
  }, [updateShelfListScrollState, activeTab, shelfViewMode, libraryItems, shelfSearchQuery, mediaFilter, shelfStatusFilter]);

  useEffect(() => {
    if (activeTab !== 'guides') return;
    const el = createdGuidesScrollRef.current;
    if (!el) return;
    updateCreatedGuidesScrollState();
    const raf = requestAnimationFrame(updateCreatedGuidesScrollState);
    const timer1 = setTimeout(updateCreatedGuidesScrollState, 50);
    const timer2 = setTimeout(updateCreatedGuidesScrollState, 150);
    el.addEventListener('scroll', updateCreatedGuidesScrollState, { passive: true });
    window.addEventListener('resize', updateCreatedGuidesScrollState);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer1);
      clearTimeout(timer2);
      el.removeEventListener('scroll', updateCreatedGuidesScrollState);
      window.removeEventListener('resize', updateCreatedGuidesScrollState);
    };
  }, [updateCreatedGuidesScrollState, activeTab, isCreatedGuidesExpanded, profile?.created_lists]);

  useEffect(() => {
    if (activeTab !== 'guides') return;
    const el = savedGuidesScrollRef.current;
    if (!el) return;
    updateSavedGuidesScrollState();
    const raf = requestAnimationFrame(updateSavedGuidesScrollState);
    const timer1 = setTimeout(updateSavedGuidesScrollState, 50);
    const timer2 = setTimeout(updateSavedGuidesScrollState, 150);
    el.addEventListener('scroll', updateSavedGuidesScrollState, { passive: true });
    window.addEventListener('resize', updateSavedGuidesScrollState);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer1);
      clearTimeout(timer2);
      el.removeEventListener('scroll', updateSavedGuidesScrollState);
      window.removeEventListener('resize', updateSavedGuidesScrollState);
    };
  }, [updateSavedGuidesScrollState, activeTab, isSavedGuidesExpanded, profile?.saved_lists]);



  useEffect(() => {
    const updateWidth = () => {
      if (shelfContainerRef.current) {
        setShelfContainerWidth(shelfContainerRef.current.clientWidth);
      }
      if (guidesContainerRef.current) {
        setGuidesContainerWidth(guidesContainerRef.current.clientWidth);
      }
      if (favoritesContainerRef.current) {
        setFavoritesContainerWidth(favoritesContainerRef.current.clientWidth);
      }
    };
    updateWidth();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.contentRect.width > 0) {
            if (entry.target === shelfContainerRef.current) {
              setShelfContainerWidth(entry.contentRect.width);
            }
            if (entry.target === guidesContainerRef.current) {
              setGuidesContainerWidth(entry.contentRect.width);
            }
            if (entry.target === favoritesContainerRef.current) {
              setFavoritesContainerWidth(entry.contentRect.width);
            }
          }
        }
      });
      if (shelfContainerRef.current) ro.observe(shelfContainerRef.current);
      if (guidesContainerRef.current) ro.observe(guidesContainerRef.current);
      if (favoritesContainerRef.current) ro.observe(favoritesContainerRef.current);
      return () => ro.disconnect();
    } else {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }
  }, []);

  // Overlay modal states for shelf items details
  const [selectedItem, setSelectedItem] = useState<any | null>(null);
  const [seriesEndedMap, setSeriesEndedMap] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem('pathd_series_ended_map_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  });

  const prevProfileLangRef = useRef(language);
  useEffect(() => {
    if (prevProfileLangRef.current === language) return;
    prevProfileLangRef.current = language;
    try {
      sessionStorage.removeItem('pathd_me_cache');
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith('pathd_user_cache_')) sessionStorage.removeItem(k);
      }
    } catch {}
    window.dispatchEvent(new Event('library-updated'));
  }, [language]);
  const [seriesEpisodesMap, setSeriesEpisodesMap] = useState<Record<string, any[]>>({});
                        
  // Favorites state (local highlight mock for UX polish)
  const [favorites, setFavorites] = useState<LibraryItem[]>(() => {
    if (!targetUserIdentifier) {
      try {
        const cached = sessionStorage.getItem('pathd_lib_cache');
        return cached ? JSON.parse(cached).filter((i: LibraryItem) => i.is_favorite) : [];
      } catch { return []; }
    } else {
      try {
        const cached = sessionStorage.getItem(`pathd_user_lib_${targetUserIdentifier.toLowerCase()}`);
        return cached ? JSON.parse(cached).filter((i: LibraryItem) => i.is_favorite) : [];
      } catch { return []; }
    }
  });

  // Only display extra favorites beyond 1-per-category if user has active Pro, sorted by custom order then newest
  // Note: music items are strictly excluded while music integration is paused
  const displayedFavorites = React.useMemo(() => {
    const validFavorites = favorites.filter(item => item.item_type !== 'music' && !item.external_id?.startsWith('artist:'));
    // Sort first by user's explicit favorite_order / recency so downgrades always keep their #1 favorite per category
    const sorted = [...validFavorites].sort((a, b) => {
      const orderA = a.favorite_order ?? 0;
      const orderB = b.favorite_order ?? 0;
      if (orderA !== orderB) {
        return orderA - orderB;
      }
      const timeA = a.favorited_at ? new Date(a.favorited_at).getTime() : new Date(a.updated_at || a.completed_at || a.created_at || 0).getTime();
      const timeB = b.favorited_at ? new Date(b.favorited_at).getTime() : new Date(b.updated_at || b.completed_at || b.created_at || 0).getTime();
      return timeB - timeA;
    });

    const targetOwner = profile || currentUser;
    const categoryCounts: Record<string, number> = {};
    return sorted.filter(item => {
      const type = item.item_type;
      const maxForCat = getMaxFavoritesForCategory(targetOwner, type);
      const count = categoryCounts[type] || 0;
      if (count < maxForCat) {
        categoryCounts[type] = count + 1;
        return true;
      }
      return false;
    });
  }, [favorites, profile, currentUser]);

  useLayoutEffect(() => {
    const container =
      activeProfileTab === 'shelf'
        ? shelfCategoryFiltersRef.current
        : activeProfileTab === 'favorites'
        ? favoritesCategoryFiltersRef.current
        : null;
    if (!container) return;

    const updateCompactMode = () => {
      container.classList.remove('profile-category-filters-compact');
      const buttons = container.querySelectorAll<HTMLElement>('.profile-category-tab');
      if (buttons.length === 0) return;

      const rowTops: number[] = [];
      buttons.forEach((btn) => {
        const top = btn.offsetTop;
        if (!rowTops.some((r) => Math.abs(r - top) <= 4)) {
          rowTops.push(top);
        }
      });

      if (rowTops.length >= 3) {
        container.classList.add('profile-category-filters-compact');
      }
    };

    updateCompactMode();

    let lastWidth = container.clientWidth;
    const ro = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect?.width ?? container.clientWidth;
      if (Math.abs(nextWidth - lastWidth) > 1) {
        lastWidth = nextWidth;
        updateCompactMode();
      }
    });
    ro.observe(container);

    return () => ro.disconnect();
  }, [
    activeProfileTab,
    libraryItems.length,
    displayedFavorites.length,
    language,
    profile?.category_order,
    currentUser?.category_order,
  ]);

  // Favorites Drag and Drop reordering states & edge scroller
  interface FavPointerDrag {
    item: LibraryItem;
    sourceIndex: number;
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    isDragging: boolean;
    pointerType?: string;
  }

  const [favPointerDrag, setFavPointerDrag] = useState<FavPointerDrag | null>(null);
  const favPointerDragRef = useRef<FavPointerDrag | null>(null);
  favPointerDragRef.current = favPointerDrag;

  const favDragPreviewRef = useRef<HTMLDivElement | null>(null);
  const favMoveRafRef = useRef<number | null>(null);
  const favLatestPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const [favDragOverIndex, setFavDragOverIndex] = useState<number | null>(null);
  const favDragOverIndexRef = useRef<number | null>(null);
  favDragOverIndexRef.current = favDragOverIndex;

  const favJustDraggedRef = useRef<boolean>(false);
  const favEdgeScrollRafRef = useRef<number | null>(null);
  const favEdgeScrollVelocityRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const favEdgeScrollLastTsRef = useRef<number>(0);
  const favDropIndicatorElRef = useRef<HTMLElement | null>(null);
  const favUpdateDropTargetRef = useRef<((x: number, y: number) => void) | null>(null);
  const favLongPressTimerRef = useRef<any>(null);
  const [favActiveTouchCardId, setFavActiveTouchCardId] = useState<number | null>(null);

  const clearFavDropIndicator = useCallback(() => {
    const el = favDropIndicatorElRef.current;
    if (el) {
      el.classList.remove('fav-drop-before', 'fav-drop-after');
      favDropIndicatorElRef.current = null;
    }
  }, []);

  const clearFavLongPressTimer = useCallback(() => {
    if (favLongPressTimerRef.current) {
      clearTimeout(favLongPressTimerRef.current);
      favLongPressTimerRef.current = null;
    }
  }, []);

  const closeMobileReorderToast = useCallback(() => {
    if (mobileToastTimerRef.current) {
      clearTimeout(mobileToastTimerRef.current);
      mobileToastTimerRef.current = null;
    }
    setShowMobileReorderToast(false);
    setMobileToastDragX(0);
    setIsMobileToastDragging(false);
  }, []);

  const triggerMobileReorderToast = useCallback(() => {
    if (mobileToastTimerRef.current) {
      clearTimeout(mobileToastTimerRef.current);
    }
    setMobileToastDragX(0);
    setIsMobileToastDragging(false);
    setShowMobileReorderToast(true);
    mobileToastTimerRef.current = setTimeout(() => {
      closeMobileReorderToast();
    }, 4500);
  }, [closeMobileReorderToast]);

  const stopFavEdgeScroll = useCallback(() => {
    favEdgeScrollVelocityRef.current = { dx: 0, dy: 0 };
    if (favEdgeScrollRafRef.current !== null) {
      window.cancelAnimationFrame(favEdgeScrollRafRef.current);
      favEdgeScrollRafRef.current = null;
    }
  }, []);

  const ensureFavEdgeScrollLoop = useCallback(() => {
    if (favEdgeScrollRafRef.current !== null) return;
    favEdgeScrollLastTsRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - favEdgeScrollLastTsRef.current) / 1000));
      favEdgeScrollLastTsRef.current = now;
      const { dx, dy } = favEdgeScrollVelocityRef.current;
      if (dx === 0 && dy === 0) {
        favEdgeScrollRafRef.current = null;
        return;
      }
      if (dy !== 0) {
        window.scrollBy(0, dy * dt);
        favUpdateDropTargetRef.current?.(favLatestPointerRef.current.x, favLatestPointerRef.current.y);
      }
      if (dx !== 0 && favoritesScrollRef.current) {
        favoritesScrollRef.current.scrollLeft += dx * dt;
        updateFavoritesScrollState();
      }
      favEdgeScrollRafRef.current = window.requestAnimationFrame(tick);
    };
    favEdgeScrollRafRef.current = window.requestAnimationFrame(tick);
  }, [updateFavoritesScrollState]);

  const handleFavEdgeScrollCheck = useCallback((clientX: number, clientY: number) => {
    const isListRendered = Boolean(favoritesListScrollRef.current);
    if (isListRendered) {
      const stickyEl = profileStickyHeaderRef.current;
      const stickyBottom = stickyEl ? Math.max(56, stickyEl.getBoundingClientRect().bottom) : 110;
      const navEl = document.querySelector<HTMLElement>('.mobile-bottom-nav');
      const navTop = navEl ? navEl.getBoundingClientRect().top : window.innerHeight;
      const edgeBand = 96;
      let topZone = stickyBottom + edgeBand;
      let bottomZone = navTop - edgeBand;

      if (topZone > bottomZone - 40) {
        const mid = (stickyBottom + navTop) / 2;
        topZone = mid - 20;
        bottomZone = mid + 20;
      }

      if (clientY < topZone) {
        const ratio = Math.min(1, Math.max(0, (topZone - clientY) / edgeBand));
        const dy = -(240 + ratio * 620);
        favEdgeScrollVelocityRef.current = { dx: 0, dy };
        ensureFavEdgeScrollLoop();
      } else if (clientY > bottomZone) {
        const ratio = Math.min(1, Math.max(0, (clientY - bottomZone) / edgeBand));
        const dy = 240 + ratio * 620;
        favEdgeScrollVelocityRef.current = { dx: 0, dy };
        ensureFavEdgeScrollLoop();
      } else {
        stopFavEdgeScroll();
      }
    } else {
      const el = favoritesScrollRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const edgeZone = 80;

      if (clientX < rect.left + edgeZone && clientX >= rect.left - 40) {
        const ratio = Math.min(1, Math.max(0, ((rect.left + edgeZone) - clientX) / edgeZone));
        favEdgeScrollVelocityRef.current = { dx: -(240 + ratio * 520), dy: 0 };
        ensureFavEdgeScrollLoop();
      } else if (clientX > rect.right - edgeZone && clientX <= rect.right + 40) {
        const ratio = Math.min(1, Math.max(0, (clientX - (rect.right - edgeZone)) / edgeZone));
        favEdgeScrollVelocityRef.current = { dx: 240 + ratio * 520, dy: 0 };
        ensureFavEdgeScrollLoop();
      } else {
        stopFavEdgeScroll();
      }
    }
  }, [ensureFavEdgeScrollLoop, stopFavEdgeScroll]);

  useEffect(() => {
    if (!favPointerDrag) return;

    const updateDropTarget = (px: number, py: number) => {
      const currentDrag = favPointerDragRef.current;
      if (!currentDrag || !currentDrag.isDragging) return;

      const isListRendered = Boolean(favoritesListScrollRef.current);
      const container = isListRendered ? favoritesListScrollRef.current : favoritesScrollRef.current;
      if (!container) return;

      const cards = Array.from(container.querySelectorAll<HTMLElement>('[data-fav-card-idx]'));
      if (cards.length === 0) return;

      let closestCard: HTMLElement | null = null;
      let closestIdx = -1;
      let closestDist = Infinity;
      let insertBefore = true;

      for (const card of cards) {
        const cardIdx = parseInt(card.getAttribute('data-fav-card-idx') || '0', 10);
        const rect = card.getBoundingClientRect();

        if (isListRendered) {
          const centerY = rect.top + rect.height / 2;
          const d = Math.abs(py - centerY);
          if (d < closestDist) {
            closestDist = d;
            closestIdx = cardIdx;
            closestCard = card;
            insertBefore = py < centerY;
          }
        } else {
          const centerX = rect.left + rect.width / 2;
          const centerY = rect.top + rect.height / 2;
          const d = Math.hypot(px - centerX, py - centerY);
          if (d < closestDist) {
            closestDist = d;
            closestIdx = cardIdx;
            closestCard = card;
            insertBefore = px < centerX;
          }
        }
      }

      if (closestIdx === -1) return;

      const targetIdx = insertBefore ? closestIdx : closestIdx + 1;
      if (isListRendered) {
        // Zero React re-renders during list drag: update ref + DOM class directly
        favDragOverIndexRef.current = targetIdx;
        clearFavDropIndicator();
        if (closestCard && targetIdx !== currentDrag.sourceIndex && targetIdx !== currentDrag.sourceIndex + 1) {
          closestCard.classList.add(insertBefore ? 'fav-drop-before' : 'fav-drop-after');
          favDropIndicatorElRef.current = closestCard;
        }
      } else {
        setFavDragOverIndex(prev => (prev === targetIdx ? prev : targetIdx));
      }
    };

    favUpdateDropTargetRef.current = updateDropTarget;

    const updateDragPosition = (x: number, y: number) => {
      const currentDrag = favPointerDragRef.current;
      if (!currentDrag) return;

      favLatestPointerRef.current = { x, y };
      currentDrag.currentX = x;
      currentDrag.currentY = y;

      if (favMoveRafRef.current === null) {
        favMoveRafRef.current = window.requestAnimationFrame(() => {
          favMoveRafRef.current = null;
          const { x: px, y: py } = favLatestPointerRef.current;
          if (favDragPreviewRef.current) {
            favDragPreviewRef.current.style.transform = `translate3d(${px + 14}px, ${py + 14}px, 0) scale(1.03)`;
          }

          handleFavEdgeScrollCheck(px, py);
          updateDropTarget(px, py);
        });
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      const currentDrag = favPointerDragRef.current;
      if (!currentDrag) return;
      const touch = e.touches[0];
      if (!touch) return;

      if (currentDrag.pointerType === 'touch' && !currentDrag.isDragging) {
        const dist = Math.hypot(touch.clientX - currentDrag.startX, touch.clientY - currentDrag.startY);
        if (dist > 10) {
          clearFavLongPressTimer();
          setFavActiveTouchCardId(null);
          setFavPointerDrag(null);
        }
        return;
      }

      if (currentDrag.isDragging) {
        if (e.cancelable) {
          e.preventDefault();
        }
        e.stopPropagation();
        updateDragPosition(touch.clientX, touch.clientY);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const currentDrag = favPointerDragRef.current;
      if (!currentDrag) return;

      const dist = Math.hypot(e.clientX - currentDrag.startX, e.clientY - currentDrag.startY);

      // For touch pointers, if movement exceeds 10px before long press completes, cancel the drag
      if (currentDrag.pointerType === 'touch') {
        if (!currentDrag.isDragging) {
          if (dist > 10) {
            clearFavLongPressTimer();
            setFavActiveTouchCardId(null);
            setFavPointerDrag(null);
          }
          return;
        }
        updateDragPosition(e.clientX, e.clientY);
        return;
      }

      const wasDragging = currentDrag.isDragging;
      const isDraggingNow = wasDragging || dist > 6;

      if (isDraggingNow) {
        // Only trigger React state and body style changes ONCE on drag start (zero re-renders per pixel)
        if (!wasDragging) {
          favJustDraggedRef.current = true;
          document.body.style.userSelect = 'none';
          document.body.style.cursor = 'grabbing';
          currentDrag.isDragging = true;
          setFavPointerDrag(prev => prev ? {
            ...prev,
            currentX: e.clientX,
            currentY: e.clientY,
            isDragging: true
          } : null);
        }

        updateDragPosition(e.clientX, e.clientY);
      }
    };

    const handlePointerCancel = () => {
      const currentDrag = favPointerDragRef.current;
      // On touch devices, browsers often emit pointercancel during a long-press drag;
      // let touchmove/touchend/touchcancel drive the gesture instead.
      if (currentDrag?.pointerType === 'touch' && currentDrag?.isDragging) {
        return;
      }
      handlePointerUp();
    };

    const handlePointerUp = () => {
      if (favMoveRafRef.current !== null) {
        window.cancelAnimationFrame(favMoveRafRef.current);
        favMoveRafRef.current = null;
      }
      clearFavLongPressTimer();
      clearFavDropIndicator();
      setFavActiveTouchCardId(null);
      stopFavEdgeScroll();
      document.body.style.overflow = '';
      const currentDrag = favPointerDragRef.current;
      const targetOverIdx = favDragOverIndexRef.current;

      if (currentDrag && currentDrag.isDragging && targetOverIdx !== null) {
        let finalTargetIdx = targetOverIdx;
        if (currentDrag.sourceIndex < finalTargetIdx) {
          finalTargetIdx -= 1;
        }

        if (finalTargetIdx !== currentDrag.sourceIndex) {
          const reordered = [...displayedFavorites];
          const [moved] = reordered.splice(currentDrag.sourceIndex, 1);
          reordered.splice(Math.max(0, Math.min(finalTargetIdx, reordered.length)), 0, moved);

          const updated = reordered.map((item, index) => ({
            ...item,
            favorite_order: index
          }));

          setFavorites(updated);
          setLibraryItems(prev => prev.map(li => {
            const f = updated.find(u => u.id === li.id);
            return f ? { ...li, favorite_order: f.favorite_order } : li;
          }));

          try {
            if (!targetUserIdentifier) {
              sessionStorage.setItem('pathd_lib_cache', JSON.stringify(
                (libraryItems || []).map(li => {
                  const f = updated.find(u => u.id === li.id);
                  return f ? { ...li, favorite_order: f.favorite_order } : li;
                })
              ));
            }
          } catch {}

          const item_ids = updated.map(item => item.id);
          apiClient.put('/library/favorites/reorder', { item_ids }).catch(err => {
            console.error('Failed to save favorites order', err);
          });
        }
      }

      setTimeout(() => {
        favJustDraggedRef.current = false;
      }, 120);

      setFavPointerDrag(null);
      setFavDragOverIndex(null);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    window.addEventListener('touchmove', handleTouchMove, { capture: true, passive: false });
    window.addEventListener('touchend', handlePointerUp, { capture: true });
    window.addEventListener('touchcancel', handlePointerUp, { capture: true });
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);

    return () => {
      if (favMoveRafRef.current !== null) {
        window.cancelAnimationFrame(favMoveRafRef.current);
        favMoveRafRef.current = null;
      }
      clearFavLongPressTimer();
      clearFavDropIndicator();
      favUpdateDropTargetRef.current = null;
      setFavActiveTouchCardId(null);
      document.body.style.overflow = '';
      window.removeEventListener('touchmove', handleTouchMove, { capture: true });
      window.removeEventListener('touchend', handlePointerUp, { capture: true });
      window.removeEventListener('touchcancel', handlePointerUp, { capture: true });
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      stopFavEdgeScroll();
    };
  }, [favPointerDrag !== null, displayedFavorites, libraryItems, targetUserIdentifier, stopFavEdgeScroll, handleFavEdgeScrollCheck, clearFavLongPressTimer, clearFavDropIndicator]);

  useEffect(() => {
    if (activeTab !== 'favorites') return;
    const el = favoritesScrollRef.current;
    if (!el) return;
    updateFavoritesScrollState();
    const raf = requestAnimationFrame(updateFavoritesScrollState);
    const timer1 = setTimeout(updateFavoritesScrollState, 50);
    const timer2 = setTimeout(updateFavoritesScrollState, 150);
    el.addEventListener('scroll', updateFavoritesScrollState, { passive: true });
    window.addEventListener('resize', updateFavoritesScrollState);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        updateFavoritesScrollState();
      });
      resizeObserver.observe(el);
      if (favoritesContainerRef.current) {
        resizeObserver.observe(favoritesContainerRef.current);
      }
    }

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer1);
      clearTimeout(timer2);
      el.removeEventListener('scroll', updateFavoritesScrollState);
      window.removeEventListener('resize', updateFavoritesScrollState);
      if (resizeObserver) resizeObserver.disconnect();
    };
  }, [updateFavoritesScrollState, activeTab, isFavoritesExpanded, favoritesViewMode, displayedFavorites, favoritesMediaFilter]);

  useEffect(() => {
    if (activeTab !== 'favorites') return;
    const listEl = favoritesListScrollRef.current;
    if (!listEl) return;
    updateFavoritesListScrollState();
    const raf = requestAnimationFrame(updateFavoritesListScrollState);
    const timer1 = setTimeout(updateFavoritesListScrollState, 50);
    const timer2 = setTimeout(updateFavoritesListScrollState, 150);
    listEl.addEventListener('scroll', updateFavoritesListScrollState, { passive: true });
    window.addEventListener('resize', updateFavoritesListScrollState);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer1);
      clearTimeout(timer2);
      listEl.removeEventListener('scroll', updateFavoritesListScrollState);
      window.removeEventListener('resize', updateFavoritesListScrollState);
    };
  }, [updateFavoritesListScrollState, activeTab, favoritesViewMode, displayedFavorites, favoritesMediaFilter]);

  // Last.fm states
  const [nowPlaying, setNowPlaying] = useState<any>(null);
  const [topAlbums, setTopAlbums] = useState<any[]>([]);

  // Sync state if URL searchParams change externally (e.g. back/forward navigation)
  useEffect(() => {
    if (activeTab === 'music') {
      const typeInUrl = searchParams.get('type');
      if (typeInUrl && validMusicTypes.includes(typeInUrl as any)) {
        setMusicType(typeInUrl as 'artists' | 'albums' | 'tracks');
      } else if (!typeInUrl) {
        setMusicType('artists');
      }

      const periodInUrl = (effectiveSearchParams || searchParams).get('period');
      if (periodInUrl && validMusicPeriods.includes(periodInUrl as any)) {
        setMusicPeriod(periodInUrl as '7day' | '1month' | 'overall');
      } else if (!periodInUrl) {
        setMusicPeriod('7day');
      }
    }
  }, [effectiveSearchParams, searchParams, activeTab]);

  const handleMusicTypeChange = (newType: 'artists' | 'albums' | 'tracks') => {
    setMusicType(newType);
    const newParams = new URLSearchParams(effectiveSearchParams || searchParams);
    if (newType === 'artists') {
      newParams.delete('type');
    } else {
      newParams.set('type', newType);
    }
    setSearchParams(newParams);
  };

  const handleMusicPeriodChange = (newPeriod: '7day' | '1month' | 'overall') => {
    setMusicPeriod(newPeriod);
    const newParams = new URLSearchParams(effectiveSearchParams || searchParams);
    if (newPeriod === '7day') {
      newParams.delete('period');
    } else {
      newParams.set('period', newPeriod);
    }
    setSearchParams(newParams);
  };
  const [musicItems, setMusicItems] = useState<any[]>([]);
  const [musicMap, setMusicMap] = useState<Record<'artists' | 'albums' | 'tracks', any[]>>({
    artists: [],
    albums: [],
    tracks: []
  });
  const [musicLoadingMap, setMusicLoadingMap] = useState<Record<'artists' | 'albums' | 'tracks', boolean>>({
    artists: false,
    albums: false,
    tracks: false
  });
  const [isMusicDataLoading, setIsMusicDataLoading] = useState<boolean>(false);
  const [isConnectingLastFm, setIsConnectingLastFm] = useState(false);
  const [isLastFmLoading, setIsLastFmLoading] = useState<boolean>(false);
  const [lastFmTokenInput, setLastFmTokenInput] = useState('');
  const [musicDetailsModal, setMusicDetailsModal] = useState<{
    isOpen: boolean;
    type: 'artist' | 'album' | 'track';
    artist: string;
    name?: string;
    image?: string;
  }>({
    isOpen: false,
    type: 'track',
    artist: ''
  });

  // Followers & Following floating modal states
  const [showFollowModal, setShowFollowModal] = useState(false);
  const [followModalTab, setFollowModalTab] = useState<'followers' | 'following'>('followers');
  const [followersList, setFollowersList] = useState<UserProfile[]>([]);
  const [followingList, setFollowingList] = useState<UserProfile[]>([]);
  const [followListLoading, setFollowListLoading] = useState(false);
  const followModalPushedHistoryRef = useRef(false);

  const handleOpenFollowModal = async (initialTab: 'followers' | 'following', pushHistory: boolean = true) => {
    setFollowModalTab(initialTab);
    setShowFollowModal(true);
    if (pushHistory && typeof window !== 'undefined' && !followModalPushedHistoryRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), followListModal: initialTab },
        '',
        window.location.href
      );
      followModalPushedHistoryRef.current = true;
    }
    setFollowListLoading(true);
    try {
      const myId = currentUser?.id || profile?.id;
      const [followersRes, followingRes] = await Promise.all([
        apiClient.get(`/social/users/${myId}/followers`),
        apiClient.get(`/social/users/${myId}/following`)
      ]);
      setFollowersList(followersRes.data);
      setFollowingList(followingRes.data);
    } catch (err) {
      console.error('Failed to load followers/following', err);
    } finally {
      setFollowListLoading(false);
    }
  };

  const closeFollowModal = (useBack: boolean = true) => {
    setShowFollowModal(false);
    if (typeof window !== 'undefined') {
      if (followModalPushedHistoryRef.current && window.history.state?.followListModal) {
        followModalPushedHistoryRef.current = false;
        if (useBack) {
          window.history.back();
        } else {
          const nextState = { ...(window.history.state || {}) };
          delete nextState.followListModal;
          window.history.replaceState(nextState, '', window.location.href);
        }
      }
    }
  };

  const handleChangeFollowModalTab = (newTab: 'followers' | 'following') => {
    setFollowModalTab(newTab);
    if (typeof window !== 'undefined' && window.history.state?.followListModal) {
      window.history.replaceState(
        { ...(window.history.state || {}), followListModal: newTab },
        '',
        window.location.href
      );
    }
  };

  // Sync follow modal with browser Back button without polluting URL
  useEffect(() => {
    const handlePopState = () => {
      const stateTab = window.history.state?.followListModal;
      if (stateTab === 'followers' || stateTab === 'following') {
        followModalPushedHistoryRef.current = true;
        setFollowModalTab(stateTab);
        setShowFollowModal(true);
      } else {
        followModalPushedHistoryRef.current = false;
        setShowFollowModal(false);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleToggleFollowUserInModal = async (targetUser: UserProfile) => {
    try {
      const res = await apiClient.post(`/social/users/${targetUser.id}/follow`);
      const isNowFollowing = res.data.following;

      // Update in followers list
      setFollowersList(prev => prev.map(u => u.id === targetUser.id ? { ...u, is_following: isNowFollowing } : u));

      // Update in following list
      if (!isNowFollowing) {
        setFollowingList(prev => prev.filter(u => u.id !== targetUser.id));
      } else {
        setFollowingList(prev => {
          if (prev.some(u => u.id === targetUser.id)) {
            return prev.map(u => u.id === targetUser.id ? { ...u, is_following: true } : u);
          }
          return [...prev, { ...targetUser, is_following: true }];
        });
      }

      // Update profile following count
      setProfile(prev => prev ? {
        ...prev,
        following_count: Math.max(0, (prev.following_count || 0) + (isNowFollowing ? 1 : -1))
      } : null);
    } catch (err: any) {
      console.error('Failed to toggle follow in modal', err);
    }
  };

  const handleToggleFollowProfileUser = async () => {
    if (!profile) return;
    try {
      const res = await apiClient.post(`/social/users/${profile.id}/follow`);
      const isNowFollowing = Boolean(res.data.following);
      const isNowRequested = Boolean(res.data.requested);

      setProfile(prev => prev ? {
        ...prev,
        is_following: isNowFollowing,
        follow_request_pending: isNowRequested,
        followers_count: Math.max(0, (prev.followers_count || 0) + (isNowFollowing ? 1 : (prev.is_following ? -1 : 0)))
      } : null);

      if (isNowRequested) {
        showSuccessMessage(language === 'es' ? 'Solicitud de seguimiento enviada.' : 'Follow request sent.');
      } else if (isNowFollowing) {
        showSuccessMessage(language === 'es' ? 'Comenzaste a seguir a este usuario.' : 'Started following this user.');
      } else {
        showSuccessMessage(language === 'es' ? 'Dejaste de seguir o cancelaste la solicitud.' : 'Unfollowed or cancelled request.');
      }
    } catch (err: any) {
      showErrorMessage(err, language === 'es' ? 'No se pudo actualizar el seguimiento.' : 'Could not update follow status.');
    }
  };

  const formatDate = (date: Date) => {
    return date.toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  };

  useEffect(() => {
    setShowFollowModal(false);

    // Populate from cache immediately if available to eliminate layout shift / loading delays
    if (targetUserIdentifier) {
      try {
        const cachedUser = sessionStorage.getItem(`pathd_user_cache_${targetUserIdentifier.toLowerCase()}`);
        const cachedLib = sessionStorage.getItem(`pathd_user_lib_${targetUserIdentifier.toLowerCase()}`);
        const cachedAct = sessionStorage.getItem(`pathd_user_act_${targetUserIdentifier.toLowerCase()}`);
        const cachedNp = sessionStorage.getItem(`pathd_user_np_${targetUserIdentifier.toLowerCase()}`);
        if (cachedUser) {
          const parsedUser = JSON.parse(cachedUser);
          setProfile(parsedUser);
          if (cachedLib) {
            const parsedLib = JSON.parse(cachedLib);
            setLibraryItems(parsedLib);
            setFavorites(parsedLib.filter((i: LibraryItem) => i.is_favorite));
          }
          if (cachedAct) {
            try { setActivities(JSON.parse(cachedAct)); } catch {}
          }
          if (cachedNp) {
            try { setNowPlaying(JSON.parse(cachedNp)); } catch {}
          }
          setLoading(false);
        } else {
          setProfile(null);
          setLibraryItems([]);
          setFavorites([]);
          setActivities([]);
          setNowPlaying(null);
          setLoading(true);
        }
      } catch {
        setLoading(true);
      }
    } else {
      try {
        const cachedMe = sessionStorage.getItem('pathd_me_cache');
        const cachedLib = sessionStorage.getItem('pathd_lib_cache');
        const cachedAct = sessionStorage.getItem('pathd_act_cache');
        const cachedNp = sessionStorage.getItem('pathd_np_cache');
        if (cachedMe) {
          const parsedMe = JSON.parse(cachedMe);
          setProfile(parsedMe);
          if (cachedLib) {
            const parsedLib = JSON.parse(cachedLib);
            setLibraryItems(parsedLib);
            setFavorites(parsedLib.filter((i: LibraryItem) => i.is_favorite));
          }
          if (cachedAct) {
            try { setActivities(JSON.parse(cachedAct)); } catch {}
          }
          if (cachedNp) {
            try { setNowPlaying(JSON.parse(cachedNp)); } catch {}
          }
          setLoading(false);
        } else {
          setProfile(null);
          setLibraryItems([]);
          setFavorites([]);
          setActivities([]);
          setNowPlaying(null);
          setLoading(true);
        }
      } catch {
        setLoading(true);
      }
    }

    fetchProfileAndLibrary();

    const fetchActivitiesFast = async () => {
      try {
        const targetId = userIdParam || profile?.id;
        const actUrl = targetId ? `/users/${targetId}/activity` : '/users/me/activity';
        const res = await apiClient.get(actUrl);
        if (Array.isArray(res.data)) {
          setActivities(res.data);
          try {
            sessionStorage.setItem(targetId ? `pathd_user_act_${targetId}` : 'pathd_act_cache', JSON.stringify(res.data));
          } catch (_) {}
        }
      } catch (_) {}
    };

    const handleProfileUpdate = (e?: any) => {
      // 1. Instantly update shelf in React state from event detail or cache
      const detail = (e as CustomEvent)?.detail;
      const deletedId = detail?.deletedId;
      const deletedExternalId = detail?.deletedExternalId;
      if (deletedId || deletedExternalId) {
        setLibraryItems(prev => prev.filter(i => {
          if (deletedId && i.id === deletedId) return false;
          if (deletedExternalId && i.external_id === deletedExternalId) return false;
          return true;
        }));
        setFavorites(prev => prev.filter(i => {
          if (deletedId && i.id === deletedId) return false;
          if (deletedExternalId && i.external_id === deletedExternalId) return false;
          return true;
        }));
        fetchActivitiesFast();
        return;
      }

      const updatedItem = detail?.item;
      if (updatedItem && isOwnProfile) {
        if (!updatedItem.id) {
          setLibraryItems(prev => prev.filter(i => {
            if (updatedItem.external_id && i.external_id === updatedItem.external_id && i.item_type === updatedItem.item_type) return false;
            return true;
          }));
          setFavorites(prev => prev.filter(i => {
            if (updatedItem.external_id && i.external_id === updatedItem.external_id && i.item_type === updatedItem.item_type) return false;
            return true;
          }));
          fetchActivitiesFast();
          return;
        }

        setLibraryItems(prev => {
          const matchIdx = prev.findIndex(i => (updatedItem.id && i.id === updatedItem.id) || (updatedItem.external_id && i.external_id === updatedItem.external_id && i.item_type === updatedItem.item_type));
          if (matchIdx >= 0) {
            const next = [...prev];
            next[matchIdx] = { ...next[matchIdx], ...updatedItem };
            return next;
          }
          return [updatedItem, ...prev];
        });
        if (updatedItem.is_favorite === false) {
          setFavorites(prev => prev.filter(i => {
            if (updatedItem.id && i.id === updatedItem.id) return false;
            if (updatedItem.external_id && i.external_id === updatedItem.external_id && i.item_type === updatedItem.item_type) return false;
            return true;
          }));
        } else if (updatedItem.is_favorite === true) {
          setFavorites(prev => {
            const exists = prev.some(i => (updatedItem.id && i.id === updatedItem.id) || (updatedItem.external_id && i.external_id === updatedItem.external_id && i.item_type === updatedItem.item_type));
            if (exists) {
              return prev.map(i => ((updatedItem.id && i.id === updatedItem.id) || (updatedItem.external_id && i.external_id === updatedItem.external_id && i.item_type === updatedItem.item_type)) ? { ...i, ...updatedItem } : i);
            }
            return [{ ...updatedItem, is_favorite: true }, ...prev];
          });
        }
        fetchActivitiesFast();
        return; // Single-item change handled cleanly without full profile reload!
      }

      // 2. Full profile reload only when no specific item detail is passed
      fetchActivitiesFast();
      fetchProfileAndLibrary();
    };

    const handleFavoritesUpdated = (e: any) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail) return;
      const { itemId, externalId, isFavorite, item } = detail;
      if (isFavorite === false) {
        setFavorites(prev => prev.filter(i => {
          if (itemId && i.id === itemId) return false;
          if (externalId && i.external_id === externalId) return false;
          return true;
        }));
        setLibraryItems(prev => prev.map(i => {
          if ((itemId && i.id === itemId) || (externalId && i.external_id === externalId)) {
            return { ...i, is_favorite: false };
          }
          return i;
        }));
      } else if (isFavorite === true) {
        setFavorites(prev => {
          const matchIdx = prev.findIndex(i => (itemId && i.id === itemId) || (externalId && i.external_id === externalId));
          if (matchIdx >= 0) {
            const next = [...prev];
            next[matchIdx] = { ...next[matchIdx], ...(item || {}), is_favorite: true };
            return next;
          }
          const baseItem = item || libraryItemsRef.current.find(li => (itemId && li.id === itemId) || (externalId && li.external_id === externalId));
          if (baseItem) {
            return [{ ...baseItem, ...(item || {}), is_favorite: true }, ...prev];
          }
          return prev;
        });
        setLibraryItems(prev => prev.map(i => {
          if ((itemId && i.id === itemId) || (externalId && i.external_id === externalId)) {
            return { ...i, ...(item || {}), is_favorite: true };
          }
          return i;
        }));
      }
      fetchActivitiesFast();
    };

    const handleActivityOrProgressUpdate = (e?: any) => {
      const detail = (e as CustomEvent)?.detail;
      const deletedId = detail?.deletedId;
      const deletedExternalId = detail?.deletedExternalId;
      if (deletedId || deletedExternalId) {
        setLibraryItems(prev => prev.filter(i => {
          if (deletedId && i.id === deletedId) return false;
          if (deletedExternalId && i.external_id === deletedExternalId) return false;
          return true;
        }));
        setFavorites(prev => prev.filter(i => {
          if (deletedId && i.id === deletedId) return false;
          if (deletedExternalId && i.external_id === deletedExternalId) return false;
          return true;
        }));
      }
      fetchActivitiesFast();
    };

    window.addEventListener('profile-updated', handleProfileUpdate);
    window.addEventListener('library-updated', handleProfileUpdate);
    window.addEventListener('favorites-updated', handleFavoritesUpdated);
    window.addEventListener('progress-updated', handleActivityOrProgressUpdate);
    window.addEventListener('activity-created', handleActivityOrProgressUpdate);

    return () => {
      window.removeEventListener('profile-updated', handleProfileUpdate);
      window.removeEventListener('library-updated', handleProfileUpdate);
      window.removeEventListener('favorites-updated', handleFavoritesUpdated);
      window.removeEventListener('progress-updated', handleActivityOrProgressUpdate);
      window.removeEventListener('activity-created', handleActivityOrProgressUpdate);
    };
  }, [usernameParam, userIdParam]);


  const fetchProfileAndLibrary = async () => {
    // Only show full loading spinner if we don't have any cached data
    if (!profile && libraryItems.length === 0) {
      setLoading(true);
    }
    if (libraryItemsRef.current.length === 0) {
      setIsLibraryLoading(true);
    }
    setProfileNotFound(false);
    setErrorMsg('');
    try {
      // 1. Parallelize current user and target profile requests
      const targetProfileUrl = targetUserIdentifier ? `/users/profile/${targetUserIdentifier}` : '/users/me';
      const [meRes, profileRes] = await Promise.all([
        apiClient.get('/users/me'),
        apiClient.get(targetProfileUrl)
      ]);

      setCurrentUser(meRes.data);
      setProfile(profileRes.data);
      if (!targetUserIdentifier) {
        try {
          sessionStorage.setItem('pathd_me_cache', JSON.stringify(profileRes.data));
        } catch (e) {}
      } else {
        try {
          sessionStorage.setItem(`pathd_user_cache_${targetUserIdentifier.toLowerCase()}`, JSON.stringify(profileRes.data));
          if (profileRes.data.username) {
            sessionStorage.setItem(`pathd_user_cache_${profileRes.data.username.toLowerCase()}`, JSON.stringify(profileRes.data));
          }
        } catch (e) {}
      }

      const targetId = profileRes.data.id;
      const targetLibraryUrl = (targetUserIdentifier && targetId !== meRes.data.id) ? `/library/?user_id=${targetId}` : '/library/';
      const targetActivityUrl = (targetUserIdentifier && targetId !== meRes.data.id) ? `/users/${targetId}/activity` : '/users/me/activity';

      // 2. Fetch library and activities in parallel
      const [libraryRes, activityRes] = await Promise.all([
        apiClient.get(targetLibraryUrl),
        apiClient.get(targetActivityUrl)
      ]);

      const rawLibItems: LibraryItem[] = (libraryRes.data || []).filter((item: LibraryItem) => !item.external_id?.startsWith('cv_issue_'));
      setLibraryItems(rawLibItems);
      setIsLibraryLoading(false);
      if (!targetUserIdentifier) {
        inMemoryOwnLibraryCache = rawLibItems;
      }
      setActivities(activityRes.data || []);
      if (!targetUserIdentifier) {
        try {
          sessionStorage.setItem('pathd_lib_cache', JSON.stringify(rawLibItems));
          sessionStorage.setItem('pathd_act_cache', JSON.stringify(activityRes.data || []));
          
          // Background clean up rogue standalone comic issue rows from user library
          const rogueIssues = (libraryRes.data || []).filter((item: LibraryItem) => item.external_id?.startsWith('cv_issue_') || item.external_id?.startsWith('metron_issue_'));
          rogueIssues.forEach((item: LibraryItem) => {
            apiClient.delete(`/library/${item.id}`).catch(() => {});
          });
        } catch (e) {}
      } else {
        try {
          sessionStorage.setItem(`pathd_user_lib_${targetUserIdentifier.toLowerCase()}`, JSON.stringify(rawLibItems));
          sessionStorage.setItem(`pathd_user_act_${targetUserIdentifier.toLowerCase()}`, JSON.stringify(activityRes.data || []));
          if (profileRes.data.username) {
            sessionStorage.setItem(`pathd_user_lib_${profileRes.data.username.toLowerCase()}`, JSON.stringify(rawLibItems));
            sessionStorage.setItem(`pathd_user_act_${profileRes.data.username.toLowerCase()}`, JSON.stringify(activityRes.data || []));
          }
        } catch (e) {}
      }

      // Set favorites state from items explicitly marked as favorites
      const favs = rawLibItems.filter((item: LibraryItem) => item.is_favorite);
      setFavorites(favs);

      // Render profile immediately!
      setLoading(false);

      // 3. Preload / check 'Ended' status and episodes in background
      const endedMap: Record<string, boolean> = {};
      const allSeriesItems = rawLibItems.filter(i => (i.item_type === 'series' || i.item_type === 'anime') && i.external_id);
      
      const missingSeriesIds: string[] = [];
      const missingEpisodeSeriesIds: string[] = [];
      allSeriesItems.forEach(s => {
        const cached = getCachedSeriesMetadata(s.external_id);
        if (cached && (cached.status || cached.is_ended !== undefined)) {
          endedMap[s.external_id] = cached.status === 'Ended' || cached.status === 'Finished' || cached.status === 'Canceled' || cached.is_ended === true;
        } else if (!(s.external_id in seriesEndedMap)) {
          missingSeriesIds.push(s.external_id);
        }

        const cacheKeyAll = `${s.external_id}_all_episodes`;
        const cachedEps = getCachedSeries(cacheKeyAll);
        if (cachedEps && Array.isArray(cachedEps)) {
          setSeriesEpisodesMap(prev => ({ ...prev, [s.external_id]: cachedEps }));
        } else if (s.status === 'watching') {
          missingEpisodeSeriesIds.push(s.external_id);
        }
      });
      if (Object.keys(endedMap).length > 0) {
        setSeriesEndedMap(prev => {
          const next = { ...prev, ...endedMap };
          try {
            localStorage.setItem('pathd_series_ended_map_v1', JSON.stringify(next));
          } catch {}
          return next;
        });
      }

      if (missingSeriesIds.length > 0) {
        Promise.allSettled(
          missingSeriesIds.map(async (extId) => {
            try {
              const res = await apiClient.get(`/search/series/${extId}`);
              const sData = res.data;
              if (sData) {
                const isEnded = sData.status === 'Ended' || sData.status === 'Finished' || sData.status === 'Canceled' || sData.is_ended === true;
                const existingCached = getCachedSeriesMetadata(extId) || {};
                setCachedSeriesMetadata(extId, { ...existingCached, ...sData, status: sData.status });
                return { extId, isEnded };
              }
              return null;
            } catch (e) {
              return null;
            }
          })
        ).then(results => {
          const newMap: Record<string, boolean> = {};
          results.forEach(r => {
            if (r.status === 'fulfilled' && r.value) {
              newMap[r.value.extId] = r.value.isEnded;
            }
          });
          if (Object.keys(newMap).length > 0) {
            setSeriesEndedMap(prev => {
              const next = { ...prev, ...newMap };
              try {
                localStorage.setItem('pathd_series_ended_map_v1', JSON.stringify(next));
              } catch {}
              return next;
            });
          }
        });
      }

      if (missingEpisodeSeriesIds.length > 0) {
        apiClient.post('/search/series/batch-episodes', { external_ids: missingEpisodeSeriesIds })
          .then(res => {
            const batchMap = (res.data && typeof res.data === 'object') ? res.data : {};
            const newEpMap: Record<string, any[]> = {};
            Object.entries(batchMap).forEach(([extId, eps]) => {
              if (Array.isArray(eps) && eps.length > 0) {
                setCachedSeries(`${extId}_all_episodes`, eps);
                newEpMap[extId] = eps;
              }
            });
            if (Object.keys(newEpMap).length > 0) {
              setSeriesEpisodesMap(prev => ({ ...prev, ...newEpMap }));
            }
          })
          .catch(() => {});
      }

      // 4. Fetch Last.fm banner data (Now Playing) immediately in background, and full music stats asynchronously
      const targetLastfmUser = profileRes.data.lastfm_username;
      if (targetLastfmUser && hasMusic) {
        // Only show spinner in the banner if we don't already have cached nowPlaying
        setNowPlaying((prevNp: any) => {
          if (!prevNp) setIsLastFmLoading(true);
          return prevNp;
        });

        const targetNpUrl = `/users/${targetId}/music/now-playing`;
        apiClient.get(targetNpUrl)
          .then(npRes => {
            const npData = npRes.data || null;
            setNowPlaying(npData);
            try {
              if (!targetUserIdentifier) {
                sessionStorage.setItem('pathd_np_cache', JSON.stringify(npData));
              } else {
                sessionStorage.setItem(`pathd_user_np_${targetUserIdentifier.toLowerCase()}`, JSON.stringify(npData));
                if (profileRes.data.username) {
                  sessionStorage.setItem(`pathd_user_np_${profileRes.data.username.toLowerCase()}`, JSON.stringify(npData));
                }
              }
            } catch (e) {}
          })
          .catch(() => {})
          .finally(() => {
            setIsLastFmLoading(false);
          });

        // Background fetch top music for the Music tab if needed
        const targetTaUrl = `/users/${targetId}/music/top-albums`;
        const targetArtistsUrl = `/users/${targetId}/music/top-artists?period=7day`;
        const targetTracksUrl = `/users/${targetId}/music/top-tracks?period=7day`;

        Promise.allSettled([
          apiClient.get(targetTaUrl),
          apiClient.get(targetArtistsUrl),
          apiClient.get(targetTracksUrl)
        ]).then(([taRes, tartRes, ttrRes]) => {
          const taData = taRes.status === 'fulfilled' ? (taRes.value.data || []) : [];
          const tartData = tartRes.status === 'fulfilled' ? (tartRes.value.data || []) : [];
          const ttrData = ttrRes.status === 'fulfilled' ? (ttrRes.value.data || []) : [];

          setTopAlbums(taData);

          // Populate music cache in background for 7day default
          if (taData && taData.length > 0) musicCacheRef.current[`${targetId}_albums_7day`] = taData;
          if (tartData && tartData.length > 0) musicCacheRef.current[`${targetId}_artists_7day`] = tartData;
          if (ttrData && ttrData.length > 0) musicCacheRef.current[`${targetId}_tracks_7day`] = ttrData;

          setMusicMap({
            artists: tartData,
            albums: taData,
            tracks: ttrData
          });

          // If current view items empty, update
          setMusicItems((prevItems) => {
            if (prevItems && prevItems.length > 0) return prevItems;
            if (musicType === 'artists' && tartData.length > 0) return tartData;
            if (musicType === 'albums' && taData.length > 0) return taData;
            if (musicType === 'tracks' && ttrData.length > 0) return ttrData;
            return prevItems;
          });
        }).catch(() => {});
      } else {
        setNowPlaying(null);
        setTopAlbums([]);
        setIsLastFmLoading(false);
      }
      
    } catch (err: any) {
      if (targetUserIdentifier && err?.response?.status === 404) {
        setProfileNotFound(true);
        setProfile(null);
      }
      // Do not display raw or background fetch errors on the profile page
      console.warn('Could not refresh profile data in background:', err?.message || err);
    } finally {
      setLoading(false);
      setIsLibraryLoading(false);
    }
  };

  const tokenProcessed = useRef(false);

  useEffect(() => {
    const token = searchParams.get('token');
    if (token && !tokenProcessed.current) {
      tokenProcessed.current = true;
      connectLastFm(token);
    }
  }, [searchParams]);

  const connectLastFm = async (token: string) => {
    try {
      await apiClient.post(`/users/me/lastfm/connect?token=${token}`);
      showSuccessMessage(language === 'es' ? 'Conectado a Last.fm exitosamente.' : 'Connected to Last.fm successfully.');
      searchParams.delete('token');
      navigate('/profile', { replace: true });
      fetchProfileAndLibrary();
    } catch(err) {
      showErrorMessage(err, language === 'es' ? 'No se pudo conectar con Last.fm.' : 'Error connecting to Last.fm.');
    }
  };

  // Auto-refresh Now Playing track every 30 seconds (pauses when browser tab is inactive)
  useEffect(() => {
    if (!profile?.lastfm_username || !profile?.id) return;

    const targetId = profile.id;
    const targetNpUrl = `/users/${targetId}/music/now-playing`;

    const pollNowPlaying = async () => {
      if (document.hidden) return;
      try {
        const npRes = await apiClient.get(targetNpUrl);
        setNowPlaying(npRes.data || null);
      } catch (e) {
        // Silently keep previous state or ignore network hiccups
      }
    };

    const intervalId = setInterval(pollNowPlaying, 30000);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        pollNowPlaying();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [profile?.lastfm_username, profile?.id]);

  const musicCacheRef = useRef<Record<string, any[]>>({});

  // Fetch dynamic music data according to selected type and period with client cache
  useEffect(() => {
    if (!profile?.lastfm_username || !profile?.id) return;

    const targetId = profile.id;
    let isMounted = true;

    const types = ['artists', 'albums', 'tracks'] as const;

    types.forEach(type => {
      let endpoint = 'top-albums';
      if (type === 'artists') endpoint = 'top-artists';
      if (type === 'tracks') endpoint = 'top-tracks';

      const cacheKey = `${targetId}_${type}_${musicPeriod}`;
      if (musicCacheRef.current[cacheKey] && musicCacheRef.current[cacheKey].length > 0) {
        const cachedItems = musicCacheRef.current[cacheKey];
        setMusicMap(prev => ({ ...prev, [type]: cachedItems }));
        setMusicLoadingMap(prev => ({ ...prev, [type]: false }));
        if (musicType === type) {
          setMusicItems(cachedItems);
          setIsMusicDataLoading(false);
        }

        // Stagger prefetch details for top visible items in background
        const prefetchList = cachedItems.slice(0, 8).map(item => ({
          type: (type === 'artists' ? 'artist' : type === 'albums' ? 'album' : 'track') as 'artist' | 'album' | 'track',
          artist: type === 'artists' ? item.name : item.artist,
          name: type === 'artists' ? undefined : item.name
        }));
        batchPrefetchMusicItems(prefetchList, 8, 250);
      } else {
        setMusicLoadingMap(prev => ({ ...prev, [type]: true }));
        if (musicType === type && activeTab === 'music') {
          setIsMusicDataLoading(true);
        }

        const url = `/users/${targetId}/music/${endpoint}?period=${musicPeriod}`;
        apiClient.get(url)
          .then(res => {
            if (!isMounted) return;
            const items = Array.isArray(res.data) ? res.data : [];
            if (items.length > 0) {
              musicCacheRef.current[cacheKey] = items;
            }
            setMusicMap(prev => ({ ...prev, [type]: items }));
            if (musicType === type) {
              setMusicItems(items);
            }

            // Stagger prefetch details for top visible items in background
            const prefetchList = items.slice(0, 8).map(item => ({
              type: (type === 'artists' ? 'artist' : type === 'albums' ? 'album' : 'track') as 'artist' | 'album' | 'track',
              artist: type === 'artists' ? item.name : item.artist,
              name: type === 'artists' ? undefined : item.name
            }));
            batchPrefetchMusicItems(prefetchList, 8, 250);
          })
          .catch(() => {
            if (!isMounted) return;
            if (!musicCacheRef.current[cacheKey] || musicCacheRef.current[cacheKey].length === 0) {
              setMusicMap(prev => ({ ...prev, [type]: [] }));
              if (musicType === type) {
                setMusicItems([]);
              }
            }
          })
          .finally(() => {
            if (isMounted) {
              setMusicLoadingMap(prev => ({ ...prev, [type]: false }));
              if (musicType === type) {
                setIsMusicDataLoading(false);
              }
            }
          });
      }
    });

    return () => {
      isMounted = false;
    };
  }, [profile?.lastfm_username, profile?.id, activeTab, musicType, musicPeriod]);

  const handleLastFmLogin = () => {
    const currentOrigin = window.location.origin;
    window.location.href = `https://www.last.fm/api/auth/?api_key=de5acce61bdd8b3e4bd181ebce8a69e8&cb=${encodeURIComponent(`${currentOrigin}/profile`)}`;
  };

  const handleLastFmDisconnect = () => {
    openConfirmDialog({
      title: language === 'es' ? '¿Desconectar Last.fm?' : 'Disconnect Last.fm?',
      message: language === 'es' ? 'Tu cuenta de Last.fm se desvinculará de tu perfil.' : 'Your Last.fm account will be unlinked from your profile.',
      type: 'danger',
      confirmText: language === 'es' ? 'Desconectar' : 'Disconnect',
      onConfirm: async () => {
        closeConfirmDialog(false);
        try {
          await apiClient.delete('/users/me/lastfm/disconnect');
          setProfile(prev => prev ? { ...prev, lastfm_username: undefined } : null);
          setNowPlaying(null);
          setTopAlbums([]);
          showSuccessMessage(language === 'es' ? 'Desconectado de Last.fm.' : 'Disconnected from Last.fm.');
        } catch(err) {
          showErrorMessage(err, language === 'es' ? 'No se pudo desconectar de Last.fm.' : 'Error disconnecting from Last.fm.');
        }
      }
    }, 'disconnect_lastfm');
  };








  const handleDismissWarning = async () => {
    try {
      await apiClient.post('/users/me/dismiss-warning');
      setProfile(prev => prev ? { ...prev, admin_warning: undefined } : null);
    } catch (e) {
      console.error('Failed to dismiss warning:', e);
    }
  };

  const handleStatusChange = async (itemId: number, newStatus: string) => {
    setErrorMsg('');
    setSuccessMsg('');
    const targetItem = libraryItems.find(item => item.id === itemId);
    const prevStatus = targetItem?.status;

    // 1. Optimistic instant update (0ms latency in shelf UI)
    setLibraryItems(prev => prev.map(item => item.id === itemId ? { ...item, status: newStatus } : item));
    if (targetItem) {
      const updatedStub = { ...targetItem, status: newStatus };
      updateCachedShelfItem(updatedStub);
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedStub } }));
    }

    try {
      await updateLibraryStatusSafe(itemId, newStatus);
      
      // Refresh activities
      const targetActivityUrl = userIdParam ? `/users/${userIdParam}/activity` : '/users/me/activity';
      const actRes = await apiClient.get(targetActivityUrl);
      setActivities(actRes.data);
    } catch (err: any) {
      if (prevStatus && targetItem) {
        setLibraryItems(prev => prev.map(item => item.id === itemId ? { ...item, status: prevStatus } : item));
        const rollbackStub = { ...targetItem, status: prevStatus };
        updateCachedShelfItem(rollbackStub);
        window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: rollbackStub } }));
      }
      showErrorMessage(err, language === 'es' ? 'No se pudo actualizar el estado.' : 'Failed to update item status.');
    }
  };
  const handleToggleFavorite = async (itemId: number, currentFav: boolean) => {
    const targetItem = libraryItems.find(li => li.id === itemId);
    if (!targetItem) return;

    if (!currentFav) {
      const isUnconsumed = ['plan_to_watch', 'plan_to_read', 'plan_to_play'].includes(targetItem.status);
      if (isUnconsumed) {
        showErrorMessage(null, language === 'es' 
          ? 'Solo puedes agregar a favoritos obras que hayas empezado a consumir o completado.' 
          : 'You can only add items to favorites once you have started or completed them.');
        return;
      }

      const sameCategoryFavs = displayedFavorites.filter(f => f.item_type === targetItem.item_type);
      const maxAllowed = getMaxFavoritesForCategory(currentUser || profile, targetItem.item_type);

      if (sameCategoryFavs.length >= maxAllowed) {
        // Open confirmation/replace modal instead of hard blocking or blind swapping
        setReplaceModalState({
          isOpen: true,
          newItem: targetItem,
          currentFavorites: sameCategoryFavs
        });
        return;
      }
    }

    // Optimistic state backup for rollback
    const prevLibraryItems = [...libraryItems];
    const prevFavorites = [...favorites];
    const nowIso = new Date().toISOString();

    // 1. Optimistic Update (Immediate UI response: 0ms delay)
    setLibraryItems(prev => {
      if (!currentFav) {
        return prev.map(item => {
          if (item.id === itemId) {
            return { ...item, is_favorite: true, favorited_at: nowIso, favorite_order: 0 };
          }
          if (item.is_favorite) {
            return { ...item, favorite_order: (item.favorite_order ?? 0) + 1 };
          }
          return item;
        });
      } else {
        return prev.map(item => item.id === itemId ? { ...item, is_favorite: false, favorited_at: undefined } : item);
      }
    });

    setFavorites(prev => {
      if (!currentFav) {
        const shifted = prev.map(li => ({
          ...li,
          favorite_order: (li.favorite_order ?? 0) + 1
        }));
        return [{ ...targetItem, is_favorite: true, favorited_at: nowIso, favorite_order: 0 }, ...shifted];
      } else {
        return prev.filter(li => li.id !== itemId);
      }
    });

    try {
      await apiClient.put(`/library/${itemId}`, { is_favorite: !currentFav });

      const updatedStub = { ...targetItem, is_favorite: !currentFav };
      updateCachedShelfItem(updatedStub);
      window.dispatchEvent(new CustomEvent('favorites-updated', {
        detail: {
          itemId,
          externalId: targetItem.external_id,
          itemType: targetItem.item_type,
          isFavorite: !currentFav,
          item: updatedStub
        }
      }));
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: updatedStub } }));

      // Refresh activities in background without blocking UI
      const targetActivityUrl = userIdParam ? `/users/${userIdParam}/activity` : '/users/me/activity';
      apiClient.get(targetActivityUrl).then(actRes => setActivities(actRes.data)).catch(() => {});
    } catch(err: any) {
      // Rollback on failure
      setLibraryItems(prevLibraryItems);
      setFavorites(prevFavorites);
      const fallback = language === 'es' ? 'Error al actualizar favorito' : 'Failed to update favorite';
      showErrorMessage(err, fallback);
    }
  };

  const handleConfirmReplace = async (itemToReplaceId: number, newItemId: number) => {
    let newItemObj = libraryItems.find(li => li.id === newItemId);
    if (!newItemObj && replaceModalState.newItem?.id === newItemId) {
      newItemObj = replaceModalState.newItem;
    }
    if (!newItemObj) return;

    try {
      const nowIso = new Date().toISOString();
      // 1. Unfavorite the old item
      await apiClient.put(`/library/${itemToReplaceId}`, { is_favorite: false });
      
      let finalNewItem = newItemObj;
      // 2. Favorite the new item (create if synthetic id < 0)
      if (newItemId < 0) {
        const createRes = await apiClient.post('/library/', {
          item_type: newItemObj.item_type,
          external_id: newItemObj.external_id,
          title: newItemObj.title,
          image_url: newItemObj.image_url || '',
          status: 'completed',
          is_favorite: true
        });
        finalNewItem = createRes.data;
      } else {
        await apiClient.put(`/library/${newItemId}`, { is_favorite: true });
      }

      setLibraryItems(prev => {
        const existsInPrev = prev.some(item => item.id === finalNewItem.id);
        const mapped = prev.map(item => {
          if (item.id === itemToReplaceId) {
            return { ...item, is_favorite: false, favorited_at: undefined };
          }
          if (item.id === finalNewItem.id) {
            return { ...item, ...finalNewItem, is_favorite: true, favorited_at: nowIso, favorite_order: 0 };
          }
          if (item.is_favorite) {
            return { ...item, favorite_order: (item.favorite_order ?? 0) + 1 };
          }
          return item;
        });
        return existsInPrev
          ? mapped
          : [{ ...finalNewItem, is_favorite: true, favorited_at: nowIso, favorite_order: 0 }, ...mapped];
      });

      setFavorites(prev => {
        const filtered = prev.filter(li => li.id !== itemToReplaceId && li.id !== finalNewItem.id);
        const shifted = filtered.map(li => ({
          ...li,
          favorite_order: (li.favorite_order ?? 0) + 1
        }));
        return [{ ...finalNewItem, is_favorite: true, favorited_at: nowIso, favorite_order: 0 }, ...shifted];
      });

      showSuccessMessage(language === 'es' ? 'Favorito actualizado correctamente.' : 'Favorite updated successfully.', 4000);

      const favStub = { ...finalNewItem, is_favorite: true };
      const unFavStub = { ...newItemObj, id: itemToReplaceId, is_favorite: false };
      updateCachedShelfItem(favStub);
      updateCachedShelfItem(unFavStub);
      window.dispatchEvent(new CustomEvent('favorites-updated', {
        detail: {
          itemId: finalNewItem.id,
          externalId: finalNewItem.external_id,
          itemType: finalNewItem.item_type,
          isFavorite: true,
          item: favStub
        }
      }));
      window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: favStub } }));

      // Refresh activities
      const targetActivityUrl = userIdParam ? `/users/${userIdParam}/activity` : '/users/me/activity';
      const actRes = await apiClient.get(targetActivityUrl);
      setActivities(actRes.data);
    } catch(err: any) {
      const fallback = language === 'es' ? 'Error al reemplazar favorito' : 'Failed to replace favorite';
      showErrorMessage(err, fallback);
    }
  };

  const handleToggleArtistFavorite = async (artistName: string, imageUrl?: string) => {
    if (!artistName) return;
    const cleanName = artistName.trim().toLowerCase();
    const targetExternalId = `artist:${cleanName}`;
    const existing = libraryItems.find(li => li.item_type === 'music' && (li.external_id?.toLowerCase() === targetExternalId || li.title?.toLowerCase() === cleanName));

    if (existing) {
      handleToggleFavorite(existing.id, Boolean(existing.is_favorite));
      return;
    }

    // Artist is not yet in library
    const sameCategoryFavs = displayedFavorites.filter(f => f.item_type === 'music');
    const maxAllowed = getMaxFavoritesForCategory(currentUser || profile, 'music');

    const syntheticId = -Date.now();
    const nowIso = new Date().toISOString();
    const tempArtistItem: LibraryItem = {
      id: syntheticId,
      item_type: 'music',
      external_id: targetExternalId,
      title: artistName.trim(),
      image_url: imageUrl || '',
      status: 'completed',
      created_at: nowIso,
      updated_at: nowIso,
      is_favorite: true,
      favorited_at: nowIso,
      favorite_order: 0
    };

    if (sameCategoryFavs.length >= maxAllowed) {
      setReplaceModalState({
        isOpen: true,
        newItem: { ...tempArtistItem, is_favorite: false },
        currentFavorites: sameCategoryFavs
      });
      return;
    }

    // Optimistic Update: Immediately register artist in favorites and library items
    const prevLibraryItems = [...libraryItems];
    const prevFavorites = [...favorites];

    setLibraryItems(prev => [
      tempArtistItem,
      ...prev.map(item => item.is_favorite ? { ...item, favorite_order: (item.favorite_order ?? 0) + 1 } : item)
    ]);

    setFavorites(prev => {
      const shifted = prev.map(li => ({
        ...li,
        favorite_order: (li.favorite_order ?? 0) + 1
      }));
      return [tempArtistItem, ...shifted];
    });

    // Background sync with API
    try {
      const res = await apiClient.post('/library/', {
        item_type: 'music',
        external_id: targetExternalId,
        title: artistName.trim(),
        image_url: imageUrl || '',
        status: 'completed',
        is_favorite: true
      });
      const createdItem: LibraryItem = res.data;

      // Replace temporary synthetic ID with actual created item
      setLibraryItems(prev => prev.map(item => item.id === syntheticId ? { ...createdItem, is_favorite: true, favorited_at: nowIso, favorite_order: 0 } : item));
      setFavorites(prev => prev.map(item => item.id === syntheticId ? { ...createdItem, is_favorite: true, favorited_at: nowIso, favorite_order: 0 } : item));

      // Refresh activities in background
      const targetActivityUrl = userIdParam ? `/users/${userIdParam}/activity` : '/users/me/activity';
      apiClient.get(targetActivityUrl).then(actRes => setActivities(actRes.data)).catch(() => {});
    } catch (err: any) {
      // Rollback on error
      setLibraryItems(prevLibraryItems);
      setFavorites(prevFavorites);
      const fallback = language === 'es' ? 'Error al agregar artista a favoritos' : 'Failed to add artist to favorites';
      showErrorMessage(err, fallback);
    }
  };



  const handleOpenItemDetails = (item: any) => {
    handleOpenItem(item);
  };

  const handleDeleteItem = (itemId: number) => {
    openConfirmDialog({
      title: language === 'es' ? '¿Eliminar de la estantería?' : 'Remove from shelf?',
      message: language === 'es' ? 'Esta obra se eliminará de tu estantería y de tu historial.' : 'This title will be removed from your shelf and activity history.',
      type: 'danger',
      confirmText: language === 'es' ? 'Eliminar' : 'Delete',
      onConfirm: async () => {
        closeConfirmDialog(false);
        setErrorMsg('');
        setSuccessMsg('');
        try {
          await apiClient.delete(`/library/${itemId}`);
          setLibraryItems(prev => prev.filter(item => item.id !== itemId));
          showSuccessMessage(language === 'es' ? 'Elemento eliminado de la estantería.' : 'Item removed from shelf.');
          
          const targetActivityUrl = userIdParam ? `/users/${userIdParam}/activity` : '/users/me/activity';
          const actRes = await apiClient.get(targetActivityUrl);
          setActivities(actRes.data);
        } catch (err: any) {
          const fallback = language === 'es' ? 'No se pudo eliminar la obra de la estantería.' : 'Failed to delete item from shelf.';
          showErrorMessage(err, fallback);
        }
      }
    }, 'delete_item');
  };

  const handleOpenGuide = (guideId: number) => {
    navigate(`/guide/${guideId}`);
  };


  const handleDeleteGuide = (listId: number) => {
    openConfirmDialog({
      title: language === 'es' ? '¿Eliminar esta guía?' : 'Delete this guide?',
      message: language === 'es' ? 'Esta acción eliminará la guía y sus elementos de forma permanente.' : 'This action will permanently delete this guide and its items.',
      type: 'danger',
      confirmText: language === 'es' ? 'Eliminar guía' : 'Delete Guide',
      onConfirm: async () => {
        closeConfirmDialog(false);
        setErrorMsg('');
        setSuccessMsg('');
        try {
          await apiClient.delete(`/lists/${listId}`);
          
          // Update local profile list
          setProfile((prev: any) => {
            if (!prev) return null;
            return {
              ...prev,
              created_lists: (prev.created_lists || []).filter((l: any) => l.id !== listId),
              saved_lists: (prev.saved_lists || []).filter((l: any) => l.id !== listId)
            };
          });
          showSuccessMessage(language === 'es' ? 'Guía eliminada con éxito.' : 'Guide deleted successfully.');
        } catch (err: any) {
          const fallback = language === 'es' ? 'No se pudo eliminar la guía. Por favor, intenta nuevamente.' : 'Failed to delete guide. Please try again.';
          showErrorMessage(err, fallback);
        }
      }
    }, 'delete_guide');
  };
  // Get allowed statuses based on item type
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
    if (type === 'series') {
      return [
        { value: 'plan_to_watch', label: language === 'es' ? 'Por ver' : 'Plan to Watch' },
        { value: 'watching', label: language === 'es' ? 'Viendo' : 'Watching' },
        { value: 'completed', label: language === 'es' ? 'Terminada' : 'Completed' },
        { value: 'dropped', label: language === 'es' ? 'Abandonado' : 'Dropped' }
      ];
    }
    // comic, manga, book
    return [
      { value: 'plan_to_read', label: language === 'es' ? 'Por leer' : 'Plan to Read' },
      { value: 'reading', label: language === 'es' ? 'Leyendo' : 'Reading' },
      { value: 'read', label: language === 'es' ? 'Leído' : 'Read' },
      { value: 'dropped', label: language === 'es' ? 'Abandonado' : 'Dropped' }
    ];
  };



  const isLooseEpisodeOrSeason = (item: LibraryItem) => {
    if (item.external_id?.startsWith('cv_issue_')) return false;
    const isLooseType = item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-');
    if (!isLooseType) return false;
    
    const parentTitle = item.last_seen_episode || '';
    const followsParentSeries = libraryItems.some(li => 
      (li.item_type === 'series' || li.item_type === 'anime') && 
      (li.title === parentTitle || item.title.startsWith(li.title))
    );
    return isLooseType && !followsParentSeries;
  };

  const getItemShelfStatus = useCallback((item: LibraryItem): string => {
    if (item.status === 'dropped') return 'dropped';

    const isPlanTo = ['plan_to_watch', 'plan_to_play', 'plan_to_read'].includes(item.status) ||
      ((item.item_type === 'series' || item.item_type === 'anime') &&
       !item.last_seen_episode &&
       item.status !== 'completed' &&
       item.status !== 'watching' &&
       (!item.completed_episodes_count || item.completed_episodes_count === 0));

    if (isPlanTo) return 'plan_to';

    const hasEverCompleted = (item.times_completed && item.times_completed > 0) || !!item.completed_at;

    if (item.item_type === 'game') {
      if (item.status === 'playing') return 'watching';
      const isHundred = item.is_hundred_percent || (item.times_completed_hundred && item.times_completed_hundred > 0);
      if (isHundred) return 'hundred_percent';
      if (hasEverCompleted || item.status === 'completed') return 'completed';
      return 'watching';
    }

    if (item.item_type === 'movie') {
      if (item.status === 'watching') return 'watching';
      if (hasEverCompleted || item.status === 'completed') return 'completed';
      return 'completed';
    }

    if (item.item_type === 'series' || item.item_type === 'anime') {
      const cacheKey = `series_${item.external_id}`;
      const cached = item.external_id ? (getCachedSeries(cacheKey) || getCachedSeries(`${item.external_id}_metadata`)) : null;
      const anyItem = item as any;
      const sStatus = cached?.status || anyItem.series_status;
      const isEnded = sStatus === 'Ended' || sStatus === 'Finished' || sStatus === 'Canceled' || anyItem.is_ended === true || cached?.is_ended === true || (item.external_id ? seriesEndedMap[item.external_id] === true : false);

      const hasKnownSeriesStatus = Boolean(
        sStatus ||
        typeof anyItem.is_ended === 'boolean' ||
        typeof cached?.is_ended === 'boolean' ||
        (item.external_id ? typeof seriesEndedMap[item.external_id] === 'boolean' : false)
      );

      if ((hasEverCompleted || item.status === 'completed') && item.status !== 'watching') {
        return hasKnownSeriesStatus && !isEnded ? 'up_to_date' : 'completed';
      }

      if (item.status === 'watching') {
        const cacheKeyAll = `${item.external_id}_all_episodes`;
        const allEps = item.external_id ? (seriesEpisodesMap[item.external_id] || getCachedSeries(cacheKeyAll)) : null;
        let isUpToDate = isItemMarkedCaughtUp(item.id);
        if (allEps && Array.isArray(allEps) && allEps.length > 0) {
          const nowMs = Date.now();
          const canonicalAired = allEps.filter((e: any) => {
            const isExtra = e.is_extra || e.ep_type === 'insignificant_special' || (e.season_number === 0 && !e.is_significant_special && e.ep_type !== 'significant_special');
            if (isExtra) return false;
            if (e.airstamp) return new Date(e.airstamp).getTime() <= nowMs;
            if (e.airdate || e.air_date) {
              const ad = e.airdate || e.air_date;
              const at = e.airtime || '00:00';
              return new Date(`${ad}T${at}:00Z`).getTime() <= nowMs;
            }
            return true;
          });
          const hasKnownCompletedCount = typeof item.completed_episodes_count === 'number';
          const completedCount = item.completed_episodes_count ?? item.pages_read ?? 0;
          if (canonicalAired.length > 0) {
            if (hasKnownCompletedCount) {
              isUpToDate = completedCount >= canonicalAired.length && completedCount > 0;
            } else if (!isUpToDate && item.last_seen_episode) {
              const lastAired = canonicalAired[canonicalAired.length - 1];
              if (lastAired) {
                const lastAiredS = lastAired.season_number ?? 1;
                const lastAiredE = lastAired.episode_number;
                const matchLast = item.last_seen_episode.match(/S(\d+)E(\d+)/i);
                if (matchLast && lastAiredE != null) {
                  const seenS = parseInt(matchLast[1], 10);
                  const seenE = parseInt(matchLast[2], 10);
                  if (seenS > lastAiredS || (seenS === lastAiredS && seenE >= lastAiredE)) {
                    isUpToDate = true;
                  }
                }
              }
            }
          }
        }
        if (isUpToDate) {
          return isEnded ? 'completed' : 'up_to_date';
        }
        return 'watching';
      }

      return 'watching';
    }

    if (['book', 'comic', 'manga'].includes(item.item_type)) {
      if (item.item_type === 'comic') {
        const cleanVolId = String(item.external_id || '').replace('metron_series_', '').replace('metron_issue_', '').replace('metron_', '').replace('cv_vol_', '').replace('cv_issue_', '').replace('cv_', '');
        const volMeta = getCachedSeries(`comic_vol_${item.external_id}`) || getCachedSeries(`${item.external_id}_metadata`) || getCachedSeries(`metron_series_${cleanVolId}_metadata`) || getCachedSeries(`cv_vol_${cleanVolId}_metadata`) || getCachedSeries(`series_${item.external_id}`);
        const anyItem = item as any;
        const sStatus = volMeta?.status || anyItem.series_status;
        const currentYear = new Date().getFullYear();
        const titleYearMatch = item.title ? String(item.title).match(/\b(19\d\d|20\d\d)\b/) : null;
        const startYr = parseInt(item.release_date || volMeta?.start_year || volMeta?.first_air_date || (titleYearMatch ? titleYearMatch[1] : '0'));
        const isEnded = sStatus === 'Ended' || anyItem.is_ended === true || volMeta?.is_ended === true || (startYr > 0 && startYr < currentYear - 1);

        const hasKnownComicStatus = Boolean(
          sStatus ||
          typeof anyItem.is_ended === 'boolean' ||
          typeof volMeta?.is_ended === 'boolean' ||
          (startYr > 0 && startYr < currentYear - 1)
        );

        if ((hasEverCompleted || item.status === 'completed' || item.status === 'read') && item.status !== 'reading') {
          return hasKnownComicStatus && !isEnded ? 'up_to_date' : 'completed';
        }

        if (item.status === 'reading') {
          if (isItemMarkedCaughtUp(item.id)) {
            return isEnded ? 'completed' : 'up_to_date';
          }
          return 'watching';
        }
        return 'watching';
      }

      if (item.status === 'reading') return 'watching';
      if (hasEverCompleted || item.status === 'completed' || item.status === 'read') return 'completed';
      return 'completed';
    }

    return 'watching';
  }, [seriesEndedMap, seriesEpisodesMap]);

  const getSubcategoriesForMedia = useCallback((mediaType: string, itemsForMedia: LibraryItem[]) => {
    const getCount = (statusId: string) => {
      if (statusId === 'all') {
        return itemsForMedia.length;
      }
      return itemsForMedia.filter(i => getItemShelfStatus(i) === statusId).length;
    };

    if (mediaType === 'movie') {
      return [
        { id: 'all', label: language === 'es' ? 'Todo' : 'All', count: getCount('all') },
        { id: 'watching', label: language === 'es' ? 'Pausadas' : 'Paused', count: getCount('watching') },
        { id: 'completed', label: language === 'es' ? 'Vistas' : 'Watched', count: getCount('completed') },
        { id: 'plan_to', label: language === 'es' ? 'Por ver' : 'Plan to watch', count: getCount('plan_to') },
        { id: 'dropped', label: language === 'es' ? 'Abandonadas' : 'Dropped', count: getCount('dropped') },
      ];
    } else if (mediaType === 'series' || mediaType === 'anime') {
      return [
        { id: 'all', label: language === 'es' ? 'Todo' : 'All', count: getCount('all') },
        { id: 'watching', label: language === 'es' ? 'Viendo' : 'Watching', count: getCount('watching') },
        { id: 'up_to_date', label: language === 'es' ? 'Al día' : 'Up to date', count: getCount('up_to_date') },
        { id: 'completed', label: language === 'es' ? 'Terminadas' : 'Completed', count: getCount('completed') },
        { id: 'plan_to', label: language === 'es' ? 'Por ver' : 'Plan to watch', count: getCount('plan_to') },
        { id: 'dropped', label: language === 'es' ? 'Abandonadas' : 'Dropped', count: getCount('dropped') },
      ];
    } else if (mediaType === 'game') {
      return [
        { id: 'all', label: language === 'es' ? 'Todo' : 'All', count: getCount('all') },
        { id: 'watching', label: language === 'es' ? 'Jugando' : 'Playing', count: getCount('watching') },
        { id: 'completed', label: language === 'es' ? 'Terminados' : 'Completed', count: getCount('completed') },
        { id: 'hundred_percent', label: '100%', count: getCount('hundred_percent'), hasTrophy: true },
        { id: 'plan_to', label: language === 'es' ? 'Por jugar' : 'Plan to play', count: getCount('plan_to') },
        { id: 'dropped', label: language === 'es' ? 'Abandonados' : 'Dropped', count: getCount('dropped') },
      ];
    } else {
      // book, comic, manga
      return [
        { id: 'all', label: language === 'es' ? 'Todo' : 'All', count: getCount('all') },
        { id: 'watching', label: language === 'es' ? 'Leyendo' : 'Reading', count: getCount('watching') },
        ...(mediaType === 'comic' ? [{ id: 'up_to_date', label: language === 'es' ? 'Al día' : 'Up to date', count: getCount('up_to_date') }] : []),
        { id: 'completed', label: language === 'es' ? 'Leídos' : 'Read', count: getCount('completed') },
        { id: 'plan_to', label: language === 'es' ? 'Por leer' : 'Plan to read', count: getCount('plan_to') },
        { id: 'dropped', label: language === 'es' ? 'Abandonados' : 'Dropped', count: getCount('dropped') },
      ];
    }
  }, [getItemShelfStatus, language]);

  const visualLibraryItems = useMemo<LibraryItem[]>(() => {
    return libraryItems.filter((item: LibraryItem) => {
      if (!item || !item.id) return false;
      if (item.item_type === 'music') return false;
      if (item.item_type === 'app') return false;
      if (item.external_id?.startsWith('cv_issue_')) return false;
      const isLooseType = item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-');
      if (!isLooseType) return true;
      const parentTitle = item.last_seen_episode || '';
      const followsParentSeries = libraryItems.some((li: LibraryItem) => 
        (li.item_type === 'series' || li.item_type === 'anime') && 
        (Boolean(li.title && li.title === parentTitle) || Boolean(li.title && item.title && item.title.startsWith(li.title)))
      );
      return !followsParentSeries;
    });
  }, [libraryItems]);

  const uniqueGuidesCount = useMemo(() => {
    const ids = new Set<number>();
    (profile?.created_lists || []).forEach(l => ids.add(l.id));
    (profile?.saved_lists || []).forEach(l => ids.add(l.id));
    return ids.size;
  }, [profile?.created_lists, profile?.saved_lists]);

  const unifiedProfileGuides = useMemo(() => {
    if (!profile) return [];
    const guideMap = new Map<number, any>();
    const allSources = [
      ...(profile.created_lists || []),
      ...(profile.saved_lists || []),
      ...(profile.completed_guides || []),
    ];
    for (const g of allSources) {
      if (!g || g.id == null) continue;
      const existing = guideMap.get(g.id);
      if (!existing) {
        guideMap.set(g.id, g);
      } else {
        const existingTs = Date.parse(existing.user_last_used_at || existing.created_at || '') || 0;
        const gTs = Date.parse(g.user_last_used_at || g.created_at || '') || 0;
        guideMap.set(g.id, {
          ...existing,
          ...g,
          user_is_completed: Boolean(existing.user_is_completed || g.user_is_completed),
          user_last_used_at: gTs >= existingTs ? (g.user_last_used_at || existing.user_last_used_at) : existing.user_last_used_at,
        });
      }
    }
    return Array.from(guideMap.values()).sort((a, b) => {
      const aTs = Date.parse(a.user_last_used_at || a.created_at || '') || 0;
      const bTs = Date.parse(b.user_last_used_at || b.created_at || '') || 0;
      if (bTs !== aTs) return bTs - aTs;
      return (b.id || 0) - (a.id || 0);
    });
  }, [profile]);

  const shareCardPayload = useMemo(() => {
    if (!profile) return null;
    const isEs = language === 'es';
    const catKeys = getOrderedCategories(
      isOwnProfile ? (profile.category_order || currentUser?.category_order) : profile.category_order
    );
    const catLabelsEs: Record<string, string> = {
      movie: 'Películas',
      series: 'Series',
      anime: 'Anime',
      book: 'Libros',
      comic: 'Cómics',
      manga: 'Manga',
      game: 'Juegos',
    };
    const catLabelsEn: Record<string, string> = {
      movie: 'Movies',
      series: 'TV Series',
      anime: 'Anime',
      book: 'Books',
      comic: 'Comics',
      manga: 'Manga',
      game: 'Games',
    };

    const completedStatuses = new Set(['completed', 'read']);
    const countsByCat: Record<string, number> = {};
    const totalByCat: Record<string, number> = {};
    let totalCompleted = 0;

    for (const item of visualLibraryItems) {
      const isGuideOnlyEpisodic =
        item.custom_badge === 'from_guide' &&
        (item.item_type === 'series' || item.item_type === 'anime' || item.item_type === 'episode' || item.item_type === 'season' || item.item_type === 'comic');
      if (isGuideOnlyEpisodic) continue;

      const catKey =
        item.item_type === 'episode' || item.item_type === 'season'
          ? 'series'
          : item.item_type || 'movie';

      totalByCat[catKey] = (totalByCat[catKey] || 0) + 1;

      const status = String(item.status || '').toLowerCase();
      if (!completedStatuses.has(status) && !item.is_hundred_percent) continue;

      countsByCat[catKey] = (countsByCat[catKey] || 0) + 1;
      totalCompleted += 1;
    }

    const categories = catKeys.map((k) => ({
      key: k,
      label: isEs ? catLabelsEs[k] : catLabelsEn[k],
      count: countsByCat[k] || 0,
      total: totalByCat[k] || 0,
      color: getCategoryColor(k),
    }));

    const formatFavoriteProgress = (it: LibraryItem): string | null => {
      const st = String(it.status || '').toLowerCase();
      const isDone = completedStatuses.has(st) || Boolean(it.is_hundred_percent);
      const parts: string[] = [];

      if (it.item_type === 'movie') {
        const mins = it.pages_read || it.total_pages || 0;
        if (mins > 0) {
          const h = Math.floor(mins / 60);
          const m = mins % 60;
          parts.push(h > 0 ? `${h}h ${m > 0 ? `${String(m).padStart(2, '0')}m` : '00m'}` : `${m}m`);
        }
      } else if (it.item_type === 'game') {
        const mins = it.pages_read || 0;
        if (mins > 0) {
          const h = Math.floor(mins / 60);
          const m = mins % 60;
          const timeText =
            h >= 100
              ? `${h}h`
              : h > 0
              ? (m > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`)
              : `${m}m`;
          const playedSuffix = isEs ? (h > 0 ? 'jugadas' : 'jugados') : 'played';
          parts.push(`${timeText} ${playedSuffix}`);
        }
      } else if (it.item_type === 'series' || it.item_type === 'anime') {
        if (it.last_seen_episode && !isDone) {
          const epMatch = it.last_seen_episode.match(/[ST](\d+)\s*\|?\s*E(\d+)/i);
          const epText = epMatch
            ? (isEs ? `T${Number(epMatch[1])} E${Number(epMatch[2])}` : `S${Number(epMatch[1])} E${Number(epMatch[2])}`)
            : it.last_seen_episode;
          parts.push(isEs ? `Últ. visto: ${epText}` : `Last seen: ${epText}`);
        }
      } else if (it.item_type === 'comic') {
        if (it.last_seen_episode) {
          const hashMatch = it.last_seen_episode.match(/#\s*(\d+(?:\.\d+)?)/);
          let issueNum: string | null = hashMatch ? hashMatch[1] : null;
          if (!issueNum) {
            const withoutYear = it.last_seen_episode.replace(/\(\s*\d{4}\s*\)/g, '');
            const fallbackMatch = withoutYear.match(/\b(\d+(?:\.\d+)?)\b/);
            issueNum = fallbackMatch ? fallbackMatch[1] : null;
          }
          if (issueNum) {
            parts.push(
              isDone
                ? (isEs ? `Leído · #${issueNum}` : `Read · #${issueNum}`)
                : (isEs ? `Últ. leído: #${issueNum}` : `Last read: #${issueNum}`)
            );
          } else if (!isDone) {
            parts.push(isEs ? `Últ. leído: ${it.last_seen_episode}` : `Last read: ${it.last_seen_episode}`);
          }
        } else {
          const read = it.pages_read || 0;
          const total = it.total_pages || 0;
          if (isDone) {
            const count = total > 0 ? total : read;
            if (count > 0) parts.push(`${count} ${isEs ? 'págs.' : 'pp.'}`);
          } else if (read > 0) {
            parts.push(isEs ? `Últ. pág.: ${read}` : `Last p.: ${read}`);
          }
        }
      } else if (it.item_type === 'manga') {
        const rawRead = it.pages_read || 0;
        const rawTotal = it.total_pages || 0;
        const read = rawRead >= 10000 ? (rawRead % 10000) : rawRead;
        const total = rawTotal >= 10000 ? (rawTotal % 10000) : rawTotal;
        if (isDone) {
          const count = total > 0 ? total : read;
          if (count > 0) parts.push(`${count} ${isEs ? 'caps.' : 'chs.'}`);
        } else if (read > 0) {
          parts.push(isEs ? `Últ. cap.: ${read}` : `Last ch.: ${read}`);
        }
      } else if (it.item_type === 'book') {
        const read = it.pages_read || 0;
        const total = it.total_pages || 0;
        if (isDone) {
          const count = total > 0 ? total : read;
          if (count > 0) parts.push(`${count} ${isEs ? 'págs.' : 'pp.'}`);
        } else if (read > 0) {
          parts.push(isEs ? `Últ. pág.: ${read}` : `Last p.: ${read}`);
        }
      }

      if (isDone) {
        const doneWord =
          it.item_type === 'book' || it.item_type === 'comic' || it.item_type === 'manga'
            ? (isEs ? 'Leído' : 'Read')
            : (isEs ? 'Completado' : 'Completed');
        if (parts.length > 0) {
          return `✓ ${parts[0]}`;
        }
        return `✓ ${doneWord}`;
      }

      return parts.length > 0 ? parts.join(' · ') : null;
    };

    const favorites = displayedFavorites.map((it) => ({
      title: it.title,
      item_type: it.item_type,
      image_url: it.image_url,
      rating: it.rating ?? null,
      color: getCategoryColor(it.item_type),
      categoryLabel: getCategorySingularLabel(it.item_type, language),
      progressLabel: formatFavoriteProgress(it),
      isHundredPercent: Boolean(it.is_hundred_percent),
    }));

    const accentHex = profile.profile_color
      ? getProfileTheme(profile.profile_color, isLight).accent
      : '#f59e0b';

    return {
      profileData: {
        username: profile.username,
        photoUrl: profile.photo_url,
        accentColor: accentHex,
        totalCompleted,
        guidesCount: uniqueGuidesCount,
        categories,
      },
      favoritesData: {
        username: profile.username,
        photoUrl: profile.photo_url,
        accentColor: accentHex,
        favorites,
      },
    };
  }, [profile, visualLibraryItems, displayedFavorites, uniqueGuidesCount, language, isLight]);

  useEffect(() => {
    const activeIdx = mainTabs.findIndex(t => t.id === activeProfileTab);
    moveDesktopProfileIndicator(activeIdx >= 0 ? activeIdx : 0, true);
  }, [visualLibraryItems.length, uniqueGuidesCount, displayedFavorites.length, activeProfileTab, mainTabs, moveDesktopProfileIndicator]);

  const filteredItems = useMemo<LibraryItem[]>(() => {
    return libraryItems
      .filter((item: LibraryItem) => {
        if (!item || !item.id) return false;
        if (item.item_type === 'music') return false;
        if (item.item_type === 'app' && !isOwnProfile) return false;
        if (item.external_id?.startsWith('cv_issue_')) return false;
        let matchesMedia = false;
        if (mediaFilter === 'all') matchesMedia = true;
        else if (mediaFilter === 'series') matchesMedia = item.item_type === 'series' || item.item_type === 'episode' || item.item_type === 'season';
        else if (mediaFilter === 'anime') matchesMedia = item.item_type === 'anime';
        else matchesMedia = item.item_type === mediaFilter;
        
        const normalizeSearch = (str?: string | null) => {
          return (str || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            // Remove apostrophes so "JoJo's" / "Don't" match "jojos" / "dont"
            .replace(/['’`´]/g, '')
            // Normalize "&" / "y" / "and"
            .replace(/\b(y|and)\b|\s+&\s+/g, ' & ')
            // Replace hyphens, colons, punctuation with spaces so "Spider-Man" / "Re:Zero" match "spider man" / "re zero"
            .replace(/[^a-z0-9&\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        };

        const matchesQueryText = (rawTargetTitle: string, rawQuery: string): boolean => {
          const nq = normalizeSearch(rawQuery);
          if (!nq) return true;
          const nt = normalizeSearch(rawTargetTitle);
          if (!nt) return false;
          // 1. Direct normalized substring match
          if (nt.includes(nq)) return true;
          // 2. Space-collapsed match (e.g. "spiderman" matches "Spider-Man", "rezero" matches "Re:Zero")
          const compactT = nt.replace(/\s+/g, '');
          const compactQ = nq.replace(/\s+/g, '');
          if (compactQ.length >= 2 && compactT.includes(compactQ)) return true;
          // 3. Multi-word prefix match (e.g. "break ba" matches "Breaking Bad", "jojo biz" matches "JoJo's Bizarre Adventure")
          const qTokens = nq.split(' ').filter(Boolean);
          const tTokens = nt.split(' ').filter(Boolean);
          if (qTokens.length > 0 && tTokens.length > 0) {
            return qTokens.every((qt) => tTokens.some((tt) => tt.startsWith(qt)));
          }
          return false;
        };

        const matchesSearch =
          !shelfSearchQuery.trim() ||
          matchesQueryText(item?.title || '', shelfSearchQuery) ||
          (Boolean(translatedShelfQuery) && matchesQueryText(item?.title || '', translatedShelfQuery));
        
        const isLoose = isLooseEpisodeOrSeason(item);
        const isSeriesOrRegular = item.item_type !== 'episode' && item.item_type !== 'season' && !item.external_id?.startsWith('tvm-ep-');

        if (!matchesMedia || !matchesSearch || (!isSeriesOrRegular && !isLoose)) return false;

        // Status subcategory filter (active when a specific category is selected)
        if (mediaFilter !== 'all' && shelfStatusFilter !== 'all') {
          const itemStatus = getItemShelfStatus(item);
          if (itemStatus !== shelfStatusFilter) return false;
        }

        return true;
      })
      .sort((a, b) => {
        const dateA = new Date(a.completed_at || a.updated_at || 0).getTime();
        const dateB = new Date(b.completed_at || b.updated_at || 0).getTime();
        return dateB - dateA;
      });
  }, [libraryItems, mediaFilter, shelfSearchQuery, translatedShelfQuery, shelfStatusFilter, getItemShelfStatus, isOwnProfile]);

  const categoryItemCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: 0,
      movie: 0,
      series: 0,
      anime: 0,
      book: 0,
      comic: 0,
      manga: 0,
      game: 0
    };
    for (const item of visualLibraryItems) {
      counts.all++;
      if (item.item_type === 'series' || item.item_type === 'episode' || item.item_type === 'season') {
        counts.series = (counts.series || 0) + 1;
      } else if (counts[item.item_type] !== undefined) {
        counts[item.item_type]++;
      }
    }
    return counts;
  }, [visualLibraryItems]);

  const visibleSubcategories = useMemo(() => {
    if (mediaFilter === 'all') return [];
    const currentMediaItems = visualLibraryItems.filter((item: LibraryItem) => {
      if (mediaFilter === 'series') return item.item_type === 'series' || item.item_type === 'episode' || item.item_type === 'season';
      if (mediaFilter === 'anime') return item.item_type === 'anime';
      return item.item_type === mediaFilter;
    });
    const subcategories = getSubcategoriesForMedia(mediaFilter, currentMediaItems);
    return subcategories.filter((sub: any) => sub.id === 'all' || sub.count > 0);
  }, [mediaFilter, visualLibraryItems, getSubcategoriesForMedia]);

  const isFavorite = selectedItem && libraryItems.some(li =>
    li.item_type === selectedItem.item_type &&
    li.external_id === selectedItem.external_id &&
    li.is_favorite
  );

  if (profileNotFound && !loading) {
    const isEs = language === 'es';
    return (
      <div className="profile-not-found-page">
        <style>{`
          .profile-not-found-page {
            min-height: 75vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 2rem 1rem;
            box-sizing: border-box;
          }
          .profile-not-found-inner {
            max-width: 480px;
            width: 100%;
            text-align: center;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 1.25rem;
          }
          .profile-not-found-actions {
            display: flex;
            gap: 0.75rem;
            flex-wrap: wrap;
            justify-content: center;
            width: 100%;
            margin-top: 0.4rem;
          }
          .profile-not-found-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 0.5rem;
            padding: 0.65rem 1.4rem;
            font-size: 0.92rem;
            text-decoration: none;
            box-sizing: border-box;
            border-radius: 10px;
          }
          @media (max-width: 640px) {
            .profile-not-found-page {
              min-height: calc(100dvh - 140px);
              padding: 1.5rem 1.25rem;
            }
            .profile-not-found-actions {
              flex-direction: column;
              gap: 0.65rem;
            }
            .profile-not-found-btn {
              width: 100%;
              min-height: 46px;
            }
          }
        `}</style>
        <div className="profile-not-found-inner">
          <div style={{
            width: '72px',
            height: '72px',
            borderRadius: '50%',
            background: 'color-mix(in srgb, var(--accent-primary) 12%, transparent)',
            border: '1.5px solid color-mix(in srgb, var(--accent-primary) 35%, transparent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--accent-primary)',
          }}>
            <Users size={34} />
          </div>
          <div>
            <h1 style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 0.45rem 0' }}>
              {isEs ? 'Usuario no encontrado' : 'User not found'}
            </h1>
            <p style={{ fontSize: '0.94rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
              {isEs
                ? `El perfil "@${targetUserIdentifier || ''}" no existe o cambió su nombre de usuario.`
                : `The profile "@${targetUserIdentifier || ''}" does not exist or changed their username.`}
            </p>
          </div>
          <div className="profile-not-found-actions">
            <Link to="/" className="btn-primary profile-not-found-btn">
              {isEs ? 'Volver al Inicio' : 'Back to Home'}
            </Link>
            <Link
              to="/search"
              className="profile-not-found-btn"
              style={{
                background: 'var(--bg-tertiary)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
                fontWeight: 600,
              }}
            >
              {isEs ? 'Explorar' : 'Explore'}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div 
        style={{ 
          minHeight: '65vh', 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center',
          padding: '3rem 1rem'
        }}
      >
        <PathdLoader size="large" message={language === 'es' ? 'Cargando perfil...' : 'Loading profile...'} />
      </div>
    );
  }

  const profileTheme = getProfileTheme(profile?.is_pro ? profile?.profile_color : null, isLight);
  const profileScrollbarStyle = (
    <style>{`:root, html, body { --scrollbar-thumb: color-mix(in srgb, ${profileTheme.accent} 72%, transparent) !important; --scrollbar-thumb-hover: ${profileTheme.accent} !important; }`}</style>
  );

  const renderGuideMediaIcon = (mt: string) => {
    switch (mt) {
      case 'movie':
        return <span key={mt} style={{ display: 'inline-flex', alignItems: 'center' }} title={language === 'es' ? 'Películas' : 'Movies'}><Film size={13} color="var(--color-movie)" /></span>;
      case 'series':
        return <span key={mt} style={{ display: 'inline-flex', alignItems: 'center' }} title={language === 'es' ? 'Series' : 'TV Shows'}><Tv size={13} color="var(--color-series)" /></span>;
      case 'anime':
        return <span key={mt} style={{ display: 'inline-flex', alignItems: 'center' }} title="Anime"><AnimeVeinIcon size={13} color="var(--color-anime)" /></span>;
      case 'manga':
        return <span key={mt} style={{ display: 'inline-flex', alignItems: 'center' }} title="Manga"><MessageCircle size={13} color="var(--color-manga)" /></span>;
      case 'game':
        return <span key={mt} style={{ display: 'inline-flex', alignItems: 'center' }} title={language === 'es' ? 'Juegos' : 'Games'}><Gamepad2 size={13} color="var(--color-game)" /></span>;
      case 'book':
        return <span key={mt} style={{ display: 'inline-flex', alignItems: 'center' }} title={language === 'es' ? 'Libros' : 'Books'}><Book size={13} color="var(--color-book)" /></span>;
      case 'comic':
        return <span key={mt} style={{ display: 'inline-flex', alignItems: 'center' }} title={language === 'es' ? 'Cómics' : 'Comics'}><MessageSquare size={13} color="var(--color-comic)" /></span>;
      default:
        return null;
    }
  };

  const renderGuideCard = (list: any, isSaved: boolean) => {
    const guideItemsCount = list.items_count ?? list.items?.length ?? 0;
    const gTheme = list.accent_color ? getProfileTheme(list.accent_color, isLight) : null;
    const guideAccent = gTheme ? gTheme.accent : 'var(--color-guide, #2DD4BF)';
    const guideAccentText = gTheme
      ? ((gTheme.cssVariables as any)['--accent-text'] || '#fff')
      : '#fff';
    const guideColorVars: React.CSSProperties = (gTheme
      ? {
          '--guide-accent': gTheme.accent,
          '--title-hover-color': gTheme.accent,
          '--card-hover-glow': gTheme.glow,
          '--accent-primary': gTheme.accent,
        }
      : {
          '--guide-accent': 'var(--color-guide)',
          '--title-hover-color': 'var(--color-guide)',
        }) as unknown as React.CSSProperties;

    const visibilityLabel = list.visibility === 'draft'
      ? (language === 'es' ? 'Borrador' : 'Draft')
      : list.visibility === 'private'
        ? (language === 'es' ? 'Privada' : 'Private')
        : list.visibility === 'unlisted'
          ? (language === 'es' ? 'No listada' : 'Unlisted')
          : (language === 'es' ? 'Pública' : 'Public');

    const visibilityBg = list.visibility === 'draft'
      ? 'rgba(245, 158, 11, 0.92)'
      : list.visibility === 'private'
        ? 'rgba(15, 23, 42, 0.88)'
        : list.visibility === 'unlisted'
          ? 'rgba(100, 116, 139, 0.9)'
          : 'rgba(45, 212, 191, 0.9)';

    const visibilityColor = list.visibility === 'draft' ? '#0f172a' : '#ffffff';
    const creatorName = list.creator_username || 'Comunidad de Pathd';

    return (
      <div
        key={list.id}
        className="activity-card activity-card-portrait guide-explore-card profile-guide-card"
        style={{
          minWidth: '240px',
          width: '240px',
          background: 'var(--bg-secondary)',
          border: '1px solid var(--border-color)',
          borderRadius: '12px',
          overflow: 'hidden',
          cursor: 'pointer',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          transition: 'transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease',
          ...guideColorVars
        }}
        onClick={() => handleOpenGuide(list.id)}
      >
        <div
          style={{
            padding: '0.5rem 0.75rem',
            borderBottom: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '0.5rem'
          }}
        >
          <div
            className="card-item-title"
            style={{
              fontSize: '0.85rem',
              fontWeight: 600,
              lineHeight: 1.3,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              flex: 1,
              minWidth: 0,
              transition: 'color 0.2s ease'
            }}
            title={list.title}
          >
            {list.title}
          </div>
          {(list.average_rating != null || (list.saves_count || 0) > 0) && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-end',
                gap: '2px',
                flexShrink: 0,
                paddingTop: '1px'
              }}
            >
              {(list.saves_count || 0) > 0 && (
                <span
                  title={language === 'es' ? 'Seguidores de la guía' : 'Guide followers'}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    color: '#ec4899',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    lineHeight: 1.2,
                    whiteSpace: 'nowrap'
                  }}
                >
                  <Users size={12} />
                  {list.saves_count >= 1000 ? `${(list.saves_count / 1000).toFixed(list.saves_count >= 10000 ? 0 : 1)}k` : list.saves_count}
                </span>
              )}
              {list.average_rating != null && (
                <span
                  title={language === 'es' ? 'Valoración promedio' : 'Average rating'}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    color: '#eab308',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    lineHeight: 1.2,
                    whiteSpace: 'nowrap'
                  }}
                >
                  <Star size={12} fill="#eab308" color="#eab308" />
                  {list.average_rating}
                </span>
              )}
            </div>
          )}
        </div>

        <div
          className="card-media-cover"
          style={{
            position: 'relative',
            width: '100%',
            height: '140px',
            background: 'linear-gradient(135deg, rgba(255,255,255,0.05), rgba(0,0,0,0.4))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden'
          }}
        >
          {list.banner_url ? (
            <img
              src={list.banner_url}
              alt={list.title}
              style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: list.banner_position || '50% 50%' }}
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          ) : list.covers && list.covers.length > 0 ? (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: list.covers.length >= 2 ? '1fr 1fr' : '1fr',
                gridTemplateRows: list.covers.length >= 3 ? '1fr 1fr' : '1fr',
                width: '100%',
                height: '100%',
                gap: '2px',
                background: '#000'
              }}
            >
              {list.covers.slice(0, 4).map((img: string, cIdx: number) => (
                <img
                  key={cIdx}
                  src={img}
                  alt=""
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              ))}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
              <BookOpen size={28} color={guideAccent} />
            </div>
          )}

          {isOwnProfile && (
            <span
              className="guide-visibility-badge"
              style={{
                position: 'absolute',
                top: '6px',
                left: '6px',
                fontSize: '0.7rem',
                padding: '0.15rem 0.45rem',
                borderRadius: '4px',
                background: visibilityBg,
                color: visibilityColor,
                fontWeight: 700,
                backdropFilter: 'blur(4px)',
                zIndex: 2
              }}
            >
              {visibilityLabel}
            </span>
          )}

          {list.user_is_completed && (
            <span
              title={language === 'es' ? 'Guía completada (Logro)' : 'Completed guide (Achievement)'}
              style={{
                position: 'absolute',
                top: '6px',
                right: '6px',
                fontSize: '0.68rem',
                padding: '0.15rem 0.45rem',
                borderRadius: '999px',
                background: 'linear-gradient(135deg, rgba(250, 204, 21, 0.95), rgba(245, 158, 11, 0.95))',
                color: '#0f172a',
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
                boxShadow: '0 2px 8px rgba(245, 158, 11, 0.35)',
                zIndex: 2
              }}
            >
              <Trophy size={11} />
              <span>{language === 'es' ? 'Completada' : 'Completed'}</span>
            </span>
          )}

          {(() => {
            const completed = list.user_completed_count ?? 0;
            const total = list.user_effective_total ?? guideItemsCount;
            const pctRounded = list.user_progress_percentage != null ? Math.round(list.user_progress_percentage) : 0;
            const badgeText = `${completed}/${total} - ${pctRounded}%`;
            return (
              <span
                className="guide-progress-badge-desktop"
                title={language === 'es'
                  ? `Progreso: ${badgeText}`
                  : `Progress: ${badgeText}`}
                style={{
                  position: 'absolute',
                  bottom: '6px',
                  right: '6px',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: '6px',
                  background: pctRounded >= 100
                    ? guideAccent
                    : 'rgba(15, 23, 42, 0.84)',
                  color: pctRounded >= 100
                    ? guideAccentText
                    : '#ffffff',
                  border: `1px solid ${guideAccent}`,
                  backdropFilter: 'blur(4px)',
                  zIndex: 2,
                  whiteSpace: 'nowrap'
                }}
              >
                {badgeText}
              </span>
            );
          })()}
        </div>

        <GuideMediaTypeBar mediaTypeCounts={list.media_type_counts} language={language} />

        <div
          className="card-body-content"
          style={{
            padding: '0.75rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.25rem',
            flex: 1,
            minHeight: '2.5rem',
            justifyContent: 'center'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <div
              style={{
                width: '16px',
                height: '16px',
                borderRadius: '50%',
                background: guideAccent,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '0.62rem',
                fontWeight: 700,
                color: guideAccentText,
                overflow: 'hidden',
                flexShrink: 0
              }}
            >
              {list.creator_photo_url ? (
                <img src={list.creator_photo_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                creatorName.charAt(0).toUpperCase() || 'P'
              )}
            </div>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {creatorName}
            </span>
          </div>

          {(() => {
            const completed = list.user_completed_count ?? 0;
            const total = list.user_effective_total ?? guideItemsCount;
            const pctRounded = list.user_progress_percentage != null ? Math.round(list.user_progress_percentage) : 0;
            const badgeText = `${completed}/${total} - ${pctRounded}%`;
            return (
              <div className="guide-mobile-badges-row" style={{ alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                <span
                  className="guide-progress-badge-mobile"
                  title={language === 'es'
                    ? `Progreso: ${badgeText}`
                    : `Progress: ${badgeText}`}
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    padding: '0.1rem 0.45rem',
                    borderRadius: '5px',
                    background: pctRounded >= 100
                      ? guideAccent
                      : 'rgba(15, 23, 42, 0.84)',
                    color: pctRounded >= 100
                      ? guideAccentText
                      : '#ffffff',
                    border: `1px solid ${guideAccent}`,
                    lineHeight: 1.25,
                    whiteSpace: 'nowrap'
                  }}
                >
                  {badgeText}
                </span>
              </div>
            );
          })()}
        </div>
      </div>
    );
  };

  const guideBtnBaseStyle: React.CSSProperties = {
    position: 'absolute',
    top: '50%',
    transform: 'translateY(-50%)',
    zIndex: 10,
    background: 'var(--bg-tertiary)',
    border: '1.5px solid var(--border-color)',
    borderRadius: '50%',
    width: '40px',
    height: '40px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    boxShadow: '0 4px 6px rgba(0,0,0,0.3)',
    color: 'var(--text-primary)',
    transition: 'border-color 0.15s ease, background 0.1s ease, color 0.1s ease, transform 0.1s ease, opacity 0.2s ease, visibility 0.2s ease'
  };

  const handleMouseEnterGuideBtn = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.style.borderColor = 'var(--color-guide, #2DD4BF)';
  };
  const handleMouseLeaveGuideBtn = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.style.borderColor = 'var(--border-color)';
    e.currentTarget.style.background = 'var(--bg-tertiary)';
    e.currentTarget.style.color = 'var(--text-primary)';
  };
  const handleMouseDownGuideBtn = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.style.background = 'var(--color-guide, #2DD4BF)';
    e.currentTarget.style.borderColor = 'var(--color-guide, #2DD4BF)';
    e.currentTarget.style.color = '#0f172a';
  };
  const handleMouseUpGuideBtn = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.style.background = 'var(--bg-tertiary)';
    e.currentTarget.style.borderColor = 'var(--color-guide, #2DD4BF)';
    e.currentTarget.style.color = 'var(--text-primary)';
  };

  const getCreatedMaskImage = () => {
    if (canCreatedGuidesScrollLeft && canCreatedGuidesScrollRight) {
      return 'linear-gradient(to right, transparent 0px, transparent 45px, black 95px, black calc(100% - 95px), transparent calc(100% - 45px), transparent 100%)';
    } else if (canCreatedGuidesScrollLeft) {
      return 'linear-gradient(to right, transparent 0px, transparent 45px, black 95px, black 100%)';
    } else if (canCreatedGuidesScrollRight) {
      return 'linear-gradient(to right, black 0px, black calc(100% - 95px), transparent calc(100% - 45px), transparent 100%)';
    }
    return 'none';
  };

  const getSavedMaskImage = () => {
    if (canSavedGuidesScrollLeft && canSavedGuidesScrollRight) {
      return 'linear-gradient(to right, transparent 0px, transparent 45px, black 95px, black calc(100% - 95px), transparent calc(100% - 45px), transparent 100%)';
    } else if (canSavedGuidesScrollLeft) {
      return 'linear-gradient(to right, transparent 0px, transparent 45px, black 95px, black 100%)';
    } else if (canSavedGuidesScrollRight) {
      return 'linear-gradient(to right, black 0px, black calc(100% - 95px), transparent calc(100% - 45px), transparent 100%)';
    }
    return 'none';
  };

  const renderUnifiedGuidesSlide = () => {
    if (!profile) return null;

    const filteredGuides = unifiedProfileGuides.filter(g => {
      if (filterGuidesCompleted && !g.user_is_completed) return false;
      if (filterGuidesCreated && g.creator_id !== profile.id) return false;
      return true;
    });

    const measuredGuidesWidth = (guidesContainerWidth || shelfContainerWidth) > 0
      ? (guidesContainerWidth || shelfContainerWidth)
      : (typeof window !== 'undefined' ? Math.min(1200, window.innerWidth - 64) : 1000);
    const guideCols = Math.max(2, Math.floor((measuredGuidesWidth + 16) / 276));

    const emptyMessage = (filterGuidesCompleted || filterGuidesCreated)
      ? (language === 'es' ? 'No hay guías que coincidan con los filtros seleccionados.' : 'No guides match the selected filters.')
      : (language === 'es' ? 'No hay guías para mostrar.' : 'No guides to display.');

    return (
      <div
        ref={el => { if (el) (guidesContainerRef as any).current = el; }}
        style={{ width: '100%', flex: 1, display: 'flex', flexDirection: 'column', gap: '1.25rem', textAlign: 'left' }}
      >
        {/* Mobile View */}
        <div className="home-mobile-only" style={{ width: '100%' }}>
          {filteredGuides.length === 0 ? (
            <div className="glass-card" style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
              {emptyMessage}
            </div>
          ) : (
            <div className="mobile-vertical-stack">
              {filteredGuides.map(list => (
                <div key={list.id} className="profile-guide-item-wrapper" style={{ width: '100%' }}>
                  {renderGuideCard(list, true)}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Desktop View */}
        <div className="home-desktop-only" style={{ width: '100%' }}>
          {filteredGuides.length === 0 ? (
            <div className="glass-card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
              {emptyMessage}
            </div>
          ) : (
            <div
              className="profile-guides-responsive-grid"
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${guideCols}, minmax(0, 1fr))`,
                gap: '1rem',
                paddingTop: '4px',
                paddingBottom: '0.5rem',
                width: '100%',
                boxSizing: 'border-box'
              }}
            >
              {filteredGuides.map(list => (
                <div key={list.id} className="profile-guide-item-wrapper" style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}>
                  {renderGuideCard(list, true)}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderCreatedGuidesSlide = () => {
    if (!profile) return null;
    const measuredGuidesWidth = (guidesContainerWidth || shelfContainerWidth) > 0
      ? (guidesContainerWidth || shelfContainerWidth)
      : (typeof window !== 'undefined' ? Math.min(1200, window.innerWidth - 64) : 1000);
    const guideCols = Math.max(2, Math.floor((measuredGuidesWidth + 16) / 276));

    return (
      <div
        ref={el => { if (el) (guidesContainerRef as any).current = el; }}
        style={{ width: '100%', flex: 1, display: 'flex', flexDirection: 'column', gap: '1.5rem', textAlign: 'left' }}
      >
        {/* Mobile View */}
        <div className="home-mobile-only" style={{ width: '100%' }}>
          {profile.created_lists.length === 0 ? (
            <div className="glass-card" style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
              {language === 'es' ? 'Aún no has creado ninguna guía.' : 'You have not created any guides yet.'}
            </div>
          ) : (
            <div className="mobile-vertical-stack">
              {profile.created_lists.map(list => (
                <div key={list.id} className="profile-guide-item-wrapper" style={{ width: '100%' }}>
                  {renderGuideCard(list, false)}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Desktop View */}
        <div className="home-desktop-only" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', width: '100%' }}>
          {/* Desktop Sub-tabs Pills */}
          {renderDesktopGuidesSubtabs('created')}

          {/* Created Guides Section */}
          <div>

            {profile.created_lists.length === 0 ? (
              <div className="glass-card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                {language === 'es' ? 'Aún no has creado ninguna guía.' : 'You have not created any guides yet.'}
              </div>
            ) : (
              <div style={{ position: 'relative', width: '100%' }}>
                {/* Responsive Multi-Row Grid Mode (matching Shelf and Favorites) */}
                <div
                  ref={createdGuidesScrollRef}
                  className="profile-guides-responsive-grid"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${guideCols}, minmax(0, 1fr))`,
                    gap: '1rem',
                    paddingTop: '4px',
                    paddingBottom: '0.5rem',
                    width: '100%',
                    boxSizing: 'border-box'
                  }}
                >
                  {profile.created_lists.map(list => (
                    <div key={list.id} className="profile-guide-item-wrapper" style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}>
                      {renderGuideCard(list, false)}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderSavedGuidesSlide = () => {
    if (!profile) return null;
    const measuredGuidesWidth = (guidesContainerWidth || shelfContainerWidth) > 0
      ? (guidesContainerWidth || shelfContainerWidth)
      : (typeof window !== 'undefined' ? Math.min(1200, window.innerWidth - 64) : 1000);
    const guideCols = Math.max(2, Math.floor((measuredGuidesWidth + 16) / 276));

    return (
      <div
        ref={el => { if (el) (guidesContainerRef as any).current = el; }}
        style={{ width: '100%', flex: 1, display: 'flex', flexDirection: 'column', gap: '1.5rem', textAlign: 'left' }}
      >
        {/* Mobile View */}
        <div className="home-mobile-only" style={{ width: '100%' }}>
          {profile.saved_lists.length === 0 ? (
            <div className="glass-card" style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
              {language === 'es' ? 'Aún no tienes guías guardadas.' : 'You have no saved guides yet.'}
            </div>
          ) : (
            <div className="mobile-vertical-stack">
              {profile.saved_lists.map(list => (
                <div key={list.id} className="profile-guide-item-wrapper" style={{ width: '100%' }}>
                  {renderGuideCard(list, true)}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Desktop View */}
        <div className="home-desktop-only" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', width: '100%' }}>
          {/* Desktop Sub-tabs Pills */}
          {renderDesktopGuidesSubtabs('saved')}

          {/* Saved Guides Section */}
          <div>

            {profile.saved_lists.length === 0 ? (
              <div className="glass-card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                {language === 'es' ? 'Aún no tienes guías guardadas.' : 'You have no saved guides yet.'}
              </div>
            ) : (
              <div style={{ position: 'relative', width: '100%' }}>
                {/* Responsive Multi-Row Grid Mode (matching Shelf and Favorites) */}
                <div
                  ref={savedGuidesScrollRef}
                  className="profile-guides-responsive-grid"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${guideCols}, minmax(0, 1fr))`,
                    gap: '1rem',
                    paddingTop: '4px',
                    paddingBottom: '0.5rem',
                    width: '100%',
                    boxSizing: 'border-box'
                  }}
                >
                  {profile.saved_lists.map(list => (
                    <div key={list.id} className="profile-guide-item-wrapper" style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}>
                      {renderGuideCard(list, true)}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderDesktopGuidesSubtabs = (activeMode: 'created' | 'saved' | 'completed') => {
    if (!profile) return null;
    const completedCount = (profile.completed_guides || []).length;
    const subtabs: { id: 'created' | 'saved' | 'completed'; label: string; count: number; step: number; isAchievement?: boolean }[] = [
      { id: 'created', label: language === 'es' ? 'Guías creadas' : 'Created Guides', count: profile.created_lists.length, step: 1 },
      { id: 'saved', label: language === 'es' ? 'Guías guardadas' : 'Saved Guides', count: profile.saved_lists.length, step: 2 },
      { id: 'completed', label: language === 'es' ? 'Completadas' : 'Completed', count: completedCount, step: 3, isAchievement: true },
    ];
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', background: 'var(--bg-tertiary)', padding: '3px', borderRadius: '8px', gap: '4px', border: '1px solid var(--border-color)' }}>
          {subtabs.map(st => {
            const isActive = activeMode === st.id;
            const activeBg = st.isAchievement
              ? 'linear-gradient(135deg, #facc15, #f59e0b)'
              : 'var(--color-guide, #2DD4BF)';
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => goToProfileStep(st.step)}
                style={{
                  border: 'none',
                  background: isActive ? activeBg : 'transparent',
                  color: isActive ? '#0f172a' : 'var(--text-secondary)',
                  padding: '6px 14px',
                  borderRadius: '6px',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem'
                }}
              >
                {st.isAchievement && <Trophy size={14} style={{ color: isActive ? '#0f172a' : '#f59e0b' }} />}
                <span>{st.label}</span>
                <span style={{ fontSize: '0.78rem', opacity: 0.9 }}>({st.count})</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderCompletedGuideAchievementCard = (list: any) => {
    const baseTotal = list.user_base_total ?? list.items_count ?? 0;
    const baseCompleted = list.user_base_completed ?? 0;
    const baseSkipped = list.user_base_skipped ?? 0;
    const extCount = list.user_extensions_count ?? 0;
    const extTotal = list.user_ext_total ?? 0;
    const extCompleted = list.user_ext_completed ?? 0;
    const extSkipped = list.user_ext_skipped ?? 0;
    const hasExtensions = extCount > 0 || extTotal > 0;
    const creatorName = list.creator_username || 'Comunidad de Pathd';

    return (
      <div
        key={list.id}
        className="glass-card"
        onClick={() => handleOpenGuide(list.id)}
        style={{
          position: 'relative',
          overflow: 'hidden',
          borderRadius: '14px',
          border: '1px solid rgba(250, 204, 21, 0.4)',
          background: 'var(--bg-secondary)',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.12)',
          cursor: 'pointer',
          display: 'flex',
          flexDirection: 'column',
          transition: 'transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease'
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.transform = 'translateY(-2px)';
          e.currentTarget.style.borderColor = 'rgba(250, 204, 21, 0.75)';
          e.currentTarget.style.boxShadow = '0 12px 28px rgba(0, 0, 0, 0.18)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = 'translateY(0)';
          e.currentTarget.style.borderColor = 'rgba(250, 204, 21, 0.4)';
          e.currentTarget.style.boxShadow = '0 8px 24px rgba(0, 0, 0, 0.12)';
        }}
      >
        {/* Guide Identity Row */}
        <div style={{ display: 'flex', gap: '0.85rem', padding: '0.85rem', alignItems: 'center' }}>
          <div
            style={{
              width: '58px',
              height: '76px',
              borderRadius: '8px',
              overflow: 'hidden',
              flexShrink: 0,
              background: 'var(--bg-tertiary)',
              border: '1px solid rgba(250, 204, 21, 0.35)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            {list.banner_url ? (
              <img
                src={list.banner_url}
                alt={list.title}
                style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: list.banner_position || '50% 50%' }}
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
            ) : list.covers && list.covers.length > 0 ? (
              <img
                src={list.covers[0]}
                alt={list.title}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
            ) : (
              <Trophy size={22} color="#f59e0b" />
            )}
          </div>

          <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.5rem' }}>
              <div
                style={{
                  fontWeight: 700,
                  fontSize: '0.98rem',
                  color: 'var(--text-primary)',
                  lineHeight: 1.25,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden'
                }}
              >
                {list.title}
              </div>
              <span
                style={{
                  flexShrink: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  padding: '0.18rem 0.5rem',
                  borderRadius: '999px',
                  background: '#facc15',
                  color: '#0f172a'
                }}
              >
                <Trophy size={11} />
                <span>100%</span>
              </span>
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              {language === 'es' ? 'Por' : 'By'} <span style={{ color: list.creator_profile_color || 'var(--text-primary)', fontWeight: 600 }}>{creatorName}</span>
            </div>
          </div>
        </div>

        {/* Breakdown Boxes */}
        <div style={{ padding: '0 0.85rem 0.85rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          {/* Base Guide Breakdown */}
          <div
            style={{
              background: isLight ? 'rgba(15, 23, 42, 0.04)' : 'rgba(255, 255, 255, 0.04)',
              border: '1px solid var(--border-color)',
              borderRadius: '10px',
              padding: '0.6rem 0.75rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.4rem'
            }}
          >
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {language === 'es' ? 'Guía base' : 'Base guide'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.4rem' }}>
              <div>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)' }}>{baseTotal}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Totales' : 'Total'}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#22c55e' }}>{baseCompleted}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Consumidas' : 'Consumed'}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#f59e0b' }}>{baseSkipped}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Salteadas' : 'Skipped'}</div>
              </div>
            </div>
          </div>

          {/* Extensions Breakdown (only if extensions were added to the guide) */}
          {hasExtensions && (
            <div
              style={{
                background: isLight ? 'rgba(45, 212, 191, 0.08)' : 'rgba(45, 212, 191, 0.07)',
                border: '1px solid rgba(45, 212, 191, 0.25)',
                borderRadius: '10px',
                padding: '0.6rem 0.75rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem'
              }}
            >
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-guide, #2DD4BF)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                {language === 'es'
                  ? `Extensiones agregadas (${extCount})`
                  : `Added extensions (${extCount})`}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.4rem' }}>
                <div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#22c55e' }}>{extCompleted}</div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Consumidas' : 'Consumed'}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#f59e0b' }}>{extSkipped}</div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Salteadas' : 'Skipped'}</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderCompletedGuidesSlide = () => {
    if (!profile) return null;
    const completedGuides = profile.completed_guides || [];
    const measuredGuidesWidth = (guidesContainerWidth || shelfContainerWidth) > 0
      ? (guidesContainerWidth || shelfContainerWidth)
      : (typeof window !== 'undefined' ? Math.min(1200, window.innerWidth - 64) : 1000);
    const achievementCols = Math.max(1, Math.min(3, Math.floor((measuredGuidesWidth + 16) / 340)));

    return (
      <div
        ref={el => { if (el) (guidesContainerRef as any).current = el; }}
        style={{ width: '100%', flex: 1, display: 'flex', flexDirection: 'column', gap: '1.5rem', textAlign: 'left' }}
      >
        {/* Mobile View */}
        <div className="home-mobile-only" style={{ width: '100%' }}>
          {completedGuides.length === 0 ? (
            <div className="glass-card" style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem' }}>
              <Trophy size={28} color="#f59e0b" style={{ opacity: 0.7 }} />
              <span>
                {language === 'es'
                  ? 'Aún no hay guías completadas al 100%.'
                  : 'No 100% completed guides yet.'}
              </span>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', width: '100%' }}>
              {completedGuides.map(list => renderCompletedGuideAchievementCard(list))}
            </div>
          )}
        </div>

        {/* Desktop View */}
        <div className="home-desktop-only" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', width: '100%' }}>
          {renderDesktopGuidesSubtabs('completed')}

          <div>
            {completedGuides.length === 0 ? (
              <div className="glass-card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
                <Trophy size={32} color="#f59e0b" style={{ opacity: 0.75 }} />
                <span>
                  {language === 'es'
                    ? 'Aún no hay guías completadas al 100%.'
                    : 'No 100% completed guides yet.'}
                </span>
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${achievementCols}, minmax(0, 1fr))`,
                  gap: '1rem',
                  paddingTop: '4px',
                  paddingBottom: '0.5rem',
                  width: '100%',
                  boxSizing: 'border-box'
                }}
              >
                {completedGuides.map(list => renderCompletedGuideAchievementCard(list))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderMusicPeriodSelector = () => (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'var(--bg-secondary)', padding: '0.2rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
      {[
        { id: '7day', label: language === 'es' ? '7 días' : '7 days', icon: Clock },
        { id: '1month', label: language === 'es' ? '1 mes' : '1 month', icon: CalendarDays },
        { id: 'overall', label: language === 'es' ? 'Siempre' : 'All time', icon: InfinityIcon }
      ].map(p => {
        const isSelected = musicPeriod === p.id;
        const PeriodIcon = p.icon;
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => handleMusicPeriodChange(p.id as any)}
            className={`shelf-view-toggle-btn ${isSelected ? 'active' : ''}`}
            style={{
              padding: '0.3rem 0.65rem',
              borderRadius: '6px',
              fontSize: '0.78rem',
              fontWeight: isSelected ? 600 : 500,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              border: 'none',
              background: isSelected ? 'var(--color-music, #1DB954)' : 'transparent',
              color: isSelected ? '#ffffff' : 'var(--text-secondary)'
            }}
          >
            <PeriodIcon size={13} />
            <span>{p.label}</span>
          </button>
        );
      })}
    </div>
  );

  const renderLastFmConnectPanel = () => (
    <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px', textAlign: 'left', width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0, color: 'var(--text-primary)' }}>
            <Music size={20} color="#ef4444" />
            {language === 'es' ? 'Mostrar música escuchada (Last.fm)' : 'Show Currently Playing Music (Last.fm)'}
          </h2>
          <span
            style={{
              fontSize: '0.75rem',
              padding: '0.2rem 0.55rem',
              borderRadius: '6px',
              background: 'rgba(255, 255, 255, 0.05)',
              color: 'var(--text-muted)',
              border: '1px solid var(--border-color)',
              fontWeight: 600
            }}
          >
            {language === 'es' ? 'No conectado' : 'Not connected'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowMusicGuideModal(true)}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--accent-primary)',
            fontSize: '0.85rem',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            padding: '0.2rem 0.4rem',
            borderRadius: '6px'
          }}
        >
          <HelpCircle size={15} />
          {language === 'es' ? '¿Cómo conectar tu servicio de música?' : 'How to connect your music service?'}
        </button>
      </div>

      <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', margin: '0 0 1.25rem 0', lineHeight: 1.5 }}>
        {language === 'es'
          ? 'Conecta tu cuenta de Last.fm para mostrar en tiempo real la música que estás escuchando en Spotify, YouTube Music, Apple Music, Tidal o archivos locales en tu perfil.'
          : 'Connect your Last.fm account to display in real-time what music you are listening to on Spotify, YouTube Music, Apple Music, Tidal, or local players on your profile.'}
      </p>

      <div>
        <button
          type="button"
          onClick={handleLastFmLogin}
          className="btn-primary"
          style={{
            background: '#d51007',
            border: 'none',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.65rem 1.25rem',
            fontSize: '0.9rem',
            fontWeight: 600,
            boxShadow: '0 4px 14px rgba(213, 16, 7, 0.3)'
          }}
        >
          <Music size={16} />
          {language === 'es' ? 'Conectar con Last.fm' : 'Connect with Last.fm'}
        </button>
      </div>
    </div>
  );

  const renderMusicGrid = (type: 'artists' | 'albums' | 'tracks', items: any[], isLoading: boolean) => {
    if (isLoading) {
      return (
        <div style={{ padding: '3rem 1rem', display: 'flex', justifyContent: 'center' }}>
          <PathdLoader size="medium" message={language === 'es' ? 'Cargando música...' : 'Loading music...'} />
        </div>
      );
    }

    if (items.length === 0) {
      return (
        <div className="glass-card" style={{ padding: '3rem 2rem', textAlign: 'center', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
          <Music size={32} color="#ef4444" style={{ opacity: 0.8 }} />
          <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            {type === 'albums' && (language === 'es' ? 'No hay álbumes escuchados en este período.' : 'No albums played in this period.')}
            {type === 'artists' && (language === 'es' ? 'No hay artistas escuchados en este período.' : 'No artists played in this period.')}
            {type === 'tracks' && (language === 'es' ? 'No hay canciones escuchadas en este período.' : 'No tracks played in this period.')}
          </div>
          <p style={{ margin: 0, fontSize: '0.85rem', maxWidth: '450px', lineHeight: '1.45' }}>
            {isOwnProfile
              ? (language === 'es'
                ? 'Asegúrate de vincular tu reproductor de música (Spotify, Apple Music, YouTube Music, Deezer, Tidal, etc.) en Last.fm para que tus reproducciones se sincronicen automáticamente aquí.'
                : 'Make sure to connect your music player (Spotify, Apple Music, YouTube Music, Deezer, Tidal, etc.) in Last.fm so your scrobbles sync automatically here.')
              : (language === 'es'
                ? 'Este usuario aún no ha reproducido música en este período.'
                : 'This user has not played any music during this period.')}
          </p>
          {isOwnProfile && (
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center', marginTop: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setShowMusicGuideModal(true)}
                className="btn-secondary"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontSize: '0.85rem',
                  padding: '0.5rem 1rem'
                }}
              >
                <HelpCircle size={14} />
                {language === 'es' ? '¿Cómo conectar mi música?' : 'How to connect my music?'}
              </button>
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="profile-music-grid">
        {items.map((item, i) => {
          const itemArtist = type === 'artists' ? item.name : item.artist;
          const itemName = type === 'artists' ? undefined : item.name;
          const modalItemType = type === 'albums' ? 'album' : type === 'artists' ? 'artist' : 'track';

          return (
            <div
              key={`${item.name}-${i}`}
              className={`glass-card profile-music-card ${type === 'artists' ? 'profile-music-card-artist' : ''}`}
              onClick={() => {
                const targetRoute = modalItemType === 'artist'
                  ? `/music/artist/${encodeURIComponent(itemArtist)}`
                  : `/music/${modalItemType}/${encodeURIComponent(itemArtist)}/${encodeURIComponent(itemName || '')}`;
                navigate(targetRoute, {
                  state: {
                    backgroundLocation: location,
                    image: item.image
                  }
                });
              }}
              onMouseEnter={(e) => {
                if (window.innerWidth > 768) {
                  e.currentTarget.style.transform = 'translateY(-4px)';
                  e.currentTarget.style.borderColor = 'rgba(29, 185, 84, 0.5)';
                  e.currentTarget.style.boxShadow = '0 8px 24px rgba(29, 185, 84, 0.15)';
                }
                prefetchMusicDetails(modalItemType, itemArtist, itemName);
              }}
              onMouseLeave={(e) => {
                if (window.innerWidth > 768) {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.borderColor = 'var(--border-color)';
                  e.currentTarget.style.boxShadow = 'none';
                }
              }}
            >
              <span className="profile-music-rank-badge">
                #{i + 1}
              </span>

              {isOwnProfile && type === 'artists' && (() => {
                const cleanName = (item.name || '').trim().toLowerCase();
                const targetExt = `artist:${cleanName}`;
                const isArtistFav = displayedFavorites.some(f => f.item_type === 'music' && (f.external_id?.toLowerCase() === targetExt || f.title?.toLowerCase() === cleanName));

                return (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleArtistFavorite(item.name, item.image);
                    }}
                    className={`btn-favorite-heart profile-music-fav-btn ${isArtistFav ? 'is-favorite' : ''}`}
                    title={isArtistFav
                      ? (language === 'es' ? 'Quitar de favoritos' : 'Remove from Favorites')
                      : (language === 'es' ? 'Agregar artista a favoritos' : 'Add Artist to Favorites')
                    }
                  >
                    <Heart size={16} fill={isArtistFav ? 'var(--color-user, #F472B6)' : 'none'} />
                  </button>
                );
              })()}

              <div className="profile-music-artwork-wrap">
                {item.image && !item.image.includes('2a96cbd8b46e442fc41c2b86b821562f') && !item.image.includes('d41d8cd98f00b204e9800998ecf8427e') ? (
                  <img
                    src={item.image}
                    alt={item.name}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                      const fallback = e.currentTarget.nextElementSibling as HTMLElement;
                      if (fallback) fallback.style.display = 'flex';
                    }}
                  />
                ) : null}
                <div
                  className="profile-music-artwork-fallback"
                  style={{
                    display: (item.image && !item.image.includes('2a96cbd8b46e442fc41c2b86b821562f') && !item.image.includes('d41d8cd98f00b204e9800998ecf8427e')) ? 'none' : 'flex'
                  }}
                >
                  {type === 'artists' ? <Mic size={24} /> : type === 'tracks' ? <Headphones size={24} /> : <Disc size={24} />}
                </div>
              </div>

              <div className="profile-music-info">
                <h4 title={item.name}>
                  {item.name}
                </h4>
                {item.artist && (
                  <span className="profile-music-artist" title={item.artist}>
                    {item.artist}
                  </span>
                )}
              </div>

              <div className="profile-music-plays-wrap">
                <span className="profile-music-plays-badge">
                  {item.playcount} {language === 'es' ? 'reproducciones' : 'plays'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const renderMusicSlide = (type: 'artists' | 'albums' | 'tracks') => {
    if (!profile?.lastfm_username) {
      return renderLastFmConnectPanel();
    }

    return (
      <div style={{ width: '100%', flex: 1, display: 'flex', flexDirection: 'column', gap: '1.25rem', textAlign: 'left' }}>
        {/* Desktop Top Row: Content Type Selector (Left) and Period Selector (Right) */}
        <div className="home-desktop-only" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.85rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {[
              { id: 'artists', label: language === 'es' ? 'Artistas' : 'Artists', icon: Mic, step: 3 },
              { id: 'albums', label: language === 'es' ? 'Álbumes' : 'Albums', icon: Disc, step: 4 },
              { id: 'tracks', label: language === 'es' ? 'Canciones' : 'Tracks', icon: Headphones, step: 5 }
            ].map(tab => {
              const isSelected = type === tab.id;
              const IconComp = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => goToProfileStep(tab.step)}
                  className={`profile-category-tab ${isSelected ? 'selected' : ''}`}
                  style={{
                    padding: '0.35rem 0.85rem',
                    fontSize: '0.85rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    '--tab-color': 'var(--color-music, #1DB954)',
                    '--tab-text': '#ffffff'
                  } as React.CSSProperties}
                >
                  <IconComp size={14} color={isSelected ? '#ffffff' : 'var(--color-music, #1DB954)'} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Period selector: 7 días, 1 mes, Siempre */}
          {renderMusicPeriodSelector()}
        </div>

        {renderMusicGrid(type, musicMap[type] || [], musicLoadingMap[type])}
      </div>
    );
  };

  return (
    <div 
      className="profile-page-container"
      style={{ 
        position: 'relative',
        zIndex: 1,
        display: 'flex', 
        flexDirection: 'column', 
        flex: '1 0 auto',
        gap: '2.5rem', 
        width: '100%',
        minWidth: 0,
        maxWidth: '1200px', 
        margin: '0 auto', 
        padding: '2rem 0',
        ...profileTheme.cssVariables
      }}
    >
      {profileScrollbarStyle}

      {/* Immersive Ambient Background Wallpaper (Fixed Background Layer - Only for Premium) */}
      {getVisibleBackgroundUrl(profile) && (
        <div
          className="profile-bg-image-layer"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundImage: `url(${getVisibleBackgroundUrl(profile)})`,
            backgroundPosition: resolveResponsivePosition(profile?.background_position, isMobileViewport),
            backgroundSize: 'cover',
            backgroundRepeat: 'no-repeat',
            backgroundAttachment: 'fixed',
            zIndex: -1,
            pointerEvents: 'none',
          }}
        >
          {/* Subtle blur and atmospheric vignette */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: isLight
                ? 'radial-gradient(circle at center, rgba(241, 245, 249, 0.7) 0%, rgba(241, 245, 249, 0.88) 75%, rgba(241, 245, 249, 0.98) 100%)'
                : 'radial-gradient(circle at center, rgba(9, 13, 22, 0.65) 0%, rgba(9, 13, 22, 0.88) 75%, rgba(9, 13, 22, 0.97) 100%)',
              backdropFilter: 'blur(3px)',
            }}
          />
        </div>
      )}


      {/* Profile Header Card */}
      {profile && (
        <div 
          className={`profile-header-card${!(profile.is_pro && profile.banner_url) ? ' profile-header-no-banner' : ''}`} 
          style={{ 
            position: 'relative',
            display: 'flex', 
            gap: '1.25rem', 
            alignItems: 'center', 
            flexWrap: 'wrap', 
            padding: '2.25rem 2.25rem 1.75rem',
            borderRadius: '0 0 20px 20px',
            overflow: 'hidden',
            minHeight: '248px',
            background: profile.is_pro && profile.banner_url
              ? 'transparent'
              : (isLight ? 'rgba(255, 255, 255, 0.4)' : 'rgba(15, 23, 42, 0.28)'),
            border: 'none',
            boxShadow: 'none',
            margin: '0 -1.5rem -1.25rem -1.5rem',
            width: 'calc(100% + 3rem)',
            boxSizing: 'border-box',
          }}
        >
          {profile.is_pro && profile.banner_url && (
            <div
              className="profile-banner-image-layer"
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: 'inherit',
                backgroundImage: `${
                  isLight
                    ? 'linear-gradient(180deg, rgba(255, 255, 255, 0.28) 0%, rgba(241, 245, 249, 0.72) 55%, rgba(241, 245, 249, 1) 98%, rgba(241, 245, 249, 1) 100%)'
                    : 'linear-gradient(180deg, rgba(12, 14, 20, 0.32) 0%, rgba(12, 14, 20, 0.78) 55%, rgba(12, 14, 20, 1) 98%, rgba(12, 14, 20, 1) 100%)'
                }, url(${profile.banner_url})`,
                backgroundPosition: `center, ${resolveResponsivePosition(profile.banner_position, isMobileViewport)}`,
                backgroundSize: 'cover, cover',
                backgroundRepeat: 'no-repeat, no-repeat',
                zIndex: 0,
              }}
            />
          )}

          {/* Header Action Buttons (Share / Customize) */}
          {(isOwnProfile || !(profile as any).is_private) && (
            <div
              className="profile-header-actions"
              style={{
                position: 'absolute',
                top: '1.15rem',
                right: '1.15rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                zIndex: 3,
              }}
            >
              {isOwnProfile && (
                <button
                  type="button"
                  className="btn-secondary profile-action-circle-btn"
                  onClick={() => {
                    setShareCardInitialTab(activeProfileTab === 'favorites' ? 'favorites' : 'profile');
                    setShowShareCardModal(true);
                  }}
                  style={{
                    width: '38px',
                    height: '38px',
                    minWidth: '38px',
                    minHeight: '38px',
                    aspectRatio: '1 / 1',
                    padding: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '50%',
                    background: isLight ? 'rgba(255, 255, 255, 0.82)' : 'rgba(0, 0, 0, 0.58)',
                    backdropFilter: 'blur(10px)',
                    border: isLight ? '1px solid rgba(0, 0, 0, 0.12)' : '1px solid rgba(255, 255, 255, 0.2)',
                    color: isLight ? 'var(--text-primary)' : 'white',
                    cursor: 'pointer',
                    boxShadow: isLight ? '0 4px 12px rgba(0,0,0,0.08)' : '0 4px 14px rgba(0,0,0,0.3)',
                    transition: 'all 0.2s ease',
                    flexShrink: 0
                  }}
                  title={language === 'es' ? 'Compartir tarjeta de perfil' : 'Share profile card'}
                  aria-label={language === 'es' ? 'Compartir tarjeta de perfil' : 'Share profile card'}
                >
                  <Share2 size={18} />
                </button>
              )}

              {!isOwnProfile && currentUser && (
                <button
                  type="button"
                  onClick={handleToggleFollowProfileUser}
                  className="profile-action-circle-btn"
                  style={{
                    width: '38px',
                    height: '38px',
                    minWidth: '38px',
                    minHeight: '38px',
                    aspectRatio: '1 / 1',
                    padding: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '50%',
                    background: profile.is_following
                      ? (isLight ? 'rgba(16, 185, 129, 0.16)' : 'rgba(16, 185, 129, 0.22)')
                      : (profile as any).follow_request_pending
                        ? (isLight ? 'rgba(255, 255, 255, 0.82)' : 'rgba(0, 0, 0, 0.58)')
                        : 'var(--accent-primary)',
                    backdropFilter: 'blur(10px)',
                    border: profile.is_following
                      ? '1px solid rgba(16, 185, 129, 0.6)'
                      : (profile as any).follow_request_pending
                        ? '1px solid var(--accent-primary)'
                        : '1px solid transparent',
                    color: profile.is_following
                      ? '#10b981'
                      : (profile as any).follow_request_pending
                        ? 'var(--accent-primary)'
                        : 'var(--accent-text, #0f172a)',
                    cursor: 'pointer',
                    boxShadow: isLight ? '0 4px 12px rgba(0,0,0,0.08)' : '0 4px 14px rgba(0,0,0,0.3)',
                    transition: 'all 0.2s ease',
                    flexShrink: 0
                  }}
                  title={
                    profile.is_following
                      ? (language === 'es' ? 'Siguiendo' : 'Following')
                      : (profile as any).follow_request_pending
                        ? (language === 'es' ? 'Solicitud enviada' : 'Requested')
                        : (profile as any).is_private
                          ? (language === 'es' ? 'Solicitar seguir' : 'Request to follow')
                          : (language === 'es' ? 'Seguir' : 'Follow')
                  }
                  aria-label={
                    profile.is_following
                      ? (language === 'es' ? 'Siguiendo' : 'Following')
                      : (profile as any).follow_request_pending
                        ? (language === 'es' ? 'Solicitud enviada' : 'Requested')
                        : (profile as any).is_private
                          ? (language === 'es' ? 'Solicitar seguir' : 'Request to follow')
                          : (language === 'es' ? 'Seguir' : 'Follow')
                  }
                >
                  {profile.is_following || (profile as any).follow_request_pending ? (
                    <UserCheck size={17} />
                  ) : (
                    <UserPlus size={17} />
                  )}
                </button>
              )}

              {!isOwnProfile && (
                <div ref={profileMoreMenuRef} style={{ position: 'relative', flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => setShowProfileMoreMenu(prev => !prev)}
                    style={{
                      width: '32px',
                      height: '36px',
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: '8px',
                      background: 'transparent',
                      border: 'none',
                      color: isLight ? 'var(--text-primary)' : '#ffffff',
                      cursor: 'pointer',
                      filter: isLight ? 'none' : 'drop-shadow(0 1px 3px rgba(0, 0, 0, 0.5))',
                      transition: 'opacity 0.2s ease',
                      flexShrink: 0
                    }}
                    title={language === 'es' ? 'Más opciones' : 'More options'}
                    aria-label={language === 'es' ? 'Más opciones' : 'More options'}
                  >
                    <MoreVertical size={20} />
                  </button>

                  {showProfileMoreMenu && typeof window !== 'undefined' && window.innerWidth > 768 && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 0.5rem)',
                        right: 0,
                        minWidth: '190px',
                        background: isLight ? '#ffffff' : '#0f172a',
                        border: '1px solid var(--border-color)',
                        borderRadius: '12px',
                        padding: '0.35rem',
                        boxShadow: '0 14px 36px rgba(0, 0, 0, 0.5)',
                        zIndex: 50,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.2rem'
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShowProfileMoreMenu(false);
                          setShareCardInitialTab(activeProfileTab === 'favorites' ? 'favorites' : 'profile');
                          setShowShareCardModal(true);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.6rem',
                          width: '100%',
                          padding: '0.6rem 0.75rem',
                          border: 'none',
                          borderRadius: '8px',
                          background: 'transparent',
                          color: 'var(--text-primary)',
                          fontSize: '0.88rem',
                          fontWeight: 500,
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <Share2 size={16} />
                        {language === 'es' ? 'Compartir perfil' : 'Share profile'}
                      </button>
                      {currentUser && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowProfileMoreMenu(false);
                            setReportUserReason('offensive_username');
                            setReportUserDetails('');
                            setShowReportUserModal(true);
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.6rem',
                            width: '100%',
                            padding: '0.6rem 0.75rem',
                            border: 'none',
                            borderRadius: '8px',
                            background: 'transparent',
                            color: '#ef4444',
                            fontSize: '0.88rem',
                            fontWeight: 500,
                            cursor: 'pointer',
                            textAlign: 'left'
                          }}
                        >
                          <Flag size={16} />
                          {language === 'es' ? 'Reportar perfil' : 'Report profile'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {isOwnProfile && (
                <button
                  onClick={() => navigate('/customize')}
                  className="profile-customize-btn profile-action-circle-btn"
                  style={{
                    width: '38px',
                    height: '38px',
                    minWidth: '38px',
                    minHeight: '38px',
                    aspectRatio: '1 / 1',
                    padding: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '50%',
                    background: isLight ? 'rgba(255, 255, 255, 0.82)' : 'rgba(0, 0, 0, 0.58)',
                    backdropFilter: 'blur(10px)',
                    border: isLight ? '1px solid rgba(0, 0, 0, 0.12)' : '1px solid rgba(255, 255, 255, 0.2)',
                    color: isLight ? 'var(--text-primary)' : 'white',
                    cursor: 'pointer',
                    boxShadow: isLight ? '0 4px 12px rgba(0,0,0,0.08)' : '0 4px 14px rgba(0,0,0,0.3)',
                    transition: 'all 0.2s ease',
                    flexShrink: 0
                  }}
                  title={language === 'es' ? 'Personalizar perfil' : 'Customize profile'}
                >
                  <Pencil size={18} />
                </button>
              )}
            </div>
          )}

          {/* Top user row on mobile / Left avatar on desktop */}
          <div className="profile-header-top-row" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', width: '100%', position: 'relative', zIndex: 2 }}>
            <div
              className="profile-avatar-wrap"
              onClick={isOwnProfile ? () => navigate('/customize?modal=avatar') : undefined}
              title={isOwnProfile ? (language === 'es' ? 'Cambiar imagen de perfil' : 'Change profile picture') : undefined}
              style={{
                position: 'relative',
                zIndex: 2,
                flexShrink: 0,
                cursor: isOwnProfile ? 'pointer' : 'default',
              }}
            >
              {profile.photo_url ? (
                <div
                  className="profile-avatar-img"
                  style={{
                    width: 100,
                    height: 100,
                    borderRadius: '50%',
                    overflow: 'hidden',
                    border: '3px solid var(--accent-primary)',
                    boxShadow: 'var(--shadow-md)',
                  }}
                >
                  <img
                    src={profile.photo_url}
                    alt={profile.username}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      display: 'block',
                      ...getAvatarImageStyle(profile.photo_position),
                    }}
                  />
                </div>
              ) : (
                <div
                  className="profile-avatar-img"
                  style={{
                    width: 100,
                    height: 100,
                    borderRadius: '50%',
                    border: '3px solid var(--accent-primary)',
                    boxShadow: 'var(--shadow-md)',
                    background: 'linear-gradient(135deg, var(--accent-primary), #4f46e5)',
                    color: 'white',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '2.2rem',
                    fontWeight: 800,
                  }}
                >
                  {profile.username?.charAt(0).toUpperCase() || 'U'}
                </div>
              )}
            </div>

            <div className="profile-user-identity" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', minWidth: 0, flex: 1, textAlign: 'left' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h1 className="profile-username-heading" style={{ margin: 0, fontSize: '2rem', fontWeight: 800, lineHeight: 1.2 }}>{profile.username}</h1>

                {/* VIP Badge - only visible if viewer is Admin or VIP */}
                {profile.is_vip && (currentUser?.is_admin || currentUser?.is_vip) && (
                  <span
                    style={{
                      fontSize: '0.75rem',
                      background: 'rgba(139, 92, 246, 0.15)',
                      color: '#a78bfa',
                      padding: '0.2rem 0.55rem',
                      borderRadius: '6px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      border: '1px solid rgba(139, 92, 246, 0.3)',
                      cursor: 'default',
                      userSelect: 'none',
                    }}
                    title={language === 'es' ? 'Usuario VIP (Insignia visible solo para Admins y VIPs)' : 'VIP User (Badge visible only to Admins & VIPs)'}
                  >
                    <Crown size={13} />
                    VIP
                  </span>
                )}

                {profile.is_admin && (
                  <span
                    style={{
                      fontSize: '0.75rem',
                      background: 'rgba(239, 68, 68, 0.15)',
                      color: '#ef4444',
                      padding: '0.2rem 0.55rem',
                      borderRadius: '6px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      cursor: 'default',
                      userSelect: 'none',
                    }}
                  >
                    ADMIN
                  </span>
                )}
              </div>
              
              {/* Badges / Labels row below username */}
              <div className="profile-badges-row" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                {hasPremiumBadge(profile) && (
                  <span 
                    style={{ 
                      fontSize: '0.75rem',
                      background: 'rgba(245, 158, 11, 0.15)',
                      color: '#f59e0b',
                      padding: '0.2rem 0.55rem',
                      borderRadius: '6px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      border: '1px solid rgba(245, 158, 11, 0.3)',
                      cursor: 'default',
                      userSelect: 'none'
                    }}
                  >
                    <Crown size={13} />
                    PREMIUM
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Details below top row: Join date, mobile follow button, stats, and last.fm */}
          <div className="profile-header-details-wrap" style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', gap: '0.65rem', width: '100%', textAlign: 'left' }}>
            <p className="profile-join-date" style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Calendar size={15} /> {language === 'es' ? 'Miembro desde' : 'Joined'} {formatDate(new Date(profile.created_at))}
            </p>

            <div className="profile-stats-row" style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', alignItems: 'center', width: '100%' }}>
              {isOwnProfile ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleOpenFollowModal('followers')}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: '0.2rem 0.45rem',
                      borderRadius: '6px',
                      color: 'inherit',
                      cursor: 'pointer',
                      fontSize: 'inherit',
                      display: 'inline-flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      textAlign: 'left',
                      gap: '0.1rem',
                      lineHeight: 1.2,
                      transition: 'all 0.2s ease'
                    }}
                    onMouseEnter={e => { e.currentTarget.style.color = 'var(--accent-primary)'; e.currentTarget.style.background = 'rgba(129, 140, 248, 0.1)'; }}
                    onMouseLeave={e => { e.currentTarget.style.color = 'inherit'; e.currentTarget.style.background = 'none'; }}
                    title={`${language === 'es' ? 'Ver seguidores' : 'View followers'} (${formatExactCount(profile.followers_count ?? 0, language)})`}
                  >
                    <strong style={{ color: 'var(--text-primary)', fontSize: '1.05rem', fontWeight: 700 }}>{formatCompactCount(profile.followers_count ?? 0, language)}</strong>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Seguidores' : 'Followers'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenFollowModal('following')}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: '0.2rem 0.45rem',
                      borderRadius: '6px',
                      color: 'inherit',
                      cursor: 'pointer',
                      fontSize: 'inherit',
                      display: 'inline-flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      textAlign: 'left',
                      gap: '0.1rem',
                      lineHeight: 1.2,
                      transition: 'all 0.2s ease'
                    }}
                    onMouseEnter={e => { e.currentTarget.style.color = 'var(--accent-primary)'; e.currentTarget.style.background = 'rgba(129, 140, 248, 0.1)'; }}
                    onMouseLeave={e => { e.currentTarget.style.color = 'inherit'; e.currentTarget.style.background = 'none'; }}
                    title={`${language === 'es' ? 'Ver seguidos' : 'View following'} (${formatExactCount(profile.following_count ?? 0, language)})`}
                  >
                    <strong style={{ color: 'var(--text-primary)', fontSize: '1.05rem', fontWeight: 700 }}>{formatCompactCount(profile.following_count ?? 0, language)}</strong>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Seguidos' : 'Following'}</span>
                  </button>
                </>
              ) : (
                <>
                  <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.1rem', lineHeight: 1.2 }} title={formatExactCount(profile.followers_count ?? 0, language)}>
                    <strong style={{ color: 'var(--text-primary)', fontSize: '1.05rem', fontWeight: 700 }}>{formatCompactCount(profile.followers_count ?? 0, language)}</strong>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Seguidores' : 'Followers'}</span>
                  </span>
                  <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.1rem', lineHeight: 1.2 }} title={formatExactCount(profile.following_count ?? 0, language)}>
                    <strong style={{ color: 'var(--text-primary)', fontSize: '1.05rem', fontWeight: 700 }}>{formatCompactCount(profile.following_count ?? 0, language)}</strong>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Seguidos' : 'Following'}</span>
                  </span>
                </>
              )}
              <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.1rem', lineHeight: 1.2 }} title={formatExactCount(visualLibraryItems.length, language)}>
                <strong style={{ color: 'var(--text-primary)', fontSize: '1.05rem', fontWeight: 700 }}>{formatCompactCount(visualLibraryItems.length, language)}</strong>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'En estantería' : 'On Shelf'}</span>
              </span>
            </div>
            
            {/* Now Playing / Last.fm Widget (Hidden while music service is paused) */}
            {Boolean(hasMusic && profile?.lastfm_username) && (
              <div 
                className="profile-lastfm-widget"
                style={{ 
                  marginTop: '0.5rem', 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: '1rem', 
                  background: isLight ? 'rgba(255, 255, 255, 0.65)' : 'rgba(255, 255, 255, 0.05)', 
                  backdropFilter: 'blur(8px)',
                  padding: '0.65rem 1rem', 
                  borderRadius: '12px', 
                  border: isLight ? '1px solid rgba(0, 0, 0, 0.08)' : '1px solid var(--border-color)', 
                  width: 'fit-content',
                  maxWidth: '100%',
                  height: '76px',
                  minHeight: '76px',
                  maxHeight: '76px',
                  boxSizing: 'border-box',
                  cursor: nowPlaying ? 'pointer' : 'default',
                  transition: 'all 0.2s ease'
                }}
                onClick={() => {
                  if (nowPlaying) {
                    navigate(`/music/track/${encodeURIComponent(nowPlaying.artist)}/${encodeURIComponent(nowPlaying.name)}`, {
                      state: {
                        backgroundLocation: location,
                        image: nowPlaying.image
                      }
                    });
                  }
                }}
                onMouseEnter={(e) => {
                  if (nowPlaying) {
                    e.currentTarget.style.borderColor = 'rgba(29, 185, 84, 0.5)';
                    e.currentTarget.style.background = isLight ? 'rgba(29, 185, 84, 0.12)' : 'rgba(29, 185, 84, 0.08)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (nowPlaying) {
                    e.currentTarget.style.borderColor = isLight ? 'rgba(0, 0, 0, 0.08)' : 'var(--border-color)';
                    e.currentTarget.style.background = isLight ? 'rgba(255, 255, 255, 0.65)' : 'rgba(255, 255, 255, 0.05)';
                  }
                }}
              >
                {isLastFmLoading && !nowPlaying ? (
                  // Animated equalizer skeleton (Exact same 3-row layout and 48px box as loaded state)
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', width: '100%' }}>
                    <div style={{ width: '48px', height: '48px', borderRadius: '8px', background: 'rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: '22px' }}>
                        <style>{`
                          @keyframes eqWave {
                            0%, 100% { height: 5px; }
                            50% { height: 20px; }
                          }
                        `}</style>
                        <span style={{ width: '3.5px', background: profileTheme.accent, opacity: 1, borderRadius: '2px', animation: 'eqWave 1s ease-in-out infinite', animationDelay: '0s' }} />
                        <span style={{ width: '3.5px', background: profileTheme.accent, opacity: 0.85, borderRadius: '2px', animation: 'eqWave 1s ease-in-out infinite', animationDelay: '0.2s' }} />
                        <span style={{ width: '3.5px', background: profileTheme.accent, opacity: 0.7, borderRadius: '2px', animation: 'eqWave 1s ease-in-out infinite', animationDelay: '0.4s' }} />
                        <span style={{ width: '3.5px', background: profileTheme.accent, opacity: 0.55, borderRadius: '2px', animation: 'eqWave 1s ease-in-out infinite', animationDelay: '0.15s' }} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', minWidth: '180px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: profileTheme.accent, opacity: 0.7, animation: 'pulse 2s infinite' }} />
                        <div style={{ width: '85px', height: '9px', borderRadius: '4px', background: 'rgba(255,255,255,0.12)', animation: 'pulse 1.5s infinite' }} />
                      </div>
                      <div style={{ width: '170px', height: '13px', borderRadius: '4px', background: 'rgba(255,255,255,0.18)', animation: 'pulse 1.5s infinite' }} />
                      <div style={{ width: '105px', height: '10px', borderRadius: '4px', background: 'rgba(255,255,255,0.10)', animation: 'pulse 1.5s infinite' }} />
                    </div>
                  </div>
                ) : nowPlaying ? (
                  <>
                    <div style={{ width: '48px', height: '48px', borderRadius: '8px', overflow: 'hidden', background: '#222', flexShrink: 0 }}>
                      {nowPlaying.image ? (
                        <img src={nowPlaying.image} alt="Album Art" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                          <Music size={20} />
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '0.4rem', lineHeight: 1.2 }}>
                        {nowPlaying.is_playing ? (
                          <>
                            <span style={{ display: 'inline-block', width: '7px', height: '7px', background: '#10b981', borderRadius: '50%', animation: 'pulse 2s infinite' }} />
                            {language === 'es' ? 'Escuchando ahora' : 'Now Playing'}
                          </>
                        ) : (
                          language === 'es' ? 'Última canción escuchada' : 'Last Played'
                        )}
                      </span>
                      <div 
                        style={{ 
                          margin: '0.15rem 0', 
                          fontSize: '0.92rem', 
                          fontWeight: 600, 
                          color: 'var(--text-primary)', 
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          maxWidth: '260px',
                          lineHeight: 1.2
                        }}
                        title={nowPlaying.name}
                      >
                        {nowPlaying.name}
                      </div>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '260px', lineHeight: 1.2 }}>
                        {nowPlaying.artist}
                      </span>
                    </div>
                  </>
                ) : (
                  // Idle connected badge
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: profileTheme.border, display: 'flex', alignItems: 'center', justifyContent: 'center', color: profileTheme.accent }}>
                      <Music size={18} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>Last.fm</span>
                      <span 
                        style={{ fontSize: '0.85rem', color: 'var(--text-primary)', fontWeight: 500 }}
                      >
                        @{profile.lastfm_username}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Private Account Locked Screen */}
      {(profile as any)?.is_private_locked ? (
        <div
          className="glass-card"
          style={{
            padding: '4rem 2rem',
            textAlign: 'center',
            borderRadius: '16px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '1rem',
            maxWidth: '520px',
            margin: '2rem auto'
          }}
        >
          <div
            style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              background: 'rgba(124, 58, 237, 0.12)',
              border: '1px solid rgba(124, 58, 237, 0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--accent-primary)'
            }}
          >
            <Lock size={32} />
          </div>

          <h3 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {language === 'es' ? 'Esta cuenta es privada' : 'This account is private'}
          </h3>

          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: 1.5 }}>
            {language === 'es'
              ? 'Sigue a este usuario para ver su estantería cultural, guías creadas y actividad reciente.'
              : 'Follow this user to view their shelf, created guides, and recent cultural activity.'}
          </p>

          {currentUser && (
            <button
              onClick={handleToggleFollowProfileUser}
              className={(profile as any)?.follow_request_pending ? 'btn-secondary' : 'btn-primary'}
              style={{
                marginTop: '0.5rem',
                padding: '0.65rem 1.75rem',
                borderRadius: '25px',
                fontWeight: 600,
                fontSize: '0.92rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem'
              }}
            >
              {(profile as any)?.follow_request_pending ? (
                <>
                  <UserCheck size={18} color="var(--accent-primary)" />
                  <span>{language === 'es' ? 'Solicitud pendiente' : 'Request pending'}</span>
                </>
              ) : (
                <>
                  <UserPlus size={18} />
                  <span>{language === 'es' ? 'Solicitar seguir' : 'Request to follow'}</span>
                </>
              )}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Sentinel to detect when the sticky header becomes stuck */}
          <div ref={profileStickySentinelRef} style={{ height: '1px', width: '100%', pointerEvents: 'none' }} />

          {/* Sticky Header: Tabs + Active Tab Filters & Search (Desktop & Mobile) */}
          <div ref={profileStickyHeaderRef} className="profile-sticky-header-wrapper">
          {/* Tab Navigation */}
          <div
            ref={profileTabsNavRef}
            className="profile-tabs-nav"
            onMouseLeave={() => {
              const activeIdx = mainTabs.findIndex(t => t.id === activeProfileTab);
              moveDesktopProfileIndicator(activeIdx >= 0 ? activeIdx : 0);
            }}
            style={{
              display: 'flex',
              borderBottom: '1px solid var(--border-color)',
              gap: '1.5rem',
              position: 'relative',
              '--tab-progress': String(computeMainProgress(currentProfileStep, hasMusic)),
              '--profile-tab-count': hasMusic ? '6' : '5',
              '--profile-indicator-color': (
                activeProfileTab === 'shelf' ? 'var(--accent-primary)' :
                activeProfileTab === 'guides' ? 'var(--color-guide, #2DD4BF)' :
                activeProfileTab === 'music' ? 'var(--color-music, #1DB954)' :
                activeProfileTab === 'activity' ? 'var(--accent-primary)' :
                activeProfileTab === 'stats' ? '#38bdf8' :
                '#F472B6'
              )
            } as React.CSSProperties}
          >
            {mainTabs.map((tab, idx) => {
              const isActive = activeProfileTab === tab.id;
              const tabCount =
                tab.id === 'shelf' ? visualLibraryItems.length :
                tab.id === 'guides' ? uniqueGuidesCount :
                tab.id === 'favorites' ? displayedFavorites.length :
                undefined;
              return (
                <button
                  key={tab.id}
                  ref={el => { profileTabBtnRefs.current[idx] = el; }}
                  onClick={() => goToProfileStep(tab.step)}
                  onMouseEnter={() => moveDesktopProfileIndicator(idx)}
                  className={`profile-tab-btn ${isActive ? 'active' : ''}`}
                  title={tabCount !== undefined ? `${tab.label} (${formatExactCount(tabCount, language)})` : tab.label}
                  style={{
                    '--tab-color': tab.color,
                    '--tab-act': isActive ? '1' : '0'
                  } as React.CSSProperties}
                >
                  <span
                    className="profile-tab-icon"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: isActive ? tab.color : 'inherit',
                      transition: 'color 0.2s ease'
                    }}
                  >
                    {tab.id === 'shelf' ? (
                      isActive ? (
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                          <rect x="3" y="3" width="4.5" height="4.5" rx="1" />
                          <rect x="9.75" y="3" width="4.5" height="4.5" rx="1" />
                          <rect x="16.5" y="3" width="4.5" height="4.5" rx="1" />
                          <rect x="3" y="9.75" width="4.5" height="4.5" rx="1" />
                          <rect x="9.75" y="9.75" width="4.5" height="4.5" rx="1" />
                          <rect x="16.5" y="9.75" width="4.5" height="4.5" rx="1" />
                          <rect x="3" y="16.5" width="4.5" height="4.5" rx="1" />
                          <rect x="9.75" y="16.5" width="4.5" height="4.5" rx="1" />
                          <rect x="16.5" y="16.5" width="4.5" height="4.5" rx="1" />
                        </svg>
                      ) : (
                        <Grid size={18} strokeWidth={1.8} />
                      )
                    ) : tab.id === 'guides' ? (
                      isActive ? (
                        <svg width="18" height="18" viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M2 3h6a4 4 0 0 1 4 4v14.5a3 3 0 0 0-3-3.5H2zm20 0h-6a4 4 0 0 0-4 4v14.5a3 3 0 0 1 3-3.5h7z" fill="currentColor" stroke="currentColor" strokeWidth="1.2" />
                          <line x1="12" y1="7" x2="12" y2="18.5" stroke="var(--bg-primary, #090d16)" strokeWidth="1.6" />
                        </svg>
                      ) : (
                        <BookOpen size={18} strokeWidth={1.8} />
                      )
                    ) : tab.id === 'music' ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={isActive ? 2.2 : 1.8} strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 18V5l12-2v13" />
                        <circle cx="6" cy="18" r="3" fill={isActive ? 'currentColor' : 'none'} />
                        <circle cx="18" cy="16" r="3" fill={isActive ? 'currentColor' : 'none'} />
                      </svg>
                    ) : tab.id === 'activity' ? (
                      <History size={18} strokeWidth={isActive ? 2.2 : 1.8} />
                    ) : tab.id === 'stats' ? (
                      <BarChart3 size={18} strokeWidth={isActive ? 2.2 : 1.8} />
                    ) : (
                      <Heart size={18} fill={isActive ? 'currentColor' : 'none'} strokeWidth={isActive ? 2 : 1.8} />
                    )}
                  </span>
                  <span className="profile-tab-label">
                    <span>{tab.label}</span>
                    {tabCount !== undefined && (
                      <span className="profile-tab-count">{formatCompactCount(tabCount, language)}</span>
                    )}
                  </span>
                </button>
              );
            })}

            {/* Sliding Hover & Active Indicator for Desktop Profile Tabs */}
            <div
              ref={desktopProfileIndicatorRef}
              className="profile-tab-desktop-indicator home-desktop-only"
              style={{
                position: 'absolute',
                bottom: '-1px',
                left: 0,
                width: 0,
                height: '2px',
                background: 'var(--accent-primary)',
                opacity: 0,
                transition: 'transform 0.16s cubic-bezier(0.2, 0, 0, 1), width 0.16s cubic-bezier(0.2, 0, 0, 1), background-color 0.16s ease, opacity 0.12s ease',
                pointerEvents: 'none',
                willChange: 'transform, width'
              }}
            />

            {/* Single Continuous Sliding Indicator for Profile Tabs */}
            <div className="profile-tabs-sliding-indicator home-mobile-only" />
          </div>

          {/* Mobile Subtabs Header for Music (Sticky right below main tabs) */}
          {hasMusic && activeProfileTab === 'music' && (
            <div style={{ display: 'flex', flexDirection: 'column', width: '100%' }} className="home-mobile-only">
              <div
                ref={musicSubtabsNavRef}
                className="profile-music-mobile-tabs-container"
                style={{
                  '--music-subtab-progress': musicType === 'albums' ? '1' : musicType === 'tracks' ? '2' : '0'
                } as React.CSSProperties}
              >
                {[
                  { id: 'artists', label: language === 'es' ? 'Artistas' : 'Artists', step: 4 },
                  { id: 'albums', label: language === 'es' ? 'Álbumes' : 'Albums', step: 5 },
                  { id: 'tracks', label: language === 'es' ? 'Canciones' : 'Tracks', step: 6 }
                ].map((sub, sIdx) => {
                  const isSelected = musicType === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      ref={el => { musicSubtabBtnRefs.current[sIdx] = el; }}
                      className={`profile-music-mobile-tab-btn ${isSelected ? 'active' : ''}`}
                      onClick={() => goToProfileStep(sub.step)}
                      style={{
                        '--subtab-color': 'var(--color-music, #1DB954)',
                        '--subtab-act': isSelected ? '1' : '0'
                      } as React.CSSProperties}
                    >
                      <span>{sub.label}</span>
                    </button>
                  );
                })}
                <div className="profile-music-tab-sliding-indicator" />
              </div>

              {/* Period selector for mobile */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', width: '100%', paddingRight: '0.25rem', paddingLeft: '0.25rem', boxSizing: 'border-box', marginTop: '-0.25rem', marginBottom: '0.5rem' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'var(--bg-secondary)', padding: '0.2rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  {[
                    { id: '7day', label: language === 'es' ? '7 días' : '7 days', icon: Clock },
                    { id: '1month', label: language === 'es' ? '1 mes' : '1 month', icon: CalendarDays },
                    { id: 'overall', label: language === 'es' ? 'Siempre' : 'All time', icon: InfinityIcon }
                  ].map(p => {
                    const isSelected = musicPeriod === p.id;
                    const PeriodIcon = p.icon;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleMusicPeriodChange(p.id as any)}
                        className={`shelf-view-toggle-btn ${isSelected ? 'active' : ''}`}
                        style={{
                          padding: '0.3rem 0.65rem',
                          borderRadius: '6px',
                          fontSize: '0.78rem',
                          fontWeight: isSelected ? 600 : 500,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          border: 'none',
                          background: isSelected ? 'var(--color-music, #1DB954)' : 'transparent',
                          color: isSelected ? '#ffffff' : 'var(--text-secondary)'
                        }}
                      >
                        <PeriodIcon size={13} />
                        <span>{p.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Sticky Guides Controls (Matches Shelf filters height) */}
          {activeProfileTab === 'guides' && profile && (() => {
            const completedCount = unifiedProfileGuides.filter(g => Boolean(g.user_is_completed)).length;
            const createdCount = unifiedProfileGuides.filter(g => g.creator_id === profile.id).length;
            return (
              <div className="profile-shelf-controls-wrapper profile-guides-filter-row" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setFilterGuidesCompleted(prev => !prev)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    padding: '0.4rem 0.8rem',
                    borderRadius: '8px',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: filterGuidesCompleted ? '1px solid #f59e0b' : '1px solid var(--border-color)',
                    background: filterGuidesCompleted ? 'rgba(245, 158, 11, 0.16)' : 'var(--bg-secondary)',
                    color: filterGuidesCompleted ? '#f59e0b' : 'var(--text-secondary)',
                    transition: 'all 0.18s ease',
                  }}
                >
                  <Trophy size={14} style={{ color: filterGuidesCompleted ? '#f59e0b' : 'var(--text-muted)' }} />
                  <span>{language === 'es' ? 'Completadas' : 'Completed'}</span>
                  <span style={{ fontSize: '0.76rem', opacity: 0.85 }}>({completedCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFilterGuidesCreated(prev => !prev)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    padding: '0.4rem 0.8rem',
                    borderRadius: '8px',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: filterGuidesCreated ? '1px solid var(--color-guide, #2DD4BF)' : '1px solid var(--border-color)',
                    background: filterGuidesCreated ? 'rgba(45, 212, 191, 0.16)' : 'var(--bg-secondary)',
                    color: filterGuidesCreated ? 'var(--color-guide, #2DD4BF)' : 'var(--text-secondary)',
                    transition: 'all 0.18s ease',
                  }}
                >
                  <Check size={14} style={{ opacity: filterGuidesCreated ? 1 : 0.4 }} />
                  <span>{language === 'es' ? 'Creadas' : 'Created'}</span>
                  <span style={{ fontSize: '0.76rem', opacity: 0.85 }}>({createdCount})</span>
                </button>
              </div>
            );
          })()}

          {/* Sticky Shelf Controls (Category Filters, Status Subfilters, Search & View Toggle) */}
          {activeProfileTab === 'shelf' && (
            <div ref={shelfControlsWrapperRef} className="profile-shelf-controls-wrapper" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', alignItems: 'flex-start' }}>
              <div ref={shelfCategoryFiltersRef} className="profile-media-filters-row" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', width: '100%' }}>
                {(() => {
                  const orderedMedia = getOrderedCategories(isOwnProfile ? (profile?.category_order || currentUser?.category_order) : profile?.category_order);
                  const baseTypes = ['all', ...orderedMedia] as const;
                  const allowedTypes = baseTypes.filter(type => {
                    if (type === 'all') return true;
                    if (type === 'music') return false;
                    if (type === 'series') return libraryItems.some(item => item.item_type === 'series' || item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-'));
                    if (type === 'anime') return libraryItems.some(item => item.item_type === 'anime');
                    return libraryItems.some(item => item.item_type === type);
                  });
                  return allowedTypes.map(type => {
                    const typeColor = type === 'all' ? 'var(--accent-primary)' : `var(--color-${type})`;
                    const typeTextColor = type === 'all' ? 'var(--accent-text, #0f172a)' : `var(--color-text-${type})`;
                    const isSelected = mediaFilter === type;

                    const typeCount = categoryItemCounts[type] || 0;

                    return (
                      <button
                        key={type}
                        onClick={() => {
                          setMediaFilter(type as any);
                          setShelfStatusFilter('all');
                          setCurrentPage(1);
                        }}
                        className={`profile-category-tab ${isSelected ? 'selected' : ''}`}
                        title={type === 'all' ? (language === 'es' ? 'Todo' : 'All') :
                               type === 'movie' ? (language === 'es' ? 'Películas' : 'Movies') :
                               type === 'series' ? (language === 'es' ? 'Series' : 'TV Shows') :
                               type === 'anime' ? 'Anime' :
                               type === 'book' ? (language === 'es' ? 'Libros' : 'Books') :
                               type === 'comic' ? (language === 'es' ? 'Cómics' : 'Comics') :
                               type === 'manga' ? 'Mangas' :
                               type === 'game' ? (language === 'es' ? 'Juegos' : 'Games') : type}
                        style={{
                          padding: '0.35rem 0.85rem',
                          fontSize: '0.85rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.4rem',
                          textTransform: 'capitalize',
                          '--tab-color': typeColor,
                          '--tab-text': typeTextColor
                        } as React.CSSProperties}
                      >
                        <span className="profile-category-icon" style={{ display: 'inline-flex', alignItems: 'center' }}>
                          {getCategoryIcon(type, { size: 14, color: isSelected ? typeTextColor : typeColor })}
                        </span>
                        <span className="profile-category-label">
                          {type === 'all' ? (language === 'es' ? 'Todo' : 'All') :
                           type === 'movie' ? (language === 'es' ? 'Películas' : 'Movies') :
                           type === 'series' ? (language === 'es' ? 'Series' : 'TV Shows') :
                           type === 'anime' ? 'Anime' :
                           type === 'book' ? (language === 'es' ? 'Libros' : 'Books') :
                           type === 'comic' ? (language === 'es' ? 'Cómics' : 'Comics') :
                           type === 'manga' ? 'Mangas' :
                           type === 'game' ? (language === 'es' ? 'Juegos' : 'Games') : type}
                        </span>
                        <span
                          className="profile-category-count"
                          style={{
                            fontSize: '0.78rem',
                            opacity: isSelected ? 0.85 : 0.6,
                            fontWeight: isSelected ? 600 : 500,
                            lineHeight: 'inherit'
                          }}
                        >
                          ({typeCount})
                        </span>
                      </button>
                    );
                  });
                })()}
              </div>

              {/* Subcategories (Status Filters) */}
              {mediaFilter !== 'all' && visibleSubcategories.length > 1 && (
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  {visibleSubcategories.map((sub: any) => {
                    const isSelected = shelfStatusFilter === sub.id;
                    const catColor = `var(--color-${mediaFilter})`;
                    const catTextColor = `var(--color-text-${mediaFilter})`;

                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          setShelfStatusFilter(sub.id);
                          setCurrentPage(1);
                        }}
                        className={`profile-subcategory-tab ${isSelected ? 'selected' : ''}`}
                        style={{
                          '--tab-color': catColor,
                          '--tab-text': catTextColor
                        } as React.CSSProperties}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.28rem' }}>
                          {(sub as any).hasTrophy && (
                            <Trophy size={13} strokeWidth={2.2} style={{ flexShrink: 0 }} />
                          )}
                          <span>{sub.label}</span>
                        </span>
                        <span
                          style={{
                            fontSize: '0.75rem',
                            opacity: isSelected ? 0.85 : 0.6,
                            fontWeight: isSelected ? 600 : 500,
                            lineHeight: 'inherit'
                          }}
                        >
                          ({formatCompactCount(sub.count, language)})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Search Input Bar & Shelf Controls Row */}
              <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ width: '100%', maxWidth: '400px', position: 'relative' }}>
                  <input
                    type="text"
                    className="input-field"
                    value={shelfSearchQuery}
                    onChange={(e) => {
                      setShelfSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder={language === 'es' ? 'Buscar en la estantería...' : 'Search shelf...'}
                    style={{
                      width: '100%',
                      padding: shelfSearchQuery ? '0.5rem 2.35rem 0.5rem 1rem' : '0.5rem 1rem',
                      fontSize: '0.9rem',
                      boxSizing: 'border-box'
                    }}
                  />
                  {shelfSearchQuery && (
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        setShelfSearchQuery('');
                        setTranslatedShelfQuery('');
                        setCurrentPage(1);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setShelfSearchQuery('');
                          setTranslatedShelfQuery('');
                          setCurrentPage(1);
                        }
                      }}
                      title={language === 'es' ? 'Limpiar búsqueda' : 'Clear search'}
                      aria-label={language === 'es' ? 'Limpiar búsqueda' : 'Clear search'}
                      style={{
                        position: 'absolute',
                        right: '0.35rem',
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

                {filteredItems.length > 0 && (
                  <div className="home-desktop-only" style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.6rem' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', background: 'var(--bg-secondary)', padding: '0.2rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                      <button
                        type="button"
                        onClick={() => handleSetShelfViewMode('grid')}
                        className={`shelf-view-toggle-btn ${shelfViewMode === 'grid' ? 'active' : ''}`}
                        title={language === 'es' ? 'Modo cuadrícula' : 'Grid View'}
                        aria-label={language === 'es' ? 'Modo cuadrícula' : 'Grid View'}
                        style={{ padding: '0.3rem 0.55rem', borderRadius: '6px' }}
                      >
                        <LayoutGrid size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetShelfViewMode('list')}
                        className={`shelf-view-toggle-btn ${shelfViewMode === 'list' ? 'active' : ''}`}
                        title={language === 'es' ? 'Modo lista' : 'List View'}
                        aria-label={language === 'es' ? 'Modo lista' : 'List View'}
                        style={{ padding: '0.3rem 0.55rem', borderRadius: '6px' }}
                      >
                        <List size={16} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Sticky Favorites Category Filter Selectors */}
          {activeProfileTab === 'favorites' && displayedFavorites.length > 0 && (
            <div ref={favoritesCategoryFiltersRef} className="profile-media-filters-row" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', width: '100%' }}>
              {(() => {
                const orderedMedia = getOrderedCategories(isOwnProfile ? (profile?.category_order || currentUser?.category_order) : profile?.category_order);
                const baseTypes = ['all', ...orderedMedia] as const;
                const getFavTypeCount = (type: string) => {
                  if (type === 'all') return displayedFavorites.length;
                  if (type === 'series') {
                    return displayedFavorites.filter(item => item.item_type === 'series' || item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-')).length;
                  }
                  return displayedFavorites.filter(item => item.item_type === type).length;
                };
                const allowedTypes = baseTypes.filter(type => getFavTypeCount(type) > 0);
                return allowedTypes.map(type => {
                  const typeColor = type === 'all' ? 'var(--color-user, #F472B6)' : `var(--color-${type})`;
                  const typeTextColor = type === 'all' ? '#ffffff' : `var(--color-text-${type})`;
                  const isSelected = favoritesMediaFilter === type;
                  const typeCount = getFavTypeCount(type);
                  const typeLabel = type === 'all' ? (language === 'es' ? 'Todo' : 'All') :
                    type === 'movie' ? (language === 'es' ? 'Películas' : 'Movies') :
                    type === 'series' ? (language === 'es' ? 'Series' : 'TV Shows') :
                    type === 'anime' ? 'Anime' :
                    type === 'book' ? (language === 'es' ? 'Libros' : 'Books') :
                    type === 'comic' ? (language === 'es' ? 'Cómics' : 'Comics') :
                    type === 'manga' ? 'Mangas' :
                    type === 'game' ? (language === 'es' ? 'Juegos' : 'Games') :
                    type === 'music' ? (language === 'es' ? 'Música' : 'Music') : type;

                  return (
                    <button
                      key={type}
                      onClick={() => setFavoritesMediaFilter(type as any)}
                      className={`profile-category-tab ${isSelected ? 'selected' : ''}`}
                      title={typeLabel}
                      style={{
                        padding: '0.35rem 0.85rem',
                        fontSize: '0.85rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        textTransform: 'capitalize',
                        '--tab-color': typeColor,
                        '--tab-text': typeTextColor
                      } as React.CSSProperties}
                    >
                      <span className="profile-category-icon" style={{ display: 'inline-flex', alignItems: 'center' }}>
                        {getCategoryIcon(type, { size: 14, color: isSelected ? typeTextColor : typeColor })}
                      </span>
                      <span className="profile-category-label">
                        {typeLabel}
                      </span>
                      <span
                        className="profile-category-count"
                        style={{
                          fontSize: '0.78rem',
                          opacity: isSelected ? 0.85 : 0.6,
                          fontWeight: isSelected ? 600 : 500,
                          lineHeight: 'inherit'
                        }}
                      >
                        ({typeCount})
                      </span>
                    </button>
                  );
                });
              })()}
            </div>
          )}
          </div>

      {/* Tab Contents with SwipeViewPager */}
      <SwipeViewPager
        currentIndex={currentProfileStep}
        totalSlides={hasMusic ? 8 : 5}
        onSlideChange={goToProfileStep}
        onScrollProgress={handleScrollProgress}
        className="profile-swipe-pager"
        ignoreSelector={isCarouselFilter ? '.profile-scroll-carousel, .home-scroll-carousel, .scroll-fade-zone, .scroll-nav-arrow, .horizontal-scroll-content, .horizontal-scroll-container' : undefined}
      >
        {/* Slide 0: Shelf */}
        <div key="shelf" style={{ width: '100%', flex: 1 }}>
          <div className="profile-shelf-slide" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>

          {filteredItems.length === 0 ? (
            isLibraryLoading ? (
              <div className="glass-card" style={{ padding: '3rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <PathdLoader message={language === 'es' ? 'Cargando estantería...' : 'Loading shelf...'} />
              </div>
            ) : (
              <div className="glass-card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                {language === 'es' ? 'No hay elementos en esta categoría.' : 'No items found in this category.'}
              </div>
            )
          ) : (
            <div ref={shelfContainerRef} className="profile-shelf-items-wrapper" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* Shelf Items */}
              {(() => {
                const isMobileScreen = typeof window !== 'undefined' && window.innerWidth <= 768;
                const isGrid = !isMobileScreen && shelfViewMode === 'grid';
                // Compute how many ~180px cards fit across the container width so rows always stay full & balanced
                const measuredWidth = shelfContainerWidth > 0 ? shelfContainerWidth : (typeof window !== 'undefined' ? Math.min(1200, window.innerWidth - 64) : 1000);
                const shelfCols = Math.max(2, Math.floor((measuredWidth + 16) / 196));
                const visibleLimit = isGrid ? (shelfCols * shelfVisibleRows) : (shelfVisibleRows * 4);
                const visibleShelfItems = filteredItems.slice(0, visibleLimit);
                const remainingShelfCount = Math.max(0, filteredItems.length - visibleShelfItems.length);

                return (
                  <>
                    {/* Items Container */}
                    {(() => {

                // Helper to render media badges for Grid / List items
                const renderBadges = (item: LibraryItem) => {
                  const hasEverCompleted = (item.times_completed && item.times_completed > 0) || !!item.completed_at;
                  const badges = [];

                  if (item.item_type === 'app') {
                    badges.push({ text: 'App', color: 'var(--accent-primary, #f59e0b)', bg: 'rgba(245, 158, 11, 0.14)' });
                  } else if (item.status === 'dropped') {
                    badges.push({ text: language === 'es' ? 'Abandonado' : 'Dropped', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.15)' });
                  } else if (item.status === 'endless') {
                    badges.push({ text: language === 'es' ? 'Infinito' : 'Endless', color: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.15)' });
                  } else if (['plan_to_watch', 'plan_to_play', 'plan_to_read'].includes(item.status) || ((item.item_type === 'series' || item.item_type === 'anime') && !item.last_seen_episode && item.status !== 'completed' && item.status !== 'watching' && (!item.completed_episodes_count || item.completed_episodes_count === 0))) {
                    const planText = item.item_type === 'game'
                      ? (language === 'es' ? 'Por jugar' : 'Plan to play')
                      : ['book', 'comic', 'manga'].includes(item.item_type)
                      ? (language === 'es' ? 'Por leer' : 'Plan to read')
                      : (language === 'es' ? 'Por ver' : 'Plan to watch');
                    badges.push({ text: planText, color: '#a855f7', bg: 'rgba(168, 85, 247, 0.15)' });
                  } else if (item.item_type === 'game') {
                    if (hasEverCompleted) {
                      const hundredRuns = item.times_completed_hundred ?? (item.is_hundred_percent ? (item.times_completed || 1) : 0);
                      const standardRuns = item.times_completed_standard ?? (item.is_hundred_percent ? 0 : (item.times_completed || 1));
                      if (standardRuns > 0) {
                        badges.push({
                          text: standardRuns > 1 
                            ? `${language === 'es' ? 'Completado' : 'Completed'} x${standardRuns}`
                            : (language === 'es' ? 'Completado' : 'Completed'),
                          color: '#10b981',
                          bg: 'rgba(16, 185, 129, 0.15)'
                        });
                      }
                      if (hundredRuns > 0) {
                        badges.push({
                          text: hundredRuns > 1 ? `100% x${hundredRuns}` : '100%',
                          color: '#f59e0b',
                          bg: 'rgba(245, 158, 11, 0.15)',
                          isTrophy: true
                        });
                      }
                    } else if (item.status === 'playing') {
                      badges.push({ text: language === 'es' ? 'Jugando' : 'Playing', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                    }
                  } else if (item.item_type === 'movie') {
                    if (hasEverCompleted) {
                      badges.push({ text: language === 'es' ? 'Visto' : 'Watched', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' });
                    } else if (item.status === 'watching') {
                      badges.push({ text: language === 'es' ? 'Pausada' : 'Paused', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                    }
                  } else if (item.item_type === 'series' || item.item_type === 'anime') {
                    const cacheKey = `series_${item.external_id}`;
                    const cached = item.external_id ? (getCachedSeries(cacheKey) || getCachedSeries(`${item.external_id}_metadata`)) : null;
                    const anyItem = item as any;
                    const sStatus = cached?.status || anyItem.series_status;
                    const isEnded = sStatus === 'Ended' || sStatus === 'Finished' || sStatus === 'Canceled' || anyItem.is_ended === true || cached?.is_ended === true || (item.external_id ? seriesEndedMap[item.external_id] === true : false);
                    const isEndedKnown = Boolean(
                      sStatus ||
                      anyItem.is_ended !== undefined ||
                      cached?.is_ended !== undefined ||
                      (item.external_id && item.external_id in seriesEndedMap)
                    );

                    if ((hasEverCompleted || item.status === 'completed') && item.status !== 'watching') {
                      if (isEnded) {
                        badges.push({ text: language === 'es' ? 'Terminada' : 'Completed', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' });
                      } else if (isEndedKnown) {
                        badges.push({ text: language === 'es' ? 'Al día' : 'Up to date', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                      } else {
                        badges.push({ text: '...', color: 'var(--text-muted)', bg: 'rgba(255, 255, 255, 0.06)' });
                      }
                    } else if (item.status === 'watching') {
                      const cacheKeyAll = `${item.external_id}_all_episodes`;
                      const allEps = item.external_id ? (seriesEpisodesMap[item.external_id] || getCachedSeries(cacheKeyAll)) : null;
                      let isUpToDate = false;
                      if (allEps && Array.isArray(allEps) && allEps.length > 0) {
                        const nowMs = Date.now();
                        const canonicalAired = allEps.filter((e: any) => {
                          const isExtra = e.is_extra || e.ep_type === 'insignificant_special' || (e.season_number === 0 && !e.is_significant_special && e.ep_type !== 'significant_special');
                          if (isExtra) return false;
                          if (e.airstamp) return new Date(e.airstamp).getTime() <= nowMs;
                          if (e.airdate || e.air_date) {
                            const ad = e.airdate || e.air_date;
                            const at = e.airtime || '00:00';
                            return new Date(`${ad}T${at}:00Z`).getTime() <= nowMs;
                          }
                          return true;
                        });

                        const hasKnownCompletedCount = typeof item.completed_episodes_count === 'number';
                        const completedCount = item.completed_episodes_count ?? item.pages_read ?? 0;
                        if (canonicalAired.length > 0) {
                          if (hasKnownCompletedCount) {
                            isUpToDate = completedCount >= canonicalAired.length && completedCount > 0;
                          } else if (item.last_seen_episode) {
                            const lastAired = canonicalAired[canonicalAired.length - 1];
                            if (lastAired) {
                              const lastAiredS = lastAired.season_number ?? 1;
                              const lastAiredE = lastAired.episode_number;
                              const matchLast = item.last_seen_episode.match(/S(\d+)E(\d+)/i);
                              if (matchLast && lastAiredE != null) {
                                const seenS = parseInt(matchLast[1], 10);
                                const seenE = parseInt(matchLast[2], 10);
                                if (seenS > lastAiredS || (seenS === lastAiredS && seenE >= lastAiredE)) {
                                  isUpToDate = true;
                                }
                              }
                            }
                          }
                        }
                      }
                      if (isUpToDate) {
                        if (isEnded) {
                          badges.push({ text: language === 'es' ? 'Terminada' : 'Completed', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' });
                        } else {
                          badges.push({ text: language === 'es' ? 'Al día' : 'Up to date', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                        }
                      } else {
                        badges.push({ text: language === 'es' ? 'Viendo' : 'Watching', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                      }
                    }
                  } else if (['book', 'comic', 'manga'].includes(item.item_type)) {
                    if (item.item_type === 'comic') {
                      const cleanVolId = String(item.external_id || '').replace('cv_vol_', '').replace('cv_issue_', '').replace('cv_', '');
                      const volMeta = getCachedSeries(`comic_vol_${item.external_id}`) || getCachedSeries(`${item.external_id}_metadata`) || getCachedSeries(`cv_vol_${cleanVolId}_metadata`) || getCachedSeries(`series_${item.external_id}`);
                      const anyItem = item as any;
                      const sStatus = volMeta?.status || anyItem.series_status;
                      const currentYear = new Date().getFullYear();
                      const titleYearMatch = item.title ? String(item.title).match(/\b(19\d\d|20\d\d)\b/) : null;
                      const startYr = parseInt(item.release_date || volMeta?.start_year || volMeta?.first_air_date || (titleYearMatch ? titleYearMatch[1] : '0'));
                      const isEnded = sStatus === 'Ended' || anyItem.is_ended === true || volMeta?.is_ended === true || (startYr > 0 && startYr < currentYear - 1);

                      if ((hasEverCompleted || item.status === 'completed' || item.status === 'read') && item.status !== 'reading') {
                        if (isEnded) {
                          badges.push({ text: language === 'es' ? 'Leído' : 'Read', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' });
                        } else {
                          badges.push({ text: language === 'es' ? 'Al día' : 'Up to date', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                        }
                      } else if (item.status === 'reading') {
                        const cleanVolId = String(item.external_id || '').replace('cv_vol_', '').replace('cv_issue_', '').replace('cv_', '');
                        const allEps = getCachedSeries(`${cleanVolId}_all_episodes`) || getCachedSeries(`cv_vol_${cleanVolId}_all_episodes`) || getCachedSeries(`${item.external_id}_all_episodes`);
                        let isUpToDate = false;
                        if (allEps && Array.isArray(allEps) && allEps.length > 0) {
                          const nowMs = Date.now();
                          const releasedIssues = allEps.filter((e: any) => {
                            if (e.air_date || e.airdate) {
                              const ad = e.air_date || e.airdate;
                              return new Date(ad).getTime() <= nowMs;
                            }
                            return true;
                          });
                          const completedIssues = item.completed_episodes_count ?? item.pages_read ?? 0;
                          if (releasedIssues.length > 0 && completedIssues >= releasedIssues.length && completedIssues > 0) {
                            isUpToDate = true;
                          }

                          // If ANY issue is currently in progress (reading or pages_read > 0), the comic is NOT up to date!
                          const hasIssueInProgress = allEps.some((e: any) => {
                            const cleanId = String(e.id || e.external_id || '').replace('metron_issue_', '').replace('metron_', '').replace('cv_issue_', '').replace('cv_', '');
                            const extIdKey = String(e.external_id || e.id).startsWith('cv_') || String(e.external_id || e.id).startsWith('metron_') ? String(e.external_id || e.id) : `metron_issue_${cleanId}`;
                            const cached = getCachedSeries(`issue_state_${extIdKey}`) || getCachedSeries(`issue_state_cv_issue_${cleanId}`) || getCachedSeries(`issue_state_metron_issue_${cleanId}`) || getCachedSeries(`issue_state_${cleanId}`) || getCachedSeries(`issue_state_cv_issue_metron_issue_${cleanId}`);
                            return cached && cached.status !== 'read' && (cached.status === 'reading' || (cached.pages_read && cached.pages_read > 0));
                          });
                          if (hasIssueInProgress) {
                            isUpToDate = false;
                          }
                        }
                        if (isUpToDate) {
                          badges.push({ text: language === 'es' ? 'Al día' : 'Up to date', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                        } else {
                          badges.push({ text: language === 'es' ? 'Leyendo' : 'Reading', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                        }
                      }
                    } else {
                      if ((hasEverCompleted || item.status === 'completed' || item.status === 'read') && item.status !== 'reading') {
                        badges.push({ text: language === 'es' ? 'Leído' : 'Read', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' });
                      } else if (item.status === 'reading') {
                        badges.push({ text: language === 'es' ? 'Leyendo' : 'Reading', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                      }
                    }
                  }

                  if (item.item_type !== 'game' && item.times_completed && item.times_completed > 1) {
                    badges.push({
                      text: `x${item.times_completed}`,
                      color: 'var(--accent-primary)',
                      bg: 'rgba(99, 102, 241, 0.15)'
                    });
                  }

                  if (item.rating && Number(item.rating) > 0) {
                    const numRating = Number(item.rating);
                    const ratingFormatted = numRating % 1 === 0 ? numRating.toString() : numRating.toFixed(1);
                    badges.push({
                      text: ratingFormatted,
                      color: '#f59e0b',
                      bg: 'rgba(245, 158, 11, 0.15)',
                      isStar: true
                    });
                  }

                  if (badges.length === 0) return null;

                  return (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', alignItems: 'center' }}>
                      {badges.map((badge, idx) => (
                        <span key={idx} style={{
                          fontSize: '0.72rem',
                          background: badge.bg,
                          color: badge.color,
                          padding: '0.15rem 0.4rem',
                          borderRadius: '4px',
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          lineHeight: 1.2
                        }}>
                          {badge.isTrophy && <Trophy size={11} />}
                          {badge.isStar && <Star size={11} fill="currentColor" stroke="none" style={{ flexShrink: 0 }} />}
                          <span>{badge.text}</span>
                        </span>
                      ))}
                    </div>
                  );
                };

                return (
                  <div style={{ position: 'relative', width: '100%' }}>
                    {/* Responsive Multi-Row Grid Mode */}
                    {isGrid ? (
                      <div
                        ref={shelfScrollRef}
                        className="profile-shelf-responsive-grid"
                        style={{
                          display: 'grid',
                          gridTemplateColumns: `repeat(${shelfCols}, minmax(0, 1fr))`,
                          gap: '1rem',
                          paddingTop: '4px',
                          paddingBottom: '0.5rem',
                          width: '100%',
                          boxSizing: 'border-box'
                        }}
                      >
                        {visibleShelfItems.map((item, idx) => {
                          const isEffectiveFav = displayedFavorites.some(df => df.id === item.id);
                          return (
                            <ShelfCardItem
                              key={item.id ? `shelf_${item.id}` : `shelf_${item.item_type}_${item.external_id || idx}`}
                              item={item}
                              mediaFilter={mediaFilter}
                              isEffectiveFav={isEffectiveFav}
                              isOwnProfile={isOwnProfile}
                              language={language}
                              t={t}
                              renderBadges={renderBadges}
                              onOpenDetails={handleOpenItemDetails}
                              onToggleFavorite={handleToggleFavorite}
                              formatDate={formatDate}
                            />
                          );
                        })}
                      </div>
                    ) : (
                      /* List Mode: Natural full-height flow without internal scroll box */
                      <div
                        ref={shelfListScrollRef}
                        className="profile-shelf-list-container"
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.65rem',
                          width: '100%'
                        }}
                      >
                        {visibleShelfItems.map((item, idx) => {
                          const isEffectiveFav = displayedFavorites.some(df => df.id === item.id);
                          return (
                            <ShelfListItemRow
                              key={item.id ? `shelf_row_${item.id}` : `shelf_row_${item.item_type}_${item.external_id || idx}`}
                              item={item}
                              mediaFilter={mediaFilter}
                              isEffectiveFav={isEffectiveFav}
                              isOwnProfile={isOwnProfile}
                              language={language}
                              renderBadges={renderBadges}
                              onOpenDetails={handleOpenItemDetails}
                              onToggleFavorite={handleToggleFavorite}
                              formatDate={formatDate}
                            />
                          );
                        })}
                      </div>
                    )}

                    {/* Show More button (always completes full rows in Grid mode) */}
                    {remainingShelfCount > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1.25rem' }}>
                        <button
                          type="button"
                          onClick={() => setShelfVisibleRows(prev => prev + 4)}
                          className="btn-secondary"
                          style={{
                            padding: '0.6rem 1.4rem',
                            borderRadius: '10px',
                            fontSize: '0.88rem',
                            fontWeight: 600,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.45rem',
                            cursor: 'pointer'
                          }}
                        >
                          <span>
                            {language === 'es'
                              ? `Mostrar más (${remainingShelfCount} restantes)`
                              : `Show more (${remainingShelfCount} left)`}
                          </span>
                          <ChevronDown size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          );
        })()}
      </div>
    )}
  </div>
</div>

        {/* Slide 1: Unified Guides */}
        <div key="guides" style={{ width: '100%', flex: 1 }}>
          {renderUnifiedGuidesSlide()}
        </div>

        {hasMusic && (
          <div key="music-artists" style={{ width: '100%', flex: 1 }}>
            {renderMusicSlide('artists')}
          </div>
        )}

        {hasMusic && (
          <div key="music-albums" style={{ width: '100%', flex: 1 }}>
            {renderMusicSlide('albums')}
          </div>
        )}

        {hasMusic && (
          <div key="music-tracks" style={{ width: '100%', flex: 1 }}>
            {renderMusicSlide('tracks')}
          </div>
        )}

        {/* Slide 6 (or 3 if !hasMusic): Favorites */}
        <div key="favorites" style={{ width: '100%', flex: 1 }}>
        <div ref={favoritesContainerRef} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', textAlign: 'left' }}>
          {(() => {
            const filteredFavorites = displayedFavorites.filter(item => {
              if (favoritesMediaFilter === 'all') return true;
              if (favoritesMediaFilter === 'series') {
                return item.item_type === 'series' || item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-');
              }
              if (favoritesMediaFilter === 'anime') {
                return item.item_type === 'anime';
              }
              return item.item_type === favoritesMediaFilter;
            });

            if (displayedFavorites.length === 0) {
              return (
                <div className="glass-card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                  {language === 'es' ? 'Marca obras en tu estantería como favoritas (con el ícono de corazón) para verlas aquí.' : 'Mark items on your shelf as favorites (with the heart icon) to see them here.'}
                </div>
              );
            }

            if (filteredFavorites.length === 0) {
              return (
                <div className="glass-card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                  {language === 'es' ? 'No hay favoritos en esta categoría.' : 'No favorites in this category.'}
                </div>
              );
            }

            const isMobileScreen = typeof window !== 'undefined' && window.innerWidth <= 768;
            const isGrid = !isMobileScreen && favoritesViewMode === 'grid';
            const measuredFavWidth = (favoritesContainerWidth || shelfContainerWidth) > 0
              ? (favoritesContainerWidth || shelfContainerWidth)
              : (typeof window !== 'undefined' ? Math.min(1200, window.innerWidth - 64) : 1000);
            const favCols = Math.max(2, Math.floor((measuredFavWidth + 16) / 196));
            const availableWidth = Math.max(0, measuredFavWidth - 90);
            const maxVisibleInOneRow = Math.max(1, Math.floor((availableWidth + 16) / 201));
            const totalFavoritesCols = filteredFavorites.length;
            const totalFavoritesPages = Math.max(1, Math.ceil(totalFavoritesCols / maxVisibleInOneRow));
            const currentFavoritesPage = Math.min(totalFavoritesPages, Math.max(1, favoritesPage));
            void currentFavoritesPage;

            const getFavoritesMaskImage = () => {
              if (canFavoritesScrollLeft && canFavoritesScrollRight) {
                return 'linear-gradient(to right, transparent 0px, transparent 45px, black 95px, black calc(100% - 95px), transparent calc(100% - 45px), transparent 100%)';
              } else if (canFavoritesScrollLeft) {
                return 'linear-gradient(to right, transparent 0px, transparent 45px, black 95px, black 100%)';
              } else if (canFavoritesScrollRight) {
                return 'linear-gradient(to right, black 0px, black calc(100% - 95px), transparent calc(100% - 45px), transparent 100%)';
              }
              return 'none';
            };

            const getFavoritesListMaskImage = () => {
              if (!isMobileScreen) return undefined;
              if (canFavoritesListScrollTop && canFavoritesListScrollBottom) {
                return 'linear-gradient(to bottom, transparent 0px, black 32px, black calc(100% - 38px), transparent 100%)';
              } else if (canFavoritesListScrollTop) {
                return 'linear-gradient(to bottom, transparent 0px, black 32px, black 100%)';
              } else if (canFavoritesListScrollBottom) {
                return 'linear-gradient(to bottom, black 0px, black calc(100% - 38px), transparent 100%)';
              }
              return undefined;
            };

            const favBtnBaseStyle: React.CSSProperties = {
              position: 'absolute',
              top: '50%',
              transform: 'translateY(-50%)',
              zIndex: 10,
              background: 'var(--bg-tertiary)',
              border: '1.5px solid var(--border-color)',
              borderRadius: '50%',
              width: '40px',
              height: '40px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              boxShadow: '0 4px 6px rgba(0,0,0,0.3)',
              color: 'var(--text-primary)',
              transition: 'border-color 0.15s ease, background 0.1s ease, color 0.1s ease, transform 0.1s ease, opacity 0.2s ease, visibility 0.2s ease'
            };

            const handleMouseEnterFavBtn = (e: React.MouseEvent<HTMLButtonElement>) => {
              e.currentTarget.style.borderColor = 'var(--color-user, #F472B6)';
            };
            const handleMouseLeaveFavBtn = (e: React.MouseEvent<HTMLButtonElement>) => {
              e.currentTarget.style.borderColor = 'var(--border-color)';
              e.currentTarget.style.background = 'var(--bg-tertiary)';
              e.currentTarget.style.color = 'var(--text-primary)';
            };
            const handleMouseDownFavBtn = (e: React.MouseEvent<HTMLButtonElement>) => {
              e.currentTarget.style.background = 'var(--color-user, #F472B6)';
              e.currentTarget.style.borderColor = 'var(--color-user, #F472B6)';
              e.currentTarget.style.color = '#fff';
            };
            const handleMouseUpFavBtn = (e: React.MouseEvent<HTMLButtonElement>) => {
              e.currentTarget.style.background = 'var(--bg-tertiary)';
              e.currentTarget.style.borderColor = 'var(--color-user, #F472B6)';
              e.currentTarget.style.color = 'var(--text-primary)';
            };

            const renderFavoriteBadges = (item: LibraryItem) => {
              const hasEverCompleted = (item.times_completed && item.times_completed > 0) || !!item.completed_at;
              const badges = [];

              if (item.status === 'dropped') {
                badges.push({ text: language === 'es' ? 'Abandonado' : 'Dropped', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.15)' });
              } else if (item.status === 'endless') {
                badges.push({ text: language === 'es' ? 'Infinito' : 'Endless', color: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.15)' });
              } else if (item.item_type === 'game') {
                if (hasEverCompleted) {
                  const hundredRuns = item.times_completed_hundred ?? (item.is_hundred_percent ? (item.times_completed || 1) : 0);
                  const standardRuns = item.times_completed_standard ?? (item.is_hundred_percent ? 0 : (item.times_completed || 1));
                  if (standardRuns > 0) {
                    badges.push({
                      text: standardRuns > 1 
                        ? `${language === 'es' ? 'Completado' : 'Completed'} x${standardRuns}`
                        : (language === 'es' ? 'Completado' : 'Completed'),
                      color: '#10b981',
                      bg: 'rgba(16, 185, 129, 0.15)'
                    });
                  }
                  if (hundredRuns > 0) {
                    badges.push({
                      text: hundredRuns > 1 ? `100% x${hundredRuns}` : '100%',
                      color: '#f59e0b',
                      bg: 'rgba(245, 158, 11, 0.15)',
                      isTrophy: true
                    });
                  }
                } else if (item.status === 'playing') {
                  badges.push({ text: language === 'es' ? 'Jugando' : 'Playing', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                }
              } else if (item.item_type === 'movie') {
                if (hasEverCompleted) {
                  badges.push({ text: language === 'es' ? 'Visto' : 'Watched', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' });
                } else if (item.status === 'watching') {
                  badges.push({ text: language === 'es' ? 'Pausada' : 'Paused', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                }
              } else if (item.item_type === 'series' || item.item_type === 'anime') {
                const cacheKey = `series_${item.external_id}`;
                const cached = item.external_id ? (getCachedSeries(cacheKey) || getCachedSeries(`${item.external_id}_metadata`)) : null;
                const anyItem = item as any;
                const sStatus = cached?.status || anyItem.series_status;
                const isEnded = sStatus === 'Ended' || sStatus === 'Finished' || sStatus === 'Canceled' || anyItem.is_ended === true || cached?.is_ended === true || (item.external_id ? seriesEndedMap[item.external_id] === true : false);
                const isEndedKnown = Boolean(
                  sStatus ||
                  anyItem.is_ended !== undefined ||
                  cached?.is_ended !== undefined ||
                  (item.external_id && item.external_id in seriesEndedMap)
                );

                if ((hasEverCompleted || item.status === 'completed') && item.status !== 'watching') {
                  if (isEnded) {
                    badges.push({ text: language === 'es' ? 'Terminada' : 'Completed', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' });
                  } else if (isEndedKnown) {
                    badges.push({ text: language === 'es' ? 'Al día' : 'Up to date', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                  } else {
                    badges.push({ text: '...', color: 'var(--text-muted)', bg: 'rgba(255, 255, 255, 0.06)' });
                  }
                } else if (item.status === 'watching') {
                  const allEps = item.external_id ? (seriesEpisodesMap[item.external_id] || getCachedSeries(`${item.external_id}_all_episodes`)) : null;
                  let isUpToDate = false;
                  if (Array.isArray(allEps) && allEps.length > 0) {
                    const nowMs = Date.now();
                    const canonicalAired = allEps.filter((e: any) => {
                      const isExtra = e.is_extra || e.ep_type === 'insignificant_special' || (e.season_number === 0 && !e.is_significant_special && e.ep_type !== 'significant_special');
                      if (isExtra) return false;
                      if (e.airstamp) return new Date(e.airstamp).getTime() <= nowMs;
                      if (e.airdate || e.air_date) {
                        const ad = e.airdate || e.air_date;
                        const at = e.airtime || '00:00';
                        return new Date(`${ad}T${at}:00Z`).getTime() <= nowMs;
                      }
                      return true;
                    });
                    const hasKnownCompletedCount = typeof item.completed_episodes_count === 'number';
                    const completedCount = item.completed_episodes_count ?? item.pages_read ?? 0;
                    if (canonicalAired.length > 0) {
                      if (hasKnownCompletedCount) {
                        isUpToDate = completedCount >= canonicalAired.length && completedCount > 0;
                      } else if (item.last_seen_episode) {
                        const lastAired = canonicalAired[canonicalAired.length - 1];
                        const matchLast = item.last_seen_episode.match(/S(\d+)E(\d+)/i);
                        if (lastAired && matchLast && lastAired.episode_number != null) {
                          const seenS = parseInt(matchLast[1], 10);
                          const seenE = parseInt(matchLast[2], 10);
                          const lastAiredS = lastAired.season_number ?? 1;
                          if (seenS > lastAiredS || (seenS === lastAiredS && seenE >= lastAired.episode_number)) {
                            isUpToDate = true;
                          }
                        }
                      }
                    }
                  }
                  if (isUpToDate) {
                    if (isEnded) {
                      badges.push({ text: language === 'es' ? 'Terminada' : 'Completed', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' });
                    } else {
                      badges.push({ text: language === 'es' ? 'Al día' : 'Up to date', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                    }
                  } else {
                    badges.push({ text: language === 'es' ? 'Viendo' : 'Watching', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                  }
                }
              } else if (['book', 'comic', 'manga'].includes(item.item_type)) {
                if ((hasEverCompleted || item.status === 'completed' || item.status === 'read') && item.status !== 'reading') {
                  badges.push({ text: language === 'es' ? 'Leído' : 'Read', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' });
                } else if (item.status === 'reading') {
                  badges.push({ text: language === 'es' ? 'Leyendo' : 'Reading', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' });
                }
              }

              if (item.item_type !== 'game' && item.times_completed && item.times_completed > 1) {
                badges.push({
                  text: `x${item.times_completed}`,
                  color: 'var(--accent-primary)',
                  bg: 'rgba(99, 102, 241, 0.15)'
                });
              }

              if (badges.length === 0) return null;

              return (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', alignItems: 'center' }}>
                  {badges.map((badge, idx) => (
                    <span key={idx} style={{
                      fontSize: '0.72rem',
                      background: badge.bg,
                      color: badge.color,
                      padding: '0.15rem 0.4rem',
                      borderRadius: '4px',
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                      lineHeight: 1.2
                    }}>
                      {badge.isTrophy && <Trophy size={11} />}
                      <span>{badge.text}</span>
                    </span>
                  ))}
                </div>
              );
            };

            return (
              <>
                {/* Controls row: Counter + Reorder Tooltip on left, View/Expand buttons on right */}
                <div className="profile-fav-controls-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', width: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <span style={{
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      padding: '0.35rem 0.75rem',
                      borderRadius: '20px',
                      background: 'rgba(244, 114, 182, 0.15)',
                      color: 'var(--color-user, #F472B6)',
                      border: '1px solid rgba(244, 114, 182, 0.3)'
                    }}>
                      {displayedFavorites.length} / {favoritesMediaFilter === 'all' ? (profile?.is_pro ? '70' : '21') : (profile?.is_pro ? '10' : '3')} {language === 'es' ? 'favoritos' : 'favorites'}
                    </span>

                    {isOwnProfile && favoritesMediaFilter === 'all' && displayedFavorites.length > 1 && (
                      <div 
                        style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}
                        onMouseEnter={() => setShowReorderTooltip(true)}
                        onMouseLeave={() => setShowReorderTooltip(false)}
                        onFocus={() => setShowReorderTooltip(true)}
                        onBlur={() => setShowReorderTooltip(false)}
                      >
                        <div
                          tabIndex={0}
                          onClick={() => {
                            if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                              triggerMobileReorderToast();
                            }
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: '24px',
                            height: '24px',
                            borderRadius: '50%',
                            color: showReorderTooltip ? 'var(--color-user, #F472B6)' : 'var(--text-muted)',
                            cursor: 'pointer',
                            transition: 'all 0.2s ease',
                            outline: 'none',
                            background: showReorderTooltip ? 'rgba(244, 114, 182, 0.12)' : 'rgba(255, 255, 255, 0.04)',
                            border: showReorderTooltip ? '1px solid rgba(244, 114, 182, 0.4)' : '1px solid var(--border-color)'
                          }}
                        >
                          <HelpCircle size={14} />
                        </div>

                        {/* Desktop Only Tooltip (remains exactly as before) */}
                        {showReorderTooltip && (
                          <div className="fav-reorder-tooltip home-desktop-only">
                            <div className="fav-reorder-tooltip-arrow" />
                            <span>
                              {language === 'es' ? 'Arrastra una obra para reordenar tus favoritos' : 'Drag an item to reorder your favorites'}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* View Mode Toggle Buttons & Expand (Desktop Only) */}
                  <div className="home-desktop-only" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', background: 'var(--bg-secondary)', padding: '0.2rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                      <button
                        type="button"
                        onClick={() => handleSetFavoritesViewMode('grid')}
                        className={`shelf-view-toggle-btn ${favoritesViewMode === 'grid' ? 'active' : ''}`}
                        title={language === 'es' ? 'Modo cuadrícula' : 'Grid View'}
                        aria-label={language === 'es' ? 'Modo cuadrícula' : 'Grid View'}
                        style={{ padding: '0.3rem 0.55rem', borderRadius: '6px' }}
                      >
                        <LayoutGrid size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetFavoritesViewMode('list')}
                        className={`shelf-view-toggle-btn ${favoritesViewMode === 'list' ? 'active' : ''}`}
                        title={language === 'es' ? 'Modo lista' : 'List View'}
                        aria-label={language === 'es' ? 'Modo lista' : 'List View'}
                        style={{ padding: '0.3rem 0.55rem', borderRadius: '6px' }}
                      >
                        <List size={16} />
                      </button>
                    </div>
                  </div>
                </div>

                {isGrid ? (
                  <div style={{ position: 'relative', width: '100%' }}>
                    {/* Responsive Multi-Row Grid Mode (matching Shelf) */}
                    <div
                      ref={favoritesScrollRef}
                      className="profile-shelf-responsive-grid"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: `repeat(${favCols}, minmax(0, 1fr))`,
                        gap: '1rem',
                        paddingTop: '4px',
                        paddingBottom: '0.5rem',
                        width: '100%',
                        boxSizing: 'border-box'
                      }}
                    >
                      {filteredFavorites.map((item, idx) => {
                        const canReorderFavorites = isOwnProfile && favoritesMediaFilter === 'all';
                        const isBeingDragged = favPointerDrag?.isDragging && favPointerDrag.item.id === item.id;
                        const isDropTargetBefore = favPointerDrag?.isDragging && favDragOverIndex === idx && favPointerDrag.sourceIndex !== idx && favPointerDrag.sourceIndex !== idx - 1;
                        const isDropTargetAfterLast = favPointerDrag?.isDragging && idx === filteredFavorites.length - 1 && favDragOverIndex === filteredFavorites.length && favPointerDrag.sourceIndex !== filteredFavorites.length - 1;

                        const dropPlaceholder = (
                          <div
                            key={`fav-drop-placeholder-${idx}`}
                            style={{
                              width: '100%',
                              minWidth: 0,
                              minHeight: '300px',
                              borderRadius: '12px',
                              border: '2px dashed var(--color-user, #F472B6)',
                              background: 'rgba(244, 114, 182, 0.08)',
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '0.5rem',
                              color: 'var(--color-user, #F472B6)',
                              fontSize: '0.85rem',
                              fontWeight: 600,
                              transition: 'all 0.2s ease',
                              boxShadow: '0 0 16px rgba(244, 114, 182, 0.2)',
                              boxSizing: 'border-box'
                            }}
                          >
                            <ArrowDownToLine size={24} className="animate-bounce" />
                            <span>{language === 'es' ? 'Soltar aquí' : 'Drop here'}</span>
                          </div>
                        );

                        return (
                          <React.Fragment key={item.id}>
                            {isDropTargetBefore && dropPlaceholder}
                            <div
                              data-fav-card-idx={idx}
                              data-fav-card-id={item.id}
                              className="glass-card"
                              draggable={false}
                              onDragStart={(e) => e.preventDefault()}
                              onContextMenu={(e) => { if (canReorderFavorites) e.preventDefault(); }}
                              onPointerDown={(e) => {
                                if (e.button !== 0 || !canReorderFavorites) return;
                                const target = e.target as HTMLElement;
                                if (target.closest('button') || target.closest('a')) return;
                                const isTouch = e.pointerType === 'touch';
                                const clientX = e.clientX;
                                const clientY = e.clientY;
                                if (isTouch) {
                                  clearFavLongPressTimer();
                                  setFavPointerDrag({
                                    item,
                                    sourceIndex: idx,
                                    startX: clientX,
                                    startY: clientY,
                                    currentX: clientX,
                                    currentY: clientY,
                                    isDragging: false,
                                    pointerType: 'touch'
                                  });
                                  favLongPressTimerRef.current = setTimeout(() => {
                                    favJustDraggedRef.current = true;
                                    favLatestPointerRef.current = { x: clientX, y: clientY };
                                    if (favPointerDragRef.current) {
                                      favPointerDragRef.current.isDragging = true;
                                    }
                                    document.body.style.userSelect = 'none';
                                    setFavActiveTouchCardId(item.id);
                                    setFavPointerDrag(prev => prev ? { ...prev, isDragging: true } : null);
                                    if (typeof window !== 'undefined' && 'vibrate' in navigator) {
                                      try { navigator.vibrate(40); } catch {}
                                    }
                                  }, 380);
                                } else {
                                  setFavPointerDrag({
                                    item,
                                    sourceIndex: idx,
                                    startX: clientX,
                                    startY: clientY,
                                    currentX: clientX,
                                    currentY: clientY,
                                    isDragging: false,
                                    pointerType: e.pointerType || 'mouse'
                                  });
                                }
                              }}
                              style={{
                                width: '100%',
                                minWidth: 0,
                                padding: '0.85rem',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.65rem',
                                opacity: isBeingDragged ? 0.35 : 1,
                                cursor: canReorderFavorites ? (favPointerDrag?.isDragging ? 'grabbing' : 'grab') : undefined,
                                userSelect: 'none',
                                WebkitUserDrag: 'none',
                                touchAction: canReorderFavorites ? (favPointerDrag?.isDragging ? 'none' : 'pan-x pan-y') : 'auto',
                                transition: 'opacity 0.2s ease, transform 0.2s ease',
                                backdropFilter: 'none',
                                WebkitBackdropFilter: 'none',
                                boxSizing: 'border-box'
                              } as React.CSSProperties}
                            >
                              <div
                                draggable={false}
                                onDragStart={(e) => e.preventDefault()}
                                style={{
                                  position: 'relative',
                                  cursor: canReorderFavorites ? (favPointerDrag?.isDragging ? 'grabbing' : 'grab') : 'pointer',
                                  width: '100%',
                                  aspectRatio: '2 / 3',
                                  borderRadius: '8px',
                                  overflow: 'hidden',
                                  userSelect: 'none',
                                  WebkitUserDrag: 'none'
                                } as React.CSSProperties}
                                onClick={() => {
                                  if (favJustDraggedRef.current || favPointerDragRef.current?.isDragging) return;
                                  handleOpenItemDetails(item);
                                }}
                              >
                                <MediaPoster
                                  src={item.image_url}
                                  title={item.title}
                                  itemType={item.item_type}
                                  height="100%"
                                  width="100%"
                                  borderRadius="8px"
                                />

                                {/* Tag / Category Badge */}
                                {(() => {
                                  const isGame = item.item_type === 'game';
                                  const rawBadge = (item.custom_badge || '').toLowerCase();
                                  const getGameBadgeLabel = (b: string) => {
                                    if (b === 'collection' || b === 'pack') return language === 'es' ? 'Colección' : 'Collection';
                                    if (b === 'expansion') return language === 'es' ? 'Expansión' : 'Expansion';
                                    if (b === 'dlc') return 'DLC';
                                    if (b === 'edition') return language === 'es' ? 'Edición' : 'Edition';
                                    if (b === 'remake') return 'Remake';
                                    if (b === 'remaster') return 'Remaster';
                                    return null;
                                  };
                                  const specialGameLabel = isGame ? getGameBadgeLabel(rawBadge) : null;
                                  if (favoritesMediaFilter === 'all') {
                                    const normType = (item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-')) ? 'series' : item.item_type;
                                    const label = isGame
                                      ? (specialGameLabel || (language === 'es' ? 'Juego' : 'Game'))
                                      : (item.item_type === 'episode' || item.external_id?.startsWith('tvm-ep-'))
                                      ? (language === 'es' ? 'Serie' : 'TV Show')
                                      : item.item_type === 'season'
                                      ? (language === 'es' ? 'Temporada' : 'Season')
                                      : item.item_type === 'app'
              ? 'App'
              : item.item_type === 'comic' ? (language === 'es' ? 'Cómic' : 'Comic') : item.item_type === 'manga' ? 'Manga' : t('media' + item.item_type.charAt(0).toUpperCase() + item.item_type.slice(1));
                                    return (
                                      <div
                                        className={getTagClass(normType)}
                                        style={{
                                          position: "absolute",
                                          top: "0.5rem",
                                          left: "0.5rem",
                                          padding: "0.2rem 0.35rem",
                                          borderRadius: "4px",
                                          display: "inline-flex",
                                          alignItems: "center",
                                          justifyContent: "center",
                                          opacity: 0.95,
                                          zIndex: 1
                                        }}
                                        title={label}
                                      >
                                        {getCategoryIcon(normType, { size: 14, color: 'currentColor' })}
                                      </div>
                                    );
                                  }
                                  if (isGame && specialGameLabel) {
                                    return (
                                      <div className="tag-badge tag-game" style={{ position: "absolute", top: "0.5rem", left: "0.5rem", padding: "0.15rem 0.45rem", borderRadius: "4px", fontSize: "0.7rem", fontWeight: 600, opacity: 0.9, zIndex: 1 }}>
                                        {specialGameLabel}
                                      </div>
                                    );
                                  }
                                  return null;
                                })()}

                                {/* Favorite Heart Button */}
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleFavorite(item.id, true);
                                  }}
                                  className="btn-favorite-heart is-favorite"
                                  style={{
                                    position: 'absolute',
                                    top: '0.5rem',
                                    right: '0.5rem',
                                    width: '32px',
                                    height: '32px',
                                    cursor: 'pointer',
                                    color: 'var(--color-user, #F472B6)'
                                  }}
                                  title={language === 'es' ? 'Quitar de favoritos' : 'Remove from Favorites'}
                                >
                                  <Heart size={16} fill="var(--color-user, #F472B6)" />
                                </button>
                              </div>

                              <div
                                style={{ flex: 1, textAlign: 'left', cursor: canReorderFavorites ? (favPointerDrag?.isDragging ? 'grabbing' : 'grab') : 'pointer' }}
                                onClick={() => {
                                  if (favJustDraggedRef.current || favPointerDragRef.current?.isDragging) return;
                                  handleOpenItemDetails(item);
                                }}
                              >
                                {(() => {
                                  const match = (item.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
                                  const isEpOrSeason = item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-');
                                  if (isEpOrSeason && match) {
                                    const series = match[1].trim();
                                    const s = match[2];
                                    const e = match[3];
                                    const epName = match[4].replace(/^\s*-\s*/, '').trim();
                                    const formattedSE = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
                                    return (
                                      <div style={{ display: 'flex', flexDirection: 'column', marginBottom: '0.25rem' }}>
                                        <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: 1.3, overflowWrap: 'anywhere' }} title={item.title}>{series}</h4>
                                        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-primary)', marginTop: '0.1rem' }}>{formattedSE}</span>
                                        {epName && <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--text-secondary)', marginTop: '0.1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{epName}</span>}
                                      </div>
                                    );
                                  }
                                  let displayTitle = item.title;
                                  if (isEpOrSeason && item.last_seen_episode && (item.title || '').toLowerCase().startsWith((item.last_seen_episode || '').toLowerCase() + ' - ')) {
                                    displayTitle = (item.title || '').slice(item.last_seen_episode.length + 3);
                                  }
                                  return (
                                    <>
                                      <h4 style={{ margin: '0 0 0.25rem 0', fontSize: '0.92rem', fontWeight: 600, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: 1.3, overflowWrap: 'anywhere' }} title={item.title}>
                                        {displayTitle}
                                      </h4>
                                      {isEpOrSeason && item.last_seen_episode && (
                                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 500, display: 'block', marginTop: '0.1rem' }}>
                                          {language === 'es' ? 'Serie: ' : 'Show: '}{item.last_seen_episode}
                                        </span>
                                      )}
                                    </>
                                  );
                                })()}

                                {/* Unified Badges System */}
                                <div style={{ marginTop: '0.25rem' }}>
                                  {renderFavoriteBadges(item)}
                                </div>

                                {/* Formatted Date */}
                                {(item.completed_at || item.updated_at) && (
                                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontStyle: 'italic', display: 'block', marginTop: '0.3rem' }}>
                                    {new Date(item.completed_at || item.updated_at || new Date()).toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
                                  </span>
                                )}
                              </div>
                            </div>
                            {isDropTargetAfterLast && dropPlaceholder}
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  /* List Mode: Natural full-height flow matching Shelf */
                  <div
                    ref={favoritesListScrollRef}
                    className="profile-shelf-list-container"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.65rem',
                      width: '100%'
                    }}
                  >
                    {filteredFavorites.map((item, idx) => {
                      const canReorderFavorites = isOwnProfile && favoritesMediaFilter === 'all';
                      const isBeingDragged = favPointerDrag?.isDragging && favPointerDrag.item.id === item.id;

                      const match = (item.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
                      const isEpOrSeason = item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-');
                      let displayTitle = item.title;
                      let episodeSubtext = '';
                      if (isEpOrSeason && match) {
                        displayTitle = match[1].trim();
                        const s = match[2];
                        const e = match[3];
                        const epName = match[4].replace(/^\s*-\s*/, '').trim();
                        const formattedSE = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
                        episodeSubtext = epName ? `${formattedSE} - ${epName}` : formattedSE;
                      } else if (isEpOrSeason && item.last_seen_episode && (item.title || '').toLowerCase().startsWith((item.last_seen_episode || '').toLowerCase() + ' - ')) {
                        displayTitle = (item.title || '').slice(item.last_seen_episode.length + 3);
                      }

                      return (
                        <React.Fragment key={item.id}>
                          <div
                            data-fav-card-idx={idx}
                            data-fav-card-id={item.id}
                            className="shelf-list-item-row"
                            draggable={false}
                            onDragStart={(e) => e.preventDefault()}
                            onContextMenu={(e) => { if (canReorderFavorites) e.preventDefault(); }}
                            onPointerDown={(e) => {
                              if (e.button !== 0 || !canReorderFavorites) return;
                              const target = e.target as HTMLElement;
                              if (target.closest('button') || target.closest('a')) return;

                              const isTouch = e.pointerType === 'touch';
                              const clientX = e.clientX;
                              const clientY = e.clientY;

                              if (isTouch) {
                                clearFavLongPressTimer();
                                setFavPointerDrag({
                                  item,
                                  sourceIndex: idx,
                                  startX: clientX,
                                  startY: clientY,
                                  currentX: clientX,
                                  currentY: clientY,
                                  isDragging: false,
                                  pointerType: 'touch'
                                });

                                favLongPressTimerRef.current = setTimeout(() => {
                                  favJustDraggedRef.current = true;
                                  favLatestPointerRef.current = { x: clientX, y: clientY };
                                  if (favPointerDragRef.current) {
                                    favPointerDragRef.current.isDragging = true;
                                  }
                                  document.body.style.userSelect = 'none';
                                  setFavActiveTouchCardId(item.id);
                                  setFavPointerDrag(prev => prev ? { ...prev, isDragging: true } : null);
                                  if (typeof window !== 'undefined' && 'vibrate' in navigator) {
                                    try { navigator.vibrate(40); } catch {}
                                  }
                                }, 240);
                              } else {
                                setFavPointerDrag({
                                  item,
                                  sourceIndex: idx,
                                  startX: clientX,
                                  startY: clientY,
                                  currentX: clientX,
                                  currentY: clientY,
                                  isDragging: false,
                                  pointerType: e.pointerType || 'mouse'
                                });
                              }
                            }}
                            onClick={() => {
                              clearFavLongPressTimer();
                              if (favJustDraggedRef.current || favPointerDragRef.current?.isDragging) return;
                              handleOpenItemDetails(item);
                            }}
                            style={{
                              opacity: isBeingDragged ? 0.35 : 1,
                              cursor: canReorderFavorites ? (favPointerDrag?.isDragging ? 'grabbing' : 'grab') : 'pointer',
                              userSelect: 'none',
                              WebkitUserDrag: 'none',
                              touchAction: canReorderFavorites ? (favPointerDrag?.isDragging ? 'none' : 'pan-x pan-y') : 'auto',
                              transform: (favActiveTouchCardId === item.id && !isBeingDragged) ? 'scale(1.02)' : undefined,
                              transition: 'opacity 0.2s ease, transform 0.2s ease, box-shadow 0.2s ease',
                              boxShadow: (favActiveTouchCardId === item.id) ? '0 0 14px rgba(244, 114, 182, 0.45)' : undefined
                            } as React.CSSProperties}
                          >
                            {/* Left: Poster thumbnail */}
                            <div
                              draggable={false}
                              onDragStart={(e) => e.preventDefault()}
                              style={{
                                width: '44px',
                                height: '62px',
                                borderRadius: '6px',
                                overflow: 'hidden',
                                flexShrink: 0,
                                userSelect: 'none',
                                WebkitUserDrag: 'none'
                              } as React.CSSProperties}
                            >
                              <MediaPoster
                                src={item.image_url}
                                title={item.title}
                                itemType={item.item_type}
                                height="100%"
                                width="100%"
                                borderRadius="6px"
                              />
                            </div>

                            {/* Center: 2 Lines of info */}
                            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.25rem', textAlign: 'left' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: 1 }}>
                                  <span style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.title}>
                                    {displayTitle}
                                  </span>
                                  {favoritesMediaFilter === 'all' && (
                                    <span
                                      className={getTagClass((item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-')) ? 'series' : item.item_type)}
                                      style={{ padding: '0.15rem 0.35rem', borderRadius: '4px', fontSize: '0.7rem', display: 'inline-flex', alignItems: 'center' }}
                                    >
                                      {getCategoryIcon((item.item_type === 'episode' || item.item_type === 'season' || item.external_id?.startsWith('tvm-ep-')) ? 'series' : item.item_type, { size: 12, color: 'currentColor' })}
                                    </span>
                                  )}
                                </div>
                                <div style={{ flexShrink: 0 }}>
                                  {renderFavoriteBadges(item)}
                                </div>
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {episodeSubtext && (
                                    <span style={{ color: 'var(--accent-primary)', fontWeight: 500 }}>
                                      {episodeSubtext}
                                    </span>
                                  )}
                                </div>
                                {(item.completed_at || item.updated_at) && (
                                  <span style={{ fontSize: '0.72rem', fontStyle: 'italic', flexShrink: 0, whiteSpace: 'nowrap' }}>
                                    {new Date(item.completed_at || item.updated_at || new Date()).toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Right: Favorite Heart button */}
                            <div className="shelf-row-heart-wrap" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => handleToggleFavorite(item.id, true)}
                                className="shelf-row-heart-btn is-favorite"
                                style={{
                                  cursor: 'pointer',
                                  color: 'var(--color-user, #F472B6)'
                                }}
                                title={language === 'es' ? 'Quitar de favoritos' : 'Remove from Favorites'}
                              >
                                <Heart size={18} fill="var(--color-user, #F472B6)" />
                              </button>
                            </div>
                          </div>
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}
              </>
            );
          })()}

          {/* Floating Drag Preview Follower (Desktop only) */}
          {favPointerDrag && favPointerDrag.isDragging && (
            <div
              ref={favDragPreviewRef}
              className="home-desktop-only"
              style={{
                position: 'fixed',
                left: 0,
                top: 0,
                zIndex: 99999,
                pointerEvents: 'none',
                opacity: 0.95,
                transform: `translate3d(${favPointerDrag.currentX + 14}px, ${favPointerDrag.currentY + 14}px, 0) scale(1.03)`,
                willChange: 'transform',
                boxShadow: '0 12px 30px rgba(0,0,0,0.5)',
                borderRadius: '10px',
                overflow: 'hidden',
                border: '1.5px solid var(--color-user, #F472B6)',
                background: 'var(--bg-secondary)',
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                padding: '0.4rem 0.75rem',
                maxWidth: '240px'
              }}
            >
              {favPointerDrag.item.image_url && (
                <img
                  src={favPointerDrag.item.image_url}
                  alt=""
                  style={{ width: '28px', height: '40px', objectFit: 'cover', borderRadius: '4px', flexShrink: 0 }}
                />
              )}
              <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {favPointerDrag.item.title}
                </span>
                <span style={{ fontSize: '0.7rem', color: 'var(--color-user, #F472B6)', fontWeight: 600 }}>
                  {language === 'es' ? 'Moviendo favorito' : 'Moving favorite'}
                </span>
              </div>
            </div>
          )}

          {/* Mobile Toast Notification while holding / dragging a card (Mobile only) */}
          {favPointerDrag && favPointerDrag.isDragging && (
            <div className="fav-moving-mobile-toast home-mobile-only">
              {favPointerDrag.item.image_url && (
                <img
                  src={favPointerDrag.item.image_url}
                  alt=""
                  style={{ width: '30px', height: '42px', objectFit: 'cover', borderRadius: '6px', flexShrink: 0 }}
                />
              )}
              <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0, flex: 1 }}>
                <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {favPointerDrag.item.title}
                </span>
                <span style={{ fontSize: '0.76rem', color: 'var(--color-user, #F472B6)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span>{language === 'es' ? 'Moviendo favorito...' : 'Moving favorite...'}</span>
                </span>
              </div>
            </div>
          )}
        </div>
        </div>

        {/* Slide 5 (or 8 with music): Statistics */}
        <div key="stats" style={{ width: '100%', flex: 1 }}>
          {profile?.id && activeProfileTab === 'stats' && (
            <ProfileStatsTab
              userId={profile.id}
              language={language}
              isOwnProfile={isOwnProfile}
              categoryOrder={isOwnProfile ? (profile?.category_order || currentUser?.category_order) : profile?.category_order}
              onOpenProModal={() => setShowProModal(true)}
            />
          )}
        </div>

        {/* Slide 6 (or 9 with music): Activity History */}
        <div key="activity" style={{ width: '100%', flex: 1 }}>
          <div className="profile-activity-history-section" style={{ textAlign: 'left', paddingTop: '0.25rem' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {activities.length === 0 ? (
                <div className="glass-card" style={{ padding: '1rem', display: 'flex', gap: '1rem', alignItems: 'center', fontSize: '0.9rem' }}>
                  <CheckCircle size={16} color="#10b981" />
                  <div>
                    <span>{language === 'es' ? 'Se creó la cuenta de Pathd.' : 'Pathd account created.'}</span>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginLeft: '1rem' }}>
                      {profile ? formatDate(new Date(profile.created_at)) : formatDate(new Date())}
                    </span>
                  </div>
                </div>
              ) : (
                (() => {
                  // Consolidate legacy dual activities (item_rated + item_reviewed for the same work)
                  const consolidated: any[] = [];
                  const seenEntity = new Map<string, number>();

                  for (const act of activities) {
                    // Deduplicate redundant item_favorited / shelf_favorite activities for the same item
                    const isFavorite = act.activity_type === 'item_favorited' || act.activity_type === 'shelf_favorite';
                    if (isFavorite) {
                      const actExt = (act.external_id || '').trim().toLowerCase();
                      const actTitle = (act.item_title || '').trim().toLowerCase();
                      const isDuplicate = consolidated.some(c =>
                        c.user_id === act.user_id &&
                        (c.activity_type === 'item_favorited' || c.activity_type === 'shelf_favorite') &&
                        ((actExt && c.external_id && (c.external_id || '').trim().toLowerCase() === actExt) ||
                         (actTitle && c.item_title && (c.item_title || '').trim().toLowerCase() === actTitle))
                      );
                      if (isDuplicate) {
                        continue;
                      }
                    }

                    const isReview = act.activity_type === 'item_reviewed';
                    const isRating = act.activity_type === 'item_rated';
                    const key = (isReview || isRating) && (act.external_id || act.item_title)
                      ? `${act.user_id}_${act.external_id || act.item_title}`
                      : null;

                    if (key && seenEntity.has(key)) {
                      const idx = seenEntity.get(key)!;
                      const existing = consolidated[idx];
                      if (existing.activity_type === 'item_reviewed' && isRating) {
                        try {
                          const meta = existing.metadata_json ? (typeof existing.metadata_json === 'string' ? JSON.parse(existing.metadata_json) : existing.metadata_json) : {};
                          if (!meta.rating && act.details) {
                            meta.rating = Number(act.details);
                            existing.metadata_json = JSON.stringify(meta);
                          }
                        } catch (_) {}
                        continue;
                      } else if (existing.activity_type === 'item_rated' && isReview) {
                        try {
                          const meta = act.metadata_json ? (typeof act.metadata_json === 'string' ? JSON.parse(act.metadata_json) : act.metadata_json) : {};
                          if (!meta.rating && existing.details) {
                            meta.rating = Number(existing.details);
                            act.metadata_json = JSON.stringify(meta);
                          }
                        } catch (_) {}
                        consolidated[idx] = act;
                        continue;
                      }
                    }

                    if (key) {
                      seenEntity.set(key, consolidated.length);
                    }
                    consolidated.push(act);
                  }

                  return consolidated.map((act) => (
                    <ProfileActivityCardItem
                      key={act.id}
                      act={act}
                      language={language}
                      formatDate={formatDate}
                      libraryItems={libraryItems}
                      setSelectedItem={handleOpenItem}
                    />
                  ));
                })()
              )}
            </div>
          </div>
        </div>
      </SwipeViewPager>

      {/* AdBanner placed cleanly below Profile tabs */}
      <AdBanner style={{ margin: '2rem auto 2.5rem auto' }} />

      {/* Standalone Item Details Modal (at the top) */}
      {selectedItem && (
        <ItemDetailsModal 
          item={selectedItem} 
          isOwnProfile={isOwnProfile} 
          userIdParam={userIdParam} 
          profileId={profile?.id} 
          profileColor={profile?.profile_color}
          onClose={() => setSelectedItem(null)} 

          onUpdate={(updatedItem?: any) => {
            if (updatedItem) {
              if (!updatedItem.id && updatedItem.external_id) {
                setLibraryItems(prev => prev.filter(it => it.external_id !== updatedItem.external_id));
                setFavorites(prev => prev.filter(it => it.external_id !== updatedItem.external_id));
              } else if (updatedItem.id) {
                setLibraryItems(prev => {
                  const idx = prev.findIndex(it => it.id === updatedItem.id || (it.external_id === updatedItem.external_id && it.item_type === updatedItem.item_type));
                  if (idx >= 0) {
                    const copy = [...prev];
                    copy[idx] = { ...copy[idx], ...updatedItem };
                    return copy;
                  }
                  return [updatedItem, ...prev];
                });
                if (updatedItem.is_favorite === true) {
                  setFavorites(prev => {
                    const exists = prev.some(it => it.id === updatedItem.id || (it.external_id === updatedItem.external_id && it.item_type === updatedItem.item_type));
                    if (exists) {
                      return prev.map(it => (it.id === updatedItem.id || (it.external_id === updatedItem.external_id && it.item_type === updatedItem.item_type)) ? { ...it, ...updatedItem } : it);
                    }
                    return [{ ...updatedItem, is_favorite: true }, ...prev];
                  });
                } else if (updatedItem.is_favorite === false) {
                  setFavorites(prev => prev.filter(it => it.id !== updatedItem.id && it.external_id !== updatedItem.external_id));
                }
              }
            } else {
              apiClient.get(userIdParam ? `/library/?user_id=${userIdParam}` : '/library/').then(res => {
                if (Array.isArray(res.data)) {
                  setLibraryItems(res.data);
                  const favs = res.data.filter((item: any) => item.is_favorite);
                  setFavorites(favs);
                }
              }).catch(() => {});
            }
            apiClient.get(userIdParam ? `/users/${userIdParam}/activity` : '/users/me/activity').then(res => {
              if (Array.isArray(res.data)) setActivities(res.data);
            }).catch(() => {});
          }}
          onOpenItem={(item) => {
            handleOpenItem(item);
          }}
          isFavorite={isFavorite}
          onToggleFavorite={handleToggleFavorite}
          onStatusChange={handleStatusChange}
        />
      )}

      {/* Image Zoom Modal */}
      {zoomedImage && (
        <div
          onClick={() => setZoomedImage(null)}
          style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.85)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 3000,
            cursor: 'zoom-out'
          }}
        >
          <img
            src={zoomedImage}
            alt="Zoomed preview"
            style={{ maxHeight: '90vh', maxWidth: '90vw', objectFit: 'contain', borderRadius: '8px', boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }}
          />
        </div>
      )}



      {/* Followers / Following Floating Modal */}
      {showFollowModal && (
        <div 
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0, 0, 0, 0.75)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 4000,
            padding: '1rem'
          }} 
          onClick={() => closeFollowModal(true)}
        >
          <div 
            className="glass-card" 
            style={{ 
              width: '100%', 
              maxWidth: '560px', 
              maxHeight: '80vh', 
              display: 'flex', 
              flexDirection: 'column', 
              borderRadius: '16px',
              overflow: 'hidden',
              boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4)',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)'
            }} 
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'space-between', 
              padding: '1.25rem 1.5rem', 
              borderBottom: '1px solid var(--border-color)',
              background: 'var(--bg-primary)'
            }}>
              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button
                  type="button"
                  onClick={() => handleChangeFollowModalTab('followers')}
                  style={{
                    padding: '0.45rem 0.9rem',
                    borderRadius: '8px',
                    border: 'none',
                    fontWeight: 700,
                    fontSize: '0.95rem',
                    cursor: 'pointer',
                    background: followModalTab === 'followers' ? 'var(--accent-primary)' : 'transparent',
                    color: followModalTab === 'followers' ? '#fff' : 'var(--text-secondary)',
                    transition: 'all 0.2s ease'
                  }}
                >
                  {language === 'es' ? 'Seguidores' : 'Followers'} ({followersList.length})
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeFollowModalTab('following')}
                  style={{
                    padding: '0.45rem 0.9rem',
                    borderRadius: '8px',
                    border: 'none',
                    fontWeight: 700,
                    fontSize: '0.95rem',
                    cursor: 'pointer',
                    background: followModalTab === 'following' ? 'var(--accent-primary)' : 'transparent',
                    color: followModalTab === 'following' ? '#fff' : 'var(--text-secondary)',
                    transition: 'all 0.2s ease'
                  }}
                >
                  {language === 'es' ? 'Siguiendo' : 'Following'} ({followingList.length})
                </button>
              </div>

              <button
                type="button"
                onClick={() => closeFollowModal(true)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  padding: '0.3rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: '6px',
                  transition: 'color 0.2s ease'
                }}
                onMouseEnter={e => e.currentTarget.style.color = 'var(--text-primary)'}
                onMouseLeave={e => e.currentTarget.style.color = 'var(--text-secondary)'}
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', flex: 1, minHeight: '260px' }}>
              {followListLoading ? (
                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '200px', color: 'var(--text-secondary)' }}>
                  {language === 'es' ? 'Cargando lista...' : 'Loading list...'}
                </div>
              ) : (
                (() => {
                  const currentList = followModalTab === 'followers' ? followersList : followingList;

                  if (currentList.length === 0) {
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '200px', gap: '0.75rem', color: 'var(--text-secondary)' }}>
                        <Users size={36} style={{ opacity: 0.4 }} />
                        <span style={{ fontSize: '0.95rem', fontWeight: 500 }}>
                          {followModalTab === 'followers' 
                            ? (language === 'es' ? 'No tienes seguidores todavía.' : 'No followers yet.')
                            : (language === 'es' ? 'No estás siguiendo a ningún usuario todavía.' : 'Not following anyone yet.')}
                        </span>
                      </div>
                    );
                  }

                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '0.85rem' }}>
                      {currentList.map(u => {
                        const isSelf = u.id === currentUser?.id;

                        return (
                          <div
                            key={u.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '0.75rem',
                              padding: '0.65rem 0.85rem',
                              background: 'var(--bg-primary)',
                              borderRadius: '10px',
                              border: '1px solid var(--border-color)',
                              transition: 'border-color 0.2s ease'
                            }}
                          >
                            <div 
                              onClick={() => {
                                setShowFollowModal(false);
                                navigate(`/user/${encodeURIComponent(u.username)}`);
                              }}
                              style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', cursor: 'pointer', flex: 1, minWidth: 0 }}
                              title={language === 'es' ? `Ver perfil de ${u.username}` : `View ${u.username}'s profile`}
                            >
                              <img
                                src={u.photo_url || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&q=80&w=100'}
                                alt={u.username}
                                style={{ width: '38px', height: '38px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0, border: '2px solid var(--accent-primary)' }}
                              />
                              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                  <span style={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {u.username}
                                  </span>
                                  {u.is_pro && (
                                    <span style={{ fontSize: '0.65rem', background: 'rgba(245, 158, 11, 0.1)', color: '#f59e0b', padding: '0.1rem 0.35rem', borderRadius: '3px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                                      <Crown size={12} />
                                      PREMIUM
                                    </span>

                                  )}
                                </div>
                                <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                  {u.followers_count ?? 0} {language === 'es' ? 'seguidores' : 'followers'}
                                </span>
                              </div>
                            </div>

                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => handleToggleFollowUserInModal(u)}
                                className={u.is_following ? "btn-secondary" : "btn-primary"}
                                style={{
                                  padding: '0.3rem 0.65rem',
                                  fontSize: '0.75rem',
                                  fontWeight: 600,
                                  borderRadius: '6px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '0.3rem',
                                  flexShrink: 0,
                                  ...(u.is_following ? { borderColor: 'var(--accent-primary)', color: 'var(--accent-primary)' } : {})
                                }}
                              >
                                {u.is_following ? (
                                  <>
                                    <UserCheck size={13} />
                                    {language === 'es' ? 'Siguiendo' : 'Following'}
                                  </>
                                ) : (
                                  <>
                                    <UserPlus size={13} />
                                    {language === 'es' ? 'Seguir' : 'Follow'}
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()
              )}
            </div>
          </div>
        </div>
      )}
      </>
      )}

      {/* Avatar Selector Modal */}
      <AvatarSelectorModal
        isOpen={showAvatarModal}
        onClose={() => setShowAvatarModal(false)}
        currentPhotoUrl={profile?.photo_url}
        isPro={profile?.is_pro || currentUser?.is_pro}
        onAvatarUpdated={(newUrl) => {
          setProfile(prev => prev ? { ...prev, photo_url: newUrl || '', photo_position: newUrl ? '50% 50%' : null } : null);
          setCurrentUser(prev => prev ? { ...prev, photo_url: newUrl || '', photo_position: newUrl ? '50% 50%' : null } : null);
        }}
      />

      {/* Banner Selector Modal (Premium) */}
      <BannerSelectorModal
        isOpen={showBannerModal}
        onClose={() => setShowBannerModal(false)}
        currentBannerUrl={profile?.banner_url}
        onBannerUpdated={(newUrl) => {
          setProfile(prev => prev ? { ...prev, banner_url: newUrl || '' } : null);
          setCurrentUser(prev => prev ? { ...prev, banner_url: newUrl || '' } : null);
        }}
      />

      {/* Background Wallpaper Selector Modal (Premium) */}
      <BackgroundSelectorModal
        isOpen={showBackgroundModal}
        onClose={() => setShowBackgroundModal(false)}
        currentBackgroundUrl={profile?.background_url}
        onBackgroundUpdated={(newUrl) => {
          setProfile(prev => prev ? { ...prev, background_url: newUrl || '' } : null);
          setCurrentUser(prev => prev ? { ...prev, background_url: newUrl || '' } : null);
        }}
      />

      {/* Pro / Premium Modal */}
      {showProModal && (
        <ProModal onClose={() => setShowProModal(false)} />
      )}

      {shareCardPayload && (
        <ShareCardModal
          isOpen={showShareCardModal}
          onClose={() => setShowShareCardModal(false)}
          initialTab={shareCardInitialTab}
          profileData={shareCardPayload.profileData}
          favoritesData={shareCardPayload.favoritesData}
        />
      )}

      {/* Report User Profile Modal */}
      {showProfileMoreMenu && profile && !isOwnProfile && typeof window !== 'undefined' && window.innerWidth <= 768 && createPortal(
        <div
          onClick={() => setShowProfileMoreMenu(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100000,
            background: 'rgba(0, 0, 0, 0.55)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => {
              profileMenuDragStartRef.current = e.touches[0].clientY;
            }}
            onTouchMove={(e) => {
              if (profileMenuDragStartRef.current === null) return;
              const delta = e.touches[0].clientY - profileMenuDragStartRef.current;
              setProfileMenuDragY(delta > 0 ? delta : 0);
            }}
            onTouchEnd={() => {
              if (profileMenuDragY > 70) {
                setShowProfileMoreMenu(false);
              }
              setProfileMenuDragY(0);
              profileMenuDragStartRef.current = null;
            }}
            style={{
              width: '100%',
              background: isLight ? '#ffffff' : '#0f172a',
              borderTopLeftRadius: '20px',
              borderTopRightRadius: '20px',
              borderTop: '1px solid var(--border-color)',
              boxShadow: '0 -12px 36px rgba(0, 0, 0, 0.45)',
              padding: '0.75rem 1rem calc(1.25rem + env(safe-area-inset-bottom, 0px))',
              transform: `translateY(${profileMenuDragY}px)`,
              transition: profileMenuDragStartRef.current === null ? 'transform 0.2s ease' : 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.35rem'
            }}
          >
            <div
              style={{
                width: '40px',
                height: '4px',
                borderRadius: '999px',
                background: 'var(--border-color)',
                margin: '0 auto 0.6rem auto'
              }}
            />
            <button
              type="button"
              onClick={() => {
                setShowProfileMoreMenu(false);
                setShareCardInitialTab(activeProfileTab === 'favorites' ? 'favorites' : 'profile');
                setShowShareCardModal(true);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.85rem',
                width: '100%',
                padding: '0.9rem 0.75rem',
                border: 'none',
                borderRadius: '12px',
                background: 'transparent',
                color: 'var(--text-primary)',
                fontSize: '1rem',
                fontWeight: 500,
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <Share2 size={20} />
              {language === 'es' ? 'Compartir perfil' : 'Share profile'}
            </button>
            {currentUser && (
              <button
                type="button"
                onClick={() => {
                  setShowProfileMoreMenu(false);
                  setReportUserReason('offensive_username');
                  setReportUserDetails('');
                  setShowReportUserModal(true);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.85rem',
                  width: '100%',
                  padding: '0.9rem 0.75rem',
                  border: 'none',
                  borderRadius: '12px',
                  background: 'transparent',
                  color: '#ef4444',
                  fontSize: '1rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                  textAlign: 'left'
                }}
              >
                <Flag size={20} />
                {language === 'es' ? 'Reportar perfil' : 'Report profile'}
              </button>
            )}
          </div>
        </div>,
        document.body
      )}

      {showReportUserModal && profile && !isOwnProfile && (
        <div
          className="report-modal-overlay"
          onClick={() => { if (!isSubmittingUserReport) setShowReportUserModal(false); }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 95,
            background: isLight ? 'rgba(15, 23, 42, 0.55)' : 'rgba(0, 0, 0, 0.72)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-card report-modal-card"
            style={{
              width: '100%',
              maxWidth: '420px',
              borderRadius: '18px',
              padding: '1.35rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.9rem',
              background: isLight ? 'rgba(255, 255, 255, 0.98)' : 'rgba(20, 22, 30, 0.98)',
              border: '1px solid var(--border-color)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
                {language === 'es' ? `Reportar a @${profile.username}` : `Report @${profile.username}`}
              </h3>
              <button
                type="button"
                className="report-modal-close-btn"
                onClick={() => setShowReportUserModal(false)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '0.2rem' }}
              >
                <X size={18} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {[
                { id: 'offensive_username', es: 'Nombre de usuario o contenido ofensivo', en: 'Offensive username or content' },
                { id: 'inappropriate_image', es: 'Imagen inapropiada (NSFW / explícita)', en: 'Inappropriate image (NSFW / explicit)' },
                { id: 'spam_fake', es: 'Spam o cuenta falsa / bot', en: 'Spam or fake account / bot' },
                { id: 'impersonation', es: 'Suplantación de identidad', en: 'Impersonation' },
                { id: 'other', es: 'Otro motivo', en: 'Other reason' },
              ].map((opt) => {
                const active = reportUserReason === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className="report-modal-option"
                    onClick={() => setReportUserReason(opt.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.6rem',
                      padding: '0.6rem 0.8rem',
                      borderRadius: '9px',
                      border: active ? '1.5px solid #ef4444' : '1px solid var(--border-color)',
                      background: active ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-secondary)',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      fontSize: '0.86rem',
                      fontWeight: active ? 600 : 500,
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <span>{language === 'es' ? opt.es : opt.en}</span>
                    <span
                      style={{
                        width: '14px',
                        height: '14px',
                        borderRadius: '50%',
                        border: active ? '4px solid #ef4444' : '1.5px solid var(--text-muted)',
                        boxSizing: 'border-box',
                        flexShrink: 0,
                      }}
                    />
                  </button>
                );
              })}
            </div>
            <textarea
              className="report-modal-textarea"
              value={reportUserDetails}
              onChange={(e) => setReportUserDetails(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder={language === 'es' ? 'Detalles adicionales (opcional)...' : 'Additional details (optional)...'}
              style={{
                width: '100%',
                borderRadius: '10px',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-primary)',
                color: 'var(--text-primary)',
                padding: '0.6rem 0.75rem',
                fontSize: '0.84rem',
                resize: 'vertical',
                boxSizing: 'border-box',
              }}
            />
            <div className="report-modal-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn-secondary report-modal-btn"
                disabled={isSubmittingUserReport}
                onClick={() => setShowReportUserModal(false)}
                style={{ padding: '0.5rem 0.9rem', borderRadius: '10px', fontSize: '0.84rem', fontWeight: 600 }}
              >
                {language === 'es' ? 'Cancelar' : 'Cancel'}
              </button>
              <button
                type="button"
                className="report-modal-btn"
                disabled={isSubmittingUserReport}
                onClick={async () => {
                  setIsSubmittingUserReport(true);
                  try {
                    await apiClient.post(`/users/${profile.id}/report`, {
                      reason: reportUserReason,
                      details: reportUserDetails.trim() || undefined,
                    });
                    setShowReportUserModal(false);
                    setReportToastMsg(language === 'es' ? 'Gracias, revisaremos este perfil.' : 'Thanks, we will review this profile.');
                    window.setTimeout(() => setReportToastMsg(null), 3500);
                  } catch {
                    setReportToastMsg(language === 'es' ? 'No se pudo enviar el reporte.' : 'Could not submit report.');
                    window.setTimeout(() => setReportToastMsg(null), 3500);
                  } finally {
                    setIsSubmittingUserReport(false);
                  }
                }}
                style={{
                  padding: '0.5rem 1rem',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#ef4444',
                  color: '#ffffff',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  cursor: isSubmittingUserReport ? 'wait' : 'pointer',
                }}
              >
                {isSubmittingUserReport
                  ? (language === 'es' ? 'Enviando...' : 'Sending...')
                  : (language === 'es' ? 'Enviar reporte' : 'Submit report')}
              </button>
            </div>
          </div>
        </div>
      )}

      {reportToastMsg && (
        <div
          style={{
            position: 'fixed',
            bottom: 'calc(72px + env(safe-area-inset-bottom, 0px))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 10060,
            background: 'var(--bg-secondary)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-color)',
            boxShadow: 'var(--shadow-lg)',
            borderRadius: '999px',
            padding: '0.55rem 1.1rem',
            fontSize: '0.85rem',
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          {reportToastMsg}
        </div>
      )}

      {/* Replace Favorite Modal (Confirmation & 10/10 Selector) */}
      <ReplaceFavoriteModal
        isOpen={replaceModalState.isOpen}
        onClose={() => setReplaceModalState({ isOpen: false, newItem: null, currentFavorites: [] })}
        newItem={replaceModalState.newItem}
        currentFavorites={replaceModalState.currentFavorites}
        isPro={Boolean(profile?.is_pro || currentUser?.is_pro)}
        onConfirmReplace={handleConfirmReplace}
        onOpenProModal={() => setShowProModal(true)}
      />

      {/* Global Confirm Modal */}
      {confirmDialog && (
        <ConfirmModal
          isOpen={confirmDialog.isOpen}
          title={confirmDialog.title}
          message={confirmDialog.message}
          confirmText={confirmDialog.confirmText}
          type={confirmDialog.type || 'danger'}
          onConfirm={confirmDialog.onConfirm}
          onClose={() => closeConfirmDialog(true)}
        />
      )}

      {/* Music Service Connection Guide Modal */}
      <MusicServiceGuideModal
        isOpen={showMusicGuideModal}
        onClose={() => setShowMusicGuideModal(false)}
      />

      {/* Music Item Details Modal */}
      <MusicDetailsModal
        isOpen={musicDetailsModal.isOpen}
        onClose={() => setMusicDetailsModal(prev => ({ ...prev, isOpen: false }))}
        type={musicDetailsModal.type}
        artist={musicDetailsModal.artist}
        name={musicDetailsModal.name}
        initialImage={musicDetailsModal.image}
      />

      {/* Mobile Top Swipeable Reorder Toast */}
      {showMobileReorderToast && (
        <div
          className="fav-reorder-mobile-banner home-mobile-only"
          style={{
            transform: `translateX(${mobileToastDragX}px)`,
            opacity: Math.max(0.2, 1 - Math.abs(mobileToastDragX) / 220),
            transition: isMobileToastDragging ? 'none' : 'transform 0.25s ease, opacity 0.25s ease'
          }}
          onTouchStart={(e) => {
            const touch = e.touches[0];
            mobileToastTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
            setIsMobileToastDragging(true);
          }}
          onTouchMove={(e) => {
            if (!mobileToastTouchStartRef.current) return;
            const touch = e.touches[0];
            const diffX = touch.clientX - mobileToastTouchStartRef.current.x;
            setMobileToastDragX(diffX);
          }}
          onTouchEnd={() => {
            setIsMobileToastDragging(false);
            if (Math.abs(mobileToastDragX) > 65) {
              closeMobileReorderToast();
            } else {
              setMobileToastDragX(0);
            }
            mobileToastTouchStartRef.current = null;
          }}
          onPointerDown={(e) => {
            if (e.pointerType !== 'touch') {
              mobileToastTouchStartRef.current = { x: e.clientX, y: e.clientY };
              setIsMobileToastDragging(true);
            }
          }}
          onPointerMove={(e) => {
            if (isMobileToastDragging && mobileToastTouchStartRef.current) {
              const diffX = e.clientX - mobileToastTouchStartRef.current.x;
              setMobileToastDragX(diffX);
            }
          }}
          onPointerUp={() => {
            if (isMobileToastDragging) {
              setIsMobileToastDragging(false);
              if (Math.abs(mobileToastDragX) > 65) {
                closeMobileReorderToast();
              } else {
                setMobileToastDragX(0);
              }
              mobileToastTouchStartRef.current = null;
            }
          }}
        >
          <span>
            {language === 'es'
              ? 'Mantén presionada una obra para reordenar tus favoritos'
              : 'Hold down an item to reorder your favorites'}
          </span>
        </div>
      )}

      {/* Floating non-intrusive Toast Notification (Success / Error) */}
      {(errorMsg || successMsg) && (
        <div
          style={{
            position: 'fixed',
            bottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))',
            right: '1.25rem',
            left: 'auto',
            maxWidth: 'calc(100vw - 2.5rem)',
            width: 'max-content',
            zIndex: 10050,
            display: 'flex',
            alignItems: 'center',
            gap: '0.65rem',
            padding: '0.75rem 1rem',
            borderRadius: '12px',
            background: errorMsg ? 'rgba(24, 16, 18, 0.94)' : 'rgba(14, 24, 20, 0.94)',
            border: errorMsg ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid rgba(16, 185, 129, 0.45)',
            color: errorMsg ? '#f87171' : '#34d399',
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.45)',
            backdropFilter: 'blur(12px)',
            fontSize: '0.88rem',
            fontWeight: 500,
            lineHeight: 1.35
          }}
        >
          {errorMsg ? (
            <AlertCircle size={18} style={{ flexShrink: 0, color: '#ef4444' }} />
          ) : (
            <CheckCircle size={18} style={{ flexShrink: 0, color: '#10b981' }} />
          )}
          <span style={{ color: 'var(--text-primary, #f3f4f6)', maxWidth: '340px' }}>
            {errorMsg || successMsg}
          </span>
          <button
            type="button"
            onClick={() => {
              setErrorMsg('');
              setSuccessMsg('');
            }}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-muted, #9ca3af)',
              cursor: 'pointer',
              padding: '0.2rem',
              display: 'flex',
              alignItems: 'center',
              marginLeft: '0.25rem'
            }}
            title={language === 'es' ? 'Cerrar' : 'Dismiss'}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
};

// Activity card item for Profile activity history
interface ProfileActivityCardItemProps {
  act: any;
  language: string;
  formatDate: (date: Date) => string;
  libraryItems: any[];
  setSelectedItem: (item: any) => void;
}

const ProfileActivityCardItem: React.FC<ProfileActivityCardItemProps> = ({
  act,
  language,
  formatDate,
  libraryItems,
  setSelectedItem
}) => {
  const navigate = useNavigate();
  const [isHovered, setIsHovered] = useState(false);
  const [imgError, setImgError] = useState(false);
  const isEs = language === 'es';

  const parseMeta = () => {
    if (!act.metadata_json) return {};
    try {
      return typeof act.metadata_json === 'string' ? JSON.parse(act.metadata_json) : act.metadata_json;
    } catch {
      return {};
    }
  };

  const meta = parseMeta();
  const count = meta.count || 1;
  const rawTitle = (act.item_title || '').trim();
  const itemType = (act.item_type || meta.item_type || '').toLowerCase();

  const getStatusLabel = (status: string) => {
    const all = [
      { value: 'plan_to_play', label: isEs ? 'Por jugar' : 'Plan to Play' },
      { value: 'playing', label: isEs ? 'Jugando' : 'Playing' },
      { value: 'completed', label: isEs ? 'Completado' : 'Completed' },
      { value: 'endless', label: isEs ? 'Infinito' : 'Endless' },
      { value: 'dropped', label: isEs ? 'Abandonado' : 'Dropped' },
      { value: 'plan_to_watch', label: isEs ? 'Por ver' : 'Plan to Watch' },
      { value: 'watching', label: isEs ? 'Viendo' : 'Watching' },
      { value: 'plan_to_read', label: isEs ? 'Por leer' : 'Plan to Read' },
      { value: 'reading', label: isEs ? 'Leyendo' : 'Reading' },
      { value: 'read', label: isEs ? 'Leído' : 'Read' }
    ];
    return all.find(s => s.value === status)?.label || status;
  };

  const getCategoryMeta = (rawType?: string | null) => {
    const t = (rawType || 'series').toLowerCase();
    switch (t) {
      case 'movie':
        return {
          label: isEs ? 'Película' : 'Movie',
          icon: <Film size={13} />,
          themeColor: 'var(--color-movie)'
        };
      case 'series':
      case 'episode':
      case 'season':
        return {
          label: isEs ? 'Serie' : 'Series',
          icon: <Tv size={13} />,
          themeColor: 'var(--color-series)'
        };
      case 'anime':
        return {
          label: isEs ? 'Anime' : 'Anime',
          icon: <AnimeVeinIcon size={13} />,
          themeColor: 'var(--color-anime)'
        };
      case 'book':
        return {
          label: isEs ? 'Libro' : 'Book',
          icon: <Book size={13} />,
          themeColor: 'var(--color-book)'
        };
      case 'comic':
        return {
          label: isEs ? 'Cómic' : 'Comic',
          icon: <Book size={13} />,
          themeColor: 'var(--color-comic)'
        };
      case 'manga':
        return {
          label: isEs ? 'Manga' : 'Manga',
          icon: <Book size={13} />,
          themeColor: 'var(--color-manga)'
        };
      case 'game':
        return {
          label: isEs ? 'Videojuego' : 'Game',
          icon: <Gamepad2 size={13} />,
          themeColor: 'var(--color-game)'
        };
      case 'guide':
        return {
          label: isEs ? 'Guía' : 'Guide',
          icon: <Compass size={13} />,
          themeColor: 'var(--color-guide)'
        };
      case 'music':
      case 'artist':
        return {
          label: isEs ? 'Música' : 'Music',
          icon: <Mic size={13} />,
          themeColor: 'var(--color-music, #1DB954)'
        };
      default:
        return {
          label: isEs ? 'Obra' : 'Media',
          icon: <Tv size={13} />,
          themeColor: 'var(--color-series)'
        };
    }
  };

  const isGuideActivity = act.item_type === 'guide' || act.activity_type.startsWith('guide_');
  const resolvedGuideId = act.list_id || (isGuideActivity && act.external_id && /^\d+$/.test(String(act.external_id)) ? Number(act.external_id) : null);
  const catMeta = isGuideActivity ? getCategoryMeta('guide') : getCategoryMeta(act.item_type || meta.item_type || (act.external_id?.startsWith('artist:') ? 'music' : 'series'));

  // Render title with hover color and Lucide category icon badge on the right
  const renderTitle = (titleText: string) => {
    const trimmed = (titleText || '').trim();
    if (!trimmed) return null;

    const lastSpaceIdx = trimmed.lastIndexOf(' ');
    const leadText = lastSpaceIdx !== -1 ? trimmed.slice(0, lastSpaceIdx + 1) : '';
    const lastWord = lastSpaceIdx !== -1 ? trimmed.slice(lastSpaceIdx + 1) : trimmed;

    const isLightTheme = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light';
    const guideAccentHex = isGuideActivity && act.guide_accent_color
      ? getProfileTheme(act.guide_accent_color, isLightTheme).accent
      : null;

    const titleColor = isHovered
      ? (guideAccentHex || catMeta?.themeColor || 'var(--accent-primary)')
      : 'var(--text-primary)';

    return (
      <span style={{ display: 'inline' }}>
        {leadText && (
          <span style={{ fontWeight: 600, color: titleColor, transition: 'color 0.2s ease' }}>
            {leadText}
          </span>
        )}
        <span style={{ whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center' }}>
          <span style={{ fontWeight: 600, color: titleColor, transition: 'color 0.2s ease' }}>
            {lastWord}
          </span>
          {catMeta && (
            <span
              title={catMeta.label}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: catMeta.themeColor || 'var(--accent-primary)',
                marginLeft: '0.35rem',
                verticalAlign: 'middle',
                filter: isHovered ? 'drop-shadow(0 0 6px rgba(255,255,255,0.25))' : 'none',
                transition: 'filter 0.2s ease'
              }}
            >
              {catMeta.icon}
            </span>
          )}
        </span>
      </span>
    );
  };

  const formatEpisodeString = (rawText: string, showHint?: string): React.ReactNode => {
    const match = rawText.match(/^(?:(.*?)\s*-\s*)?S(\d+)E(\d+)(?:\s*-\s*(.*))?$/i);
    let extractedShow = (showHint || '').trim();
    let sNum: number | null = null;
    let eNum: number | null = null;
    let epName = '';

    if (match) {
      extractedShow = (match[1] || showHint || '').trim();
      sNum = parseInt(match[2], 10);
      eNum = parseInt(match[3], 10);
      epName = (match[4] || '').trim();
    } else if (meta.season_number && meta.episode_number) {
      sNum = parseInt(String(meta.season_number), 10);
      eNum = parseInt(String(meta.episode_number), 10);
      extractedShow = (meta.show_name || meta.series_title || showHint || '').trim();
      if (!extractedShow && rawText.includes(' - ')) {
        extractedShow = rawText.split(' - ')[0].trim();
      }
      if (rawText.includes(' - ')) {
        const parts = rawText.split(' - ');
        epName = parts.slice(1).join(' - ').trim();
      } else if (!rawText.startsWith('Episode (')) {
        epName = rawText.trim();
      }
    } else if (rawText.includes(' - ') && !rawText.startsWith('Episode (')) {
      const parts = rawText.split(' - ');
      const candidateShow = parts[0].trim();
      const candidateEp = parts.slice(1).join(' - ').trim();
      const finalShow = extractedShow || candidateShow;
      if (finalShow) {
        return isEs
          ? <>{candidateEp} de {renderTitle(finalShow)}</>
          : <>{candidateEp} from {renderTitle(finalShow)}</>;
      }
    }

    if (sNum !== null && !isNaN(sNum) && eNum !== null && !isNaN(eNum)) {
      const seasonPrefix = isEs ? 'T' : 'S';
      const codeStr = `${seasonPrefix}${sNum < 10 ? '0' : ''}${sNum} | E${eNum < 10 ? '0' : ''}${eNum}`;
      const epPart = epName ? `${codeStr} (${epName})` : codeStr;
      const finalShow = extractedShow || showHint;
      if (finalShow) {
        return isEs
          ? <>el {epPart} de {renderTitle(finalShow)}</>
          : <>{epPart} from {renderTitle(finalShow)}</>;
      }
      return epPart;
    }

    if (rawText.startsWith('Episode (') && showHint) {
      return isEs ? <>un episodio de {renderTitle(showHint)}</> : <>an episode of {renderTitle(showHint)}</>;
    }

    return renderTitle(rawText);
  };

  const formatComicIssueString = (rawText: string, showHint?: string): React.ReactNode => {
    const match = rawText.match(/^(.*?)\s*#(\d+(?:\.\d+)?)(?:\s*-\s*(.*))?$/);
    let extractedShow = (showHint || '').trim();
    let issueNum = '';
    let issueTitle = '';

    if (match) {
      extractedShow = (match[1] || showHint || '').trim();
      issueNum = match[2].trim();
      issueTitle = match[3]?.trim() || '';
    } else if (meta.issue_number) {
      issueNum = String(meta.issue_number).trim();
      extractedShow = (meta.series_title || meta.volume_title || showHint || '').trim();
      if (!rawText.startsWith('Comic (')) {
        issueTitle = rawText.trim();
      }
    }

    if (issueNum) {
      const issueCode = `#${issueNum}`;
      const issuePart = issueTitle ? `${issueCode} (${issueTitle})` : issueCode;
      const finalShow = extractedShow || showHint;
      if (finalShow) {
        return isEs
          ? <>el {issuePart} de {renderTitle(finalShow)}</>
          : <>{issuePart} of {renderTitle(finalShow)}</>;
      }
      return issuePart;
    }

    if (rawText.startsWith('Comic (') && showHint) {
      return isEs ? <>un número de {renderTitle(showHint)}</> : <>an issue of {renderTitle(showHint)}</>;
    }

    return renderTitle(rawText);
  };

  let msg: React.ReactNode = '';

  switch (act.activity_type) {
    case 'account_created':
      msg = isEs ? 'Se creó la cuenta de Pathd.' : 'Pathd account created.';
      break;

    case 'avatar_changed':
      msg = isEs ? 'Se actualizó la foto de perfil.' : 'Profile avatar updated.';
      break;

    case 'banner_changed':
      msg = isEs ? 'Se actualizó la portada de perfil.' : 'Profile banner updated.';
      break;

    case 'background_changed':
      msg = isEs ? 'Se actualizó el fondo de perfil.' : 'Profile background updated.';
      break;

    case 'username_changed':
      msg = isEs 
        ? <>Se cambió el nombre de usuario a {act.details || rawTitle}.</>
        : <>Username changed to {act.details || rawTitle}.</>;
      break;

    case 'lastfm_connected':
      msg = isEs
        ? `Se conectó la cuenta de Last.fm (${act.details || 'usuario'}).`
        : `Connected Last.fm account (${act.details || 'user'}).`;
      break;

    case 'item_added_to_library':
    case 'shelf_add':
      msg = isEs ? (
        <>Se agregó {renderTitle(rawTitle)} a la estantería.</>
      ) : (
        <>Added {renderTitle(rawTitle)} to library.</>
      );
      break;

    case 'item_status_changed':
    case 'shelf_status':
    case 'item_completed':
    case 'item_progress': {
      const status = meta.status || act.details || '';
      const pages = meta.pages_read || 0;
      const totalPages = meta.total_pages || 0;
      const lastSeen = meta.last_seen_episode || '';

      if (meta.is_range && meta.start_unit && meta.end_unit) {
        const workName = meta.work_title || rawTitle.split(' (')[0] || rawTitle;
        const alsoAdded = !!meta.also_added;
        const isFinished = meta.finished_work !== undefined
          ? Boolean(meta.finished_work)
          : (meta.status === 'read' || meta.status === 'completed');
        let finishingSuffix = '.';




        if (isFinished) {
          if (itemType === 'series') {
            finishingSuffix = isEs ? ', terminando la serie.' : ', finishing the series.';
          } else if (itemType === 'anime') {
            finishingSuffix = isEs ? ', terminando el anime.' : ', finishing the anime.';
          } else if (itemType === 'comic') {
            finishingSuffix = isEs ? ', terminando el cómic.' : ', finishing the comic.';
          } else if (itemType === 'manga') {
            finishingSuffix = isEs ? ', terminando el manga.' : ', finishing the manga.';
          } else if (itemType === 'book') {
            finishingSuffix = isEs ? ', terminando el libro.' : ', finishing the book.';
          } else {
            finishingSuffix = isEs ? ', terminando la obra.' : ', finishing the work.';
          }
        }


        if (itemType === 'comic' || itemType === 'manga' || itemType === 'book') {
          msg = alsoAdded ? (
            isEs
              ? <>Se agregó y leyó del {meta.start_unit} al {meta.end_unit} de {renderTitle(workName)}{finishingSuffix}</>
              : <>Added and read {meta.start_unit} to {meta.end_unit} of {renderTitle(workName)}{finishingSuffix}</>
          ) : (
            isEs
              ? <>Se leyó del {meta.start_unit} al {meta.end_unit} de {renderTitle(workName)}{finishingSuffix}</>
              : <>Read {meta.start_unit} to {meta.end_unit} of {renderTitle(workName)}{finishingSuffix}</>
          );
        } else {
          msg = alsoAdded ? (
            isEs
              ? <>Se agregó y vio del {meta.start_unit} al {meta.end_unit} de {renderTitle(workName)}{finishingSuffix}</>
              : <>Added and watched {meta.start_unit} to {meta.end_unit} of {renderTitle(workName)}{finishingSuffix}</>
          ) : (
            isEs
              ? <>Se vio del {meta.start_unit} al {meta.end_unit} de {renderTitle(workName)}{finishingSuffix}</>
              : <>Watched {meta.start_unit} to {meta.end_unit} of {renderTitle(workName)}{finishingSuffix}</>
          );
        }

      } else if (count > 1) {
        if (itemType === 'series' || itemType === 'anime') {
          msg = isEs ? (
            <>Se vieron {count} episodios de {renderTitle(rawTitle)}.</>
          ) : (
            <>Watched {count} episodes of {renderTitle(rawTitle)}.</>
          );
        } else if (itemType === 'manga') {
          const chRead = pages >= 10000 ? (pages % 10000) : pages;
          const chTotal = totalPages >= 10000 ? (totalPages % 10000) : totalPages;
          msg = isEs ? (
            <>Se avanzaron capítulos en {renderTitle(rawTitle)} ({chRead}{chTotal ? ` / ${chTotal}` : ''} caps).</>
          ) : (
            <>Progressed chapters in {renderTitle(rawTitle)} ({chRead}{chTotal ? ` / ${chTotal}` : ''} chs).</>
          );
        } else if (itemType === 'book') {
          msg = isEs ? (
            <>Se avanzaron páginas en {renderTitle(rawTitle)} ({pages}{totalPages ? ` / ${totalPages}` : ''} págs).</>
          ) : (
            <>Progressed pages in {renderTitle(rawTitle)} ({pages}{totalPages ? ` / ${totalPages}` : ''} pages).</>
          );
        } else {
          msg = isEs ? (
            <>Se registró progreso {count} veces en {renderTitle(rawTitle)}.</>
          ) : (
            <>Logged progress {count} times on {renderTitle(rawTitle)}.</>
          );
        }
      } else if (itemType === 'movie') {
        if (status === 'completed' || status === 'read') {
          msg = isEs ? <>Se vio {renderTitle(rawTitle)}.</> : <>Watched {renderTitle(rawTitle)}.</>;
        } else if (status === 'dropped') {
          msg = isEs ? <>Se abandonó {renderTitle(rawTitle)}.</> : <>Dropped {renderTitle(rawTitle)}.</>;
        } else if (status === 'watching') {
          msg = isEs ? <>Se comenzó a ver {renderTitle(rawTitle)}.</> : <>Started watching {renderTitle(rawTitle)}.</>;
        } else {
          msg = isEs ? <>Se cambió el estado de {renderTitle(rawTitle)} a {getStatusLabel(status)}.</> : <>Changed status of {renderTitle(rawTitle)} to {getStatusLabel(status)}.</>;
        }
      } else if (itemType === 'series' || itemType === 'anime' || itemType === 'episode') {
        const isEpisode = meta.is_single_episode || (act.external_id && act.external_id.startsWith('tvm-ep-')) || Boolean(lastSeen && /S\d+E\d+/i.test(lastSeen)) || Boolean(rawTitle && /S\d+E\d+/i.test(rawTitle)) || Boolean(meta.season_number && meta.episode_number) || (rawTitle.includes(' - ') && !rawTitle.startsWith('Episode ('));

        if (isEpisode) {
          const epSource = lastSeen || rawTitle;
          const formattedEp = formatEpisodeString(epSource, meta.show_name || meta.series_title);
          msg = isEs ? <>Se vio {formattedEp}.</> : <>Watched {formattedEp}.</>;
        } else if (status === 'completed') {
          msg = isEs ? <>Se terminó de ver {renderTitle(rawTitle)}.</> : <>Finished watching {renderTitle(rawTitle)}.</>;
        } else if (status === 'dropped') {
          msg = isEs
            ? <>Se abandonó {renderTitle(rawTitle)}{lastSeen ? ` (último: ${lastSeen})` : ''}.</>
            : <>Dropped {renderTitle(rawTitle)}{lastSeen ? ` (last: ${lastSeen})` : ''}.</>;
        } else if (lastSeen) {
          const formattedEp = formatEpisodeString(lastSeen, meta.show_name || meta.series_title || rawTitle);
          msg = isEs ? <>Se vio {formattedEp}.</> : <>Watched {formattedEp}.</>;
        } else {
          msg = isEs
            ? <>Se marcó {renderTitle(rawTitle)} como {getStatusLabel(status)}.</>
            : <>Marked {renderTitle(rawTitle)} as {getStatusLabel(status)}.</>;
        }
      } else if (itemType === 'manga') {
        const chRead = pages >= 10000 ? (pages % 10000) : pages;
        const chTotal = totalPages >= 10000 ? (totalPages % 10000) : totalPages;
        if (status === 'read' || status === 'completed') {
          const finalCh = chTotal > 0 ? chTotal : chRead;
          msg = isEs
            ? <>Se terminó de leer {renderTitle(rawTitle)}{finalCh ? ` (${finalCh} caps)` : ''}.</>
            : <>Finished reading {renderTitle(rawTitle)}{finalCh ? ` (${finalCh} chs)` : ''}.</>;
        } else if (status === 'dropped') {
          msg = isEs
            ? <>Se abandonó {renderTitle(rawTitle)}{chRead ? ` (en el cap. ${chRead})` : ''}.</>
            : <>Dropped {renderTitle(rawTitle)}{chRead ? ` (at ch. ${chRead})` : ''}.</>;
        } else if (chRead > 0) {
          msg = isEs
            ? <>Se leyó hasta el cap. {chRead}{chTotal ? ` de ${chTotal}` : ''} de {renderTitle(rawTitle)}.</>
            : <>Read up to ch. {chRead}{chTotal ? ` of ${chTotal}` : ''} of {renderTitle(rawTitle)}.</>;
        } else {
          msg = isEs
            ? <>Se marcó {renderTitle(rawTitle)} como {getStatusLabel(status)}.</>
            : <>Marked {renderTitle(rawTitle)} as {getStatusLabel(status)}.</>;
        }
      } else if (itemType === 'book') {
        if (status === 'read' || status === 'completed') {
          msg = isEs
            ? <>Se terminó de leer {renderTitle(rawTitle)}{totalPages ? ` (${totalPages} págs)` : ''}.</>
            : <>Finished reading {renderTitle(rawTitle)}{totalPages ? ` (${totalPages} pages)` : ''}.</>;
        } else if (status === 'dropped') {
          msg = isEs
            ? <>Se abandonó {renderTitle(rawTitle)}{pages ? ` en la pág. ${pages}` : ''}.</>
            : <>Dropped {renderTitle(rawTitle)}{pages ? ` on page ${pages}` : ''}.</>;
        } else if (pages > 0) {
          msg = isEs
            ? <>Se leyeron páginas de {renderTitle(rawTitle)} (pág. ${pages}${totalPages ? ` de ${totalPages}` : ''}).</>
            : <>Reading {renderTitle(rawTitle)} (page ${pages}${totalPages ? ` of ${totalPages}` : ''}).</>;
        } else {
          msg = isEs
            ? <>Se marcó {renderTitle(rawTitle)} como {getStatusLabel(status)}.</>
            : <>Marked {renderTitle(rawTitle)} as {getStatusLabel(status)}.</>;
        }
      } else if (itemType === 'comic') {
        const isSingleIssue = (act.external_id && act.external_id.startsWith('cv_issue_')) || Boolean(meta.issue_number) || Boolean(rawTitle && /#\d+/i.test(rawTitle));
        if (isSingleIssue) {
          const formattedIssue = formatComicIssueString(rawTitle, meta.series_title || meta.volume_title);
          msg = isEs ? <>Se leyó {formattedIssue}.</> : <>Read {formattedIssue}.</>;
        } else if (status === 'read' || status === 'completed') {
          msg = isEs ? <>Se terminó de leer {renderTitle(rawTitle)}.</> : <>Finished reading {renderTitle(rawTitle)}.</>;
        } else if (status === 'dropped') {
          msg = isEs
            ? <>Se abandonó {renderTitle(rawTitle)}{lastSeen ? ` (${lastSeen})` : ''}.</>
            : <>Dropped {renderTitle(rawTitle)}{lastSeen ? ` (${lastSeen})` : ''}.</>;
        } else if (lastSeen) {
          const formattedIssue = formatComicIssueString(lastSeen, meta.series_title || meta.volume_title || rawTitle);
          msg = isEs ? <>Se leyó {formattedIssue}.</> : <>Read {formattedIssue}.</>;
        } else {
          msg = isEs ? <>Se marcó {renderTitle(rawTitle)} como {getStatusLabel(status)}.</> : <>Marked {renderTitle(rawTitle)} as {getStatusLabel(status)}.</>;
        }
      } else if (itemType === 'game') {
        if (meta.is_hundred_percent) {
          msg = isEs ? <>Se completó {renderTitle(rawTitle)} al 100%.</> : <>Completed 100% of {renderTitle(rawTitle)}.</>;
        } else if (status === 'completed') {
          msg = isEs ? <>Se terminó el juego {renderTitle(rawTitle)}.</> : <>Finished the game {renderTitle(rawTitle)}.</>;
        } else if (status === 'endless') {
          msg = isEs ? <>Se marcó {renderTitle(rawTitle)} como Infinito.</> : <>Marked {renderTitle(rawTitle)} as Endless.</>;
        } else if (status === 'dropped') {
          msg = isEs ? <>Se abandonó el juego {renderTitle(rawTitle)}.</> : <>Dropped game {renderTitle(rawTitle)}.</>;
        } else if (status === 'playing') {
          msg = isEs ? <>Se comenzó a jugar a {renderTitle(rawTitle)}.</> : <>Started playing {renderTitle(rawTitle)}.</>;
        } else {
          msg = isEs ? <>Se cambió el estado de {renderTitle(rawTitle)} a {getStatusLabel(status)}.</> : <>Changed status of {renderTitle(rawTitle)} to {getStatusLabel(status)}.</>;
        }
      } else {
        msg = isEs
          ? <>Se marcó {renderTitle(rawTitle)} como {getStatusLabel(status)}.</>
          : <>Marked {renderTitle(rawTitle)} as {getStatusLabel(status)}.</>;
      }
      break;
    }

    case 'guide_created':
    case 'guide_published':
      msg = isEs ? <>Se creó la guía {renderTitle(rawTitle)}.</> : <>Created guide {renderTitle(rawTitle)}.</>;
      break;

    case 'guide_edited':
      msg = isEs ? <>Se editó la guía {renderTitle(rawTitle)}.</> : <>Edited guide {renderTitle(rawTitle)}.</>;
      break;

    case 'guide_followed':
      msg = isEs ? <>Se comenzó a seguir la guía {renderTitle(rawTitle)}.</> : <>Started following guide {renderTitle(rawTitle)}.</>;
      break;

    case 'item_favorited':
    case 'shelf_favorite':
      msg = isEs ? <>Se agregó {renderTitle(rawTitle)} a favoritos.</> : <>Added {renderTitle(rawTitle)} to favorites.</>;
      break;

    case 'user_followed':
      msg = isEs ? <>Se comenzó a seguir a @{rawTitle}.</> : <>Started following @{rawTitle}.</>;
      break;

    case 'item_rated': {
      const isEp = (act.external_id && act.external_id.startsWith('tvm-ep-')) || /S\d+E\d+/i.test(rawTitle) || ['episode', 'series', 'anime'].includes(itemType);
      const isComic = (act.external_id && act.external_id.startsWith('cv_issue_')) || (/#\d+/i.test(rawTitle) && ['comic', 'manga'].includes(itemType));
      let displayTarget: React.ReactNode = renderTitle(rawTitle);
      if (isEp) {
        displayTarget = formatEpisodeString(rawTitle, meta.show_name || meta.series_title);
      } else if (isComic) {
        displayTarget = formatComicIssueString(rawTitle, meta.series_title || meta.volume_title);
      }
      msg = isEs ? <>Se calificó {displayTarget}</> : <>Rated {displayTarget}</>;
      break;
    }

    case 'guide_rated':
      msg = isEs ? <>Se calificó la guía {renderTitle(rawTitle)}</> : <>Rated guide {renderTitle(rawTitle)}</>;
      break;

    case 'item_reviewed': {
      const isEp = (act.external_id && act.external_id.startsWith('tvm-ep-')) || /S\d+E\d+/i.test(rawTitle) || ['episode', 'series', 'anime'].includes(itemType);
      const isComic = (act.external_id && act.external_id.startsWith('cv_issue_')) || (/#\d+/i.test(rawTitle) && ['comic', 'manga'].includes(itemType));
      let displayTarget: React.ReactNode = renderTitle(rawTitle);
      if (isEp) {
        displayTarget = formatEpisodeString(rawTitle, meta.show_name || meta.series_title);
      } else if (isComic) {
        displayTarget = formatComicIssueString(rawTitle, meta.series_title || meta.volume_title);
      }
      const rVal = meta.rating !== undefined && meta.rating !== null ? meta.rating : null;
      if (rVal) {
        msg = isEs
          ? <>Se calificó y escribió una reseña de {displayTarget}</>
          : <>Rated and reviewed {displayTarget}</>;
      } else {
        msg = isEs
          ? <>Se escribió una reseña de {displayTarget}</>
          : <>Reviewed {displayTarget}</>;
      }
      break;
    }

    case 'guide_commented':
      msg = isEs ? <>Se comentó en la guía {renderTitle(rawTitle)}.</> : <>Commented on guide {renderTitle(rawTitle)}.</>;
      break;

    case 'social_commented':
      msg = isEs ? 'Se comentó en la actividad social.' : 'Commented on Social Activity.';
      break;

    case 'guide_review_commented':
      msg = isEs ? 'Se comentó en la reseña de una guía.' : 'Commented on a guide review.';
      break;

    default:
      msg = rawTitle ? <>{act.activity_type} - {renderTitle(rawTitle)}</> : act.activity_type;
      break;
  }

  const isReview = act.activity_type === 'item_reviewed';
  const isRating = act.activity_type === 'item_rated' || act.activity_type === 'guide_rated';
  const ratingNumber = (isRating && act.details && !isNaN(Number(act.details)))
    ? Number(act.details)
    : (meta.rating !== undefined && meta.rating !== null && !isNaN(Number(meta.rating)) ? Number(meta.rating) : null);
  const reviewText = isReview && act.details && act.details.trim() ? act.details.trim() : null;

  const canOpenModal = Boolean(act.external_id || act.list_id || rawTitle);

  const isEpType = ['series', 'anime', 'episode'].includes(itemType) || (act.external_id && String(act.external_id).startsWith('tvm-ep-')) || Boolean(rawTitle && /S\d+E\d+/i.test(rawTitle));
  const isComicType = ['comic', 'manga'].includes(itemType) || (act.external_id && String(act.external_id).startsWith('cv_issue_'));

  let targetPoster = act.image_url || meta.image_url || meta.series_image_url || meta.volume_image_url || null;

  if (!targetPoster && isEpType) {
    const extractedShowName = (meta.show_name || meta.series_title || (rawTitle.match(/^(.*?)\s*-\s*[sS]\d+/i)?.[1]) || (rawTitle.startsWith('Episode (') ? '' : rawTitle.split(' (')[0]) || '').trim().toLowerCase();
    const matchedShow = libraryItems.find(item => {
      const it = (item.item_type || '').toLowerCase();
      if (!['series', 'anime'].includes(it)) return false;
      if (meta.series_external_id && item.external_id === meta.series_external_id) return true;
      if (extractedShowName && item.title && item.title.trim().toLowerCase() === extractedShowName) return true;
      return false;
    });
    if (matchedShow?.image_url) {
      targetPoster = matchedShow.image_url;
    }
  } else if (!targetPoster && isComicType) {
    const volExtId = meta.volume_id || meta.series_external_id;
    const volTitle = (meta.volume_title || meta.series_title || meta.work_title || (rawTitle.includes('#') ? rawTitle.split('#')[0] : (rawTitle.startsWith('Comic (') ? '' : rawTitle))).trim().toLowerCase();
    const matchedVolume = libraryItems.find(item => {
      const it = (item.item_type || '').toLowerCase();
      if (!['comic', 'manga'].includes(it)) return false;
      if (volExtId && item.external_id === volExtId) return true;
      if (volTitle && item.title && item.title.trim().toLowerCase() === volTitle) return true;
      return false;
    });
    if (matchedVolume?.image_url) {
      targetPoster = matchedVolume.image_url;
    }
  }

  if (!targetPoster && act.activity_type.startsWith('item_')) {
    const targetTitle = rawTitle.toLowerCase();
    const matchedItem = libraryItems.find(item => {
      if (act.external_id && item.external_id === act.external_id) return true;
      if (targetTitle && item.title && item.title.trim().toLowerCase() === targetTitle) return true;
      return false;
    });
    if (matchedItem?.image_url) {
      targetPoster = matchedItem.image_url;
    }
  }

  if (targetPoster && typeof targetPoster === 'string' && targetPoster.includes('media.trakt.tv/images/movies/')) {
    const mTrakt = targetPoster.match(/media\.trakt\.tv\/images\/movies\/(\d+)\/(\d+)\/(\d+)\/posters\//);
    if (mTrakt) {
      const numId = parseInt(`${mTrakt[1]}${mTrakt[2]}${mTrakt[3]}`, 10);
      if (!Number.isNaN(numId)) {
        targetPoster = `https://media.trakt.tv/movies/${numId}/medium/poster.webp`;
      }
    }
  }

  const handleClickCard = async () => {
    if (isGuideActivity && resolvedGuideId) {
      navigate(`/guide/${resolvedGuideId}`);
      return;
    }
    if (!canOpenModal || !act.activity_type.startsWith('item_')) return;

    let effectiveItemType = (meta.series_item_type || act.item_type || meta.item_type || 'series').toLowerCase();
    if (effectiveItemType === 'episode') effectiveItemType = 'series';
    if (meta.series_external_id && String(meta.series_external_id).startsWith('anime_')) effectiveItemType = 'anime';

    let effectiveExternalId = meta.series_external_id || meta.volume_id || meta.parent_external_id || meta.work_ext_id || act.external_id || undefined;
    let cleanTitle = meta.series_title || meta.volume_title || meta.work_title || meta.show_name || undefined;

    if (!cleanTitle) {
      if (isEpType) {
        const match = rawTitle.match(/^(.*?)\s*-\s*[sS]\d+/i);
        cleanTitle = match ? match[1].trim() : rawTitle.split(' (')[0].trim();
      } else if (isComicType) {
        cleanTitle = rawTitle.includes('#') ? rawTitle.split('#')[0].trim() : rawTitle;
      } else {
        cleanTitle = rawTitle;
      }
    }

    // If external_id points directly to a single episode (tvm-ep-XXXXX), resolve parent TV show
    if (effectiveExternalId && typeof effectiveExternalId === 'string' && effectiveExternalId.startsWith('tvm-ep-')) {
      const epNumId = effectiveExternalId.replace('tvm-ep-', '');
      try {
        const epRes = await fetch(`https://api.tvmaze.com/episodes/${epNumId}`);
        if (epRes.ok) {
          const epData = await epRes.json();
          const showId = epData?._links?.show?.href ? epData._links.show.href.split('/').pop() : null;
          if (showId) {
            effectiveExternalId = `tvm_${showId}`;
          }
        }
      } catch (_) {}
    } else if (effectiveExternalId && typeof effectiveExternalId === 'string' && effectiveExternalId.startsWith('cv_issue_')) {
      effectiveItemType = 'comic';
      if (meta.volume_id || meta.series_external_id) {
        effectiveExternalId = meta.volume_id || meta.series_external_id;
      } else {
        try {
          const issueRes = await apiClient.get(`/search/comic/issue/${effectiveExternalId}`);
          if (issueRes.data?.parent_series?.external_id) {
            effectiveExternalId = issueRes.data.parent_series.external_id;
            if (!cleanTitle && issueRes.data.parent_series.title) {
              cleanTitle = issueRes.data.parent_series.title;
            }
          }
        } catch (_) {}
      }
    }

    // Try finding matching parent item in libraryItems if effectiveExternalId is still an episode or comic issue
    if (isEpType && (!effectiveExternalId || String(effectiveExternalId).startsWith('tvm-ep-'))) {
      const targetName = (cleanTitle || '').toLowerCase();
      const matchedShow = libraryItems.find(item => {
        const it = (item.item_type || '').toLowerCase();
        if (!['series', 'anime'].includes(it)) return false;
        return (targetName && item.title && item.title.trim().toLowerCase() === targetName);
      });
      if (matchedShow) {
        if (matchedShow.external_id) effectiveExternalId = matchedShow.external_id;
        effectiveItemType = (matchedShow.item_type || 'series').toLowerCase();
      }
    } else if (isComicType && (!effectiveExternalId || String(effectiveExternalId).startsWith('cv_issue_'))) {
      const targetName = (cleanTitle || '').toLowerCase();
      const matchedVolume = libraryItems.find(item => {
        const it = (item.item_type || '').toLowerCase();
        if (!['comic', 'manga'].includes(it)) return false;
        return (targetName && item.title && item.title.trim().toLowerCase() === targetName);
      });
      if (matchedVolume) {
        if (matchedVolume.external_id) effectiveExternalId = matchedVolume.external_id;
        effectiveItemType = (matchedVolume.item_type || 'comic').toLowerCase();
      }
    }

    setSelectedItem({
      external_id: effectiveExternalId,
      id: (!effectiveExternalId && act.list_id) ? act.list_id : undefined,
      title: cleanTitle || rawTitle || 'Media',
      image_url: targetPoster || undefined,
      item_type: effectiveItemType
    });
  };

  return (
    <div
      className="glass-card"
      onClick={handleClickCard}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        padding: '0.9rem 1.15rem',
        display: 'flex',
        gap: '1rem',
        alignItems: 'flex-start',
        fontSize: '0.9rem',
        borderRadius: '12px',
        background: isHovered && canOpenModal && act.activity_type.startsWith('item_')
          ? 'rgba(255, 255, 255, 0.05)'
          : 'var(--bg-secondary, rgba(255,255,255,0.03))',
        borderColor: isHovered && canOpenModal && act.activity_type.startsWith('item_')
          ? 'var(--accent-primary)'
          : 'var(--border-color)',
        borderWidth: '1px',
        borderStyle: 'solid',
        cursor: (canOpenModal && act.activity_type.startsWith('item_')) ? 'pointer' : 'default',
        transition: 'all 0.18s ease'
      }}
    >
      {/* Left: Thumbnail poster or Category icon */}
      {targetPoster && !imgError ? (
        <div style={{
          width: act.item_type === 'music' || meta.item_type === 'music' || act.external_id?.startsWith('artist:') ? '46px' : '42px',
          height: act.item_type === 'music' || meta.item_type === 'music' || act.external_id?.startsWith('artist:') ? '46px' : '58px',
          borderRadius: act.item_type === 'music' || meta.item_type === 'music' || act.external_id?.startsWith('artist:') ? '50%' : '6px',
          overflow: 'hidden',
          flexShrink: 0,
          background: 'var(--bg-tertiary)',
          border: '1px solid rgba(255,255,255,0.08)',
          boxShadow: '0 2px 6px rgba(0,0,0,0.25)'
        }}>
          <img
            src={targetPoster}
            alt={rawTitle || 'Media'}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        </div>
      ) : (
        <div style={{
          width: '38px',
          height: '38px',
          borderRadius: '50%',
          background: 'rgba(16, 185, 129, 0.12)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          marginTop: '0.15rem'
        }}>
          <CheckCircle size={18} color="#10b981" />
        </div>
      )}

      {/* Middle & Right Content */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
          <span style={{ fontWeight: 500, color: 'var(--text-primary)', lineHeight: 1.4 }}>
            {msg}
          </span>
          <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
            {formatDate(new Date(act.created_at))}
          </span>
        </div>

        {/* Optional Star Rating highlight */}
        {ratingNumber !== null && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.1rem' }}>
            <StarRatingDisplay rating={ratingNumber} size={14} gap="2px" />
            <span style={{ fontSize: '0.8rem', color: '#f59e0b', fontWeight: 700 }}>
              {ratingNumber} / 5
            </span>
          </div>
        )}

        {/* Optional Review speech snippet */}
        {reviewText && (
          <div style={{
            marginTop: '0.2rem',
            background: 'rgba(255, 255, 255, 0.03)',
            borderLeft: '3px solid var(--accent-primary)',
            padding: '0.45rem 0.75rem',
            borderRadius: '0 6px 6px 0',
            fontSize: '0.84rem',
            color: 'var(--text-secondary)',
            lineHeight: 1.4,
            wordBreak: 'break-word',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden'
          }}>
            {reviewText}
          </div>
        )}
      </div>
    </div>
  );
};

export default Profile;





