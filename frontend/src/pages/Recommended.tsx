import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiClient } from '../api/client';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { getCategoryColor, getCategorySingularLabel } from '../utils/categoryOrder';
import { PathdLoader } from '../components/PathdLoader';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import {
  Flame,
  Star,
  Users,
  BookOpen,
  ArrowRight,
  Sparkles
} from 'lucide-react';

interface PopularGuideItem {
  id: number;
  title: string;
  description?: string | null;
  creator_username?: string | null;
  creator_photo_url?: string | null;
  items_count: number;
  saves_count: number;
  votes_count: number;
  average_rating?: number | null;
  covers: string[];
  media_types: string[];
  banner_url?: string | null;
  banner_position?: string | null;
}

export const Recommended: React.FC = () => {
  const { language } = useTranslation();
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const recommendedJsonLd = React.useMemo(() => ({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: language === 'es' ? 'Guías recomendadas • Pathd' : 'Recommended Guides • Pathd',
        url: 'https://pathd.net/recommended',
        inLanguage: language === 'es' ? 'es' : 'en',
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Pathd', item: 'https://pathd.net/' },
          { '@type': 'ListItem', position: 2, name: language === 'es' ? 'Guías recomendadas' : 'Recommended Guides', item: 'https://pathd.net/recommended' },
        ],
      },
    ],
  }), [language]);

  useDocumentMeta({
    title: language === 'es' ? 'Guías recomendadas • Pathd' : 'Recommended Guides • Pathd',
    description: language === 'es'
      ? 'Descubre las guías cronológicas más populares de la comunidad en Pathd.'
      : 'Discover the most popular community chronological guides on Pathd.',
    canonical: 'https://pathd.net/recommended',
    lang: language,
    jsonLd: recommendedJsonLd,
  });
  const isEs = language === 'es';

  const [guides, setGuides] = useState<PopularGuideItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = isEs ? 'Guías Populares · Pathd' : 'Popular Guides · Pathd';
    let cancelled = false;

    const loadPopular = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiClient.get('/lists/explore');
        if (!cancelled) {
          setGuides(res.data?.populares || []);
        }
      } catch {
        if (!cancelled) {
          setError(
            isEs
              ? 'No se pudieron cargar las guías populares en este momento.'
              : 'Could not load popular guides right now.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadPopular();
    return () => {
      cancelled = true;
      document.title = 'Pathd';
    };
  }, [isEs]);

  return (
    <div style={{ maxWidth: 1120, margin: '0 auto', padding: '1.5rem 1rem 3.5rem', width: '100%', boxSizing: 'border-box' }}>
      {/* Header */}
      <div
        className="glass-card"
        style={{
          padding: '1.75rem 2rem',
          borderRadius: 18,
          marginBottom: '1.75rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.85rem'
        }}
      >
        <div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245, 158, 11, 0.14)', padding: '0.22rem 0.65rem', borderRadius: 999, marginBottom: '0.5rem' }}>
            <Flame size={13} /> {isEs ? 'Más populares de la comunidad' : 'Most popular in the community'}
          </div>
          <h1 style={{ margin: 0, fontSize: 'clamp(1.55rem, 3vw, 2.1rem)', fontWeight: 800, color: 'var(--text-primary)' }}>
            {isEs ? 'Guías Populares en Pathd' : 'Popular Guides on Pathd'}
          </h1>
          <p style={{ margin: '0.35rem 0 0', fontSize: '0.95rem', color: 'var(--text-secondary)', maxWidth: 660, lineHeight: 1.5 }}>
            {isEs
              ? 'Explora cronologías y órdenes de consumo creados por la comunidad. Haz clic en cualquier guía para ver un vistazo previo o compártela.'
              : 'Explore timelines and watch/reading orders created by the community. Click any guide for a preview or share it with friends.'}
          </p>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem 0' }}>
          <PathdLoader />
        </div>
      ) : error ? (
        <div className="glass-card" style={{ textAlign: 'center', padding: '2.5rem', borderRadius: 16, color: 'var(--text-secondary)' }}>
          {error}
        </div>
      ) : guides.length === 0 ? (
        <div className="glass-card" style={{ textAlign: 'center', padding: '2.5rem', borderRadius: 16, color: 'var(--text-secondary)' }}>
          {isEs ? 'Todavía no hay guías populares disponibles.' : 'No popular guides available yet.'}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
            gap: '1.15rem'
          }}
        >
          {guides.map((g) => (
            <div
              key={g.id}
              onClick={() => navigate(`/guide/${g.id}`)}
              className="glass-card"
              style={{
                borderRadius: 16,
                overflow: 'hidden',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                border: '1px solid var(--border-color)',
                transition: 'transform 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-3px)';
                e.currentTarget.style.borderColor = 'var(--accent-primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.borderColor = 'var(--border-color)';
              }}
            >
              {/* Visual Header: Banner or Cover Mosaic */}
              <div style={{ position: 'relative', height: 148, background: 'var(--bg-secondary)', overflow: 'hidden' }}>
                {g.banner_url ? (
                  <img
                    src={g.banner_url}
                    alt={g.title}
                    loading="lazy"
                    decoding="async"
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      objectPosition: g.banner_position || '50% 50%'
                    }}
                  />
                ) : g.covers && g.covers.length > 0 ? (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: `repeat(${Math.min(4, g.covers.length)}, 1fr)`,
                      width: '100%',
                      height: '100%'
                    }}
                  >
                    {g.covers.slice(0, 4).map((cov, idx) => (
                      <img
                        key={idx}
                        src={cov}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ))}
                  </div>
                ) : (
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      background: 'linear-gradient(135deg, rgba(124,58,237,0.22), rgba(45,212,191,0.18))',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--text-muted)'
                    }}
                  >
                    <BookOpen size={36} />
                  </div>
                )}

                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: 'linear-gradient(to top, rgba(10, 14, 26, 0.9) 0%, rgba(10, 14, 26, 0.15) 60%, transparent 100%)'
                  }}
                />

                {/* Rating & Items Pill */}
                <div style={{ position: 'absolute', bottom: '0.55rem', left: '0.75rem', right: '0.75rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                  <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#fff', background: 'rgba(15,23,42,0.72)', padding: '0.18rem 0.55rem', borderRadius: 999, display: 'inline-flex', alignItems: 'center', gap: '0.28rem' }}>
                    <BookOpen size={11} /> {g.items_count} {isEs ? 'obras' : 'works'}
                  </span>
                  {typeof g.average_rating === 'number' && g.average_rating > 0 && (
                    <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#fbbf24', background: 'rgba(15,23,42,0.78)', padding: '0.18rem 0.55rem', borderRadius: 999, display: 'inline-flex', alignItems: 'center', gap: '0.22rem' }}>
                      <Star size={11} fill="#fbbf24" color="#fbbf24" /> {g.average_rating.toFixed(1)}
                    </span>
                  )}
                </div>
              </div>

              {/* Card Body */}
              <div style={{ padding: '1rem 1.1rem', display: 'flex', flexDirection: 'column', gap: '0.55rem', flex: 1 }}>
                <h3 style={{ margin: 0, fontSize: '1.04rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 }}>
                  {g.title}
                </h3>

                {g.description && (
                  <p
                    style={{
                      margin: 0,
                      fontSize: '0.83rem',
                      color: 'var(--text-secondary)',
                      lineHeight: 1.45,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden'
                    }}
                  >
                    {g.description}
                  </p>
                )}

                {g.media_types && g.media_types.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.1rem' }}>
                    {g.media_types.slice(0, 4).map((mt) => (
                      <span
                        key={mt}
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '0.12rem 0.45rem',
                          borderRadius: 999,
                          background: `color-mix(in srgb, ${getCategoryColor(mt)} 16%, transparent)`,
                          color: getCategoryColor(mt)
                        }}
                      >
                        {getCategorySingularLabel(mt, language)}
                      </span>
                    ))}
                  </div>
                )}

                <div style={{ marginTop: 'auto', paddingTop: '0.65rem', borderTop: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                    {g.creator_photo_url ? (
                      <img src={g.creator_photo_url} alt={g.creator_username || ''} style={{ width: 22, height: 22, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                    ) : (
                      <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'var(--accent-primary)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.68rem', fontWeight: 700, flexShrink: 0 }}>
                        {(g.creator_username || 'P').charAt(0).toUpperCase()}
                      </div>
                    )}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-secondary)', fontWeight: 600 }}>
                      {g.creator_username || 'Pathd'}
                    </span>
                  </div>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.28rem', flexShrink: 0 }}>
                    <Users size={13} /> {g.saves_count}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Guest Bottom CTA */}
      {!isAuthenticated && !loading && (
        <div
          className="glass-card"
          style={{
            marginTop: '2.25rem',
            padding: '1.75rem 1.5rem',
            borderRadius: 16,
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.75rem',
            border: '1px solid color-mix(in srgb, var(--accent-primary) 40%, var(--border-color))'
          }}
        >
          <Sparkles size={24} color="var(--accent-primary)" />
          <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            {isEs ? '¿Listo para llevar tu propio seguimiento?' : 'Ready to track your own progress?'}
          </h3>
          <p style={{ margin: 0, maxWidth: 500, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
            {isEs
              ? 'Crea tu cuenta gratis en segundos para ver las guías completas, marcar cada obra que completas y armar tus propias cronologías.'
              : 'Create your free account in seconds to unlock full guides, check off works as you go, and build your own timelines.'}
          </p>
          <Link
            to="/register"
            className="btn-primary"
            style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.45rem', padding: '0.7rem 1.45rem', fontSize: '0.92rem', fontWeight: 700, marginTop: '0.25rem' }}
          >
            {isEs ? 'Crear cuenta gratis' : 'Create free account'} <ArrowRight size={16} />
          </Link>
        </div>
      )}

    </div>
  );
};

export default Recommended;
