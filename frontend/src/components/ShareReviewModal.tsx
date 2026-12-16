import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import {
  Share2,
  X,
  Download,
  Copy,
  Check,
  Square,
  Smartphone,
  Loader2,
} from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import {
  renderReviewShareCard,
  downloadCanvasPng,
  shareCanvasPng,
  type ShareCardFormat,
  type ReviewShareCardData,
} from '../utils/shareCardCanvas';

interface ShareReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  review: Omit<ReviewShareCardData, 'language'> | null;
}

export const ShareReviewModal: React.FC<ShareReviewModalProps> = ({
  isOpen,
  onClose,
  review,
}) => {
  const { language } = useTranslation();
  const { resolvedTheme } = useTheme();
  const isEs = language === 'es';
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
    if (!isOpen) {
      setCopiedLink(false);
      return;
    }

    if (!pushedHistoryRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), shareReviewModal: true },
        '',
        window.location.href
      );
      pushedHistoryRef.current = true;
    }

    const handlePopState = () => {
      if (pushedHistoryRef.current && !window.history.state?.shareReviewModal) {
        pushedHistoryRef.current = false;
        onCloseRef.current();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (pushedHistoryRef.current && window.history.state?.shareReviewModal) {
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

  useEffect(() => {
    if (!isOpen || !review) return;
    let cancelled = false;
    setRendering(true);

    const run = async () => {
      try {
        const canvas = await renderReviewShareCard(
          { ...review, language: isEs ? 'es' : 'en', theme: resolvedTheme },
          format
        );
        if (cancelled) return;
        canvasRef.current = canvas;
        setPreviewUrl(canvas.toDataURL('image/png'));
      } catch (err) {
        console.error('Failed to render review share card:', err);
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [isOpen, review, format, isEs, resolvedTheme]);

  const handleClose = () => {
    if (pushedHistoryRef.current && window.history.state?.shareReviewModal) {
      pushedHistoryRef.current = false;
      window.history.back();
    }
    onClose();
  };

  if (!isOpen || !review) return null;

  const slug = review.itemTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'review';
  const filename = `pathd-review-${slug}-${format}.png`;
  const shareUrl = review.shareUrl || `${window.location.origin}/user/${encodeURIComponent(review.username)}`;

  const handleDownload = async () => {
    if (!canvasRef.current || busyAction) return;
    setBusyAction('download');
    try {
      await downloadCanvasPng(canvasRef.current, filename);
    } finally {
      setBusyAction(null);
    }
  };

  const handleShare = async () => {
    if (!canvasRef.current || busyAction) return;
    setBusyAction('share');
    try {
      const title = `${review.itemTitle} · ${isEs ? 'Reseña en Pathd' : 'Review on Pathd'}`;
      const text = isEs
        ? `Reseña de ${review.username} sobre «${review.itemTitle}» en Pathd 👇\n${shareUrl}`
        : `${review.username}'s review of "${review.itemTitle}" on Pathd 👇\n${shareUrl}`;
      await shareCanvasPng(canvasRef.current, filename, title, text);
    } catch {
      // User cancelled share sheet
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
      className="content-modal-overlay replace-favorite-modal-overlay share-review-modal-overlay"
      onClick={handleClose}
      style={{ zIndex: 2100 }}
    >
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '470px',
          width: '100%',
          maxHeight: '88vh',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.9rem',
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
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', paddingRight: '1.6rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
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
              <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--text-primary)' }}>
                {isEs ? 'Compartir reseña' : 'Share review'}
              </h3>
              <p style={{ margin: '0.1rem 0 0', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                {isEs ? 'Descargá o compartí una imagen de esta reseña.' : 'Download or share an image of this review.'}
              </p>
            </div>
          </div>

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
              onClick={() => setFormat('square')}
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
                padding: '0.32rem 0.62rem',
                borderRadius: 7,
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

        {/* Live Preview */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border-color)',
            borderRadius: 14,
            padding: '0.7rem',
            minHeight: 230,
          }}
        >
          {rendering && !previewUrl ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
              <Loader2 size={17} className="spin" />
              <span>{isEs ? 'Generando tarjeta...' : 'Generating card...'}</span>
            </div>
          ) : previewUrl ? (
            <img
              src={previewUrl}
              alt={review.itemTitle}
              style={{
                maxWidth: '100%',
                maxHeight: format === 'story' ? '360px' : '310px',
                borderRadius: 10,
                boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
                opacity: rendering ? 0.6 : 1,
                transition: 'opacity 0.15s ease',
              }}
            />
          ) : null}
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleDownload}
            disabled={rendering || busyAction !== null || !previewUrl}
            className="btn-primary"
            style={{
              flex: 1,
              minWidth: 130,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem',
              padding: '0.58rem 0.9rem',
              fontSize: '0.84rem',
              fontWeight: 700,
            }}
          >
            {busyAction === 'download' ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
            <span>{isEs ? 'Descargar PNG' : 'Download PNG'}</span>
          </button>
          <button
            type="button"
            onClick={handleShare}
            disabled={rendering || busyAction !== null || !previewUrl}
            className="btn-secondary"
            style={{
              flex: 1,
              minWidth: 130,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem',
              padding: '0.58rem 0.9rem',
              fontSize: '0.84rem',
              fontWeight: 600,
            }}
          >
            {busyAction === 'share' ? <Loader2 size={15} className="spin" /> : <Share2 size={15} />}
            <span>{isEs ? 'Compartir' : 'Share'}</span>
          </button>
        </div>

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
            padding: '0.5rem 0.85rem',
            fontSize: '0.82rem',
          }}
        >
          {copiedLink ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
          <span>
            {copiedLink
              ? isEs ? 'Enlace copiado' : 'Link copied'
              : isEs ? 'Copiar enlace' : 'Copy link'}
          </span>
        </button>
      </div>
    </div>
  );

  return ReactDOM.createPortal(modalNode, document.body);
};
export default ShareReviewModal;
