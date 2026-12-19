import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import {
  Share2,
  X,
  Download,
  Copy,
  Check,
  User as UserIcon,
  Heart,
  Square,
  Smartphone,
  Loader2,
} from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import {
  renderProfileShareCard,
  renderFavoritesShareCard,
  downloadCanvasPng,
  shareCanvasPng,
  type ShareCardFormat,
  type ProfileShareCardData,
  type FavoritesShareCardData,
} from '../utils/shareCardCanvas';

export type ProfileShareCardTab = 'profile' | 'favorites';

interface ShareCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: ProfileShareCardTab;
  profileData: Omit<ProfileShareCardData, 'language'>;
  favoritesData: Omit<FavoritesShareCardData, 'language'>;
}

export const ShareCardModal: React.FC<ShareCardModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'profile',
  profileData,
  favoritesData,
}) => {
  const { language } = useTranslation();
  const { resolvedTheme } = useTheme();
  const isEs = language === 'es';
  const [activeTab, setActiveTab] = useState<ProfileShareCardTab>(initialTab);
  const [format, setFormat] = useState<ShareCardFormat>('square');
  const [rendering, setRendering] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [busyAction, setBusyAction] = useState<'download' | 'share' | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pushedHistoryRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  // Back-button & Escape key close handling
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setCopiedLink(false);
      return;
    }

    if (!pushedHistoryRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), shareCardModal: true },
        '',
        window.location.href
      );
      pushedHistoryRef.current = true;
    }

    const handlePopState = () => {
      if (pushedHistoryRef.current && !window.history.state?.shareCardModal) {
        pushedHistoryRef.current = false;
        onCloseRef.current();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (pushedHistoryRef.current && window.history.state?.shareCardModal) {
          pushedHistoryRef.current = false;
          window.history.back();
        }
        onCloseRef.current();
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Render Canvas preview whenever tab/format/data changes
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setRendering(true);

    const run = async () => {
      try {
        const lang: 'es' | 'en' = isEs ? 'es' : 'en';
        const canvas =
          activeTab === 'profile'
            ? await renderProfileShareCard({ ...profileData, language: lang, theme: resolvedTheme }, format)
            : await renderFavoritesShareCard({ ...favoritesData, language: lang, theme: resolvedTheme }, format);
        if (cancelled) return;
        canvasRef.current = canvas;
        setPreviewUrl(canvas.toDataURL('image/png'));
      } catch (err) {
        console.error('Failed to render share card:', err);
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, format, isEs, resolvedTheme, profileData, favoritesData]);

  const handleClose = () => {
    if (pushedHistoryRef.current && window.history.state?.shareCardModal) {
      pushedHistoryRef.current = false;
      window.history.back();
    }
    onClose();
  };

  if (!isOpen) return null;

  const shareUrl = `${window.location.origin}/user/${encodeURIComponent(profileData.username)}`;
  const filename = `pathd-${profileData.username}-${activeTab}-${format}.png`;

  const handleDownload = async () => {
    if (!canvasRef.current || busyAction) return;
    setBusyAction('download');
    try {
      await downloadCanvasPng(canvasRef.current, filename);
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareImage = async () => {
    if (!canvasRef.current || busyAction) return;
    setBusyAction('share');
    try {
      const shareTitle =
        activeTab === 'profile'
          ? `${profileData.username} · Pathd`
          : isEs
          ? `Favoritos de ${profileData.username} · Pathd`
          : `${profileData.username}'s Favorites · Pathd`;
      const shareText =
        activeTab === 'profile'
          ? isEs
            ? `Mira mi perfil en Pathd 👇\n${shareUrl}`
            : `Check out my profile on Pathd 👇\n${shareUrl}`
          : isEs
          ? `Mis obras destacadas en Pathd 👇\n${shareUrl}`
          : `My favorite works on Pathd 👇\n${shareUrl}`;
      await shareCanvasPng(canvasRef.current, filename, shareTitle, shareText);
    } catch {
      // User cancelled native share sheet
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // ignore
    }
  };

  const modalNode = (
    <div
      className="content-modal-overlay replace-favorite-modal-overlay share-card-modal-overlay"
      onClick={handleClose}
      style={{ zIndex: 960 }}
    >
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '500px',
          width: '100%',
          maxHeight: '88vh',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.95rem',
          position: 'relative',
          padding: '1.25rem 1.35rem',
        }}
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label={isEs ? 'Cerrar' : 'Close'}
          style={{
            position: 'absolute',
            top: '0.9rem',
            right: '0.9rem',
            background: 'transparent',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            padding: '0.25rem',
          }}
        >
          <X size={20} />
        </button>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', paddingRight: '1.5rem' }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: 'color-mix(in srgb, var(--accent-primary) 16%, transparent)',
              color: 'var(--accent-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Share2 size={17} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.08rem', color: 'var(--text-primary)' }}>
              {isEs ? 'Compartir perfil' : 'Share profile'}
            </h3>
            <p style={{ margin: '0.1rem 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {isEs
                ? 'Descargá o compartí una imagen de tu perfil o favoritos.'
                : 'Download or share an image of your profile or favorites.'}
            </p>
          </div>
        </div>

        {/* Mode & Format Controls */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div
            style={{
              display: 'inline-flex',
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-color)',
              borderRadius: 10,
              padding: 3,
              gap: 3,
            }}
          >
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.38rem 0.72rem',
                borderRadius: 8,
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                fontWeight: 600,
                background: activeTab === 'profile' ? 'var(--accent-primary)' : 'transparent',
                color: activeTab === 'profile' ? 'var(--accent-text, #0f172a)' : 'var(--text-secondary)',
              }}
            >
              <UserIcon size={14} />
              {isEs ? 'Perfil' : 'Profile'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('favorites')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.38rem 0.72rem',
                borderRadius: 8,
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                fontWeight: 600,
                background: activeTab === 'favorites' ? 'var(--accent-primary)' : 'transparent',
                color: activeTab === 'favorites' ? 'var(--accent-text, #0f172a)' : 'var(--text-secondary)',
              }}
            >
              <Heart size={14} />
              {isEs ? 'Favoritos' : 'Favorites'}
            </button>
          </div>

          <div
            style={{
              display: 'inline-flex',
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-color)',
              borderRadius: 10,
              padding: 3,
              gap: 3,
            }}
          >
            <button
              type="button"
              onClick={() => setFormat('square')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: '0.38rem 0.65rem',
                borderRadius: 8,
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.78rem',
                fontWeight: 600,
                background: format === 'square' ? 'var(--bg-tertiary)' : 'transparent',
                color: format === 'square' ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              <Square size={13} />
              1:1
            </button>
            <button
              type="button"
              onClick={() => setFormat('story')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: '0.38rem 0.65rem',
                borderRadius: 8,
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.78rem',
                fontWeight: 600,
                background: format === 'story' ? 'var(--bg-tertiary)' : 'transparent',
                color: format === 'story' ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              <Smartphone size={13} />
              9:16
            </button>
          </div>
        </div>

        {/* Live Canvas Preview */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border-color)',
            borderRadius: 14,
            padding: '0.75rem',
            minHeight: 240,
            position: 'relative',
          }}
        >
          {rendering && !previewUrl ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
              <Loader2 size={18} className="spin" />
              <span>{isEs ? 'Generando tarjeta...' : 'Generating card...'}</span>
            </div>
          ) : previewUrl ? (
            <img
              src={previewUrl}
              alt={isEs ? 'Vista previa de tarjeta compartible' : 'Shareable card preview'}
              style={{
                maxWidth: '100%',
                maxHeight: format === 'story' ? '360px' : '320px',
                borderRadius: 10,
                boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
                opacity: rendering ? 0.6 : 1,
                transition: 'opacity 0.15s ease',
              }}
            />
          ) : null}
        </div>

        {/* Primary Actions */}
        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleDownload}
            disabled={rendering || busyAction !== null || !previewUrl}
            className="btn-primary"
            style={{
              flex: 1,
              minWidth: 135,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem',
              padding: '0.6rem 0.9rem',
              fontSize: '0.85rem',
              fontWeight: 700,
            }}
          >
            {busyAction === 'download' ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
            <span>{isEs ? 'Descargar PNG' : 'Download PNG'}</span>
          </button>
          <button
            type="button"
            onClick={handleShareImage}
            disabled={rendering || busyAction !== null || !previewUrl}
            className="btn-secondary"
            style={{
              flex: 1,
              minWidth: 135,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem',
              padding: '0.6rem 0.9rem',
              fontSize: '0.85rem',
              fontWeight: 600,
            }}
          >
            {busyAction === 'share' ? <Loader2 size={15} className="spin" /> : <Share2 size={15} />}
            <span>{isEs ? 'Compartir' : 'Share'}</span>
          </button>
        </div>

        {/* Copy Profile Link */}
        <button
          type="button"
          onClick={handleCopyLink}
          className="btn-secondary"
          style={{
            width: '100%',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.45rem',
            padding: '0.52rem 0.85rem',
            fontSize: '0.82rem',
          }}
        >
          {copiedLink ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
          <span>
            {copiedLink
              ? isEs ? 'Enlace copiado' : 'Link copied'
              : isEs ? 'Copiar enlace del perfil' : 'Copy profile link'}
          </span>
        </button>
      </div>
    </div>
  );

  return ReactDOM.createPortal(modalNode, document.body);
};
export default ShareCardModal;
