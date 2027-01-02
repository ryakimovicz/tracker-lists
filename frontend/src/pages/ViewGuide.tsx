import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { apiClient } from '../api/client';
import { showUndoToast } from '../utils/undoToast';
import { showSpoilerToast } from '../utils/spoilerToast';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { getUserPlanTier, canCustomizeColor, canCreatePrivateGuides, shouldBlurGuideItemCover } from '../utils/planPermissions';
import { getProfileTheme } from '../utils/profileThemes';
import { getGuideImportanceStyle } from '../utils/guideImportance';
import { shouldShowTranslateButton } from '../utils/languageDetect';
import { GuideSeriesAccordion } from '../components/GuideSeriesAccordion';
import { GuideScrollFab } from '../components/GuideScrollFab';
import { GuideMediaTypeBar } from '../components/GuideMediaTypeBar';
import {
  parseGuideSeriesTarget,
  fetchGuideSeriesEpisodes,
  filterIncludedGuideEpisodes,
} from '../utils/guideSeriesEpisodes';
import { getCategoryColor, getCategorySingularLabel } from '../utils/categoryOrder';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  ArrowLeft,
  Check,
  CheckCheck,
  Share2,
  ArrowDownCircle,
  SkipForward,
  BookOpen,
  Eye,
  EyeOff,
  Puzzle,
  Languages,
  Plus,
  Bookmark,
  BookmarkPlus,
  Star,
  MessageSquare,
  Send,
  Image as ImageIcon,
  Trash2,
  ThumbsUp,
  Reply,
  Pencil,
  Lock,
  Flag,
  X
} from 'lucide-react';
import { ItemDetailsModal, RootReviewEditor, MediaAttachmentView } from '../components/ItemDetailsModal';
import { KlipyPicker, type SelectedKlipyMedia } from '../components/KlipyPicker';
import { AutoResizeCommentInput } from '../components/AutoResizeCommentInput';
import { ReplaceSavedGuideModal } from '../components/ReplaceSavedGuideModal';
import { ReplaceExtensionModal } from '../components/ReplaceExtensionModal';
import { ReportModal } from '../components/ReportModal';
import { ShareGuideModal } from '../components/ShareGuideModal';
import { ConfirmModal } from '../components/ConfirmModal';
import { GuideExtensionsTab } from '../components/GuideExtensionsTab';
import {
  InlineExtensionTopBar,
  InlineExtensionPatchEditor,
  genExtId,
  type InlineDraftItem,
} from '../components/InlineExtensionComposer';
import {
  buildExtensionItemsLookup,
  collectExtensionTranslatableTexts,
  mergeGuideFlowWithExtensions,
  type ExtensionFlowPatch,
  type GuideExtension,
} from '../utils/guideExtensions';
import { useAuth } from '../context/AuthContext';
import { ProModal } from '../components/ProModal';
import { AdBanner } from '../components/AdBanner';
import { resolveResponsivePosition } from '../utils/artworkPosition';
import { renderFormattedContentWithMentions, AuthorUsername } from '../components/MentionTag';
import { CommentSortBar } from '../components/CommentSortBar';
import { sortRepliesOldestFirst, sortRootComments, type CommentSortMode } from '../utils/commentSort';


interface CommentItem {
  id: number;
  user_id: number;
  list_id: number;
  parent_id?: number | null;
  content: string | null;
  media_url?: string | null;
  media_type?: string | null;
  audio_url?: string | null;
  is_spoiler?: boolean;
  is_deleted?: boolean;
  created_at: string;
  creator_username: string;
  photo_url?: string;
  vote_count: number;
  is_voted_by_me: boolean;
}

interface CommentTreeNode extends CommentItem {
  replies: CommentTreeNode[];
}

const getGuideFlow = (g: any): any[] => {
  const flow = g?.section_descriptions?.flow;
  if (Array.isArray(flow) && flow.length > 0) return flow;
  if (g?.visibility === 'draft' && Array.isArray(g?.section_descriptions?.draft_flow)) {
    return g.section_descriptions.draft_flow;
  }
  return Array.isArray(flow) ? flow : [];
};

export const ViewGuide: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { hash } = location;
  const { language } = useTranslation();
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';

  const [guide, setGuide] = useState<any | null>(null);
  const [partialDoneItems, setPartialDoneItems] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem('pathd_guide_partial_done_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  });
  useEffect(() => {
    try {
      localStorage.setItem('pathd_guide_partial_done_v1', JSON.stringify(partialDoneItems));
    } catch {}
  }, [partialDoneItems]);

  const guideJsonLd = useMemo(() => {
    if (!guide || guide.visibility !== 'public') return null;
    const items = Array.isArray(guide.items) ? guide.items : [];
    const schema: Record<string, any> = {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: guide.title,
      description: guide.description || `${guide.title} — cross-media chronological guide on Pathd.`,
      url: `https://pathd.net/guide/${guide.id}`,
      numberOfItems: items.length,
      itemListOrder: 'https://schema.org/ItemListOrderAscending',
      itemListElement: items.slice(0, 25).map((it: any, idx: number) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: it.title,
      })),
    };
    if (guide.creator_username) {
      schema.author = {
        '@type': 'Person',
        name: guide.creator_username,
        url: `https://pathd.net/user/${guide.creator_username}`,
      };
    }
    if (guide.average_rating && guide.ratings_count > 0) {
      schema.aggregateRating = {
        '@type': 'AggregateRating',
        ratingValue: Number(guide.average_rating).toFixed(1),
        ratingCount: guide.ratings_count,
        bestRating: 5,
        worstRating: 0.5,
      };
    }
    return schema;
  }, [guide]);

  useDocumentMeta({
    title: guide?.title ? `${guide.title} • Pathd Guide` : undefined,
    description: guide?.description
      ? String(guide.description).slice(0, 160)
      : guide?.title
      ? `${guide.title} — cross-media chronological guide on Pathd.`
      : undefined,
    canonical: guide?.id ? `https://pathd.net/guide/${guide.id}` : undefined,
    ogImage: guide?.banner_url || (Array.isArray(guide?.covers) && guide.covers[0]) || undefined,
    jsonLd: guideJsonLd,
  });
  const [isSaved, setIsSaved] = useState(false);
  const [isTogglingSave, setIsTogglingSave] = useState(false);
  const [isMarkingConsumed, setIsMarkingConsumed] = useState(false);
  const [dismissedSyncBanner, setDismissedSyncBanner] = useState<boolean>(() => {
    try {
      return Boolean(id && sessionStorage.getItem(`pathd_dismiss_sync_guide_${id}`) === '1');
    } catch {
      return false;
    }
  });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);
  const [collapsedNodes, setCollapsedNodes] = useState<Record<string, boolean>>({});
  const [minImportanceFilter, setMinImportanceFilter] = useState<number | null>(null);

  // Ratings & Reviews state
  const [guideReviews, setGuideReviews] = useState<any[]>([]);
  const [reviewStarFilter, setReviewStarFilter] = useState<'all' | 5 | 4 | 3 | 2 | 1>('all');
  const [reviewSortMode, setReviewSortMode] = useState<'helpful' | 'newest'>('helpful');
  const [extensions, setExtensions] = useState<GuideExtension[]>([]);
  const [loadingExtensions, setLoadingExtensions] = useState(false);
  const [hiddenExtensionIds, setHiddenExtensionIds] = useState<Set<number>>(new Set());
  const [previewExtension, setPreviewExtension] = useState<GuideExtension | null>(null);
  const [previewReplacePrompt, setPreviewReplacePrompt] = useState<{
    targetExt: GuideExtension;
    activeId: number;
    activeTitle: string;
  } | null>(null);
  const [isReplacingPreviewExt, setIsReplacingPreviewExt] = useState(false);
  const [extComposer, setExtComposer] = useState<null | { mode: 'create' } | { mode: 'edit'; ext: GuideExtension }>(null);
  const [extDraftTitle, setExtDraftTitle] = useState('');
  const [extDraftDesc, setExtDraftDesc] = useState('');
  const [extDraftVis, setExtDraftVis] = useState<'public' | 'unlisted' | 'private'>('public');
  const [extDraftPatch, setExtDraftPatch] = useState<ExtensionFlowPatch | null>(null);
  const [isRelocatingExt, setIsRelocatingExt] = useState(false);
  const [extDraftItemsMap, setExtDraftItemsMap] = useState<Record<string, InlineDraftItem>>({});
  const [extSaving, setExtSaving] = useState(false);
  const [extError, setExtError] = useState<string | null>(null);
  const [focusedExtensionId, setFocusedExtensionId] = useState<number | null>(() => {
    const extParam = new URLSearchParams(window.location.search).get('extension');
    return extParam && /^\d+$/.test(extParam) ? parseInt(extParam, 10) : null;
  });
  const [communityTab, setCommunityTab] = useState<'guide' | 'extensions' | 'reviews' | 'comments'>(() => {
    const params = new URLSearchParams(window.location.search);
    const tParam = params.get('tab');
    if (tParam === 'extensions' || tParam === 'reviews' || tParam === 'comments') return tParam;
    if (params.get('extension')) return 'extensions';
    return 'guide';
  });
  const tabStackRef = useRef<Array<'guide' | 'extensions' | 'reviews' | 'comments'>>([communityTab]);

  const handleSelectCommunityTab = useCallback((nextTab: 'guide' | 'extensions' | 'reviews' | 'comments') => {
    if (nextTab === communityTab) return;

    const stack = tabStackRef.current;
    const existingIdx = stack.indexOf(nextTab);

    if (existingIdx !== -1) {
      // Tab is already earlier in the stack -> unwind history back to it so Back never loops forward
      const delta = existingIdx - (stack.length - 1);
      tabStackRef.current = stack.slice(0, existingIdx + 1);
      setCommunityTab(nextTab);
      if (delta < 0) {
        window.history.go(delta);
      }
      return;
    }

    // New tab -> push onto stack and browser history
    const params = new URLSearchParams(window.location.search);
    if (nextTab === 'guide') {
      params.delete('tab');
    } else {
      params.set('tab', nextTab);
    }
    const search = params.toString();
    const nextUrl = `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`;

    tabStackRef.current = [...stack, nextTab];
    window.history.pushState(window.history.state, '', nextUrl);
    setCommunityTab(nextTab);
  }, [communityTab]);

  useEffect(() => {
    const handlePopState = () => {
      if (!window.history.state?.extensionComposer) {
        setExtComposer(null);
        setExtDraftPatch(null);
        setExtError(null);
      }
      const tParam = new URLSearchParams(window.location.search).get('tab');
      const resolvedTab: 'guide' | 'extensions' | 'reviews' | 'comments' =
        tParam === 'extensions' || tParam === 'reviews' || tParam === 'comments' ? tParam : 'guide';
      const idx = tabStackRef.current.indexOf(resolvedTab);
      if (idx !== -1) {
        tabStackRef.current = tabStackRef.current.slice(0, idx + 1);
      } else {
        tabStackRef.current = [resolvedTab];
      }
      setCommunityTab(resolvedTab);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
  const communityTabRefs = useRef<Record<'guide' | 'extensions' | 'reviews' | 'comments', HTMLButtonElement | null>>({
    guide: null,
    extensions: null,
    reviews: null,
    comments: null,
  });
  const communityTabIndicatorRef = useRef<HTMLDivElement | null>(null);
  const communityTabIndicatorReadyRef = useRef(false);

  const moveCommunityTabIndicator = useCallback((tab: 'guide' | 'extensions' | 'reviews' | 'comments', immediate = false) => {
    const btn = communityTabRefs.current[tab];
    const ind = communityTabIndicatorRef.current;
    if (!btn || !ind) return;
    if (immediate) {
      ind.style.transition = 'none';
    } else {
      ind.style.transition = 'transform 0.16s cubic-bezier(0.2, 0, 0, 1), width 0.16s cubic-bezier(0.2, 0, 0, 1), opacity 0.12s ease';
    }
    ind.style.transform = `translate3d(${btn.offsetLeft}px, 0, 0)`;
    ind.style.width = `${btn.offsetWidth}px`;
    ind.style.opacity = '1';
    if (immediate) {
      void ind.offsetWidth;
      ind.style.transition = 'transform 0.16s cubic-bezier(0.2, 0, 0, 1), width 0.16s cubic-bezier(0.2, 0, 0, 1), opacity 0.12s ease';
    }
  }, []);
  const [revealedCommentSpoilers, setRevealedCommentSpoilers] = useState<Record<number, boolean>>({});
  const [revealedReviewSpoilers, setRevealedReviewSpoilers] = useState<Record<number, boolean>>({});
  const [translatedGuideMap, setTranslatedGuideMap] = useState<Record<string, string>>({});
  const [translatedExtensions, setTranslatedExtensions] = useState<
    Record<number, { map: Record<string, string>; show: boolean; loading?: boolean }>
  >({});
  const [isGuideTranslated, setIsGuideTranslated] = useState(false);
  const [isTranslatingGuide, setIsTranslatingGuide] = useState(false);
  const [translatedReviews, setTranslatedReviews] = useState<Record<number, { text: string; show: boolean; loading?: boolean }>>({});
  const [translatedComments, setTranslatedComments] = useState<Record<number, { text: string; show: boolean; loading?: boolean }>>({});
  const [userRating, setUserRating] = useState<number | null>(null);
  const [userReviewText, setUserReviewText] = useState<string>('');
  const [userReviewIsSpoiler, setUserReviewIsSpoiler] = useState<boolean>(false);
  const [myGuideReviewId, setMyGuideReviewId] = useState<number | null>(null);
  const [averageRating, setAverageRating] = useState<number | null>(null);
  const [totalRatings, setTotalRatings] = useState<number>(0);
  const [isSavingRating, setIsSavingRating] = useState(false);

  // Comments state
  const [comments, setComments] = useState<CommentItem[]>([]);

  // Dynamic SEO title & meta description per guide
  useEffect(() => {
    if (!guide?.title) return;
    const prevTitle = document.title;
    const metaDesc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const prevDesc = metaDesc?.getAttribute('content') || '';

    document.title = `${guide.title} • Pathd`;
    if (metaDesc) {
      const cleanDesc = (guide.description || '').trim();
      metaDesc.setAttribute(
        'content',
        cleanDesc
          ? cleanDesc.slice(0, 160)
          : `${guide.title} — ${language === 'es' ? 'Guía en Pathd con seguimiento paso a paso.' : 'Cross-media guide on Pathd with step-by-step progress tracking.'}`
      );
    }
    return () => {
      document.title = prevTitle;
      if (metaDesc && prevDesc) metaDesc.setAttribute('content', prevDesc);
    };
  }, [guide?.title, guide?.description, language]);

  useEffect(() => {
    if (loading || !guide) return;
    const immediate = !communityTabIndicatorReadyRef.current;
    const rafId = window.requestAnimationFrame(() => {
      moveCommunityTabIndicator(communityTab, immediate);
      communityTabIndicatorReadyRef.current = true;
    });
    const onResize = () => moveCommunityTabIndicator(communityTab, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [communityTab, loading, guide, language, extensions.length, guideReviews.length, comments.length, moveCommunityTabIndicator]);
  const [newCommentText, setNewCommentText] = useState('');
  const [commentMedia, setCommentMedia] = useState<SelectedKlipyMedia | null>(null);
  const [commentIsSpoiler, setCommentIsSpoiler] = useState(false);
  const [showCommentKlipy, setShowCommentKlipy] = useState(false);
  const [replyTarget, setReplyTarget] = useState<{
    rootCommentId: number;
    replyToUser: string;
    targetCommentId: number;
  } | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyMedia, setReplyMedia] = useState<SelectedKlipyMedia | null>(null);
  const [replyIsSpoiler, setReplyIsSpoiler] = useState(false);
  const [showReplyKlipy, setShowReplyKlipy] = useState(false);
  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    if (!replyTarget) return;
    const raf = window.requestAnimationFrame(() => {
      const el = replyTextareaRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [replyTarget]);
  const REPLIES_PAGE_SIZE = 5;
  const [collapsedReplies, setCollapsedReplies] = useState<Record<number, boolean>>({});
  const [visibleRepliesCount, setVisibleRepliesCount] = useState<Record<number, number>>({});
  const [commentSortMode, setCommentSortMode] = useState<CommentSortMode>('relevance');
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [isLoadingComments, setIsLoadingComments] = useState(false);
  const commentInputRef = useRef<HTMLTextAreaElement | null>(null);

  // Standalone details modal states
  const [selectedItem, setSelectedItem] = useState<any | null>(null);
  const [libraryItems, setLibraryItems] = useState<any[]>([]);
  const [currentUser, setCurrentUser] = useState<any | null>(null);
  const [showProModal, setShowProModal] = useState(false);
  const [replaceGuideModal, setReplaceGuideModal] = useState<{
    isOpen: boolean;
    guideToReplaceTitle: string;
  }>({
    isOpen: false,
    guideToReplaceTitle: ''
  });

  const renderImportanceTag = (rank: number | null | undefined, fontSize = '0.72rem') => {
    const st = getGuideImportanceStyle(rank, language, isLight);
    if (!st) return null;
    return (
      <span
        style={{
          fontSize,
          fontWeight: 700,
          color: st.color,
          background: st.bg,
          border: `1px solid ${st.border}`,
          boxShadow: st.glow || 'none',
          padding: '0.08rem 0.45rem',
          borderRadius: '999px',
          lineHeight: 1.35,
          whiteSpace: 'nowrap'
        }}
      >
        {st.label}
      </span>
    );
  };

  const getPriorityLabel = (rank: number | null, lang: string) => {
    if (!rank) return '';
    switch (rank) {
      case 1: return lang === 'es' ? 'Extra' : 'Extra';
      case 2: return lang === 'es' ? 'Opcional' : 'Optional';
      case 3: return lang === 'es' ? 'Recomendado' : 'Recommended';
      case 4: return lang === 'es' ? 'Importante' : 'Important';
      case 5: return lang === 'es' ? 'Esencial' : 'Essential';
      default: return '';
    }
  };

  const { isAuthenticated } = useAuth();
  const [revealedCovers, setRevealedCovers] = useState<Record<string, boolean>>({});
  const renderGuideItemThumb = (item: any, width = 36, height = 54, radius = 4) => {
    const revealKey = String(item?.id || item?.external_id || item?.image_url);
    const isBlurred = shouldBlurGuideItemCover(currentUser, item, Boolean(item?.is_completed)) && !revealedCovers[revealKey];
    return (
      <div
        onClick={(e) => {
          e.stopPropagation();
          if (isBlurred) {
            setRevealedCovers((prev) => ({ ...prev, [revealKey]: true }));
          } else {
            setZoomedImage(item.image_url);
          }
        }}
        title={isBlurred ? (language === 'es' ? 'Clic para revelar portada' : 'Click to reveal cover') : undefined}
        style={{
          position: 'relative',
          width: `${width}px`,
          height: `${height}px`,
          borderRadius: `${radius}px`,
          overflow: 'hidden',
          flexShrink: 0,
          cursor: isBlurred ? 'pointer' : 'zoom-in',
        }}
      >
        <img
          src={item.image_url}
          alt={item.title}
          loading="lazy"
          decoding="async"
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
            filter: isBlurred ? 'blur(9px)' : 'none',
            transform: isBlurred ? 'scale(1.12)' : 'scale(1)',
            transition: 'filter 0.2s ease, transform 0.2s ease',
          }}
        />
        {isBlurred && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(0, 0, 0, 0.22)',
              pointerEvents: 'none',
            }}
          >
            <EyeOff size={13} color="#ffffff" />
          </div>
        )}
      </div>
    );
  };
  const [showShareModal, setShowShareModal] = useState(false);
  const [showDeleteGuideConfirm, setShowDeleteGuideConfirm] = useState(false);
  const [deletingGuide, setDeletingGuide] = useState(false);
  const deleteGuideHistoryPushedRef = useRef(false);

  const closeDeleteGuideConfirm = (popHistory = true) => {
    if (deletingGuide) return;
    setShowDeleteGuideConfirm(false);
    if (popHistory && deleteGuideHistoryPushedRef.current && typeof window !== 'undefined') {
      deleteGuideHistoryPushedRef.current = false;
      window.history.back();
    } else if (!popHistory) {
      deleteGuideHistoryPushedRef.current = false;
    }
  };

  useEffect(() => {
    if (!showDeleteGuideConfirm || typeof window === 'undefined') return;
    if (!deleteGuideHistoryPushedRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), deleteGuideConfirmModal: true },
        '',
        window.location.href
      );
      deleteGuideHistoryPushedRef.current = true;
    }
    const handlePopState = () => {
      deleteGuideHistoryPushedRef.current = false;
      setShowDeleteGuideConfirm(false);
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [showDeleteGuideConfirm]);

  const handleConfirmDeleteGuide = async () => {
    if (!guide || deletingGuide) return;
    setDeletingGuide(true);
    try {
      await apiClient.delete(`/lists/${guide.id}`);
      deleteGuideHistoryPushedRef.current = false;
      setShowDeleteGuideConfirm(false);
      window.dispatchEvent(new Event('guides-updated'));
      navigate('/guides', { replace: true });
    } catch (err) {
      console.error('Error deleting guide:', err);
    } finally {
      setDeletingGuide(false);
    }
  };

  const handleShareGuideClick = () => {
    if (!guide) return;
    setShowShareModal(true);
  };

  const handleToggleSaveGuide = async (replaceLast = false) => {
    if (!guide || isTogglingSave) return;
    if (!isAuthenticated) {
      navigate(`/register?next=${encodeURIComponent(`/guide/${guide.id}`)}`);
      return;
    }
    setIsTogglingSave(true);
    setErrorMsg('');
    try {
      if (isSaved) {
        await apiClient.delete(`/lists/${guide.id}/save`);
        setIsSaved(false);
        fetchGuideExtensions();
      } else {
        const url = replaceLast ? `/lists/${guide.id}/save?replace_last=true` : `/lists/${guide.id}/save`;
        await apiClient.post(url);
        setIsSaved(true);
        fetchGuideExtensions();
      }
    } catch (err: any) {
      const errData = err.response?.data?.detail;
      if (errData && typeof errData === 'object' && errData.code === 'FOLLOW_LIMIT_REACHED') {
        setReplaceGuideModal({
          isOpen: true,
          guideToReplaceTitle: errData.replace_guide_title || (language === 'es' ? 'tu última guía guardada' : 'your last saved guide')
        });
      } else {
        setErrorMsg(typeof errData === 'string' ? errData : (language === 'es' ? 'Error al guardar la guía' : 'Failed to save guide'));
        setTimeout(() => setErrorMsg(''), 5000);
      }
    } finally {
      setIsTogglingSave(false);
    }
  };


  const fetchGuideReviews = async (userIdOverride?: number) => {
    if (!id) return;
    try {
      const res = await apiClient.get(`/reviews/guide/${id}`);
      const list = Array.isArray(res.data) ? res.data : [];
      setGuideReviews(list.filter((r: any) => !r.parent_id && ((typeof r.rating === 'number' && r.rating > 0) || (r.content && r.content.trim()))));
      const rated = list.filter((r: any) => !r.parent_id && typeof r.rating === 'number' && r.rating > 0);
      if (rated.length > 0) {
        const sum = rated.reduce((acc: number, r: any) => acc + Number(r.rating), 0);
        setAverageRating(Math.round((sum / rated.length) * 10) / 10);
        setTotalRatings(rated.length);
      } else {
        setAverageRating(null);
        setTotalRatings(0);
      }
      const uid = userIdOverride ?? currentUser?.id;
      if (uid) {
        const mine = list.find((r: any) => r.user_id === uid && !r.parent_id);
        if (mine) {
          setMyGuideReviewId(mine.id);
          setUserRating(mine.rating ?? null);
          setUserReviewText(mine.content || '');
          setUserReviewIsSpoiler(Boolean(mine.is_spoiler));
        } else {
          setMyGuideReviewId(null);
          setUserRating(null);
          setUserReviewText('');
          setUserReviewIsSpoiler(false);
        }
      }
    } catch (err) {
      console.error('Failed to fetch guide reviews', err);
    }
  };

  const handleSaveGuideReview = async (ratingVal: number, content: string, isSpoiler: boolean) => {
    if (!guide || !currentUser || isSavingRating) return;
    setIsSavingRating(true);
    try {
      const res = await apiClient.post(`/reviews/guide/${guide.id}`, {
        rating: ratingVal > 0 ? ratingVal : null,
        content: content.trim() ? content : null,
        is_spoiler: isSpoiler,
        item_title: guide.title,
        image_url: guide.section_descriptions?.banner_url || null
      });
      if (res.data?.id) setMyGuideReviewId(res.data.id);
      setUserRating(ratingVal > 0 ? ratingVal : null);
      setUserReviewText(content);
      setUserReviewIsSpoiler(isSpoiler);
      await fetchGuideReviews(currentUser.id);
    } catch (err) {
      console.error('Failed to save guide review', err);
    } finally {
      setIsSavingRating(false);
    }
  };

  useEffect(() => {
    setTranslatedExtensions({});
    setTranslatedReviews({});
    setTranslatedComments({});
    const savedTr = guide?.translations?.[language];
    const hasSavedStrings = Boolean(
      savedTr &&
      typeof savedTr === 'object' &&
      savedTr.strings &&
      typeof savedTr.strings === 'object' &&
      Object.keys(savedTr.strings).length > 0
    );
    if (hasSavedStrings && guide?.source_language !== language) {
      setTranslatedGuideMap(savedTr.strings);
      setIsGuideTranslated(true);
    } else {
      setIsGuideTranslated(false);
      setTranslatedGuideMap({});
    }
  }, [guide?.id, guide?.source_language, guide?.translations, language]);

  const tGuide = (text?: string | null) => {
    if (!text) return text || '';
    const trimmed = text.trim();
    for (const entry of Object.values(translatedExtensions)) {
      if (entry.show) {
        if (entry.map[text]) return entry.map[text];
        if (entry.map[trimmed]) return entry.map[trimmed];
      }
    }
    if (isGuideTranslated && translatedGuideMap[text]) {
      return translatedGuideMap[text];
    }
    return text.replace(/\s*-\s*(Temporada|Season)\s+(\d+)$/i, ` - ${language === 'es' ? 'Temporada' : 'Season'} $2`);
  };

  const handleTranslateExtension = async (ext: GuideExtension, forceShow?: boolean) => {
    const existing = translatedExtensions[ext.id];
    if (existing?.loading) return;
    if (existing && Object.keys(existing.map).length > 0) {
      const nextShow = forceShow !== undefined ? forceShow : !existing.show;
      setTranslatedExtensions((prev) => ({
        ...prev,
        [ext.id]: { ...existing, show: nextShow },
      }));
      return;
    }

    const uniqueTexts = collectExtensionTranslatableTexts(ext);
    if (uniqueTexts.length === 0) return;

    setTranslatedExtensions((prev) => ({
      ...prev,
      [ext.id]: { map: {}, show: false, loading: true },
    }));
    try {
      const nextMap: Record<string, string> = {};
      await Promise.all(
        uniqueTexts.map(async (txt) => {
          try {
            const res = await apiClient.post('/translate/', { text: txt, target_language: language });
            if (res.data?.translated_text) {
              nextMap[txt] = res.data.translated_text;
            }
          } catch {
            // keep original on single-item failure
          }
        })
      );
      setTranslatedExtensions((prev) => ({
        ...prev,
        [ext.id]: { map: nextMap, show: true, loading: false },
      }));
    } catch {
      setTranslatedExtensions((prev) => ({
        ...prev,
        [ext.id]: { map: {}, show: false, loading: false },
      }));
    }
  };

  const handleTranslateGuide = async () => {
    if (!guide || isTranslatingGuide) return;
    const visibleExts: GuideExtension[] = [
      ...extensions.filter((e) => e.is_active_for_me && !hiddenExtensionIds.has(e.id)),
      ...(previewExtension && !extensions.some((e) => e.id === previewExtension.id && e.is_active_for_me)
        ? [previewExtension]
        : []),
    ];

    if (isGuideTranslated) {
      setIsGuideTranslated(false);
      return;
    }

    // Also auto-translate any visible extension whose language differs from the user's UI language
    const extsToAutoTranslate = visibleExts.filter((ext) => {
      const combined = collectExtensionTranslatableTexts(ext).join(' ');
      return shouldShowTranslateButton(combined, language);
    });

    if (Object.keys(translatedGuideMap).length > 0) {
      setIsGuideTranslated(true);
      extsToAutoTranslate.forEach((ext) => {
        void handleTranslateExtension(ext, true);
      });
      return;
    }

    const textsToTranslate = new Set<string>();
    const addText = (s?: string | null) => {
      if (s && s.trim()) textsToTranslate.add(s);
    };
    addText(guide.title);
    addText(guide.description);
    const flow = getGuideFlow(guide);
    for (const el of flow) {
      addText(el.title);
      addText(el.description);
      for (const sub of (el.subblocks || [])) {
        addText(sub.title);
        addText(sub.description);
      }
    }
    for (const it of (guide.items || [])) {
      addText(it.custom_notes);
    }

    const uniqueTexts = Array.from(textsToTranslate);
    if (uniqueTexts.length === 0 && extsToAutoTranslate.length === 0) return;

    setIsTranslatingGuide(true);
    try {
      const nextMap: Record<string, string> = {};
      const translateOne = async (txt: string, attempt = 0): Promise<void> => {
        try {
          const res = await apiClient.post('/translate/', { text: txt, target_language: language });
          if (res.data?.translated_text) {
            nextMap[txt] = res.data.translated_text;
          }
        } catch {
          if (attempt < 1) {
            await new Promise((r) => setTimeout(r, 350));
            return translateOne(txt, attempt + 1);
          }
          // keep original on failure after retry
        }
      };

      const BATCH_SIZE = 4;
      for (let i = 0; i < uniqueTexts.length; i += BATCH_SIZE) {
        const batch = uniqueTexts.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map((txt) => translateOne(txt)));
      }
      await Promise.all(extsToAutoTranslate.map((ext) => handleTranslateExtension(ext, true)));
      setTranslatedGuideMap(nextMap);
      setIsGuideTranslated(true);
    } finally {
      setIsTranslatingGuide(false);
    }
  };

  const handleTranslateReview = async (revId: number, content: string) => {
    if (!content?.trim()) return;
    const existing = translatedReviews[revId];
    if (existing?.loading) return;
    if (existing?.text) {
      setTranslatedReviews(prev => ({ ...prev, [revId]: { ...existing, show: !existing.show } }));
      return;
    }
    setTranslatedReviews(prev => ({ ...prev, [revId]: { text: '', show: false, loading: true } }));
    try {
      const res = await apiClient.post('/translate/', { text: content, target_language: language });
      setTranslatedReviews(prev => ({
        ...prev,
        [revId]: { text: res.data?.translated_text || content, show: true, loading: false }
      }));
    } catch {
      setTranslatedReviews(prev => ({ ...prev, [revId]: { text: '', show: false, loading: false } }));
    }
  };

  const handleTranslateComment = async (commentId: number, content: string) => {
    if (!content?.trim()) return;
    const existing = translatedComments[commentId];
    if (existing?.loading) return;
    if (existing?.text) {
      setTranslatedComments(prev => ({ ...prev, [commentId]: { ...existing, show: !existing.show } }));
      return;
    }
    setTranslatedComments(prev => ({ ...prev, [commentId]: { text: '', show: false, loading: true } }));
    try {
      const res = await apiClient.post('/translate/', { text: content, target_language: language });
      setTranslatedComments(prev => ({
        ...prev,
        [commentId]: { text: res.data?.translated_text || content, show: true, loading: false }
      }));
    } catch {
      setTranslatedComments(prev => ({ ...prev, [commentId]: { text: '', show: false, loading: false } }));
    }
  };

  const handleVoteGuideReview = async (reviewId: number) => {
    if (!currentUser) return;
    setGuideReviews(prev => prev.map(r => {
      if (r.id !== reviewId) return r;
      const nextVoted = !r.user_has_voted;
      return {
        ...r,
        user_has_voted: nextVoted,
        votes_count: Math.max(0, (r.votes_count || 0) + (nextVoted ? 1 : -1))
      };
    }));
    try {
      const res = await apiClient.post(`/reviews/${reviewId}/vote`);
      if (res.data) {
        setGuideReviews(prev => prev.map(r =>
          r.id === reviewId
            ? {
                ...r,
                user_has_voted: Boolean(res.data.user_has_voted ?? res.data.voted ?? r.user_has_voted),
                votes_count: typeof res.data.votes_count === 'number' ? res.data.votes_count : r.votes_count
              }
            : r
        ));
      }
    } catch (err) {
      console.error('Failed to vote guide review', err);
      fetchGuideReviews(currentUser.id);
    }
  };

  const handleDeleteGuideReview = async () => {
    if (!myGuideReviewId || isSavingRating) return;
    setIsSavingRating(true);
    try {
      await apiClient.delete(`/reviews/${myGuideReviewId}`);
      setMyGuideReviewId(null);
      setUserRating(null);
      setUserReviewText('');
      setUserReviewIsSpoiler(false);
      await fetchGuideReviews(currentUser?.id);
    } catch (err) {
      console.error('Failed to delete guide review', err);
    } finally {
      setIsSavingRating(false);
    }
  };

  const handleSaveRating = async (ratingVal: number | null) => {
    if (!guide || isSavingRating) return;
    setIsSavingRating(true);
    try {
      const res = await apiClient.post(`/social/lists/${guide.id}/rating`, { rating: ratingVal });
      setUserRating(res.data.user_rating);
      setAverageRating(res.data.average_rating);
      setTotalRatings(res.data.total_ratings);
    } catch (err) {
      console.error("Failed to save rating", err);
    } finally {
      setIsSavingRating(false);
    }
  };

  const fetchComments = async () => {
    if (!id) return;
    try {
      setIsLoadingComments(true);
      const res = await apiClient.get(`/social/lists/${id}/comments`);
      setComments(res.data);
    } catch (err) {
      console.error("Failed to fetch comments", err);
    } finally {
      setIsLoadingComments(false);
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guide || (!newCommentText.trim() && !commentMedia) || isSubmittingComment) return;
    setIsSubmittingComment(true);
    try {
      const targetRootId = replyTarget?.rootCommentId ?? null;
      const payload: any = {
        content: newCommentText.trim() || null,
        media_url: commentMedia?.url || null,
        media_type: commentMedia?.type || null,
        audio_url: commentMedia?.type === 'clip' ? commentMedia.url : null,
        is_spoiler: commentIsSpoiler
      };
      if (targetRootId !== null) {
        payload.parent_id = targetRootId;
      }
      const res = await apiClient.post(`/social/lists/${guide.id}/comments`, payload);
      if (targetRootId !== null) {
        setComments(prev => [...prev, res.data]);
        setCollapsedReplies(prev => ({ ...prev, [targetRootId]: false }));
        setVisibleRepliesCount(prev => ({ ...prev, [targetRootId]: Math.max(prev[targetRootId] || REPLIES_PAGE_SIZE, 9999) }));
        setReplyTarget(null);
      } else {
        setComments(prev => [res.data, ...prev]);
      }
      setNewCommentText('');
      setCommentMedia(null);
      setCommentIsSpoiler(false);
    } catch (err) {
      console.error("Failed to post comment", err);
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: number) => {
    if (!guide) return;
    try {
      await apiClient.delete(`/social/lists/${guide.id}/comments/${commentId}`);
      await fetchComments();
    } catch (err) {
      console.error("Failed to delete comment", err);
    }
  };

  const [reportTarget, setReportTarget] = useState<{ type: 'comment' | 'review' | 'guide'; id: number } | null>(null);

  const handleReportComment = (commentId: number) => {
    if (!currentUser || !guide) return;
    setReportTarget({ type: 'comment', id: commentId });
  };

  const handleReportGuideReview = (reviewId: number) => {
    if (!currentUser) return;
    setReportTarget({ type: 'review', id: reviewId });
  };

  const handleReportGuide = () => {
    if (!currentUser || !guide) return;
    setReportTarget({ type: 'guide', id: guide.id });
  };

  const handleSubmitReport = async (reason: string) => {
    if (!reportTarget) return;
    if (reportTarget.type === 'comment') {
      if (!guide) return;
      await apiClient.post(`/social/lists/${guide.id}/comments/${reportTarget.id}/report`, { reason });
    } else if (reportTarget.type === 'guide') {
      await apiClient.post(`/social/lists/${reportTarget.id}/report`, { reason });
    } else {
      await apiClient.post(`/reviews/${reportTarget.id}/report`, { reason });
    }
  };

  const handleOpenReply = (rootCommentId: number, targetCommentId: number, targetUsername: string) => {
    if (replyTarget && replyTarget.targetCommentId === targetCommentId) {
      setReplyTarget(null);
      setNewCommentText('');
    } else {
      setReplyTarget({
        rootCommentId,
        replyToUser: targetUsername,
        targetCommentId
      });
      setNewCommentText((prev) => {
        const trimmed = prev.trim();
        if (!trimmed || /^@\S+$/.test(trimmed)) {
          return `@${targetUsername} `;
        }
        return prev;
      });
      setCollapsedReplies(prev => ({ ...prev, [rootCommentId]: false }));
      setTimeout(() => commentInputRef.current?.focus(), 0);
    }
  };

  const handlePostReply = async (e: React.FormEvent, rootParentId: number) => {
    e.preventDefault();
    if (!guide || (!replyText.trim() && !replyMedia) || isSubmittingComment) return;
    setIsSubmittingComment(true);
    try {
      const res = await apiClient.post(`/social/lists/${guide.id}/comments`, {
        content: replyText.trim() || null,
        parent_id: rootParentId,
        media_url: replyMedia?.url || null,
        media_type: replyMedia?.type || null,
        audio_url: replyMedia?.type === 'clip' ? replyMedia.url : null,
        is_spoiler: replyIsSpoiler
      });
      setComments(prev => [...prev, res.data]);
      setReplyText('');
      setReplyMedia(null);
      setReplyIsSpoiler(false);
      setReplyTarget(null);
      // Auto un-collapse parent so the new reply is visible immediately
      setCollapsedReplies(prev => ({ ...prev, [rootParentId]: false }));
      setVisibleRepliesCount(prev => ({ ...prev, [rootParentId]: Math.max(prev[rootParentId] || REPLIES_PAGE_SIZE, 9999) }));
    } catch (err) {
      console.error("Failed to post reply", err);
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const toggleCollapseReplies = (commentId: number) => {
    setCollapsedReplies(prev => {
      const currentlyCollapsed = prev[commentId] !== false;
      if (!currentlyCollapsed) {
        setVisibleRepliesCount(v => ({ ...v, [commentId]: REPLIES_PAGE_SIZE }));
      }
      return {
        ...prev,
        [commentId]: !currentlyCollapsed
      };
    });
  };

  const renderCommentContent = (content: string | null) => {
    return renderFormattedContentWithMentions(content);
  };

  const buildCommentTree = (items: CommentItem[]): CommentTreeNode[] => {
    const map = new Map<number, CommentTreeNode>();
    const roots: CommentTreeNode[] = [];

    items.forEach(item => {
      map.set(item.id, { ...item, replies: [] });
    });

    const findRootId = (parentId: number): number => {
      let curr = map.get(parentId);
      while (curr && curr.parent_id && map.has(curr.parent_id)) {
        curr = map.get(curr.parent_id);
      }
      return curr ? curr.id : parentId;
    };

    items.forEach(item => {
      const node = map.get(item.id)!;
      if (item.parent_id && map.has(item.parent_id)) {
        const rootId = findRootId(item.parent_id);
        const rootNode = map.get(rootId);
        if (rootNode && rootNode.id !== node.id) {
          rootNode.replies.push(node);
        } else {
          roots.push(node);
        }
      } else {
        roots.push(node);
      }
    });

    roots.forEach(r => {
      r.replies = sortRepliesOldestFirst(r.replies);
    });

    return sortRootComments(roots, commentSortMode, (r) => r.replies.length);
  };

  const handleVoteComment = async (commentId: number) => {
    if (!guide) return;
    try {
      const res = await apiClient.post(`/social/lists/${guide.id}/comments/${commentId}/vote`);
      setComments(prev => prev.map(c => {
        if (c.id === commentId) {
          return {
            ...c,
            is_voted_by_me: res.data.voted,
            vote_count: res.data.voted ? c.vote_count + 1 : Math.max(0, c.vote_count - 1)
          };
        }
        return c;
      }));
    } catch (err) {
      console.error("Failed to vote comment", err);
    }
  };

  const formatCommentDate = (dateStr: string) => {
    try {
      const date = new Date(dateStr);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffMinutes = Math.floor(diffMs / (1000 * 60));
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

      if (diffMinutes < 1) return language === 'es' ? 'hace un momento' : 'just now';
      if (diffMinutes < 60) return language === 'es' ? `hace ${diffMinutes} min` : `${diffMinutes}m ago`;
      if (diffHours < 24) return language === 'es' ? `hace ${diffHours} h` : `${diffHours}h ago`;
      if (diffDays < 7) return language === 'es' ? `hace ${diffDays} d` : `${diffDays}d ago`;

      return date.toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', {
        day: 'numeric',
        month: 'short',
        year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
      });
    } catch {
      return dateStr;
    }
  };

  const fetchListDetails = () => {
    if (!id) return;
    apiClient.get(`/lists/${id}`, { params: { guide_view: true } })
      .then(response => {
        setGuide(response.data);
        setIsSaved(!!response.data.is_saved_by_me);
        const cachedCollapse = localStorage.getItem(`guide_collapsed_${id}`);
        if (cachedCollapse) {
          try {
            setCollapsedNodes(JSON.parse(cachedCollapse));
          } catch(e) {
            setCollapsedNodes({});
          }
        } else {
          setCollapsedNodes({});
        }
      })
      .catch(() => {
        setErrorMsg(language === 'es' ? 'Error al cargar los detalles de la guía.' : 'Error loading guide details.');
      })
      .finally(() => {
        setLoading(false);
      });
  };

  const fetchGuideExtensions = useCallback(async (silent = false) => {
    if (!id) return;
    if (!silent) setLoadingExtensions(true);
    try {
      const res = await apiClient.get(`/additions/lists/${id}/additions`);
      const list: GuideExtension[] = Array.isArray(res.data) ? res.data : [];
      const extParam = new URLSearchParams(window.location.search).get('extension');
      if (extParam && /^\d+$/.test(extParam)) {
        const targetExtId = parseInt(extParam, 10);
        let foundTarget = list.some((e) => e.id === targetExtId);
        if (!foundTarget) {
          try {
            const singleRes = await apiClient.get(`/additions/additions/${targetExtId}`);
            if (singleRes.data && Number(singleRes.data.list_id) === Number(id)) {
              list.unshift(singleRes.data);
              foundTarget = true;
            }
          } catch {
            // private or nonexistent extension
          }
        }
        if (foundTarget) {
          setFocusedExtensionId(targetExtId);
        } else {
          setFocusedExtensionId(null);
          const cleanParams = new URLSearchParams(window.location.search);
          if (cleanParams.has('extension')) {
            cleanParams.delete('extension');
            const qs = cleanParams.toString();
            window.history.replaceState(
              window.history.state,
              '',
              `${window.location.pathname}${qs ? `?${qs}` : ''}`
            );
          }
        }
      }
      setExtensions(list);
    } catch {
      if (!silent) setExtensions([]);
    } finally {
      if (!silent) setLoadingExtensions(false);
    }
  }, [id]);

  // Fetch guide details, profile and comments on mount
  useEffect(() => {
    setLoading(true);
    setErrorMsg('');
    fetchListDetails();
    fetchComments();
    fetchGuideExtensions();

    // Fetch user profile and library only when authenticated
    if (isAuthenticated) {
      apiClient.get('/users/me')
        .then(res => {
          setCurrentUser(res.data);
          fetchGuideReviews(res.data?.id);
        })
        .catch(e => {
          console.error(e);
          fetchGuideReviews();
        });

      apiClient.get('/library/')
        .then(res => setLibraryItems(res.data || []))
        .catch(() => {});
    } else {
      setCurrentUser(null);
      setLibraryItems([]);
      fetchGuideReviews();
    }
  }, [id, isAuthenticated]);

  useEffect(() => {
    if (guide?.title) {
      const displayTitle = isGuideTranslated && translatedGuideMap[guide.title]
        ? translatedGuideMap[guide.title]
        : guide.title;
      document.title = `${displayTitle} · Pathd`;
    }
    return () => {
      document.title = 'Pathd';
    };
  }, [guide?.title, isGuideTranslated, translatedGuideMap]);

  useEffect(() => {
    const currentFlow = getGuideFlow(guide);
    if (hash && currentFlow && currentFlow.length > 0) {
      setTimeout(() => {
        const elId = hash.replace('#', '');
        const element = document.getElementById(elId);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
          element.classList.add('highlight-animation');
          setTimeout(() => element.classList.remove('highlight-animation'), 2500);
        }
      }, 500);
    }
  }, [hash, guide]);

  const toggleNodeCollapse = (nodeId: string) => {
    if (!guide) return;
    setCollapsedNodes(prev => {
      const updated = { ...prev, [nodeId]: !prev[nodeId] };
      localStorage.setItem(`guide_collapsed_${guide.id}`, JSON.stringify(updated));
      return updated;
    });
  };

  const computeGuideCounts = (
    updatedItems: any[],
    extList: GuideExtension[] = extensions,
    hiddenIds: Set<number> = hiddenExtensionIds
  ) => {
    let totalCount = updatedItems.length;
    let completedCount = updatedItems.filter((i: any) => i.is_completed).length;
    let skippedCount = updatedItems.filter((i: any) => i.is_skipped && !i.is_completed).length;

    const seenKeys = new Set<string>();
    for (const item of updatedItems) {
      if (item?.external_id) {
        seenKeys.add(`${String(item.item_type || '').toLowerCase()}::${String(item.external_id)}`);
      }
    }

    for (const ext of extList || []) {
      if (!ext?.is_active_for_me || hiddenIds.has(ext.id)) continue;
      for (const eit of ext.items || []) {
        if (eit?.external_id) {
          const key = `${String(eit.item_type || '').toLowerCase()}::${String(eit.external_id)}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
        }
        totalCount += 1;
        if (eit?.is_completed) {
          completedCount += 1;
        } else if (eit?.is_skipped) {
          skippedCount += 1;
        }
      }
    }

    const effectiveTotal = Math.max(0, totalCount - skippedCount);
    const progressPercentage = effectiveTotal > 0 ? (completedCount / effectiveTotal) * 100 : 0;
    return {
      total_count: totalCount,
      completed_count: completedCount,
      skipped_count: skippedCount,
      progress_percentage: Math.round(progressPercentage * 100) / 100
    };
  };

  const guideMediaTypeCounts = useMemo<Record<string, number>>(() => {
    const rawCounts = guide?.media_type_counts;
    if (rawCounts && typeof rawCounts === 'object' && Object.keys(rawCounts).length > 0) {
      return rawCounts;
    }
    const tally: Record<string, number> = {};
    for (const it of (guide?.items || [])) {
      const t = String(it?.item_type || '').toLowerCase().trim();
      if (!t) continue;
      tally[t] = (tally[t] || 0) + 1;
    }
    return tally;
  }, [guide?.media_type_counts, guide?.items]);

  const guideProgressStats = useMemo(() => {
    if (!guide) {
      return { total_count: 0, completed_count: 0, skipped_count: 0, progress_percentage: 0 };
    }
    // Guests receive a truncated preview of guide.items from the backend, so always trust backend totals
    if (!currentUser || (loadingExtensions && extensions.length === 0)) {
      return {
        total_count: guide.total_count || 0,
        completed_count: guide.completed_count || 0,
        skipped_count: guide.skipped_count || 0,
        progress_percentage: guide.progress_percentage || 0,
      };
    }
    return computeGuideCounts(guide.items || [], extensions, hiddenExtensionIds);
  }, [guide, extensions, loadingExtensions, hiddenExtensionIds, currentUser]);

  const findFlowItemByExternalId = (extId?: string | null): any => {
    if (!extId || !guide?.section_descriptions) return null;
    const flow = getGuideFlow(guide);
    for (const el of flow) {
      if (Array.isArray(el?.items)) {
        const hit = el.items.find((fi: any) => fi?.external_id === extId);
        if (hit) return hit;
      }
      if (Array.isArray(el?.subblocks)) {
        for (const sub of el.subblocks) {
          if (Array.isArray(sub?.items)) {
            const hit = sub.items.find((fi: any) => fi?.external_id === extId);
            if (hit) return hit;
          }
          if (Array.isArray(sub?.after_items)) {
            const hit = sub.after_items.find((fi: any) => fi?.external_id === extId);
            if (hit) return hit;
          }
        }
      }
    }
    return null;
  };

  const cascadeSeriesOrComicProgress = async (targetItem: any, nextCompleted: boolean): Promise<string[]> => {
    if (!targetItem) return [];
    const seriesTarget = parseGuideSeriesTarget(targetItem);
    if (!seriesTarget) return [];
    try {
      const flowItem = findFlowItemByExternalId(targetItem.external_id);
      const allEps = await fetchGuideSeriesEpisodes(seriesTarget.seriesId, seriesTarget.kind);
      const included = filterIncludedGuideEpisodes(
        allEps,
        seriesTarget,
        {
          include_extras: targetItem.include_extras ?? flowItem?.include_extras,
          excluded_seasons: targetItem.excluded_seasons ?? flowItem?.excluded_seasons,
          excluded_episode_ids: targetItem.excluded_episode_ids ?? flowItem?.excluded_episode_ids,
        },
        false
      );
      if (included.length > 0) {
        const extIds = included.map((ep) => ep.external_id);
        // Optimistically notify any open GuideSeriesAccordion immediately
        window.dispatchEvent(
          new CustomEvent('progress-updated', {
            detail: { externalIds: extIds, completed: nextCompleted },
          })
        );
        await apiClient.post('/lists/progress/bulk-set-episodes', {
          external_ids: extIds,
          completed: nextCompleted,
          item_type: seriesTarget.kind === 'comic_volume' ? 'comic' : (targetItem.item_type || 'series'),
          title: targetItem.title || '',
        });
        // Re-dispatch after server commit so any accordion mounted mid-flight stays in sync
        window.dispatchEvent(
          new CustomEvent('progress-updated', {
            detail: { externalIds: extIds, completed: nextCompleted },
          })
        );
        return extIds;
      }
    } catch (epErr) {
      console.error('Failed to cascade series/comic progress:', epErr);
    }
    return [];
  };

  const handleToggleItemProgress = async (itemId: number | string, skipEpisodeCascade: boolean = false, skipUndoToast: boolean = false) => {
    if (!guide || !isSaved) return;

    if (typeof itemId === 'string' && itemId.startsWith('ext_')) {
      const parts = itemId.split('_');
      const extId = Number(parts[1]);
      const rawItemId = Number(parts[2]);
      if (previewExtension && previewExtension.id === extId && !extensions.some((e) => e.id === extId && e.is_active_for_me)) {
        return;
      }
      const targetExt = extensions.find((e) => e.id === extId);
      const targetItem = targetExt?.items?.find((it) => it.id === rawItemId);
      if (!targetItem) return;
      if (!skipEpisodeCascade && !skipUndoToast && targetItem.is_completed && partialDoneItems[String(itemId)]) {
        let prevSkippedMap: Record<string, boolean> = {};
        try { prevSkippedMap = JSON.parse(localStorage.getItem('pathd_guide_skipped_eps_v1') || '{}'); } catch {}
        setPartialDoneItems((prev) => ({ ...prev, [String(itemId)]: false }));
        try {
          const affectedIds = await cascadeSeriesOrComicProgress(targetItem, true);
          showUndoToast(
            language === 'es' ? 'Marcado como completado' : 'Marked as completed',
            async () => {
              setPartialDoneItems((prev) => ({ ...prev, [String(itemId)]: true }));
              const prevSkippedIds = affectedIds.filter((id) => Boolean(prevSkippedMap[id]));
              try { localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(prevSkippedMap)); } catch {}
              if (prevSkippedIds.length > 0) {
                try {
                  await apiClient.post('/lists/progress/bulk-set-episodes', {
                    external_ids: prevSkippedIds,
                    completed: false,
                    skipped: true,
                    item_type: targetItem.item_type || 'series',
                    title: targetItem.title || '',
                  });
                } catch {}
                window.dispatchEvent(
                  new CustomEvent('progress-updated', {
                    detail: { externalIds: prevSkippedIds, completed: false, skipped: true },
                  })
                );
              }
              window.dispatchEvent(new Event('library-updated'));
            },
            language
          );
          window.dispatchEvent(new Event('library-updated'));
        } catch {}
        return;
      }
      const nextCompleted = !targetItem.is_completed;
      if (nextCompleted) {
        setPartialDoneItems((prev) => (prev[String(itemId)] ? { ...prev, [String(itemId)]: false } : prev));
      }
      setExtensions((prev) =>
        prev.map((e) =>
          e.id === extId
            ? {
                ...e,
                items: e.items.map((it) =>
                  it.id === rawItemId
                    ? { ...it, is_completed: nextCompleted, is_skipped: nextCompleted ? false : it.is_skipped }
                    : it
                ),
              }
            : e
        )
      );
      try {
        await apiClient.post(`/additions/items/${rawItemId}/progress`, { is_completed: nextCompleted });
        if (!skipEpisodeCascade) {
          await cascadeSeriesOrComicProgress(targetItem, nextCompleted);
        }
        window.dispatchEvent(new Event('library-updated'));
      } catch {
        fetchGuideExtensions();
      }
      return;
    }

    const prevGuide = guide;
    const targetItem = (guide.items || []).find((it: any) => it.id === itemId);
    const prevCompleted = Boolean(targetItem?.is_completed);
    const nextCompleted = !prevCompleted;
    const prevSkipped = Boolean(targetItem?.is_skipped);

    if (!skipEpisodeCascade && !skipUndoToast && targetItem && prevCompleted && partialDoneItems[String(itemId)]) {
      let prevSkippedMap: Record<string, boolean> = {};
      try { prevSkippedMap = JSON.parse(localStorage.getItem('pathd_guide_skipped_eps_v1') || '{}'); } catch {}
      setPartialDoneItems((prev) => ({ ...prev, [String(itemId)]: false }));
      try {
        const affectedIds = await cascadeSeriesOrComicProgress(targetItem, true);
        showUndoToast(
          language === 'es' ? 'Marcado como completado' : 'Marked as completed',
          async () => {
            setPartialDoneItems((prev) => ({ ...prev, [String(itemId)]: true }));
            const prevSkippedIds = affectedIds.filter((id) => Boolean(prevSkippedMap[id]));
            try { localStorage.setItem('pathd_guide_skipped_eps_v1', JSON.stringify(prevSkippedMap)); } catch {}
            if (prevSkippedIds.length > 0) {
              try {
                await apiClient.post('/lists/progress/bulk-set-episodes', {
                  external_ids: prevSkippedIds,
                  completed: false,
                  skipped: true,
                  item_type: targetItem.item_type || 'series',
                  title: targetItem.title || '',
                });
              } catch {}
              window.dispatchEvent(
                new CustomEvent('progress-updated', {
                  detail: { externalIds: prevSkippedIds, completed: false, skipped: true },
                })
              );
            }
            window.dispatchEvent(new Event('library-updated'));
          },
          language
        );
        window.dispatchEvent(new Event('library-updated'));
      } catch {}
      return;
    }

    if (nextCompleted) {
      setPartialDoneItems((prev) => (prev[String(itemId)] ? { ...prev, [String(itemId)]: false } : prev));
    }

    // Optimistic update (0ms UI latency)
    setGuide((prev: any) => {
      if (!prev) return null;
      const updatedItems = (prev.items || []).map((item: any) =>
        item.id === itemId
          ? {
              ...item,
              is_completed: !item.is_completed,
              is_skipped: !item.is_completed ? false : item.is_skipped,
              already_consumed: !item.is_completed ? true : item.already_consumed
            }
          : item
      );
      return {
        ...prev,
        items: updatedItems,
        ...computeGuideCounts(updatedItems)
      };
    });

    try {
      const reqPromise = apiClient.post(`/lists/items/${itemId}/toggle`);

      if (!skipEpisodeCascade && !skipUndoToast) {
        showUndoToast(
          language === 'es'
            ? (nextCompleted ? 'Marcado como completado' : 'Desmarcado')
            : (nextCompleted ? 'Marked as completed' : 'Unmarked'),
          async () => {
            await reqPromise.catch(() => {});
            setGuide((prev: any) => {
              if (!prev) return null;
              const updatedItems = (prev.items || []).map((item: any) =>
                item.id === itemId
                  ? { ...item, is_completed: prevCompleted, is_skipped: prevSkipped }
                  : item
              );
              return { ...prev, items: updatedItems, ...computeGuideCounts(updatedItems) };
            });
            try {
              await apiClient.post(`/lists/items/${itemId}/toggle`);
              if (nextCompleted && prevSkipped) {
                await apiClient.post(`/lists/items/${itemId}/toggle-skip`);
              }
              if (!skipEpisodeCascade && targetItem) {
                await cascadeSeriesOrComicProgress(targetItem, prevCompleted);
              }
              window.dispatchEvent(new Event('library-updated'));
            } catch {}
          },
          language
        );
      }

      await reqPromise;

      // When user explicitly toggles a series/season/comic volume card, cascade completion to all included episodes/issues
      if (!skipEpisodeCascade && targetItem) {
        await cascadeSeriesOrComicProgress(targetItem, nextCompleted);
      }

      window.dispatchEvent(new Event('library-updated'));
    } catch (err: any) {
      setGuide(prevGuide);
      setErrorMsg(language === 'es' ? 'Error al actualizar el progreso.' : 'Failed to toggle item progress.');
    }
  };

  const handleToggleItemSkip = async (itemId: number | string, skipUndoToast: boolean = false) => {
    if (!guide || !isSaved) return;

    if (typeof itemId === 'string' && itemId.startsWith('ext_')) {
      const parts = itemId.split('_');
      const extId = Number(parts[1]);
      const rawItemId = Number(parts[2]);
      if (previewExtension && previewExtension.id === extId && !extensions.some((e) => e.id === extId && e.is_active_for_me)) {
        return;
      }
      const targetExt = extensions.find((e) => e.id === extId);
      const targetItem = targetExt?.items?.find((it) => it.id === rawItemId);
      if (!targetItem) return;
      const nextSkipped = !targetItem.is_skipped;
      setExtensions((prev) =>
        prev.map((e) =>
          e.id === extId
            ? {
                ...e,
                items: e.items.map((it) =>
                  it.id === rawItemId
                    ? { ...it, is_skipped: nextSkipped, is_completed: nextSkipped ? false : it.is_completed }
                    : it
                ),
              }
            : e
        )
      );
      try {
        await apiClient.post(`/additions/items/${rawItemId}/progress`, { is_skipped: nextSkipped });
        window.dispatchEvent(new Event('library-updated'));
      } catch {
        fetchGuideExtensions();
      }
      return;
    }

    const prevGuide = guide;
    const targetItem = (guide.items || []).find((it: any) => it.id === itemId);
    const prevCompleted = Boolean(targetItem?.is_completed);
    const prevSkipped = Boolean(targetItem?.is_skipped);
    const nextSkipped = !prevSkipped;

    if (nextSkipped) {
      setPartialDoneItems((prev) => (prev[String(itemId)] ? { ...prev, [String(itemId)]: false } : prev));
    }

    // Optimistic update (0ms UI latency)
    setGuide((prev: any) => {
      if (!prev) return null;
      const updatedItems = (prev.items || []).map((item: any) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          is_skipped: nextSkipped,
          is_completed: nextSkipped ? false : item.is_completed
        };
      });
      return {
        ...prev,
        items: updatedItems,
        ...computeGuideCounts(updatedItems)
      };
    });

    try {
      const reqPromise = apiClient.post(`/lists/items/${itemId}/toggle-skip`);
      if (!skipUndoToast) {
        showUndoToast(
          language === 'es'
            ? (nextSkipped ? 'Obra saltada' : 'Skip quitado')
            : (nextSkipped ? 'Item skipped' : 'Skip removed'),
          async () => {
            await reqPromise.catch(() => {});
            setGuide((prev: any) => {
              if (!prev) return null;
              const updatedItems = (prev.items || []).map((item: any) =>
                item.id === itemId
                  ? { ...item, is_skipped: prevSkipped, is_completed: prevCompleted }
                  : item
              );
              return { ...prev, items: updatedItems, ...computeGuideCounts(updatedItems) };
            });
            try {
              await apiClient.post(`/lists/items/${itemId}/toggle-skip`);
              if (nextSkipped && prevCompleted) {
                await apiClient.post(`/lists/items/${itemId}/toggle`);
              }
              window.dispatchEvent(new Event('library-updated'));
            } catch {}
          },
          language
        );
      }
      await reqPromise;
      window.dispatchEvent(new Event('library-updated'));
    } catch (err: any) {
      setGuide(prevGuide);
      setErrorMsg(language === 'es' ? 'Error al saltear la obra.' : 'Failed to toggle skip.');
    }
  };

  const handleMarkAlreadyConsumed = async () => {
    if (!guide || !isSaved || isMarkingConsumed) return;
    setIsMarkingConsumed(true);
    try {
      const res = await apiClient.post(`/lists/${guide.id}/mark-consumed`);
      const markedIds = new Set<number>(res.data?.marked_item_ids || []);
      const markedExtIds = new Set<number>(res.data?.marked_addition_item_ids || []);
      if (markedIds.size > 0) {
        setGuide((prev: any) => {
          if (!prev) return null;
          const updatedItems = (prev.items || []).map((item: any) =>
            markedIds.has(item.id)
              ? { ...item, is_completed: true, is_skipped: false }
              : item
          );
          return {
            ...prev,
            items: updatedItems,
            ...computeGuideCounts(updatedItems)
          };
        });
      }
      if (markedExtIds.size > 0) {
        setExtensions((prev) =>
          prev.map((e) => ({
            ...e,
            items: (e.items || []).map((it) =>
              markedExtIds.has(it.id)
                ? { ...it, is_completed: true, is_skipped: false }
                : it
            ),
          }))
        );
      }
      if (markedIds.size > 0 || markedExtIds.size > 0) {
        window.dispatchEvent(new Event('library-updated'));
      }
    } catch {
      setErrorMsg(language === 'es' ? 'Error al marcar las obras ya consumidas.' : 'Failed to mark already consumed items.');
    } finally {
      setIsMarkingConsumed(false);
    }
  };

  const handleBulkToggle = async (itemIds: Array<number | string>, completed: boolean) => {
    if (!guide || !isSaved || itemIds.length === 0) return;
    const extStringIds = itemIds.filter((x): x is string => typeof x === 'string' && x.startsWith('ext_'));
    const baseNumIds = itemIds.filter((x): x is number => typeof x === 'number');

    if (extStringIds.length > 0) {
      await Promise.all(
        extStringIds.map(async (sid) => {
          const [, extIdStr, rawIdStr] = sid.split('_');
          const extId = Number(extIdStr);
          const rawId = Number(rawIdStr);
          if (previewExtension && previewExtension.id === extId && !extensions.some((e) => e.id === extId && e.is_active_for_me)) {
            return;
          }
          const targetExt = extensions.find((e) => e.id === extId);
          const targetItem = targetExt?.items?.find((it) => it.id === rawId);
          try {
            await apiClient.post(`/additions/items/${rawId}/progress`, { is_completed: completed });
            if (targetItem) {
              await cascadeSeriesOrComicProgress(targetItem, completed);
            }
          } catch {
            // ignore individual error
          }
        })
      );
      await fetchGuideExtensions();
    }
    if (baseNumIds.length === 0) return;
    itemIds = baseNumIds;
    const prevGuide = guide;
    const targetBaseItems = (guide.items || []).filter((it: any) => baseNumIds.includes(it.id));

    // Optimistic update (0ms UI latency)
    setGuide((prev: any) => {
      if (!prev) return null;
      const idSet = new Set(itemIds);
      const updatedItems = (prev.items || []).map((item: any) =>
        idSet.has(item.id)
          ? { ...item, is_completed: completed, is_skipped: completed ? false : item.is_skipped }
          : item
      );
      return {
        ...prev,
        items: updatedItems,
        ...computeGuideCounts(updatedItems)
      };
    });

    try {
      const reqPromise = apiClient.post(`/lists/${guide.id}/items/bulk-toggle`, {
        item_ids: itemIds,
        completed
      });
      const prevMap = new Map<number, { is_completed: boolean; is_skipped: boolean }>(targetBaseItems.map((it: any) => [it.id, { is_completed: Boolean(it.is_completed), is_skipped: Boolean(it.is_skipped) }]));
      showUndoToast(
        language === 'es'
          ? (completed ? 'Sección marcada' : 'Sección desmarcada')
          : (completed ? 'Section marked' : 'Section unmarked'),
        async () => {
          await reqPromise.catch(() => {});
          setGuide(prevGuide);
          const toRevertCompleted = Array.from(prevMap.entries()).filter(([, s]) => s.is_completed).map(([id]) => id);
          const toRevertUncompleted = Array.from(prevMap.entries()).filter(([, s]) => !s.is_completed).map(([id]) => id);
          const toRevertSkipped = Array.from(prevMap.entries()).filter(([, s]) => s.is_skipped).map(([id]) => id);
          try {
            if (toRevertCompleted.length > 0) await apiClient.post(`/lists/${guide.id}/items/bulk-toggle`, { item_ids: toRevertCompleted, completed: true });
            if (toRevertUncompleted.length > 0) await apiClient.post(`/lists/${guide.id}/items/bulk-toggle`, { item_ids: toRevertUncompleted, completed: false });
            if (toRevertSkipped.length > 0) await apiClient.post(`/lists/${guide.id}/items/bulk-skip`, { item_ids: toRevertSkipped, skipped: true });
            window.dispatchEvent(new Event('library-updated'));
          } catch {}
        },
        language
      );
      await reqPromise;
      await Promise.all(
        targetBaseItems.map((it: any) => cascadeSeriesOrComicProgress(it, completed))
      );
      window.dispatchEvent(new Event('library-updated'));
    } catch (err: any) {
      setGuide(prevGuide);
      setErrorMsg(language === 'es' ? 'Error al actualizar el progreso.' : 'Failed to update bulk progress.');
    }
  };

  const handleBulkSkip = async (itemIds: Array<number | string>, skipped: boolean) => {
    if (!guide || !isSaved || itemIds.length === 0) return;
    const extStringIds = itemIds.filter((x): x is string => typeof x === 'string' && x.startsWith('ext_'));
    const baseNumIds = itemIds.filter((x): x is number => typeof x === 'number');

    if (extStringIds.length > 0) {
      await Promise.all(
        extStringIds.map(async (sid) => {
          const [, extIdStr, rawIdStr] = sid.split('_');
          const extId = Number(extIdStr);
          const rawId = Number(rawIdStr);
          if (previewExtension && previewExtension.id === extId && !extensions.some((e) => e.id === extId && e.is_active_for_me)) {
            return;
          }
          try {
            await apiClient.post(`/additions/items/${rawId}/progress`, { is_skipped: skipped });
          } catch {
            // ignore individual error
          }
        })
      );
      await fetchGuideExtensions();
    }
    if (baseNumIds.length === 0) return;
    itemIds = baseNumIds;
    const prevGuide = guide;

    // Optimistic update (0ms UI latency)
    setGuide((prev: any) => {
      if (!prev) return null;
      const idSet = new Set(itemIds);
      const updatedItems = (prev.items || []).map((item: any) =>
        idSet.has(item.id)
          ? { ...item, is_skipped: skipped, is_completed: skipped ? false : item.is_completed }
          : item
      );
      return {
        ...prev,
        items: updatedItems,
        ...computeGuideCounts(updatedItems)
      };
    });

    try {
      const targetSkipItems = (guide.items || []).filter((it: any) => baseNumIds.includes(it.id));
      const prevMap = new Map<number, { is_completed: boolean; is_skipped: boolean }>(targetSkipItems.map((it: any) => [it.id, { is_completed: Boolean(it.is_completed), is_skipped: Boolean(it.is_skipped) }]));
      const reqPromise = apiClient.post(`/lists/${guide.id}/items/bulk-skip`, {
        item_ids: itemIds,
        skipped
      });
      showUndoToast(
        language === 'es'
          ? (skipped ? 'Sección saltada' : 'Skip quitado')
          : (skipped ? 'Section skipped' : 'Skip removed'),
        async () => {
          await reqPromise.catch(() => {});
          setGuide(prevGuide);
          const toRevertSkipped = Array.from(prevMap.entries()).filter(([, s]) => s.is_skipped).map(([id]) => id);
          const toRevertUnskipped = Array.from(prevMap.entries()).filter(([, s]) => !s.is_skipped).map(([id]) => id);
          const toRevertCompleted = Array.from(prevMap.entries()).filter(([, s]) => s.is_completed).map(([id]) => id);
          try {
            if (toRevertSkipped.length > 0) await apiClient.post(`/lists/${guide.id}/items/bulk-skip`, { item_ids: toRevertSkipped, skipped: true });
            if (toRevertUnskipped.length > 0) await apiClient.post(`/lists/${guide.id}/items/bulk-skip`, { item_ids: toRevertUnskipped, skipped: false });
            if (toRevertCompleted.length > 0) await apiClient.post(`/lists/${guide.id}/items/bulk-toggle`, { item_ids: toRevertCompleted, completed: true });
            window.dispatchEvent(new Event('library-updated'));
          } catch {}
        },
        language
      );
      await reqPromise;
      window.dispatchEvent(new Event('library-updated'));
    } catch (err: any) {
      setGuide(prevGuide);
      setErrorMsg(language === 'es' ? 'Error al saltear los elementos.' : 'Failed to update bulk skip.');
    }
  };

  const renderSkipIconButton = (
    isSkipped: boolean,
    onClick: () => void,
    iconSize: number,
    title: string
  ) => {
    if (extComposer || previewExtension || !isSaved || guide?.visibility === 'draft') return null;
    return (
      <button
        type="button"
        className={`view-guide-progress-btn is-skip ${isSkipped ? 'is-active' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        title={title}
        aria-label={title}
      >
        <SkipForward size={iconSize} />
      </button>
    );
  };

  const renderTickButton = (
    isCompleted: boolean,
    onClick: () => void,
    iconSize: number,
    title: string,
    isPartialDone = false
  ) => {
    if (extComposer || previewExtension || !isSaved || guide?.visibility === 'draft') return null;
    return (
      <button
        type="button"
        className={`view-guide-progress-btn is-tick ${isPartialDone ? 'is-partial-done' : isCompleted ? 'is-active' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        title={title}
        aria-label={title}
      >
        <Check size={iconSize} strokeWidth={2.75} />
      </button>
    );
  };

  const renderProgressActions = ({
    isSkipped,
    onSkip,
    skipTitle,
    isCompleted,
    onToggle,
    toggleTitle,
    iconSize = 15,
    variant = 'header',
    isPartialDone = false,
  }: {
    isSkipped: boolean;
    onSkip: () => void;
    skipTitle: string;
    isCompleted: boolean;
    onToggle: () => void;
    toggleTitle: string;
    iconSize?: number;
    variant?: 'header' | 'item' | 'item-compact';
    isPartialDone?: boolean;
  }) => {
    if (extComposer || previewExtension || !isSaved || guide?.visibility === 'draft') return null;
    const variantClass = variant === 'item' ? 'is-item' : variant === 'item-compact' ? 'is-item is-compact' : '';
    return (
      <div className={`view-guide-progress-actions ${variantClass}`.trim()}>
        {renderSkipIconButton(isSkipped, onSkip, iconSize, skipTitle)}
        {renderTickButton(isCompleted, onToggle, iconSize, toggleTitle, isPartialDone && !isSkipped)}
      </div>
    );
  };

  const renderAlreadyConsumedBadge = (alreadyConsumed?: boolean) => {
    if (isSaved || extComposer || previewExtension || !currentUser || !alreadyConsumed) return null;
    return (
      <span
        title={language === 'es' ? 'Ya consumiste esta obra anteriormente' : 'You have already consumed this item'}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          alignSelf: 'center',
          gap: '0.28rem',
          fontSize: '0.7rem',
          fontWeight: 700,
          padding: '0.18rem 0.52rem',
          borderRadius: 99,
          background: 'rgba(34, 197, 94, 0.14)',
          color: '#22c55e',
          border: '1px solid rgba(34, 197, 94, 0.32)',
          whiteSpace: 'nowrap',
        }}
      >
        <Check size={11} strokeWidth={3} />
        <span>{language === 'es' ? 'Ya consumida' : 'Consumed'}</span>
      </span>
    );
  };

  const handleOpenItemDetails = (item: any) => {
    if (!item || String(item.external_id || '').startsWith('manual-')) return;
    const seriesTarget = parseGuideSeriesTarget(item);
    const isSeasonOrExtrasBundle =
      seriesTarget && (seriesTarget.kind === 'season' || seriesTarget.kind === 'extras');
    const targetType = item.item_type || 'movie';
    const rawExtId = isSeasonOrExtrasBundle ? seriesTarget.seriesId : item.external_id;
    const targetId = rawExtId || item.id;

    // Pass a clean media object (never guide ListItem fields like list_id, guide ListItem id, or is_completed)
    // so ItemDetailsModal opens the real work modal (with seasons/episodes, comic issues, shelf status, etc.)
    const cleanMediaItem: any = {
      item_type: targetType,
      external_id: rawExtId || undefined,
      title: isSeasonOrExtrasBundle
        ? String(item.title || '').replace(/\s*-\s*(Season|Temporada)\s+\d+$/i, '').replace(/\s*-\s*Extras$/i, '').trim() || item.title
        : item.title,
      image_url: item.image_url || undefined,
      release_date: item.release_date || undefined,
    };

    if (targetType && targetId) {
      navigate(`/item/${targetType}/${encodeURIComponent(String(targetId))}`, {
        state: { backgroundLocation: location, item: cleanMediaItem }
      });
    } else {
      setSelectedItem(cleanMediaItem);
    }
  };

  if (loading) {
    return (
      <div className="container view-guide-page" style={{ width: '100%', maxWidth: '640px', margin: '0 auto', padding: '2.5rem 1rem', textAlign: 'center' }}>
        <p>{language === 'es' ? 'Cargando guía...' : 'Loading guide...'}</p>
      </div>
    );
  }

  if (errorMsg || !guide) {
    return (
      <div className="container view-guide-page" style={{ width: '100%', maxWidth: '640px', margin: '0 auto', padding: '2.5rem 1rem', textAlign: 'center' }}>
        <button onClick={() => navigate(-1)} className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1.5rem' }}>
          <ArrowLeft size={16} /> {language === 'es' ? 'Volver' : 'Back'}
        </button>
        <div className="glass-card" style={{ padding: '2rem', borderColor: '#ef4444' }}>
          <p style={{ color: '#ef4444', margin: 0 }}>{errorMsg || (language === 'es' ? 'Guía no encontrada.' : 'Guide not found.')}</p>
        </div>
      </div>
    );
  }

  const startCreateExtension = () => {
    if (!isSaved) return;
    setPreviewExtension(null);
    setExtComposer({ mode: 'create' });
    setExtDraftTitle('');
    setExtDraftDesc('');
    setExtDraftVis('public');
    setExtDraftPatch(null);
    setIsRelocatingExt(false);
    setExtDraftItemsMap({});
    setExtError(null);
    tabStackRef.current = ['guide'];
    setCommunityTab('guide');
    const params = new URLSearchParams(window.location.search);
    params.delete('tab');
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    window.history.pushState({ ...(window.history.state || {}), extensionComposer: true }, '', nextUrl);
  };

  const startEditExtension = (ext: GuideExtension) => {
    setPreviewExtension(null);
    setExtComposer({ mode: 'edit', ext });
    setExtDraftTitle(ext.title || '');
    setExtDraftDesc(ext.description || '');
    setExtDraftVis((ext.visibility as any) || 'public');
    setExtDraftPatch(Array.isArray(ext.flow_patches) && ext.flow_patches.length > 0 ? ext.flow_patches[0] : null);
    setIsRelocatingExt(false);
    const nextMap: Record<string, InlineDraftItem> = {};
    for (const it of ext.items || []) {
      const k = String(it.id);
      nextMap[k] = {
        client_id: k,
        id: it.id,
        item_type: it.item_type,
        external_id: it.external_id,
        title: it.title,
        image_url: it.image_url,
        custom_notes: it.custom_notes,
        importance_rank: it.importance_rank,
        metadata_label: it.metadata_label,
      };
    }
    setExtDraftItemsMap(nextMap);
    setExtError(null);
    handleSelectCommunityTab('guide');
    if (!window.history.state?.extensionComposer) {
      window.history.pushState({ ...(window.history.state || {}), extensionComposer: true }, '', window.location.href);
    }
  };

  const cancelExtensionComposer = () => {
    setExtComposer(null);
    setExtDraftPatch(null);
    setIsRelocatingExt(false);
    setExtError(null);
    if (window.history.state?.extensionComposer) {
      window.history.back();
    }
  };

  const relocateExtensionPatch = (
    anchor_type: ExtensionFlowPatch['anchor_type'],
    anchor_id?: string | null,
    anchor_subblock_id?: string | null,
    anchor_fallback_label?: string | null,
    anchor_after_item_id?: number | string | null
  ) => {
    setExtDraftPatch((prev) =>
      prev
        ? {
            ...prev,
            anchor_type,
            anchor_id: anchor_id || null,
            anchor_subblock_id: anchor_subblock_id || null,
            anchor_after_item_id: anchor_after_item_id ?? null,
            anchor_fallback_label: anchor_fallback_label || null,
          }
        : prev
    );
    setIsRelocatingExt(false);
  };

  const pickExtensionLocation = (
    anchor_type: ExtensionFlowPatch['anchor_type'],
    elementType: 'section' | 'block' | 'subblock' | 'items',
    anchor_id?: string | null,
    anchor_subblock_id?: string | null,
    anchor_fallback_label?: string | null,
    anchor_after_item_id?: number | string | null,
    inheritedImportance?: number | null
  ) => {
    const baseImp = inheritedImportance ?? 3;
    setExtDraftPatch({
      id: genExtId('patch'),
      anchor_type,
      anchor_id: anchor_id || null,
      anchor_subblock_id: anchor_subblock_id || null,
      anchor_after_item_id: anchor_after_item_id ?? null,
      anchor_fallback_label: anchor_fallback_label || null,
      element: {
        id: genExtId(elementType),
        type: elementType,
        title: '',
        description: '',
        importance_rank: baseImp,
        items: [],
        subblocks: [],
        blocks:
          elementType === 'section'
            ? [{ id: genExtId('blk'), type: 'block', title: '', description: '', importance_rank: 3, items: [], subblocks: [] }]
            : undefined,
      },
    });
    setExtError(null);
  };

  const saveExtensionComposer = async () => {
    if (!guide || !extComposer) return;
    if (!extDraftTitle.trim()) {
      setExtError(language === 'es' ? 'Ingresa un título para la extensión.' : 'Please enter a title for the extension.');
      return;
    }
    if (!extDraftPatch) {
      setExtError(language === 'es' ? 'Elige primero una ubicación en la guía.' : 'Please pick a location in the guide first.');
      return;
    }

    const referencedKeys: string[] = [];
    const collectRefs = (arr?: any[]) => {
      for (const r of arr || []) {
        const k = String(typeof r === 'object' ? r.id : r);
        if (extDraftItemsMap[k] && !referencedKeys.includes(k)) referencedKeys.push(k);
      }
    };
    collectRefs(extDraftPatch.element.items);
    for (const s of extDraftPatch.element.subblocks || []) {
      collectRefs(s.items);
      collectRefs(s.after_items);
    }
    for (const b of extDraftPatch.element.blocks || []) {
      collectRefs(b.items);
      for (const s of b.subblocks || []) {
        collectRefs(s.items);
        collectRefs(s.after_items);
      }
    }

    if (referencedKeys.length === 0) {
      setExtError(language === 'es' ? 'Agrega al menos una obra a tu extensión.' : 'Add at least one item to your extension.');
      return;
    }

    const itemsPayload = referencedKeys.map((k, idx) => {
      const it = extDraftItemsMap[k];
      return {
        client_id: it.client_id,
        id: it.id,
        order_index: idx,
        item_type: it.item_type || 'custom',
        external_id: it.external_id || null,
        title: it.title,
        image_url: it.image_url || null,
        custom_notes: it.custom_notes || null,
        importance_rank: it.importance_rank || 3,
        metadata_label: it.metadata_label || null,
      };
    });

    setExtSaving(true);
    setExtError(null);
    try {
      let saved: GuideExtension;
      if (extComposer.mode === 'edit') {
        const res = await apiClient.put(`/additions/additions/${extComposer.ext.id}`, {
          title: extDraftTitle.trim(),
          description: extDraftDesc.trim() || null,
          visibility: extDraftVis,
          flow_patches: [extDraftPatch],
          items: itemsPayload,
        });
        saved = res.data;
      } else {
        const res = await apiClient.post(`/additions/lists/${guide.id}/additions`, {
          title: extDraftTitle.trim(),
          description: extDraftDesc.trim() || null,
          visibility: extDraftVis,
          flow_patches: [extDraftPatch],
          items: itemsPayload,
        });
        saved = res.data;
      }
      setExtComposer(null);
      setExtDraftPatch(null);
      if (window.history.state?.extensionComposer) {
        window.history.replaceState({ ...(window.history.state || {}), extensionComposer: false }, '', window.location.href);
      }
      setFocusedExtensionId(saved.id);
      await fetchGuideExtensions();
      fetchListDetails();
      handleSelectCommunityTab('extensions');
    } catch (err: any) {
      setExtError(
        err?.response?.data?.detail || (language === 'es' ? 'No se pudo guardar la extensión.' : 'Could not save extension.')
      );
    } finally {
      setExtSaving(false);
    }
  };

  const baseFlowList = getGuideFlow(guide);
  const editingExtId = extComposer?.mode === 'edit' ? extComposer.ext.id : null;
  const activeExtensions = extensions.filter((e) => e.is_active_for_me && e.id !== editingExtId);
  const docFlowList = extComposer
    ? baseFlowList
    : mergeGuideFlowWithExtensions(
        baseFlowList,
        activeExtensions,
        hiddenExtensionIds,
        previewExtension
      );
  const baseExternalIdsSet = new Set<string>(
    (guide.items || []).filter((i: any) => i.external_id).map((i: any) => `${i.item_type}:${i.external_id}`)
  );
  const extLookup = buildExtensionItemsLookup([
    ...activeExtensions,
    ...(previewExtension && !activeExtensions.some((e) => e.id === previewExtension.id) ? [previewExtension] : []),
  ]);
  const itemsList = [...(guide.items || []), ...Array.from(extLookup.values())];
  const itemsById = new Map<number | string, any>(itemsList.map((i: any) => [i.id, i]));
  const resolveFlowItem = (fi: any) => {
    if (!fi) return null;
    const direct = itemsById.get(fi.id) ?? itemsById.get(Number(fi.id)) ?? itemsById.get(String(fi.id));
    if (direct) return direct;
    return fi.title ? fi : null;
  };

  const getSectionItemIds = (sectionEl: any) => {
    const ids: number[] = [];
    const idx = docFlowList.findIndex((x: any) => x.id === sectionEl.id);
    if (idx === -1) return ids;
    for (let i = idx + 1; i < docFlowList.length; i++) {
      const el = docFlowList[i];
      if (el.type === 'section') break;
      if (el.type === 'block') {
        (el.items || []).forEach((item: any) => ids.push(item.id));
        (el.subblocks || []).forEach((sub: any) => {
          (sub.items || []).forEach((item: any) => ids.push(item.id));
          (sub.after_items || []).forEach((item: any) => ids.push(item.id));
        });
      }
    }
    return ids;
  };

  const getBlockItemIds = (blockEl: any) => {
    const ids: number[] = [];
    (blockEl.items || []).forEach((item: any) => ids.push(item.id));
    (blockEl.subblocks || []).forEach((sub: any) => {
      (sub.items || []).forEach((item: any) => ids.push(item.id));
      (sub.after_items || []).forEach((item: any) => ids.push(item.id));
    });
    return ids;
  };

  const getSubblockItemIds = (subblockEl: any) => {
    return (subblockEl.items || []).map((item: any) => item.id);
  };

  const canShowGuideImages = (() => {
    if (currentUser && guide && currentUser.id === guide.creator_id) {
      return getUserPlanTier(currentUser) !== 'free';
    }
    if ((guide as any)?.creator_plan_tier) {
      return (guide as any).creator_plan_tier !== 'free';
    }
    return true;
  })();

  const canShowGuideAccentColor = (() => {
    if (!guide) return false;
    const tier = String((guide as any)?.creator_plan_tier || '').toLowerCase();
    if (currentUser && guide.creator_id && currentUser.id === guide.creator_id) {
      return canCustomizeColor(currentUser);
    }
    if (tier) {
      return tier === 'premium' || tier === 'vip';
    }
    return false;
  })();

  const guideAccentTheme = getProfileTheme(
    (canShowGuideAccentColor && guide?.section_descriptions?.accent_color)
      ? guide.section_descriptions.accent_color
      : 'turquoise',
    isLight
  );
  const guideAccentCssVars = guideAccentTheme.cssVariables;

  return (
    <div className="container view-guide-page" style={{ ...(guideAccentCssVars || {}) }}>
      <style>{`:root, html, body { --scrollbar-thumb: color-mix(in srgb, ${guideAccentTheme.accent} 72%, transparent) !important; --scrollbar-thumb-hover: ${guideAccentTheme.accent} !important; }`}</style>
      {canShowGuideImages && guide.section_descriptions?.background_url && createPortal(
        <div
          className="guide-bg-image-layer"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 0,
            backgroundImage: `url(${guide.section_descriptions.background_url})`,
            backgroundSize: 'cover',
            backgroundPosition: resolveResponsivePosition(
              guide.section_descriptions?.background_position,
              typeof window !== 'undefined' && window.innerWidth <= 768
            ),
            backgroundAttachment: 'fixed',
            opacity: isLight ? 0.24 : 0.14,
            pointerEvents: 'none'
          }}
        />,
        document.body
      )}

      <div className="view-guide-card" style={{ display: 'flex', flexDirection: 'column', textAlign: 'left', position: 'relative', zIndex: 1, transform: 'none' }}>
        {!previewExtension && (
        <div className="view-guide-actions-bar">
          <div className="view-guide-actions-group">
            {currentUser && guide && currentUser.id === guide.creator_id && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (guide.can_edit) {
                      navigate(`/create?id=${guide.id}`);
                    } else {
                      setShowProModal(true);
                    }
                  }}
                  title={guide.can_edit ? (language === 'es' ? 'Editar guía' : 'Edit guide') : (language === 'es' ? 'Guía en modo solo lectura (Pasa a Premium para editar)' : 'Read-only guide (Upgrade to Premium to edit)')}
                  style={{
                    background: guide.can_edit ? 'var(--bg-secondary)' : 'rgba(245, 158, 11, 0.15)',
                    border: guide.can_edit ? '1px solid var(--border-color)' : '1px solid rgba(245, 158, 11, 0.4)',
                    color: guide.can_edit ? 'var(--text-secondary)' : '#f59e0b',
                    borderRadius: '50%',
                    width: '40px',
                    height: '40px',
                    minWidth: '40px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    flexShrink: 0
                  }}
                  onMouseEnter={(e) => {
                    (e.currentTarget as HTMLElement).style.color = guide.can_edit ? 'var(--accent-primary)' : '#f59e0b';
                    (e.currentTarget as HTMLElement).style.borderColor = guide.can_edit ? 'var(--accent-primary)' : '#f59e0b';
                    (e.currentTarget as HTMLElement).style.background = guide.can_edit ? 'rgba(124, 58, 237, 0.1)' : 'rgba(245, 158, 11, 0.25)';
                  }}
                  onMouseLeave={(e) => {
                    (e.currentTarget as HTMLElement).style.color = guide.can_edit ? 'var(--text-secondary)' : '#f59e0b';
                    (e.currentTarget as HTMLElement).style.borderColor = guide.can_edit ? 'var(--border-color)' : 'rgba(245, 158, 11, 0.4)';
                    (e.currentTarget as HTMLElement).style.background = guide.can_edit ? 'var(--bg-secondary)' : 'rgba(245, 158, 11, 0.15)';
                  }}
                >
                  {guide.can_edit ? <Pencil size={17} /> : <Lock size={17} />}
                </button>
                <button
                  type="button"
                  onClick={() => setShowDeleteGuideConfirm(true)}
                  title={language === 'es' ? 'Eliminar guía' : 'Delete guide'}
                  aria-label={language === 'es' ? 'Eliminar guía' : 'Delete guide'}
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid rgba(239, 68, 68, 0.28)',
                    color: '#ef4444',
                    borderRadius: '50%',
                    width: '40px',
                    height: '40px',
                    minWidth: '40px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    flexShrink: 0
                  }}
                  onMouseEnter={(e) => {
                    (e.currentTarget as HTMLElement).style.borderColor = '#ef4444';
                    (e.currentTarget as HTMLElement).style.background = 'rgba(239, 68, 68, 0.14)';
                  }}
                  onMouseLeave={(e) => {
                    (e.currentTarget as HTMLElement).style.borderColor = 'rgba(239, 68, 68, 0.28)';
                    (e.currentTarget as HTMLElement).style.background = 'var(--bg-secondary)';
                  }}
                >
                  <Trash2 size={17} />
                </button>
              </>
            )}
          </div>

          <div className="view-guide-actions-group">
            {currentUser && guide && currentUser.id !== guide.creator_id && (
              <button
                type="button"
                onClick={handleReportGuide}
                title={language === 'es' ? 'Reportar guía' : 'Report guide'}
                aria-label={language === 'es' ? 'Reportar guía' : 'Report guide'}
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-secondary)',
                  width: '40px',
                  height: '40px',
                  minWidth: '40px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                  flexShrink: 0
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.color = '#f59e0b';
                  (e.currentTarget as HTMLElement).style.borderColor = '#f59e0b';
                  (e.currentTarget as HTMLElement).style.background = 'rgba(245, 158, 11, 0.12)';
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.color = 'var(--text-secondary)';
                  (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-color)';
                  (e.currentTarget as HTMLElement).style.background = 'var(--bg-secondary)';
                }}
              >
                <Flag size={17} />
              </button>
            )}
            {guide.visibility !== 'private' && guide.visibility !== 'draft' && (
              <button
                type="button"
                onClick={handleShareGuideClick}
                title={language === 'es' ? 'Compartir guía' : 'Share guide'}
                aria-label={language === 'es' ? 'Compartir guía' : 'Share guide'}
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-secondary)',
                  width: '40px',
                  height: '40px',
                  minWidth: '40px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                  flexShrink: 0
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.color = 'var(--accent-primary)';
                  (e.currentTarget as HTMLElement).style.borderColor = 'var(--accent-primary)';
                  (e.currentTarget as HTMLElement).style.background = 'color-mix(in srgb, var(--accent-primary) 12%, transparent)';
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.color = 'var(--text-secondary)';
                  (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-color)';
                  (e.currentTarget as HTMLElement).style.background = 'var(--bg-secondary)';
                }}
              >
                <Share2 size={18} />
              </button>
            )}
            <button
              type="button"
              onClick={() => handleToggleSaveGuide(false)}
              disabled={isTogglingSave}
              title={isSaved ? (language === 'es' ? 'Quitar de guardadas' : 'Remove from saved') : (language === 'es' ? 'Guardar guía' : 'Save guide')}
              aria-label={isSaved ? (language === 'es' ? 'Quitar de guardadas' : 'Remove from saved') : (language === 'es' ? 'Guardar guía' : 'Save guide')}
              aria-pressed={isSaved}
              style={{
                background: isSaved ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                border: isSaved ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                color: isSaved ? 'var(--accent-text, #0f172a)' : 'var(--text-secondary)',
                borderRadius: '50%',
                width: '40px',
                height: '40px',
                minWidth: '40px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                boxShadow: isSaved ? '0 0 14px color-mix(in srgb, var(--accent-primary) 45%, transparent)' : 'none',
                flexShrink: 0
              }}
              onMouseEnter={(e) => {
                if (!isSaved) {
                  (e.currentTarget as HTMLElement).style.color = 'var(--accent-primary)';
                  (e.currentTarget as HTMLElement).style.borderColor = 'var(--accent-primary)';
                  (e.currentTarget as HTMLElement).style.background = 'color-mix(in srgb, var(--accent-primary) 12%, transparent)';
                }
              }}
              onMouseLeave={(e) => {
                if (!isSaved) {
                  (e.currentTarget as HTMLElement).style.color = 'var(--text-secondary)';
                  (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-color)';
                  (e.currentTarget as HTMLElement).style.background = 'var(--bg-secondary)';
                }
              }}
            >
              {isSaved ? <Bookmark size={20} fill="currentColor" /> : <BookmarkPlus size={20} />}
            </button>
          </div>
        </div>
        )}
        {!previewExtension && guide.visibility === 'draft' && (
          <div
            style={{
              background: 'rgba(245, 158, 11, 0.12)',
              border: '1px solid rgba(245, 158, 11, 0.42)',
              borderRadius: '12px',
              padding: '0.7rem 0.9rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.2rem',
              backdropFilter: 'blur(8px)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.9rem', fontWeight: 700, color: '#f59e0b' }}>
              <EyeOff size={16} color="#f59e0b" style={{ flexShrink: 0 }} />
              <span>{language === 'es' ? 'Borrador sin publicar' : 'Unpublished draft'}</span>
            </span>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
              {language === 'es'
                ? 'Esta guía aún no está publicada. Publicala desde el editor para tener el seguimiento desde Inicio.'
                : 'This guide is not published yet. Publish it from the editor to track your progress from Home.'}
            </span>
          </div>
        )}
        {canShowGuideImages && guide.section_descriptions?.banner_url && (
          <div className="guide-banner-image-layer" style={{ width: '100%', aspectRatio: '3 / 1', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
            <img src={guide.section_descriptions.banner_url} alt={guide.title} decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: guide.section_descriptions?.banner_position || '50% 50%' }} />
          </div>
        )}
        <div className="view-guide-header">
          <h1 className="view-guide-title" style={{ margin: 0, fontWeight: 800 }}>
              {tGuide(guide.title)}
              {(() => {
                const sampleText = [
                  guide.title,
                  guide.description,
                  ...getGuideFlow(guide).flatMap((el: any) => [
                    el.title,
                    el.description,
                    ...(el.subblocks || []).flatMap((s: any) => [s.title, s.description])
                  ])
                ].filter(Boolean).join(' ');
                return isGuideTranslated || shouldShowTranslateButton(sampleText, language);
              })() && (
                <button
                  type="button"
                  onClick={handleTranslateGuide}
                  disabled={isTranslatingGuide}
                  className="btn-secondary"
                  style={{
                    padding: '0.25rem 0.65rem',
                    fontSize: '0.78rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    marginLeft: '0.65rem',
                    verticalAlign: 'middle',
                    color: isGuideTranslated ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    borderColor: isGuideTranslated ? 'var(--accent-primary)' : undefined
                  }}
                >
                  <Languages size={14} />
                  {isTranslatingGuide
                    ? (language === 'es' ? 'Traduciendo...' : 'Translating...')
                    : isGuideTranslated
                      ? (language === 'es' ? 'Ver original' : 'Show original')
                      : (language === 'es' ? 'Traducir' : 'Translate')}
                </button>
              )}
            </h1>

          {guide.description && (
            <p style={{ color: 'var(--text-secondary)', fontSize: '1.05rem', margin: 0, fontStyle: 'italic', lineHeight: '1.4', width: '100%' }}>
              {tGuide(guide.description)}
            </p>
          )}
          
          {/* Creator Author Pill + Average Rating */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.2rem', flexWrap: 'wrap', width: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              {language === 'es' ? 'Creada por' : 'Created by'}
            </span>
            <div
              onClick={() => {
                const target = guide.creator_username || guide.creator_id;
                if (target) navigate(`/user/${encodeURIComponent(String(target))}`);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.2rem 0.65rem 0.2rem 0.3rem',
                background: 'var(--bg-secondary)',
                borderRadius: '20px',
                border: '1px solid var(--border-color)',
                cursor: guide.creator_id ? 'pointer' : 'default',
                transition: 'all 0.2s ease'
              }}
              onMouseEnter={(e) => { if (guide.creator_id) { e.currentTarget.style.borderColor = 'var(--accent-primary)'; e.currentTarget.style.background = 'rgba(255,255,255,0.06)'; } }}
              onMouseLeave={(e) => { if (guide.creator_id) { e.currentTarget.style.borderColor = 'var(--border-color)'; e.currentTarget.style.background = 'var(--bg-secondary)'; } }}
              title={language === 'es' ? 'Ver perfil del creador' : 'View creator profile'}
            >
              {guide.creator_photo_url ? (
                <img
                  src={guide.creator_photo_url}
                  alt={guide.creator_username}
                  style={{
                    width: '22px',
                    height: '22px',
                    borderRadius: '50%',
                    objectFit: 'cover',
                    flexShrink: 0
                  }}
                />
              ) : (
                <div style={{
                  width: '22px',
                  height: '22px',
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  flexShrink: 0
                }}>
                  {(guide.creator_username || 'U')[0].toUpperCase()}
                </div>
              )}
              <span style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {guide.creator_username}
              </span>
            </div>
            </div>
            <div
              onClick={() => handleSelectCommunityTab('reviews')}
              title={language === 'es' ? 'Ver reseñas' : 'View reviews'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.2rem 0.65rem',
                background: 'var(--bg-secondary)',
                borderRadius: '20px',
                border: '1px solid var(--border-color)',
                cursor: 'pointer'
              }}
            >
              <Star size={14} fill={averageRating ? '#f59e0b' : 'none'} color={averageRating ? '#f59e0b' : 'var(--text-muted)'} />
              <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {averageRating !== null ? averageRating.toFixed(1) : '-'}
              </span>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                ({totalRatings} {totalRatings === 1 ? (language === 'es' ? 'voto' : 'vote') : (language === 'es' ? 'votos' : 'votes')})
              </span>
            </div>
          </div>
        </div>

        {!previewExtension && !extComposer && (
        <div className="view-guide-stats-grid">
          <div style={{ minWidth: 0 }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Progreso completado:' : 'Completed Progress:'}</span>
            <h4 style={{ margin: '0.25rem 0 0 0', fontSize: '1.35rem', fontWeight: 700 }}>
              {guideProgressStats.completed_count} / {Math.max(0, guideProgressStats.total_count - (guideProgressStats.skipped_count || 0))} ({guideProgressStats.progress_percentage}%)
            </h4>
            {(guideProgressStats.skipped_count || 0) > 0 && (
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.2rem' }}>
                {guideProgressStats.skipped_count} {guideProgressStats.skipped_count === 1 ? (language === 'es' ? 'salteado' : 'skipped') : (language === 'es' ? 'salteados' : 'skipped')}
              </span>
            )}
          </div>
          {currentUser && currentUser.id !== guide?.creator_id && (
          <div className="view-guide-review-box" style={{ minWidth: 0 }}>
            {/* Interactive Half-Star Rating & Review Box (matches media items) */}
            <div style={{ minWidth: 0, width: '100%' }}>
              <RootReviewEditor
                initialRating={userRating || 0}
                initialReview={userReviewText}
                initialIsSpoiler={userReviewIsSpoiler}
                onSave={handleSaveGuideReview}
                onDelete={handleDeleteGuideReview}
                hasExistingReview={myGuideReviewId !== null || (userRating !== null && userRating > 0)}
                isSaving={isSavingRating}
                isItemTracked={true}
                isEpisode={false}
                user={currentUser}
                language={language}
                reviewPlaceholder={
                  language === 'es'
                    ? 'Escribe una reseña sobre esta guía (opcional)...'
                    : 'Write a review about this guide (optional)...'
                }
              />
            </div>
          </div>
          )}
        </div>
        )}

        {!previewExtension && (
          <GuideMediaTypeBar
            mediaTypeCounts={guideMediaTypeCounts}
            language={language}
            variant="full"
          />
        )}

        {/* Main Guide / Reviews / Comments Tabs */}
        {!previewExtension && !extComposer && (
        <div
          className="view-guide-tabs"
          onMouseLeave={() => moveCommunityTabIndicator(communityTab)}
          style={{ position: 'relative', display: 'flex', alignItems: 'center', borderBottom: '1px solid var(--border-color)', marginTop: '0.25rem' }}
        >
          <button
            ref={(el) => { communityTabRefs.current.guide = el; }}
            type="button"
            className={`view-guide-tab-btn${communityTab === 'guide' ? ' active' : ''}`}
            aria-label={language === 'es' ? 'Guía' : 'Guide'}
            title={language === 'es' ? 'Guía' : 'Guide'}
            onClick={() => handleSelectCommunityTab('guide')}
            onMouseEnter={() => moveCommunityTabIndicator('guide')}
            style={{
              background: 'transparent',
              border: 'none',
              padding: '0 0 0.75rem 0',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              cursor: 'pointer',
              color: communityTab === 'guide' ? 'var(--accent-primary)' : 'var(--text-secondary)',
              fontWeight: 700,
              whiteSpace: 'nowrap',
              transition: 'color 0.15s ease'
            }}
          >
            <BookOpen size={17} color={communityTab === 'guide' ? 'var(--accent-primary)' : 'var(--text-secondary)'} />
            <span className="view-guide-tab-label">{language === 'es' ? 'Guía' : 'Guide'}</span>
          </button>
          <button
            ref={(el) => { communityTabRefs.current.extensions = el; }}
            type="button"
            className={`view-guide-tab-btn${communityTab === 'extensions' ? ' active' : ''}`}
            aria-label={language === 'es' ? 'Extensiones' : 'Extensions'}
            title={language === 'es' ? 'Extensiones' : 'Extensions'}
            onClick={() => handleSelectCommunityTab('extensions')}
            onMouseEnter={() => moveCommunityTabIndicator('extensions')}
            style={{
              background: 'transparent',
              border: 'none',
              padding: '0 0 0.75rem 0',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              cursor: 'pointer',
              color: communityTab === 'extensions' ? 'var(--accent-primary)' : 'var(--text-secondary)',
              fontWeight: 700,
              whiteSpace: 'nowrap',
              transition: 'color 0.15s ease'
            }}
          >
            <Puzzle size={17} color={communityTab === 'extensions' ? 'var(--accent-primary)' : 'var(--text-secondary)'} />
            <span className="view-guide-tab-label">{language === 'es' ? 'Extensiones' : 'Extensions'} ({extensions.filter((e) => e.visibility === 'public').length})</span>
          </button>
          <button
            ref={(el) => { communityTabRefs.current.reviews = el; }}
            type="button"
            className={`view-guide-tab-btn${communityTab === 'reviews' ? ' active' : ''}`}
            aria-label={language === 'es' ? 'Reseñas' : 'Reviews'}
            title={language === 'es' ? 'Reseñas' : 'Reviews'}
            onClick={() => handleSelectCommunityTab('reviews')}
            onMouseEnter={() => moveCommunityTabIndicator('reviews')}
            style={{
              background: 'transparent',
              border: 'none',
              padding: '0 0 0.75rem 0',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              cursor: 'pointer',
              color: communityTab === 'reviews' ? 'var(--accent-primary)' : 'var(--text-secondary)',
              fontWeight: 700,
              whiteSpace: 'nowrap',
              transition: 'color 0.15s ease'
            }}
          >
            <Star size={17} color={communityTab === 'reviews' ? 'var(--accent-primary)' : 'var(--text-secondary)'} fill={communityTab === 'reviews' ? 'var(--accent-primary)' : 'none'} />
            <span className="view-guide-tab-label">{language === 'es' ? 'Reseñas' : 'Reviews'} ({guideReviews.length})</span>
          </button>
          <button
            ref={(el) => { communityTabRefs.current.comments = el; }}
            type="button"
            className={`view-guide-tab-btn${communityTab === 'comments' ? ' active' : ''}`}
            aria-label={language === 'es' ? 'Comentarios' : 'Comments'}
            title={language === 'es' ? 'Comentarios' : 'Comments'}
            onClick={() => handleSelectCommunityTab('comments')}
            onMouseEnter={() => moveCommunityTabIndicator('comments')}
            style={{
              background: 'transparent',
              border: 'none',
              padding: '0 0 0.75rem 0',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              cursor: 'pointer',
              color: communityTab === 'comments' ? 'var(--accent-primary)' : 'var(--text-secondary)',
              fontWeight: 700,
              whiteSpace: 'nowrap',
              transition: 'color 0.15s ease'
            }}
          >
            <MessageSquare size={17} color={communityTab === 'comments' ? 'var(--accent-primary)' : 'var(--text-secondary)'} />
            <span className="view-guide-tab-label">{language === 'es' ? 'Comentarios' : 'Comments'} ({comments.length})</span>
          </button>
          <div
            ref={communityTabIndicatorRef}
            style={{
              position: 'absolute',
              bottom: '-1px',
              left: 0,
              width: 0,
              height: '2px',
              background: 'var(--accent-primary)',
              opacity: 0,
              transition: 'transform 0.16s cubic-bezier(0.2, 0, 0, 1), width 0.16s cubic-bezier(0.2, 0, 0, 1), opacity 0.12s ease',
              pointerEvents: 'none',
              willChange: 'transform, width'
            }}
          />
        </div>
        )}

        {communityTab === 'guide' ? (
        <>
        {/* Inline Extension Composer Top Bar */}
        {extComposer && (
          <InlineExtensionTopBar
            isEditMode={extComposer.mode === 'edit'}
            title={extDraftTitle}
            setTitle={setExtDraftTitle}
            description={extDraftDesc}
            setDescription={setExtDraftDesc}
            visibility={extDraftVis}
            setVisibility={setExtDraftVis}
            canUsePrivateVisibility={canCreatePrivateGuides(currentUser) || Boolean(currentUser?.is_admin)}
            onRequestPremium={() => setShowProModal(true)}
            isPrivateLocked={Boolean(
              extComposer.mode === 'edit' &&
              (extComposer.ext.visibility === 'public' || extComposer.ext.visibility === 'unlisted') &&
              (extComposer.ext.external_active_adopters_count || 0) > 0
            )}
            externalAdoptersCount={extComposer.mode === 'edit' ? extComposer.ext.external_active_adopters_count || 0 : 0}
            patch={extDraftPatch}
            isRelocating={isRelocatingExt}
            onToggleRelocate={() => setIsRelocatingExt((v) => !v)}
            saving={extSaving}
            errorMsg={extError}
            onSave={saveExtensionComposer}
            onCancel={cancelExtensionComposer}
          />
        )}

        {/* Preview Extension Floating Bar (always at top of screen) */}
        {previewExtension &&
          createPortal(
            <div
              className="ext-composer-floating-bar"
              style={{
                position: 'fixed',
                top: '0.75rem',
                zIndex: 950,
                padding: '0.85rem 1.05rem',
                borderRadius: 16,
                background: 'color-mix(in srgb, var(--bg-secondary) 94%, transparent)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)',
                border: '1.5px solid var(--accent-primary)',
                boxShadow: '0 12px 34px rgba(0, 0, 0, 0.45)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem', flexWrap: 'wrap', minWidth: 0, flex: '1 1 220px' }}>
                <Eye size={16} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                  <span>
                    {language === 'es' ? 'Vista previa de la extensión' : 'Previewing extension'}{' '}
                    <strong>{previewExtension.title}</strong>{' '}
                    {language === 'es' ? 'de' : 'by'}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    {previewExtension.user_photo_url ? (
                      <img
                        src={previewExtension.user_photo_url}
                        alt={previewExtension.username}
                        style={{ width: 20, height: 20, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                      />
                    ) : (
                      <span
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: '50%',
                          background: 'var(--bg-tertiary)',
                          color: 'var(--text-primary)',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {(previewExtension.username || 'U')[0].toUpperCase()}
                      </span>
                    )}
                    <AuthorUsername username={previewExtension.username} />
                  </span>
                </span>
              </div>
              <div className="ext-preview-actions" style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setPreviewExtension(null);
                    handleSelectCommunityTab('extensions');
                  }}
                  style={{ fontSize: '0.8rem', padding: '0.38rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                >
                  {language === 'es' ? 'Salir de vista previa' : 'Exit preview'}
                </button>
                {!previewExtension.is_adopted && (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={async () => {
                      if (!isAuthenticated) {
                        navigate(`/login?next=/guide/${guide.id}?tab=extensions&extension=${previewExtension.id}`);
                        return;
                      }
                      try {
                        await apiClient.post(`/additions/additions/${previewExtension.id}/adopt`, {});
                        setPreviewExtension(null);
                        await fetchGuideExtensions(true);
                        fetchListDetails();
                      } catch (err: any) {
                        const detail = err?.response?.data?.detail;
                        if (err?.response?.status === 409 && detail?.code === 'EXTENSION_LIMIT_REACHED') {
                          setPreviewReplacePrompt({
                            targetExt: previewExtension,
                            activeId: detail.active_addition_id,
                            activeTitle: detail.active_addition_title,
                          });
                        } else {
                          handleSelectCommunityTab('extensions');
                        }
                      }
                    }}
                    style={{ fontSize: '0.8rem', padding: '0.38rem 0.82rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                  >
                    {language === 'es' ? 'Agregar a mi seguimiento' : 'Add to tracking'}
                  </button>
                )}
              </div>
            </div>,
            document.body
          )}

        {/* Active Extensions Quick Chips Bar (1-click hide or remove) */}
        {!previewExtension && activeExtensions.length > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              flexWrap: 'wrap',
              marginBottom: '0.85rem',
              padding: '0.55rem 0.75rem',
              borderRadius: 12,
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
            }}
          >
            <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', marginRight: '0.2rem' }}>
              <Puzzle size={13} style={{ color: 'var(--accent-primary)' }} />
              {language === 'es' ? 'Extensiones activas:' : 'Active extensions:'}
            </span>
            {activeExtensions.map((ext) => {
              const isHidden = hiddenExtensionIds.has(ext.id);
              return (
                <span
                  key={ext.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.22rem 0.55rem',
                    borderRadius: 99,
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    background: isHidden ? 'var(--bg-tertiary)' : 'rgba(var(--accent-rgb, 99, 102, 241), 0.14)',
                    color: isHidden ? 'var(--text-secondary)' : 'var(--accent-primary)',
                    border: '1px solid var(--border-color)',
                    opacity: isHidden ? 0.7 : 1,
                  }}
                >
                  <span>{ext.title}</span>
                  <button
                    type="button"
                    title={isHidden ? (language === 'es' ? 'Mostrar en la guía' : 'Show in guide') : (language === 'es' ? 'Ocultar temporalmente' : 'Temporarily hide')}
                    onClick={() =>
                      setHiddenExtensionIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(ext.id)) next.delete(ext.id);
                        else next.add(ext.id);
                        return next;
                      })
                    }
                    style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 1, display: 'inline-flex' }}
                  >
                    {isHidden ? <EyeOff size={12} /> : <Eye size={12} />}
                  </button>
                  <button
                    type="button"
                    title={language === 'es' ? 'Quitar extensión de mi seguimiento' : 'Remove extension from tracking'}
                    onClick={async () => {
                      try {
                        await apiClient.delete(`/additions/additions/${ext.id}/adopt`);
                        await fetchGuideExtensions();
                        fetchListDetails();
                      } catch {
                        // ignore
                      }
                    }}
                    style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: 1, display: 'inline-flex' }}
                  >
                    <X size={12} />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        {/* Importance Filters & Next Pending Shortcut */}
        {!previewExtension && !extComposer && (
        <div className="view-guide-filters-row">
          <div className="view-guide-filters-pills">
            {[
              { value: null, label: language === 'es' ? 'Todos' : 'All' },
              { value: 5, label: language === 'es' ? 'Esencial' : 'Essential' },
              { value: 4, label: language === 'es' ? 'Importante' : 'Important' },
              { value: 3, label: language === 'es' ? 'Recomendado' : 'Recommended' },
              { value: 2, label: language === 'es' ? 'Opcional' : 'Optional' },
              { value: 1, label: language === 'es' ? 'Extra' : 'Extra' }
            ].map(opt => {
              const active = minImportanceFilter === opt.value;
              const impStyle = opt.value ? getGuideImportanceStyle(opt.value, language, isLight) : null;
              const tabColor = impStyle ? impStyle.color : 'var(--accent-primary)';
              const tabText = opt.value === null
                ? 'var(--accent-text, #ffffff)'
                : (!isLight && (opt.value === 1 || opt.value === 2 || opt.value === 4 || opt.value === 5) ? '#0f172a' : '#ffffff');
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  onClick={() => setMinImportanceFilter(opt.value)}
                  className={`profile-category-tab ${active ? 'selected' : ''}`}
                  style={{
                    padding: '0.28rem 0.75rem',
                    borderRadius: '999px',
                    fontSize: '0.78rem',
                    fontWeight: active ? 600 : 500,
                    background: active ? tabColor : 'transparent',
                    '--tab-color': tabColor,
                    '--tab-text': tabText,
                    boxShadow: active && impStyle?.glow ? impStyle.glow : undefined
                  } as React.CSSProperties}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {isSaved && itemsList.some((i: any) => !i.is_completed && !i.is_skipped) && (
            <button
              type="button"
              onClick={() => {
                // Find first pending item in docFlow order (respecting current importance filter)
                let nextPendingId: number | null = null;
                let parentIdsToExpand: string[] = [];
                if (docFlowList.length > 0) {
                  let currentSecId: string | null = null;
                  for (const el of docFlowList) {
                    if (el.type === 'section') {
                      currentSecId = el.id;
                    } else if (el.type === 'block') {
                      for (const bi of (el.items || [])) {
                        const fullItem = itemsById.get(bi.id);
                        if (fullItem && !fullItem.is_completed && !fullItem.is_skipped) {
                          const rank = bi.importance_rank ?? fullItem.importance_rank ?? fullItem.inherited_importance_rank ?? el.importance_rank ?? 0;
                          if (minImportanceFilter === null || rank >= minImportanceFilter) {
                            nextPendingId = fullItem.id;
                            parentIdsToExpand = [currentSecId, el.id].filter(Boolean) as string[];
                            break;
                          }
                        }
                      }
                      if (nextPendingId !== null) break;
                      for (const sub of (el.subblocks || [])) {
                        for (const si of (sub.items || [])) {
                          const fullItem = itemsById.get(si.id);
                          if (fullItem && !fullItem.is_completed && !fullItem.is_skipped) {
                            const rank = si.importance_rank ?? fullItem.importance_rank ?? fullItem.inherited_importance_rank ?? sub.importance_rank ?? el.importance_rank ?? 0;
                            if (minImportanceFilter === null || rank >= minImportanceFilter) {
                              nextPendingId = fullItem.id;
                              parentIdsToExpand = [currentSecId, el.id, sub.id].filter(Boolean) as string[];
                              break;
                            }
                          }
                        }
                        if (nextPendingId !== null) break;
                        for (const ai of (sub.after_items || [])) {
                          const fullItem = itemsById.get(ai.id);
                          if (fullItem && !fullItem.is_completed && !fullItem.is_skipped) {
                            const rank = ai.importance_rank ?? fullItem.importance_rank ?? fullItem.inherited_importance_rank ?? el.importance_rank ?? 0;
                            if (minImportanceFilter === null || rank >= minImportanceFilter) {
                              nextPendingId = fullItem.id;
                              parentIdsToExpand = [currentSecId, el.id].filter(Boolean) as string[];
                              break;
                            }
                          }
                        }
                        if (nextPendingId !== null) break;
                      }
                      if (nextPendingId !== null) break;
                    }
                  }
                }
                if (nextPendingId === null) {
                  const fallback = itemsList.find((i: any) => !i.is_completed && !i.is_skipped);
                  nextPendingId = fallback ? fallback.id : null;
                }
                if (nextPendingId !== null) {
                  if (parentIdsToExpand.length > 0) {
                    setCollapsedNodes(prev => {
                      const next = { ...prev };
                      parentIdsToExpand.forEach(pid => { next[pid] = false; });
                      return next;
                    });
                  }
                  const targetId = nextPendingId;
                  setTimeout(() => {
                    const domEl = document.querySelector(`[data-guide-item-id="${targetId}"]`) as HTMLElement | null;
                    if (domEl) {
                      domEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      domEl.style.transition = 'box-shadow 0.4s ease';
                      domEl.style.boxShadow = '0 0 0 2px var(--accent-primary)';
                      setTimeout(() => { domEl.style.boxShadow = 'none'; }, 1600);
                    }
                  }, 60);
                }
              }}
              className="btn-secondary view-guide-next-pending-btn"
              style={{ fontSize: '0.78rem', padding: '0.3rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <ArrowDownCircle size={14} />
              {language === 'es' ? 'Ir al siguiente pendiente' : 'Jump to next pending'}
            </button>
          )}
        </div>
        )}

        {/* Already-Consumed Preview Banner (when user hasn't followed the guide yet) */}
        {!previewExtension && currentUser && !isSaved && (() => {
          const consumedCount = itemsList.filter((i: any) => i.already_consumed).length;
          if (consumedCount <= 0) return null;
          const totalGuideItems = itemsList.length;
          return (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                flexWrap: 'wrap',
                padding: '0.65rem 0.9rem',
                borderRadius: '10px',
                background: 'rgba(34, 197, 94, 0.08)',
                border: '1px solid rgba(34, 197, 94, 0.28)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: '1 1 200px', minWidth: 0 }}>
                <CheckCheck size={16} color="#22c55e" style={{ flexShrink: 0 }} />
                <span style={{ fontSize: '0.84rem', color: 'var(--text-primary)', lineHeight: 1.35 }}>
                  {language === 'es'
                    ? (consumedCount === 1
                        ? `Ya consumiste 1 de ${totalGuideItems} obras de esta guía.`
                        : `Ya consumiste ${consumedCount} de ${totalGuideItems} obras de esta guía.`)
                    : (consumedCount === 1
                        ? `You have already consumed 1 of ${totalGuideItems} items in this guide.`
                        : `You have already consumed ${consumedCount} of ${totalGuideItems} items in this guide.`)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleToggleSaveGuide(false)}
                disabled={isTogglingSave}
                className="btn-primary"
                style={{
                  fontSize: '0.78rem',
                  padding: '0.32rem 0.78rem',
                  borderRadius: '8px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  flexShrink: 0,
                }}
              >
                <Plus size={14} />
                <span>{language === 'es' ? 'Agregar guía' : 'Add guide'}</span>
              </button>
            </div>
          );
        })()}

        {/* Dismissible Sync Already-Consumed Banner */}
        {!previewExtension && currentUser && isSaved && !dismissedSyncBanner && (() => {
          const baseUnmarkedCount = itemsList.filter((i: any) => i.already_consumed && !i.is_completed).length;
          const baseExtKeys = new Set(
            itemsList.filter((i: any) => i.external_id).map((i: any) => `${i.item_type}:${i.external_id}`)
          );
          const seenExtKeys = new Set(baseExtKeys);
          let extUnmarkedCount = 0;
          for (const ext of extensions) {
            if (!ext.is_active_for_me) continue;
            for (const eit of (ext.items || []) as any[]) {
              if (eit.external_id) {
                const k = `${eit.item_type}:${eit.external_id}`;
                if (seenExtKeys.has(k)) continue;
                seenExtKeys.add(k);
              }
              if (eit.already_consumed && !eit.is_completed) {
                extUnmarkedCount += 1;
              }
            }
          }
          const unmarkedConsumedCount = baseUnmarkedCount + extUnmarkedCount;
          if (unmarkedConsumedCount <= 0) return null;
          return (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                flexWrap: 'wrap',
                padding: '0.65rem 0.9rem',
                borderRadius: '10px',
                background: 'color-mix(in srgb, var(--accent-primary) 10%, var(--bg-secondary))',
                border: '1px solid color-mix(in srgb, var(--accent-primary) 30%, var(--border-color))',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: '1 1 200px', minWidth: 0 }}>
                <CheckCheck size={16} color="var(--accent-primary)" style={{ flexShrink: 0 }} />
                <span style={{ fontSize: '0.84rem', color: 'var(--text-primary)', lineHeight: 1.35 }}>
                  {language === 'es'
                    ? (unmarkedConsumedCount === 1
                        ? 'Ya consumiste 1 obra de esta guía.'
                        : `Ya consumiste ${unmarkedConsumedCount} obras de esta guía.`)
                    : (unmarkedConsumedCount === 1
                        ? 'You already consumed 1 item from this guide.'
                        : `You already consumed ${unmarkedConsumedCount} items from this guide.`)}
                </span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={handleMarkAlreadyConsumed}
                  disabled={isMarkingConsumed}
                  title={
                    language === 'es'
                      ? 'Tilda en esta guía las obras que ya consumiste antes sin sumar al contador'
                      : 'Check items you have already consumed without incrementing your consumption count'
                  }
                  style={{
                    padding: '0.32rem 0.75rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'var(--accent-primary)',
                    color: 'var(--accent-text, #0f172a)',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: isMarkingConsumed ? 'wait' : 'pointer',
                    opacity: isMarkingConsumed ? 0.65 : 1,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {isMarkingConsumed
                    ? (language === 'es' ? 'Sincronizando...' : 'Syncing...')
                    : (language === 'es' ? 'Sincronizar' : 'Sync')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDismissedSyncBanner(true);
                    try {
                      if (id) sessionStorage.setItem(`pathd_dismiss_sync_guide_${id}`, '1');
                    } catch {}
                  }}
                  aria-label={language === 'es' ? 'Descartar aviso' : 'Dismiss notice'}
                  title={language === 'es' ? 'Descartar' : 'Dismiss'}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    padding: '0.25rem',
                    borderRadius: '6px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          );
        })()}

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '2rem',
            marginTop: '0.5rem',
            ...(!isAuthenticated
              ? {
                  maxHeight: '1800px',
                  overflow: 'hidden',
                  position: 'relative',
                  pointerEvents: 'none',
                  userSelect: 'none'
                }
              : {})
          }}
        >
          {(() => {
            if (docFlowList.length === 0) {
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {itemsList.map((item: any) => {
                    return (
                      <div
                        key={item.id}
                        data-guide-item-id={item.id}
                        onClick={() => handleOpenItemDetails(item)}
                        style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.6rem 0.75rem', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', overflow: 'hidden', cursor: String(item.external_id || '').startsWith('manual-') ? 'default' : 'pointer', opacity: item.is_skipped ? 0.65 : 1, transition: 'opacity 0.2s ease, border-color 0.2s ease' }}
                      >
                        <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                          {item.image_url && renderGuideItemThumb(item, 36, 54, 4)}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <h5 style={{ margin: 0, fontSize: '0.95rem' }}>{tGuide(item.title)}</h5>
                            {item.metadata_label && (
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.12rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.metadata_label}>
                                {item.metadata_label}
                              </span>
                            )}
                            {String(item.external_id || '').startsWith('manual-') && item.custom_notes && (
                              <span style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.14rem', lineHeight: 1.35, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                {tGuide(item.custom_notes)}
                              </span>
                            )}
                            {item.item_type && (
                              <span style={{ fontSize: '0.7rem', color: getCategoryColor(item.item_type), fontWeight: 600, display: 'block', marginTop: '0.12rem' }}>
                                {getCategorySingularLabel(item.item_type, language)}
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'inline-flex', alignItems: 'stretch', alignSelf: 'stretch', gap: '0.45rem', flexShrink: 0 }}>
                            {renderAlreadyConsumedBadge(item.already_consumed)}
                            {renderProgressActions({
                              isSkipped: Boolean(item.is_skipped),
                              onSkip: () => handleToggleItemSkip(item.id),
                              skipTitle: item.is_skipped ? (language === 'es' ? 'Dejar de saltear' : 'Unskip') : (language === 'es' ? 'Saltear obra' : 'Skip'),
                              isCompleted: Boolean(item.is_completed),
                              isPartialDone: Boolean(partialDoneItems[item.id]),
                              onToggle: () => handleToggleItemProgress(item.id),
                              toggleTitle: item.is_completed ? (language === 'es' ? 'Desmarcar' : 'Unmark') : (language === 'es' ? 'Marcar como completado' : 'Mark as completed'),
                              iconSize: 15,
                              variant: 'item',
                            })}
                          </div>
                        </div>
                        <GuideSeriesAccordion
                          item={item}
                          mode="viewer"
                          language={language}
                          isAuthenticated={Boolean(currentUser) && isSaved && !previewExtension && !extComposer && guide?.visibility !== 'draft'}
                          parentCompleted={Boolean(item.is_completed)} parentSkipped={Boolean(item.is_skipped)}
                          onPartialDoneChange={(val) => setPartialDoneItems((prev) => (prev[item.id] === val ? prev : { ...prev, [item.id]: val }))}
                          onSyncParentCompleted={(shouldBeCompleted) => {
                            if (Boolean(item.is_completed) !== shouldBeCompleted) {
                              handleToggleItemProgress(item.id, true);
                            }
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              );
            }

            let currentSectionCollapsed = false;
            const renderInlineInsertRow = (
              anchorType: 'start' | 'end' | 'after_element',
              anchorId?: string | null,
              anchorLabel?: string | null,
              allowSection: boolean = true
            ) => {
              if (!extComposer) return null;
              if (extDraftPatch && !isRelocatingExt) {
                const matches =
                  extDraftPatch.anchor_type === anchorType &&
                  (anchorType !== 'after_element' || String(extDraftPatch.anchor_id) === String(anchorId));
                if (!matches) return null;
                return (
                  <InlineExtensionPatchEditor
                    patch={extDraftPatch}
                    onChangePatch={setExtDraftPatch}
                    itemsMap={extDraftItemsMap}
                    setItemsMap={setExtDraftItemsMap}
                    baseExternalIds={baseExternalIdsSet}
                    importanceLabels={guide.importance_labels || {}}
                  />
                );
              }
              if (isRelocatingExt && extDraftPatch) {
                const elType = extDraftPatch.element.type;
                if (elType === 'section' && !allowSection) return null;
                if (elType !== 'section' && elType !== 'block') return null;
                return (
                  <div
                    className="ext-insert-row"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '100%',
                      padding: '0.35rem 0.5rem',
                      borderRadius: 10,
                      border: '1.5px dashed var(--accent-primary)',
                      background: 'color-mix(in srgb, var(--accent-primary) 8%, transparent)',
                    }}
                  >
                    <button
                      type="button"
                      className="ext-insert-btn"
                      onClick={() => relocateExtensionPatch(anchorType, anchorId, null, anchorLabel, null)}
                      style={{ fontSize: '0.78rem', fontWeight: 700, padding: '0.28rem 0.85rem', borderRadius: 99, border: '1px solid var(--accent-primary)', background: 'var(--bg-secondary)', color: 'var(--accent-primary)', cursor: 'pointer' }}
                    >
                      {elType === 'section'
                        ? language === 'es' ? 'Mover sección aquí' : 'Move section here'
                        : language === 'es' ? 'Mover bloque aquí' : 'Move block here'}
                    </button>
                  </div>
                );
              }
              return (
                <div
                  className="ext-insert-row"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem',
                    flexWrap: 'wrap',
                    width: '100%',
                    padding: '0.35rem 0.5rem',
                    borderRadius: 10,
                    border: '1px dashed var(--border-color)',
                    background: 'rgba(255,255,255,0.02)',
                  }}
                >
                  {allowSection && (
                    <button
                      type="button"
                      className="ext-insert-btn"
                      onClick={() => pickExtensionLocation(anchorType, 'section', anchorId, null, anchorLabel)}
                      style={{ fontSize: '0.76rem', fontWeight: 600, padding: '0.26rem 0.72rem', borderRadius: 99, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--accent-primary)', cursor: 'pointer' }}
                    >
                      {language === 'es' ? '+ Sección' : '+ Section'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="ext-insert-btn"
                    onClick={() => pickExtensionLocation(anchorType, 'block', anchorId, null, anchorLabel)}
                    style={{ fontSize: '0.76rem', fontWeight: 600, padding: '0.26rem 0.72rem', borderRadius: 99, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--accent-primary)', cursor: 'pointer' }}
                  >
                    {language === 'es' ? '+ Bloque' : '+ Block'}
                  </button>
                </div>
              );
            };

            const renderItemInsertSlot = (
              anchorType: 'inside_block_items' | 'inside_subblock_items' | 'inside_subblock_after_items',
              anchorId: string,
              anchorSubblockId: string | null,
              afterItemId: number | string | null,
              anchorLabel?: string | null,
              inheritedImportance?: number | null
            ) => {
              if (!extComposer) return null;
              const allowSubblock = anchorType !== 'inside_subblock_items';
              if (extDraftPatch && !isRelocatingExt) {
                const isItemMatch =
                  extDraftPatch.anchor_type === anchorType &&
                  String(extDraftPatch.anchor_id || '') === String(anchorId) &&
                  String(extDraftPatch.anchor_subblock_id || '') === String(anchorSubblockId || '') &&
                  String(extDraftPatch.anchor_after_item_id ?? '') === String(afterItemId ?? '');
                const isSubblockMatch =
                  allowSubblock &&
                  extDraftPatch.anchor_type === 'inside_block' &&
                  String(extDraftPatch.anchor_id || '') === String(anchorId) &&
                  String(extDraftPatch.anchor_subblock_id || '') === String(anchorSubblockId || '') &&
                  String(extDraftPatch.anchor_after_item_id ?? '') === String(afterItemId ?? '');
                if (!isItemMatch && !isSubblockMatch) return null;
                return (
                  <InlineExtensionPatchEditor
                    patch={extDraftPatch}
                    onChangePatch={setExtDraftPatch}
                    itemsMap={extDraftItemsMap}
                    setItemsMap={setExtDraftItemsMap}
                    baseExternalIds={baseExternalIdsSet}
                    importanceLabels={guide.importance_labels || {}}
                  />
                );
              }
              if (isRelocatingExt && extDraftPatch) {
                const elType = extDraftPatch.element.type;
                if (elType === 'subblock' && !allowSubblock) return null;
                if (elType !== 'subblock' && elType !== 'items') return null;
                const nextAnchor = elType === 'subblock' ? 'inside_block' : anchorType;
                return (
                  <div
                    className="ext-insert-row"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '100%',
                      padding: '0.18rem 0',
                    }}
                  >
                    <button
                      type="button"
                      className="ext-insert-btn"
                      onClick={() => relocateExtensionPatch(nextAnchor, anchorId, anchorSubblockId, anchorLabel, afterItemId)}
                      style={{
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        padding: '0.22rem 0.7rem',
                        borderRadius: 99,
                        border: '1px solid var(--accent-primary)',
                        background: 'color-mix(in srgb, var(--accent-primary) 12%, var(--bg-secondary))',
                        color: 'var(--accent-primary)',
                        cursor: 'pointer',
                      }}
                    >
                      {elType === 'subblock'
                        ? language === 'es' ? 'Mover segmento aquí' : 'Move segment here'
                        : language === 'es' ? 'Mover obras aquí' : 'Move items here'}
                    </button>
                  </div>
                );
              }
              return (
                <div
                  className="ext-insert-row"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.45rem',
                    flexWrap: 'wrap',
                    width: '100%',
                    padding: '0.15rem 0',
                  }}
                >
                  <button
                    type="button"
                    className="ext-insert-btn"
                    onClick={() =>
                      pickExtensionLocation(anchorType, 'items', anchorId, anchorSubblockId, anchorLabel, afterItemId, inheritedImportance)
                    }
                    style={{
                      fontSize: '0.73rem',
                      fontWeight: 600,
                      padding: '0.22rem 0.65rem',
                      borderRadius: 99,
                      border: '1px dashed var(--accent-primary)',
                      background: 'transparent',
                      color: 'var(--accent-primary)',
                      cursor: 'pointer',
                      opacity: 0.92,
                    }}
                  >
                    {language === 'es' ? '+ Obra' : '+ Item'}
                  </button>
                  {allowSubblock && (
                    <button
                      type="button"
                      className="ext-insert-btn"
                      onClick={() =>
                        pickExtensionLocation('inside_block', 'subblock', anchorId, anchorSubblockId, anchorLabel, afterItemId, inheritedImportance)
                      }
                      style={{
                        fontSize: '0.73rem',
                        fontWeight: 600,
                        padding: '0.22rem 0.65rem',
                        borderRadius: 99,
                        border: '1px dashed var(--accent-primary)',
                        background: 'transparent',
                        color: 'var(--accent-primary)',
                        cursor: 'pointer',
                        opacity: 0.92,
                      }}
                    >
                      {language === 'es' ? '+ Segmento' : '+ Segment'}
                    </button>
                  )}
                </div>
              );
            };

            const renderSingleFlowElement = (el: any, elIdx: number, inExtWrapper = false) => {
              if (el.type === 'section') {
                const sectionIds = getSectionItemIds(el);
                const sectionCompletedCount = sectionIds.filter((id: any) => itemsById.get(id)?.is_completed).length;
                const isSectionCompleted = sectionIds.length > 0 && sectionIds.every((id: any) => itemsById.get(id)?.is_completed);
                const isSectionSkipped = sectionIds.length > 0 && sectionIds.every((id: any) => itemsById.get(id)?.is_skipped);
                const isCollapsed = collapsedNodes[el.id] || false;
                currentSectionCollapsed = isCollapsed;
                
                return (
                  <React.Fragment key={el.id}>
                    {canShowGuideImages && el.banner_url && (
                      <div className="guide-banner-image-layer" style={{ width: '100%', aspectRatio: '3 / 1', borderRadius: '10px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                        <img src={el.banner_url} alt={el.title || 'Section cover'} loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: el.banner_position || '50% 50%' }} />
                      </div>
                    )}
                    <div
                      id={el.id}
                      style={{
                        borderBottom: isCollapsed ? 'none' : '1px solid var(--border-color)',
                        paddingBottom: isCollapsed ? 0 : '0.75rem',
                        marginTop: inExtWrapper ? 0 : (el.banner_url ? '0.15rem' : 0),
                        display: 'flex',
                        gap: '0.75rem',
                        alignItems: 'center',
                        transition: 'background-color 2.5s ease-out',
                      }}
                    >
                    <button
                      onClick={() => toggleNodeCollapse(el.id)}
                      style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 0, display: 'flex', flexShrink: 0 }}
                    >
                      {isCollapsed ? <ChevronRight size={18} /> : <ChevronDown size={18} />}
                    </button>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h3 style={{ color: 'var(--accent-primary)', fontSize: '1.18rem', margin: 0, fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span>{tGuide(el.title).toUpperCase() || (language === 'es' ? 'SECCIÓN SIN TÍTULO' : 'UNTITLED SECTION')}</span>
                        {sectionIds.length > 0 && (
                          <span
                            style={{
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              padding: '0.12rem 0.5rem',
                              borderRadius: 99,
                              background: isSectionCompleted
                                ? 'rgba(34, 197, 94, 0.16)'
                                : 'color-mix(in srgb, var(--accent-primary) 12%, transparent)',
                              color: isSectionCompleted ? '#22c55e' : 'var(--text-secondary)',
                              border: isSectionCompleted
                                ? '1px solid rgba(34, 197, 94, 0.35)'
                                : '1px solid var(--border-color)',
                              letterSpacing: '0.01em',
                            }}
                          >
                            {sectionCompletedCount}/{sectionIds.length}
                          </span>
                        )}
                        {el.__isExtensionNode && !inExtWrapper && (
                          <span style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'none', padding: '0.12rem 0.5rem', borderRadius: 99, background: 'rgba(var(--accent-rgb, 99, 102, 241), 0.14)', color: 'var(--accent-primary)', border: '1px dashed var(--accent-primary)' }}>
                            {el.__isPreview
                              ? `${language === 'es' ? 'Vista previa' : 'Preview'} · ${el.__extensionTitle}`
                              : `${language === 'es' ? 'Extensión' : 'Extension'}: ${el.__extensionTitle}`}
                          </span>
                        )}
                      </h3>
                      {el.description && <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', fontStyle: 'italic', margin: '0.25rem 0 0 0' }}>{tGuide(el.description)}</p>}
                    </div>
                    {sectionIds.length > 0 && renderProgressActions({
                      isSkipped: isSectionSkipped,
                      onSkip: () => handleBulkSkip(sectionIds, !isSectionSkipped),
                      skipTitle: isSectionSkipped ? (language === 'es' ? 'Dejar de saltear sección' : 'Unskip section') : (language === 'es' ? 'Saltear sección' : 'Skip section'),
                      isCompleted: isSectionCompleted,
                      onToggle: () => handleBulkToggle(sectionIds, !isSectionCompleted),
                      toggleTitle: isSectionCompleted ? (language === 'es' ? 'Desmarcar sección' : 'Unmark section') : (language === 'es' ? 'Completar sección' : 'Complete section'),
                      iconSize: 15,
                      variant: 'header',
                    })}
                  </div>
                  {renderInlineInsertRow('after_element', String(el.id), el.title, false)}
                  </React.Fragment>
                );
              }

              if (el.type === 'block') {
                if (currentSectionCollapsed) return null;

                const blockItems = (el.items || [])
                  .map((fi: any) => resolveFlowItem(fi))
                  .filter(Boolean)
                  .filter((item: any) => {
                    if (minImportanceFilter === null) return true;
                    const fi = (el.items || []).find((i: any) => i.id === item.id);
                    const rank = fi?.importance_rank ?? item.importance_rank ?? item.inherited_importance_rank ?? el.importance_rank ?? 0;
                    return rank >= minImportanceFilter;
                  });
                const hasMatchingSubblock = minImportanceFilter === null ? true : (el.subblocks || []).some((sub: any) => {
                  const subRank = sub.importance_rank ?? el.importance_rank ?? 0;
                  if (subRank >= minImportanceFilter) return true;
                  return [...(sub.items || []), ...(sub.after_items || [])].some((fi: any) => {
                    const it = resolveFlowItem(fi);
                    const r = fi?.importance_rank ?? it?.importance_rank ?? it?.inherited_importance_rank ?? subRank;
                    return r >= minImportanceFilter;
                  });
                });
                if (minImportanceFilter !== null && blockItems.length === 0 && !hasMatchingSubblock && (el.importance_rank ?? 0) < minImportanceFilter) {
                  return null;
                }
                const allBlockIds = getBlockItemIds(el);
                const isBlockCompleted = allBlockIds.length > 0 && allBlockIds.every((id: number) => itemsById.get(id)?.is_completed);
                const isBlockSkipped = allBlockIds.length > 0 && allBlockIds.every((id: number) => itemsById.get(id)?.is_skipped);
                const isCollapsed = collapsedNodes[el.id] || false;
                
                const priorityLabel = getPriorityLabel(el.importance_rank, language);

                return (
                  <React.Fragment key={el.id}>
                  <div
                    id={el.id}
                    className="view-guide-block"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.75rem',
                      transition: 'background-color 2.5s ease-out',
                      borderRadius: '10px',
                      ...(el.__isExtensionNode && !inExtWrapper
                        ? {
                            padding: '0.75rem 0.85rem',
                            border: '1.5px dashed var(--accent-primary)',
                            background: 'rgba(var(--accent-rgb, 99, 102, 241), 0.06)',
                          }
                        : {}),
                    }}
                  >
                    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                      <button
                        onClick={() => toggleNodeCollapse(el.id)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 0, display: 'flex', flexShrink: 0 }}
                      >
                        {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                      </button>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>{tGuide(el.title) || (language === 'es' ? 'Bloque sin título' : 'Untitled Block')}</h4>
                          {el.__isExtensionNode && !inExtWrapper && (
                            <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.1rem 0.45rem', borderRadius: 99, background: 'rgba(var(--accent-rgb, 99, 102, 241), 0.16)', color: 'var(--accent-primary)' }}>
                              {el.__isPreview
                                ? `${language === 'es' ? 'Vista previa' : 'Preview'} · ${el.__extensionTitle}`
                                : `${language === 'es' ? 'Extensión' : 'Extension'}: ${el.__extensionTitle}`}
                            </span>
                          )}
                          {el.__anchorOrphaned && (
                            <span style={{ fontSize: '0.68rem', fontWeight: 600, padding: '0.1rem 0.45rem', borderRadius: 99, background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b' }}>
                              {language === 'es' ? 'Ubicación original eliminada' : 'Original anchor removed'}
                            </span>
                          )}
                          {priorityLabel && renderImportanceTag(el.importance_rank, '0.75rem')}
                        </div>
                        {el.description && <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', margin: '0.25rem 0 0 0' }}>{tGuide(el.description)}</p>}
                      </div>
                      {allBlockIds.length > 0 && renderProgressActions({
                        isSkipped: isBlockSkipped,
                        onSkip: () => handleBulkSkip(allBlockIds, !isBlockSkipped),
                        skipTitle: isBlockSkipped ? (language === 'es' ? 'Dejar de saltear bloque' : 'Unskip block') : (language === 'es' ? 'Saltear bloque' : 'Skip block'),
                        isCompleted: isBlockCompleted,
                        onToggle: () => handleBulkToggle(allBlockIds, !isBlockCompleted),
                        toggleTitle: isBlockCompleted ? (language === 'es' ? 'Desmarcar bloque' : 'Unmark block') : (language === 'es' ? 'Completar bloque' : 'Complete block'),
                        iconSize: 15,
                        variant: 'header',
                      })}
                    </div>

                    {!isCollapsed && (
                      <>
                        <div className="view-guide-block-items" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                          {renderItemInsertSlot('inside_block_items', String(el.id), null, '__start__', el.title, el.importance_rank)}
                          {blockItems.map((item: any) => {
                            const flowItem = (el.items || []).find((i: any) => i.id === item.id);
                            const blockImportance = el.importance_rank ?? 3;
                            const itemImportance = flowItem?.importance_rank ?? item.importance_rank ?? blockImportance;
                            const showItemPriority = itemImportance !== blockImportance;
                            const itemPriorityLabel = showItemPriority ? getPriorityLabel(itemImportance, language) : null;

                            return (
                              <React.Fragment key={item.id}>
                              <div
                                data-guide-item-id={item.id}
                                onClick={() => handleOpenItemDetails(item)}
                                style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.6rem 0.75rem', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', overflow: 'hidden', cursor: String(item.external_id || '').startsWith('manual-') ? 'default' : 'pointer', opacity: item.is_skipped ? 0.65 : 1, transition: 'opacity 0.2s ease, border-color 0.2s ease' }}
                              >
                                <div style={{ display: 'flex', gap: '1rem', alignItems: 'stretch' }}>
                                  {item.image_url && renderGuideItemThumb(item, 32, 48, 4)}
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    {(() => {
                                      const match = (item.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
                                      if (match) {
                                        const series = match[1].trim();
                                        const s = match[2];
                                        const e = match[3];
                                        const epName = match[4].replace(/^\s*-\s*/, '').trim();
                                        const formattedSE = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
                                        return (
                                          <div style={{ display: 'flex', flexDirection: 'column' }}>
                                            <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem', flexWrap: 'wrap' }}>
                                              <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)' }}>{series}</span>
                                              {itemPriorityLabel && renderImportanceTag(itemImportance, '0.72rem')}
                                            </div>
                                            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-primary)' }}>{formattedSE}</span>
                                            {epName && <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>{epName}</span>}
                                          </div>
                                        );
                                      }
                                      return (
                                        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem', flexWrap: 'wrap' }}>
                                          <h5 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600 }}>{tGuide(item.title)}</h5>
                                          {itemPriorityLabel && renderImportanceTag(itemImportance, '0.72rem')}
                                        </div>
                                      );
                                    })()}
                                    {item.metadata_label && (
                                      <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.12rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.metadata_label}>
                                        {item.metadata_label}
                                      </span>
                                    )}
                                    {String(item.external_id || '').startsWith('manual-') && item.custom_notes && (
                                      <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.14rem', lineHeight: 1.35, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                        {tGuide(item.custom_notes)}
                                      </span>
                                    )}
                                    {item.item_type && (
                                      <span style={{ fontSize: '0.7rem', color: getCategoryColor(item.item_type), fontWeight: 600, display: 'block', marginTop: '0.12rem' }}>
                                        {getCategorySingularLabel(item.item_type, language)}
                                      </span>
                                    )}
                                  </div>
                                  <div style={{ display: 'inline-flex', alignItems: 'stretch', alignSelf: 'stretch', gap: '0.45rem', flexShrink: 0 }}>
                                    {renderAlreadyConsumedBadge(item.already_consumed)}
                                    {renderProgressActions({
                                      isSkipped: Boolean(item.is_skipped),
                                      onSkip: () => handleToggleItemSkip(item.id),
                                      skipTitle: item.is_skipped ? (language === 'es' ? 'Dejar de saltear' : 'Unskip') : (language === 'es' ? 'Saltear obra' : 'Skip'),
                                      isCompleted: Boolean(item.is_completed),
                                      isPartialDone: Boolean(partialDoneItems[item.id]),
                                      onToggle: () => handleToggleItemProgress(item.id),
                                      toggleTitle: item.is_completed ? (language === 'es' ? 'Desmarcar' : 'Unmark') : (language === 'es' ? 'Marcar como completado' : 'Mark as completed'),
                                      iconSize: 15,
                                      variant: 'item',
                                    })}
                                  </div>
                                </div>
                                <GuideSeriesAccordion
                                  item={{
                                    ...item,
                                    include_extras: flowItem?.include_extras,
                                    excluded_seasons: flowItem?.excluded_seasons,
                                    excluded_episode_ids: flowItem?.excluded_episode_ids,
                                  }}
                                  mode="viewer"
                                  language={language}
                                  isAuthenticated={Boolean(currentUser) && isSaved && !previewExtension && !extComposer && guide?.visibility !== 'draft'}
                                  parentCompleted={Boolean(item.is_completed)} parentSkipped={Boolean(item.is_skipped)}
                                  onPartialDoneChange={(val) => setPartialDoneItems((prev) => (prev[item.id] === val ? prev : { ...prev, [item.id]: val }))}
                                  onSyncParentCompleted={(shouldBeCompleted) => {
                                    if (Boolean(item.is_completed) !== shouldBeCompleted) {
                                      handleToggleItemProgress(item.id, true);
                                    }
                                  }}
                                />
                              </div>
                              {renderItemInsertSlot('inside_block_items', String(el.id), null, item.id, el.title, el.importance_rank)}
                              </React.Fragment>
                            );
                          })}
                        </div>

                        {(el.subblocks || []).map((sub: any) => {
                          const subItems = (sub.items || [])
                            .map((fi: any) => resolveFlowItem(fi))
                            .filter(Boolean)
                            .filter((item: any) => {
                              if (minImportanceFilter === null) return true;
                              const fi = (sub.items || []).find((i: any) => i.id === item.id);
                              const rank = fi?.importance_rank ?? item.importance_rank ?? item.inherited_importance_rank ?? sub.importance_rank ?? el.importance_rank ?? 0;
                              return rank >= minImportanceFilter;
                            });
                          const afterItems = (sub.after_items || [])
                            .map((fi: any) => resolveFlowItem(fi))
                            .filter(Boolean)
                            .filter((item: any) => {
                              if (minImportanceFilter === null) return true;
                              const fi = (sub.after_items || []).find((i: any) => i.id === item.id);
                              const rank = fi?.importance_rank ?? item.importance_rank ?? item.inherited_importance_rank ?? el.importance_rank ?? 0;
                              return rank >= minImportanceFilter;
                            });
                          const hideSubblockItself = minImportanceFilter !== null && subItems.length === 0 && (sub.importance_rank ?? el.importance_rank ?? 0) < minImportanceFilter;
                          if (hideSubblockItself && afterItems.length === 0) {
                            return null;
                          }
                          const allSubblockIds = getSubblockItemIds(sub);
                          const isSubblockCompleted = allSubblockIds.length > 0 && allSubblockIds.every((id: number) => itemsById.get(id)?.is_completed);
                          const isSubblockSkipped = allSubblockIds.length > 0 && allSubblockIds.every((id: number) => itemsById.get(id)?.is_skipped);
                          const isSubCollapsed = collapsedNodes[sub.id] || false;
                          
                          const blockImportance = el.importance_rank ?? 3;
                          const showSubPriority = sub.importance_rank && sub.importance_rank !== blockImportance;
                          const subPriorityLabel = showSubPriority ? getPriorityLabel(sub.importance_rank, language) : null;

                          return (
                            <React.Fragment key={sub.id}>
                            {!hideSubblockItself && (
                            <div
                              id={sub.id}
                              data-ext-preview-target={sub.__isExtensionNode ? sub.__extensionId : undefined}
                              className="view-guide-subblock"
                              style={{
                                borderLeft: (sub.__isExtensionNode && !inExtWrapper) ? '2px dashed var(--accent-primary)' : '2px dashed var(--border-color)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.5rem',
                                transition: 'background-color 2.5s ease-out',
                                borderRadius: '8px',
                                ...(sub.__isExtensionNode && !inExtWrapper ? { padding: '0.55rem 0.7rem', background: 'rgba(var(--accent-rgb, 99, 102, 241), 0.06)' } : {}),
                              }}
                            >
                              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                <button
                                  onClick={() => toggleNodeCollapse(sub.id)}
                                  style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 0, display: 'flex', flexShrink: 0 }}
                                >
                                  {isSubCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                                </button>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', flexWrap: 'wrap' }}>
                                    <h5 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>{tGuide(sub.title) || (language === 'es' ? 'Segmento sin título' : 'Untitled Segment')}</h5>
                                    {sub.__isExtensionNode && !inExtWrapper && (
                                      <span style={{ fontSize: '0.66rem', fontWeight: 700, padding: '0.08rem 0.42rem', borderRadius: 99, background: 'rgba(var(--accent-rgb, 99, 102, 241), 0.16)', color: 'var(--accent-primary)' }}>
                                        {sub.__isPreview
                                          ? `${language === 'es' ? 'Vista previa' : 'Preview'} · ${sub.__extensionTitle}`
                                          : `${language === 'es' ? 'Extensión' : 'Extension'}: ${sub.__extensionTitle}`}
                                      </span>
                                    )}
                                    {subPriorityLabel && renderImportanceTag(sub.importance_rank, '0.72rem')}
                                  </div>
                                  {sub.description && <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0 0' }}>{tGuide(sub.description)}</p>}
                                </div>
                                {allSubblockIds.length > 0 && renderProgressActions({
                                  isSkipped: isSubblockSkipped,
                                  onSkip: () => handleBulkSkip(allSubblockIds, !isSubblockSkipped),
                                  skipTitle: isSubblockSkipped ? (language === 'es' ? 'Dejar de saltear segmento' : 'Unskip segment') : (language === 'es' ? 'Saltear segmento' : 'Skip segment'),
                                  isCompleted: isSubblockCompleted,
                                  onToggle: () => handleBulkToggle(allSubblockIds, !isSubblockCompleted),
                                  toggleTitle: isSubblockCompleted ? (language === 'es' ? 'Desmarcar segmento' : 'Unmark segment') : (language === 'es' ? 'Completar segmento' : 'Complete segment'),
                                  iconSize: 14,
                                  variant: 'header',
                                })}
                              </div>

                              {!isSubCollapsed && (
                                <div className="view-guide-subblock-items" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                  {renderItemInsertSlot('inside_subblock_items', String(el.id), String(sub.id), '__start__', sub.title, sub.importance_rank ?? el.importance_rank)}
                                  {subItems.map((item: any) => {
                                    const flowItem = (sub.items || []).find((i: any) => i.id === item.id);
                                    const subImportance = sub.importance_rank ?? blockImportance;
                                    const itemImportance = flowItem?.importance_rank ?? item.importance_rank ?? subImportance;
                                    const showItemPriority = itemImportance !== subImportance;
                                    const itemPriorityLabel = showItemPriority ? getPriorityLabel(itemImportance, language) : null;

                                    return (
                                      <React.Fragment key={item.id}>
                                      <div
                                        data-guide-item-id={item.id}
                                        onClick={() => handleOpenItemDetails(item)}
                                        style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.45rem 0.75rem', background: 'var(--bg-secondary)', borderRadius: '4px', border: '1px solid var(--border-color)', overflow: 'hidden', cursor: String(item.external_id || '').startsWith('manual-') ? 'default' : 'pointer', opacity: item.is_skipped ? 0.65 : 1, transition: 'opacity 0.2s ease, border-color 0.2s ease' }}
                                      >
                                        <div style={{ display: 'flex', gap: '1rem', alignItems: 'stretch' }}>
                                          {item.image_url && renderGuideItemThumb(item, 24, 36, 3)}
                                          <div style={{ flex: 1, minWidth: 0 }}>
                                            {(() => {
                                              const match = (item.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
                                              if (match) {
                                                const series = match[1].trim();
                                                const s = match[2];
                                                const e = match[3];
                                                const epName = match[4].replace(/^\s*-\s*/, '').trim();
                                                const formattedSE = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
                                                return (
                                                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.35rem', flexWrap: 'wrap' }}>
                                                      <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>{series}</span>
                                                      {itemPriorityLabel && renderImportanceTag(itemImportance, '0.7rem')}
                                                    </div>
                                                    <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-primary)' }}>{formattedSE}</span>
                                                    {epName && <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-secondary)' }}>{epName}</span>}
                                                  </div>
                                                );
                                              }
                                              return (
                                                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.35rem', flexWrap: 'wrap' }}>
                                                  <h6 style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600 }}>{tGuide(item.title)}</h6>
                                                  {itemPriorityLabel && renderImportanceTag(itemImportance, '0.7rem')}
                                                </div>
                                              );
                                            })()}
                                            {item.metadata_label && (
                                              <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.metadata_label}>
                                                {item.metadata_label}
                                              </span>
                                            )}
                                            {String(item.external_id || '').startsWith('manual-') && item.custom_notes && (
                                              <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.12rem', lineHeight: 1.35, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                                {tGuide(item.custom_notes)}
                                              </span>
                                            )}
                                            {item.item_type && (
                                              <span style={{ fontSize: '0.68rem', color: getCategoryColor(item.item_type), fontWeight: 600, display: 'block', marginTop: '0.1rem' }}>
                                                {getCategorySingularLabel(item.item_type, language)}
                                              </span>
                                            )}
                                          </div>
                                          <div style={{ display: 'inline-flex', alignItems: 'stretch', alignSelf: 'stretch', gap: '0.4rem', flexShrink: 0 }}>
                                            {renderAlreadyConsumedBadge(item.already_consumed)}
                                            {renderProgressActions({
                                              isSkipped: Boolean(item.is_skipped),
                                              onSkip: () => handleToggleItemSkip(item.id),
                                              skipTitle: item.is_skipped ? (language === 'es' ? 'Dejar de saltear' : 'Unskip') : (language === 'es' ? 'Saltear obra' : 'Skip'),
                                              isCompleted: Boolean(item.is_completed),
                                              isPartialDone: Boolean(partialDoneItems[item.id]),
                                              onToggle: () => handleToggleItemProgress(item.id),
                                              toggleTitle: item.is_completed ? (language === 'es' ? 'Desmarcar' : 'Unmark') : (language === 'es' ? 'Marcar como completado' : 'Mark as completed'),
                                              iconSize: 14,
                                              variant: 'item-compact',
                                            })}
                                          </div>
                                        </div>
                                        <GuideSeriesAccordion
                                          item={{
                                            ...item,
                                            include_extras: flowItem?.include_extras,
                                            excluded_seasons: flowItem?.excluded_seasons,
                                            excluded_episode_ids: flowItem?.excluded_episode_ids,
                                          }}
                                          mode="viewer"
                                          language={language}
                                          isAuthenticated={Boolean(currentUser) && isSaved && !previewExtension && !extComposer && guide?.visibility !== 'draft'}
                                          parentCompleted={Boolean(item.is_completed)} parentSkipped={Boolean(item.is_skipped)}
                                          onPartialDoneChange={(val) => setPartialDoneItems((prev) => (prev[item.id] === val ? prev : { ...prev, [item.id]: val }))}
                                          onSyncParentCompleted={(shouldBeCompleted) => {
                                            if (Boolean(item.is_completed) !== shouldBeCompleted) {
                                              handleToggleItemProgress(item.id, true);
                                            }
                                          }}
                                        />
                                      </div>
                                      {renderItemInsertSlot('inside_subblock_items', String(el.id), String(sub.id), item.id, sub.title, sub.importance_rank ?? el.importance_rank)}
                                      </React.Fragment>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                            )}

                            {/* Block-level items placed below this subblock */}
                            {afterItems.length > 0 && (
                              <div className="view-guide-block-items" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                {renderItemInsertSlot('inside_subblock_after_items', String(el.id), String(sub.id), '__start__', el.title, el.importance_rank)}
                                {afterItems.map((item: any) => {
                                  const flowItem = (sub.after_items || []).find((i: any) => i.id === item.id);
                                  const itemImportance = flowItem?.importance_rank ?? item.importance_rank ?? blockImportance;
                                  const showItemPriority = itemImportance !== blockImportance;
                                  const itemPriorityLabel = showItemPriority ? getPriorityLabel(itemImportance, language) : null;

                                  return (
                                    <React.Fragment key={item.id}>
                                    <div
                                      data-guide-item-id={item.id}
                                      onClick={() => handleOpenItemDetails(item)}
                                      style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.6rem 0.75rem', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', overflow: 'hidden', cursor: String(item.external_id || '').startsWith('manual-') ? 'default' : 'pointer', opacity: item.is_skipped ? 0.65 : 1, transition: 'opacity 0.2s ease, border-color 0.2s ease' }}
                                    >
                                      <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                                        {item.image_url && renderGuideItemThumb(item, 32, 48, 4)}
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                          {(() => {
                                            const match = (item.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
                                            if (match) {
                                              const series = match[1].trim();
                                              const s = match[2];
                                              const e = match[3];
                                              const epName = match[4].replace(/^\s*-\s*/, '').trim();
                                              const formattedSE = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
                                              return (
                                                <div style={{ display: 'flex', flexDirection: 'column' }}>
                                                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem', flexWrap: 'wrap' }}>
                                                    <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)' }}>{series}</span>
                                                    {itemPriorityLabel && renderImportanceTag(itemImportance, '0.72rem')}
                                                  </div>
                                                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-primary)' }}>{formattedSE}</span>
                                                  {epName && <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>{epName}</span>}
                                                </div>
                                              );
                                            }
                                            return (
                                              <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem', flexWrap: 'wrap' }}>
                                                <h5 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600 }}>{tGuide(item.title)}</h5>
                                                {itemPriorityLabel && renderImportanceTag(itemImportance, '0.72rem')}
                                              </div>
                                            );
                                          })()}
                                          {item.metadata_label && (
                                            <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.12rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.metadata_label}>
                                              {item.metadata_label}
                                            </span>
                                          )}
                                          {String(item.external_id || '').startsWith('manual-') && item.custom_notes && (
                                            <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.14rem', lineHeight: 1.35, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                              {tGuide(item.custom_notes)}
                                            </span>
                                          )}
                                          {item.item_type && (
                                            <span style={{ fontSize: '0.7rem', color: getCategoryColor(item.item_type), fontWeight: 600, display: 'block', marginTop: '0.12rem' }}>
                                              {getCategorySingularLabel(item.item_type, language)}
                                            </span>
                                          )}
                                        </div>
                                        <div style={{ display: 'inline-flex', alignItems: 'stretch', alignSelf: 'stretch', gap: '0.45rem', flexShrink: 0 }}>
                                          {renderAlreadyConsumedBadge(item.already_consumed)}
                                          {renderProgressActions({
                                            isSkipped: Boolean(item.is_skipped),
                                            onSkip: () => handleToggleItemSkip(item.id),
                                            skipTitle: item.is_skipped ? (language === 'es' ? 'Dejar de saltear' : 'Unskip') : (language === 'es' ? 'Saltear obra' : 'Skip'),
                                            isCompleted: Boolean(item.is_completed),
                                            isPartialDone: Boolean(partialDoneItems[item.id]),
                                            onToggle: () => handleToggleItemProgress(item.id),
                                            toggleTitle: item.is_completed ? (language === 'es' ? 'Desmarcar' : 'Unmark') : (language === 'es' ? 'Marcar como completado' : 'Mark as completed'),
                                            iconSize: 15,
                                            variant: 'item',
                                          })}
                                        </div>
                                      </div>
                                      <GuideSeriesAccordion
                                        item={{
                                          ...item,
                                          include_extras: flowItem?.include_extras,
                                          excluded_seasons: flowItem?.excluded_seasons,
                                          excluded_episode_ids: flowItem?.excluded_episode_ids,
                                        }}
                                        mode="viewer"
                                        language={language}
                                        isAuthenticated={Boolean(currentUser) && isSaved && !previewExtension && !extComposer && guide?.visibility !== 'draft'}
                                        parentCompleted={Boolean(item.is_completed)} parentSkipped={Boolean(item.is_skipped)}
                                        onPartialDoneChange={(val) => setPartialDoneItems((prev) => (prev[item.id] === val ? prev : { ...prev, [item.id]: val }))}
                                        onSyncParentCompleted={(shouldBeCompleted) => {
                                          if (Boolean(item.is_completed) !== shouldBeCompleted) {
                                            handleToggleItemProgress(item.id, true);
                                          }
                                        }}
                                      />
                                    </div>
                                    {renderItemInsertSlot('inside_subblock_after_items', String(el.id), String(sub.id), item.id, el.title, el.importance_rank)}
                                    </React.Fragment>
                                  );
                                })}
                              </div>
                            )}
                            </React.Fragment>
                          );
                        })}
                        {extComposer &&
                          extDraftPatch &&
                          extDraftPatch.anchor_type === 'inside_block' &&
                          extDraftPatch.anchor_after_item_id == null &&
                          String(extDraftPatch.anchor_id) === String(el.id) && (
                            <InlineExtensionPatchEditor
                              patch={extDraftPatch}
                              onChangePatch={setExtDraftPatch}
                              itemsMap={extDraftItemsMap}
                              setItemsMap={setExtDraftItemsMap}
                              baseExternalIds={baseExternalIdsSet}
                              importanceLabels={guide.importance_labels || {}}
                            />
                          )}
                      </>
                    )}
                  </div>
                  {elIdx < docFlowList.length - 1 &&
                    docFlowList[elIdx + 1]?.type !== 'section' &&
                    renderInlineInsertRow(
                      'after_element',
                      String(el.id),
                      el.title,
                      false
                    )}
                  </React.Fragment>
                );
              }
              return null;
            };

            // Group flow into section buckets so each section has a clear, subtle visual boundary,
            // while keeping consecutive extension nodes inside unified dashed frames.
            type FlowRun = { extId: number | null; firstEl: any; items: Array<{ el: any; idx: number }> };
            type SectionBucket = { sectionEl: any | null; isBaseSection: boolean; runs: FlowRun[] };
            const sectionBuckets: SectionBucket[] = [];

            const pushToBucket = (bucket: SectionBucket, el: any, idx: number) => {
              const extId = el?.__isExtensionNode ? Number(el.__extensionId) : null;
              const prevRun = bucket.runs[bucket.runs.length - 1];
              if (extId !== null && prevRun && prevRun.extId === extId) {
                prevRun.items.push({ el, idx });
              } else {
                bucket.runs.push({ extId, firstEl: el, items: [{ el, idx }] });
              }
            };

            docFlowList.forEach((el: any, idx: number) => {
              const isBaseSec = el?.type === 'section' && !el.__isExtensionNode;
              const isExtSec = el?.type === 'section' && Boolean(el.__isExtensionNode);
              if (isBaseSec) {
                const newBucket: SectionBucket = { sectionEl: el, isBaseSection: true, runs: [] };
                pushToBucket(newBucket, el, idx);
                sectionBuckets.push(newBucket);
              } else if (isExtSec) {
                const newBucket: SectionBucket = { sectionEl: el, isBaseSection: false, runs: [] };
                pushToBucket(newBucket, el, idx);
                sectionBuckets.push(newBucket);
              } else {
                let currentBucket = sectionBuckets[sectionBuckets.length - 1];
                if (!currentBucket) {
                  currentBucket = { sectionEl: null, isBaseSection: false, runs: [] };
                  sectionBuckets.push(currentBucket);
                }
                pushToBucket(currentBucket, el, idx);
              }
            });

            const renderFlowRun = (run: FlowRun, runKey: string) => {
              if (run.extId !== null) {
                const fe = run.firstEl;
                const extObj =
                  extensions.find((e) => e.id === run.extId) ||
                  (previewExtension && previewExtension.id === run.extId ? previewExtension : null);
                const extNeedsTranslate = extObj
                  ? shouldShowTranslateButton(collectExtensionTranslatableTexts(extObj).join(' '), language)
                  : false;
                const extTrState = translatedExtensions[run.extId];
                return (
                  <div
                    key={runKey}
                    data-ext-preview-target={run.extId}
                    style={{
                      padding: '0.9rem 1rem',
                      borderRadius: 12,
                      border: '1.5px dashed var(--accent-primary)',
                      background: 'rgba(var(--accent-rgb, 99, 102, 241), 0.06)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '1.25rem',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '0.14rem 0.55rem', borderRadius: 99, background: 'rgba(var(--accent-rgb, 99, 102, 241), 0.16)', color: 'var(--accent-primary)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                          <Puzzle size={12} />
                          {fe.__isPreview
                            ? `${language === 'es' ? 'Vista previa' : 'Preview'} · ${tGuide(fe.__extensionTitle)}`
                            : `${language === 'es' ? 'Extensión' : 'Extension'}: ${tGuide(fe.__extensionTitle)}`}
                        </span>
                        {fe.__anchorOrphaned && (
                          <span style={{ fontSize: '0.68rem', fontWeight: 600, padding: '0.1rem 0.45rem', borderRadius: 99, background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b' }}>
                            {language === 'es' ? 'Ubicación original eliminada' : 'Original anchor removed'}
                          </span>
                        )}
                      </div>
                      {extObj && extNeedsTranslate && (
                        <button
                          type="button"
                          onClick={() => handleTranslateExtension(extObj)}
                          disabled={Boolean(extTrState?.loading)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            fontSize: '0.74rem',
                            fontWeight: 600,
                            padding: '0.2rem 0.58rem',
                            borderRadius: 99,
                            border: '1px solid var(--border-color)',
                            background: extTrState?.show ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'var(--bg-secondary)',
                            color: extTrState?.show ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            cursor: 'pointer',
                          }}
                        >
                          <Languages size={12} />
                          {extTrState?.loading
                            ? language === 'es' ? 'Traduciendo...' : 'Translating...'
                            : extTrState?.show
                            ? language === 'es' ? 'Ver original' : 'Show original'
                            : language === 'es' ? 'Traducir' : 'Translate'}
                        </button>
                      )}
                    </div>
                    {run.items.map(({ el, idx }) => renderSingleFlowElement(el, idx, true))}
                  </div>
                );
              }
              return run.items.map(({ el, idx }) => renderSingleFlowElement(el, idx, false));
            };

            return (
              <>
                {renderInlineInsertRow('start', null, null)}
                {sectionBuckets.map((bucket, bucketIdx) => {
                  if (bucket.isBaseSection && bucket.sectionEl) {
                    const isSecCollapsed = Boolean(collapsedNodes[bucket.sectionEl.id]);
                    const lastRun = bucket.runs[bucket.runs.length - 1];
                    const lastEl = lastRun?.items?.[lastRun.items.length - 1]?.el ?? bucket.sectionEl;
                    return (
                      <React.Fragment key={`sec_bucket_${bucket.sectionEl.id}_${bucketIdx}`}>
                      <section
                        data-guide-section="true"
                        className="view-guide-section-card"
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: isSecCollapsed ? '0' : '1.15rem',
                          padding: isSecCollapsed
                            ? '0.85rem clamp(0.85rem, 2.2vw, 1.25rem)'
                            : 'clamp(0.95rem, 2.2vw, 1.25rem) clamp(0.85rem, 2.2vw, 1.25rem) clamp(1.1rem, 2.5vw, 1.4rem)',
                          borderRadius: '14px',
                          border: '1px solid color-mix(in srgb, var(--border-color) 82%, var(--accent-primary) 18%)',
                          borderLeft: '3px solid color-mix(in srgb, var(--accent-primary) 55%, var(--border-color))',
                          background: 'color-mix(in srgb, var(--bg-secondary) 72%, transparent)',
                          backdropFilter: 'blur(8px)',
                          boxShadow: '0 2px 10px rgba(0, 0, 0, 0.05)',
                          marginTop: bucketIdx > 0 ? '0.45rem' : 0,
                          transition: 'padding 0.2s ease, border-color 0.2s ease',
                        }}
                      >
                        {bucket.runs.map((run, runIdx) => {
                          if (isSecCollapsed && runIdx > 0) return null;
                          return renderFlowRun(run, `sec_${bucketIdx}_run_${run.extId ?? 'base'}_${runIdx}`);
                        })}
                      </section>
                      {bucketIdx < sectionBuckets.length - 1 &&
                        lastEl &&
                        renderInlineInsertRow('after_element', String(lastEl.id), bucket.sectionEl.title || lastEl.title, true)}
                      </React.Fragment>
                    );
                  }
                  return (
                    <React.Fragment key={`loose_bucket_${bucketIdx}`}>
                      {bucket.runs.map((run, runIdx) =>
                        renderFlowRun(run, `loose_${bucketIdx}_run_${run.extId ?? 'base'}_${runIdx}`)
                      )}
                    </React.Fragment>
                  );
                })}
                {renderInlineInsertRow('end', null, null, true)}
              </>
            );
          })()}
          {!isAuthenticated && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: '200px',
                background: 'linear-gradient(to bottom, transparent 0%, color-mix(in srgb, var(--bg-primary) 88%, transparent) 60%, var(--bg-primary) 100%)',
                pointerEvents: 'none'
              }}
            />
          )}
        </div>
        {!isAuthenticated && (
          <div
            className="glass-card"
            style={{
              marginTop: '-1rem',
              position: 'relative',
              zIndex: 2,
              padding: '1.75rem 1.5rem',
              borderRadius: '16px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-secondary)',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '0.8rem'
            }}
          >
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.25rem 0.7rem',
                borderRadius: '999px',
                fontSize: '0.75rem',
                fontWeight: 700,
                background: 'color-mix(in srgb, var(--accent-primary) 18%, transparent)',
                color: 'var(--accent-primary)'
              }}
            >
              <BookOpen size={13} />
              {language === 'es'
                ? `Vista previa · ${guide.total_count} obras en esta guía`
                : `Preview · ${guide.total_count} works in this guide`}
            </div>
            <h3 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {language === 'es'
                ? 'Crea tu cuenta gratis para ver la guía completa'
                : 'Create your free account to unlock the full guide'}
            </h3>
            <p style={{ margin: 0, maxWidth: '480px', fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {language === 'es'
                ? 'Explora todas las obras en orden, marca tu progreso paso a paso, guarda guías en tu Inicio y descubre reseñas de la comunidad.'
                : 'Explore every title in order, track your progress step by step, follow guides on your Home screen, and join the community.'}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', justifyContent: 'center', marginTop: '0.35rem' }}>
              <button
                type="button"
                onClick={() => navigate(`/register?next=${encodeURIComponent(`/guide/${guide.id}`)}`)}
                className="btn-primary"
                style={{ padding: '0.7rem 1.45rem', fontSize: '0.92rem', fontWeight: 700 }}
              >
                {language === 'es' ? 'Crear cuenta gratis' : 'Create free account'}
              </button>
              <button
                type="button"
                onClick={() => navigate(`/login?next=${encodeURIComponent(`/guide/${guide.id}`)}`)}
                className="btn-secondary"
                style={{ padding: '0.7rem 1.25rem', fontSize: '0.9rem', fontWeight: 600 }}
              >
                {language === 'es' ? 'Ya tengo cuenta · Iniciar sesión' : 'Sign in'}
              </button>
            </div>
          </div>
        )}
        </>
        ) : communityTab === 'extensions' ? (
          <GuideExtensionsTab
            guideId={guide.id}
            baseFlow={baseFlowList}
            currentUser={currentUser}
            extensions={extensions}
            loading={loadingExtensions}
            previewExtensionId={previewExtension?.id ?? null}
            focusedExtensionId={focusedExtensionId}
            onRefresh={() => fetchGuideExtensions(true)}
            onGuideRefresh={async () => {
              fetchListDetails();
            }}
            onPreview={(ext) => {
              setPreviewExtension(ext);
              if (ext) {
                handleSelectCommunityTab('guide');
                window.setTimeout(() => {
                  const targetEl =
                    document.querySelector<HTMLElement>(`[data-ext-preview-target="${ext.id}"]`) ||
                    document.querySelector<HTMLElement>(`[data-guide-item-id^="ext_${ext.id}_"]`);
                  if (targetEl) {
                    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }
                }, 120);
              }
            }}
            onStartCreate={startCreateExtension}
            onStartEdit={startEditExtension}
            onOpenProModal={() => setShowProModal(true)}
          />
        ) : communityTab === 'reviews' ? (
          guideReviews.length === 0 ? (
            <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.92rem', fontStyle: 'italic' }}>
              {language === 'es' ? 'Aún no hay reseñas en esta guía. ¡Sé el primero en valorarla!' : 'No reviews on this guide yet. Be the first to review it!'}
            </div>
          ) : (() => {
            const getReviewStarBand = (rating: number): 5 | 4 | 3 | 2 | 1 | null => {
              if (typeof rating !== 'number' || rating <= 0) return null;
              if (rating >= 5) return 5;
              if (rating >= 4) return 4;
              if (rating >= 3) return 3;
              if (rating >= 2) return 2;
              return 1;
            };

            const bandCounts: Record<1 | 2 | 3 | 4 | 5, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
            for (const rev of guideReviews) {
              const b = getReviewStarBand(rev.rating);
              if (b) bandCounts[b] += 1;
            }

            const filteredReviews = reviewStarFilter === 'all'
              ? [...guideReviews]
              : guideReviews.filter((rev: any) => getReviewStarBand(rev.rating) === reviewStarFilter);

            filteredReviews.sort((a: any, b: any) => {
              const tA = new Date(a.created_at || 0).getTime();
              const tB = new Date(b.created_at || 0).getTime();
              if (reviewSortMode === 'newest') {
                return tB - tA;
              }
              const vDiff = (b.votes_count || 0) - (a.votes_count || 0);
              if (vDiff !== 0) return vDiff;
              return tB - tA;
            });

            const bandTooltips: Record<1 | 2 | 3 | 4 | 5, string> = {
              5: '5.0 ★',
              4: '4.0 – 4.5 ★',
              3: '3.0 – 3.5 ★',
              2: '2.0 – 2.5 ★',
              1: '0.5 – 1.5 ★',
            };

            return (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {/* Star band filter & sort bar */}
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
                      {language === 'es' ? 'Todas' : 'All'} ({guideReviews.length})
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

                  {guideReviews.length > 1 && (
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

                {filteredReviews.length === 0 ? (
                  <div style={{ padding: '1.75rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.88rem', fontStyle: 'italic' }}>
                    {language === 'es' ? 'No hay reseñas con esta valoración.' : 'No reviews with this rating.'}
                  </div>
                ) : (
                  filteredReviews.map((rev: any, idx: number) => {
                    const isSpoilerHidden = Boolean(rev.is_spoiler && currentUser?.id !== rev.user_id && !revealedReviewSpoilers[rev.id]);
                    const isOwnRev = Boolean(currentUser?.id != null && rev.user_id === currentUser.id);
                    const canVoteRev = Boolean(currentUser && !isOwnRev);
                    return (
                      <div
                        key={rev.id}
                        style={{
                          display: 'flex',
                          gap: '0.75rem',
                          padding: '0.9rem 0',
                          borderBottom: idx < filteredReviews.length - 1 ? '1px solid var(--border-color)' : 'none',
                        }}
                      >
                    {(rev.photo_url || rev.user_photo_url) ? (
                      <img
                        src={rev.photo_url || rev.user_photo_url}
                        alt={rev.username}
                        loading="lazy"
                        decoding="async"
                        style={{ width: '34px', height: '34px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                      />
                    ) : (
                      <div style={{ width: '34px', height: '34px', borderRadius: '50%', background: 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.85rem', flexShrink: 0 }}>
                        {(rev.username || 'U').charAt(0).toUpperCase()}
                      </div>
                    )}

                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <AuthorUsername
                            username={rev.username}
                            deletedLabel={language === 'es' ? 'Usuario' : 'User'}
                            style={{ fontSize: '0.88rem' }}
                          />
                          {rev.created_at && (
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                              {new Date(rev.created_at).toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          {rev.is_spoiler && (
                            <span style={{
                              fontSize: '0.7rem',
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
                          {typeof rev.rating === 'number' && rev.rating > 0 && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.82rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245, 158, 11, 0.12)', padding: '0.18rem 0.52rem', borderRadius: '999px' }}>
                              <Star size={12} fill="#f59e0b" color="#f59e0b" />
                              {Number(rev.rating).toFixed(1)}
                            </span>
                          )}
                        </div>
                      </div>

                      {rev.content && (
                        <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.55, color: 'var(--text-primary)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                          {isSpoilerHidden ? (
                            <span
                              role="button"
                              tabIndex={0}
                              className="spoiler-text-hidden"
                              onClick={() => setRevealedReviewSpoilers(prev => ({ ...prev, [rev.id]: true }))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setRevealedReviewSpoilers(prev => ({ ...prev, [rev.id]: true }));
                                }
                              }}
                              title={language === 'es' ? 'Clic para mostrar el spoiler' : 'Click to reveal spoiler'}
                            >
                              {translatedReviews[rev.id]?.show ? translatedReviews[rev.id].text : rev.content}
                            </span>
                          ) : (
                            translatedReviews[rev.id]?.show ? translatedReviews[rev.id].text : rev.content
                          )}
                        </p>
                      )}

                      <div className="guide-comment-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', marginTop: '0.15rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          disabled={!canVoteRev}
                          onClick={canVoteRev ? () => handleVoteGuideReview(rev.id) : undefined}
                          title={isOwnRev ? (language === 'es' ? 'No puedes dar like a tu propia reseña' : 'You cannot like your own review') : undefined}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: rev.user_has_voted ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            padding: 0,
                            fontSize: '0.78rem',
                            fontWeight: rev.user_has_voted ? 600 : 500,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            cursor: canVoteRev ? 'pointer' : 'default',
                            transition: 'color 0.15s ease'
                          }}
                        >
                          <ThumbsUp size={13} fill={rev.user_has_voted ? 'currentColor' : 'none'} />
                          <span>{rev.votes_count || 0}</span>
                        </button>
                        {currentUser && rev.content && !isSpoilerHidden && (translatedReviews[rev.id]?.show || shouldShowTranslateButton(rev.content, language)) && (
                          <button
                            type="button"
                            disabled={translatedReviews[rev.id]?.loading}
                            onClick={() => handleTranslateReview(rev.id, rev.content)}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: translatedReviews[rev.id]?.show ? 'var(--accent-primary)' : 'var(--text-secondary)',
                              padding: 0,
                              fontSize: '0.76rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.28rem',
                              cursor: 'pointer'
                            }}
                          >
                            <Languages size={13} />
                            <span>
                              {translatedReviews[rev.id]?.loading
                                ? '...'
                                : translatedReviews[rev.id]?.show
                                  ? (language === 'es' ? 'Ver original' : 'Show original')
                                  : (language === 'es' ? 'Traducir' : 'Translate')}
                            </span>
                          </button>
                        )}
                        {currentUser && currentUser.id !== rev.user_id && Boolean(rev.content && rev.content.trim()) && (
                          <button
                            type="button"
                            onClick={() => handleReportGuideReview(rev.id)}
                            title={language === 'es' ? 'Reportar reseña' : 'Report review'}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'var(--text-muted)',
                              cursor: 'pointer',
                              padding: 0,
                              display: 'inline-flex',
                              alignItems: 'center',
                            }}
                            onMouseEnter={(e) => (e.currentTarget.style.color = '#f59e0b')}
                            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
                          >
                            <Flag size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                    );
                  })
                )}
              </div>
            );
          })()
        ) : (
        <>
        {/* Comments List */}
        {isLoadingComments ? (
          <div style={{ padding: '1.5rem', paddingBottom: '5.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
            {language === 'es' ? 'Cargando comentarios...' : 'Loading comments...'}
          </div>
        ) : comments.length === 0 ? (
          <div style={{ padding: '2rem 1rem 5.5rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.92rem', fontStyle: 'italic' }}>
            {language === 'es' ? 'Aún no hay comentarios en esta guía. ¡Sé el primero en opinar!' : 'No comments on this guide yet. Be the first to comment!'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', paddingBottom: '5.5rem' }}>
            {(() => {
              const rootNodes = buildCommentTree(comments);

              const renderReplyForm = (rootCommentId: number, targetCommentId: number, placeholderUser: string) => {
                if (replyTarget?.targetCommentId !== targetCommentId) return null;
                return (
                  <form
                    onSubmit={(e) => handlePostReply(e, rootCommentId)}
                    style={{
                      marginTop: '0.5rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.5rem'
                    }}
                  >
                    {replyMedia && (
                      <div>
                        <MediaAttachmentView
                          mediaUrl={replyMedia.url}
                          mediaType={replyMedia.type}
                          maxWidth="180px"
                          maxHeight="130px"
                          borderAccent
                          isRemovable
                          onRemove={() => setReplyMedia(null)}
                          removeTitle={language === 'es' ? 'Quitar multimedia' : 'Remove media'}
                          allowPausePlay={true}
                        />
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'flex-end' }}>
                      <AutoResizeCommentInput
                        inputRef={replyTextareaRef}
                        value={replyText}
                        onChange={setReplyText}
                        maxHeight={100}
                        placeholder={language === 'es' ? `Respondiendo a @${placeholderUser}...` : `Replying to @${placeholderUser}...`}
                        maxLength={2000}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: '0.5rem 0.85rem',
                          borderRadius: '18px',
                          border: '1px solid var(--border-color)',
                          background: 'var(--bg-primary)',
                          color: 'var(--text-primary)',
                          fontSize: '0.86rem',
                          outline: 'none'
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setReplyIsSpoiler(prev => { const next = !prev; showSpoilerToast(next, language); return next; })}
                        title={language === 'es' ? (replyIsSpoiler ? 'Quitar marca de spoiler' : 'Marcar como spoiler') : (replyIsSpoiler ? 'Remove spoiler tag' : 'Mark as spoiler')}
                        aria-pressed={replyIsSpoiler}
                        style={{
                          background: replyIsSpoiler ? 'rgba(239, 68, 68, 0.16)' : 'transparent',
                          border: replyIsSpoiler ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid transparent',
                          color: replyIsSpoiler ? '#ef4444' : 'var(--text-muted)',
                          borderRadius: '999px',
                          cursor: 'pointer',
                          padding: '0.32rem 0.45rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <EyeOff size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowReplyKlipy(true)}
                        title="KLIPY (GIFs / Memes / Audio)"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--accent-primary)',
                          cursor: 'pointer',
                          padding: '0.35rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}
                      >
                        <ImageIcon size={18} />
                      </button>
                      <button
                        type="submit"
                        disabled={(!replyText.trim() && !replyMedia) || isSubmittingComment}
                        className="btn-primary"
                        style={{
                          padding: '0.48rem 0.85rem',
                          borderRadius: '20px',
                          fontSize: '0.8rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}
                      >
                        <Send size={13} />
                      </button>
                    </div>
                  </form>
                );
              };

              const renderGuideCommentItem = (
                item: any,
                rootCommentId: number,
                isChild: boolean,
                collapseOptions?: {
                  hasReplies: boolean;
                  isCollapsed: boolean;
                  repliesCount: number;
                  onToggle: () => void;
                }
              ) => {
                const isReplyingHere = replyTarget?.targetCommentId === item.id;
                const isOwnItem = Boolean(currentUser?.id != null && item.user_id === currentUser.id);
                const canVoteItem = Boolean(currentUser && !isOwnItem);
                const canDeleteItem = Boolean(!item.is_deleted && currentUser && currentUser.id === item.user_id);
                const canReportItem = Boolean(!item.is_deleted && currentUser && currentUser.id !== item.user_id);
                const avatarSize = isChild ? '28px' : '34px';

                return (
                  <div
                    style={{
                      display: 'flex',
                      gap: '0.75rem',
                      padding: '0.65rem 0',
                    }}
                  >
                    {/* Avatar */}
                    {item.is_deleted ? (
                      <div style={{
                        width: avatarSize,
                        height: avatarSize,
                        borderRadius: '50%',
                        background: 'var(--bg-tertiary, rgba(255,255,255,0.05))',
                        color: 'var(--text-muted)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: isChild ? '0.75rem' : '0.85rem',
                        fontWeight: 700,
                        flexShrink: 0
                      }}>
                        ?
                      </div>
                    ) : item.photo_url ? (
                      <img
                        src={item.photo_url}
                        alt={item.creator_username}
                        style={{
                          width: avatarSize,
                          height: avatarSize,
                          borderRadius: '50%',
                          objectFit: 'cover',
                          flexShrink: 0
                        }}
                      />
                    ) : (
                      <div style={{
                        width: avatarSize,
                        height: avatarSize,
                        borderRadius: '50%',
                        background: 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))',
                        color: '#fff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: isChild ? '0.75rem' : '0.85rem',
                        fontWeight: 700,
                        flexShrink: 0
                      }}>
                        {(item.creator_username || 'U')[0].toUpperCase()}
                      </div>
                    )}

                    {/* Body */}
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.28rem' }}>
                      {/* Header */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <AuthorUsername
                          username={item.creator_username}
                          isDeleted={item.is_deleted}
                          deletedLabel={language === 'es' ? 'Usuario' : 'User'}
                          style={{ fontSize: '0.88rem' }}
                        />
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {formatCommentDate(item.created_at)}
                        </span>
                        {canDeleteItem && (
                          <button
                            type="button"
                            className="guide-comment-delete-btn"
                            onClick={() => handleDeleteComment(item.id)}
                            title={language === 'es' ? (isChild ? 'Eliminar respuesta' : 'Eliminar comentario') : (isChild ? 'Delete reply' : 'Delete comment')}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'var(--text-muted)',
                              cursor: 'pointer',
                              padding: '0.15rem',
                              display: 'inline-flex',
                              alignItems: 'center'
                            }}
                            onMouseEnter={(e) => (e.currentTarget.style.color = '#ef4444')}
                            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>

                      {/* Content & media */}
                      {item.is_deleted ? (
                        <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                          {language === 'es' ? 'Comentario eliminado.' : 'Comment deleted.'}
                        </p>
                      ) : (() => {
                        const isSpoilerHidden = Boolean(item.is_spoiler && currentUser?.id !== item.user_id && !revealedCommentSpoilers[item.id]);
                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.32rem' }}>
                            {item.is_spoiler && (
                              <span style={{
                                alignSelf: 'flex-start',
                                fontSize: '0.7rem',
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
                            {item.content && item.content.trim().length > 0 && (
                              <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-primary)', whiteSpace: 'pre-wrap', lineHeight: '1.5', wordBreak: 'break-word' }}>
                                {isSpoilerHidden ? (
                                  <span
                                    role="button"
                                    tabIndex={0}
                                    className="spoiler-text-hidden"
                                    onClick={() => setRevealedCommentSpoilers(prev => ({ ...prev, [item.id]: true }))}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setRevealedCommentSpoilers(prev => ({ ...prev, [item.id]: true }));
                                      }
                                    }}
                                    title={language === 'es' ? 'Clic para mostrar el spoiler' : 'Click to reveal spoiler'}
                                  >
                                    {renderCommentContent(translatedComments[item.id]?.show ? translatedComments[item.id].text : item.content)}
                                  </span>
                                ) : (
                                  renderCommentContent(translatedComments[item.id]?.show ? translatedComments[item.id].text : item.content)
                                )}
                              </p>
                            )}
                            {item.media_url && (
                              <div style={{ marginTop: '0.15rem' }}>
                                {isSpoilerHidden ? (
                                  <div
                                    role="button"
                                    tabIndex={0}
                                    className="spoiler-media-hidden"
                                    onClick={() => setRevealedCommentSpoilers(prev => ({ ...prev, [item.id]: true }))}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setRevealedCommentSpoilers(prev => ({ ...prev, [item.id]: true }));
                                      }
                                    }}
                                    title={language === 'es' ? 'Clic para mostrar el spoiler' : 'Click to reveal spoiler'}
                                  >
                                    <div className="spoiler-media-blur">
                                      <MediaAttachmentView
                                        mediaUrl={item.media_url}
                                        mediaType={item.media_type}
                                        maxWidth={isChild ? '260px' : '320px'}
                                        maxHeight={isChild ? '190px' : '220px'}
                                        allowPausePlay={false}
                                      />
                                    </div>
                                  </div>
                                ) : (
                                  <MediaAttachmentView
                                    mediaUrl={item.media_url}
                                    mediaType={item.media_type}
                                    maxWidth={isChild ? '260px' : '320px'}
                                    maxHeight={isChild ? '190px' : '220px'}
                                    allowPausePlay={true}
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Actions */}
                      <div className="guide-comment-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', marginTop: '0.15rem', flexWrap: 'wrap' }}>
                        {!item.is_deleted && (
                          <button
                            type="button"
                            disabled={!canVoteItem}
                            onClick={canVoteItem ? () => handleVoteComment(item.id) : undefined}
                            title={isOwnItem ? (language === 'es' ? (isChild ? 'No puedes dar like a tu propia respuesta' : 'No puedes dar like a tu propio comentario') : (isChild ? 'You cannot like your own reply' : 'You cannot like your own comment')) : undefined}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: item.is_voted_by_me ? 'var(--accent-primary)' : 'var(--text-secondary)',
                              padding: 0,
                              fontSize: '0.78rem',
                              fontWeight: item.is_voted_by_me ? 600 : 500,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem',
                              cursor: canVoteItem ? 'pointer' : 'default',
                              transition: 'color 0.15s ease'
                            }}
                          >
                            <ThumbsUp size={13} fill={item.is_voted_by_me ? 'currentColor' : 'none'} />
                            <span>{item.vote_count}</span>
                          </button>
                        )}

                        {currentUser && !item.is_deleted && (
                          <button
                            type="button"
                            onClick={() => handleOpenReply(rootCommentId, item.id, item.creator_username)}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: isReplyingHere ? 'var(--accent-primary)' : 'var(--text-secondary)',
                              fontSize: '0.78rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem',
                              padding: 0
                            }}
                          >
                            <Reply size={13} />
                            <span>{isReplyingHere ? (language === 'es' ? 'Cancelar' : 'Cancel') : (language === 'es' ? 'Responder' : 'Reply')}</span>
                          </button>
                        )}

                        {currentUser && !item.is_deleted && item.content && (translatedComments[item.id]?.show || shouldShowTranslateButton(item.content, language)) && (
                          <button
                            type="button"
                            disabled={translatedComments[item.id]?.loading}
                            onClick={() => handleTranslateComment(item.id, item.content || '')}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: translatedComments[item.id]?.show ? 'var(--accent-primary)' : 'var(--text-secondary)',
                              padding: 0,
                              fontSize: '0.76rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.28rem',
                              cursor: 'pointer'
                            }}
                          >
                            <Languages size={13} />
                            <span>
                              {translatedComments[item.id]?.loading
                                ? '...'
                                : translatedComments[item.id]?.show
                                  ? (language === 'es' ? 'Ver original' : 'Show original')
                                  : (language === 'es' ? 'Traducir' : 'Translate')}
                            </span>
                          </button>
                        )}

                        {canReportItem && (
                          <button
                            type="button"
                            onClick={() => handleReportComment(item.id)}
                            title={language === 'es' ? 'Reportar' : 'Report'}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'var(--text-muted)',
                              cursor: 'pointer',
                              padding: 0,
                              display: 'inline-flex',
                              alignItems: 'center'
                            }}
                            onMouseEnter={(e) => (e.currentTarget.style.color = '#f59e0b')}
                            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
                          >
                            <Flag size={12} />
                          </button>
                        )}
                      </div>

                      {collapseOptions?.hasReplies && (
                        <div style={{ marginTop: '0.28rem' }}>
                          <button
                            type="button"
                            onClick={collapseOptions.onToggle}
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
                            {collapseOptions.isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                            <span>
                              {collapseOptions.isCollapsed
                                ? (language === 'es' ? `Mostrar ${collapseOptions.repliesCount} ${collapseOptions.repliesCount === 1 ? 'respuesta' : 'respuestas'}` : `Show ${collapseOptions.repliesCount} ${collapseOptions.repliesCount === 1 ? 'reply' : 'replies'}`)
                                : (language === 'es' ? `Ocultar ${collapseOptions.repliesCount} ${collapseOptions.repliesCount === 1 ? 'respuesta' : 'respuestas'}` : `Hide ${collapseOptions.repliesCount} ${collapseOptions.repliesCount === 1 ? 'reply' : 'replies'}`)
                              }
                            </span>
                          </button>
                        </div>
                      )}

                      {/* Unified Reply composer lives in bottom bar */}
                    </div>
                  </div>
                );
              };

              return (
                <>
                  {rootNodes.length > 1 && (
                    <CommentSortBar
                      sortMode={commentSortMode}
                      onChange={setCommentSortMode}
                      language={language}
                    />
                  )}
                  {rootNodes.map((node) => {
                    const isCollapsed = collapsedReplies[node.id] !== false;
                    const hasReplies = node.replies && node.replies.length > 0;
                    const replyLimit = visibleRepliesCount[node.id] ?? REPLIES_PAGE_SIZE;
                    const visibleNodeReplies = hasReplies ? node.replies.slice(0, replyLimit) : [];
                    const remainingNodeReplies = hasReplies ? node.replies.length - visibleNodeReplies.length : 0;

                    return (
                      <div key={node.id} style={{ display: 'flex', flexDirection: 'column' }}>
                        {renderGuideCommentItem(node, node.id, false, {
                          hasReplies,
                          isCollapsed,
                          repliesCount: node.replies.length,
                          onToggle: () => toggleCollapseReplies(node.id),
                        })}

                        {/* Single-Level Replies Container */}
                        {hasReplies && !isCollapsed && (
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              marginLeft: '1rem',
                              paddingLeft: '1rem',
                              borderLeft: '2px solid var(--border-color)',
                            }}
                          >
                            {visibleNodeReplies.map((reply) => (
                              <div key={reply.id}>
                                {renderGuideCommentItem(reply, node.id, true)}
                              </div>
                            ))}
                            {remainingNodeReplies > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setVisibleRepliesCount(prev => ({
                                    ...prev,
                                    [node.id]: (prev[node.id] ?? REPLIES_PAGE_SIZE) + REPLIES_PAGE_SIZE
                                  }))
                                }
                                style={{
                                  alignSelf: 'flex-start',
                                  marginTop: '0.25rem',
                                  marginBottom: '0.35rem',
                                  padding: '0.3rem 0.8rem',
                                  borderRadius: '999px',
                                  background: 'var(--bg-tertiary)',
                                  border: '1px solid var(--border-color)',
                                  color: 'var(--accent-primary)',
                                  fontSize: '0.78rem',
                                  fontWeight: 600,
                                  cursor: 'pointer'
                                }}
                              >
                                {language === 'es'
                                  ? `Cargar más respuestas (${remainingNodeReplies})`
                                  : `Load more replies (${remainingNodeReplies})`}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </>
              );
            })()}
          </div>
        )}
        </>
        )}
      </div>

      {/* Non-intrusive Guide AdBanner */}
      <AdBanner />

      {selectedItem && (() => {
        const currentLibItem = libraryItems.find((x: any) => x.external_id === selectedItem.external_id && x.item_type === selectedItem.item_type) || selectedItem;
        const isFav = Boolean(currentLibItem?.is_favorite);

        const handleToggleFavorite = async (itemId: number, currentFav: boolean) => {
          try {
            await apiClient.put(`/library/${itemId}`, { is_favorite: !currentFav });
            setLibraryItems((prev: any[]) => prev.map(item => item.id === itemId ? { ...item, is_favorite: !currentFav } : item));
            if (selectedItem && selectedItem.id === itemId) {
              setSelectedItem((prev: any) => prev ? { ...prev, is_favorite: !currentFav } : null);
            }
          } catch (err) {
            console.error("Failed to toggle favorite in ViewGuide", err);
          }
        };

        return (
          <ItemDetailsModal
            item={currentLibItem}
            isOwnProfile={!!currentUser}
            onClose={() => setSelectedItem(null)}
            onUpdate={() => {
              fetchListDetails();
              apiClient.get('/library/').then(res => setLibraryItems(res.data || [])).catch(() => {});
            }}
            onOpenItem={(item) => handleOpenItemDetails(item)}
            isFavorite={isFav}
            onToggleFavorite={handleToggleFavorite}
          />
        );
      })()}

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

      {/* Replace Followed Guide Modal */}
      <ReplaceSavedGuideModal
        isOpen={replaceGuideModal.isOpen}
        onClose={() => setReplaceGuideModal({ isOpen: false, guideToReplaceTitle: '' })}
        targetGuideTitle={guide?.title || ''}
        guideToReplaceTitle={replaceGuideModal.guideToReplaceTitle}
        onConfirmReplace={() => handleToggleSaveGuide(true)}
        onOpenProModal={() => setShowProModal(true)}
      />

      {/* Replace Extension Modal (triggered from Preview banner) */}
      <ReplaceExtensionModal
        isOpen={Boolean(previewReplacePrompt)}
        activeTitle={previewReplacePrompt?.activeTitle || ''}
        targetTitle={previewReplacePrompt?.targetExt.title || ''}
        isSubmitting={isReplacingPreviewExt}
        onClose={() => setPreviewReplacePrompt(null)}
        onConfirmReplace={async () => {
          if (!previewReplacePrompt || isReplacingPreviewExt) return;
          setIsReplacingPreviewExt(true);
          try {
            await apiClient.post(
              `/additions/additions/${previewReplacePrompt.targetExt.id}/adopt`,
              { replace_addition_id: previewReplacePrompt.activeId }
            );
            setPreviewReplacePrompt(null);
            setPreviewExtension(null);
            await fetchGuideExtensions(true);
            fetchListDetails();
          } catch {
            setPreviewReplacePrompt(null);
          } finally {
            setIsReplacingPreviewExt(false);
          }
        }}
        onViewPremium={() => setShowProModal(true)}
      />

      {/* Pro Modal */}
      {showProModal && (
        <ProModal onClose={() => setShowProModal(false)} />
      )}

      {/* API Data & Image Attribution Footer (always visible, including guests) */}
      {(() => {
        const items = guide.items || [];
        const sd = guide.section_descriptions || {};
        const artUrls = [sd.banner_url, sd.background_url, sd.bg_url]
          .filter(Boolean)
          .map((u: any) => String(u).toLowerCase());

        let hasTrakt = false;
        let hasTvMaze = false;
        let hasOpenLibrary = false;
        let hasInventaire = false;
        let hasMetron = false;
        let hasAniList = false;
        let hasIgdb = false;
        let hasFanart = artUrls.some((u) => u.includes('fanart.tv'));

        for (const it of items) {
          const ext = String(it?.external_id || '').toLowerCase();
          const img = String(it?.image_url || '').toLowerCase();
          const iType = String(it?.item_type || '').toLowerCase();
          if (ext.startsWith('manual-')) continue;

          if (ext.includes('trakt') || iType === 'movie') hasTrakt = true;
          if (ext.includes('tvm') || img.includes('tvmaze.com')) hasTvMaze = true;
          if (ext.startsWith('ol_') || ext.startsWith('ol') || ext.includes('/works/') || img.includes('openlibrary.org')) hasOpenLibrary = true;
          if (ext.startsWith('inv_') || img.includes('inventaire.io')) hasInventaire = true;
          if (ext.startsWith('metron_') || img.includes('metron.cloud')) hasMetron = true;
          if (ext.startsWith('anilist_') || img.includes('anilist.co')) hasAniList = true;
          if (ext.startsWith('igdb_') || img.includes('igdb.com')) hasIgdb = true;
          if (img.includes('fanart.tv')) hasFanart = true;
        }

        const sources: string[] = [];
        if (hasTrakt) sources.push('Trakt');
        if (hasTvMaze) sources.push('TVMaze');
        if (hasOpenLibrary) sources.push('Open Library');
        if (hasInventaire) sources.push('Inventaire');
        if (hasMetron) sources.push('Metron');
        if (hasAniList) sources.push('AniList');
        if (hasIgdb) sources.push('IGDB');
        if (hasFanart) sources.push('Fanart.tv');
        if (sources.length === 0) return null;
        return (
          <footer
            style={{
              marginTop: '1.5rem',
              padding: '0.75rem 0.5rem 0.25rem',
              borderTop: '1px solid var(--border-color)',
              textAlign: 'center',
              fontSize: '0.72rem',
              color: 'var(--text-muted)',
              opacity: 0.78,
              lineHeight: 1.4,
            }}
          >
            {language === 'es'
              ? `Datos e imágenes provistos por ${sources.join(', ')}.`
              : `Data & images provided by ${sources.join(', ')}.`}
          </footer>
        );
      })()}

      {/* Report Modal */}
      <ReportModal
        isOpen={reportTarget !== null}
        onClose={() => setReportTarget(null)}
        onSubmit={handleSubmitReport}
        includeSpoilerOption={reportTarget?.type === 'review'}
        targetLabel={
          reportTarget?.type === 'review'
            ? (language === 'es' ? 'reseña' : 'review')
            : reportTarget?.type === 'guide'
              ? (language === 'es' ? 'guía' : 'guide')
              : (language === 'es' ? 'comentario' : 'comment')
        }
      />
      {/* Share Guide Modal */}
      <ShareGuideModal
        isOpen={showShareModal}
        onClose={() => setShowShareModal(false)}
        guide={
          guide
            ? {
                id: guide.id,
                title: tGuide(guide.title),
                description: guide.description ? tGuide(guide.description) : null,
                creatorUsername: guide.creator_username,
                itemsCount: guideProgressStats.total_count || 0,
                skippedCount: guideProgressStats.skipped_count || 0,
                averageRating: guide.average_rating,
                bannerUrl: canShowGuideImages ? guide.section_descriptions?.banner_url : null,
                coverUrl: guide.items?.find((it: any) => it.image_url)?.image_url || null,
                accentColor: guide.section_descriptions?.accent_color || null,
                completedCount: guideProgressStats.completed_count,
                progressPercent: guideProgressStats.progress_percentage,
                isFollowing: isSaved,
              }
            : null
        }
      />
      {/* Delete Guide Confirmation Modal */}
      <ConfirmModal
        isOpen={showDeleteGuideConfirm}
        title={language === 'es' ? '¿Eliminar esta guía?' : 'Delete this guide?'}
        message={
          language === 'es'
            ? 'Esta acción eliminará la guía y sus elementos de forma permanente.'
            : 'This action will permanently delete this guide and its items.'
        }
        confirmText={language === 'es' ? 'Eliminar guía' : 'Delete guide'}
        type="danger"
        isLoading={deletingGuide}
        onConfirm={handleConfirmDeleteGuide}
        onClose={() => closeDeleteGuideConfirm(true)}
      />
      {/* Floating Scroll Navigation FAB (next section on tap, bottom on hold, top when at bottom) */}
      {communityTab === 'guide' && !extComposer && (
        <GuideScrollFab language={language} />
      )}
      {/* Floating Create Extension FAB on Extensions tab (icon-only with + badge, only while following guide) */}
      {communityTab === 'extensions' && !extComposer && !previewExtension && isAuthenticated && guide && isSaved &&
        createPortal(
          <button
            type="button"
            className="btn-primary ext-fab-btn"
            onClick={() => {
              startCreateExtension();
            }}
            title={language === 'es' ? 'Crear extensión' : 'Create extension'}
            aria-label={language === 'es' ? 'Crear extensión' : 'Create extension'}
            style={{
              position: 'fixed',
              bottom: '1.5rem',
              right: '1.5rem',
              zIndex: 900,
              width: 52,
              height: 52,
              padding: 0,
              borderRadius: '50%',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.38)',
            }}
          >
            <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <Puzzle size={22} style={{ transform: 'translate(-1px, -1px)' }} />
              <Plus
                size={11}
                strokeWidth={3.5}
                style={{
                  position: 'absolute',
                  bottom: -2,
                  right: -3,
                  background: 'transparent',
                }}
              />
            </span>
          </button>,
          document.body
        )}

      {/* Fixed Bottom Comment Composer Bar for Guide Comments Tab */}
      {communityTab === 'comments' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="guide-comments-composer-bar" style={guideAccentCssVars}>
            <div className="guide-comments-composer-shell">
              <div className="guide-comments-composer-inner">
              {currentUser ? (
                <form onSubmit={handlePostComment}>
                  {replyTarget && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        marginBottom: '0.7rem',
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
                  {commentMedia && (
                    <div style={{ marginBottom: '0.65rem' }}>
                      <MediaAttachmentView
                        mediaUrl={commentMedia.url}
                        mediaType={commentMedia.type}
                        maxWidth="220px"
                        maxHeight="140px"
                        borderAccent
                        isRemovable
                        onRemove={() => setCommentMedia(null)}
                        removeTitle={language === 'es' ? 'Quitar multimedia' : 'Remove media'}
                        allowPausePlay={true}
                      />
                    </div>
                  )}
                  <div className={`guide-comment-input-row${(newCommentText.trim() || commentMedia || replyTarget) ? ' is-expanded' : ''}`} style={{ display: 'flex', gap: '0.4rem', alignItems: 'flex-end' }}>
                    <AutoResizeCommentInput
                      inputRef={commentInputRef}
                      value={newCommentText}
                      onChange={setNewCommentText}
                      maxHeight={120}
                      maxLength={2000}
                      placeholder={
                        replyTarget
                          ? (language === 'es' ? `Responder a @${replyTarget.replyToUser}...` : `Reply to @${replyTarget.replyToUser}...`)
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
                        outline: 'none'
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setCommentIsSpoiler(prev => { const next = !prev; showSpoilerToast(next, language); return next; })}
                      title={language === 'es' ? (commentIsSpoiler ? 'Quitar marca de spoiler' : 'Marcar como spoiler') : (commentIsSpoiler ? 'Remove spoiler tag' : 'Mark as spoiler')}
                      aria-pressed={commentIsSpoiler}
                      style={{
                        background: commentIsSpoiler ? 'rgba(239, 68, 68, 0.16)' : 'transparent',
                        border: commentIsSpoiler ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid transparent',
                        color: commentIsSpoiler ? '#ef4444' : 'var(--text-muted)',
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
                      onClick={() => setShowCommentKlipy(true)}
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
                        flexShrink: 0
                      }}
                    >
                      <ImageIcon size={20} />
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmittingComment || (!newCommentText.trim() && !commentMedia)}
                      className="btn-primary"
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
              ) : (
                <div style={{ padding: '0.25rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  {language === 'es' ? 'Inicia sesión para comentar.' : 'Log in to comment.'}
                </div>
              )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Klipy Pickers for Guide Comments & Replies */}
      {showCommentKlipy && (
        <KlipyPicker
          isOpen={true}
          onClose={() => setShowCommentKlipy(false)}
          onSelectMedia={(m) => {
            setCommentMedia(m);
            setShowCommentKlipy(false);
          }}
        />
      )}

      {showReplyKlipy && (
        <KlipyPicker
          isOpen={true}
          onClose={() => setShowReplyKlipy(false)}
          onSelectMedia={(m) => {
            setReplyMedia(m);
            setShowReplyKlipy(false);
          }}
        />
      )}
    </div>
  );
};
export default ViewGuide;

