import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import {
  Share2,
  X,
  Copy,
  Check,
  BookOpen,
  Star,
  Send,
  MessageCircle,
  Globe,
  Link2,
  Image as ImageIcon,
  Download,
  Square,
  Smartphone,
  Loader2,
} from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import {
  renderGuideShareCard,
  downloadCanvasPng,
  shareCanvasPng,
  type ShareCardFormat,
} from '../utils/shareCardCanvas';

export interface ShareGuideInfo {
  id: number;
  title: string;
  description?: string | null;
  creatorUsername?: string | null;
  itemsCount?: number;
  averageRating?: number | null;
  bannerUrl?: string | null;
  coverUrl?: string | null;
  accentColor?: string | null;
  completedCount?: number;
  progressPercent?: number;
  isFollowing?: boolean;
}

interface ShareGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  guide: ShareGuideInfo | null;
}

export const ShareGuideModal: React.FC<ShareGuideModalProps> = ({
  isOpen,
  onClose,
  guide
}) => {
  const { language } = useTranslation();
  const { resolvedTheme } = useTheme();
  const isEs = language === 'es';
  const [copied, setCopied] = useState(false);
  const [shareTab, setShareTab] = useState<'link' | 'card'>('link');
  const [cardFormat, setCardFormat] = useState<ShareCardFormat>('square');
  const [includeProgress, setIncludeProgress] = useState(true);
  const [cardPreviewUrl, setCardPreviewUrl] = useState<string | null>(null);
  const [renderingCard, setRenderingCard] = useState(false);
  const [busyCardAction, setBusyCardAction] = useState<'download' | 'share' | null>(null);
  const cardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pushedHistoryRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) {
      setCopied(false);
      setShareTab('link');
      return;
    }

    if (!pushedHistoryRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), shareGuideModal: true },
        '',
        window.location.href
      );
      pushedHistoryRef.current = true;
    }

    const handlePopState = () => {
      if (pushedHistoryRef.current && !window.history.state?.shareGuideModal) {
        pushedHistoryRef.current = false;
        onCloseRef.current();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (pushedHistoryRef.current && window.history.state?.shareGuideModal) {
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

  const hasProgress = Boolean(guide?.isFollowing && typeof guide?.progressPercent === 'number');

  useEffect(() => {
    if (!isOpen || !guide || shareTab !== 'card') return;
    let cancelled = false;
    setRenderingCard(true);
    const run = async () => {
      try {
        const canvas = await renderGuideShareCard(
          {
            id: guide.id,
            title: guide.title,
            creatorUsername: guide.creatorUsername,
            itemsCount: guide.itemsCount || 0,
            averageRating: guide.averageRating,
            bannerUrl: guide.bannerUrl,
            coverUrl: guide.coverUrl,
            accentColor: guide.accentColor,
            completedCount: guide.completedCount,
            progressPercent: guide.progressPercent,
            includeProgress: hasProgress && includeProgress,
            language: isEs ? 'es' : 'en',
            theme: resolvedTheme,
          },
          cardFormat
        );
        if (cancelled) return;
        cardCanvasRef.current = canvas;
        setCardPreviewUrl(canvas.toDataURL('image/png'));
      } catch (err) {
        console.error('Failed to render guide share card:', err);
      } finally {
        if (!cancelled) setRenderingCard(false);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [isOpen, guide, shareTab, cardFormat, includeProgress, hasProgress, isEs, resolvedTheme]);

  const handleClose = () => {
    if (pushedHistoryRef.current && window.history.state?.shareGuideModal) {
      pushedHistoryRef.current = false;
      window.history.back();
    }
    onClose();
  };

  if (!isOpen || !guide) return null;

  const shareUrl = `${window.location.origin}/guide/${guide.id}`;
  const countPart =
    typeof guide.itemsCount === 'number' && guide.itemsCount > 0
      ? isEs
        ? ` (${guide.itemsCount} obras)`
        : ` (${guide.itemsCount} works)`
      : '';
  const shareText = isEs
    ? `Mira esta guía en Pathd: «${guide.title}»${countPart} — descubre el orden ideal y lleva tu seguimiento paso a paso 👇`
    : `Check out this guide on Pathd: "${guide.title}"${countPart} — discover the ideal order and track your progress step by step 👇`;

  const encodedUrl = encodeURIComponent(shareUrl);
  const encodedText = encodeURIComponent(shareText);
  const encodedTextWithUrl = encodeURIComponent(`${shareText}\n${shareUrl}`);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const ta = document.createElement('textarea');
        ta.value = shareUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback ignored
    }
  };

  const previewImg = guide.bannerUrl || guide.coverUrl || null;

  const socialChannels = [
    {
      id: 'whatsapp',
      label: 'WhatsApp',
      bg: 'rgba(37, 211, 102, 0.14)',
      border: 'rgba(37, 211, 102, 0.35)',
      color: '#25d366',
      href: `https://wa.me/?text=${encodedTextWithUrl}`,
      icon: <MessageCircle size={17} />
    },
    {
      id: 'x',
      label: 'X / Twitter',
      bg: 'rgba(255, 255, 255, 0.08)',
      border: 'var(--border-color)',
      color: 'var(--text-primary)',
      href: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
      icon: <span style={{ fontWeight: 900, fontSize: '0.92rem', lineHeight: 1 }}>𝕏</span>
    },
    {
      id: 'telegram',
      label: 'Telegram',
      bg: 'rgba(34, 158, 217, 0.14)',
      border: 'rgba(34, 158, 217, 0.35)',
      color: '#229ed9',
      href: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`,
      icon: <Send size={16} />
    },
    {
      id: 'reddit',
      label: 'Reddit',
      bg: 'rgba(255, 69, 0, 0.14)',
      border: 'rgba(255, 69, 0, 0.35)',
      color: '#ff5722',
      href: `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodeURIComponent(`${guide.title}${countPart} · Pathd`)}`,
      icon: <Globe size={16} />
    },
    {
      id: 'facebook',
      label: 'Facebook',
      bg: 'rgba(24, 119, 242, 0.14)',
      border: 'rgba(24, 119, 242, 0.35)',
      color: '#3b82f6',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
      icon: <span style={{ fontWeight: 900, fontSize: '0.95rem', lineHeight: 1 }}>f</span>
    }
  ];

  const cardFilename = `pathd-guide-${guide.id}-${cardFormat}.png`;

  const handleDownloadCard = async () => {
    if (!cardCanvasRef.current || busyCardAction) return;
    setBusyCardAction('download');
    try {
      await downloadCanvasPng(cardCanvasRef.current, cardFilename);
    } finally {
      setBusyCardAction(null);
    }
  };

  const handleShareCard = async () => {
    if (!cardCanvasRef.current || busyCardAction) return;
    setBusyCardAction('share');
    try {
      await shareCanvasPng(cardCanvasRef.current, cardFilename, `${guide.title} · Pathd`, `${shareText}\n${shareUrl}`);
    } catch {
      // cancelled
    } finally {
      setBusyCardAction(null);
    }
  };

  const modalNode = (
    <div
      className="content-modal-overlay replace-favorite-modal-overlay"
      onClick={handleClose}
      style={{ zIndex: 960 }}
    >
      <div
        className="modal-card"
        style={{
          maxWidth: '480px',
          width: '100%',
          maxHeight: '88vh',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.95rem',
          position: 'relative',
          padding: '1.3rem 1.4rem'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label={isEs ? 'Cerrar' : 'Close'}
          style={{
            position: 'absolute',
            top: '0.95rem',
            right: '0.95rem',
            background: 'transparent',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            padding: '0.25rem'
          }}
        >
          <X size={20} />
        </button>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', paddingRight: '1.5rem' }}>
          <div
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '10px',
              background: 'color-mix(in srgb, var(--accent-primary) 16%, transparent)',
              color: 'var(--accent-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <Share2 size={17} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.1rem', color: 'var(--text-primary)' }}>
              {isEs ? 'Compartir guía' : 'Share guide'}
            </h3>
            <p style={{ margin: '0.12rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {isEs ? 'Cualquiera podrá ver un vistazo previo de la guía desde este enlace.' : 'Anyone can preview this guide directly from the link.'}
            </p>
          </div>
        </div>

        {/* Mode Switcher: Link vs Shareable PNG Card */}
        <div
          style={{
            display: 'inline-flex',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border-color)',
            borderRadius: 10,
            padding: 3,
            gap: 3,
            alignSelf: 'flex-start',
          }}
        >
          <button
            type="button"
            onClick={() => setShareTab('link')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.38rem 0.75rem',
              borderRadius: 8,
              border: 'none',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
              background: shareTab === 'link' ? 'var(--accent-primary)' : 'transparent',
              color: shareTab === 'link' ? 'var(--accent-text, #0f172a)' : 'var(--text-secondary)',
            }}
          >
            <Link2 size={14} />
            {isEs ? 'Enlace' : 'Link'}
          </button>
          <button
            type="button"
            onClick={() => setShareTab('card')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.38rem 0.75rem',
              borderRadius: 8,
              border: 'none',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
              background: shareTab === 'card' ? 'var(--accent-primary)' : 'transparent',
              color: shareTab === 'card' ? 'var(--accent-text, #0f172a)' : 'var(--text-secondary)',
            }}
          >
            <ImageIcon size={14} />
            {isEs ? 'Tarjeta PNG' : 'PNG Card'}
          </button>
        </div>

        {shareTab === 'card' ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div
                style={{
                  display: 'inline-flex',
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 9,
                  padding: 3,
                  gap: 3,
                }}
              >
                <button
                  type="button"
                  onClick={() => setCardFormat('square')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                    padding: '0.32rem 0.62rem',
                    borderRadius: 7,
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    background: cardFormat === 'square' ? 'var(--bg-tertiary)' : 'transparent',
                    color: cardFormat === 'square' ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <Square size={13} />
                  1:1
                </button>
                <button
                  type="button"
                  onClick={() => setCardFormat('story')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                    padding: '0.32rem 0.62rem',
                    borderRadius: 7,
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    background: cardFormat === 'story' ? 'var(--bg-tertiary)' : 'transparent',
                    color: cardFormat === 'story' ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <Smartphone size={13} />
                  9:16
                </button>
              </div>

              {hasProgress && (
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    fontSize: '0.8rem',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    userSelect: 'none',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={includeProgress}
                    onChange={(e) => setIncludeProgress(e.target.checked)}
                    style={{ accentColor: 'var(--accent-primary)' }}
                  />
                  <span>{isEs ? 'Mostrar mi progreso' : 'Show my progress'}</span>
                </label>
              )}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-color)',
                borderRadius: 12,
                padding: '0.65rem',
                minHeight: 220,
              }}
            >
              {renderingCard && !cardPreviewUrl ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
                  <Loader2 size={16} className="spin" />
                  <span>{isEs ? 'Generando tarjeta...' : 'Generating card...'}</span>
                </div>
              ) : cardPreviewUrl ? (
                <img
                  src={cardPreviewUrl}
                  alt={guide.title}
                  style={{
                    maxWidth: '100%',
                    maxHeight: cardFormat === 'story' ? '340px' : '300px',
                    borderRadius: 10,
                    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
                    opacity: renderingCard ? 0.6 : 1,
                    transition: 'opacity 0.15s ease',
                  }}
                />
              ) : null}
            </div>

            <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleDownloadCard}
                disabled={renderingCard || busyCardAction !== null || !cardPreviewUrl}
                className="btn-primary"
                style={{
                  flex: 1,
                  minWidth: 135,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.45rem',
                  padding: '0.58rem 0.9rem',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                }}
              >
                {busyCardAction === 'download' ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
                <span>{isEs ? 'Descargar PNG' : 'Download PNG'}</span>
              </button>
              <button
                type="button"
                onClick={handleShareCard}
                disabled={renderingCard || busyCardAction !== null || !cardPreviewUrl}
                className="btn-secondary"
                style={{
                  flex: 1,
                  minWidth: 135,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.45rem',
                  padding: '0.58rem 0.9rem',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                }}
              >
                {busyCardAction === 'share' ? <Loader2 size={15} className="spin" /> : <Share2 size={15} />}
                <span>{isEs ? 'Compartir' : 'Share'}</span>
              </button>
            </div>
          </>
        ) : (
        <>
        {/* Engaging Visual Preview Card */}
        <div
          style={{
            borderRadius: '12px',
            overflow: 'hidden',
            border: '1px solid var(--border-color)',
            background: 'var(--bg-secondary)'
          }}
        >
          {previewImg ? (
            <div style={{ position: 'relative', height: '112px', width: '100%', overflow: 'hidden' }}>
              <img
                src={previewImg}
                alt={guide.title}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'linear-gradient(to top, rgba(10,14,26,0.92) 0%, rgba(10,14,26,0.2) 65%, transparent 100%)'
                }}
              />
              <div style={{ position: 'absolute', bottom: '0.6rem', left: '0.85rem', right: '0.85rem' }}>
                <div style={{ fontWeight: 700, fontSize: '0.96rem', color: '#fff', lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {guide.title}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.74rem', color: 'rgba(255,255,255,0.82)', marginTop: '0.2rem' }}>
                  {guide.creatorUsername && <span>{guide.creatorUsername}</span>}
                  {typeof guide.itemsCount === 'number' && guide.itemsCount > 0 && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                      <BookOpen size={11} /> {guide.itemsCount} {isEs ? 'obras' : 'works'}
                    </span>
                  )}
                  {typeof guide.averageRating === 'number' && guide.averageRating > 0 && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', color: '#fbbf24', fontWeight: 700 }}>
                      <Star size={11} fill="#fbbf24" color="#fbbf24" /> {guide.averageRating.toFixed(1)}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div style={{ padding: '0.85rem 0.95rem' }}>
              <div style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--text-primary)', lineHeight: 1.25 }}>
                {guide.title}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                {guide.creatorUsername && <span>{guide.creatorUsername}</span>}
                {typeof guide.itemsCount === 'number' && guide.itemsCount > 0 && (
                  <span>· {guide.itemsCount} {isEs ? 'obras' : 'works'}</span>
                )}
                {typeof guide.averageRating === 'number' && guide.averageRating > 0 && (
                  <span style={{ color: '#f59e0b', fontWeight: 700 }}>· ★ {guide.averageRating.toFixed(1)}</span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Copy Link Box */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem',
            padding: '0.35rem 0.35rem 0.35rem 0.75rem',
            borderRadius: '10px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)'
          }}
        >
          <input
            type="text"
            readOnly
            value={shareUrl}
            onFocus={(e) => e.currentTarget.select()}
            style={{
              flex: 1,
              minWidth: 0,
              background: 'transparent',
              border: 'none',
              color: 'var(--text-secondary)',
              fontSize: '0.82rem',
              outline: 'none'
            }}
          />
          <button
            type="button"
            onClick={handleCopy}
            className={copied ? 'btn-primary' : 'btn-secondary'}
            style={{
              padding: '0.45rem 0.85rem',
              fontSize: '0.8rem',
              fontWeight: 700,
              borderRadius: '7px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              flexShrink: 0,
              ...(copied ? { background: '#10b981', borderColor: '#10b981', color: '#fff' } : {})
            }}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? (isEs ? '¡Copiado!' : 'Copied!') : (isEs ? 'Copiar' : 'Copy')}
          </button>
        </div>

        {/* Social Network Quick Buttons */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))', gap: '0.45rem' }}>
          {socialChannels.map((ch) => (
            <a
              key={ch.id}
              href={ch.href}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.45rem',
                padding: '0.55rem 0.65rem',
                borderRadius: '9px',
                background: ch.bg,
                border: `1px solid ${ch.border}`,
                color: ch.color,
                fontSize: '0.8rem',
                fontWeight: 600,
                textDecoration: 'none',
                transition: 'transform 0.12s ease, opacity 0.12s ease'
              }}
            >
              {ch.icon}
              <span>{ch.label}</span>
            </a>
          ))}
        </div>
        </>
        )}
      </div>
    </div>
  );

  return ReactDOM.createPortal(modalNode, document.body);
};

export default ShareGuideModal;
