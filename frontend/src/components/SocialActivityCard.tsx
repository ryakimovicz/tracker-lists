import React, { useState, useRef, useEffect } from 'react';
import { ThumbsUp, MessageSquare, MoreVertical, Trash2, Star, Film, Tv, Sparkles, Book, Gamepad2, Compass, User, Eye, EyeOff, Mic, Headphones, Music, Flag } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { AnimeVeinIcon } from './AnimeVeinIcon';
import { apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { StarRatingDisplay } from './ItemDetailsModal';
import { renderFormattedContentWithMentions, AuthorUsername } from './MentionTag';
import { ActivityModal } from './ActivityModal';
import { ConfirmModal } from './ConfirmModal';
import { ReportModal } from './ReportModal';
import { getProfileTheme } from '../utils/profileThemes';
import { getAvatarImageStyle } from '../utils/artworkPosition';

export interface ActivityCardData {
  id: number;
  user_id: number;
  username: string;
  user_photo_url?: string | null;
  user_photo_position?: string | null;
  activity_type: string;
  item_title?: string | null;
  item_type?: string | null;
  external_id?: string | null;
  list_id?: number | null;
  guide_accent_color?: string | null;
  target_user_color?: string | null;
  user_color?: string | null;
  image_url?: string | null;
  details?: string | null;
  metadata_json?: string | null;
  is_hidden: boolean;
  likes_count: number;
  is_liked_by_me: boolean;
  comments_count: number;
  created_at: string;
  merged_ids?: number[];
}

interface SocialActivityCardProps {
  activity: ActivityCardData;
  isOwnActivity?: boolean;
  onDelete?: (id: number) => void;
  onOpenItem?: (item: any) => void;
  renderOnlyBody?: boolean;
  customCloseButton?: React.ReactNode;
}

export const SocialActivityCard: React.FC<SocialActivityCardProps> = ({
  activity,
  isOwnActivity = false,
  onDelete,
  onOpenItem,
  renderOnlyBody = false,
  customCloseButton
}) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { language } = useTranslation();
  const isEs = language === 'es';

  const [likesCount, setLikesCount] = useState(activity.likes_count || 0);
  const [isLiked, setIsLiked] = useState(activity.is_liked_by_me || false);
  const [commentsCount, setCommentsCount] = useState(activity.comments_count || 0);
  const [showComments, setShowComments] = useState(false);
  // Confirmation modal synced with URL ?delete_post=<id>
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = new URLSearchParams(window.location.search);
    return p.get('delete_post') === String(activity.id);
  });
  const [isDeleting, setIsDeleting] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [likeAnimating, setLikeAnimating] = useState(false);
  const [showDoubleTapBurst, setShowDoubleTapBurst] = useState(false);
  const lastTapRef = useRef<number>(0);
  const singleTapTimeoutRef = useRef<any>(null);

  useEffect(() => {
    setLikesCount(activity.likes_count || 0);
    setIsLiked(activity.is_liked_by_me || false);
    setCommentsCount(activity.comments_count || 0);
  }, [activity.id, activity.likes_count, activity.is_liked_by_me, activity.comments_count]);

  useEffect(() => {
    const handleActivityUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{
        activityId: number;
        likes_count?: number;
        is_liked_by_me?: boolean;
        comments_count?: number;
      }>).detail;
      if (!detail || detail.activityId !== activity.id) return;
      if (typeof detail.likes_count === 'number') setLikesCount(detail.likes_count);
      if (typeof detail.is_liked_by_me === 'boolean') setIsLiked(detail.is_liked_by_me);
      if (typeof detail.comments_count === 'number') setCommentsCount(detail.comments_count);
    };
    window.addEventListener('social-activity-updated', handleActivityUpdated);
    return () => window.removeEventListener('social-activity-updated', handleActivityUpdated);
  }, [activity.id]);

  useEffect(() => {
    const handlePopState = () => {
      const p = new URLSearchParams(window.location.search);
      setShowDeleteConfirm(p.get('delete_post') === String(activity.id));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activity.id]);

  const openDeleteConfirm = () => {
    setShowDeleteConfirm(true);
    if (typeof window !== 'undefined') {
      const currentUrl = new URL(window.location.href);
      currentUrl.searchParams.set('delete_post', String(activity.id));
      const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
      window.history.pushState(window.history.state, '', newRelative);
    }
  };

  const closeDeleteConfirm = (useBack: boolean = true) => {
    setShowDeleteConfirm(false);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('delete_post') === String(activity.id)) {
        if (useBack) {
          window.history.back();
        } else {
          const currentUrl = new URL(window.location.href);
          currentUrl.searchParams.delete('delete_post');
          const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
          window.history.replaceState(window.history.state, '', newRelative);
        }
      }
    }
  };

  const isOwnPost = Boolean(isOwnActivity || (user?.id != null && activity.user_id === user.id));
  const canLike = Boolean(user && !isOwnPost);

  const performLike = async () => {
    if (!canLike) return;

    setLikeAnimating(true);
    setTimeout(() => setLikeAnimating(false), 300);

    const prevLiked = isLiked;
    const prevCount = likesCount;

    const nextLiked = !prevLiked;
    const nextCount = prevLiked ? Math.max(0, prevCount - 1) : prevCount + 1;

    // Optimistic toggle
    setIsLiked(nextLiked);
    setLikesCount(nextCount);
    window.dispatchEvent(new CustomEvent('social-activity-updated', {
      detail: { activityId: activity.id, is_liked_by_me: nextLiked, likes_count: nextCount }
    }));

    try {
      const res = await apiClient.post(`/social/activity/${activity.id}/like`);
      setIsLiked(res.data.liked);
      setLikesCount(res.data.likes_count);
      window.dispatchEvent(new CustomEvent('social-activity-updated', {
        detail: { activityId: activity.id, is_liked_by_me: res.data.liked, likes_count: res.data.likes_count }
      }));
    } catch (err) {
      // Revert on error
      setIsLiked(prevLiked);
      setLikesCount(prevCount);
      window.dispatchEvent(new CustomEvent('social-activity-updated', {
        detail: { activityId: activity.id, is_liked_by_me: prevLiked, likes_count: prevCount }
      }));
    }
  };

  const handleToggleLike = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await performLike();
  };

  const lastDoubleTapTimeRef = useRef(0);
  const touchGestureRef = useRef<{
    x: number;
    y: number;
    scrollY: number;
    startTime: number;
    moved: boolean;
  } | null>(null);
  const lastTapMetaRef = useRef<{ x: number; y: number; scrollY: number }>({ x: 0, y: 0, scrollY: 0 });

  const handleCardTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) {
      touchGestureRef.current = null;
      lastTapRef.current = 0;
      return;
    }
    const touch = e.touches[0];
    touchGestureRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
      startTime: Date.now(),
      moved: false,
    };
  };

  const handleCardTouchMove = (e: React.TouchEvent) => {
    const gesture = touchGestureRef.current;
    if (!gesture || gesture.moved) return;
    const touch = e.touches[0];
    if (!touch) return;
    if (Math.abs(touch.clientX - gesture.x) > 10 || Math.abs(touch.clientY - gesture.y) > 10) {
      gesture.moved = true;
      lastTapRef.current = 0;
    }
  };

  const handleCardTouchCancel = () => {
    touchGestureRef.current = null;
    lastTapRef.current = 0;
  };

  // Double tap handler for mobile screens on the activity card
  const handleCardTouchEnd = (e: React.TouchEvent) => {
    const gesture = touchGestureRef.current;
    touchGestureRef.current = null;

    // If the touch originated from an interactive button, skip double tap
    const target = e.target as HTMLElement | null;
    if (target?.closest('button') || target?.closest('a')) {
      lastTapRef.current = 0;
      return;
    }

    const touch = e.changedTouches[0];
    const currentScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
    const now = Date.now();

    // Ignore drags, scrolls, or long presses — only accept crisp stationary taps
    if (
      !gesture ||
      !touch ||
      gesture.moved ||
      Math.abs(touch.clientX - gesture.x) > 10 ||
      Math.abs(touch.clientY - gesture.y) > 10 ||
      Math.abs(currentScrollY - gesture.scrollY) > 5 ||
      now - gesture.startTime > 260
    ) {
      lastTapRef.current = 0;
      return;
    }

    const timeSinceLastTap = now - lastTapRef.current;
    const lastMeta = lastTapMetaRef.current;
    const isNearLastTap =
      Math.abs(touch.clientX - lastMeta.x) <= 45 &&
      Math.abs(touch.clientY - lastMeta.y) <= 45 &&
      Math.abs(currentScrollY - lastMeta.scrollY) <= 5;

    if (timeSinceLastTap > 0 && timeSinceLastTap < 300 && isNearLastTap) {
      if (!canLike) {
        lastTapRef.current = 0;
        return;
      }

      // Double tap confirmed!
      lastDoubleTapTimeRef.current = now;
      lastTapRef.current = 0;

      // Immediately cancel any queued single-tap action
      if (singleTapTimeoutRef.current) {
        clearTimeout(singleTapTimeoutRef.current);
        singleTapTimeoutRef.current = null;
      }

      // Show animated visual like burst
      setShowDoubleTapBurst(true);
      setTimeout(() => setShowDoubleTapBurst(false), 700);

      // Perform like
      if (!isLiked) {
        performLike();
      } else {
        setLikeAnimating(true);
        setTimeout(() => setLikeAnimating(false), 300);
      }
    } else {
      lastTapRef.current = now;
      lastTapMetaRef.current = { x: touch.clientX, y: touch.clientY, scrollY: currentScrollY };
    }
  };

  const executeDelayedCardAction = (action: () => void) => {
    // If a double-tap just occurred, discard this click completely!
    if (Date.now() - lastDoubleTapTimeRef.current < 650) {
      return;
    }

    // Delay single tap navigation slightly to allow double-tap detection
    if (singleTapTimeoutRef.current) {
      clearTimeout(singleTapTimeoutRef.current);
    }
    singleTapTimeoutRef.current = setTimeout(() => {
      if (Date.now() - lastDoubleTapTimeRef.current >= 650) {
        action();
      }
      singleTapTimeoutRef.current = null;
    }, 320);
  };

  const handleDeleteActivity = async () => {
    if (isDeleting) return;
    try {
      setIsDeleting(true);
      const idsToDelete = Array.from(new Set([activity.id, ...(activity.merged_ids || [])].filter(Boolean)));
      await Promise.all(
        idsToDelete.map(id =>
          apiClient.delete(`/social/feed/activity/${id}`).catch((err: any) => {
            if (err?.response?.status !== 404) throw err;
          })
        )
      );
      closeDeleteConfirm(false);
      if (onDelete) {
        onDelete(activity.id);
      }
    } catch (err) {
      console.error('Error deleting activity:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  const normalizeTraktPoster = (u?: string | null) => {
    if (!u || !u.includes('media.trakt.tv/images/movies/')) return u;
    const m = u.match(/media\.trakt\.tv\/images\/movies\/(\d+)\/(\d+)\/(\d+)\/posters\//);
    if (m) {
      const numId = parseInt(`${m[1]}${m[2]}${m[3]}`, 10);
      if (!Number.isNaN(numId)) {
        return `https://media.trakt.tv/movies/${numId}/medium/poster.webp`;
      }
    }
    return u;
  };

  const isGuideActivity = activity.item_type === 'guide' || activity.activity_type.startsWith('guide_');
  const resolvedGuideId = activity.list_id || (isGuideActivity && activity.external_id && /^\d+$/.test(String(activity.external_id)) ? Number(activity.external_id) : null);
  const isUserFollowActivity = activity.activity_type === 'user_followed' || activity.item_type === 'user';
  const resolvedFollowedUserTarget = isUserFollowActivity
    ? (activity.item_title || activity.external_id || null)
    : null;

  const handleClickCard = async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    executeDelayedCardAction(async () => {
      if (isGuideActivity && resolvedGuideId) {
        navigate(`/guide/${resolvedGuideId}`);
        return;
      }

      if (isUserFollowActivity && resolvedFollowedUserTarget) {
        navigate(`/user/${encodeURIComponent(String(resolvedFollowedUserTarget))}`);
        return;
      }

      if (onOpenItem) {
        let effectiveItemType = (meta.series_item_type || activity.item_type || meta.item_type || 'series').toLowerCase();
        if (effectiveItemType === 'episode') effectiveItemType = 'series';
        if (meta.series_external_id && String(meta.series_external_id).startsWith('anime_')) effectiveItemType = 'anime';

        let effectiveExternalId = meta.series_external_id || meta.parent_external_id || meta.work_ext_id || activity.external_id || undefined;
        let cleanTitle = meta.series_title || meta.work_title || (parsedEpisode ? parsedEpisode.seriesName : (parsedComicIssue ? parsedComicIssue.seriesName : activity.item_title));
        if (typeof cleanTitle === 'string') {
          cleanTitle = cleanTitle.replace(/\s*-\s*(?:Temporada|Season)\s+\d+\s*$/i, '').trim() || cleanTitle;
        }

        // Resolve season/chapter composite external_ids back to parent series/manga
        if (effectiveExternalId && typeof effectiveExternalId === 'string') {
          const mSeasonExt = effectiveExternalId.match(/^(?:tvm-season-|season-)(.+)-(\d+)$/i);
          if (mSeasonExt) {
            effectiveExternalId = mSeasonExt[1];
          } else {
            const mChExt = effectiveExternalId.match(/^(?:manga|book)-ch-(.+)-(\d+(?:\.\d+)?)$/i);
            if (mChExt) {
              effectiveExternalId = mChExt[1];
            }
          }
        }
        
        // If the activity is an episode (e.g. tvm-ep-12345), resolve parent show ID so it opens the series modal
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
              }
            } catch (_) {}
          }
        }

        const itemToOpen = {
          external_id: effectiveExternalId,
          id: (!effectiveExternalId && activity.list_id) ? activity.list_id : undefined,
          title: cleanTitle || activity.item_title || 'Media',
          image_url: activity.image_url || undefined,
          item_type: effectiveItemType,
          tracking_list_id: activity.user_id === user?.id ? (activity.list_id || undefined) : undefined
        };
        onOpenItem(itemToOpen);
      }
    });
  };

  // Human readable action text (capitalized and media-aware)
  const getActionPhrase = () => {
    const rawType = (activity.item_type || meta.item_type || '').toLowerCase();
    const isComicOrBook = ['comic', 'manga', 'book'].includes(rawType);
    const isWatchable = ['series', 'anime', 'movie', 'episode', 'season'].includes(rawType);
    const isGame = rawType === 'game';

    switch (activity.activity_type) {
      case 'item_status_changed':
      case 'shelf_status':
      case 'item_completed':
      case 'item_progress': {
        const status = (meta.status || activity.details || '').toLowerCase();
        const isCompleted = activity.activity_type === 'item_completed' || status === 'completed' || status === 'read';
        if (isCompleted) {
          if (rawType === 'movie') return isEs ? 'Vio' : 'Watched';
          if (['series', 'anime'].includes(rawType)) return isEs ? 'Terminó de ver' : 'Finished watching';
          if (isComicOrBook) return isEs ? 'Terminó de leer' : 'Finished reading';
          if (isGame) {
            return meta.is_hundred_percent
              ? (isEs ? 'Completó al 100%' : '100% Completed')
              : (isEs ? 'Terminó el juego' : 'Finished the game');
          }
          return isEs ? 'Terminó' : 'Finished';
        }
        if (isComicOrBook) return isEs ? 'Leyó' : 'Read';
        if (isWatchable) return isEs ? 'Vio' : 'Watched';
        if (isGame) return isEs ? 'Completó' : 'Completed';
        return isEs ? 'Completó' : 'Completed';
      }
      case 'item_rated':
        return isEs ? 'Calificó' : 'Rated';
      case 'item_reviewed':
        return isEs ? 'Escribió una reseña de' : 'Reviewed';
      case 'guide_created':
      case 'guide_published':
        return isEs ? 'Creó la guía' : 'Created the guide';
      case 'guide_followed':
        return isEs ? 'Comenzó a seguir la guía' : 'Started following the guide';
      case 'guide_rated':
        return isEs ? 'Calificó la guía' : 'Rated the guide';
      case 'guide_reviewed':
        return isEs ? 'Escribió una reseña de la guía' : 'Reviewed the guide';
      case 'guide_commented':
        return isEs ? 'Comentó en la guía' : 'Commented on the guide';
      case 'user_followed':
        return isEs ? 'Comenzó a seguir a' : 'Started following';
      case 'shelf_add':
      case 'item_added_to_library':
        return isEs ? 'Agregó a su biblioteca' : 'Added to library';
      case 'shelf_favorite':
      case 'item_favorited':
        return isEs ? 'Destacó en su perfil' : 'Favorited';
      case 'account_created':
        return isEs ? 'Se unió a Pathd' : 'Joined Pathd';
      case 'avatar_changed':
        return isEs ? 'Actualizó su foto de perfil' : 'Updated their profile photo';
      case 'banner_changed':
        return isEs ? 'Actualizó su portada de perfil' : 'Updated their profile banner';
      case 'background_changed':
        return isEs ? 'Actualizó el fondo de su perfil' : 'Updated their profile background';
      case 'username_changed':
        return isEs ? 'Cambió su nombre de usuario a' : 'Changed their username to';
      case 'lastfm_connected':
        return isEs ? 'Conectó su cuenta de Last.fm' : 'Connected their Last.fm account';
      default:
        return isEs ? 'Registró actividad en' : 'Logged activity on';
    }
  };

  const formatRelativeTime = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      const now = new Date();
      const diffMs = now.getTime() - d.getTime();
      const diffHours = Math.floor(diffMs / 3600000);
      if (diffHours < 1) {
        const mins = Math.max(1, Math.floor(diffMs / 60000));
        return `${mins}m`;
      }
      if (diffHours < 24) return `${diffHours}h`;
      const days = Math.floor(diffHours / 24);
      if (days < 7) return `${days}d`;
      return d.toLocaleDateString(isEs ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric' });
    } catch {
      return '';
    }
  };

  // Helpers for Categories and Episode Formatting
  const getCategoryMeta = (rawType?: string | null) => {
    const t = (rawType || 'series').toLowerCase();
    switch (t) {
      case 'movie':
        return {
          label: isEs ? 'Película' : 'Movie',
          icon: <Film size={13} />,
          className: 'tag-badge tag-movie',
          themeColor: 'var(--color-movie)'
        };
      case 'series':
      case 'episode':
      case 'season':
        return {
          label: isEs ? 'Serie' : 'Series',
          icon: <Tv size={13} />,
          className: 'tag-badge tag-series',
          themeColor: 'var(--color-series)'
        };
      case 'anime':
        return {
          label: isEs ? 'Anime' : 'Anime',
          icon: <AnimeVeinIcon size={13} />,
          className: 'tag-badge tag-anime',
          themeColor: 'var(--color-anime)'
        };
      case 'book':
        return {
          label: isEs ? 'Libro' : 'Book',
          icon: <Book size={13} />,
          className: 'tag-badge tag-book',
          themeColor: 'var(--color-book)'
        };
      case 'comic':
        return {
          label: isEs ? 'Cómic' : 'Comic',
          icon: <Book size={13} />,
          className: 'tag-badge tag-comic',
          themeColor: 'var(--color-comic)'
        };
      case 'manga':
        return {
          label: isEs ? 'Manga' : 'Manga',
          icon: <Book size={13} />,
          className: 'tag-badge tag-manga',
          themeColor: 'var(--color-manga)'
        };
      case 'game':
        return {
          label: isEs ? 'Videojuego' : 'Game',
          icon: <Gamepad2 size={13} />,
          className: 'tag-badge tag-game',
          themeColor: 'var(--color-game)'
        };
      case 'guide':
        return {
          label: isEs ? 'Guía' : 'Guide',
          icon: <Compass size={13} />,
          className: 'tag-badge tag-guide',
          themeColor: 'var(--color-guide)'
        };
      case 'music':
      case 'artist':
        return {
          label: isEs ? 'Música' : 'Music',
          icon: <Mic size={13} />,
          className: 'tag-badge tag-music',
          themeColor: 'var(--color-music, #1DB954)'
        };
      case 'user':
        return {
          label: isEs ? 'Usuario' : 'User',
          icon: <User size={13} />,
          className: 'tag-badge tag-user',
          themeColor: 'var(--color-user, #F472B6)'
        };
      default:
        return {
          label: isEs ? 'Obra' : 'Media',
          icon: <Tv size={13} />,
          className: 'tag-badge tag-series',
          themeColor: 'var(--color-series)'
        };
    }
  };

  // Parse metadata if present
  const meta = React.useMemo(() => {
    if (!activity.metadata_json) return {} as Record<string, any>;
    try {
      return typeof activity.metadata_json === 'string' ? JSON.parse(activity.metadata_json) : activity.metadata_json;
    } catch {
      return {} as Record<string, any>;
    }
  }, [activity.metadata_json]);

  // Parse episode title into structured parts
  const parseEpisodeInfo = (title?: string | null) => {
    const rawText = (title || '').trim();
    const curType = (activity.item_type || meta.item_type || '').toLowerCase();
    const isExplicitComic = ['comic', 'manga'].includes(curType) || (activity.external_id && String(activity.external_id).startsWith('cv_issue_'));
    if (isExplicitComic) return null;

    const isEp = curType === 'series' ||
      curType === 'anime' ||
      curType === 'episode' ||
      (activity.external_id && String(activity.external_id).startsWith('tvm-ep-')) ||
      meta.is_single_episode;

    if (!rawText && !isEp) return null;

    const match = rawText.match(/^(?:(.*?)\s*-\s*)?[sS](\d+)[eE](\d+)(?:\s*-\s*(.*))?$/);
    if (match) {
      const seriesName = (match[1] || meta.show_name || meta.series_title || '').trim();
      const seasonNum = parseInt(match[2], 10);
      const episodeNum = parseInt(match[3], 10);
      const sPadded = seasonNum < 10 ? `0${seasonNum}` : `${seasonNum}`;
      const ePadded = episodeNum < 10 ? `0${episodeNum}` : `${episodeNum}`;
      const epCode = isEs ? `T${sPadded} | E${ePadded}` : `S${sPadded} | E${ePadded}`;
      const episodeName = (match[4] || '').trim();
      return { seriesName, epCode, episodeName, isSpecial: false };
    }

    // Season events are handled separately (never as an episode)
    if (String(activity.external_id || '').startsWith('tvm-season-') || /\s*-\s*(?:Temporada|Season)\s+\d+\s*$/i.test(rawText)) {
      return null;
    }

    // Special episode format in title: "Series - Especial / Special - Name"
    const specialMatch = rawText.match(/^(.*?)\s*-\s*(?:Especial|Special)\s*-\s*(.*)$/i);
    if (specialMatch) {
      const seriesName = (specialMatch[1] || meta.show_name || meta.series_title || '').trim();
      const episodeName = (specialMatch[2] || '').trim();
      return { seriesName, epCode: isEs ? 'Especial' : 'Special', episodeName, isSpecial: true };
    }

    // Check metadata for special flag
    if (meta.is_significant_special || meta.is_special || (meta.season_number === 0 && !meta.episode_number)) {
      let seriesName = (meta.show_name || meta.series_title || '').trim();
      let episodeName = '';
      if (!seriesName && rawText.includes(' - ')) {
        seriesName = rawText.split(' - ')[0].trim();
      }
      if (rawText.includes(' - ')) {
        episodeName = rawText.split(' - ').slice(1).join(' - ').replace(/^(?:Especial|Special)\s*-\s*/i, '').trim();
      } else if (!rawText.startsWith('Episode (')) {
        episodeName = rawText;
      }
      return { seriesName, epCode: isEs ? 'Especial' : 'Special', episodeName, isSpecial: true };
    }

    // Fallback: check metadata for season & episode numbers
    if (meta.season_number && meta.episode_number) {
      const seasonNum = parseInt(String(meta.season_number), 10);
      const episodeNum = parseInt(String(meta.episode_number), 10);
      const sPadded = seasonNum < 10 ? `0${seasonNum}` : `${seasonNum}`;
      const ePadded = episodeNum < 10 ? `0${episodeNum}` : `${episodeNum}`;
      const epCode = isEs ? `T${sPadded} | E${ePadded}` : `S${sPadded} | E${ePadded}`;
      let seriesName = (meta.show_name || meta.series_title || '').trim();
      let episodeName = '';

      if (!seriesName && rawText.includes(' - ')) {
        seriesName = rawText.split(' - ')[0].trim();
      }
      if (rawText.includes(' - ')) {
        episodeName = rawText.split(' - ').slice(1).join(' - ').trim();
      } else if (!rawText.startsWith('Episode (')) {
        episodeName = rawText;
      }

      return { seriesName, epCode, episodeName, isSpecial: false };
    }

    // Fallback for "Series - Episode Name" when it's an episode activity
    if (isEp && rawText.includes(' - ') && !rawText.startsWith('Episode (')) {
      const parts = rawText.split(' - ');
      const seriesName = (meta.show_name || meta.series_title || parts[0]).trim();
      const episodeName = parts.slice(1).join(' - ').trim();
      return { seriesName, epCode: '', episodeName, isSpecial: false };
    }

    // Fallback for "Episode (tvm-ep-XXXX)"
    if (isEp && (rawText.startsWith('Episode (') || !rawText) && (meta.show_name || meta.series_title)) {
      return {
        seriesName: (meta.show_name || meta.series_title).trim(),
        epCode: '',
        episodeName: isEs ? 'un episodio' : 'an episode'
      };
    }

    return null;
  };

  // Parse comic issue into structured parts
  const parseComicIssueInfo = (title?: string | null) => {
    const rawText = (title || '').trim();
    const isComic = (activity.item_type || meta.item_type) === 'comic' ||
      (activity.item_type || meta.item_type) === 'manga' ||
      (activity.external_id && String(activity.external_id).startsWith('cv_issue_'));

    if (!rawText && !isComic) return null;

    const match = rawText.match(/^(.*?)\s*#(\d+(?:\.\d+)?)(?:\s*-\s*(.*))?$/);
    if (match) {
      const seriesName = (match[1] || meta.series_title || meta.volume_title || '').trim();
      const issueNum = match[2].trim();
      const issueTitle = match[3]?.trim();
      return { seriesName, issueCode: `#${issueNum}`, issueTitle };
    }

    if (meta.issue_number) {
      const issueCode = `#${meta.issue_number}`;
      const seriesName = (meta.series_title || meta.volume_title || '').trim();
      let issueTitle = '';
      if (!rawText.startsWith('Comic (')) {
        issueTitle = rawText;
      }
      return { seriesName, issueCode, issueTitle };
    }

    if (isComic && (rawText.startsWith('Comic (') || !rawText) && (meta.series_title || meta.volume_title)) {
      return {
        seriesName: (meta.series_title || meta.volume_title).trim(),
        issueCode: '',
        issueTitle: isEs ? 'un número' : 'an issue'
      };
    }

    return null;
  };

  const parsedEpisode = parseEpisodeInfo(activity.item_title);
  const parsedComicIssue = !parsedEpisode && !meta.is_range ? parseComicIssueInfo(activity.item_title) : null;
  const resolvedCategoryType = (() => {
    const raw = (meta.series_item_type || activity.item_type || meta.item_type || '').toLowerCase();
    if (
      raw === 'anime' ||
      (meta.series_external_id && String(meta.series_external_id).startsWith('anime_')) ||
      (activity.external_id && String(activity.external_id).startsWith('anime_'))
    ) {
      return 'anime';
    }
    return raw;
  })();
  const categoryMeta = getCategoryMeta(resolvedCategoryType);

  // Check if details is a clean review comment (not just "completed" or star number)
  const isReviewComment = activity.activity_type === 'item_reviewed' && activity.details && activity.details.trim().length > 0;
  const isRating = activity.activity_type === 'item_rated' || activity.activity_type === 'guide_rated';
  const numericRating = (isRating && activity.details && !isNaN(Number(activity.details)))
    ? Number(activity.details)
    : (meta?.rating !== undefined && meta?.rating !== null && !isNaN(Number(meta.rating)) ? Number(meta.rating) : null);

  // Reviews do not have comments in Social
  const isReviewActivity = activity.activity_type === 'item_reviewed' || activity.activity_type === 'item_rated';
  const canHaveComments = !isReviewActivity;

  const isReviewSpoiler = Boolean(meta?.is_spoiler);
  const [isSpoilerRevealed, setIsSpoilerRevealed] = useState(false);
  const [isCoverRevealed, setIsCoverRevealed] = useState(false);

  // Anti-spoiler cover blur for series / anime episodes (NEVER for comics or manga)
  const isComicOrManga = Boolean(
    ['comic', 'manga'].includes((activity.item_type || meta.item_type || '').toLowerCase()) ||
    (activity.external_id && String(activity.external_id).startsWith('cv_')) ||
    parsedComicIssue
  );

  const isEpisodeActivity = Boolean(
    !isComicOrManga && !meta.is_range && (
      parsedEpisode ||
      (activity.item_type || meta.item_type) === 'episode' ||
      (activity.external_id && String(activity.external_id).startsWith('tvm-ep-')) ||
      meta.is_single_episode ||
      (meta.season_number && meta.episode_number)
    )
  );

  const isComicIssueActivity = Boolean(
    (activity.item_type || meta.item_type) === 'comic' && (
      String(activity.external_id || '').startsWith('cv_issue_') ||
      String(activity.external_id || '').startsWith('metron_issue_') ||
      meta.issue_number != null ||
      meta.is_range
    )
  );

  const shouldBlurCardCover = Boolean(
    (user?.is_pro || user?.is_admin || user?.is_vip) &&
    (
      (user?.blur_unwatched_episodes && isEpisodeActivity) ||
      (user?.blur_unread_comics && isComicIssueActivity)
    ) &&
    !isCoverRevealed &&
    !(isOwnActivity && (
      activity.activity_type === 'item_completed' ||
      meta.status === 'completed' ||
      meta.status === 'watched' ||
      meta.status === 'read'
    ))
  );

  const [isCardHovered, setIsCardHovered] = useState(false);
  const [isAuthorHovered, setIsAuthorHovered] = useState(false);
  const isContentHovered = isCardHovered && !isAuthorHovered;
  const [isFooterHovered, setIsFooterHovered] = useState(false);
  const [isLikeHovered, setIsLikeHovered] = useState(false);

  const isClickable = Boolean(
    (isGuideActivity && resolvedGuideId) ||
    (onOpenItem && (activity.external_id || activity.list_id || activity.item_title))
  );

  // Helper to split a title so the last word is bundled with the category icon badge
  const renderTitleWithBadge = (titleText: string) => {
    const trimmed = (titleText || '').trim();
    const lastSpaceIdx = trimmed.lastIndexOf(' ');

    const leadText = lastSpaceIdx !== -1 ? trimmed.slice(0, lastSpaceIdx + 1) : '';
    const lastWord = lastSpaceIdx !== -1 ? trimmed.slice(lastSpaceIdx + 1) : trimmed;

    const isLightTheme = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light';
    const guideAccentHex = isGuideActivity && activity.guide_accent_color
      ? getProfileTheme(activity.guide_accent_color, isLightTheme).accent
      : null;
    const followedUserAccentHex = isUserFollowActivity
      ? getProfileTheme(activity.target_user_color || null, isLightTheme).accent
      : null;

    const titleColor = isContentHovered
      ? (followedUserAccentHex || guideAccentHex || categoryMeta?.themeColor || 'var(--accent-primary)')
      : 'var(--text-primary)';

    return (
      <>
        {leadText && (
          <span
            style={{
              fontWeight: 700,
              color: titleColor,
              transition: 'color 0.2s ease'
            }}
          >
            {leadText}
          </span>
        )}
        <span style={{ whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center' }}>
          <span
            style={{
              fontWeight: 700,
              color: titleColor,
              transition: 'color 0.2s ease'
            }}
          >
            {lastWord}
          </span>

          {categoryMeta && (
            <span
              title={categoryMeta.label}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: categoryMeta.themeColor || 'var(--accent-primary)',
                marginLeft: '0.35rem',
                verticalAlign: 'middle',
                filter: isContentHovered ? 'drop-shadow(0 0 6px rgba(255,255,255,0.25))' : 'none',
                transition: 'filter 0.2s ease'
              }}
            >
              {categoryMeta.icon}
            </span>
          )}
        </span>
      </>
    );
  };

  const renderCardBodyContent = (closeButton?: React.ReactNode) => (
    <>
      {/* 1. Header row: User avatar + Username + Timestamp + Menu */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
        <div
          onClick={(e) => {
            e.stopPropagation();
            executeDelayedCardAction(() => {
              navigate(`/user/${encodeURIComponent(activity.username)}`);
            });
          }}
          onMouseEnter={() => setIsAuthorHovered(true)}
          onMouseLeave={() => setIsAuthorHovered(false)}
          onMouseDown={() => setIsAuthorHovered(true)}
          onMouseUp={() => setIsAuthorHovered(false)}
          onTouchStart={() => setIsAuthorHovered(true)}
          onTouchEnd={() => setTimeout(() => setIsAuthorHovered(false), 200)}
          style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', cursor: 'pointer', minWidth: 0, flex: 1 }}
        >
            {activity.user_photo_url ? (
              <div style={{ width: '36px', height: '36px', borderRadius: '50%', overflow: 'hidden', flexShrink: 0 }}>
                <img
                  src={activity.user_photo_url}
                  alt={activity.username}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', ...getAvatarImageStyle(activity.user_photo_position) }}
                />
              </div>
            ) : (
              <div
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary, #6366f1))',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '0.92rem',
                  fontWeight: 700,
                  flexShrink: 0
                }}
              >
                {(activity.username || 'U')[0].toUpperCase()}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <AuthorUsername
                username={activity.username}
                style={{
                  fontSize: '0.92rem',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  color: isAuthorHovered
                    ? getProfileTheme(activity.user_color || null, document.documentElement.getAttribute('data-theme') === 'light').accent
                    : undefined,
                  transition: 'color 0.2s ease'
                }}
              />
              <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>
                {formatRelativeTime(activity.created_at)}
              </span>
            </div>
          </div>

          {/* Top-right actions: Trash button (for owner), Report button (review/guide), + optional closeButton */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
            {/* Direct report button for review (with text) or guide events */}
            {!isOwnActivity && user && (() => {
              const isReportableReview = Boolean(isReviewComment);
              const isReportableGuide = Boolean(activity.list_id && (activity.activity_type.startsWith('guide_') || activity.activity_type.startsWith('list_')));
              if (!isReportableReview && !isReportableGuide) return null;
              return (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowReportModal(true);
                  }}
                  title={isReportableReview
                    ? (isEs ? 'Reportar reseña' : 'Report review')
                    : (isEs ? 'Reportar guía' : 'Report guide')}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    padding: '0.25rem',
                    borderRadius: '6px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'color 0.15s ease, background 0.15s ease'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.color = '#ef4444';
                    e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.color = 'var(--text-muted)';
                    e.currentTarget.style.background = 'transparent';
                  }}
                >
                  <Flag size={15} />
                </button>
              );
            })()}

            {/* Direct trash button for owner */}
            {isOwnActivity && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.shiftKey) {
                    handleDeleteActivity();
                  } else {
                    openDeleteConfirm();
                  }
                }}
                title={isEs ? 'Eliminar publicación (Shift+clic para eliminar directo)' : 'Delete post (Shift+click to delete immediately)'}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: '0.25rem',
                  borderRadius: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'color 0.15s ease, background 0.15s ease'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.color = '#ef4444';
                  e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.color = 'var(--text-muted)';
                  e.currentTarget.style.background = 'transparent';
                }}
              >
                <Trash2 size={16} />
              </button>
            )}

            {closeButton}
          </div>
        </div>

        {/* 2. Prominent Poster Cover Art */}
        {activity.image_url && (() => {
          const isMusicArtist = (activity.item_type || meta.item_type) === 'music' || activity.external_id?.startsWith('artist:');
          if (isMusicArtist) {
            return (
              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  justifyContent: 'center',
                  padding: '1rem 0'
                }}
              >
                <div
                  style={{
                    width: '140px',
                    height: '140px',
                    borderRadius: '50%',
                    overflow: 'hidden',
                    background: 'var(--bg-tertiary, rgba(0,0,0,0.2))',
                    position: 'relative',
                    boxShadow: '0 6px 18px rgba(0,0,0,0.3)',
                    border: '2px solid rgba(29, 185, 84, 0.4)'
                  }}
                >
                  <img
                    src={activity.image_url}
                    alt={activity.item_title || 'Artist'}
                    referrerPolicy="no-referrer"
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      transform: isContentHovered ? 'scale(1.06)' : 'scale(1)',
                      transition: 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)'
                    }}
                  />
                </div>
              </div>
            );
          }

          return (
            <div
              style={{
                width: '100%',
                height: '240px',
                borderRadius: '12px',
                overflow: 'hidden',
                background: 'var(--bg-tertiary, rgba(0,0,0,0.2))',
                position: 'relative',
                boxShadow: '0 6px 18px rgba(0,0,0,0.3)',
                border: '1px solid rgba(255,255,255,0.08)'
              }}
            >
              <img
                src={normalizeTraktPoster(activity.image_url) || activity.image_url}
                alt={activity.item_title || 'Cover'}
                referrerPolicy="no-referrer"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  cursor: shouldBlurCardCover ? 'pointer' : undefined,
                  filter: shouldBlurCardCover ? 'blur(16px)' : 'none',
                  transform: shouldBlurCardCover
                    ? (isContentHovered ? 'scale(1.12)' : 'scale(1.08)')
                    : (isContentHovered ? 'scale(1.04)' : 'scale(1)'),
                  transition: 'filter 0.3s ease, transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)'
                }}
              />
              {shouldBlurCardCover && (
                <div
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
                    gap: '0.5rem',
                    padding: '1rem',
                    textAlign: 'center',
                    cursor: 'pointer',
                    background: 'rgba(0, 0, 0, 0.45)',
                    backdropFilter: 'blur(3px)',
                    WebkitBackdropFilter: 'blur(3px)',
                    color: '#fff',
                    zIndex: 2,
                    userSelect: 'none'
                  }}
                  title={isEs ? 'Haz clic para revelar la portada' : 'Click to reveal cover'}
                >
                  <div style={{
                    background: 'rgba(0, 0, 0, 0.65)',
                    borderRadius: '50%',
                    width: '42px',
                    height: '42px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                    border: '1px solid rgba(255,255,255,0.2)'
                  }}>
                    <Eye size={20} />
                  </div>
                  <span style={{
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    textShadow: '0 2px 4px rgba(0,0,0,0.9)',
                    lineHeight: 1.2
                  }}>
                    {isEs ? 'Revelar portada' : 'Reveal cover'}
                  </span>
                </div>
              )}
            </div>
          );
        })()}

        {/* 3. Action Sentence with badge */}
        <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {(meta.is_season && meta.season_number) || /^tvm-season-.+-\d+$/i.test(String(activity.external_id || '')) || /\s*-\s*(?:Temporada|Season)\s+\d+\s*$/i.test(String(activity.item_title || '')) ? (
            (() => {
              const seasonExtMatch = String(activity.external_id || '').match(/^tvm-season-.+-(\d+)$/i);
              const seasonTitleMatch = String(activity.item_title || '').match(/^(.+?)\s*-\s*(?:Temporada|Season)\s+(\d+)\s*$/i);
              const seasonNum = (meta.is_season && meta.season_number)
                ? meta.season_number
                : (seasonExtMatch ? seasonExtMatch[1] : (seasonTitleMatch ? seasonTitleMatch[2] : ''));
              const workName = meta.work_title || meta.series_title || (seasonTitleMatch ? seasonTitleMatch[1].trim() : activity.item_title?.split(' - Temporada')[0]) || activity.item_title;
              const workType = (activity.item_type || meta.item_type || '').toLowerCase();
              const isFinished = Boolean(meta.finished_work);
              const finishingSuffix = isFinished
                ? (workType === 'anime'
                    ? (isEs ? ' y terminó el anime.' : ' and finished the anime.')
                    : (isEs ? ' y terminó la serie.' : ' and finished the series.'))
                : '.';
              return (
                <>
                  <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Vio la' : 'Watched'}</span>{' '}
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)', marginRight: '0.35rem' }}>
                    {isEs ? `Temporada ${seasonNum}` : `Season ${seasonNum}`}
                  </span>{' '}
                  <span style={{ marginRight: '0.35rem' }}>{isEs ? 'de' : 'of'}</span>{' '}
                  {renderTitleWithBadge(workName)}
                  <span>{finishingSuffix}</span>
                </>
              );
            })()
          ) : meta.is_range ? (
            (() => {
              const isComic = ['comic', 'manga', 'book'].includes((activity.item_type || meta.item_type || '').toLowerCase());
              const workName = meta.work_title || activity.item_title?.split(' (')[0] || activity.item_title;
              const alsoAdded = !!meta.also_added;
              const verb = alsoAdded
                ? (isComic ? (isEs ? 'Agregó y leyó del' : 'Added and read from') : (isEs ? 'Agregó y vio del' : 'Added and watched from'))
                : (isComic ? (isEs ? 'Leyó del' : 'Read from') : (isEs ? 'Vio del' : 'Watched from'));

              const isFinished = meta.finished_work !== undefined
                ? Boolean(meta.finished_work)
                : (meta.status === 'read' || meta.status === 'completed');
              const workType = (activity.item_type || meta.item_type || '').toLowerCase();
              let finishingSuffix = '.';


              if (isFinished) {
                if (workType === 'series') {
                  finishingSuffix = isEs ? ', terminando la serie.' : ', finishing the series.';
                } else if (workType === 'anime') {
                  finishingSuffix = isEs ? ', terminando el anime.' : ', finishing the anime.';
                } else if (workType === 'comic') {
                  finishingSuffix = isEs ? ', terminando el cómic.' : ', finishing the comic.';
                } else if (workType === 'manga') {
                  finishingSuffix = isEs ? ', terminando el manga.' : ', finishing the manga.';
                } else if (workType === 'book') {
                  finishingSuffix = isEs ? ', terminando el libro.' : ', finishing the book.';
                } else {
                  finishingSuffix = isEs ? ', terminando la obra.' : ', finishing the work.';
                }
              }


              const formatUnitLabel = (u?: string, isStart?: boolean) => {
                if (!u) return '';
                if (workType === 'manga' || workType === 'book') {
                  const numMatch = String(u).match(/(\d+(?:\.\d+)?)/);
                  if (numMatch) {
                    return isStart
                      ? (isEs ? `capítulo ${numMatch[1]}` : `chapter ${numMatch[1]}`)
                      : numMatch[1];
                  }
                }
                return isEs ? u : u.replace(/^T(\d+)\s*\|\s*E(\d+)$/i, 'S$1 | E$2');
              };

              return (
                <>
                  <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)', marginRight: '0.35rem' }}>
                    {formatUnitLabel(meta.start_unit, true)}
                  </span>
                  <span style={{ marginRight: '0.35rem' }}>{isEs ? 'al' : 'to'}</span>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)', marginRight: '0.35rem' }}>
                    {formatUnitLabel(meta.end_unit, false)}
                  </span>
                  <span style={{ marginRight: '0.35rem' }}>{isEs ? 'de' : 'of'}</span>
                  {renderTitleWithBadge(workName)}
                  <span>{finishingSuffix}</span>
                </>
              );
            })()

          ) : (['manga', 'book'].includes((activity.item_type || meta.item_type || '').toLowerCase()) && (meta.chapter_number != null || /\s*-\s*Cap\.\s*\d+(?:\.\d+)?/i.test(activity.item_title || ''))) ? (
            (() => {
              const workType = (activity.item_type || meta.item_type || '').toLowerCase();
              const mCh = String(activity.item_title || '').match(/^(.+?)\s*-\s*Cap\.\s*(\d+(?:\.\d+)?)/i);
              const chNum = meta.chapter_number != null ? String(meta.chapter_number) : (mCh ? mCh[2] : '');
              const workName = meta.work_title || (mCh ? mCh[1].trim() : activity.item_title);
              const isFinished = Boolean(meta.finished_work);
              const finishingSuffix = isFinished
                ? (workType === 'book'
                    ? (isEs ? ' y terminó el libro.' : ' and finished the book.')
                    : (isEs ? ' y terminó el manga.' : ' and finished the manga.'))
                : '';
              return (
                <>
                  <span style={{ marginRight: '0.35rem' }}>
                    {isEs ? 'Leyó el' : 'Read'}
                  </span>{' '}
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)', marginRight: '0.35rem' }}>
                    {isEs ? `capítulo ${chNum}` : `chapter ${chNum}`}
                  </span>{' '}
                  <span style={{ marginRight: '0.35rem' }}>{isEs ? 'de' : 'of'}</span>{' '}
                  {renderTitleWithBadge(workName)}
                  {finishingSuffix && (
                    <span style={{ marginLeft: '0.2rem' }}>{finishingSuffix}</span>
                  )}
                </>
              );
            })()

          ) : parsedEpisode ? (
            (() => {
              const verb = activity.activity_type === 'item_rated'
                ? (isEs ? 'Calificó el' : 'Rated')
                : activity.activity_type === 'item_reviewed'
                ? (isEs ? 'Reseñó el' : 'Reviewed')
                : (isEs ? 'Vio el' : 'Watched');

              const isFinished = Boolean(meta.finished_work);
              const workType = (activity.item_type || meta.item_type || '').toLowerCase();
              let finishingSuffix = '';
              if (isFinished) {
                if (workType === 'anime' || (parsedEpisode.seriesName && parsedEpisode.seriesName.toLowerCase().includes('anime'))) {
                  finishingSuffix = isEs ? ' y terminó el anime.' : ' and finished the anime.';
                } else {
                  finishingSuffix = isEs ? ' y terminó la serie.' : ' and finished the series.';
                }
              }

              return (
                <>
                  <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)', marginRight: '0.35rem' }}>
                    {parsedEpisode.isSpecial ? (isEs ? 'Especial' : 'Special') : parsedEpisode.epCode}
                  </span>
                  {parsedEpisode.episodeName && (
                    <span style={{ color: 'var(--text-secondary)', marginRight: '0.35rem' }}>
                      ({parsedEpisode.episodeName})
                    </span>
                  )}
                  <span style={{ marginRight: '0.35rem' }}>{isEs ? 'de' : 'of'}</span>
                  {renderTitleWithBadge(parsedEpisode.seriesName)}
                  {finishingSuffix && (
                    <span style={{ marginLeft: '0.2rem' }}>{finishingSuffix}</span>
                  )}
                </>
              );
            })()
          ) : parsedComicIssue ? (
            (() => {
              const verb = activity.activity_type === 'item_rated'
                ? (isEs ? 'Calificó el' : 'Rated')
                : activity.activity_type === 'item_reviewed'
                ? (isEs ? 'Reseñó el' : 'Reviewed')
                : (isEs ? 'Leyó el' : 'Read');

              const isFinished = Boolean(meta.finished_work);
              const workType = (activity.item_type || meta.item_type || '').toLowerCase();
              let finishingSuffix = '';
              if (isFinished) {
                if (workType === 'manga' || workType === 'book') {
                  finishingSuffix = isEs ? ' y terminó el manga.' : ' and finished the manga.';
                } else {
                  finishingSuffix = isEs ? ' y terminó el cómic.' : ' and finished the comic.';
                }
              }

              const issueTitleClean = (parsedComicIssue.issueTitle || '').trim();
              const seriesNameLower = (parsedComicIssue.seriesName || '').trim().toLowerCase();
              const isRedundantIssueTitle = !issueTitleClean || (
                parsedComicIssue.issueCode && (
                  (seriesNameLower && issueTitleClean.toLowerCase().includes(seriesNameLower)) ||
                  issueTitleClean.includes('#')
                )
              );

              return (
                <>
                  <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                  {parsedComicIssue.issueCode && (
                    <span style={{ fontWeight: 600, color: 'var(--text-primary)', marginRight: '0.35rem' }}>
                      {parsedComicIssue.issueCode}
                    </span>
                  )}
                  {!isRedundantIssueTitle && (
                    <span style={{ color: 'var(--text-secondary)', marginRight: '0.35rem' }}>
                      {parsedComicIssue.issueCode ? `(${issueTitleClean})` : issueTitleClean}
                    </span>
                  )}
                  {parsedComicIssue.seriesName && (
                    <>
                      <span style={{ marginRight: '0.35rem' }}>{isEs ? 'de' : 'of'}</span>
                      {renderTitleWithBadge(parsedComicIssue.seriesName)}
                    </>
                  )}
                  {finishingSuffix && (
                    <span style={{ marginLeft: '0.2rem' }}>{finishingSuffix}</span>
                  )}
                </>
              );
            })()
          ) : (
            (() => {
              const rawType = (activity.item_type || meta.item_type || '').toLowerCase();
              const isComicOrBook = ['comic', 'manga', 'book'].includes(rawType);
              const isWatchable = ['series', 'anime', 'movie', 'episode', 'season'].includes(rawType);
              const isGame = rawType === 'game';
              const titleNode = activity.item_title ? renderTitleWithBadge(activity.item_title) : null;

              if (activity.activity_type === 'shelf_add' || activity.activity_type === 'item_added_to_library') {
                return (
                  <>
                    <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Agregó' : 'Added'}</span>
                    {titleNode}
                    <span style={{ marginLeft: '0.35rem' }}>{isEs ? 'a su estantería.' : 'to shelf.'}</span>
                  </>
                );
              }

              if (activity.activity_type === 'shelf_favorite' || activity.activity_type === 'item_favorited') {
                return (
                  <>
                    <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Agregó' : 'Added'}</span>
                    {titleNode}
                    <span style={{ marginLeft: '0.35rem' }}>{isEs ? 'a sus favoritos.' : 'to favorites.'}</span>
                  </>
                );
              }

              if (activity.activity_type === 'item_status_changed' || activity.activity_type === 'item_completed') {
                const status = (meta.status || activity.details || '').toLowerCase();
                const isCompleted = activity.activity_type === 'item_completed' || status === 'completed' || status === 'read';
                const alsoAdded = Boolean(meta.also_added);

                if (isCompleted) {
                  if (rawType === 'movie') {
                    const verb = alsoAdded ? (isEs ? 'Agregó y vio' : 'Added and watched') : (isEs ? 'Vio' : 'Watched');
                    return (
                      <>
                        <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                        {titleNode}
                      </>
                    );
                  }
                  if (['series', 'anime'].includes(rawType)) {
                    const verb = alsoAdded ? (isEs ? 'Agregó y terminó de ver' : 'Added and finished watching') : (isEs ? 'Terminó de ver' : 'Finished watching');
                    return (
                      <>
                        <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                        {titleNode}
                      </>
                    );
                  }
                  if (isComicOrBook) {
                    const verb = alsoAdded ? (isEs ? 'Agregó y terminó de leer' : 'Added and finished reading') : (isEs ? 'Terminó de leer' : 'Finished reading');
                    return (
                      <>
                        <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                        {titleNode}
                      </>
                    );
                  }
                  if (isGame) {
                    if (meta.is_hundred_percent) {
                      const verb = alsoAdded ? (isEs ? 'Agregó y completó' : 'Added and completed') : (isEs ? 'Completó' : 'Completed');
                      return (
                        <>
                          <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                          {titleNode}
                          <span style={{ marginLeft: '0.35rem' }}>{isEs ? 'al 100%.' : '100%.'}</span>
                        </>
                      );
                    }
                    const verb = alsoAdded ? (isEs ? 'Agregó y terminó el juego' : 'Added and finished the game') : (isEs ? 'Terminó el juego' : 'Finished the game');
                    return (
                      <>
                        <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                        {titleNode}
                      </>
                    );
                  }
                  const verb = alsoAdded ? (isEs ? 'Agregó y terminó' : 'Added and finished') : (isEs ? 'Terminó' : 'Finished');
                  return (
                    <>
                      <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                      {titleNode}
                    </>
                  );
                }

                // In progress / consumption statuses
                if (status === 'watching' || (isWatchable && status === 'in_progress')) {
                  const verb = alsoAdded ? (isEs ? 'Agregó y comenzó a ver' : 'Added and started watching') : (isEs ? 'Comenzó a ver' : 'Started watching');
                  return (
                    <>
                      <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                      {titleNode}
                    </>
                  );
                }
                if (status === 'reading' || (isComicOrBook && status === 'in_progress')) {
                  const verb = alsoAdded ? (isEs ? 'Agregó y comenzó a leer' : 'Added and started reading') : (isEs ? 'Comenzó a leer' : 'Started reading');
                  return (
                    <>
                      <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                      {titleNode}
                    </>
                  );
                }
                if (status === 'playing' || (isGame && status === 'in_progress')) {
                  const verb = alsoAdded ? (isEs ? 'Agregó y comenzó a jugar a' : 'Added and started playing') : (isEs ? 'Comenzó a jugar a' : 'Started playing');
                  return (
                    <>
                      <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                      {titleNode}
                    </>
                  );
                }
                if (status === 'endless' && isGame) {
                  const verb = alsoAdded ? (isEs ? 'Agregó y marcó' : 'Added and marked') : (isEs ? 'Marcó' : 'Marked');
                  return (
                    <>
                      <span style={{ marginRight: '0.35rem' }}>{verb}</span>
                      {titleNode}
                      <span style={{ marginLeft: '0.35rem' }}>{isEs ? 'como Infinito.' : 'as Endless.'}</span>
                    </>
                  );
                }
                if (status === 'plan_to_watch' || status === 'plan_to_read' || status === 'plan_to_play') {
                  const label = isWatchable ? (isEs ? 'Por ver' : 'Plan to watch') : isComicOrBook ? (isEs ? 'Por leer' : 'Plan to read') : (isEs ? 'Por jugar' : 'Plan to play');
                  return (
                    <>
                      <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Marcó' : 'Marked'}</span>
                      {titleNode}
                      <span style={{ marginLeft: '0.35rem' }}>{isEs ? `como ${label}.` : `as ${label}.`}</span>
                    </>
                  );
                }
                if (status === 'on_hold') {
                  return (
                    <>
                      <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Marcó' : 'Marked'}</span>
                      {titleNode}
                      <span style={{ marginLeft: '0.35rem' }}>{isEs ? 'como En pausa.' : 'as On Hold.'}</span>
                    </>
                  );
                }

                // Fallback for general status change
                return (
                  <>
                    <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Actualizó el estado de' : 'Updated status of'}</span>
                    {titleNode}
                  </>
                );
              }

              // Ratings and Reviews
              if (activity.activity_type === 'item_rated') {
                return (
                  <>
                    <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Calificó' : 'Rated'}</span>
                    {titleNode}
                  </>
                );
              }

              if (activity.activity_type === 'item_reviewed') {
                return (
                  <>
                    <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Escribió una reseña de' : 'Reviewed'}</span>
                    {titleNode}
                    {isReviewSpoiler && (
                      <span style={{
                        marginLeft: '0.45rem',
                        fontSize: '0.7rem',
                        padding: '1px 5px',
                        borderRadius: '4px',
                        background: 'rgba(239, 68, 68, 0.15)',
                        color: '#ef4444',
                        border: '1px solid rgba(239, 68, 68, 0.3)',
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        verticalAlign: 'middle'
                      }}>
                        <EyeOff size={10} />
                        Spoiler
                      </span>
                    )}
                  </>
                );
              }

              if (activity.activity_type === 'guide_created' || activity.activity_type === 'guide_published') {
                return (
                  <>
                    <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Creó la guía' : 'Created the guide'}</span>
                    {titleNode}
                  </>
                );
              }

              if (activity.activity_type === 'guide_followed') {
                return (
                  <>
                    <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Comenzó a seguir la guía' : 'Started following the guide'}</span>
                    {titleNode}
                  </>
                );
              }

              if (activity.activity_type === 'guide_rated') {
                return (
                  <>
                    <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Calificó la guía' : 'Rated the guide'}</span>
                    {titleNode}
                  </>
                );
              }

              if (activity.activity_type === 'guide_commented') {
                return (
                  <>
                    <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Comentó en la guía' : 'Commented on the guide'}</span>
                    {titleNode}
                  </>
                );
              }

              if (activity.activity_type === 'user_followed') {
                return (
                  <>
                    <span style={{ marginRight: '0.35rem' }}>{isEs ? 'Comenzó a seguir a' : 'Started following'}</span>
                    {titleNode}
                  </>
                );
              }

              return (
                <>
                  <span style={{ marginRight: '0.35rem' }}>{getActionPhrase()}</span>
                  {titleNode}
                </>
              );
            })()
          )}
        </div>

        {/* 4. Review speech bubble if user reviewed */}
        {isReviewComment && (() => {
          const isSpoilerProtected = isReviewSpoiler && !isOwnActivity && !isSpoilerRevealed;

          return (
            <div
              style={{
                background: 'rgba(255, 255, 255, 0.04)',
                borderLeft: '3px solid var(--accent-primary)',
                padding: '0.65rem 0.95rem',
                borderRadius: '0 8px 8px 0',
                fontSize: '0.86rem',
                color: 'var(--text-primary)',
                lineHeight: 1.45,
                wordBreak: 'break-word',
                display: '-webkit-box',
                WebkitLineClamp: 3,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden'
              }}
            >
              {isSpoilerProtected ? (
                <span
                  role="button"
                  tabIndex={0}
                  className="spoiler-text-hidden"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsSpoilerRevealed(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsSpoilerRevealed(true);
                    }
                  }}
                  title={isEs ? 'Clic para mostrar el spoiler' : 'Click to reveal spoiler'}
                >
                  {renderFormattedContentWithMentions(activity.details)}
                </span>
              ) : (
                renderFormattedContentWithMentions(activity.details)
              )}
            </div>
          );
        })()}

        {/* 5. Star rating highlight */}
        {numericRating !== null && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <StarRatingDisplay rating={numericRating} size={14} gap="2px" />
            <span style={{ fontSize: '0.8rem', color: '#f59e0b', fontWeight: 700 }}>
              {numericRating} / 5
            </span>
          </div>
        )}
      </>
    );

    if (renderOnlyBody) {
      return renderCardBodyContent(customCloseButton);
    }

    const handleOpenComments = () => {
      if (!canHaveComments) return;
      executeDelayedCardAction(() => {
        navigate(`/post/${activity.id}`, {
          state: {
            backgroundLocation: location,
            activity: {
              ...activity,
              likes_count: likesCount,
              is_liked_by_me: isLiked,
              comments_count: commentsCount
            }
          }
        });
      });
    };

    return (
      <div
        className="glass-card social-feed-card"
        onTouchStart={handleCardTouchStart}
        onTouchMove={handleCardTouchMove}
        onTouchEnd={handleCardTouchEnd}
        onTouchCancel={handleCardTouchCancel}
        style={{
          padding: '1.25rem',
          borderRadius: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.9rem',
          position: 'relative',
          background: 'var(--bg-secondary, rgba(255,255,255,0.03))',
          border: '1px solid var(--border-color)',
          transition: 'border-color 0.2s ease, background 0.2s ease, transform 0.2s ease',
          height: '100%',
          justifyContent: 'space-between',
          overflow: 'hidden'
        }}
      >
        {/* Double-tap animated like burst (mobile) */}
        {showDoubleTapBurst && (
          <div
            className="social-double-tap-burst"
            style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              zIndex: 10,
              background: 'var(--accent-primary)',
              color: '#fff',
              borderRadius: '50%',
              width: '76px',
              height: '76px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 30px color-mix(in srgb, var(--accent-primary) 60%, transparent)',
              backdropFilter: 'blur(8px)'
            }}
          >
            <ThumbsUp size={40} fill="#fff" color="#fff" />
          </div>
        )}

        {/* Clickable Card Body (Header + Poster + Action Description + Review) */}
        <div
          onClick={handleClickCard}
          onMouseEnter={() => setIsCardHovered(true)}
          onMouseLeave={() => setIsCardHovered(false)}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.85rem',
            cursor: isClickable ? 'pointer' : 'default',
            flex: 1
          }}
        >
          {renderCardBodyContent()}
        </div>

        {/* Footer / Action Bar (Like + Comments) */}
      <div
        onClick={canHaveComments ? handleOpenComments : undefined}
        onMouseEnter={() => setIsFooterHovered(true)}
        onMouseLeave={() => setIsFooterHovered(false)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '1.25rem',
          paddingTop: '0.45rem',
          marginTop: '0.2rem',
          borderTop: '1px solid rgba(255,255,255,0.04)',
          cursor: canHaveComments ? 'pointer' : 'default',
          userSelect: 'none'
        }}
      >
        {/* Like Button (ThumbsUp) */}
        {canLike ? (
          <button
            type="button"
            onClick={handleToggleLike}
            style={{
              background: isLiked ? 'color-mix(in srgb, var(--accent-primary) 15%, transparent)' : 'transparent',
              border: isLiked ? '1px solid color-mix(in srgb, var(--accent-primary) 40%, transparent)' : '1px solid transparent',
              color: isLiked ? 'var(--accent-primary)' : 'var(--text-secondary)',
              borderRadius: '20px',
              padding: '0.35rem 0.75rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              cursor: 'pointer',
              fontSize: '0.88rem',
              fontWeight: 600,
              transition: 'all 0.15s ease',
              transform: likeAnimating ? 'scale(1.15)' : 'scale(1)'
            }}
            onMouseEnter={(e) => {
              setIsLikeHovered(true);
              if (!isLiked) {
                e.currentTarget.style.color = 'var(--accent-primary)';
                e.currentTarget.style.background = 'color-mix(in srgb, var(--accent-primary) 8%, transparent)';
              }
            }}
            onMouseLeave={(e) => {
              setIsLikeHovered(false);
              if (!isLiked) {
                e.currentTarget.style.color = 'var(--text-secondary)';
                e.currentTarget.style.background = 'transparent';
              }
            }}
          >
            <ThumbsUp size={17} fill={isLiked ? 'var(--accent-primary)' : 'none'} color={isLiked ? 'var(--accent-primary)' : 'currentColor'} />
            <span>{likesCount}</span>
          </button>
        ) : (
          <div
            title={isOwnPost ? (isEs ? 'No puedes dar like a tu propia publicación' : 'You cannot like your own post') : undefined}
            style={{
              background: isLiked ? 'color-mix(in srgb, var(--accent-primary) 15%, transparent)' : 'transparent',
              border: isLiked ? '1px solid color-mix(in srgb, var(--accent-primary) 40%, transparent)' : '1px solid transparent',
              color: isLiked ? 'var(--accent-primary)' : 'var(--text-secondary)',
              borderRadius: '20px',
              padding: '0.35rem 0.75rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              cursor: canHaveComments ? 'pointer' : 'default',
              fontSize: '0.88rem',
              fontWeight: 600
            }}
          >
            <ThumbsUp size={17} fill={isLiked ? 'var(--accent-primary)' : 'none'} color={isLiked ? 'var(--accent-primary)' : 'currentColor'} />
            <span>{likesCount}</span>
          </div>
        )}

        {/* Comment Indicator / Button (Hidden for Reviews) */}
        {canHaveComments && (
          <div
            style={{
              background: (isFooterHovered && !isLikeHovered) ? 'color-mix(in srgb, var(--accent-primary) 12%, transparent)' : 'transparent',
              border: (isFooterHovered && !isLikeHovered) ? '1px solid color-mix(in srgb, var(--accent-primary) 35%, transparent)' : '1px solid transparent',
              color: (isFooterHovered && !isLikeHovered) ? 'var(--accent-primary)' : 'var(--text-secondary)',
              borderRadius: '20px',
              padding: '0.35rem 0.75rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              fontSize: '0.88rem',
              fontWeight: 600,
              transition: 'all 0.15s ease'
            }}
          >
            <MessageSquare size={18} />
            <span>{commentsCount} {isEs ? (commentsCount === 1 ? 'comentario' : 'comentarios') : (commentsCount === 1 ? 'comment' : 'comments')}</span>
          </div>
        )}
      </div>

      {/* Modal for Details & Comments */}
      {canHaveComments && (
        <ActivityModal
          activity={activity}
          isOpen={showComments}
          onClose={() => setShowComments(false)}
          likesCount={likesCount}
          isLiked={isLiked}
          onToggleLike={handleToggleLike}
          commentsCount={commentsCount}
          onCommentsCountChange={(cnt) => setCommentsCount(cnt)}
          renderCardBody={(closeBtn) => renderCardBodyContent(closeBtn)}
        />
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={showDeleteConfirm}
        title={isEs ? 'Eliminar publicación' : 'Delete post'}
        message={
          isEs
            ? '¿Estás seguro de que deseas eliminar esta publicación del muro? Esta acción la borrará para todos y no se puede deshacer.'
            : 'Are you sure you want to delete this post from the feed? This action will remove it for everyone and cannot be undone.'
        }
        confirmText={isEs ? 'Eliminar' : 'Delete'}
        cancelText={isEs ? 'Cancelar' : 'Cancel'}
        type="danger"
        isLoading={isDeleting}
        onConfirm={handleDeleteActivity}
        onClose={() => closeDeleteConfirm(true)}
      />

      <ReportModal
        isOpen={showReportModal}
        onClose={() => setShowReportModal(false)}
        targetLabel={isReviewComment ? (isEs ? 'reseña' : 'review') : (isEs ? 'guía' : 'guide')}
        includeSpoilerOption={Boolean(isReviewComment)}
        onSubmit={async (reason) => {
          const metaObj = (() => {
            if (!activity.metadata_json) return {} as Record<string, any>;
            try { return typeof activity.metadata_json === 'string' ? JSON.parse(activity.metadata_json) : activity.metadata_json; } catch { return {} as Record<string, any>; }
          })();
          if (isReviewComment) {
            if (metaObj?.review_id) {
              await apiClient.post(`/reviews/${metaObj.review_id}/report`, { reason });
            } else if (activity.external_id) {
              await apiClient.post('/reviews/report-by-item', {
                user_id: activity.user_id,
                external_id: activity.external_id,
                reason,
              });
            }
          } else if (activity.list_id) {
            await apiClient.post(`/lists/${activity.list_id}/report`, { reason });
          }
        }}
      />
    </div>
  );
};
