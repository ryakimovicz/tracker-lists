import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { Star, Check, X, Palette, Lock, Crown, Image as ImageIcon, RotateCcw, EyeOff, Heart, ArrowUpDown, Infinity as InfinityIcon, Sparkles, BarChart3 } from 'lucide-react';
import { apiClient } from '../api/client';
import { getCategoryIcon } from '../utils/categoryOrder';
import { PROFILE_THEME_COLORS, getProfileTheme } from '../utils/profileThemes';


interface ProModalProps {
  onClose: () => void;
}

export const ProModal: React.FC<ProModalProps> = ({ onClose }) => {
  const { language } = useTranslation();
  const { user, refreshProfile } = useAuth();
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedPlan, setSelectedPlan] = useState<'streaming' | 'reading' | 'premium'>('premium');
  const [premiumBilling, setPremiumBilling] = useState<'monthly' | 'annual'>('annual');
  const [showPlanChangeConfirm, setShowPlanChangeConfirm] = useState(false);
  const [updatingPaymentMethod, setUpdatingPaymentMethod] = useState(false);
  const [previewCharge, setPreviewCharge] = useState<{
    total_amount: number | null;
    currency: string;
    effective_at?: 'immediately' | 'next_billing_date';
    is_downgrade?: boolean;
  } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [showDiscountInput, setShowDiscountInput] = useState(false);
  const [discountInput, setDiscountInput] = useState('');
  const [appliedDiscountCode, setAppliedDiscountCode] = useState('');
  const [applyingDiscount, setApplyingDiscount] = useState(false);
  const [previewColorId, setPreviewColorId] = useState<string>(user?.profile_color || 'amber');
  const [showColorPicker, setShowColorPicker] = useState<boolean>(false);
  const [colorPopoverPos, setColorPopoverPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const colorTriggerRef = useRef<HTMLButtonElement | null>(null);
  const colorPopoverRef = useRef<HTMLDivElement | null>(null);
  const pushedColorHistoryRef = useRef<boolean>(false);

  const openColorPicker = () => {
    setShowColorPicker(true);
    if (typeof window !== 'undefined' && !pushedColorHistoryRef.current) {
      const nextState = { ...(window.history.state || {}), proColorPreview: true };
      window.history.pushState(nextState, '', window.location.href);
      pushedColorHistoryRef.current = true;
    }
  };

  const closeColorPicker = () => {
    setShowColorPicker(false);
    if (typeof window !== 'undefined' && pushedColorHistoryRef.current) {
      pushedColorHistoryRef.current = false;
      if (window.history.state?.proColorPreview) {
        window.history.back();
      }
    }
  };

  // Close color picker cleanly on browser/mobile back button without dirtying the URL
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleColorPopState = () => {
      if (!window.history.state?.proColorPreview) {
        pushedColorHistoryRef.current = false;
        setShowColorPicker(false);
      }
    };
    window.addEventListener('popstate', handleColorPopState);
    return () => window.removeEventListener('popstate', handleColorPopState);
  }, []);

  // Position desktop popover relative to trigger button (same UX as GuideAccentColorPicker)
  useEffect(() => {
    if (!showColorPicker) return;
    const updatePos = () => {
      if (!colorTriggerRef.current) return;
      const rect = colorTriggerRef.current.getBoundingClientRect();
      const popoverWidth = 272;
      const popoverHeight = 205;
      const margin = 12;
      const minLeft = window.innerWidth >= 769 ? 250 + margin : margin;
      const maxLeft = Math.max(minLeft, window.innerWidth - popoverWidth - margin);
      const left = Math.min(Math.max(minLeft, rect.right - popoverWidth), maxLeft);
      const spaceBelow = window.innerHeight - rect.bottom;
      const top = spaceBelow >= popoverHeight + 12
        ? rect.bottom + 8
        : Math.max(margin, rect.top - popoverHeight - 8);
      setColorPopoverPos({ top, left });
    };
    updatePos();

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (colorTriggerRef.current?.contains(target) || colorPopoverRef.current?.contains(target)) {
        return;
      }
      closeColorPicker();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeColorPicker();
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [showColorPicker]);

  // Synchronize URL query parameter with modal visibility: ?modal=premium or ?premium=true
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const currentUrl = new URL(window.location.href);
    const hasQuery = currentUrl.searchParams.get('modal') === 'premium' ||
                     currentUrl.searchParams.get('modal') === 'pro' ||
                     currentUrl.searchParams.get('premium') === 'true' ||
                     currentUrl.searchParams.get('pro') === 'true' ||
                     currentUrl.pathname === '/premium' ||
                     currentUrl.pathname === '/pro';

    if (!hasQuery) {
      // Append ?modal=premium to the URL via history.pushState so browser back closes the modal
      currentUrl.searchParams.set('modal', 'premium');
      const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
      window.history.pushState(window.history.state, '', newRelative);
    }

    const handlePopState = () => {
      const p = new URLSearchParams(window.location.search);
      const isStillOpen = p.get('modal') === 'premium' ||
                          p.get('modal') === 'pro' ||
                          p.get('premium') === 'true' ||
                          p.get('pro') === 'true' ||
                          window.location.pathname === '/premium' ||
                          window.location.pathname === '/pro';
      if (!isStillOpen) {
        onClose();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [onClose]);

  useEffect(() => {
    const originalStyle = window.getComputedStyle(document.body).overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalStyle;
    };
  }, []);

  const handleModalClose = () => {
    if (typeof window !== 'undefined') {
      const currentUrl = new URL(window.location.href);
      const isParamModal = currentUrl.searchParams.get('modal') === 'premium' ||
                           currentUrl.searchParams.get('modal') === 'pro' ||
                           currentUrl.searchParams.get('premium') === 'true' ||
                           currentUrl.searchParams.get('pro') === 'true';

      if (isParamModal && (window.location.pathname !== '/premium' && window.location.pathname !== '/pro')) {
        currentUrl.searchParams.delete('modal');
        currentUrl.searchParams.delete('premium');
        currentUrl.searchParams.delete('pro');
        const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
        window.history.replaceState(window.history.state, '', newRelative);
      }
    }
    onClose();
  };


  const executeSubscribe = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await apiClient.post('/payments/create-checkout', {
        plan: selectedPlan,
        billing_cycle: selectedPlan === 'premium' ? premiumBilling : 'monthly',
        ...(appliedDiscountCode ? { discount_code: appliedDiscountCode } : {})
      });
      if (res.data?.changed_plan) {
        await refreshProfile();
        handleModalClose();
      } else if (res.data?.checkout_url) {
        window.location.href = res.data.checkout_url;
      } else {
        throw new Error('No checkout URL received');
      }
    } catch (err: any) {
      console.error('Checkout error:', err);
      const msg = err.response?.data?.detail || (language === 'es' ? 'Error al iniciar la pasarela de pago.' : 'Error initiating checkout.');
      setErrorMsg(msg);
      setLoading(false);
    }
  };

  const handleSubscribe = async () => {
    if (user?.has_active_subscription && !showPlanChangeConfirm) {
      setShowPlanChangeConfirm(true);
      setPreviewCharge(null);
      setLoadingPreview(true);
      try {
        const res = await apiClient.post('/payments/preview-change-plan', {
          plan: selectedPlan,
          billing_cycle: selectedPlan === 'premium' ? premiumBilling : 'monthly'
        });
        setPreviewCharge(res.data);
      } catch (err) {
        console.error('Preview plan change error:', err);
      } finally {
        setLoadingPreview(false);
      }
      return;
    }
    await executeSubscribe();
  };

  const handleApplyDiscount = async () => {
    const code = discountInput.trim();
    if (!code) return;
    setApplyingDiscount(true);
    setErrorMsg('');
    try {
      const res = await apiClient.post('/payments/preview-change-plan', {
        plan: selectedPlan,
        billing_cycle: selectedPlan === 'premium' ? premiumBilling : 'monthly',
        discount_code: code
      });
      setPreviewCharge(res.data);
      setAppliedDiscountCode(code);
    } catch (err: any) {
      console.error('Discount preview error:', err);
      setAppliedDiscountCode('');
      const msg = err.response?.data?.detail || (language === 'es' ? 'El código de descuento no es válido o no aplica.' : 'Discount code is invalid or not applicable.');
      setErrorMsg(msg);
    } finally {
      setApplyingDiscount(false);
    }
  };

  const handleUpdatePaymentMethod = async () => {
    setUpdatingPaymentMethod(true);
    setErrorMsg('');
    try {
      const res = await apiClient.post('/payments/update-payment-method');
      if (res.data?.payment_link) {
        window.location.href = res.data.payment_link;
      } else {
        throw new Error('No payment link received');
      }
    } catch (err: any) {
      console.error('Update payment method error:', err);
      const msg = err.response?.data?.detail || (language === 'es' ? 'Error al abrir el portal de método de pago.' : 'Error opening payment method update.');
      setErrorMsg(msg);
      setUpdatingPaymentMethod(false);
    }
  };

  const isEs = language === 'es';
  const isLightMode = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light';
  const previewTheme = getProfileTheme(previewColorId, isLightMode);
  const premiumAccent = previewTheme.accent;
  const premiumAccentText = String((previewTheme.cssVariables as any)['--accent-text'] || '#0f172a');
  const premiumAccentBg = `color-mix(in srgb, ${premiumAccent} 12%, transparent)`;
  const premiumAccentBorder = `color-mix(in srgb, ${premiumAccent} 45%, transparent)`;


  const modalContent = (
    <div 
      className="pro-modal-overlay"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(0,0,0,0.85)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 99999,
        padding: '1rem'
      }} 
      onClick={handleModalClose}
    >
      <div 
        className="glass-card pro-modal-card" 
        style={{
          width: '100%',
          maxWidth: '540px',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          padding: '1.5rem 1.65rem',
          position: 'relative',
          borderRadius: '20px',
          boxShadow: '0 25px 50px rgba(0,0,0,0.65)',
          background: 'var(--bg-secondary)',
          border: `1px solid ${
            selectedPlan === 'streaming'
              ? 'color-mix(in srgb, var(--color-movie) 38%, var(--border-color))'
              : selectedPlan === 'reading'
                ? 'color-mix(in srgb, var(--color-manga) 38%, var(--border-color))'
                : premiumAccentBorder
          }`,
          transition: 'border-color 0.2s ease'
        }} 
        onClick={e => e.stopPropagation()}
      >
        <button 
          onClick={handleModalClose}
          style={{
            position: 'absolute',
            top: '1rem',
            right: '1rem',
            background: 'transparent',
            border: 'none',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            padding: '0.25rem'
          }}
          title={isEs ? 'Cerrar' : 'Close'}
        >
          <X size={21} />
        </button>

        {/* Compact Header */}
        <div style={{ textAlign: 'center', marginBottom: '0.9rem', flexShrink: 0 }}>
          <h2 style={{
            margin: 0,
            fontSize: '1.45rem',
            fontWeight: 800,
            color: 'var(--text-primary)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem'
          }}>
            <Crown size={22} color={premiumAccent} />
            <span>{isEs ? 'Elige tu plan en Pathd' : 'Choose your Pathd plan'}</span>
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', margin: '0.25rem 0 0 0' }}>
            {isEs
              ? 'Lleva tu estantería y tu perfil al siguiente nivel.'
              : 'Take your shelf and profile to the next level.'}
          </p>
        </div>

        {/* 3-Tab Plan Switcher */}
        {(() => {
          const hasSubTab = Boolean(user?.has_active_subscription && !user?.is_pro_cancelled);
          const currentTierTab = String(user?.plan_tier || (user?.is_pro ? 'premium' : 'free')).toLowerCase();
          const hasLowerPack = hasSubTab && (currentTierTab === 'streaming' || currentTierTab === 'reading');

          const planMeta = {
            streaming: {
              accent: 'var(--color-movie)',
              accentBg: 'color-mix(in srgb, var(--color-movie) 11%, transparent)',
              accentBorder: 'color-mix(in srgb, var(--color-movie) 45%, transparent)',
              title: isEs ? 'Pack de Streaming' : 'Streaming Pack',
              tagline: isEs ? 'Ideal si vives al día con tus películas, series y anime.' : 'Ideal if you stay up to date with movies, TV shows, and anime.',
              categories: [
                { key: 'movie', label: isEs ? 'Películas' : 'Movies' },
                { key: 'series', label: isEs ? 'Series' : 'TV Shows' },
                { key: 'anime', label: 'Anime' }
              ],
              benefits: isEs
                ? [
                    { icon: EyeOff, text: 'Evita spoilers desenfocando portadas de episodios pendientes' },
                    { icon: Heart, text: 'Hasta 10 favoritos en Películas, Series y Anime' },
                    { icon: ImageIcon, text: 'Portadas y fondos de perfil con tus obras de Streaming' },
                    { icon: RotateCcw, text: 'Historial completo de re-consumo en Streaming' },
                    { icon: BarChart3, text: 'Estadísticas avanzadas en Streaming (tiempo visto, top gustos, tendencias y rachas)' },
                    { icon: ArrowUpDown, text: 'Reordena tus categorías de Streaming a tu gusto' }
                  ]
                : [
                    { icon: EyeOff, text: 'Avoid spoilers by blurring unwatched episode covers' },
                    { icon: Heart, text: 'Up to 10 favorites in Movies, TV Shows & Anime' },
                    { icon: ImageIcon, text: 'Profile banners & backgrounds from your Streaming titles' },
                    { icon: RotateCcw, text: 'Full re-consumption history across Streaming' },
                    { icon: BarChart3, text: 'Advanced Streaming statistics (watch time, top genres, trends & streaks)' },
                    { icon: ArrowUpDown, text: 'Freely reorder your Streaming categories' }
                  ]
            },
            reading: {
              accent: 'var(--color-manga)',
              accentBg: 'color-mix(in srgb, var(--color-manga) 11%, transparent)',
              accentBorder: 'color-mix(in srgb, var(--color-manga) 45%, transparent)',
              title: isEs ? 'Pack de Lectura' : 'Reading Pack',
              tagline: isEs ? 'Para lectores que quieren su estantería al detalle.' : 'Built for readers who want their shelf dialed in.',
              categories: [
                { key: 'book', label: isEs ? 'Libros' : 'Books' },
                { key: 'comic', label: isEs ? 'Cómics' : 'Comics' },
                { key: 'manga', label: isEs ? 'Mangas' : 'Manga' }
              ],
              benefits: isEs
                ? [
                    { icon: Heart, text: 'Hasta 10 favoritos en Libros, Cómics y Mangas' },
                    { icon: ImageIcon, text: 'Portadas y fondos de perfil con tus obras de Lectura' },
                    { icon: RotateCcw, text: 'Historial completo de re-consumo en Lectura' },
                    { icon: BarChart3, text: 'Estadísticas avanzadas en Lectura (páginas, números, capítulos, top gustos y rachas)' },
                    { icon: ArrowUpDown, text: 'Reordena tus categorías de Lectura a tu gusto' }
                  ]
                : [
                    { icon: Heart, text: 'Up to 10 favorites in Books, Comics & Manga' },
                    { icon: ImageIcon, text: 'Profile banners & backgrounds from your Reading titles' },
                    { icon: RotateCcw, text: 'Full re-consumption history across Reading' },
                    { icon: BarChart3, text: 'Advanced Reading statistics (pages, issues, chapters, top genres & streaks)' },
                    { icon: ArrowUpDown, text: 'Freely reorder your Reading categories' }
                  ]
            },
            premium: {
              accent: premiumAccent,
              accentBg: premiumAccentBg,
              accentBorder: premiumAccentBorder,
              title: isEs ? 'Pack Premium' : 'Premium Pack',
              tagline: isEs ? 'Todo Pathd sin límites en las 7 categorías, incluyendo Juegos.' : 'All of Pathd unlocked across all 7 categories, including Games.',
              categories: [
                { key: 'movie', label: isEs ? 'Películas' : 'Movies' },
                { key: 'series', label: isEs ? 'Series' : 'TV Shows' },
                { key: 'anime', label: 'Anime' },
                { key: 'book', label: isEs ? 'Libros' : 'Books' },
                { key: 'comic', label: isEs ? 'Cómics' : 'Comics' },
                { key: 'manga', label: isEs ? 'Mangas' : 'Manga' },
                { key: 'game', label: isEs ? 'Juegos' : 'Games' }
              ],
              benefits: isEs
                ? [
                    { icon: Sparkles, text: 'Todas las mejoras en las 7 categorías (incluye Juegos, 10 favoritos y orden libre)' },
                    { icon: InfinityIcon, text: 'Múltiples extensiones activas a la vez en una misma guía' },
                    { icon: Lock, text: 'Guías y extensiones privadas o no listadas, más banner y color en tus guías' },
                    { icon: Palette, text: 'Personaliza el color de acento en toda la interfaz' },
                    { icon: ImageIcon, text: 'Portadas y fondos de perfil con cualquier obra del catálogo' },
                    { icon: EyeOff, text: 'Desenfoque anti-spoilers e historial completo de re-consumo' },
                    { icon: BarChart3, text: 'Estadísticas completas + Cross-Media (Juegos, comparativa anual y filtros por guía)' },
                    { icon: Crown, text: 'Insignia Premium destacada en tu perfil y comentarios' }
                  ]
                : [
                    { icon: Sparkles, text: 'All upgrades across all 7 categories (includes Games, 10 favorites & custom order)' },
                    { icon: InfinityIcon, text: 'Multiple active extensions per guide simultaneously' },
                    { icon: Lock, text: 'Private & unlisted guides and extensions, plus custom guide banners & colors' },
                    { icon: Palette, text: 'Custom accent theme color across the entire app' },
                    { icon: ImageIcon, text: 'Profile banners & backgrounds from any title in the catalog' },
                    { icon: EyeOff, text: 'Anti-spoiler episode blur & full re-consumption history' },
                    { icon: BarChart3, text: 'Full + Cross-Media statistics (Games, year-over-year comparison & guide filters)' },
                    { icon: Crown, text: 'Premium badge featured on your profile and comments' }
                  ]
            }
          }[selectedPlan];

          const selectTab = (plan: 'streaming' | 'reading' | 'premium') => {
            setSelectedPlan(plan);
            setShowPlanChangeConfirm(false);
            setPreviewCharge(null);
            setErrorMsg('');
          };

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', overflowY: 'auto', paddingTop: '0.65rem', paddingRight: '0.15rem', marginBottom: '0.9rem' }}>
              {/* 3 Segmented Tabs */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '0.45rem',
                padding: '0.3rem',
                borderRadius: '12px',
                background: 'var(--bg-tertiary)',
                border: '1px solid var(--border-color)'
              }}>
                {([
                  { key: 'streaming' as const, label: 'Streaming', sub: '$1.99', color: 'var(--color-movie)' },
                  { key: 'reading' as const, label: isEs ? 'Lectura' : 'Reading', sub: '$1.99', color: 'var(--color-manga)' },
                  { key: 'premium' as const, label: 'Premium', sub: premiumBilling === 'annual' ? '$2.50' : '$3.99', color: premiumAccent, star: true }
                ]).map((tab) => {
                  const active = selectedPlan === tab.key;
                  const isCurrentTab = hasSubTab && currentTierTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => selectTab(tab.key)}
                      style={{
                        position: 'relative',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.12rem',
                        padding: '0.5rem 0.35rem',
                        borderRadius: '9px',
                        border: active ? `1.5px solid ${tab.color}` : '1.5px solid transparent',
                        background: active
                          ? `color-mix(in srgb, ${tab.color} 14%, transparent)`
                          : 'transparent',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {tab.key === 'premium' && !isCurrentTab && (
                        <span style={{
                          position: 'absolute',
                          top: '-8px',
                          right: '6px',
                          fontSize: '0.6rem',
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          letterSpacing: '0.03em',
                          padding: '0.08rem 0.4rem',
                          borderRadius: '999px',
                          background: premiumAccent,
                          color: premiumAccentText
                        }}>
                          {isEs ? 'Popular' : 'Popular'}
                        </span>
                      )}
                      {isCurrentTab && (
                        <span style={{
                          position: 'absolute',
                          top: '-8px',
                          right: '6px',
                          fontSize: '0.6rem',
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          padding: '0.08rem 0.4rem',
                          borderRadius: '999px',
                          background: '#10b981',
                          color: '#0f172a'
                        }}>
                          {isEs ? 'Actual' : 'Current'}
                        </span>
                      )}
                      <span style={{
                        fontSize: '0.84rem',
                        fontWeight: 700,
                        color: active ? tab.color : 'var(--text-primary)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem'
                      }}>
                        {tab.star && <Star size={12} fill={active ? premiumAccent : 'currentColor'} color={active ? premiumAccent : 'currentColor'} />}
                        {tab.label}
                      </span>
                      <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                        {tab.sub}/{isEs ? 'mes' : 'mo'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Focused Plan Card */}
              <div style={{
                padding: '1.1rem 1.15rem',
                borderRadius: '14px',
                border: `1.5px solid ${planMeta.accentBorder}`,
                background: `linear-gradient(160deg, ${planMeta.accentBg} 0%, var(--bg-tertiary) 62%)`,
                display: 'flex',
                flexDirection: 'column',
                gap: '0.85rem'
              }}>
                {/* Title + Price + Billing Toggle */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 200px' }}>
                    <div style={{ fontWeight: 800, fontSize: '1.12rem', color: planMeta.accent, display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {selectedPlan === 'premium' && <Star size={16} fill={premiumAccent} color={premiumAccent} />}
                      <span>{planMeta.title}</span>
                      {selectedPlan === 'premium' && !user?.is_pro && (
                        <span style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '0.14rem 0.5rem',
                          borderRadius: '999px',
                          background: 'rgba(16, 185, 129, 0.16)',
                          border: '1px solid rgba(16, 185, 129, 0.4)',
                          color: '#34d399'
                        }}>
                          {isEs ? '7 días gratis' : '7-day free trial'}
                        </span>
                      )}
                    </div>
                    <p style={{ margin: '0.22rem 0 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                      {planMeta.tagline}
                    </p>
                  </div>

                  <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.2rem' }}>
                    {selectedPlan === 'premium' ? (
                      <>
                        <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.2rem' }}>
                          <span style={{ fontWeight: 800, fontSize: '1.35rem', color: 'var(--text-primary)', lineHeight: 1 }}>
                            {premiumBilling === 'annual' ? '$2.50' : '$3.99'}
                          </span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                            /{isEs ? 'mes' : 'mo'}
                          </span>
                        </div>
                        {premiumBilling === 'annual' && (
                          <span style={{ fontSize: '0.7rem', color: premiumAccent, fontWeight: 700 }}>
                            {isEs ? '$29.99/año · Ahorras 37%' : '$29.99/yr · Save 37%'}
                          </span>
                        )}
                      </>
                    ) : (
                      <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.2rem' }}>
                        <span style={{ fontWeight: 800, fontSize: '1.35rem', color: 'var(--text-primary)', lineHeight: 1 }}>
                          $1.99
                        </span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                          /{isEs ? 'mes' : 'mo'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Full-width Monthly / Annual Segmented Switch for Premium */}
                {selectedPlan === 'premium' && (
                  <div
                    className="pro-billing-toggle"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      width: '100%',
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      borderRadius: '11px',
                      padding: '0.22rem',
                      gap: '0.25rem'
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => { setPremiumBilling('monthly'); setShowPlanChangeConfirm(false); }}
                      style={{
                        padding: '0.42rem 0.6rem',
                        borderRadius: '8px',
                        border: 'none',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        background: premiumBilling === 'monthly' ? premiumAccent : 'transparent',
                        color: premiumBilling === 'monthly' ? premiumAccentText : 'var(--text-secondary)',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {isEs ? 'Mensual · $3.99' : 'Monthly · $3.99'}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setPremiumBilling('annual'); setShowPlanChangeConfirm(false); }}
                      style={{
                        padding: '0.42rem 0.6rem',
                        borderRadius: '8px',
                        border: 'none',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        background: premiumBilling === 'annual' ? premiumAccent : 'transparent',
                        color: premiumBilling === 'annual' ? premiumAccentText : 'var(--text-secondary)',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {isEs ? 'Anual · -37%' : 'Annual · -37%'}
                    </button>
                  </div>
                )}

                {/* Contextual Upgrade Hint if user already has Streaming or Reading and views Premium */}
                {hasLowerPack && selectedPlan === 'premium' && (
                  <div style={{
                    padding: '0.5rem 0.7rem',
                    borderRadius: '9px',
                    background: 'rgba(245, 158, 11, 0.12)',
                    border: '1px solid rgba(245, 158, 11, 0.3)',
                    fontSize: '0.76rem',
                    color: 'var(--text-primary)',
                    lineHeight: 1.4
                  }}>
                    {isEs
                      ? 'Incluye todo tu plan actual y suma Juegos, guías y extensiones privadas, color de interfaz e insignia Premium.'
                      : 'Includes everything in your current pack plus Games, private guides & extensions, custom UI color, and the Premium badge.'}
                  </div>
                )}

                {/* Visual Category Chips + Mini Premium Preview */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.35rem' }}>
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      color: 'var(--text-muted)',
                      marginRight: '0.15rem'
                    }}
                  >
                    {isEs ? 'Mejoras en:' : 'Upgrades for:'}
                  </span>
                  {planMeta.categories.map((c) => (
                    <span
                      key={c.key}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        padding: '0.22rem 0.55rem',
                        borderRadius: '999px',
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        color: 'var(--text-primary)'
                      }}
                    >
                      {getCategoryIcon(c.key, { size: 12 })}
                      <span>{c.label}</span>
                    </span>
                  ))}
                </div>

                {selectedPlan === 'premium' && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                    padding: '0.45rem 0.7rem',
                    borderRadius: '10px',
                    background: 'rgba(0, 0, 0, 0.22)',
                    border: '1px solid var(--border-color)'
                  }}>
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      fontSize: '0.7rem',
                      fontWeight: 800,
                      letterSpacing: '0.04em',
                      padding: '0.18rem 0.5rem',
                      borderRadius: '6px',
                      background: premiumAccentBg,
                      border: `1px solid ${premiumAccentBorder}`,
                      color: premiumAccent
                    }}>
                      <Star size={11} fill={premiumAccent} color={premiumAccent} /> PREMIUM
                    </span>
                    <button
                      ref={colorTriggerRef}
                      type="button"
                      onClick={() => (showColorPicker ? closeColorPicker() : openColorPicker())}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        padding: '0.26rem 0.65rem',
                        borderRadius: '999px',
                        border: `1px solid ${premiumAccentBorder}`,
                        background: premiumAccentBg,
                        color: 'var(--text-primary)',
                        fontSize: '0.73rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <span
                        style={{
                          width: '10px',
                          height: '10px',
                          borderRadius: '50%',
                          background: premiumAccent,
                          display: 'inline-block',
                          flexShrink: 0
                        }}
                      />
                      <Palette size={13} color={premiumAccent} />
                      <span>{isEs ? 'Probar colores (19)' : 'Try colors (19)'}</span>
                    </button>
                  </div>
                )}

                {/* Value-oriented Benefits List */}
                <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.48rem' }}>
                  {planMeta.benefits.map((b, i) => {
                    const IconComp = b.icon;
                    return (
                      <li key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', fontSize: '0.82rem', color: 'var(--text-primary)', lineHeight: 1.38 }}>
                        <span style={{
                          width: '22px',
                          height: '22px',
                          borderRadius: '7px',
                          background: planMeta.accentBg,
                          color: planMeta.accent,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          marginTop: '0.02rem'
                        }}>
                          <IconComp size={13} />
                        </span>
                        <span style={{ paddingTop: '0.1rem' }}>{b.text}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          );
        })()}

        {/* Sticky Bottom Action */}
        <div style={{ flexShrink: 0 }}>
          {(!user?.is_admin && !user?.is_vip) ? (() => {
            const hasSub = Boolean(user?.has_active_subscription && !user?.is_pro_cancelled);
            const currentTier = String(user?.plan_tier || (user?.is_pro ? 'premium' : 'free')).toLowerCase();
            const currentCycle = String(user?.billing_cycle || 'monthly').toLowerCase();
            const isSameCurrentPlan = hasSub && currentTier === selectedPlan && (selectedPlan !== 'premium' || currentCycle === premiumBilling);

            return (
            <div>
              {user?.is_pro && !hasSub && user?.pro_expires_at && (
                <div style={{
                  background: 'rgba(245, 158, 11, 0.1)',
                  border: '1px solid rgba(245, 158, 11, 0.3)',
                  borderRadius: '10px',
                  padding: '0.65rem 0.85rem',
                  marginBottom: '0.75rem',
                  fontSize: '0.8rem',
                  color: 'var(--text-secondary)',
                  textAlign: 'center'
                }}>
                  <strong style={{ color: '#f59e0b', display: 'block', marginBottom: '0.15rem' }}>
                    {user?.is_pro_cancelled
                      ? (isEs ? 'Tu suscripción está cancelada' : 'Your subscription is cancelled')
                      : (isEs ? 'Tienes acceso de regalo activo' : 'You have gifted access active')}
                  </strong>
                  {user?.is_pro_cancelled
                    ? (isEs
                        ? `La renovación automática está desactivada. Tu acceso sigue activo hasta el ${new Date(user.pro_expires_at).toLocaleDateString()}.`
                        : `Auto-renewal is turned off. Your access remains active until ${new Date(user.pro_expires_at).toLocaleDateString()}.`)
                    : (isEs
                        ? `Tu regalo vence el ${new Date(user.pro_expires_at).toLocaleDateString()}. Si te suscribes hoy, no se te cobrará nada hasta esa fecha.`
                        : `Your gift expires on ${new Date(user.pro_expires_at).toLocaleDateString()}. If you subscribe now, you will not be charged until then.`)}
                </div>
              )}

              <button 
                className="btn-primary" 
                style={{
                  width: '100%',
                  padding: '0.85rem',
                  fontSize: '1rem',
                  fontWeight: 700,
                  background: selectedPlan === 'streaming'
                    ? 'var(--color-movie)'
                    : selectedPlan === 'reading'
                      ? 'var(--color-manga)'
                      : premiumAccent,
                  border: 'none',
                  color: selectedPlan === 'streaming'
                    ? 'var(--color-text-movie, #0f172a)'
                    : selectedPlan === 'reading'
                      ? 'var(--color-text-manga, #0f172a)'
                      : premiumAccentText,
                  borderRadius: '10px',
                  boxShadow: selectedPlan === 'streaming'
                    ? '0 4px 15px color-mix(in srgb, var(--color-movie) 35%, transparent)'
                    : selectedPlan === 'reading'
                      ? '0 4px 15px color-mix(in srgb, var(--color-manga) 35%, transparent)'
                      : `0 4px 15px color-mix(in srgb, ${premiumAccent} 40%, transparent)`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  cursor: (loading || isSameCurrentPlan) ? 'not-allowed' : 'pointer',
                  opacity: isSameCurrentPlan ? 0.65 : 1,
                  transition: 'background 0.15s ease, box-shadow 0.15s ease'
                }}
                onClick={handleSubscribe}
                disabled={loading || isSameCurrentPlan}
              >
                <Crown size={18} />
                {loading
                  ? (isEs ? 'Procesando...' : 'Processing...')
                  : isSameCurrentPlan
                    ? (isEs ? 'Este es tu plan actual' : 'This is your current plan')
                    : hasSub
                      ? (selectedPlan === 'streaming'
                          ? (isEs ? 'Cambiar a Pack de Streaming ($1.99/mes)' : 'Switch to Streaming Pack ($1.99/mo)')
                          : selectedPlan === 'reading'
                            ? (isEs ? 'Cambiar a Pack de Lectura ($1.99/mes)' : 'Switch to Reading Pack ($1.99/mo)')
                            : (premiumBilling === 'annual'
                                ? (isEs ? 'Cambiar a Premium Anual ($29.99/año)' : 'Switch to Annual Premium ($29.99/yr)')
                                : (isEs ? 'Cambiar a Premium ($3.99/mes)' : 'Switch to Premium ($3.99/mo)')))
                      : selectedPlan === 'streaming'
                        ? (isEs ? 'Suscribirse a Pack de Streaming ($1.99/mes)' : 'Subscribe to Streaming Pack ($1.99/mo)')
                        : selectedPlan === 'reading'
                          ? (isEs ? 'Suscribirse a Pack de Lectura ($1.99/mes)' : 'Subscribe to Reading Pack ($1.99/mo)')
                          : user?.is_pro
                            ? (premiumBilling === 'annual'
                                ? (isEs ? 'Mantener Premium Anual ($29.99/año)' : 'Keep Annual Premium ($29.99/yr)')
                                : (isEs ? 'Mantener Premium ($3.99/mes)' : 'Keep Premium ($3.99/mo)'))
                            : (isEs ? 'Comenzar prueba gratis de 7 días' : 'Start 7-day free trial')}
              </button>

              {!user?.is_pro && (
                <p style={{
                  fontSize: '0.78rem',
                  color: 'var(--text-muted)',
                  textAlign: 'center',
                  margin: '0.55rem 0 0 0'
                }}>
                  {selectedPlan === 'premium'
                    ? (premiumBilling === 'annual'
                        ? (isEs
                            ? 'Luego $29.99/año. Pueden aplicarse impuestos locales según tu país. Cancela cuando quieras.'
                            : 'Then $29.99/yr. Local taxes may apply depending on your country. Cancel anytime.')
                        : (isEs
                            ? 'Luego $3.99/mes. Pueden aplicarse impuestos locales según tu país. Cancela cuando quieras.'
                            : 'Then $3.99/mo. Local taxes may apply depending on your country. Cancel anytime.'))
                    : (isEs
                        ? 'Pueden aplicarse impuestos locales según tu país. Cancela cuando quieras.'
                        : 'Local taxes may apply depending on your country. Cancel anytime.')}
                </p>
              )}

              {showPlanChangeConfirm && (
                <div
                  style={{
                    marginTop: '0.85rem',
                    padding: '1rem',
                    borderRadius: '12px',
                    background: 'rgba(245, 158, 11, 0.08)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.75rem',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#f59e0b' }}>
                    {isEs ? 'Confirmar cambio de plan' : 'Confirm Plan Change'}
                  </div>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {previewCharge?.is_downgrade
                      ? (isEs
                          ? 'El cambio a un plan inferior se programará para el final de tu ciclo de facturación actual. Mantendrás tus beneficios actuales hasta entonces y no se te cobrará nada ahora.'
                          : 'Downgrading will be scheduled for the end of your current billing period. You will keep your current benefits until then with no immediate charge.')
                      : (isEs
                          ? 'Ya tienes una suscripción activa. Al confirmar este cambio, se cobrará el monto prorrateado en tu método de pago guardado.'
                          : 'You already have an active subscription. Confirming this change will charge the prorated amount to your saved payment method.')}
                  </p>
                  <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {loadingPreview
                      ? (isEs ? 'Calculando monto exacto...' : 'Calculating exact amount...')
                      : previewCharge?.is_downgrade
                        ? (isEs ? 'Cobro inmediato: $0.00 (se aplicará al renovar)' : 'Immediate charge: $0.00 (applies at renewal)')
                        : previewCharge && previewCharge.total_amount !== null && previewCharge.total_amount !== undefined
                          ? (() => {
                              const formatted = `${(previewCharge.total_amount / 100).toFixed(2)} ${previewCharge.currency || 'USD'}`;
                              return isEs
                                ? `Monto a cobrar ahora: $${formatted}`
                                : `Amount to be charged now: $${formatted}`;
                            })()
                          : (isEs ? 'No se pudo calcular el monto exacto.' : 'Could not calculate exact amount.')}
                  </div>
                  {!showDiscountInput ? (
                    <button
                      type="button"
                      onClick={() => setShowDiscountInput(true)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        color: '#f59e0b',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        textDecoration: 'underline',
                        cursor: 'pointer',
                        alignSelf: 'flex-start',
                      }}
                    >
                      {isEs ? 'Tengo un código de descuento' : 'I have a discount code'}
                    </button>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <div style={{ display: 'flex', gap: '0.4rem' }}>
                        <input
                          type="text"
                          value={discountInput}
                          onChange={(e) => setDiscountInput(e.target.value)}
                          placeholder={isEs ? 'Código de descuento' : 'Discount code'}
                          style={{
                            flex: 1,
                            padding: '0.45rem 0.65rem',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-secondary)',
                            color: 'var(--text-primary)',
                            fontSize: '0.8rem',
                          }}
                        />
                        <button
                          type="button"
                          onClick={handleApplyDiscount}
                          disabled={applyingDiscount || !discountInput.trim()}
                          style={{
                            padding: '0.45rem 0.75rem',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-secondary)',
                            color: 'var(--text-primary)',
                            fontWeight: 600,
                            fontSize: '0.8rem',
                            cursor: applyingDiscount || !discountInput.trim() ? 'not-allowed' : 'pointer',
                          }}
                        >
                          {applyingDiscount ? '...' : (isEs ? 'Aplicar' : 'Apply')}
                        </button>
                      </div>
                      {appliedDiscountCode && (
                        <span style={{ fontSize: '0.76rem', color: '#10b981', fontWeight: 600 }}>
                          {isEs ? `Descuento "${appliedDiscountCode}" aplicado` : `Discount "${appliedDiscountCode}" applied`}
                        </span>
                      )}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <button
                      type="button"
                      onClick={executeSubscribe}
                      disabled={loading || updatingPaymentMethod}
                      style={{
                        flex: 1,
                        minWidth: '140px',
                        padding: '0.6rem 0.9rem',
                        borderRadius: '8px',
                        border: 'none',
                        background: 'var(--accent-primary)',
                        color: '#000',
                        fontWeight: 700,
                        fontSize: '0.82rem',
                        cursor: loading ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {loading
                        ? (isEs ? 'Procesando...' : 'Processing...')
                        : (isEs ? 'Confirmar y pagar' : 'Confirm & Pay')}
                    </button>
                    <button
                      type="button"
                      onClick={handleUpdatePaymentMethod}
                      disabled={loading || updatingPaymentMethod}
                      style={{
                        flex: 1,
                        minWidth: '150px',
                        padding: '0.6rem 0.9rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-secondary)',
                        color: 'var(--text-primary)',
                        fontWeight: 600,
                        fontSize: '0.82rem',
                        cursor: updatingPaymentMethod ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {updatingPaymentMethod
                        ? (isEs ? 'Abriendo...' : 'Opening...')
                        : (isEs ? 'Cambiar método de pago' : 'Change Payment Method')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPlanChangeConfirm(false)}
                      disabled={loading || updatingPaymentMethod}
                      style={{
                        padding: '0.6rem 0.9rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: 'transparent',
                        color: 'var(--text-muted)',
                        fontWeight: 600,
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                      }}
                    >
                      {isEs ? 'Cancelar' : 'Cancel'}
                    </button>
                  </div>
                </div>
              )}
            </div>
            );
          })() : (
            <div style={{ textAlign: 'center', padding: '0.5rem 0' }}>
              <p style={{ color: '#10b981', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', margin: 0 }}>
                <Check size={18} /> {isEs ? '¡Ya eres usuario Premium!' : 'You are a Premium user!'}
              </p>
            </div>
          )}
        </div>

      </div>

      {showColorPicker && (() => {
        const isMobileViewport = typeof window !== 'undefined' && window.innerWidth <= 768;
        const swatchesGrid = (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: isMobileViewport ? '0.65rem' : '0.45rem', justifyItems: 'center' }}>
            {PROFILE_THEME_COLORS.map((c) => {
              const swatch = isLightMode ? c.light.accent : c.dark.accent;
              const isSelected = previewColorId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  title={isEs ? c.name.es : c.name.en}
                  onClick={() => {
                    setPreviewColorId(c.id);
                    closeColorPicker();
                  }}
                  style={{
                    width: isMobileViewport ? '38px' : '32px',
                    height: isMobileViewport ? '38px' : '32px',
                    borderRadius: '50%',
                    background: swatch,
                    border: isSelected ? '2.5px solid var(--text-primary)' : '1px solid rgba(255,255,255,0.2)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 0,
                    boxShadow: isSelected ? `0 0 10px ${swatch}` : 'none',
                    transition: 'transform 0.15s ease'
                  }}
                >
                  {isSelected && (
                    <Check
                      size={isMobileViewport ? 16 : 14}
                      color={String((getProfileTheme(c.id, isLightMode).cssVariables as any)['--accent-text'] || (isLightMode ? '#fff' : '#0f172a'))}
                      strokeWidth={3}
                    />
                  )}
                </button>
              );
            })}
          </div>
        );

        if (isMobileViewport) {
          return (
            <div
              className="pro-color-picker-overlay"
              onClick={(e) => {
                e.stopPropagation();
                closeColorPicker();
              }}
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 100000,
                background: 'rgba(0, 0, 0, 0.6)',
                backdropFilter: 'blur(4px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '1rem',
              }}
            >
              <div
                ref={colorPopoverRef}
                onClick={(e) => e.stopPropagation()}
                style={{
                  width: '100%',
                  maxWidth: '340px',
                  padding: '1.1rem',
                  borderRadius: '16px',
                  background: isLightMode ? '#ffffff' : '#121826',
                  border: '1px solid var(--border-color)',
                  boxShadow: '0 16px 40px rgba(0, 0, 0, 0.45)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.9rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <span style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Palette size={16} color={premiumAccent} />
                    {isEs ? 'Color de interfaz' : 'Interface color'}
                  </span>
                  <button
                    type="button"
                    onClick={closeColorPicker}
                    aria-label={isEs ? 'Cerrar' : 'Close'}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      padding: '0.25rem',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>
                {swatchesGrid}
              </div>
            </div>
          );
        }

        return (
          <div
            ref={colorPopoverRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: `${colorPopoverPos.top}px`,
              left: `${colorPopoverPos.left}px`,
              zIndex: 100000,
              width: '272px',
              padding: '0.85rem',
              borderRadius: '12px',
              background: isLightMode ? 'rgba(255, 255, 255, 0.98)' : 'rgba(15, 23, 42, 0.98)',
              border: '1px solid var(--border-color)',
              boxShadow: '0 14px 36px rgba(0, 0, 0, 0.45)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.65rem'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <Palette size={14} color={premiumAccent} />
                {isEs ? 'Color de interfaz' : 'Interface color'}
              </span>
              <button
                type="button"
                onClick={closeColorPicker}
                aria-label={isEs ? 'Cerrar' : 'Close'}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  padding: '0.15rem',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <X size={15} />
              </button>
            </div>
            {swatchesGrid}
          </div>
        );
      })()}

      {errorMsg && (
        <div
          role="alert"
          style={{
            position: 'fixed',
            top: '20px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 100001,
            maxWidth: 'min(92vw, 460px)',
            background: 'rgba(127, 29, 29, 0.96)',
            color: '#fecaca',
            border: '1px solid rgba(239, 68, 68, 0.55)',
            borderRadius: '12px',
            padding: '0.8rem 1rem',
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.45)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            fontSize: '0.85rem',
            lineHeight: 1.4,
          }}
        >
          <span style={{ flex: 1 }}>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#fecaca',
              cursor: 'pointer',
              padding: '0.15rem',
              display: 'flex',
              alignItems: 'center',
            }}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );

  return ReactDOM.createPortal(modalContent, document.body);
};
export default ProModal;
