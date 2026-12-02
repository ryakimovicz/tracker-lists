import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from '../context/LanguageContext';
import {
  Star,
  Compass,
  Layers,
  Users,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  X,
  Check,
  Palette,
  Lock,
  Crown,
  Image as ImageIcon,
  RotateCcw,
  EyeOff,
  Heart,
  ArrowUpDown,
  Infinity as InfinityIcon,
  Sparkles,
  Shield
} from 'lucide-react';
import { getCategoryIcon } from '../utils/categoryOrder';
import { PROFILE_THEME_COLORS, getProfileTheme } from '../utils/profileThemes';
import { GuideIcon } from '../components/CreateGuideIcon';
import { AdBanner } from '../components/AdBanner';

export const Landing: React.FC = () => {
  const { t, language } = useTranslation();
  const isEs = language === 'es';

  // FAQ Accordion State
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [guideShotTab, setGuideShotTab] = useState<'content' | 'header'>('content');
  const [selectedLandingPlan, setSelectedLandingPlan] = useState<'free' | 'streaming' | 'reading' | 'premium'>('premium');
  const [landingPremiumBilling, setLandingPremiumBilling] = useState<'monthly' | 'annual'>('annual');
  const [previewColorId, setPreviewColorId] = useState<string>('amber');
  const [showColorPicker, setShowColorPicker] = useState<boolean>(false);
  const [colorPopoverPos, setColorPopoverPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const colorTriggerRef = useRef<HTMLButtonElement | null>(null);
  const colorPopoverRef = useRef<HTMLDivElement | null>(null);
  const pushedColorHistoryRef = useRef<boolean>(false);
  const [zoomedShot, setZoomedShot] = useState<{ src: string; alt: string } | null>(null);
  const pushedZoomHistoryRef = useRef<boolean>(false);

  const isLightMode = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light';
  const previewTheme = getProfileTheme(previewColorId, isLightMode);
  const premiumAccent = previewTheme.accent;
  const premiumAccentText = String((previewTheme.cssVariables as any)['--accent-text'] || '#0f172a');
  const premiumAccentBg = `color-mix(in srgb, ${premiumAccent} 12%, transparent)`;
  const premiumAccentBorder = `color-mix(in srgb, ${premiumAccent} 45%, transparent)`;

  const openColorPicker = () => {
    setShowColorPicker(true);
    if (typeof window !== 'undefined' && !pushedColorHistoryRef.current) {
      const nextState = { ...(window.history.state || {}), landingColorPreview: true };
      window.history.pushState(nextState, '', window.location.href);
      pushedColorHistoryRef.current = true;
    }
  };

  const closeColorPicker = () => {
    setShowColorPicker(false);
    if (typeof window !== 'undefined' && pushedColorHistoryRef.current) {
      pushedColorHistoryRef.current = false;
      if (window.history.state?.landingColorPreview) {
        window.history.back();
      }
    }
  };

  const openZoomedShot = (shot: { src: string; alt: string }) => {
    setZoomedShot(shot);
    if (typeof window !== 'undefined' && !pushedZoomHistoryRef.current) {
      const nextState = { ...(window.history.state || {}), landingZoomedShot: true };
      window.history.pushState(nextState, '', window.location.href);
      pushedZoomHistoryRef.current = true;
    }
  };

  const closeZoomedShot = () => {
    setZoomedShot(null);
    if (typeof window !== 'undefined' && pushedZoomHistoryRef.current) {
      pushedZoomHistoryRef.current = false;
      if (window.history.state?.landingZoomedShot) {
        window.history.back();
      }
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      if (!window.history.state?.landingZoomedShot) {
        pushedZoomHistoryRef.current = false;
        setZoomedShot(null);
      }
      if (!window.history.state?.landingColorPreview) {
        pushedColorHistoryRef.current = false;
        setShowColorPicker(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pushedColorHistoryRef.current) {
          closeColorPicker();
        } else if (pushedZoomHistoryRef.current) {
          closeZoomedShot();
        }
      }
    };
    window.addEventListener('popstate', handlePopState);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!showColorPicker) return;
    const updatePos = () => {
      if (!colorTriggerRef.current) return;
      const rect = colorTriggerRef.current.getBoundingClientRect();
      const popoverWidth = 272;
      const popoverHeight = 205;
      const margin = 12;
      const maxLeft = Math.max(margin, window.innerWidth - popoverWidth - margin);
      const left = Math.min(Math.max(margin, rect.right - popoverWidth), maxLeft);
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
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [showColorPicker]);

  const toggleFaq = (idx: number) => {
    setOpenFaq(prev => (prev === idx ? null : idx));
  };

  const categories = [
    { key: 'movie', label: isEs ? 'Películas' : 'Movies' },
    { key: 'series', label: isEs ? 'Series' : 'TV Shows' },
    { key: 'anime', label: 'Anime' },
    { key: 'book', label: isEs ? 'Libros' : 'Books' },
    { key: 'comic', label: isEs ? 'Cómics' : 'Comics' },
    { key: 'manga', label: isEs ? 'Mangas' : 'Manga' },
    { key: 'game', label: isEs ? 'Juegos' : 'Games' }
  ];

  const faqs = [
    {
      q: isEs ? '¿Pathd es completamente gratis?' : 'Is Pathd completely free?',
      a: isEs
        ? 'Sí. Puedes registrarte y llevar el seguimiento ilimitado de todas tus películas, series, anime, libros, cómics, mangas y juegos completamente gratis, para siempre.'
        : 'Yes. You can sign up and track unlimited movies, TV shows, anime, books, comics, manga, and games completely free, forever.'
    },
    {
      q: isEs ? '¿Qué son las Guías de Pathd?' : 'What are Pathd Guides?',
      a: isEs
        ? 'Son listas de la comunidad que cualquiera puede crear y compartir, organizadas en secciones y bloques donde puedes mezclar cualquier tipo de obra (películas, series, anime, libros, cómics, mangas y juegos) en orden cronológico o temático, y marcar tu progreso paso a paso sin perder el hilo de ninguna saga o universo.'
        : 'They are community-created lists that anyone can build and share, organized into sections and blocks where you can mix any kind of work (movies, TV shows, anime, books, comics, manga, and games) in chronological or thematic order, and track your progress step by step without losing track of any saga or universe.'
    },
    {
      q: isEs ? '¿Para qué sirven los packs de Streaming y Lectura si todas las categorías son gratis?' : 'What are the Streaming and Reading packs for if all categories are free?',
      a: isEs
        ? 'El seguimiento de obras en las 7 categorías es gratis para todos. Los packs son opcionales y desbloquean funciones extra, como más obras favoritas, historial detallado de re-consumo, desenfoque anti-spoilers y personalización de perfil con portadas y fondos, enfocados en las categorías que más usas.'
        : 'Tracking works across all 7 categories is free for everyone. Packs are optional upgrades that unlock extra perks, such as more favorite works, detailed re-consumption history, anti-spoiler blur, and profile customization with banners and backgrounds, focused on the categories you use most.'
    },
    {
      q: isEs ? '¿Puedo cancelar un pack cuando quiera y conservar mis datos?' : 'Can I cancel a pack anytime and keep my data?',
      a: isEs
        ? 'Sí. Puedes cancelar tu suscripción en cualquier momento desde Ajustes sin complicaciones. Tu estantería, progreso, reseñas y guías nunca se pierden.'
        : 'Yes. You can cancel your subscription anytime from Settings with no hassle. Your shelf, progress, reviews, and guides are never lost.'
    },
    {
      q: isEs ? '¿Puedo mantener mi perfil y estantería en privado?' : 'Can I keep my profile and shelf private?',
      a: isEs
        ? 'Por supuesto. Desde Ajustes puedes configurar tu cuenta como Privada en cualquier momento. De este modo, únicamente los seguidores que apruebes previamente podrán ver tu estantería y progreso.'
        : 'Absolutely. From Settings you can toggle your account to Private at any time. Only followers you personally approve will be able to see your shelf and progress.'
    },
    {
      q: isEs ? '¿De dónde proviene el catálogo de obras y su información?' : 'Where do the catalog of works and their information come from?',
      a: isEs
        ? 'Pathd se conecta dinámicamente con las mejores bases de datos comunitarias y profesionales del mundo: Trakt y Fanart.tv para películas, TVMaze para series y anime, Open Library e Inventaire para libros, Metron para cómics, AniList para manga, e IGDB/Twitch para videojuegos, complementadas con datos y tendencias de Wikipedia y Wikidata.'
        : 'Pathd connects dynamically to industry-leading open and community databases: Trakt and Fanart.tv for movies, TVMaze for TV shows and anime, Open Library and Inventaire for books, Metron for comics, AniList for manga, and IGDB/Twitch for games, enriched with data and trends from Wikipedia and Wikidata.'
    }
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4.5rem', padding: '2rem 0', maxWidth: '1120px', margin: '0 auto', width: '100%' }}>
      {/* 1. Hero Section */}
      <section style={{ textAlign: 'center', maxWidth: '920px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.5rem', alignItems: 'center' }}>
        <img
          src="/logo-transparent.svg"
          alt="Pathd"
          style={{ width: '68px', height: '68px', filter: 'drop-shadow(0 6px 20px rgba(245, 158, 11, 0.35))', marginBottom: '0.25rem' }}
        />
        <h1 className="gradient-text" style={{ fontSize: 'clamp(2.4rem, 5vw, 3.6rem)', fontWeight: 800, lineHeight: 1.15, margin: 0 }}>
          {t('heroTitleLine1')}
          <br />
          {t('heroTitleLine2')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: 'clamp(1.05rem, 2vw, 1.25rem)', lineHeight: 1.55, maxWidth: '780px', margin: '0 auto' }}>
          {t('heroSubtitle')}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'center', marginTop: '0.5rem' }}>
          <Link to="/register" className="btn-primary" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.8rem 1.6rem', fontSize: '1rem' }}>
            {t('btnStartCollection')} <ArrowRight size={18} />
          </Link>
          <Link to="/recommended" className="btn-secondary" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.8rem 1.4rem', fontSize: '1rem' }}>
            <Compass size={18} /> {t('btnExploreGuides')}
          </Link>
        </div>
        <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
          {isEs ? 'Seguimiento gratis para siempre · Registro en 30 segundos' : 'Free tracking forever · 30-second signup'}
        </span>
      </section>

      {/* 2. Category Chips Ribbon */}
      <section style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0.5rem', maxWidth: '1000px', margin: '0 auto', width: '100%' }}>
        {categories.map(cat => (
          <div
            key={cat.key}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.42rem',
              padding: '0.42rem 0.82rem',
              borderRadius: '999px',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-primary)',
              fontSize: '0.88rem',
              fontWeight: 600,
              whiteSpace: 'nowrap',
              boxShadow: '0 2px 6px rgba(0,0,0,0.1)'
            }}
          >
            <span style={{ display: 'inline-flex' }}>{getCategoryIcon(cat.key, { size: 15 })}</span>
            <span>{cat.label}</span>
          </div>
        ))}
      </section>

      {/* 2.5 Hero App Preview (Desktop + Mobile) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', alignItems: 'center', width: '100%' }}>
        <div className="landing-device-stage has-mobile">
          <div
            className="landing-desktop-frame"
            onClick={() => openZoomedShot({
              src: '/landing/home-desktop.jpg',
              alt: isEs ? 'Vista principal de Pathd en escritorio' : 'Pathd Home view on desktop'
            })}
            title={isEs ? 'Haz clic para ampliar' : 'Click to zoom'}
          >
            <img
              src="/landing/home-desktop.jpg"
              alt={isEs ? 'Vista principal de Pathd en escritorio mostrando obras en curso por categoría' : 'Pathd desktop Home view showing in-progress works by category'}
            />
          </div>
          <div
            className="landing-mobile-overlay"
            onClick={() => openZoomedShot({
              src: '/landing/home-mobile.jpg',
              alt: isEs ? 'Vista principal de Pathd en móvil' : 'Pathd Home view on mobile'
            })}
            title={isEs ? 'Haz clic para ampliar' : 'Click to zoom'}
          >
            <img
              src="/landing/home-mobile.jpg"
              alt={isEs ? 'Vista principal de Pathd en móvil' : 'Pathd mobile Home view'}
            />
          </div>
        </div>
        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', textAlign: 'center', maxWidth: '720px' }}>
          {isEs
            ? 'Retoma cualquier obra exactamente donde la dejaste, desde escritorio o móvil.'
            : 'Pick up any work right where you left off, across desktop and mobile.'}
        </span>
      </section>

      {/* 3. Feature Highlights (3 Responsive Cards) */}
      <section className="landing-features-grid">
        {/* Card 1: Tracker todo en uno */}
        <div className="glass-card" style={{ padding: '1.8rem', borderRadius: '16px', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ color: '#10b981', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Layers size={26} />
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>{t('featTrackerTitle')}</h3>
          </div>
          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0, fontSize: '0.92rem' }}>
            {t('featTrackerDesc')}
          </p>
        </div>

        {/* Card 2: Guías y Universos */}
        <div className="glass-card" style={{ padding: '1.8rem', borderRadius: '16px', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ color: 'var(--color-guide, #2DD4BF)', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <GuideIcon size={26} />
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>{t('featSearchTitle')}</h3>
          </div>
          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0, fontSize: '0.92rem' }}>
            {t('featSearchDesc')}
          </p>
        </div>

        {/* Card 3: Comunidad y Reseñas */}
        <div className="glass-card" style={{ padding: '1.8rem', borderRadius: '16px', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ color: '#ec4899', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Users size={26} />
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>{t('featModsTitle')}</h3>
          </div>
          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0, fontSize: '0.92rem' }}>
            {t('featModsDesc')}
          </p>
        </div>
      </section>

      {/* 3.5 Interactive Visual Showcase (Guides & Profile) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '4rem' }}>
        {/* Row 1: Multi-category Guides */}
        <div className="landing-showcase-row">
          <div className="landing-showcase-copy" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <span style={{
              alignSelf: 'flex-start',
              fontSize: '0.78rem',
              fontWeight: 700,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color: 'var(--color-guide, #2DD4BF)',
              background: 'rgba(45, 212, 191, 0.1)',
              border: '1px solid rgba(45, 212, 191, 0.25)',
              padding: '0.28rem 0.7rem',
              borderRadius: '999px'
            }}>
              {isEs ? 'Guías interactivas' : 'Interactive Guides'}
            </span>
            <h2 style={{ fontSize: 'clamp(1.55rem, 3vw, 2rem)', fontWeight: 800, margin: 0, color: 'var(--text-primary)', lineHeight: 1.2 }}>
              {isEs ? 'Sigue sagas completas en un solo orden' : 'Follow complete sagas in one unified order'}
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.96rem', lineHeight: 1.6, margin: 0 }}>
              {isEs
                ? 'Combina todos tus formatos dentro de secciones y bloques anidados, con niveles de importancia para decidir qué es esencial y qué es opcional.'
                : 'Mix all your formats inside sections and nested blocks, with importance tags to separate essential entries from optional extras.'}
            </p>
            <ul style={{ listStyle: 'none', padding: 0, margin: '0.25rem 0 0 0', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {(isEs
                ? [
                    'Filtros de importancia: Esencial, Importante, Recomendado, Opcional y Extra',
                    'Temporadas, episodios y números de cómics desplegables con progreso sincronizado',
                    'Botón para saltar al siguiente pendiente y barra de progreso global'
                  ]
                : [
                    'Importance filters: Essential, Important, Recommended, Optional, and Extra',
                    'Expandable seasons, episodes, and comic issues with synced progress',
                    'Jump-to-next-pending shortcut and live overall progress bar'
                  ]
              ).map((point, i) => (
                <li key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.45 }}>
                  <CheckCircle2 size={16} style={{ color: 'var(--color-guide, #2DD4BF)', flexShrink: 0, marginTop: '0.18rem' }} />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
            <div style={{ display: 'inline-flex', gap: '0.45rem', marginTop: '0.35rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setGuideShotTab('content')}
                style={{
                  padding: '0.42rem 0.85rem',
                  borderRadius: '999px',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: guideShotTab === 'content' ? '1px solid var(--color-guide, #2DD4BF)' : '1px solid var(--border-color)',
                  background: guideShotTab === 'content' ? 'rgba(45, 212, 191, 0.14)' : 'var(--bg-secondary)',
                  color: guideShotTab === 'content' ? 'var(--color-guide, #2DD4BF)' : 'var(--text-secondary)'
                }}
              >
                {isEs ? 'Bloques y obras' : 'Blocks & works'}
              </button>
              <button
                type="button"
                onClick={() => setGuideShotTab('header')}
                style={{
                  padding: '0.42rem 0.85rem',
                  borderRadius: '999px',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: guideShotTab === 'header' ? '1px solid var(--color-guide, #2DD4BF)' : '1px solid var(--border-color)',
                  background: guideShotTab === 'header' ? 'rgba(45, 212, 191, 0.14)' : 'var(--bg-secondary)',
                  color: guideShotTab === 'header' ? 'var(--color-guide, #2DD4BF)' : 'var(--text-secondary)'
                }}
              >
                {isEs ? 'Portada y filtros' : 'Header & filters'}
              </button>
            </div>
          </div>

          <div className="landing-showcase-media">
            <div
              className="landing-desktop-frame"
              onClick={() => openZoomedShot({
                src: guideShotTab === 'content' ? '/landing/guide-content.jpg' : '/landing/guide-header.jpg',
                alt: isEs ? 'Ejemplo de guía multi-categoría en Pathd' : 'Multi-category guide example in Pathd'
              })}
              title={isEs ? 'Haz clic para ampliar' : 'Click to zoom'}
            >
              <img
                src={guideShotTab === 'content' ? '/landing/guide-content.jpg' : '/landing/guide-header.jpg'}
                alt={isEs ? 'Ejemplo de guía multi-categoría en Pathd' : 'Multi-category guide example in Pathd'}
                loading="lazy"
              />
            </div>
          </div>
        </div>

        {/* Row 2: Customizable Profile & Shelf */}
        <div className="landing-showcase-row reversed">
          <div className="landing-showcase-copy" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <span style={{
              alignSelf: 'flex-start',
              fontSize: '0.78rem',
              fontWeight: 700,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color: '#f59e0b',
              background: 'rgba(245, 158, 11, 0.1)',
              border: '1px solid rgba(245, 158, 11, 0.25)',
              padding: '0.28rem 0.7rem',
              borderRadius: '999px'
            }}>
              {isEs ? 'Perfil y estantería' : 'Profile & Shelf'}
            </span>
            <h2 style={{ fontSize: 'clamp(1.55rem, 3vw, 2rem)', fontWeight: 800, margin: 0, color: 'var(--text-primary)', lineHeight: 1.2 }}>
              {isEs ? 'Tu estantería personal, a tu estilo' : 'Your personal shelf, styled your way'}
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.96rem', lineHeight: 1.6, margin: 0 }}>
              {isEs
                ? 'Reúne todo lo que ves, lees y juegas en un solo perfil con filtros por categoría, favoritos, guías guardadas y personalización visual de portada y fondo para escritorio y móvil.'
                : 'Bring everything you watch, read, and play into one profile with category filters, favorites, saved guides, and custom banner and background framing for desktop and mobile.'}
            </p>
            <ul style={{ listStyle: 'none', padding: 0, margin: '0.25rem 0 0 0', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {(isEs
                ? [
                    'Estantería unificada con contadores y buscador instantáneo',
                    'Encuadre independiente de portada y fondo en escritorio y móvil',
                    'Destaca tus favoritos y comparte tu actividad o mantén tu perfil privado'
                  ]
                : [
                    'Unified shelf with category counts and instant search',
                    'Independent banner and background framing for desktop and mobile',
                    'Highlight your favorites and share your activity or keep your profile private'
                  ]
              ).map((point, i) => (
                <li key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.45 }}>
                  <CheckCircle2 size={16} style={{ color: '#f59e0b', flexShrink: 0, marginTop: '0.18rem' }} />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="landing-showcase-media">
            <div className="landing-device-stage has-mobile">
              <div
                className="landing-desktop-frame"
                onClick={() => openZoomedShot({
                  src: '/landing/profile-desktop.jpg',
                  alt: isEs ? 'Perfil personalizado de Pathd en escritorio' : 'Customized Pathd profile on desktop'
                })}
                title={isEs ? 'Haz clic para ampliar' : 'Click to zoom'}
              >
                <img
                  src="/landing/profile-desktop.jpg"
                  alt={isEs ? 'Perfil personalizado de Pathd en escritorio' : 'Customized Pathd profile on desktop'}
                  loading="lazy"
                />
              </div>
              <div
                className="landing-mobile-overlay"
                onClick={() => openZoomedShot({
                  src: '/landing/profile-mobile.jpg',
                  alt: isEs ? 'Perfil personalizado de Pathd en móvil' : 'Customized Pathd profile on mobile'
                })}
                title={isEs ? 'Haz clic para ampliar' : 'Click to zoom'}
              >
                <img
                  src="/landing/profile-mobile.jpg"
                  alt={isEs ? 'Perfil personalizado de Pathd en móvil' : 'Customized Pathd profile on mobile'}
                  loading="lazy"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Interactive Plans Showcase (Matches In-App ProModal) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '640px', margin: '0 auto', width: '100%' }}>
        <div style={{ textAlign: 'center' }}>
          <h2 style={{ fontSize: '2rem', fontWeight: 800, margin: '0 0 0.5rem 0', color: 'var(--text-primary)' }}>
            {isEs ? 'Elige tu experiencia en Pathd' : 'Choose your Pathd experience'}
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '1rem', lineHeight: 1.5, margin: 0 }}>
            {isEs
              ? 'Todo lo esencial para organizar tu entretenimiento es gratis para siempre. Desbloquea personalización avanzada cuando quieras.'
              : 'Everything essential to organize your entertainment is free forever. Unlock advanced customization whenever you want.'}
          </p>
        </div>

        {(() => {
          const planMeta = {
            free: {
              accent: '#10b981',
              accentText: '#0f172a',
              accentBg: 'rgba(16, 185, 129, 0.1)',
              accentBorder: 'rgba(16, 185, 129, 0.42)',
              title: isEs ? 'Plan Gratis' : 'Free Plan',
              tagline: isEs ? 'Seguimiento completo en todas las categorías, para siempre.' : 'Full tracking across all categories, forever.',
              categories,
              ctaLabel: isEs ? 'Crear cuenta gratis' : 'Create free account',
              benefits: isEs
                ? [
                    { icon: Layers, text: 'Seguimiento ilimitado en las 7 categorías' },
                    { icon: Heart, text: '1 obra favorita destacada por categoría en tu perfil' },
                    { icon: Compass, text: 'Hasta 3 guías de la comunidad seguidas a la vez' },
                    { icon: Users, text: 'Reseñas, puntuaciones, comentarios y feed social' },
                    { icon: Shield, text: 'Perfil público o privado cuando quieras' }
                  ]
                : [
                    { icon: Layers, text: 'Unlimited tracking across all 7 categories' },
                    { icon: Heart, text: '1 featured favorite work per category on your profile' },
                    { icon: Compass, text: 'Up to 3 simultaneously followed community guides' },
                    { icon: Users, text: 'Reviews, ratings, comments, and social feed' },
                    { icon: Shield, text: 'Public or private profile anytime' }
                  ]
            },
            streaming: {
              accent: 'var(--color-movie)',
              accentText: 'var(--color-text-movie, #0f172a)',
              accentBg: 'color-mix(in srgb, var(--color-movie) 11%, transparent)',
              accentBorder: 'color-mix(in srgb, var(--color-movie) 45%, transparent)',
              title: isEs ? 'Pack de Streaming' : 'Streaming Pack',
              tagline: isEs ? 'Ideal si vives al día con tus películas, series y anime.' : 'Ideal if you stay up to date with movies, TV shows, and anime.',
              categories: [
                { key: 'movie', label: isEs ? 'Películas' : 'Movies' },
                { key: 'series', label: isEs ? 'Series' : 'TV Shows' },
                { key: 'anime', label: 'Anime' }
              ],
              ctaLabel: isEs ? 'Crear cuenta gratis' : 'Create free account',
              benefits: isEs
                ? [
                    { icon: EyeOff, text: 'Evita spoilers desenfocando portadas de episodios pendientes' },
                    { icon: Heart, text: 'Hasta 10 favoritos en Películas, Series y Anime' },
                    { icon: ImageIcon, text: 'Portadas y fondos de perfil con tus obras de Streaming' },
                    { icon: RotateCcw, text: 'Historial completo de re-consumo en Streaming' },
                    { icon: ArrowUpDown, text: 'Reordena tus categorías de Streaming a tu gusto' }
                  ]
                : [
                    { icon: EyeOff, text: 'Avoid spoilers by blurring unwatched episode covers' },
                    { icon: Heart, text: 'Up to 10 favorites in Movies, TV Shows & Anime' },
                    { icon: ImageIcon, text: 'Profile banners & backgrounds from your Streaming titles' },
                    { icon: RotateCcw, text: 'Full re-consumption history across Streaming' },
                    { icon: ArrowUpDown, text: 'Freely reorder your Streaming categories' }
                  ]
            },
            reading: {
              accent: 'var(--color-manga)',
              accentText: 'var(--color-text-manga, #0f172a)',
              accentBg: 'color-mix(in srgb, var(--color-manga) 11%, transparent)',
              accentBorder: 'color-mix(in srgb, var(--color-manga) 45%, transparent)',
              title: isEs ? 'Pack de Lectura' : 'Reading Pack',
              tagline: isEs ? 'Para lectores que quieren su estantería al detalle.' : 'Built for readers who want their shelf dialed in.',
              categories: [
                { key: 'book', label: isEs ? 'Libros' : 'Books' },
                { key: 'comic', label: isEs ? 'Cómics' : 'Comics' },
                { key: 'manga', label: isEs ? 'Mangas' : 'Manga' }
              ],
              ctaLabel: isEs ? 'Crear cuenta gratis' : 'Create free account',
              benefits: isEs
                ? [
                    { icon: Heart, text: 'Hasta 10 favoritos en Libros, Cómics y Mangas' },
                    { icon: ImageIcon, text: 'Portadas y fondos de perfil con tus obras de Lectura' },
                    { icon: RotateCcw, text: 'Historial completo de re-consumo en Lectura' },
                    { icon: ArrowUpDown, text: 'Reordena tus categorías de Lectura a tu gusto' }
                  ]
                : [
                    { icon: Heart, text: 'Up to 10 favorites in Books, Comics & Manga' },
                    { icon: ImageIcon, text: 'Profile banners & backgrounds from your Reading titles' },
                    { icon: RotateCcw, text: 'Full re-consumption history across Reading' },
                    { icon: ArrowUpDown, text: 'Freely reorder your Reading categories' }
                  ]
            },
            premium: {
              accent: premiumAccent,
              accentText: premiumAccentText,
              accentBg: premiumAccentBg,
              accentBorder: premiumAccentBorder,
              title: isEs ? 'Pack Premium' : 'Premium Pack',
              tagline: isEs ? 'Todo Pathd sin límites en las 7 categorías, incluyendo Juegos.' : 'All of Pathd unlocked across all 7 categories, including Games.',
              categories,
              ctaLabel: isEs ? 'Crear cuenta gratis' : 'Create free account',
              benefits: isEs
                ? [
                    { icon: Sparkles, text: 'Todas las mejoras en las 7 categorías (incluye Juegos, 10 favoritos y orden libre)' },
                    { icon: InfinityIcon, text: 'Guías seguidas ilimitadas (sin el límite de 3)' },
                    { icon: Lock, text: 'Guías privadas y no listadas para organizar a tu ritmo' },
                    { icon: Palette, text: 'Personaliza el color de acento en toda la interfaz' },
                    { icon: ImageIcon, text: 'Portadas y fondos de perfil con cualquier obra del catálogo' },
                    { icon: EyeOff, text: 'Desenfoque anti-spoilers e historial completo de re-consumo' },
                    { icon: Crown, text: 'Insignia Premium destacada en tu perfil y comentarios' }
                  ]
                : [
                    { icon: Sparkles, text: 'All upgrades across all 7 categories (includes Games, 10 favorites & custom order)' },
                    { icon: InfinityIcon, text: 'Unlimited followed guides (no 3-guide cap)' },
                    { icon: Lock, text: 'Private & unlisted guides to organize at your own pace' },
                    { icon: Palette, text: 'Custom accent theme color across the entire app' },
                    { icon: ImageIcon, text: 'Profile banners & backgrounds from any title in the catalog' },
                    { icon: EyeOff, text: 'Anti-spoiler episode blur & full re-consumption history' },
                    { icon: Crown, text: 'Premium badge featured on your profile and comments' }
                  ]
            }
          }[selectedLandingPlan];

          return (
            <div
              className="glass-card"
              style={{
                padding: '1.35rem',
                borderRadius: '20px',
                border: `1px solid ${planMeta.accentBorder}`,
                background: 'var(--bg-secondary)',
                boxShadow: 'var(--card-shadow)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.95rem',
                transition: 'border-color 0.2s ease'
              }}
            >
              {/* 4 Segmented Tabs */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '0.4rem',
                padding: '0.3rem',
                marginTop: '0.35rem',
                borderRadius: '12px',
                background: 'var(--bg-tertiary)',
                border: '1px solid var(--border-color)'
              }}>
                {([
                  { key: 'free' as const, label: isEs ? 'Gratis' : 'Free', sub: '$0', color: '#10b981' },
                  { key: 'streaming' as const, label: 'Streaming', sub: '$1.99', color: 'var(--color-movie)' },
                  { key: 'reading' as const, label: isEs ? 'Lectura' : 'Reading', sub: '$1.99', color: 'var(--color-manga)' },
                  { key: 'premium' as const, label: 'Premium', sub: landingPremiumBilling === 'annual' ? '$2.50' : '$3.99', color: premiumAccent, star: true }
                ]).map((tab) => {
                  const active = selectedLandingPlan === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setSelectedLandingPlan(tab.key)}
                      style={{
                        position: 'relative',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.12rem',
                        padding: '0.52rem 0.25rem',
                        borderRadius: '9px',
                        border: active ? `1.5px solid ${tab.color}` : '1.5px solid transparent',
                        background: active ? `color-mix(in srgb, ${tab.color} 14%, transparent)` : 'transparent',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {tab.key === 'premium' && (
                        <span style={{
                          position: 'absolute',
                          top: '-9px',
                          right: '6px',
                          fontSize: '0.58rem',
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          letterSpacing: '0.03em',
                          padding: '0.08rem 0.4rem',
                          borderRadius: '999px',
                          background: premiumAccent,
                          color: premiumAccentText
                        }}>
                          Popular
                        </span>
                      )}
                      <span style={{
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        color: active ? tab.color : 'var(--text-primary)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.22rem'
                      }}>
                        {tab.star && <Star size={11} fill={active ? premiumAccent : 'currentColor'} color={active ? premiumAccent : 'currentColor'} />}
                        {tab.label}
                      </span>
                      <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                        {tab.key === 'free' ? tab.sub : `${tab.sub}/${isEs ? 'mes' : 'mo'}`}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Focused Plan Card */}
              <div style={{
                padding: '1.2rem 1.25rem',
                borderRadius: '14px',
                border: `1.5px solid ${planMeta.accentBorder}`,
                background: `linear-gradient(160deg, ${planMeta.accentBg} 0%, var(--bg-tertiary) 62%)`,
                display: 'flex',
                flexDirection: 'column',
                gap: '0.9rem'
              }}>
                {/* Title + Price */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 200px' }}>
                    <div style={{ fontWeight: 800, fontSize: '1.18rem', color: planMeta.accent, display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {selectedLandingPlan === 'premium' && <Star size={16} fill={premiumAccent} color={premiumAccent} />}
                      <span>{planMeta.title}</span>
                      {selectedLandingPlan === 'premium' && (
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
                    <p style={{ margin: '0.24rem 0 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      {planMeta.tagline}
                    </p>
                  </div>

                  <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.2rem' }}>
                    {selectedLandingPlan === 'premium' ? (
                      <>
                        <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.2rem' }}>
                          <span style={{ fontWeight: 800, fontSize: '1.45rem', color: 'var(--text-primary)', lineHeight: 1 }}>
                            {landingPremiumBilling === 'annual' ? '$2.50' : '$3.99'}
                          </span>
                          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                            /{isEs ? 'mes' : 'mo'}
                          </span>
                        </div>
                        {landingPremiumBilling === 'annual' && (
                          <span style={{ fontSize: '0.72rem', color: premiumAccent, fontWeight: 700 }}>
                            {isEs ? '$29.99/año · Ahorras 37%' : '$29.99/yr · Save 37%'}
                          </span>
                        )}
                      </>
                    ) : selectedLandingPlan === 'free' ? (
                      <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.2rem' }}>
                        <span style={{ fontWeight: 800, fontSize: '1.45rem', color: 'var(--text-primary)', lineHeight: 1 }}>$0</span>
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                          / {isEs ? 'siempre' : 'forever'}
                        </span>
                      </div>
                    ) : (
                      <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.2rem' }}>
                        <span style={{ fontWeight: 800, fontSize: '1.45rem', color: 'var(--text-primary)', lineHeight: 1 }}>$1.99</span>
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                          /{isEs ? 'mes' : 'mo'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Full-width Monthly / Annual Switch for Premium */}
                {selectedLandingPlan === 'premium' && (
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
                      onClick={() => setLandingPremiumBilling('monthly')}
                      style={{
                        padding: '0.45rem 0.6rem',
                        borderRadius: '8px',
                        border: 'none',
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        background: landingPremiumBilling === 'monthly' ? premiumAccent : 'transparent',
                        color: landingPremiumBilling === 'monthly' ? premiumAccentText : 'var(--text-secondary)',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {isEs ? 'Mensual · $3.99' : 'Monthly · $3.99'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLandingPremiumBilling('annual')}
                      style={{
                        padding: '0.45rem 0.6rem',
                        borderRadius: '8px',
                        border: 'none',
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        background: landingPremiumBilling === 'annual' ? premiumAccent : 'transparent',
                        color: landingPremiumBilling === 'annual' ? premiumAccentText : 'var(--text-secondary)',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {isEs ? 'Anual · -37%' : 'Annual · -37%'}
                    </button>
                  </div>
                )}

                {/* Visual Category Chips (only for paid plans, labeled as upgrades) */}
                {selectedLandingPlan !== 'free' && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.35rem' }}>
                    <span
                      style={{
                        fontSize: '0.74rem',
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
                          padding: '0.24rem 0.58rem',
                          borderRadius: '999px',
                          background: 'var(--bg-secondary)',
                          border: '1px solid var(--border-color)',
                          fontSize: '0.74rem',
                          fontWeight: 600,
                          color: 'var(--text-primary)'
                        }}
                      >
                        {getCategoryIcon(c.key, { size: 12 })}
                        <span>{c.label}</span>
                      </span>
                    ))}
                  </div>
                )}

                {/* Live Premium Badge + Interactive Color Picker */}
                {selectedLandingPlan === 'premium' && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                    padding: '0.48rem 0.75rem',
                    borderRadius: '10px',
                    background: 'rgba(0, 0, 0, 0.22)',
                    border: '1px solid var(--border-color)'
                  }}>
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      fontSize: '0.72rem',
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
                        padding: '0.28rem 0.68rem',
                        borderRadius: '999px',
                        border: `1px solid ${premiumAccentBorder}`,
                        background: premiumAccentBg,
                        color: 'var(--text-primary)',
                        fontSize: '0.74rem',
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

                {/* Benefits List */}
                <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.52rem' }}>
                  {planMeta.benefits.map((b, i) => {
                    const IconComp = b.icon;
                    return (
                      <li key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', fontSize: '0.86rem', color: 'var(--text-primary)', lineHeight: 1.4 }}>
                        <span style={{
                          width: '23px',
                          height: '23px',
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
                        <span style={{ paddingTop: '0.08rem' }}>{b.text}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* CTA Button */}
              <div>
                <Link
                  to="/register"
                  className="btn-primary"
                  style={{
                    width: '100%',
                    textDecoration: 'none',
                    padding: '0.85rem 1rem',
                    fontSize: '0.98rem',
                    fontWeight: 700,
                    background: planMeta.accent,
                    border: 'none',
                    color: planMeta.accentText,
                    borderRadius: '10px',
                    boxShadow: `0 4px 15px color-mix(in srgb, ${planMeta.accent} 38%, transparent)`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem',
                    boxSizing: 'border-box'
                  }}
                >
                  {selectedLandingPlan === 'premium' && <Crown size={18} />}
                  <span>{planMeta.ctaLabel}</span>
                  <ArrowRight size={17} />
                </Link>
                {selectedLandingPlan !== 'free' && (
                  <p style={{ fontSize: '0.76rem', color: 'var(--text-muted)', textAlign: 'center', margin: '0.55rem 0 0 0' }}>
                    {selectedLandingPlan === 'premium'
                      ? (landingPremiumBilling === 'annual'
                          ? (isEs ? 'Activa la prueba gratis de 7 días desde tu cuenta (luego $29.99/año). Pueden aplicarse impuestos locales. Cancela cuando quieras.' : 'Activate your 7-day free trial from your account (then $29.99/yr). Local taxes may apply. Cancel anytime.')
                          : (isEs ? 'Activa la prueba gratis de 7 días desde tu cuenta (luego $3.99/mes). Pueden aplicarse impuestos locales. Cancela cuando quieras.' : 'Activate your 7-day free trial from your account (then $3.99/mo). Local taxes may apply. Cancel anytime.'))
                      : (isEs ? 'Crea tu cuenta gratis y activa este pack ($1.99/mes) cuando quieras desde la app. Cancela cuando quieras.' : 'Create your free account and activate this pack ($1.99/mo) anytime in the app. Cancel anytime.')}
                  </p>
                )}
              </div>
            </div>
          );
        })()}
      </section>

      {/* 5. Frequently Asked Questions (FAQ) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '850px', margin: '0 auto', width: '100%' }}>
        <div style={{ textAlign: 'center' }}>
          <h2 style={{ fontSize: '2rem', fontWeight: 800, margin: '0 0 0.5rem 0', color: 'var(--text-primary)' }}>
            {isEs ? 'Preguntas Frecuentes' : 'Frequently Asked Questions'}
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '1rem', margin: 0 }}>
            {isEs ? 'Todo lo que necesitas saber antes de empezar' : 'Everything you need to know before getting started'}
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {faqs.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={idx}
                className="glass-card"
                style={{
                  borderRadius: '12px',
                  border: '1px solid var(--border-color)',
                  overflow: 'hidden',
                  transition: 'all 0.2s ease'
                }}
              >
                <button
                  type="button"
                  onClick={() => toggleFaq(idx)}
                  style={{
                    width: '100%',
                    padding: '1.1rem 1.25rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '1rem',
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-primary)',
                    fontSize: '1rem',
                    fontWeight: 600,
                    textAlign: 'left',
                    cursor: 'pointer'
                  }}
                >
                  <span>{faq.q}</span>
                  <span style={{ color: 'var(--accent-primary)', flexShrink: 0 }}>
                    {isOpen ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                  </span>
                </button>
                {isOpen && (
                  <div style={{ padding: '0 1.25rem 1.1rem 1.25rem', color: 'var(--text-secondary)', lineHeight: 1.6, fontSize: '0.92rem' }}>
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 6. Final Call to Action Banner */}
      <section
        className="glass-card"
        style={{
          borderRadius: '20px',
          padding: '2.5rem 2rem',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '1.25rem',
          border: '1px solid var(--border-color)',
          boxShadow: 'var(--card-shadow)'
        }}
      >
        <h2 style={{ fontSize: 'clamp(1.8rem, 3.5vw, 2.4rem)', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
          {isEs ? 'Tu entretenimiento, por fin en orden' : 'Your entertainment, finally in order'}
        </h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '1.05rem', maxWidth: '640px', margin: 0, lineHeight: 1.5 }}>
          {isEs
            ? 'Únete a la comunidad de Pathd y lleva el control unificado de todo lo que ves, lees y juegas desde un solo lugar.'
            : 'Join the Pathd community and keep unified track of everything you watch, read, and play from a single place.'}
        </p>
        <Link
          to="/register"
          className="btn-primary"
          style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.85rem 1.8rem', fontSize: '1.05rem', fontWeight: 700 }}
        >
          {isEs ? 'Crear mi cuenta gratis' : 'Create My Free Account'} <ArrowRight size={18} />
        </Link>
      </section>

      {/* 7. AdBanner Sponsor */}
      <AdBanner style={{ margin: '0 auto' }} />

      {/* 8. Footer */}
      <footer
        style={{
          paddingTop: '2rem',
          borderTop: '1px solid var(--border-color)',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
          fontSize: '0.85rem',
          color: 'var(--text-muted)'
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <img src="/logo-transparent.svg" alt="Pathd" style={{ width: 22, height: 22 }} />
            <span>© {new Date().getFullYear()} Pathd (pathd.net). {isEs ? 'Todos los derechos reservados.' : 'All rights reserved.'}</span>
          </div>
          <div style={{ display: 'flex', gap: '1.5rem' }}>
            <Link to="/terms" style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}>
              {isEs ? 'Términos y APIs' : 'Terms & APIs'}
            </Link>
            <Link to="/privacy" style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}>
              {isEs ? 'Política de privacidad' : 'Privacy Policy'}
            </Link>
          </div>
        </div>
        <p style={{ margin: 0, fontSize: '0.76rem', lineHeight: 1.5, color: 'var(--text-muted)', opacity: 0.85 }}>
          {isEs
            ? 'Todas las marcas registradas, títulos, portadas, pósters y recursos visuales de obras mostrados en las capturas pertenecen a sus respectivos propietarios y se exhiben únicamente con fines ilustrativos. Pathd no está afiliado ni respaldado por ninguno de los estudios, editoriales o titulares de dichas obras.'
            : 'All trademarks, titles, covers, posters, and visual artwork shown in the screenshots belong to their respective owners and are displayed for illustrative purposes only. Pathd is not affiliated with or endorsed by any of the studios, publishers, or rights holders of these works.'}
        </p>
      </footer>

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
              onClick={closeColorPicker}
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 3100,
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
              zIndex: 3100,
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

      {zoomedShot && (
        <div
          onClick={closeZoomedShot}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.88)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1.5rem',
            zIndex: 3000,
            cursor: 'zoom-out'
          }}
        >
          <button
            type="button"
            onClick={closeZoomedShot}
            aria-label={isEs ? 'Cerrar vista previa' : 'Close preview'}
            style={{
              position: 'fixed',
              top: '1.25rem',
              right: '1.25rem',
              width: '40px',
              height: '40px',
              borderRadius: '50%',
              border: '1px solid rgba(255,255,255,0.2)',
              background: 'rgba(15, 23, 42, 0.85)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer'
            }}
          >
            <X size={20} />
          </button>
          <img
            src={zoomedShot.src}
            alt={zoomedShot.alt}
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '94vw',
              maxHeight: '90vh',
              borderRadius: '14px',
              boxShadow: '0 24px 64px rgba(0, 0, 0, 0.75)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              cursor: 'default'
            }}
          />
        </div>
      )}
    </div>
  );
};

export default Landing;
