import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Plus,
  Minus,
  Check,
  CornerDownRight,
  ThumbsUp,
  Users,
  Eye,
  EyeOff,
  X,
  MessageSquare,
  Flag,
  Link2,
  Pencil,
  Trash2,
  Puzzle,
  ArrowUpDown,
  Lock,
  Globe,
  Sparkles,
  Loader2,
  Send,
  Image as ImageIcon,
  Languages,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Reply,
  MoreVertical,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { useTranslation } from '../context/LanguageContext';
import { getUserPlanTier } from '../utils/planPermissions';
import { getCategoryColor } from '../utils/categoryOrder';
import { shouldShowTranslateButton } from '../utils/languageDetect';
import { AuthorUsername, renderFormattedContentWithMentions } from './MentionTag';
import { ReportModal } from './ReportModal';
import { ReplaceExtensionModal } from './ReplaceExtensionModal';
import { MediaAttachmentView } from './ItemDetailsModal';
import { KlipyPicker, type SelectedKlipyMedia } from './KlipyPicker';
import { AutoResizeCommentInput } from './AutoResizeCommentInput';
import { CommentSortBar } from './CommentSortBar';
import { sortRootComments, type CommentSortMode } from '../utils/commentSort';
import {
  collectExtensionTranslatableTexts,
  countExtensionStats,
  describeExtensionPlacements,
  type ExtensionComment,
  type GuideExtension,
} from '../utils/guideExtensions';

interface GuideExtensionsTabProps {
  guideId: number;
  baseFlow: any[];
  currentUser: any;
  extensions: GuideExtension[];
  loading: boolean;
  previewExtensionId: number | null;
  focusedExtensionId?: number | null;
  onRefresh: () => Promise<void>;
  onGuideRefresh: () => Promise<void>;
  onPreview: (ext: GuideExtension | null) => void;
  onStartCreate?: () => void;
  onStartEdit?: (ext: GuideExtension) => void;
  onOpenProModal?: () => void;
}

const ExtensionItemsPreviewRow: React.FC<{
  items: GuideExtension['items'];
  language: string;
}> = ({ items, language }) => {
  const [expanded, setExpanded] = useState(false);
  const [visibleCount, setVisibleCount] = useState<number>(items.length);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const measureRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (expanded) return;
    const container = containerRef.current;
    const measure = measureRef.current;
    if (!container || !measure) return;

    const computeFit = () => {
      const availWidth = container.clientWidth;
      if (availWidth <= 0) return;
      const chips = Array.from(measure.children) as HTMLElement[];
      if (chips.length === 0) return;

      const GAP = 6.4; // 0.4rem
      const MORE_BTN_RESERVE = 112; // safe reserve for "Ver XX más" / "Show XX more"

      // First check if ALL items fit in a single row without any "Show more" button
      let totalAll = 0;
      for (let i = 0; i < chips.length; i++) {
        totalAll += chips[i].offsetWidth + (i > 0 ? GAP : 0);
      }
      if (totalAll <= availWidth) {
        setVisibleCount(chips.length);
        return;
      }

      // Otherwise fit as many items as possible while reserving room for the "Ver X más" button
      let used = 0;
      let count = 0;
      for (let i = 0; i < chips.length; i++) {
        const w = chips[i].offsetWidth + (i > 0 ? GAP : 0);
        if (used + w + GAP + MORE_BTN_RESERVE <= availWidth) {
          used += w;
          count += 1;
        } else {
          break;
        }
      }
      setVisibleCount(Math.max(1, count));
    };

    computeFit();
    const ro = new ResizeObserver(computeFit);
    ro.observe(container);
    return () => ro.disconnect();
  }, [items, expanded, language]);

  const displayedItems = expanded ? items : items.slice(0, visibleCount);
  const hiddenCount = items.length - displayedItems.length;

  const renderChip = (it: GuideExtension['items'][number]) => (
    <div
      key={it.id}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.42rem',
        padding: '0.24rem 0.55rem 0.24rem 0.28rem',
        borderRadius: 8,
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-color)',
        flexShrink: 0,
        maxWidth: '100%',
      }}
    >
      {it.image_url ? (
        <img
          src={it.image_url}
          alt={it.title}
          loading="lazy"
          style={{ width: 22, height: 32, objectFit: 'cover', borderRadius: 4, flexShrink: 0 }}
        />
      ) : (
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: getCategoryColor(it.item_type),
            marginLeft: 4,
            flexShrink: 0,
          }}
        />
      )}
      <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 185 }}>
        {it.title}
      </span>
    </div>
  );

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      {/* Off-flow hidden row used purely to measure true chip widths */}
      {!expanded && (
        <div
          ref={measureRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            visibility: 'hidden',
            pointerEvents: 'none',
            display: 'flex',
            flexWrap: 'nowrap',
            gap: '0.4rem',
            width: 'max-content',
            height: 0,
            overflow: 'hidden',
          }}
        >
          {items.map(renderChip)}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          flexWrap: expanded ? 'wrap' : 'nowrap',
          alignItems: 'center',
          gap: '0.4rem',
          overflow: 'hidden',
        }}
      >
        {displayedItems.map(renderChip)}
        {!expanded && hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            style={{
              height: 40,
              fontSize: '0.78rem',
              fontWeight: 600,
              padding: '0 0.75rem',
              borderRadius: 8,
              border: '1px solid color-mix(in srgb, var(--accent-primary) 35%, transparent)',
              background: 'color-mix(in srgb, var(--accent-primary) 12%, transparent)',
              color: 'var(--accent-primary)',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
            }}
          >
            <span>{language === 'es' ? `Ver ${hiddenCount} más` : `Show ${hiddenCount} more`}</span>
            <ChevronDown size={13} />
          </button>
        )}
        {expanded && visibleCount < items.length && (
          <button
            type="button"
            onClick={() => setExpanded(false)}
            style={{
              height: 40,
              fontSize: '0.78rem',
              fontWeight: 600,
              padding: '0 0.75rem',
              borderRadius: 8,
              border: '1px solid var(--border-color)',
              background: 'var(--bg-secondary)',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
            }}
          >
            <span>{language === 'es' ? 'Ver menos' : 'Show less'}</span>
            <ChevronUp size={13} />
          </button>
        )}
      </div>
    </div>
  );
};

export const GuideExtensionsTab: React.FC<GuideExtensionsTabProps> = ({
  guideId,
  baseFlow,
  currentUser,
  extensions,
  loading,
  previewExtensionId,
  focusedExtensionId,
  onRefresh,
  onGuideRefresh,
  onPreview,
  onStartCreate,
  onStartEdit,
  onOpenProModal,
}) => {
  const navigate = useNavigate();
  const { language } = useTranslation();
  const [notice, setNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const showToast = (text: string, type: 'success' | 'error' | 'info' = 'info') => {
    setNotice({ text, type });
    window.setTimeout(() => setNotice((prev) => (prev?.text === text ? null : prev)), 4000);
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'top' | 'popular' | 'recent'>('top');
  const [filterMode, setFilterMode] = useState<'all' | 'active' | 'mine'>('all');
  const [commentSortMode, setCommentSortMode] = useState<CommentSortMode>('relevance');
  const [busyId, setBusyId] = useState<number | null>(null);

  // Expanded details/comments per extension
  const [expandedExtId, setExpandedExtId] = useState<number | null>(null);
  const [commentsByExt, setCommentsByExt] = useState<Record<number, ExtensionComment[]>>({});
  const [loadingComments, setLoadingComments] = useState<Record<number, boolean>>({});
  const [newCommentText, setNewCommentText] = useState<Record<number, string>>({});
  const [newCommentMedia, setNewCommentMedia] = useState<Record<number, SelectedKlipyMedia | null>>({});
  const [newCommentSpoiler, setNewCommentSpoiler] = useState<Record<number, boolean>>({});
  const [replyTo, setReplyTo] = useState<{ extId: number; commentId: number; username: string } | null>(null);
  const detailCommentInputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const pushedDetailHistoryRef = React.useRef(false);
  const [klipyTarget, setKlipyTarget] = useState<{ type: 'comment'; extId: number } | null>(null);
  const [revealedCommentSpoilers, setRevealedCommentSpoilers] = useState<Record<number, boolean>>({});
  const [collapsedReplies, setCollapsedReplies] = useState<Record<number, boolean>>({});
  const [translatedComments, setTranslatedComments] = useState<Record<number, { text: string; show: boolean; loading: boolean }>>({});
  const [translatedExts, setTranslatedExts] = useState<Record<number, { map: Record<string, string>; show: boolean; loading: boolean }>>({});

  // Replace extension modal for Free/Pack 1-per-guide limit
  const [openMenuExtId, setOpenMenuExtId] = useState<number | null>(null);
  const [hoveredRemoveId, setHoveredRemoveId] = useState<number | null>(null);
  const [sheetDragY, setSheetDragY] = useState(0);
  const [isSheetDragging, setIsSheetDragging] = useState(false);
  const sheetStartYRef = React.useRef<number | null>(null);
  const sheetStartTimeRef = React.useRef<number>(0);
  const menuPushedHistoryRef = React.useRef(false);
  const isMobileMenu = typeof window !== 'undefined' && window.innerWidth < 760;
  const [replacePrompt, setReplacePrompt] = useState<{
    targetExt: GuideExtension;
    activeId: number;
    activeTitle: string;
  } | null>(null);

  // Report modal state
  const [reportTarget, setReportTarget] = useState<{
    type: 'extension' | 'comment';
    id: number;
    label: string;
  } | null>(null);

  const isPremium = useMemo(() => getUserPlanTier(currentUser) === 'premium', [currentUser]);

  const closeExtMenu = (popHistory = true) => {
    setOpenMenuExtId(null);
    if (menuPushedHistoryRef.current && window.history.state?.extCardMenu) {
      menuPushedHistoryRef.current = false;
      if (popHistory) {
        window.history.back();
      } else {
        window.history.replaceState({ ...(window.history.state || {}), extCardMenu: false }, '', window.location.href);
      }
    } else {
      menuPushedHistoryRef.current = false;
    }
  };

  useEffect(() => {
    if (openMenuExtId === null) return;
    if (!window.history.state?.extCardMenu) {
      window.history.pushState({ ...(window.history.state || {}), extCardMenu: true }, '', window.location.href);
      menuPushedHistoryRef.current = true;
    }
    const onDocClick = () => closeExtMenu(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeExtMenu(true);
    };
    const onPopState = () => {
      if (!window.history.state?.extCardMenu) {
        menuPushedHistoryRef.current = false;
        setOpenMenuExtId(null);
      }
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKey);
    window.addEventListener('popstate', onPopState);
    return () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onPopState);
    };
  }, [openMenuExtId]);

  useEffect(() => {
    if (!replyTo) return;
    const raf = window.requestAnimationFrame(() => {
      const el = detailCommentInputRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [replyTo]);

  const closeDetailModal = (popHistory = true) => {
    setExpandedExtId(null);
    setReplyTo(null);
    if (pushedDetailHistoryRef.current && window.history.state?.extDetailModal) {
      pushedDetailHistoryRef.current = false;
      if (popHistory) {
        window.history.back();
      } else {
        window.history.replaceState({ ...(window.history.state || {}), extDetailModal: false }, '', window.location.href);
      }
    } else {
      pushedDetailHistoryRef.current = false;
    }
  };

  useEffect(() => {
    if (expandedExtId === null) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (!window.history.state?.extDetailModal) {
      window.history.pushState({ ...(window.history.state || {}), extDetailModal: true }, '', window.location.href);
      pushedDetailHistoryRef.current = true;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDetailModal(true);
    };
    const onPopState = () => {
      if (!window.history.state?.extDetailModal) {
        pushedDetailHistoryRef.current = false;
        setExpandedExtId(null);
        setReplyTo(null);
      }
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('popstate', onPopState);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onPopState);
    };
  }, [expandedExtId]);

  const lastScrolledFocusRef = React.useRef<number | null>(null);

  useEffect(() => {
    if (!focusedExtensionId || loading) return;
    if (lastScrolledFocusRef.current === focusedExtensionId) return;
    if (!extensions.some((e) => e.id === focusedExtensionId)) return;
    lastScrolledFocusRef.current = focusedExtensionId;
    const raf = window.requestAnimationFrame(() => {
      const cardEl = document.querySelector<HTMLElement>(`[data-ext-card-id="${focusedExtensionId}"]`);
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [focusedExtensionId, loading, extensions]);

  const loadComments = async (extId: number) => {
    setLoadingComments((prev) => ({ ...prev, [extId]: true }));
    try {
      const res = await apiClient.get(`/additions/additions/${extId}/comments`);
      setCommentsByExt((prev) => ({ ...prev, [extId]: Array.isArray(res.data) ? res.data : [] }));
    } catch {
      setCommentsByExt((prev) => ({ ...prev, [extId]: [] }));
    } finally {
      setLoadingComments((prev) => ({ ...prev, [extId]: false }));
    }
  };

  const toggleExpand = (extId: number) => {
    if (expandedExtId === extId) {
      closeDetailModal(true);
    } else {
      setExpandedExtId(extId);
      setReplyTo(null);
      if (!commentsByExt[extId]) {
        loadComments(extId);
      }
    }
  };

  const handleAdopt = async (ext: GuideExtension, replaceAdditionId?: number) => {
    if (!currentUser) {
      navigate(`/login?next=/guide/${guideId}?tab=extensions`);
      return;
    }
    setBusyId(ext.id);
    try {
      const res = await apiClient.post(
        `/additions/additions/${ext.id}/adopt`,
        replaceAdditionId ? { replace_addition_id: replaceAdditionId } : {}
      );
      setReplacePrompt(null);
      if (previewExtensionId === ext.id) onPreview(null);
      showToast(
        res.data?.auto_followed_guide
          ? language === 'es'
            ? 'Extensión agregada y guía añadida a tu seguimiento.'
            : 'Extension added and guide added to your tracking.'
          : language === 'es'
          ? 'Extensión agregada a tu seguimiento.'
          : 'Extension added to your tracking.',
        'success'
      );
      await Promise.all([onRefresh(), onGuideRefresh()]);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      if (err?.response?.status === 409 && detail?.code === 'EXTENSION_LIMIT_REACHED') {
        setReplacePrompt({
          targetExt: ext,
          activeId: detail.active_addition_id,
          activeTitle: detail.active_addition_title,
        });
      } else {
        showToast(
          typeof detail === 'string'
            ? detail
            : language === 'es'
            ? 'No se pudo agregar la extensión.'
            : 'Could not add extension.',
          'error'
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveAdoption = async (ext: GuideExtension) => {
    setBusyId(ext.id);
    try {
      await apiClient.delete(`/additions/additions/${ext.id}/adopt`);
      showToast(
        language === 'es'
          ? 'Extensión quitada de tu seguimiento (tu progreso de ítems se conserva).'
          : 'Extension removed from your tracking (your item progress is preserved).',
        'success'
      );
      await Promise.all([onRefresh(), onGuideRefresh()]);
    } catch (err: any) {
      showToast(
        err?.response?.data?.detail || (language === 'es' ? 'No se pudo quitar la extensión.' : 'Could not remove extension.'),
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleLike = async (ext: GuideExtension) => {
    if (!currentUser) {
      navigate(`/login?next=/guide/${guideId}?tab=extensions`);
      return;
    }
    if (currentUser.id === ext.user_id) return;
    try {
      await apiClient.post(`/additions/additions/${ext.id}/vote`);
      await onRefresh();
    } catch (err: any) {
      showToast(err?.response?.data?.detail || (language === 'es' ? 'Error al dar like.' : 'Failed to toggle like.'), 'error');
    }
  };

  const handlePostComment = async (extId: number, parentId?: number | null) => {
    if (!currentUser) {
      navigate(`/login?next=/guide/${guideId}?tab=extensions`);
      return;
    }
    const text = (newCommentText[extId] || '').trim();
    const media = newCommentMedia[extId] || null;
    const isSpoiler = Boolean(newCommentSpoiler[extId]);
    if (!text && !media) return;
    try {
      await apiClient.post(`/additions/additions/${extId}/comments`, {
        content: text || null,
        parent_id: parentId ?? null,
        media_url: media?.url || null,
        media_type: media?.type || null,
        audio_url: media?.type === 'clip' ? media.url : null,
        is_spoiler: isSpoiler,
      });
      setNewCommentText((prev) => ({ ...prev, [extId]: '' }));
      setNewCommentMedia((prev) => ({ ...prev, [extId]: null }));
      setNewCommentSpoiler((prev) => ({ ...prev, [extId]: false }));
      if (parentId) {
        setReplyTo(null);
        setCollapsedReplies((prev) => ({ ...prev, [parentId]: false }));
      }
      await Promise.all([loadComments(extId), onRefresh()]);
    } catch (err: any) {
      showToast(err?.response?.data?.detail || (language === 'es' ? 'No se pudo comentar.' : 'Could not post comment.'), 'error');
    }
  };

  const handleToggleCommentLike = async (extId: number, comment: ExtensionComment) => {
    if (!currentUser) {
      navigate(`/login?next=/guide/${guideId}?tab=extensions`);
      return;
    }
    if (comment.user_id === currentUser.id) return;
    try {
      const res = await apiClient.post(`/additions/additions/comments/${comment.id}/vote`);
      const { votes_count, is_voted_by_me } = res.data || {};
      const patchNode = (list: ExtensionComment[]): ExtensionComment[] =>
        list.map((node) => {
          if (node.id === comment.id) {
            return { ...node, votes_count, is_voted_by_me };
          }
          if (node.replies && node.replies.length > 0) {
            return { ...node, replies: patchNode(node.replies) };
          }
          return node;
        });
      setCommentsByExt((prev) => ({
        ...prev,
        [extId]: patchNode(prev[extId] || []),
      }));
    } catch (err: any) {
      showToast(err?.response?.data?.detail || (language === 'es' ? 'Error al dar like.' : 'Failed to toggle like.'), 'error');
    }
  };

  const handleDeleteComment = async (extId: number, commentId: number) => {
    try {
      await apiClient.delete(`/additions/additions/comments/${commentId}`);
      await Promise.all([loadComments(extId), onRefresh()]);
    } catch {
      showToast(language === 'es' ? 'No se pudo eliminar el comentario.' : 'Could not delete comment.', 'error');
    }
  };

  const handleDeleteExtension = async (ext: GuideExtension) => {
    const confirmMsg =
      language === 'es'
        ? `¿Eliminar la extensión «${ext.title}»? Esta acción no se puede deshacer.`
        : `Delete extension "${ext.title}"? This action cannot be undone.`;
    if (!window.confirm(confirmMsg)) return;
    setBusyId(ext.id);
    try {
      await apiClient.delete(`/additions/additions/${ext.id}`);
      if (previewExtensionId === ext.id) onPreview(null);
      showToast(language === 'es' ? 'Extensión eliminada.' : 'Extension deleted.', 'success');
      await Promise.all([onRefresh(), onGuideRefresh()]);
    } catch (err: any) {
      showToast(err?.response?.data?.detail || (language === 'es' ? 'No se pudo eliminar.' : 'Could not delete.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  useEffect(() => {
    setTranslatedExts({});
    setTranslatedComments({});
  }, [language]);

  const handleTranslateExtCard = async (ext: GuideExtension) => {
    const existing = translatedExts[ext.id];
    if (existing?.loading) return;
    if (existing && Object.keys(existing.map).length > 0) {
      setTranslatedExts((prev) => ({ ...prev, [ext.id]: { ...existing, show: !existing.show } }));
      return;
    }
    const texts = [ext.title, ext.description].filter((s): s is string => Boolean(s && s.trim()));
    if (texts.length === 0) return;
    setTranslatedExts((prev) => ({ ...prev, [ext.id]: { map: {}, show: false, loading: true } }));
    try {
      const nextMap: Record<string, string> = {};
      await Promise.all(
        texts.map(async (txt) => {
          try {
            const res = await apiClient.post('/translate/', { text: txt, target_language: language });
            if (res.data?.translated_text) nextMap[txt] = res.data.translated_text;
          } catch {
            // keep original
          }
        })
      );
      setTranslatedExts((prev) => ({ ...prev, [ext.id]: { map: nextMap, show: true, loading: false } }));
    } catch {
      setTranslatedExts((prev) => ({ ...prev, [ext.id]: { map: {}, show: false, loading: false } }));
    }
  };

  const handleTranslateComment = async (commentId: number, content: string) => {
    const existing = translatedComments[commentId];
    if (existing?.loading) return;
    if (existing?.text) {
      setTranslatedComments((prev) => ({ ...prev, [commentId]: { ...existing, show: !existing.show } }));
      return;
    }
    setTranslatedComments((prev) => ({ ...prev, [commentId]: { text: '', show: false, loading: true } }));
    try {
      const res = await apiClient.post('/translate/', { text: content, target_language: language });
      setTranslatedComments((prev) => ({
        ...prev,
        [commentId]: { text: res.data?.translated_text || content, show: true, loading: false },
      }));
    } catch {
      setTranslatedComments((prev) => ({ ...prev, [commentId]: { text: '', show: false, loading: false } }));
    }
  };

  const filteredExtensions = useMemo(() => {
    let list = [...extensions];
    if (filterMode === 'active') {
      list = list.filter((e) => e.is_active_for_me || e.is_adopted);
    } else if (filterMode === 'mine' && currentUser) {
      list = list.filter((e) => e.user_id === currentUser.id);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (e) =>
          (e.title || '').toLowerCase().includes(q) ||
          (e.description || '').toLowerCase().includes(q) ||
          (e.username || '').toLowerCase().includes(q)
      );
    }
    if (sortBy === 'popular') {
      list.sort((a, b) => b.adopters_count - a.adopters_count || b.vote_count - a.vote_count);
    } else if (sortBy === 'recent') {
      list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    } else {
      list.sort((a, b) => b.vote_count - a.vote_count || b.adopters_count - a.adopters_count);
    }
    if (focusedExtensionId) {
      const idx = list.findIndex((e) => e.id === focusedExtensionId);
      if (idx > 0) {
        const [focused] = list.splice(idx, 1);
        list.unshift(focused);
      }
    }
    return list;
  }, [extensions, filterMode, searchQuery, sortBy, currentUser, focusedExtensionId]);

  const formatCommentDate = (dateStr: string) => {
    try {
      return new Date(dateStr).toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return dateStr;
    }
  };

  const getAllDescendantReplies = (comment: ExtensionComment): ExtensionComment[] => {
    const list: ExtensionComment[] = [];
    const traverse = (node: ExtensionComment) => {
      if (node.replies && node.replies.length > 0) {
        for (const r of node.replies) {
          list.push(r);
          traverse(r);
        }
      }
    };
    traverse(comment);
    list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    return list;
  };

  const renderCommentNode = (extId: number, c: ExtensionComment, isReply = false) => {
    const tr = translatedComments[c.id];
    const canDelete = currentUser && currentUser.id === c.user_id;
    const isReplyingHere = replyTo?.extId === extId && replyTo?.commentId === c.id;
    const flatReplies = isReply ? [] : getAllDescendantReplies(c);
    const hasReplies = flatReplies.length > 0;
    const isRepliesCollapsed = collapsedReplies[c.id] === true;
    const showTranslate = !c.is_deleted && shouldShowTranslateButton(c.content, language);

    return (
      <div
        key={c.id}
        style={{
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            display: 'flex',
            gap: '0.65rem',
            padding: isReply ? '0.45rem 0' : '0.6rem 0',
            borderBottom: isReply ? 'none' : '1px solid rgba(255, 255, 255, 0.04)',
          }}
        >
          {/* Avatar */}
          <div style={{ flexShrink: 0 }}>
            {c.is_deleted ? (
              <div style={{ width: isReply ? 24 : 28, height: isReply ? 24 : 28, borderRadius: '50%', background: 'var(--bg-tertiary)', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem', fontWeight: 700 }}>
                ?
              </div>
            ) : (
              <button
                type="button"
                onClick={() => navigate(`/u/${c.username}`)}
                style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', display: 'flex' }}
              >
                {c.user_photo_url ? (
                  <img
                    src={c.user_photo_url}
                    alt={c.username}
                    style={{ width: isReply ? 24 : 28, height: isReply ? 24 : 28, borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--border-color)' }}
                  />
                ) : (
                  <div style={{ width: isReply ? 24 : 28, height: isReply ? 24 : 28, borderRadius: '50%', background: 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary, var(--accent-primary)))', color: '#fff', fontSize: isReply ? '0.7rem' : '0.76rem', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>
                    {(c.username || 'U')[0].toUpperCase()}
                  </div>
                )}
              </button>
            )}
          </div>

          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
            {/* Header (matches Social ActivityCommentThread) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              {c.is_deleted ? (
                <AuthorUsername
                  username={c.username}
                  isDeleted={true}
                  deletedLabel={language === 'es' ? 'Usuario' : 'User'}
                  style={{ fontSize: '0.84rem' }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => navigate(`/u/${c.username}`)}
                  style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                >
                  <AuthorUsername
                    username={c.username}
                    isDeleted={false}
                    style={{ fontSize: '0.84rem' }}
                  />
                </button>
              )}
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                {formatCommentDate(c.created_at)}
              </span>

              {canDelete && !c.is_deleted && (
                <button
                  type="button"
                  className="guide-comment-delete-btn"
                  onClick={() => handleDeleteComment(extId, c.id)}
                  title={language === 'es' ? 'Eliminar comentario' : 'Delete comment'}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '0.1rem', display: 'inline-flex', alignItems: 'center' }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = '#ef4444')}
                  onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
                >
                  <Trash2 size={12} />
                </button>
              )}
              {currentUser && !c.is_deleted && currentUser.id !== c.user_id && (
                <button
                  type="button"
                  onClick={() => setReportTarget({ type: 'comment', id: c.id, label: c.username })}
                  title={language === 'es' ? 'Reportar' : 'Report'}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '0.1rem', display: 'inline-flex', alignItems: 'center' }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = '#f59e0b')}
                  onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
                >
                  <Flag size={12} />
                </button>
              )}
            </div>

          {/* Comment text & media */}
          {c.is_deleted ? (
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
              {language === 'es' ? 'Comentario eliminado.' : 'Comment deleted.'}
            </p>
          ) : (() => {
            const isSpoilerHidden = Boolean(c.is_spoiler && currentUser?.id !== c.user_id && !revealedCommentSpoilers[c.id]);
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                {c.is_spoiler && (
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
                    gap: '3px'
                  }}>
                    <EyeOff size={10} />
                    Spoiler
                  </span>
                )}
                {c.content && c.content.trim().length > 0 && (
                  <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-primary)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
                    {isSpoilerHidden ? (
                      <span
                        role="button"
                        tabIndex={0}
                        className="spoiler-text-hidden"
                        onClick={() => setRevealedCommentSpoilers((prev) => ({ ...prev, [c.id]: true }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setRevealedCommentSpoilers((prev) => ({ ...prev, [c.id]: true }));
                          }
                        }}
                        title={language === 'es' ? 'Clic para mostrar el spoiler' : 'Click to reveal spoiler'}
                      >
                        {renderFormattedContentWithMentions(tr?.show ? tr.text : c.content)}
                      </span>
                    ) : (
                      renderFormattedContentWithMentions(tr?.show ? tr.text : c.content)
                    )}
                  </p>
                )}
                {c.media_url && (
                  <div style={{ marginTop: '0.2rem' }}>
                    {isSpoilerHidden ? (
                      <div
                        role="button"
                        tabIndex={0}
                        className="spoiler-media-hidden"
                        onClick={() => setRevealedCommentSpoilers((prev) => ({ ...prev, [c.id]: true }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setRevealedCommentSpoilers((prev) => ({ ...prev, [c.id]: true }));
                          }
                        }}
                        title={language === 'es' ? 'Clic para mostrar el spoiler' : 'Click to reveal spoiler'}
                      >
                        <div className="spoiler-media-blur">
                          <MediaAttachmentView
                            mediaUrl={c.media_url}
                            mediaType={c.media_type}
                            maxWidth="280px"
                            maxHeight="200px"
                            allowPausePlay={false}
                          />
                        </div>
                      </div>
                    ) : (
                      <MediaAttachmentView
                        mediaUrl={c.media_url}
                        mediaType={c.media_type}
                        maxWidth="280px"
                        maxHeight="200px"
                        allowPausePlay={true}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Action row */}
          {!c.is_deleted && (
            <div className="guide-comment-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.15rem', flexWrap: 'wrap' }}>
              {(() => {
                const canLikeComment = Boolean(currentUser && currentUser.id !== c.user_id);
                return (
                  <button
                    type="button"
                    disabled={!canLikeComment}
                    onClick={canLikeComment ? () => handleToggleCommentLike(extId, c) : undefined}
                    title={
                      currentUser?.id === c.user_id
                        ? (language === 'es' ? 'No puedes dar like a tu propio comentario' : 'You cannot like your own comment')
                        : !currentUser
                        ? (language === 'es' ? 'Inicia sesión para dar like' : 'Log in to like')
                        : undefined
                    }
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: c.is_voted_by_me ? 'var(--accent-primary)' : 'var(--text-secondary)',
                      cursor: canLikeComment ? 'pointer' : 'default',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.28rem',
                      padding: 0,
                    }}
                  >
                    <ThumbsUp
                      size={13}
                      fill={c.is_voted_by_me ? 'var(--accent-primary)' : 'none'}
                      color={c.is_voted_by_me ? 'var(--accent-primary)' : 'currentColor'}
                    />
                    <span>{c.votes_count || 0}</span>
                  </button>
                );
              })()}
              {currentUser && (
                <button
                  type="button"
                  onClick={() => {
                    if (isReplyingHere) {
                      setReplyTo(null);
                      setNewCommentText((prev) => ({ ...prev, [extId]: '' }));
                      setNewCommentMedia((prev) => ({ ...prev, [extId]: null }));
                      setNewCommentSpoiler((prev) => ({ ...prev, [extId]: false }));
                    } else {
                      setReplyTo({ extId, commentId: c.id, username: c.username });
                      setNewCommentText((prev) => ({
                        ...prev,
                        [extId]: prev[extId]?.trim() ? prev[extId] : `@${c.username} `,
                      }));
                      setCollapsedReplies((prev) => ({ ...prev, [c.id]: false }));
                      window.requestAnimationFrame(() => detailCommentInputRef.current?.focus());
                    }
                  }}
                  style={{ background: 'transparent', border: 'none', color: isReplyingHere ? 'var(--accent-primary)' : 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: 0 }}
                >
                  <Reply size={13} />
                  {isReplyingHere
                    ? (language === 'es' ? 'Cancelar' : 'Cancel')
                    : (language === 'es' ? 'Responder' : 'Reply')}
                </button>
              )}
              {showTranslate && !(c.is_spoiler && currentUser?.id !== c.user_id && !revealedCommentSpoilers[c.id]) && (
                <button
                  type="button"
                  onClick={() => handleTranslateComment(c.id, c.content)}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: '0.28rem', padding: 0 }}
                >
                  <Languages size={13} />
                  {tr?.loading
                    ? language === 'es' ? 'Traduciendo...' : 'Translating...'
                    : tr?.show
                    ? language === 'es' ? 'Ver original' : 'Show original'
                    : language === 'es' ? 'Traducir' : 'Translate'}
                </button>
              )}
            </div>
          )}
          {!c.is_deleted && hasReplies && (
            <div style={{ marginTop: '0.28rem' }}>
              <button
                type="button"
                onClick={() => setCollapsedReplies((prev) => ({ ...prev, [c.id]: !isRepliesCollapsed }))}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--accent-primary)',
                  cursor: 'pointer',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  padding: '0.2rem 0',
                }}
              >
                {isRepliesCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                <span>
                  {isRepliesCollapsed
                    ? language === 'es'
                      ? `Mostrar ${flatReplies.length} ${flatReplies.length === 1 ? 'respuesta' : 'respuestas'}`
                      : `Show ${flatReplies.length} ${flatReplies.length === 1 ? 'reply' : 'replies'}`
                    : language === 'es'
                      ? `Ocultar ${flatReplies.length} ${flatReplies.length === 1 ? 'respuesta' : 'respuestas'}`
                      : `Hide ${flatReplies.length} ${flatReplies.length === 1 ? 'reply' : 'replies'}`}
                </span>
              </button>
            </div>
          )}
          </div>
        </div>

        {!isReply && hasReplies && !isRepliesCollapsed && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              marginLeft: '1.5rem',
              paddingLeft: '0.85rem',
              borderLeft: '2px solid var(--border-color)',
              marginTop: '0.1rem',
              marginBottom: '0.35rem',
            }}
          >
            {flatReplies.map((rep) => renderCommentNode(extId, rep, true))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {notice &&
        createPortal(
          <div
            className="create-guide-toast"
            style={{
              position: 'fixed',
              bottom: isMobileMenu ? 'calc(60px + env(safe-area-inset-bottom, 0px) + 1rem)' : '1.5rem',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 2500,
              background: 'rgba(15, 23, 42, 0.96)',
              border: `1px solid ${notice.type === 'error' ? 'rgba(239, 68, 68, 0.55)' : 'rgba(16, 185, 129, 0.55)'}`,
              color: notice.type === 'error' ? '#f87171' : '#10b981',
              padding: '0.6rem 1.15rem',
              borderRadius: '999px',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem',
              fontSize: '0.86rem',
              fontWeight: 600,
              pointerEvents: 'none',
              width: 'max-content',
              maxWidth: 'calc(100vw - 2rem)',
              boxSizing: 'border-box',
              textAlign: 'center',
            }}
          >
            <span>{notice.text}</span>
          </div>,
          document.body
        )}
      {/* Header toolbar: Search, Sort, Filter, Create */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.95rem',
        }}
      >
        <p className="home-desktop-only" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
          {language === 'es'
            ? 'Agrega secciones, bloques o segmentos extra a tu seguimiento sin alterar la guía original.'
            : 'Add extra sections, blocks, or subblocks to your tracking without altering the original guide.'}
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
          <div style={{ position: 'relative', width: '100%' }}>
            <Search size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)', pointerEvents: 'none' }} />
            <input
              type="text"
              className="input-field"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={language === 'es' ? 'Buscar extensiones por título o autor...' : 'Search extensions by title or author...'}
              style={{ width: '100%', paddingLeft: '2.2rem', fontSize: '0.85rem' }}
            />
          </div>

          <div className="ext-controls-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.9rem', flexWrap: 'wrap' }}>
            {currentUser && (
              <div
                className="ext-filter-segmented"
                style={{
                  display: 'inline-flex',
                  gap: '0.25rem',
                  background: 'var(--bg-primary)',
                  padding: 4,
                  borderRadius: 999,
                  border: '1px solid var(--border-color)',
                }}
              >
                {[
                  { key: 'all' as const, label: language === 'es' ? 'Todas' : 'All' },
                  { key: 'active' as const, label: language === 'es' ? 'Activas' : 'Active' },
                  { key: 'mine' as const, label: language === 'es' ? 'Mías' : 'Mine' },
                ].map((tab) => {
                  const active = filterMode === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setFilterMode(tab.key)}
                      style={{
                        fontSize: '0.78rem',
                        fontWeight: active ? 700 : 600,
                        padding: '0.35rem 0.75rem',
                        borderRadius: 999,
                        border: 'none',
                        cursor: 'pointer',
                        textAlign: 'center',
                        background: active ? 'var(--accent-primary)' : 'transparent',
                        color: active ? 'var(--accent-text, #0f172a)' : 'var(--text-secondary)',
                        transition: 'background 0.15s ease, color 0.15s ease',
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}

            <div
              className="ext-sort-row"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                flexWrap: 'wrap',
                marginLeft: 'auto',
              }}
            >
              <span
                className="ext-sort-label"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  fontSize: '0.75rem',
                  color: 'var(--text-secondary)',
                  marginRight: '0.1rem',
                }}
              >
                <ArrowUpDown size={12} />
                {language === 'es' ? 'Orden:' : 'Sort:'}
              </span>
              {[
                { key: 'top' as const, label: language === 'es' ? 'Más gustadas' : 'Most liked' },
                { key: 'popular' as const, label: language === 'es' ? 'Más usadas' : 'Most used' },
                { key: 'recent' as const, label: language === 'es' ? 'Recientes' : 'Recent' },
              ].map((opt) => {
                const active = sortBy === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setSortBy(opt.key)}
                    style={{
                      padding: '0.28rem 0.68rem',
                      borderRadius: 999,
                      fontSize: '0.76rem',
                      fontWeight: active ? 700 : 500,
                      cursor: 'pointer',
                      border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                      background: active ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'var(--bg-primary)',
                      color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '2.5rem', gap: '0.6rem', color: 'var(--text-secondary)' }}>
          <Loader2 size={20} className="spin" />
          <span>{language === 'es' ? 'Cargando extensiones...' : 'Loading extensions...'}</span>
        </div>
      ) : filteredExtensions.length === 0 ? (
        <div style={{ padding: '2.25rem 1.25rem', textAlign: 'center', background: 'var(--bg-secondary)', borderRadius: 14, border: '1px solid var(--border-color)' }}>
          <Puzzle size={30} style={{ color: 'var(--text-secondary)', opacity: 0.6, marginBottom: '0.5rem' }} />
          <p style={{ margin: 0, fontWeight: 600 }}>
            {searchQuery.trim()
              ? language === 'es'
                ? 'No se encontraron extensiones con esa búsqueda.'
                : 'No extensions matched your search.'
              : language === 'es'
              ? 'Todavía no hay extensiones para esta guía.'
              : 'No extensions for this guide yet.'}
          </p>
          <p style={{ margin: '0.35rem 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            {language === 'es'
              ? 'Seguí la guía para crear la primera extensión pública con secciones, bloques o segmentos adicionales.'
              : 'Follow the guide to create the first public extension with extra sections, blocks, or subblocks.'}
          </p>
        </div>
      ) : (
        filteredExtensions.map((ext) => {
          const stats = countExtensionStats(ext);
          const placements = describeExtensionPlacements(baseFlow, ext, language as 'es' | 'en');
          const isOwner = Boolean(currentUser && currentUser.id === ext.user_id);
          const isPreviewing = previewExtensionId === ext.id;
          const isFocused = Boolean(focusedExtensionId && ext.id === focusedExtensionId);
          const isExpanded = expandedExtId === ext.id;
          const hasMenuActions = ext.visibility !== 'private' || isOwner || Boolean(currentUser && !isOwner);
          const extTr = translatedExts[ext.id];
          const tExtText = (s?: string | null) => (s && extTr?.show && extTr.map[s] ? extTr.map[s] : s || '');
          const showExtTranslate = shouldShowTranslateButton(
            [ext.title, ext.description].filter(Boolean).join(' ') || collectExtensionTranslatableTexts(ext).join(' '),
            language
          );

          return (
            <div
              key={ext.id}
              data-ext-card-id={ext.id}
              className="ext-card"
              style={{
                padding: '1.15rem 1.2rem',
                borderRadius: 14,
                background: isFocused
                  ? 'color-mix(in srgb, var(--accent-primary) 6%, var(--bg-secondary))'
                  : 'var(--bg-secondary)',
                border: isFocused || ext.is_active_for_me
                  ? '1.5px solid var(--accent-primary)'
                  : '1px solid var(--border-color)',
                boxShadow: isFocused
                  ? '0 0 0 1px color-mix(in srgb, var(--accent-primary) 22%, transparent), 0 8px 26px color-mix(in srgb, var(--accent-primary) 14%, transparent)'
                  : undefined,
                display: 'flex',
                flexDirection: 'column',
                gap: '0.95rem',
                position: 'relative',
              }}
            >
              {/* Desktop top action bar (Edit/Delete left; Report/Copy/Add right) */}
              <div className="ext-card-desktop-actions">
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                  {isOwner && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (onStartEdit) onStartEdit(ext);
                          else navigate(`/guide/${guideId}/extensions/${ext.id}/edit`);
                        }}
                        title={language === 'es' ? 'Editar extensión' : 'Edit extension'}
                        aria-label={language === 'es' ? 'Editar extensión' : 'Edit extension'}
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: '50%',
                          border: '1px solid var(--border-color)',
                          background: 'var(--bg-primary)',
                          color: 'var(--text-secondary)',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: 0,
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteExtension(ext)}
                        title={language === 'es' ? 'Eliminar extensión' : 'Delete extension'}
                        aria-label={language === 'es' ? 'Eliminar extensión' : 'Delete extension'}
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: '50%',
                          border: '1px solid rgba(239, 68, 68, 0.28)',
                          background: 'var(--bg-primary)',
                          color: '#ef4444',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: 0,
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </>
                  )}
                </div>

                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                  {currentUser && !isOwner && (
                    <button
                      type="button"
                      onClick={() => setReportTarget({ type: 'extension', id: ext.id, label: ext.title })}
                      title={language === 'es' ? 'Reportar' : 'Report'}
                      aria-label={language === 'es' ? 'Reportar' : 'Report'}
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: '50%',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 0,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <Flag size={15} />
                    </button>
                  )}
                  {ext.visibility !== 'private' && (
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}/guide/${guideId}?tab=extensions&extension=${ext.id}`;
                        navigator.clipboard?.writeText(url);
                        showToast(language === 'es' ? 'Enlace copiado.' : 'Link copied.', 'success');
                      }}
                      title={language === 'es' ? 'Copiar enlace' : 'Copy link'}
                      aria-label={language === 'es' ? 'Copiar enlace' : 'Copy link'}
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: '50%',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 0,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <Link2 size={15} />
                    </button>
                  )}
                  {ext.is_adopted ? (
                    <button
                      type="button"
                      disabled={busyId === ext.id}
                      onClick={() => handleRemoveAdoption(ext)}
                      onMouseEnter={() => setHoveredRemoveId(ext.id)}
                      onMouseLeave={() => setHoveredRemoveId((prev) => (prev === ext.id ? null : prev))}
                      title={hoveredRemoveId === ext.id ? (language === 'es' ? 'Quitar' : 'Remove') : (language === 'es' ? 'Agregada' : 'Added')}
                      aria-label={hoveredRemoveId === ext.id ? (language === 'es' ? 'Quitar' : 'Remove') : (language === 'es' ? 'Agregada' : 'Added')}
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: '50%',
                        border: hoveredRemoveId === ext.id
                          ? '1px solid rgba(239, 68, 68, 0.45)'
                          : '1px solid color-mix(in srgb, var(--accent-primary) 45%, transparent)',
                        background: hoveredRemoveId === ext.id
                          ? 'rgba(239, 68, 68, 0.14)'
                          : 'color-mix(in srgb, var(--accent-primary) 16%, transparent)',
                        color: hoveredRemoveId === ext.id ? '#ef4444' : 'var(--accent-primary)',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 0,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {busyId === ext.id ? (
                        <Loader2 size={16} className="spin" />
                      ) : hoveredRemoveId === ext.id ? (
                        <Minus size={16} />
                      ) : (
                        <Check size={16} />
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busyId === ext.id}
                      onClick={() => handleAdopt(ext)}
                      title={language === 'es' ? 'Agregar' : 'Add'}
                      aria-label={language === 'es' ? 'Agregar' : 'Add'}
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: '50%',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 0,
                      }}
                    >
                      {busyId === ext.id ? <Loader2 size={16} className="spin" /> : <Plus size={18} />}
                    </button>
                  )}
                </div>
              </div>

              {/* Card top */}
              <div
                className="ext-card-top-row"
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: '0.9rem',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: 1, minWidth: 0, maxWidth: '100%', display: 'flow-root' }}>
                  {/* Mobile floated top-right action cluster so text wraps around it */}
                  <div
                    className="ext-card-mobile-float-actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {ext.is_adopted ? (
                      <button
                        type="button"
                        disabled={busyId === ext.id}
                        onClick={() => handleRemoveAdoption(ext)}
                        onMouseEnter={() => setHoveredRemoveId(ext.id)}
                        onMouseLeave={() => setHoveredRemoveId((prev) => (prev === ext.id ? null : prev))}
                        title={hoveredRemoveId === ext.id ? (language === 'es' ? 'Quitar' : 'Remove') : (language === 'es' ? 'Agregada' : 'Added')}
                        aria-label={hoveredRemoveId === ext.id ? (language === 'es' ? 'Quitar' : 'Remove') : (language === 'es' ? 'Agregada' : 'Added')}
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: '50%',
                          border: hoveredRemoveId === ext.id
                            ? '1px solid rgba(239, 68, 68, 0.45)'
                            : '1px solid color-mix(in srgb, var(--accent-primary) 45%, transparent)',
                          background: hoveredRemoveId === ext.id
                            ? 'rgba(239, 68, 68, 0.14)'
                            : 'color-mix(in srgb, var(--accent-primary) 16%, transparent)',
                          color: hoveredRemoveId === ext.id ? '#ef4444' : 'var(--accent-primary)',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: 0,
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {busyId === ext.id ? (
                          <Loader2 size={16} className="spin" />
                        ) : hoveredRemoveId === ext.id ? (
                          <Minus size={16} />
                        ) : (
                          <Check size={16} />
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={busyId === ext.id}
                        onClick={() => handleAdopt(ext)}
                        title={language === 'es' ? 'Agregar' : 'Add'}
                        aria-label={language === 'es' ? 'Agregar' : 'Add'}
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: '50%',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: 0,
                        }}
                      >
                        {busyId === ext.id ? <Loader2 size={16} className="spin" /> : <Plus size={18} />}
                      </button>
                    )}

                    {hasMenuActions && (
                      <div style={{ position: 'relative' }}>
                        <button
                          type="button"
                          onClick={() => {
                            if (openMenuExtId === ext.id) closeExtMenu(true);
                            else setOpenMenuExtId(ext.id);
                          }}
                          aria-label={language === 'es' ? 'Más opciones' : 'More options'}
                          title={language === 'es' ? 'Más opciones' : 'More options'}
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 8,
                            border: '1px solid transparent',
                            background: openMenuExtId === ext.id ? 'var(--bg-primary)' : 'transparent',
                            color: 'var(--text-secondary)',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <MoreVertical size={17} />
                        </button>
                        {openMenuExtId === ext.id && !isMobileMenu && (
                          <div
                            style={{
                              position: 'absolute',
                              top: 'calc(100% + 4px)',
                              right: 0,
                              zIndex: 60,
                              minWidth: 168,
                              background: 'var(--bg-card-solid, var(--bg-primary))',
                              border: '1px solid var(--border-color)',
                              borderRadius: 11,
                              padding: '0.35rem',
                              boxShadow: '0 12px 32px rgba(0, 0, 0, 0.55)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.2rem',
                            }}
                          >
                            {ext.visibility !== 'private' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const url = `${window.location.origin}/guide/${guideId}?tab=extensions&extension=${ext.id}`;
                                  navigator.clipboard?.writeText(url);
                                  showToast(language === 'es' ? 'Enlace copiado.' : 'Link copied.', 'success');
                                  closeExtMenu(true);
                                }}
                                style={{
                                  width: '100%',
                                  background: 'transparent',
                                  border: 'none',
                                  color: 'var(--text-primary)',
                                  cursor: 'pointer',
                                  fontSize: '0.82rem',
                                  fontWeight: 500,
                                  padding: '0.5rem 0.65rem',
                                  borderRadius: 8,
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '0.5rem',
                                  textAlign: 'left',
                                }}
                              >
                                <Link2 size={14} style={{ color: 'var(--text-secondary)' }} />
                                {language === 'es' ? 'Copiar enlace' : 'Copy link'}
                              </button>
                            )}
                            {isOwner && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    closeExtMenu(false);
                                    if (onStartEdit) onStartEdit(ext);
                                    else navigate(`/guide/${guideId}/extensions/${ext.id}/edit`);
                                  }}
                                  style={{
                                    width: '100%',
                                    background: 'transparent',
                                    border: 'none',
                                    color: 'var(--text-primary)',
                                    cursor: 'pointer',
                                    fontSize: '0.82rem',
                                    fontWeight: 500,
                                    padding: '0.5rem 0.65rem',
                                    borderRadius: 8,
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.5rem',
                                    textAlign: 'left',
                                  }}
                                >
                                  <Pencil size={14} style={{ color: 'var(--text-secondary)' }} />
                                  {language === 'es' ? 'Editar' : 'Edit'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    closeExtMenu(true);
                                    handleDeleteExtension(ext);
                                  }}
                                  style={{
                                    width: '100%',
                                    background: 'transparent',
                                    border: 'none',
                                    color: '#ef4444',
                                    cursor: 'pointer',
                                    fontSize: '0.82rem',
                                    fontWeight: 600,
                                    padding: '0.5rem 0.65rem',
                                    borderRadius: 8,
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.5rem',
                                    textAlign: 'left',
                                  }}
                                >
                                  <Trash2 size={14} />
                                  {language === 'es' ? 'Eliminar' : 'Delete'}
                                </button>
                              </>
                            )}
                            {currentUser && !isOwner && (
                              <button
                                type="button"
                                onClick={() => {
                                  closeExtMenu(false);
                                  setReportTarget({ type: 'extension', id: ext.id, label: ext.title });
                                }}
                                style={{
                                  width: '100%',
                                  background: 'transparent',
                                  border: 'none',
                                  color: '#f59e0b',
                                  cursor: 'pointer',
                                  fontSize: '0.82rem',
                                  fontWeight: 500,
                                  padding: '0.5rem 0.65rem',
                                  borderRadius: 8,
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '0.5rem',
                                  textAlign: 'left',
                                }}
                              >
                                <Flag size={14} />
                                {language === 'es' ? 'Reportar' : 'Report'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {isFocused && (
                    <div style={{ marginBottom: '0.45rem' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          color: 'var(--accent-primary)',
                          background: 'color-mix(in srgb, var(--accent-primary) 14%, transparent)',
                          border: '1px solid color-mix(in srgb, var(--accent-primary) 35%, transparent)',
                          borderRadius: 99,
                          padding: '0.18rem 0.6rem',
                        }}
                      >
                        <Link2 size={12} />
                        {language === 'es' ? 'Extensión compartida' : 'Shared extension'}
                      </span>
                    </div>
                  )}
                  <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, overflowWrap: 'anywhere', wordBreak: 'break-word', lineHeight: 1.3 }}>{tExtText(ext.title)}</h4>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.35rem' }}>
                    {ext.visibility === 'private' && (
                      <span style={{ fontSize: '0.68rem', padding: '0.14rem 0.5rem', borderRadius: 99, background: 'var(--bg-tertiary)', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Lock size={10} /> {language === 'es' ? 'Privada' : 'Private'}
                      </span>
                    )}
                    {ext.visibility === 'unlisted' && (
                      <span style={{ fontSize: '0.68rem', padding: '0.14rem 0.5rem', borderRadius: 99, background: 'var(--bg-tertiary)', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Link2 size={10} /> {language === 'es' ? 'No listada' : 'Unlisted'}
                      </span>
                    )}
                    {ext.visibility === 'public' && isOwner && (
                      <span style={{ fontSize: '0.68rem', padding: '0.14rem 0.5rem', borderRadius: 99, background: 'rgba(16, 185, 129, 0.14)', color: '#10b981', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Globe size={10} /> {language === 'es' ? 'Pública' : 'Public'}
                      </span>
                    )}
                    {ext.is_paused_by_plan && (
                      <span style={{ fontSize: '0.68rem', padding: '0.14rem 0.5rem', borderRadius: 99, background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', fontWeight: 600 }}>
                        {language === 'es' ? 'En pausa (plan)' : 'Paused (plan)'}
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.45rem', fontSize: '0.8rem', color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => navigate(`/u/${ext.username}`)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        background: 'transparent',
                        border: 'none',
                        padding: 0,
                        cursor: 'pointer',
                        color: 'inherit',
                        fontSize: 'inherit',
                      }}
                    >
                      {ext.user_photo_url ? (
                        <img
                          src={ext.user_photo_url}
                          alt={ext.username}
                          style={{ width: 22, height: 22, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                        />
                      ) : (
                        <span
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: '50%',
                            background: 'var(--bg-tertiary)',
                            color: 'var(--text-primary)',
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {(ext.username || 'U')[0].toUpperCase()}
                        </span>
                      )}
                      <AuthorUsername username={ext.username} />
                    </button>
                    <span
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      title={language === 'es' ? 'Usuarios que la agregaron' : 'Users using this extension'}
                    >
                      <Users size={13} />
                      {ext.adopters_count}
                    </span>
                    {stats.items > 0 && (
                      <span>
                        +{stats.items} {stats.items === 1 ? (language === 'es' ? 'obra' : 'item') : language === 'es' ? 'obras' : 'items'}
                      </span>
                    )}
                  </div>

                  {ext.description && (
                    <p style={{ margin: '0.55rem 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word', lineHeight: 1.45 }}>
                      {tExtText(ext.description)}
                    </p>
                  )}

                  {showExtTranslate && (
                    <button
                      type="button"
                      onClick={() => handleTranslateExtCard(ext)}
                      disabled={Boolean(extTr?.loading)}
                      style={{
                        marginTop: '0.45rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        padding: '0.2rem 0.55rem',
                        borderRadius: 99,
                        border: '1px solid var(--border-color)',
                        background: extTr?.show ? 'color-mix(in srgb, var(--accent-primary) 14%, transparent)' : 'transparent',
                        color: extTr?.show ? 'var(--accent-primary)' : 'var(--text-secondary)',
                        cursor: 'pointer',
                      }}
                    >
                      <Languages size={12} />
                      {extTr?.loading
                        ? language === 'es' ? 'Traduciendo...' : 'Translating...'
                        : extTr?.show
                        ? language === 'es' ? 'Ver original' : 'Show original'
                        : language === 'es' ? 'Traducir' : 'Translate'}
                    </button>
                  )}
                </div>

                {/* Full-width Preview button */}
                {currentUser && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => onPreview(isPreviewing ? null : ext)}
                    style={{
                      width: '100%',
                      minHeight: '38px',
                      fontSize: '0.82rem',
                      padding: '0.45rem 0.8rem',
                      borderRadius: 10,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.35rem',
                    }}
                  >
                    <Eye size={14} />
                    {isPreviewing
                      ? language === 'es' ? 'Cerrar vista' : 'Close preview'
                      : language === 'es' ? 'Vista previa' : 'Preview'}
                  </button>
                )}
              </div>

              {/* Compact placement note + works strip */}
              {(placements.length > 0 || (ext.items && ext.items.length > 0)) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  {placements.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.22rem' }}>
                      {placements.slice(0, isExpanded ? placements.length : 2).map((line, i) => (
                        <div
                          key={i}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            fontSize: '0.8rem',
                            color: 'var(--text-secondary)',
                            lineHeight: 1.35,
                          }}
                        >
                          <CornerDownRight size={13} style={{ color: 'var(--accent-primary)', flexShrink: 0, opacity: 0.85 }} />
                          <span>{line}</span>
                        </div>
                      ))}
                      {!isExpanded && placements.length > 2 && (
                        <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', paddingLeft: '1.15rem' }}>
                          +{placements.length - 2} {language === 'es' ? 'más' : 'more'}
                        </span>
                      )}
                    </div>
                  )}

                  {ext.items && ext.items.length > 0 && (
                    <ExtensionItemsPreviewRow items={ext.items} language={language} />
                  )}
                </div>
              )}

              {/* Footer actions: Like + Comments */}
              <div
                className="ext-card-footer"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  paddingTop: '0.75rem',
                  borderTop: '1px solid var(--border-color)',
                  flexWrap: 'wrap',
                }}
              >
                {(() => {
                  const canLikeExt = Boolean(currentUser && !isOwner);
                  return (
                    <button
                      type="button"
                      disabled={!canLikeExt}
                      onClick={canLikeExt ? () => handleToggleLike(ext) : undefined}
                      title={
                        isOwner
                          ? (language === 'es' ? 'No puedes dar like a tu propia extensión' : 'You cannot like your own extension')
                          : !currentUser
                          ? (language === 'es' ? 'Inicia sesión para dar like' : 'Log in to like')
                          : undefined
                      }
                      style={{
                        background: ext.is_voted_by_me ? 'color-mix(in srgb, var(--accent-primary) 15%, transparent)' : 'transparent',
                        border: ext.is_voted_by_me ? '1px solid color-mix(in srgb, var(--accent-primary) 40%, transparent)' : '1px solid var(--border-color)',
                        color: ext.is_voted_by_me ? 'var(--accent-primary)' : 'var(--text-secondary)',
                        cursor: canLikeExt ? 'pointer' : 'default',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        padding: '0.42rem 0.78rem',
                        borderRadius: 10,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <ThumbsUp
                        size={14}
                        fill={ext.is_voted_by_me ? 'var(--accent-primary)' : 'none'}
                        color={ext.is_voted_by_me ? 'var(--accent-primary)' : 'currentColor'}
                      />
                      <span>{ext.vote_count || 0}</span>
                    </button>
                  );
                })()}

                <button
                  type="button"
                  className="ext-card-rate-btn"
                  onClick={() => toggleExpand(ext.id)}
                  style={{
                    background: isExpanded ? 'color-mix(in srgb, var(--accent-primary) 14%, transparent)' : 'transparent',
                    border: isExpanded ? '1px solid color-mix(in srgb, var(--accent-primary) 35%, transparent)' : '1px solid var(--border-color)',
                    color: isExpanded ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    cursor: 'pointer',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    padding: '0.42rem 0.85rem',
                    borderRadius: 10,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.38rem' }}>
                    <MessageSquare size={14} />
                    {language === 'es' ? `Comentarios (${ext.comments_count})` : `Comments (${ext.comments_count})`}
                  </span>
                  {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>
              </div>

              {/* Fullscreen Extension Info + Comments Modal */}
              {isExpanded && createPortal(
                <div
                  role="dialog"
                  aria-modal="true"
                  className="ext-detail-modal-overlay"
                  style={{
                    background: 'var(--bg-primary)',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                  }}
                >
                  {/* Sticky header */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.75rem',
                      padding: '0.8rem 1rem',
                      borderBottom: '1px solid var(--border-color)',
                      background: 'var(--bg-card-solid, var(--bg-secondary))',
                      flexShrink: 0,
                    }}
                  >
                    <h4 style={{ margin: 0, flex: 1, minWidth: 0, fontSize: '1rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {tExtText(ext.title)}
                    </h4>
                    <button
                      type="button"
                      onClick={() => closeDetailModal(true)}
                      aria-label={language === 'es' ? 'Cerrar' : 'Close'}
                      title={language === 'es' ? 'Cerrar' : 'Close'}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: '0.35rem',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <X size={22} />
                    </button>
                  </div>

                  {/* Scrollable content */}
                  <div
                    style={{
                      flex: 1,
                      overflowY: 'auto',
                      WebkitOverflowScrolling: 'touch',
                      padding: '1rem 1rem 1.5rem',
                    }}
                  >
                    <div style={{ maxWidth: 980, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                      {/* Extension info summary */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', paddingBottom: '0.85rem', borderBottom: '1px solid var(--border-color)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', fontSize: '0.82rem', color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
                          <AuthorUsername username={ext.username} />
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Users size={13} /> {ext.adopters_count}
                          </span>
                          {stats.items > 0 && (
                            <span>
                              +{stats.items} {stats.items === 1 ? (language === 'es' ? 'obra' : 'item') : language === 'es' ? 'obras' : 'items'}
                            </span>
                          )}
                        </div>
                        {ext.description && (
                          <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word', lineHeight: 1.5 }}>
                            {tExtText(ext.description)}
                          </p>
                        )}
                        {placements.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                            {placements.map((line, i) => (
                              <div key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                <CornerDownRight size={13} style={{ color: 'var(--accent-primary)', flexShrink: 0, opacity: 0.85 }} />
                                <span>{line}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        {ext.items && ext.items.length > 0 && (
                          <ExtensionItemsPreviewRow items={ext.items} language={language} />
                        )}
                      </div>

                      {/* Comments heading + sort bar */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                        <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {language === 'es' ? `Comentarios (${ext.comments_count})` : `Comments (${ext.comments_count})`}
                        </div>
                        {(commentsByExt[ext.id] || []).length > 1 && (
                          <CommentSortBar
                            sortMode={commentSortMode}
                            onChange={setCommentSortMode}
                            language={language}
                            compact
                            inline
                          />
                        )}
                      </div>

                      {/* Comments list */}
                      {loadingComments[ext.id] ? (
                        <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                          {language === 'es' ? 'Cargando comentarios...' : 'Loading comments...'}
                        </div>
                      ) : (commentsByExt[ext.id] || []).length === 0 ? (
                        <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                          {language === 'es' ? 'Todavía no hay comentarios.' : 'No comments yet.'}
                        </div>
                      ) : (
                        <div>
                          {sortRootComments(
                            commentsByExt[ext.id] || [],
                            commentSortMode,
                            (node) => node.replies?.length || 0
                          ).map((c) => renderCommentNode(ext.id, c))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* In-flow edge-to-edge bottom composer bar */}
                  <div
                    className="guide-comments-composer-inner extension-comments-composer-inner"
                    style={{
                      flexShrink: 0,
                    }}
                  >
                    {currentUser ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handlePostComment(ext.id, replyTo?.extId === ext.id ? replyTo.commentId : null);
                        }}
                        style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}
                      >
                        {replyTo?.extId === ext.id && (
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
                              {language === 'es' ? `Respondiendo a @${replyTo.username}` : `Replying to @${replyTo.username}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setReplyTo(null);
                                setNewCommentText((prev) => ({ ...prev, [ext.id]: '' }));
                                setNewCommentMedia((prev) => ({ ...prev, [ext.id]: null }));
                                setNewCommentSpoiler((prev) => ({ ...prev, [ext.id]: false }));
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
                        {newCommentMedia[ext.id] && (
                          <div>
                            <MediaAttachmentView
                              mediaUrl={newCommentMedia[ext.id]!.url}
                              mediaType={newCommentMedia[ext.id]!.type}
                              maxWidth="200px"
                              maxHeight="120px"
                              borderAccent
                              isRemovable
                              onRemove={() => setNewCommentMedia((prev) => ({ ...prev, [ext.id]: null }))}
                              removeTitle={language === 'es' ? 'Quitar multimedia' : 'Remove media'}
                              allowPausePlay={true}
                            />
                          </div>
                        )}
                        <div className={`guide-comment-input-row${((newCommentText[ext.id] || '').trim() || newCommentMedia[ext.id] || replyTo?.extId === ext.id) ? ' is-expanded' : ''}`} style={{ display: 'flex', gap: '0.4rem', alignItems: 'flex-end' }}>
                          <AutoResizeCommentInput
                            inputRef={detailCommentInputRef}
                            value={newCommentText[ext.id] || ''}
                            onChange={(val) => setNewCommentText((prev) => ({ ...prev, [ext.id]: val }))}
                            maxLength={2000}
                            maxHeight={120}
                            placeholder={
                              replyTo?.extId === ext.id
                                ? (language === 'es' ? `Respondiendo a @${replyTo.username}...` : `Replying to @${replyTo.username}...`)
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
                            onClick={() => setNewCommentSpoiler((prev) => ({ ...prev, [ext.id]: !prev[ext.id] }))}
                            title={
                              language === 'es'
                                ? (newCommentSpoiler[ext.id] ? 'Quitar marca de spoiler' : 'Marcar como spoiler')
                                : (newCommentSpoiler[ext.id] ? 'Remove spoiler tag' : 'Mark as spoiler')
                            }
                            aria-pressed={Boolean(newCommentSpoiler[ext.id])}
                            style={{
                              background: newCommentSpoiler[ext.id] ? 'rgba(239, 68, 68, 0.16)' : 'transparent',
                              border: newCommentSpoiler[ext.id] ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid transparent',
                              color: newCommentSpoiler[ext.id] ? '#ef4444' : 'var(--text-muted)',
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
                            onClick={() => setKlipyTarget({ type: 'comment', extId: ext.id })}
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
                            disabled={!(newCommentText[ext.id] || '').trim() && !newCommentMedia[ext.id]}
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
                </div>,
                document.body
              )}
            </div>
          );
        })
      )}

      {/* Replace Extension Modal (Free/Pack 1-per-guide limit) */}
      <ReplaceExtensionModal
        isOpen={Boolean(replacePrompt)}
        activeTitle={replacePrompt?.activeTitle || ''}
        targetTitle={replacePrompt?.targetExt.title || ''}
        isSubmitting={Boolean(replacePrompt && busyId === replacePrompt.targetExt.id)}
        onClose={() => setReplacePrompt(null)}
        onConfirmReplace={() => {
          if (replacePrompt) {
            handleAdopt(replacePrompt.targetExt, replacePrompt.activeId);
          }
        }}
        onViewPremium={() => {
          if (onOpenProModal) {
            onOpenProModal();
          } else {
            window.dispatchEvent(new CustomEvent('open-pro-modal'));
          }
        }}
      />

      {/* Mobile Swipe-Down Bottom Sheet for Extension Card Menu */}
      {openMenuExtId !== null && isMobileMenu && (() => {
        const menuExt = extensions.find((e) => e.id === openMenuExtId);
        if (!menuExt) return null;
        const menuIsOwner = Boolean(currentUser && currentUser.id === menuExt.user_id);

        const handleSheetStart = (clientY: number) => {
          sheetStartYRef.current = clientY;
          sheetStartTimeRef.current = Date.now();
          setIsSheetDragging(true);
        };
        const handleSheetMove = (clientY: number) => {
          if (sheetStartYRef.current === null) return;
          const delta = clientY - sheetStartYRef.current;
          setSheetDragY(delta > 0 ? delta : 0);
        };
        const handleSheetEnd = () => {
          if (sheetStartYRef.current === null) return;
          const elapsed = Math.max(1, Date.now() - sheetStartTimeRef.current);
          const velocity = sheetDragY / elapsed;
          const shouldClose = sheetDragY > 70 || (sheetDragY > 24 && velocity > 0.45);
          sheetStartYRef.current = null;
          setIsSheetDragging(false);
          setSheetDragY(0);
          if (shouldClose) closeExtMenu(true);
        };

        return createPortal(
          <div
            onClick={() => closeExtMenu(true)}
            style={{
              position: 'fixed',
              top: 'calc(56px + env(safe-area-inset-top, 0px))',
              bottom: 'calc(60px + env(safe-area-inset-bottom, 0px))',
              left: 0,
              right: 0,
              zIndex: 990,
              background: `rgba(0, 0, 0, ${Math.max(0.15, 0.58 - sheetDragY / 500)})`,
              backdropFilter: 'blur(3px)',
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'center',
              overflow: 'hidden',
              transition: isSheetDragging ? 'none' : 'background 0.2s ease',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              onTouchStart={(e) => handleSheetStart(e.touches[0].clientY)}
              onTouchMove={(e) => handleSheetMove(e.touches[0].clientY)}
              onTouchEnd={handleSheetEnd}
              onPointerDown={(e) => {
                if (e.pointerType === 'mouse') handleSheetStart(e.clientY);
              }}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse' && isSheetDragging) handleSheetMove(e.clientY);
              }}
              onPointerUp={(e) => {
                if (e.pointerType === 'mouse') handleSheetEnd();
              }}
              style={{
                width: '100%',
                maxWidth: 540,
                background: 'var(--bg-card-solid, var(--bg-primary))',
                borderTopLeftRadius: 20,
                borderTopRightRadius: 20,
                border: '1px solid var(--border-color)',
                borderBottom: 'none',
                padding: '0.6rem 1rem 1.15rem',
                boxShadow: '0 -12px 36px rgba(0, 0, 0, 0.5)',
                transform: `translateY(${sheetDragY}px)`,
                transition: isSheetDragging ? 'none' : 'transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                touchAction: 'none',
              }}
            >
              {/* Drag handle */}
              <div style={{ display: 'flex', justifyContent: 'center', padding: '0.2rem 0 0.45rem' }}>
                <div style={{ width: 40, height: 4, borderRadius: 99, background: 'var(--border-color)' }} />
              </div>

              <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)', padding: '0 0.25rem 0.5rem', borderBottom: '1px solid var(--border-color)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {menuExt.title}
              </div>

              {menuExt.visibility !== 'private' && (
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}/guide/${guideId}?tab=extensions&extension=${menuExt.id}`;
                    navigator.clipboard?.writeText(url);
                    showToast(language === 'es' ? 'Enlace copiado.' : 'Link copied.', 'success');
                    closeExtMenu(true);
                  }}
                  style={{
                    width: '100%',
                    padding: '0.82rem 0.9rem',
                    borderRadius: 12,
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-secondary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.92rem',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.65rem',
                    cursor: 'pointer',
                  }}
                >
                  <Link2 size={17} style={{ color: 'var(--text-secondary)' }} />
                  {language === 'es' ? 'Copiar enlace' : 'Copy link'}
                </button>
              )}

              {menuIsOwner && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      closeExtMenu(false);
                      if (onStartEdit) onStartEdit(menuExt);
                      else navigate(`/guide/${guideId}/extensions/${menuExt.id}/edit`);
                    }}
                    style={{
                      width: '100%',
                      padding: '0.82rem 0.9rem',
                      borderRadius: 12,
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-secondary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.92rem',
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.65rem',
                      cursor: 'pointer',
                    }}
                  >
                    <Pencil size={17} style={{ color: 'var(--text-secondary)' }} />
                    {language === 'es' ? 'Editar extensión' : 'Edit extension'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      closeExtMenu(true);
                      handleDeleteExtension(menuExt);
                    }}
                    style={{
                      width: '100%',
                      padding: '0.82rem 0.9rem',
                      borderRadius: 12,
                      border: '1px solid rgba(239, 68, 68, 0.35)',
                      background: 'rgba(239, 68, 68, 0.1)',
                      color: '#ef4444',
                      fontSize: '0.92rem',
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.65rem',
                      cursor: 'pointer',
                    }}
                  >
                    <Trash2 size={17} />
                    {language === 'es' ? 'Eliminar extensión' : 'Delete extension'}
                  </button>
                </>
              )}

              {currentUser && !menuIsOwner && (
                <button
                  type="button"
                  onClick={() => {
                    closeExtMenu(false);
                    setReportTarget({ type: 'extension', id: menuExt.id, label: menuExt.title });
                  }}
                  style={{
                    width: '100%',
                    padding: '0.82rem 0.9rem',
                    borderRadius: 12,
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    background: 'rgba(245, 158, 11, 0.1)',
                    color: '#f59e0b',
                    fontSize: '0.92rem',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.65rem',
                    cursor: 'pointer',
                  }}
                >
                  <Flag size={17} />
                  {language === 'es' ? 'Reportar extensión' : 'Report extension'}
                </button>
              )}
            </div>
          </div>,
          document.body
        );
      })()}

      {/* Report Modal */}
      {reportTarget && (
        <ReportModal
          isOpen={true}
          onClose={() => setReportTarget(null)}
          targetLabel={
            reportTarget.type === 'extension'
              ? language === 'es' ? `Extensión: ${reportTarget.label}` : `Extension: ${reportTarget.label}`
              : language === 'es' ? `Comentario de @${reportTarget.label}` : `Comment by @${reportTarget.label}`
          }
          onSubmit={async (reason) => {
            if (reportTarget.type === 'extension') {
              await apiClient.post(`/additions/additions/${reportTarget.id}/report`, { reason });
            } else {
              await apiClient.post(`/additions/additions/comments/${reportTarget.id}/report`, { reason });
            }
          }}
        />
      )}

      {/* Klipy Picker for Extension Comments & Replies */}
      {klipyTarget && (
        <KlipyPicker
          isOpen={true}
          onClose={() => setKlipyTarget(null)}
          onSelectMedia={(m) => {
            setNewCommentMedia((prev) => ({ ...prev, [klipyTarget.extId]: m }));
            setKlipyTarget(null);
          }}
        />
      )}
    </div>
  );
};

export default GuideExtensionsTab;
