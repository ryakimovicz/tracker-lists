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
  Globe
} from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';

export interface ShareGuideInfo {
  id: number;
  title: string;
  description?: string | null;
  creatorUsername?: string | null;
  itemsCount?: number;
  averageRating?: number | null;
  bannerUrl?: string | null;
  coverUrl?: string | null;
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
  const isEs = language === 'es';
  const [copied, setCopied] = useState(false);
  const pushedHistoryRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) {
      setCopied(false);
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

  const modalNode = (
    <div
      className="content-modal-overlay replace-favorite-modal-overlay"
      onClick={handleClose}
      style={{ zIndex: 13000 }}
    >
      <div
        className="modal-card"
        style={{
          maxWidth: '460px',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
          position: 'relative',
          padding: '1.35rem 1.4rem'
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
      </div>
    </div>
  );

  return ReactDOM.createPortal(modalNode, document.body);
};

export default ShareGuideModal;
