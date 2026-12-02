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
  X
} from 'lucide-react';
import { getCategoryIcon } from '../utils/categoryOrder';
import { GuideIcon } from '../components/CreateGuideIcon';
import { AdBanner } from '../components/AdBanner';

export const Landing: React.FC = () => {
  const { t, language } = useTranslation();
  const isEs = language === 'es';

  // FAQ Accordion State
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [guideShotTab, setGuideShotTab] = useState<'content' | 'header'>('content');
  const [zoomedShot, setZoomedShot] = useState<{ src: string; alt: string } | null>(null);
  const pushedZoomHistoryRef = useRef<boolean>(false);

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
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pushedZoomHistoryRef.current) {
        closeZoomedShot();
      }
    };
    window.addEventListener('popstate', handlePopState);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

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

  const planComparison = [
    {
      feature: isEs ? 'Seguimiento en todas las categorías' : 'Tracking across all categories',
      free: isEs ? 'Ilimitado' : 'Unlimited',
      streaming: isEs ? 'Ilimitado' : 'Unlimited',
      reading: isEs ? 'Ilimitado' : 'Unlimited',
      premium: isEs ? 'Ilimitado' : 'Unlimited'
    },
    {
      feature: isEs ? 'Mejoras aplicadas a' : 'Upgrades applied to',
      free: '—',
      streaming: isEs ? 'Películas, Series y Anime' : 'Movies, TV Shows & Anime',
      reading: isEs ? 'Libros, Cómics y Mangas' : 'Books, Comics & Manga',
      premium: isEs ? 'Todas (incl. Juegos)' : 'All (incl. Games)'
    },
    {
      feature: isEs ? 'Obras favoritas en tu perfil' : 'Favorite works on your profile',
      free: isEs ? '1 por categoría' : '1 per category',
      streaming: isEs ? '10 por cat. de Streaming' : '10 per Streaming cat.',
      reading: isEs ? '10 por cat. de Lectura' : '10 per Reading cat.',
      premium: isEs ? '10 en todas las categorías' : '10 in all categories'
    },
    {
      feature: isEs ? 'Reordenar categorías en la app' : 'Reorder categories across the app',
      free: '—',
      streaming: isEs ? 'Mover las de Streaming' : 'Move Streaming ones',
      reading: isEs ? 'Mover las de Lectura' : 'Move Reading ones',
      premium: isEs ? 'Mover todas' : 'Move all'
    },
    {
      feature: isEs ? 'Desenfoque anti-spoilers (episodios)' : 'Anti-spoiler blur (episodes)',
      free: '—',
      streaming: isEs ? 'Incluido' : 'Included',
      reading: '—',
      premium: isEs ? 'Incluido' : 'Included'
    },
    {
      feature: isEs ? 'Historial de re-consumo' : 'Re-consumption history',
      free: isEs ? 'Solo contador' : 'Counter only',
      streaming: isEs ? 'En Streaming' : 'In Streaming',
      reading: isEs ? 'En Lectura' : 'In Reading',
      premium: isEs ? 'Todas las categorías' : 'All categories'
    },
    {
      feature: isEs ? 'Personalización de perfil' : 'Profile customization',
      free: '—',
      streaming: isEs ? 'Con obras de Streaming' : 'With Streaming works',
      reading: isEs ? 'Con obras de Lectura' : 'With Reading works',
      premium: isEs ? 'Con todas las categorías' : 'With all categories'
    },
    {
      feature: isEs ? 'Personalizar color de la interfaz' : 'Custom interface color',
      free: '—',
      streaming: '—',
      reading: '—',
      premium: isEs ? 'Incluido' : 'Included'
    },
    {
      feature: isEs ? 'Guías seguidas simultáneamente' : 'Simultaneously followed guides',
      free: isEs ? 'Hasta 3' : 'Up to 3',
      streaming: isEs ? 'Hasta 3' : 'Up to 3',
      reading: isEs ? 'Hasta 3' : 'Up to 3',
      premium: isEs ? 'Ilimitadas' : 'Unlimited'
    },
    {
      feature: isEs ? 'Guías privadas y no listadas' : 'Private & unlisted guides',
      free: '—',
      streaming: '—',
      reading: '—',
      premium: isEs ? 'Incluido' : 'Included'
    },
    {
      feature: isEs ? 'Insignia en perfil y comentarios' : 'Badge on profile & comments',
      free: '—',
      streaming: '—',
      reading: '—',
      premium: isEs ? 'Insignia Premium' : 'Premium badge'
    }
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

      {/* 4. Free vs. Premium Transparent Comparison */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
        <div style={{ textAlign: 'center', maxWidth: '700px', margin: '0 auto' }}>
          <h2 style={{ fontSize: '2rem', fontWeight: 800, margin: '0 0 0.5rem 0', color: 'var(--text-primary)' }}>
            {isEs ? 'Elige tu experiencia en Pathd' : 'Choose your Pathd experience'}
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '1rem', lineHeight: 1.5, margin: 0 }}>
            {isEs
              ? 'Todo lo esencial para organizar tu entretenimiento es gratis para siempre. Desbloquea personalización avanzada y apoya el proyecto con Pathd Premium.'
              : 'Everything essential to organize your entertainment is free forever. Unlock advanced customization and support the project with Pathd Premium.'}
          </p>
        </div>

        {/* Desktop Comparison Table */}
        <div className="glass-card plan-comparison-desktop" style={{ borderRadius: '16px', overflow: 'hidden', border: '1px solid var(--border-color)', boxShadow: 'var(--card-shadow)' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '760px' }}>
              <thead>
                <tr style={{ background: 'var(--bg-tertiary)', borderBottom: '1px solid var(--border-color)' }}>
                  <th style={{ padding: '1rem 1.25rem', color: 'var(--text-primary)', fontSize: '0.95rem', fontWeight: 700, width: '32%' }}>
                    {isEs ? 'Característica' : 'Feature'}
                  </th>
                  <th style={{ padding: '1rem 0.75rem', color: 'var(--text-primary)', fontSize: '0.9rem', fontWeight: 700, width: '17%', textAlign: 'center' }}>
                    <div>{isEs ? 'Gratis' : 'Free'}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 500, marginTop: '0.2rem' }}>
                      $0
                    </div>
                  </th>
                  <th style={{ padding: '1rem 0.75rem', color: 'var(--color-movie)', fontSize: '0.9rem', fontWeight: 800, width: '17%', textAlign: 'center' }}>
                    <div>{isEs ? 'Pack de Streaming' : 'Streaming Pack'}</div>
                    <div style={{ fontSize: '0.85rem', fontWeight: 700, marginTop: '0.2rem' }}>
                      $1.99 <span style={{ fontSize: '0.72rem', fontWeight: 500 }}>/ {isEs ? 'mes' : 'mo'}</span>
                    </div>
                  </th>
                  <th style={{ padding: '1rem 0.75rem', color: 'var(--color-manga)', fontSize: '0.9rem', fontWeight: 800, width: '17%', textAlign: 'center' }}>
                    <div>{isEs ? 'Pack de Lectura' : 'Reading Pack'}</div>
                    <div style={{ fontSize: '0.85rem', fontWeight: 700, marginTop: '0.2rem' }}>
                      $1.99 <span style={{ fontSize: '0.72rem', fontWeight: 500 }}>/ {isEs ? 'mes' : 'mo'}</span>
                    </div>
                  </th>
                  <th style={{ padding: '1rem 0.75rem', color: '#f59e0b', fontSize: '0.9rem', fontWeight: 800, width: '17%', textAlign: 'center', background: 'rgba(245, 158, 11, 0.05)' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                      <Star size={14} fill="#f59e0b" color="#f59e0b" /> {isEs ? 'Pack Premium' : 'Premium Pack'}
                    </div>
                    <div style={{ fontSize: '0.85rem', color: '#f59e0b', fontWeight: 700, marginTop: '0.2rem' }}>
                      $3.99 <span style={{ fontSize: '0.72rem', fontWeight: 500 }}>/ {isEs ? 'mes' : 'mo'}</span>
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 500, marginTop: '0.1rem' }}>
                      {isEs ? 'o $29.99 / año' : 'or $29.99 / yr'}
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {planComparison.map((row, idx) => (
                  <tr key={idx} style={{ borderBottom: idx === planComparison.length - 1 ? 'none' : '1px solid var(--border-color)' }}>
                    <td style={{ padding: '0.85rem 1.25rem', color: 'var(--text-secondary)', fontSize: '0.88rem', fontWeight: 500 }}>
                      {row.feature}
                    </td>
                    <td style={{ padding: '0.85rem 0.75rem', color: 'var(--text-primary)', fontSize: '0.82rem', textAlign: 'center', fontWeight: 600 }}>
                      {row.free}
                    </td>
                    <td style={{ padding: '0.85rem 0.75rem', color: 'var(--text-primary)', fontSize: '0.82rem', textAlign: 'center', fontWeight: 600 }}>
                      {row.streaming}
                    </td>
                    <td style={{ padding: '0.85rem 0.75rem', color: 'var(--text-primary)', fontSize: '0.82rem', textAlign: 'center', fontWeight: 600 }}>
                      {row.reading}
                    </td>
                    <td style={{ padding: '0.85rem 0.75rem', color: 'var(--text-primary)', fontSize: '0.82rem', textAlign: 'center', fontWeight: 700, background: 'rgba(245, 158, 11, 0.04)' }}>
                      {row.premium}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Mobile Comparison Feature-by-Feature Cards */}
        <div className="plan-comparison-mobile">
          <div className="plan-mobile-summary-header" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
            <div className="plan-mobile-summary-card free">
              <span className="plan-mobile-summary-name">{isEs ? 'Gratis' : 'Free'}</span>
              <span className="plan-mobile-summary-price">$0</span>
              <span className="plan-mobile-summary-sub">{isEs ? 'Para siempre' : 'Forever'}</span>
            </div>
            <div className="plan-mobile-summary-card" style={{ borderColor: 'color-mix(in srgb, var(--color-movie) 35%, transparent)', background: 'color-mix(in srgb, var(--color-movie) 6%, transparent)' }}>
              <span className="plan-mobile-summary-name" style={{ color: 'var(--color-movie)' }}>{isEs ? 'Pack Streaming' : 'Streaming Pack'}</span>
              <span className="plan-mobile-summary-price">$1.99 <span style={{ fontSize: '0.68rem', fontWeight: 500 }}>/ {isEs ? 'mes' : 'mo'}</span></span>
              <span className="plan-mobile-summary-sub">{isEs ? 'Películas, Series, Anime' : 'Movies, TV, Anime'}</span>
            </div>
            <div className="plan-mobile-summary-card" style={{ borderColor: 'color-mix(in srgb, var(--color-manga) 35%, transparent)', background: 'color-mix(in srgb, var(--color-manga) 6%, transparent)' }}>
              <span className="plan-mobile-summary-name" style={{ color: 'var(--color-manga)' }}>{isEs ? 'Pack Lectura' : 'Reading Pack'}</span>
              <span className="plan-mobile-summary-price">$1.99 <span style={{ fontSize: '0.68rem', fontWeight: 500 }}>/ {isEs ? 'mes' : 'mo'}</span></span>
              <span className="plan-mobile-summary-sub">{isEs ? 'Libros, Cómics, Mangas' : 'Books, Comics, Manga'}</span>
            </div>
            <div className="plan-mobile-summary-card premium">
              <span className="plan-mobile-summary-name">
                <Star size={13} fill="#f59e0b" color="#f59e0b" /> {isEs ? 'Pack Premium' : 'Premium Pack'}
              </span>
              <span className="plan-mobile-summary-price">
                $3.99 <span style={{ fontSize: '0.68rem', fontWeight: 500 }}>/ {isEs ? 'mes' : 'mo'}</span>
              </span>
              <span className="plan-mobile-summary-sub">{isEs ? 'o $29.99 / año' : 'or $29.99 / yr'}</span>
            </div>
          </div>

          {planComparison.map((row, idx) => (
            <div key={idx} className="plan-mobile-feature-card">
              <div className="plan-mobile-feature-title">{row.feature}</div>
              <div className="plan-mobile-comparison-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.45rem' }}>
                <div className="plan-mobile-col free">
                  <span className="plan-mobile-badge free">{isEs ? 'Gratis' : 'Free'}</span>
                  <span className="plan-mobile-value free">{row.free}</span>
                </div>
                <div className="plan-mobile-col" style={{ background: 'color-mix(in srgb, var(--color-movie) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--color-movie) 25%, transparent)', borderRadius: '8px', padding: '0.45rem' }}>
                  <span className="plan-mobile-badge" style={{ color: 'var(--color-movie)' }}>Streaming</span>
                  <span className="plan-mobile-value">{row.streaming}</span>
                </div>
                <div className="plan-mobile-col" style={{ background: 'color-mix(in srgb, var(--color-manga) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--color-manga) 25%, transparent)', borderRadius: '8px', padding: '0.45rem' }}>
                  <span className="plan-mobile-badge" style={{ color: 'var(--color-manga)' }}>{isEs ? 'Lectura' : 'Reading'}</span>
                  <span className="plan-mobile-value">{row.reading}</span>
                </div>
                <div className="plan-mobile-col premium">
                  <span className="plan-mobile-badge premium">
                    <Star size={11} fill="#f59e0b" color="#f59e0b" /> Premium
                  </span>
                  <span className="plan-mobile-value premium">{row.premium}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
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
