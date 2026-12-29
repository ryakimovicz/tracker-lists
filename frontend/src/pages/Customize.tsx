import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { apiClient } from '../api/client';

import {
  ArrowLeft,
  Calendar,
  Crown,
  User,
  Image as ImageIcon,
  Monitor,
  Move,
  Palette,
  Sliders,
  Music,
  CheckCircle,
  AlertCircle,
  Pencil,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Film,
  Tv,
  Sparkles,
  Book,
  Gamepad2,
  GripVertical,
  HelpCircle,
  ExternalLink
} from 'lucide-react';

import { PROFILE_THEME_COLORS, getProfileTheme } from '../utils/profileThemes';
import { DEFAULT_CATEGORY_ORDER, getOrderedCategories, getCategoryIcon, getCategoryLabel } from '../utils/categoryOrder';

import { AvatarSelectorModal } from '../components/AvatarSelectorModal';
import { BannerSelectorModal } from '../components/BannerSelectorModal';
import { BackgroundSelectorModal } from '../components/BackgroundSelectorModal';
import {
  ProfileAvatarRepositionModal,
  ProfileBannerRepositionOverlay,
  ProfileBannerRepositionToolbar,
  ProfileBackgroundRepositionModal,
} from '../components/ProfileArtworkRepositioner';
import {
  parseResponsivePosition,
  serializeResponsivePosition,
  resolveResponsivePosition,
  getAvatarImageStyle,
} from '../utils/artworkPosition';
import { ProModal } from '../components/ProModal';
import { isCategoryInPlan, canCustomizeColor, hasPremiumBadge, getVisibleBannerUrl, getVisibleBackgroundUrl } from '../utils/planPermissions';
import { ConfirmModal } from '../components/ConfirmModal';
import { MusicServiceGuideModal } from '../components/MusicServiceGuideModal';
import { MusicDetailsModal } from '../components/MusicDetailsModal';

export const CustomizePage: React.FC = () => {
  const { user, refreshProfile } = useAuth();
  const { language, t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tokenProcessed = useRef(false);
  const isEs = language === 'es';
  const isLight = resolvedTheme === 'light';

  // Modal state handled via history.state (keeps URL clean without ?modal=...)
  type CustomizeModalName = 'avatar' | 'avatar-position' | 'banner' | 'background' | 'background-position' | 'music-guide' | 'disconnect-lastfm';
  const [activeModal, setActiveModal] = useState<CustomizeModalName | null>(() => {
    const legacy = searchParams.get('modal');
    if (legacy === 'music_guide') return 'music-guide';
    if (legacy === 'disconnect_lastfm') return 'disconnect-lastfm';
    if (legacy === 'avatar' || legacy === 'banner' || legacy === 'background' || legacy === 'background-position' || legacy === 'music-guide' || legacy === 'disconnect-lastfm') {
      return legacy;
    }
    return null;
  });
  const modalPushedHistoryRef = useRef(false);

  const openModal = (modalName: CustomizeModalName) => {
    setActiveModal(modalName);
    if (typeof window !== 'undefined') {
      if (!modalPushedHistoryRef.current) {
        window.history.pushState(
          { ...(window.history.state || {}), customizeModal: modalName },
          '',
          window.location.href
        );
        modalPushedHistoryRef.current = true;
      } else {
        window.history.replaceState(
          { ...(window.history.state || {}), customizeModal: modalName },
          '',
          window.location.href
        );
      }
    }
  };

  const closeModal = () => {
    setActiveModal(null);
    if (typeof window !== 'undefined' && modalPushedHistoryRef.current && window.history.state?.customizeModal) {
      modalPushedHistoryRef.current = false;
      window.history.back();
    }
    if (searchParams.has('modal') || searchParams.has('tab')) {
      const newParams = new URLSearchParams(searchParams);
      newParams.delete('modal');
      newParams.delete('tab');
      setSearchParams(newParams, { replace: true });
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const stateModal = window.history.state?.customizeModal as CustomizeModalName | undefined;
      if (stateModal) {
        modalPushedHistoryRef.current = true;
        setActiveModal(stateModal);
      } else {
        modalPushedHistoryRef.current = false;
        setActiveModal(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const modalParam = activeModal;

  // Modal states
  const showAvatarModal = modalParam === 'avatar';
  const showBannerModal = modalParam === 'banner';
  const showBackgroundModal = modalParam === 'background';
  const showMusicGuideModal = modalParam === 'music-guide';
  const showDisconnectLastFmModal = modalParam === 'disconnect-lastfm';
  const [showProModal, setShowProModal] = useState(false);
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

  // Profile data & counts for the header preview
  const [profile, setProfile] = useState<any>(user);
  const [shelfCount, setShelfCount] = useState<number>(0);
  const [nowPlaying, setNowPlaying] = useState<any>(null);

  // Artwork repositioning state
  const bannerBgLayerRef = useRef<HTMLDivElement | null>(null);
  const headerPreviewRef = useRef<HTMLDivElement | null>(null);
  const [isRepositioningBanner, setIsRepositioningBanner] = useState(false);
  const [draftBannerPositions, setDraftBannerPositions] = useState<{ desktop: string; mobile: string }>({
    desktop: '50% 50%',
    mobile: '50% 50%',
  });
  const [showBannerGuides, setShowBannerGuides] = useState(true);
  const [bannerPreviewDevice, setBannerPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );
  const [isRepositioningBackground, setIsRepositioningBackground] = useState<boolean>(() => modalParam === 'background-position');
  const [isRepositioningAvatar, setIsRepositioningAvatar] = useState<boolean>(() => modalParam === 'avatar-position');
  const [showBgUnsavedPrompt, setShowBgUnsavedPrompt] = useState(false);
  const bgHasUnsavedRef = useRef(false);
  const bgClosingDeliberatelyRef = useRef(false);
  const [isSavingArtworkPosition, setIsSavingArtworkPosition] = useState(false);

  useEffect(() => {
    setIsRepositioningAvatar(modalParam === 'avatar-position');
  }, [modalParam]);

  useEffect(() => {
    if (modalParam === 'background-position') {
      bgClosingDeliberatelyRef.current = false;
      setIsRepositioningBackground(true);
    } else if (isRepositioningBackground) {
      if (bgClosingDeliberatelyRef.current || !bgHasUnsavedRef.current) {
        bgClosingDeliberatelyRef.current = false;
        bgHasUnsavedRef.current = false;
        setShowBgUnsavedPrompt(false);
        setIsRepositioningBackground(false);
      } else {
        // User pressed browser Back with unsaved changes: keep view open and ask to save
        openModal('background-position');
        setShowBgUnsavedPrompt(true);
      }
    }
  }, [modalParam]);

  const requestCloseBackgroundReposition = () => {
    if (bgHasUnsavedRef.current) {
      setShowBgUnsavedPrompt(true);
      return;
    }
    bgClosingDeliberatelyRef.current = true;
    setShowBgUnsavedPrompt(false);
    setIsRepositioningBackground(false);
    if (modalParam === 'background-position') {
      closeModal();
    }
  };

  const discardBackgroundReposition = () => {
    bgClosingDeliberatelyRef.current = true;
    bgHasUnsavedRef.current = false;
    setShowBgUnsavedPrompt(false);
    setIsRepositioningBackground(false);
    if (modalParam === 'background-position') {
      closeModal();
    }
  };

  useEffect(() => {
    const onResize = () => setIsNarrowViewport(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const activeDraftBannerPosition = draftBannerPositions[bannerPreviewDevice];

  const startBannerReposition = () => {
    setDraftBannerPositions(parseResponsivePosition(profile?.banner_position));
    setBannerPreviewDevice(isNarrowViewport ? 'mobile' : 'desktop');
    setIsRepositioningBanner(true);
    headerPreviewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const cancelBannerReposition = () => {
    const saved = parseResponsivePosition(profile?.banner_position);
    setDraftBannerPositions(saved);
    if (bannerBgLayerRef.current) {
      bannerBgLayerRef.current.style.backgroundPosition = `center, ${isNarrowViewport ? saved.mobile : saved.desktop}`;
    }
    setIsRepositioningBanner(false);
    setBannerPreviewDevice('desktop');
  };

  const handleSaveAvatarPosition = async (position: string) => {
    if (!profile?.photo_url) return;
    setIsSavingArtworkPosition(true);
    try {
      await apiClient.put('/users/me/avatar', {
        photo_url: profile.photo_url,
        photo_position: position,
      });
      setProfile((prev: any) => (prev ? { ...prev, photo_position: position } : prev));
      try { sessionStorage.removeItem('pathd_me_cache'); } catch (_) {}
      refreshProfile();
      setIsRepositioningAvatar(false);
      if (modalParam === 'avatar-position') {
        closeModal();
      }
    } catch (e) {
      console.error('Failed to save avatar position:', e);
    } finally {
      setIsSavingArtworkPosition(false);
    }
  };

  const handleSaveBannerPosition = async (position: string) => {
    if (!profile?.banner_url) return;
    setIsSavingArtworkPosition(true);
    try {
      await apiClient.put('/users/me/banner', {
        banner_url: profile.banner_url,
        banner_position: position,
      });
      setProfile((prev: any) => (prev ? { ...prev, banner_position: position } : prev));
      if (bannerBgLayerRef.current) {
        bannerBgLayerRef.current.style.backgroundPosition = `center, ${resolveResponsivePosition(position, isNarrowViewport)}`;
      }
      try { sessionStorage.removeItem('pathd_me_cache'); } catch (_) {}
      refreshProfile();
      setIsRepositioningBanner(false);
      setBannerPreviewDevice('desktop');
    } catch (e) {
      console.error('Failed to save banner position:', e);
    } finally {
      setIsSavingArtworkPosition(false);
    }
  };

  const handleSaveBackgroundPosition = async (position: string) => {
    const visibleBg = getVisibleBackgroundUrl(profile);
    if (!visibleBg) return;
    setIsSavingArtworkPosition(true);
    try {
      await apiClient.put('/users/me/background', {
        background_url: visibleBg,
        background_position: position,
      });
      setProfile((prev: any) => (prev ? { ...prev, background_position: position } : prev));
      try { sessionStorage.removeItem('pathd_me_cache'); } catch (_) {}
      refreshProfile();
      bgClosingDeliberatelyRef.current = true;
      bgHasUnsavedRef.current = false;
      setShowBgUnsavedPrompt(false);
      setIsRepositioningBackground(false);
      if (modalParam === 'background-position') {
        closeModal();
      }
    } catch (e) {
      console.error('Failed to save background position:', e);
    } finally {
      setIsSavingArtworkPosition(false);
    }
  };

  // Profile Theme & Color
  const [selectedProfileColor, setSelectedProfileColor] = useState(user?.profile_color || 'amber');
  const [colorMsg, setColorMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isUpdatingColor, setIsUpdatingColor] = useState(false);

  // Category Order State
  const [localCategoryOrder, setLocalCategoryOrder] = useState<string[]>(() =>
    getOrderedCategories(user?.category_order)
  );
  const localCategoryOrderRef = useRef<string[]>(localCategoryOrder);
  localCategoryOrderRef.current = localCategoryOrder;
  const categoryOrderSaveSeqRef = useRef(0);
  const persistCategoryOrderRef = useRef<(order: string[]) => Promise<void>>(async () => {});
  const [categoryOrderMsg, setCategoryOrderMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Pointer-based Drag & Drop state
  const [pointerDrag, setPointerDrag] = useState<{
    cat: string;
    sourceIndex: number;
    startX: number;
    startY: number;
    currentY: number;
    pointerType?: 'mouse' | 'touch';
    isDragging?: boolean;
  } | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const pointerDragRef = useRef<typeof pointerDrag>(null);
  const dragOverIndexRef = useRef<typeof dragOverIndex>(null);
  const categoryLongPressTimerRef = useRef<any>(null);

  const clearCategoryLongPressTimer = () => {
    if (categoryLongPressTimerRef.current) {
      clearTimeout(categoryLongPressTimerRef.current);
      categoryLongPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    pointerDragRef.current = pointerDrag;
  }, [pointerDrag]);

  useEffect(() => {
    dragOverIndexRef.current = dragOverIndex;
  }, [dragOverIndex]);

  // Last.fm state
  const [lastfmMsg, setLastfmMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isDisconnectingLastFm, setIsDisconnectingLastFm] = useState(false);
  const [isLastFmLoading, setIsLastFmLoading] = useState(false);

  // Load user profile & shelf count on mount
  const loadProfileData = async () => {
    try {
      const [userRes, libRes] = await Promise.allSettled([
        apiClient.get('/users/me'),
        apiClient.get('/library/')
      ]);
      if (userRes.status === 'fulfilled' && userRes.value.data) {
        setProfile(userRes.value.data);
        setSelectedProfileColor(userRes.value.data.profile_color || 'amber');
        setLocalCategoryOrder(getOrderedCategories(userRes.value.data.category_order));

        // Music service paused: do not initiate now-playing network requests
        setNowPlaying(null);
      }
      if (libRes.status === 'fulfilled' && Array.isArray(libRes.value.data)) {
        setShelfCount(libRes.value.data.length);
      }
    } catch (e) {
      console.error('Failed to load profile for customize page', e);
    }
  };

  useEffect(() => {
    loadProfileData();
  }, []);

  useEffect(() => {
    if (user) {
      setProfile((prev: any) => ({ ...prev, ...user }));
      if (user.profile_color) setSelectedProfileColor(user.profile_color);
      setLocalCategoryOrder(getOrderedCategories(user.category_order));
    }
  }, [user]);

  // Pointer drag event listener
  useEffect(() => {
    if (!pointerDrag) return;

    if (pointerDrag.isDragging) {
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'grabbing';
    }

    const handleTouchMove = (e: TouchEvent) => {
      if (pointerDragRef.current?.isDragging && e.cancelable) {
        e.preventDefault();
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const currentDrag = pointerDragRef.current;
      if (!currentDrag) return;

      const dist = Math.hypot(e.clientX - currentDrag.startX, e.clientY - currentDrag.startY);

      // If user moved finger before long-press timer triggered, cancel long-press so they can scroll
      if (currentDrag.pointerType === 'touch' && !currentDrag.isDragging) {
        if (dist > 10) {
          clearCategoryLongPressTimer();
          setPointerDrag(null);
        }
        return;
      }

      // If dragging on desktop, activate after small threshold
      if (currentDrag.pointerType !== 'touch' && !currentDrag.isDragging && dist > 5) {
        setPointerDrag(prev => prev ? { ...prev, isDragging: true } : null);
      }

      // Only search for drop target if actively dragging
      if (!currentDrag.isDragging) return;

      const elements = document.elementsFromPoint(e.clientX, e.clientY);
      const rowEl = elements.map(el => el.closest('[data-category-row-index]')).find(Boolean) as HTMLElement | undefined;

      if (rowEl) {
        const cIdx = parseInt(rowEl.getAttribute('data-category-row-index') || '0', 10);
        const rect = rowEl.getBoundingClientRect();
        const isAfter = e.clientY > rect.top + rect.height / 2;
        const targetIdx = isAfter ? cIdx + 1 : cIdx;

        setDragOverIndex(prev => (prev === targetIdx ? prev : targetIdx));
      }
    };

    const handlePointerUp = () => {
      clearCategoryLongPressTimer();
      const currentDrag = pointerDragRef.current;
      const targetIdx = dragOverIndexRef.current;

      if (currentDrag?.isDragging && targetIdx !== null && targetIdx !== undefined) {
        const currentOrder = localCategoryOrderRef.current;
        const newOrder = [...currentOrder];
        const [moved] = newOrder.splice(currentDrag.sourceIndex, 1);
        let insertionIdx = targetIdx;
        if (currentDrag.sourceIndex < targetIdx) {
          insertionIdx = targetIdx - 1;
        }
        newOrder.splice(Math.min(Math.max(0, insertionIdx), newOrder.length), 0, moved);
        const changed = newOrder.some((c, i) => c !== currentOrder[i]);
        if (changed) {
          setLocalCategoryOrder(newOrder);
          void persistCategoryOrderRef.current(newOrder);
        }
      }

      setPointerDrag(null);
      setDragOverIndex(null);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      clearCategoryLongPressTimer();
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, [pointerDrag]);

  const persistCategoryOrder = async (order: string[]) => {
    if (!user?.is_pro) {
      setShowProModal(true);
      return;
    }
    const seq = ++categoryOrderSaveSeqRef.current;
    setCategoryOrderMsg(null);
    try {
      await apiClient.put('/users/me/category-order', {
        category_order: JSON.stringify(order)
      });
      if (seq === categoryOrderSaveSeqRef.current) {
        try { sessionStorage.removeItem('pathd_me_cache'); } catch (_) {}
        await refreshProfile();
      }
    } catch (err: any) {
      if (seq === categoryOrderSaveSeqRef.current) {
        setCategoryOrderMsg({
          type: 'error',
          text: err.response?.data?.detail || (isEs ? 'Error al guardar el orden.' : 'Error saving order.')
        });
      }
    }
  };
  persistCategoryOrderRef.current = persistCategoryOrder;

  const handleMoveCategory = (index: number, direction: 'up' | 'down') => {
    const cat = localCategoryOrder[index];
    if (!isCategoryInPlan(user, cat)) {
      setShowProModal(true);
      return;
    }
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= localCategoryOrder.length) return;

    const newOrder = [...localCategoryOrder];
    const [moved] = newOrder.splice(index, 1);
    newOrder.splice(targetIndex, 0, moved);
    setLocalCategoryOrder(newOrder);
    void persistCategoryOrder(newOrder);
  };

  const handleResetCategoryOrder = () => {
    if (!user?.is_pro) {
      setShowProModal(true);
      return;
    }
    const defaultOrder = [...DEFAULT_CATEGORY_ORDER];
    setLocalCategoryOrder(defaultOrder);
    void persistCategoryOrder(defaultOrder);
  };

  const handleSelectProfileColor = async (colorId: string) => {
    if (!canCustomizeColor(user)) {
      setShowProModal(true);
      return;
    }
    setSelectedProfileColor(colorId);
    setIsUpdatingColor(true);
    setColorMsg(null);
    try {
      await apiClient.put('/users/me/color', { profile_color: colorId });
      await refreshProfile();
      setProfile((prev: any) => ({ ...prev, profile_color: colorId }));
      setColorMsg({
        type: 'success',
        text: isEs ? 'Color de perfil actualizado con éxito.' : 'Profile color updated successfully.',
      });
      setTimeout(() => setColorMsg(null), 3000);
    } catch (err: any) {
      setColorMsg({
        type: 'error',
        text: err.response?.data?.detail || (isEs ? 'Error al actualizar color.' : 'Error updating color.'),
      });
    } finally {
      setIsUpdatingColor(false);
    }
  };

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
      await refreshProfile();
      setLastfmMsg({
        type: 'success',
        text: isEs ? 'Conectado a Last.fm exitosamente.' : 'Connected to Last.fm successfully.',
      });
      navigate('/customize', { replace: true });
      const userRes = await apiClient.get('/users/me');
      setProfile(userRes.data);
      if (userRes.data.lastfm_username) {
        try {
          const npRes = await apiClient.get(`/users/${userRes.data.id}/music/now-playing`);
          setNowPlaying(npRes.data || null);
        } catch (e) {}
      }
      setTimeout(() => setLastfmMsg(null), 3000);
    } catch (err: any) {
      setLastfmMsg({
        type: 'error',
        text: err.response?.data?.detail || (isEs ? 'Error al conectar con Last.fm.' : 'Error connecting to Last.fm.'),
      });
      navigate('/customize', { replace: true });
      setTimeout(() => setLastfmMsg(null), 3000);
    }
  };

  const handleLastFmLogin = () => {
    const currentOrigin = window.location.origin;
    window.location.href = `https://www.last.fm/api/auth/?api_key=de5acce61bdd8b3e4bd181ebce8a69e8&cb=${encodeURIComponent(`${currentOrigin}/customize`)}`;
  };

  const executeDisconnectLastFm = async () => {
    setIsDisconnectingLastFm(true);
    setLastfmMsg(null);
    try {
      await apiClient.delete('/users/me/lastfm/disconnect');
      await refreshProfile();
      setProfile((prev: any) => ({ ...prev, lastfm_username: null }));
      setNowPlaying(null);
      setLastfmMsg({
        type: 'success',
        text: isEs ? 'Cuenta de Last.fm desconectada.' : 'Last.fm account disconnected.',
      });
      closeModal();
      setTimeout(() => setLastfmMsg(null), 3000);
    } catch (err: any) {
      setLastfmMsg({
        type: 'error',
        text: isEs ? 'Error al desconectar la cuenta.' : 'Error disconnecting account.',
      });
      closeModal();
    } finally {
      setIsDisconnectingLastFm(false);
    }
  };

  const formatDate = (date: Date) => {
    return date.toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', {
      month: 'long',
      year: 'numeric'
    });
  };

  const activeProfileTheme = getProfileTheme(selectedProfileColor || profile?.profile_color, isLight);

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
        ...(canCustomizeColor(profile) && profile?.profile_color ? activeProfileTheme.cssVariables : {})
      }}
    >
      {/* Immersive Ambient Background Wallpaper (Fixed Background Layer - Matching Profile) */}
      {getVisibleBackgroundUrl(profile) && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundImage: `url(${getVisibleBackgroundUrl(profile)})`,
            backgroundPosition: resolveResponsivePosition(profile?.background_position, isNarrowViewport),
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

      {/* Header Preview Card (Identical to Profile Header) */}
      {profile && (
        <div
          ref={headerPreviewRef}
          className={`profile-header-card${!(profile.is_pro && profile.banner_url) ? ' profile-header-no-banner' : ''}${isRepositioningBanner && bannerPreviewDevice === 'mobile' && !isNarrowViewport ? ' mobile-preview-mode' : ''}`}
          style={{
            position: 'relative',
            display: 'flex',
            gap: '1.25rem',
            alignItems: 'center',
            flexWrap: 'wrap',
            padding: '2.25rem 2.25rem 1.75rem',
            borderRadius: isRepositioningBanner && bannerPreviewDevice === 'mobile' && !isNarrowViewport ? '0 0 18px 18px' : '0 0 20px 20px',
            overflow: 'hidden',
            minHeight: isRepositioningBanner && bannerPreviewDevice === 'mobile' && !isNarrowViewport ? '235px' : '248px',
            background: profile.is_pro && profile.banner_url
              ? 'transparent'
              : (isLight ? 'rgba(255, 255, 255, 0.4)' : 'rgba(15, 23, 42, 0.28)'),
            border: 'none',
            boxShadow: 'none',
            margin: isRepositioningBanner && bannerPreviewDevice === 'mobile' && !isNarrowViewport ? '0 auto' : '0 -1.5rem -1.25rem -1.5rem',
            width: isRepositioningBanner && bannerPreviewDevice === 'mobile' && !isNarrowViewport ? '375px' : 'calc(100% + 3rem)',
            maxWidth: isRepositioningBanner && bannerPreviewDevice === 'mobile' && !isNarrowViewport ? '100%' : 'none',
            boxSizing: 'border-box',
            transition: 'width 0.25s ease, min-height 0.25s ease',
          }}
        >
          {profile.is_pro && profile.banner_url && (
            <>
              {/* Combined Banner Image + Gradient Overlay Layer (identical to Profile) */}
              <div
                ref={bannerBgLayerRef}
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
                  backgroundPosition: `center, ${
                    isRepositioningBanner
                      ? activeDraftBannerPosition
                      : resolveResponsivePosition(profile.banner_position, isNarrowViewport)
                  }`,
                  backgroundSize: 'cover, cover',
                  backgroundRepeat: 'no-repeat, no-repeat',
                  zIndex: 0,
                }}
              />
              {isRepositioningBanner && (
                <ProfileBannerRepositionOverlay
                  imageUrl={profile.banner_url}
                  position={activeDraftBannerPosition}
                  mobilePosition={draftBannerPositions.mobile}
                  targetBgRef={bannerBgLayerRef}
                  previewDevice={bannerPreviewDevice}
                  showGuides={showBannerGuides}
                  isNarrowViewport={isNarrowViewport}
                  language={language}
                  onCommitPosition={(nextPos) =>
                    setDraftBannerPositions((prev) => ({
                      ...prev,
                      [bannerPreviewDevice]: nextPos,
                    }))
                  }
                  onCommitMobilePosition={(nextMob) =>
                    setDraftBannerPositions((prev) => ({
                      ...prev,
                      mobile: nextMob,
                    }))
                  }
                  onCancel={cancelBannerReposition}
                />
              )}
            </>
          )}

          {/* Button to go back to Profile */}
          {!isRepositioningBanner && (
          <button
            onClick={() => navigate('/profile')}
            className="btn-secondary"
            style={{
              position: 'absolute',
              top: '1.25rem',
              right: '1.25rem',
              padding: '0.55rem 0.95rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              borderRadius: '24px',
              background: isLight ? 'rgba(255, 255, 255, 0.85)' : 'rgba(0, 0, 0, 0.65)',
              backdropFilter: 'blur(8px)',
              border: isLight ? '1px solid rgba(0, 0, 0, 0.12)' : '1px solid rgba(255, 255, 255, 0.2)',
              color: isLight ? 'var(--text-primary)' : 'white',
              cursor: 'pointer',
              zIndex: 3,
              boxShadow: isLight ? '0 4px 12px rgba(0,0,0,0.1)' : '0 4px 12px rgba(0,0,0,0.3)',
              transition: 'all 0.2s ease',
              fontSize: '0.85rem',
              fontWeight: 600
            }}
            title={isEs ? 'Volver al perfil' : 'Back to profile'}
          >
            <ArrowLeft size={16} />
            <span>{isEs ? 'Ver Perfil' : 'View Profile'}</span>
          </button>
          )}

          {/* Top user row on mobile / Left avatar on desktop */}
          <div className="profile-header-top-row" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', width: '100%', position: 'relative', zIndex: 2 }}>
            {/* Avatar */}
            <div
              className="profile-avatar-wrap"
              style={{ position: 'relative', zIndex: 2, cursor: 'pointer', flexShrink: 0 }}
              onClick={() => openModal('avatar')}
              title={isEs ? 'Cambiar imagen de perfil' : 'Change profile picture'}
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

            {/* User Identity: Username & Badges */}
            <div className="profile-user-identity" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', minWidth: 0, flex: 1, textAlign: 'left' }}>
              <h1 className="profile-username-heading" style={{ margin: 0, fontSize: '2rem', fontWeight: 800, lineHeight: 1.2 }}>{profile.username}</h1>
              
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

                {profile.is_vip && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      background: 'linear-gradient(135deg, #8b5cf6, #6d28d9)',
                      color: 'white',
                      padding: '0.2rem 0.6rem',
                      borderRadius: '12px',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      boxShadow: '0 2px 8px rgba(139, 92, 246, 0.4)'
                    }}
                  >
                    <Crown size={12} fill="white" />
                    VIP
                  </span>
                )}

                {profile.is_admin && (
                  <span style={{ fontSize: '0.75rem', background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', padding: '0.2rem 0.5rem', borderRadius: '4px', fontWeight: 600 }}>
                    ADMIN
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Details below top row: Join date, stats, and last.fm */}
          <div className="profile-header-details-wrap" style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', gap: '0.65rem', width: '100%', textAlign: 'left' }}>
            <p className="profile-join-date" style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Calendar size={15} /> {isEs ? 'Miembro desde' : 'Joined'} {formatDate(new Date(profile.created_at || Date.now()))}
            </p>

            <div className="profile-stats-row" style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.1rem', lineHeight: 1.2 }}>
                <strong style={{ color: 'var(--text-primary)', fontSize: '1.05rem', fontWeight: 700 }}>{profile.followers_count ?? 0}</strong>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{isEs ? 'Seguidores' : 'Followers'}</span>
              </span>
              <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.1rem', lineHeight: 1.2 }}>
                <strong style={{ color: 'var(--text-primary)', fontSize: '1.05rem', fontWeight: 700 }}>{profile.following_count ?? 0}</strong>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{isEs ? 'Seguidos' : 'Following'}</span>
              </span>
              <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.1rem', lineHeight: 1.2 }}>
                <strong style={{ color: 'var(--text-primary)', fontSize: '1.05rem', fontWeight: 700 }}>{shelfCount}</strong>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{isEs ? 'En estantería' : 'On Shelf'}</span>
              </span>
            </div>

            {/* Now Playing / Last.fm Widget (Hidden while music service is paused) */}
            {false && Boolean(profile?.lastfm_username) && (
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
                  boxSizing: 'border-box'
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
                        <span style={{ width: '3.5px', background: activeProfileTheme.accent, opacity: 1, borderRadius: '2px', animation: 'eqWave 1s ease-in-out infinite', animationDelay: '0s' }} />
                        <span style={{ width: '3.5px', background: activeProfileTheme.accent, opacity: 0.85, borderRadius: '2px', animation: 'eqWave 1s ease-in-out infinite', animationDelay: '0.2s' }} />
                        <span style={{ width: '3.5px', background: activeProfileTheme.accent, opacity: 0.7, borderRadius: '2px', animation: 'eqWave 1s ease-in-out infinite', animationDelay: '0.4s' }} />
                        <span style={{ width: '3.5px', background: activeProfileTheme.accent, opacity: 0.55, borderRadius: '2px', animation: 'eqWave 1s ease-in-out infinite', animationDelay: '0.15s' }} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', minWidth: '180px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: activeProfileTheme.accent, opacity: 0.7, animation: 'pulse 2s infinite' }} />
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
                            {isEs ? 'Escuchando ahora' : 'Now Playing'}
                          </>
                        ) : (
                          isEs ? 'Última canción escuchada' : 'Last Played'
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
                    <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: activeProfileTheme.border, display: 'flex', alignItems: 'center', justifyContent: 'center', color: activeProfileTheme.accent }}>
                      <Music size={18} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>Last.fm</span>
                      <a 
                        href={`https://www.last.fm/user/${profile.lastfm_username}`} 
                        target="_blank" 
                        rel="noopener noreferrer" 
                        style={{ fontSize: '0.85rem', color: 'var(--text-primary)', fontWeight: 500, textDecoration: 'none' }}
                      >
                        @{profile.lastfm_username}
                      </a>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {profile && isRepositioningBanner && profile.is_pro && profile.banner_url && (
        <div style={{ marginTop: '-1.5rem' }}>
          <ProfileBannerRepositionToolbar
            position={activeDraftBannerPosition}
            previewDevice={bannerPreviewDevice}
            onPreviewDeviceChange={setBannerPreviewDevice}
            showGuides={showBannerGuides}
            onToggleGuides={() => setShowBannerGuides((v) => !v)}
            isNarrowViewport={isNarrowViewport}
            language={language}
            isSaving={isSavingArtworkPosition}
            onReset={() => {
              setDraftBannerPositions((prev) => ({
                ...prev,
                [bannerPreviewDevice]: '50% 50%',
              }));
              if (bannerBgLayerRef.current) {
                bannerBgLayerRef.current.style.backgroundPosition = '50% 50%';
              }
            }}
            onCancel={cancelBannerReposition}
            onSave={() =>
              handleSaveBannerPosition(
                serializeResponsivePosition(draftBannerPositions.desktop, draftBannerPositions.mobile)
              )
            }
          />
        </div>
      )}

      {/* ================= SECCIONES DE PERSONALIZACIÓN ================= */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>

        {/* 1. Personalizar Imágenes */}
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <div style={{ marginBottom: '1.5rem' }}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
              <User size={20} color="var(--accent-primary)" />
              {isEs ? 'Personalizar Perfil' : 'Customize Profile'}
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: '0.35rem 0 0' }}>
              {isEs
                ? 'Modifica las imágenes y fondos decorativos de tu perfil.'
                : 'Customize your profile picture, banner, and background image.'}
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
            {/* Imagen de Perfil */}
            <div
              className="glass-card"
              style={{
                padding: 0,
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'stretch',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-secondary)',
                transition: 'all 0.2s ease',
                overflow: 'hidden',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'var(--accent-primary)';
                e.currentTarget.style.transform = 'translateY(-2px)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-color)';
                e.currentTarget.style.transform = 'translateY(0)';
              }}
            >
              <button
                type="button"
                onClick={() => openModal('avatar')}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '1.15rem 1rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  cursor: 'pointer',
                  border: 'none',
                  background: 'transparent',
                  textAlign: 'left',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      background: 'var(--border-glow)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--accent-primary)',
                      flexShrink: 0,
                    }}
                  >
                    <User size={18} />
                  </div>
                  <span style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                    {isEs ? 'Imagen de perfil' : 'Profile Picture'}
                  </span>
                </div>
                <Pencil size={15} color="var(--text-muted)" style={{ flexShrink: 0 }} />
              </button>
              {profile?.photo_url && (
                <button
                  type="button"
                  onClick={() => openModal('avatar-position')}
                  title={isEs ? 'Encuadrar foto de perfil' : 'Reposition profile picture'}
                  aria-label={isEs ? 'Encuadrar foto de perfil' : 'Reposition profile picture'}
                  style={{
                    width: '48px',
                    flexShrink: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 0,
                    border: 'none',
                    borderLeft: '1px solid var(--border-color)',
                    background: isRepositioningAvatar ? 'var(--accent-primary)' : 'transparent',
                    color: isRepositioningAvatar ? '#ffffff' : 'var(--accent-primary)',
                    cursor: 'pointer',
                    transition: 'background 0.15s ease, color 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    if (!isRepositioningAvatar) {
                      e.currentTarget.style.background = 'rgba(245, 158, 11, 0.12)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isRepositioningAvatar) {
                      e.currentTarget.style.background = 'transparent';
                    }
                  }}
                >
                  <Move size={17} />
                </button>
              )}
            </div>

            {/* Imagen de Portada (Premium) */}
            <div
              className="glass-card"
              style={{
                padding: 0,
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'stretch',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-secondary)',
                transition: 'all 0.2s ease',
                overflow: 'hidden',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = '#8b5cf6';
                e.currentTarget.style.transform = 'translateY(-2px)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-color)';
                e.currentTarget.style.transform = 'translateY(0)';
              }}
            >
              <button
                type="button"
                onClick={() => {
                  if (user?.is_pro) {
                    openModal('banner');
                  } else {
                    setShowProModal(true);
                  }
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '1.15rem 1rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  cursor: 'pointer',
                  border: 'none',
                  background: 'transparent',
                  textAlign: 'left',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      background: 'rgba(139, 92, 246, 0.15)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#8b5cf6',
                      flexShrink: 0,
                    }}
                  >
                    <ImageIcon size={18} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', minWidth: 0 }}>
                    <span style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                      {isEs ? 'Imagen de portada' : 'Banner Image'}
                    </span>
                    <span
                      style={{
                        fontSize: '0.65rem',
                        background: 'rgba(245, 158, 11, 0.15)',
                        color: '#f59e0b',
                        padding: '0.1rem 0.35rem',
                        borderRadius: '4px',
                        fontWeight: 700,
                        alignSelf: 'flex-start',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                      }}
                    >
                      <Crown size={13} />
                      PREMIUM
                    </span>
                  </div>
                </div>
                <Pencil size={15} color="var(--text-muted)" style={{ flexShrink: 0 }} />
              </button>
              {profile?.is_pro && profile?.banner_url && (
                <button
                  type="button"
                  onClick={startBannerReposition}
                  title={isEs ? 'Encuadrar portada' : 'Reposition banner'}
                  aria-label={isEs ? 'Encuadrar portada' : 'Reposition banner'}
                  style={{
                    width: '48px',
                    flexShrink: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 0,
                    border: 'none',
                    borderLeft: '1px solid var(--border-color)',
                    background: isRepositioningBanner ? '#8b5cf6' : 'transparent',
                    color: isRepositioningBanner ? '#ffffff' : '#8b5cf6',
                    cursor: 'pointer',
                    transition: 'background 0.15s ease, color 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    if (!isRepositioningBanner) {
                      e.currentTarget.style.background = 'rgba(139, 92, 246, 0.14)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isRepositioningBanner) {
                      e.currentTarget.style.background = 'transparent';
                    }
                  }}
                >
                  <Move size={17} />
                </button>
              )}
            </div>

            {/* Imagen de Fondo (Packs) */}
            <div
              className="glass-card"
              style={{
                padding: 0,
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'stretch',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-secondary)',
                transition: 'all 0.2s ease',
                overflow: 'hidden',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = '#10b981';
                e.currentTarget.style.transform = 'translateY(-2px)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-color)';
                e.currentTarget.style.transform = 'translateY(0)';
              }}
            >
              <button
                type="button"
                onClick={() => {
                  if (user?.is_pro) {
                    openModal('background');
                  } else {
                    setShowProModal(true);
                  }
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '1.15rem 1rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  cursor: 'pointer',
                  border: 'none',
                  background: 'transparent',
                  textAlign: 'left',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      background: 'rgba(16, 185, 129, 0.15)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#10b981',
                      flexShrink: 0,
                    }}
                  >
                    <Monitor size={18} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', minWidth: 0 }}>
                    <span style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                      {isEs ? 'Imagen de fondo' : 'Background Image'}
                    </span>
                    <span
                      style={{
                        fontSize: '0.65rem',
                        background: 'rgba(245, 158, 11, 0.15)',
                        color: '#f59e0b',
                        padding: '0.1rem 0.35rem',
                        borderRadius: '4px',
                        fontWeight: 700,
                        alignSelf: 'flex-start',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                      }}
                    >
                      <Crown size={13} />
                      PREMIUM
                    </span>
                  </div>
                </div>
                <Pencil size={15} color="var(--text-muted)" style={{ flexShrink: 0 }} />
              </button>
              {getVisibleBackgroundUrl(profile) && (
                <button
                  type="button"
                  onClick={() => openModal('background-position')}
                  title={isEs ? 'Encuadrar fondo' : 'Reposition background'}
                  aria-label={isEs ? 'Encuadrar fondo' : 'Reposition background'}
                  style={{
                    width: '48px',
                    flexShrink: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 0,
                    border: 'none',
                    borderLeft: '1px solid var(--border-color)',
                    background: 'transparent',
                    color: '#10b981',
                    cursor: 'pointer',
                    transition: 'background 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'rgba(16, 185, 129, 0.14)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent';
                  }}
                >
                  <Move size={17} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 2. Color de la Interfaz */}
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <div style={{ marginBottom: '1.25rem' }}>
            <h3 style={{ fontSize: '1.15rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.45rem', margin: 0 }}>
              <Palette size={19} color="var(--accent-primary)" />
              {isEs ? 'Color de la interfaz' : 'Interface Color'}
              <span
                style={{
                  fontSize: '0.65rem',
                  background: 'rgba(245, 158, 11, 0.15)',
                  color: '#f59e0b',
                  padding: '0.1rem 0.35rem',
                  borderRadius: '4px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                }}
              >
                <Crown size={13} />
                PREMIUM
              </span>
            </h3>

            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: '0.25rem 0 0' }}>
              {isEs
                ? 'Elige el color principal para botones, detalles y elementos activos en toda la plataforma.'
                : 'Choose the main color for buttons, highlights, and active elements across the entire platform.'}
            </p>
          </div>

          <div
            className="customize-interface-colors-grid"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: '0.85rem',
            }}
          >
            {PROFILE_THEME_COLORS.map((col) => {
              const activeColor = isLight ? col.light.accent : col.dark.accent;
              const isSelected = selectedProfileColor === col.id || selectedProfileColor === col.dark.accent || selectedProfileColor === col.light.accent || (col.id === 'amber' && (!selectedProfileColor || selectedProfileColor === 'default'));
              const isDefault = col.id === 'amber';
              const isColorAllowed = isDefault || canCustomizeColor(user);

              return (
                <button
                  key={col.id}
                  type="button"
                  className="customize-interface-color-btn"
                  onClick={() => handleSelectProfileColor(col.id)}
                  disabled={isUpdatingColor}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '0.6rem',
                    width: '135px',
                    flexGrow: 1,
                    maxWidth: '160px',
                    padding: '0.9rem 0.75rem',
                    borderRadius: '12px',
                    border: isSelected ? `2px solid ${activeColor}` : '1px solid var(--border-color)',
                    background: isSelected ? (isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)') : 'var(--bg-secondary)',
                    cursor: isColorAllowed ? 'pointer' : 'not-allowed',
                    opacity: isColorAllowed ? 1 : 0.45,
                    transition: 'all 0.2s ease',
                    boxShadow: isSelected ? `0 0 14px ${activeColor}40` : 'none',
                    transform: isSelected ? 'scale(1.03)' : 'scale(1)',
                  }}
                >
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      background: activeColor,
                      boxShadow: `0 2px 8px ${activeColor}60`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {isSelected && <CheckCircle size={16} color="#ffffff" />}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.2rem' }}>
                    <span
                      style={{
                        fontSize: '0.8rem',
                        fontWeight: isSelected ? 700 : 500,
                        color: isSelected ? activeColor : 'var(--text-primary)',
                        textAlign: 'center',
                        lineHeight: 1.2,
                      }}
                    >
                      {isEs ? col.name.es : col.name.en}
                    </span>
                    {isDefault && (
                      <span
                        style={{
                          fontSize: '0.62rem',
                          color: '#f59e0b',
                          background: 'rgba(245, 158, 11, 0.12)',
                          padding: '0.1rem 0.35rem',
                          borderRadius: '4px',
                          fontWeight: 600,
                          letterSpacing: '0.02em',
                        }}
                      >
                        {isEs ? 'Predeterminado' : 'Default'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Orden de Categorías */}
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0, color: 'var(--text-primary)' }}>
              <Sliders size={20} color="var(--accent-primary)" />
              {isEs ? 'Orden de categorías' : 'Category Order'}
            </h2>
            <span
              style={{
                fontSize: '0.65rem',
                background: 'rgba(245, 158, 11, 0.15)',
                color: '#f59e0b',
                padding: '0.1rem 0.35rem',
                borderRadius: '4px',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
              }}
            >
              <Crown size={13} />
              PREMIUM
            </span>
          </div>

          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', margin: '0 0 1.25rem 0', lineHeight: 1.5 }}>
            {isEs
              ? 'Mantén presionada una categoría para arrastrarla y personalizar su orden en el Inicio, Estantería, Explorar y Guías.'
              : 'Press and hold a category to drag and customize its order across Home, Shelf, Explore, and Guides.'}
          </p>

          {categoryOrderMsg && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.65rem 1rem',
                borderRadius: '8px',
                fontSize: '0.85rem',
                marginBottom: '1rem',
                background: categoryOrderMsg.type === 'success' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                color: categoryOrderMsg.type === 'success' ? '#10b981' : '#ef4444',
                border: `1px solid ${categoryOrderMsg.type === 'success' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`,
              }}
            >
              {categoryOrderMsg.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
              <span>{categoryOrderMsg.text}</span>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', width: '100%' }}>
            {localCategoryOrder.map((cat, idx) => {
              const catColor = `var(--color-${cat})`;
              const catTextColor = `var(--color-text-${cat})`;
              const isFirst = idx === 0;
              const isLast = idx === localCategoryOrder.length - 1;

              const isRowBeingDragged = pointerDrag?.cat === cat;
              const isDropTargetTop = pointerDrag?.isDragging && dragOverIndex === idx && !isRowBeingDragged;

              return (
                <React.Fragment key={cat}>
                  {/* Animated Drop Slot before this category */}
                  {isDropTargetTop && (
                    <div
                      style={{
                        height: '42px',
                        borderRadius: '8px',
                        border: '2px dashed var(--accent-primary)',
                        background: 'rgba(129, 140, 248, 0.15)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--accent-primary)',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        margin: '0.15rem 0',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <span>{isEs ? '⬇ Soltar aquí' : '⬇ Drop here'}</span>
                    </div>
                  )}

                  <div
                    data-category-row-index={idx}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      const target = e.target as HTMLElement;
                      if (target.closest('button')) return;

                      const isTouch = e.pointerType === 'touch';
                      const startX = e.clientX;
                      const startY = e.clientY;

                      clearCategoryLongPressTimer();

                      if (isTouch) {
                        setPointerDrag({
                          cat,
                          sourceIndex: idx,
                          startX,
                          startY,
                          currentY: startY,
                          pointerType: 'touch',
                          isDragging: false,
                        });

                        categoryLongPressTimerRef.current = setTimeout(() => {
                          if (!isCategoryInPlan(user, cat)) {
                            setShowProModal(true);
                            setPointerDrag(null);
                            return;
                          }
                          setPointerDrag(prev => {
                            if (!prev || prev.cat !== cat) return null;
                            return { ...prev, isDragging: true };
                          });
                          if (typeof window !== 'undefined' && 'vibrate' in navigator) {
                            try { navigator.vibrate(40); } catch {}
                          }
                        }, 380);
                      } else {
                        // Desktop: click and drag directly
                        if (!isCategoryInPlan(user, cat)) {
                          setShowProModal(true);
                          return;
                        }
                        setPointerDrag({
                          cat,
                          sourceIndex: idx,
                          startX,
                          startY,
                          currentY: startY,
                          pointerType: 'mouse',
                          isDragging: false,
                        });
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.65rem 0.85rem',
                      borderRadius: '10px',
                      background: isRowBeingDragged && pointerDrag?.isDragging ? 'rgba(30, 41, 59, 0.4)' : 'var(--bg-secondary)',
                      borderTop: isRowBeingDragged && pointerDrag?.isDragging ? '1px dashed var(--accent-primary)' : '1px solid var(--border-color)',
                      borderRight: isRowBeingDragged && pointerDrag?.isDragging ? '1px dashed var(--accent-primary)' : '1px solid var(--border-color)',
                      borderBottom: isRowBeingDragged && pointerDrag?.isDragging ? '1px dashed var(--accent-primary)' : '1px solid var(--border-color)',
                      borderLeft: `4px solid ${catColor}`,
                      transition: 'all 0.15s ease',
                      opacity: isRowBeingDragged && pointerDrag?.isDragging ? 0.45 : (!isCategoryInPlan(user, cat) ? 0.45 : 1),
                      transform: isRowBeingDragged && pointerDrag?.isDragging ? 'scale(0.98)' : 'none',
                      userSelect: 'none',
                      cursor: isCategoryInPlan(user, cat) ? (pointerDrag?.isDragging ? 'grabbing' : 'grab') : 'not-allowed',
                      touchAction: pointerDrag?.isDragging ? 'none' : 'pan-y',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          color: isCategoryInPlan(user, cat) ? 'var(--text-muted)' : 'rgba(255, 255, 255, 0.2)',
                          padding: '0.2rem 0.15rem',
                          borderRadius: '4px',
                        }}
                        title={isEs ? 'Arrastrar para reordenar' : 'Drag to reorder'}
                      >
                        <GripVertical size={16} />
                      </div>

                      <span style={{
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        color: 'var(--text-muted)',
                        minWidth: '18px'
                      }}>
                        #{idx + 1}
                      </span>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '30px',
                        height: '30px',
                        borderRadius: '8px',
                        background: catColor,
                        boxShadow: `0 2px 6px ${catColor}40`
                      }}>
                        {getCategoryIcon(cat, { size: 17, color: catTextColor })}
                      </div>
                      <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {getCategoryLabel(cat, isEs, true)}
                      </span>
                    </div>

                    <div className="category-order-arrows-desktop" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      <button
                        type="button"
                        onClick={() => handleMoveCategory(idx, 'up')}
                        disabled={isFirst}
                        title={isEs ? 'Mover arriba' : 'Move up'}
                        style={{
                          padding: '0.35rem',
                          borderRadius: '6px',
                          border: '1px solid var(--border-color)',
                          background: isFirst ? 'transparent' : 'rgba(255, 255, 255, 0.05)',
                          color: isFirst ? 'var(--text-muted)' : 'var(--text-primary)',
                          cursor: isFirst ? 'not-allowed' : 'pointer',
                          opacity: isFirst ? 0.35 : 1,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        <ArrowUp size={15} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleMoveCategory(idx, 'down')}
                        disabled={isLast}
                        title={isEs ? 'Mover abajo' : 'Move down'}
                        style={{
                          padding: '0.35rem',
                          borderRadius: '6px',
                          border: '1px solid var(--border-color)',
                          background: isLast ? 'transparent' : 'rgba(255, 255, 255, 0.05)',
                          color: isLast ? 'var(--text-muted)' : 'var(--text-primary)',
                          cursor: isLast ? 'not-allowed' : 'pointer',
                          opacity: isLast ? 0.35 : 1,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        <ArrowDown size={15} />
                      </button>
                    </div>
                  </div>
                </React.Fragment>
              );
            })}

            {/* Animated Drop Slot at bottom of category list */}
            {pointerDrag?.isDragging && dragOverIndex === localCategoryOrder.length && (
              <div
                style={{
                  height: '42px',
                  borderRadius: '8px',
                  border: '2px dashed var(--accent-primary)',
                  background: 'rgba(129, 140, 248, 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--accent-primary)',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  margin: '0.15rem 0',
                  transition: 'all 0.15s ease'
                }}
              >
                <span>{isEs ? '⬇ Soltar aquí' : '⬇ Drop here'}</span>
              </div>
            )}
          </div>

          {/* Botones de acción abajo */}
          <div 
            style={{ 
              display: 'flex', 
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.65rem', 
              marginTop: '1.25rem', 
              maxWidth: '480px', 
              flexWrap: 'wrap' 
            }}
          >
            <button
              type="button"
              onClick={handleResetCategoryOrder}
              className="btn-secondary"
              style={{
                padding: '0.5rem 0.9rem',
                fontSize: '0.85rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                borderRadius: '8px'
              }}
            >
              <RotateCcw size={15} />
              {isEs ? 'Restablecer por defecto' : 'Reset to Default'}
            </button>
          </div>
        </div>

        {/* 4. Last.fm (Mostrar música escuchada) - Temporalmente pausado y oculto */}
        {false && (
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0, color: 'var(--text-primary)' }}>
                <Music size={20} color="#ef4444" />
                {isEs ? 'Mostrar música escuchada (Last.fm)' : 'Show Currently Playing Music (Last.fm)'}
              </h2>
              {profile?.lastfm_username ? (
                <span
                  style={{
                    fontSize: '0.75rem',
                    padding: '0.2rem 0.55rem',
                    borderRadius: '6px',
                    background: 'rgba(16, 185, 129, 0.15)',
                    color: '#10b981',
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem'
                  }}
                >
                  <CheckCircle size={12} />
                  {isEs ? 'Conectado' : 'Connected'}
                </span>
              ) : (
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
                  {isEs ? 'No conectado' : 'Not connected'}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => openModal('music-guide')}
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
              {isEs ? '¿Cómo conectar tu servicio de música?' : 'How to connect your music service?'}
            </button>
          </div>

          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', margin: '0 0 1.25rem 0', lineHeight: 1.5 }}>
            {isEs
              ? 'Conecta tu cuenta de Last.fm para mostrar en tiempo real la música que estás escuchando en Spotify, YouTube Music, Apple Music, Tidal o archivos locales en tu perfil.'
              : 'Connect your Last.fm account to display in real-time what music you are listening to on Spotify, YouTube Music, Apple Music, Tidal, or local players on your profile.'}
          </p>

          {Boolean(lastfmMsg) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.65rem 1rem',
                borderRadius: '8px',
                fontSize: '0.85rem',
                marginBottom: '1rem',
                background: lastfmMsg?.type === 'success' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                color: lastfmMsg?.type === 'success' ? '#10b981' : '#ef4444',
                border: `1px solid ${lastfmMsg?.type === 'success' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`,
              }}
            >
              {lastfmMsg?.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
              <span>{lastfmMsg?.text}</span>
            </div>
          )}

          {profile?.lastfm_username ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', background: 'var(--bg-secondary)', padding: '1rem 1.25rem', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {profile.lastfm_username}
                </div>
                <a
                  href={`https://www.last.fm/user/${profile.lastfm_username}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: '0.8rem', color: 'var(--accent-primary)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.25rem' }}
                >
                  {isEs ? 'Ver perfil en Last.fm' : 'View Last.fm profile'} <ExternalLink size={12} />
                </a>
              </div>

              <button
                type="button"
                onClick={() => openModal('disconnect-lastfm')}
                disabled={isDisconnectingLastFm}
                className="btn-secondary"
                style={{ color: '#ef4444', borderColor: 'rgba(239, 68, 68, 0.4)', padding: '0.45rem 0.9rem', fontSize: '0.85rem' }}
              >
                {isDisconnectingLastFm ? (isEs ? 'Desconectando...' : 'Disconnecting...') : (isEs ? 'Desconectar' : 'Disconnect')}
              </button>
            </div>
          ) : (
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
                {isEs ? 'Conectar con Last.fm' : 'Connect with Last.fm'}
              </button>
            </div>
          )}
        </div>
        )}
      </div>

      {/* Modales */}
      {showAvatarModal && (
        <AvatarSelectorModal
          isOpen={showAvatarModal}
          onClose={closeModal}
          currentPhotoUrl={profile.photo_url}
          onAvatarUpdated={(newUrl) => {
            setProfile((prev: any) => ({ ...prev, photo_url: newUrl, photo_position: newUrl ? '50% 50%' : null }));
            refreshProfile();
          }}
        />
      )}

      {showBannerModal && (
        <BannerSelectorModal
          isOpen={showBannerModal}
          onClose={closeModal}
          currentBannerUrl={profile.banner_url}
          onBannerUpdated={(newUrl) => {
            setProfile((prev: any) => ({ ...prev, banner_url: newUrl, banner_position: newUrl ? '50% 50%' : null }));
            refreshProfile();
          }}
        />
      )}

      {showBackgroundModal && (
        <BackgroundSelectorModal
          isOpen={showBackgroundModal}
          onClose={closeModal}
          currentBackgroundUrl={profile.background_url}
          onBackgroundUpdated={(newUrl) => {
            setProfile((prev: any) => ({ ...prev, background_url: newUrl, background_position: newUrl ? '50% 50%' : null }));
            refreshProfile();
          }}
        />
      )}

      {profile?.photo_url && (
        <ProfileAvatarRepositionModal
          isOpen={isRepositioningAvatar}
          imageUrl={profile.photo_url}
          initialPosition={profile?.photo_position}
          language={language}
          isLight={isLight}
          isSaving={isSavingArtworkPosition}
          onSave={handleSaveAvatarPosition}
          onClose={() => {
            setIsRepositioningAvatar(false);
            if (modalParam === 'avatar-position') {
              closeModal();
            }
          }}
        />
      )}

      {getVisibleBackgroundUrl(profile) && (
        <ProfileBackgroundRepositionModal
          isOpen={isRepositioningBackground}
          imageUrl={getVisibleBackgroundUrl(profile)!}
          initialPosition={profile?.background_position}
          panelsRef={headerPreviewRef}
          language={language}
          isLight={isLight}
          accentColor="#10b981"
          isSaving={isSavingArtworkPosition}
          showUnsavedPrompt={showBgUnsavedPrompt}
          onDirtyChange={(dirty) => {
            bgHasUnsavedRef.current = dirty;
          }}
          onRequestClose={requestCloseBackgroundReposition}
          onCancelPrompt={() => setShowBgUnsavedPrompt(false)}
          onDiscard={discardBackgroundReposition}
          onSave={handleSaveBackgroundPosition}
          onClose={discardBackgroundReposition}
        />
      )}

      {showProModal && <ProModal onClose={() => setShowProModal(false)} />}

      <MusicServiceGuideModal
        isOpen={showMusicGuideModal}
        onClose={closeModal}
      />

      <ConfirmModal
        isOpen={showDisconnectLastFmModal}
        title={isEs ? '¿Desconectar Last.fm?' : 'Disconnect Last.fm?'}
        message={
          isEs
            ? 'Ya no se mostrará tu música escuchada en tu perfil. Puedes volver a conectarlo cuando quieras.'
            : 'Your currently playing music will no longer appear on your profile. You can reconnect anytime.'
        }
        confirmText={isEs ? 'Desconectar' : 'Disconnect'}
        cancelText={isEs ? 'Cancelar' : 'Cancel'}
        type="danger"
        onConfirm={executeDisconnectLastFm}
        onClose={closeModal}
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

      {/* Floating Toast Notification for Profile Color Changes */}
      {colorMsg && (
        <div
          className="customize-floating-toast"
          style={{
            background: isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 23, 42, 0.94)',
            color: colorMsg.type === 'success' ? activeProfileTheme.accent : '#ef4444',
            border: `1.5px solid ${colorMsg.type === 'success' ? activeProfileTheme.border : 'rgba(239, 68, 68, 0.35)'}`,
            boxShadow: colorMsg.type === 'success'
              ? `0 12px 36px rgba(0, 0, 0, 0.45), 0 0 24px ${activeProfileTheme.glow}`
              : '0 12px 36px rgba(0, 0, 0, 0.45), 0 0 20px rgba(239, 68, 68, 0.2)',
          }}
        >
          {colorMsg.type === 'success' ? (
            <CheckCircle size={18} color={activeProfileTheme.accent} />
          ) : (
            <AlertCircle size={18} color="#ef4444" />
          )}
          <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{colorMsg.text}</span>
        </div>
      )}
    </div>
  );
};

export default CustomizePage;
